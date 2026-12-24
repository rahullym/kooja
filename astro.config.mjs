import { fileURLToPath } from "node:url";
import node from "@astrojs/node";
import react from "@astrojs/react";
import amplify from "@aws-amplifygen3/adapter-astro";
import vercel from "@astrojs/vercel";
import { cacheVercel } from "@astrojs/vercel/cache";
import icon from "astro-iconset";
import { defineConfig, fontProviders } from "astro/config";
import emdash, { local } from "emdash/astro";
import { passwordLogin } from "./src/auth/password/index.ts";
import { MAX_UPLOAD_MB } from "./src/lib/uploads.ts";
import { postgres, sqlite } from "emdash/db";

// Hosted builds (Vercel, or AWS Amplify via `pnpm build:amplify`) use Neon Postgres
// (DATABASE_URL) and Neon Object Storage (S3_* variables, src/lib/s3-storage.ts).
// Local dev and the self-hosted Node build fall back to SQLite and ./uploads.
const onVercel = !!process.env.VERCEL;
const onAmplify = process.env.DEPLOY_TARGET === "amplify";
// Neon's Vercel integration sets both; EmDash migrations want a direct connection.
const databaseUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
const e = process.env;
// EmDash renders CMS images through /_image with absolute URLs on the site's own
// origin (EMDASH_SITE_URL), so that origin must be an allowed remote image domain.
// Amplify's image service refuses (404) any remote image not listed here.
const siteHost = (() => {
	try {
		return new URL(process.env.EMDASH_SITE_URL ?? "").hostname;
	} catch {
		return undefined;
	}
})();
const imageDomains = [...new Set(["www.koojopowdercoating.com", "koojopowdercoating.com", siteHost].filter(Boolean))];
const hasS3Storage = !!(e.S3_BUCKET || e.TIGRIS_BUCKET_NAME || e.TIGRIS_STORAGE_BUCKET || e.BUCKET_NAME);

export default defineConfig({
	output: "server",
	// The blog lives at /blog and posts keep their Wix /post/ URLs; send the
	// common /blogs spellings there instead of a 404.
	redirects: {
		"/blogs": { status: 301, destination: "/blog" },
		"/blogs/[slug]": { status: 301, destination: "/post/[slug]" },
	},
	adapter: onVercel ? vercel() : onAmplify ? amplify() : node({ mode: "standalone" }),
	// Cache public pages on the CDN so most visits never touch the database.
	// Pages pass EmDash cache hints, so a publish purges the pages it affects.
	// On Amplify the adapter installs its own cache provider (edge cache + purge).
	...((onVercel || onAmplify) && {
		...(onVercel && { cache: { provider: cacheVercel() } }),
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
	// Serverless hosts (Vercel, Amplify) have no session store; keep admin sessions in Postgres.
	...(databaseUrl && {
		session: {
			driver: { entrypoint: new URL("./src/lib/session-driver.ts", import.meta.url) },
			ttl: 60 * 60 * 24 * 30,
		},
	}),
	image: {
		// Local wrapper around sharp: keeps EmDash's `/_image?href=` links on Amplify
		// (see src/lib/image-service.ts).
		service: { entrypoint: "./src/lib/image-service.ts" },
		domains: imageDomains,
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
			// Uploads go straight to S3 via signed URLs, so Vercel's 4.5 MB function body cap does not apply.
			maxUploadSize: MAX_UPLOAD_MB * 1024 * 1024,
			database: databaseUrl
				? postgres({
						connectionString: databaseUrl,
						// Serverless functions each hold their own pool; keep it small.
						pool: { max: 2, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 10_000 },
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
