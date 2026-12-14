// Media upload size cap, shared by the EmDash config and the upload error messages.
export const MAX_UPLOAD_MB = 50;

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
	if (code === "PAYLOAD_TOO_LARGE") return `File exceeds the ${MAX_UPLOAD_MB} MB upload limit.`;
	if (code !== "INVALID_TYPE") return null;
	const dot = filename?.lastIndexOf(".") ?? -1;
	const ext = dot > 0 ? filename!.slice(dot).toLowerCase() : "";
	if (noType && /^\.(jpe?g|png|webp|avif|gif)$/.test(ext))
		return `This browser could not read the type of this ${ext} file. Re-export it as JPG or PNG and try again.`;
	return `Unsupported file format${ext && ` (${ext})`}. Use JPG, PNG, WebP, AVIF or GIF for images.`;
}
