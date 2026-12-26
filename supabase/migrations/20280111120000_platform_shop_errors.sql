-- SQL 227: Platform Admin sees which shops have failing bill saves, stock checks or backups
-- (growth plan Phase 1 "error alerts", 26 Dec 2026).
--
-- The app already writes every failure to app_error_logs, but its read rule only shows a login the
-- errors of shops it is a member of, so Platform Admin never saw most shops. This function gives
-- Platform Admin (only) a per-shop, per-step count for the last few hours. Read-only.
--
-- Safe to run more than once. Undo: DROP FUNCTION public.get_platform_shop_errors(integer);

CREATE OR REPLACE FUNCTION public.get_platform_shop_errors(p_hours integer DEFAULT 24)
RETURNS TABLE (
  organization_id uuid,
  shop text,
  operation text,
  errors bigint,
  users bigint,
  last_at timestamptz,
  last_message text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hours integer := least(greatest(coalesce(p_hours, 24), 1), 24 * 30);
BEGIN
  IF NOT public.has_role(auth.uid(), 'platform_admin'::public.app_role) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT e.organization_id,
         coalesce(o.name, '(no shop)')::text,
         e.operation,
         count(*),
         count(DISTINCT e.user_id),
         max(e.created_at),
         (array_agg(left(e.error_message, 200) ORDER BY e.created_at DESC))[1]
  FROM public.app_error_logs e
  LEFT JOIN public.organizations o ON o.id = e.organization_id
  WHERE e.created_at >= now() - make_interval(hours => v_hours)
  GROUP BY e.organization_id, o.name, e.operation
  ORDER BY count(*) DESC
  LIMIT 300;
END;
$$;

REVOKE ALL ON FUNCTION public.get_platform_shop_errors(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_platform_shop_errors(integer) TO authenticated, service_role;

SELECT 'SQL 227 installed' AS result;
