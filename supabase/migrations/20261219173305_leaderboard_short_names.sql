-- =====================================================================
-- S4  Leaderboard: the name is shortened in the database, and a visitor
-- gets no id and no photo link (M4).
-- docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, 5.3 and §10, item 1. The
-- leaderboard is on the public home page and on /leaderboard, so it stays
-- readable by visitors. But get_public_leaderboard answered anyone with
-- each student's full name, id and photo link, and only the home page
-- shortened the name, in the browser. /leaderboard, the student's page and
-- the school's page printed the full name, and the top three on the home
-- page carried it in their hover text.
--
-- The owner decided on 2026-12-19: keep the leaderboard public and shorten
-- the name where it comes from.
--
-- 1. name. The first word and the initial of the last word: "Chiamaka O.".
--    A name of one word stays as it is, as the home page already showed it.
--    The same for every caller, signed in or not.
-- 2. student_id and avatar_url. Only for a signed-in caller; a visitor
--    gets null in both, so no id and no photo link. Where the home page
--    showed a child's photo to a visitor, it now shows the initials.
--
-- Nothing else changes: the same boards, the same rows in the same order,
-- the same points, schools and levels. The client needs no change. It
-- already reads a missing id and a missing photo, and it shows the name it
-- is given.
--
-- Still as it was, for the owner to decide (plan §10.1): a signed-in user
-- receives the id and the photo link of every student on the boards, and
-- anybody can sign up. Dropping both for every caller needs the client to
-- mark the signed-in student from a flag instead of from the id.
--
-- ROLLBACK: the previous definition is in the comment block at the end.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.get_public_leaderboard()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    result JSON;
BEGIN
    SELECT json_build_object(
        -- 1. Weekly Leaderboard (Monday 00:00 UTC to Sunday 23:59 UTC)
        'weekly', (
            SELECT COALESCE(json_agg(t), '[]'::json)
            FROM (
                SELECT 
                    -- A visitor gets no id and no photo link. A signed-in caller does, as before.
                    CASE WHEN auth.uid() IS NULL THEN NULL ELSE s.id END as student_id,
                    -- "Chiamaka Okonkwo" becomes "Chiamaka O.". A name of one word stays as it is.
                    COALESCE((SELECT CASE WHEN coalesce(array_length(w, 1), 0) < 2 THEN w[1]
                                          ELSE w[1] || ' ' || upper(left(w[array_length(w, 1)], 1)) || '.' END
                                FROM array_remove(regexp_split_to_array(COALESCE(NULLIF(BTRIM(p.full_name), ''), p.username, 'Learner'), '[[:space:]]+'), '') AS w),
                             'Learner') as name,
                    COALESCE(sch.school_name, 'Independent Scholar') as school,
                    s.school_id,
                    COALESCE(sgp.current_level, 1) as level,
                    COALESCE(sgp.current_league_tier, 1) as league_tier,
                    COALESCE(sgp.weekly_ep, 0)::int as points,
                    CASE WHEN auth.uid() IS NULL THEN NULL ELSE p.avatar_url END as avatar_url
                FROM students s
                LEFT JOIN profiles p ON s.user_id = p.id
                LEFT JOIN schools sch ON s.school_id = sch.id
                LEFT JOIN student_gamification_profile sgp ON sgp.student_id = s.id
                ORDER BY points DESC, name ASC
                LIMIT 20
            ) t
        ),
        -- 2. Monthly Leaderboard (National Championship)
        'monthly', (
            SELECT COALESCE(json_agg(t), '[]'::json)
            FROM (
                SELECT 
                    -- A visitor gets no id and no photo link. A signed-in caller does, as before.
                    CASE WHEN auth.uid() IS NULL THEN NULL ELSE s.id END as student_id,
                    -- "Chiamaka Okonkwo" becomes "Chiamaka O.". A name of one word stays as it is.
                    COALESCE((SELECT CASE WHEN coalesce(array_length(w, 1), 0) < 2 THEN w[1]
                                          ELSE w[1] || ' ' || upper(left(w[array_length(w, 1)], 1)) || '.' END
                                FROM array_remove(regexp_split_to_array(COALESCE(NULLIF(BTRIM(p.full_name), ''), p.username, 'Learner'), '[[:space:]]+'), '') AS w),
                             'Learner') as name,
                    COALESCE(sch.school_name, 'Independent Scholar') as school,
                    s.school_id,
                    COALESCE(sgp.current_level, 1) as level,
                    COALESCE(sgp.current_league_tier, 1) as league_tier,
                    COALESCE(sgp.monthly_ep, 0)::int as points,
                    CASE WHEN auth.uid() IS NULL THEN NULL ELSE p.avatar_url END as avatar_url
                FROM students s
                LEFT JOIN profiles p ON s.user_id = p.id
                LEFT JOIN schools sch ON s.school_id = sch.id
                LEFT JOIN student_gamification_profile sgp ON sgp.student_id = s.id
                ORDER BY points DESC, name ASC
                LIMIT 20
            ) t
        ),
        -- 3. All-Time Hall of Fame
        'all_time', (
            SELECT COALESCE(json_agg(t), '[]'::json)
            FROM (
                SELECT 
                    -- A visitor gets no id and no photo link. A signed-in caller does, as before.
                    CASE WHEN auth.uid() IS NULL THEN NULL ELSE s.id END as student_id,
                    -- "Chiamaka Okonkwo" becomes "Chiamaka O.". A name of one word stays as it is.
                    COALESCE((SELECT CASE WHEN coalesce(array_length(w, 1), 0) < 2 THEN w[1]
                                          ELSE w[1] || ' ' || upper(left(w[array_length(w, 1)], 1)) || '.' END
                                FROM array_remove(regexp_split_to_array(COALESCE(NULLIF(BTRIM(p.full_name), ''), p.username, 'Learner'), '[[:space:]]+'), '') AS w),
                             'Learner') as name,
                    COALESCE(sch.school_name, 'Independent Scholar') as school,
                    s.school_id,
                    COALESCE(sgp.current_level, 1) as level,
                    COALESCE(sgp.current_league_tier, 1) as league_tier,
                    COALESCE(sgp.lifetime_ep, 0)::bigint as points,
                    CASE WHEN auth.uid() IS NULL THEN NULL ELSE p.avatar_url END as avatar_url
                FROM students s
                LEFT JOIN profiles p ON s.user_id = p.id
                LEFT JOIN schools sch ON s.school_id = sch.id
                LEFT JOIN student_gamification_profile sgp ON sgp.student_id = s.id
                ORDER BY points DESC, name ASC
                LIMIT 20
            ) t
        ),
        -- 4. Mathematics Specialist Leaderboard
        'math', (
            SELECT COALESCE(json_agg(t), '[]'::json)
            FROM (
                SELECT 
                    -- A visitor gets no id and no photo link. A signed-in caller does, as before.
                    CASE WHEN auth.uid() IS NULL THEN NULL ELSE s.id END as student_id,
                    -- "Chiamaka Okonkwo" becomes "Chiamaka O.". A name of one word stays as it is.
                    COALESCE((SELECT CASE WHEN coalesce(array_length(w, 1), 0) < 2 THEN w[1]
                                          ELSE w[1] || ' ' || upper(left(w[array_length(w, 1)], 1)) || '.' END
                                FROM array_remove(regexp_split_to_array(COALESCE(NULLIF(BTRIM(p.full_name), ''), p.username, 'Learner'), '[[:space:]]+'), '') AS w),
                             'Learner') as name,
                    COALESCE(sch.school_name, 'Independent Scholar') as school,
                    s.school_id,
                    COALESCE(sgp.current_level, 1) as level,
                    COALESCE(SUM(spl.amount), 0)::int as points,
                    CASE WHEN auth.uid() IS NULL THEN NULL ELSE p.avatar_url END as avatar_url
                FROM students s
                LEFT JOIN profiles p ON s.user_id = p.id
                LEFT JOIN schools sch ON s.school_id = sch.id
                LEFT JOIN student_gamification_profile sgp ON sgp.student_id = s.id
                JOIN student_points_ledger spl ON spl.student_id = s.id 
                  AND (spl.metadata->>'subject' ILIKE '%Math%')
                GROUP BY s.id, p.full_name, p.username, p.avatar_url, s.school_id, sch.school_name, sgp.current_level
                ORDER BY points DESC, name ASC
                LIMIT 20
            ) t
        ),
        -- 5. English Specialist Leaderboard
        'english', (
            SELECT COALESCE(json_agg(t), '[]'::json)
            FROM (
                SELECT 
                    -- A visitor gets no id and no photo link. A signed-in caller does, as before.
                    CASE WHEN auth.uid() IS NULL THEN NULL ELSE s.id END as student_id,
                    -- "Chiamaka Okonkwo" becomes "Chiamaka O.". A name of one word stays as it is.
                    COALESCE((SELECT CASE WHEN coalesce(array_length(w, 1), 0) < 2 THEN w[1]
                                          ELSE w[1] || ' ' || upper(left(w[array_length(w, 1)], 1)) || '.' END
                                FROM array_remove(regexp_split_to_array(COALESCE(NULLIF(BTRIM(p.full_name), ''), p.username, 'Learner'), '[[:space:]]+'), '') AS w),
                             'Learner') as name,
                    COALESCE(sch.school_name, 'Independent Scholar') as school,
                    s.school_id,
                    COALESCE(sgp.current_level, 1) as level,
                    COALESCE(SUM(spl.amount), 0)::int as points,
                    CASE WHEN auth.uid() IS NULL THEN NULL ELSE p.avatar_url END as avatar_url
                FROM students s
                LEFT JOIN profiles p ON s.user_id = p.id
                LEFT JOIN schools sch ON s.school_id = sch.id
                LEFT JOIN student_gamification_profile sgp ON sgp.student_id = s.id
                JOIN student_points_ledger spl ON spl.student_id = s.id 
                  AND (spl.metadata->>'subject' ILIKE '%English%')
                GROUP BY s.id, p.full_name, p.username, p.avatar_url, s.school_id, sch.school_name, sgp.current_level
                ORDER BY points DESC, name ASC
                LIMIT 20
            ) t
        ),
        -- 6. Science Specialist Leaderboard (Basic Science / BST)
        'science', (
            SELECT COALESCE(json_agg(t), '[]'::json)
            FROM (
                SELECT 
                    -- A visitor gets no id and no photo link. A signed-in caller does, as before.
                    CASE WHEN auth.uid() IS NULL THEN NULL ELSE s.id END as student_id,
                    -- "Chiamaka Okonkwo" becomes "Chiamaka O.". A name of one word stays as it is.
                    COALESCE((SELECT CASE WHEN coalesce(array_length(w, 1), 0) < 2 THEN w[1]
                                          ELSE w[1] || ' ' || upper(left(w[array_length(w, 1)], 1)) || '.' END
                                FROM array_remove(regexp_split_to_array(COALESCE(NULLIF(BTRIM(p.full_name), ''), p.username, 'Learner'), '[[:space:]]+'), '') AS w),
                             'Learner') as name,
                    COALESCE(sch.school_name, 'Independent Scholar') as school,
                    s.school_id,
                    COALESCE(sgp.current_level, 1) as level,
                    COALESCE(SUM(spl.amount), 0)::int as points,
                    CASE WHEN auth.uid() IS NULL THEN NULL ELSE p.avatar_url END as avatar_url
                FROM students s
                LEFT JOIN profiles p ON s.user_id = p.id
                LEFT JOIN schools sch ON s.school_id = sch.id
                LEFT JOIN student_gamification_profile sgp ON sgp.student_id = s.id
                JOIN student_points_ledger spl ON spl.student_id = s.id 
                  AND (spl.metadata->>'subject' ILIKE '%Sci%')
                GROUP BY s.id, p.full_name, p.username, p.avatar_url, s.school_id, sch.school_name, sgp.current_level
                ORDER BY points DESC, name ASC
                LIMIT 20
            ) t
        )
    ) INTO result;
    
    RETURN result;
END;
$function$;

-- =====================================================================
-- ROLLBACK. Everything as it was on live before this file.
-- =====================================================================
/*
CREATE OR REPLACE FUNCTION public.get_public_leaderboard()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    result JSON;
BEGIN
    SELECT json_build_object(
        -- 1. Weekly Leaderboard (Monday 00:00 UTC to Sunday 23:59 UTC)
        'weekly', (
            SELECT COALESCE(json_agg(t), '[]'::json)
            FROM (
                SELECT 
                    s.id as student_id,
                    COALESCE(NULLIF(p.full_name, ''), p.username, 'Learner') as name,
                    COALESCE(sch.school_name, 'Independent Scholar') as school,
                    s.school_id,
                    COALESCE(sgp.current_level, 1) as level,
                    COALESCE(sgp.current_league_tier, 1) as league_tier,
                    COALESCE(sgp.weekly_ep, 0)::int as points,
                    p.avatar_url as avatar_url
                FROM students s
                LEFT JOIN profiles p ON s.user_id = p.id
                LEFT JOIN schools sch ON s.school_id = sch.id
                LEFT JOIN student_gamification_profile sgp ON sgp.student_id = s.id
                ORDER BY points DESC, name ASC
                LIMIT 20
            ) t
        ),
        -- 2. Monthly Leaderboard (National Championship)
        'monthly', (
            SELECT COALESCE(json_agg(t), '[]'::json)
            FROM (
                SELECT 
                    s.id as student_id,
                    COALESCE(NULLIF(p.full_name, ''), p.username, 'Learner') as name,
                    COALESCE(sch.school_name, 'Independent Scholar') as school,
                    s.school_id,
                    COALESCE(sgp.current_level, 1) as level,
                    COALESCE(sgp.current_league_tier, 1) as league_tier,
                    COALESCE(sgp.monthly_ep, 0)::int as points,
                    p.avatar_url as avatar_url
                FROM students s
                LEFT JOIN profiles p ON s.user_id = p.id
                LEFT JOIN schools sch ON s.school_id = sch.id
                LEFT JOIN student_gamification_profile sgp ON sgp.student_id = s.id
                ORDER BY points DESC, name ASC
                LIMIT 20
            ) t
        ),
        -- 3. All-Time Hall of Fame
        'all_time', (
            SELECT COALESCE(json_agg(t), '[]'::json)
            FROM (
                SELECT 
                    s.id as student_id,
                    COALESCE(NULLIF(p.full_name, ''), p.username, 'Learner') as name,
                    COALESCE(sch.school_name, 'Independent Scholar') as school,
                    s.school_id,
                    COALESCE(sgp.current_level, 1) as level,
                    COALESCE(sgp.current_league_tier, 1) as league_tier,
                    COALESCE(sgp.lifetime_ep, 0)::bigint as points,
                    p.avatar_url as avatar_url
                FROM students s
                LEFT JOIN profiles p ON s.user_id = p.id
                LEFT JOIN schools sch ON s.school_id = sch.id
                LEFT JOIN student_gamification_profile sgp ON sgp.student_id = s.id
                ORDER BY points DESC, name ASC
                LIMIT 20
            ) t
        ),
        -- 4. Mathematics Specialist Leaderboard
        'math', (
            SELECT COALESCE(json_agg(t), '[]'::json)
            FROM (
                SELECT 
                    s.id as student_id,
                    COALESCE(NULLIF(p.full_name, ''), p.username, 'Learner') as name,
                    COALESCE(sch.school_name, 'Independent Scholar') as school,
                    s.school_id,
                    COALESCE(sgp.current_level, 1) as level,
                    COALESCE(SUM(spl.amount), 0)::int as points,
                    p.avatar_url as avatar_url
                FROM students s
                LEFT JOIN profiles p ON s.user_id = p.id
                LEFT JOIN schools sch ON s.school_id = sch.id
                LEFT JOIN student_gamification_profile sgp ON sgp.student_id = s.id
                JOIN student_points_ledger spl ON spl.student_id = s.id 
                  AND (spl.metadata->>'subject' ILIKE '%Math%')
                GROUP BY s.id, p.full_name, p.username, p.avatar_url, s.school_id, sch.school_name, sgp.current_level
                ORDER BY points DESC, name ASC
                LIMIT 20
            ) t
        ),
        -- 5. English Specialist Leaderboard
        'english', (
            SELECT COALESCE(json_agg(t), '[]'::json)
            FROM (
                SELECT 
                    s.id as student_id,
                    COALESCE(NULLIF(p.full_name, ''), p.username, 'Learner') as name,
                    COALESCE(sch.school_name, 'Independent Scholar') as school,
                    s.school_id,
                    COALESCE(sgp.current_level, 1) as level,
                    COALESCE(SUM(spl.amount), 0)::int as points,
                    p.avatar_url as avatar_url
                FROM students s
                LEFT JOIN profiles p ON s.user_id = p.id
                LEFT JOIN schools sch ON s.school_id = sch.id
                LEFT JOIN student_gamification_profile sgp ON sgp.student_id = s.id
                JOIN student_points_ledger spl ON spl.student_id = s.id 
                  AND (spl.metadata->>'subject' ILIKE '%English%')
                GROUP BY s.id, p.full_name, p.username, p.avatar_url, s.school_id, sch.school_name, sgp.current_level
                ORDER BY points DESC, name ASC
                LIMIT 20
            ) t
        ),
        -- 6. Science Specialist Leaderboard (Basic Science / BST)
        'science', (
            SELECT COALESCE(json_agg(t), '[]'::json)
            FROM (
                SELECT 
                    s.id as student_id,
                    COALESCE(NULLIF(p.full_name, ''), p.username, 'Learner') as name,
                    COALESCE(sch.school_name, 'Independent Scholar') as school,
                    s.school_id,
                    COALESCE(sgp.current_level, 1) as level,
                    COALESCE(SUM(spl.amount), 0)::int as points,
                    p.avatar_url as avatar_url
                FROM students s
                LEFT JOIN profiles p ON s.user_id = p.id
                LEFT JOIN schools sch ON s.school_id = sch.id
                LEFT JOIN student_gamification_profile sgp ON sgp.student_id = s.id
                JOIN student_points_ledger spl ON spl.student_id = s.id 
                  AND (spl.metadata->>'subject' ILIKE '%Sci%')
                GROUP BY s.id, p.full_name, p.username, p.avatar_url, s.school_id, sch.school_name, sgp.current_level
                ORDER BY points DESC, name ASC
                LIMIT 20
            ) t
        )
    ) INTO result;
    
    RETURN result;
END;
$function$;
*/
-- =====================================================================
-- end of ROLLBACK
-- =====================================================================
