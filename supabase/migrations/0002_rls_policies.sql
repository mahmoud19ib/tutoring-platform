-- ============================================================================
-- 0002_rls_policies.sql — SUPABASE-ONLY LAYER. DO NOT RUN ON VANILLA POSTGRES.
-- ----------------------------------------------------------------------------
-- This file depends on Supabase conventions:
--   * auth.uid()                       (Supabase Auth JWT subject)
--   * the `authenticated` / `service_role` database roles
--   * the request-scoped GUC `app.user_id`, which the API sets per connection/
--     transaction when it uses its OWN auth module (see "identity bridge").
--
-- *** THE APPLICATION DOES NOT DEPEND ON THIS FILE FOR SAFETY. ***
-- The API enforces tenant checks server-side on EVERY request: it verifies an
-- active workspace_members row for (user, workspace) and the role on that row
-- before touching any data (see docs/ARCHITECTURE.md §2.2, §12). The platform
-- is safe on plain PostgreSQL with RLS disabled. RLS here is defence in depth:
-- it protects against API bugs and against any direct PostgREST / SQL access
-- using an end-user JWT.
--
-- IDENTITY BRIDGE (pick one, document the choice in deployment config):
--   A) Supabase Auth issues the JWT and public.users.id = auth.users.id,
--      so auth.uid() IS the app user id.
--   B) The API's own auth module issues sessions; the API connects as
--      service_role (bypasses RLS, still enforces checks in code) and sets
--      `SET LOCAL app.user_id = '<uuid>'` for any end-user-scoped connection.
-- current_app_user_id() below supports both: JWT claim first, GUC second.
--
-- POLICY SHAPE
--   * Tenant tables: access iff is_workspace_member(workspace_id) — plus, for
--     sensitive child data, the narrower helpers where noted.
--   * Writes from end users are deliberately narrow; most mutations are
--     expected through the API (service_role bypasses RLS). Policies grant
--     authenticated users SELECT/INSERT/UPDATE only where a direct client
--     read/write is part of the design (inbox reads, progress events).
--   * audit_logs: end users get NO access. service_role: insert + select only
--     (append-only intent; no update/delete policy exists for any role).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helper functions
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
    SELECT COALESCE(
        NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid,
        NULLIF(current_setting('app.user_id', true), '')::uuid
    );
$$;

-- Membership check: the single concept every tenant policy is keyed on.
CREATE OR REPLACE FUNCTION public.is_workspace_member(p_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.workspace_members m
        WHERE m.workspace_id = p_workspace_id
          AND m.user_id = public.current_app_user_id()
          AND m.status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION public.workspace_member_role(p_workspace_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT m.role
    FROM public.workspace_members m
    WHERE m.workspace_id = p_workspace_id
      AND m.user_id = public.current_app_user_id()
      AND m.status = 'active'
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_workspace_teacher(p_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$ SELECT public.workspace_member_role(p_workspace_id) = 'teacher'; $$;

-- True when the current user is the student themselves, a linked guardian of
-- the student in this workspace, or the workspace teacher.
CREATE OR REPLACE FUNCTION public.can_view_student(
    p_workspace_id uuid, p_student_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT public.is_workspace_teacher(p_workspace_id)
        OR p_student_user_id = public.current_app_user_id()
        OR EXISTS (
            SELECT 1
            FROM public.student_guardians g
            WHERE g.workspace_id = p_workspace_id
              AND g.student_user_id = p_student_user_id
              AND g.guardian_user_id = public.current_app_user_id()
              AND g.status = 'active'
        );
$$;

-- ----------------------------------------------------------------------------
-- Enable RLS on every table from 0001
-- ----------------------------------------------------------------------------

ALTER TABLE users                          ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces                     ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_members              ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollments                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_guardians              ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardian_consents              ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitation_acceptances         ENABLE ROW LEVEL SECURITY;
ALTER TABLE tutoring_groups                ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_members                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_schedules                ENABLE ROW LEVEL SECURITY;
ALTER TABLE lesson_sessions                ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_records             ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_edits               ENABLE ROW LEVEL SECURITY;
ALTER TABLE absence_explanations           ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_correction_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessments                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_questions           ENABLE ROW LEVEL SECURITY;
ALTER TABLE answer_options                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_versions            ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_assignments         ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_assignment_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_attempts            ENABLE ROW LEVEL SECURITY;
ALTER TABLE attempt_answers                ENABLE ROW LEVEL SECURITY;
ALTER TABLE videos                         ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_assignments              ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_assignment_students      ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_progress_events          ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_outbox            ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs                     ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions                  ENABLE ROW LEVEL SECURITY;

-- Note: with RLS enabled and no policy for a role, that role is DENIED.
-- service_role bypasses RLS in Supabase by design — that is the API's path,
-- and the API re-implements every check below in code.

-- ----------------------------------------------------------------------------
-- Identity tables
-- ----------------------------------------------------------------------------

-- A user can read/update their own identity row only.
CREATE POLICY users_self_select ON users
    FOR SELECT TO authenticated
    USING (id = public.current_app_user_id());
CREATE POLICY users_self_update ON users
    FOR UPDATE TO authenticated
    USING (id = public.current_app_user_id())
    WITH CHECK (id = public.current_app_user_id());

-- Sessions are never exposed to end-user roles (API/service_role only).
-- (No policy for `authenticated` = denied.)

-- ----------------------------------------------------------------------------
-- Tenancy
-- ----------------------------------------------------------------------------

CREATE POLICY workspaces_member_select ON workspaces
    FOR SELECT TO authenticated
    USING (public.is_workspace_member(id) OR owner_user_id = public.current_app_user_id());

CREATE POLICY workspace_members_member_select ON workspace_members
    FOR SELECT TO authenticated
    USING (public.is_workspace_member(workspace_id));

CREATE POLICY enrollments_view ON enrollments
    FOR SELECT TO authenticated
    USING (public.can_view_student(workspace_id, student_user_id));

CREATE POLICY student_guardians_view ON student_guardians
    FOR SELECT TO authenticated
    USING (public.can_view_student(workspace_id, student_user_id));

CREATE POLICY guardian_consents_view ON guardian_consents
    FOR SELECT TO authenticated
    USING (public.can_view_student(workspace_id, student_user_id));

-- Invitations contain token hashes: teachers of the workspace only.
CREATE POLICY invitations_teacher_select ON invitations
    FOR SELECT TO authenticated
    USING (public.is_workspace_teacher(workspace_id));
CREATE POLICY invitation_acceptances_teacher_select ON invitation_acceptances
    FOR SELECT TO authenticated
    USING (public.is_workspace_teacher(workspace_id));

-- ----------------------------------------------------------------------------
-- Groups & scheduling — members may read; writes go through the API.
-- ----------------------------------------------------------------------------

CREATE POLICY tutoring_groups_member_select ON tutoring_groups
    FOR SELECT TO authenticated
    USING (public.is_workspace_member(workspace_id));

CREATE POLICY group_members_view ON group_members
    FOR SELECT TO authenticated
    USING (public.can_view_student(workspace_id, student_user_id)
           OR public.is_workspace_teacher(workspace_id));

CREATE POLICY group_schedules_member_select ON group_schedules
    FOR SELECT TO authenticated
    USING (public.is_workspace_member(workspace_id));

CREATE POLICY lesson_sessions_member_select ON lesson_sessions
    FOR SELECT TO authenticated
    USING (public.is_workspace_member(workspace_id));

-- ----------------------------------------------------------------------------
-- Attendance — student/guardian see the student's rows; teacher sees all
-- in the workspace. Edits history follows the same rule.
-- ----------------------------------------------------------------------------

CREATE POLICY attendance_records_view ON attendance_records
    FOR SELECT TO authenticated
    USING (public.can_view_student(workspace_id, student_user_id));

CREATE POLICY attendance_edits_view ON attendance_edits
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.attendance_records r
        WHERE r.id = attendance_edits.attendance_record_id
          AND public.can_view_student(r.workspace_id, r.student_user_id)
    ));

CREATE POLICY absence_explanations_view ON absence_explanations
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.attendance_records r
        WHERE r.id = absence_explanations.attendance_record_id
          AND public.can_view_student(r.workspace_id, r.student_user_id)
    ));

CREATE POLICY attendance_correction_requests_view ON attendance_correction_requests
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.attendance_records r
        WHERE r.id = attendance_correction_requests.attendance_record_id
          AND public.can_view_student(r.workspace_id, r.student_user_id)
    ));

-- ----------------------------------------------------------------------------
-- Assessments — authoring content is teacher-only; students see only their
-- own assignments/attempts, and never answer_options.is_correct via a
-- published-version read path (grading detail stays in the API).
-- ----------------------------------------------------------------------------

CREATE POLICY assessments_teacher_select ON assessments
    FOR SELECT TO authenticated
    USING (public.is_workspace_teacher(workspace_id));
CREATE POLICY assessment_questions_teacher_select ON assessment_questions
    FOR SELECT TO authenticated
    USING (public.is_workspace_teacher(workspace_id));
CREATE POLICY answer_options_teacher_select ON answer_options
    FOR SELECT TO authenticated
    USING (public.is_workspace_teacher(workspace_id));
CREATE POLICY assessment_versions_teacher_select ON assessment_versions
    FOR SELECT TO authenticated
    USING (public.is_workspace_teacher(workspace_id));

CREATE POLICY assessment_assignments_view ON assessment_assignments
    FOR SELECT TO authenticated
    USING (public.is_workspace_teacher(workspace_id)
           OR EXISTS (
               SELECT 1 FROM public.assessment_assignment_students s
               WHERE s.assignment_id = assessment_assignments.id
                 AND public.can_view_student(s.workspace_id, s.student_user_id)
           ));

CREATE POLICY assessment_assignment_students_view ON assessment_assignment_students
    FOR SELECT TO authenticated
    USING (public.can_view_student(workspace_id, student_user_id)
           OR public.is_workspace_teacher(workspace_id));

CREATE POLICY assessment_attempts_view ON assessment_attempts
    FOR SELECT TO authenticated
    USING (public.can_view_student(workspace_id, student_user_id));

CREATE POLICY attempt_answers_view ON attempt_answers
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.assessment_attempts a
        WHERE a.id = attempt_answers.attempt_id
          AND public.can_view_student(a.workspace_id, a.student_user_id)
    ));

-- ----------------------------------------------------------------------------
-- Videos — members read the library rows for their workspace; students (and
-- their guardians) read their own assignments and may append progress events
-- for themselves. Appending is the ONE designed direct client write.
-- ----------------------------------------------------------------------------

CREATE POLICY videos_member_select ON videos
    FOR SELECT TO authenticated
    USING (public.is_workspace_member(workspace_id));

CREATE POLICY video_assignments_view ON video_assignments
    FOR SELECT TO authenticated
    USING (public.is_workspace_teacher(workspace_id)
           OR EXISTS (
               SELECT 1 FROM public.video_assignment_students s
               WHERE s.assignment_id = video_assignments.id
                 AND public.can_view_student(s.workspace_id, s.student_user_id)
           ));

CREATE POLICY video_assignment_students_view ON video_assignment_students
    FOR SELECT TO authenticated
    USING (public.can_view_student(workspace_id, student_user_id)
           OR public.is_workspace_teacher(workspace_id));

CREATE POLICY video_progress_events_view ON video_progress_events
    FOR SELECT TO authenticated
    USING (public.can_view_student(workspace_id, student_user_id));

CREATE POLICY video_progress_events_self_insert ON video_progress_events
    FOR INSERT TO authenticated
    WITH CHECK (student_user_id = public.current_app_user_id()
                AND public.is_workspace_member(workspace_id));

-- ----------------------------------------------------------------------------
-- Notifications — inbox is per-recipient; outbox is API-only.
-- ----------------------------------------------------------------------------

CREATE POLICY notifications_recipient_select ON notifications
    FOR SELECT TO authenticated
    USING (recipient_user_id = public.current_app_user_id()
           AND public.is_workspace_member(workspace_id));

CREATE POLICY notifications_recipient_mark_read ON notifications
    FOR UPDATE TO authenticated
    USING (recipient_user_id = public.current_app_user_id())
    WITH CHECK (recipient_user_id = public.current_app_user_id());

-- notification_outbox: no end-user policies (denied); API/service_role only.

-- ----------------------------------------------------------------------------
-- Audit & billing stub
-- ----------------------------------------------------------------------------

-- audit_logs: no policies for `authenticated` (denied). Only the API's
-- service_role may insert/select; no role receives update/delete policies,
-- preserving the append-only intent.
CREATE POLICY subscriptions_teacher_select ON subscriptions
    FOR SELECT TO authenticated
    USING (public.is_workspace_teacher(workspace_id));
