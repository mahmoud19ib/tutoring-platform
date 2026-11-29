# Private Tutoring SaaS Platform — Security Review

**Role:** Senior Application Security Engineer + DevSecOps (standing role, Mahmoud, 2026-11-02)
**Mode:** READ-ONLY review. This document states requirements and verification methods. It does not contain application code, fixes, or deployments.
**Phase:** KICKOFF threat review — pre-build
**Date:** 2026-11-23
**Status:** Requirements for builders. No item in this document is marked PASS until evidenced at the pre-launch gate (Section 13).
**Data rule:** No real student, parent, or teacher data, and no credentials, secrets, or tokens, are used in this review or in any test case below. All test data is synthetic.

---

## 1. Stack assumptions (as briefed)

These assumptions are the basis for every requirement below. If any changes, this review must be re-issued before build continues.

| Layer | Assumption |
|---|---|
| Language / runtime | TypeScript / Node.js |
| Architecture | Modular monolith, REST API. No microservices in MVP. |
| Web client | React + Vite, delivered as a PWA (teacher dashboard + parent/student web experience) |
| Canonical database | PostgreSQL |
| Optional later | Supabase as hosted Postgres / platform layer — **not assumed in MVP**. If adopted later, RLS design and key handling require a delta review. |
| Dev route | Local SQLite for development only. SQLite must never hold production data, must never be the parity reference for security behaviour, and all authorisation / isolation tests must be re-run against PostgreSQL before the gate. |
| Authentication | **Own password authentication** built into the monolith. **Not** Supabase Auth, **not** Clerk, **not** any third-party auth provider in MVP. |
| One-time codes | **No OTP** — no SMS, email, or magic-link one-time codes for sign-in. Invitation links are used only for one-time account activation; password-reset links only for recovery (Section 4.4). |
| Tenancy model | Multi-tenant: each teacher is a tenant (workspace). A student may belong to several teachers under one account. A parent may follow several children across several teachers. |
| Users | Teachers (paying subscribers), students (primary to secondary — **minors**), parents/guardians. |
| Video | YouTube Unlisted via a replaceable video-provider layer; only a validated video ID is stored (Section 8.2). |
| Payments | No payments in MVP (teacher subscription handled outside the product). No card data in scope. If payments are added, PCI scope requires a separate review. |

**Trust boundaries**

1. Browser / PWA ↔ REST API (untrusted client; all authorisation is server-side).
2. API ↔ PostgreSQL (API is the only component allowed to reach the DB; DB credentials never reach the client).
3. API ↔ notification provider / YouTube (outbound only; no inbound trust).
4. Tenant ↔ tenant inside the same database (the highest-risk boundary in this product — Section 3).

**Assets in order of sensitivity**

1. Minors' personal data (identity, school year, attendance, assessment results, parent contact).
2. Credentials and session / activation / reset tokens.
3. Assessment content and answer keys (integrity + confidentiality).
4. Cross-tenant business data (groups, schedules, subscriptions).
5. Audit logs (must be tamper-evident and access-controlled).

---

## 2. How to read this document

Each section states:

- **Severity** — impact if the requirement is not met (Critical / High / Medium / Low).
- **Requirement** — what the builders MUST satisfy. Wording is normative.
- **Verification** — how QA / security will test it. Every test case is runnable with synthetic data.
- **Evidence for the gate** — what must be shown at the pre-launch gate.

Severity scale:

- **Critical** — cross-tenant data exposure, auth bypass, or compromise of minors' data. Blocks launch.
- **High** — single-tenant data exposure, privilege escalation, or assessment integrity loss. Blocks launch.
- **Medium** — limited exposure, abuse, or integrity weakness with compensating controls. Must be fixed or formally risk-accepted by Mahmoud before launch.
- **Low** — hardening / defence-in-depth. Tracked; does not block launch alone.

---

## 3. Multi-tenant isolation

### 3.1 Tenant scoping on every data access — Severity: CRITICAL

**Requirement**

- Every tenant-owned row (group, student enrolment, schedule, session, attendance record, assessment, attempt, result, notification, file reference) carries a non-null `teacher_id` (tenant id) set by the server, never taken from client input.
- Every read, update, and delete query is scoped by **both** the resource id **and** the caller's authorised tenant set, enforced in a single shared data-access layer — not re-implemented per endpoint.
- A request naming a resource outside the caller's tenant set returns **404** (not 403), so existence of another tenant's data is not leaked.
- List endpoints filter server-side by tenant set. Client-supplied `teacher_id`, `group_id`, or `student_id` filters can only ever **narrow** the caller's own authorised set, never widen it.
- Background jobs, exports, and notification fan-out apply the same scoping as interactive requests.

**Verification — test cases**

| # | Test case |
|---|---|
| MT-01 | As Teacher A, `GET` Teacher B's group / student / assessment / attempt by its exact id → 404, no fields of B's data in the body. |
| MT-02 | As Teacher A, `PUT`/`PATCH`/`DELETE` Teacher B's resource by id → 404 and B's row is unchanged on re-read as B. |
| MT-03 | As Teacher A, call every list endpoint with `?teacher_id=<B>` and with B's `group_id` → result contains only A's rows, or empty; never B's rows. |
| MT-04 | Create a resource as A with request body containing `teacher_id: <B>` → either rejected (400) or created under A; never created under B. |
| MT-05 | Repeat MT-01–MT-03 for every resource type in the API inventory (groups, students, enrolments, sessions, attendance, assessments, questions, attempts, results, notifications, video lessons). No resource type is exempt. |
| MT-06 | Trigger an export / report as A filtered to A's group → file contains zero rows belonging to B (check by known synthetic marker names unique to B). |

**Evidence for the gate:** MT-01–MT-06 results against the PostgreSQL build, plus the code location of the single scoping layer.

### 3.2 Student and parent cross-teacher scoping — Severity: CRITICAL

**Requirement**

- A student account linked to Teachers A and B sees, per teacher context, **only that teacher's** groups, assessments, and results. There is no merged cross-teacher view of another teacher's content.
- A parent linked to children C1 (with Teacher A) and C2 (with Teacher B) sees C1's data only in A's context and C2's data only in B's context. Parent access derives from a server-side parent→child→enrolment link, never from a client-supplied child id alone.
- Unlinking must be effective immediately: when a teacher removes a student from a group, or a parent link is revoked, existing sessions lose that access on the next request (authorisation is checked per request, not baked into a long-lived token claim — see 4.3).
- One teacher must not be able to enumerate that a given student also studies with another teacher, nor see the other teacher's name, group names, or schedule for that student, unless the product explicitly designs and documents that sharing (MVP: it does not).

**Verification — test cases**

| # | Test case |
|---|---|
| MT-07 | Student linked to A and B: fetch A's assessment list, then replay A's assessment id while in B's context (and vice versa) → 404 / empty, never cross-served. |
| MT-08 | Parent of C1 only: request C2's attendance / results by C2's id → 404. |
| MT-09 | Parent of C1 and C2: verify no single response contains both A's and B's proprietary content (answer keys, other students, group rosters). |
| MT-10 | Teacher A removes student S from A's group → S's next request for that group's content fails; S's access to Teacher B's groups still works. |
| MT-11 | As Teacher A, query any student-profile endpoint for shared student S → response contains no reference to Teacher B (no id, name, group, or schedule). |

**Evidence for the gate:** MT-07–MT-11 results; a data-model note showing where parent→child and student→teacher links live.

### 3.3 IDOR on every resource identifier — Severity: CRITICAL

**Requirement**

- No endpoint authorises by "the id exists and the caller is logged in". Every id-addressed endpoint performs an ownership / membership check server-side.
- Sequential or guessable ids are not a defence and are not relied on; unguessable ids (UUID/ULID) are preferred for externally exposed resources, but authorisation checks are mandatory regardless.
- Nested routes validate the whole chain: `/teachers/:t/groups/:g/students/:s/...` must verify `g` belongs to `t`, `s` is enrolled in `g`, and the caller is authorised for `t` — each level, every request.
- File / export download endpoints apply the same checks as the API endpoints that produced the data; signed download URLs, if used, are short-lived (≤ 15 min), single-resource, and issued only after an authorisation check.

**Verification — test cases**

| # | Test case |
|---|---|
| IDOR-01 | Enumerate ids ±1 / adjacent UUIDs from a second tenant's session for each resource type → all 404. |
| IDOR-02 | Swap one segment of a nested route at a time (valid group, other tenant's student; valid student, other tenant's assessment) → 404 at each swap. |
| IDOR-03 | Take a download / export URL issued to Teacher A and replay it as Teacher B and unauthenticated → denied (or expired); replay after 15 min as A → expired. |
| IDOR-04 | Call each id-addressed endpoint with no session → 401, no data. |

**Evidence for the gate:** IDOR-01–IDOR-04 results covering the full endpoint inventory (the inventory itself is a gate artefact).

---

## 4. Authentication

### 4.1 Password storage — Severity: CRITICAL

**Requirement**

- Passwords are hashed with **argon2id** (preferred; memory ≥ 19 MiB, iterations ≥ 2, parallelism 1 — OWASP minimums) or **scrypt** or **bcrypt** (cost ≥ 12). Plaintext, reversible encryption, MD5/SHA-1/SHA-256 fast hashes, and home-grown schemes are prohibited.
- Each hash carries its own random salt (provided by the algorithm) and the algorithm + parameters are stored with the hash so parameters can be upgraded; a re-hash-on-login path exists for parameter upgrades.
- Minimum password length 10 characters; block passwords on a breached/common-password list; no composition rules that force rotation theatre. Maximum length ≥ 64 accepted (no silent truncation — note bcrypt's 72-byte limit if bcrypt is chosen; argon2id avoids it).
- Passwords never appear in logs, error messages, analytics, or API responses. Login responses never reveal whether the email/username exists (single generic failure message, comparable response timing).

**Verification — test cases**

| # | Test case |
|---|---|
| AUTH-01 | Inspect a synthetic user row in the dev DB → hash string identifies argon2id/scrypt/bcrypt with parameters at or above the minimums; two accounts with the same password have different hashes. |
| AUTH-02 | Register with a 9-char password → rejected; with a known common password (e.g. `password123`) → rejected; with a 100-char password → accepted and login with it succeeds (no truncation). |
| AUTH-03 | Login with correct email + wrong password, and with non-existent email + any password → identical message and status; grep server logs for both attempts → password value absent. |

**Evidence for the gate:** AUTH-01–AUTH-03 results; the hashing library + parameter values named in writing.

### 4.2 The no-email / no-OTP account problem — Severity: HIGH

**Context:** Login is password-based with no OTP. Older students may not have an email address. The account identifier design is therefore a security decision, not a UX detail.

**Requirement**

- Whatever identifier is chosen for students without email (e.g. username issued via the parent account, or parent-mediated account), it must be: unique per account, not sequential, not derived from the child's name + birth year or other guessable data, and not enumerable (see 4.5 rate limiting and 4.1 generic errors).
- A parent-mediated recovery path must not become a takeover path: resetting a child's password requires the authenticated parent session **for that child** (verified per MT-08 scoping), and invalidates the child's existing sessions.
- This design must be written down and approved before build. "Supabase-only via parent" vs "username + password" is an open decision at kickoff — neither is assumed approved by this review.

**Verification — test cases**

| # | Test case |
|---|---|
| AUTH-04 | Attempt account enumeration on the student identifier (sequential / name-derived guesses) → no valid identifier is discoverable; responses are generic and rate-limited. |
| AUTH-05 | As Parent of C1, attempt to reset C2's (unlinked child) password → 404/denied; as Parent of C1, reset C1's password → old child session is rejected on next request. |

**Evidence for the gate:** the written identifier + recovery design, and AUTH-04–AUTH-05 results.

### 4.3 Session / token handling — Severity: HIGH

**Requirement** (applies to whichever mechanism the builders choose; the choice must be documented)

- If **server-side sessions**: session id ≥ 128 bits from a CSPRNG, stored hashed server-side, cookie `HttpOnly; Secure; SameSite=Lax` (or `Strict` where flows allow), rotated on login and on privilege change, idle timeout ≤ 24 h and absolute timeout ≤ 30 days for teachers / ≤ 7 days for students and parents, server-side revocation on logout and on password change/reset.
- If **JWTs**: signed with a strong secret or asymmetric key held only server-side (never in the client bundle), `alg` pinned server-side (reject `none` and algorithm confusion), short access-token life (≤ 15 min) with refresh-token rotation + reuse detection, and a documented revocation story — a JWT design with no revocation path for "teacher removed this student" (MT-10) and "password was reset" is not acceptable.
- Tokens never appear in URLs (except the single-use activation/reset links of 4.4), never in `localStorage` for session credentials if a cookie design is feasible, and never in logs.
- CSRF: cookie-based auth requires CSRF protection (token or strict SameSite + origin check) on all state-changing endpoints.

**Verification — test cases**

| # | Test case |
|---|---|
| AUTH-06 | Inspect session cookie flags in the browser → `HttpOnly`, `Secure`, `SameSite` present as specified. |
| AUTH-07 | Logout, then replay the pre-logout session/token → rejected. Change password, then replay a pre-change session → rejected. |
| AUTH-08 | Tamper one character of a token / set `alg: none` on a forged JWT → rejected. Use an expired token → rejected. |
| AUTH-09 | From a synthetic third-party origin page, auto-submit a state-changing form/request with the victim's cookie → blocked (CSRF control fires). |

**Evidence for the gate:** documented session/JWT design + AUTH-06–AUTH-09 results.

### 4.4 Invitation activation and password-reset tokens — Severity: CRITICAL

**Requirement**

- Tokens are ≥ 128 bits (recommend 256) from a CSPRNG, generated server-side.
- **Only a hash of the token is stored at rest** (SHA-256 or stronger over the token is acceptable for high-entropy tokens). The raw token exists only in the delivered link.
- **Single-use:** a token is invalidated on first successful use, on expiry, and when a replacement is issued.
- **Expiry:** activation links ≤ 72 h; password-reset links ≤ 60 min. Expired tokens give a generic "link invalid or expired" message.
- **Revocable:** a teacher can revoke a pending student/parent invitation; an admin/teacher action or a new invite immediately kills the old link. Reset tokens are all revoked on successful password change.
- Links bind to exactly one account and one purpose: an activation token cannot be used as a reset token, and cannot activate a different account than the one invited.
- Requesting a password reset returns the same response whether or not the account exists.
- After activation or reset, all pre-existing sessions for that account are revoked (4.3).

**Verification — test cases**

| # | Test case |
|---|---|
| AUTH-10 | Inspect the DB row for a pending invite/reset → stored value is a hash; searching the DB, logs, and codebase for the raw token from the link finds nothing. |
| AUTH-11 | Use an activation link successfully, then replay the same link → fails. Issue a second invite for the same person → first link fails. Revoke a pending invite → its link fails. |
| AUTH-12 | Use an activation link after its expiry window (test clock / shortened test expiry) → fails with the generic message. Same for a reset link past 60 min. |
| AUTH-13 | Attempt to use a reset token to activate a different (synthetic) account, and an activation token at the reset endpoint → both fail. |
| AUTH-14 | Request password reset for an existing and a non-existent account → identical response body/status; no token is created for the non-existent account. |

**Evidence for the gate:** AUTH-10–AUTH-14 results.

### 4.5 Rate limiting and credential abuse — Severity: HIGH

**Requirement**

- Login: rate-limited per account **and** per IP (e.g. lock/throttle after 5–10 failures in 15 min, with progressive delay). Limits are enforced server-side and documented with their exact values before the gate.
- Invitation creation, invitation acceptance, password-reset request, and password-reset submission are each rate-limited per IP and per target account.
- Limits return 429 and do not leak whether the account exists. Legitimate-user recovery from a lockout is documented (time-based release, not a support backdoor).
- Auth endpoints are excluded from any caching layer.

**Verification — test cases**

| # | Test case |
|---|---|
| AUTH-15 | Script 20 rapid failed logins for one synthetic account → throttling/429 begins at the documented threshold; correct password during lockout behaves as documented. Repeat from a second IP against the same account → per-account limit still fires. |
| AUTH-16 | Script 20 reset requests for one account and 20 invite-accept attempts with bad tokens → 429 at documented thresholds; only the documented number of reset emails/notifications are actually generated. |

**Evidence for the gate:** documented limit values + AUTH-15–AUTH-16 results.

---

## 5. Authorisation per role

### 5.1 Role model — Severity: HIGH

**Requirement**

Canonical MVP roles and their ceilings. The server enforces these; hiding a button in the UI is not a control.

| Role | May | Must never |
|---|---|---|
| Teacher | Full CRUD within own tenant only: groups, enrolments, schedule, attendance, assessments, results, own notifications | Touch any other tenant's data; see platform-wide data |
| Student | Read own enrolments, own schedule, own assessments; start/submit own attempts; read own results **when released by the teacher** | Read any other student's data (including classmates' results/attendance); read answer keys; edit attendance, grades, or released results |
| Parent | **Read-only**: linked children's attendance, schedule, and released results; own notification preferences | Any write to academic data (attendance, results, enrolments, assessments); access any unlinked child; contact other parents/students through the platform unless explicitly designed |

- Every endpoint declares the role(s) allowed, and a default-deny middleware rejects any role not declared.
- Role is derived from the server-side session record per request — never from a client-supplied header, body field, or editable profile field.
- Privilege changes (e.g. parent link added/removed, student unenrolled) take effect on the next request (see MT-10).
- There is no self-registration for teacher accounts in MVP unless Mahmoud explicitly approves it; student/parent accounts come into existence only via invitation (4.4).

**Verification — test cases**

| # | Test case |
|---|---|
| AUTHZ-01 | As a student, call every teacher write endpoint (create group, edit attendance, publish assessment, release results) with valid own-tenant ids → 403/404 on all, and no state changed. |
| AUTHZ-02 | As a parent, replay every state-changing endpoint in the API inventory (`POST`/`PUT`/`PATCH`/`DELETE` on academic resources) → all denied; only notification-preference writes for the parent's own account succeed. |
| AUTHZ-03 | As Student S1, read Student S2's result / attendance / attempt by id (same group, same teacher) → 404. Classmate existence is not a grant. |
| AUTHZ-04 | As a student, fetch an assessment before its results are released → questions served without answer keys / correct-option markers anywhere in the payload (inspect raw JSON, not just the UI). |
| AUTHZ-05 | Send a request with a forged role claim (header/body/`role: teacher` field, edited client storage) → server ignores it; authorisation follows the session only. |
| AUTHZ-06 | Unauthenticated call to every endpoint in the inventory → 401 everywhere except the documented public set (login, activation, reset, health). |

**Evidence for the gate:** endpoint inventory annotated with allowed roles + AUTHZ-01–AUTHZ-06 results.

---

## 6. Assessment integrity

### 6.1 Server-side timing, grading, and submission — Severity: HIGH

**Requirement**

- **The server owns the clock.** Attempt start time, deadline, and elapsed time are recorded server-side at attempt creation. The client's clock and any client-reported duration are never trusted.
- **The server owns grading.** The client submits answers only. Any `score`, `grade`, `marks`, `correct`, or `passed` field in a submission payload is ignored or rejected — never persisted.
- Answer keys never leave the server before grading, and for students, not after either (AUTHZ-04). Teachers see keys only within their own tenant.
- **Deadline enforcement:** submissions (and per-question autosaves, if any) arriving after the server-side deadline are rejected or graded only up to the deadline state, per a single documented rule. Attempts cannot be started after the assessment window closes.
- **Duplicate submission:** submission is idempotent — one attempt has exactly one final submission record. Re-submitting (double-click, retry, replay) returns the original outcome and does not re-grade, overwrite answers, or create a second result. A documented rule governs whether re-attempts are allowed at all; if allowed, each attempt is a distinct server-created record, never a client-chosen attempt id.
- Attempt state transitions are server-controlled (`not_started → in_progress → submitted/expired → graded`); the client cannot move an attempt backwards or resurrect an expired attempt.
- Concurrent sessions: starting the same attempt from two devices follows one documented rule (second start rejected, or first session invalidated) — silent parallel attempts are not acceptable.

**Verification — test cases**

| # | Test case |
|---|---|
| ASM-01 | Submit an attempt with a forged payload adding `score: 100` / per-question `correct: true` → stored result equals the server-computed grade from the submitted answers only. |
| ASM-02 | Start an attempt, set the client device clock forward past the limit, continue answering → server deadline still fires at true elapsed time; late answers are handled per the documented rule. |
| ASM-03 | Submit, capture the request, replay it verbatim twice → one result record; identical response/outcome; answers unchanged. Double-click the submit button in the UI → same outcome. |
| ASM-04 | Attempt to start an assessment after its window closes, and to submit to an attempt id belonging to another student → both denied (404/409). |
| ASM-05 | Fetch the in-progress assessment payload as a student and grep the raw response for answer-key fields / correct-option flags → none present. |
| ASM-06 | Open the same attempt on two synthetic devices and act on both → behaviour matches the documented concurrency rule. |

**Evidence for the gate:** documented deadline / re-attempt / concurrency rules + ASM-01–ASM-06 results.

---

## 7. Attendance integrity and audit

### 7.1 Attendance edits require an auditable reason — Severity: MEDIUM

**Requirement**

- Attendance is created by the owning teacher only (AUTHZ-01). Students and parents have no attendance write path.
- **Every edit to a saved attendance record requires a non-empty reason** supplied by the editor; the API rejects an edit with a missing/blank reason (400).
- Each edit appends an audit entry — original value, new value, editor id, timestamp (server time), and reason — to an append-only audit log. The current record alone is not the history.
- Audit entries cannot be edited or deleted through any API available to teacher/student/parent roles. Retention per Section 11.
- Bulk attendance submission is atomic per session: a partial failure does not silently save a subset (or, if partial save is designed, the saved/unsaved split is returned explicitly — never silent).

**Verification — test cases**

| # | Test case |
|---|---|
| ATT-01 | Edit a saved attendance mark with no reason, and with a whitespace-only reason → both rejected 400; record unchanged. |
| ATT-02 | Edit with a reason → audit log shows before/after values, editor, server timestamp, and the exact reason; make a second edit → two ordered audit entries exist, the first unaltered. |
| ATT-03 | As the owning teacher, attempt to modify/delete an audit entry via any endpoint → no such path succeeds. As a student/parent → audit log is not readable at all (unless a designed, read-only own-child view is documented). |
| ATT-04 | Submit bulk attendance with one deliberately invalid row → behaviour matches the documented atomicity rule; re-read the session and compare row-by-row. |

**Evidence for the gate:** ATT-01–ATT-04 results; audit-log schema shown with synthetic rows.

---

## 8. Input validation, XSS, and content handling

### 8.1 General validation and output safety — Severity: HIGH

**Requirement**

- All API inputs are validated server-side against a schema (type, length, range, enum) per endpoint; unknown/extra fields are rejected or stripped — in particular fields named like `teacher_id`, `role`, `score`, `is_admin` (mass-assignment guard, cf. MT-04, ASM-01).
- Errors return no stack traces, SQL, file paths, or framework internals.
- The React client renders all user-supplied text (names, notes, reasons, group titles) as text, never as HTML. Any rich-text/markdown feature, if ever added, requires sanitisation and a delta review — none is in MVP scope.
- Security headers on web responses: `Content-Security-Policy` (no `unsafe-inline` for scripts in production without documented exception), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and HSTS on the production origin.
- File uploads, if any exist in MVP, are type- and size-checked server-side, stored outside the web root, and served with safe `Content-Type` / `Content-Disposition`. If MVP has no uploads, the builders state so in writing and no dormant upload endpoint ships.

**Verification — test cases**

| # | Test case |
|---|---|
| INP-01 | Create/edit a group and a profile with the name `<script>alert(1)</script>` and `"><img src=x onerror=alert(1)>` → value renders as inert text in teacher, student, and parent views; no script executes; CSP header present on the page response. |
| INP-02 | Fuzz each create/update endpoint with wrong types, oversized strings (10× documented max), negative numbers, and extra privileged fields → 400s with generic bodies; no 500s; no privileged field takes effect. |
| INP-03 | Trigger a server error (malformed id, invalid JSON) → response contains no stack trace, SQL fragment, or filesystem path. |

**Evidence for the gate:** INP-01–INP-03 results; production header capture.

### 8.2 YouTube URL parsing — Severity: HIGH

**Requirement**

- Lesson input accepts a YouTube URL (or bare id) and the server extracts and stores **only the video ID**. The stored ID must match `^[A-Za-z0-9_-]{11}$`.
- Accepted input shapes are an explicit allowlist: `youtube.com/watch?v=ID`, `youtu.be/ID`, `youtube.com/embed/ID`, `youtube.com/shorts/ID` (and the `www.` / `m.` host variants). Everything else is rejected — including look-alike hosts (`youtube.com.evil.example`, `notyoutube.com`), URLs with the id in a different parameter, and URLs carrying extra query/fragment payloads that change meaning.
- Playback embeds are constructed server-side (or from the stored ID only) against the fixed `https://www.youtube-nocookie.com/embed/<ID>` origin. A stored or supplied URL is never placed into an `href`/`src`/iframe verbatim.
- Non-YouTube video URLs are rejected in MVP (the provider layer is replaceable later; adding a provider requires a delta review of its parser).

**Verification — test cases**

| # | Test case |
|---|---|
| YT-01 | Submit each allowlisted shape with a valid synthetic 11-char id → accepted; stored value is exactly the id; rendered embed URL is the fixed nocookie origin + that id. |
| YT-02 | Submit `https://youtube.com.evil.example/watch?v=AAAAAAAAAAA`, `https://evil.example/?v=AAAAAAAAAAA`, a `javascript:` URL, a URL with `v=` empty, a 10-char and a 12-char id, and an id containing `/`, `"`, or `<` → all rejected 400; nothing stored. |
| YT-03 | Submit a watch URL with extra parameters (`&list=`, `#fragment`, a second `v=`) → either rejected or normalised to the single extracted id, per the documented rule; the rendered embed contains no attacker-supplied parameter. |

**Evidence for the gate:** documented accepted-shape list + YT-01–YT-03 results.

---

## 9. Notifications

### 9.1 Dedupe and fan-out correctness — Severity: MEDIUM

**Requirement**

- Notifications are generated server-side from domain events (session scheduled, assessment published, result released, attendance recorded — as designed) and are **idempotent per event**: retrying or re-running the generator for the same event creates no duplicates. A uniqueness key (event id + recipient id + type) is enforced in the database, not only in code.
- Recipients are resolved server-side from current enrolment / parent-link state at send time, scoped per tenant (Section 3). A notification about Teacher A's group can only reach A's enrolled students and their linked parents.
- Notification content contains the minimum necessary (Section 10): no grades in push/email subject lines or bodies unless Mahmoud explicitly approves that content rule; a notification never includes another child's data.
- Unsubscribe / preference controls affect only the recipient's own notifications.

**Verification — test cases**

| # | Test case |
|---|---|
| NOT-01 | Trigger one domain event, then re-run/retry its notification job twice → each intended recipient has exactly one notification for that event. |
| NOT-02 | Trigger an event in Teacher A's group → assert zero notifications created for Teacher B's students/parents and for unenrolled former students. |
| NOT-03 | Inspect generated notification payloads for a results event → content matches the approved minimum (no unapproved grade data); no payload names a second child. |

**Evidence for the gate:** NOT-01–NOT-03 results; the DB uniqueness constraint shown.

---

## 10. Data minimisation and protection of minors

### 10.1 Collect less, expose less — Severity: HIGH

**Requirement**

- **Field inventory before build:** every personal-data field collected for students, parents, and teachers is listed with its purpose. A field with no stated purpose is not collected. In particular, MVP must justify in writing any collection of: date of birth (prefer school year / grade level), national ID (default: **do not collect**), precise address (default: do not collect), photos of minors (default: do not collect), health or behavioural notes (default: do not collect).
- Students are minors: accounts are created by invitation via a teacher and/or parent (4.4); there is no public sign-up, no public profile, no discoverability/search of students by other users, and no student-to-student messaging in MVP unless separately designed and reviewed.
- API responses return only the fields the calling role needs (a parent roster view, if any, shows own child only — never a full class list with other children's names; a student never receives classmates' personal data).
- Guardian consent and the lawful basis for processing minors' data under Egyptian data-protection law (Personal Data Protection Law No. 151 of 2020) must be settled by Mahmoud / legal counsel **before any real student data is entered**. This review flags the obligation; it does not give legal advice and does not clear it.
- No real student data is used in development, testing, demos, screenshots, or AI-agent sessions. Development and QA use synthetic data only.
- Analytics / error-reporting tooling, if added, must be configured to exclude minors' personal data and assessment content from payloads, and requires a delta note in this file.

**Verification — test cases**

| # | Test case |
|---|---|
| MIN-01 | Compare the shipped student/parent/teacher schemas against the approved field inventory → no extra personal-data field exists in DB or API payloads. |
| MIN-02 | As a parent and as a student, call roster / group-member endpoints → responses contain no other child's personal data beyond what the inventory explicitly approves (default: none). |
| MIN-03 | Search the dev/test databases and repo fixtures for realistic personal data → only clearly synthetic records exist. |

**Evidence for the gate:** approved field inventory + MIN-01–MIN-03 results + written confirmation that the consent/lawful-basis question has an owner and a decision before real data entry.

---

## 11. Backup, retention, and deletion

### 11.1 Backups — Severity: MEDIUM

**Requirement**

- Production PostgreSQL is backed up automatically on a documented schedule (at least daily), with backups encrypted at rest and access-restricted to the operator account — never downloadable via the application API.
- A **restore test** (into an isolated environment, synthetic or production-shaped data) is performed before launch and its result recorded at the gate. An untested backup is treated as no backup.
- SQLite dev databases are never a backup source and never contain production data (Section 1).

### 11.2 Retention and deletion — Severity: MEDIUM

**Requirement**

- A written retention schedule exists before launch covering: account data, attendance records, assessment attempts/results, audit logs (Section 7), notifications, and backups (backup expiry must match the schedule, so deleted data does not live forever in backups).
- Deletion paths exist and are tested for: teacher closes a workspace / subscription ends; parent requests deletion of a child's data; student leaves a teacher (that teacher's copy of enrolment-scoped data is handled per the schedule — the student's account and other teachers' data are unaffected).
- Deletion is verifiable: after a deletion completes, the data is absent from API responses, exports, and search/list endpoints. Soft-delete, if used, excludes the data from all user-facing reads and has a documented hard-delete deadline.
- Audit logs are retained per the schedule even when the underlying record is deleted (entries are pseudonymised if they contain personal data).

**Verification — test cases**

| # | Test case |
|---|---|
| RET-01 | Delete a synthetic student enrolment from Teacher A → student's A-context data is gone per the schedule; the same student's Teacher B access and data are fully intact. |
| RET-02 | Execute a child-data deletion request → verify absence across detail, list, export, and notification-history endpoints; verify the audit entries behave as documented. |
| RET-03 | Restore the most recent backup into an isolated environment → application boots against it and synthetic spot-check records match. |

**Evidence for the gate:** retention schedule document + RET-01–RET-03 results, including the dated restore test.

---

## 12. Secrets and configuration hygiene

### 12.1 Secrets handling — Severity: CRITICAL

**Requirement**

- **No secret reaches the client.** Database credentials, session/JWT signing secrets, and any future platform key with elevated privileges (e.g. a Supabase `service_role` key, if Supabase is adopted later) exist only in server-side environment configuration. The client bundle is built only from explicitly public, prefixed variables (e.g. `VITE_PUBLIC_*`), and the build fails or is reviewed if a non-public variable is referenced from client code.
- The repository contains a `.env.example` listing variable **names with placeholder values only**. Real `.env` files are git-ignored. No secret — real or formerly real — is committed at any point in git history.
- Secrets are unique per environment (dev / staging / production never share a signing secret or DB password) and are rotatable without a code change; the rotation procedure is written down.
- Production secrets are not present on developer machines beyond the local dev environment's own values, and never appear in chat, tickets, screenshots, or this document.
- Dependency and secret scanning run in CI (or, at minimum, a documented pre-push check) before the gate.

**Verification — test cases**

| # | Test case |
|---|---|
| SEC-01 | Grep the full repo and git history for secret patterns (key prefixes, `service_role`, `password=`, private-key headers) and for real hostnames/credentials → zero hits; `.env.example` contains placeholders only; `.env` is listed in `.gitignore`. |
| SEC-02 | Download the production client bundle and grep it for the DB host, signing secret, and any elevated-privilege key material → zero hits. List every `VITE_*` variable baked into the bundle → each is on the approved public list. |
| SEC-03 | Rotate the session signing secret in a test environment per the written procedure → old sessions are invalidated, new logins work, no code change was needed. |

**Evidence for the gate:** SEC-01–SEC-03 results; the public-variable allowlist.

### 12.2 Platform hardening baseline — Severity: MEDIUM

**Requirement**

- TLS everywhere in production (HTTP redirects to HTTPS; HSTS per 8.1). Dev-only HTTP is confined to localhost.
- Database accepts connections only from the API (network rule / bind config), uses a least-privilege application user (no superuser for the app), and never uses default credentials.
- Admin/operator access to production (hosting, DB console) is by individual account with MFA where the platform supports it. (Enrolment is Mahmoud's own action on his accounts; this review records it as a gate checklist item, it is not performed by the reviewer.)
- Dependencies are pinned via lockfile; `npm audit` (or equivalent) is run on an open network before launch and the result recorded — an unrun audit is an open finding, not a pass.
- Error monitoring, if enabled, scrubs passwords, tokens, and minors' personal data from payloads (cf. 10.1).

**Verification — test cases**

| # | Test case |
|---|---|
| SEC-04 | Request the production site over `http://` → redirected to HTTPS; TLS certificate valid for the production origin. |
| SEC-05 | Attempt a DB connection from outside the API host/context with the application credentials → refused by network/config rules. Confirm the app connects as a non-superuser role. |
| SEC-06 | Produce the dependency-audit output for the production lockfile → recorded at the gate with High/Critical findings either fixed or formally risk-accepted. |

**Evidence for the gate:** SEC-04–SEC-06 results.

---

## 13. Pre-launch gate

> To be completed by the security reviewer in a follow-up pass against the built product, on the PostgreSQL build, before any real student data is entered. Every Critical and High item above must be evidenced PASS, or formally risk-accepted in writing by Mahmoud, before launch. Nothing in this section is pre-approved by the kickoff review.

**Gate checklist (completed at the pre-launch gate, 2026-11-23 — full evidence in the "Pre-launch gate — results 2026-11-23" section appended to this document):**

- [x] Endpoint inventory complete and annotated with allowed roles (supports AUTHZ-06, IDOR-04) — *inventory enumerated from `apps/api/src/server.ts` at the gate; see results §A. No standalone inventory document exists — Low gap, tracked.*
- [ ] Multi-tenant isolation: MT-01 – MT-11 PASS — **PARTIAL.** All id-addressed and list routes probed return 404 cross-tenant (PASS), but two cross-tenant **write** paths FAIL: explicit `student_user_ids` targeting in assessment assign / video create (F-01) and attendance records for foreign students (F-02). MT-06: no export endpoint exists. MT-10: no unlink/remove endpoint exists to probe.
- [x] IDOR: IDOR-01 – IDOR-04 PASS — *for id-addressed reads/writes via workspace routes (404). IDOR-03: no signed download URLs exist in the product.*
- [ ] Password storage: AUTH-01 – AUTH-03 PASS; hashing algorithm + parameters recorded — **PARTIAL.** AUTH-01 PASS (scrypt, N=16384 r=8 p=1, 16-byte salt, 64-byte hash). AUTH-03 PASS. AUTH-02 FAIL on policy: minimum length is 8, not 10, and there is no common-password blocklist (F-06).
- [ ] Student identifier / no-email account design approved in writing; AUTH-04 – AUTH-05 PASS — **PARTIAL.** Design is recorded (DECISIONS #17/#25/#30: username+password, parent link code, under-15 guardian consent). AUTH-05 equivalent PASS for unlinked-child access (404). AUTH-04 PARTIAL: link code is 32-bit and the link endpoint is unthrottled (F-07/F-13). Under-15 activation is non-atomic (F-09).
- [ ] Session/JWT design documented; AUTH-06 – AUTH-09 PASS — **PARTIAL.** Design documented (DECISIONS #17/#30: HMAC-signed token, 7-day life). AUTH-08 PASS (tampering rejected). AUTH-06 FAIL (cookie lacks `Secure`; web client stores the token in `localStorage`) and AUTH-07 FAIL (no server-side revocation; pre-reset sessions stay valid) — F-04/F-08. AUTH-09 not separately probed (see results §B).
- [ ] Invite + reset tokens hashed at rest, single-use, expiring, revocable: AUTH-10 – AUTH-14 PASS — **PARTIAL.** AUTH-10 PASS in the DB token columns (SHA-256 at rest, verified byte-level) but FAIL via audit-log leakage in non-production mode (F-10). AUTH-11 PASS for invites (revoked → 404) and reset replay (400). AUTH-12 PASS by code + configuration (reset 60 min; student invite default 7 days — a documented product deviation from the 72 h activation guidance, DECISIONS #30). AUTH-14 PASS for response shape, but a replacement reset token does **not** invalidate earlier ones (F-05).
- [ ] Rate limits documented with exact values; AUTH-15 – AUTH-16 PASS — **PARTIAL.** AUTH-15 PASS with values now recorded: login only, >10 attempts / 5 min per identifier+IP, in-memory (429 first fired at attempt 11). AUTH-16 FAIL: forgot / invite-accept / parent-link are unthrottled (F-07).
- [x] Role authorisation: AUTHZ-01 – AUTHZ-06 PASS — *probed: student and parent replays of teacher routes → 404; student→classmate attempt → 404; forged role header ignored; unauthenticated → 401 on every probed route.*
- [x] Assessment integrity: ASM-01 – ASM-06 PASS — *ASM-01/02/03/04/05 PASS probed (forged score ignored; answers after expiry refused 400 `TIME_EXPIRED`; duplicate submit idempotent; start after deadline refused; no answer keys in student payloads). Post-expiry submit grades pre-expiry saved answers and flags `expired` — the documented rule. ASM-06 concurrency: resume-same-attempt semantics in code, not device-probed (Unverified, Low).*
- [ ] Attendance audit: ATT-01 – ATT-04 PASS — **PARTIAL.** ATT-01/02 PASS (reason required on editing submitted attendance; edit rows written to `attendance_edits`). ATT-03 PASS by absence of any audit-mutation endpoint (teacher audit read is own-workspace only). ATT-04 FAIL: bulk attendance writes are non-atomic (F-12).
- [ ] Input validation / XSS / headers: INP-01 – INP-03 PASS — **PARTIAL.** INP-03 PASS (generic error bodies, no stack/SQL). INP-01 PASS by construction (no HTML rendering sinks in the web client; React text rendering) — not browser-probed. INP-02 spot PASS. Headers FAIL: API responses carry no CSP / `nosniff` / HSTS / Referrer-Policy (F-11); production host headers unverified.
- [x] YouTube parsing: YT-01 – YT-03 PASS; accepted-shape list documented — *7 hostile shapes rejected 400; 5 legitimate shapes normalised to the bare 11-char ID; only the ID is stored; the web player passes the stored ID to the YouTube IFrame API (it does not use the `youtube-nocookie` embed origin required by §8.2 — Low deviation, tracked in results §B).*
- [ ] Notification dedupe + scoping: NOT-01 – NOT-03 PASS — **PARTIAL.** NOT-01 PASS by construction (DB `UNIQUE(user_id, dedupe_key)` + outbox `dedupe_key UNIQUE`, duplicates silently dropped). NOT-02 FAIL via F-02 (a foreign student received an absence notification). NOT-03 OPEN: result notifications to guardians include the score in the body — needs Mahmoud's explicit content decision per §9.1.
- [x] Data minimisation: field inventory approved; MIN-01 – MIN-03 PASS — *for the demo build: schemas collect no national ID, no precise address, no photos, no health notes; seed and all gate test data are synthetic (MIN-03 PASS). Roster exposure: parents/students receive no classmate lists (probed via role routes).*
- [ ] Guardian consent / lawful basis for minors' data: owner named, decision recorded (Mahmoud / legal) — **OPEN — owner item.** Not cleared by this gate; blocks real student data, not the demo launch. See `docs/LEGAL_PRIVACY.md` and DEPLOY.md Option B caution.
- [ ] Backup restore test performed and dated; retention schedule approved; RET-01 – RET-03 PASS — **NOT DONE.** No restore test was performed and no deletion endpoints exist in the API inventory (RET-01/02 cannot pass). Acceptable for a demo-data launch only; blocks real data.
- [ ] Secrets hygiene: SEC-01 – SEC-03 PASS; public-variable allowlist recorded — **PARTIAL.** SEC-01 PASS (full-tree scan: zero committed secrets, no `service_role` keys anywhere, `.env.example` placeholders only, `.gitignore` verified at gate close to cover `.env*`, `*.db`, `data/`, `*.keystore`, `*.jks`, `signing.properties`, `ANDROID_SIGNING.local.md`). SEC-02 PASS by scan (client bundle contains no server secret material; the only baked web variable is `VITE_API_BASE`). SEC-03 FAIL by design: rotating the signing secret invalidates sessions, but there is no documented rotation procedure, and a hard-coded fallback secret ships in `auth.ts` (F-10).
- [ ] Hardening baseline: SEC-04 – SEC-06 PASS; dependency audit output recorded — **NOT VERIFIED.** Production origin does not exist yet (SEC-04/05 not applicable pre-deploy). SEC-06 could not be run: `apps/api` has no lockfile and the web audit was blocked by the sandbox registry policy — dependency posture unknown (the API has zero runtime dependencies by design, which bounds but does not close this).
- [ ] Operator accounts (hosting / DB) have MFA enabled — confirmed by Mahmoud — **OPEN — owner item, not confirmed to the reviewer.**
- [x] No real student data present in any dev / test / staging environment — *confirmed for this workspace: seed data is explicitly fake and refuses `NODE_ENV=production`; all gate probes used synthetic accounts.*
- [ ] Open Medium findings listed with fix-or-accept decision for each — **listed in the results section (F-01 – F-13) with gate conditions C1 – C7; decisions are Mahmoud's.**

**Gate outcome:** ☒ **GO-WITH-CONDITIONS** for the 2026-11-24 launch **scoped to demo data only** (SQLite single-instance route, no real student/parent data) — conditions C5 and C7 apply to that launch. **NO-GO for any real student data** until conditions C1 – C4 and C6 are met and re-verified. Recorded by the Senior Application Security Engineer + DevSecOps reviewer, 2026-11-23, against the working tree as built on 2026-11-23 (repository not yet committed; `npm test` 8/8 PASS at gate time). Full results below.

---

## 14. Out of scope at kickoff

- Payments / PCI (no payments in MVP).
- Native mobile app security (MVP is PWA / responsive web; a native app requires a delta review).
- Supabase-specific controls (RLS policies, anon/service-role key split) — required as a delta review **if and when** Supabase is adopted.
- Legal advice on Egyptian PDPL compliance — flagged as an obligation in 10.1; owned by Mahmoud / counsel.
- Load / penetration testing by an external firm — recommended before public launch beyond the pilot cohort; not part of this review.

---

*End of kickoff review. Next step: builders work against Sections 3–12; security re-engages at the Section 13 gate against the built product.*


---

## Pre-launch gate — results 2026-11-23

**Reviewer:** Senior Application Security Engineer + DevSecOps (standing READ-ONLY role). This pass reviewed and probed; it changed no application code. The only file written is this document.
**Build reviewed:** working tree of `~/workspace/tutoring-platform/` as built on 2026-11-23 (repo initialised, nothing committed yet — no commit identifier exists). Components: `apps/api` (zero-dependency Node TypeScript API; own scrypt password auth; HMAC session tokens; invite/reset tokens SHA-256-hashed; tenant checks server-side returning 404 cross-tenant), `apps/web` (React + Vite PWA), `apps/android` (Capacitor shell over the same web build), `supabase/migrations` (Postgres canonical schema `0001` + RLS layer `0002`).
**Method:** full code read of `apps/api/src/{server,auth,db,notify,seed}.ts`, `packages/shared/src/index.ts`, `apps/web/src/{api,App}.tsx`, migrations, `DECISIONS.md`, `DEPLOY.md`; `npm test` re-run; ~90 live probes against the API started locally on scratch ports with throwaway SQLite files (two teachers, three students, a parent, assessments, videos, invites, resets), followed by byte-level inspection of the probe databases. All data synthetic. No real data and none of Mahmoud's credentials were used.
**Scope note:** the runnable product today is the **SQLite** route (DEPLOY.md Option A). The Postgres data-access adapter does not exist yet — DEPLOY.md states this plainly — so **nothing in this gate verifies the PostgreSQL build or the RLS layer**. Kickoff §1 required a Postgres re-run before the gate for real data; that requirement stands and is carried into condition C6.

### A. What was verified — CONFIRMED PASS

- **Test suite:** `cd apps/api && npm test` → **8/8 PASS** (domain + integration, including the suite's own cross-tenant checks).
- **Cross-tenant / IDOR (reads and id-addressed writes):** Teacher B → Teacher A across workspace, groups list/detail, sessions, students list/detail, assessments, results, question-bank, videos, audit, reports, invites, parent-requests, group create, and settings — **all 404**, no B-visible leakage. Nested-route swap (B's workspace id + A's group id) → 404. Body-spoofed `workspace_id`/`teacher_id` on create is ignored (resource created under the caller's own workspace). B's attempt to revoke A's invite changed nothing.
- **Student ↔ student:** classmate's attempt GET / answer PUT / submit POST → **404** in all three. Teacher B's student starting Teacher A's assignment → 404.
- **Parent scoping:** unlinked parent → child detail and parent-request → **404**; wrong link code → 404; correctly linked parent → own child 200, the *other* child of the same teacher → 404.
- **Role ceilings:** student and parent replays of teacher write/read routes → 404; a forged `x-role: teacher` header is ignored (authorisation follows the server-side session + membership only). Unauthenticated calls → 401 on every probed route.
- **Password storage (AUTH-01):** `scrypt$<16-byte salt hex>$<64-byte hash hex>`, parameters N=16384, r=8, p=1 (Node `scryptSync`); identical passwords produce different hashes; **no plaintext password bytes anywhere in the DB or WAL** (searched for the probe passwords).
- **Invite / reset tokens at rest (AUTH-10, DB columns):** every `invitations.token_hash` and `password_resets.token_hash` is a 64-char SHA-256 hex; for two live invite tokens the stored value equals SHA-256(plaintext) and the plaintext appears **nowhere** in the DB/WAL bytes. Reset tokens: 60-minute expiry, `used_at` set on use, **replay → 400** (single-use confirmed live). Revoked invite → 404 on both the info GET and activation POST. Forgot-password returns an identical response shape for existing and non-existent accounts.
- **Login abuse controls (partial):** wrong-password and non-existent-account failures are byte-identical (`401 Invalid credentials`). Login throttling fires: **429 first returned at attempt 11** within 5 minutes per identifier+IP.
- **Token integrity (AUTH-08):** a session token with a tampered signature and a garbage token both → 401. Sessions are HMAC-SHA-256 over the payload with a timing-safe comparison; 7-day expiry is enforced in the token.
- **Assessment integrity:** the start-attempt and get-attempt payloads contain **no `is_correct` or correct-option markers** (raw JSON inspected). A submit body carrying forged `score`/`max_score`/`passed`/`correct` fields was **ignored** — the stored result was the server-computed 1/2. Duplicate submit is idempotent (`already_submitted`, one result). Starting after the assessment deadline → 400. Answers PUT after the attempt's server-side expiry → **400 `TIME_EXPIRED`**; a post-expiry submit grades only the pre-expiry saved answers and flags `expired: true` (the documented rule, DECISIONS #21 family).
- **YouTube validation (YT-01/02/03):** rejected with 400: `youtube.com.evil.example`, `notyoutube.com`, `evil.example/?v=…`, a `javascript:` URL, an empty `v=`, a short ID, and a 12-char ID. Accepted and normalised to exactly the bare 11-char ID: `watch?v=` (including with extra `&list=` parameters), `youtu.be` (with tracking params), `/shorts/`, `/embed/`, and a bare ID. Only the ID is stored.
- **Attendance reason rule (ATT-01/02):** editing already-submitted attendance without a reason → 400 `REASON_REQUIRED`; with a reason → 200 and an `attendance_edits` row (old/new status, editor, reason) is written.
- **Notification dedupe (NOT-01):** enforced in the database — `notifications UNIQUE(user_id, dedupe_key)` and `notification_outbox.dedupe_key UNIQUE`, duplicates silently dropped in code.
- **Secrets hygiene (SEC-01/02):** full working-tree scan (excluding `node_modules`) found **zero** committed secrets: no private keys, no keystores, no real `.env` files, **no `service_role` keys anywhere** (the string appears only in RLS design comments in `0002`). `.env.example` and `docker-compose.yml` contain placeholder values only (verified by classification, values not reproduced here). `git check-ignore` at gate close confirms coverage for `.env`, `.env.*`, `*.db`, `data/`, `*.keystore`, `*.jks`, and `ANDROID_SIGNING.local.md`. The built web/Android bundles contain no server secret material; the only build-time web variable is `VITE_API_BASE`. (Note: the root `.gitignore` gained its keystore/signing lines *during* this gate — the file changed under the reviewer, who edited nothing; coverage is confirmed as of gate close, and the first commit must be checked to include the final `.gitignore`.)
- **Error handling (INP-03):** malformed IDs and malformed JSON return generic `{error, message}` bodies — no stack traces, SQL, or file paths.
- **XSS surface (INP-01, by construction):** no `dangerouslySetInnerHTML`, `innerHTML`, or `document.write` anywhere in `apps/web/src`; all user-supplied text renders through React text nodes.
- **Demo-data hygiene:** the seed is explicitly fake, refuses to run with `NODE_ENV=production`, and the shipped dev database contains only demo accounts.

### B. Confirmed findings (evidence-backed; severity per §2 scale)

- **F-01 — HIGH — Explicit student targeting is not tenant-validated (assessment assign + video create).** `POST /ws/:wid/assessments/:id/assign` with `student_user_ids` (and `POST /ws/:wid/videos` with `student_user_ids`) accepts arbitrary user IDs with no enrolment/workspace check. **Probed:** Teacher A assigned an assessment directly to Teacher B's student → `201, students=1`, and the assignment appeared in B's student's own list. This is a cross-tenant write + notification fan-out to another tenant's minor. Group-based assignment *is* correctly scoped; only the explicit-ID path is open. (MT-03/MT-05, §3.1, §9.1.)
- **F-02 — HIGH — Attendance records accept foreign students, with cross-tenant notification.** `POST /ws/:wid/sessions/:sid/attendance` never checks that a record's `student_user_id` is enrolled in the session's group/workspace. **Probed:** Teacher A marked Teacher B's student `absent` in A's own session → 200, and B's student received an absence notification from A's workspace (guardians of that student would also be notified). (MT-05, §3.1, §9.1/NOT-02.)
- **F-03 — MEDIUM — Video progress writes are not assignment-checked.** `POST /student/videos/:id/progress` verifies only that the video exists and is unexpired. **Probed:** Teacher B's student, who cannot see Teacher A's video in any list, wrote progress to it → 200. Read paths are correctly scoped, so the impact is integrity pollution of the owning teacher's progress views, not disclosure.
- **F-04 — HIGH (for real data) — Sessions are never revoked server-side.** Session tokens are stateless HMAC with no server-side session record: there is no logout endpoint (the web "logout" only clears local storage), and **a password reset does not invalidate existing sessions — probed: the pre-reset session still returned 200 after a successful reset.** This breaks §4.3/§4.4 and weakens MT-10-style unlinking (a removed student's token stays valid for its full 7 days wherever membership is not re-checked — most routes do re-check membership per request, which limits, but does not close, the gap).
- **F-05 — MEDIUM — Replacement reset tokens do not invalidate earlier ones.** Issuing a new forgot-password token leaves all previous unused tokens valid until their 60-minute expiry (probe DB held 16 reset rows, 15 still unused/live). §4.4 requires invalidation on replacement.
- **F-06 — MEDIUM — Password policy below §4.1.** Minimum length is **8** (review requires 10) and there is **no common-password blocklist** — probed: `password123` and a 9-character password were both accepted (201). The demo accounts' shared password pattern makes this concrete for a minors' product.
- **F-07 — MEDIUM — Only login is rate-limited.** Forgot-password, invite activation, and parent-link have **no throttling** — probed: 15 rapid forgot requests produced 15 live reset tokens and no 429. The login limiter itself is per identifier+IP and in-memory (lost on restart, not shared across instances), so the per-account half of AUTH-15 is not met either.
- **F-08 — MEDIUM — Session token kept in `localStorage`; cookie missing `Secure`.** The server issues an `HttpOnly; SameSite=Lax` cookie, but the web client actually stores the bearer token in `localStorage` (`tp_token` in `apps/web/src/api.ts`), readable by any script running in the page — §4.3 says session credentials must not live there when a cookie design is feasible, and one already exists server-side. The cookie itself lacks the `Secure` flag. (AUTH-06.)
- **F-09 — MEDIUM — Under-15 activation is non-atomic; the consent refusal does not roll back.** Activating an invite for an under-15 without a guardian email returns `400 GUARDIAN_REQUIRED`, but the user row and workspace membership were already committed — **probed: the refused child account could immediately log in (200)**. It holds no enrolment, so classroom access is limited, but an account for a minor exists without the guardian-consent step the product promises (DECISIONS #25), and the username is burned.
- **F-10 — MEDIUM — Development-mode token leakage + fallback signing secret.** When `NODE_ENV !== "production"`: (a) `POST /api/auth/forgot` returns the **raw reset token in the response body**; (b) the guardian-invite plaintext token is written into `audit_logs.meta_json` — **confirmed in the probe DB: an audit row contains a plaintext token that matches a live invitation's hash**. Separately, `auth.ts` falls back to a hard-coded, publicly readable signing secret when `JWT_SECRET` is unset: a production deploy that forgets the variable has **forgeable sessions**. The demo launch must therefore run with `NODE_ENV=production` and a real `JWT_SECRET` (condition C5); the fallback should fail fast in a future fix.
- **F-11 — LOW — No security headers.** API responses carry no `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, or HSTS (all absent in probed responses). Production web-host headers are unverified (no production origin exists yet).
- **F-12 — LOW — Bulk attendance is non-atomic.** Records are written one by one in a loop; a mid-loop refusal (e.g. `REASON_REQUIRED`) leaves earlier records already updated (code-confirmed; §7.1/ATT-04).
- **F-13 — LOW — Parent link code is 32-bit and permanent.** `link_code` is 8 hex characters, shown to the teacher, never rotated, and the link endpoint is unthrottled (with F-07). Online guessing is impractical at 2³², but for a minors' product the code should be longer or the endpoint throttled.
- **Deviations noted, not failed:** (i) student invite default expiry is 7 days with up to 30 uses (DECISIONS #30) — a deliberate multi-use group-invite design that differs from §4.4's single-use/72 h activation model; the guardian invite is single-use. Mahmoud should formally risk-accept or tighten this. (ii) The web player uses the standard YouTube IFrame API with the stored video ID rather than the `youtube-nocookie` embed origin named in §8.2 — the ID-only storage rule (the security substance) is met. (iii) Guardian result notifications include the score in the body (see NOT-03 in §13) — a product decision needing Mahmoud's explicit approval. (iv) No export, account-deletion, student-removal, or guardian-unlink endpoints exist yet — several §11/MT-10 requirements are therefore *absent features*, not failed controls.

### C. Unverified — explicitly NOT evidenced by this gate

- **PostgreSQL build and the RLS layer (`0001`/`0002`):** never executed against a running Postgres in this gate; the API cannot speak to Postgres yet (no adapter). All PASS results above are **SQLite-route results**.
- **Backup / restore (RET-03) and retention/deletion (RET-01/02):** no restore test performed; no deletion paths exist to test.
- **Dependency audit (SEC-06):** `apps/api` has no lockfile (`npm audit` → ENOLOCK); the web audit request was blocked by the sandbox registry policy. Dependency posture is **unknown**, mitigated only by the API's zero-runtime-dependency design.
- **Production hardening (SEC-04/05):** no production origin, TLS, or DB network rules exist yet to check. Operator-account MFA: not confirmed.
- **CSRF (AUTH-09):** not separately probed; the web client's bearer-header pattern is not ambient, but the server also accepts the session cookie, so this closes only together with F-08.
- **Attempt concurrency (ASM-06):** code implements resume-the-same-attempt; not probed from two devices.
- **Guardian consent / PDPL lawful basis:** an owner/legal item (Mahmoud / counsel), flagged since kickoff §10.1; this gate does not clear it.

### D. Verdict

**GO-WITH-CONDITIONS — for tomorrow's (2026-11-24) launch with demo data only.** The core tenant boundary for reads, role ceilings, password/token storage, assessment grading integrity, and YouTube handling are evidenced working, and every confirmed cross-tenant issue is a *write-path targeting* flaw that demo data does not expose to real-world harm.

**NO-GO for real student/parent data** until the conditions below are fixed and re-verified by this reviewer.

**Conditions:**

- **C1 (before any real data; fixes F-01, F-02, F-03):** validate every explicit `student_user_ids` target — and every attendance record's student — against enrolment in the caller's workspace (and the session's group for attendance); require an assignment before video-progress writes. Re-probe cross-tenant after the fix.
- **C2 (before real data; F-04, F-05):** a session revocation story — server-side sessions or a token-version check — so logout, password reset, and unlinking invalidate existing sessions; invalidate outstanding reset tokens when a replacement is issued.
- **C3 (before real data; F-06, F-07, F-13):** password minimum 10 + common-password blocklist; rate limits on forgot-password, invite activation, and parent-link; consider a longer link code.
- **C4 (before real data; F-09):** make invite activation atomic (validate guardian requirements before any insert, or wrap in a transaction) so a refused activation creates nothing.
- **C5 (applies to tomorrow's demo launch itself; F-10):** run the demo deployment with `NODE_ENV=production`, a real unique `JWT_SECRET` set in the environment, and `WEB_ORIGIN` set to the real origin, over HTTPS. Without this, the demo itself leaks reset tokens in responses and may run on the public fallback secret.
- **C6 (before real data):** build the Postgres adapter, run migrations `0001`/`0002`, and re-run this entire gate against the PostgreSQL build per §1; perform and date a backup restore test; ship the retention/deletion paths (§11).
- **C7 (owner decisions, Mahmoud):** explicitly approve or change (a) score-in-notification-body (NOT-03), (b) the 7-day/30-use student invite deviation from §4.4, and (c) confirm MFA on the hosting/DB operator accounts; the PDPL guardian-consent item remains owner-held and blocks real data independently of this review.

*End of pre-launch gate results, 2026-11-23. Reviewer remains READ-ONLY: fixes belong to the builders; this reviewer re-verifies on request.*
