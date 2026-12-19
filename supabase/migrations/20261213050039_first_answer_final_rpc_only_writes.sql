-- =====================================================================
-- Phase S2, steps 3.1 to 3.3 (docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md).
--
-- 3.1  H2  submit_quiz_answer: the first answer is final.
--      The function graded the student's answer and returned the correct one, and
--      a second call for the same question overwrote the stored answer. So a
--      student could submit anything, read the correct answer, and submit again.
--      A repeated call now changes nothing and gets the first answer back with
--      "replayed": true. The feedback after the first answer is unchanged.
--      CREATE OR REPLACE keeps the function's privileges as they are.
--
-- 3.2  H4  arena_challenges: duels change only through the RPCs.
--      "Participants can update status only" let a participant change any column
--      of a pending or accepted duel, challenger_score and opponent_score
--      included, as long as the status stayed pending or accepted. The client
--      never updates the table. Every transition goes through a SECURITY DEFINER
--      function, which runs as its owner and does not depend on the policy.
--
-- 3.3  M3  student_streaks: written only by the database.
--      A student could insert and update their own streak row, and could call
--      update_student_streak. That function goes by the last activity date alone,
--      so one call a day kept a streak alive without any practice. The client only
--      reads the table. The one writer is the trigger on quiz_results, which runs
--      through handle_quiz_completion (SECURITY DEFINER) and so as its owner.
--
-- ROLLBACK:
--   3.1  Copy the function below and replace the block after "The first answer is
--        final" through the end of the body with:
--
--          INSERT INTO public.quiz_session_answers (session_id, question_id, selected_index, is_correct, graded, time_spent_ms, answered_at)
--          VALUES (p_session_id, p_question_id, p_selected_index, v_is_correct, true, v_server_time_ms, now())
--          ON CONFLICT (session_id, question_id) DO UPDATE
--            SET selected_index = EXCLUDED.selected_index,
--                is_correct = EXCLUDED.is_correct,
--                graded = true,
--                time_spent_ms = EXCLUDED.time_spent_ms,
--                answered_at = EXCLUDED.answered_at;
--          RETURN jsonb_build_object('is_correct', v_is_correct,
--                                    'correct_index', v_correct_index,
--                                    'explanation', v_question.explanation);
--
--   3.2  CREATE POLICY "Participants can update status only"
--          ON public.arena_challenges FOR UPDATE
--          USING (
--            EXISTS (SELECT 1 FROM public.students s
--                    WHERE s.id IN (arena_challenges.challenger_id, arena_challenges.opponent_id)
--                      AND s.user_id = auth.uid())
--            AND arena_challenges.status IN ('pending', 'accepted'))
--          WITH CHECK (
--            EXISTS (SELECT 1 FROM public.students s
--                    WHERE s.id IN (arena_challenges.challenger_id, arena_challenges.opponent_id)
--                      AND s.user_id = auth.uid())
--            AND arena_challenges.status IN ('pending', 'accepted'));
--
--   3.3  CREATE POLICY "Students can insert own streak" ON public.student_streaks
--          FOR INSERT WITH CHECK (
--            EXISTS (SELECT 1 FROM public.students
--                    WHERE students.id = student_streaks.student_id
--                      AND students.user_id = auth.uid()));
--        CREATE POLICY "Students can update own streak" ON public.student_streaks
--          FOR UPDATE USING (
--            EXISTS (SELECT 1 FROM public.students
--                    WHERE students.id = student_streaks.student_id
--                      AND students.user_id = auth.uid()));
--        GRANT INSERT, UPDATE, DELETE ON TABLE public.student_streaks TO authenticated;
--        GRANT EXECUTE ON FUNCTION public.update_student_streak(uuid) TO authenticated;
-- =====================================================================

-- Never queue behind another session's lock on these tables.
SET lock_timeout = '5s';

-- ---------------------------------------------------------------------
-- 3.1  The first answer is final
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_quiz_answer(
  p_session_id uuid,
  p_question_id uuid,
  p_selected_index integer,
  p_time_spent_ms integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_session public.quiz_sessions;
  v_question record;
  v_correct_index integer := -1;
  v_is_correct boolean := false;
  v_year text;
  v_prev_answered_at timestamptz;
  v_server_time_ms integer;
  v_selected_index integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT qs.* INTO v_session
  FROM public.quiz_sessions qs
  JOIN public.students s ON s.id = qs.student_id
  WHERE qs.id = p_session_id AND s.user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;
  IF v_session.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Session is no longer in progress';
  END IF;
  IF NOT (p_question_id = ANY (v_session.question_ids)) THEN
    RAISE EXCEPTION 'Question does not belong to this session';
  END IF;
  IF p_selected_index IS NULL OR p_selected_index < 0 THEN
    RAISE EXCEPTION 'Invalid answer index';
  END IF;

  -- Determine which cohort table holds the question
  IF EXISTS (SELECT 1 FROM public.quiz_questions_year6 q WHERE q.id = p_question_id) THEN
    v_year := 'year_6';
  ELSIF EXISTS (SELECT 1 FROM public.quiz_questions_year9 q WHERE q.id = p_question_id) THEN
    v_year := 'year_9';
  ELSE
    RAISE EXCEPTION 'Question not found';
  END IF;

  -- Find the index of the correct option (options are addressed by
  -- display_order position, matching the client's rendering order)
  IF v_year = 'year_6' THEN
    SELECT * INTO v_question FROM public.quiz_questions_year6 WHERE id = p_question_id;
    SELECT idx - 1 INTO v_correct_index
    FROM (
      SELECT o.is_correct, row_number() OVER (ORDER BY o.display_order) AS idx
      FROM public.quiz_options_year6 o
      WHERE o.question_id = p_question_id
    ) ranked
    WHERE ranked.is_correct
    LIMIT 1;
  ELSE
    SELECT * INTO v_question FROM public.quiz_questions_year9 WHERE id = p_question_id;
    SELECT idx - 1 INTO v_correct_index
    FROM (
      SELECT o.is_correct, row_number() OVER (ORDER BY o.display_order) AS idx
      FROM public.quiz_options_year9 o
      WHERE o.question_id = p_question_id
    ) ranked
    WHERE ranked.is_correct
    LIMIT 1;
  END IF;

  v_is_correct := v_correct_index >= 0 AND p_selected_index = v_correct_index;

  -- Server-side timing (2.6): wall-clock delta from the previous answer
  -- in this session (else session start). The client-supplied
  -- p_time_spent_ms is IGNORED for scoring — it remains in the signature
  -- for compatibility and is stored only when no server value exists.
  SELECT answered_at INTO v_prev_answered_at
  FROM public.quiz_session_answers
  WHERE session_id = p_session_id
    AND question_id <> p_question_id
  ORDER BY answered_at DESC
  LIMIT 1;

  v_server_time_ms := GREATEST(0, (
    EXTRACT(EPOCH FROM (now() - COALESCE(v_prev_answered_at, v_session.started_at))) * 1000
  )::integer);

  -- The first answer is final. A repeated call for the same question inserts
  -- nothing, changes nothing, and is answered with the first answer.
  INSERT INTO public.quiz_session_answers (session_id, question_id, selected_index, is_correct, graded, time_spent_ms, answered_at)
  VALUES (p_session_id, p_question_id, p_selected_index, v_is_correct, true, v_server_time_ms, now())
  ON CONFLICT (session_id, question_id) DO NOTHING;

  IF NOT FOUND THEN
    SELECT selected_index, is_correct INTO v_selected_index, v_is_correct
    FROM public.quiz_session_answers
    WHERE session_id = p_session_id AND question_id = p_question_id;

    RETURN jsonb_build_object(
      'is_correct', v_is_correct,
      'correct_index', v_correct_index,
      'explanation', v_question.explanation,
      'selected_index', v_selected_index,
      'replayed', true
    );
  END IF;

  RETURN jsonb_build_object(
    'is_correct', v_is_correct,
    'correct_index', v_correct_index,
    'explanation', v_question.explanation,
    'selected_index', p_selected_index,
    'replayed', false
  );
END;
$$;

-- ---------------------------------------------------------------------
-- 3.2  Duels change only through the RPCs
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS "Participants can update status only" ON public.arena_challenges;
DROP POLICY IF EXISTS "Participants can update challenges" ON public.arena_challenges;

-- ---------------------------------------------------------------------
-- 3.3  Streaks are written only by the database
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS "Students can insert own streak" ON public.student_streaks;
DROP POLICY IF EXISTS "Students can update own streak" ON public.student_streaks;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.student_streaks FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.update_student_streak(uuid) FROM authenticated;
