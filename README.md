# Koojo Custom Powder Coating

The koojopowdercoating.com website, built with [Astro](https://astro.build) and [EmDash CMS](https://emdashcms.com). It replaces the previous Wix site and follows the 2026 website blueprint (92 URLs, one primary keyword per page).

## Getting started

```bash
pnpm install
pnpm dev
```

Open the admin at `/_emdash/admin` and complete the setup wizard. It creates your admin account and loads the site content from `seed/seed.json`. The dev server prints the port it is using (4321 by default).

## Content

Everything on the site is editable in the admin: pages, services, industries, locations, projects and blog posts. See `AGENTS.md` for how URLs map to collections and templates.

The starting content is generated from `scripts/seed/content.py`:

```bash
python3 scripts/seed/build.py     # rewrites seed/seed.json
npx emdash seed seed/seed.json    # applies it to an empty local database
```

## Infrastructure

Local development uses SQLite (`data.db`) and a local `uploads/` folder. Production uses Neon Postgres (`DATABASE_URL`) and Neon object storage (`S3_*` variables). The site can be hosted three ways; `astro.config.mjs` picks the adapter:

| Host | Build | Adapter |
| --- | --- | --- |
| Vercel (live today) | `pnpm build` with `VERCEL` set by Vercel | `@astrojs/vercel`, Vercel CDN cache |
| AWS Amplify Hosting (migration pilot) | `pnpm build:amplify`, configured in `amplify.jsonc` | `@aws-amplifygen3/adapter-astro`, Amplify edge cache |
| Any Node server | `pnpm build && pnpm start`, behind `deploy/nginx.conf` | `@astrojs/node` |

On Amplify, set `DATABASE_URL` (or `DATABASE_URL_UNPOOLED`) and the `S3_*` variables on the app before the first build: the config reads them at build time. `patches/@aws-amplifygen3__adapter-astro@1.0.1.patch` stops the adapter from shipping EmDash's whole dependency tree (the server build names `emdash` in strings, and the copy came to 475 MB against a 250 MB limit; the bundle is 41 MB with the patch). Recreate it when upgrading the adapter.

## Media uploads

The rules live in `src/lib/uploads.ts` and are enforced by `src/middleware.ts`:

- Images must be JPG, PNG, WebP, AVIF or SVG; extensions are matched in any case (`.JPG`, `.Jpeg`). PDFs, video and audio follow EmDash's defaults. Anything else is refused with a message that names the format.
- Uploads are capped at 50 MB (`MAX_UPLOAD_MB`).
- File names are cleaned before they are stored: `image (1) - final.PNG` becomes `1765843200000-image-1-final.png`.
- Photos over 2 MB or wider than 2560 px are resized to 2560 px on the long edge and re-encoded in the same format with sharp. EXIF rotation is applied and metadata such as GPS is dropped.
- SVGs that contain scripts, event handlers, embedded HTML or XML entities are refused.
- Failed uploads show the reason in the upload dialog and in a toast.
- Presigned upload links are made without the AWS SDK's default CRC32 checksum (`src/lib/s3-storage.ts`). The SDK works that checksum out for an empty body, so the bucket rejected every real file.

Two small patches in `patches/` (applied by `pnpm install`) support this: one adds SVG to EmDash's upload allowlist; the other limits the admin's file picker to these formats, raises a toast when an upload fails, and says why when the storage bucket rejects or blocks an upload. Both are tied to the exact EmDash version in the lockfile. When you upgrade EmDash, re-create them with `pnpm patch`.

Self-hosting the Node build behind Nginx? Its default 1 MB body limit has to be raised: see `deploy/nginx.conf`. Run the unit tests with `node --test tests/unit/*.test.ts`.
