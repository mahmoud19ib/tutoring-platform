// Demo seed — CLEARLY FAKE local data only. Refuses to run in production (DECISIONS #29).
import { openDb, run, get } from "./db.ts";
import { hashPassword, newId, newLinkCode } from "./auth.ts";
import { generateSessionDates, defaultGenerationEnd } from "../../../packages/shared/src/index.ts";

if (process.env.NODE_ENV === "production") { console.error("Seed refused in production"); process.exit(1); }
const dbPath = process.env.DATABASE_PATH || "data/tutoring.db";
const db = openDb(dbPath);
const now = new Date().toISOString();
if (get(db, "SELECT id FROM users WHERE email='teacher@demo.local'")) { console.log("Seed already applied"); process.exit(0); }

function user(opts: { email?: string; username?: string; password: string; name: string; birth_year?: number; stage?: string }): string {
  const id = newId();
  run(db, "INSERT INTO users (id,email,username,password_hash,name,birth_year,stage,link_code,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    id, opts.email ?? null, opts.username ?? null, hashPassword(opts.password), opts.name, opts.birth_year ?? null, opts.stage ?? null, newLinkCode(), now);
  return id;
}
const teacher = user({ email: "teacher@demo.local", password: "Demo1234!", name: "أستاذ أحمد سامي (تجريبي)" });
const wid = newId();
run(db, "INSERT INTO workspaces (id,owner_user_id,name,created_at) VALUES (?,?,?,?)", wid, teacher, "مساحة أ. أحمد سامي", now);
run(db, "INSERT INTO workspace_members (id,workspace_id,user_id,role) VALUES (?,?,?,'teacher')", newId(), wid, teacher);

const gid = newId();
const start = new Date(); start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 1) % 7)); // last Saturday-ish anchor
const startDate = start.toISOString().slice(0, 10);
run(db, "INSERT INTO groups_ (id,workspace_id,name,subject,stage,capacity,start_date,created_at) VALUES (?,?,?,?,?,?,?,?)",
  gid, wid, "مجموعة الرياضيات — السبت", "رياضيات", "الصف الثاني الثانوي", 20, startDate, now);
const slots = [{ weekday: 6, start_time: "17:00", end_time: "19:00" }, { weekday: 2, start_time: "17:00", end_time: "19:00" }];
for (const s of slots) run(db, "INSERT INTO group_schedules (id,group_id,weekday,start_time,end_time) VALUES (?,?,?,?,?)", newId(), gid, s.weekday, s.start_time, s.end_time);
for (const s of generateSessionDates(slots, startDate, defaultGenerationEnd(startDate))) {
  const past = s.date < now.slice(0, 10);
  run(db, "INSERT INTO lesson_sessions (id,workspace_id,group_id,date,start_time,end_time,status,origin,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    newId(), wid, gid, s.date, s.start_time, s.end_time, past ? "conducted" : "scheduled", "seed", now);
}
const students: string[] = [];
for (const [i, nm] of ["طالب تجريبي ١", "طالبة تجريبية ٢", "طالب تجريبي ٣"].entries()) {
  const sid = user({ username: `student${i + 1}`, password: "Demo1234!", name: nm, birth_year: 2009, stage: "الصف الثاني الثانوي" });
  students.push(sid);
  run(db, "INSERT INTO workspace_members (id,workspace_id,user_id,role) VALUES (?,?,?,'student')", newId(), wid, sid);
  run(db, "INSERT INTO enrollments (id,workspace_id,group_id,student_user_id,home_group_id,status,started_at) VALUES (?,?,?,?,?,'active',?)", newId(), wid, gid, sid, gid, now);
}
const parent = user({ email: "parent@demo.local", password: "Demo1234!", name: "ولي أمر تجريبي" });
run(db, "INSERT OR IGNORE INTO student_guardians (student_user_id,guardian_user_id,relation) VALUES (?,?,?)", students[0], parent, "father");
console.log(JSON.stringify({ seeded: true, workspace_id: wid, group_id: gid,
  accounts: { teacher: "teacher@demo.local / Demo1234!", students: "student1..3 / Demo1234!", parent: "parent@demo.local / Demo1234! (linked to student1)" } }, null, 2));
db.close();
