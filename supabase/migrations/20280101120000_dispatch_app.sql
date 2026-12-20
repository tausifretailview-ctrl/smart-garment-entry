-- SQL 201: Dispatch app for staff (Dec 2026).
--
-- A separate phone app for the staff who pack and dispatch orders: /<shop>/dispatch-app
-- (login /<shop>/dispatch-app-login, mobile number + password made in Employee Master).
-- * employees.dispatch_app_access: the "Dispatch App Access" switch in Employee Master.
-- * employees.dispatch_app_only: this login opens only the Dispatch app (default on).
-- * dispatch_app_save(): the one way the app saves. A staff login (role "user") may not
--   update sale orders or other people's bills by the table rules, so the function checks the
--   login (owner / manager, or an active employee with Dispatch App Access) and then writes
--   only the packing and dispatch fields.
-- Also makes sure the dispatch columns of SQL 76, SQL 134 and SQL 183 exist (no change when
-- those were already run). Safe to run more than once.

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS dispatch_app_access boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dispatch_app_only boolean NOT NULL DEFAULT true;

-- SQL 76 / SQL 183 (sale orders) and SQL 134 (sale bills): nothing happens when they exist.
ALTER TABLE public.sale_orders ADD COLUMN IF NOT EXISTS dispatch_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.sale_orders ADD COLUMN IF NOT EXISTS dispatch_staff text;
ALTER TABLE public.sale_orders ADD COLUMN IF NOT EXISTS dispatch_staff_id uuid;
ALTER TABLE public.sale_orders ADD COLUMN IF NOT EXISTS dispatch_started_at timestamptz;
ALTER TABLE public.sale_orders ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
ALTER TABLE public.sale_orders ADD COLUMN IF NOT EXISTS dispatch_details jsonb;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS dispatch_staff text;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS dispatch_staff_id uuid;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS dispatch_started_at timestamptz;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS delivered_at timestamptz;

-- May the signed-in login use the Dispatch app of this shop?
CREATE OR REPLACE FUNCTION public.dispatch_app_allowed(p_org uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;
  IF public.has_role(v_uid, 'platform_admin'::public.app_role) THEN
    RETURN true;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.organization_members m
                  WHERE m.organization_id = p_org AND m.user_id = v_uid) THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM public.organization_members m
              WHERE m.organization_id = p_org AND m.user_id = v_uid AND m.role IN ('admin', 'manager')) THEN
    RETURN true;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.employees e
     WHERE e.organization_id = p_org AND e.user_id = v_uid AND e.dispatch_app_access
       AND e.deleted_at IS NULL AND COALESCE(e.status, 'active') = 'active'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.dispatch_app_allowed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispatch_app_allowed(uuid) TO authenticated;

-- Save one step of the Dispatch app.
--   p_kind:   'order' (a sale order row) | 'bill' (a Sale Bill made with no order)
--   p_action: 'pack' | 'unpack' | 'start' | 'delivered' | 'undo'
--   p_data:   pack  → cartons, rolls (bundles), transporter_name, vehicle_no, lr_no, lr_date,
--                     packing_note, packing_photos
--             start → staff (name; the login's own employee name when left empty)
-- The JSON written is the same the Dispatch screen writes (sales.b2b_details for a bill or a
-- billed order, sale_orders.dispatch_details for an order, packing keys mirrored on the order).
CREATE OR REPLACE FUNCTION public.dispatch_app_save(
  p_org uuid,
  p_kind text,
  p_id uuid,
  p_action text,
  p_data jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_now_iso text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_detail_keys text[] := ARRAY['cartons', 'rolls', 'transporter_name', 'vehicle_no', 'lr_no', 'lr_date'];
  v_pack_keys text[] := ARRAY['packing_note', 'packing_photos', 'packed_by', 'packed_at'];
  v_data jsonb := COALESCE(p_data, '{}'::jsonb);
  v_details jsonb;
  v_packing jsonb;
  v_emp_id uuid;
  v_emp_name text;
  v_staff text;
  v_sale_id uuid;
  v_order_json jsonb;
  v_bill_json jsonb;
  v_status text;
  v_packed_at text;
  v_packed_by text;
  v_next jsonb;
BEGIN
  -- Shop check: dispatch_app_allowed() wants the login's organization_members row of this shop,
  -- and then owner / manager or an active employee with Dispatch App Access.
  IF NOT public.dispatch_app_allowed(p_org) THEN
    RAISE EXCEPTION 'This login has no Dispatch app access';
  END IF;
  IF p_kind NOT IN ('order', 'bill') THEN
    RAISE EXCEPTION 'Unknown row kind %', p_kind;
  END IF;

  SELECT e.id, e.employee_name INTO v_emp_id, v_emp_name
    FROM public.employees e
   WHERE e.organization_id = p_org AND e.user_id = v_uid AND e.deleted_at IS NULL
   ORDER BY e.dispatch_app_access DESC
   LIMIT 1;

  -- The row, locked, and its current step.
  IF p_kind = 'order' THEN
    SELECT o.invoiced_sale_id, o.dispatch_details, o.dispatch_status
      INTO v_sale_id, v_order_json, v_status
      FROM public.sale_orders o
     WHERE o.id = p_id AND o.organization_id = p_org AND o.deleted_at IS NULL
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order not found';
    END IF;
    IF v_sale_id IS NOT NULL THEN
      SELECT s.b2b_details INTO v_bill_json
        FROM public.sales s
       WHERE s.id = v_sale_id AND s.organization_id = p_org
       FOR UPDATE;
      IF NOT FOUND THEN
        v_sale_id := NULL;
      END IF;
    END IF;
  ELSE
    SELECT s.b2b_details,
           CASE lower(COALESCE(s.delivery_status, ''))
             WHEN 'in_process' THEN 'in_process' WHEN 'delivered' THEN 'delivered' ELSE 'pending' END
      INTO v_bill_json, v_status
      FROM public.sales s
     WHERE s.id = p_id AND s.organization_id = p_org AND s.deleted_at IS NULL
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Bill not found';
    END IF;
    v_sale_id := p_id;
  END IF;
  v_order_json := CASE WHEN jsonb_typeof(v_order_json) = 'object' THEN v_order_json ELSE '{}'::jsonb END;
  v_bill_json := CASE WHEN jsonb_typeof(v_bill_json) = 'object' THEN v_bill_json ELSE '{}'::jsonb END;

  IF p_action = 'pack' THEN
    -- Only the known keys, empty values left out.
    SELECT COALESCE(jsonb_object_agg(d.key, d.value), '{}'::jsonb) INTO v_details
      FROM jsonb_each(v_data) d
     WHERE d.key = ANY (v_detail_keys) AND d.value NOT IN ('null'::jsonb, '""'::jsonb);
    SELECT COALESCE(jsonb_object_agg(d.key, d.value), '{}'::jsonb) INTO v_packing
      FROM jsonb_each(v_data) d
     WHERE d.key IN ('packing_note', 'packing_photos')
       AND d.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb);
    -- The first packing keeps its time and name.
    v_packed_at := COALESCE(
      NULLIF(CASE WHEN v_sale_id IS NOT NULL THEN v_bill_json ->> 'packed_at' ELSE v_order_json ->> 'packed_at' END, ''),
      NULLIF(v_order_json ->> 'packed_at', ''),
      v_now_iso);
    v_packed_by := COALESCE(
      NULLIF(btrim(COALESCE(v_bill_json ->> 'packed_by', '')), ''),
      NULLIF(btrim(COALESCE(v_order_json ->> 'packed_by', '')), ''),
      NULLIF(btrim(COALESCE(v_emp_name, '')), ''));
    v_packing := v_packing || jsonb_build_object('packed_at', v_packed_at);
    IF v_packed_by IS NOT NULL THEN
      v_packing := v_packing || jsonb_build_object('packed_by', v_packed_by);
    END IF;

    IF v_sale_id IS NOT NULL THEN
      v_next := ((v_bill_json - v_detail_keys) - v_pack_keys) || v_details || v_packing;
      IF (v_next ? 'transporter_name' OR v_next ? 'vehicle_no' OR v_next ? 'lr_no') AND NOT (v_next ? 'transport_mode') THEN
        v_next := v_next || jsonb_build_object('transport_mode', 'road');
      END IF;
      IF NOT (v_next ? 'transporter_name' OR v_next ? 'transporter_id' OR v_next ? 'vehicle_no'
              OR v_next ? 'lr_no' OR v_next ? 'distance_km') THEN
        v_next := v_next - 'transport_mode';
      END IF;
      UPDATE public.sales SET b2b_details = v_next WHERE id = v_sale_id AND organization_id = p_org;
      IF p_kind = 'order' THEN
        UPDATE public.sale_orders
           SET dispatch_details = (v_order_json - v_pack_keys) || v_packing
         WHERE id = p_id AND organization_id = p_org;
      END IF;
    ELSE
      UPDATE public.sale_orders
         SET dispatch_details = ((v_order_json - v_detail_keys) - v_pack_keys) || v_details || v_packing
       WHERE id = p_id AND organization_id = p_org;
    END IF;

  ELSIF p_action = 'unpack' THEN
    IF v_status <> 'pending' THEN
      RAISE EXCEPTION 'Dispatch has started. Move it back first.';
    END IF;
    IF v_sale_id IS NOT NULL THEN
      UPDATE public.sales SET b2b_details = NULLIF(v_bill_json - 'packed_at', '{}'::jsonb)
       WHERE id = v_sale_id AND organization_id = p_org;
    END IF;
    IF p_kind = 'order' THEN
      UPDATE public.sale_orders SET dispatch_details = NULLIF(v_order_json - 'packed_at', '{}'::jsonb)
       WHERE id = p_id AND organization_id = p_org;
    END IF;

  ELSIF p_action = 'start' THEN
    v_staff := COALESCE(NULLIF(btrim(COALESCE(v_data ->> 'staff', '')), ''), NULLIF(btrim(COALESCE(v_emp_name, '')), ''));
    IF v_staff IS NULL THEN
      RAISE EXCEPTION 'Type the staff name';
    END IF;
    IF v_emp_name IS NULL OR lower(btrim(v_emp_name)) <> lower(v_staff) THEN
      v_emp_id := NULL;
      SELECT e.id, btrim(e.employee_name) INTO v_emp_id, v_emp_name
        FROM public.employees e
       WHERE e.organization_id = p_org AND e.deleted_at IS NULL AND lower(btrim(e.employee_name)) = lower(v_staff)
       LIMIT 1;
      v_staff := COALESCE(v_emp_name, v_staff);
    END IF;
    IF p_kind = 'order' THEN
      UPDATE public.sale_orders
         SET dispatch_status = 'in_process', dispatch_staff = left(v_staff, 80), dispatch_staff_id = v_emp_id,
             dispatch_started_at = v_now, delivered_at = NULL
       WHERE id = p_id AND organization_id = p_org;
    ELSE
      UPDATE public.sales
         SET delivery_status = 'in_process', dispatch_staff = left(v_staff, 80), dispatch_staff_id = v_emp_id,
             dispatch_started_at = v_now, delivered_at = NULL
       WHERE id = p_id AND organization_id = p_org;
    END IF;

  ELSIF p_action = 'delivered' THEN
    IF p_kind = 'order' THEN
      UPDATE public.sale_orders SET dispatch_status = 'delivered', delivered_at = v_now
       WHERE id = p_id AND organization_id = p_org;
    ELSE
      UPDATE public.sales SET delivery_status = 'delivered', delivered_at = v_now
       WHERE id = p_id AND organization_id = p_org;
    END IF;

  ELSIF p_action = 'undo' THEN
    -- One step back: Delivered → Dispatching (keeps the staff), Dispatching → Pending / Packing.
    IF v_status = 'delivered' THEN
      IF p_kind = 'order' THEN
        UPDATE public.sale_orders SET dispatch_status = 'in_process', delivered_at = NULL
         WHERE id = p_id AND organization_id = p_org;
      ELSE
        UPDATE public.sales SET delivery_status = 'in_process', delivered_at = NULL
         WHERE id = p_id AND organization_id = p_org;
      END IF;
    ELSIF v_status = 'in_process' THEN
      IF p_kind = 'order' THEN
        UPDATE public.sale_orders
           SET dispatch_status = 'pending', dispatch_staff = NULL, dispatch_staff_id = NULL, dispatch_started_at = NULL
         WHERE id = p_id AND organization_id = p_org;
      ELSE
        UPDATE public.sales
           SET delivery_status = 'undelivered', dispatch_staff = NULL, dispatch_staff_id = NULL, dispatch_started_at = NULL
         WHERE id = p_id AND organization_id = p_org;
      END IF;
    END IF;

  ELSE
    RAISE EXCEPTION 'Unknown action %', p_action;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.dispatch_app_save(uuid, text, uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispatch_app_save(uuid, text, uuid, text, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- Checks (read-only) after running:
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'employees' AND column_name LIKE 'dispatch_app%';
--   SELECT proname FROM pg_proc WHERE proname IN ('dispatch_app_allowed', 'dispatch_app_save');
