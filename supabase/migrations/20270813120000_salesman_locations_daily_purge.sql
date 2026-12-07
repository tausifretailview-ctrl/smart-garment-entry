-- SQL 159 (Dec 2026). Field Sales: salesman locations are kept 7 days, for every salesman.
--
-- The salesman live location SQL (20270523120000) deletes a salesman's points older than 7 days only when that
-- salesman sends new points. A salesman who left, or stopped using the app, kept their last
-- points for good. The privacy policy (Google Play) says locations are kept for 7 days.
--
-- Now a nightly job deletes every point older than 7 days, for all shops, at 03:45 India time
-- (22:15 UTC). It also runs once when this SQL is run.
-- Nothing else changes. Safe to run more than once.
-- Undo: SELECT cron.unschedule('salesman-locations-purge-daily');
--       DROP FUNCTION public.purge_old_salesman_locations();

CREATE OR REPLACE FUNCTION public.purge_old_salesman_locations()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_deleted bigint;
BEGIN
  -- The nightly job runs with no signed-in user. A signed-in caller must be a platform admin.
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'platform_admin'::app_role) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.salesman_locations
  WHERE recorded_at < now() - interval '7 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.purge_old_salesman_locations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_old_salesman_locations() TO service_role;

COMMENT ON FUNCTION public.purge_old_salesman_locations() IS
  'Deletes salesman location points older than 7 days (all shops). Nightly pg_cron job salesman-locations-purge-daily.';

-- Drop an earlier copy of the job, then schedule it (running this SQL twice keeps one job).
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     AND EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'salesman-locations-purge-daily') THEN
    PERFORM cron.unschedule('salesman-locations-purge-daily');
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron unschedule salesman-locations-purge-daily skipped: %', SQLERRM;
END;
$do$;

-- Outer block uses its own quote tag: a $$ job body inside a DO $$ block ends the block early.
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'salesman-locations-purge-daily',
      '15 22 * * *',
      $job$SELECT public.purge_old_salesman_locations();$job$
    );
  ELSE
    RAISE NOTICE 'pg_cron is not enabled: salesman-locations-purge-daily not scheduled';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron schedule salesman-locations-purge-daily skipped: %', SQLERRM;
END;
$do$;

-- Clear what is already older than 7 days.
SELECT public.purge_old_salesman_locations() AS points_deleted;
