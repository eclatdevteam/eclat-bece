-- =====================================================================
-- N10  Parents could not read their children's quiz results.
--      Schools could not read their students' results either.
--      (docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, §6.1 step 4 and §10
--      item 11. Found on 2026-12-13 while checking S2 with the owner's test
--      accounts.)
--
-- Both rules on quiz_results compare an id from another table with the id of
-- the signed-in user. But students.parent_id holds the parent's row in
-- "parents", and students.school_id the school's row in "schools". Neither is
-- ever a user's id, so neither rule was ever true on live: no parent could
-- see a result, and 125 results were hidden from their parents.
--
-- The migration 20260526090000_parent_student_accounts_assignments.sql holds
-- the right expressions for both rules, through parents.user_id and
-- schools.user_id. Live never had them. This file puts them there, under the
-- same policy names. Every other rule on the table is untouched.
--
-- What changes for users: the parent pages that read quiz results
-- (ParentReportsPage, ActivityFeedPage, the dashboard's useChildrenData) show
-- their children's results again, and a school's pages show its students'.
-- Nothing else moves: a parent sees results only of children linked to them,
-- a school only of students in its school, a student only their own.
--
-- This closes nothing that was open. It restores what the files intended.
--
-- ROLLBACK. The two rules as they were on live before this file:
--   DROP POLICY "Parents can view their children's quiz results" ON public.quiz_results;
--   CREATE POLICY "Parents can view their children's quiz results"
--     ON public.quiz_results FOR SELECT
--     USING (EXISTS (SELECT 1 FROM public.students
--                    WHERE students.id = quiz_results.student_id
--                      AND students.parent_id = auth.uid()));
--   DROP POLICY "Schools can view their students' quiz results" ON public.quiz_results;
--   CREATE POLICY "Schools can view their students' quiz results"
--     ON public.quiz_results FOR SELECT
--     USING (EXISTS (SELECT 1 FROM public.students
--                    WHERE students.id = quiz_results.student_id
--                      AND students.school_id = auth.uid()));
-- =====================================================================

-- N10  parents
DROP POLICY IF EXISTS "Parents can view their children's quiz results" ON public.quiz_results;
CREATE POLICY "Parents can view their children's quiz results"
  ON public.quiz_results FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.students s
      JOIN public.parents p ON p.id = s.parent_id
      WHERE s.id = quiz_results.student_id
        AND p.user_id = auth.uid()
    )
  );

-- the same wrong comparison, for schools
DROP POLICY IF EXISTS "Schools can view their students' quiz results" ON public.quiz_results;
CREATE POLICY "Schools can view their students' quiz results"
  ON public.quiz_results FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.students s
      JOIN public.schools sc ON sc.id = s.school_id
      WHERE s.id = quiz_results.student_id
        AND sc.user_id = auth.uid()
    )
  );
