# Design System — Private Tutoring SaaS Platform

> **Status:** v1.0 — Design specification for build
> **Owner role:** Senior UI/UX Designer
> **Product:** Multi-tenant SaaS for independent private tutors — one system for Teacher, Student, and Parent
> **Basis:** Approved interactive prototype (`tutoring-platform-prototype`) — one responsive prototype with a top switcher `Teacher Web Dashboard | Mobile App` and, inside Mobile App, a role switcher `Teacher / Student / Parent`. Arabic-first RTL throughout. Parent view shaped as the iPhone PWA experience.
> **Implementation target:** ONE responsive React + Vite PWA codebase serving all roles. There is no separate native app, no separate parent app, and no separate teacher app in v1. Breakpoint and role — not separate codebases — decide layout.
> **Data note:** This document contains no real student, parent, or teacher data. All names, counts, and examples in wireframe descriptions are placeholders.

---

## 1. Design Principles

### 1.1 Arabic-first, RTL-native — not translated LTR

- Arabic is the primary language and the default layout direction (`dir="rtl"`, `lang="ar"`). English, if added later, is the adaptation — never the source layout.
- Every screen is designed, reviewed, and screenshotted in RTL first. An LTR screenshot is not an approval artefact.
- Navigation, progress, timelines, and back/forward affordances flow right-to-left. Icons that imply direction (back, next, send, progress arrows) are mirrored in RTL; icons that do not (search, calendar, play, download) are not.
- Copy is written in clear, respectful Modern Standard Arabic with Egyptian-familiar terms where the prototype already used them (e.g. حصة، واجب، تقييم). Do not machine-translate English UI strings into Arabic at build time.

### 1.2 Mobile-first, one responsive system

- Design each screen at 360–390 px width first, then expand to tablet (≥768 px) and teacher web (≥1024 px).
- The same component renders on all widths; layout changes, behaviour does not. A teacher who starts a task on web and finishes it on mobile sees the same labels, order, and state.
- Touch targets, safe areas, and one-handed reach are designed for phones first; hover and keyboard are enhancements, never prerequisites.

### 1.3 Teacher daily tasks in ≤ 3 taps

The teacher is the paying customer and the busiest user. The daily loop must be completable between lessons, one-handed, in under a minute.

| Daily task | Tap budget | Path |
|---|---|---|
| Mark attendance for today's session | ≤ 3 taps from Home | Home → today's session card → Mark All Present / adjust exceptions → Save (save is tap 3) |
| See who is absent / late today | ≤ 2 taps | Home → Attendance summary chip |
| Create and assign a quick assessment | ≤ 3 taps to open builder, then a single form | Assessments → New → assign |
| Check who submitted | ≤ 2 taps | Home → Pending submissions card |
| Send a notification to a group | ≤ 3 taps | Group → Notify → send |
| Find a student | ≤ 2 taps | Students → search / recent |

Rules that enforce the budget:

- Today's sessions, pending submissions, and unsubmitted counts are on the Teacher Home — never buried under a menu.
- Defaults do the work: `Mark All Present` first, exceptions second (see §7.1). Pre-select the current group, today's date, and the next session wherever a form opens.
- No daily task requires visiting Settings, Reports, or a detail page first.
- If a proposed flow exceeds 3 taps to its primary action, it is redesigned before build — it is not shipped with a shortcut added later.

### 1.4 Personal, non-competitive student gamification

- Gamification rewards the student's own effort and progress — never their rank against classmates.
- **Allowed:** personal streaks (days of activity), completion progress rings, badges for personal milestones (first assessment completed, 5 sessions attended in a row *for that student*, video series finished, improvement over their own previous score), encouraging copy tied to their own history («أحسنت — تقدّمت عن المرة الماضية»).
- **Forbidden:** leaderboards, class rankings, "top student" lists, peer-visible scores, badges that require beating another student, loss/shame mechanics (lost streaks shown publicly, red "failed" states), and any parent view that compares their child to other children.
- Badges and progress are private to the student (and visible to their parent and teacher as progress, not as competition).
- Scores are presented factually and kindly. A low score shows the score, what to practise next, and a retry path if the teacher enabled one — never a punitive visual treatment.

### 1.5 Supporting principles

- **Clarity over density.** One primary action per screen. Secondary actions are visually quieter, not hidden in overflow menus on mobile.
- **State is always visible.** Attendance not yet recorded, an assessment half-finished, an upload in progress — the user can always tell what is saved, what is pending, and what is overdue without opening anything.
- **Forgiving by default.** Autosave drafts, undo on destructive-feeling actions where feasible, confirm only truly irreversible actions.
- **Consistent across roles.** A status means the same colour, label, and icon whether teacher, student, or parent sees it (see badge mapping in §5.6). A parent must never have to relearn what the teacher sees.
- **Privacy by design in the UI.** A student sees only their own data; a parent sees only their own children; no screen implies access to another family's information.

---

## 2. Colour Tokens

### 2.1 Palette — light theme (minimum supported theme)

A calm, professional palette: deep indigo as the brand primary (trust, education), teal as the positive/action accent, warm neutrals for surfaces. All text combinations below are specified to meet **WCAG 2.2 AA**: ≥ 4.5:1 for normal text, ≥ 3:1 for large text (≥ 24 px, or ≥ 18.66 px bold) and for non-text UI indicators.

> Dark theme is **not** in v1 scope. Tokens are named semantically (not by colour) so a dark theme can be added later by remapping values without renaming components. Do not hard-code hex values in components — use tokens only.

### 2.2 Primitive palette (reference only — do not use directly in components)

| Primitive | Hex | Notes |
|---|---|---|
| `indigo-700` | `#4338CA` | Primary base |
| `indigo-800` | `#3730A3` | Primary pressed / strong text on indigo tint |
| `indigo-100` | `#E0E7FF` | Primary tint surface |
| `indigo-50` | `#EEF2FF` | Primary faint surface |
| `teal-700` | `#0F766E` | Accent / success-action base |
| `teal-100` | `#CCFBF1` | Accent tint |
| `slate-900` | `#0F172A` | Primary text |
| `slate-700` | `#334155` | Secondary text on light surfaces — 10.4:1 on white |
| `slate-500` | `#64748B` | Muted text — **large text / non-essential only on white (4.8:1 at best on `#F8FAFC` it drops below AA for small text; use `slate-700` for body)** |
| `slate-200` | `#E2E8F0` | Borders / dividers |
| `slate-100` | `#F1F5F9` | Muted surface |
| `slate-50` | `#F8FAFC` | App background |
| `white` | `#FFFFFF` | Card / sheet surface |
| `green-800` | `#166534` | Success text |
| `green-100` | `#DCFCE7` | Success surface |
| `red-800` | `#991B1B` | Danger / error text |
| `red-100` | `#FEE2E2` | Danger surface |
| `red-600` | `#DC2626` | Danger action background (white text on it: 4.8:1) |
| `amber-800` | `#92400E` | Warning text |
| `amber-100` | `#FEF3C7` | Warning surface |
| `blue-800` | `#1E40AF` | Info text |
| `blue-100` | `#DBEAFE` | Info surface |
| `violet-800` | `#5B21B6` | Submitted / special-state text |
| `violet-100` | `#EDE9FE` | Submitted surface |

### 2.3 Semantic tokens (use these in components)

| Token | Value (light) | Used for | Contrast note |
|---|---|---|---|
| `--color-bg-app` | `#F8FAFC` | Page background behind cards | — |
| `--color-surface` | `#FFFFFF` | Cards, sheets, sidebar, top bar | — |
| `--color-surface-muted` | `#F1F5F9` | Inset areas, table header, skeleton base | — |
| `--color-surface-primary-tint` | `#EEF2FF` | Selected nav item, highlighted row | — |
| `--color-text-primary` | `#0F172A` | Headings, body text | 17.9:1 on white, 16.9:1 on app bg — AAA |
| `--color-text-secondary` | `#334155` | Supporting text, meta | 10.4:1 on white — AAA |
| `--color-text-on-primary` | `#FFFFFF` | Text on primary buttons | 7.9:1 on `#4338CA` — AA/AAA-large |
| `--color-text-on-danger` | `#FFFFFF` | Text on danger buttons | 4.8:1 on `#DC2626` — AA |
| `--color-primary` | `#4338CA` | Primary buttons, active nav, links, focus-adjacent brand elements | 7.9:1 vs white text; as link text on white 7.9:1 — AA |
| `--color-primary-hover` | `#3730A3` | Primary hover/pressed | 9.0:1 vs white text |
| `--color-accent` | `#0F766E` | Positive actions, progress, streaks, completion | 5.5:1 on white as text — AA |
| `--color-border` | `#E2E8F0` | Card borders, dividers, input borders (paired with label, never the sole indicator) | Non-text: pair with ≥3:1 focus ring below |
| `--color-border-strong` | `#94A3B8` | Input borders where border is a primary affordance | 3.0:1 on white — meets non-text AA |
| `--color-focus-ring` | `#4338CA` | Focus outline (2 px, offset 2 px) | 7.9:1 on white — AA non-text |
| `--color-success-bg` / `--color-success-text` | `#DCFCE7` / `#166534` | Success badges, confirmations | 7.0:1 (text on its bg) — AA |
| `--color-danger-bg` / `--color-danger-text` | `#FEE2E2` / `#991B1B` | Error, absent, overdue | 7.9:1 — AA |
| `--color-warning-bg` / `--color-warning-text` | `#FEF3C7` / `#92400E` | Late, in-progress, cautions | 7.1:1 — AA |
| `--color-info-bg` / `--color-info-text` | `#DBEAFE` / `#1E40AF` | Excused, started, informational | 8.0:1 — AA |
| `--color-neutral-bg` / `--color-neutral-text` | `#F1F5F9` / `#334155` | Not Recorded, Assigned, disabled-adjacent labels | 9.2:1 — AA |
| `--color-overlay` | `rgba(15, 23, 42, 0.56)` | Modal / sheet scrim | Text never sits directly on scrim |

**Contrast rules (non-negotiable):**

1. Never place `slate-500` (`#64748B`) or lighter text as small body text on white or tinted surfaces.
2. Status is never conveyed by colour alone — every badge pairs colour + icon + Arabic text label (see §5.6).
3. Charts (reports, progress) pair colour with labels/values; no red/green-only encoding.
4. Placeholder text in inputs is not a label and is exempt from nothing — inputs always have a persistent visible label (see §5.2).

---

## 3. Typography

### 3.1 Typefaces

| Role | Family | Notes |
|---|---|---|
| Arabic UI (primary) | **IBM Plex Sans Arabic** — weights 400 (regular), 500 (medium), 600 (semi-bold), 700 (bold) | Self-host / subset with the PWA for offline use; do not depend on a CDN at runtime |
| Latin / numerals fallback | **IBM Plex Sans**, then system sans | Used inside Arabic text for Latin terms, codes, and URLs |
| Fallback stack | `"IBM Plex Sans Arabic", "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif` | Tahoma/system Arabic is acceptable offline fallback; layout must not break if the webfont fails |

- Do **not** use a display/decorative font for UI. Headings use the same family at heavier weight.
- Numbers in data (scores, counts, timers) use tabular figures (`font-variant-numeric: tabular-nums`) so timers and tables do not jitter.

### 3.2 Type scale (mobile-first; web may step up one size for page titles only)

| Token | Size / Line-height | Weight | Used for |
|---|---|---|---|
| `--text-display` | 28 / 40 px | 700 | Single hero number / page greeting on Teacher Home only |
| `--text-h1` | 24 / 36 px | 700 | Screen title |
| `--text-h2` | 20 / 30 px | 600 | Section title |
| `--text-h3` | 17 / 26 px | 600 | Card title, group/session name |
| `--text-body` | 16 / 26 px | 400 | Body text, list primary line, form values — **minimum size for any tappable list content** |
| `--text-body-sm` | 14 / 22 px | 400 | Secondary line, meta, table cells |
| `--text-caption` | 12.5 / 18 px | 500 | Badges (with icon), timestamps, helper text — never below 12 px |
| `--text-button` | 16 / 24 px | 600 | Primary/secondary buttons |
| `--text-input` | 16 / 24 px | 400 | Input values — 16 px minimum prevents iOS auto-zoom on focus |

### 3.3 Typography rules

- Line length in Arabic body text: aim for 45–75 characters per line on web; on mobile, full card width is fine.
- Letter-spacing: `0` for Arabic at all sizes (added tracking breaks Arabic joining). Do not apply uppercase transforms to Arabic (no-op) or to mixed Latin labels inside Arabic UI without checking the string.
- Truncation: single-line truncation with ellipsis only for secondary meta; names of students, groups, and assessments wrap to 2 lines before truncating — a truncated student name is a correctness bug, not a style choice.
- Weights, not colours, create hierarchy inside a card: title 600, body 400, meta 400 in `--color-text-secondary`.

---

## 4. Spacing, Radius, Shadow, Layout

### 4.1 Spacing scale (4 px base)

| Token | Value | Typical use |
|---|---|---|
| `--space-1` | 4 px | Icon-to-label gap inside badges/chips |
| `--space-2` | 8 px | Compact gaps, chip padding vertical |
| `--space-3` | 12 px | List-row internal gaps, input padding vertical |
| `--space-4` | 16 px | **Default:** card padding (mobile), screen horizontal padding (mobile), gap between cards |
| `--space-5` | 20 px | Card padding (web), section inner gap |
| `--space-6` | 24 px | Gap between sections, screen padding (web) |
| `--space-8` | 32 px | Major section separation, empty-state padding |
| `--space-10` | 40 px | Web content top offset, large empty states |
| `--space-12` | 48 px | Bottom clearance above mobile bottom nav (in addition to nav height + safe area) |

- Screen padding: 16 px mobile, 24 px tablet, 32 px web content area.
- Minimum touch target: **44 × 44 px** for every interactive element (48 px preferred for primary mobile actions). Visual size may be smaller only if the hit area is not.

### 4.2 Radius scale

| Token | Value | Used for |
|---|---|---|
| `--radius-sm` | 8 px | Badges (pill alternative: 999 px), chips, small controls |
| `--radius-md` | 12 px | Inputs, buttons, list rows |
| `--radius-lg` | 16 px | Cards, sheets, modals |
| `--radius-xl` | 24 px | Bottom sheets (top corners only), hero cards |
| `--radius-full` | 999 px | Avatars (circle), progress pills, toggle pills |

### 4.3 Shadow scale (light theme; shadows are subtle — borders do most separation)

| Token | Value | Used for |
|---|---|---|
| `--shadow-none` | none | Default cards on app background (border instead) |
| `--shadow-sm` | `0 1px 2px rgba(15,23,42,.06), 0 1px 3px rgba(15,23,42,.08)` | Raised cards, sticky header on scroll |
| `--shadow-md` | `0 4px 12px rgba(15,23,42,.10)` | Dropdowns, menus, floating action button |
| `--shadow-lg` | `0 12px 32px rgba(15,23,42,.16)` | Modals, bottom sheets |

### 4.4 Layout grid & breakpoints

| Breakpoint | Width | Layout |
|---|---|---|
| Mobile | < 768 px | Single column; bottom navigation for mobile roles; cards replace tables |
| Tablet | 768–1023 px | Single/wider column or 2-column card grids; bottom nav may persist for student/parent |
| Web (teacher) | ≥ 1024 px | Sidebar (inline-start) + content max-width 1200 px; tables permitted |
| Wide | ≥ 1440 px | Content stays capped at 1200 px — do not stretch tables edge-to-edge |

- In RTL, the sidebar sits on the **right** (inline-start). Content flows from it leftwards. Never hard-code `left`/`right` (see §8).
- Sticky elements: teacher web top bar; mobile screen header; assessment attempt timer bar (see §7.3). Sticky elements must respect `env(safe-area-inset-top)`.

---

## 5. Component Inventory

All components exist in the single PWA codebase. Variants listed are the complete v1 set — do not invent one-off variants per screen.

### 5.1 Buttons

| Variant | Style | Use |
|---|---|---|
| Primary | `--color-primary` bg, white text, `--radius-md`, min-height 48 px mobile / 44 px web | The one main action per screen (Save attendance, Submit, Create) |
| Secondary | White bg, `--color-border-strong` border, `--color-text-primary` text | Cancel-adjacent, secondary actions (Edit, View all) |
| Tertiary / text | No bg/border, `--color-primary` text, underline on focus/hover | Inline minor actions (See details) |
| Accent | `--color-accent` bg, white text | Positive completion actions only (Mark All Present, Mark as done) |
| Danger | `--color-danger` action bg `#DC2626`, white text | Irreversible actions only, always inside a confirmation |
| Icon button | 44 × 44 hit area, icon 20–24 px, visible label via `aria-label` in Arabic | Header actions, row actions |
| Floating Action Button (mobile teacher) | Accent/primary circle 56 px, `--shadow-md`, bottom-inline-end above bottom nav | Single contextual create action (New assessment, New session) — at most one per screen |

States for every button: default, hover (web), pressed, focus-visible (2 px `--color-focus-ring`, offset 2 px), disabled (muted surface + `--color-text-secondary`, `aria-disabled`, not just low opacity), loading (spinner + label preserved, width does not change, double-tap blocked).

### 5.2 Inputs & form controls

- Text input, textarea, number input, search input, date picker, time picker, select (native `<select>` on mobile where possible), multi-select chips, radio group, checkbox, toggle switch, file/image picker (for question media and absence attachments where enabled).
- Every field: persistent visible Arabic label above the field, optional helper text below, error text below in `--color-danger-text` with an icon — error never shown by border colour alone.
- Input height ≥ 48 px mobile; `--radius-md`; border `--color-border-strong`; focus ring as buttons.
- Required fields marked with `*` **and** the word «مطلوب» in the label's accessible name; optional fields marked «اختياري» where ambiguity is likely.
- Search inputs: search icon (non-directional, not mirrored), clear button appears once text exists, results update region is `aria-live="polite"`.
- Date/time fields use the Africa/Cairo conventions in §8.4 and open the platform picker — never a free-text date field for attendance/session dates.

### 5.3 Cards

- **Standard card:** white surface, 1 px `--color-border`, `--radius-lg`, padding 16 px (mobile) / 20 px (web), `--shadow-none` (sm on raised variant).
- **Session card** (teacher/student/parent schedule): time block, group name, subject/topic, attendance or join state badge, primary action.
- **Student row-card** (mobile lists): avatar/initials, name (2-line wrap), group, last attendance badge, chevron/action.
- **Assessment card:** title, group, due date/time, state badge (§5.6), submissions count (teacher) or personal progress (student).
- **Stat / summary card** (dashboards): one number (`--text-display` or h2), one Arabic label, one small trend/context line — no chart inside a stat card.
- **Child card** (parent): child name, grade/group, today's attendance badge, latest result summary, tap → child overview.
- Whole-card tappability: if a card is a link, the entire card is the target, it has one accessible name, and inner badges are not separate tab stops.

### 5.4 Tables → cards on mobile

- Tables are a **web-only** presentation (≥1024 px, teacher web primarily): Students list, Attendance register history, Assessment results, Reports.
- Table spec: header row on `--color-surface-muted`, 14 px medium header text, row height ≥ 48 px, row dividers `--color-border`, numeric columns aligned to the inline-end with tabular figures, sticky header on long tables, sort controls are real buttons with `aria-sort`.
- **Below 1024 px the same data renders as cards** — one card per row, fields stacked as label/value pairs in the same priority order as the table columns. No horizontal scrolling tables on mobile, ever. No "scroll sideways" hints.
- Column priority rule: when converting, keep at most 4 fields visible on the card face (name/title, state badge, date, key number); the rest live on the detail screen.
- Pagination on web becomes "Load more" / infinite continuation on mobile; page size and totals («عرض ٢٠ من ٨٥») are announced in both.

### 5.5 Navigation

**Mobile bottom navigation (Teacher mobile, Student, Parent):**

- Fixed bottom bar, white surface, top border, `--shadow-sm` when content scrolls under it, height 64 px + `env(safe-area-inset-bottom)`.
- 4–5 items maximum, icon (24 px) + Arabic label (caption) always visible — icon-only bottom nav is forbidden.
- Active item: `--color-primary` icon + label + small indicator dot/bar; inactive: `--color-text-secondary`.
- Teacher mobile items: الرئيسية (Home) · المجموعات (Groups) · الجدول (Schedule) · التقييمات (Assessments) · المزيد (More → Students, Videos, Reports, Notifications, Settings).
- Student items: الرئيسية · الجدول · مهامي (Tasks) · فيديوهاتي (Videos) · تقدّمي (Progress).
- Parent items: الرئيسية · الحضور · النتائج · الجدول · الإشعارات (Notifications, with unread badge).
- The bar never hides on scroll for primary navigation in v1 (predictability for parents/students beats screen space).

**Teacher web sidebar:**

- Fixed inline-start (right in RTL) sidebar, 260 px expanded / 72 px icon-collapsed, white surface, inline-end border.
- Top: workspace/teacher identity block (teacher name + workspace name). Then nav sections: الرئيسية، المجموعات، الجدول والحصص، الحضور، الطلاب، التقييمات، الفيديوهات، الإشعارات، التقارير، الإعدادات.
- Active item: `--color-surface-primary-tint` background, `--color-primary` text/icon, 3 px inline-start indicator bar.
- Notification item carries an unread count badge (danger bg only for urgent, neutral otherwise — count badge colour is not a status).
- Sidebar collapses to a top bar + drawer below 1024 px; the drawer is the same component, not a second menu.

**Top bar / header (all roles):** screen title (h1), inline-start-aligned; inline-end actions limited to search, notifications, avatar/menu. On mobile, a back chevron (mirrored in RTL) appears on pushed screens and always returns to the previous screen — never to Home by surprise.

**Tabs & segmented controls:** used for in-screen switching only (e.g. Assessment: الأسئلة | النتائج; Student tasks: قادمة | منجزة). Underline indicator in RTL follows the inline direction. The prototype's top `Teacher Web Dashboard | Mobile App` switcher and mobile role switcher are **prototype-only artefacts** — they do not ship in the product; the product routes by signed-in role.

### 5.6 Badges — status system (exact mapping)

Badges are pill-shaped (`--radius-full` or `--radius-sm`), caption text (12.5 px, 500–600 weight), with a leading icon and an Arabic label. **Colour + icon + text together, always.** The same mapping applies in every role, in tables, cards, and detail screens.

#### Attendance states

| State (EN key) | Arabic label | Background | Text / icon colour | Icon | Notes |
|---|---|---|---|---|---|
| Present | حاضر | `#DCFCE7` | `#166534` | ✓ check-circle | Default successful state |
| Absent | غائب | `#FEE2E2` | `#991B1B` | ✕ x-circle | — |
| Late | متأخر | `#FEF3C7` | `#92400E` | ◷ clock | May carry minutes late as suffix text |
| Excused | غائب بعذر | `#DBEAFE` | `#1E40AF` | ✎ file-check | Set when an accepted explanation exists or teacher marks excused directly |
| Not Recorded | لم يُسجَّل بعد | `#F1F5F9` | `#334155` | ○ circle-dashed, **dashed border** `#94A3B8` | The only dashed badge — signals "action still needed", distinct at a glance |

#### Assessment states

| State (EN key) | Arabic label | Background | Text / icon colour | Icon | Applies to |
|---|---|---|---|---|---|
| Assigned | تم التعيين | `#F1F5F9` | `#334155` | ● circle | Student has not opened it yet (teacher view: published & assigned) |
| Viewed | تمت المشاهدة | `#E0E7FF` | `#3730A3` | ◉ eye | Student opened the assessment, has not started |
| Started | بدأ | `#DBEAFE` | `#1E40AF` | ▶ play-circle | Attempt created, no answers saved yet beyond start |
| In Progress | قيد التنفيذ | `#FEF3C7` | `#92400E` | ◐ half-circle / pen | Answers saved, not submitted |
| Submitted | تم التسليم | `#EDE9FE` | `#5B21B6` | ↑ send / inbox | Awaiting grading (or auto-grading pending) |
| Graded | تم التصحيح | `#DCFCE7` | `#166534` | ✓✓ check-badge | Score available |
| Overdue | متأخر عن الموعد | `#FEE2E2` | `#991B1B` | ⚠ alert-clock | Past due date and not submitted; **overrides** Assigned/Viewed/Started/In Progress display until submitted |

Rules:

- Overdue is a display overlay, not a data deletion: if a late submission is allowed and occurs, the badge becomes Submitted/Graded and the detail screen records «سُلّم متأخرًا» as text.
- A badge never wraps to two lines and never truncates its label — reduce surrounding content instead.
- Do not reuse these colours for unrelated meanings on the same screen (e.g. do not use the Absent red for a generic delete button inside an attendance row).

### 5.7 Other components

- **Avatar:** circle, photo if present else initials on `--color-surface-primary-tint` with `--color-primary-hover` text. Sizes 32 / 40 / 56 / 72 px.
- **Progress bar / ring:** accent fill (`--color-accent`) on `--color-surface-muted` track, always paired with a numeric label («٧ من ١٠» or %). Ring used on student progress; bar used in lists and video progress.
- **Chips (filter):** selectable pill, selected = primary tint bg + primary text + check icon; horizontal scroll row on mobile with visible fade at the inline-end.
- **Segmented attendance control:** the marking control in §7.1 — four/five options (حاضر، غائب، متأخر، بعذر) as large tappable segments per student row on mobile, or a radio group in the web register.
- **Timer bar:** sticky bar in assessment attempt — remaining time in tabular figures, progress bar, offline/save indicator (see §7.3). Turns warning colours only in the last 5 minutes, with text («تبقّى ٥ دقائق») not colour alone.
- **Toast / snackbar:** bottom (above bottom nav), dark slate surface, white text, one optional action (تراجع). Auto-dismiss 4–6 s, `aria-live="polite"`. Never the only record of an important result — important results also change the underlying screen state.
- **Modal / bottom sheet:** sheets slide from the bottom on mobile, centred modals on web; same content component. Scrim `--color-overlay`. Every sheet has a title, a close affordance, and focus trapped inside while open.
- **Skeleton:** `--color-surface-muted` blocks matching the real layout's shape (see §9).
- **Empty-state block:** illustration/icon (48 px, muted), one-line Arabic headline, one-line explanation, one primary action (see §9).
- **Notification item:** unread = tint background + dot; icon by type (attendance, result, video, reminder); relative time in Arabic («قبل ساعتين»).
- **Child switcher (parent):** horizontal avatar chips row or a select when > 3 children — selected child is unmistakable (primary ring + name in h2 below). Switching child re-scopes every parent screen.
- **Video card / player block:** 16:9 thumbnail, duration badge, title, per-student progress bar + % label, watched state check. Player respects RTL controls layout and captions if provided.

---

## 6. Screen Inventory per Role

Screens marked (web+mobile) exist in both layouts from the one codebase; layout differences follow §4.4 and §5.4.

### 6.1 Teacher — Web Dashboard and Mobile (same feature set)

| # | Screen | Purpose & key content |
|---|---|---|
| T1 | **Overview / Home** | Greeting + today's date (Africa/Cairo); today's sessions list; attendance-not-recorded alerts; pending submissions count; overdue assessments; quick actions (Mark attendance, New assessment, Notify). Stat cards: students, groups, today's attendance %, pending grading. |
| T2 | **Groups — list** | All groups as cards/table: name, grade/subject, student count, next session, attendance quick state. Create/edit group. |
| T3 | **Group detail** | Roster, group's schedule, group's assessments, group notification action, attendance summary for the group. |
| T4 | **Schedule / Sessions — calendar & list** | Week view (web) / agenda list (mobile); create/edit session (group, date, start/end, topic); session detail opens attendance + linked assessment/video. |
| T5 | **Attendance — session marking** | The marking flow (§7.1): roster, Mark All Present, per-student segmented control, summary counts, Save. |
| T6 | **Attendance — history / register** | Past sessions by group/date, state badges, edit window per product rules, export entry point (reports). |
| T7 | **Students — list** | Searchable roster across groups: name, group(s), latest attendance badge, latest score summary. |
| T8 | **Student 360 profile** | One student, full picture: header (avatar, name, group(s), parent contact as permitted); attendance history & %; assessment results timeline; video progress; teacher notes area if in scope; per-child data only. Tabs on web, stacked sections / segmented control on mobile. |
| T9 | **Assessments — list** | All assessments with state counts (assigned/submitted/graded/overdue), due dates, group. |
| T10 | **Assessment builder** | Create/edit (§7.2): title, group, due date/time, instructions, questions (types per product spec), points, publish/assign actions, draft autosave state. |
| T11 | **Assessment results** | Per assessment: submissions table→cards, per-student state badge + score, grading view per submission, class summary (average, completion %) — aggregates only, no student-facing ranking is produced from this screen. |
| T12 | **Videos — library** | Teacher's videos/lessons: title, linked group(s), duration, watch-progress aggregate per group. Add video (provider embed per product spec), assign to group. |
| T13 | **Notifications** | Compose to group/student/parent audience; history of sent notifications; unread replies if in scope. |
| T14 | **Reports** | Attendance report (group × period), assessment results report, video progress report; filters (group, date range); on-screen summary + export action. Tables on web, summary cards + export on mobile. |
| T15 | **Settings** | Workspace profile, teacher profile, academic defaults (session duration, week start), notification preferences, account & sign-out. Subscription/billing entry point if in product scope — placeholder state, no payment UI invented here. |

### 6.2 Student — Mobile-first (also usable on web widths)

| # | Screen | Purpose & key content |
|---|---|---|
| S1 | **Home** | Greeting by first name; today's sessions; tasks due soon (top 3); continue-watching video; personal streak + latest badge (own progress only); overdue alert if any. |
| S2 | **Schedule** | Own sessions: today / week agenda, session cards with attendance badge for past sessions. |
| S3 | **Tasks to-do** | Unified list: assessments + teacher tasks, filter chips (قادمة، قيد التنفيذ، منجزة، متأخرة), sorted by due date; each item shows state badge and due time. |
| S4 | **Assessments — list** | Own assessments with personal state badge per §5.6. |
| S5 | **Assessment detail** | Instructions, due date/time, question count, previous attempt state, Start / Continue primary action. |
| S6 | **Assessment attempt** | The attempt screen (§7.3): sticky timer bar, one-question-per-page or single-scroll per product spec (consistent for all), autosave + offline indicator, Submit with confirmation summarising answered/unanswered counts. |
| S7 | **Videos — list** | Assigned videos with progress bar + % per video, watched check. |
| S8 | **Video watch** | Player, title, description, mark-complete state (auto from progress per product rules), next video suggestion from the same group/series. |
| S9 | **Progress / Badges** | Own progress: attendance %, completed assessments, video completion, streak, badge gallery (earned in colour, next personal milestones in muted with the requirement as text). No other student's data appears here in any form. |
| S10 | **Results** | Own graded assessments: score, teacher feedback if provided, per-question review as the teacher's settings allow. |
| S11 | **Attendance history** | Own attendance by session/date with §5.6 badges and a period summary %. |
| S12 | **Notifications & Settings (light)** | Own notifications list; profile, password, notification preferences, sign-out. Reached via avatar/More — not a bottom-nav slot. |

### 6.3 Parent — iPhone PWA-shaped experience (mobile-first)

The parent experience is the product's PWA at phone width — installable, home-screen launched, safe-area aware (see §10). It is not a separate app.

| # | Screen | Purpose & key content |
|---|---|---|
| P1 | **Overview (per child)** | Child switcher at top (§5.7); today: sessions + today's attendance badge; latest result; tasks due this week count; weekly summary entry card. If the parent has one child, the switcher collapses to a static child header. |
| P2 | **Child switcher behaviour** | Switching child re-scopes P1, P3–P7 instantly; the selected child's name is repeated in each screen's header context so a parent never acts on the wrong child. The absence form (P8) always names the child it is for before submission. |
| P3 | **Attendance** | Per-child attendance list/calendar summary: session, date, §5.6 badge; period attendance %; tap an Absent row → explanation entry point (P8) when the product allows it. |
| P4 | **Results** | Per-child graded assessments: subject/title, date, score, teacher feedback; ungraded items show Submitted/In Progress badges — never a blank that looks like zero. |
| P5 | **Videos** | Per-child assigned videos with watch progress (bar + %), so a parent can see engagement without seeing other students. |
| P6 | **Schedule** | Per-child upcoming sessions (group, day, time — Africa/Cairo), with holiday/cancellation notices surfaced as banners when the teacher publishes them. |
| P7 | **Weekly summary** | One-screen digest per child per week: sessions held/attended, assessments submitted & graded with scores, videos watched, teacher note if provided. Week navigation (previous/next). This is a designed screen, not a PDF rendering. |
| P8 | **Absence explanation form** | The flow in §7.4: child (pre-selected, named), session/date (pre-selected from the Absent row when entered from P3), reason category, free-text explanation, optional attachment if enabled, submit → confirmation state; submitted explanations list with status (قيد المراجعة / مقبول — becomes Excused badge / تم الاطّلاع). |
| P9 | **Notifications** | Per-parent feed (all children, each item labelled with the child's name), unread badges, tap → deep link to the relevant child-scoped screen. |

---

## 7. Key Flows — Wireframe Descriptions

Wireframes are described structurally (regions top→bottom in RTL reading order). `[ ]` = tappable element, `( )` = display content.

### 7.1 Mark attendance (Teacher, mobile primary; web register mirrors it)

**Entry:** T1 Home → today's session card `[تسجيل الحضور]` — or T4 Schedule → session → `[الحضور]`. Target: ≤ 3 taps from Home to saved.

```
┌──────────────────────────────┐
│ ← حضور حصة [group]           │  header: back, title, session date/time
│ الثلاثاء ٤:٠٠ م — [topic]     │
│ ┌──────────────────────────┐ │
│ │ [✓ تحديد الكل حاضر]       │ │  Accent button, full width — tap 2
│ │ (الحاضر ٢٤ · الغائب ٠ …)  │ │  live summary line, updates as teacher edits
│ └──────────────────────────┘ │
│ 🔍 [بحث باسم الطالب]          │  search (appears when roster > ~15)
│ ──────────────────────────── │
│ (avatar) اسم الطالب          │  per-student block, repeats:
│ [حاضر][غائب][متأخر][بعذر]    │  segmented control, 44px targets,
│                              │  selected segment filled with its badge colour
│ ──────────────────────────── │
│ … roster …                   │
│ ┌──────────────────────────┐ │
│ │ [حفظ الحضور]  (primary)   │ │  sticky bottom action above bottom nav — tap 3
│ └──────────────────────────┘ │
└──────────────────────────────┘
```

Rules:

1. Opening the screen defaults every student to **Not Recorded** visually, but the primary shortcut is `Mark All Present` — one tap sets all to Present; the teacher then taps only the exceptions (absent/late/excused). A typical full-attendance session is: open → Mark All Present → Save = 3 taps.
2. Changing a segment updates the summary counts immediately. Late optionally reveals a small "minutes late" stepper — inline, without leaving the screen.
3. Save shows a brief confirmation toast + the session card's badge becomes recorded; if saving fails (offline), the screen keeps all marks, shows the error state of §9.3, and offers `[إعادة المحاولة]` — marks are never lost by a failed save.
4. Re-opening a saved session shows saved states and an Edit affordance per product rules; the same segmented control is reused.
5. Web version: same roster as a table with a radio group per row and Mark All Present in the table header area; identical summary and save behaviour.

### 7.2 Create assessment (Teacher)

**Entry:** T9 `[+ تقييم جديد]` (FAB on mobile, primary button on web).

```
Step structure: single scrolling form on mobile, two-column on web
(form column + sticky summary/preview column).

1) الأساسيات
   (عنوان التقييم)  [text input, required]
   (المجموعة)       [select — pre-selected if entered from a group]
   (موعد التسليم)    [date picker] [time picker]  (Africa/Cairo)
   (التعليمات)      [textarea, optional]
   [ ] السماح بالتسليم المتأخر   (toggle, per product rules)

2) الأسئلة                         [+ إضافة سؤال]
   Per question card:
   (نص السؤال) [textarea]  (النوع) [select: اختيار من متعدد / صح وخطأ / إجابة قصيرة …per spec]
   (الخيارات / الإجابة النموذجية — per type)   (الدرجة) [number]
   [↑][↓] reorder (icons mirrored-safe) · [حذف]

3) ملخص ومراجعة (sticky summary)
   (عدد الأسئلة · مجموع الدرجات · المجموعة · الموعد)
   (حالة الحفظ: تم الحفظ تلقائيًا ٤:٠٢ م)  ← draft autosave indicator

[حفظ كمسودة] (secondary)   [نشر وتعيين] (primary)
```

Rules:

- Draft autosaves (same indicator pattern as §7.3); leaving and returning restores the draft.
- Validation is inline per field + a summary at publish listing every missing item as tappable links to the field — never a single generic "check the form" message.
- Publish confirmation sheet restates group, due date/time, and question count before the final `[نشر]`.
- After publish, land on T11/T9 with the new assessment at top in Assigned state + toast.

### 7.3 Student attempt — with timer and offline-save indicator

**Entry:** S3/S4 → S5 detail → `[ابدأ]` / `[متابعة]`.

```
┌──────────────────────────────┐
│ ⏱ ٢٤:٣٥  ▓▓▓▓▓░░  ● تم الحفظ │  STICKY TIMER BAR:
│                              │  remaining time (tabular figures),
│                              │  elapsed progress bar,
│                              │  save indicator (see states below)
│ (سؤال ٣ من ١٠)  (درجتان)      │  progress in words, not only a bar
│ نص السؤال…                   │
│ ( ) خيار أ                    │  answer controls ≥44px rows,
│ (•) خيار ب                    │  whole row tappable
│ …                            │
│ [السابق]        [التالي]     │  inline-end = next in RTL flow
│ ──────────────────────────── │
│ (أجبت عن ٧ من ١٠ أسئلة)       │  answered counter, always visible
│ [تسليم التقييم] (primary)     │  opens confirmation sheet:
│                              │  "٧ من ١٠ — ٣ بلا إجابة" [تسليم] [مراجعة]
└──────────────────────────────┘
```

Save indicator states (icon + Arabic text — never colour or icon alone):

| State | Display | Meaning |
|---|---|---|
| Saved | ✓ `تم الحفظ` + time | All current answers persisted (server or local) |
| Saving | ◌ spinner `جارٍ الحفظ…` | Write in progress |
| Offline — saved locally | ☁-off `أنت غير متصل — حُفظ على جهازك` | Answers stored on device; will sync on reconnect. **The attempt continues fully offline.** |
| Syncing | ↻ `جارٍ المزامنة…` | On reconnect, local answers uploading |
| Sync/save error | ⚠ `تعذّر الحفظ — اضغط للمحاولة` [retry] | Persistent until resolved; never silently drops answers |

Rules:

- Every answer change triggers autosave (debounced); there is no manual Save button to forget.
- Timer is server-anchored where the product spec requires it; the displayed remaining time, not the device clock, governs. In the last 5 minutes the bar adds warning text («تبقّى ٥ دقائق أو أقل»); at expiry the product's submit/lock behaviour applies and is explained in words on screen.
- Leaving the attempt (back, tab switch, app backgrounded) preserves In Progress state; re-entry lands on the first unanswered question with a «تمت الاستعادة» note.
- Submit confirmation always states answered vs unanswered counts. After submit: full-screen confirmation with Submitted badge, submission time (Africa/Cairo), and what happens next («ستظهر النتيجة بعد التصحيح» or the auto-graded result path).

### 7.4 Parent absence explanation (Parent)

**Entry:** P3 Attendance → Absent row → `[تقديم عذر]` — or P1 alert card. Child and session arrive pre-selected.

```
┌──────────────────────────────┐
│ تقديم عذر غياب               │
│ الطفل: (اسم الطفل)            │  named, read-only if entered
│ الحصة: (المادة — التاريخ      │  from a specific absence;
│         والوقت)               │  otherwise [اختيار الحصة الغائب عنها]
│ سبب الغياب *                  │
│ [select: مرض / ظرف عائلي /    │
│  موعد طبي / أخرى]             │
│ شرح إضافي                     │
│ [textarea — «اكتب تفاصيل      │
│   تساعد المدرّس…»]            │
│ [إرفاق صورة / ملف] (اختياري،  │  only if attachments enabled
│  إن فُعّلت في المنتج)         │
│ [إرسال العذر] (primary)       │
└──────────────────────────────┘
→ Confirmation: ✓ تم إرسال العذر
  (سيطّلع عليه المدرّس؛ عند قبوله
   تظهر الحصة «غائب بعذر»)
  [عرض أعذاري] → list with status per item
```

Rules:

- The form is one screen, ≤ 5 fields. No account-level detours.
- Submitting for the wrong child is designed out: child name appears in the header, in the form, and in the confirmation.
- Status loop closes visibly: when the teacher accepts, the P3 badge for that session changes Absent → Excused and a notification (P9) is generated.
- Validation: reason is required; explanation text required only if product rules say so — if required, the label says so before submission, not after.

---

## 8. Accessibility & RTL Rules

Target: **WCAG 2.2 AA** for all v1 screens.

### 8.1 RTL & logical CSS properties (mandatory)

- Document: `<html lang="ar" dir="rtl">`. Direction is never set per-component as a workaround.
- **Use CSS logical properties exclusively** in product code: `margin-inline-start/end`, `padding-inline-start/end`, `inset-inline-start/end`, `border-inline-start/end`, `text-align: start/end`, `border-start-start-radius` etc. Physical `left/right/margin-left/padding-right` in component CSS is a review blocker, except for genuinely physical things (e.g. a signature canvas).
- Icons: mirror direction-implying icons via a single `transform: scaleX(-1)` utility applied in RTL (back chevron, forward arrow, send, reply, trend). Do **not** mirror: play, search, calendar, clock hands, checkmarks, logos, media controls' progress fill follows inline direction.
- Numbers, charts' axes, timers, and progress bars read in inline direction (right→left fill in RTL) except the media-player time scrubber, which follows media convention (left→right) — document any such exception in the component.
- Test every new component in RTL **and** with a forced LTR pass to prove logical properties were used (layout should mirror cleanly, not break).

### 8.2 Accessibility rules

- **Focus:** visible focus ring on every interactive element (2 px `--color-focus-ring`, 2 px offset); focus order follows the RTL visual order; modals/sheets trap focus and return it to the opener on close; skip-to-content link is the first focusable element on web.
- **Touch & pointer:** targets ≥ 44 × 44 px (§4.1); no hover-only functionality; no gesture-only actions (every swipe action has a visible button equivalent).
- **Screen readers:** semantic landmarks (`header/nav/main`), one `h1` per screen, headings in order; icon buttons have Arabic `aria-label`s; badges expose their full label as text (they are text — never icon-only); live regions for toasts, save indicators, timer warnings (announced at 5-minute mark and at expiry, not every second), and search results counts.
- **Motion:** respect `prefers-reduced-motion` — disable non-essential animation, sheet slides become fades/instant. No auto-playing motion; no flashing content.
- **Text scaling:** layout survives 200% text zoom / largest system font without clipped badges, overlapping controls, or horizontal scroll. Bottom nav labels may shrink icon size, never the label text below caption size.
- **Colour:** §2.3 rules; additionally, error/success states in forms pair colour with icon + text.
- **Media:** videos should support captions where the provider allows; thumbnails have meaningful `alt`/labels («فيديو: شرح الدرس الثالث — ١٢ دقيقة»).

### 8.3 Numerals

- UI numerals follow one product-wide convention: **Western Arabic numerals (0–9)** for scores, timers, counts, percentages, and phone/ID-like strings — chosen for unambiguous reading in data-dense teacher screens — rendered with tabular figures.
- The convention is a token-level decision (`--numeral-style`), applied consistently in every role; do not mix ١٢٣ and 123 on the same screen.
- Dates in prose may spell the month name (see §8.4), which removes most numeral ambiguity in parent-facing text.
- Percentages always carry the `%` sign positioned per Arabic convention and a label («نسبة الحضور ٩٢٪» written with the chosen numeral style: `92%`).

### 8.4 Date & time — Africa/Cairo

- **Timezone for all displayed dates/times: `Africa/Cairo`** — session times, due dates, submission times, notification times. Store UTC, display Cairo. Never display a raw UTC or device-local time that disagrees with Cairo for a Cairo-based class without labelling it.
- Format (Arabic UI): weekday + day + month name + year for full dates — «الثلاثاء، ١٨ نوفمبر ٢٠٢٦» rendered in the §8.3 numeral style as e.g. «الثلاثاء، 18 نوفمبر 2026». Short form: «18 نوفمبر». Time: 12-hour with ص/م — «4:00 م». Ranges: «4:00 – 5:30 م».
- Relative times («قبل ساعتين»، «غدًا 4:00 م») for notifications and recent activity; absolute date appears on detail screens and on tap/long-press of relative labels.
- Week start and calendar grids follow the teacher's setting (default: week starting Saturday, configurable in T15) — do not hard-code a Sunday-start grid.
- Due-date copy always states both date and time for assessments («ينتهي الثلاثاء 18 نوفمبر، 9:00 م») — a date alone is ambiguous at midnight boundaries.

---

## 9. Empty, Loading & Error States

Every list, detail, and dashboard screen ships with all three states designed. A screen without them is not ready for build review.

### 9.1 Empty states

Structure (§5.7): muted icon, one-line headline, one-line explanation, **one** primary action where an action exists.

| Context | Headline (pattern) | Action |
|---|---|---|
| Teacher, no groups yet | «لا توجد مجموعات بعد» + what groups are for | `[+ إنشاء مجموعة]` |
| Teacher, no sessions today | «لا حصص اليوم» | `[عرض الجدول]` / `[+ حصة جديدة]` |
| Attendance all recorded | Positive empty: «تم تسجيل حضور اليوم بالكامل ✓» | `[عرض السجل]` |
| Student, no tasks | «لا مهام قادمة — أحسنت» (personal, non-competitive tone) | `[تصفح الفيديوهات]` |
| Student, no badges yet | «لم تحصل على شارات بعد — أكمل أول تقييم لبدء مجموعتك» | link to tasks |
| Parent, no results yet | «لا نتائج مصححة بعد لهذا الطفل» + when to expect them | none (or `[عرض الجدول]`) |
| Search with no results | «لا نتائج لـ «…»» — echoes the query | `[مسح البحث]` |
| Filtered list empty | Distinguish from truly empty: «لا عناصر تطابق هذا الفلتر» | `[إزالة الفلاتر]` |

Rules: empty states never show fake/placeholder data; never blame the user («لم تقم بـ…» phrasing is avoided in favour of neutral statements); a first-run empty state may include one short onboarding line, repeat empties may not.

### 9.2 Loading states

- **Skeleton first:** screens load with skeletons matching the real layout (card-shaped, list-row-shaped) — not a centred spinner — for any load expected to exceed ~300 ms.
- Button-level loading: spinner inside the button, label retained, button disabled against double submission (§5.1).
- Progressive loading: header + first content block render before long lists finish; lists append with a small bottom spinner, never a full-screen reset.
- Pull-to-refresh on mobile list screens (Home, Tasks, Notifications) with a polite live-region announcement of the result («تم التحديث»).
- Video/progress aggregates may load after the list itself; their slots skeleton independently.
- No skeleton flashes on cached/instant navigation: if content is already available (PWA cache), show it and refresh silently, marking stale data subtly only if the product requires it.

### 9.3 Error states

| Error class | Presentation | Recovery |
|---|---|---|
| Inline field error | Text + icon under the field, field named in the message («أدخل تاريخ التسليم») | Fix in place; error clears on correction |
| Form-level error | Banner at top of the form listing issues as anchor links to fields | Jump-to-field; nothing entered is lost |
| Screen load failure | Full-state block: icon, «تعذّر تحميل هذه الصفحة», one-line cause in plain Arabic (no error codes/stack traces), `[إعادة المحاولة]` | Retry re-fetches only the failed block where possible |
| Save/submit failure | Persistent banner/toast with `[إعادة المحاولة]`; local data retained (attendance marks, assessment answers, builder draft) | Retry; explicit «محفوظ على جهازك» reassurance where local persistence applies |
| Offline | Slim top banner: «أنت غير متصل بالإنترنت — يمكنك المتابعة، وستتم المزامنة عند عودة الاتصال» (appears once per offline period, dismissible, not modal) | Automatic sync on reconnect + indicator change (§7.3) |
| Permission / not-found | Plain explanation of what happened («هذا التقييم لم يعد متاحًا») + route back to the role's Home | Never a raw 403/404 screen |
| Session expired | Sheet explaining re-sign-in is needed, preserving any unsaved local work (attempt answers, drafts) across the re-sign-in where technically possible | `[تسجيل الدخول]` |

Rules: error copy is Arabic, human, and specific; technical codes go to logs, never to parents/students; an error state always offers a next step — a dead-end error screen is a defect.

---

## 10. PWA Installability Notes

The product ships as one installable PWA (React + Vite). The parent iPhone experience in the prototype is this PWA installed to the home screen — design and build must honour the constraints below.

- **Manifest:** complete `manifest.webmanifest` — Arabic `name`/`short_name`, `display: standalone`, `dir: rtl`, `lang: ar`, `theme_color` = `#4338CA` (primary), `background_color` = `#FFFFFF`, icons at 192 px and 512 px including a maskable icon with safe padding. Splash/launch background must not flash a colour outside the palette.
- **iOS Safari specifics (parent-critical):** provide `apple-touch-icon` (180 px), `apple-mobile-web-app-capable`, and status-bar styling; test the installed experience on a real iPhone — iOS does not fire `beforeinstallprompt`, so the product needs an in-app, dismissible Arabic instruction card for parents («لإضافة التطبيق إلى الشاشة الرئيسية: اضغط مشاركة ثم «إضافة إلى الشاشة الرئيسية»») shown contextually, never as a blocking interstitial.
- **Install prompt (Android/Chromium):** capture `beforeinstallprompt` and surface it from a designed UI moment (e.g. after first successful sign-in, or in Settings) — never on first page load.
- **Safe areas:** all fixed bars (header, bottom nav, timer bar, sticky save bar) pad with `env(safe-area-inset-*)`; content never sits under the notch or home indicator in the installed app.
- **Offline & caching:** app shell and the student's current assessments cache for offline use; the attempt flow (§7.3) is offline-capable by design with local persistence + sync. Teacher attendance marking should likewise queue saves offline. Cache-first for static assets, network-first for role data, with the §9.3 offline banner as the visible contract. Version updates: a polite «يتوفر إصدار جديد» toast with `[تحديث]` — never a forced reload mid-attempt.
- **No web-only traps:** no hover-dependent flows, no tiny desktop-only controls, no reliance on browser chrome (back button, address bar) — the installed app has none. In-app back navigation (§5.5) is therefore mandatory on every pushed screen.
- **Performance budget as a design constraint:** first load usable on a mid-range Android phone over 4G; skeleton states (§9.2) cover the rest. Fonts subset and self-hosted (§3.1) so text renders correctly offline after first visit.
- **Push notifications:** where the platform supports them (Android/Chromium; iOS installed-PWA web push per current iOS rules), request permission from a designed in-context moment (after the user enables a notification preference) — never on launch. Notification copy follows the same Arabic, child-named conventions as P9.

---

## 11. Design Review Checklist (gate for every new screen)

1. Designed RTL-first at mobile width; logical properties only; LTR pass mirrors cleanly.
2. Teacher daily task reachable in ≤ 3 taps (if applicable).
3. All statuses use the exact §5.6 badge mapping — colour + icon + Arabic label.
4. Text contrast AA verified against §2.3 tokens; no small text in muted greys.
5. Touch targets ≥ 44 px; one primary action; bottom-nav/sidebar placement per §5.5.
6. Table (if any) has a designed card form below 1024 px.
7. Empty, loading (skeleton), and error states designed per §9.
8. Dates/times in Africa/Cairo format (§8.4); numerals consistent (§8.3).
9. Student-facing gamification is personal only — no ranking or peer comparison (§1.4).
10. Works installed as a PWA: safe areas, in-app back, no browser-chrome dependency (§10).

---

*End of Design System v1.0. Changes to badge mappings, tokens, or the ≤3-tap flows require a version bump here before implementation, so screens never diverge from this file.*
