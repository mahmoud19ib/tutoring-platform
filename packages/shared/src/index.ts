// @tutoring/shared — domain types + pure domain functions shared by API, web and tests.
// No runtime dependencies. Erasable TypeScript only (runs under Node type-stripping).

export type AttendanceStatus = "present" | "absent" | "late" | "excused" | "not_recorded";
export type SessionStatus = "scheduled" | "conducted" | "cancelled" | "postponed";
export type AttemptStatus =
  | "assigned" | "viewed" | "started" | "in_progress" | "submitted" | "graded" | "overdue_expired";

export interface ScheduleSlot { weekday: number; start_time: string; end_time: string } // weekday 0=Sunday..6=Saturday, "HH:MM"
export interface SessionSeed { date: string; start_time: string; end_time: string } // date "YYYY-MM-DD"

/** Attendance rate per DECISIONS #20: (present+late)/(present+late+absent). Excused & not_recorded excluded. Returns null when no eligible records. */
export function attendanceRate(statuses: AttendanceStatus[]): number | null {
  let num = 0, den = 0;
  for (const s of statuses) {
    if (s === "present" || s === "late") { num++; den++; }
    else if (s === "absent") { den++; }
  }
  return den === 0 ? null : Math.round((num / den) * 1000) / 10;
}

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Two slots conflict when same weekday and times overlap. */
export function slotsConflict(a: ScheduleSlot, b: ScheduleSlot): boolean {
  if (a.weekday !== b.weekday) return false;
  return timeToMinutes(a.start_time) < timeToMinutes(b.end_time) && timeToMinutes(b.start_time) < timeToMinutes(a.end_time);
}

export function findScheduleConflicts(
  candidate: ScheduleSlot[],
  existing: { groupName: string; slot: ScheduleSlot }[]
): { groupName: string; slot: ScheduleSlot }[] {
  const out: { groupName: string; slot: ScheduleSlot }[] = [];
  for (const c of candidate) for (const e of existing) if (slotsConflict(c, e.slot)) out.push(e);
  return out;
}

/** Generate session dates from a recurring schedule. startDate..endDate inclusive (YYYY-MM-DD), capped. */
export function generateSessionDates(slots: ScheduleSlot[], startDate: string, endDate: string, cap = 200): SessionSeed[] {
  const out: SessionSeed[] = [];
  const start = new Date(startDate + "T00:00:00Z");
  const end = new Date(endDate + "T00:00:00Z");
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return out;
  for (let d = new Date(start); d <= end && out.length < cap; d.setUTCDate(d.getUTCDate() + 1)) {
    const wd = d.getUTCDay();
    const iso = d.toISOString().slice(0, 10);
    for (const s of slots) if (s.weekday === wd) out.push({ date: iso, start_time: s.start_time, end_time: s.end_time });
  }
  return out.sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time));
}

/** Default generation window per DECISIONS #22: start date + 8 weeks (or group end date if sooner). */
export function defaultGenerationEnd(startDate: string, groupEndDate?: string | null): string {
  const s = new Date(startDate + "T00:00:00Z");
  s.setUTCDate(s.getUTCDate() + 7 * 8 - 1);
  const eightWeeks = s.toISOString().slice(0, 10);
  return groupEndDate && groupEndDate < eightWeeks ? groupEndDate : eightWeeks;
}

export interface SnapshotOption { id: string; text: string; is_correct: boolean }
export interface SnapshotQuestion { id: string; text: string; explanation: string; points: number; options: SnapshotOption[] }
export interface GradeResult { score: number; maxScore: number; passed: boolean; perQuestion: { questionId: string; correct: boolean; chosenOptionId: string | null; correctOptionId: string }[] }

/** Server-side grading from the assignment snapshot. answers: questionId -> optionId. */
export function gradeAttempt(questions: SnapshotQuestion[], answers: Record<string, string>, passScore: number): GradeResult {
  let score = 0, maxScore = 0;
  const perQuestion = questions.map((q) => {
    maxScore += q.points;
    const correctOpt = q.options.find((o) => o.is_correct);
    const chosen = answers[q.id] ?? null;
    const correct = !!correctOpt && chosen === correctOpt.id;
    if (correct) score += q.points;
    return { questionId: q.id, correct, chosenOptionId: chosen, correctOptionId: correctOpt ? correctOpt.id : "" };
  });
  return { score, maxScore, passed: maxScore > 0 && (score / maxScore) * 100 >= passScore, perQuestion };
}

/** Attempt expiry per DECISIONS #21: full duration runs from start, even past the assignment deadline. */
export function attemptExpiresAt(startedAtIso: string, durationMinutes: number): string {
  return new Date(new Date(startedAtIso).getTime() + durationMinutes * 60000).toISOString();
}
export function canStartAttempt(nowIso: string, deadlineIso: string): boolean {
  return new Date(nowIso).getTime() <= new Date(deadlineIso).getTime();
}

/** Extract a YouTube video id from watch/youtu.be/shorts/embed URLs or a bare id. Returns null when invalid. */
export function parseYouTubeId(input: string): string | null {
  if (!input) return null;
  const s = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  let url: URL;
  try { url = new URL(s); } catch { return null; }
  const host = url.hostname.replace(/^www\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else if (url.pathname.startsWith("/shorts/") || url.pathname.startsWith("/embed/") || url.pathname.startsWith("/live/")) id = url.pathname.split("/")[2];
  } else if (host === "youtube-nocookie.com" && url.pathname.startsWith("/embed/")) id = url.pathname.split("/")[2];
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

/** Reminder date per DECISIONS #23: the day before the session (local date in Africa/Cairo). The API converts the workspace reminder_time on that date to a UTC run_at using Intl with timeZone "Africa/Cairo" (handles Egypt DST). */
export function reminderDateFor(sessionDate: string): string {
  const d = new Date(sessionDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** North Star helper: distinct groups with at least one conducted session whose attendance was submitted in the given week (dates list of {groupId, date, status, attendanceSubmitted}). */
export function weeklyActiveGroupsWithAttendance(
  sessions: { group_id: string; date: string; status: SessionStatus; attendance_submitted: boolean }[],
  weekStart: string, weekEnd: string
): number {
  const set = new Set<string>();
  for (const s of sessions) if (s.status === "conducted" && s.attendance_submitted && s.date >= weekStart && s.date <= weekEnd) set.add(s.group_id);
  return set.size;
}
