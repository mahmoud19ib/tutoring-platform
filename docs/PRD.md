# Product Requirements Document — Private Tutoring SaaS Platform

| Field | Value |
|---|---|
| Product | Private Tutoring Management & Learning SaaS (working name — TBD by owner) |
| Owner / Product Owner | Mahmoud Nour — PM Proxy acting as owner for this build |
| Version | 1.0 — Build PRD for live release |
| Date | 2026-11-23 |
| Target live date | 2026-11-24 |
| Status | Approved scope — settled decisions, do not re-litigate |
| Language of this document | English, with Arabic UI terms where they will appear in product |

> **Demo data only:** All names, groups, and examples in this document are fake demo examples. No real student data is used in development, testing, or documentation.

---

## 1. Product Definition

### 1.1 What this product is

A **multi-tenant Tutoring Management & Learning SaaS for independent private-lesson teachers** (معلمين الدروس الخصوصية). One system serves three roles — **Teacher (المعلم)**, **Student (الطالب)**, and **Parent (ولي الأمر)** — inside isolated teacher workspaces.

Each teacher gets their own workspace: their groups, students, schedule, attendance, assessments, videos, and reports. A student or parent interacts with one or more teacher workspaces through a single identity/account, without data leaking between teachers.

The product replaces the teacher's paper notebook, scattered WhatsApp messages, and ad-hoc spreadsheets with one reliable system for:

1. Organising groups and recurring lesson schedules
2. Generating and managing individual lesson sessions
3. Recording attendance accurately and auditably
4. Creating, assigning, and auto-grading assessments
5. Sharing lesson videos with controlled, expiring access
6. Giving parents a clear, read-only view of their own children only
7. Showing the teacher simple, trustworthy reports and KPIs

### 1.2 What this product is NOT

- **Not a school ERP.** No school-wide administration, no staff HR, no transport, no accounting, no government reporting.
- **Not a payments platform in MVP.** No fees, invoices, subscriptions billing, or payment collection in this build (see §4.2).
- **Not a video host.** Videos live on YouTube Unlisted; this product controls assignment, access window, and progress events only.
- **Not a proctoring / focus-detection tool.** No claims about student attention, focus, tab-switching, or identity verification during video playback or assessments beyond what the server can actually verify (see §7.3).
- **Not a public marketplace.** No teacher discovery, no public profiles, no student self-enrolment into a teacher's workspace without that teacher's invitation / approval.

### 1.3 Market and users

- **Geography / language:** Egypt first. **Arabic-first, RTL by default**, with an English (EN) toggle. All primary UI labels, empty states, and notifications must be complete in Arabic; English is a full parallel locale, not a partial translation.
- **Student range:** Primary through secondary (المرحلة الابتدائية → الثانوية). This range drives the account model: young students may not hold their own credentials (see §3.3).
- **Buyers / users:** Independent private-lesson teachers working alone or with a small personal following — not institutions.
- **Scale target:** ~**500 students total across the platform within 6 months** of launch. Design for correctness, isolation, and auditability at this scale; do not over-engineer for millions, and do not cut corners that would break at 500.

### 1.4 Business model (settled — future, not MVP)

- The **teacher pays a future monthly subscription** for their workspace.
- **No payments, fees, billing, trials billing logic, or fee tracking are built in MVP.** Data model may leave room for a future subscription entity (Phase 4, §10), but no payment UI, no payment provider integration, and no fee fields are exposed in this build.
- Students and parents never pay through the platform in MVP.

### 1.5 Core domain rules (settled — normative for all stories)

These rules override any conflicting interpretation in any screen, API, or report:

1. **Group ≠ Lesson Session.** A *Group* (مجموعة) is a standing roster + recurring schedule. A *Lesson Session* (حصة) is one concrete occurrence on a date/time. Sessions are generated from the schedule but then live independently: editing, cancelling, or postponing one session never rewrites the group schedule or other sessions.
2. **Cancelled sessions are excluded** from attendance-rate denominators and numerators (see §9). They are retained in history and audit log, marked `Cancelled`.
3. **Postponed → new session.** Postponing does not mutate the original session's date in place. The original is marked `Postponed` (terminal for that occurrence) and a **new session** is created at the new date/time, linked to the original.
4. **Make-up attendance:** A student who attends a make-up lesson in a *different* group is recorded as attending **in the group actually attended** for that session. Their **home group is kept unchanged** — make-up attendance does not transfer enrolment.
5. **Attendance states (حالات الحضور)** — exactly five: `Present (حاضر)`, `Absent (غائب)`, `Late (متأخر)`, `Excused (غياب بعذر)`, `Not Recorded (لم يُسجَّل)`. No other states in MVP.
6. **One identity, many enrolments.** One person identity can be a student in **multiple groups** and with **multiple teachers**. Each (student × teacher workspace) pairing is a **separate enrolment** with its own groups, attendance, and assessment history. History is **preserved** when an enrolment ends — never deleted or merged into another teacher's enrolment.
7. **Parent is read-only.** A parent (ولي أمر) can view only their **own children**, can have **multiple children**, and those children may be with **different teachers**. A parent can **send** two things only: an **absence explanation (تبرير غياب)** and a **correction request (طلب تصحيح)**. A parent cannot edit attendance, grades, rosters, or any teacher data directly.
8. **Audit log for all important events.** Creation, invitation, activation, attendance submission and edit, assessment lifecycle transitions, grading, video assignment and access changes, parent submissions, and permission-relevant changes are audit-logged with actor, timestamp (server time), entity, and before/after where applicable. **Attendance edits require a reason (سبب التعديل)** — an edit without a reason is rejected.
9. **Assessments — Deadline ≠ Duration.** *Deadline* (الموعد النهائي) is the wall-clock time by which an attempt must be submitted. *Duration* (مدة الاختبار) is the allowed elapsed time once an attempt starts. Both are enforced **server-side**. See §7.2 for the full state model.
10. **Assessment snapshots.** At assignment time the system snapshots (a) the **assigned student set** and (b) the **question version** used. Later edits to the question bank or roster do not retroactively change an already-assigned assessment.
11. **Schedule-conflict prevention.** The system prevents creating overlapping sessions for the same teacher, and warns/prevents double-booking a student across that teacher's groups at the same time (see US-02 acceptance criteria for exact behaviour).
12. **Invitations.** Student accounts are created **by teacher invitation only**. Invite links are **expiring and revocable**. A teacher may optionally require **manual join approval** after activation. **No OTP** anywhere in MVP. Authentication is **password-based** only (see §3.3).

---

## 2. Tenancy and Identity Model

### 2.1 Tenancy

- Top-level tenant = **Teacher Workspace** (مساحة عمل المعلم). All groups, sessions, enrolments, assessments, videos, and reports are scoped to exactly one workspace.
- No cross-workspace visibility: Teacher A cannot see Teacher B's students, groups, results, or reports — even if they share the same student person.
- Platform-level administration (if any in MVP) is limited to operational support and must be audit-logged; it does not grant silent access to student content.

### 2.2 Identity vs. enrolment

| Concept | Meaning |
|---|---|
| **Identity / Account** | The login-holding person (or parent-managed child profile). One identity can hold one role per context; a person who is a parent and also a student uses separate role contexts as designed in auth. |
| **Enrolment** | Identity × Workspace pairing. Carries: home group(s) in that workspace, attendance history, assessment assignments/results, video assignments — all scoped to that teacher only. |
| **Parent–Child Link** | Explicit link from a parent identity to a child identity. A parent sees data only through their linked children, and only the enrolment slices for those children. |

### 2.3 Authentication (settled)

| Actor | Credential |
|---|---|
| Teacher | Email + password |
| Parent | Email + password |
| Older student | Username + password (teacher/workspace-scoped username uniqueness as implemented by Architect) |
| Young student | **No independent login in MVP.** Managed via the parent account; the parent views the child's data. Age/grade threshold for "older" vs "young" is a workspace/teacher setting with a sensible default set by the teacher at invitation time — the teacher decides at invite whether the student gets own credentials or is parent-managed. |

- **No OTP** — no SMS, email, or magic-link one-time codes for sign-in.
- **One-time links are allowed for exactly two purposes:** (1) **invite activation** (set password / activate account from an invitation), and (2) **password reset**. These links are single-use, expiring, and revocable where applicable (invites).
- Sessions, password hashing, rate-limiting, and lockout behaviour follow the Security review (§11 checklist). Passwords are never stored or logged in plaintext.

---

## 3. Personas

### 3.1 Persona A — The Teacher (المعلم) — *primary, paying (future)*

**Demo example:** "أستاذ كريم" — teaches mathematics to secondary students, runs 6 groups across the week from a small centre and online, ~90 students total.

- **Goals:** Know who attended, who is falling behind, and who hasn't done the assessment — without chasing paper lists. Keep parents informed without endless phone calls.
- **Jobs:** Create groups and schedules; invite students; take attendance in under two minutes per session; build a quiz from a question bank in minutes; assign a video after the lesson; check weekly reports.
- **Pain points today:** Paper attendance lost or illegible; parents dispute absence records; re-typing the same quiz questions; no proof of who watched / attempted what.
- **Tech comfort:** Smartphone-first, Arabic UI, intermittent connectivity. Needs large tap targets, RTL-correct layouts, and forgiving flows (drafts, auto-save).
- **Permissions:** Full control inside own workspace only.

### 3.2 Persona B — The Older Student (الطالب) — *self-login*

**Demo example:** "يوسف" — secondary student, in two groups with two different teachers on the platform (maths with one teacher, physics with another).

- **Goals:** See today's lessons, open the assigned video before it expires, start an assessment knowing exactly how much time is left, see own results.
- **Jobs:** Activate account from invite link; sign in with username + password; view schedule, videos, assessments; complete a timed attempt even if connection drops briefly (local auto-save + sync, §7.2).
- **Constraints:** May share a device with siblings; must never see another student's data, including siblings' or classmates'.
- **Permissions:** Read own enrolments only; write only own assessment attempts and own video progress events (system-generated).

### 3.3 Persona C — The Young Student (الطالب الصغير) — *parent-managed*

**Demo example:** "ليلى" — primary student, no own login; her mother holds the parent account.

- **Goals (via parent):** Attendance and results visible to the parent; no credential burden on the child.
- **Jobs:** None directly in-app in MVP. All visibility flows through Persona D.
- **Permissions:** No independent account actions in MVP.

### 3.4 Persona D — The Parent (ولي أمر) — *read-only + two sends*

**Demo example:** "أم ليلى ويوسف" — two children, with different teachers. Wants one login to check both.

- **Goals:** Confirm attendance after each lesson; explain an absence with a reason; flag a suspected mistake (e.g., marked absent while present) and have the teacher resolve it; see assessment results and video completion for own children only.
- **Jobs:** Sign in with email + password; switch between children; view attendance / results / assigned videos per child per teacher; submit absence explanation; submit correction request.
- **Hard limits:** Cannot edit any record; cannot see any child not linked to them; cannot see other students in a group (no class lists, no other students' results or rankings by name).
- **Permissions:** Read-only on linked children + create-only on absence explanations and correction requests addressed to the relevant teacher.

### 3.5 Supporting role — Platform Support / Admin (operational only)

- Not a product persona for MVP features. Exists only for account recovery escalation, abuse handling, and operational health. Any support access to workspace data must be audit-logged and is out of scope for new UI in this build beyond what operations strictly requires.

---

## 4. Scope

### 4.1 In scope — this build (live 2026-11-24)

This build delivers, end-to-end and usable by real teachers/students/parents:

**Phase 1 — Complete**
- Teacher workspace creation and teacher email+password auth; parent email+password auth; older-student username+password auth; young-student parent-managed mode; invite activation and password reset via one-time links; EN toggle over Arabic-first RTL UI.
- Groups CRUD with recurring schedule; session generation; single-session edit / cancel / postpone (→ new session); schedule-conflict prevention.
- Student invitation flow: expiring, revocable invite links; optional manual join approval; enrolment model (multi-group, multi-teacher, history preserved).
- Attendance: take / submit per session, all five states, edit with mandatory reason, make-up attendance in attended group, audit log.
- Parent view: linked children only (multi-child, multi-teacher), attendance / results / videos per child; absence explanation submission; correction request submission; teacher receives and resolves both.
- Audit log for all important events (teacher-visible for own workspace events relevant to them; full log retained server-side).

**Phase 2 — Core**
- MCQ question builder (single-correct-answer MCQ at minimum for core; question model must not block later types — see Phase 4 room, §10).
- Question bank basics: create, edit, list/search own bank, reuse questions across assessments, versioning sufficient to support assignment snapshots.
- Assessment creation and assignment to group(s) / individual students, with snapshot of assigned students + question version.
- Timed student attempt: server-side timer, server-side grading (auto-grade for MCQ), full attempt state machine (§7.2), client local auto-save + sync.
- Results for all roles: student sees own result; parent sees linked child's result; teacher sees per-student and per-assessment results.
- Per-question statistics basics: attempts count, correct count / % correct per question for the teacher.

**Phase 3 — Core**
- Video assignment by **pasting a YouTube Unlisted link** (teacher-provided URL only; no upload, no YouTube search integration in core).
- Assign video to group(s) / individual students; **in-app access expiry** (video accessible in-app only until a teacher-set expiry; after expiry the in-app access is revoked — see honesty note in §7.3).
- Playback progress events at **25% / 50% / 75% / 100%** recorded per student per assignment.
- **No assessment gating on YouTube** (watching a video does not unlock/block an assessment in this build) and **no focus/attention claims** of any kind.

**Reports / KPIs — Basics**
- Attendance rate (formula §9), assessment completion, and the North Star metric (Weekly Active Groups with Completed Attendance, §9) — visible to the teacher for own workspace; computed from real session/attendance/assessment data, cancelled sessions excluded as specified.

### 4.2 Out of scope — this build

Explicitly **not** in this build, and must not be partially shipped in a misleading form:

- Payments, fees, invoicing, subscription billing, payment providers, fee reminders — **all out** (future business model only).
- OTP of any kind; SMS sending; WhatsApp integration / automated WhatsApp messages.
- Video uploading/hosting, video editing, downloading controls beyond what YouTube itself provides, DRM.
- Assessment gating on video watch; focus / attention / proctoring detection; plagiarism detection.
- Non-MCQ question types as a *graded core flow* (data model leaves room; UI/grading for other types is Phase 4 — if a type is not fully graded server-side, it is not offered).
- School ERP features: multi-branch school admin, staff management, transport, accounting, ministry reporting.
- Public marketplace, teacher discovery, public profiles, advertising.
- Native mobile apps (MVP is responsive web; iPhone users are served by the responsive web app).
- Parent-initiated direct messaging / chat with teachers (only the two structured sends: absence explanation + correction request).
- Student-to-student anything: no chat, no leaderboards naming other students, no peer visibility.
- Bulk import (CSV/Excel) of students/questions — unless already part of Phase 1 complete scope as delivered; not a promise of this build's delta.
- Offline full mode (only the assessment attempt's local auto-save + sync resilience in §7.2 is in scope).

### 4.3 Phase 4 — out, except data-model room

Phase 4 features are **not built**, but the data model and APIs must not foreclose them: additional question types, subscription/billing entities, richer analytics, video-provider abstraction beyond YouTube (a replaceable video-provider field/layer, not a second integration), and notification channels beyond in-app. "Room" means: no hard-coded single-type assumptions in question storage, no payment-hostile schema choices, and a provider field on video assignments. It does **not** mean stub UIs, placeholder screens, or dead buttons in the live build.

---

## 5. User Stories with Acceptance Criteria

Conventions: "Teacher/Student/Parent" = the authenticated role. All timestamps are server time. All list views are workspace-scoped. Arabic label given where the UI term is user-facing. Every story's acceptance criteria (AC) are testable as written.

---

### US-01 — Create a Group with a Recurring Schedule

**As a** Teacher, **I want** to create a group (مجموعة) with a recurring weekly schedule, **so that** my standing lessons are organised in one place.

**AC:**
1. Teacher can create a group with at minimum: name, subject/level label (free text or list as implemented), and a recurring schedule (one or more weekday + start time + duration slots).
2. The group is created inside the teacher's workspace only; no other teacher can view or edit it.
3. Creating a group does **not** by itself create attendance records; sessions are handled by US-02.
4. Teacher can edit group name/details and the recurring schedule; schedule edits affect only **future generated sessions** per US-02 AC-5, never past sessions.
5. Teacher can archive/deactivate a group: it disappears from active lists and session generation stops, but historical sessions, attendance, and results remain readable in history/reports.
6. Validation errors are shown in the active locale (Arabic default / EN toggle) and do not create a partial group.
7. Group creation is audit-logged (actor, timestamp, group id).

---

### US-02 — Generate Lesson Sessions from the Schedule

**As a** Teacher, **I want** sessions (حصص) to be generated from my group's recurring schedule, **so that** I have a concrete lesson list to take attendance against without creating each lesson by hand.

**AC:**
1. Given a group with a recurring schedule and a generation window (as defined in the UI — e.g., term/range), the system generates one independent session per scheduled occurrence in that window, each with date, start time, duration, and status `Scheduled`.
2. Generated sessions are **independent records**: editing, cancelling, or postponing one session does not change any other session or the group schedule.
3. **Conflict prevention:** generation (and manual session creation) is blocked for any occurrence that overlaps an existing non-cancelled session **for the same teacher**, with a clear message identifying the conflicting session (group, date, time). Cancelled sessions do not block.
4. **Student double-booking:** if a student enrolled in the group is already in another of the same teacher's sessions overlapping that time, the system warns the teacher with the student's name and conflicting group before confirming; behaviour (block vs. warn-and-confirm) is consistent everywhere this check appears.
5. Regenerating / extending the window never duplicates an occurrence that already exists (idempotent by group + date + start time) and never resurrects a cancelled or postponed original.
6. Teacher can create a one-off session manually (outside the schedule) with the same conflict checks.
7. **Cancel:** teacher can cancel a single session (with optional reason); status becomes `Cancelled`; it is excluded from attendance-rate calculations (§9) and cannot receive attendance submission (any prior draft is voided; submitted attendance on a later-cancelled session is retained in audit/history but excluded from rates, and the UI states this).
8. **Postpone:** teacher postpones by choosing a new date/time; the original becomes `Postponed`, a **new** session is created at the new time (conflict-checked, linked to the original), and students/parents see the new session — not a silently moved original.
9. Session generation, cancel, and postpone actions are audit-logged.

---

### US-03 — Invite a Student (and Activate the Account)

**As a** Teacher, **I want** to invite a student into my workspace, **so that** the student (or their parent) can activate an account and be enrolled in my group(s).

**AC:**
1. Teacher invites by entering the student's identifying details required by the flow (name + parent contact / student contact as per the invite form) and selecting: target group(s), and account mode — **own credentials (older student: username + password)** or **parent-managed (young student)**.
2. The system issues a **single invite link** that is: unique per invitation, **expiring** (expiry shown to the teacher), and **revocable** by the teacher at any time before activation. A revoked or expired link shows a clear "link no longer valid" page and offers no account creation.
3. Opening a valid link starts **one-time activation**: the activator (student or parent, per mode) sets a password and confirms the child's/student's details. The link cannot be reused after successful activation.
4. On activation, the system creates/finds the person's **identity** and creates a **separate enrolment in this teacher's workspace**, enrolled into the selected group(s) as the student's home group(s). If the same person already has an identity (e.g., another teacher's student, or a sibling-linked parent), the flow links to that identity — it never creates a duplicate person for the same activator and never exposes the other teacher's data during the flow.
5. **Optional manual approval:** if the teacher has enabled manual join approval, an activated enrolment lands in `Pending Approval`; the student/parent sees a clear pending state and has **no access** to group content until the teacher approves. Teacher can approve or reject (rejection ends the enrolment request, is audit-logged, and the activator is informed in-app/on next visit — no SMS/OTP).
6. Teacher can see invitation states in one list: `Sent / Activated / Pending Approval / Approved / Expired / Revoked / Rejected`, can resend (issues a **new** link, invalidating the old), and can revoke.
7. **No OTP** is requested at any step. Password rules and errors are shown in the active locale.
8. Parent-managed mode: no student credentials are created; the parent account gains a Parent–Child Link to the child, and the child appears in the parent's view (US-06) after any required approval.
9. Invitation issue, activation, approval, rejection, revocation, and resend are all audit-logged.

---

### US-04 — Submit Attendance for a Session

**As a** Teacher, **I want** to record attendance (تسجيل الحضور) for a specific session quickly, **so that** students and parents see an accurate record and my reports are trustworthy.

**AC:**
1. Teacher opens a `Scheduled` (or due) session and sees its roster: students whose home group is this session's group, each defaulting to `Not Recorded (لم يُسجَّل)`.
2. Teacher can set each student to exactly one of: `Present`, `Absent`, `Late`, `Excused`. Teacher can mark-all-Present and then adjust exceptions.
3. **Make-up:** teacher can add a student from another of the teacher's groups (or another enrolled student in the workspace) to this session's attendance as a make-up attendee; the record is stored **against the group actually attended (this session's group)**, and the student's home group is **unchanged** everywhere (roster, reports grouping defaults, parent view labelling shows the attended session's group for that record).
4. On submit, the session's attendance is marked **Completed** (اكتمل تسجيل الحضور) with submitted-by and server timestamp; the session then counts toward the North Star (§9) for that week.
5. Submitting with some students still `Not Recorded` is either blocked with those students highlighted, or explicitly confirmed by the teacher as intentional — behaviour is one consistent rule, stated in the UI before submit. (Chosen rule must be identical in QA test and live build.)
6. A `Cancelled` session cannot be submitted. A `Postponed` original cannot be submitted (its replacement session can).
7. After submission, the student (own view) and parent (linked-child view) see the recorded state for that session; they cannot change it.
8. Submission is audit-logged with the full per-student states.

---

### US-05 — Edit Attendance (with Reason) and Handle Corrections

**As a** Teacher, **I want** to correct an attendance record when a mistake was made, **so that** the record is fixed without losing accountability for the change.

**AC:**
1. Teacher can edit any submitted attendance entry (change state, add/remove make-up attendee) **only by providing a reason (سبب التعديل)** — empty reason = save rejected with a clear error.
2. Every edit writes an audit entry: actor, server timestamp, session, student, **old state → new state**, and the reason verbatim.
3. Edited values are what reports, student view, and parent view show (current truth), while the audit log preserves the history. The parent/student view may show an "updated" indicator with the update time (without exposing internal audit details beyond the corrected record).
4. **Correction requests from parents (US-06)** appear in the teacher's inbox/list linked to the exact session + student. Teacher resolves by either (a) editing attendance (reason pre-filled/referencing the request) → request marked `Resolved — Corrected`, or (b) declining with a short note → `Resolved — Not Corrected`. Both outcomes are visible to the requesting parent.
5. No other role can edit attendance. Parents and students have no edit control rendered at all (not merely disabled).

---

### US-06 — Parent Views Children; Absence Alert, Explanation, and Correction Request

**As a** Parent, **I want** to see my children's attendance and results across their teachers in one login, and to explain an absence or flag a mistake, **so that** I stay informed without calling the teacher for every lesson.

**Parent view AC:**
1. After sign-in (email + password), the parent sees **only their linked children**. A parent with children under different teachers sees each child with their teacher(s) clearly labelled; no data from one teacher's workspace leaks into another's section beyond the child's own records.
2. Per child, the parent can view: upcoming/past sessions with attendance states, assessment assignments and results (own child only), and assigned videos with expiry and progress state.
3. The parent sees **no** other student: no group rosters, no classmates' names, results, or averages presented per-student. (An anonymised group average, if shown at all, must not be reverse-identifiable for small groups — default: do not show in this build unless already approved in Phase 1.)
4. Parent UI is read-only: no edit/delete controls for attendance, results, rosters, or schedules anywhere.

**Absence — alert & explanation AC:**
5. When a linked child is marked `Absent` (or `Late`, if the product surfaces it the same way) for a session, the parent sees an **in-app absence alert/notice** for that session on next view (in-app only in this build — no SMS/WhatsApp promise).
6. From that session, the parent can submit an **absence explanation (تبرير غياب)**: free-text reason (+ optional category if implemented), attached to that child + session + teacher enrolment. Submitting does **not** change the attendance state.
7. The teacher sees the explanation alongside the attendance record and may, at their discretion, edit the state to `Excused` via US-05 (with reason). The parent then sees the updated state. Explanation submission is audit-logged; the explanation text is visible only to that teacher and that parent.

**Correction request AC:**
8. For any attendance record of a linked child, the parent can submit a **correction request (طلب تصحيح)** describing the suspected error. It is routed only to the teacher who owns that session.
9. The parent sees the request status: `Submitted / Resolved — Corrected / Resolved — Not Corrected` (with teacher note where provided, per US-05 AC-4).
10. A parent cannot submit explanations/requests for a child not linked to them, or for another teacher's session of the same child — the UI offers only valid targets and the server rejects invalid ones.

---

### US-07 — Build an Assessment: MCQ Builder and Question Bank Basics

**As a** Teacher, **I want** to build MCQ questions once and reuse them from a question bank (بنك الأسئلة), **so that** creating a new assessment takes minutes, not re-typing.

**AC:**
1. Teacher can create an MCQ question with: question text, a set of answer options (minimum as enforced by the builder, ≥ 3 recommended), **exactly one correct option** designated, optional marks/weight if supported by the core model (if marks exist, they are shown consistently in builder, attempt, and results), and optional topic/tag for bank organisation.
2. Validation: a question cannot be saved to the bank in a usable state without text, options, and a designated correct answer; incomplete questions are saved only as clearly-marked drafts (if drafts are supported) and cannot be assigned.
3. **Question bank basics:** teacher can list, search/filter (by text/tag as implemented), edit, and archive own questions. The bank is workspace-scoped — no other teacher's questions are visible or reusable.
4. Editing a bank question creates/updates its **version**. Questions already snapshotted into an assigned assessment are **unaffected** by later bank edits (US-08 AC-3).
5. Teacher can assemble an assessment (اختبار / تقييم) by selecting questions from the bank and/or creating new ones inline (which are added to the bank), ordering them, and setting assessment title/instructions.
6. Teacher sets, distinctly: **Duration (مدة الاختبار)** — allowed time once started, and **Deadline (الموعد النهائي)** — latest wall-clock submit time, plus the availability/opening rule as implemented (e.g., available-from time if present). The UI labels these as different concepts with different Arabic labels and helper text; they are never merged into one field.
7. Assessment can be saved as draft (not visible to students) and previewed as a student would see it (without recording an attempt).
8. Builder and bank actions that affect assigned content are audit-logged (create/edit/archive question; create/edit assessment).

---

### US-08 — Assign an Assessment

**As a** Teacher, **I want** to assign an assessment to groups or individual students, **so that** exactly the intended students receive exactly the version I approved.

**AC:**
1. Teacher assigns to: one or more groups (all current home-group members), and/or individually selected students in the workspace, or a combination. The assignment UI shows the resolved student count before confirming.
2. At confirm, the system **snapshots**: (a) the **assigned student set** (identities + enrolments) and (b) the **question version** of every question in the assessment. The snapshot is immutable for that assignment.
3. After assignment: students who later join the group do **not** automatically receive this assignment; students who leave the group **retain** the assignment if they were in the snapshot (teacher may manually revoke an individual assignment before the student starts, which is audit-logged). Bank/roster edits do not alter the snapshot.
4. Each assigned student gets an assessment entry in state `Assigned` (§7.2), visible in student view (and parent view for linked children) with deadline and duration clearly shown.
5. Teacher can see per-assignment status counts (Assigned / Viewed / In Progress / Submitted / Graded / Overdue-Expired) and the per-student list behind each count.
6. Re-assigning the same assessment creates a distinct assignment instance (own snapshot, own deadline/duration if changed) — it does not mutate the earlier instance or its results.
7. Assignment creation, individual revocation, and any deadline change **before** any attempt starts are audit-logged. Deadline/duration cannot be silently changed for attempts already `In Progress` — any teacher action there follows one explicit, UI-stated rule and is audit-logged.

---

### US-09 — Take a Timed Assessment Attempt (Student)

**As a** Student, **I want** to take an assigned assessment with a clear timer and safe auto-save, **so that** my answers are graded fairly on what I actually submitted.

**State machine (normative — see also §7.2):**
`Assigned → Viewed → Started → In Progress → Submitted → Graded`, with `Overdue / Expired` as the terminal state when deadline or duration enforcement closes an unsubmitted attempt. Auto-graded MCQ attempts may pass from `Submitted → Graded` immediately on submission.

**AC:**
1. Opening the assignment (before starting) moves it to `Viewed` and shows: instructions, number of questions, **Duration**, and **Deadline** — before any timer runs. Starting requires an explicit "Start" action; viewing never starts the timer.
2. On Start, the server records the start time and computes the **effective end** = the earlier of (start + Duration) and Deadline. The countdown shown to the student is derived from server time; client clock manipulation does not extend the attempt.
3. During the attempt, the student answers MCQs (select/change answers; navigate questions if the assessment allows free navigation as configured — one consistent rule, stated before Start).
4. **Local auto-save + sync:** answers are auto-saved **locally on the client** as the student works and **synced to the server** whenever connectivity allows. If the connection drops, the student can continue answering, sees a clear "offline / syncing" indicator, and on reconnect the latest answers sync without loss or duplication. If the attempt's effective end passes while offline, server enforcement on reconnect/submit applies §7.2 rules — the UI must not promise that offline time extends the attempt.
5. On Submit (student-confirmed), the attempt moves to `Submitted` with the server receive time; late submission beyond the effective end is rejected or auto-closed per §7.2 (one rule, enforced server-side, stated in UI before Start).
6. When Duration elapses or Deadline passes with an attempt `In Progress`, the server **auto-closes** it: answers as last synced are taken as the submission (state → `Submitted` then `Graded` for auto-grading, flagged "auto-submitted"), or, if no answers were ever synced, the attempt becomes `Overdue / Expired` with no score — the exact branch is determined by whether any synced answers exist, and is visible to the teacher in results.
7. **Server-side grading:** MCQ grading runs on the server against the snapshotted correct answers. The client never receives correct answers before grading, and a tampered client cannot alter its score — verified by QA/Security test (§11).
8. After grading, the student sees own result (score + per-question correctness as per the teacher's result-visibility setting if implemented; default for core: score and per-question outcome after grading). A student can never see another student's attempt or result.
9. A graded attempt cannot be retaken unless the teacher creates a new assignment instance (US-08 AC-6). Attempt start, submit/auto-submit, and grading are audit-logged.

---

### US-10 — View Results (Teacher, Student, Parent) and Per-Question Statistics

**As a** Teacher, **I want** per-student results and per-question statistics for each assignment, **so that** I can see who needs help and which questions were misunderstood.
**As a** Student/Parent, **I want** to see (my / my child's) result, **so that** progress is clear.

**AC:**
1. **Teacher — per-assessment results:** list of snapshotted students with state, score (where graded), submit time, auto-submit flag, and duration used. Filters by state (e.g., not submitted) work over the snapshot set, not the current roster.
2. **Teacher — per-question statistics (basics):** for each question in the assignment: number of graded attempts, number/percentage correct, and a breakdown of option selections (count per option) — computed from graded attempts of that assignment's snapshot only.
3. **Student result view:** own score, own per-question outcome, and the assessment's deadline/duration context. No peer scores, names, or rankings.
4. **Parent result view:** linked child's result, identical in content to the student's own view for that attempt, labelled with child + teacher. No other child's or student's data.
5. Results reflect the **snapshotted question version** (question text/options as assigned), even if the bank question has since been edited.
6. Ungraded / in-progress / overdue states are displayed honestly (no placeholder "0" presented as a score for an unsubmitted attempt — `Overdue / Expired` shows as such, distinct from a graded zero).
7. Result views are read-only for all roles in this build (grade changes, if ever needed, are a teacher action outside this story and must be audit-logged if implemented — no silent grade mutation).

---

### US-11 — Assign a Video (YouTube Unlisted) and Track Progress

**As a** Teacher, **I want** to paste a YouTube Unlisted link, assign it to groups/students with an expiry, **so that** students can re-watch the lesson in-app for a limited time.
**As a** Student, **I want** to watch my assigned videos in-app and have my progress recorded, **so that** my teacher knows I watched.

**AC:**
1. Teacher creates a video assignment by **pasting a YouTube URL** (Unlisted expected; the system validates it is a well-formed YouTube link and shows an embed preview/error before saving — an invalid link cannot be assigned). Teacher sets: title, optional description, target group(s) and/or individual students, and an **access expiry date/time (انتهاء الوصول)**.
2. Assigned students (and parents of linked children, read-only state view) see the video in their list with its expiry clearly shown. After expiry, the video is **no longer playable in-app** (player replaced by an "access expired" state). Teacher can extend expiry or revoke early; both are audit-logged.
3. **Honesty constraint (must hold in UI copy and in QA):** in-app expiry controls access *through this product*. It does not claim to revoke the underlying YouTube Unlisted URL for anyone who obtained it outside the app. No UI text may claim otherwise.
4. **Progress events:** while a student watches in-app, the player records progress milestones at **25%, 50%, 75%, and 100%** of the video duration — each milestone recorded at most once per student per assignment, with server timestamp. Milestones are based on playback position reached, as reported by the embedded player.
5. **No focus claims:** the system records **playback progress only**. No UI, report, or export may label a student as "focused", "attentive", or "watched attentively", and no milestone may be described as proof of attention. Teacher view wording is "progress reached" (نسبة التقدم), not attention.
6. **No assessment gating:** video progress has **no effect** on assessment availability in this build — an unwatched video never blocks an assessment, and completing a video never auto-unlocks anything. No code path or UI toggle for such gating is shipped.
7. Teacher progress view: per assignment, per student — highest milestone reached, 100%-reached flag, and last-progress time. Parent view: linked child's milestone state only.
8. A student cannot access a video assignment not assigned to them (direct-link/API access is server-rejected), and one teacher's video assignments are invisible in another teacher's workspace.
9. Video create/assign/extend/revoke and milestone events are audit-logged (milestones may be logged as progress events rather than full audit entries, but must be retained with actor + timestamp).

---

### US-12 — Teacher Reports and KPIs (Basics)

**As a** Teacher, **I want** simple reports over my own workspace, **so that** I can see attendance health, assessment follow-through, and weekly activity at a glance.

**AC:**
1. Reports are workspace-scoped, date-range selectable (with sensible defaults: current week / last 4 weeks as implemented), and computed from live data using the formulas in §9 exactly — no alternative local definitions in any screen or export.
2. Teacher sees at minimum: **Attendance Rate** (overall and per group), **Assessment Completion** (per assignment and aggregated), and the **North Star — Weekly Active Groups with Completed Attendance** (current week + recent-week trend as implemented).
3. **Cancelled sessions are excluded** from every attendance figure; postponed originals are excluded (their replacement sessions count normally); `Not Recorded` handling follows §9 exactly.
4. Drilling from a KPI into its underlying list (e.g., which sessions/groups compose it) shows data consistent with the headline number for the same range — QA reconciles at least one drill-down per KPI (§11).
5. Parents and students do **not** see workspace reports/KPIs. Their views remain per-child/per-self only (US-06, US-10).
6. Any export (if present in this build) uses the same formulas and carries the date range + generation time. If no export exists in this build, no export button is shown.

---

## 6. Cross-Cutting Requirements

### 6.1 Localisation and RTL
- Arabic is the default locale; layout is fully RTL in Arabic (navigation, tables, timers, progress) with no mirrored-layout breakage. EN toggle switches locale and direction (LTR) completely, persists per user, and covers all strings in the flows in §5 — no hard-coded single-language strings in those flows.
- Dates/times display in the user's locale conventions while stored/computed in server time; deadline/duration displays must be unambiguous (date + time, not relative-only).

### 6.2 Audit Log
- Events logged (minimum): workspace/teacher account creation; invite issued/resent/revoked/activated/approved/rejected; sign-in failures relevant to security review; group create/edit/archive; session generate/create/cancel/postpone; attendance submit/edit (with reason + before/after); parent explanation and correction request submit/resolve; question/assessment create/edit/archive; assignment create/revoke; attempt start/submit/auto-submit/grade; video create/assign/extend/revoke; role/link changes (parent–child link create/remove).
- Each entry: id, server timestamp, actor identity + role, workspace, entity type/id, action, before/after or payload summary, and reason where required. Audit entries are append-only — no UI or API in this build edits or deletes them.
- Teacher-visible audit/history surfaces show own-workspace events only.

### 6.3 Privacy and Isolation
- Server-side authorisation on every read/write: role + workspace + enrolment/link check. Client-side hiding is never the only control.
- Parents/students never receive other students' personal data in any payload (including hidden fields, exports, or API responses) — verified by Security review (§11).
- No real student data in dev/test/demo environments — fake demo data only.

### 6.4 Reliability basics
- Attendance submit, attempt submit, and grading are idempotent against double-tap / retry (no duplicate records or double grading).
- All server-enforced times (session times, deadlines, timers, expiries) use server time as source of truth.

---

## 7. Domain Specifications

### 7.1 Sessions and Attendance — Summary

| Entity | Key states / rules |
|---|---|
| Group | Active / Archived. Holds recurring schedule + home roster. |
| Session | `Scheduled / Completed (attendance submitted) / Cancelled / Postponed`. Generated from schedule, then independent. Postpone → new session linked to original. |
| Attendance record | Per session × student: `Present / Absent / Late / Excused / Not Recorded`. Make-up records point at attended session's group; home group unchanged. Edits need reason + audit. |
| Rates | Cancelled sessions excluded. Full formula in §9. |

### 7.2 Assessments — State Machine and Timing (Normative)

**Per-student assignment/attempt states:** `Assigned → Viewed → Started → In Progress → Submitted → Graded`, plus terminal `Overdue / Expired`.

| Transition | Trigger | Notes |
|---|---|---|
| Assigned → Viewed | Student opens assignment detail | Timer does **not** start |
| Viewed → Started | Student explicitly starts | Server records `started_at` |
| Started → In Progress | First answer saved / attempt underway | Local auto-save + sync active |
| In Progress → Submitted | Student submits, or server auto-submits at effective end with synced answers present | `submitted_at` = server time; auto-submit flagged |
| Submitted → Graded | Server auto-grades MCQ against snapshot | Score + per-question outcomes stored |
| In Progress → Overdue / Expired | Effective end passes with **no** synced answers, or assignment closed unsubmitted past deadline | No score (distinct from graded 0) |
| Assigned/Viewed → Overdue / Expired | Deadline passes without starting | No score |

- **Effective end = min(started_at + Duration, Deadline).** Both bounds enforced server-side on submit and on any answer sync after the end.
- **Grading is server-side only.** Correct answers (snapshot) never ship to the client pre-grading.
- **Snapshots:** assigned-student set + question versions frozen at assignment (US-08).

### 7.3 Videos — Specification and Honesty Limits

- Provider in core: **YouTube (Unlisted links pasted by teacher)**. Video record stores provider + external id/URL behind a provider field so a future provider can be added (Phase 4 room) without schema breakage.
- Access control is **in-app**: assignment + expiry enforced by this product's player/access layer.
- Progress = playback-position milestones **25/50/75/100**, once each per student per assignment.
- Explicit non-features: no gating, no focus/attention inference, no download control claims, no claim that in-app expiry deletes or universally revokes the YouTube URL.

---

## 8. Non-Functional Requirements (MVP-level)

| Area | Requirement |
|---|---|
| Performance | Attendance screen for a typical group (≤ 40 students) loads and submits responsively on a mid-range Android phone over 4G; assessment attempt auto-save does not block answering. |
| Scale | Correct operation at ~500 students platform-wide, tens of concurrent timed attempts; no cross-workspace slowdowns caused by unscoped queries. |
| Security | Password hashing (modern KDF), single-use expiring activation/reset links, invite expiry/revocation, rate limiting on auth endpoints, server-side authorisation everywhere (Security review sign-off in §11). |
| Accessibility basics | Sufficient contrast in both locales, tappable targets for attendance states, timer readable and announced in text (not colour-only). |
| Browser support | Current Chrome/Android and Safari/iOS responsive web (iPhone = responsive web app, no native app). |

---

## 9. KPI Definitions (Normative Formulas)

All KPIs are computed per teacher workspace unless stated. "Session" below means a Lesson Session. Demo numbers are illustrative only.

### 9.1 Attendance Rate — نسبة الحضور

```
Attendance Rate = (Present + Late) / (Present + Late + Absent + Excused) × 100
```

- Denominator counts **recorded** attendance entries in sessions that are **not Cancelled** and **not Postponed-originals**, within the selected date range.
- `Not Recorded` entries are **excluded** from both numerator and denominator (they are missing data, not absences) — and the UI must surface the count of `Not Recorded` alongside the rate so a high rate on thin data is visible as such.
- `Excused` counts in the denominator but not the numerator (an excused absence is an absence with a reason). This definition is fixed for this build; any future change requires a PRD amendment, not a screen-level tweak.
- Make-up records count toward the **attended session's group** when computing per-group rates, and toward the workspace rate once (no double-count).
- *Demo example:* 34 Present, 4 Late, 8 Absent, 2 Excused, 3 Not Recorded → (34+4)/(34+4+8+2) = 38/48 = **79.2%**, with "3 not recorded" shown beside it.

### 9.2 Assessment Completion — إتمام التقييمات

Per assignment:

```
Completion Rate = (Students in state Submitted or Graded) / (Snapshotted assigned students) × 100
```

- Denominator is the **snapshot** set (US-08), never the current roster.
- Aggregated workspace completion = Σ submitted-or-graded across assignments in range / Σ snapshotted assigned across those assignments × 100 (student-assignment pairs, not unique students — labelled as such in UI).
- `Overdue / Expired` and still-open states count as **not completed**. Auto-submitted attempts count as completed (flag visible in drill-down).
- *Demo example:* assignment snapshotted to 25 students; 19 Graded, 2 Submitted (grading pending counts as completed for this KPI), 4 Overdue → 21/25 = **84.0%**.

### 9.3 North Star — Weekly Active Groups with Completed Attendance

```
North Star (week W) = Count of DISTINCT groups in the workspace that, in week W,
                       had ≥ 1 non-cancelled session with attendance Completed (submitted)
```

- Week definition: the product's fixed week boundary (as implemented and documented in the UI — one definition everywhere; default: Saturday–Friday for Egypt unless the shipped build documents otherwise — QA verifies the boundary shown matches the computation).
- A group with sessions held but attendance never submitted does **not** count. A group whose only sessions that week were cancelled does **not** count.
- Platform-level roll-up (if shown to operations) = sum/average across workspaces as labelled; the teacher-facing number is own-workspace only.
- *Why this North Star:* it measures the core habit the product exists to create — groups actively running with attendance actually recorded, every week.
- *Demo example:* teacher has 6 active groups; in week W, 4 groups had ≥ 1 session with submitted attendance, 1 group met but attendance was left unsubmitted, 1 group was cancelled all week → North Star = **4**.

### 9.4 Supporting indicators (basics, not North Star)

- **Video progress rate (per assignment):** students reaching 100% / students assigned × 100; milestone distribution (25/50/75/100 counts). Labelled as *progress*, never attention.
- **Per-question % correct:** correct graded answers / graded attempts for that question in that assignment (US-10 AC-2).
- **Invitation activation rate (operational):** activated / issued (non-revoked) invites — for onboarding health, teacher-visible for own workspace if surfaced.

---

## 10. Phasing

| Phase | Contents | Status for this build (live 2026-11-24) |
|---|---|---|
| **Phase 1** | Workspaces & auth (password model, invite activation, reset links), groups & recurring schedules, session generation & lifecycle, enrolments, attendance (+ edits, make-up, audit), parent read-only view + explanations + correction requests, audit log, Arabic-first RTL + EN toggle | **Complete — fully in this build** |
| **Phase 2** | Assessments: MCQ builder, question bank basics, assignment with snapshots, timed attempts (server timer + grading, local auto-save + sync), results for all roles, per-question stats basics | **Core — in this build** (advanced question types, item analysis beyond basics, and bulk operations are later) |
| **Phase 3** | Videos: YouTube Unlisted paste, assignment to groups/students, in-app expiry, 25/50/75/100 progress events | **Core — in this build** (no gating, no focus claims, no second provider) |
| **Reports/KPIs** | Attendance rate, assessment completion, North Star, drill-downs (§9, US-12) | **Basics — in this build** |
| **Phase 4** | Additional question types end-to-end, subscription/billing, richer analytics, second video provider, extra notification channels, native apps evaluation | **Out — data-model room only** (§4.3); no UI, no stubs |

**Release rule:** the 2026-11-24 live release must present only what is genuinely complete above. Anything incomplete at the gate is either finished, removed from the UI, or blocks GO in §11 — it is never shipped as a placeholder.

---

## 11. GO / NO-GO Checklist — Live Release 2026-11-24

> **Verdict is intentionally left blank.** It is filled in once, at the end of the release gate, by the PM Proxy on the evidence of every section below. No partial or verbal GO substitutes for this completed checklist.
>
> **GO / NO-GO VERDICT: ______________________**  (Date/Time: ____________  Signed — PM Proxy: ____________)

### A. Scope completeness
- [ ] Phase 1 complete: every US-01 → US-06 flow works end-to-end on production-like environment with fake demo data.
- [ ] Phase 2 core complete: US-07 → US-10 work end-to-end (build → assign → timed attempt → auto-grade → results + per-question stats).
- [ ] Phase 3 core complete: US-11 works end-to-end (paste → assign → in-app watch → expiry enforced → milestones recorded).
- [ ] Reports basics complete: US-12 KPIs reconcile with drill-down data (QA evidence attached).
- [ ] No out-of-scope item (§4.2) is present as a live or placeholder feature (no payments UI, no OTP, no gating toggle, no focus wording anywhere — copy sweep done).

### B. Domain-rule verification
- [ ] Group ≠ Session proven: schedule edit does not alter past sessions; single-session cancel/postpone affects only that session.
- [ ] Postpone creates a new linked session; original is terminal `Postponed`.
- [ ] Cancelled sessions excluded from attendance rate (QA recomputed by hand from demo data).
- [ ] Make-up attendance recorded in attended group; home group unchanged.
- [ ] Multi-group + multi-teacher enrolment for one identity verified; histories separate and preserved.
- [ ] Attendance edit without a reason is rejected; with reason, audit shows old → new + reason.
- [ ] Assessment snapshot verified: post-assignment bank edit + roster change do not alter the assignment, its students, or its grading.
- [ ] Deadline ≠ Duration verified: effective end = min(start + duration, deadline), server-enforced.

### C. Security & privacy (Security/DevSecOps — read-only review)
- [ ] Server-side authorisation tested for every role boundary: teacher↔teacher, student↔student, parent↔unlinked child — all cross-access attempts rejected.
- [ ] Correct answers never present in client payloads before grading; tampered-client grading test passed.
- [ ] Invite links: expiry, single-use activation, and revocation all tested; reset links single-use + expiring.
- [ ] Password storage, auth rate-limiting, and session handling reviewed — no critical/high finding open.
- [ ] No real student data anywhere in the release environment; demo data only.
- [ ] Security reviewer sign-off recorded (name/date): ____________

### D. QA (see QA test evidence)
- [ ] All §5 acceptance criteria pass, or every failure is listed below with a PM decision (fix / block GO). No silent waivers.
- [ ] Timed-attempt resilience tested: connection drop mid-attempt → local auto-save → reconnect sync → correct grading; offline-past-deadline behaviour matches §7.2.
- [ ] Video milestones 25/50/75/100 each recorded once per student per assignment; expired video not playable in-app.
- [ ] Arabic RTL full pass on every §5 flow + EN toggle pass; no untranslated strings in core flows.
- [ ] KPI formulas recomputed independently by QA from raw demo data (§9 examples + live demo set) — match.
- [ ] QA sign-off recorded (name/date): ____________

### E. Legal / policy
- [ ] Privacy/terms texts for handling minors' data are in place for launch (Legal review — §PROJECT_STATUS roster); guardian/parent model matches the shipped parent-managed flow.
- [ ] YouTube usage complies with YouTube Terms (Unlisted embed use); no copy claims YouTube access can be universally revoked or that progress = attention.
- [ ] Legal sign-off or explicitly recorded launch position (name/date): ____________

### F. Operations readiness
- [ ] Production environment, backups, and rollback path verified; deploy is reversible.
- [ ] Audit log confirmed writing in production for the §6.2 event set.
- [ ] Support path for account recovery / invite problems is staffed for launch day (2026-11-24).
- [ ] Known-issues list (anything deferred) is written, severity-rated, and contains no critical/high item: ____________

### G. Blockers / waivers (list every unchecked box from A–F here with decision)
| # | Item | Severity | Decision (fix before GO / accepted risk — with owner + date) |
|---|---|---|---|
| 1 |  |  |  |
| 2 |  |  |  |
| 3 |  |  |  |

**Rule:** Any open critical/high security, privacy (minors' data), data-isolation, or grading-integrity item = **NO-GO** automatically, regardless of other sections.

---

## Appendix — Glossary

| Term (EN) | Arabic UI | Meaning in this product |
|---|---|---|
| Teacher Workspace | مساحة عمل المعلم | One teacher's isolated tenant |
| Group | مجموعة | Standing roster + recurring schedule |
| Lesson Session | حصة | One concrete occurrence of a group's lesson |
| Home Group | المجموعة الأساسية | The group a student is enrolled in (vs. make-up attended group) |
| Attendance | الحضور | Per-session per-student state (§1.5 rule 5) |
| Absence Explanation | تبرير غياب | Parent-submitted reason for an absence; does not itself change state |
| Correction Request | طلب تصحيح | Parent request for teacher to review a record |
| Question Bank | بنك الأسئلة | Teacher's reusable question collection |
| Assessment | اختبار / تقييم | A set of questions with duration + deadline, assigned via snapshot |
| Duration | مدة الاختبار | Allowed elapsed time after starting an attempt |
| Deadline | الموعد النهائي | Wall-clock latest submit time |
| Video Assignment | فيديو مُسند | YouTube Unlisted link assigned with in-app expiry |
| North Star | المؤشر الرئيسي | Weekly Active Groups with Completed Attendance (§9.3) |

*End of PRD v1.0 — 2026-11-23.*
