# DEPLOY.md — Transfer & deployment (decided later by Mahmoud; everything below is prepared)

The product is portable by design (DECISIONS #13–19): a static web build + a dependency-free
Node API + plain-PostgreSQL migrations. No vendor-specific service is used in core logic.

## Option A — fastest live (any Node host + static host)

1. **API** on any Node 24 host (VPS, Render, Railway, Fly.io, a home server):
   ```bash
   git clone <repo> && cd tutoring-platform/apps/api
   JWT_SECRET=<long-random> WEB_ORIGIN=https://<web-domain> PORT=4000 DATABASE_PATH=/data/tutoring.db node src/server.ts
   ```
   Or Docker: `docker build -f apps/api/Dockerfile -t tutoring-api .` from the repo root, run with a volume on `/data`.
   Set a real `JWT_SECRET`. The SQLite route is fine for the pilot scale (~500 students);
   move to Postgres (Option B) before growing past one API instance.
2. **Web** on Cloudflare Pages (or Netlify/Vercel/static nginx):
   - Build command: `cd apps/web && npm install && npm run build`, output dir `apps/web/dist`.
   - Build env: `VITE_API_BASE=https://<api-domain>` (leave empty only if the web host proxies `/api` to the API).
   - Cloudflare Pages: connect the repo, framework preset "Vite", set the two values above. Pages' free tier fits this static SPA; no Workers needed.
3. Point DNS, enable HTTPS (required for PWA install + service worker), done.

## Option B — Supabase as the Postgres host (canonical schema)

1. Create the Supabase project (Mahmoud's account, his action).
2. Run `supabase/migrations/0001_core_schema.sql` (plain Postgres — also runs on Neon/RDS/any Postgres), then `0002_rls_policies.sql` (Supabase RLS layer; defence-in-depth — the API already enforces tenant checks server-side).
3. Point the API at it: the API's data-access layer (`apps/api/src/db.ts`) is the single swap point — implement the same `all/get/run` surface over `pg` using `DATABASE_URL`, keep domain logic untouched. Until that adapter is written, Option A (SQLite file) is the runnable production route for a single instance; do NOT claim Postgres is wired before the adapter exists and is integration-tested.
4. **Egypt PDPL caution (blocking for real student data):** Supabase regions are outside Egypt. Per docs/LEGAL_PRIVACY.md, cross-border processing of minors' data needs the Egyptian data-protection lawyer's review (consent, transfer guarantees/licences) BEFORE real students are onboarded. Demo/pilot with fake data is unaffected.

## Android release

- Sideload APK: see README → Android. Signing keystore + credentials live ONLY in
  `ANDROID_SIGNING.local.md` (gitignored) on the build machine — back it up privately;
  losing it means future updates need a new key (new app identity for updates).
- Google Play: `./gradlew bundleRelease` in `apps/android/android/` → AAB; upload via
  Mahmoud's own Play Console account ($25 one-time, his action). Replace the placeholder
  App Link domain (`tutoring-platform.example` in AndroidManifest.xml) with the real
  domain and publish `/.well-known/assetlinks.json` there before enabling App Links.

## Backups (any option)

- SQLite route: copy `DATABASE_PATH` file daily (it is the whole database) + test a restore.
- Postgres route: provider snapshots/PITR per plan; export SQL weekly and keep one copy outside the provider.
- The code's permanent home is the private GitHub repo (uploaded at finish, per Mahmoud's permission).

## Rollback

Web: redeploy the previous static build (immutable assets). API: redeploy the previous
container/commit; the SQLite file / Postgres data is untouched by code deploys. Migrations
are additive in this MVP; there are no destructive migrations to reverse.
