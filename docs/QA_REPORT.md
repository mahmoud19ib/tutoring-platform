# QA Report — Private Tutoring SaaS Platform (Independent QA Pass)

- **Date:** 2026-11-23
- **Scope:** API (`apps/api`, zero-dependency Node TS) black-box over HTTP; web build check. No app source code was modified.
- **QA test file:** `tests/qa/qa.test.ts` — run with `node --test tests/qa/qa.test.ts` (boots the real API on port 4399 with an in-memory DB, drives it with `fetch` only, fake data only).
- **Result summary:** Existing suite green; **10/10 mandated scenarios PASS** (11/11 tests incl. one bonus probe), but **3 defects** were found by defect-probes inside those scenarios — one of them (D1) breaks a mandated user journey on retry.

---

## 1. Baseline (existing suite, run before QA tests)

| Check | Command | Result |
|---|---|---|
| API unit + integration | `cd apps/api && npm test` | **8 tests, 8 pass, 0 fail** (7 domain + 1 full-cycle integration) |
| Web build | `cd apps/web && npm run build` (`tsc -b && vite build`) | **PASS** — built in ~0.4 s, no type errors |

QA suite stability: run 3× in full. Runs 2 and 3 were fully green (11/11). The very first run hit a harness-level `ECONNREFUSED` partway through (server socket unavailable); it did **not** reproduce in either subsequent full run and no assertion failed before it, so it is recorded as an unreproduced flake, not a product defect.

---

## 2. Scenario results

### QA1 — Visitor attendance — ✅ PASS (with observation O1)
- Setup: Group A + Group B (same workspace), Student A home = A, Student B home = B.
- Marked Student B `present` with `is_visitor: true` in Group A's session → **200**.
- Session A roster shows Student B with `is_visitor=1`, `status=present`.
- Group A enrollment list does **not** contain Student B; Group B enrollment unchanged (home-group membership unaffected). ✔
- Observation O1 (see defects): after also marking B `absent` in B's own session, B's aggregate `attendance_rate` = **50** — the visitor `present` counts in the rate (home-only rate would be 0).

### QA2 — Make-up / postpone + cancelled session — ✅ PASS
- `POST sessions/:id/postpone {new_date}` → **201** with `new_session_id`; old session `status=postponed`; replacement exists on the new date with `status=scheduled`, `origin=postponed_from`. ✔
- Cancelled the replacement → **200**; attendance POST on the cancelled session → **400 `SESSION_CANCELLED`**. ✔
- Rate exclusion: after conducting the next weekly session with the student `present`, teacher student-detail `attendance_rate = 100` and **no attendance row exists for the cancelled date** — cancelled sessions never enter the denominator. ✔

### QA3 — Timer expiry mid-attempt — ✅ PASS
- Assessment with `duration_minutes = 0.001` (60 ms), deadline +24 h.
- Answer saved immediately after start → **200**. After waiting 400 ms, second answer PUT → **400 `TIME_EXPIRED`**. ✔
- Submit after expiry → **200**, `score=1/2` (the pre-expiry saved answer was graded), `expired=true`. ✔

### QA4 — Duplicate submit idempotency — ✅ PASS
- Submit #1 → **200**, `score=1`. Submit #2 → **200**, `already_submitted=true`, `score=1`, `max_score` unchanged.
- Teacher results contain exactly **1** graded attempt row for that attempt with score 1. ✔

### QA5 — Start after deadline — ✅ PASS
- Assessment deadline 1 h in the past; assignment created (**201**), student start → **400 `DEADLINE_PASSED`**. ✔
- Student assignment list afterwards shows the attempt `status=overdue_expired`. ✔

### QA6 — Invite abuse + guardian flow — ✅ PASS on all mandated checks, ❌ defect D1 found
- Revoked invite: GET → **404**, activation POST → **404 `INVITE_INVALID`**. ✔
- Expired invite (created with `expires_days: -1`): GET → **404**, activation POST → **404 `INVITE_INVALID`**. ✔
- Under-15 (birth_year = current year − 12) activation **without** `guardian_email` → **400 `GUARDIAN_REQUIRED`**. ✔
- Under-15 **with** `guardian_email` → **201**, `consent_pending=true`; enrollment `consent_status=pending`. ✔
- Guardian activation via the guardian invite token (retrieved from the teacher-visible audit log's `dev_guardian_token`, non-production behaviour) → **201**; `GET /api/parent/children` lists the child; enrollment `consent_status` flips to **`granted`**. ✔
- ❌ **D1:** retrying the refused activation with the same username (now with `guardian_email`) → **409 `USERNAME_TAKEN`** — see defect D1.

### QA7 — Manual-approval workspace — ✅ PASS
- `PUT settings {manual_approval: true}` → 200. Invite activation (age ≥ 15) → **201**, enrollment `status=pending_approval`.
- Student home before approval: `upcoming_sessions = 0`. ✔
- After teacher `POST …/students/:id/approve` → 200, student home shows **8** upcoming sessions. ✔

### QA8 — Password reset token single-use — ✅ PASS
- `POST /api/auth/forgot` → 200 with `dev_reset_token` (non-production). Reset #1 → **200**; login with the new password → **200**.
- Reset #2 with the **same** token → **400 `TOKEN_INVALID`**. ✔

### QA9 — Video expiry — ✅ PASS
- Video with `expires_at` 1 h in the past, assigned to the student's group: student video list does **not** contain it. ✔
- Progress POST on it → **403 `VIDEO_EXPIRED`**. ✔
- Control: a non-expired video is listed and accepts progress (**200**), so the 403 is expiry-specific, not a blanket refusal.

### QA10 — Notification dedupe — ✅ PASS on dedupe, ❌ defect D2 found
- Part A: identical `absent` attendance submitted twice (both **200**) → student inbox contains exactly **1** notification with dedupe key `abs:<session>:<student>`. ✔
- Part B: reminder outbox (workspace `reminder_time=00:01`, session tomorrow ⇒ reminder due today) processed via `POST /api/jobs/run` twice → `processed: 1` then `processed: 0`; the workspace owner has exactly **1** `reminder:<session>:…` notification. ✔
- ❌ **D2:** the student in that group received **0** reminder notifications — see defect D2.

### QA11 — Bonus probe: video-progress authorisation — ❌ defect D3 found
- A student from a **different workspace**, never assigned the video, POSTed progress to it → **200** (expected 403/404).

---

## 3. Defects

### D1 — HIGH — Refused under-15 activation leaves an orphan account; the username is permanently burned
- **Where:** `POST /api/invites/:token` (student activation) in `apps/api/src/server.ts` — the `users` and `workspace_members` rows are inserted **before** the `GUARDIAN_REQUIRED` check throws, and there is no transaction/rollback.
- **Reproduction (exact, from QA6):**
  1. Teacher creates a group invite.
  2. `POST /api/invites/<token>` with `{name, username: "kid1", password, birth_year: <current year − 12>}` and **no** `guardian_email` → `400 GUARDIAN_REQUIRED` (correct refusal).
  3. On a fresh invite, `POST /api/invites/<token2>` with the **same** username and a valid `guardian_email` → **`409 USERNAME_TAKEN`**.
- **Impact:** a parent/child who first submits the form without the guardian email can never activate with that username; a half-created account (with password and workspace membership, but no enrollment) is left in the database. For a platform whose users are minors, this hits exactly the under-15 cohort the consent flow exists for.
- **Fix direction:** validate the guardian requirement **before** any insert (age + guardian email are computable from the request + invite), or wrap activation in a transaction.

### D2 — MEDIUM — Lesson reminders are snapshotted at session-generation time; late joiners never get reminded
- **Where:** `scheduleSessionReminders()` in `apps/api/src/server.ts` freezes the recipient list into the outbox payload when sessions are generated (group creation / postpone). Students who enroll afterwards are not in the payload.
- **Reproduction (exact, from QA10 Part B):**
  1. Workspace with `reminder_time=00:01`; create a group starting tomorrow (sessions + reminder outbox rows are generated now, recipients = owner only).
  2. Add a student to the group.
  3. `POST /api/jobs/run` → the owner receives the reminder; the student's inbox has **0** `reminder:<session>:<student>` notifications.
- **Impact:** any student who joins a group after it was created (the normal invite flow!) silently misses lesson reminders for all pre-generated sessions — i.e. most students, most of the time.
- **Fix direction:** resolve recipients at outbox-processing time from current enrollments, or regenerate/extend outbox rows when an enrollment is created.

### D3 — MEDIUM — Video progress endpoint does not check assignment (cross-workspace forgery)
- **Where:** `POST /api/student/videos/:id/progress` in `apps/api/src/server.ts` — it checks only that the video exists and is unexpired; it never checks a `video_assignments` row for the caller.
- **Reproduction (exact, from QA11):** student of workspace B (never assigned the video) POSTs `{type:"progress", percent:80}` to a video in workspace A → **200**, and a progress row is written that the workspace-A teacher sees in the video's progress report.
- **Impact:** any authenticated student account can forge watch progress on any video (by id), corrupting the teacher-facing viewing-progress data. No data leak (response is just `{ok:true}`), hence Medium, not High.
- **Fix direction:** require an assignment (direct or via an active group enrollment) before recording progress — same predicate the student video list already uses.

### O1 — LOW / product decision — Visitor attendance counts toward the student's aggregate attendance rate
- Evidence (QA1): visitor `present` (Group A) + home `absent` (Group B) ⇒ `attendance_rate = 50`. If the rate is meant to describe the home group only, this inflates it; if it is meant to describe all attended sessions, current behaviour is correct. The DECISIONS attendance-rate formula does not mention visitors. Flagged for a product decision, not asserted as a bug.

---

## 4. Coverage notes / not testable via the API as built

- All 10 mandated scenarios **were** testable via the API as built; none had to be skipped.
- The guardian invite token reaches the guardian by "email" in production design; in this build it is only retrievable via the audit log's `dev_guardian_token` (non-production). QA used that path — it is a dev affordance, and the audit log being teacher-readable means the token is visible to the teacher in dev mode. Worth confirming it is stripped when `NODE_ENV=production` (not tested — the QA harness runs non-production).
- Login rate-limiting (429) was out of scope per the mandated list (scenario 8 specified reset-token single-use, which passed).

---

## 5. Overall QA verdict

**CONDITIONAL PASS — ship for pilot only after D1 is fixed.**

The core engine is solid: scheduling/postpone/cancel semantics, the attempt timer and deadline state machine, idempotent grading, invite revocation/expiry, manual approval gating, reset-token single-use, video expiry, and notification dedupe all behaved exactly as specified under black-box testing, on top of a green existing suite (8/8) and a clean web build.

Blocking concern: **D1 (High)** breaks the under-15 signup journey on the most likely user error (submitting without the guardian email first) and leaves orphan minor accounts — fix before any real-student pilot. **D2 (Medium)** silently disables lesson reminders for late joiners, which is most students; **D3 (Medium)** lets any student forge video-watch progress. O1 needs a one-line product decision on whether visitor attendance counts in the rate.

**Counts:** existing suite 8/8 pass · QA scenarios 10/10 pass · bonus probe 1 run · defects: 1 High, 2 Medium, 1 Low observation.
