# Heeradhan YogFit

Studio management for Heeradhan YogFit: members, families, batches, holidays, prices and who can sign in.
It is a mobile-first, bilingual (English/हिंदी) PWA built with SvelteKit on Cloudflare Workers, Neon Postgres and Better Auth (Google sign-in).

The product and its rules are described in [`docs/`](docs/SPEC.md). This build covers roadmap gates 1–2.

## Local setup

No cloud accounts are needed. Docker runs Postgres. Two small scripts, started for you by `bun run dev`, speak Neon's protocol in front of it and stand in for Google sign-in.

```sh
bun install
docker compose up -d            # Postgres on port 5433
cp .env.example .env            # then set DATABASE_URL, ORIGIN=http://localhost:5173, AUTH_PROVIDER=local
                                # and BETTER_AUTH_SECRET (any long random string)
bun scripts/migrate.ts          # apply drizzle/ migrations to DATABASE_URL
bun scripts/seed.ts --studio    # the five packages and the Morning/Evening batches
bun scripts/seed.ts --demo      # synthetic members and test logins (optional)
bun run dev
```

Open http://localhost:5173 and sign in. Pick anyone from the list: everyone in the local database is there, with no password. The page exists only on your computer and only with the local database (`scripts/local-sign-in.ts`).

Only invited emails get in. To invite yourself as the first owner, run `bun scripts/seed.ts --owner you@example.com "Your Name"`. After signing in once, `bun scripts/superadmin.ts --add you@example.com` also gives you backups, the activity log and control over other owners.

Never put real member records, the studio spreadsheet or credentials in git.

## Tests

| Command                 | What it runs                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `bun x vitest run`      | Domain rules (`*.spec.ts`), services on real Postgres (`*.int.spec.ts`) and component tests |
| `bun x playwright test` | Phone and tablet journeys against the production build, four at a time                      |
| `bun run check`         | Paraglide compile, `svelte-kit sync` and `svelte-check`                                     |
| `bun run lint`          | Prettier and ESLint                                                                         |

Integration and e2e tests need `docker compose up -d`. They create and reset their own databases. See [`docs/TESTING.md`](docs/TESTING.md) for running them side by side or one at a time.

## Changing the database

Edit `src/lib/server/db/schema.ts`, then `bun run db:generate` and `bun scripts/migrate.ts`. Commit the generated SQL in `drizzle/`.

## Deploying

`cloudflare.config.ts` lists the Worker's secrets. Production uses `AUTH_PROVIDER=google` with `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, a Neon `DATABASE_URL`, `ORIGIN` and `BETTER_AUTH_SECRET`. Run the migrations against Neon before deploying a build that needs them.
