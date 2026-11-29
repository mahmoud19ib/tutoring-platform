# LEGAL & PRIVACY — Working Notes
## Private Tutoring SaaS Platform (Egypt)

> **Status:** Internal working notes — NOT legal advice. Not for publication.
> **Jurisdiction:** Arab Republic of Egypt
> **Primary law:** Personal Data Protection Law No. 151 of 2020
> **Executive Regulation:** Ministerial Decree No. 816 of 2025 — in force 2 November 2025; transitional / compliance period ended 1 November 2026 (per prior research — to be reconfirmed by counsel)
> **Data subjects:** Primarily minors — primary to secondary school students — plus teachers (independent private-lesson tutors) and parents / legal guardians
> **Rule for this project:** No real student data may be entered, tested with, or migrated until an Egyptian data-protection lawyer has reviewed and approved the Arabic Privacy Policy, Terms, and Guardian Consent flow in `docs/legal/`.

---

## 1. Principles That Govern Every Product Decision

1. **Data minimisation first.** Collect the least data that still lets a teacher run lessons, attendance, homework, and parent communication. If a purpose can be met with less precise data, use the less precise data.
2. **Children get heightened protection.** Under Law 151/2020 and its Executive Regulation, children's data is sensitive in practice. Age-banded controls apply (see §4).
3. **No location data.** The platform does **not** collect student location — no GPS, no IP-based location profiling, no home address. City / governorate is collected only if a teacher genuinely needs it for in-person grouping, and then only as a teacher-entered label, never tracked.
4. **No full date of birth by default.** If school stage / grade is sufficient, collect **stage + grade + academic year only** (e.g. "Preparatory — Grade 2 — 2026/27"), not a full birthdate. A birth year band may be collected only where needed to apply the <15 / 15–18 consent rules, and should be replaced by an age-band flag once verified.
5. **Purpose limitation.** Data collected for teaching may not be reused for advertising, profiling, sale, or AI training without a separate, explicit, lawful basis and fresh consent.
6. **No student data to AI agents in development.** Development, testing, and demos use synthetic / fictional data only.

---

## 2. Data Inventory — What Is Collected, Why, and Minimised Form

| # | Category | Fields (minimised form) | Purpose | Lawful basis (to confirm with counsel) | Who provides it | Retention trigger |
|---|----------|------------------------|---------|------------------------------------------|-----------------|-------------------|
| 1 | Teacher account | Full name, mobile number, email, password hash, subject(s), school stages taught | Account creation, authentication, workspace operation | Contract / legitimate operation of service | Teacher | Life of account + §6 |
| 2 | Teacher workspace | Workspace name, groups/classes, schedule, pricing notes (teacher's own business data — no student payment data in MVP) | Running the teacher's lessons business | Contract | Teacher | Life of account + §6 |
| 3 | Student profile (core) | First name + family name (or initials where teacher prefers), school stage, grade, academic year, group enrolment, teacher's internal notes on progress | Enrolment, attendance, homework, progress tracking | Guardian consent (see §4); for 15–18 also student assent / controls per Regulation | Teacher, on guardian's behalf / guardian directly | See §6 |
| 4 | Student age band | Age-band flag only: `under-15` / `15-18` / `18+` — derived at enrolment, full DOB **not** stored by default | Applying correct consent and access controls | Legal obligation / consent management | Guardian declaration | Life of enrolment |
| 5 | Guardian profile | Guardian full name, relationship to student (father / mother / legal guardian), mobile number, email (optional), preferred contact channel | Consent, parent view, communications about the student | Consent + contract with guardian | Guardian | Life of student's enrolment + §6 |
| 6 | Guardian consent record | See §5 — consent ID, guardian identity, student, scope, timestamp, method, version of texts accepted, withdrawal record | Proving consent was given, scoped, and withdrawable | Legal obligation | System-generated on capture | See §6 — retained after withdrawal for proof |
| 7 | Learning activity | Attendance records, homework set / submitted / marked status, quiz / assessment scores entered by teacher, teacher feedback notes | Teaching delivery and parent reporting | Consent / performance of teaching service | Teacher / student (submissions) | Academic year + §6 |
| 8 | Student submissions | Homework files / photos / text submitted through the platform, if enabled | Marking and feedback | Consent | Student via account or guardian channel | See §6 |
| 9 | Communications | Messages between teacher ↔ guardian, and teacher ↔ student (if student accounts enabled), notifications log | Communication about lessons | Consent / contract | Users | See §6 |
| 10 | Student account (if enabled) | Username, password hash, linked guardian, linked teacher(s). **No email required for younger students** — see open question Q4 | Student access to materials / homework | Guardian consent | Guardian / teacher creates, guardian approves | Life of enrolment |
| 11 | Parent linkage | Which guardian(s) follow which student(s), across which teacher(s) | One parent account following several children with several teachers | Consent | Guardian / teacher invite | Life of linkage |
| 12 | Technical / security | Login timestamps, device / browser type, IP address (security logs only), audit log of access to student records | Security, abuse prevention, accountability | Legitimate interest / legal obligation | System | Short retention — see §6 |
| 13 | Support | Support messages, complaint records | Support and dispute handling | Contract / legitimate interest | User | See §6 |

### Explicitly NOT collected (MVP and by design)

- Student precise location, GPS, or home address
- Full date of birth (unless counsel advises it is legally required for a specific function — then collect, verify, and reduce to age-band)
- National ID numbers of students or guardians (not needed for teaching; do not collect)
- Student photos for identification / facial recognition — **prohibited**. A profile photo, if ever offered, must be optional, guardian-approved, and never processed biometrically
- Health, disability, religion, political, or other sensitive data — unless a guardian voluntarily shares an access need (e.g. large-print materials); if shared, treat as sensitive, restrict access, record separately, review with counsel
- Payment card data (no payments in MVP; teacher subscriptions, when added, via a PCI-compliant processor — never stored on platform)
- Student data for advertising, behavioural profiling, or sale — **never**

---

## 3. Roles — Controller / Processor

Law 151/2020 uses the concepts of **Data Controller** (المتحكم) and **Data Processor** (المعالج). The allocation below is a **proposal for counsel to confirm** — it must be reflected identically in the Terms, Privacy Policy, and teacher agreement.

| Actor | Proposed role | Reasoning |
|-------|---------------|-----------|
| **Platform (operator)** | Controller for: platform accounts, security logs, consent records, billing (future). Processor (and in some functions joint / independent controller — counsel to settle) for: student learning data processed on the teacher's instructions | Platform decides purposes for its own service operation; for classroom data it provides the tooling |
| **Teacher (independent tutor)** | Controller for: their students' enrolment, attendance, homework, scores, and communications within their workspace | Teacher decides who to enrol, what to teach, what to record. Teacher is an independent business, not platform staff |
| **Guardian** | Data subject (own data) + consent-giver / rights-exerciser on behalf of a child under 15; involved party for 15–18 | — |
| **Student** | Data subject | Rights exercised via guardian per age band (§4) |
| **Sub-processors** (hosting, email/SMS, push, video) | Processors under contract | See §7 |

**Practical consequences to build:**
- A written **Data Processing Addendum (DPA)** between platform and each teacher is required at teacher onboarding — teacher accepts it in the Terms flow.
- Teacher must have a lawful basis (in practice: guardian consent captured in §5) **before** adding a student. The product must block student activation until consent status is `granted` (or a counsel-approved interim state exists).
- Platform must be able to act on a guardian's rights request even if the teacher is unresponsive — deletion / export cannot depend solely on the teacher.
- If the platform ever determines purposes for student data itself (analytics across teachers, product research, AI features), it becomes controller for that use and needs its own basis — **do not do this without counsel review**.

---

## 4. Children — Age-Banded Controls

Per Law 151/2020 and Decree 816/2025 as researched — **exact thresholds and mechanics to be confirmed by counsel (Q1–Q3)**:

| Age band | Rule |
|----------|------|
| **Under 15** | **Explicit written guardian consent is required before any processing.** No student account, enrolment, photo, submission, or direct messaging without it. Guardian exercises the child's data rights. Consent must be specific, informed, recorded, and withdrawable (§5). |
| **15 to under 18** | Specific controls apply. Working assumption: guardian consent / notification still required, with age-appropriate information given to the student directly and the student's own assent recorded alongside guardian consent. Direct marketing to the student is prohibited. Counsel to confirm whether guardian consent is mandatory for the full band or for defined activities only. |
| **18+** | Student consents in their own right as an adult data subject. |

**Product controls to implement:**
- Age-band flag is mandatory at enrolment; enrolment cannot complete without it.
- Consent status is visible to teacher and platform admin on every student record.
- If a student crosses a band boundary (turns 15, turns 18), prompt re-confirmation of the consent basis.
- No public profiles for minors. Students are visible only to their teacher(s), their guardian(s), and themselves (if account enabled).
- No student-to-student discovery, no open messaging between unrelated students in MVP.
- Content / video: YouTube Unlisted (or equivalent replaceable provider) only for non-sensitive lesson content; never upload recordings identifying a minor to a third-party video service without specific consent covering that transfer.

---

## 5. Guardian Consent — Capture Flow to Build

### 5.1 Flow (product requirement)

1. **Teacher creates a draft student record** — name + stage/grade + age band only. Status: `pending-consent`. No learning data beyond the draft may be added.
2. **Guardian invitation** — system sends invite (link via SMS / WhatsApp / email — channel chosen by teacher/guardian) to the guardian. Link is single-purpose, time-limited, and identifies the teacher, the student (first name), and the purpose.
3. **Guardian identity & relationship step** — guardian enters full name, relationship to student, mobile number, and confirms they are the parent / legal guardian with authority to consent. Verification method (e.g. OTP to the mobile number) — counsel / product to confirm proportionate method (Q5).
4. **Information step** — guardian is shown, in Arabic, before consenting: Privacy Policy (short summary + full text), what data is collected, why, who sees it (named teacher + platform), retention, cross-border note (§7), their rights, and how to withdraw. No pre-ticked boxes.
5. **Explicit consent step** — separate, unticked checkboxes per scope (see 5.2), then an affirmative action ("أوافق وأمنح الموافقة") with typed name or OTP confirmation as the written-consent equivalent — **counsel to confirm what counts as "written" electronically under the Regulation (Q2)**.
6. **Consent record created** (5.3), confirmation copy sent to guardian (downloadable / emailable PDF or page), student status becomes `active`.
7. **Withdrawal** — guardian can withdraw at any time from parent view or by contacting platform/teacher. Withdrawal: stops future processing, deactivates student account, triggers §6 deletion workflow, and is itself recorded. Withdrawal UX must be as easy as giving consent.
8. **Re-consent triggers** — new teacher added, new purpose (e.g. recordings, photos, new processor with material impact), policy version change, age-band change. Material changes require fresh consent, not silent rollover.

### 5.2 Consent scopes (granular — do not bundle)

| Scope | Required? |
|-------|-----------|
| Core teaching: enrolment, attendance, homework, scores, teacher feedback, parent reporting | Required for service |
| Communications: messages & notifications to guardian about the student | Required for service (service messages); marketing is separate and off by default |
| Student account access (student logs in themselves) | Optional — separate tick |
| Lesson recordings / student submissions storage (files, photos of homework) | Optional — separate tick where feature used |
| Photos / images of the student used in any material | Optional — separate tick; default NO |
| Any future purpose (AI features, research, testimonials) | Prohibited to pre-consent — fresh consent at the time |

### 5.3 Consent record — fields to store

- Consent ID (UUID), version of Privacy Policy + Consent text accepted (version number + hash / archived copy)
- Guardian: full name, relationship, mobile number, verification method used
- Student: student ID, name as enrolled, age band at time of consent
- Teacher / workspace ID the consent covers (consent is **per-teacher**, not platform-wide blanket)
- Scopes granted (per-scope boolean + timestamp)
- Capture method (web form / in-person assisted — if assisted, who recorded it and how written consent was obtained)
- Date/time (with timezone), IP / device of capture (for proof — security log retention applies)
- Status history: granted → (modified / withdrawn) with date, actor, and reason if given
- Withdrawal record: date, method, actions taken, deletion completion date

Consent records are **never hard-deleted while they are the proof of lawful processing** — see retention §6.

---

## 6. Retention & Deletion — Policy Proposal

> Proposal only — periods to be set with counsel (Q6) and then published identically in the Privacy Policy.

| Data | Proposed retention | Then |
|------|--------------------|------|
| Active student learning data | Duration of enrolment with that teacher | On enrolment end / withdrawal: 30-day grace (guardian can export), then deletion |
| Student account & profile after leaving a teacher | Deleted or anonymised within **90 days** of enrolment end, unless guardian asks for earlier deletion | Deletion |
| Guardian account | While any child is actively enrolled; guardian may keep account with no active enrolments only by choice | Deletion on request |
| Consent records | Retained for the life of the processing + a proof period after deletion of the underlying data (propose **3 years** after enrolment end — counsel to set per limitation periods) | Secure archive, access-restricted, then deletion |
| Teacher account & workspace | Life of account; after teacher closes account: student data in that workspace follows student deletion rule above; teacher's own business records per tax / legal needs (counsel) | Deletion / anonymisation |
| Security / audit logs | **12 months** rolling (access logs for student records: retain for accountability, propose 12 months) | Deletion |
| Support / complaint records | **2 years** from closure | Deletion / anonymisation |
| Backups | Rolling backups max **30 days**; deletions propagate to backups on rotation — document this honestly in the Privacy Policy | Automatic overwrite |
| Aggregated statistics | Only if truly anonymised (no re-identification possible, small-group suppression for class sizes) | May be retained |

**Deletion mechanics to build:**
- Soft-delete → 30-day recovery window (accidental deletion) → hard delete, with a deletion log (what, when, by whose request — no content retained in the log).
- Guardian rights: access, correction, export (machine-readable copy of student's data), deletion, withdrawal — product must provide an in-app request path plus an email path; respond within the period the Regulation prescribes (counsel to state it — Q7).
- Teacher offboarding and platform shutdown both need a data-return-then-delete runbook.

---

## 7. External Processors / Sub-Processors (Planned — Confirm Before Launch)

> No processor may receive student data until it is listed here, contracted, and — where it involves transfer outside Egypt — assessed under §8.

| Processor (planned) | Function | Data it may touch | Location / transfer note |
|---------------------|----------|-------------------|--------------------------|
| Supabase (future) | Database, auth, storage (PostgreSQL) | All platform data incl. student records | Region to be pinned and documented; likely outside Egypt → cross-border assessment (§8) |
| Cloudflare (future) | Web hosting / CDN / edge for teacher dashboard | Data in transit; dashboard data at edge | Cross-border assessment (§8) |
| Expo Push / Apple APNs / Google FCM | Push notifications | Device tokens, notification metadata — **notification bodies must not contain student grades, health, or sensitive content** | Outside Egypt |
| Email / SMS provider (TBD) | Guardian invites, OTP, service messages | Guardian name, mobile / email, message content | TBD — prefer provider with data-processing terms |
| YouTube Unlisted (via replaceable video-provider layer) | Non-sensitive lesson videos only | Video content uploaded by teacher — must not identify minors without specific consent | Outside Egypt; unlisted ≠ private — treat as public-link risk |
| Error tracking (e.g. Sentry — TBD) | Crash / error diagnostics | Must be configured to scrub student personal data from payloads | TBD |
| Analytics | **None for student behaviour in MVP.** If added: privacy-reviewed, no minor profiling | — | — |

Each entry needs, before go-live: contract / DPA, security measures, sub-processor list of its own, data location, and deletion-on-termination terms.

---

## 8. Cross-Border Transfer

- Law 151/2020 restricts transfer / storage of personal data outside Egypt unless the destination provides an adequate level of protection, or a licence / permit from the Personal Data Protection Centre is obtained, or another statutory exception with required guarantees applies — **exact route for Supabase / Cloudflare hosting to be advised by counsel (Q8)**.
- Until counsel confirms the route: (a) pin and document every region; (b) minimise what leaves Egypt (e.g. keep consent records and student core data in the assessed primary region only); (c) disclose the transfer plainly in the Arabic Privacy Policy; (d) obtain guardian consent that expressly covers the described transfer where the Regulation requires it.
- Maintain a **transfer register**: data categories, destination country, provider, safeguard / licence relied on, date assessed.

---

## 9. Security Baseline (supports the legal duties)

- Encryption in transit (TLS) everywhere; encryption at rest at provider level.
- Row-level security / strict tenant isolation: a teacher sees **only** their own workspace; a guardian sees **only** their own child(ren); a student sees **only** their own data.
- Role-based access, least privilege, MFA for platform admin, audit log of every access to a student record.
- No student data in error trackers, analytics, logs, or AI development tools — scrubbing + synthetic data only.
- Backups encrypted, access-restricted, retention per §6.
- Annual (minimum) access review and processor review.

---

## 10. Incident Response Outline

**Scope:** unauthorised access, loss, leakage, ransomware, misdirected communication, processor breach.

1. **Detect & contain (0–4h from discovery):** isolate affected system / revoke credentials / disable compromised account; preserve evidence; notify platform lead + designated privacy lead.
2. **Assess (within 24h):** what data, whose data (how many students / guardians), sensitivity, whether minors are affected, whether data was actually accessed / exfiltrated, ongoing risk.
3. **Notify the competent authority:** Law 151/2020 requires notification to the Personal Data Protection Centre **within 72 hours** in the cases specified by the Law / Regulation (in particular where the breach poses a risk / relates to national security or sensitive circumstances as defined — counsel to state the exact trigger and form, Q9). The 72-hour clock is treated internally as running from discovery. Prepare the notification in parallel with assessment — do not wait for perfect information.
4. **Notify affected persons:** where the breach is likely to cause harm, notify affected guardians (and teachers) without undue delay, in plain Arabic: what happened, what data, what we are doing, what they should do, contact point. Students are notified via guardians per age band.
5. **Notify / coordinate with processors** and require their incident reports under contract timelines.
6. **Record:** incident register entry — timeline, decisions, notifications made — even if a decision is taken not to notify externally (with reasons).
7. **Recover & review:** root-cause fix, post-incident review within 14 days, update controls and this document.

**Pre-build requirements:** named privacy lead + deputy, authority contact details on file, notification templates (Arabic) pre-drafted and lawyer-reviewed, processor incident contacts in §7 register.

---

## 11. Data Subject Rights — Operational Summary

Guardians (and students per age band) may: be informed; access their / their child's data; correct inaccuracies; withdraw consent; request deletion; request a copy / export; object to processing for marketing (marketing to minors: none); complain to the platform and to the Personal Data Protection Centre.

Build: in-app rights-request entry, identity verification proportionate to the request, a tracked SLA, and a log. No fee for a first request in a period unless the Regulation permits otherwise (counsel — Q7).

---

## 12. Open Questions for the Egyptian Data-Protection Lawyer

- **Q1.** Exact age thresholds and duties under Decree 816/2025: is guardian consent mandatory for the entire under-18 range or only under 15, and what precisely changes at 15–18 (assent form, notification, direct rights)?
- **Q2.** What form satisfies "explicit written consent" electronically — typed name, OTP confirmation, e-signature, or wet-ink scan? Is assisted / in-person capture by the teacher valid, and with what evidence?
- **Q3.** Must consent be per-teacher, or can one platform-level consent cover multiple teachers a guardian later joins? (This document assumes per-teacher.)
- **Q4.** Student accounts for under-15s without email (username + password via guardian) — any regulatory objection or additional control required?
- **Q5.** Proportionate guardian identity verification for consent (OTP only, or ID check)? Note: we do **not** want to collect national IDs unless legally required.
- **Q6.** Retention periods: confirm / set the periods in §6, especially consent-record proof retention and any education-record obligations on independent tutors.
- **Q7.** Rights-request response deadlines, form, and any permitted fees under the Regulation; complaint route wording for the Privacy Policy.
- **Q8.** Cross-border route for Supabase + Cloudflare: adequacy, Centre licence / permit, standard guarantees, application process and timeline; must this complete **before** any real student data is hosted?
- **Q9.** Breach notification: exact triggers, 72-hour scope, form / portal, and thresholds for notifying data subjects; does a breach affecting minors always require notification?
- **Q10.** Controller / processor allocation in §3 — is the platform a processor, joint controller, or controller for classroom data, and what DPA / teacher terms wording follows?
- **Q11.** Licensing / registration: does the platform (or each teacher) need registration or a licence from the Personal Data Protection Centre for processing children's data at this scale (~500 students in first 6 months)?
- **Q12.** Are there Ministry of Education / tutoring-regulation requirements (outside data law) affecting private-lesson platforms that change the data we must or must not hold?
- **Q13.** Marketing & communications: rules for messaging guardians (SMS / WhatsApp) — consent wording, opt-out, sending hours if any.
- **Q14.** Lesson recordings: if a teacher records a group lesson containing minors, what consent, notice, retention, and sharing rules apply?
- **Q15.** Arabic texts in `docs/legal/` — full review and approval of privacy-policy-ar.md, terms-ar.md, and guardian-consent-ar.md before any real-data use.

---

## 13. Go / No-Go Gate for Real Student Data

Real student data may be entered **only when all** of the following are true:

- [ ] Lawyer has answered Q1–Q3, Q8, Q9, Q11 and approved the three Arabic texts
- [ ] Consent capture flow (§5) is built and tested end-to-end, including withdrawal
- [ ] Tenant isolation + audit logging verified by security review
- [ ] Processor list (§7) contracted; cross-border route (§8) documented
- [ ] Retention / deletion jobs (§6) built and tested
- [ ] Incident runbook (§10) staffed, with Arabic notification templates approved
- [ ] Teacher DPA / Terms acceptance live

*End of working notes.*
