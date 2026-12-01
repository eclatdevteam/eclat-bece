-- =====================================================================
-- Phase 4 (audit finding 2.9): schools table exposure cleanup.
--
-- "Anyone can view school codes" (USING (true), no TO clause — anon
-- included) exposed EVERY school row to the world: user_id, school_code,
-- name, timestamps. school_code is the student-school linking secret;
-- publishing all codes undermines the link flow.
--
-- Legitimate readers identified (call-site sweep 2026-11-30):
--   * admin pages            -> "Admins can view all schools" (exists)
--   * school's own record    -> "Schools can view own record" (exists)
--   * student, own school    -> AccountSettingsDialog.tsx (school_name)
--   * teacher, own school    -> useTeacherData.ts (school_name)
--   * leaderboard fallback   -> leaderboard.ts (school_name display)
-- The last three silently relied on the public policy; they get scoped
-- replacements below.
--
-- ROLLBACK:
--   Recreate "Anyone can view school codes" (USING (true)) — that policy
--   WAS the leak; only roll back knowingly.
-- =====================================================================

DROP POLICY IF EXISTS "Anyone can view school codes"
  ON public.schools;

-- Students can read their own linked school's record (settings dialogs).
CREATE POLICY "Students can view own school"
  ON public.schools FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.user_id = auth.uid()
        AND s.school_id = schools.id
    )
  );

-- Teachers (linked via school_teachers) can read their school's record.
CREATE POLICY "Teachers can view own school"
  ON public.schools FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.school_teachers t
      WHERE t.user_id = auth.uid()
        AND t.school_id = schools.id
    )
  );

-- Any authenticated user can read the minimal school identity used by
-- leaderboard display (id + school_name only, enforced by column grant).
-- (SELECT policies take USING only — WITH CHECK is for INSERT/UPDATE.)
CREATE POLICY "Authenticated can view school names"
  ON public.schools FOR SELECT
  TO authenticated
  USING (true);

-- Belt & braces: the columns that made the old policy dangerous are
-- admin/owner-only at the GRANT level. Column grants override the
-- policy's row scope for non-granted columns.
REVOKE SELECT (user_id, school_code, created_at, updated_at, address, contact_email)
  ON public.schools FROM authenticated;
GRANT SELECT (id, school_name) ON public.schools TO authenticated;
GRANT SELECT (user_id, school_code, created_at, updated_at, address, contact_email)
  ON public.schools TO service_role;
