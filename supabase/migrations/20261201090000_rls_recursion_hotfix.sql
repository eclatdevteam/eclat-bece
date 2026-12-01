-- =====================================================================
-- HOTFIX: remove the two RLS policies that closed an infinite-recursion
-- loop across students / school_teachers / schools.
--
-- Incident (2026-12-01): after 20261130110000_schools_exposure_cleanup.sql
-- (audit phase 4), EVERY authenticated read whose policy chain touched
-- students, profiles, schools or school_teachers failed with:
--
--   42P17: infinite recursion detected in policy for relation "school_teachers"
--
-- The loop:
--   students  "Teachers can view their school's students"  -> school_teachers
--   school_teachers "Schools can view own teachers"         -> schools
--   schools   "Teachers can view own school" (phase 4)      -> school_teachers  ⟲
--   schools   "Students can view own school"   (phase 4)    -> students        ⟲
--
-- The pre-phase-4 policy set never self-referenced; the two new policies
-- closed the cycle.
--
-- FIX: drop the two phase-4 policies. VERIFICATION then exposed a second
-- phase-4 defect: the column-level REVOKE/GRANT "belt & braces" never
-- worked — Supabase grants TABLE-level SELECT to authenticated (default
-- privileges), and a table-level grant cannot be narrowed by column-level
-- REVOKEs. With "Authenticated can view school names" USING (true) as the
-- only row gate, every authenticated user could read school_code, user_id,
-- address and contact_email for ALL schools (finding 2.9 still open).
--
-- Correct closure: drop the USING (true) policy too, and serve the
-- legitimate school-name reads through a SECURITY DEFINER function —
-- functions do not recurse through RLS and return only safe columns.
-- get_school_names() returns (id, school_name) — the same fields
-- get_public_leaderboard already exposes publicly.
--
-- Client call sites moved to the RPC in this PR:
--   src/utils/leaderboard.ts (fallback), src/hooks/useTeacherData.ts,
--   src/components/AccountSettingsDialog.tsx
--
-- VERIFIED LIVE (2026-12-01, test parent + real child creation):
--   students?parent_id=eq.<id>&select=…,profile:profiles(…)  -> child + profile
--   profiles / schools / student_gamification_profile         -> no 42P17
--
-- ROLLBACK: none — recreating these policies reintroduces the loop
-- (or, for USING (true), the column leak).
-- =====================================================================

DROP POLICY IF EXISTS "Students can view own school" ON public.schools;
DROP POLICY IF EXISTS "Teachers can view own school" ON public.schools;
DROP POLICY IF EXISTS "Authenticated can view school names" ON public.schools;

-- School identity for display, without RLS recursion and without exposing
-- school_code / user_id / address / contact_email.
CREATE OR REPLACE FUNCTION public.get_school_names(p_school_id uuid DEFAULT NULL)
RETURNS TABLE (id uuid, school_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id, s.school_name
  FROM public.schools s
  WHERE p_school_id IS NULL OR s.id = p_school_id;
$$;

REVOKE EXECUTE ON FUNCTION public.get_school_names(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_school_names(uuid) TO authenticated;
