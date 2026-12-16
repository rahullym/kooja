// Run: node --test tests/unit/*.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	isRejectedImage,
	resolveFileType,
	sanitizeFileName,
	unsafeSvgReason,
	uploadErrorMessage,
} from "../../src/lib/uploads.ts";

test("upload error messages", () => {
	assert.match(uploadErrorMessage({ code: "PAYLOAD_TOO_LARGE" })!, /^File exceeds the 50 MB upload limit/);
	assert.match(uploadErrorMessage({ code: "INVALID_TYPE" }, "Photo (1).GIF")!, /\(\.gif\)/);
	assert.match(uploadErrorMessage({ code: "INVALID_TYPE" })!, /^Unsupported file format\. /);
	const issues = (path: string) => ({ code: "VALIDATION_ERROR", details: { issues: [{ path, message: "x" }] } });
	assert.match(uploadErrorMessage(issues("size"))!, /50 MB/);
	assert.match(uploadErrorMessage(issues("contentType"), "IMG_1.HEIC")!, /\(\.heic\)/);
	assert.match(uploadErrorMessage(issues("contentType"), "Rack.AVIF")!, /could not read the type of this \.avif/);
	assert.match(uploadErrorMessage({ code: "UPLOAD_ERROR" })!, /media storage/);
	assert.match(uploadErrorMessage({ code: "FILE_NOT_FOUND" })!, /never reached/);
	assert.equal(uploadErrorMessage(issues("filename")), null);
	assert.equal(uploadErrorMessage({ code: "NOT_FOUND" }), null);
});

test("file types: whitelist, upper-case extensions, missing browser types", () => {
	assert.equal(resolveFileType("A.JPG", "image/jpeg"), "image/jpeg");
	assert.equal(resolveFileType("A.JPEG", ""), "image/jpeg");
	assert.equal(resolveFileType("a.WEBP", "application/octet-stream"), "image/webp");
	assert.equal(resolveFileType("a.avif", ""), "image/avif");
	assert.equal(resolveFileType("a.svg", ""), "image/svg+xml");
	assert.equal(resolveFileType("a.jpg", "image/jpg"), "image/jpeg");
	for (const [name, type] of [
		["a.JPG", "image/jpeg"],
		["a.png", "image/png"],
		["a.webp", "image/webp"],
		["a.AVIF", "image/avif"],
		["a.svg", "image/svg+xml"],
		["spec.pdf", "application/pdf"],
		["clip.mp4", "video/mp4"],
	])
		assert.equal(isRejectedImage(name, type), false, name);
	for (const [name, type] of [
		["a.gif", "image/gif"],
		["IMG_1.HEIC", "image/heic"],
		["scan.tif", "image/tiff"],
		["odd.gif", ""],
	])
		assert.equal(isRejectedImage(name, type), true, name);
});

test("file names are cleaned for storage", () => {
	const now = 1765843200000;
	assert.equal(sanitizeFileName("image (1) - final.png", "image/png", now), `${now}-image-1-final.png`);
	assert.equal(sanitizeFileName("Rack Photo.JPG", "image/jpeg", now), `${now}-rack-photo.jpg`);
	assert.equal(sanitizeFileName("photo.JPEG", "image/jpeg", now), `${now}-photo.jpg`);
	assert.equal(sanitizeFileName("Café façade.webp", "image/webp", now), `${now}-cafe-facade.webp`);
	assert.equal(sanitizeFileName("日本.png", "image/png", now), `${now}-file.png`);
	assert.equal(sanitizeFileName("../../etc/passwd", "", now), `${now}-etc-passwd`);
	assert.equal(sanitizeFileName("Spec Sheet.PDF", "application/pdf", now), `${now}-spec-sheet.pdf`);
	assert.match(sanitizeFileName("x".repeat(300) + ".png", "image/png", now), /^\d+-x{80}\.png$/);
});

test("unsafe SVGs are caught", () => {
	assert.equal(unsafeSvgReason('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1"/></svg>'), null);
	assert.equal(unsafeSvgReason('<?xml version="1.0"?>\n<svg viewBox="0 0 1 1"><a href="/x"><rect/></a></svg>'), null);
	assert.match(unsafeSvgReason("<svg><script>alert(1)</script></svg>")!, /script/);
	assert.match(unsafeSvgReason('<svg onload="alert(1)"></svg>')!, /event handlers/);
	assert.match(unsafeSvgReason('<svg><a xlink:href="javascript:alert(1)"/></svg>')!, /script links/);
	assert.match(unsafeSvgReason("<svg><foreignObject><div/></foreignObject></svg>")!, /HTML/);
	assert.match(unsafeSvgReason('<!DOCTYPE svg [<!ENTITY x "y">]><svg/>')!, /entities/);
	assert.match(unsafeSvgReason("hello")!, /not a valid SVG/);
});
