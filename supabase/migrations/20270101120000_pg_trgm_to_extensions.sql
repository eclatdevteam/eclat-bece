-- =====================================================================
-- pg_trgm leaves the public schema (plan section 7.4, N8; the owner's
-- list of 2027-01-01, "pg_trgm in public").
--
-- The extension was installed in public, which put its 31 functions into
-- the schema the API offers (platform lint 0014). No client and no Edge
-- Function calls one of them.
--
-- One function of the application uses the extension,
-- find_duplicate_question_clusters: it calls set_limit and similarity and
-- the operator % without naming their schema, and its search_path named
-- public only. That path gains extensions, and nothing else in the
-- function moves. The two indexes that use gin_trgm_ops hold the operator
-- class by its identity, not by its name, so they stay as they are.
--
-- Read on live on 2027-01-01, before this file was written: pg_trgm 1.6
-- in public; no view, rule, trigger or scheduled job names a function of
-- the extension; the schema extensions exists, and anon and authenticated
-- may use it and may not create in it, as in public.
--
-- After this file the API no longer offers the 31 functions: a request
-- for one of them answers that the API does not know it.
--
-- ROLLBACK: the comment block at the end.
-- =====================================================================

ALTER EXTENSION pg_trgm SET SCHEMA extensions;

ALTER FUNCTION public.find_duplicate_question_clusters(text, text, text, double precision)
  SET search_path TO public, extensions;

-- So that the API stops offering the extension's functions at once.
NOTIFY pgrst, 'reload schema';

/*
-- ROLLBACK
ALTER FUNCTION public.find_duplicate_question_clusters(text, text, text, double precision)
  SET search_path TO 'public';
ALTER EXTENSION pg_trgm SET SCHEMA public;
NOTIFY pgrst, 'reload schema';
*/
