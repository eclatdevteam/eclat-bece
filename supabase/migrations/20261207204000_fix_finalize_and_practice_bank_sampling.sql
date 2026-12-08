-- =====================================================================
-- Daily Challenge & Quiz Finalization Hotfix
-- =====================================================================
-- Fixes two regressions introduced during security audit phases 3 and 5:
--
-- 1. public.finalize_quiz_session (Phase 5, PR #38):
--    complete-quiz-session invokes finalize_quiz_session with the
--    service_role client (admin.rpc), where auth.uid() is always NULL.
--    Because finalize_quiz_session checked auth.uid() IS NULL, every
--    quiz completion failed with HTTP 500 ("Not authenticated"),
--    leaving quiz_sessions stuck in 'in_progress', writing no
--    quiz_results or EP ledger entries, and failing to lock Daily
--    Challenges. Additionally, GRANT EXECUTE TO authenticated allowed
--    direct client calls with arbitrary p_awards.
--
--    Fix: make finalize_quiz_session service_role-only (matching
--    update_student_cohort_points / assign_student_to_weekly_cohort),
--    look up the session by p_session_id (the Edge Function already
--    authorizes student.user_id === userId), fix the ::date cast on
--    last_qualifying_date, and REVOKE EXECUTE from authenticated.
--
-- 2. public.get_practice_bank (Phase 3, PR #36):
--    Used ORDER BY q.created_at DESC LIMIT 500, which returned 80%
--    Computer Science on Year 6 (excluding 6 of 9 subjects) and 100%
--    Basic Science on Year 9 (excluding 4 of 5 subjects) whenever
--    p_subject IS NULL (Daily Challenge / Mixed Topics), and limited
--    single-subject practice to only the 500 most recently uploaded rows.
--
--    Fix: sample across the entire bank via random UUIDv4 pivots backed
--    by idx_quiz_questions_year{6,9}_subject_id (subject, id). When
--    p_subject IS NULL AND p_topics IS NULL AND p_question_ids IS NULL,
--    stratify round-robin across every subject in the cohort so Daily
--    Challenges always draw a balanced mix of all subjects (~8 ms ID
--    selection instead of scanning all 49k rows).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. finalize_quiz_session: service_role-only atomic commit point
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_quiz_session(
  p_session_id uuid,
  p_awards jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.quiz_sessions;
  v_student public.students;
  v_correct_count integer;
  v_total integer;
  v_percentage integer;
  v_result_id uuid;
  v_net_ep integer := COALESCE((p_awards->>'netSessionEP')::int, 0);
  v_ledger jsonb := COALESCE(p_awards->'ledgerEntries', '[]'::jsonb);
  v_profile_updates jsonb := COALESCE(p_awards->'profileUpdates', '{}'::jsonb);
BEGIN
  IF COALESCE(auth.jwt() ->> 'role', '') <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: service_role required';
  END IF;

  SELECT qs.* INTO v_session
  FROM public.quiz_sessions qs
  WHERE qs.id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;

  -- Double-complete guard: claim the session atomically. A second call
  -- (retry, double click, parallel client) finds 0 rows and 409s.
  UPDATE public.quiz_sessions
    SET status = 'completing'
    WHERE id = p_session_id
      AND (status = 'in_progress'
           OR (status = 'completing' AND completed_at IS NULL AND started_at < now() - interval '5 minutes'));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SESSION_ALREADY_COMPLETED';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = v_session.student_id;
  SELECT count(*) INTO v_total FROM public.quiz_session_answers WHERE session_id = p_session_id;
  IF v_total = 0 THEN
    RAISE EXCEPTION 'Session has no recorded answers';
  END IF;
  SELECT count(*) INTO v_correct_count
  FROM public.quiz_session_answers WHERE session_id = p_session_id AND is_correct;
  v_percentage := round(v_correct_count::numeric * 100 / v_total)::int;

  -- 1. quiz_results
  INSERT INTO public.quiz_results (student_id, subject, score, total_questions, correct_answers)
  VALUES (
    v_student.id,
    CASE WHEN v_session.mode = 'daily_challenge' THEN 'Daily Challenge'
         ELSE COALESCE(v_session.subject, 'Mixed Topics') END,
    v_percentage,
    v_total,
    v_correct_count
  )
  RETURNING id INTO v_result_id;

  -- 2. points ledger (append-only journal; reference the new result)
  INSERT INTO public.student_points_ledger (student_id, amount, source_type, reference_id, metadata)
  SELECT
    v_student.id,
    (entry->>'amount')::int,
    entry->>'source_type',
    v_result_id,
    entry->'metadata'
  FROM jsonb_array_elements(v_ledger) AS entry
  WHERE COALESCE((entry->>'amount')::int, 0) <> 0;

  -- 3. gamification profile (engine-computed values applied verbatim)
  INSERT INTO public.student_gamification_profile AS p (student_id)
  VALUES (v_student.id)
  ON CONFLICT (student_id) DO NOTHING;

  UPDATE public.student_gamification_profile p
    SET
      lifetime_ep = p.lifetime_ep + v_net_ep,
      weekly_ep = p.weekly_ep + v_net_ep,
      monthly_ep = p.monthly_ep + v_net_ep,
      current_level = COALESCE((v_profile_updates->>'current_level')::int, p.current_level),
      streak_count = COALESCE((v_profile_updates->>'streak_count')::int, p.streak_count),
      longest_streak = COALESCE((v_profile_updates->>'longest_streak')::int, p.longest_streak),
      last_qualifying_date = COALESCE((v_profile_updates->>'last_qualifying_date')::date, p.last_qualifying_date),
      streak_shields = COALESCE((v_profile_updates->>'streak_shields')::int, p.streak_shields),
      last_daily_challenge_date = COALESCE(
        (v_profile_updates->>'last_daily_challenge_date')::date,
        p.last_daily_challenge_date),
      updated_at = now()
    WHERE p.student_id = v_student.id;

  -- 4. league cohort points
  PERFORM public.update_student_cohort_points(v_student.id, v_net_ep);

  -- 5. assignment completion
  IF v_session.assignment_id IS NOT NULL THEN
    UPDATE public.practice_assignments
      SET status = 'completed',
          score = v_percentage,
          completed_at = now()
      WHERE id = v_session.assignment_id;
  END IF;

  -- 6. Commit point: mark completed
  UPDATE public.quiz_sessions
    SET status = 'completed', completed_at = now()
    WHERE id = p_session_id;

  RETURN jsonb_build_object(
    'quizResultId', v_result_id,
    'score', v_percentage,
    'totalQuestions', v_total,
    'correctAnswers', v_correct_count
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.finalize_quiz_session(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_quiz_session(uuid, jsonb) TO service_role;

-- ---------------------------------------------------------------------
-- 2. get_practice_bank: stratified random sampling across full bank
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
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_pivot uuid := gen_random_uuid();
  v_picked_ids uuid[];
  v_questions jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  BEGIN
    v_year := p_class_year::public.class_year;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'Invalid class year: %', p_class_year;
  END;

  -- Students can only read their own cohort's bank; teachers/parents/schools/admins
  -- may read either cohort for assignment creation and review.
  SELECT class_year INTO v_student_year
  FROM public.students WHERE user_id = v_user_id LIMIT 1;
  v_is_student := FOUND;

  IF NOT v_is_student
     AND NOT public.has_role(v_user_id, 'admin'::public.app_role)
     AND NOT public.has_role(v_user_id, 'teacher'::public.app_role)
     AND NOT public.has_role(v_user_id, 'parent'::public.app_role)
     AND NOT public.has_role(v_user_id, 'school'::public.app_role) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF v_is_student AND v_student_year <> v_year THEN
    RAISE EXCEPTION 'Students can only view their own class year';
  END IF;

  IF v_year = 'year_6'::public.class_year THEN
    IF p_question_ids IS NOT NULL THEN
      SELECT ARRAY(
        SELECT q.id
        FROM public.quiz_questions_year6 q
        WHERE q.id = ANY (p_question_ids)
          AND (p_subject IS NULL OR q.subject = p_subject)
          AND (p_topics IS NULL OR q.topic = ANY (p_topics))
        LIMIT v_limit
      ) INTO v_picked_ids;
    ELSIF p_subject IS NOT NULL THEN
      SELECT ARRAY(
        SELECT sub.id
        FROM (
          (
            SELECT q.id, 1 AS pass
            FROM public.quiz_questions_year6 q
            WHERE q.subject = p_subject
              AND (p_topics IS NULL OR q.topic = ANY (p_topics))
              AND q.id >= v_pivot
            ORDER BY q.id ASC
            LIMIT v_limit
          )
          UNION ALL
          (
            SELECT q.id, 2 AS pass
            FROM public.quiz_questions_year6 q
            WHERE q.subject = p_subject
              AND (p_topics IS NULL OR q.topic = ANY (p_topics))
              AND q.id < v_pivot
            ORDER BY q.id ASC
            LIMIT v_limit
          )
          ORDER BY pass, id
          LIMIT v_limit
        ) sub
      ) INTO v_picked_ids;
    ELSIF p_topics IS NOT NULL THEN
      SELECT ARRAY(
        SELECT q.id
        FROM public.quiz_questions_year6 q
        WHERE q.topic = ANY (p_topics)
        ORDER BY random()
        LIMIT v_limit
      ) INTO v_picked_ids;
    ELSE
      WITH RECURSIVE distinct_subjects AS (
        (
          SELECT subject
          FROM public.quiz_questions_year6
          WHERE subject IS NOT NULL
          ORDER BY subject ASC
          LIMIT 1
        )
        UNION ALL
        SELECT next_s.subject
        FROM distinct_subjects ds
        CROSS JOIN LATERAL (
          SELECT q.subject
          FROM public.quiz_questions_year6 q
          WHERE q.subject > ds.subject
          ORDER BY q.subject ASC
          LIMIT 1
        ) next_s
      ),
      subjects_with_pivot AS (
        SELECT
          subject,
          gen_random_uuid() AS pivot,
          LEAST(
            v_limit,
            GREATEST(1, CEIL(v_limit::numeric * 1.5 / NULLIF(COUNT(*) OVER (), 0))::int)
          ) AS per_subject
        FROM distinct_subjects
      )
      SELECT ARRAY(
        SELECT picked.id
        FROM (
          SELECT sub.id, sub.rn
          FROM subjects_with_pivot s
          CROSS JOIN LATERAL (
            SELECT u.id, row_number() OVER () AS rn
            FROM (
              (
                SELECT q.id, 1 AS pass
                FROM public.quiz_questions_year6 q
                WHERE q.subject = s.subject AND q.id >= s.pivot
                ORDER BY q.id ASC
                LIMIT s.per_subject
              )
              UNION ALL
              (
                SELECT q.id, 2 AS pass
                FROM public.quiz_questions_year6 q
                WHERE q.subject = s.subject AND q.id < s.pivot
                ORDER BY q.id ASC
                LIMIT s.per_subject
              )
              ORDER BY pass, id
              LIMIT s.per_subject
            ) u
          ) sub
          ORDER BY sub.rn, random()
          LIMIT v_limit
        ) picked
      ) INTO v_picked_ids;
    END IF;

    SELECT jsonb_agg(
      row_data ORDER BY
        CASE WHEN p_question_ids IS NOT NULL THEN array_position(p_question_ids, q_id) ELSE NULL END NULLS LAST,
        random()
    ) INTO v_questions
    FROM (
      SELECT
        q.id AS q_id,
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
        ) AS row_data
      FROM public.quiz_questions_year6 q
      LEFT JOIN public.comprehension_passages_year6 p ON p.id = q.passage_id
      WHERE q.id = ANY (COALESCE(v_picked_ids, ARRAY[]::uuid[]))
    ) sub;
  ELSE
    IF p_question_ids IS NOT NULL THEN
      SELECT ARRAY(
        SELECT q.id
        FROM public.quiz_questions_year9 q
        WHERE q.id = ANY (p_question_ids)
          AND (p_subject IS NULL OR q.subject = p_subject)
          AND (p_topics IS NULL OR q.topic = ANY (p_topics))
        LIMIT v_limit
      ) INTO v_picked_ids;
    ELSIF p_subject IS NOT NULL THEN
      SELECT ARRAY(
        SELECT sub.id
        FROM (
          (
            SELECT q.id, 1 AS pass
            FROM public.quiz_questions_year9 q
            WHERE q.subject = p_subject
              AND (p_topics IS NULL OR q.topic = ANY (p_topics))
              AND q.id >= v_pivot
            ORDER BY q.id ASC
            LIMIT v_limit
          )
          UNION ALL
          (
            SELECT q.id, 2 AS pass
            FROM public.quiz_questions_year9 q
            WHERE q.subject = p_subject
              AND (p_topics IS NULL OR q.topic = ANY (p_topics))
              AND q.id < v_pivot
            ORDER BY q.id ASC
            LIMIT v_limit
          )
          ORDER BY pass, id
          LIMIT v_limit
        ) sub
      ) INTO v_picked_ids;
    ELSIF p_topics IS NOT NULL THEN
      SELECT ARRAY(
        SELECT q.id
        FROM public.quiz_questions_year9 q
        WHERE q.topic = ANY (p_topics)
        ORDER BY random()
        LIMIT v_limit
      ) INTO v_picked_ids;
    ELSE
      WITH RECURSIVE distinct_subjects AS (
        (
          SELECT subject
          FROM public.quiz_questions_year9
          WHERE subject IS NOT NULL
          ORDER BY subject ASC
          LIMIT 1
        )
        UNION ALL
        SELECT next_s.subject
        FROM distinct_subjects ds
        CROSS JOIN LATERAL (
          SELECT q.subject
          FROM public.quiz_questions_year9 q
          WHERE q.subject > ds.subject
          ORDER BY q.subject ASC
          LIMIT 1
        ) next_s
      ),
      subjects_with_pivot AS (
        SELECT
          subject,
          gen_random_uuid() AS pivot,
          LEAST(
            v_limit,
            GREATEST(1, CEIL(v_limit::numeric * 1.5 / NULLIF(COUNT(*) OVER (), 0))::int)
          ) AS per_subject
        FROM distinct_subjects
      )
      SELECT ARRAY(
        SELECT picked.id
        FROM (
          SELECT sub.id, sub.rn
          FROM subjects_with_pivot s
          CROSS JOIN LATERAL (
            SELECT u.id, row_number() OVER () AS rn
            FROM (
              (
                SELECT q.id, 1 AS pass
                FROM public.quiz_questions_year9 q
                WHERE q.subject = s.subject AND q.id >= s.pivot
                ORDER BY q.id ASC
                LIMIT s.per_subject
              )
              UNION ALL
              (
                SELECT q.id, 2 AS pass
                FROM public.quiz_questions_year9 q
                WHERE q.subject = s.subject AND q.id < s.pivot
                ORDER BY q.id ASC
                LIMIT s.per_subject
              )
              ORDER BY pass, id
              LIMIT s.per_subject
            ) u
          ) sub
          ORDER BY sub.rn, random()
          LIMIT v_limit
        ) picked
      ) INTO v_picked_ids;
    END IF;

    SELECT jsonb_agg(
      row_data ORDER BY
        CASE WHEN p_question_ids IS NOT NULL THEN array_position(p_question_ids, q_id) ELSE NULL END NULLS LAST,
        random()
    ) INTO v_questions
    FROM (
      SELECT
        q.id AS q_id,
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
        ) AS row_data
      FROM public.quiz_questions_year9 q
      LEFT JOIN public.comprehension_passages_year9 p ON p.id = q.passage_id
      WHERE q.id = ANY (COALESCE(v_picked_ids, ARRAY[]::uuid[]))
    ) sub;
  END IF;

  RETURN jsonb_build_object('questions', COALESCE(v_questions, '[]'::jsonb));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_practice_bank(text, text, text[], uuid[], integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_practice_bank(text, text, text[], uuid[], integer) TO authenticated;
