# منصة الدروس الخاصة — Tutoring Management & Learning Platform

Multi-tenant SaaS for independent private-lesson teachers: one system, three experiences
(**Teacher / Student / Parent**), Arabic-first RTL. Built locally first; transfer to any
host later — nothing in the core is locked to a vendor. Decisions and rationale:
[DECISIONS.md](DECISIONS.md). Full product spec: [docs/PRD.md](docs/PRD.md).

## What is built (MVP, live-ready scope)

- **Phase 1 (complete):** own password auth (teacher/parent email+password, students
  username+password, NO OTP), teacher workspaces with full tenant isolation, groups with
  recurring schedules (conflict prevention), automatic lesson-session generation,
  invitations (hashed, expiring, revocable, optional manual approval) + direct student
  creation, attendance (Present/Absent/Late/Excused/Not Recorded, Mark-All-Present,
  visitor students, edits of submitted attendance require a reason and are audit-logged),
  notification inbox + scheduled lesson reminders (outbox, deduped; inbox is the official
  record, push is a stub provider behind an interface), role dashboards.
- **Phase 2 (core):** MCQ assessment builder + question bank, assignment with a frozen
  snapshot of questions/students, timed attempts with **server-side timer and grading**,
  offline-tolerant answer auto-save (local queue + sync), results for teacher/student/
  parent, per-question statistics.
- **Phase 3 (core):** videos via YouTube Unlisted links pasted by the teacher, assignment
  to groups/students, in-app access expiry, playback progress events (opened/started/
  25/50/75/100) recorded as an *approximate engagement indicator* — never proof of focus,
  and no assessment is gated on YouTube viewing.
- **Reports:** attendance rate, assessment completion, and the North Star —
  *Weekly Active Groups with Completed Attendance*.
- **Parent:** read-only multi-child view (children may be with different teachers),
  weekly summary, absence explanation / attendance-correction requests to the teacher.
- **Guardian consent:** under-15 activation requires a guardian email; consent stays
  `pending` (flagged to the teacher) until the guardian activates and consents.
- **Android:** installable PWA **and** a Capacitor Android project (`apps/android/`)
  producing a signed sideloadable APK from the same web codebase. See *Android* below.

## Run it locally (exact commands)

Requirements: Node.js 24+ (the API has **zero runtime dependencies** and runs TypeScript
directly). No accounts, no cloud, no Docker needed for the basic run.

```bash
cd ~/workspace/tutoring-platform

# 1) API + demo seed (fake data only)
cd apps/api
DATABASE_PATH=data/tutoring.db node src/seed.ts     # seed demo accounts (refused in production)
DATABASE_PATH=data/tutoring.db PORT=4000 node src/server.ts &   # API on :4000
cd ../..

# 2) Web (first time: install deps)
cd apps/web && npm install && npm run build && npx vite preview --port 5173
# open http://localhost:5173
```

Or with Docker (if Docker is available): `docker compose up --build` → web on :5173, API on :4000.

### Demo accounts (local only, fake — from the seed)

| Role | Login | Password |
|---|---|---|
| Teacher | `teacher@demo.local` | `Demo1234!` |
| Students | `student1`, `student2`, `student3` (username) | `Demo1234!` |
| Parent | `parent@demo.local` (linked to student1) | `Demo1234!` |

Try the main cycle: teacher creates a group → invite link → student activates → sessions
are generated → teacher marks attendance → teacher builds + assigns an assessment →
student attempts it (timer runs, answers auto-save) → graded instantly → parent sees the
result and the attendance.

### Tests (release gate)

```bash
cd apps/api && npm test     # domain unit tests + full integration cycle + cross-tenant isolation
cd apps/web && npm run build  # tsc + vite build must pass
```

## Android

Two routes from the **same** web codebase (DECISIONS #31–33):

1. **PWA (instant):** open the web app on the phone browser → "Add to Home Screen".
   Works on Android and iPhone.
2. **APK (Capacitor shell)** in `apps/android/` (appId `com.tutoringplatform.app`,
   name «منصة الدروس», deep links `tutoring://invite/<token>` + https App Link placeholder):

```bash
# build the web app baked with the API URL the phone can reach:
cd apps/web && VITE_API_BASE=http://10.0.2.2:4000 npm run build   # 10.0.2.2 = host from Android emulator
cd ../android && npm install && npx cap sync android
# signed release APK (keystore credentials: ANDROID_SIGNING.local.md — local only, never committed):
cd android && ./gradlew assembleRelease
# output: android/app/build/outputs/apk/release/app-release.apk  → also copied to releases/ when built here
```

**Sideload on a phone:** copy the APK to the phone → tap it → allow "Install unknown apps"
for your file manager/browser when Android asks → open «منصة الدروس». The app talks to the
API URL baked at build time: for a physical phone use your PC's LAN IP or the hosted API
URL instead of `10.0.2.2`, rebuild the web app with that `VITE_API_BASE`, `npx cap sync`,
rebuild the APK. Google Play later: `./gradlew bundleRelease` produces an AAB from this
same project (needs Mahmoud's own Play Console account).

## Repository layout

```
apps/api/        TypeScript Node modular-monolith REST API (zero runtime deps, SQLite local route)
apps/web/        React + Vite + TypeScript PWA (teacher dashboard + student + parent, RTL)
apps/android/    Capacitor shell → signed APK/AAB from the same web build
packages/shared/ Domain types + pure domain functions shared by API, web and tests
supabase/migrations/  Canonical PostgreSQL schema (0001) + Supabase RLS layer (0002)
docs/            PRD, architecture, design system, legal/privacy drafts, QA report
DECISIONS.md     Every locked + inferred decision (inferences are reversible)
HANDOFF.md       Living project handoff
DEPLOY.md        Transfer/deploy instructions (Cloudflare Pages, any Node host, Supabase)
SECURITY_REVIEW.md  Kickoff threat review + pre-launch gate (read-only security role)
VERIFICATION.md  Smoke-test evidence for this build
```

## Hard rules honoured everywhere

No real student data (seed is fake and refuses to run in production) · no secrets in the
repo (`.env.example` only) · attendance edits always carry a reason in the audit log ·
correct answers never leave the server before grading · a teacher can never read another
teacher's data (cross-tenant requests return 404, integration-tested).
