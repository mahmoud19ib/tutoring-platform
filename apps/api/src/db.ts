// Data-access layer (DECISIONS #16): SQLite via node:sqlite for zero-account local runs.
// The canonical production schema is PostgreSQL (supabase/migrations/). Domain logic never
// touches SQL dialects beyond this file's simple, portable statements.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE, username TEXT UNIQUE,
  password_hash TEXT NOT NULL, name TEXT NOT NULL,
  birth_year INTEGER, stage TEXT, link_code TEXT UNIQUE,
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY, owner_user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL, reminder_time TEXT NOT NULL DEFAULT '13:00',
  manual_approval INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_members (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  user_id TEXT NOT NULL REFERENCES users(id), role TEXT NOT NULL,
  UNIQUE(workspace_id, user_id, role)
);
CREATE TABLE IF NOT EXISTS groups_ (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  name TEXT NOT NULL, subject TEXT, stage TEXT, capacity INTEGER,
  start_date TEXT, end_date TEXT, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS group_schedules (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups_(id),
  weekday INTEGER NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS enrollments (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, group_id TEXT NOT NULL REFERENCES groups_(id),
  student_user_id TEXT NOT NULL REFERENCES users(id),
  home_group_id TEXT, status TEXT NOT NULL DEFAULT 'active',
  consent_status TEXT NOT NULL DEFAULT 'not_required',
  started_at TEXT NOT NULL, ended_at TEXT,
  UNIQUE(group_id, student_user_id)
);
CREATE TABLE IF NOT EXISTS lesson_sessions (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, group_id TEXT NOT NULL REFERENCES groups_(id),
  date TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled', origin TEXT NOT NULL DEFAULT 'generated',
  attendance_submitted INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES lesson_sessions(id),
  student_user_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'not_recorded',
  is_visitor INTEGER NOT NULL DEFAULT 0, note TEXT, marked_by TEXT, updated_at TEXT NOT NULL,
  UNIQUE(session_id, student_user_id)
);
CREATE TABLE IF NOT EXISTS attendance_edits (
  id TEXT PRIMARY KEY, attendance_id TEXT NOT NULL, session_id TEXT NOT NULL,
  student_user_id TEXT NOT NULL, old_status TEXT, new_status TEXT NOT NULL,
  reason TEXT NOT NULL, edited_by TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, group_id TEXT,
  kind TEXT NOT NULL DEFAULT 'student', student_user_id TEXT,
  token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL,
  max_uses INTEGER NOT NULL DEFAULT 30, uses INTEGER NOT NULL DEFAULT 0,
  revoked INTEGER NOT NULL DEFAULT 0, created_by TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS assessments (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, created_by TEXT NOT NULL,
  title TEXT NOT NULL, subject TEXT, duration_minutes REAL NOT NULL,
  deadline_at TEXT NOT NULL, pass_score REAL NOT NULL DEFAULT 50,
  show_answers INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY, assessment_id TEXT REFERENCES assessments(id),
  bank_item_id TEXT, text TEXT NOT NULL, explanation TEXT DEFAULT '',
  points REAL NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS answer_options (
  id TEXT PRIMARY KEY, question_id TEXT NOT NULL REFERENCES questions(id),
  text TEXT NOT NULL, is_correct INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS question_bank (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, text TEXT NOT NULL,
  explanation TEXT DEFAULT '', subject TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bank_options (
  id TEXT PRIMARY KEY, bank_item_id TEXT NOT NULL REFERENCES question_bank(id),
  text TEXT NOT NULL, is_correct INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS assignments (
  id TEXT PRIMARY KEY, assessment_id TEXT NOT NULL REFERENCES assessments(id),
  workspace_id TEXT NOT NULL, group_id TEXT, snapshot_json TEXT NOT NULL,
  assigned_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS assignment_students (
  assignment_id TEXT NOT NULL REFERENCES assignments(id), student_user_id TEXT NOT NULL,
  PRIMARY KEY (assignment_id, student_user_id)
);
CREATE TABLE IF NOT EXISTS attempts (
  id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL REFERENCES assignments(id),
  student_user_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'assigned',
  started_at TEXT, expires_at TEXT, submitted_at TEXT,
  score REAL, max_score REAL, passed INTEGER, expired INTEGER NOT NULL DEFAULT 0,
  UNIQUE(assignment_id, student_user_id)
);
CREATE TABLE IF NOT EXISTS attempt_answers (
  id TEXT PRIMARY KEY, attempt_id TEXT NOT NULL REFERENCES attempts(id),
  question_id TEXT NOT NULL, option_id TEXT, saved_at TEXT NOT NULL,
  UNIQUE(attempt_id, question_id)
);
CREATE TABLE IF NOT EXISTS videos (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, created_by TEXT NOT NULL,
  title TEXT NOT NULL, youtube_id TEXT NOT NULL, expires_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS video_assignments (
  id TEXT PRIMARY KEY, video_id TEXT NOT NULL REFERENCES videos(id),
  group_id TEXT, student_user_id TEXT
);
CREATE TABLE IF NOT EXISTS video_progress_events (
  id TEXT PRIMARY KEY, video_id TEXT NOT NULL, student_user_id TEXT NOT NULL,
  type TEXT NOT NULL, percent INTEGER, seconds REAL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS video_progress (
  video_id TEXT NOT NULL, student_user_id TEXT NOT NULL,
  percent_max INTEGER NOT NULL DEFAULT 0, opened_at TEXT, started_at TEXT, updated_at TEXT NOT NULL,
  PRIMARY KEY (video_id, student_user_id)
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, workspace_id TEXT,
  type TEXT NOT NULL, title TEXT NOT NULL, body TEXT DEFAULT '', link TEXT DEFAULT '',
  dedupe_key TEXT, read_at TEXT, created_at TEXT NOT NULL,
  UNIQUE(user_id, dedupe_key)
);
CREATE TABLE IF NOT EXISTS notification_outbox (
  id TEXT PRIMARY KEY, workspace_id TEXT, type TEXT NOT NULL, payload_json TEXT NOT NULL,
  run_at TEXT NOT NULL, dedupe_key TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'pending',
  processed_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS student_guardians (
  student_user_id TEXT NOT NULL, guardian_user_id TEXT NOT NULL, relation TEXT DEFAULT '',
  PRIMARY KEY (student_user_id, guardian_user_id)
);
CREATE TABLE IF NOT EXISTS guardian_consents (
  id TEXT PRIMARY KEY, student_user_id TEXT NOT NULL, guardian_user_id TEXT,
  guardian_email TEXT, scope TEXT NOT NULL DEFAULT 'platform_processing',
  status TEXT NOT NULL DEFAULT 'pending', granted_at TEXT, withdrawn_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS parent_requests (
  id TEXT PRIMARY KEY, workspace_id TEXT, guardian_user_id TEXT NOT NULL,
  student_user_id TEXT NOT NULL, session_id TEXT, type TEXT NOT NULL,
  message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY, workspace_id TEXT, actor_user_id TEXT, action TEXT NOT NULL,
  entity_type TEXT, entity_id TEXT, meta_json TEXT DEFAULT '{}', created_at TEXT NOT NULL
);
`;

export function openDb(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  try { db.exec("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0"); } catch { /* already present */ }
  return db;
}

export type Db = DatabaseSync;
export function all(db: Db, sql: string, ...params: unknown[]): Record<string, unknown>[] {
  return db.prepare(sql).all(...(params as never[])) as Record<string, unknown>[];
}
export function get(db: Db, sql: string, ...params: unknown[]): Record<string, unknown> | undefined {
  return db.prepare(sql).get(...(params as never[])) as Record<string, unknown> | undefined;
}
export function run(db: Db, sql: string, ...params: unknown[]): void {
  db.prepare(sql).run(...(params as never[]));
}
