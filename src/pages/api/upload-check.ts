// TEMPORARY diagnostic for the CMS upload failure. Remove after use.
// Replays the admin's browser upload against the real bucket and reports what
// happens. Locked to a random token (only its SHA-256 is here); reports no secrets.
import type { APIRoute } from "astro";
import { createHash } from "node:crypto";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createStorage, s3Settings } from "../../lib/s3-storage";

export const prerender = false;

const TOKEN_SHA256 = "aa41441f7296ccd83319e688ce88166442bcef29cfcdeb6ae54f88e12cdf81ee";

async function tryPut(url: string, body: Uint8Array<ArrayBuffer>) {
	try {
		const res = await fetch(url, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body });
		const text = await res.text();
		return {
			status: res.status,
			code: text.match(/<Code>([^<]+)<\/Code>/)?.[1] ?? null,
			message: text.match(/<Message>([^<]+)<\/Message>/)?.[1]?.slice(0, 200) ?? (res.ok ? null : text.slice(0, 200)),
		};
	} catch (error) {
		return { status: 0, code: "FETCH_FAILED", message: String(error).slice(0, 200) };
	}
}

async function preflight(url: string, origin: string) {
	try {
		const res = await fetch(url, {
			method: "OPTIONS",
			headers: { Origin: origin, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "content-type" },
		});
		await res.text();
		const h = (k: string) => res.headers.get(k);
		return {
			origin,
			status: res.status,
			allowOrigin: h("access-control-allow-origin"),
			allowMethods: h("access-control-allow-methods"),
			allowHeaders: h("access-control-allow-headers"),
		};
	} catch (error) {
		return { origin, status: 0, error: String(error).slice(0, 200) };
	}
}

export const GET: APIRoute = async ({ url }) => {
	const token = url.searchParams.get("token") ?? "";
	if (createHash("sha256").update(token).digest("hex") !== TOKEN_SHA256) return new Response("Not found", { status: 404 });

	const cfg = s3Settings();
	const report: Record<string, unknown> = {
		endpointHost: new URL(cfg.endpoint).host,
		bucketSet: !!cfg.bucket,
		credentialsSet: !!(cfg.accessKeyId && cfg.secretAccessKey),
		region: cfg.region,
		publicUrlSet: !!cfg.publicUrl,
		checksumSetting: process.env.AWS_REQUEST_CHECKSUM_CALCULATION ?? null,
	};
	const { default: sharp } = await import("sharp");
	const body = new Uint8Array(
		await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#e8622c" } }).jpeg().toBuffer(),
	);
	report.sharp = `ok (${body.byteLength} byte test JPEG)`;

	const stamp = Date.now();
	const newKey = `upload-check-${stamp}-new.jpg`;
	const oldKey = `upload-check-${stamp}-old.jpg`;
	const storage = createStorage({});
	try {
		// 1. The link the site makes now.
		const signed = await storage.getSignedUploadUrl({ key: newKey, contentType: "image/jpeg", size: body.byteLength, expiresIn: 600 });
		report.newLinkHasChecksum = /checksum/i.test(signed.url);
		report.newLinkUpload = await tryPut(signed.url, body);
		report.newLinkStored = await storage.exists(newKey);

		// 2. The link as it was before the fix (SDK default checksum).
		const oldClient = new S3Client({
			endpoint: cfg.endpoint,
			region: cfg.region,
			forcePathStyle: true,
			credentials: { accessKeyId: cfg.accessKeyId!, secretAccessKey: cfg.secretAccessKey! },
			requestChecksumCalculation: "WHEN_SUPPORTED",
		});
		const oldUrl = await getSignedUrl(
			oldClient,
			new PutObjectCommand({ Bucket: cfg.bucket, Key: oldKey, ContentType: "image/jpeg", ContentLength: body.byteLength }),
			{ expiresIn: 600 },
		);
		report.oldLinkHasChecksum = /checksum/i.test(oldUrl);
		report.oldLinkUpload = await tryPut(oldUrl, body);

		// 3. The browser's CORS preflight before it PUTs to the bucket.
		report.corsPreflight = [
			await preflight(signed.url, "https://www.koojopowdercoating.com"),
			await preflight(signed.url, "https://koojopowdercoating.com"),
		];

		// 4. What confirm does next: copy to a new key, then read it back.
		const copyKey = `upload-check-${stamp}-copy.jpg`;
		try {
			await storage.copy!({ sourceKey: newKey, key: copyKey, contentType: "image/jpeg" });
			report.copy = "ok";
		} catch (error) {
			const cause = (error as { cause?: { name?: string; message?: string; $metadata?: { httpStatusCode?: number } } }).cause;
			report.copy = { error: String(error).slice(0, 200), cause: cause?.name, causeMessage: cause?.message?.slice(0, 300), status: cause?.$metadata?.httpStatusCode };
		}
		try {
			const got = await storage.download(copyKey);
			const bytes = new Uint8Array(await new Response(got.body).arrayBuffer());
			report.copyDownload = { bytes: bytes.byteLength, contentType: got.contentType, matches: bytes.byteLength === body.byteLength };
		} catch (error) {
			report.copyDownload = { error: String(error).slice(0, 200) };
		}
		try {
			const got = await storage.download(newKey);
			report.originalDownload = { bytes: (await new Response(got.body).arrayBuffer()).byteLength, contentType: got.contentType };
		} catch (error) {
			report.originalDownload = { error: String(error).slice(0, 200) };
		}
		await storage.delete(copyKey).catch(() => undefined);
		await storage.delete(newKey).catch(() => undefined);
		await oldClient.send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: oldKey })).catch(() => undefined);
	} catch (error) {
		report.error = String(error).slice(0, 300);
	}
	return Response.json(report, { headers: { "Cache-Control": "no-store" } });
};
