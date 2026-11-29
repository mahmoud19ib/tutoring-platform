// Notification engine: the in-app inbox (notifications table) is the OFFICIAL record.
// Push is only a channel, behind the PushProvider interface (stub implementation for MVP).
import type { Db } from "./db.ts";
import { all, run } from "./db.ts";
import { newId } from "./auth.ts";

export interface PushProvider { send(userId: string, title: string, body: string): Promise<void> }
export const consolePushProvider: PushProvider = {
  async send(userId, title) { if (process.env.PUSH_DEBUG) console.log(`[push-stub] -> ${userId}: ${title}`); },
};
let pushProvider: PushProvider = consolePushProvider;
export function setPushProvider(p: PushProvider): void { pushProvider = p; }

export function notify(db: Db, opts: { userId: string; workspaceId?: string | null; type: string; title: string; body?: string; link?: string; dedupeKey?: string }): void {
  try {
    run(db, "INSERT INTO notifications (id,user_id,workspace_id,type,title,body,link,dedupe_key,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
      newId(), opts.userId, opts.workspaceId ?? null, opts.type, opts.title, opts.body ?? "", opts.link ?? "", opts.dedupeKey ?? null, new Date().toISOString());
    void pushProvider.send(opts.userId, opts.title, opts.body ?? "");
  } catch { /* duplicate dedupe_key -> already notified, stay silent */ }
}

export function audit(db: Db, opts: { workspaceId?: string | null; actorUserId?: string | null; action: string; entityType?: string; entityId?: string; meta?: unknown }): void {
  run(db, "INSERT INTO audit_logs (id,workspace_id,actor_user_id,action,entity_type,entity_id,meta_json,created_at) VALUES (?,?,?,?,?,?,?,?)",
    newId(), opts.workspaceId ?? null, opts.actorUserId ?? null, opts.action, opts.entityType ?? null, opts.entityId ?? null,
    JSON.stringify(opts.meta ?? {}), new Date().toISOString());
}

/** Convert a local Africa/Cairo wall time ("YYYY-MM-DD" + "HH:MM") to a UTC ISO instant. */
export function cairoWallToUtcIso(date: string, time: string): string {
  // Probe the offset Cairo has on that date using Intl.
  const guess = new Date(`${date}T${time}:00Z`).getTime();
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(guess));
  const p: Record<string, string> = {};
  for (const x of parts) p[x.type] = x.value;
  const cairoAsUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour === 24 ? 0 : +p.hour, +p.minute, +p.second);
  const offset = cairoAsUtc - guess;
  return new Date(guess - offset).toISOString();
}

/** Outbox worker: creates deduped inbox notifications for due lesson reminders. Idempotent.
 *  Recipients are resolved AT PROCESSING TIME from current enrollments (QA defect D2:
 *  students who join after sessions were generated must still be reminded). */
export function processOutbox(db: Db, nowIso = new Date().toISOString()): number {
  const due = all(db, "SELECT * FROM notification_outbox WHERE status='pending' AND run_at<=?", nowIso);
  let processed = 0;
  for (const job of due) {
    const payload = JSON.parse(String(job.payload_json)) as { session_id: string; group_id?: string; group_name: string; date: string; recipients?: string[] };
    let recipients: string[] = [];
    const session = all(db, "SELECT group_id FROM lesson_sessions WHERE id=?", payload.session_id)[0];
    const groupId = payload.group_id || (session ? String(session.group_id) : null);
    if (groupId) {
      const students = all(db, "SELECT student_user_id FROM enrollments WHERE group_id=? AND status='active'", groupId).map((r) => String(r.student_user_id));
      recipients = [...students];
      for (const s of students) {
        for (const g of all(db, "SELECT guardian_user_id FROM student_guardians WHERE student_user_id=?", s)) recipients.push(String(g.guardian_user_id));
      }
      const ws = all(db, "SELECT owner_user_id FROM workspaces WHERE id=?", String(job.workspace_id))[0];
      if (ws) recipients.push(String(ws.owner_user_id));
    } else if (payload.recipients) recipients = payload.recipients; // legacy payloads
    for (const userId of [...new Set(recipients)]) {
      notify(db, { userId, workspaceId: String(job.workspace_id), type: "lesson_reminder", title: "تذكير بحصة غدًا", body: `${payload.group_name} — ${payload.date}`, dedupeKey: `reminder:${payload.session_id}:${userId}` });
    }
    run(db, "UPDATE notification_outbox SET status='done', processed_at=? WHERE id=?", nowIso, String(job.id));
    processed++;
  }
  return processed;
}
