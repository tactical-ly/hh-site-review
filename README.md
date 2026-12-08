# Hire Health review site

Password-protected preview of the Option C pages, with a click-to-comment layer, on Cloudflare Workers at https://hirehealth.tactical.ly.

- `public/` is the built site. Refresh it with `build.sh <path to option-c-pages>` after the generator rebuilds the pages.
- `src/worker.js` handles the password gate, the HTML tweaks, the comments API, the admin dashboard and exports.
- `review/` holds the comment layer (copied into `public/_review/` by `build.sh`).
- Comments live in the D1 database `hh-site-review` (`schema.sql`).
- Pushing to `main` deploys via GitHub Actions. Needs the `CLOUDFLARE_API_TOKEN` repo secret.
- Worker secrets (set once in Cloudflare): `SITE_PASSWORD`, `ADMIN_PASSWORD`, `COOKIE_SECRET`.
