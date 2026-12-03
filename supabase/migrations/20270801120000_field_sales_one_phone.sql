-- SQL 116 (Dec 2026). Field Sales: one phone per salesman login.
--
-- The owner sometimes signed in to the Field Sales app with a salesman's login on the owner's
-- phone; that phone then sent its location into the salesman's route. Now the first phone that
-- opens the Field Sales app with a salesman login becomes that salesman's phone. Any other phone
-- sees "This login is used on another phone" and its location points are refused here.
-- The owner (admin / manager) presses Reset phone in Salesman Locations when the salesman changes
-- phone; the next phone that opens the app (or sends a location) becomes his phone.
--
-- Safe to run more than once. Undo: DROP the three new functions and the table, and run the
-- record_salesman_locations(uuid, jsonb) of 20270523120000_salesman_live_location.sql again.

CREATE TABLE IF NOT EXISTS public.salesman_devices (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  device_id text NOT NULL,
  device_label text,
  bound_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  -- The last other phone that tried this login (shown to the owner).
  last_refused_at timestamptz,
  last_refused_label text,
  PRIMARY KEY (organization_id, user_id)
);

ALTER TABLE public.salesman_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.salesman_devices FROM PUBLIC, anon, authenticated;

-- The Field Sales app calls this when it opens (and again from time to time).
-- Returns {"status":"ok"} for this login's phone (binding the phone when none is set yet),
-- {"status":"other_device", "device_label", "bound_at", "last_seen_at"} for any other phone, and
-- {"status":"not_field_sales"} for a login that is not a field sales user.
CREATE OR REPLACE FUNCTION public.claim_salesman_device(p_organization_id uuid, p_device_id text, p_device_label text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.salesman_devices%ROWTYPE;
  v_label text := left(nullif(trim(coalesce(p_device_label, '')), ''), 80);
BEGIN
  PERFORM public._assert_org_access(p_organization_id);
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Login required' USING ERRCODE = '42501';
  END IF;
  IF p_device_id IS NULL OR length(p_device_id) < 8 OR length(p_device_id) > 100 THEN
    RAISE EXCEPTION 'Invalid device id' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.organization_id = p_organization_id AND e.user_id = v_uid
      AND e.field_sales_access = true AND e.deleted_at IS NULL
  ) THEN
    RETURN jsonb_build_object('status', 'not_field_sales');
  END IF;

  INSERT INTO public.salesman_devices (organization_id, user_id, device_id, device_label)
  VALUES (p_organization_id, v_uid, p_device_id, v_label)
  ON CONFLICT (organization_id, user_id) DO NOTHING;

  SELECT * INTO v_row FROM public.salesman_devices
  WHERE organization_id = p_organization_id AND user_id = v_uid;

  IF v_row.device_id = p_device_id THEN
    UPDATE public.salesman_devices
       SET last_seen_at = now(), device_label = coalesce(v_label, device_label)
     WHERE organization_id = p_organization_id AND user_id = v_uid;
    RETURN jsonb_build_object('status', 'ok');
  END IF;

  UPDATE public.salesman_devices
     SET last_refused_at = now(), last_refused_label = v_label
   WHERE organization_id = p_organization_id AND user_id = v_uid;
  RETURN jsonb_build_object(
    'status', 'other_device',
    'device_label', v_row.device_label,
    'bound_at', v_row.bound_at,
    'last_seen_at', v_row.last_seen_at
  );
END;
$$;

-- Owner / manager: free a salesman's login for a new phone.
CREATE OR REPLACE FUNCTION public.reset_salesman_device(p_organization_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._assert_org_access(p_organization_id);
  IF auth.uid() IS NULL
     OR (NOT public.has_org_role(auth.uid(), p_organization_id, 'admin'::app_role)
         AND NOT public.has_org_role(auth.uid(), p_organization_id, 'manager'::app_role)) THEN
    RAISE EXCEPTION 'Only admins and managers can reset a salesman''s phone' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.salesman_devices WHERE organization_id = p_organization_id AND user_id = p_user_id;
  RETURN FOUND;
END;
$$;

-- Owner / manager: each salesman's phone.
CREATE OR REPLACE FUNCTION public.get_salesman_devices(p_organization_id uuid)
RETURNS TABLE (
  user_id uuid,
  device_label text,
  bound_at timestamptz,
  last_seen_at timestamptz,
  last_refused_at timestamptz,
  last_refused_label text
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
  SELECT d.user_id, d.device_label, d.bound_at, d.last_seen_at, d.last_refused_at, d.last_refused_label
  FROM public.salesman_devices d
  WHERE d.organization_id = p_organization_id;
END;
$$;

-- Location points: only from the salesman's phone. The old two-argument version is replaced (a
-- second version with a default argument would make a two-argument call ambiguous).
DROP FUNCTION IF EXISTS public.record_salesman_locations(uuid, jsonb);

CREATE OR REPLACE FUNCTION public.record_salesman_locations(p_organization_id uuid, p_points jsonb, p_device_id text DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_start integer;
  v_end integer;
  v_kept integer := 0;
  v_bound text;
BEGIN
  PERFORM public._assert_org_access(p_organization_id);
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Login required' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.organization_id = p_organization_id AND e.user_id = v_uid
      AND e.field_sales_access = true AND e.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Only field sales users send their location' USING ERRCODE = '42501';
  END IF;

  -- One phone per login: a phone that sends its id and finds no phone set becomes the salesman's
  -- phone (after Reset phone); points from any other phone, or without a phone id once a phone is
  -- set, are not kept.
  IF p_device_id IS NOT NULL AND length(p_device_id) BETWEEN 8 AND 100 THEN
    INSERT INTO public.salesman_devices (organization_id, user_id, device_id)
    VALUES (p_organization_id, v_uid, p_device_id)
    ON CONFLICT (organization_id, user_id) DO NOTHING;
  END IF;
  SELECT d.device_id INTO v_bound FROM public.salesman_devices d
  WHERE d.organization_id = p_organization_id AND d.user_id = v_uid;
  IF v_bound IS NOT NULL AND v_bound IS DISTINCT FROM p_device_id THEN
    RETURN 0;
  END IF;
  IF v_bound IS NOT NULL THEN
    UPDATE public.salesman_devices SET last_seen_at = now()
    WHERE organization_id = p_organization_id AND user_id = v_uid;
  END IF;

  SELECT h.start_min, h.end_min INTO v_start, v_end
  FROM public._salesman_tracking_hours(p_organization_id) h;

  IF v_start IS NOT NULL AND v_end IS NOT NULL AND jsonb_typeof(p_points) = 'array' THEN
    INSERT INTO public.salesman_locations (organization_id, user_id, lat, lng, accuracy_m, recorded_at, source)
    SELECT p_organization_id, v_uid, x.lat, x.lng, x.accuracy_m, x.recorded_at,
           CASE WHEN x.source = 'background' THEN 'background' ELSE 'foreground' END
    FROM (
      SELECT (pt ->> 'lat')::double precision AS lat,
             (pt ->> 'lng')::double precision AS lng,
             NULLIF(pt ->> 'accuracy', '')::real AS accuracy_m,
             (pt ->> 'at')::timestamptz AS recorded_at,
             pt ->> 'source' AS source
      FROM jsonb_array_elements(p_points) WITH ORDINALITY AS a(pt, n)
      WHERE a.n <= 500
        AND jsonb_typeof(pt -> 'lat') = 'number'
        AND jsonb_typeof(pt -> 'lng') = 'number'
        AND (pt ->> 'at') ~ '^\d{4}-\d{2}-\d{2}T'
    ) x
    WHERE x.lat BETWEEN -90 AND 90 AND x.lng BETWEEN -180 AND 180
      -- recent, not from the future
      AND x.recorded_at > now() - interval '24 hours'
      AND x.recorded_at < now() + interval '5 minutes'
      -- inside the shop's work hours, India time (end after start; no overnight shifts)
      AND (EXTRACT(HOUR FROM x.recorded_at AT TIME ZONE 'Asia/Kolkata')::int * 60
           + EXTRACT(MINUTE FROM x.recorded_at AT TIME ZONE 'Asia/Kolkata')::int)
          BETWEEN v_start AND v_end - 1;
    GET DIAGNOSTICS v_kept = ROW_COUNT;
  END IF;

  -- Keep 7 days.
  DELETE FROM public.salesman_locations
  WHERE organization_id = p_organization_id AND user_id = v_uid
    AND recorded_at < now() - interval '7 days';

  RETURN v_kept;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_salesman_locations(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_salesman_locations(uuid, jsonb, text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.claim_salesman_device(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_salesman_device(uuid, text, text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.reset_salesman_device(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_salesman_device(uuid, uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.get_salesman_devices(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_salesman_devices(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
