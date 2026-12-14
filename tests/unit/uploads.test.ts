// Run: node --test tests/unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { uploadErrorMessage } from "../../src/lib/uploads.ts";

test("upload error messages", () => {
	assert.equal(uploadErrorMessage({ code: "PAYLOAD_TOO_LARGE" }), "File exceeds the 50 MB upload limit.");
	assert.match(uploadErrorMessage({ code: "INVALID_TYPE" }, "Photo (1).GIF")!, /\(\.gif\)/);
	assert.match(uploadErrorMessage({ code: "INVALID_TYPE" })!, /^Unsupported file format\. /);
	const issues = (path: string) => ({ code: "VALIDATION_ERROR", details: { issues: [{ path, message: "x" }] } });
	assert.match(uploadErrorMessage(issues("size"))!, /50 MB/);
	assert.match(uploadErrorMessage(issues("contentType"), "IMG_1.HEIC")!, /\(\.heic\)/);
	assert.match(uploadErrorMessage(issues("contentType"), "Rack.AVIF")!, /could not read the type of this \.avif/);
	assert.equal(uploadErrorMessage(issues("filename")), null);
	assert.equal(uploadErrorMessage({ code: "NOT_FOUND" }), null);
});
