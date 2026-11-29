import { test } from "node:test";
import assert from "node:assert/strict";
import {
  attendanceRate, generateSessionDates, gradeAttempt, parseYouTubeId,
  slotsConflict, attemptExpiresAt, canStartAttempt, weeklyActiveGroupsWithAttendance,
} from "../../../packages/shared/src/index.ts";

test("attendance rate excludes cancelled semantics: excused & not_recorded excluded, late counts as attended", () => {
  assert.equal(attendanceRate(["present", "present", "absent"]), 66.7);
  assert.equal(attendanceRate(["present", "late", "absent", "excused", "not_recorded"]), 66.7);
  assert.equal(attendanceRate(["excused", "not_recorded"]), null);
  assert.equal(attendanceRate([]), null);
});

test("session generation from recurring schedule hits only slot weekdays", () => {
  const sessions = generateSessionDates(
    [{ weekday: 6, start_time: "17:00", end_time: "19:00" }, { weekday: 2, start_time: "17:00", end_time: "19:00" }],
    "2026-11-21", "2026-11-29"); // Sat 21 Nov 2026 .. Sun 29 Nov 2026
  assert.deepEqual(sessions.map((s) => s.date), ["2026-11-21", "2026-11-24", "2026-11-28"]);
});

test("schedule conflict detection overlaps only same weekday overlapping times", () => {
  assert.equal(slotsConflict({ weekday: 6, start_time: "17:00", end_time: "19:00" }, { weekday: 6, start_time: "18:00", end_time: "20:00" }), true);
  assert.equal(slotsConflict({ weekday: 6, start_time: "17:00", end_time: "19:00" }, { weekday: 6, start_time: "19:00", end_time: "20:00" }), false);
  assert.equal(slotsConflict({ weekday: 6, start_time: "17:00", end_time: "19:00" }, { weekday: 2, start_time: "17:30", end_time: "18:30" }), false);
});

test("grading is computed from snapshot correct flags and pass threshold", () => {
  const qs = [
    { id: "q1", text: "", explanation: "", points: 2, options: [{ id: "a", text: "", is_correct: true }, { id: "b", text: "", is_correct: false }] },
    { id: "q2", text: "", explanation: "", points: 3, options: [{ id: "c", text: "", is_correct: false }, { id: "d", text: "", is_correct: true }] },
  ];
  const r = gradeAttempt(qs, { q1: "a", q2: "c" }, 50);
  assert.equal(r.score, 2); assert.equal(r.maxScore, 5); assert.equal(r.passed, false);
  assert.equal(gradeAttempt(qs, { q1: "a", q2: "d" }, 50).passed, true);
});

test("timer: expiry = start + full duration; start blocked after deadline", () => {
  assert.equal(attemptExpiresAt("2026-11-23T10:00:00.000Z", 30), "2026-11-23T10:30:00.000Z");
  assert.equal(canStartAttempt("2026-11-23T10:00:00Z", "2026-11-23T09:00:00Z"), false);
  assert.equal(canStartAttempt("2026-11-23T08:00:00Z", "2026-11-23T09:00:00Z"), true);
});

test("youtube id parsing accepts real forms and rejects junk", () => {
  assert.equal(parseYouTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(parseYouTubeId("https://youtu.be/dQw4w9WgXcQ?si=x"), "dQw4w9WgXcQ");
  assert.equal(parseYouTubeId("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(parseYouTubeId("https://evil.example/watch?v=dQw4w9WgXcQ"), null);
  assert.equal(parseYouTubeId("not a url"), null);
});

test("north star counts distinct groups with conducted+submitted attendance in week", () => {
  const n = weeklyActiveGroupsWithAttendance([
    { group_id: "g1", date: "2026-11-23", status: "conducted", attendance_submitted: true },
    { group_id: "g1", date: "2026-11-25", status: "conducted", attendance_submitted: true },
    { group_id: "g2", date: "2026-11-24", status: "conducted", attendance_submitted: false },
    { group_id: "g3", date: "2026-11-24", status: "cancelled", attendance_submitted: true },
  ], "2026-11-23", "2026-11-29");
  assert.equal(n, 1);
});
