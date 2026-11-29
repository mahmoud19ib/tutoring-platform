# Project Status — Private Tutoring SaaS Platform

| Field | Value |
|---|---|
| Date of this status | **2026-11-23** |
| Status type | Initial version — build day |
| Target live date | **Tomorrow, 2026-11-24** |
| Product scope | Phase 1 complete + Phase 2 core + Phase 3 core + Reports/KPIs basics (Phase 4 out, data-model room only) — see `docs/PRD.md` |
| Overall status | 🟡 **BUILD IN PROGRESS — GO/NO-GO verdict pending** (verdict section in PRD §11 is intentionally blank until the release gate completes) |
| Data rule | Fake demo data only. No real student data in any environment. |

> This is the living status file for the project. Update it at each milestone and at the release gate. Keep entries dated, factual, and evidence-based — link or name the proof (test run, review, demo), do not assert completion without it.

---

## 1. Summary (2026-11-23)

The product scope is settled and documented in PRD v1.0 (`docs/PRD.md`, dated 2026-11-23). The build target for live tomorrow (2026-11-24) is:

- **Phase 1 — complete:** workspaces & password auth (no OTP), invite activation + reset links, groups & recurring schedules, session generation & lifecycle (cancel excluded from rates; postpone → new session), enrolments (multi-group, multi-teacher, history preserved), attendance (5 states, edits with mandatory reason, make-up in attended group), parent read-only view (multi-child, multi-teacher) + absence explanations + correction requests, audit log, Arabic-first RTL + EN toggle.
- **Phase 2 — core:** MCQ builder, question bank basics, assignment with student + question-version snapshots, timed attempt (server timer + server grading, Deadline ≠ Duration, local auto-save + sync), results for teacher/student/parent, per-question stats basics.
- **Phase 3 — core:** YouTube Unlisted link pasted by teacher, assignment to groups/students, in-app access expiry, playback progress events at 25/50/75/100 — no assessment gating, no focus claims.
- **Reports/KPIs — basics:** attendance rate, assessment completion, North Star = Weekly Active Groups with Completed Attendance (formulas in PRD §9).
- **Phase 4 — out**, except data-model room (question-type extensibility, video-provider field, subscription-entity room). No payments/fees anywhere in MVP.

Today (2026-11-23) is build + verification day. The GO/NO-GO gate runs at the end of today against PRD §11; the verdict is recorded there, not pre-written here.

---

## 2. Team Roster

| Role | Responsibility on this build | Authority / limits |
|---|---|---|
| **PM Proxy / Product Owner** (acting as Mahmoud) | Owns PRD, scope, acceptance, prioritisation, and the final GO/NO-GO verdict. Resolves product ambiguities in the owner's voice; does not re-litigate settled decisions (PRD §1.5). | Final say on scope and GO/NO-GO. |
| **UI/UX Designer** | Arabic-first RTL design and copy for all flows (teacher/student/parent), EN-toggle parity, honest wording (esp. video expiry & progress — no focus claims), accessibility basics (contrast, tap targets, text-not-colour-only timers). | Owns design quality; flags any copy that over-claims product capability. |
| **Architect / DB** | Multi-tenant data model (workspace isolation, identity vs. enrolment), session/schedule model (Group ≠ Session), assessment snapshots & versioning, timing model (Deadline ≠ Duration, server time), audit-log schema, Phase-4 data-model room. | Owns schema and tenancy invariants; schema changes affecting PRD rules need PM sign-off. |
| **Backend Developer** | APIs and server logic: auth & invite/reset links, conflict prevention, attendance + audit, assessment state machine, server-side timer & grading, video assignment/expiry & progress events, KPI computations per PRD §9. | Server is source of truth for authorisation, time, and grades — no client-trusted shortcuts. |
| **Frontend Developer** | Responsive web app (teacher/student/parent), RTL/LTR switching, timed-attempt UX with local auto-save + sync and offline indicator, in-app video player + milestone reporting, reports UI. | Client never holds correct answers pre-grading; client hiding is never the only access control. |
| **QA** | Acceptance testing against every PRD §5 criterion, independent KPI recomputation from raw demo data, RTL/EN pass, attempt-resilience tests (drop/reconnect), milestone & expiry tests, drill-down reconciliation. | Blocks gate sign-off on failing criteria; waivers only via PM decision recorded in PRD §11-G. |
| **Security / DevSecOps** — **read-only** | Read-only security & DevSecOps review: authorisation/isolation testing, auth & link security, grading-integrity checks, environment/backup/rollback verification, dependency & config review. Reports findings with evidence; does not fix or deploy. | Read-only by standing owner instruction. Critical/high findings = automatic NO-GO (PRD §11 rule). |
| **Legal** | Minors' data / guardian-consent position (Egypt PDPL considerations), privacy & terms texts for launch, YouTube Terms compliance for Unlisted embeds, review of product claims (expiry, progress) for honesty. | Provides launch position recorded in PRD §11-E; legal sign-off or explicitly recorded position required at the gate. |

All roles work from PRD v1.0 as the single source of truth. Conflicts between a screen, an API, and the PRD are resolved in favour of the PRD, or by a dated PM amendment to the PRD — never by silent divergence.

---

## 3. Milestones — Today, 2026-11-23 (build day for live 2026-11-24)

Times are working targets for coordination, not guarantees; completion is judged by the evidence column, not the clock.

| # | Milestone (today, 2026-11-23) | Owner(s) | Evidence required to mark done |
|---|---|---|---|
| M1 | **PRD v1.0 frozen** — scope, stories, KPI formulas, phasing, GO/NO-GO checklist issued; team working from it | PM Proxy | This PRD + this status file in the project repo (`docs/PRD.md`, `PROJECT_STATUS.md`) |
| M2 | **Data model & tenancy verified** — workspace isolation, identity/enrolment split, snapshots, audit schema, Phase-4 room confirmed against PRD §1.5/§2 | Architect/DB + Security (read-only check) | Schema review note; isolation test cases handed to QA |
| M3 | **Phase 1 flows complete & demoable** — auth/invites, groups/schedule/session lifecycle, attendance (+ edit-with-reason, make-up), parent view + explanation + correction request | Backend + Frontend + UI/UX | End-to-end demo on fake demo data covering US-01 → US-06 |
| M4 | **Phase 2 core complete & demoable** — MCQ builder + bank, assignment with snapshots, timed attempt (server timer/grading, auto-save + sync), results + per-question stats | Backend + Frontend | End-to-end demo covering US-07 → US-10, including one auto-submitted attempt |
| M5 | **Phase 3 core complete & demoable** — YouTube Unlisted assignment, in-app expiry, 25/50/75/100 milestones; copy sweep confirms no gating, no focus claims | Backend + Frontend + UI/UX | End-to-end demo covering US-11, incl. expired-video state; copy sweep note |
| M6 | **Reports/KPIs basics verified** — attendance rate, assessment completion, North Star computed per PRD §9 and reconciled to drill-downs | Backend + QA | QA independent recomputation from raw demo data — numbers match |
| M7 | **Full QA pass** — all PRD §5 acceptance criteria tested; RTL + EN pass; resilience tests (attempt drop/reconnect) passed or failures logged for the gate | QA | QA report with pass/fail per story, attached/linked at the gate |
| M8 | **Security/DevSecOps read-only review complete** — isolation, auth/links, grading integrity, environment, backups, rollback | Security/DevSecOps | Written findings list, severity-rated; critical/high = NO-GO until resolved & re-verified |
| M9 | **Legal launch position recorded** — minors' data/guardian model, privacy/terms, YouTube Terms, claims honesty | Legal | Sign-off or explicit recorded position for PRD §11-E |
| M10 | **GO / NO-GO gate** — PRD §11 checklist completed on evidence from M2–M9; verdict + blockers/waivers recorded in PRD §11; launch-day support confirmed for 2026-11-24 | PM Proxy (all roles contributing) | Completed PRD §11 with verdict filled in — the only place the verdict lives |

**Tomorrow (2026-11-24) — conditional on GO only:** production release, launch-day monitoring, support path staffed, first real-teacher onboarding via invitation flow. If the gate returns NO-GO, tomorrow becomes a fix-and-re-gate day; no partial/quiet launch.

---

## 4. Current State by Workstream (initial — 2026-11-23)

| Workstream | State at status creation | Next step today |
|---|---|---|
| Product / PRD | ✅ PRD v1.0 written and frozen for this build (M1) | Team confirms working from PRD; ambiguities → PM, resolved by dated note |
| Design / UX | 🔄 In build — flows per PRD §5; RTL-first | UX pass on attendance speed, attempt timer clarity, parent views; copy sweep (M5) |
| Architecture / DB | 🔄 In build — tenancy, snapshots, audit, timing model | M2 verification with Security read-only check |
| Backend | 🔄 In build — Phase 1 + Phase 2 core + Phase 3 core + KPIs | Demoable end-to-end flows (M3–M5), then gate evidence |
| Frontend | 🔄 In build — responsive web, RTL/EN, attempt auto-save/sync, video player | Same demos (M3–M5); RTL/EN QA pass prep (M7) |
| QA | 🔄 Test preparation/execution against PRD §5 ACs | Full pass + KPI recomputation (M6–M7) |
| Security / DevSecOps | 🔄 Read-only review scheduled into today's gate path | Findings list for M8; re-verification if fixes land |
| Legal | 🔄 Launch position in preparation | Recorded position for M9 |

Legend: ✅ done with evidence · 🔄 in progress · ⛔ blocked (must name blocker + owner in §5 if used).

---

## 5. Risks and Issues

| # | Risk / issue | Impact if it lands | Likelihood (today) | Mitigation / owner |
|---|---|---|---|---|
| R1 | **One-day timeline:** Phase 1 complete + Phase 2/3 core + reports in a single build day leaves no slack for a late critical defect | NO-GO or a rushed launch with minors' data at stake | High | Gate discipline: PRD §11 verdict stays blank until evidence is in; NO-GO converts 2026-11-24 to fix-and-re-gate — never ship placeholders or skip security/QA to hit the date. Owner: PM Proxy. |
| R2 | **Tenant isolation failure** — a student/parent/teacher sees another workspace's or person's data | Privacy breach involving minors; loss of trust; legal exposure | Low–Medium | Server-side authorisation on every endpoint; Security read-only isolation tests + QA cross-access cases are gate-blocking (PRD §11-C). Owners: Backend + Security. |
| R3 | **Grading/timer integrity** — client clock manipulation, correct answers leaking pre-grading, or offline attempts extending time | Unfair grades; teacher trust in results collapses | Medium | Server time + server grading only; effective end = min(start+duration, deadline); tamper tests in QA/Security scope (PRD §11-B/C). Owners: Backend + QA. |
| R4 | **Snapshot mistakes** — roster or question edits retroactively changing assigned assessments | Students graded on questions they never saw; disputes | Medium | Immutable snapshots at assignment (US-08); QA edits bank + roster post-assignment and re-verifies assignment/results (M4/M7). Owner: Architect/DB. |
| R5 | **YouTube over-claiming** — UI or support copy implying in-app expiry revokes the YouTube URL, or progress = attention/focus | Misleading teachers/parents; platform/ToS risk | Medium | Honesty constraints written into US-11 + Legal claims review; copy sweep is a gate item (M5, PRD §11-A/E). Owners: UI/UX + Legal. |
| R6 | **Minors' data / guardian consent** — young-student model or privacy texts not aligned with Egyptian data-protection expectations at launch | Legal exposure; parent distrust | Medium | Parent-managed model for young students (no child credentials); Legal launch position is a gate item (M9) — no GO without it recorded. Owner: Legal. |
| R7 | **Attendance data quality** — `Not Recorded` silently inflating/deflating rates, or cancelled sessions leaking into KPIs | Teachers make decisions on wrong numbers | Medium | Formulas fixed in PRD §9 (cancelled excluded; Not Recorded shown alongside rate); QA independent recomputation (M6). Owners: Backend + QA. |
| R8 | **Invite/account confusion** — same person across teachers, siblings sharing devices, parent-managed vs. own-credential mix-ups | Lock-outs, duplicate persons, support load on launch day | Medium | Identity-vs-enrolment model (PRD §2); activation flow links existing identities; launch-day support path staffed (M10). Owners: Backend + Frontend. |
| R9 | **Scope creep into Phase 4 / out-of-scope** — payments, OTP, gating, extra question types appearing as stubs under time pressure | Half-built features mislead users; gate fails on §11-A sweep | Medium | Out-of-scope list is explicit (PRD §4.2); any addition needs a dated PM PRD amendment — otherwise it is removed, not shipped. Owner: PM Proxy. |

No risk above is currently marked as a realised blocker at status creation (2026-11-23, initial version). Any risk that materialises today is moved into PRD §11-G at the gate with a decision, not left only in this table.

---

## 6. Decisions and References

- **Authoritative spec:** `docs/PRD.md` v1.0 (2026-11-23) — product definition, settled core rules (§1.5), stories + acceptance criteria (§5), KPI formulas (§9), phasing (§10), GO/NO-GO checklist (§11, verdict blank until gate).
- **Separate decisions log:** `DECISIONS.md` exists as its own project record and is **not** edited by this status file. Settled decisions reflected in the PRD are applied as written; any new decision today is recorded through the PM and reflected by a dated PRD amendment if it changes scope or rules.
- **Demo data only:** all examples in PRD and all build/test data are fake. No real student data is used, copied, or inferred anywhere in this project at this stage.

---

## 7. Next Update

- **When:** at the GO/NO-GO gate, end of today 2026-11-23 (and again after the 2026-11-24 release if GO).
- **Must contain:** milestone evidence outcomes (M2–M9), QA + Security + Legal positions, the gate decision as recorded in PRD §11, and — if NO-GO — the fix list with owners and the re-gate time.

*End of initial PROJECT_STATUS — 2026-11-23.*

---

## Coordinator addendum — build complete (2026-11-23)
- **Build finished and verified.** API tests 8/8, independent QA suite 11/11, web build PASS, live smoke on final code PASS. Evidence: VERIFICATION.md.
- **QA:** 10/10 scenarios passed; defects D1 (High), D2, D3 (Medium) and observation O1 found — **all fixed post-gate and re-verified green** (DECISIONS.md #34–39).
- **Security gate:** GO-WITH-CONDITIONS for the 2026-11-24 launch **with demo data only** (C5 run-config + C7 owner decisions); NO-GO for real student data until C1–C4 + C6 met and re-verified. C1/C2/C4 + C3-partial were implemented after the gate; reviewer re-verification is pending.
- **PM GO/NO-GO:** GO for tomorrow's demo-data launch under the security conditions above; NO-GO for real student data (lawyer review + C6 + re-verification first).
- **Android:** Capacitor project complete/synced with keystore + signing; **APK not built** — Gradle daemon loopback messaging fails in this sandbox (documented in VERIFICATION.md); build commands in DEPLOY.md/README.
- **GitHub:** finish-time upload attempted per Mahmoud's permission — outcome recorded in HANDOFF.md and the git history.
- **GitHub outcome (2026-11-23):** repo `mahmoud19ib/tutoring-platform` does not exist yet and could not be created from here — `gh` CLI is unauthenticated, and the GitHub MCP `create_repository` write call expired waiting for an approval card (action NOT performed; not retried per policy). Local repo is committed (08928b6, 103 files, tracked-files audit clean: no .env values, no keystore, no signing files) with `origin` set to https://github.com/mahmoud19ib/tutoring-platform.git. **Single remaining step:** Mahmoud creates the empty PRIVATE repo (or approves the creation card), then `git push -u origin main` + read-back verification.
