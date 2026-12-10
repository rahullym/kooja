// Display-name hygiene for CMS media uploads. EmDash stores the original name
// in the media library and keys the object in storage by ULID, so this only
// affects what editors see and what the file is called when re-downloaded.

const MAX_BASE_LENGTH = 100;
const FALLBACK_BASE = "file";

/**
 * Turns an uploaded file name into a safe, unique display name:
 *   "image (1) - final.PNG" at 1765350000000 -> "1765350000000-image-1-final.png"
 *
 * - base name: lowercased, diacritics stripped, every run of non-alphanumerics
 *   becomes one hyphen, trimmed, capped at 100 characters
 * - extension: lowercased, reduced to letters and digits
 * - prefix: a millisecond timestamp so repeated names do not collide
 */
export function sanitizeUploadFileName(original: string, now: number = Date.now()): string {
	const name = original.normalize("NFKD").replace(/[̀-ͯ]/g, "").trim();
	const dot = name.lastIndexOf(".");
	const hasExtension = dot > 0;
	const rawBase = hasExtension ? name.slice(0, dot) : name;
	const rawExtension = hasExtension ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "";

	const base =
		rawBase
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, MAX_BASE_LENGTH)
			.replace(/-+$/g, "") || FALLBACK_BASE;
	const extension = rawExtension ? `.${rawExtension}` : "";

	return `${now}-${base}${extension}`;
}
