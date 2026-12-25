# Technical architecture

Single-tenant SvelteKit modular monolith on Cloudflare Workers with TypeScript, Svelte 5, stock shadcn-svelte and Bun for development. Use Better Auth with Google, Drizzle and Neon PostgreSQL, private R2 objects, Paraglide for translations and IndexedDB via Dexie for offline attendance.

Keep remote functions thin. Validate input, session and access before invoking membership, attendance, finance or reporting services. Use explicit endpoints for auth, sync and downloads. Use an interactive transaction-capable connection for ledger posting. Render heavy exports in the browser from authorised datasets where practical.

Target ₹0–500/month excluding domain. Benchmark cold starts, Worker CPU, database compute, storage and backup traffic before accepting the deployment. Avoid polling that keeps the database awake.

## Safety on the live site

Pages may run only the app's own scripts and can't be shown inside another site (`csp` in `vite.config.ts`, the rest in `src/lib/server/security-headers.ts`). Signed-in pages are never stored by the browser; the service worker keeps only the attendance screens, which hold no member data (see `OFFLINE_SYNC.md`). The Worker runs next to the database (`placement` in `cloudflare.config.ts`).

Unexpected errors go to Cloudflare's log for the Worker through `logError` (`src/lib/server/error-log.ts`). It writes the kind of error, the Postgres code and where in the code it happened, never the message of a failed query, because that holds the details being saved. Use it instead of `console.error`.

## Recovery

Run a scheduled job outside the request runtime. Encrypt daily PostgreSQL custom dumps and weekly independent snapshots with attachments, manifest and checksums for a dedicated studio Google Drive account. Include an owner-only backup download. Hold keys separately. Alert on failure. Proposed retention is 14 daily, 8 weekly and 12 monthly copies subject to quota. Restore into an isolated database and verify file hashes, row counts, balanced journals and member statements before cutover.
