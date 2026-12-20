-- =====================================================================
-- Numbers of questions in the bank are for admins only (2026-12-20).
-- docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, section 12.
--
-- The two views below give the exact number of questions of every subject
-- and topic of a cohort. Until now they were open to visitors and to every
-- signed-in user, and a view runs with its owner's rights, so the rules on
-- the question tables did not apply to it: a visitor could read the whole
-- list through the API.
--
-- From this file on only the service role may read them. The one reader left
-- is the Edge Function quiz-utilities (action get-metadata), which lists
-- subjects and topics through the service role and answers without a number.
-- No screen reads the views any more.
--
-- Applied on 2026-12-20, after a rehearsal that rolled back, once BOTH
-- sites served the client that reads no view (pull request #63, released
-- to production by #64). The file waited for that release: the old client
-- read the views directly, from the practice page, the quick duel dialog
-- and the parent's dialog, and would have shown no topics.
--
-- ROLLBACK: at the end of the file.
-- =====================================================================

REVOKE ALL PRIVILEGES ON public.topic_question_counts_year6 FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON public.topic_question_counts_year9 FROM anon, authenticated;

-- The service role keeps what it had. Said again, so that the file says who may read.
GRANT SELECT ON public.topic_question_counts_year6 TO service_role;
GRANT SELECT ON public.topic_question_counts_year9 TO service_role;

-- So that the API stops offering the two views to the other roles at once.
-- The database refuses them either way.
NOTIFY pgrst, 'reload schema';

-- =====================================================================
-- ROLLBACK. Gives the two roles back exactly what the file took from them:
-- every privilege, as the project's default privileges give it to a new
-- view (read on live before the file was written).
-- =====================================================================
/*
GRANT ALL PRIVILEGES ON public.topic_question_counts_year6 TO anon, authenticated;
GRANT ALL PRIVILEGES ON public.topic_question_counts_year9 TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
*/
