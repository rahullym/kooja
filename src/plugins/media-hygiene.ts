// Sanitizes display file names before EmDash stores an upload, on both the
// direct upload route and the signed-URL route. The hook only sees metadata,
// so it cannot compress or convert bytes.
import { definePlugin } from "emdash";
import { sanitizeUploadFileName } from "../lib/media-filename.ts";

export default definePlugin({
	id: "kooja-media-hygiene",
	version: "1.0.0",
	capabilities: ["media:write"],
	hooks: {
		"media:beforeUpload": async ({ file }) => ({
			name: sanitizeUploadFileName(file.name),
			type: file.type,
			size: file.size,
		}),
	},
});
