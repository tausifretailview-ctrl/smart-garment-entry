-- SQL 216: weekly offsite copy of every shop's latest nightly backup to Cloudflare R2.
-- Safe to run more than once.
-- After running: set the R2 secrets and deploy the edge function `offsite-backup-weekly`.
-- Test once by hand:  SELECT public.dispatch_weekly_offsite_backup();
-- then see the result: SELECT * FROM public.offsite_backup_runs ORDER BY started_at DESC LIMIT 5;

CREATE TABLE IF NOT EXISTS public.offsite_backup_runs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  status        text NOT NULL DEFAULT 'running',   -- running / completed / partial / failed
  shops_copied  integer NOT NULL DEFAULT 0,
  shops_failed  integer NOT NULL DEFAULT 0,
  total_bytes   bigint NOT NULL DEFAULT 0,
  error_message text,
  details       jsonb
);
COMMENT ON TABLE public.offsite_backup_runs IS
  'One row per weekly offsite (Cloudflare R2) backup copy run. service_role / postgres only.';

-- No policies: logins cannot read or change it, only the server (service_role) and SQL editor.
ALTER TABLE public.offsite_backup_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.offsite_backup_runs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.offsite_backup_runs TO service_role;

CREATE OR REPLACE FUNCTION public.dispatch_weekly_offsite_backup()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_token text;
  v_ticket text;
  v_request_id bigint;
  v_secret text;
  v_url text;
  v_anon text;
BEGIN
  IF auth.role() = 'anon' OR auth.role() = 'authenticated' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  v_url := COALESCE(NULLIF(current_setting('app.supabase_url', true), ''),
                    'https://lkbbrqcsbhqjvsxiorvp.supabase.co');
  v_anon := COALESCE(NULLIF(current_setting('app.supabase_anon_key', true), ''),
                     'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxrYmJycWNzYmhxanZzeGlvcnZwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjI0NTAyMzIsImV4cCI6MjA3ODAyNjIzMn0.DkxBeR40bFS06Ea9TZcQ9KTuSgik5akoiQFv5mye4ts');
  v_secret := NULLIF(current_setting('app.backup_dispatch_secret', true), '');

  -- Same one-time ticket the nightly backup uses (consumed by the edge function).
  DELETE FROM public.backup_dispatch_tickets WHERE expires_at < now() - interval '1 hour';
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  INSERT INTO public.backup_dispatch_tickets (token, expires_at)
  VALUES (v_token, now() + interval '10 minutes')
  RETURNING id INTO v_id;
  v_ticket := v_id::text || ':' || v_token;

  SELECT net.http_post(
    url := v_url || '/functions/v1/offsite-backup-weekly',
    headers := jsonb_strip_nulls(jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_anon,
      'apikey', v_anon,
      'x-internal-dispatch-secret', v_secret,
      'x-backup-dispatch-ticket', v_ticket
    )),
    body := jsonb_build_object('ticket', v_ticket),
    timeout_milliseconds := 400000
  ) INTO v_request_id;

  RETURN v_request_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.dispatch_weekly_offsite_backup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_weekly_offsite_backup() TO postgres;

-- Every Sunday 10:00 AM IST (04:30 UTC), after the night backup and its 8 AM catch-up.
DO $$
BEGIN
  PERFORM cron.unschedule('weekly-offsite-backup');
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;

SELECT cron.schedule(
  'weekly-offsite-backup',
  '30 4 * * 0',
  $$ SELECT public.dispatch_weekly_offsite_backup(); $$
);

-- Result: should show one row with schedule 30 4 * * 0
SELECT jobname, schedule, active FROM cron.job WHERE jobname = 'weekly-offsite-backup';
