-- =====================================================================
-- Phase S0 (docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md):
-- close write paths that exist only on the live database.
--
-- N1  students   "Students can insert own record": any signed-in user could create
--      their own student row (is_premium, school_id, class_id, parent_id, class_year).
-- N2  user_roles "System can insert roles": any signed-in user could give themselves
--      any role label, including "admin".
--      Both were dropped on paper by 20260526090000 (lines 61-62) but stayed live.
-- N3  reset_weekly_league_cohorts / reconcile_student_points_ledger are cron-only.
-- H3  update_student_cohort_points accepted any amount from the student himself.
--      Its two internal callers (finalize_quiz_session, submit_duel_turn) are
--      SECURITY DEFINER and owned by postgres, so they are not affected.
-- N4  expire_stale_arena_challenges is cron-only. It also carried a grant to PUBLIC,
--      which a REVOKE ... FROM anon alone would have left in place.
--
-- No client code inserts into students or user_roles; only Edge Functions with the
-- service key do (create-student-account, provision-user).
--
-- ROLLBACK (re-opens the holes -- only knowingly):
--   CREATE POLICY "Students can insert own record" ON public.students
--     FOR INSERT WITH CHECK (auth.uid() = user_id);
--   CREATE POLICY "System can insert roles" ON public.user_roles
--     FOR INSERT WITH CHECK (auth.uid() = user_id);
--   GRANT EXECUTE ON FUNCTION public.update_student_cohort_points(uuid, integer) TO authenticated;
--   GRANT EXECUTE ON FUNCTION public.reset_weekly_league_cohorts() TO authenticated;
--   GRANT EXECUTE ON FUNCTION public.reconcile_student_points_ledger() TO authenticated;
--   GRANT EXECUTE ON FUNCTION public.expire_stale_arena_challenges() TO PUBLIC, anon;
-- =====================================================================

-- Never queue behind another session's lock on these tables.
SET lock_timeout = '5s';

-- N1, N2: the two live-only insert policies
DROP POLICY IF EXISTS "Students can insert own record" ON public.students;
DROP POLICY IF EXISTS "System can insert roles" ON public.user_roles;

-- N3, H3: cron-only and internal-only functions, closed to signed-in users
REVOKE EXECUTE ON FUNCTION public.update_student_cohort_points(uuid, integer) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.reset_weekly_league_cohorts() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.reconcile_student_points_ledger() FROM authenticated;

-- N4 (part): cron-only, closed to anonymous callers
REVOKE EXECUTE ON FUNCTION public.expire_stale_arena_challenges() FROM PUBLIC, anon;
