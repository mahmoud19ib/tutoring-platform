# Private Tutoring SaaS Platform — Architecture

**Status:** Design baseline for Phase 1 build
**Role of this document:** Senior Software Architect + Database Engineer record.
It is the contract between the domain decisions below and the two canonical
migrations in `supabase/migrations/`. If code and this document disagree, this
document (and the migrations) win until both are changed together in one review.
**No secrets, no real data** are stored in this repository's docs or migrations.

---

## 1. Product in one paragraph

A multi-tenant SaaS for independent private tutors. Each teacher owns one or
more **workspaces** (tenants). Inside a workspace a teacher runs **groups** with
recurring weekly schedules, records **attendance** per lesson, assigns
**assessments** and **videos**, and communicates through an in-app
**notification inbox**. Three human roles exist — **Teacher, Student, Parent
(guardian)** — and a single human identity (`users`) can hold different roles in
different workspaces at the same time: a student in Workspace A, a parent in
Workspace B, a teacher elsewhere. Students belong to many workspaces and many
groups; every such belonging is its own row with its own history.

Non-negotiable domain rules (encoded in the schema, not just in prose):

1. **Enrollments are never hard-deleted.** Leaving is a status + `ended_at`.
   History (attendance, attempts, progress) must remain readable after a
   student leaves a workspace or a group.
2. **Each scheduled occurrence is its own `lesson_sessions` row.** Cancelling,
   postponing, or holding a make-up lesson never mutates another occurrence.
3. **Cancelled sessions are excluded from attendance-rate denominators.**
4. **A postponed session points at its replacement** (`rescheduled_to_session_id`);
   the replacement is a new, independent session.
5. **Make-up attendance is recorded in the group actually attended**, with a
   reference back to the student's home group (`home_group_id` on the
   attendance record).
6. **Every attendance change after first recording is an edit with a reason**,
   preserved in `attendance_edits`; nothing is silently overwritten.
7. **Assessment content is versioned.** An assignment pins a specific
   `assessment_versions` snapshot and a snapshot of its target students, so
   editing an assessment later never changes what an assigned student was
   asked, or who was asked.
8. **Attempt timing is server-owned.** `started_at`, `deadline_at`, and
   `duration_seconds` are set by the server, never trusted from the client.
9. **The notification inbox is the official record.** Push / email / SMS are
   best-effort deliveries driven from `notification_outbox`; a failed delivery
   never deletes or invalidates the inbox notification.
10. **Guardian consent is required for students under 15**, recorded in
    `guardian_consents` before/with enrolment (see §10, Legal gate).

---

## 2. Architecture style — modular monolith

One deployable API, internally split into modules with hard boundaries.
Not microservices: a solo/small-team product targeting ~500 students in the
first six months does not need distributed transactions, service discovery, or
per-service databases — and must not pay that operational cost.

```
                        ┌─────────────────────────────┐
   Web (teacher)  ─────▶│                             │
   Web/PWA (parent,     │   Modular Monolith API      │
   student, iPhone      │   (single Node process)     │
   stand-in)      ─────▶│                             │
   Mobile (Expo)  ─────▶│  modules ──▶ domain services │
                        │       ──▶ repositories       │
                        │       ──▶ provider interfaces│
                        └──────┬───────────┬──────────┘
                               │           │
                        PostgreSQL    Providers (push /
                        (canonical)   video / storage /
                                      scheduler)
```

Module rules:

- A module owns its tables and its service layer. Other modules call its
  **service interface**, never its tables directly (except read-only reporting
  queries inside the `reports` module, which must be tenant-scoped).
- Cross-module side effects go through domain events consumed in-process
  (e.g. `SessionCreated` → `notifications` schedules a reminder;
  `AttemptSubmitted` → `reports` invalidates cached aggregates). In-process
  today; the event names and payloads are the seam if a queue is ever needed.
- All modules share one database and one transaction manager. A use case that
  spans modules (e.g. "create group + schedule + generate next 8 weeks of
  sessions") commits or rolls back as one transaction.

### 2.1 Modules

| Module | Owns | Responsibilities |
|---|---|---|
| `auth` | `users`, `auth_sessions` | Email **or** username login, password hashing (Argon2id / bcrypt — decided at build, hash algorithm recorded per row via the hash format itself), session/refresh-token issue & revocation, password reset via one-time links. No SMS / email / magic-link OTP login. Invitation acceptance creates/attaches an identity here. |
| `workspaces` | `workspaces`, `workspace_members`, `enrollments`, `invitations`, `student_guardians`, `guardian_consents` | Tenant lifecycle, membership & per-workspace roles, enrolment history, invitation issue/revoke/accept (hashed token, expiry, max uses, optional manual approval), guardian links & consent. |
| `groups` | `tutoring_groups`, `group_members` | Group CRUD, membership history (join/leave as status, never delete). |
| `scheduling` | `group_schedules`, `lesson_sessions` | Recurring weekly rules, materialising occurrences into `lesson_sessions`, cancel / postpone (→ new session) / make-up session creation. Owns the scheduler jobs that generate future occurrences. |
| `attendance` | `attendance_records`, `attendance_edits`, `absence_explanations`, `attendance_correction_requests` | Recording & correcting attendance, explanation/correction workflows (parent/student submit, teacher decides), attendance-rate calculation (cancelled sessions excluded). |
| `assessments` | `assessments`, `assessment_questions`, `answer_options`, `assessment_versions`, `assessment_assignments`, `assessment_assignment_students`, `assessment_attempts`, `attempt_answers` | Authoring, version snapshots, assignment to a snapshot of students, server-timed attempts, submission & grading. |
| `videos` | `videos`, `video_assignments`, `video_assignment_students`, `video_progress_events` | YouTube-backed video library, assignment, append-only progress events, derived completion. |
| `notifications` | `notifications`, `notification_outbox` | Inbox (official record), outbox with dedupe keys, scheduled reminders (lesson reminder the day before at a workspace-configurable time), delivery via the Push provider. |
| `reports` | — (read models over other modules' tables) | Teacher dashboards: attendance rates, assessment results, video completion, per-student / per-group views. Read-only, always tenant-scoped. |
| `audit` | `audit_logs` | Append-only audit trail. Every module writes through the audit service in the same transaction as the change it describes. |
| `billing` (stub) | `subscriptions` | Phase-4 room only. Table exists so tenancy/billing joins never need a retrofit; no payment logic, no provider, no checkout in the MVP. Monthly teacher subscription is the intended model when built. |

### 2.2 Request flow (every authenticated request)

1. Authenticate session → `user_id`.
2. Resolve tenant: `workspace_id` comes from the route/body, then the API
   **checks `workspace_members` for an active membership of that user in that
   workspace** and loads the role from that row. A `workspace_id` supplied by
   the client is never trusted on its own.
3. Authorise by (role in *this* workspace, permission for the action).
4. Run the use case in one transaction; write `audit_logs` in the same
   transaction for every mutating, security-relevant, or personal-data action.
5. Enqueue outbox rows in the same transaction; delivery happens after commit.

---

## 3. Identity, roles, and tenancy

- **`users` is the global identity** — one row per human, login by `email`
  (unique, nullable) **or** `username` (unique, nullable); at least one must be
  present (CHECK constraint). `password_hash` only — plaintext never stored,
  never logged.
- **Roles are per-workspace, never global.** `workspace_members.role` is one of
  `teacher | student | parent` for that workspace. There is deliberately no
  `role` column on `users`. (A future platform-operator flag, if ever needed,
  belongs in a separate table, not as a workspace role.)
- **Enrolment ≠ membership.** `workspace_members` answers "may this identity
  act in this workspace, and as what?"; `enrollments` answers "is/was this
  student enrolled for teaching purposes, and when?" — with
  `status: active | paused | completed | withdrawn` and `ended_at`. Both are
  kept; neither is hard-deleted in normal operation.
- **Parents are not students' accounts.** A parent has their own `users` row,
  a `parent` membership, and a `student_guardians` link to each child, per
  workspace. One parent → many children, across many workspaces; one student →
  many guardians.
- **Under-15 gate:** `guardian_consents` must hold a `granted` consent from a
  linked guardian for a student whose date of birth makes them under 15 in
  that workspace. Enrolment creation checks this in the `workspaces` module;
  the schema stores the evidence, the service enforces the rule.

---

## 4. Scheduling model

- `group_schedules`: one row per weekly rule — `weekday` (0=Sunday … 6=Saturday,
  CHECK-constrained), `start_time`, `end_time`, `timezone` (IANA name stored on
  the workspace and copied/overridable here), `effective_from` / `effective_to`.
  Changing a rule affects only occurrences generated after the change.
- `lesson_sessions`: the materialised occurrence — `scheduled_date`,
  `starts_at` / `ends_at` (timestamptz, computed from the rule + timezone at
  generation time), `status: scheduled | held | cancelled | postponed`.
  Generation is idempotent: a unique constraint on
  `(group_schedule_id, scheduled_date)` makes re-running the generator safe.
- **Cancel:** set `status='cancelled'`, `cancelled_at`, `cancellation_reason`.
  The row stays. Attendance-rate queries exclude cancelled sessions entirely.
- **Postpone:** mark the original `postponed`, set
  `rescheduled_to_session_id` to a **new** `lesson_sessions` row created for
  the new time (which itself points back via `rescheduled_from_session_id`).
- **Make-up:** a session in the group actually attended; attendance rows for a
  guest student carry `is_makeup = true` and `home_group_id` = the group they
  missed. Reports credit attendance to the attended session and can still trace
  it to the home group.
- Sessions snapshot their expected students implicitly through
  `attendance_records` creation: when a session is opened for attendance, one
  `not_recorded` row per current group member is created, so later membership
  changes never rewrite a past session's roster.

## 5. Attendance model

- States: `present | absent | late | excused | not_recorded` (CHECK constraint).
  `not_recorded` is the initial state, distinct from `absent`.
- First recording sets `recorded_by_user_id` / `recorded_at` on
  `attendance_records`. **Any later change** updates the record *and* inserts an
  `attendance_edits` row (`previous_status`, `new_status`, `reason` — required,
  `edited_by_user_id`). No reason, no edit: enforced by a NOT NULL + non-empty
  CHECK and by the service.
- `absence_explanations`: a parent/student explains an absence; teacher sees it
  alongside the record and may move `absent → excused` (which is itself an
  attendance edit with a reason referencing the explanation).
- `attendance_correction_requests`: a parent/student asks for a correction to a
  recorded state; `status: pending | approved | rejected`. Approval applies the
  change through the same edit path (reason = the approved request), rejection
  changes nothing. Requests never edit attendance directly.
- Attendance rate (per student/group/period) =
  attended (`present` + `late`, with `excused` reported separately) ÷ sessions
  whose status is not `cancelled` and whose attendance was recordable.
  The exact numerator policy is a reports-module constant, documented in code,
  and must keep the cancelled-exclusion rule above.

## 6. Assessments model

- Authoring tables: `assessments` (head), `assessment_questions`,
  `answer_options`. Question types are CHECK-constrained
  (`multiple_choice | true_false | short_text | numeric` for the MVP);
  auto-grading applies where an option is marked `is_correct` or an expected
  answer exists, otherwise the attempt waits for teacher grading.
- **Versions:** publishing creates an `assessment_versions` row with a
  monotonically increasing `version_number` (unique per assessment) and a full
  `snapshot` (JSONB) of questions + options + marking rules as published.
  Attempts are graded against the snapshot, never against live authoring rows.
- **Assignments:** `assessment_assignments` pins `assessment_version_id`,
  timing policy, and due window; `assessment_assignment_students` is the
  **snapshot of target students** at assignment time (later group changes do
  not add/remove assignees).
- **Attempts:** one row per student per assignment (retakes, if ever allowed,
  are a policy decision that adds an `attempt_number`, not a schema change to
  existing rows). Status enum (CHECK):
  `assigned | viewed | started | in_progress | submitted | graded | overdue_expired`.
  Server sets `started_at` on first start, computes
  `deadline_at = started_at + duration_seconds`, and expires attempts past
  deadline to `overdue_expired` (scheduler job + lazy check on read/submit).
  Late submissions past `deadline_at` are refused by the server regardless of
  client state.
- `attempt_answers` stores the chosen option and/or free answer per question,
  plus awarded marks after grading. Answers reference the snapshot's question
  identifiers (`snapshot_question_key`), so they survive authoring edits.

## 7. Videos model

- `videos`: `provider` is CHECK-constrained to `'youtube'` for the MVP,
  `external_id` (YouTube video id) + `external_url`, optional `expires_at`
  (for time-boxed/unlisted use). **No video files are hosted by this platform**
  in the MVP; the `VideoProvider` interface (§9) is the seam for a future
  provider. Treat YouTube Unlisted as suitable only for non-sensitive content.
- `video_assignments` + `video_assignment_students`: same snapshot-of-targets
  pattern as assessments.
- `video_progress_events`: **append-only** event stream per student per video —
  `opened | started | progress_25 | progress_50 | progress_75 | progress_100 | completed`,
  with `playback_seconds` and client-reported position. Completion is *derived*
  from events (highest milestone / a `completed` event), never a mutable flag a
  client can set directly. Duplicate milestone events are harmless; reports
  take the maximum reached.

## 8. Notifications model

- `notifications`: the inbox — official record, per recipient user, per
  workspace, with `type`, `title`, `body`, entity reference
  (`entity_type` / `entity_id`), `read_at`. Deleting a push never touches this.
- `notification_outbox`: delivery & scheduling queue — `dedupe_key` (unique)
  makes enqueueing idempotent (e.g. `lesson-reminder:<session_id>:<user_id>`),
  `channel: push | email | sms`, `scheduled_for`, `status:
  pending | processing | sent | failed | cancelled`, retry counters.
- **Lesson reminder:** for each upcoming session, one outbox row per recipient
  scheduled for **the day before the session at the workspace-configurable
  reminder time** (`workspaces.settings` → `lesson_reminder_time`, default
  `18:00` local to `workspaces.timezone`). Cancelling/postponing a session
  cancels/recreates its pending reminder rows in the same transaction.
- The Scheduler provider (§9) wakes the outbox processor; the Push provider
  delivers. Delivery failure retries with backoff and then rests at `failed` —
  the inbox notification remains the record of truth.

## 9. Provider interfaces (ports)

All external services sit behind interfaces in `packages/shared` (types) with
adapters in the API. Domain code never imports a vendor SDK.

| Port | MVP adapter | Future / alternative |
|---|---|---|
| `PushProvider` | Expo Push (mobile) + Web Push (PWA) | FCM/APNs direct, OneSignal |
| `VideoProvider` | YouTube (embed + metadata by `external_id`) | Vimeo, Mux, self-hosted — new `provider` value + adapter, no schema break |
| `StorageProvider` | Local disk (dev) / S3-compatible bucket (prod) for attachments (e.g. explanation evidence, exports) | Any S3-compatible store |
| `SchedulerProvider` | In-process interval runner (dev/single-instance) driving occurrence generation, attempt expiry, outbox dispatch | External cron hitting a protected endpoint, or a queue (BullMQ) — jobs are idempotent, so the trigger source is interchangeable |
| `EmailProvider` (supporting) | Console/log adapter in dev; transactional email in prod for password reset & invitations opened outside the app | Any SMTP/API vendor |

Interface rule: an adapter may fail; the domain must degrade (outbox rests at
`failed`, storage upload rejects the use case cleanly) — never silently pretend
success.

## 10. Legal / privacy gate (minors)

Students range from primary to secondary; many are minors, and Egyptian
data-protection law (PDPL No. 151/2020) plus guardian consent govern this data.

- **Before any real student data is entered:** guardian-consent flow live
  (schema: `student_guardians` + `guardian_consents`), data-minimisation
  review (collect only what teaching needs), and a retention/deletion policy
  decided and documented. This is a launch gate, not a Phase-2 nicety.
- Data minimisation in the schema: no free-form "notes about the child" fields
  beyond named, purposeful columns; dates of birth stored because the under-15
  consent rule needs them, access-limited to teacher + linked guardians.
- **No real student data is ever given to AI agents / development tools.**
  Development and testing use synthetic fixtures only.
- Erasure requests are handled as: anonymise the `users` identity fields +
  revoke sessions, while enrolment/attendance history is retained only where a
  documented legal/legitimate basis exists — the exact policy is an owner/legal
  decision recorded in `docs/legal/` before launch. The schema supports this
  (history rows reference the identity; they do not embed names).

## 11. Data-access, local development, and portability

### 11.1 Canonical store: PostgreSQL

- `supabase/migrations/0001_core_schema.sql` is **plain PostgreSQL DDL** and
  must run unchanged on vanilla Postgres and on Supabase.
- `supabase/migrations/0002_rls_policies.sql` is the **Supabase-only** layer
  (Row Level Security). The application does **not** depend on it for safety
  (see §12).

### 11.2 Local dev route: Node API + SQLite

For zero-infrastructure local development, the API can run against SQLite
through the **data-access layer**:

- Repositories are the only code that speaks SQL. Domain services call
  repository interfaces and contain all business rules, so the *same domain
  logic* runs on both stores.
- A SQLite schema is generated/maintained to mirror 0001's tables, columns,
  and CHECK constraints (SQLite supports CHECK, FKs, and unique indexes; it
  lacks `timestamptz`/JSONB — stored as ISO-8601 text / JSON text behind the
  repository layer, which is exactly why repositories exist).
- **Postgres migrations remain canonical.** SQLite is a dev convenience, never
  a deployment target, and any schema change lands in a migration first, then
  is mirrored to the SQLite builder. Divergence is a bug.
- Repository integration tests run against **both** stores in CI (Postgres via
  a container, SQLite in-process) so dialect drift is caught immediately.

### 11.3 Portability / deployment

Nothing in the design is Supabase-proprietary except the optional RLS layer:

- **Database:** any Postgres (self-hosted, Neon, RDS, Supabase…). To move:
  run the migrations, point `DATABASE_URL` at the new host, copy data with
  standard tooling (`pg_dump`/`pg_restore`). Supabase is used as "hosted
  Postgres + migrations runner", not as a framework: no Edge Functions, no
  Supabase-Auth dependency (auth is the `auth` module's own), no PostgREST
  dependency.
- **API:** a standard Node service — runs in **Docker** on any Node host
  (VPS, Fly.io, Render, a container platform). Stateless except for the DB;
  scheduler jobs are idempotent so a single instance is sufficient at MVP
  scale, and leader election is the documented step before running two.
- **Web:** static/SPA build deployable to **Cloudflare Pages** (and equally to
  any static host / the same Docker image). The iPhone experience is the
  responsive web app / PWA — a deliberate product decision, not a stopgap in
  the architecture.
- **Mobile:** Expo (React Native) for Android + iOS from the same API.
- Configuration is environment-only (`DATABASE_URL`, provider keys, public
  URLs). No secrets in the repo; no environment-specific code paths beyond
  provider adapter selection.

## 12. Security model

Defence in depth, with the **API as the primary enforcement point**:

1. **Server-side tenant checks on every request** (§2.2): membership + role
   verified in the API against `workspace_members` before any data is touched.
   The app is safe on plain Postgres with RLS disabled.
2. **RLS as a second layer on Supabase** (migration 0002): policies keyed on
   workspace membership via a helper function, so a bug or a direct
   PostgREST/DB connection still cannot cross tenants. RLS mirrors the API
   rules; where they differ, the stricter result wins and the difference is a
   bug to fix.
3. **Passwords:** Argon2id (preferred) or bcrypt; per-user salts are intrinsic
   to those formats. Login throttling and generic failure messages in `auth`.
4. **Tokens:** invitation and reset tokens are stored **hashed only**
   (`token_hash`, SHA-256), compared in constant time, single-purpose, expiring,
   revocable; the plaintext exists only in the delivered link.
5. **Sessions:** refresh tokens stored hashed (`auth_sessions.token_hash`),
   revocable per device; access tokens short-lived.
6. **Audit:** `audit_logs` is append-only at the application level (no update/
   delete code paths; on Supabase, RLS grants insert/select only to the service
   role). Entries carry actor, workspace, action, entity, and a JSONB diff —
   never passwords, tokens, or full personal records.
7. **Personal data of minors:** least-privilege roles (§3), guardian visibility
   limited to their own linked children, exports (retention/reporting) treated
   as audited actions.

## 13. Key schema decisions (summary — rationale in 0001's header)

| Decision | Choice |
|---|---|
| Primary keys | `uuid` everywhere, `gen_random_uuid()` default (pgcrypto). No sequential ids leak tenant sizes or invite enumeration. Join/lookup tables also get a uuid PK plus a unique constraint on the natural key. |
| Enums | **CHECK constraints** on `text` columns, not PG enum types — portable to the SQLite mirror, cheap to extend (a migration edits a CHECK; `ALTER TYPE` dance avoided), and self-documenting at the column. |
| Timestamps | `timestamptz`, `created_at`/`updated_at` on every mutable table; append-only tables (events, edits, audit) get `created_at` only. `updated_at` maintained by the repository layer (portable) — a trigger is a documented optional add-on, not assumed. |
| Tenant scoping | Every tenant-owned table carries `workspace_id uuid NOT NULL` with an FK to `workspaces`, and composite indexes are **tenant-first**: `(workspace_id, …)`. |
| JSONB | Used only where the shape is genuinely a snapshot/settings blob (`assessment_versions.snapshot`, `workspaces.settings`, `audit_logs.metadata`). Anything queried or constrained is a real column. |
| Deletes | Soft/status-based for enrolments, memberships, sessions, invitations (revoked), and content heads. Hard delete exists only for true accidents via operator SQL, and is itself audited out-of-band. |
| Money | `subscriptions` stub only: amounts in minor units (`amount_minor integer`) + `currency char(3)` when Phase 4 lands. No floats for money, ever. |

## 14. Monorepo layout

```
tutoring-platform/
├── apps/
│   ├── api/                 # Modular monolith (§2): src/modules/{auth,workspaces,
│   │                        #   groups,scheduling,attendance,assessments,videos,
│   │                        #   notifications,reports,audit,billing},
│   │                        #   src/providers/, src/data/ (repositories, sqlite mirror)
│   └── web/                 # Teacher dashboard + parent/student responsive web/PWA
│                            #   (React + Vite; deployed to Cloudflare Pages)
├── packages/
│   └── shared/              # Types, provider port interfaces, domain constants
│                            #   (attendance states, attempt statuses, event names)
├── supabase/
│   └── migrations/          # Canonical Postgres migrations (0001 core, 0002 RLS)
├── docs/
│   ├── ARCHITECTURE.md      # This document
│   └── legal/               # Consent, retention & deletion policy (pre-launch gate, §10)
└── docker-compose.yml       # (Build phase) Postgres + API for one-command local/prod-like runs
```

Mobile (Expo) joins as `apps/mobile/` when the mobile build starts; it consumes
the same API and `packages/shared` types — no API changes are anticipated for it.

## 15. Explicitly out of scope (MVP)

Payments/checkout (Phase 4 — schema stub only), SMS login/OTP, native iOS app
(responsive web/PWA instead), self-hosted video, multi-teacher co-teaching of
one group (a group has one owning teacher via the workspace; revisit if a real
tutor asks), public sign-up pages (access is invitation-only), and any use of
real student data in development.

## 16. Open decisions for the owner (do not assume)

1. Session-generation horizon (e.g. generate 8 weeks ahead, rolling) — default
   proposed: 8 weeks, regenerated weekly by the scheduler.
2. Attendance-rate numerator policy detail (does `excused` count in the
   denominator?) — proposed: denominator excludes `cancelled` only; `excused`
   reported as its own percentage alongside.
3. Retention period for audit logs and for withdrawn students' history, and the
   erasure procedure — legal gate, §10, before real data.
4. Whether retakes are ever allowed on assessments (schema supports adding
   `attempt_number` without breaking existing rows).

