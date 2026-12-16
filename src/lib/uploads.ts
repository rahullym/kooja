// Media upload rules shared by the EmDash config (astro.config.mjs), the upload
// middleware (src/middleware.ts) and its tests. Pure functions only: image
// processing with sharp lives in src/lib/image-optimize.ts.

// Hard cap on one upload. Self-hosted proxies in front of the Node server need
// at least this much body room (see deploy/nginx.conf).
export const MAX_UPLOAD_MB = 50;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

// Raster images above either limit are resized and re-encoded before they are kept.
export const OPTIMIZE_OVER_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_EDGE = 2560;

// The image formats the CMS takes. PDFs, video and audio follow EmDash's own list.
export const IMAGE_TYPES: Readonly<Record<string, string>> = {
	"image/jpeg": "JPG",
	"image/png": "PNG",
	"image/webp": "WebP",
	"image/avif": "AVIF",
	"image/svg+xml": "SVG",
};
const IMAGE_LIST = "JPG, PNG, WebP, AVIF or SVG";

const EXT_TO_TYPE: Readonly<Record<string, string>> = {
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".jfif": "image/jpeg",
	".png": "image/png",
	".webp": "image/webp",
	".avif": "image/avif",
	".svg": "image/svg+xml",
	".gif": "image/gif",
	".heic": "image/heic",
	".heif": "image/heif",
	".tif": "image/tiff",
	".tiff": "image/tiff",
	".bmp": "image/bmp",
};

// Canonical extension for each accepted image type, so "photo.JPEG" and "photo.jfif" both end in .jpg.
const TYPE_TO_EXT: Readonly<Record<string, string>> = {
	"image/jpeg": ".jpg",
	"image/png": ".png",
	"image/webp": ".webp",
	"image/avif": ".avif",
	"image/svg+xml": ".svg",
};

/** Lower-case extension with its dot (".jpg"), or "" when the name has none. */
export function fileExtension(name: string): string {
	const dot = name.lastIndexOf(".");
	if (dot <= 0 || dot === name.length - 1) return "";
	const ext = name.slice(dot).toLowerCase();
	return /^\.[a-z0-9]+$/.test(ext) ? ext : "";
}

/**
 * The file's MIME type: the browser's type when it gave a real one, otherwise
 * the extension's (browsers send "" or application/octet-stream for some files).
 */
export function resolveFileType(name: string, browserType?: string): string {
	const type = (browserType ?? "").split(";")[0].trim().toLowerCase();
	if (type && type !== "application/octet-stream") return type === "image/jpg" ? "image/jpeg" : type;
	return EXT_TO_TYPE[fileExtension(name)] ?? type;
}

export function isAcceptedImage(type: string): boolean {
	return type in IMAGE_TYPES;
}

/** Images go through our whitelist; everything else is left to EmDash's allowlist. */
export function isRejectedImage(name: string, type: string): boolean {
	return (type.startsWith("image/") || fileExtension(name) in EXT_TO_TYPE) && !isAcceptedImage(type);
}

/**
 * A storage-safe file name: timestamp prefix, ASCII letters, digits and hyphens,
 * and a lower-case extension that matches the type.
 * "image (1) - final.PNG" -> "1765843200000-image-1-final.png"
 */
export function sanitizeFileName(name: string, type = "", now = Date.now()): string {
	const ext = TYPE_TO_EXT[type] ?? fileExtension(name);
	const dot = name.lastIndexOf(".");
	const stem = (dot > 0 && fileExtension(name) ? name.slice(0, dot) : name)
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "") // é -> e
		.replace(/[^a-zA-Z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 80)
		.replace(/-+$/, "")
		.toLowerCase();
	return `${now}-${stem || "file"}${ext}`;
}

/**
 * Why an SVG is refused, or null when it is a plain drawing. SVGs are served
 * from the site's own origin, so anything that can run script is turned away
 * rather than cleaned up.
 */
export function unsafeSvgReason(svg: string): string | null {
	if (!/<svg[\s>/]/i.test(svg)) return "it is not a valid SVG file";
	if (/<script[\s>/]/i.test(svg)) return "it contains a <script> tag";
	if (/<!ENTITY/i.test(svg)) return "it declares XML entities";
	if (/<(foreignObject|iframe|embed|object|handler)[\s>/]/i.test(svg)) return "it embeds HTML or other documents";
	if (/[\s"'/]on[a-z]+\s*=/i.test(svg)) return "it contains event handlers (onload, onclick, …)";
	if (/(href|src|from|to|values)\s*=\s*["']?\s*(javascript|vbscript|data:text\/html)/i.test(svg))
		return "it contains script links";
	return null;
}

export function sizeLabel(bytes: number): string {
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const uploadMessages = {
	tooLarge: (bytes?: number) =>
		`File exceeds the ${MAX_UPLOAD_MB} MB upload limit${bytes ? ` (this one is ${sizeLabel(bytes)})` : ""}. Export it smaller and try again.`,
	unsupported: (ext: string) =>
		`Unsupported file format${ext ? ` (${ext})` : ""}. Images must be ${IMAGE_LIST}.`,
	unsafeSvg: (reason: string) =>
		`This SVG can't be uploaded because ${reason}. Export it again as a plain SVG, or as PNG.`,
	noType: (ext: string) =>
		`This browser could not read the type of this ${ext} file. Re-export it as JPG or PNG and try again.`,
	storage:
		"The file could not be saved to media storage. Try again; if it keeps failing, the storage settings need checking.",
	notStored:
		"The file never reached media storage (the upload was interrupted or timed out). Try again on a steadier connection.",
};

// Clear editor-facing text for EmDash upload errors; null leaves the error as is.
export function uploadErrorMessage(error: any, filename?: string): string | null {
	let code = error?.code;
	let noType = false;
	// The signed-URL route rejects oversize files and files the browser gave no type as zod issues.
	if (code === "VALIDATION_ERROR") {
		const paths = (error.details?.issues ?? []).map((i: any) => i?.path);
		noType = paths.includes("contentType");
		code = paths.includes("size") ? "PAYLOAD_TOO_LARGE" : noType ? "INVALID_TYPE" : code;
	}
	if (code === "PAYLOAD_TOO_LARGE") return uploadMessages.tooLarge();
	if (["UPLOAD_ERROR", "UPLOAD_URL_ERROR", "CONFIRM_ERROR", "NO_STORAGE"].includes(code)) return uploadMessages.storage;
	if (code === "FILE_NOT_FOUND") return uploadMessages.notStored;
	if (code !== "INVALID_TYPE") return null;
	const ext = filename ? fileExtension(filename) : "";
	if (noType && isAcceptedImage(EXT_TO_TYPE[ext] ?? "")) return uploadMessages.noType(ext);
	return uploadMessages.unsupported(ext);
}
