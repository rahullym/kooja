// Shrinks large raster uploads with sharp before they are kept: applies the
// EXIF rotation, caps the long edge at MAX_IMAGE_EDGE and re-encodes in the
// same format, so the file's type and extension never change. Metadata such as
// GPS position is dropped. The original is kept when re-encoding doesn't help.
import { MAX_IMAGE_EDGE, OPTIMIZE_OVER_BYTES } from "./uploads";

export interface OptimizedImage {
	bytes: Uint8Array<ArrayBuffer>;
	width: number;
	height: number;
}

const RASTER = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);

export async function optimizeImage(input: Uint8Array, type: string): Promise<OptimizedImage | null> {
	if (!RASTER.has(type)) return null;
	const { default: sharp } = await import("sharp");
	const meta = await sharp(input).metadata();
	if ((meta.pages ?? 1) > 1) return null; // animated WebP/AVIF/PNG: leave frames alone
	const width = meta.autoOrient?.width ?? meta.width ?? 0;
	const height = meta.autoOrient?.height ?? meta.height ?? 0;
	if (input.byteLength <= OPTIMIZE_OVER_BYTES && Math.max(width, height) <= MAX_IMAGE_EDGE) return null;

	let pipeline = sharp(input, { limitInputPixels: 268_402_689 })
		.rotate()
		.resize({ width: MAX_IMAGE_EDGE, height: MAX_IMAGE_EDGE, fit: "inside", withoutEnlargement: true });
	if (type === "image/jpeg") pipeline = pipeline.jpeg({ quality: 82, mozjpeg: true });
	else if (type === "image/png") pipeline = pipeline.png({ compressionLevel: 9 });
	else if (type === "image/webp") pipeline = pipeline.webp({ quality: 82 });
	else pipeline = pipeline.avif({ quality: 60 });

	const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
	if (data.byteLength >= input.byteLength) return null;
	return { bytes: new Uint8Array(data), width: info.width, height: info.height };
}
