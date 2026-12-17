-- SQL 188: Field Sales live location, the phone's sharing status (Dec 2026, DEEJAY & SONS).
--
-- Salesman Locations showed "No location yet" or "Last seen 1 hour ago" with no reason. The
-- Field Sales app now tells the shop, every 2 minutes in work hours and whenever it changes,
-- whether it is sharing or why not: notice not accepted, said "Not today", location permission
-- refused, Location (GPS) switched off. The owner's page shows it per salesman, and "No signal
-- since 6:08 pm" when the phone went quiet (app closed, phone off, no internet).
--
-- Needs SQL 116 (salesman_devices). Safe to run more than once.
-- Undo: DROP FUNCTION public.report_salesman_tracking_status(uuid, text, text); run
-- get_salesman_devices of 20270801120000_field_sales_one_phone.sql again (after a DROP), and
-- ALTER TABLE public.salesman_devices DROP COLUMN tracking_status, DROP COLUMN tracking_status_at.

ALTER TABLE public.salesman_devices
  ADD COLUMN IF NOT EXISTS tracking_status text,
  ADD COLUMN IF NOT EXISTS tracking_status_at timestamptz;

-- The salesman's phone (only the phone set for his login) reports its status.
CREATE OR REPLACE FUNCTION public.report_salesman_tracking_status(p_organization_id uuid, p_device_id text, p_status text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  PERFORM public._assert_org_access(p_organization_id);
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Login required' USING ERRCODE = '42501';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('on', 'starting', 'outside-hours', 'needs-consent', 'declined', 'denied', 'gps-off', 'unavailable') THEN
    RETURN false;
  END IF;
  UPDATE public.salesman_devices
     SET tracking_status = p_status,
         tracking_status_at = now(),
         last_seen_at = now()
   WHERE organization_id = p_organization_id
     AND user_id = v_uid
     AND device_id = p_device_id;
  RETURN FOUND;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.report_salesman_tracking_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_salesman_tracking_status(uuid, text, text) TO authenticated, service_role;

-- Owner / manager: each salesman's phone, now with its sharing status.
DROP FUNCTION IF EXISTS public.get_salesman_devices(uuid);
CREATE FUNCTION public.get_salesman_devices(p_organization_id uuid)
RETURNS TABLE (
  user_id uuid,
  device_label text,
  bound_at timestamptz,
  last_seen_at timestamptz,
  last_refused_at timestamptz,
  last_refused_label text,
  tracking_status text,
  tracking_status_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._assert_org_access(p_organization_id);
  IF auth.uid() IS NULL
     OR (NOT public.has_org_role(auth.uid(), p_organization_id, 'admin'::app_role)
         AND NOT public.has_org_role(auth.uid(), p_organization_id, 'manager'::app_role)) THEN
    RAISE EXCEPTION 'Only admins and managers can see salesman phones' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT d.user_id, d.device_label, d.bound_at, d.last_seen_at, d.last_refused_at, d.last_refused_label,
         d.tracking_status, d.tracking_status_at
  FROM public.salesman_devices d
  WHERE d.organization_id = p_organization_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_salesman_devices(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_salesman_devices(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
