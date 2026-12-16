-- SQL 187: Field Sales, one salesman for two shops (Jindal Trading and DEEJAY & SONS, Dec 2026).
--
-- 1. Mobile number login in the other shop's app.
--    Employee Master links the same salesman to a second shop with his login from the first shop
--    (7385990258.jindal-trading@fieldsales.ezzy.shop). When the app was set to the second shop,
--    the login page turned the typed mobile into the second shop's login
--    (7385990258.deejay-sons@...), which does not exist: "Invalid mobile number / email or
--    password". field_sales_mobile_logins gives the login page the mobile logins of that number
--    which are Field Sales salesmen of the shop, so it can try them.
--
-- 2. "Login used on another phone" in the second shop.
--    Both shops had his phone set up with the app's old random id. From APK 1.6 the first shop he
--    opened moved to the Android id and the app forgot the old id, so the second shop kept the old
--    id and refused the same phone. Also (NARAYAN, 16 Dec): the Android id changes when the app is
--    reinstalled from an APK signed with another key (a debug APK built on another computer), so
--    one shop took the new id and the other refused it. claim_salesman_device now also moves a
--    shop when this same login is already set to this Android id in another shop and this shop
--    has the old random id or the same phone model. The app also keeps sending the old id.
--
-- Safe to run more than once. Undo: DROP FUNCTION public.field_sales_mobile_logins(uuid, text);
-- and run claim_salesman_device of 20270812120000_field_sales_phone_id_after_reinstall.sql again.

CREATE OR REPLACE FUNCTION public.field_sales_mobile_logins(p_organization_id uuid, p_mobile text)
RETURNS SETOF text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_digits text := regexp_replace(coalesce(p_mobile, ''), '\D', '', 'g');
BEGIN
  IF length(v_digits) = 12 AND left(v_digits, 2) = '91' THEN
    v_digits := substr(v_digits, 3);
  ELSIF length(v_digits) = 11 AND left(v_digits, 1) = '0' THEN
    v_digits := substr(v_digits, 2);
  END IF;
  IF p_organization_id IS NULL OR length(v_digits) < 8 OR length(v_digits) > 15 THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT DISTINCT lower(u.email)::text
  FROM public.employees e
  JOIN public.organization_members m
    ON m.organization_id = e.organization_id AND m.user_id = e.user_id
  JOIN auth.users u ON u.id = e.user_id
  WHERE e.organization_id = p_organization_id
    AND e.field_sales_access = true
    AND e.deleted_at IS NULL
    AND lower(u.email) LIKE v_digits || '.%@fieldsales.ezzy.shop'
  LIMIT 5;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.field_sales_mobile_logins(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.field_sales_mobile_logins(uuid, text) TO anon, authenticated, service_role;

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

  -- SQL 187: this same login is already set to this phone in another shop. Move this shop too
  -- when it still has the phone's old random id (not "and-..."), or when it has the same phone
  -- model (Android id changed: the app was reinstalled from an APK signed with another key).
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
