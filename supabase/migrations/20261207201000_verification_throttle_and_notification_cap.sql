-- =====================================================================
-- Phase 7 (closes audit findings 3.4 and 3.10):
--   1. Per-IP verification email throttling table (verification_request_log)
--   2. Per-(user_id, type) hourly notification flood cap trigger on notifications
--
-- Finding 3.4: send-verification-email previously enforced only a per-user
-- 60-second cooldown, allowing rotating accounts from a single IP to abuse
-- email dispatch. public.verification_request_log backs a 10-requests/hour
-- per-IP limit with RLS enabled and zero policies (service_role only).
--
-- Finding 3.10: authenticated users can insert notifications for linked
-- accounts (e.g. parent_child_link_request). A BEFORE INSERT trigger caps
-- notifications at 50 per (user_id, type) per rolling 1-hour window.
-- SECURITY DEFINER is used so the count across NEW.user_id is accurate even
-- when the inserting user is a linked parent rather than the recipient.
--
-- ROLLBACK:
--   DROP TRIGGER IF EXISTS trg_enforce_notification_rate_limit ON public.notifications;
--   DROP FUNCTION IF EXISTS public.enforce_notification_rate_limit();
--   DROP INDEX IF EXISTS public.idx_notifications_user_type_created;
--   DROP TABLE IF EXISTS public.verification_request_log;
-- =====================================================================

-- 1. Per-IP verification request log (service_role only)
CREATE TABLE IF NOT EXISTS public.verification_request_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vrl_ip_time
  ON public.verification_request_log (request_ip, created_at DESC);

ALTER TABLE public.verification_request_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.verification_request_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.verification_request_log TO service_role;

-- 2. Notification flood cap (max 50 per recipient + type per rolling hour)
CREATE INDEX IF NOT EXISTS idx_notifications_user_type_created
  ON public.notifications (user_id, type, created_at DESC);

CREATE OR REPLACE FUNCTION public.enforce_notification_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  recent_count integer;
BEGIN
  SELECT count(*)
    INTO recent_count
    FROM public.notifications
   WHERE user_id = NEW.user_id
     AND type = NEW.type
     AND created_at >= (now() - interval '1 hour');

  IF recent_count >= 50 THEN
    RAISE EXCEPTION 'Notification rate limit exceeded'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_notification_rate_limit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enforce_notification_rate_limit() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_enforce_notification_rate_limit ON public.notifications;
CREATE TRIGGER trg_enforce_notification_rate_limit
  BEFORE INSERT ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_notification_rate_limit();
