import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, type App } from "../src/server.ts";

let app: App; let base: string;
const J = (r: Response) => r.json() as Promise<Record<string, never>>;
async function call(method: string, path: string, token?: string, data?: unknown): Promise<{ status: number; body: Record<string, never> }> {
  const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: data ? JSON.stringify(data) : undefined });
  return { status: r.status, body: await J(r) };
}

let T1 = "", T2 = "", W1 = "", W2 = "", G1 = "", S1 = "", ST1 = "", ST2 = "", P1 = "", sessionId = "", assignmentId = "", attemptId = "";

before(async () => { app = startServer(4317, ":memory:"); await new Promise((r) => setTimeout(r, 100)); base = "http://127.0.0.1:4317"; });
after(() => app.close());

test("full main cycle + cross-tenant isolation", async () => {
  // register two teachers
  let r = await call("POST", "/api/auth/register-teacher", undefined, { email: "t1@test.local", password: "Pass1234!", name: "Teacher One", workspace_name: "WS1" });
  assert.equal(r.status, 201); T1 = r.body.token; W1 = r.body.workspace_id;
  r = await call("POST", "/api/auth/register-teacher", undefined, { email: "t2@test.local", password: "Pass1234!", name: "Teacher Two", workspace_name: "WS2" });
  assert.equal(r.status, 201); T2 = r.body.token; W2 = r.body.workspace_id;

  // teacher1 creates a group (Sat+Tue 17:00-19:00)
  r = await call("POST", `/api/ws/${W1}/groups`, T1, { name: "Math Sat", subject: "Math", start_date: "2026-11-21", schedules: [{ weekday: 6, start_time: "17:00", end_time: "19:00" }, { weekday: 2, start_time: "17:00", end_time: "19:00" }] });
  assert.equal(r.status, 201); G1 = r.body.group.id; assert.ok(r.body.sessions_created >= 10);

  // schedule conflict refused
  r = await call("POST", `/api/ws/${W1}/groups`, T1, { name: "Clash", start_date: "2026-11-21", schedules: [{ weekday: 6, start_time: "18:00", end_time: "20:00" }] });
  assert.equal(r.status, 409); assert.equal(r.body.error, "SCHEDULE_CONFLICT");

  // cross-tenant: teacher2 cannot see teacher1's group or workspace
  r = await call("GET", `/api/ws/${W1}/groups`, T2); assert.equal(r.status, 404);
  r = await call("GET", `/api/ws/${W1}/groups/${G1}`, T2); assert.equal(r.status, 404);

  // invite flow: create invite, activate student (age 16 -> no guardian needed)
  r = await call("POST", `/api/ws/${W1}/groups/${G1}/invites`, T1, {});
  assert.equal(r.status, 201); const inviteToken = r.body.token as string;
  r = await call("GET", `/api/invites/${inviteToken}`);
  assert.equal(r.status, 200); assert.equal(r.body.group_name, "Math Sat");
  r = await call("POST", `/api/invites/${inviteToken}`, undefined, { name: "Student One", username: "stud1", password: "Pass1234!", birth_year: 2010 });
  assert.equal(r.status, 201); ST1 = r.body.token;

  // teacher creates second student directly
  r = await call("POST", `/api/ws/${W1}/groups/${G1}/students`, T1, { name: "Student Two", username: "stud2", password: "Pass1234!" });
  assert.equal(r.status, 201);

  // sessions list + mark attendance (visitor included)
  r = await call("GET", `/api/ws/${W1}/sessions?from=2026-11-21&to=2026-11-21`, T1);
  assert.equal(r.body.sessions.length, 1); sessionId = r.body.sessions[0].id;
  r = await call("GET", `/api/ws/${W1}/groups/${G1}`, T1);
  const roster = r.body.group.students as { id: string }[]; assert.equal(roster.length, 2);
  S1 = roster[0].id; const S2 = roster[1].id;
  r = await call("POST", `/api/ws/${W1}/sessions/${sessionId}/attendance`, T1, { records: [{ student_user_id: S1, status: "present" }, { student_user_id: S2, status: "absent" }] });
  assert.equal(r.status, 200);

  // editing submitted attendance without reason refused; with reason OK + audited
  r = await call("POST", `/api/ws/${W1}/sessions/${sessionId}/attendance`, T1, { records: [{ student_user_id: S2, status: "late" }] });
  assert.equal(r.status, 400); assert.equal(r.body.error, "REASON_REQUIRED");
  r = await call("POST", `/api/ws/${W1}/sessions/${sessionId}/attendance`, T1, { records: [{ student_user_id: S2, status: "late" }], reason: "حضر متأخرًا وتم التأكد" });
  assert.equal(r.status, 200);
  r = await call("GET", `/api/ws/${W1}/reports/overview`, T1);
  assert.equal(r.body.attendance_rate, 100); // present + late / eligible = 2/2

  // assessment: build, assign (snapshot), student attempts, graded server-side
  const deadline = new Date(Date.now() + 86400000).toISOString();
  r = await call("POST", `/api/ws/${W1}/assessments`, T1, { title: "Algebra Quiz", duration_minutes: 30, deadline_at: deadline, pass_score: 50,
    questions: [
      { text: "2+2?", points: 1, options: [{ text: "3" }, { text: "4", is_correct: true }] },
      { text: "3*3?", points: 1, explanation: "9", options: [{ text: "9", is_correct: true }, { text: "6" }] },
    ] });
  assert.equal(r.status, 201); const assessmentId = r.body.assessment_id;
  r = await call("POST", `/api/ws/${W1}/assessments/${assessmentId}/assign`, T1, { group_id: G1 });
  assert.equal(r.status, 201); assignmentId = r.body.assignment_id; assert.equal(r.body.students, 2);

  // student2 logs in, sees assignment, starts, answers, submits -> graded
  r = await call("POST", "/api/auth/login", undefined, { identifier: "stud2", password: "Pass1234!" });
  assert.equal(r.status, 200); ST2 = r.body.token;
  r = await call("GET", "/api/student/assessments", ST2);
  assert.equal(r.body.assignments.length, 1);
  r = await call("POST", `/api/student/assignments/${assignmentId}/start`, ST2);
  assert.equal(r.status, 200); attemptId = r.body.attempt_id;
  const qs = r.body.questions as { id: string; options: { id: string; text: string }[] }[];
  assert.ok(!JSON.stringify(qs).includes("is_correct")); // correct flags never leave the server
  const pick = (qi: number, text: string) => qs[qi].options.find((o) => o.text === text)!.id;
  r = await call("PUT", `/api/student/attempts/${attemptId}/answers`, ST2, { question_id: qs[0].id, option_id: pick(0, "4") });
  assert.equal(r.status, 200);
  r = await call("PUT", `/api/student/attempts/${attemptId}/answers`, ST2, { question_id: qs[1].id, option_id: pick(1, "6") });
  assert.equal(r.status, 200);
  r = await call("POST", `/api/student/attempts/${attemptId}/submit`, ST2);
  assert.equal(r.status, 200); assert.equal(r.body.score, 1); assert.equal(r.body.passed, true);
  // duplicate submit is idempotent
  r = await call("POST", `/api/student/attempts/${attemptId}/submit`, ST2);
  assert.equal(r.status, 200); assert.equal(r.body.already_submitted, true);

  // cross-student isolation: stud1 cannot touch stud2's attempt
  r = await call("GET", `/api/student/attempts/${attemptId}`, ST1); assert.equal(r.status, 404);

  // parent: register + link stud2 by link code, sees result + attendance, read-only
  r = await call("POST", "/api/auth/register-parent", undefined, { email: "p1@test.local", password: "Pass1234!", name: "Parent One" });
  assert.equal(r.status, 201); P1 = r.body.token;
  r = await call("GET", `/api/ws/${W1}/students`, T1);
  const linkCode = (r.body.students as { username: string; link_code: string }[]).find((s) => s.username === "stud2")!.link_code;
  r = await call("POST", "/api/parent/link", P1, { student_username: "stud2", link_code: linkCode });
  assert.equal(r.status, 201);
  r = await call("GET", "/api/parent/children", P1);
  const childId = r.body.children[0].student_user_id;
  r = await call("GET", `/api/parent/children/${childId}`, P1);
  assert.equal(r.status, 200); assert.equal(r.body.results.length, 1); assert.equal(r.body.results[0].score, 1);
  // parent cannot act as teacher
  r = await call("GET", `/api/ws/${W1}/groups`, P1); assert.equal(r.status, 404);
  // parent absence explanation reaches teacher inbox list
  r = await call("POST", "/api/parent/requests", P1, { student_user_id: childId, type: "absence_explanation", message: "كان مريضًا" });
  assert.equal(r.status, 201);
  r = await call("GET", `/api/ws/${W1}/parent-requests`, T1); assert.equal(r.body.requests.length, 1);

  // video: teacher adds YouTube link, student reports progress milestones
  r = await call("POST", `/api/ws/${W1}/videos`, T1, { title: "Revision", youtube_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", group_ids: [G1] });
  assert.equal(r.status, 201); const vid = r.body.video_id;
  r = await call("POST", `/api/ws/${W1}/videos`, T1, { title: "Bad", youtube_url: "https://evil.example/watch?v=dQw4w9WgXcQ" });
  assert.equal(r.status, 400);
  r = await call("GET", "/api/student/videos", ST2); assert.equal(r.body.videos.length, 1);
  r = await call("POST", `/api/student/videos/${vid}/progress`, ST2, { type: "progress", percent: 50, seconds: 120 });
  assert.equal(r.status, 200);
  r = await call("GET", `/api/ws/${W1}/videos`, T1); assert.equal(r.body.videos[0].progress[0].percent_max, 50);

  // notifications: student got absence + assignment notifications earlier (stud1 absent->late path notifies only on absent submit for S2)
  r = await call("GET", "/api/notifications", ST2); assert.ok(r.body.notifications.length >= 1);
});
