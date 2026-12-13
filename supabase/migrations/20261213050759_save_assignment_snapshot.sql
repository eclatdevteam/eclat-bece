-- =====================================================================
-- Phase S2, step 3.4, release 1 of 3 (docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md).
--
-- M2  practice_assignments: the report of an assignment comes from the graded
--      answers.
--
-- After finishing an assignment, the student's browser writes the assignment's
-- questions_snapshot: the questions, what was answered, what was right, the
-- score. It writes the column directly, and the student's update policy on
-- practice_assignments allows every column. So a student can set score, status
-- or completed_at, or write any report for their parents.
--
-- This release only adds the function, so nothing changes for the client yet.
--   Release 2  the client calls this function instead of updating the column.
--   Release 3  the student's update policy is dropped, in a later migration and
--              only once that client is released. Until then the old write
--              keeps working.
--
-- The client supplies what is shown: question text, options, explanation, order.
-- The database supplies every result:
--   isCorrect, userResponse, correctAnswer   per question, from the graded
--                                            answers and the option tables
--   answers, userResponses                   from the same rows
--   score                                     practice_assignments.score, which
--                                             finalize_quiz_session sets
--   totalQuestions                            the number of questions in the attempt
--   completedAt                               when the attempt was completed
-- A question of the attempt that has no graded answer is stored as not answered.
-- A question that is not part of the attempt is refused and nothing is stored.
--
-- Only the student the assignment is set for may call it.
--
-- ROLLBACK:
--   DROP FUNCTION IF EXISTS public.save_assignment_snapshot(uuid, jsonb);
-- =====================================================================

-- Never queue behind another session's lock on these tables.
SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.save_assignment_snapshot(
  p_assignment_id uuid,
  p_snapshot jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_session   public.quiz_sessions;
  v_owner     uuid;
  v_question  jsonb;
  v_qid       uuid;
  v_selected  integer;
  v_ok        boolean;
  v_sel_json  jsonb;
  v_correct   integer;
  v_questions jsonb := '[]'::jsonb;
  v_answers   jsonb := '[]'::jsonb;
  v_responses jsonb := '[]'::jsonb;
BEGIN
  -- Only the student the assignment is set for
  SELECT s.user_id INTO v_owner
  FROM public.practice_assignments a
  JOIN public.students s ON s.id = a.student_id
  WHERE a.id = p_assignment_id;
  IF v_owner IS NULL OR v_owner IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Not permitted';
  END IF;

  -- The attempt that completed the assignment
  SELECT * INTO v_session
  FROM public.quiz_sessions
  WHERE assignment_id = p_assignment_id AND status = 'completed'
  ORDER BY completed_at DESC
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assignment is not completed';
  END IF;

  IF p_snapshot IS NULL
     OR jsonb_typeof(p_snapshot) <> 'object'
     OR jsonb_typeof(p_snapshot -> 'questions') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Malformed snapshot';
  END IF;

  FOR v_question IN SELECT * FROM jsonb_array_elements(p_snapshot -> 'questions') LOOP
    IF jsonb_typeof(v_question) <> 'object' THEN
      RAISE EXCEPTION 'Malformed snapshot';
    END IF;
    BEGIN
      v_qid := (v_question ->> 'id')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'Malformed snapshot';
    END;
    IF v_qid IS NULL OR NOT (v_qid = ANY (v_session.question_ids)) THEN
      RAISE EXCEPTION 'Question % is not part of this attempt', v_question ->> 'id';
    END IF;

    -- What the student answered: the graded answer, never the caller's word.
    -- A question of the attempt that was left without an answer counts as wrong.
    SELECT selected_index, is_correct INTO v_selected, v_ok
    FROM public.quiz_session_answers
    WHERE session_id = v_session.id AND question_id = v_qid;

    -- The correct option, found the way submit_quiz_answer grades it
    v_correct := -1;
    IF EXISTS (SELECT 1 FROM public.quiz_questions_year6 q WHERE q.id = v_qid) THEN
      SELECT idx - 1 INTO v_correct
      FROM (
        SELECT o.is_correct, row_number() OVER (ORDER BY o.display_order) AS idx
        FROM public.quiz_options_year6 o
        WHERE o.question_id = v_qid
      ) ranked
      WHERE ranked.is_correct
      LIMIT 1;
    ELSIF EXISTS (SELECT 1 FROM public.quiz_questions_year9 q WHERE q.id = v_qid) THEN
      SELECT idx - 1 INTO v_correct
      FROM (
        SELECT o.is_correct, row_number() OVER (ORDER BY o.display_order) AS idx
        FROM public.quiz_options_year9 o
        WHERE o.question_id = v_qid
      ) ranked
      WHERE ranked.is_correct
      LIMIT 1;
    END IF;

    -- "not answered" has to become JSON null, not SQL NULL: a SQL NULL would
    -- wipe the array it is appended to
    v_sel_json := CASE WHEN v_selected IS NULL THEN 'null'::jsonb ELSE to_jsonb(v_selected) END;

    v_questions := v_questions || jsonb_set(jsonb_set(jsonb_set(v_question,
                     '{isCorrect}',     to_jsonb(coalesce(v_ok, false))),
                     '{userResponse}',  v_sel_json),
                     '{correctAnswer}', to_jsonb(v_correct));
    v_answers   := v_answers   || to_jsonb(coalesce(v_ok, false));
    v_responses := v_responses || v_sel_json;
  END LOOP;

  UPDATE public.practice_assignments
  SET questions_snapshot = p_snapshot || jsonb_build_object(
        'questions',      v_questions,
        'answers',        v_answers,
        'userResponses',  v_responses,
        'score',          score,
        'totalQuestions', coalesce(cardinality(v_session.question_ids), 0),
        'completedAt',    completed_at)
  WHERE id = p_assignment_id;
END;
$$;

REVOKE ALL ON FUNCTION public.save_assignment_snapshot(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_assignment_snapshot(uuid, jsonb) TO authenticated;
