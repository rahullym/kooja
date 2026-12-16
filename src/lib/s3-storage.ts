// S3-compatible media storage (Neon Object Storage in production), wrapping
// EmDash's S3 adapter. Reads S3_* first, then the AWS_* / TIGRIS_* names other
// providers use. Values are read at runtime, never baked into the build.
import { createStorage as createS3Storage } from "emdash/storage/s3";

// AWS SDK v3.729+ adds a CRC32 checksum to presigned PUT links by default, worked
// out for an empty body (x-amz-checksum-crc32=AAAAAA==). The bucket then rejects
// the real file the browser sends, so every admin upload failed. Only send
// checksums when an operation requires them. The SDK reads these when the client
// is created, which happens in createStorage below, after this runs.
process.env.AWS_REQUEST_CHECKSUM_CALCULATION ||= "when_required";
process.env.AWS_RESPONSE_CHECKSUM_VALIDATION ||= "when_required";

const first = (...keys: string[]) => keys.map((k) => process.env[k]).find(Boolean);

export const storageBucket = () =>
	first("S3_BUCKET", "TIGRIS_BUCKET_NAME", "TIGRIS_STORAGE_BUCKET", "BUCKET_NAME");

export const s3Settings = () => ({
	endpoint: first("S3_ENDPOINT", "AWS_ENDPOINT_URL_S3", "AWS_ENDPOINT_URL") ?? "https://t3.storage.dev",
	bucket: storageBucket(),
	accessKeyId: first("S3_ACCESS_KEY_ID", "TIGRIS_STORAGE_ACCESS_KEY_ID", "AWS_ACCESS_KEY_ID"),
	secretAccessKey: first("S3_SECRET_ACCESS_KEY", "TIGRIS_STORAGE_SECRET_ACCESS_KEY", "AWS_SECRET_ACCESS_KEY"),
	region: first("S3_REGION", "AWS_REGION") ?? "auto",
	publicUrl: first("S3_PUBLIC_URL"),
});

export function createStorage(config: Record<string, unknown>) {
	return createS3Storage({ ...s3Settings(), ...config });
}
