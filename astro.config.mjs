import { fileURLToPath } from "node:url";
import node from "@astrojs/node";
import react from "@astrojs/react";
import vercel from "@astrojs/vercel";
import { cacheVercel } from "@astrojs/vercel/cache";
import icon from "astro-iconset";
import { defineConfig, fontProviders } from "astro/config";
import emdash, { local } from "emdash/astro";
import { passwordLogin } from "./src/auth/password/index.ts";
import { postgres, sqlite } from "emdash/db";

// Vercel builds use the Vercel adapter, Neon Postgres (DATABASE_URL) and Neon
// Object Storage (S3_* variables, src/lib/s3-storage.ts). Local dev falls back to SQLite and ./uploads.
const onVercel = !!process.env.VERCEL;
// Neon's Vercel integration sets both; EmDash migrations want a direct connection.
const databaseUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
const e = process.env;
const hasS3Storage = !!(e.S3_BUCKET || e.TIGRIS_BUCKET_NAME || e.TIGRIS_STORAGE_BUCKET || e.BUCKET_NAME);
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export default defineConfig({
	output: "server",
	// The blog lives at /blog and posts keep their Wix /post/ URLs; send the
	// common /blogs spellings there instead of a 404.
	redirects: {
		"/blogs": { status: 301, destination: "/blog" },
		"/blogs/[slug]": { status: 301, destination: "/post/[slug]" },
	},
	adapter: onVercel ? vercel() : node({ mode: "standalone" }),
	// Cache public pages on Vercel's CDN so most visits never touch the database.
	// Pages pass EmDash cache hints, so a publish purges the pages it affects.
	...(onVercel && {
		cache: { provider: cacheVercel() },
		routeRules: Object.fromEntries(
			[
				"/",
				"/[slug]",
				"/contact-us",
				"/get-a-quote",
				"/services",
				"/services/[slug]",
				"/industries",
				"/industries/[slug]",
				"/locations",
				"/locations/[slug]",
				"/projects",
				"/projects/[slug]",
				"/blog",
				"/blog/categories/[slug]",
				"/post/[slug]",
			].map((route) => [
				route,
				{
					maxAge: 86_400,
					swr: 604_800,
					tags: ["pages", "services", "industries", "locations", "projects", "posts", "all"],
				},
			]),
		),
	}),
	// The Vercel adapter has no session store; keep admin sessions in Postgres.
	...(databaseUrl && {
		session: {
			driver: { entrypoint: new URL("./src/lib/session-driver.ts", import.meta.url) },
			ttl: 60 * 60 * 24 * 30,
		},
	}),
	image: {
		layout: "constrained",
		responsiveStyles: true,
	},
	integrations: [
		react(),
		icon({
			// Only ship the Phosphor icons actually referenced in templates,
			// not the full @iconify-json/ph set.
			include: {
				ph: [
					"chart-bar",
					"check-circle",
					"clock",
					"cloud",
					"code",
					"currency-dollar",
					"envelope",
					"globe",
					"heart",
					"lifebuoy",
					"lightning",
					"lock",
					"shield-check",
					"sparkle",
					"star",
					"users-three",
				],
			},
		}),
		emdash({
			// The CDN serves cached pages to signed-in editors too; a client toolbar still appears on them.
			toolbar: "client",
			// Username + password sign-in alongside passkeys (src/auth/password).
			authProviders: [passwordLogin()],
			// Upload cap for direct and signed-URL media uploads. Pinned to 50 MB (EmDash's
			// default), well above the 15 MB minimum for camera photos, so it cannot drop silently.
			maxUploadSize: MAX_UPLOAD_BYTES,
			// Cleans display file names (spaces, brackets, uppercase extensions).
			plugins: [
				{
					id: "kooja-media-hygiene",
					version: "1.0.0",
					format: "standard",
					entrypoint: fileURLToPath(new URL("./src/plugins/media-hygiene.ts", import.meta.url)),
				},
			],
			database: databaseUrl
				? postgres({
						connectionString: databaseUrl,
						// Serverless functions each hold their own pool; keep it small.
						pool: { max: 3, connectionTimeoutMillis: 10_000 },
					})
				: sqlite({ url: "file:./data.db" }),
			storage: hasS3Storage
				? {
						entrypoint: fileURLToPath(new URL("./src/lib/s3-storage.ts", import.meta.url)),
						config: {},
					}
				: local({
						directory: "./uploads",
						baseUrl: "/_emdash/api/media/file",
					}),
		}),
	],
	fonts: [
		{
			provider: fontProviders.google(),
			name: "IBM Plex Sans",
			cssVariable: "--font-body",
			weights: [400, 500, 600],
			fallbacks: ["sans-serif"],
		},
		{
			provider: fontProviders.google(),
			name: "Archivo",
			cssVariable: "--font-display",
			weights: [600, 700, 800],
			fallbacks: ["sans-serif"],
		},
		{
			provider: fontProviders.google(),
			name: "IBM Plex Mono",
			cssVariable: "--font-mono",
			weights: [400, 500],
			fallbacks: ["monospace"],
		},
	],
	devToolbar: { enabled: false },
});
