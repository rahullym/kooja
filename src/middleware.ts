// Locks the EmDash admin and API on the live site while the design is being
// finished. Set EMDASH_ADMIN_LOCKED=1 to enable; remove it and redeploy to
// open the admin again. Public pages and media files keep working.
//
// Also guards CMS media uploads (rules in src/lib/uploads.ts). EmDash's own
// middleware runs first, so locals.emdash and locals.user are set here.
//   - Images must be JPG, PNG, WebP, AVIF or SVG; anything else, and anything over
//     the size limit, is refused up front with a message that names the problem.
//   - File names are cleaned (timestamp prefix, hyphens, lower-case extension).
//   - Large photos are resized and re-encoded with sharp: in the request on the
//     direct upload route (local storage), or in the bucket at confirm time on
//     the signed-URL route (S3), before the media item is marked ready.
//   - SVGs that could run script are refused.
//   - EmDash's remaining upload errors are rewritten into plain sentences; the
//     admin shows the message to the editor as a toast.
import "./lib/rds-ca";
import { defineMiddleware } from "astro:middleware";
import type { APIContext } from "astro";
import { optimizeImage } from "./lib/image-optimize";
import {
	MAX_UPLOAD_BYTES,
	OPTIMIZE_OVER_BYTES,
	fileExtension,
	isRejectedImage,
	resolveFileType,
	sanitizeFileName,
	unsafeSvgReason,
	uploadErrorMessage,
	uploadMessages,
} from "./lib/uploads";

const OPEN_PREFIXES = ["/_emdash/api/media/file/"];
const UPLOAD_URL = "/_emdash/api/media/upload-url";
const DIRECT_UPLOAD = "/_emdash/api/media";
const CONFIRM_RE = /^\/_emdash\/api\/media\/([^/]+)\/confirm$/;
const SERVER_PUT_RE = /^\/_emdash\/api\/media\/([^/]+)\/upload$/;

// The largest stored object confirm will pull back to optimise or check.
const MAX_CONFIRM_PROCESS_BYTES = MAX_UPLOAD_BYTES;

function uploadError(status: number, code: string, message: string): Response {
	return Response.json({ error: { code, message } }, { status });
}

/** Refusal for a file that breaks the type or size rules, or null when it may go on. */
function checkFile(name: string, type: string, size: number): Response | null {
	if (size > MAX_UPLOAD_BYTES) return uploadError(413, "PAYLOAD_TOO_LARGE", uploadMessages.tooLarge(size));
	if (isRejectedImage(name, type))
		return uploadError(415, "INVALID_TYPE", uploadMessages.unsupported(fileExtension(name) || type));
	return null;
}

async function explainUploadError(res: Response, filename?: string): Promise<Response> {
	if (res.ok || !res.headers.get("content-type")?.includes("json")) return res;
	const body = await res
		.clone()
		.json()
		.catch(() => null);
	const message = uploadErrorMessage(body?.error, filename);
	if (!message) return res;
	body.error.message = message;
	delete body.error.details; // the admin shows zod issues ahead of the message
	const headers = new Headers(res.headers);
	headers.delete("content-length");
	return new Response(JSON.stringify(body), { status: res.status, headers });
}

type Next = () => Promise<Response>;

// Astro hands the endpoint this same context, so a changed request is passed on by
// replacing context.request (a next(request) rewrite from here never reaches the endpoint).
function forward(context: APIContext, next: Next, request?: Request): Promise<Response> {
	if (request) (context as { request: Request }).request = request;
	return next();
}

function withBody(request: Request, body: BodyInit, contentType?: string): Request {
	const headers = new Headers(request.headers);
	headers.delete("content-length");
	if (contentType) headers.set("content-type", contentType);
	else headers.delete("content-type"); // FormData sets its own boundary
	return new Request(request.url, { method: request.method, headers, body });
}

// Signed-URL route: JSON with the file's name, type and size; the bytes go straight to the bucket.
async function handleUploadUrl(context: APIContext, next: Next) {
	const body = await context.request
		.clone()
		.json()
		.catch(() => null);
	if (!body || typeof body.filename !== "string") return explainUploadError(await next());
	const type = resolveFileType(body.filename, body.contentType);
	const refused = checkFile(body.filename, type, Number(body.size) || 0);
	if (refused) return refused;
	const cleaned = { ...body, filename: sanitizeFileName(body.filename, type), contentType: type || body.contentType };
	const res = await forward(context, next, withBody(context.request, JSON.stringify(cleaned), "application/json"));
	return explainUploadError(res, body.filename);
}

// Direct route (local storage, and the fallback when signed URLs aren't available): multipart with the file itself.
async function handleDirectUpload(context: APIContext, next: Next) {
	const length = Number(context.request.headers.get("content-length"));
	if (length > MAX_UPLOAD_BYTES + 1024 * 1024)
		return uploadError(413, "PAYLOAD_TOO_LARGE", uploadMessages.tooLarge(length));
	const form = await context.request
		.clone()
		.formData()
		.catch(() => null);
	const file = form?.get("file");
	if (!form || !(file instanceof File)) return explainUploadError(await next());

	const type = resolveFileType(file.name, file.type);
	const refused = checkFile(file.name, type, file.size);
	if (refused) return refused;

	let bytes = new Uint8Array(await file.arrayBuffer());
	if (type === "image/svg+xml") {
		const reason = unsafeSvgReason(new TextDecoder().decode(bytes));
		if (reason) return uploadError(415, "UNSAFE_SVG", uploadMessages.unsafeSvg(reason));
	}
	try {
		const optimized = await optimizeImage(bytes, type);
		if (optimized) {
			bytes = optimized.bytes;
			form.set("width", String(optimized.width));
			form.set("height", String(optimized.height));
		}
	} catch (error) {
		console.warn(`[uploads] could not optimise ${file.name}; keeping the original:`, error);
	}
	form.set("file", new File([bytes], sanitizeFileName(file.name, type), { type: type || file.type }));
	const res = await forward(context, next, withBody(context.request, form));
	return explainUploadError(res, file.name);
}

// Signed-URL uploads land in the bucket before the server sees them. Before EmDash
// marks the item ready, shrink a large photo in place, or refuse an unsafe SVG.
async function handleConfirm(context: APIContext, next: Next, id: string) {
	const { emdash, user } = context.locals as any;
	const db = emdash?.db;
	const storage = emdash?.storage;
	const item =
		db && storage && user
			? await db.selectFrom("media").selectAll().where("id", "=", id).where("status", "=", "pending").executeTakeFirst()
			: null;
	// Only the uploader's own pending image is touched; EmDash checks everything else.
	const needsWork =
		item &&
		item.author_id === user.id &&
		(item.mime_type === "image/svg+xml" || (item.mime_type?.startsWith("image/") && item.size > OPTIMIZE_OVER_BYTES)) &&
		item.size <= MAX_CONFIRM_PROCESS_BYTES;
	if (!needsWork) return explainUploadError(await next());

	let request = context.request;
	try {
		if (!(await storage.exists(item.storage_key))) return explainUploadError(await next());
		const stored = await storage.download(item.storage_key);
		const bytes = new Uint8Array(await new Response(stored.body).arrayBuffer());

		if (item.mime_type === "image/svg+xml") {
			const reason = unsafeSvgReason(new TextDecoder().decode(bytes));
			if (reason) {
				await storage.delete(item.storage_key).catch(() => undefined);
				await db.deleteFrom("media").where("id", "=", id).where("status", "=", "pending").execute();
				return uploadError(415, "UNSAFE_SVG", uploadMessages.unsafeSvg(reason));
			}
		} else {
			const optimized = await optimizeImage(bytes, item.mime_type);
			if (optimized) {
				await storage.upload({ key: item.storage_key, body: optimized.bytes, contentType: item.mime_type });
				await db
					.updateTable("media")
					.set({ size: optimized.bytes.byteLength })
					.where("id", "=", id)
					.where("status", "=", "pending")
					.execute();
				const body = await context.request
					.clone()
					.json()
					.catch(() => ({}));
				const confirmed = { ...body, size: optimized.bytes.byteLength, width: optimized.width, height: optimized.height };
				request = withBody(context.request, JSON.stringify(confirmed), "application/json");
			}
		}
	} catch (error) {
		console.warn(`[uploads] could not optimise ${item.storage_key}; keeping the original:`, error);
	}
	return explainUploadError(await forward(context, next, request === context.request ? undefined : request));
}

// Server upload step (local storage): EmDash wants the Content-Type to match the
// pending item, but some browsers label files application/octet-stream. Relabel
// those with the type recorded at upload-url; the body streams through untouched.
async function handleServerPut(context: APIContext, next: Next, id: string) {
	const sent = (context.request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
	const db = (context.locals as any).emdash?.db;
	if ((sent && sent !== "application/octet-stream") || !db) return explainUploadError(await next());
	const item = await db.selectFrom("media").select("mime_type").where("id", "=", id).where("status", "=", "pending").executeTakeFirst();
	if (!item) return explainUploadError(await next());
	const headers = new Headers(context.request.headers);
	headers.set("content-type", item.mime_type);
	const request = new Request(context.request.url, {
		method: "PUT",
		headers,
		body: context.request.body,
		duplex: "half",
	} as RequestInit);
	return explainUploadError(await forward(context, next, request));
}

export const onRequest = defineMiddleware(async (context, next) => {
	const { pathname } = context.url;
	if (
		process.env.EMDASH_ADMIN_LOCKED === "1" &&
		pathname.startsWith("/_emdash") &&
		!OPEN_PREFIXES.some((prefix) => pathname.startsWith(prefix))
	) {
		return new Response("Not found", { status: 404 });
	}
	const { method } = context.request;
	if ((method !== "POST" && method !== "PUT") || !pathname.startsWith("/_emdash/api/media")) return next();
	// Signed-out requests go straight to EmDash, which refuses them before reading any file.
	if (!(context.locals as any).user) return next();
	try {
		const put = method === "PUT" && SERVER_PUT_RE.exec(pathname);
		if (put) return await handleServerPut(context, next, decodeURIComponent(put[1]));
		if (method !== "POST") return next();
		if (pathname === UPLOAD_URL) return await handleUploadUrl(context, next);
		if (pathname === DIRECT_UPLOAD) return await handleDirectUpload(context, next);
		const confirm = CONFIRM_RE.exec(pathname);
		if (confirm) return await handleConfirm(context, next, decodeURIComponent(confirm[1]));
	} catch (error) {
		console.error("[uploads] upload check failed:", error);
		return uploadError(500, "UPLOAD_ERROR", uploadMessages.storage);
	}
	return next();
});
