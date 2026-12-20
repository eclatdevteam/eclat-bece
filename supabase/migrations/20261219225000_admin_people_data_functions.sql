-- =====================================================================
-- S6, 7.10  The data of the admin screens that do not manage users.
-- docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, 7.10.
--
-- The owner decided on 2026-12-19 that canManageUsers is enforced in the
-- database. From then on, only an admin who holds that flag, or a super
-- admin, reads profiles, students, parents, schools and user_roles through
-- the tables. Other admin screens read some of the same rows for other
-- reasons, and they would go blank for an admin who holds their flag and
-- not this one. One admin on live is like that today. So each of those
-- screens gets what it showed before from a function that checks its own
-- flag:
--
--   get_admin_people_counts()                  any active admin
--     the dashboard and analytics: three counts
--   get_admin_students_export()                canViewAnalytics
--     reports: the students export
--   get_admin_quiz_results_export()            canViewAnalytics
--     reports: the quiz results export, the newest 1000
--   get_admin_flag_people(p_flag_ids uuid[])   canManageFlags
--     flag reports: who flagged and who resolved
--
-- This file only adds. The five read rules change in a second file, on the
-- day both sites serve the client that calls these functions. Until then the
-- old client reads the tables.
--
-- Each function returns the columns its screen showed before and nothing
-- more, runs as the owner of the tables, pins its search path, and is closed
-- to visitors.
--
-- ROLLBACK: the comment block at the end.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Three counts, for every active admin.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_people_counts()
RETURNS TABLE (student_count bigint, parent_count bigint, school_count bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
BEGIN
  -- is_admin answers null for nobody, so it is folded to false.
  IF NOT COALESCE(public.is_admin(auth.uid()), false) THEN
    RAISE EXCEPTION 'Only admins can read these counts' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    SELECT
      (SELECT count(*) FROM public.students),
      (SELECT count(*) FROM public.parents),
      (SELECT count(*) FROM public.schools);
END;
$$;

-- ---------------------------------------------------------------------
-- The students export of the reports page.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_students_export()
RETURNS TABLE (
  student_id uuid,
  full_name text,
  email text,
  class_year public.class_year,
  onboarding_completed boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
BEGIN
  IF NOT COALESCE(public.has_permission('canViewAnalytics'), false) THEN
    RAISE EXCEPTION 'The analytics permission is needed for this export' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    SELECT s.id, p.full_name, p.email, s.class_year, s.onboarding_completed, s.created_at
    FROM public.students s
    LEFT JOIN public.profiles p ON p.id = s.user_id
    ORDER BY s.created_at;
END;
$$;

-- ---------------------------------------------------------------------
-- The quiz results export of the reports page: the newest 1000.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_quiz_results_export()
RETURNS TABLE (
  id uuid,
  subject text,
  score numeric,
  total_questions integer,
  correct_answers integer,
  completed_at timestamptz,
  class_year public.class_year,
  student_name text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
BEGIN
  IF NOT COALESCE(public.has_permission('canViewAnalytics'), false) THEN
    RAISE EXCEPTION 'The analytics permission is needed for this export' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    SELECT r.id, r.subject, r.score, r.total_questions, r.correct_answers, r.completed_at,
           s.class_year, p.full_name
    FROM public.quiz_results r
    JOIN public.students s ON s.id = r.student_id
    LEFT JOIN public.profiles p ON p.id = s.user_id
    ORDER BY r.completed_at DESC
    LIMIT 1000;
END;
$$;

-- ---------------------------------------------------------------------
-- Flag reports: the student who flagged and the admin who resolved, by flag.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_flag_people(p_flag_ids uuid[])
RETURNS TABLE (
  flag_id uuid,
  student_name text,
  student_email text,
  resolver_name text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
BEGIN
  IF NOT COALESCE(public.has_permission('canManageFlags'), false) THEN
    RAISE EXCEPTION 'The flag reports permission is needed for this' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    SELECT f.id, sp.full_name, sp.email, rp.full_name
    FROM public.flagged_questions f
    LEFT JOIN public.students s ON s.id = f.student_id
    LEFT JOIN public.profiles sp ON sp.id = s.user_id
    LEFT JOIN public.profiles rp ON rp.id = f.resolved_by
    WHERE f.id = ANY(p_flag_ids);
END;
$$;

-- Closed to visitors. A signed-in user is checked inside each function.
REVOKE EXECUTE ON FUNCTION public.get_admin_people_counts() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_admin_students_export() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_admin_quiz_results_export() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_admin_flag_people(uuid[]) FROM PUBLIC, anon;

NOTIFY pgrst, 'reload schema';

-- =====================================================================
-- ROLLBACK. Live as it was before this file.
-- =====================================================================
/*
DROP FUNCTION IF EXISTS public.get_admin_people_counts();
DROP FUNCTION IF EXISTS public.get_admin_students_export();
DROP FUNCTION IF EXISTS public.get_admin_quiz_results_export();
DROP FUNCTION IF EXISTS public.get_admin_flag_people(uuid[]);
NOTIFY pgrst, 'reload schema';
*/
-- =====================================================================
-- end of ROLLBACK
-- =====================================================================
