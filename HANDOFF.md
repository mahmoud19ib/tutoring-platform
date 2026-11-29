# HANDOFF — Private Tutoring SaaS Platform

Updated: 2026-11-23 (build day complete; live target 2026-11-24)

## Goal & scope
Real product, built locally (no deployment yet): multi-tenant tutoring SaaS, Teacher/Student/Parent, Arabic-first RTL PWA + Capacitor Android project, Phase 1 complete + Phase 2 core + Phase 3 core + reports/KPIs. Mahmoud's orders: start immediately, never ask questions, infer and record in DECISIONS.md, code on this computer, transfer later.

## Locked decisions
See DECISIONS.md (product #1–12, tech #13–19, inferences #20–30, Android #31–33, post-gate fixes #34–39). Stack: React+Vite+TS web/PWA; zero-dependency TypeScript Node API (modular monolith) on SQLite locally via node:sqlite; PostgreSQL canonical via supabase/migrations (0001 schema, 0002 RLS layer); own scrypt password auth (students = username+password); Capacitor Android shell, appId com.tutoringplatform.app.

## Final state (verified 2026-11-23 — full evidence in VERIFICATION.md)
- API tests **8/8 pass**; independent QA suite **11/11 pass**; web build **passes**.
- Live smoke on the final code: fresh seed → API health OK → teacher demo login 200.
- QA found D1 (High) / D2 / D3 (Medium) + O1 — **all fixed**, suites re-run green. Decisions #34–39 record the fixes (atomic invite activation, processing-time reminder recipients, video-progress assignment check, write-path tenant checks, token-version session revocation, password blocklist + rate limits).
- Security pre-launch gate: **GO-WITH-CONDITIONS for demo-data launch only**; NO-GO for real student data until C1–C4 + C6 are met and re-verified (C1/C2/C4 + C3-partial implemented after the gate; reviewer re-verification pending). Full text: SECURITY_REVIEW.md.
- Android: Capacitor project complete and synced (`apps/android/`), keystore generated, signing wired. **APK not built in this sandbox** — the Gradle daemon's loopback messaging fails here across every route tried; exact build commands are in DEPLOY.md/README. Do not claim an APK exists.
- Team docs: docs/PRD.md, docs/ARCHITECTURE.md, docs/DESIGN_SYSTEM.md, docs/LEGAL_PRIVACY.md + Arabic legal drafts (DRAFT — Egyptian data-protection lawyer required before real student data), docs/QA_REPORT.md, SECURITY_REVIEW.md, PROJECT_STATUS.md.

## Key files
- DECISIONS.md — every locked/inferred decision (inferences reversible by Mahmoud).
- README.md — exact run commands + demo accounts. DEPLOY.md — Cloudflare/Supabase/any-host transfer + Android build + Play AAB notes.
- apps/api/src/server.ts — the API (modules as sections). apps/api/src/db.ts — the ONLY data-access swap point for Postgres.
- ANDROID_SIGNING.local.md (gitignored, build machine only) — keystore credentials. NEVER commit/upload.

## Do not retry
- sdkmanager through the sandbox proxy fails (Java tunneling) — SDK components were curl-fetched from dl.google.com.
- Gradle daemon builds in this sandbox fail ("Could not receive a message from the daemon"; advertised loopback port refuses connections) — build the APK on any normal machine with the DEPLOY.md commands instead.
- Do NOT run the seed with NODE_ENV=production (it refuses anyway). Do NOT upload the keystore or ANDROID_SIGNING.local.md anywhere.

## Open items / blockers
- Postgres driver adapter (db.ts surface over `pg`) — documented swap, not yet implemented; SQLite is the runnable route for a single instance (DEPLOY.md Option B step 3 — do not claim otherwise). Security condition C6 also requires the gate re-run on Postgres + a backup restore test + retention/deletion paths before real data.
- Egyptian PDPL lawyer review of the legal drafts — blocking ONLY for real student data, not for the demo/pilot.
- Owner decisions (security C7): score-in-notification-body, 7-day/30-use student invite defaults, MFA on hosting/DB operator accounts.
- Demo launch config (security C5): run with NODE_ENV=production, a real unique JWT_SECRET, WEB_ORIGIN set to the real origin, over HTTPS.
- GitHub upload: ATTEMPTED 2026-11-23 — repo does not exist; gh CLI unauthenticated; MCP create_repository approval expired unperformed. Local commit 08928b6 is push-ready with origin set. Remaining step: Mahmoud creates the empty PRIVATE repo mahmoud19ib/tutoring-platform (or approves creation), then `git push -u origin main` + read-back.

## Exact next step
On Mahmoud's return: (1) pick the transfer host per DEPLOY.md and run the C5 config; (2) build the APK on a normal machine (5 commands in README §Android); (3) before ANY real student data — lawyer review, Postgres adapter (C6), security re-verification of the post-gate fixes.
