import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeUploadFileName } from "../../src/lib/media-filename.ts";

const NOW = 1765350000000;

test("spaces, brackets and symbols become single hyphens", () => {
	assert.equal(sanitizeUploadFileName("image (1) - final.png", NOW), `${NOW}-image-1-final.png`);
	assert.equal(sanitizeUploadFileName("Product_shot #2 & co.jpg", NOW), `${NOW}-product-shot-2-co.jpg`);
});

test("extensions are lowercased, including uppercase .JPG, .JPEG, .PNG, .WEBP and .AVIF", () => {
	assert.equal(sanitizeUploadFileName("IMG_0042.JPG", NOW), `${NOW}-img-0042.jpg`);
	assert.equal(sanitizeUploadFileName("scan.JPEG", NOW), `${NOW}-scan.jpeg`);
	assert.equal(sanitizeUploadFileName("logo.PNG", NOW), `${NOW}-logo.png`);
	assert.equal(sanitizeUploadFileName("hero.WEBP", NOW), `${NOW}-hero.webp`);
	assert.equal(sanitizeUploadFileName("hero.AVIF", NOW), `${NOW}-hero.avif`);
});

test("non-ASCII letters are transliterated or dropped, never sent through", () => {
	assert.equal(sanitizeUploadFileName("Café crème.png", NOW), `${NOW}-cafe-creme.png`);
	assert.equal(sanitizeUploadFileName("写真.jpg", NOW), `${NOW}-file.jpg`);
});

test("names with no usable base fall back to 'file'", () => {
	assert.equal(sanitizeUploadFileName("....png", NOW), `${NOW}-file.png`);
	assert.equal(sanitizeUploadFileName("!!!", NOW), `${NOW}-file`);
});

test("a trailing dot leaves no extension behind", () => {
	assert.equal(sanitizeUploadFileName("photo.", NOW), `${NOW}-photo`);
});

test("very long base names are capped and do not end in a hyphen", () => {
	const longName = `${"a-".repeat(80)}.png`;
	const result = sanitizeUploadFileName(longName, NOW);
	const base = result.slice(`${NOW}-`.length, -".png".length);
	assert.ok(base.length <= 100, `base is ${base.length} characters`);
	assert.ok(!base.endsWith("-"));
	assert.ok(result.endsWith(".png"));
});

test("output uses only lowercase letters, digits, hyphens, dots and the timestamp", () => {
	const result = sanitizeUploadFileName("  Wild ;;name\t%20?.Webp ", NOW);
	assert.match(result, /^\d+-[a-z0-9-]+\.[a-z0-9]+$/);
});

test("default timestamp is the current time", () => {
	const before = Date.now();
	const result = sanitizeUploadFileName("a.png");
	const stamp = Number(result.split("-")[0]);
	assert.ok(stamp >= before && stamp <= Date.now());
});
