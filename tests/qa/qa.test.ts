// QA black-box scenario tests — independent QA pass (not part of the app suite).
// Boots the real API on a test port with an in-memory DB and drives it over HTTP (fetch) only.
// Run: node --test tests/qa/qa.test.ts   (from the repo root or anywhere; paths are relative to this file)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, type App } from "../../apps/api/src/server.ts";

let app: App; let base: string;
const PORT = 4399;
type Res = { status: number; body: any };
async function call(method: string, path: string, token?: string, data?: unknown): Promise<Res> {
  const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: data ? JSON.stringify(data) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const todayStr = () => new Date().toISOString().slice(0, 10);
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const weekdayOf = (d: string) => new Date(d + "T00:00:00Z").getUTCDay();
let seq = 0;
const uniq = (p: string) => `${p}${++seq}_${Date.now().toString(36)}`;

async function makeTeacher(tag: string): Promise<{ token: string; wid: string }> {
  const r = await call("POST", "/api/auth/register-teacher", undefined, { email: `${uniq(tag)}@qa.local`, password: "Pass1234!", name: `QA ${tag}`, workspace_name: `WS-${tag}` });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { token: r.body.token, wid: r.body.workspace_id };
}
async function makeGroup(token: string, wid: string, name: string, startDate: string, time: string): Promise<string> {
  const r = await call("POST", `/api/ws/${wid}/groups`, token, { name, start_date: startDate, schedules: [{ weekday: weekdayOf(startDate), start_time: time, end_time: "23:59" === time ? time : time }] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.group.id;
}
async function directStudent(token: string, wid: string, gid: string, tag: string): Promise<{ id: string; token: string; username: string }> {
  const username = uniq(tag);
  const r = await call("POST", `/api/ws/${wid}/groups/${gid}/students`, token, { name: `QA ${tag}`, username, password: "Pass1234!" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const login = await call("POST", "/api/auth/login", undefined, { identifier: username, password: "Pass1234!" });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return { id: r.body.student.id, token: login.body.token, username };
}
async function sessionOn(token: string, wid: string, date: string): Promise<any> {
  const r = await call("GET", `/api/ws/${wid}/sessions?from=${date}&to=${date}`, token);
  assert.equal(r.status, 200);
  return r.body.sessions;
}
async function makeAssessment(token: string, wid: string, opts: { duration: number; deadline: string }): Promise<string> {
  const r = await call("POST", `/api/ws/${wid}/assessments`, token, {
    title: uniq("quiz"), duration_minutes: opts.duration, deadline_at: opts.deadline, pass_score: 50,
    questions: [
      { text: "2+2?", points: 1, options: [{ text: "3" }, { text: "4", is_correct: true }] },
      { text: "3*3?", points: 1, options: [{ text: "9", is_correct: true }, { text: "6" }] },
    ],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.assessment_id;
}

before(async () => { app = startServer(PORT, ":memory:"); await sleep(150); base = `http://127.0.0.1:${PORT}`; });
after(() => app.close());

// ---------- 1. Visitor attendance ----------
test("QA1 visitor: student from group B present as visitor in group A session; home-group enrollment unaffected", async () => {
  const { token: T, wid: W } = await makeTeacher("q1t");
  const today = todayStr();
  const gA = await makeGroup(T, W, "QA1-A", today, "10:00");
  const gB = await makeGroup(T, W, "QA1-B", today, "12:00");
  const stuA = await directStudent(T, W, gA, "q1a");
  const stuB = await directStudent(T, W, gB, "q1b");

  const sessionsA = (await sessionOn(T, W, today)).filter((s: any) => s.group_id === gA);
  assert.equal(sessionsA.length, 1);
  const sessA = sessionsA[0];

  const mark = await call("POST", `/api/ws/${W}/sessions/${sessA.id}/attendance`, T, {
    records: [
      { student_user_id: stuA.id, status: "present" },
      { student_user_id: stuB.id, status: "present", is_visitor: true },
    ],
  });
  assert.equal(mark.status, 200, JSON.stringify(mark.body));

  const detail = await call("GET", `/api/ws/${W}/sessions/${sessA.id}`, T);
  const visRow = detail.body.roster.find((r: any) => r.id === stuB.id);
  assert.ok(visRow, "visitor appears on session A roster");
  assert.equal(Number(visRow.is_visitor), 1);
  assert.equal(visRow.status, "present");
  console.log(`[QA1] visitor row: is_visitor=${visRow.is_visitor} status=${visRow.status}`);

  const grpA = await call("GET", `/api/ws/${W}/groups/${gA}`, T);
  assert.ok(!grpA.body.group.students.some((s: any) => s.id === stuB.id), "visitor must NOT become enrolled in group A");
  const grpB = await call("GET", `/api/ws/${W}/groups/${gB}`, T);
  assert.ok(grpB.body.group.students.some((s: any) => s.id === stuB.id), "student still enrolled in home group B");

  // home-group attendance: mark B absent in B's own session, then inspect B's aggregate rate
  const sessionsB = (await sessionOn(T, W, today)).filter((s: any) => s.group_id === gB);
  const markB = await call("POST", `/api/ws/${W}/sessions/${sessionsB[0].id}/attendance`, T, { records: [{ student_user_id: stuB.id, status: "absent" }] });
  assert.equal(markB.status, 200);
  const stuDetail = await call("GET", `/api/ws/${W}/students/${stuB.id}`, T);
  console.log(`[QA1] student B attendance_rate (visitor present + home absent) = ${stuDetail.body.attendance_rate}; home-only rate would be 0`);
  console.log(`[QA1] student B attendance rows: ${JSON.stringify(stuDetail.body.attendance.map((a: any) => ({ g: a.group_name, s: a.status })))}`);
});

// ---------- 2. Make-up / postpone + cancelled ----------
test("QA2 postpone creates replacement; cancelled session excluded from rate and refuses attendance (400)", async () => {
  const { token: T, wid: W } = await makeTeacher("q2t");
  const today = todayStr();
  const g = await makeGroup(T, W, "QA2-G", today, "09:00");
  const stu = await directStudent(T, W, g, "q2s");
  const sessions = (await sessionOn(T, W, today)).filter((s: any) => s.group_id === g);
  const sess = sessions[0];
  const newDate = addDays(today, 3);

  const post = await call("POST", `/api/ws/${W}/sessions/${sess.id}/postpone`, T, { new_date: newDate });
  assert.equal(post.status, 201, JSON.stringify(post.body));
  assert.ok(post.body.new_session_id);
  const all = await call("GET", `/api/ws/${W}/sessions?from=${today}&to=${addDays(today, 7)}`, T);
  const old = all.body.sessions.find((s: any) => s.id === sess.id);
  const replacement = all.body.sessions.find((s: any) => s.id === post.body.new_session_id);
  assert.equal(old.status, "postponed");
  assert.ok(replacement, "replacement session exists");
  assert.equal(replacement.date, newDate);
  assert.equal(replacement.status, "scheduled");
  console.log(`[QA2] old=${old.status} new=${replacement.id} date=${replacement.date} status=${replacement.status} origin=${replacement.origin}`);

  const cancel = await call("POST", `/api/ws/${W}/sessions/${replacement.id}/cancel`, T);
  assert.equal(cancel.status, 200);
  const attCancelled = await call("POST", `/api/ws/${W}/sessions/${replacement.id}/attendance`, T, { records: [{ student_user_id: stu.id, status: "present" }] });
  assert.equal(attCancelled.status, 400, JSON.stringify(attCancelled.body));
  assert.equal(attCancelled.body.error, "SESSION_CANCELLED");
  console.log(`[QA2] attendance on cancelled -> ${attCancelled.status} ${attCancelled.body.error}`);

  // rate exclusion: conduct the next weekly session with the student present; cancelled must not enter the denominator
  const nextDate = addDays(today, 7);
  const nextSessions = (await sessionOn(T, W, nextDate)).filter((s: any) => s.group_id === g);
  assert.equal(nextSessions.length, 1);
  const mark = await call("POST", `/api/ws/${W}/sessions/${nextSessions[0].id}/attendance`, T, { records: [{ student_user_id: stu.id, status: "present" }] });
  assert.equal(mark.status, 200);
  const stuDetail = await call("GET", `/api/ws/${W}/students/${stu.id}`, T);
  assert.equal(stuDetail.body.attendance_rate, 100);
  assert.ok(!stuDetail.body.attendance.some((a: any) => a.date === newDate), "no attendance row exists for the cancelled session date");
  console.log(`[QA2] attendance_rate=${stuDetail.body.attendance_rate} rows=${JSON.stringify(stuDetail.body.attendance.map((a: any) => a.date + ":" + a.status))}`);
});

// ---------- 3. Timer expiry mid-attempt ----------
test("QA3 timer expiry: answer PUT refused TIME_EXPIRED after expiry; submit grades saved answers and flags expired", async () => {
  const { token: T, wid: W } = await makeTeacher("q3t");
  const g = await makeGroup(T, W, "QA3-G", todayStr(), "08:00");
  const stu = await directStudent(T, W, g, "q3s");
  const aid = await makeAssessment(T, W, { duration: 0.001, deadline: new Date(Date.now() + 86400000).toISOString() });
  const asg = await call("POST", `/api/ws/${W}/assessments/${aid}/assign`, T, { group_id: g });
  assert.equal(asg.status, 201);
  const start = await call("POST", `/api/student/assignments/${asg.body.assignment_id}/start`, stu.token);
  assert.equal(start.status, 200, JSON.stringify(start.body));
  const attemptId = start.body.attempt_id;
  const qs = start.body.questions;
  const correct = qs[0].options.find((o: any) => o.text === "4").id;
  const early = await call("PUT", `/api/student/attempts/${attemptId}/answers`, stu.token, { question_id: qs[0].id, option_id: correct });
  console.log(`[QA3] answer saved before expiry -> ${early.status}`);
  await sleep(400); // duration was 0.001 min = 60 ms
  const late = await call("PUT", `/api/student/attempts/${attemptId}/answers`, stu.token, { question_id: qs[1].id, option_id: qs[1].options[0].id });
  assert.equal(late.status, 400, JSON.stringify(late.body));
  assert.equal(late.body.error, "TIME_EXPIRED");
  const submit = await call("POST", `/api/student/attempts/${attemptId}/submit`, stu.token);
  assert.equal(submit.status, 200, JSON.stringify(submit.body));
  assert.equal(submit.body.expired, true);
  console.log(`[QA3] late PUT -> ${late.status} ${late.body.error}; submit -> score=${submit.body.score}/${submit.body.max_score} expired=${submit.body.expired} (pre-expiry save status was ${early.status})`);
  if (early.status === 200) assert.equal(submit.body.score, 1, "the answer saved before expiry must be graded");
});

// ---------- 4. Duplicate submit idempotency ----------
test("QA4 duplicate submit: second submit returns already_submitted and the score is unchanged", async () => {
  const { token: T, wid: W } = await makeTeacher("q4t");
  const g = await makeGroup(T, W, "QA4-G", todayStr(), "07:00");
  const stu = await directStudent(T, W, g, "q4s");
  const aid = await makeAssessment(T, W, { duration: 30, deadline: new Date(Date.now() + 86400000).toISOString() });
  const asg = await call("POST", `/api/ws/${W}/assessments/${aid}/assign`, T, { group_id: g });
  const start = await call("POST", `/api/student/assignments/${asg.body.assignment_id}/start`, stu.token);
  const attemptId = start.body.attempt_id; const qs = start.body.questions;
  await call("PUT", `/api/student/attempts/${attemptId}/answers`, stu.token, { question_id: qs[0].id, option_id: qs[0].options.find((o: any) => o.text === "4").id });
  await call("PUT", `/api/student/attempts/${attemptId}/answers`, stu.token, { question_id: qs[1].id, option_id: qs[1].options.find((o: any) => o.text === "6").id });
  const s1 = await call("POST", `/api/student/attempts/${attemptId}/submit`, stu.token);
  assert.equal(s1.status, 200); assert.equal(s1.body.score, 1);
  const s2 = await call("POST", `/api/student/attempts/${attemptId}/submit`, stu.token);
  assert.equal(s2.status, 200);
  assert.equal(s2.body.already_submitted, true);
  assert.equal(s2.body.score, s1.body.score);
  assert.equal(s2.body.max_score, s1.body.max_score);
  const results = await call("GET", `/api/ws/${W}/assessments/${aid}/results`, T);
  const graded = results.body.attempts.filter((a: any) => a.id === attemptId);
  assert.equal(graded.length, 1);
  assert.equal(graded[0].score, 1);
  console.log(`[QA4] submit1 score=${s1.body.score}; submit2 already_submitted=${s2.body.already_submitted} score=${s2.body.score}; teacher results rows for attempt=${graded.length}`);
});

// ---------- 5. Start after deadline ----------
test("QA5 start after deadline refused DEADLINE_PASSED and attempt marked overdue_expired", async () => {
  const { token: T, wid: W } = await makeTeacher("q5t");
  const g = await makeGroup(T, W, "QA5-G", todayStr(), "06:00");
  const stu = await directStudent(T, W, g, "q5s");
  const aid = await makeAssessment(T, W, { duration: 30, deadline: new Date(Date.now() - 3600000).toISOString() });
  const asg = await call("POST", `/api/ws/${W}/assessments/${aid}/assign`, T, { group_id: g });
  assert.equal(asg.status, 201, JSON.stringify(asg.body));
  const start = await call("POST", `/api/student/assignments/${asg.body.assignment_id}/start`, stu.token);
  assert.equal(start.status, 400, JSON.stringify(start.body));
  assert.equal(start.body.error, "DEADLINE_PASSED");
  const list = await call("GET", "/api/student/assessments", stu.token);
  const mine = list.body.assignments.find((a: any) => a.assignment_id === asg.body.assignment_id);
  assert.equal(mine.status, "overdue_expired");
  console.log(`[QA5] start -> ${start.status} ${start.body.error}; attempt status afterwards=${mine.status}`);
});

// ---------- 6. Invite abuse + guardian flow ----------
test("QA6 revoked/expired invites refused; under-15 guardian consent flow end-to-end", async () => {
  const { token: T, wid: W } = await makeTeacher("q6t");
  const g = await makeGroup(T, W, "QA6-G", todayStr(), "05:00");

  // revoked invite
  const inv1 = await call("POST", `/api/ws/${W}/groups/${g}/invites`, T, {});
  assert.equal(inv1.status, 201);
  const revoke = await call("POST", `/api/ws/${W}/invites/${inv1.body.invite_id}/revoke`, T);
  assert.equal(revoke.status, 200);
  const getRevoked = await call("GET", `/api/invites/${inv1.body.token}`);
  assert.equal(getRevoked.status, 404);
  const postRevoked = await call("POST", `/api/invites/${inv1.body.token}`, undefined, { name: "X", username: uniq("q6rev"), password: "Pass1234!", birth_year: 2008 });
  assert.equal(postRevoked.status, 404);
  assert.equal(postRevoked.body.error, "INVITE_INVALID");
  console.log(`[QA6] revoked invite: GET=${getRevoked.status} POST=${postRevoked.status} ${postRevoked.body.error}`);

  // expired invite (expires_days=-1 puts expiry in the past)
  const inv2 = await call("POST", `/api/ws/${W}/groups/${g}/invites`, T, { expires_days: -1 });
  assert.equal(inv2.status, 201);
  const getExpired = await call("GET", `/api/invites/${inv2.body.token}`);
  assert.equal(getExpired.status, 404);
  const postExpired = await call("POST", `/api/invites/${inv2.body.token}`, undefined, { name: "X", username: uniq("q6exp"), password: "Pass1234!", birth_year: 2008 });
  assert.equal(postExpired.status, 404);
  assert.equal(postExpired.body.error, "INVITE_INVALID");
  console.log(`[QA6] expired invite: GET=${getExpired.status} POST=${postExpired.status} ${postExpired.body.error}`);

  // under-15 without guardian_email -> 400 GUARDIAN_REQUIRED
  const youngBirthYear = new Date().getFullYear() - 12;
  const inv3 = await call("POST", `/api/ws/${W}/groups/${g}/invites`, T, {});
  const kidUsername = uniq("q6kid");
  const noGuardian = await call("POST", `/api/invites/${inv3.body.token}`, undefined, { name: "Kid", username: kidUsername, password: "Pass1234!", birth_year: youngBirthYear });
  assert.equal(noGuardian.status, 400, JSON.stringify(noGuardian.body));
  assert.equal(noGuardian.body.error, "GUARDIAN_REQUIRED");
  console.log(`[QA6] under-15 without guardian_email -> ${noGuardian.status} ${noGuardian.body.error}`);

  // DEFECT PROBE: retry the SAME username on a fresh invite, now WITH guardian_email.
  // Correct behaviour = 201. If the refused attempt left an orphan user row, this returns 409 USERNAME_TAKEN.
  const inv3b = await call("POST", `/api/ws/${W}/groups/${g}/invites`, T, {});
  const retry = await call("POST", `/api/invites/${inv3b.body.token}`, undefined, { name: "Kid", username: kidUsername, password: "Pass1234!", birth_year: youngBirthYear, guardian_email: "guardian6@qa.local" });
  console.log(`[QA6] DEFECT-PROBE retry same username with guardian_email -> ${retry.status} ${retry.body.error || "OK"}`);

  // guardian flow with a fresh username (works regardless of the probe outcome)
  const inv4 = await call("POST", `/api/ws/${W}/groups/${g}/invites`, T, {});
  const kid2 = await call("POST", `/api/invites/${inv4.body.token}`, undefined, { name: "Kid Two", username: uniq("q6kid2"), password: "Pass1234!", birth_year: youngBirthYear, guardian_email: "guardian6@qa.local" });
  assert.equal(kid2.status, 201, JSON.stringify(kid2.body));
  assert.equal(kid2.body.consent_pending, true);
  const grpBefore = await call("GET", `/api/ws/${W}/groups/${g}`, T);
  const kidRowBefore = grpBefore.body.group.students.find((s: any) => s.id === kid2.body.user.id);
  assert.equal(kidRowBefore.consent_status, "pending");
  console.log(`[QA6] with guardian_email -> 201 consent_pending=${kid2.body.consent_pending}; enrollment consent_status=${kidRowBefore.consent_status}`);

  // guardian invite token is exposed to the teacher via the audit log in non-production (dev_guardian_token)
  const audit = await call("GET", `/api/ws/${W}/audit`, T);
  const entry = audit.body.audit.find((a: any) => a.action === "guardian.consent_pending" && JSON.parse(a.meta_json || "{}").dev_guardian_token);
  assert.ok(entry, "guardian invite token retrievable from audit meta (dev mode)");
  const gToken = JSON.parse(entry.meta_json).dev_guardian_token;
  const guardianAct = await call("POST", `/api/invites/${gToken}`, undefined, { email: "guardian6@qa.local", password: "Pass1234!", name: "Guardian Six" });
  assert.equal(guardianAct.status, 201, JSON.stringify(guardianAct.body));
  const children = await call("GET", "/api/parent/children", guardianAct.body.token);
  assert.ok(children.body.children.some((c: any) => c.student_user_id === kid2.body.user.id), "guardian is linked to the child");
  const grpAfter = await call("GET", `/api/ws/${W}/groups/${g}`, T);
  const kidRowAfter = grpAfter.body.group.students.find((s: any) => s.id === kid2.body.user.id);
  assert.equal(kidRowAfter.consent_status, "granted");
  console.log(`[QA6] guardian activation -> ${guardianAct.status}; linked children=${children.body.children.length}; consent_status after=${kidRowAfter.consent_status}`);
});

// ---------- 7. Manual approval workspace ----------
test("QA7 manual approval: invite activation lands in pending_approval; student home empty until teacher approves", async () => {
  const { token: T, wid: W } = await makeTeacher("q7t");
  const settings = await call("PUT", `/api/ws/${W}/settings`, T, { reminder_time: "13:00", manual_approval: true });
  assert.equal(settings.status, 200);
  const g = await makeGroup(T, W, "QA7-G", todayStr(), "04:00");
  const inv = await call("POST", `/api/ws/${W}/groups/${g}/invites`, T, {});
  const act = await call("POST", `/api/invites/${inv.body.token}`, undefined, { name: "Pending Kid", username: uniq("q7s"), password: "Pass1234!", birth_year: 2008 });
  assert.equal(act.status, 201, JSON.stringify(act.body));
  const stuId = act.body.user.id; const stuToken = act.body.token;

  const grp = await call("GET", `/api/ws/${W}/groups/${g}`, T);
  const row = grp.body.group.students.find((s: any) => s.id === stuId);
  assert.equal(row.status, "pending_approval");
  const homeBefore = await call("GET", "/api/student/home", stuToken);
  assert.equal(homeBefore.body.upcoming_sessions.length, 0);
  console.log(`[QA7] enrollment status=${row.status}; student home sessions before approval=${homeBefore.body.upcoming_sessions.length}`);

  const approve = await call("POST", `/api/ws/${W}/groups/${g}/students/${stuId}/approve`, T);
  assert.equal(approve.status, 200);
  const homeAfter = await call("GET", "/api/student/home", stuToken);
  assert.ok(homeAfter.body.upcoming_sessions.length >= 1, "sessions visible after approval");
  console.log(`[QA7] after approve -> student home sessions=${homeAfter.body.upcoming_sessions.length}`);
});

// ---------- 8. Password reset token single-use ----------
test("QA8 password reset token is single-use: second use fails", async () => {
  const email = `${uniq("q8t")}@qa.local`;
  const reg = await call("POST", "/api/auth/register-teacher", undefined, { email, password: "Pass1234!", name: "QA8", workspace_name: "WS-QA8" });
  assert.equal(reg.status, 201);
  const forgot = await call("POST", "/api/auth/forgot", undefined, { email });
  assert.equal(forgot.status, 200);
  assert.ok(forgot.body.dev_reset_token, "dev reset token returned in non-production");
  const reset1 = await call("POST", "/api/auth/reset", undefined, { token: forgot.body.dev_reset_token, password: "NewPass123!" });
  assert.equal(reset1.status, 200, JSON.stringify(reset1.body));
  const reset2 = await call("POST", "/api/auth/reset", undefined, { token: forgot.body.dev_reset_token, password: "OtherPass123!" });
  assert.equal(reset2.status, 400);
  assert.equal(reset2.body.error, "TOKEN_INVALID");
  const loginNew = await call("POST", "/api/auth/login", undefined, { identifier: email, password: "NewPass123!" });
  assert.equal(loginNew.status, 200);
  console.log(`[QA8] reset#1=${reset1.status}; reset#2 (same token)=${reset2.status} ${reset2.body.error}; login with new password=${loginNew.status}`);
});

// ---------- 9. Video expiry ----------
test("QA9 expired video hidden from student list and progress POST refused 403", async () => {
  const { token: T, wid: W } = await makeTeacher("q9t");
  const g = await makeGroup(T, W, "QA9-G", todayStr(), "03:00");
  const stu = await directStudent(T, W, g, "q9s");
  const past = new Date(Date.now() - 3600000).toISOString();
  const vid = await call("POST", `/api/ws/${W}/videos`, T, { title: "Expired Vid", youtube_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", group_ids: [g], expires_at: past });
  assert.equal(vid.status, 201, JSON.stringify(vid.body));
  const list = await call("GET", "/api/student/videos", stu.token);
  assert.ok(!list.body.videos.some((v: any) => v.id === vid.body.video_id), "expired video must be hidden");
  const prog = await call("POST", `/api/student/videos/${vid.body.video_id}/progress`, stu.token, { type: "progress", percent: 10 });
  assert.equal(prog.status, 403, JSON.stringify(prog.body));
  assert.equal(prog.body.error, "VIDEO_EXPIRED");
  // control: a non-expired video IS listed and accepts progress
  const vid2 = await call("POST", `/api/ws/${W}/videos`, T, { title: "Live Vid", youtube_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", group_ids: [g] });
  const list2 = await call("GET", "/api/student/videos", stu.token);
  assert.ok(list2.body.videos.some((v: any) => v.id === vid2.body.video_id));
  const prog2 = await call("POST", `/api/student/videos/${vid2.body.video_id}/progress`, stu.token, { type: "progress", percent: 25 });
  assert.equal(prog2.status, 200);
  console.log(`[QA9] expired video in student list=${list.body.videos.some((v: any) => v.id === vid.body.video_id)}; progress on expired -> ${prog.status} ${prog.body.error}; control video progress -> ${prog2.status}`);
});

// ---------- 11. BONUS probe: video progress authorisation ----------
test("QA11 bonus probe: student NOT assigned a video tries to post progress to it", async () => {
  const a = await makeTeacher("q11a");
  const b = await makeTeacher("q11b");
  const gA = await makeGroup(a.token, a.wid, "QA11-GA", todayStr(), "00:30");
  const gB = await makeGroup(b.token, b.wid, "QA11-GB", todayStr(), "00:45");
  const outsider = await directStudent(b.token, b.wid, gB, "q11out");
  const vid = await call("POST", `/api/ws/${a.wid}/videos`, a.token, { title: "Private Vid", youtube_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", group_ids: [gA] });
  assert.equal(vid.status, 201);
  const prog = await call("POST", `/api/student/videos/${vid.body.video_id}/progress`, outsider.token, { type: "progress", percent: 80 });
  console.log(`[QA11] unassigned cross-workspace student progress POST -> ${prog.status} (expected 403/404 if assignment is enforced)`);
});

// ---------- 10. Notification dedupe ----------
test("QA10 dedupe: duplicate absence submissions and double job runs do not duplicate notifications", async () => {
  // Part A: same absence submitted twice
  const { token: T, wid: W } = await makeTeacher("q10t");
  const today = todayStr();
  const g = await makeGroup(T, W, "QA10-G", today, "02:00");
  const stu = await directStudent(T, W, g, "q10s");
  const sess = (await sessionOn(T, W, today)).filter((s: any) => s.group_id === g)[0];
  const payload = { records: [{ student_user_id: stu.id, status: "absent" }] };
  const a1 = await call("POST", `/api/ws/${W}/sessions/${sess.id}/attendance`, T, payload);
  const a2 = await call("POST", `/api/ws/${W}/sessions/${sess.id}/attendance`, T, payload);
  assert.equal(a1.status, 200); assert.equal(a2.status, 200);
  const inbox = await call("GET", "/api/notifications", stu.token);
  const absenceNotes = inbox.body.notifications.filter((n: any) => n.dedupe_key === `abs:${sess.id}:${stu.id}`);
  assert.equal(absenceNotes.length, 1);
  console.log(`[QA10A] absence submitted twice -> notifications with dedupe key abs:${sess.id}:… = ${absenceNotes.length}`);

  // Part B: reminder outbox processed twice (workspace reminder_time 00:01, session tomorrow -> reminder due today)
  const t2 = await makeTeacher("q10b");
  await call("PUT", `/api/ws/${t2.wid}/settings`, t2.token, { reminder_time: "00:01", manual_approval: false });
  const tomorrow = addDays(today, 1);
  const g2 = await makeGroup(t2.token, t2.wid, "QA10-G2", tomorrow, "01:00");
  const stu2 = await directStudent(t2.token, t2.wid, g2, "q10s2");
  const sess2 = (await sessionOn(t2.token, t2.wid, tomorrow)).filter((s: any) => s.group_id === g2)[0];
  assert.ok(sess2, "tomorrow session exists");
  const run1 = await call("POST", "/api/jobs/run", t2.token);
  const run2 = await call("POST", "/api/jobs/run", t2.token);
  assert.equal(run1.status, 200); assert.equal(run2.status, 200);
  // Dedupe assertion on the workspace owner, who IS a reminder recipient (recipients are
  // snapshotted when the session is generated — see the late-joiner probe below).
  const teacherInbox = await call("GET", "/api/notifications", t2.token);
  const teacherReminders = teacherInbox.body.notifications.filter((n: any) => String(n.dedupe_key || "").startsWith(`reminder:${sess2.id}:`));
  assert.equal(teacherReminders.length, 1);
  // DEFECT PROBE: the student joined the group AFTER its sessions were generated.
  // Correct behaviour = the student also receives exactly 1 reminder. Actual is logged.
  const inbox2 = await call("GET", "/api/notifications", stu2.token);
  const reminders = inbox2.body.notifications.filter((n: any) => n.dedupe_key === `reminder:${sess2.id}:${stu2.id}`);
  console.log(`[QA10B] jobs run twice (processed: ${run1.body.processed} then ${run2.body.processed}) -> teacher reminder notifications = ${teacherReminders.length}; DEFECT-PROBE late-joining student reminders = ${reminders.length} (expected 1)`);
});
