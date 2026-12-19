-- =====================================================================
-- S2, M2  Release 3: a student can no longer write to practice_assignments.
-- docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, 3.4 and §10, item 14 (N16).
--
-- The rule "Students can update assignments assigned to them" let a student
-- write any column of their own assignments through the table: the status,
-- with no quiz session and so no score, no report and no time (N16), and the
-- score, the completion time, the minutes taken and the report their parents
-- read (M2). The trigger on the table guards six configuration columns and
-- the two status values, and fires only for those six columns.
--
-- Nothing needs that rule any more. The report comes from the graded answers
-- since release 1 (save_assignment_snapshot, 20261213050759), and an
-- assignment completes only through finalize_quiz_session since
-- 20261213065245. The client creates assignments and reads them; it does not
-- write to this table in any other way.
--
-- Apply only once both sites serve the client of release 2 (PR #51, 2026-12-13,
-- or a later build): https://www.eclatapp.xyz and https://eclatapp.com.ng.
-- The old client wrote the report straight into this table and did not look
-- at the answer, so an assignment completed on an old client after this file
-- would have no report. Production is served from main. On 2026-12-19 at 18:47
-- UTC, after PR #55 brought staging to main, both sites served the new client,
-- and the file was applied then.
--
-- What else this does not change: the schools' update rule, the nine other
-- rules of the table, the table grants, and the trigger.
--
-- The live name of the rule first, then the name the migration files use
-- (20260526090000_parent_student_accounts_assignments.sql).
--
-- ROLLBACK: the rule as it is on live is in the comment block at the end.
-- =====================================================================

DROP POLICY IF EXISTS "Students can update assignments assigned to them" ON public.practice_assignments;
DROP POLICY IF EXISTS "Students can update own assignments" ON public.practice_assignments;

-- =====================================================================
-- ROLLBACK. The rule as it was on live before this file.
-- =====================================================================
/*
CREATE POLICY "Students can update assignments assigned to them" ON public.practice_assignments
  FOR UPDATE
  USING ((student_id = ( SELECT students.id
   FROM students
  WHERE (students.user_id = auth.uid()))))
  WITH CHECK ((student_id = ( SELECT students.id
   FROM students
  WHERE (students.user_id = auth.uid()))));
*/
-- =====================================================================
-- end of ROLLBACK
-- =====================================================================
