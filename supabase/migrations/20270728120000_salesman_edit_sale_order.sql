-- SQL 110. Field Sales: the salesman edits his own order before the shop accepts it (Dec 2026).
--
-- A salesman saves an order and then the customer adds or removes products. Until now the order
-- could not be changed from the Field Sales app: only admins and managers may update a sale order
-- (RLS "Admins and managers can update sale orders").
--
-- salesman_update_sale_order(order, header, lines) replaces the order's lines and totals in one
-- transaction, and only when ALL of these hold (checked here, in the database):
--   * the login belongs to the order's shop;
--   * the order is the salesman's own (created_by), or the login is admin / manager of the shop;
--   * User Rights -> "Field Sales: edit own pending orders" is not switched off for this login
--     (on when never set; admins / managers always may);
--   * the order is still 'pending': not accepted (acceptance_status / customer_accepted), not
--     confirmed, delivered, billed or cancelled, and no line has a delivered / billed qty.
-- Only the order's own figures and lines are written: customer, number, date, salesman and
-- status are left as they are. Nothing else in the database changes. Safe to run more than once.
-- UNDO: DROP FUNCTION public.salesman_update_sale_order(uuid, jsonb, jsonb);

CREATE OR REPLACE FUNCTION public.salesman_update_sale_order(
  p_order_id uuid,
  p_header jsonb,
  p_lines jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_order public.sale_orders%ROWTYPE;
  v_row jsonb;
  v_is_manager boolean;
  v_right boolean;
  v_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in again.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM public.sale_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'This order was not found (it may have been deleted).' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.user_belongs_to_org(v_uid, v_order.organization_id) THEN
    RAISE EXCEPTION 'This order belongs to another shop.' USING ERRCODE = '42501';
  END IF;

  v_is_manager := public.has_org_role(v_uid, v_order.organization_id, 'admin'::app_role)
    OR public.has_org_role(v_uid, v_order.organization_id, 'manager'::app_role);

  IF NOT v_is_manager AND v_order.created_by IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Only the salesman who took this order can change it.' USING ERRCODE = '42501';
  END IF;

  IF NOT v_is_manager THEN
    SELECT (up.permissions -> 'special' ->> 'salesman_edit_order')::boolean
      INTO v_right
      FROM public.user_permissions up
     WHERE up.user_id = v_uid AND up.organization_id = v_order.organization_id
     LIMIT 1;
    IF v_right IS FALSE THEN
      RAISE EXCEPTION 'Editing orders is switched off for this login (User Rights).' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Read through jsonb: acceptance_status exists only after SQL 75.
  v_row := to_jsonb(v_order);
  IF v_order.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'This order is % and can no longer be changed.', v_order.status USING ERRCODE = 'P0001';
  END IF;
  IF v_row ->> 'acceptance_status' = 'accepted' OR (v_row ->> 'customer_accepted') = 'true' THEN
    RAISE EXCEPTION 'The shop has accepted this order: it can no longer be changed.' USING ERRCODE = 'P0001';
  END IF;
  IF v_row ->> 'acceptance_status' = 'rejected' THEN
    RAISE EXCEPTION 'The shop has rejected this order: it can no longer be changed.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.sale_order_items
     WHERE order_id = p_order_id AND deleted_at IS NULL AND COALESCE(fulfilled_qty, 0) > 0
  ) THEN
    RAISE EXCEPTION 'Part of this order is already delivered or billed: it can no longer be changed.' USING ERRCODE = 'P0001';
  END IF;

  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Add at least one product.' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.sale_order_items WHERE order_id = p_order_id;

  INSERT INTO public.sale_order_items (
    order_id, product_id, variant_id, product_name, size, color, barcode,
    order_qty, pending_qty, fulfilled_qty, unit_price, mrp, discount_percent, gst_percent,
    line_total, hsn_code
  )
  SELECT
    p_order_id,
    (l ->> 'product_id')::uuid,
    NULLIF(l ->> 'variant_id', '')::uuid,
    COALESCE(l ->> 'product_name', ''),
    COALESCE(l ->> 'size', ''),
    NULLIF(l ->> 'color', ''),
    NULLIF(l ->> 'barcode', ''),
    (l ->> 'order_qty')::numeric,
    (l ->> 'order_qty')::numeric,
    0,
    COALESCE((l ->> 'unit_price')::numeric, 0),
    COALESCE((l ->> 'mrp')::numeric, 0),
    COALESCE((l ->> 'discount_percent')::numeric, 0),
    COALESCE((l ->> 'gst_percent')::numeric, 0),
    COALESCE((l ->> 'line_total')::numeric, 0),
    NULLIF(l ->> 'hsn_code', '')
  FROM jsonb_array_elements(p_lines) AS l
  WHERE COALESCE((l ->> 'order_qty')::numeric, 0) > 0;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'Add at least one product with a quantity.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.sale_orders
     SET gross_amount = COALESCE((p_header ->> 'gross_amount')::numeric, gross_amount),
         discount_amount = COALESCE((p_header ->> 'discount_amount')::numeric, discount_amount),
         gst_amount = COALESCE((p_header ->> 'gst_amount')::numeric, gst_amount),
         net_amount = COALESCE((p_header ->> 'net_amount')::numeric, net_amount),
         notes = CASE WHEN p_header ? 'notes' THEN p_header ->> 'notes' ELSE notes END,
         updated_at = now()
   WHERE id = p_order_id;

  RETURN jsonb_build_object('success', true, 'order_id', p_order_id, 'lines', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.salesman_update_sale_order(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salesman_update_sale_order(uuid, jsonb, jsonb) TO authenticated;
