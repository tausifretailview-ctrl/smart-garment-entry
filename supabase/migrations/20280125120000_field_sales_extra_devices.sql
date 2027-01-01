-- SQL 243 (1 Jan 2027): Field Sales, one salesman login on more than one device.
--
-- SQL 116 locks a salesman's login to the first phone that opens the Field Sales app. Tausif asked
-- for one employee login on mobile + iPad, or on an extra mobile. Employee Master now has
-- "Phones allowed" (1 to 5, default 1 = as before). With 2 or more, the next phones that open the
-- app with this login are let in as extra devices, up to that number. They take orders as usual,
-- but live location still comes only from the main phone (salesman_devices), so the owner's or an
-- iPad's location never goes into the salesman's route.
-- Reset phone in Salesman Locations frees the main phone AND all extra devices.
--
-- Needs SQL 116 / 158 / 187 / 188. Safe to run more than once.
-- Undo: run claim_salesman_device of 20271224120000_field_sales_two_shops_login.sql,
-- reset_salesman_device of 20270801120000_field_sales_one_phone.sql and get_salesman_devices of
-- 20271225120000_salesman_tracking_status.sql again, then
-- DROP TABLE public.salesman_extra_devices; ALTER TABLE public.employees DROP COLUMN field_sales_max_devices;

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS field_sales_max_devices smallint NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employees_field_sales_max_devices_check') THEN
    ALTER TABLE public.employees
      ADD CONSTRAINT employees_field_sales_max_devices_check CHECK (field_sales_max_devices BETWEEN 1 AND 5);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.salesman_extra_devices (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  device_id text NOT NULL,
  device_label text,
  bound_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id, device_id)
);

ALTER TABLE public.salesman_extra_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.salesman_extra_devices FROM PUBLIC, anon, authenticated;

-- Same as SQL 187, plus: a phone that is not the main phone is let in as an extra device while the
-- login has room for one ({"status":"ok","extra":true}).
CREATE OR REPLACE FUNCTION public.claim_salesman_device(
  p_organization_id uuid,
  p_device_id text,
  p_device_label text DEFAULT NULL,
  p_previous_device_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.salesman_devices%ROWTYPE;
  v_label text := left(nullif(trim(coalesce(p_device_label, '')), ''), 80);
  v_max integer := 1;
  v_extra_count integer;
BEGIN
  PERFORM public._assert_org_access(p_organization_id);
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Login required' USING ERRCODE = '42501';
  END IF;
  IF p_device_id IS NULL OR length(p_device_id) < 8 OR length(p_device_id) > 100 THEN
    RAISE EXCEPTION 'Invalid device id' USING ERRCODE = '22023';
  END IF;
  SELECT max(coalesce(e.field_sales_max_devices, 1)) INTO v_max
  FROM public.employees e
  WHERE e.organization_id = p_organization_id AND e.user_id = v_uid
    AND e.field_sales_access = true AND e.deleted_at IS NULL;
  IF v_max IS NULL THEN
    RETURN jsonb_build_object('status', 'not_field_sales');
  END IF;

  INSERT INTO public.salesman_devices (organization_id, user_id, device_id, device_label)
  VALUES (p_organization_id, v_uid, p_device_id, v_label)
  ON CONFLICT (organization_id, user_id) DO NOTHING;

  SELECT * INTO v_row FROM public.salesman_devices
  WHERE organization_id = p_organization_id AND user_id = v_uid
  FOR UPDATE;

  -- The same phone, set up with its old id: move the login to the Android id.
  IF v_row.device_id IS DISTINCT FROM p_device_id
     AND p_previous_device_id IS NOT NULL
     AND length(p_previous_device_id) BETWEEN 8 AND 100
     AND v_row.device_id = p_previous_device_id THEN
    UPDATE public.salesman_devices
       SET device_id = p_device_id
     WHERE organization_id = p_organization_id AND user_id = v_uid;
    v_row.device_id := p_device_id;
  END IF;

  -- SQL 187: this same login is already set to this phone in another shop.
  IF v_row.device_id IS DISTINCT FROM p_device_id
     AND p_device_id LIKE 'and-%'
     AND (v_row.device_id NOT LIKE 'and-%'
          OR (v_label IS NOT NULL AND v_row.device_label = v_label))
     AND EXISTS (
       SELECT 1 FROM public.salesman_devices d
       WHERE d.user_id = v_uid AND d.organization_id <> p_organization_id AND d.device_id = p_device_id
     ) THEN
    UPDATE public.salesman_devices
       SET device_id = p_device_id
     WHERE organization_id = p_organization_id AND user_id = v_uid;
    v_row.device_id := p_device_id;
  END IF;

  IF v_row.device_id = p_device_id THEN
    UPDATE public.salesman_devices
       SET last_seen_at = now(), device_label = coalesce(v_label, device_label)
     WHERE organization_id = p_organization_id AND user_id = v_uid;
    -- A phone that was an extra device and is now the main one is not counted twice.
    DELETE FROM public.salesman_extra_devices
     WHERE organization_id = p_organization_id AND user_id = v_uid AND device_id = p_device_id;
    RETURN jsonb_build_object('status', 'ok');
  END IF;

  -- SQL 243: extra devices (iPad, second mobile).
  IF v_max > 1 THEN
    -- An extra device set up with its old random id moves to the Android id.
    IF p_previous_device_id IS NOT NULL AND length(p_previous_device_id) BETWEEN 8 AND 100 THEN
      UPDATE public.salesman_extra_devices
         SET device_id = p_device_id
       WHERE organization_id = p_organization_id AND user_id = v_uid AND device_id = p_previous_device_id
         AND NOT EXISTS (
           SELECT 1 FROM public.salesman_extra_devices x
           WHERE x.organization_id = p_organization_id AND x.user_id = v_uid AND x.device_id = p_device_id
         );
    END IF;
    UPDATE public.salesman_extra_devices
       SET last_seen_at = now(), device_label = coalesce(v_label, device_label)
     WHERE organization_id = p_organization_id AND user_id = v_uid AND device_id = p_device_id;
    IF FOUND THEN
      RETURN jsonb_build_object('status', 'ok', 'extra', true);
    END IF;
    SELECT count(*) INTO v_extra_count FROM public.salesman_extra_devices
     WHERE organization_id = p_organization_id AND user_id = v_uid;
    IF v_extra_count < v_max - 1 THEN
      INSERT INTO public.salesman_extra_devices (organization_id, user_id, device_id, device_label)
      VALUES (p_organization_id, v_uid, p_device_id, v_label)
      ON CONFLICT DO NOTHING;
      RETURN jsonb_build_object('status', 'ok', 'extra', true);
    END IF;
  END IF;

  UPDATE public.salesman_devices
     SET last_refused_at = now(), last_refused_label = v_label
   WHERE organization_id = p_organization_id AND user_id = v_uid;
  RETURN jsonb_build_object(
    'status', 'other_device',
    'device_label', v_row.device_label,
    'bound_at', v_row.bound_at,
    'last_seen_at', v_row.last_seen_at,
    'max_devices', v_max
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_salesman_device(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_salesman_device(uuid, text, text, text) TO authenticated, service_role;

-- Reset phone: frees the main phone and every extra device.
CREATE OR REPLACE FUNCTION public.reset_salesman_device(p_organization_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_main boolean;
BEGIN
  PERFORM public._assert_org_access(p_organization_id);
  IF auth.uid() IS NULL
     OR (NOT public.has_org_role(auth.uid(), p_organization_id, 'admin'::app_role)
         AND NOT public.has_org_role(auth.uid(), p_organization_id, 'manager'::app_role)) THEN
    RAISE EXCEPTION 'Only admins and managers can reset a salesman''s phone' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.salesman_devices WHERE organization_id = p_organization_id AND user_id = p_user_id;
  v_main := FOUND;
  DELETE FROM public.salesman_extra_devices WHERE organization_id = p_organization_id AND user_id = p_user_id;
  RETURN v_main OR FOUND;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reset_salesman_device(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_salesman_device(uuid, uuid) TO authenticated, service_role;

-- Owner / manager: each salesman's phone, with its extra devices (names, comma separated).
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
  tracking_status_at timestamptz,
  extra_device_labels text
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
         d.tracking_status, d.tracking_status_at,
         (SELECT string_agg(coalesce(x.device_label, 'Device'), ', ' ORDER BY x.bound_at)
            FROM public.salesman_extra_devices x
           WHERE x.organization_id = d.organization_id AND x.user_id = d.user_id)
  FROM public.salesman_devices d
  WHERE d.organization_id = p_organization_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_salesman_devices(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_salesman_devices(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
