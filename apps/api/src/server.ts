// Tutoring Platform API — modular monolith (single file sections per module for the MVP cut;
// modules: auth, workspaces, groups, scheduling, attendance, assessments, videos, notifications, reports, audit).
// Zero runtime dependencies: node:http + node:sqlite + node:crypto. TypeScript via Node type-stripping.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { openDb, all, get, run, type Db } from "./db.ts";
import { hashPassword, verifyPassword, signSession, verifySession, newToken, hashToken, newId, newLinkCode, passwordPolicyError } from "./auth.ts";
import { notify, audit, processOutbox, cairoWallToUtcIso } from "./notify.ts";
import {
  attendanceRate, generateSessionDates, defaultGenerationEnd, findScheduleConflicts,
  gradeAttempt, attemptExpiresAt, canStartAttempt, parseYouTubeId, reminderDateFor,
  type ScheduleSlot, type SnapshotQuestion,
} from "../../../packages/shared/src/index.ts";

export interface App { db: Db; url: string; close: () => void }

const now = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);

class HttpError extends Error { status: number; code: string; constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; } }
function err(status: number, code: string, msg: string): never { throw new HttpError(status, code, msg); }

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  if (chunks.length === 0) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>; }
  catch { return err(400, "BAD_JSON", "Invalid JSON body"); }
}
function send(res: ServerResponse, status: number, data: unknown): void {
  const payload = JSON.stringify(data);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": process.env.WEB_ORIGIN || "http://localhost:5173", "access-control-allow-credentials": "true", "access-control-allow-headers": "content-type, authorization", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS" });
  res.end(payload);
}

// simple in-memory login rate limit (per identifier+ip, 10 / 5 min)
const loginHits = new Map<string, number[]>();
function rateLimited(key: string): boolean {
  const t = Date.now(); const arr = (loginHits.get(key) || []).filter((x) => t - x < 300000);
  arr.push(t); loginHits.set(key, arr); return arr.length > 10;
}

export function createApp(dbPath: string): { db: Db; handler: (req: IncomingMessage, res: ServerResponse) => void } {
  const db = openDb(dbPath);

  function currentUser(req: IncomingMessage): Record<string, unknown> {
    const authz = req.headers.authorization || "";
    const cookie = (req.headers.cookie || "").split(";").map((s) => s.trim()).find((s) => s.startsWith("session="));
    const token = authz.startsWith("Bearer ") ? authz.slice(7) : cookie ? decodeURIComponent(cookie.slice(8)) : "";
    const verified = token ? verifySession(token) : null;
    if (!verified) err(401, "UNAUTHENTICATED", "Login required");
    const user = get(db, "SELECT id,email,username,name,birth_year,stage,link_code,token_version FROM users WHERE id=?", verified!.sub);
    if (!user) err(401, "UNAUTHENTICATED", "Login required");
    // Session revocation (security gate C2): tokens carry a version; logout and
    // password reset bump users.token_version, invalidating all earlier tokens.
    if ((verified!.tv ?? 0) !== Number(user!.token_version ?? 0)) err(401, "UNAUTHENTICATED", "Session revoked — login again");
    return user!;
  }
  function myWorkspaceIds(userId: string, role?: string): string[] {
    const rows = role
      ? all(db, "SELECT workspace_id FROM workspace_members WHERE user_id=? AND role=?", userId, role)
      : all(db, "SELECT DISTINCT workspace_id FROM workspace_members WHERE user_id=?", userId);
    return rows.map((r) => String(r.workspace_id));
  }
  function requireTeacher(req: IncomingMessage, workspaceId: string): Record<string, unknown> {
    const user = currentUser(req);
    const m = get(db, "SELECT * FROM workspace_members WHERE workspace_id=? AND user_id=? AND role='teacher'", workspaceId, String(user.id));
    if (!m) err(404, "NOT_FOUND", "Workspace not found"); // 404 (not 403) cross-tenant, per security review
    return user;
  }
  function groupInWorkspace(groupId: string, workspaceId: string): Record<string, unknown> {
    const g = get(db, "SELECT * FROM groups_ WHERE id=? AND workspace_id=?", groupId, workspaceId);
    if (!g) err(404, "NOT_FOUND", "Group not found");
    return g!;
  }
  function studentsOfGroup(groupId: string): string[] {
    return all(db, "SELECT student_user_id FROM enrollments WHERE group_id=? AND status IN ('active','pending_approval')", groupId).map((r) => String(r.student_user_id));
  }
  function guardiansOf(studentUserId: string): string[] {
    return all(db, "SELECT guardian_user_id FROM student_guardians WHERE student_user_id=?", studentUserId).map((r) => String(r.guardian_user_id));
  }
  function scheduleSessionReminders(workspaceId: string, session: Record<string, unknown>, groupName: string): void {
    const ws = get(db, "SELECT reminder_time FROM workspaces WHERE id=?", workspaceId);
    const runAt = cairoWallToUtcIso(reminderDateFor(String(session.date)), String(ws?.reminder_time || "13:00"));
    // Recipients are NOT frozen here — the outbox worker resolves them from current
    // enrollments at processing time (QA defect D2: late joiners must be reminded too).
    try {
      run(db, "INSERT INTO notification_outbox (id,workspace_id,type,payload_json,run_at,dedupe_key,created_at) VALUES (?,?,?,?,?,?,?)",
        newId(), workspaceId, "lesson_reminder", JSON.stringify({ session_id: session.id, group_id: session.group_id, group_name: groupName, date: session.date }), runAt, `outbox:reminder:${session.id}`, now());
    } catch { /* deduped */ }
  }
  function generateSessionsForGroup(workspaceId: string, group: Record<string, unknown>): number {
    const slots = all(db, "SELECT weekday,start_time,end_time FROM group_schedules WHERE group_id=?", String(group.id)) as unknown as (ScheduleSlot & Record<string, unknown>)[];
    if (!slots.length || !group.start_date) return 0;
    const end = defaultGenerationEnd(String(group.start_date), (group.end_date as string) || null);
    let created = 0;
    for (const s of generateSessionDates(slots, String(group.start_date), end)) {
      const exists = get(db, "SELECT id FROM lesson_sessions WHERE group_id=? AND date=? AND start_time=?", String(group.id), s.date, s.start_time);
      if (exists) continue;
      const id = newId();
      run(db, "INSERT INTO lesson_sessions (id,workspace_id,group_id,date,start_time,end_time,status,origin,created_at) VALUES (?,?,?,?,?,?,'scheduled','generated',?)",
        id, workspaceId, String(group.id), s.date, s.start_time, s.end_time, now());
      scheduleSessionReminders(workspaceId, { id, date: s.date, group_id: group.id }, String(group.name));
      created++;
    }
    return created;
  }
  function publicUser(u: Record<string, unknown>): Record<string, unknown> {
    return { id: u.id, email: u.email, username: u.username, name: u.name, stage: u.stage, link_code: u.link_code };
  }
  function myRoles(userId: string): Record<string, unknown> {
    const memberships = all(db, "SELECT workspace_id, role FROM workspace_members WHERE user_id=?", userId);
    const enrollments = all(db, "SELECT e.workspace_id, e.group_id, g.name AS group_name FROM enrollments e JOIN groups_ g ON g.id=e.group_id WHERE e.student_user_id=? AND e.status='active'", userId);
    const children = all(db, "SELECT sg.student_user_id, u.name AS student_name, u.username AS student_username FROM student_guardians sg JOIN users u ON u.id=sg.student_user_id WHERE sg.guardian_user_id=?", userId);
    return { memberships, enrollments, children };
  }

  async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const url = new URL(req.url || "/", "http://localhost");
      const path = url.pathname.replace(/\/$/, "") || "/";
      const method = req.method || "GET";
      if (method === "OPTIONS") { send(res, 204, {}); return; }
      const seg = path.split("/").filter(Boolean);
      const data = method === "GET" || method === "DELETE" ? {} : await body(req);

      // ---------- health ----------
      if (path === "/api/health") { send(res, 200, { ok: true, time: now() }); return; }

      // ---------- AUTH module ----------
      if (path === "/api/auth/register-teacher" && method === "POST") {
        const email = String(data.email || "").toLowerCase().trim(), password = String(data.password || ""), name = String(data.name || "").trim();
        if (!email.includes("@") || passwordPolicyError(password) || !name) err(400, "VALIDATION", passwordPolicyError(password) || "email, name and a valid password are required");
        if (get(db, "SELECT id FROM users WHERE email=?", email)) err(409, "EMAIL_TAKEN", "Email already registered");
        const uid = newId(), wid = newId();
        run(db, "INSERT INTO users (id,email,password_hash,name,link_code,created_at) VALUES (?,?,?,?,?,?)", uid, email, hashPassword(password), name, newLinkCode(), now());
        run(db, "INSERT INTO workspaces (id,owner_user_id,name,created_at) VALUES (?,?,?,?)", wid, uid, String(data.workspace_name || `مساحة ${name}`), now());
        run(db, "INSERT INTO workspace_members (id,workspace_id,user_id,role) VALUES (?,?,?,'teacher')", newId(), wid, uid);
        audit(db, { workspaceId: wid, actorUserId: uid, action: "teacher.registered", entityType: "workspace", entityId: wid });
        const token = signSession(uid);
        res.setHeader("set-cookie", `session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800`);
        send(res, 201, { token, user: publicUser(get(db, "SELECT * FROM users WHERE id=?", uid)!), workspace_id: wid, roles: myRoles(uid) });
        return;
      }
      if (path === "/api/auth/register-parent" && method === "POST") {
        const email = String(data.email || "").toLowerCase().trim(), password = String(data.password || ""), name = String(data.name || "").trim();
        if (!email.includes("@") || passwordPolicyError(password) || !name) err(400, "VALIDATION", passwordPolicyError(password) || "email, name and a valid password are required");
        if (get(db, "SELECT id FROM users WHERE email=?", email)) err(409, "EMAIL_TAKEN", "Email already registered");
        const uid = newId();
        run(db, "INSERT INTO users (id,email,password_hash,name,link_code,created_at) VALUES (?,?,?,?,?,?)", uid, email, hashPassword(password), name, newLinkCode(), now());
        const token = signSession(uid);
        res.setHeader("set-cookie", `session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800`);
        send(res, 201, { token, user: publicUser(get(db, "SELECT * FROM users WHERE id=?", uid)!), roles: myRoles(uid) });
        return;
      }
      if (path === "/api/auth/login" && method === "POST") {
        const identifier = String(data.identifier || "").trim(), password = String(data.password || "");
        const key = `${identifier}|${req.socket.remoteAddress}`;
        if (rateLimited(key)) err(429, "RATE_LIMITED", "Too many login attempts, try again later");
        const user = get(db, "SELECT * FROM users WHERE email=? OR username=?", identifier.toLowerCase(), identifier) ||
                     get(db, "SELECT * FROM users WHERE email=? OR username=?", identifier, identifier);
        if (!user || !verifyPassword(password, String(user.password_hash))) err(401, "BAD_CREDENTIALS", "Invalid credentials");
        const token = signSession(String(user.id), Number(user.token_version || 0));
        res.setHeader("set-cookie", `session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800`);
        send(res, 200, { token, user: publicUser(user), roles: myRoles(String(user.id)) });
        return;
      }
      if (path === "/api/auth/me" && method === "GET") {
        const user = currentUser(req);
        send(res, 200, { user: publicUser(user), roles: myRoles(String(user.id)) });
        return;
      }
      if (path === "/api/auth/logout" && method === "POST") {
        const user = currentUser(req);
        run(db, "UPDATE users SET token_version=token_version+1 WHERE id=?", String(user.id)); // revokes ALL existing sessions (C2)
        res.setHeader("set-cookie", "session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0");
        send(res, 200, { ok: true });
        return;
      }
      if (path === "/api/auth/forgot" && method === "POST") {
        const email = String(data.email || "").toLowerCase().trim();
        if (rateLimited(`forgot:${email}|${req.socket.remoteAddress}`)) err(429, "RATE_LIMITED", "Too many requests, try again later");
        const user = get(db, "SELECT * FROM users WHERE email=?", email);
        // Always answer the same way (no account enumeration). In local/dev the token is returned for testing.
        let dev_reset_token: string | null = null;
        if (user) {
          run(db, "UPDATE password_resets SET used_at=? WHERE user_id=? AND used_at IS NULL", now(), String(user.id)); // a new link invalidates older ones (C2)
          const plain = newToken(32);
          run(db, "INSERT INTO password_resets (id,user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?,?)",
            newId(), String(user.id), hashToken(plain), new Date(Date.now() + 3600000).toISOString(), now());
          if (process.env.NODE_ENV !== "production") dev_reset_token = plain;
        }
        send(res, 200, { ok: true, dev_reset_token });
        return;
      }
      if (path === "/api/auth/reset" && method === "POST") {
        const row = get(db, "SELECT * FROM password_resets WHERE token_hash=? AND used_at IS NULL", hashToken(String(data.token || "")));
        if (!row || String(row.expires_at) < now()) err(400, "TOKEN_INVALID", "Reset link invalid or expired");
        const password = String(data.password || "");
        const policyErr = passwordPolicyError(password);
        if (policyErr) err(400, "VALIDATION", policyErr);
        run(db, "UPDATE users SET password_hash=?, token_version=token_version+1 WHERE id=?", hashPassword(password), String(row.user_id)); // reset revokes all sessions (C2)
        run(db, "UPDATE password_resets SET used_at=? WHERE id=?", now(), String(row.id));
        send(res, 200, { ok: true });
        return;
      }

      // ---------- INVITATIONS (public info + activation) ----------
      if (seg[0] === "api" && seg[1] === "invites" && seg[2] && method === "GET") {
        const inv = get(db, "SELECT i.*, w.name AS workspace_name, g.name AS group_name FROM invitations i JOIN workspaces w ON w.id=i.workspace_id LEFT JOIN groups_ g ON g.id=i.group_id WHERE i.token_hash=?", hashToken(seg[2]));
        if (!inv || inv.revoked || String(inv.expires_at) < now() || Number(inv.uses) >= Number(inv.max_uses)) err(404, "INVITE_INVALID", "Invitation invalid, expired or revoked");
        send(res, 200, { kind: inv.kind, workspace_name: inv.workspace_name, group_name: inv.group_name, expires_at: inv.expires_at });
        return;
      }
      if (seg[0] === "api" && seg[1] === "invites" && seg[2] && method === "POST") {
        if (rateLimited(`invite:${req.socket.remoteAddress}`)) err(429, "RATE_LIMITED", "Too many attempts, try again later");
        const inv = get(db, "SELECT * FROM invitations WHERE token_hash=?", hashToken(seg[2]));
        if (!inv || inv.revoked || String(inv.expires_at) < now() || Number(inv.uses) >= Number(inv.max_uses)) err(404, "INVITE_INVALID", "Invitation invalid, expired or revoked");
        const password = String(data.password || "");
        const policyErr = passwordPolicyError(password);
        if (policyErr) err(400, "VALIDATION", policyErr);
        if (inv.kind === "guardian") {
          const email = String(data.email || "").toLowerCase().trim(), name = String(data.name || "").trim();
          let guardian = get(db, "SELECT * FROM users WHERE email=?", email);
          if (!guardian) {
            const gid = newId();
            run(db, "INSERT INTO users (id,email,password_hash,name,link_code,created_at) VALUES (?,?,?,?,?,?)", gid, email, hashPassword(password), name || "ولي أمر", newLinkCode(), now());
            guardian = get(db, "SELECT * FROM users WHERE id=?", gid)!;
          } else if (!verifyPassword(password, String(guardian.password_hash))) err(401, "BAD_CREDENTIALS", "This email already has an account — use its password");
          run(db, "INSERT OR IGNORE INTO student_guardians (student_user_id,guardian_user_id,relation) VALUES (?,?,?)", String(inv.student_user_id), String(guardian.id), "guardian");
          run(db, "UPDATE guardian_consents SET status='granted', guardian_user_id=?, granted_at=? WHERE student_user_id=? AND status='pending'", String(guardian.id), now(), String(inv.student_user_id));
          run(db, "UPDATE enrollments SET consent_status='granted' WHERE student_user_id=? AND consent_status='pending'", String(inv.student_user_id));
          run(db, "UPDATE invitations SET uses=uses+1 WHERE id=?", String(inv.id));
          const token = signSession(String(guardian.id), Number(guardian.token_version || 0));
          send(res, 201, { token, user: publicUser(guardian), roles: myRoles(String(guardian.id)) });
          return;
        }
        // student activation
        const username = String(data.username || "").trim(), name = String(data.name || "").trim();
        if (!username || !name) err(400, "VALIDATION", "name and username are required");
        if (get(db, "SELECT id FROM users WHERE username=?", username)) err(409, "USERNAME_TAKEN", "Username already taken");
        const birthYear = data.birth_year ? Number(data.birth_year) : null;
        const age = birthYear ? new Date().getFullYear() - birthYear : null;
        // Validate EVERYTHING before any insert (QA defect D1 / security condition C4):
        // a refused activation must create nothing and must not burn the username.
        const ws = get(db, "SELECT manual_approval FROM workspaces WHERE id=?", String(inv.workspace_id));
        const needsGuardian = age !== null && age < 15;
        const guardianEmail = String(data.guardian_email || "").toLowerCase().trim();
        if (needsGuardian && !guardianEmail) err(400, "GUARDIAN_REQUIRED", "Students under 15 need a guardian email for consent");
        const uid = newId();
        run(db, "INSERT INTO users (id,username,password_hash,name,birth_year,stage,link_code,created_at) VALUES (?,?,?,?,?,?,?,?)",
          uid, username, hashPassword(password), name, birthYear, String(data.stage || ""), newLinkCode(), now());
        run(db, "INSERT INTO workspace_members (id,workspace_id,user_id,role) VALUES (?,?,?,'student')", newId(), String(inv.workspace_id), uid);
        if (inv.group_id) {
          run(db, "INSERT INTO enrollments (id,workspace_id,group_id,student_user_id,home_group_id,status,consent_status,started_at) VALUES (?,?,?,?,?,?,?,?)",
            newId(), String(inv.workspace_id), String(inv.group_id), uid, String(inv.group_id), ws?.manual_approval ? "pending_approval" : "active", needsGuardian ? "pending" : "not_required", now());
        }
        if (needsGuardian) {
          run(db, "INSERT INTO guardian_consents (id,student_user_id,guardian_email,status,created_at) VALUES (?,?,?,'pending',?)", newId(), uid, guardianEmail, now());
          const gToken = newToken(32);
          run(db, "INSERT INTO invitations (id,workspace_id,kind,student_user_id,token_hash,expires_at,max_uses,created_at) VALUES (?,?, 'guardian', ?, ?, ?, 1, ?)",
            newId(), String(inv.workspace_id), uid, hashToken(gToken), new Date(Date.now() + 14 * 86400000).toISOString(), now());
          audit(db, { workspaceId: String(inv.workspace_id), actorUserId: uid, action: "guardian.consent_pending", entityType: "user", entityId: uid, meta: { guardian_email: guardianEmail, dev_guardian_token: process.env.NODE_ENV !== "production" ? gToken : undefined } });
        }
        run(db, "UPDATE invitations SET uses=uses+1 WHERE id=?", String(inv.id));
        audit(db, { workspaceId: String(inv.workspace_id), actorUserId: uid, action: "student.activated_via_invite", entityType: "user", entityId: uid });
        const token = signSession(uid);
        send(res, 201, { token, user: publicUser(get(db, "SELECT * FROM users WHERE id=?", uid)!), roles: myRoles(uid), consent_pending: needsGuardian });
        return;
      }

      // ---------- everything below needs auth ----------
      if (seg[0] !== "api") err(404, "NOT_FOUND", "Not found");

      // NOTIFICATIONS inbox (all roles)
      if (path === "/api/notifications" && method === "GET") {
        const user = currentUser(req);
        processOutbox(db);
        send(res, 200, { notifications: all(db, "SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100", String(user.id)) });
        return;
      }
      if (seg[1] === "notifications" && seg[2] && method === "POST" && seg[3] === "read") {
        const user = currentUser(req);
        run(db, "UPDATE notifications SET read_at=? WHERE id=? AND user_id=?", now(), seg[2], String(user.id));
        send(res, 200, { ok: true });
        return;
      }
      if (path === "/api/jobs/run" && method === "POST") { currentUser(req); send(res, 200, { processed: processOutbox(db) }); return; }

      // ---------- TEACHER workspace routes: /api/ws/:wid/... ----------
      if (seg[1] === "ws" && seg[2]) {
        const wid = seg[2];
        const teacher = requireTeacher(req, wid);
        const rest = seg.slice(3).join("/");

        if (rest === "" && method === "GET") {
          const ws = get(db, "SELECT * FROM workspaces WHERE id=?", wid);
          send(res, 200, { workspace: ws });
          return;
        }
        if (rest === "settings" && method === "PUT") {
          run(db, "UPDATE workspaces SET reminder_time=?, manual_approval=? WHERE id=?", String(data.reminder_time || "13:00"), data.manual_approval ? 1 : 0, wid);
          send(res, 200, { ok: true });
          return;
        }
        // GROUPS
        if (rest === "groups" && method === "GET") {
          const groups = all(db, "SELECT g.*, (SELECT COUNT(*) FROM enrollments e WHERE e.group_id=g.id AND e.status='active') AS student_count FROM groups_ g WHERE g.workspace_id=? AND g.archived=0 ORDER BY g.created_at", wid);
          for (const g of groups) g.schedules = all(db, "SELECT weekday,start_time,end_time FROM group_schedules WHERE group_id=?", String(g.id));
          send(res, 200, { groups });
          return;
        }
        if (rest === "groups" && method === "POST") {
          const name = String(data.name || "").trim();
          const slots = (data.schedules as ScheduleSlot[]) || [];
          if (!name || !Array.isArray(slots) || slots.length === 0) err(400, "VALIDATION", "name and at least one weekly schedule slot are required");
          const existing = all(db, "SELECT g.name AS groupName, s.weekday, s.start_time, s.end_time FROM groups_ g JOIN group_schedules s ON s.group_id=g.id WHERE g.workspace_id=? AND g.archived=0", wid)
            .map((r) => ({ groupName: String(r.groupName), slot: { weekday: Number(r.weekday), start_time: String(r.start_time), end_time: String(r.end_time) } }));
          const conflicts = findScheduleConflicts(slots, existing);
          if (conflicts.length) err(409, "SCHEDULE_CONFLICT", `Schedule conflicts with group «${conflicts[0].groupName}»`);
          const gid = newId();
          run(db, "INSERT INTO groups_ (id,workspace_id,name,subject,stage,capacity,start_date,end_date,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
            gid, wid, name, String(data.subject || ""), String(data.stage || ""), data.capacity ? Number(data.capacity) : null, String(data.start_date || today()), (data.end_date as string) || null, now());
          for (const s of slots) run(db, "INSERT INTO group_schedules (id,group_id,weekday,start_time,end_time) VALUES (?,?,?,?,?)", newId(), gid, Number(s.weekday), String(s.start_time), String(s.end_time));
          const group = get(db, "SELECT * FROM groups_ WHERE id=?", gid)!;
          const sessions_created = generateSessionsForGroup(wid, group);
          audit(db, { workspaceId: wid, actorUserId: String(teacher.id), action: "group.created", entityType: "group", entityId: gid, meta: { sessions_created } });
          send(res, 201, { group, sessions_created });
          return;
        }
        const groupMatch = rest.match(/^groups\/([^/]+)$/);
        if (groupMatch && method === "GET") {
          const g = groupInWorkspace(groupMatch[1], wid);
          g.schedules = all(db, "SELECT weekday,start_time,end_time FROM group_schedules WHERE group_id=?", String(g.id));
          g.students = all(db, "SELECT e.id AS enrollment_id, e.status, e.consent_status, u.id, u.name, u.username, u.stage, u.link_code FROM enrollments e JOIN users u ON u.id=e.student_user_id WHERE e.group_id=? ORDER BY u.name", String(g.id));
          g.sessions = all(db, "SELECT * FROM lesson_sessions WHERE group_id=? ORDER BY date, start_time", String(g.id));
          send(res, 200, { group: g });
          return;
        }
        const genMatch = rest.match(/^groups\/([^/]+)\/generate-sessions$/);
        if (genMatch && method === "POST") {
          const g = groupInWorkspace(genMatch[1], wid);
          send(res, 200, { sessions_created: generateSessionsForGroup(wid, g) });
          return;
        }
        const approveMatch = rest.match(/^groups\/([^/]+)\/students\/([^/]+)\/approve$/);
        if (approveMatch && method === "POST") {
          groupInWorkspace(approveMatch[1], wid);
          run(db, "UPDATE enrollments SET status='active' WHERE group_id=? AND student_user_id=?", approveMatch[1], approveMatch[2]);
          notify(db, { userId: approveMatch[2], workspaceId: wid, type: "join_approved", title: "تمت الموافقة على انضمامك للمجموعة" });
          audit(db, { workspaceId: wid, actorUserId: String(teacher.id), action: "enrollment.approved", entityType: "user", entityId: approveMatch[2] });
          send(res, 200, { ok: true });
          return;
        }
        const directStudent = rest.match(/^groups\/([^/]+)\/students$/);
        if (directStudent && method === "POST") {
          const g = groupInWorkspace(directStudent[1], wid);
          const username = String(data.username || "").trim(), name = String(data.name || "").trim(), password = String(data.password || "");
          if (!username || !name || password.length < 8) err(400, "VALIDATION", "name, username and a temporary password (8+) are required");
          if (get(db, "SELECT id FROM users WHERE username=?", username)) err(409, "USERNAME_TAKEN", "Username already taken");
          const uid = newId();
          run(db, "INSERT INTO users (id,username,password_hash,name,birth_year,stage,link_code,created_at) VALUES (?,?,?,?,?,?,?,?)", uid, username, hashPassword(password), name, data.birth_year ? Number(data.birth_year) : null, String(data.stage || g.stage || ""), newLinkCode(), now());
          run(db, "INSERT INTO workspace_members (id,workspace_id,user_id,role) VALUES (?,?,?,'student')", newId(), wid, uid);
          run(db, "INSERT INTO enrollments (id,workspace_id,group_id,student_user_id,home_group_id,status,started_at) VALUES (?,?,?,?,?,'active',?)", newId(), wid, String(g.id), uid, String(g.id), now());
          audit(db, { workspaceId: wid, actorUserId: String(teacher.id), action: "student.created_directly", entityType: "user", entityId: uid });
          send(res, 201, { student: publicUser(get(db, "SELECT * FROM users WHERE id=?", uid)!) });
          return;
        }
        const inviteMatch = rest.match(/^groups\/([^/]+)\/invites$/);
        if (inviteMatch && method === "POST") {
          groupInWorkspace(inviteMatch[1], wid);
          const plain = newToken(32);
          const expires = new Date(Date.now() + (Number(data.expires_days) || 7) * 86400000).toISOString();
          const iid = newId();
          run(db, "INSERT INTO invitations (id,workspace_id,group_id,kind,token_hash,expires_at,max_uses,created_by,created_at) VALUES (?,?,?,'student',?,?,?,?,?)",
            iid, wid, inviteMatch[1], hashToken(plain), expires, Number(data.max_uses) || 30, String(teacher.id), now());
          audit(db, { workspaceId: wid, actorUserId: String(teacher.id), action: "invite.created", entityType: "group", entityId: inviteMatch[1] });
          send(res, 201, { invite_id: iid, token: plain, expires_at: expires }); // plain shown ONCE at creation
          return;
        }
        if (rest === "invites" && method === "GET") {
          send(res, 200, { invites: all(db, "SELECT id,group_id,kind,expires_at,max_uses,uses,revoked,created_at FROM invitations WHERE workspace_id=? ORDER BY created_at DESC", wid) });
          return;
        }
        const revokeMatch = rest.match(/^invites\/([^/]+)\/revoke$/);
        if (revokeMatch && method === "POST") {
          run(db, "UPDATE invitations SET revoked=1 WHERE id=? AND workspace_id=?", revokeMatch[1], wid);
          send(res, 200, { ok: true });
          return;
        }
        // SESSIONS
        if (rest === "sessions" && method === "GET") {
          const from = url.searchParams.get("from") || "0000-01-01", to = url.searchParams.get("to") || "9999-12-31";
          send(res, 200, { sessions: all(db, "SELECT s.*, g.name AS group_name FROM lesson_sessions s JOIN groups_ g ON g.id=s.group_id WHERE s.workspace_id=? AND s.date>=? AND s.date<=? ORDER BY s.date, s.start_time", wid, from, to) });
          return;
        }
        const sessionMatch = rest.match(/^sessions\/([^/]+)$/);
        if (sessionMatch && method === "GET") {
          const s = get(db, "SELECT * FROM lesson_sessions WHERE id=? AND workspace_id=?", sessionMatch[1], wid);
          if (!s) err(404, "NOT_FOUND", "Session not found");
          const roster = all(db, `SELECT a.id AS attendance_id, a.status, a.is_visitor, u.id, u.name, u.username FROM users u
            LEFT JOIN attendance a ON a.student_user_id=u.id AND a.session_id=?
            WHERE u.id IN (SELECT student_user_id FROM enrollments WHERE group_id=? AND status='active')
               OR u.id IN (SELECT student_user_id FROM attendance WHERE session_id=?)
            ORDER BY u.name`, String(s!.id), String(s!.group_id), String(s!.id));
          send(res, 200, { session: s, roster: roster.map((r) => ({ ...r, status: r.status || "not_recorded" })) });
          return;
        }
        const sessionAction = rest.match(/^sessions\/([^/]+)\/(cancel|postpone|conduct)$/);
        if (sessionAction && method === "POST") {
          const s = get(db, "SELECT * FROM lesson_sessions WHERE id=? AND workspace_id=?", sessionAction[1], wid);
          if (!s) err(404, "NOT_FOUND", "Session not found");
          if (sessionAction[2] === "cancel") {
            run(db, "UPDATE lesson_sessions SET status='cancelled' WHERE id=?", sessionAction[1]);
            for (const st of studentsOfGroup(String(s.group_id))) notify(db, { userId: st, workspaceId: wid, type: "session_cancelled", title: "أُلغيت حصة", body: String(s.date), dedupeKey: `cancel:${s.id}:${st}` });
            audit(db, { workspaceId: wid, actorUserId: String(teacher.id), action: "session.cancelled", entityType: "session", entityId: sessionAction[1] });
            send(res, 200, { ok: true });
            return;
          }
          if (sessionAction[2] === "conduct") { run(db, "UPDATE lesson_sessions SET status='conducted' WHERE id=?", sessionAction[1]); send(res, 200, { ok: true }); return; }
          // postpone -> old postponed + new session on the requested date
          const newDate = String(data.new_date || "");
          if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) err(400, "VALIDATION", "new_date (YYYY-MM-DD) is required");
          run(db, "UPDATE lesson_sessions SET status='postponed' WHERE id=?", sessionAction[1]);
          const nid = newId();
          run(db, "INSERT INTO lesson_sessions (id,workspace_id,group_id,date,start_time,end_time,status,origin,created_at) VALUES (?,?,?,?,?,?,'scheduled','postponed_from',?)",
            nid, wid, String(s.group_id), newDate, String(s.start_time), String(s.end_time), now());
          const g = groupInWorkspace(String(s.group_id), wid);
          scheduleSessionReminders(wid, { id: nid, date: newDate, group_id: s.group_id }, String(g.name));
          for (const st of studentsOfGroup(String(s.group_id))) notify(db, { userId: st, workspaceId: wid, type: "session_postponed", title: "تأجلت حصة", body: `${s.date} → ${newDate}`, dedupeKey: `postpone:${s.id}:${st}` });
          audit(db, { workspaceId: wid, actorUserId: String(teacher.id), action: "session.postponed", entityType: "session", entityId: sessionAction[1], meta: { new_session: nid, new_date: newDate } });
          send(res, 201, { ok: true, new_session_id: nid });
          return;
        }
        // ATTENDANCE
        const attMatch = rest.match(/^sessions\/([^/]+)\/attendance$/);
        if (attMatch && method === "POST") {
          const s = get(db, "SELECT * FROM lesson_sessions WHERE id=? AND workspace_id=?", attMatch[1], wid);
          if (!s) err(404, "NOT_FOUND", "Session not found");
          if (s.status === "cancelled") err(400, "SESSION_CANCELLED", "Cannot mark attendance for a cancelled session");
          const records = (data.records as { student_user_id: string; status: string; is_visitor?: boolean }[]) || [];
          const valid = ["present", "absent", "late", "excused", "not_recorded"];
          for (const r of records) {
            if (!valid.includes(r.status)) err(400, "VALIDATION", `Invalid attendance status ${r.status}`);
            // Write-path tenant check (security condition C1): the student must be
            // enrolled somewhere in THIS workspace (session group or visitor from another of its groups).
            if (!get(db, "SELECT id FROM enrollments WHERE student_user_id=? AND workspace_id=?", r.student_user_id, wid)) err(400, "STUDENT_NOT_IN_WORKSPACE", "Attendance target is not a student of this workspace");
            const existing = get(db, "SELECT * FROM attendance WHERE session_id=? AND student_user_id=?", attMatch[1], r.student_user_id);
            if (existing) {
              if (String(existing.status) !== r.status) {
                if (!data.reason && s.attendance_submitted) err(400, "REASON_REQUIRED", "Editing submitted attendance requires a reason");
                if (data.reason) run(db, "INSERT INTO attendance_edits (id,attendance_id,session_id,student_user_id,old_status,new_status,reason,edited_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                  newId(), String(existing.id), attMatch[1], r.student_user_id, String(existing.status), r.status, String(data.reason), String(teacher.id), now());
              }
              run(db, "UPDATE attendance SET status=?, is_visitor=?, marked_by=?, updated_at=? WHERE id=?", r.status, r.is_visitor ? 1 : 0, String(teacher.id), now(), String(existing.id));
            } else {
              run(db, "INSERT INTO attendance (id,session_id,student_user_id,status,is_visitor,marked_by,updated_at) VALUES (?,?,?,?,?,?,?)",
                newId(), attMatch[1], r.student_user_id, r.status, r.is_visitor ? 1 : 0, String(teacher.id), now());
            }
            if (r.status === "absent") {
              notify(db, { userId: r.student_user_id, workspaceId: wid, type: "absence", title: "سُجّل غيابك عن حصة", body: String(s.date), dedupeKey: `abs:${s.id}:${r.student_user_id}` });
              for (const g of guardiansOf(r.student_user_id)) notify(db, { userId: g, workspaceId: wid, type: "absence", title: "سُجّل غياب ابنك عن حصة", body: String(s.date), dedupeKey: `abs:${s.id}:${r.student_user_id}` });
            }
          }
          run(db, "UPDATE lesson_sessions SET attendance_submitted=1, status='conducted' WHERE id=?", attMatch[1]);
          audit(db, { workspaceId: wid, actorUserId: String(teacher.id), action: "attendance.submitted", entityType: "session", entityId: attMatch[1], meta: { count: records.length } });
          send(res, 200, { ok: true });
          return;
        }
        // STUDENTS (workspace level)
        if (rest === "students" && method === "GET") {
          send(res, 200, { students: all(db, `SELECT DISTINCT u.id, u.name, u.username, u.stage, u.link_code,
            (SELECT e.consent_status FROM enrollments e WHERE e.student_user_id=u.id AND e.workspace_id=? LIMIT 1) AS consent_status
            FROM enrollments e JOIN users u ON u.id=e.student_user_id WHERE e.workspace_id=? ORDER BY u.name`, wid, wid) });
          return;
        }
        const studentMatch = rest.match(/^students\/([^/]+)$/);
        if (studentMatch && method === "GET") {
          const st = get(db, "SELECT id,name,username,stage,link_code FROM users WHERE id=?", studentMatch[1]);
          const enrolled = get(db, "SELECT id FROM enrollments WHERE student_user_id=? AND workspace_id=?", studentMatch[1], wid);
          if (!st || !enrolled) err(404, "NOT_FOUND", "Student not found");
          const att = all(db, "SELECT a.status FROM attendance a JOIN lesson_sessions s ON s.id=a.session_id WHERE a.student_user_id=? AND s.workspace_id=? AND s.status='conducted'", studentMatch[1], wid).map((r) => String(r.status)) as never[];
          send(res, 200, {
            student: st,
            groups: all(db, "SELECT g.id,g.name,e.status,e.started_at,e.ended_at FROM enrollments e JOIN groups_ g ON g.id=e.group_id WHERE e.student_user_id=? AND e.workspace_id=?", studentMatch[1], wid),
            attendance_rate: attendanceRate(att),
            attendance: all(db, "SELECT s.date, g.name AS group_name, a.status FROM attendance a JOIN lesson_sessions s ON s.id=a.session_id JOIN groups_ g ON g.id=s.group_id WHERE a.student_user_id=? AND s.workspace_id=? ORDER BY s.date DESC LIMIT 50", studentMatch[1], wid),
            results: all(db, "SELECT at.score, at.max_score, at.passed, a.title FROM attempts at JOIN assignments asg ON asg.id=at.assignment_id JOIN assessments a ON a.id=asg.assessment_id WHERE at.student_user_id=? AND asg.workspace_id=? AND at.status='graded' ORDER BY at.submitted_at DESC", studentMatch[1], wid),
          });
          return;
        }
        // ASSESSMENTS + QUESTION BANK
        if (rest === "question-bank" && method === "POST") {
          const bid = newId();
          run(db, "INSERT INTO question_bank (id,workspace_id,text,explanation,subject,created_at) VALUES (?,?,?,?,?,?)", bid, wid, String(data.text || ""), String(data.explanation || ""), String(data.subject || ""), now());
          for (const [i, o] of ((data.options as { text: string; is_correct?: boolean }[]) || []).entries())
            run(db, "INSERT INTO bank_options (id,bank_item_id,text,is_correct,position) VALUES (?,?,?,?,?)", newId(), bid, String(o.text), o.is_correct ? 1 : 0, i);
          send(res, 201, { bank_item_id: bid });
          return;
        }
        if (rest === "question-bank" && method === "GET") {
          const items = all(db, "SELECT * FROM question_bank WHERE workspace_id=? ORDER BY created_at DESC", wid);
          for (const it of items) it.options = all(db, "SELECT * FROM bank_options WHERE bank_item_id=? ORDER BY position", String(it.id));
          send(res, 200, { items });
          return;
        }
        if (rest === "assessments" && method === "POST") {
          const title = String(data.title || "").trim();
          if (!title || !data.deadline_at || !Number(data.duration_minutes)) err(400, "VALIDATION", "title, deadline_at and duration_minutes are required");
          const aid = newId();
          run(db, "INSERT INTO assessments (id,workspace_id,created_by,title,subject,duration_minutes,deadline_at,pass_score,show_answers,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
            aid, wid, String(teacher.id), title, String(data.subject || ""), Number(data.duration_minutes), String(data.deadline_at), Number(data.pass_score) || 50, data.show_answers === false ? 0 : 1, now());
          for (const [i, q] of ((data.questions as { text: string; explanation?: string; points?: number; bank_item_id?: string; options: { text: string; is_correct?: boolean }[] }[]) || []).entries()) {
            const qid = newId();
            run(db, "INSERT INTO questions (id,assessment_id,bank_item_id,text,explanation,points,position) VALUES (?,?,?,?,?,?,?)", qid, aid, q.bank_item_id || null, String(q.text), String(q.explanation || ""), Number(q.points) || 1, i);
            for (const [j, o] of (q.options || []).entries()) run(db, "INSERT INTO answer_options (id,question_id,text,is_correct,position) VALUES (?,?,?,?,?)", newId(), qid, String(o.text), o.is_correct ? 1 : 0, j);
          }
          audit(db, { workspaceId: wid, actorUserId: String(teacher.id), action: "assessment.created", entityType: "assessment", entityId: aid });
          send(res, 201, { assessment_id: aid });
          return;
        }
        if (rest === "assessments" && method === "GET") {
          send(res, 200, { assessments: all(db, "SELECT a.*, (SELECT COUNT(*) FROM assignments WHERE assessment_id=a.id) AS assignment_count FROM assessments a WHERE a.workspace_id=? ORDER BY a.created_at DESC", wid) });
          return;
        }
        const assignMatch = rest.match(/^assessments\/([^/]+)\/assign$/);
        if (assignMatch && method === "POST") {
          const a = get(db, "SELECT * FROM assessments WHERE id=? AND workspace_id=?", assignMatch[1], wid);
          if (!a) err(404, "NOT_FOUND", "Assessment not found");
          const gid = data.group_id ? String(data.group_id) : null;
          if (gid) groupInWorkspace(gid, wid);
          let targets: string[] = (data.student_user_ids as string[]) || [];
          if (gid) targets = studentsOfGroup(gid).filter((s) => all(db, "SELECT id FROM enrollments WHERE group_id=? AND student_user_id=? AND status='active'", gid, s).length > 0);
          else for (const s of targets) if (!get(db, "SELECT id FROM enrollments WHERE student_user_id=? AND workspace_id=?", s, wid)) err(400, "STUDENT_NOT_IN_WORKSPACE", "Assignment target is not a student of this workspace"); // C1 write-path check
          if (!targets.length) err(400, "VALIDATION", "No target students");
          // SNAPSHOT: questions + options + correct flags frozen into the assignment (DECISIONS: versioning)
          const qs = all(db, "SELECT * FROM questions WHERE assessment_id=? ORDER BY position", assignMatch[1]);
          const snapshot: SnapshotQuestion[] = qs.map((q) => ({
            id: String(q.id), text: String(q.text), explanation: String(q.explanation || ""), points: Number(q.points),
            options: all(db, "SELECT * FROM answer_options WHERE question_id=? ORDER BY position", String(q.id)).map((o) => ({ id: String(o.id), text: String(o.text), is_correct: !!o.is_correct })),
          }));
          const asgId = newId();
          run(db, "INSERT INTO assignments (id,assessment_id,workspace_id,group_id,snapshot_json,assigned_at) VALUES (?,?,?,?,?,?)", asgId, assignMatch[1], wid, gid, JSON.stringify(snapshot), now());
          for (const s of [...new Set(targets)]) {
            run(db, "INSERT INTO assignment_students (assignment_id,student_user_id) VALUES (?,?)", asgId, s);
            run(db, "INSERT OR IGNORE INTO attempts (id,assignment_id,student_user_id,status) VALUES (?,?,?,'assigned')", newId(), asgId, s);
            notify(db, { userId: s, workspaceId: wid, type: "assessment_assigned", title: "تقييم جديد", body: String(a.title), dedupeKey: `asg:${asgId}:${s}` });
            for (const g of guardiansOf(s)) notify(db, { userId: g, workspaceId: wid, type: "assessment_assigned", title: "تقييم جديد لابنك", body: String(a.title), dedupeKey: `asg:${asgId}:${s}` });
          }
          audit(db, { workspaceId: wid, actorUserId: String(teacher.id), action: "assessment.assigned", entityType: "assignment", entityId: asgId, meta: { students: targets.length } });
          send(res, 201, { assignment_id: asgId, students: targets.length });
          return;
        }
        const resultsMatch = rest.match(/^assessments\/([^/]+)\/results$/);
        if (resultsMatch && method === "GET") {
          const a = get(db, "SELECT * FROM assessments WHERE id=? AND workspace_id=?", resultsMatch[1], wid);
          if (!a) err(404, "NOT_FOUND", "Assessment not found");
          const attempts = all(db, `SELECT at.*, u.name AS student_name FROM attempts at
            JOIN assignments asg ON asg.id=at.assignment_id JOIN users u ON u.id=at.student_user_id
            WHERE asg.assessment_id=? ORDER BY at.status, u.name`, resultsMatch[1]);
          // per-question stats from the latest assignment snapshot
          const asg = get(db, "SELECT * FROM assignments WHERE assessment_id=? ORDER BY assigned_at DESC", resultsMatch[1]);
          let per_question: unknown[] = [];
          if (asg) {
            const snapshot = JSON.parse(String(asg.snapshot_json)) as SnapshotQuestion[];
            per_question = snapshot.map((q) => {
              const counts: Record<string, number> = {};
              let answered = 0;
              for (const at of all(db, "SELECT aa.option_id FROM attempt_answers aa JOIN attempts at ON at.id=aa.attempt_id WHERE at.assignment_id=? AND aa.question_id=?", String(asg.id), q.id)) {
                counts[String(at.option_id)] = (counts[String(at.option_id)] || 0) + 1; answered++;
              }
              return { question_id: q.id, text: q.text, answered, option_counts: counts, correct_option_id: q.options.find((o) => o.is_correct)?.id };
            });
          }
          send(res, 200, { assessment: a, attempts, per_question });
          return;
        }
        // VIDEOS
        if (rest === "videos" && method === "POST") {
          const yt = parseYouTubeId(String(data.youtube_url || ""));
          if (!yt) err(400, "VALIDATION", "A valid YouTube link is required");
          const vid = newId();
          run(db, "INSERT INTO videos (id,workspace_id,created_by,title,youtube_id,expires_at,created_at) VALUES (?,?,?,?,?,?,?)",
            vid, wid, String(teacher.id), String(data.title || "فيديو"), yt, (data.expires_at as string) || null, now());
          const groupIds = (data.group_ids as string[]) || [];
          const studentIds = (data.student_user_ids as string[]) || [];
          for (const g of groupIds) { groupInWorkspace(g, wid); run(db, "INSERT INTO video_assignments (id,video_id,group_id) VALUES (?,?,?)", newId(), vid, g); }
          for (const s of studentIds) { if (!get(db, "SELECT id FROM enrollments WHERE student_user_id=? AND workspace_id=?", s, wid)) err(400, "STUDENT_NOT_IN_WORKSPACE", "Video target is not a student of this workspace"); run(db, "INSERT INTO video_assignments (id,video_id,student_user_id) VALUES (?,?,?)", newId(), vid, s); } // C1
          const targets = new Set<string>(studentIds);
          for (const g of groupIds) for (const s of studentsOfGroup(g)) targets.add(s);
          for (const s of targets) notify(db, { userId: s, workspaceId: wid, type: "video_assigned", title: "فيديو جديد", body: String(data.title || ""), dedupeKey: `vid:${vid}:${s}` });
          audit(db, { workspaceId: wid, actorUserId: String(teacher.id), action: "video.created", entityType: "video", entityId: vid });
          send(res, 201, { video_id: vid, youtube_id: yt });
          return;
        }
        if (rest === "videos" && method === "GET") {
          const vids = all(db, "SELECT * FROM videos WHERE workspace_id=? ORDER BY created_at DESC", wid);
          for (const v of vids) v.progress = all(db, "SELECT vp.*, u.name FROM video_progress vp JOIN users u ON u.id=vp.student_user_id WHERE vp.video_id=?", String(v.id));
          send(res, 200, { videos: vids });
          return;
        }
        // PARENT REQUESTS inbox for teacher
        if (rest === "parent-requests" && method === "GET") {
          send(res, 200, { requests: all(db, "SELECT pr.*, u.name AS guardian_name, s.name AS student_name FROM parent_requests pr JOIN users u ON u.id=pr.guardian_user_id JOIN users s ON s.id=pr.student_user_id WHERE pr.workspace_id=? ORDER BY pr.created_at DESC", wid) });
          return;
        }
        // REPORTS
        if (rest === "reports/overview" && method === "GET") {
          const att = all(db, "SELECT a.status FROM attendance a JOIN lesson_sessions s ON s.id=a.session_id WHERE s.workspace_id=? AND s.status='conducted'", wid).map((r) => String(r.status)) as never[];
          const totalAttempts = get(db, "SELECT COUNT(*) AS c FROM attempts at JOIN assignments asg ON asg.id=at.assignment_id WHERE asg.workspace_id=?", wid);
          const submitted = get(db, "SELECT COUNT(*) AS c FROM attempts at JOIN assignments asg ON asg.id=at.assignment_id WHERE asg.workspace_id=? AND at.status='graded'", wid);
          const d = new Date(); const dow = (d.getUTCDay() + 6) % 7; // Monday=0
          const monday = new Date(d); monday.setUTCDate(d.getUTCDate() - dow);
          const sunday = new Date(monday); sunday.setUTCDate(monday.getUTCDate() + 6);
          const weekSessions = all(db, "SELECT group_id, COUNT(DISTINCT group_id) AS c FROM lesson_sessions WHERE workspace_id=? AND status='conducted' AND attendance_submitted=1 AND date>=? AND date<=? GROUP BY group_id", wid, monday.toISOString().slice(0, 10), sunday.toISOString().slice(0, 10));
          send(res, 200, {
            attendance_rate: attendanceRate(att),
            assessment_completion: totalAttempts && Number(totalAttempts.c) > 0 ? Math.round((Number(submitted!.c) / Number(totalAttempts.c)) * 1000) / 10 : null,
            weekly_active_groups_with_completed_attendance: weekSessions.length,
            active_students: Number(get(db, "SELECT COUNT(DISTINCT student_user_id) AS c FROM enrollments WHERE workspace_id=? AND status='active'", wid)!.c),
            active_groups: Number(get(db, "SELECT COUNT(*) AS c FROM groups_ WHERE workspace_id=? AND archived=0", wid)!.c),
            lessons_conducted: Number(get(db, "SELECT COUNT(*) AS c FROM lesson_sessions WHERE workspace_id=? AND status='conducted'", wid)!.c),
          });
          return;
        }
        if (rest === "audit" && method === "GET") {
          send(res, 200, { audit: all(db, "SELECT * FROM audit_logs WHERE workspace_id=? ORDER BY created_at DESC LIMIT 200", wid) });
          return;
        }
        err(404, "NOT_FOUND", "Route not found");
      }

      // ---------- STUDENT routes ----------
      if (seg[1] === "student") {
        const user = currentUser(req);
        const uid = String(user.id);
        const rest = seg.slice(2).join("/");
        if (rest === "home" && method === "GET") {
          const sessions = all(db, `SELECT s.*, g.name AS group_name, g.subject AS subject FROM lesson_sessions s JOIN groups_ g ON g.id=s.group_id
            WHERE s.group_id IN (SELECT group_id FROM enrollments WHERE student_user_id=? AND status='active') AND s.date>=? AND s.status='scheduled'
            ORDER BY s.date, s.start_time LIMIT 20`, uid, today());
          const tasks = all(db, `SELECT asg.id AS assignment_id, a.title, a.deadline_at, at.status FROM assignments asg JOIN assessments a ON a.id=asg.assessment_id
            JOIN attempts at ON at.assignment_id=asg.id AND at.student_user_id=? WHERE at.status IN ('assigned','viewed','started','in_progress') ORDER BY a.deadline_at`, uid);
          const vids = all(db, `SELECT v.id, v.title FROM videos v WHERE (v.expires_at IS NULL OR v.expires_at>?) AND
            (EXISTS (SELECT 1 FROM video_assignments va WHERE va.video_id=v.id AND va.student_user_id=?)
             OR EXISTS (SELECT 1 FROM video_assignments va JOIN enrollments e ON e.group_id=va.group_id AND e.student_user_id=? AND e.status='active' WHERE va.video_id=v.id))`, now(), uid, uid);
          send(res, 200, { upcoming_sessions: sessions, pending_tasks: tasks, new_videos: vids });
          return;
        }
        if (rest === "attendance" && method === "GET") {
          const rows = all(db, "SELECT s.date, g.name AS group_name, a.status FROM attendance a JOIN lesson_sessions s ON s.id=a.session_id JOIN groups_ g ON g.id=s.group_id WHERE a.student_user_id=? ORDER BY s.date DESC LIMIT 100", uid);
          send(res, 200, { attendance: rows, attendance_rate: attendanceRate(rows.map((r) => String(r.status)) as never[]) });
          return;
        }
        if (rest === "assessments" && method === "GET") {
          send(res, 200, { assignments: all(db, `SELECT asg.id AS assignment_id, a.title, a.subject, a.duration_minutes, a.deadline_at, a.pass_score, at.id AS attempt_id, at.status, at.score, at.max_score, at.passed
            FROM assignments asg JOIN assessments a ON a.id=asg.assessment_id JOIN attempts at ON at.assignment_id=asg.id AND at.student_user_id=? ORDER BY a.deadline_at DESC`, uid) });
          return;
        }
        const viewMatch = rest.match(/^assignments\/([^/]+)\/view$/);
        if (viewMatch && method === "POST") {
          const at = get(db, "SELECT * FROM attempts WHERE assignment_id=? AND student_user_id=?", viewMatch[1], uid);
          if (!at) err(404, "NOT_FOUND", "Assignment not found");
          if (at.status === "assigned") run(db, "UPDATE attempts SET status='viewed' WHERE id=?", String(at.id));
          send(res, 200, { ok: true });
          return;
        }
        const startMatch = rest.match(/^assignments\/([^/]+)\/start$/);
        if (startMatch && method === "POST") {
          const at = get(db, "SELECT at.*, a.duration_minutes, a.deadline_at FROM attempts at JOIN assignments asg ON asg.id=at.assignment_id JOIN assessments a ON a.id=asg.assessment_id WHERE at.assignment_id=? AND at.student_user_id=?", startMatch[1], uid);
          if (!at) err(404, "NOT_FOUND", "Assignment not found");
          if (at.status === "graded" || at.status === "submitted") err(400, "ALREADY_DONE", "Attempt already submitted");
          if (at.started_at) { send(res, 200, { attempt_id: at.id, expires_at: at.expires_at }); return; } // resume
          if (!canStartAttempt(now(), String(at.deadline_at))) { run(db, "UPDATE attempts SET status='overdue_expired' WHERE id=?", String(at.id)); err(400, "DEADLINE_PASSED", "The deadline to start has passed"); }
          const started = now(), expires = attemptExpiresAt(started, Number(at.duration_minutes));
          run(db, "UPDATE attempts SET status='in_progress', started_at=?, expires_at=? WHERE id=?", started, expires, String(at.id));
          const asg = get(db, "SELECT snapshot_json FROM assignments WHERE id=?", startMatch[1])!;
          const questions = (JSON.parse(String(asg.snapshot_json)) as SnapshotQuestion[]).map((q) => ({ id: q.id, text: q.text, points: q.points, options: q.options.map((o) => ({ id: o.id, text: o.text })) }));
          send(res, 200, { attempt_id: at.id, started_at: started, expires_at: expires, questions });
          return;
        }
        const answersMatch = rest.match(/^attempts\/([^/]+)\/answers$/);
        if (answersMatch && method === "PUT") {
          const at = get(db, "SELECT * FROM attempts WHERE id=? AND student_user_id=?", answersMatch[1], uid);
          if (!at) err(404, "NOT_FOUND", "Attempt not found");
          if (at.status !== "in_progress") err(400, "NOT_IN_PROGRESS", "Attempt is not in progress");
          if (String(at.expires_at) < now()) err(400, "TIME_EXPIRED", "Time expired — submit to grade the saved answers");
          run(db, "INSERT INTO attempt_answers (id,attempt_id,question_id,option_id,saved_at) VALUES (?,?,?,?,?) ON CONFLICT(attempt_id,question_id) DO UPDATE SET option_id=excluded.option_id, saved_at=excluded.saved_at",
            newId(), answersMatch[1], String(data.question_id), String(data.option_id), now());
          send(res, 200, { ok: true });
          return;
        }
        const getAttempt = rest.match(/^attempts\/([^/]+)$/);
        if (getAttempt && method === "GET") {
          const at = get(db, "SELECT * FROM attempts WHERE id=? AND student_user_id=?", getAttempt[1], uid);
          if (!at) err(404, "NOT_FOUND", "Attempt not found");
          const asg = get(db, "SELECT snapshot_json FROM assignments WHERE id=?", String(at.assignment_id))!;
          const questions = (JSON.parse(String(asg.snapshot_json)) as SnapshotQuestion[]).map((q) => ({ id: q.id, text: q.text, points: q.points, options: q.options.map((o) => ({ id: o.id, text: o.text })) }));
          const saved = all(db, "SELECT question_id, option_id FROM attempt_answers WHERE attempt_id=?", getAttempt[1]);
          send(res, 200, { attempt: at, questions, saved_answers: Object.fromEntries(saved.map((s) => [s.question_id, s.option_id])) });
          return;
        }
        const submitMatch = rest.match(/^attempts\/([^/]+)\/submit$/);
        if (submitMatch && method === "POST") {
          const at = get(db, "SELECT at.*, asg.snapshot_json, a.pass_score, a.show_answers FROM attempts at JOIN assignments asg ON asg.id=at.assignment_id JOIN assessments a ON a.id=asg.assessment_id WHERE at.id=? AND at.student_user_id=?", submitMatch[1], uid);
          if (!at) err(404, "NOT_FOUND", "Attempt not found");
          if (at.status === "graded") { // idempotent duplicate submit
            send(res, 200, { score: at.score, max_score: at.max_score, passed: !!at.passed, already_submitted: true });
            return;
          }
          if (!at.started_at) err(400, "NOT_STARTED", "Attempt not started");
          const expired = String(at.expires_at) < now();
          const answers: Record<string, string> = {};
          for (const r of all(db, "SELECT question_id, option_id FROM attempt_answers WHERE attempt_id=?", submitMatch[1])) answers[String(r.question_id)] = String(r.option_id);
          const snapshot = JSON.parse(String(at.snapshot_json)) as SnapshotQuestion[];
          const result = gradeAttempt(snapshot, answers, Number(at.pass_score));
          run(db, "UPDATE attempts SET status='graded', submitted_at=?, score=?, max_score=?, passed=?, expired=? WHERE id=?",
            now(), result.score, result.maxScore, result.passed ? 1 : 0, expired ? 1 : 0, submitMatch[1]);
          audit(db, { workspaceId: null, actorUserId: uid, action: "attempt.graded", entityType: "attempt", entityId: submitMatch[1], meta: { score: result.score, expired } });
          for (const g of guardiansOf(uid)) notify(db, { userId: g, type: "result", title: "نتيجة تقييم جديدة لابنك", body: `${result.score}/${result.maxScore}`, dedupeKey: `result:${submitMatch[1]}:${g}` });
          send(res, 200, {
            score: result.score, max_score: result.maxScore, passed: result.passed, expired,
            review: at.show_answers ? result.perQuestion.map((p) => ({ ...p, explanation: snapshot.find((q) => q.id === p.questionId)?.explanation || "" })) : undefined,
          });
          return;
        }
        if (rest === "videos" && method === "GET") {
          const vids = all(db, `SELECT v.*, COALESCE(vp.percent_max,0) AS percent_max FROM videos v LEFT JOIN video_progress vp ON vp.video_id=v.id AND vp.student_user_id=?
            WHERE (v.expires_at IS NULL OR v.expires_at>?) AND
            (EXISTS (SELECT 1 FROM video_assignments va WHERE va.video_id=v.id AND va.student_user_id=?)
             OR EXISTS (SELECT 1 FROM video_assignments va JOIN enrollments e ON e.group_id=va.group_id AND e.student_user_id=? AND e.status='active' WHERE va.video_id=v.id))
            ORDER BY v.created_at DESC`, uid, now(), uid, uid);
          send(res, 200, { videos: vids });
          return;
        }
        const progressMatch = rest.match(/^videos\/([^/]+)\/progress$/);
        if (progressMatch && method === "POST") {
          const v = get(db, "SELECT * FROM videos WHERE id=?", progressMatch[1]);
          if (!v) err(404, "NOT_FOUND", "Video not found");
          // Assignment required before any progress write (QA defect D3 / security condition C1).
          const assigned = get(db, `SELECT 1 AS x WHERE EXISTS (SELECT 1 FROM video_assignments va WHERE va.video_id=? AND va.student_user_id=?)
            OR EXISTS (SELECT 1 FROM video_assignments va JOIN enrollments e ON e.group_id=va.group_id AND e.student_user_id=? AND e.status='active' WHERE va.video_id=?)`, progressMatch[1], uid, uid, progressMatch[1]);
          if (!assigned) err(404, "NOT_FOUND", "Video not found");
          if (v.expires_at && String(v.expires_at) < now()) err(403, "VIDEO_EXPIRED", "This video is no longer available in the app");
          const type = String(data.type || "");
          if (!["opened", "started", "progress", "completed"].includes(type)) err(400, "VALIDATION", "Invalid progress type");
          const percent = Math.max(0, Math.min(100, Number(data.percent) || 0));
          run(db, "INSERT INTO video_progress_events (id,video_id,student_user_id,type,percent,seconds,created_at) VALUES (?,?,?,?,?,?,?)",
            newId(), progressMatch[1], uid, type, percent, data.seconds ? Number(data.seconds) : null, now());
          run(db, `INSERT INTO video_progress (video_id,student_user_id,percent_max,opened_at,started_at,updated_at) VALUES (?,?,?,?,?,?)
            ON CONFLICT(video_id,student_user_id) DO UPDATE SET percent_max=MAX(percent_max, excluded.percent_max),
              opened_at=COALESCE(opened_at, excluded.opened_at), started_at=COALESCE(started_at, excluded.started_at), updated_at=excluded.updated_at`,
            progressMatch[1], uid, percent, type === "opened" ? now() : null, type === "started" ? now() : null, now());
          send(res, 200, { ok: true });
          return;
        }
        err(404, "NOT_FOUND", "Route not found");
      }

      // ---------- PARENT routes ----------
      if (seg[1] === "parent") {
        const user = currentUser(req);
        const uid = String(user.id);
        const rest = seg.slice(2).join("/");
        if (rest === "link" && method === "POST") {
          if (rateLimited(`link:${uid}|${req.socket.remoteAddress}`)) err(429, "RATE_LIMITED", "Too many attempts, try again later");
          const student = get(db, "SELECT * FROM users WHERE username=? AND link_code=?", String(data.student_username || ""), String(data.link_code || "").toUpperCase());
          if (!student) err(404, "NOT_FOUND", "Student not found — check username and link code");
          run(db, "INSERT OR IGNORE INTO student_guardians (student_user_id,guardian_user_id,relation) VALUES (?,?,?)", String(student.id), uid, String(data.relation || "guardian"));
          audit(db, { actorUserId: uid, action: "parent.linked_child", entityType: "user", entityId: String(student.id) });
          send(res, 201, { ok: true, student: publicUser(student) });
          return;
        }
        if (rest === "children" && method === "GET") {
          send(res, 200, { children: myRoles(uid).children });
          return;
        }
        const childMatch = rest.match(/^children\/([^/]+)$/);
        if (childMatch && method === "GET") {
          const link = get(db, "SELECT * FROM student_guardians WHERE student_user_id=? AND guardian_user_id=?", childMatch[1], uid);
          if (!link) err(404, "NOT_FOUND", "Child not linked to your account");
          const cid = childMatch[1];
          const att = all(db, "SELECT s.date, g.name AS group_name, a.status FROM attendance a JOIN lesson_sessions s ON s.id=a.session_id JOIN groups_ g ON g.id=s.group_id WHERE a.student_user_id=? ORDER BY s.date DESC LIMIT 50", cid);
          send(res, 200, {
            child: publicUser(get(db, "SELECT * FROM users WHERE id=?", cid)!),
            attendance: att, attendance_rate: attendanceRate(att.map((r) => String(r.status)) as never[]),
            upcoming: all(db, `SELECT s.date, s.start_time, g.name AS group_name FROM lesson_sessions s JOIN groups_ g ON g.id=s.group_id WHERE s.group_id IN (SELECT group_id FROM enrollments WHERE student_user_id=? AND status='active') AND s.date>=? AND s.status='scheduled' ORDER BY s.date LIMIT 10`, cid, today()),
            results: all(db, "SELECT at.score, at.max_score, at.passed, at.submitted_at, a.title FROM attempts at JOIN assignments asg ON asg.id=at.assignment_id JOIN assessments a ON a.id=asg.assessment_id WHERE at.student_user_id=? AND at.status='graded' ORDER BY at.submitted_at DESC LIMIT 20", cid),
            videos: all(db, `SELECT v.title, COALESCE(vp.percent_max,0) AS percent_max FROM videos v LEFT JOIN video_progress vp ON vp.video_id=v.id AND vp.student_user_id=? WHERE EXISTS (SELECT 1 FROM video_assignments va WHERE va.video_id=v.id AND va.student_user_id=?) OR EXISTS (SELECT 1 FROM video_assignments va JOIN enrollments e ON e.group_id=va.group_id AND e.student_user_id=? AND e.status='active' WHERE va.video_id=v.id) ORDER BY v.created_at DESC LIMIT 20`, cid, cid, cid),
            enrollments: all(db, "SELECT g.name AS group_name, w.name AS workspace_name FROM enrollments e JOIN groups_ g ON g.id=e.group_id JOIN workspaces w ON w.id=e.workspace_id WHERE e.student_user_id=? AND e.status='active'", cid),
          });
          return;
        }
        if (rest === "requests" && method === "POST") {
          const link = get(db, "SELECT * FROM student_guardians WHERE student_user_id=? AND guardian_user_id=?", String(data.student_user_id), uid);
          if (!link) err(404, "NOT_FOUND", "Child not linked to your account");
          const enr = get(db, "SELECT workspace_id FROM enrollments WHERE student_user_id=? LIMIT 1", String(data.student_user_id));
          const rid = newId();
          run(db, "INSERT INTO parent_requests (id,workspace_id,guardian_user_id,student_user_id,session_id,type,message,created_at) VALUES (?,?,?,?,?,?,?,?)",
            rid, enr ? String(enr.workspace_id) : null, uid, String(data.student_user_id), (data.session_id as string) || null,
            data.type === "correction_request" ? "correction_request" : "absence_explanation", String(data.message || ""), now());
          if (enr) {
            const owner = get(db, "SELECT owner_user_id FROM workspaces WHERE id=?", String(enr.workspace_id));
            if (owner) notify(db, { userId: String(owner.owner_user_id), workspaceId: String(enr.workspace_id), type: "parent_request", title: "طلب/توضيح جديد من ولي أمر", dedupeKey: `preq:${rid}` });
          }
          send(res, 201, { ok: true, request_id: rid });
          return;
        }
        err(404, "NOT_FOUND", "Route not found");
      }

      err(404, "NOT_FOUND", "Route not found");
    } catch (e) {
      if (e instanceof HttpError) send(res, e.status, { error: e.code, message: e.message });
      else { console.error(e); send(res, 500, { error: "INTERNAL", message: "Internal error" }); }
    }
  }

  return { db, handler };
}

export function startServer(port = Number(process.env.PORT) || 4000, dbPath = process.env.DATABASE_PATH || "data/tutoring.db"): App {
  const { db, handler } = createApp(dbPath);
  const server = createServer((req, res) => { void handler(req, res); });
  server.listen(port);
  const timer = setInterval(() => { try { processOutbox(db); } catch { /* keep serving */ } }, 60000);
  return { db, url: `http://localhost:${port}`, close: () => { clearInterval(timer); server.close(); db.close(); } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const app = startServer();
  console.log(`Tutoring API listening on ${app.url}`);
}
