-- SQL 158 (Dec 2026). Field Sales: the same phone after the app is reinstalled.
--
-- SQL 116 binds a salesman's login to one phone by an id the app made and kept in its own
-- storage. Uninstalling the app deletes that storage, so after a reinstall the same phone came
-- back with a new id and was shown "Login used on another phone" until the owner pressed Reset
-- phone. From APK 1.6 the app sends Android's id for the app instead, which stays the same after a
-- reinstall on the same phone.
--
-- A phone already set up with its old id sends both: the new Android id (p_device_id) and the old
-- id (p_previous_device_id). When the old id is the one set for the login, the login moves to the
-- Android id, with no Reset phone. Any other phone is still refused, as before.
--
-- The three-argument version is replaced (a second version with a default argument would make a
-- three-argument call ambiguous); older apps keep calling with three arguments and work as before.
-- Safe to run more than once. Undo: run claim_salesman_device of 20270801120000_field_sales_one_phone.sql
-- again after DROP FUNCTION public.claim_salesman_device(uuid, text, text, text).

DROP FUNCTION IF EXISTS public.claim_salesman_device(uuid, text, text);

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

REVOKE EXECUTE ON FUNCTION public.claim_salesman_device(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_salesman_device(uuid, text, text, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
