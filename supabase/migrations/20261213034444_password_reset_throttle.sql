-- =====================================================================
-- Phase S1 (docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, finding H1):
-- request log behind the throttle in the send-password-reset Edge Function.
--
-- The function is public (verify_jwt = false) and mails a recovery link for any
-- address it is asked about, with no limit of its own. Before it generates a
-- link it now counts the requests in this table:
--   3 per e-mail address in 15 minutes   (email_hash = SHA-256 of the address)
--   20 per client IP in an hour
-- A row is written only when a mail was sent. The function deletes rows older
-- than a day as it goes.
--
-- Only the hash of the address is stored, never the address. RLS is enabled
-- with no policies: the table is for the service role only, the same as
-- verification_request_log (20261207201000).
--
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.password_reset_request_log;
-- =====================================================================

-- Never queue behind another session's lock.
SET lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.password_reset_request_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_hash text NOT NULL,
  request_ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_log_email_time
  ON public.password_reset_request_log (email_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_password_reset_log_ip_time
  ON public.password_reset_request_log (request_ip, created_at DESC);

ALTER TABLE public.password_reset_request_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.password_reset_request_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.password_reset_request_log TO service_role;
