// Locks the EmDash admin and API on the live site while the design is being
// finished. Set EMDASH_ADMIN_LOCKED=1 to enable; remove it and redeploy to
// open the admin again. Public pages and media files keep working.
//
// Also rewrites EmDash's upload errors ("File type not allowed", "Upload too
// large") to name the rejected format and the size limit; the admin shows this
// message to the editor as-is.
import { defineMiddleware } from "astro:middleware";
import { uploadErrorMessage } from "./lib/uploads";

const OPEN_PREFIXES = ["/_emdash/api/media/file/"];
const UPLOAD_ROUTES = new Set(["/_emdash/api/media", "/_emdash/api/media/upload-url"]);

async function explainUploadError(res: Response, filename?: string): Promise<Response> {
	if (res.status !== 400 && res.status !== 413) return res;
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

export const onRequest = defineMiddleware(async (context, next) => {
	const { pathname } = context.url;
	if (
		process.env.EMDASH_ADMIN_LOCKED === "1" &&
		pathname.startsWith("/_emdash") &&
		!OPEN_PREFIXES.some((prefix) => pathname.startsWith(prefix))
	) {
		return new Response("Not found", { status: 404 });
	}
	if (context.request.method !== "POST" || !UPLOAD_ROUTES.has(pathname)) return next();
	// The signed-URL request is small JSON with the file name; the multipart upload
	// is not re-read (it can be 50 MB), so its type error names no extension.
	const filename = pathname.endsWith("/upload-url")
		? await context.request
				.clone()
				.json()
				.then((b) => (typeof b?.filename === "string" ? b.filename : undefined))
				.catch(() => undefined)
		: undefined;
	return explainUploadError(await next(), filename);
});
