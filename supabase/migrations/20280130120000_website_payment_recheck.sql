-- SQL 248 (2 Jan 2027): website payment safety, audit items 5 and 7.
--
-- Tausif, 2 Jan 2027: audit of the payment gateway integration, "fix now".
--
-- 1. Every 10 minutes: if a website payment is still open ("Payment not completed"), call the
--    storefront-payment-link function (mode "sweep"). It asks Razorpay / PhonePe whether the money
--    came and marks the order paid. Covers a shopper who pays and closes the page, and a webhook
--    that was lost or refused. Nothing is called while no payment is open.
-- 2. A staff login can no longer mark a Razorpay / PhonePe payment link paid by hand, or change
--    its amount or ids: only the server (webhook, popup check, the job above) does that.
--    UPI links (no gateway) stay as they are.
--
-- Safe to run twice. Needs the storefront-payment-link function deployed with mode "sweep"
-- (an older function answers "Invalid store" and nothing happens).
-- UNDO: SELECT cron.unschedule('website-payment-recheck');
--       DROP FUNCTION public.dispatch_website_payment_recheck();
--       DROP TRIGGER payment_links_gateway_guard ON public.payment_links;
--       DROP FUNCTION public.payment_links_gateway_guard();

-- ---------- 1. the 10-minute check ----------
CREATE OR REPLACE FUNCTION public.dispatch_website_payment_recheck()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_token text;
  v_request_id bigint;
  v_url text;
  v_anon text;
BEGIN
  IF auth.role() = 'anon' OR auth.role() = 'authenticated' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.payment_links pl
    WHERE pl.status = 'created'
      AND pl.website_order_id IS NOT NULL
      AND pl.gateway IN ('razorpay', 'phonepe')
      AND pl.created_at >= now() - interval '24 hours'
      AND pl.created_at <= now() - interval '3 minutes'
  ) THEN
    RETURN NULL;
  END IF;

  v_url := NULLIF(current_setting('app.supabase_url', true), '');
  v_anon := NULLIF(current_setting('app.supabase_anon_key', true), '');
  IF v_url IS NULL THEN
    v_url := 'https://lkbbrqcsbhqjvsxiorvp.supabase.co';
  END IF;
  IF v_anon IS NULL THEN
    v_anon := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxrYmJycWNzYmhxanZzeGlvcnZwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjI0NTAyMzIsImV4cCI6MjA3ODAyNjIzMn0.DkxBeR40bFS06Ea9TZcQ9KTuSgik5akoiQFv5mye4ts';
  END IF;

  DELETE FROM public.backup_dispatch_tickets
  WHERE expires_at < now() - interval '1 hour';

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  INSERT INTO public.backup_dispatch_tickets (token, expires_at)
  VALUES (v_token, now() + interval '10 minutes')
  RETURNING id INTO v_id;

  SELECT net.http_post(
    url := v_url || '/functions/v1/storefront-payment-link',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_anon,
      'apikey', v_anon,
      'x-backup-dispatch-ticket', v_id::text || ':' || v_token
    ),
    body := jsonb_build_object('mode', 'sweep', 'ticket', v_id::text || ':' || v_token),
    timeout_milliseconds := 60000
  ) INTO v_request_id;

  RETURN v_request_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.dispatch_website_payment_recheck() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_website_payment_recheck() TO postgres;

DO $$
BEGIN
  PERFORM cron.unschedule('website-payment-recheck');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

SELECT cron.schedule('website-payment-recheck', '*/10 * * * *', $$ SELECT public.dispatch_website_payment_recheck(); $$);

-- ---------- 2. gateway payment links: money fields only from the server ----------
CREATE OR REPLACE FUNCTION public.payment_links_gateway_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- The server (service role), SQL editor and cron are not limited.
  IF COALESCE(auth.role(), '') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.gateway IN ('razorpay', 'phonepe', 'razorpay_test')
       AND (NEW.status IS DISTINCT FROM 'created' OR NEW.paid_at IS NOT NULL OR NEW.gateway_payment_id IS NOT NULL) THEN
      RAISE EXCEPTION 'A gateway payment link starts unpaid; only the payment gateway marks it paid'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.gateway IN ('razorpay', 'phonepe', 'razorpay_test')
     OR NEW.gateway IN ('razorpay', 'phonepe', 'razorpay_test') THEN
    IF (NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid')
       OR (OLD.status = 'paid' AND NEW.status IS DISTINCT FROM 'paid')
       OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
       OR NEW.gateway_payment_id IS DISTINCT FROM OLD.gateway_payment_id
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.gateway IS DISTINCT FROM OLD.gateway
       OR NEW.gateway_link_id IS DISTINCT FROM OLD.gateway_link_id
       OR NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
      RAISE EXCEPTION 'Only the payment gateway can mark this payment link paid or change its amount'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS payment_links_gateway_guard ON public.payment_links;
CREATE TRIGGER payment_links_gateway_guard
BEFORE INSERT OR UPDATE ON public.payment_links
FOR EACH ROW EXECUTE FUNCTION public.payment_links_gateway_guard();

-- ---------- check: both rows must say true ----------
SELECT 'recheck job scheduled' AS check, EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'website-payment-recheck') AS ok
UNION ALL
SELECT 'payment link guard on', EXISTS (
  SELECT 1 FROM pg_trigger WHERE tgname = 'payment_links_gateway_guard' AND NOT tgisinternal
);
