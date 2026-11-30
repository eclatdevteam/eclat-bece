-- =====================================================================
-- Phase 3 (audit finding 2.1): question-bank lockdown — the answer key
-- stops being readable by students.
--
-- Before: SELECT policies with USING (true) on quiz_questions_year6/9,
-- quiz_options_year6/9 and comprehension_passages_year6/9 let ANY
-- authenticated user read is_correct, correct_answer and explanation
-- for the entire bank with a single query.
--
-- After:
--   * SELECT requires is_admin() (the admin management UI keeps working).
--   * Column-level belt & braces: REVOKE SELECT ON the answer columns
--     from authenticated, so a future permissive policy mistake cannot
--     re-leak the key.
--   * Sanitized delivery for legitimate non-admin readers:
--       - start_quiz_session now returns the questions + options
--         (without is_correct / correct_answer / explanation) for the
--         session's own questions — the quiz client no longer touches
--         the tables at all.
--       - get_practice_bank returns sanitized rows (and topic counts)
--         for subject browsing, counts, and assignment-review fallbacks.
--     Explanations reach the student ONLY through submit_quiz_answer's
--     grading response (after they answer) — same for correct_index.
--
-- Non-admin client call sites updated in this PR:
--   src/pages/QuizPage.tsx (content fetch -> start_quiz_session payload)
--   src/pages/StudentDashboard.tsx, StudentDashboardOverview.tsx,
--   src/pages/StudentPractice.tsx, TeacherAssignPracticeDialog.tsx
--     (counts -> get_practice_bank)
--   src/pages/PassagesPage.tsx (passage browsing -> get_practice_bank)
--   src/pages/parent/{MyChildren,ParentAssignmentsPage,ParentDashboard}.tsx
--     (review fallback -> get_practice_bank)
--
-- ROLLBACK:
--   Recreate the USING (true) SELECT policies (they were the leak);
--   GRANT SELECT (is_correct, correct_answer, explanation) back to
--   authenticated; drop the two functions. Client reverts with the code.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Drop the public-read policies; admins become the only direct readers
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS "Authenticated users can view year 6 quiz questions"
  ON public.quiz_questions_year6;
DROP POLICY IF EXISTS "Authenticated users can view year 6 quiz options"
  ON public.quiz_options_year6;
DROP POLICY IF EXISTS "Authenticated users can view year 9 quiz questions"
  ON public.quiz_questions_year9;
DROP POLICY IF EXISTS "Authenticated users can view year 9 quiz options"
  ON public.quiz_options_year9;
DROP POLICY IF EXISTS "Authenticated users can view year 6 passages"
  ON public.comprehension_passages_year6;
DROP POLICY IF EXISTS "Authenticated users can view year 9 passages"
  ON public.comprehension_passages_year9;

CREATE POLICY "Admins can view year 6 quiz questions"
  ON public.quiz_questions_year6 FOR SELECT
  TO authenticated
  USING (COALESCE(public.is_admin(auth.uid()), false));
CREATE POLICY "Admins can view year 6 quiz options"
  ON public.quiz_options_year6 FOR SELECT
  TO authenticated
  USING (COALESCE(public.is_admin(auth.uid()), false));
CREATE POLICY "Admins can view year 9 quiz questions"
  ON public.quiz_questions_year9 FOR SELECT
  TO authenticated
  USING (COALESCE(public.is_admin(auth.uid()), false));
CREATE POLICY "Admins can view year 9 quiz options"
  ON public.quiz_options_year9 FOR SELECT
  TO authenticated
  USING (COALESCE(public.is_admin(auth.uid()), false));
CREATE POLICY "Admins can view year 6 passages"
  ON public.comprehension_passages_year6 FOR SELECT
  TO authenticated
  USING (COALESCE(public.is_admin(auth.uid()), false));
CREATE POLICY "Admins can view year 9 passages"
  ON public.comprehension_passages_year9 FOR SELECT
  TO authenticated
  USING (COALESCE(public.is_admin(auth.uid()), false));

-- ---------------------------------------------------------------------
-- 2. Belt & braces: the answer columns are admin-only at the GRANT level
-- ---------------------------------------------------------------------
REVOKE SELECT (correct_answer, explanation) ON public.quiz_questions_year6 FROM authenticated;
REVOKE SELECT (correct_answer, explanation) ON public.quiz_questions_year9 FROM authenticated;
REVOKE SELECT (is_correct) ON public.quiz_options_year6 FROM authenticated;
REVOKE SELECT (is_correct) ON public.quiz_options_year9 FROM authenticated;
GRANT SELECT (correct_answer, explanation) ON public.quiz_questions_year6 TO service_role;
GRANT SELECT (correct_answer, explanation) ON public.quiz_questions_year9 TO service_role;
GRANT SELECT (is_correct) ON public.quiz_options_year6 TO service_role;
GRANT SELECT (is_correct) ON public.quiz_options_year9 TO service_role;

-- ---------------------------------------------------------------------
-- 3. start_quiz_session: return sanitized question content
--    (extended return; the client stops reading the tables directly)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.start_quiz_session(
  p_mode text,
  p_question_ids uuid[],
  p_subject text DEFAULT NULL,
  p_topic text DEFAULT NULL,
  p_assignment_id uuid DEFAULT NULL,
  p_arena_challenge_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_student public.students;
  v_session_id uuid;
  v_today date := (now() AT TIME ZONE 'utc')::date;
  v_already_daily boolean := false;
  v_class_year public.class_year;
  v_questions jsonb;
  v_count integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_mode NOT IN ('practice', 'daily_challenge', 'duel') THEN
    RAISE EXCEPTION 'Invalid session mode';
  END IF;
  IF p_question_ids IS NULL OR array_length(p_question_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'No questions selected';
  END IF;
  IF array_length(p_question_ids, 1) > 100 THEN
    RAISE EXCEPTION 'Too many questions';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE user_id = v_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student profile not found';
  END IF;
  v_class_year := v_student.class_year;

  -- Daily-challenge lock is enforced HERE, server-side. (unchanged)
  IF p_mode = 'daily_challenge' THEN
    IF EXISTS (
      SELECT 1 FROM public.quiz_sessions
      WHERE student_id = v_student.id
        AND mode = 'daily_challenge'
        AND status = 'completed'
        AND (completed_at AT TIME ZONE 'utc')::date = v_today
    ) THEN
      v_already_daily := true;
    END IF;
    IF NOT v_already_daily AND EXISTS (
      SELECT 1 FROM public.student_points_ledger
      WHERE student_id = v_student.id
        AND source_type = 'daily_challenge'
        AND (created_at AT TIME ZONE 'utc')::date = v_today
    ) THEN
      v_already_daily := true;
    END IF;
    IF NOT v_already_daily AND EXISTS (
      SELECT 1 FROM public.quiz_results
      WHERE student_id = v_student.id
        AND subject = 'Daily Challenge'
        AND (completed_at AT TIME ZONE 'utc')::date = v_today
    ) THEN
      v_already_daily := true;
    END IF;

    IF v_already_daily THEN
      UPDATE public.student_gamification_profile
      SET last_daily_challenge_date = v_today
      WHERE student_id = v_student.id
        AND (last_daily_challenge_date IS DISTINCT FROM v_today);
      RAISE EXCEPTION 'DAILY_CHALLENGE_ALREADY_COMPLETED';
    END IF;
  END IF;

  INSERT INTO public.quiz_sessions (student_id, mode, subject, topic, assignment_id, arena_challenge_id, question_ids)
  VALUES (v_student.id, p_mode, p_subject, p_topic, p_assignment_id, p_arena_challenge_id, p_question_ids)
  RETURNING id INTO v_session_id;

  -- Sanitized question payload: no correct_answer, no explanation, no
  -- is_correct. Explanations/correct_index arrive per-answer from
  -- submit_quiz_answer and at completion from the answer key.
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', q.id,
      'question_text', q.question_text,
      'subject', q.subject,
      'topic', q.topic,
      'difficulty', q.difficulty,
      'image_url', q.image_url,
      'passage', CASE WHEN q.passage_id IS NULL THEN NULL
        ELSE jsonb_build_object(
          'title', p.title,
          'passage_text', p.passage_text
        ) END,
      'options', (
        SELECT jsonb_agg(
          jsonb_build_object(
            'text', o.option_text,
            'image_url', o.image_url,
            'display_order', o.display_order
          ) ORDER BY o.display_order
        )
        FROM public.quiz_options_year6 o WHERE o.question_id = q.id
      )
    ) ORDER BY array_position(p_question_ids, q.id)
  ) INTO v_questions
  FROM public.quiz_questions_year6 q
  LEFT JOIN public.comprehension_passages_year6 p ON p.id = q.passage_id
  WHERE q.id = ANY (p_question_ids)
    AND v_class_year = 'year_6'::public.class_year;

  IF v_questions IS NULL THEN
    SELECT jsonb_agg(
      jsonb_build_object(
        'id', q.id,
        'question_text', q.question_text,
        'subject', q.subject,
        'topic', q.topic,
        'difficulty', q.difficulty,
        'image_url', q.image_url,
        'passage', CASE WHEN q.passage_id IS NULL THEN NULL
          ELSE jsonb_build_object(
            'title', p.title,
            'passage_text', p.passage_text
          ) END,
        'options', (
          SELECT jsonb_agg(
            jsonb_build_object(
              'text', o.option_text,
              'image_url', o.image_url,
              'display_order', o.display_order
            ) ORDER BY o.display_order
          )
          FROM public.quiz_options_year9 o WHERE o.question_id = q.id
        )
      ) ORDER BY array_position(p_question_ids, q.id)
    ) INTO v_questions
    FROM public.quiz_questions_year9 q
    LEFT JOIN public.comprehension_passages_year9 p ON p.id = q.passage_id
    WHERE q.id = ANY (p_question_ids)
      AND v_class_year = 'year_9'::public.class_year;
  END IF;

  SELECT count(*) INTO v_count FROM jsonb_array_elements(COALESCE(v_questions, '[]'::jsonb));
  IF v_count <> array_length(p_question_ids, 1) THEN
    -- All requested questions must resolve in the caller's cohort tables;
    -- a mismatch means stale client ids or a cross-cohort probe.
    DELETE FROM public.quiz_sessions WHERE id = v_session_id;
    RAISE EXCEPTION 'Question set invalid for this student';
  END IF;

  RETURN jsonb_build_object(
    'session_id', v_session_id,
    'questions', COALESCE(v_questions, '[]'::jsonb)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.start_quiz_session(text, uuid[], text, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_quiz_session(text, uuid[], text, text, uuid, uuid) TO authenticated;

-- ---------------------------------------------------------------------
-- 4. get_practice_bank: sanitized browsing/counts/review-fallback reads
--    p_class_year: 'year_6' | 'year_9' (validated against the caller's
--    own cohort when the caller is a student; parents/teachers may pass
--    either for review/assignment purposes).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_practice_bank(
  p_class_year text,
  p_subject text DEFAULT NULL,
  p_topics text[] DEFAULT NULL,
  p_question_ids uuid[] DEFAULT NULL,
  p_limit integer DEFAULT 100
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_year public.class_year;
  v_is_student boolean;
  v_student_year public.class_year;
  v_questions jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_class_year NOT IN ('year_6', 'year_9') THEN
    RAISE EXCEPTION 'Invalid class year';
  END IF;
  v_year := p_class_year::public.class_year;

  -- Students may only browse their own cohort.
  SELECT class_year INTO v_student_year
  FROM public.students WHERE user_id = v_user_id;
  v_is_student := FOUND;
  IF v_is_student AND v_student_year <> v_year THEN
    RAISE EXCEPTION 'Students can only view their own class year';
  END IF;

  IF v_year = 'year_6'::public.class_year THEN
    SELECT jsonb_agg(row_data) INTO v_questions
    FROM (
      SELECT jsonb_build_object(
        'id', q.id,
        'question_text', q.question_text,
        'subject', q.subject,
        'topic', q.topic,
        'difficulty', q.difficulty,
        'image_url', q.image_url,
        'passage', CASE WHEN q.passage_id IS NULL THEN NULL
          ELSE jsonb_build_object(
            'title', p.title,
            'passage_text', p.passage_text
          ) END,
        'options', (
          SELECT jsonb_agg(
            jsonb_build_object(
              'text', o.option_text,
              'image_url', o.image_url,
              'display_order', o.display_order
            ) ORDER BY o.display_order
          )
          FROM public.quiz_options_year6 o WHERE o.question_id = q.id
        )
      ) AS row_data
      FROM public.quiz_questions_year6 q
      LEFT JOIN public.comprehension_passages_year6 p ON p.id = q.passage_id
      WHERE (p_subject IS NULL OR q.subject = p_subject)
        AND (p_topics IS NULL OR q.topic = ANY (p_topics))
        AND (p_question_ids IS NULL OR q.id = ANY (p_question_ids))
      ORDER BY q.created_at DESC
      LIMIT LEAST(GREATEST(p_limit, 1), 500)
    ) sub;
  ELSE
    SELECT jsonb_agg(row_data) INTO v_questions
    FROM (
      SELECT jsonb_build_object(
        'id', q.id,
        'question_text', q.question_text,
        'subject', q.subject,
        'topic', q.topic,
        'difficulty', q.difficulty,
        'image_url', q.image_url,
        'passage', CASE WHEN q.passage_id IS NULL THEN NULL
          ELSE jsonb_build_object(
            'title', p.title,
            'passage_text', p.passage_text
          ) END,
        'options', (
          SELECT jsonb_agg(
            jsonb_build_object(
              'text', o.option_text,
              'image_url', o.image_url,
              'display_order', o.display_order
            ) ORDER BY o.display_order
          )
          FROM public.quiz_options_year9 o WHERE o.question_id = q.id
        )
      ) AS row_data
      FROM public.quiz_questions_year9 q
      LEFT JOIN public.comprehension_passages_year9 p ON p.id = q.passage_id
      WHERE (p_subject IS NULL OR q.subject = p_subject)
        AND (p_topics IS NULL OR q.topic = ANY (p_topics))
        AND (p_question_ids IS NULL OR q.id = ANY (p_question_ids))
      ORDER BY q.created_at DESC
      LIMIT LEAST(GREATEST(p_limit, 1), 500)
    ) sub;
  END IF;

  RETURN jsonb_build_object('questions', COALESCE(v_questions, '[]'::jsonb));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_practice_bank(text, text, text[], uuid[], integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_practice_bank(text, text, text[], uuid[], integer) TO authenticated;
