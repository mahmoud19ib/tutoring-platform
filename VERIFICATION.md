# VERIFICATION — evidence record (2026-11-23)

## Automated tests (post-fix, final code)
- API suite: `cd apps/api && npm test` → **8 tests, 8 pass, 0 fail** (7 domain unit + 1 full-cycle integration: two-teacher tenancy isolation with cross-tenant 404s, schedule-conflict 409, invite activation, direct student creation, attendance submit + reason-gated edit, attendance rate, assessment snapshot without leaked correct flags, timed attempt graded server-side, duplicate submit idempotent, parent link + result visibility, absence explanation flow, YouTube domain validation, video progress, notifications).
- Independent QA suite: `node --test tests/qa/qa.test.ts` → **11 tests, 11 pass, 0 fail** (10 mandated edge scenarios + 1 bonus probe). Full report: `docs/QA_REPORT.md`. QA found 3 defects (D1 High, D2/D3 Medium) + 1 observation (O1); **all fixed and re-verified green** (see DECISIONS.md #34–39). QA verdict after fixes: conditional pass condition (D1) satisfied.
- Web build: `cd apps/web && npm run build` (tsc + vite) → **PASS**, dist ≈ 272 KB JS / 81 KB gzip.

## Live smoke (fresh process, 2026-11-23 04:33 UTC)
- Seed applied to a fresh SQLite DB (`src/seed.ts`, refuses NODE_ENV=production).
- `GET /api/health` → `{"ok":true}`.
- Teacher demo login (`teacher@demo.local`) → 200 with session token (now carrying token-version `tv`).
- Earlier full smoke (same day, pre-fix code): reports overview + groups endpoints returned seeded data; web preview on :5173 returned 200 and proxied /api. The complete user cycle is covered by the integration test above.

## Security gate
- Kickoff threat review + pre-launch gate in `SECURITY_REVIEW.md`. Verdict: **GO-WITH-CONDITIONS for launch with demo data only** (conditions C5 run-config + C7 owner decisions apply); **NO-GO for real student data** until C1–C4 + C6 are met and re-verified. After the gate, the builders implemented C1 (write-path tenant checks), C2 (token-version session revocation + reset-link invalidation), C4 (atomic invite activation) and C3-partial (blocklist + rate limits) — gate re-verification of those fixes is still to be scheduled by the reviewer. C6 (Postgres adapter + gate re-run on Postgres + backup restore test + retention/deletion paths) remains open by design for the transfer phase.

## Android
- Capacitor project complete in `apps/android/` (appId `com.tutoringplatform.app`, name «منصة الدروس», icons/splash, invite deep links `tutoring://invite/<token>` + https App Link placeholder, release signing wired to a local keystore whose credentials live only in gitignored `ANDROID_SIGNING.local.md`).
- `npx cap sync android` succeeded; web assets are inside the Android project.
- **APK not produced in this environment:** the Gradle daemon's local messaging fails in this sandbox across every route tried (daemon starts but its advertised loopback port refuses connections; verified with multiple Gradle user homes, detached and managed runs, manual Gradle 8.14.3 + manual SDK install). A plain Java loopback test connects fine, so this is specific to the Gradle daemon under this sandbox, not a project defect. Exact build commands for any normal machine are in `DEPLOY.md` (§Android). No APK is claimed or faked.
