-- =====================================================================
-- S6, 7.10, second file  Who reads people through the tables.
-- docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, 7.10.
--
-- Decided by the owner on 2026-12-19: canManageUsers is enforced in the
-- database.
--
-- Today every active admin can read all profiles, students, parents, schools
-- and user_roles, whatever flags they hold: the five "Admins can view all …"
-- rules check only that the caller is an active admin. So an admin whose only
-- flag is canManageQuestions can read every profile's e-mail and every
-- school's contact address through the API.
--
-- From this file on, those five rules ask for canManageUsers. A super admin
-- passes has_permission whatever the flags say.
--
-- The other admin screens read some of the same rows. They get it from four
-- functions that each check their own flag (20261219225000): the counts of the
-- dashboard and of analytics, the two exports of the reports page, and the
-- names on the flag reports. The client that calls them went live first
-- (pull request #60).
--
-- Applied on 2026-12-20, after both sites were seen to serve that client
-- (https://www.eclatapp.xyz and https://eclatapp.com.ng, pull request #60). The
-- old client read the tables: an admin who holds another flag and not
-- canManageUsers would have seen empty counts on the dashboard, and no names in
-- the exports and on the flag reports. One admin on live is like that.
--
-- Two deliberate differences from the old rules:
--   - TO authenticated, where the old ones were open to every role. A visitor
--     never passed them, and a visitor may not run has_permission: open to
--     every role, the rule would turn a visitor's read into an error.
--   - The call is wrapped as (SELECT …), so it is evaluated once a query and
--     not once a row (platform lint 0003).
--
-- ROLLBACK: the five rules as they were are in the comment block at the end.
-- =====================================================================

DROP POLICY IF EXISTS "Admins can view all profiles" ON public.profiles;
CREATE POLICY "Admins can view all profiles"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING ((SELECT public.has_permission('canManageUsers'::text)));

DROP POLICY IF EXISTS "Admins can view all students" ON public.students;
CREATE POLICY "Admins can view all students"
  ON public.students
  FOR SELECT
  TO authenticated
  USING ((SELECT public.has_permission('canManageUsers'::text)));

DROP POLICY IF EXISTS "Admins can view all parents" ON public.parents;
CREATE POLICY "Admins can view all parents"
  ON public.parents
  FOR SELECT
  TO authenticated
  USING ((SELECT public.has_permission('canManageUsers'::text)));

DROP POLICY IF EXISTS "Admins can view all schools" ON public.schools;
CREATE POLICY "Admins can view all schools"
  ON public.schools
  FOR SELECT
  TO authenticated
  USING ((SELECT public.has_permission('canManageUsers'::text)));

DROP POLICY IF EXISTS "Admins can view all user_roles" ON public.user_roles;
CREATE POLICY "Admins can view all user_roles"
  ON public.user_roles
  FOR SELECT
  TO authenticated
  USING ((SELECT public.has_permission('canManageUsers'::text)));

-- =====================================================================
-- ROLLBACK. The five rules as they were on live before this file. With them,
-- every active admin reads the five tables again.
-- =====================================================================
/*
DROP POLICY IF EXISTS "Admins can view all profiles" ON public.profiles;
CREATE POLICY "Admins can view all profiles"
  ON public.profiles FOR SELECT
  USING ((EXISTS ( SELECT 1 FROM admins WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can view all students" ON public.students;
CREATE POLICY "Admins can view all students"
  ON public.students FOR SELECT
  USING ((EXISTS ( SELECT 1 FROM admins WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can view all parents" ON public.parents;
CREATE POLICY "Admins can view all parents"
  ON public.parents FOR SELECT
  USING ((EXISTS ( SELECT 1 FROM admins WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can view all schools" ON public.schools;
CREATE POLICY "Admins can view all schools"
  ON public.schools FOR SELECT
  USING ((EXISTS ( SELECT 1 FROM admins WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can view all user_roles" ON public.user_roles;
CREATE POLICY "Admins can view all user_roles"
  ON public.user_roles FOR SELECT
  USING ((EXISTS ( SELECT 1 FROM admins WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));
*/
-- =====================================================================
-- end of ROLLBACK
-- =====================================================================
