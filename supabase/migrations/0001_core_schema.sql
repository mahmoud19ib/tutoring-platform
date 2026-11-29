-- ============================================================================
-- 0001_core_schema.sql — Private Tutoring SaaS Platform, core schema
-- ----------------------------------------------------------------------------
-- PLAIN PostgreSQL DDL. Must run unchanged on vanilla PostgreSQL (>= 14) AND
-- on Supabase. No Supabase-only syntax, no auth.* references, no RLS here
-- (RLS lives in 0002_rls_policies.sql, the clearly-marked Supabase-only layer).
--
-- DESIGN DECISIONS
-- * Primary keys: uuid on EVERY table, DEFAULT gen_random_uuid() (pgcrypto).
--   Rationale: no sequential id leaks tenant size / invites enumeration, ids
--   are safe to expose in URLs across tenants, and client-generated ids stay
--   collision-free. Join tables also carry a uuid PK plus a UNIQUE constraint
--   on the natural key.
-- * Enums: CHECK constraints on text columns, NOT pg enum types.
--   Rationale: portable to the SQLite local-dev mirror, extending a value set
--   is a simple CHECK replacement, and values stay readable in raw SQL.
-- * Every tenant-owned table carries workspace_id uuid NOT NULL -> workspaces.
--   Composite indexes are TENANT-FIRST: (workspace_id, ...).
-- * Timestamps: timestamptz. created_at/updated_at on every mutable table;
--   append-only tables (events, edits, audit) have created_at only.
--   updated_at is maintained by the repository/data-access layer (portable);
--   no trigger is assumed by this migration.
-- * Enrollments / memberships / sessions are NEVER hard-deleted in normal
--   operation: they close via status + ended_at / cancelled_at.
-- * Tokens (invitations, sessions) are stored HASHED ONLY (token_hash).
-- * Money (subscriptions stub): integer minor units + char(3) currency.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- IDENTITY (global, not tenant-owned)
-- ----------------------------------------------------------------------------

CREATE TABLE users (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email         text,
    username      text,
    password_hash text NOT NULL,
    display_name  text NOT NULL,
    phone         text,
    date_of_birth date,  -- needed for the under-15 guardian-consent rule
    is_active     boolean NOT NULL DEFAULT true,
    last_login_at timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT users_email_or_username_present
        CHECK (email IS NOT NULL OR username IS NOT NULL),
    CONSTRAINT users_email_format CHECK (email IS NULL OR email LIKE '%@%')
);
CREATE UNIQUE INDEX users_email_unique
    ON users (lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX users_username_unique
    ON users (lower(username)) WHERE username IS NOT NULL;

CREATE TABLE auth_sessions (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash   text NOT NULL,  -- refresh token, hashed only
    device_label text,
    expires_at   timestamptz NOT NULL,
    revoked_at   timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT auth_sessions_token_hash_unique UNIQUE (token_hash)
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id, expires_at);

-- ----------------------------------------------------------------------------
-- TENANCY
-- ----------------------------------------------------------------------------

CREATE TABLE workspaces (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id uuid NOT NULL REFERENCES users (id),
    name       text NOT NULL,
    slug       text NOT NULL,
    timezone   text NOT NULL DEFAULT 'Africa/Cairo',  -- IANA name
    -- settings keys (documented, validated in the service layer):
    --   lesson_reminder_time  "HH:MM" local time for day-before reminders
    --   default_session_duration_minutes  integer
    settings   jsonb NOT NULL DEFAULT '{}'::jsonb,
    status     text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'suspended', 'archived')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT workspaces_slug_unique UNIQUE (slug)
);
CREATE INDEX workspaces_owner_idx ON workspaces (owner_user_id);

-- Roles are PER WORKSPACE. There is deliberately no role column on users.
CREATE TABLE workspace_members (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role         text NOT NULL
        CHECK (role IN ('teacher', 'student', 'parent')),
    status       text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'inactive', 'removed')),
    joined_at    timestamptz NOT NULL DEFAULT now(),
    left_at      timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT workspace_members_unique UNIQUE (workspace_id, user_id, role)
);
CREATE INDEX workspace_members_user_idx
    ON workspace_members (user_id, workspace_id);
CREATE INDEX workspace_members_workspace_role_idx
    ON workspace_members (workspace_id, role, status);

-- Teaching enrolment history. Separate from membership. NEVER hard-delete:
-- close with status + ended_at.
CREATE TABLE enrollments (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    student_user_id uuid NOT NULL REFERENCES users (id),
    status       text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'paused', 'completed', 'withdrawn')),
    enrolled_at  timestamptz NOT NULL DEFAULT now(),
    ended_at     timestamptz,
    end_reason   text,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT enrollments_ended_after_start
        CHECK (ended_at IS NULL OR ended_at >= enrolled_at)
);
CREATE INDEX enrollments_workspace_student_idx
    ON enrollments (workspace_id, student_user_id, status);
CREATE INDEX enrollments_workspace_status_idx
    ON enrollments (workspace_id, status, enrolled_at);

-- ----------------------------------------------------------------------------
-- GUARDIANS & CONSENT
-- ----------------------------------------------------------------------------

CREATE TABLE student_guardians (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    student_user_id uuid NOT NULL REFERENCES users (id),
    guardian_user_id uuid NOT NULL REFERENCES users (id),
    relationship text,  -- e.g. father / mother / other (free text, optional)
    is_primary   boolean NOT NULL DEFAULT false,
    status       text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'removed')),
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT student_guardians_unique
        UNIQUE (workspace_id, student_user_id, guardian_user_id),
    CONSTRAINT student_guardians_not_self
        CHECK (student_user_id <> guardian_user_id)
);
CREATE INDEX student_guardians_guardian_idx
    ON student_guardians (workspace_id, guardian_user_id, status);
CREATE INDEX student_guardians_student_idx
    ON student_guardians (workspace_id, student_user_id, status);

-- Required for students under 15. One row per consent grant/withdrawal event;
-- the latest row per (workspace, student, guardian) is the current state.
CREATE TABLE guardian_consents (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    student_user_id uuid NOT NULL REFERENCES users (id),
    guardian_user_id uuid NOT NULL REFERENCES users (id),
    consent_type text NOT NULL DEFAULT 'data_processing'
        CHECK (consent_type IN ('data_processing', 'communications', 'media')),
    status       text NOT NULL
        CHECK (status IN ('granted', 'withdrawn', 'pending')),
    granted_at   timestamptz,
    withdrawn_at timestamptz,
    evidence_note text,  -- how consent was captured; no document blobs here
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX guardian_consents_lookup_idx
    ON guardian_consents (workspace_id, student_user_id, consent_type, created_at DESC);

-- ----------------------------------------------------------------------------
-- INVITATIONS — hashed token, expiry, revocable, max uses, optional approval
-- ----------------------------------------------------------------------------

CREATE TABLE invitations (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    token_hash   text NOT NULL,  -- SHA-256 of the delivered token; plaintext never stored
    invited_role text NOT NULL
        CHECK (invited_role IN ('teacher', 'student', 'parent')),
    -- Optional targeting: an invitation may be addressed to an email / phone,
    -- and/or pre-linked to a student (parent invitations).
    invited_email text,
    invited_phone text,
    linked_student_user_id uuid REFERENCES users (id),
    requires_approval boolean NOT NULL DEFAULT false,
    approval_status text NOT NULL DEFAULT 'not_required'
        CHECK (approval_status IN ('not_required', 'pending', 'approved', 'rejected')),
    approved_by_user_id uuid REFERENCES users (id),
    max_uses     integer NOT NULL DEFAULT 1 CHECK (max_uses >= 1),
    uses_count   integer NOT NULL DEFAULT 0 CHECK (uses_count >= 0),
    expires_at   timestamptz NOT NULL,
    revoked_at   timestamptz,
    created_by_user_id uuid NOT NULL REFERENCES users (id),
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT invitations_token_hash_unique UNIQUE (token_hash),
    CONSTRAINT invitations_uses_within_max CHECK (uses_count <= max_uses)
);
CREATE INDEX invitations_workspace_idx
    ON invitations (workspace_id, invited_role, expires_at);
CREATE INDEX invitations_email_idx
    ON invitations (lower(invited_email)) WHERE invited_email IS NOT NULL;

CREATE TABLE invitation_acceptances (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id   uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    invitation_id  uuid NOT NULL REFERENCES invitations (id) ON DELETE CASCADE,
    accepted_by_user_id uuid NOT NULL REFERENCES users (id),
    accepted_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT invitation_acceptances_unique UNIQUE (invitation_id, accepted_by_user_id)
);
CREATE INDEX invitation_acceptances_invitation_idx
    ON invitation_acceptances (workspace_id, invitation_id);

-- ----------------------------------------------------------------------------
-- GROUPS & MEMBERSHIP
-- ----------------------------------------------------------------------------

CREATE TABLE tutoring_groups (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    teacher_user_id uuid NOT NULL REFERENCES users (id),
    name         text NOT NULL,
    description  text,
    status       text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived')),
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tutoring_groups_workspace_idx
    ON tutoring_groups (workspace_id, status, name);

-- Group membership history. NEVER hard-delete: close with status + left_at.
CREATE TABLE group_members (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    group_id     uuid NOT NULL REFERENCES tutoring_groups (id) ON DELETE CASCADE,
    student_user_id uuid NOT NULL REFERENCES users (id),
    status       text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'left', 'completed')),
    joined_at    timestamptz NOT NULL DEFAULT now(),
    left_at      timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT group_members_unique UNIQUE (group_id, student_user_id, joined_at)
);
CREATE INDEX group_members_group_idx
    ON group_members (workspace_id, group_id, status);
CREATE INDEX group_members_student_idx
    ON group_members (workspace_id, student_user_id, status);
-- At most one ACTIVE membership per student per group (history rows may repeat).
CREATE UNIQUE INDEX group_members_one_active
    ON group_members (group_id, student_user_id) WHERE status = 'active';

-- ----------------------------------------------------------------------------
-- SCHEDULING — recurring weekly rules + one row per occurrence
-- ----------------------------------------------------------------------------

CREATE TABLE group_schedules (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    group_id     uuid NOT NULL REFERENCES tutoring_groups (id) ON DELETE CASCADE,
    weekday      smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),  -- 0=Sunday
    start_time   time NOT NULL,
    end_time     time NOT NULL,
    timezone     text NOT NULL,  -- IANA name; copied from workspace by default
    effective_from date NOT NULL,
    effective_to   date,
    is_active    boolean NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT group_schedules_time_order CHECK (end_time > start_time),
    CONSTRAINT group_schedules_effective_order
        CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX group_schedules_group_idx
    ON group_schedules (workspace_id, group_id, is_active, weekday);

CREATE TABLE lesson_sessions (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    group_id     uuid NOT NULL REFERENCES tutoring_groups (id) ON DELETE CASCADE,
    group_schedule_id uuid REFERENCES group_schedules (id) ON DELETE SET NULL,
    scheduled_date date NOT NULL,
    starts_at    timestamptz NOT NULL,
    ends_at      timestamptz NOT NULL,
    status       text NOT NULL DEFAULT 'scheduled'
        CHECK (status IN ('scheduled', 'held', 'cancelled', 'postponed')),
    is_makeup    boolean NOT NULL DEFAULT false,
    -- Postpone chain: original -> replacement (both directions kept).
    rescheduled_from_session_id uuid REFERENCES lesson_sessions (id) ON DELETE SET NULL,
    rescheduled_to_session_id   uuid REFERENCES lesson_sessions (id) ON DELETE SET NULL,
    cancelled_at timestamptz,
    cancellation_reason text,
    topic        text,
    notes        text,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT lesson_sessions_time_order CHECK (ends_at > starts_at),
    CONSTRAINT lesson_sessions_cancelled_needs_ts
        CHECK (status <> 'cancelled' OR cancelled_at IS NOT NULL)
);
-- Idempotent occurrence generation: one session per rule per date.
CREATE UNIQUE INDEX lesson_sessions_rule_date_unique
    ON lesson_sessions (group_schedule_id, scheduled_date)
    WHERE group_schedule_id IS NOT NULL;
CREATE INDEX lesson_sessions_group_time_idx
    ON lesson_sessions (workspace_id, group_id, starts_at);
CREATE INDEX lesson_sessions_workspace_time_idx
    ON lesson_sessions (workspace_id, starts_at, status);

-- ----------------------------------------------------------------------------
-- ATTENDANCE
-- ----------------------------------------------------------------------------

CREATE TABLE attendance_records (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    session_id   uuid NOT NULL REFERENCES lesson_sessions (id) ON DELETE CASCADE,
    group_id     uuid NOT NULL REFERENCES tutoring_groups (id) ON DELETE CASCADE,
    student_user_id uuid NOT NULL REFERENCES users (id),
    status       text NOT NULL DEFAULT 'not_recorded'
        CHECK (status IN ('present', 'absent', 'late', 'excused', 'not_recorded')),
    -- Make-up attendance: recorded in the group actually attended (group_id);
    -- home_group_id points at the group the student belongs to / missed.
    is_makeup    boolean NOT NULL DEFAULT false,
    home_group_id uuid REFERENCES tutoring_groups (id) ON DELETE SET NULL,
    late_minutes integer CHECK (late_minutes IS NULL OR late_minutes >= 0),
    recorded_by_user_id uuid REFERENCES users (id),
    recorded_at  timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT attendance_records_unique UNIQUE (session_id, student_user_id),
    CONSTRAINT attendance_makeup_needs_home
        CHECK (is_makeup = false OR home_group_id IS NOT NULL)
);
CREATE INDEX attendance_records_student_idx
    ON attendance_records (workspace_id, student_user_id, session_id);
CREATE INDEX attendance_records_group_idx
    ON attendance_records (workspace_id, group_id, status);

-- Append-only edit history. A reason is REQUIRED for every edit.
CREATE TABLE attendance_edits (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    attendance_record_id uuid NOT NULL REFERENCES attendance_records (id) ON DELETE CASCADE,
    previous_status text NOT NULL
        CHECK (previous_status IN ('present', 'absent', 'late', 'excused', 'not_recorded')),
    new_status   text NOT NULL
        CHECK (new_status IN ('present', 'absent', 'late', 'excused', 'not_recorded')),
    reason       text NOT NULL CHECK (length(btrim(reason)) > 0),
    edited_by_user_id uuid NOT NULL REFERENCES users (id),
    correction_request_id uuid,  -- FK added after attendance_correction_requests exists
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attendance_edits_record_idx
    ON attendance_edits (workspace_id, attendance_record_id, created_at);

CREATE TABLE absence_explanations (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    attendance_record_id uuid NOT NULL REFERENCES attendance_records (id) ON DELETE CASCADE,
    submitted_by_user_id uuid NOT NULL REFERENCES users (id),  -- student or guardian
    explanation  text NOT NULL CHECK (length(btrim(explanation)) > 0),
    status       text NOT NULL DEFAULT 'submitted'
        CHECK (status IN ('submitted', 'acknowledged', 'accepted', 'rejected')),
    reviewed_by_user_id uuid REFERENCES users (id),
    reviewed_at  timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX absence_explanations_record_idx
    ON absence_explanations (workspace_id, attendance_record_id, status);

CREATE TABLE attendance_correction_requests (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    attendance_record_id uuid NOT NULL REFERENCES attendance_records (id) ON DELETE CASCADE,
    requested_by_user_id uuid NOT NULL REFERENCES users (id),  -- student or guardian
    requested_status text NOT NULL
        CHECK (requested_status IN ('present', 'absent', 'late', 'excused')),
    reason       text NOT NULL CHECK (length(btrim(reason)) > 0),
    status       text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),
    decided_by_user_id uuid REFERENCES users (id),
    decided_at   timestamptz,
    decision_note text,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attendance_correction_requests_idx
    ON attendance_correction_requests (workspace_id, attendance_record_id, status);

ALTER TABLE attendance_edits
    ADD CONSTRAINT attendance_edits_correction_request_fk
    FOREIGN KEY (correction_request_id)
    REFERENCES attendance_correction_requests (id) ON DELETE SET NULL;

-- ----------------------------------------------------------------------------
-- ASSESSMENTS — authoring, version snapshots, assignments, server-timed attempts
-- ----------------------------------------------------------------------------

CREATE TABLE assessments (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    created_by_user_id uuid NOT NULL REFERENCES users (id),
    title        text NOT NULL,
    description  text,
    status       text NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'published', 'archived')),
    current_version integer NOT NULL DEFAULT 0 CHECK (current_version >= 0),
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assessments_workspace_idx
    ON assessments (workspace_id, status, created_at DESC);

CREATE TABLE assessment_questions (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    assessment_id uuid NOT NULL REFERENCES assessments (id) ON DELETE CASCADE,
    -- Stable key used inside version snapshots and by attempt_answers, so
    -- answers survive later authoring edits/reordering.
    question_key text NOT NULL,
    question_type text NOT NULL
        CHECK (question_type IN ('multiple_choice', 'true_false', 'short_text', 'numeric')),
    prompt       text NOT NULL,
    position     integer NOT NULL CHECK (position >= 0),
    max_marks    numeric(8,2) NOT NULL DEFAULT 1 CHECK (max_marks > 0),
    expected_answer text,  -- for short_text / numeric auto-grading; null = manual
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT assessment_questions_key_unique UNIQUE (assessment_id, question_key),
    CONSTRAINT assessment_questions_position_unique UNIQUE (assessment_id, position)
);
CREATE INDEX assessment_questions_assessment_idx
    ON assessment_questions (workspace_id, assessment_id, position);

CREATE TABLE answer_options (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    question_id  uuid NOT NULL REFERENCES assessment_questions (id) ON DELETE CASCADE,
    option_key   text NOT NULL,
    label        text NOT NULL,
    position     integer NOT NULL CHECK (position >= 0),
    is_correct   boolean NOT NULL DEFAULT false,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT answer_options_key_unique UNIQUE (question_id, option_key)
);
CREATE INDEX answer_options_question_idx
    ON answer_options (workspace_id, question_id, position);

-- Immutable published snapshot. Attempts grade against THIS, never live rows.
CREATE TABLE assessment_versions (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    assessment_id uuid NOT NULL REFERENCES assessments (id) ON DELETE CASCADE,
    version_number integer NOT NULL CHECK (version_number >= 1),
    -- Full snapshot: title, questions[], options[], max_marks, marking rules.
    snapshot     jsonb NOT NULL,
    total_marks  numeric(8,2) NOT NULL CHECK (total_marks >= 0),
    published_by_user_id uuid NOT NULL REFERENCES users (id),
    published_at timestamptz NOT NULL DEFAULT now(),
    created_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT assessment_versions_unique UNIQUE (assessment_id, version_number)
);
CREATE INDEX assessment_versions_assessment_idx
    ON assessment_versions (workspace_id, assessment_id, version_number DESC);

CREATE TABLE assessment_assignments (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    assessment_id uuid NOT NULL REFERENCES assessments (id) ON DELETE CASCADE,
    assessment_version_id uuid NOT NULL REFERENCES assessment_versions (id),
    group_id     uuid REFERENCES tutoring_groups (id) ON DELETE SET NULL,  -- origin only; targets are snapshotted below
    title        text,
    available_from timestamptz,
    due_at       timestamptz,
    duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds > 0),
    assigned_by_user_id uuid NOT NULL REFERENCES users (id),
    status       text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'closed', 'cancelled')),
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT assessment_assignments_window
        CHECK (due_at IS NULL OR available_from IS NULL OR due_at > available_from)
);
CREATE INDEX assessment_assignments_workspace_idx
    ON assessment_assignments (workspace_id, assessment_id, status);

-- Snapshot of target students AT ASSIGNMENT TIME. Later group/workspace
-- changes never add or remove rows here.
CREATE TABLE assessment_assignment_students (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    assignment_id uuid NOT NULL REFERENCES assessment_assignments (id) ON DELETE CASCADE,
    student_user_id uuid NOT NULL REFERENCES users (id),
    created_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT assessment_assignment_students_unique
        UNIQUE (assignment_id, student_user_id)
);
CREATE INDEX assessment_assignment_students_student_idx
    ON assessment_assignment_students (workspace_id, student_user_id, assignment_id);

CREATE TABLE assessment_attempts (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    assignment_id uuid NOT NULL REFERENCES assessment_assignments (id) ON DELETE CASCADE,
    assessment_version_id uuid NOT NULL REFERENCES assessment_versions (id),
    student_user_id uuid NOT NULL REFERENCES users (id),
    status       text NOT NULL DEFAULT 'assigned'
        CHECK (status IN ('assigned', 'viewed', 'started', 'in_progress',
                           'submitted', 'graded', 'overdue_expired')),
    -- Timing is SERVER-OWNED: set by the API, never trusted from the client.
    started_at   timestamptz,
    deadline_at  timestamptz,  -- = started_at + duration_seconds at start time
    duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds > 0),
    submitted_at timestamptz,
    graded_at    timestamptz,
    graded_by_user_id uuid REFERENCES users (id),
    score_marks  numeric(8,2) CHECK (score_marks IS NULL OR score_marks >= 0),
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT assessment_attempts_unique UNIQUE (assignment_id, student_user_id),
    CONSTRAINT assessment_attempts_deadline_after_start
        CHECK (deadline_at IS NULL OR started_at IS NULL OR deadline_at >= started_at),
    CONSTRAINT assessment_attempts_submitted_needs_ts
        CHECK (status NOT IN ('submitted', 'graded') OR submitted_at IS NOT NULL)
);
CREATE INDEX assessment_attempts_student_idx
    ON assessment_attempts (workspace_id, student_user_id, status);
CREATE INDEX assessment_attempts_assignment_idx
    ON assessment_attempts (workspace_id, assignment_id, status);
CREATE INDEX assessment_attempts_deadline_idx
    ON assessment_attempts (deadline_at) WHERE status IN ('started', 'in_progress');

CREATE TABLE attempt_answers (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    attempt_id   uuid NOT NULL REFERENCES assessment_attempts (id) ON DELETE CASCADE,
    -- References the SNAPSHOT's question, so authoring edits cannot break it.
    snapshot_question_key text NOT NULL,
    selected_option_key text,
    answer_text  text,
    awarded_marks numeric(8,2) CHECK (awarded_marks IS NULL OR awarded_marks >= 0),
    grader_note  text,
    answered_at  timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT attempt_answers_unique UNIQUE (attempt_id, snapshot_question_key)
);
CREATE INDEX attempt_answers_attempt_idx
    ON attempt_answers (workspace_id, attempt_id);

-- ----------------------------------------------------------------------------
-- VIDEOS — YouTube-backed, assigned, append-only progress events
-- ----------------------------------------------------------------------------

CREATE TABLE videos (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    created_by_user_id uuid NOT NULL REFERENCES users (id),
    provider     text NOT NULL DEFAULT 'youtube' CHECK (provider IN ('youtube')),
    external_id  text NOT NULL,  -- YouTube video id
    external_url text NOT NULL,
    title        text NOT NULL,
    description  text,
    duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
    expires_at   timestamptz,  -- optional time-boxing for unlisted content
    status       text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived')),
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT videos_external_unique UNIQUE (workspace_id, provider, external_id)
);
CREATE INDEX videos_workspace_idx ON videos (workspace_id, status, created_at DESC);

CREATE TABLE video_assignments (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    video_id     uuid NOT NULL REFERENCES videos (id) ON DELETE CASCADE,
    group_id     uuid REFERENCES tutoring_groups (id) ON DELETE SET NULL,  -- origin only
    assigned_by_user_id uuid NOT NULL REFERENCES users (id),
    available_from timestamptz,
    due_at       timestamptz,
    status       text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'closed', 'cancelled')),
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX video_assignments_workspace_idx
    ON video_assignments (workspace_id, video_id, status);

CREATE TABLE video_assignment_students (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    assignment_id uuid NOT NULL REFERENCES video_assignments (id) ON DELETE CASCADE,
    student_user_id uuid NOT NULL REFERENCES users (id),
    created_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT video_assignment_students_unique UNIQUE (assignment_id, student_user_id)
);
CREATE INDEX video_assignment_students_student_idx
    ON video_assignment_students (workspace_id, student_user_id, assignment_id);

-- Append-only. Completion is DERIVED from events, never a client-set flag.
CREATE TABLE video_progress_events (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    assignment_id uuid REFERENCES video_assignments (id) ON DELETE SET NULL,
    video_id     uuid NOT NULL REFERENCES videos (id) ON DELETE CASCADE,
    student_user_id uuid NOT NULL REFERENCES users (id),
    event_type   text NOT NULL
        CHECK (event_type IN ('opened', 'started', 'progress_25', 'progress_50',
                              'progress_75', 'progress_100', 'completed')),
    playback_seconds integer CHECK (playback_seconds IS NULL OR playback_seconds >= 0),
    position_seconds integer CHECK (position_seconds IS NULL OR position_seconds >= 0),
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX video_progress_events_student_video_idx
    ON video_progress_events (workspace_id, student_user_id, video_id, created_at);
CREATE INDEX video_progress_events_assignment_idx
    ON video_progress_events (workspace_id, assignment_id, event_type);

-- ----------------------------------------------------------------------------
-- NOTIFICATIONS — inbox is the official record; outbox drives delivery
-- ----------------------------------------------------------------------------

CREATE TABLE notifications (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    recipient_user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    type         text NOT NULL,  -- e.g. lesson_reminder, session_cancelled,
                                 -- assessment_assigned, video_assigned,
                                 -- attendance_correction_decided (validated in service)
    title        text NOT NULL,
    body         text,
    entity_type  text,  -- e.g. lesson_session, assessment_assignment, video_assignment
    entity_id    uuid,
    read_at      timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_inbox_idx
    ON notifications (workspace_id, recipient_user_id, created_at DESC);
CREATE INDEX notifications_unread_idx
    ON notifications (workspace_id, recipient_user_id) WHERE read_at IS NULL;

CREATE TABLE notification_outbox (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    notification_id uuid REFERENCES notifications (id) ON DELETE CASCADE,
    recipient_user_id uuid NOT NULL REFERENCES users (id),
    channel      text NOT NULL DEFAULT 'push'
        CHECK (channel IN ('push', 'email', 'sms')),
    -- Idempotent enqueueing: e.g. 'lesson-reminder:<session_id>:<user_id>'.
    dedupe_key   text NOT NULL,
    scheduled_for timestamptz NOT NULL DEFAULT now(),
    status       text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'cancelled')),
    attempts     integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    last_error   text,
    sent_at      timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT notification_outbox_dedupe_unique UNIQUE (dedupe_key)
);
CREATE INDEX notification_outbox_due_idx
    ON notification_outbox (status, scheduled_for) WHERE status = 'pending';
CREATE INDEX notification_outbox_workspace_idx
    ON notification_outbox (workspace_id, recipient_user_id, scheduled_for);

-- ----------------------------------------------------------------------------
-- AUDIT — append-only at the application level (no update/delete code paths)
-- ----------------------------------------------------------------------------

CREATE TABLE audit_logs (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid REFERENCES workspaces (id) ON DELETE SET NULL,  -- null = global/auth event
    actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
    action       text NOT NULL,  -- e.g. attendance.edited, invitation.revoked
    entity_type  text NOT NULL,
    entity_id    uuid,
    -- JSONB diff/context. NEVER passwords, tokens, or full personal records.
    metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
    ip_address   inet,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_workspace_time_idx
    ON audit_logs (workspace_id, created_at DESC);
CREATE INDEX audit_logs_entity_idx
    ON audit_logs (entity_type, entity_id, created_at DESC);
CREATE INDEX audit_logs_actor_idx
    ON audit_logs (actor_user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- SUBSCRIPTIONS — STUB for Phase 4 only. No payment logic in the MVP.
-- Exists now so tenant/billing joins never need a retrofit later.
-- ----------------------------------------------------------------------------

CREATE TABLE subscriptions (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    plan_code    text NOT NULL DEFAULT 'free',
    status       text NOT NULL DEFAULT 'trialing'
        CHECK (status IN ('trialing', 'active', 'past_due', 'cancelled', 'expired')),
    amount_minor integer CHECK (amount_minor IS NULL OR amount_minor >= 0),  -- minor units, never float
    currency     char(3),
    current_period_start timestamptz,
    current_period_end   timestamptz,
    external_reference text,  -- future payment-provider reference; unused in MVP
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX subscriptions_workspace_idx
    ON subscriptions (workspace_id, status);
