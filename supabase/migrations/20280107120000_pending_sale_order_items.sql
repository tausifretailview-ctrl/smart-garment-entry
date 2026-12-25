-- SQL 223: Pending Order Items page (Sales → Pending Order Items, Dec 2026).
--
-- get_pending_sale_order_items lists every Sale Order line still not billed (pending_qty > 0)
-- on open orders (not Completed / Invoiced / Cancelled, not Rejected), with what the page needs
-- to decide what to buy:
--   * stock in hand of that size (product_variants.stock_qty);
--   * qty already on open Purchase Orders (Pending / Partial) for that size;
--   * last supplier and last purchase rate of that size (last purchase bill), else of any size
--     of the same product, else the item's purchase price;
--   * purchase GST and HSN for the Purchase Order.
-- One call, filtered on the server, so the page never downloads whole order lists.
-- SECURITY DEFINER with the membership check (same as get_reorder_suggestions). Read-only.
-- Safe to run more than once.

-- Open-PO qty per size is summed by variant.
CREATE INDEX IF NOT EXISTS idx_purchase_order_items_variant_active
  ON public.purchase_order_items (variant_id)
  WHERE deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.get_pending_sale_order_items(
  p_org_id uuid,
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL
)
RETURNS TABLE (
  line_id uuid,
  order_id uuid,
  order_number text,
  order_date timestamptz,
  expected_delivery_date timestamptz,
  customer_id uuid,
  customer_name text,
  customer_phone text,
  salesman text,
  created_by uuid,
  order_status text,
  acceptance_status text,
  product_id uuid,
  variant_id uuid,
  product_name text,
  brand text,
  category text,
  size text,
  color text,
  barcode text,
  order_qty numeric,
  fulfilled_qty numeric,
  pending_qty numeric,
  unit_price numeric,
  stock_qty numeric,
  on_po_qty numeric,
  supplier_id uuid,
  supplier_name text,
  last_pur_price numeric,
  gst_percent numeric,
  hsn_code text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF p_org_id IS NULL THEN
    RAISE EXCEPTION 'p_org_id is required';
  END IF;
  IF auth.role() = 'anon'
     OR (auth.role() = 'authenticated'
         AND NOT (p_org_id IN (SELECT public.get_user_organization_ids(auth.uid())))) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH lines AS (
    SELECT soi.id, soi.order_id, soi.product_id, soi.variant_id, soi.product_name, soi.size, soi.color,
           soi.barcode, soi.order_qty, soi.fulfilled_qty, soi.pending_qty, soi.unit_price,
           soi.gst_percent AS sale_gst, soi.hsn_code AS sale_hsn,
           so.order_number, so.order_date, so.expected_delivery_date, so.customer_id, so.customer_name,
           so.customer_phone, so.salesman, so.created_by, so.status, so.acceptance_status
    FROM sale_order_items soi
    JOIN sale_orders so ON so.id = soi.order_id
    WHERE so.organization_id = p_org_id
      AND so.deleted_at IS NULL
      AND soi.deleted_at IS NULL
      AND coalesce(soi.pending_qty, 0) > 0
      AND lower(coalesce(so.status, '')) NOT IN ('confirmed', 'cancelled', 'completed', 'closed', 'invoiced')
      AND lower(coalesce(so.acceptance_status, '')) <> 'rejected'
      AND (p_from IS NULL OR so.order_date::date >= p_from)
      AND (p_to IS NULL OR so.order_date::date <= p_to)
  ),
  var_ids AS (
    SELECT DISTINCT variant_id FROM lines WHERE variant_id IS NOT NULL
  ),
  prod_ids AS (
    SELECT DISTINCT product_id FROM lines WHERE product_id IS NOT NULL
  ),
  vars AS (
    SELECT v.id, v.product_id, coalesce(v.stock_qty, 0) AS stock_qty, coalesce(v.pur_price, 0) AS pur_price
    FROM product_variants v
    WHERE v.id IN (SELECT variant_id FROM var_ids)
  ),
  on_po AS (
    SELECT poi.variant_id, sum(coalesce(poi.pending_qty, 0)) AS qty
    FROM purchase_order_items poi
    JOIN purchase_orders po ON po.id = poi.order_id
    WHERE po.organization_id = p_org_id
      AND po.deleted_at IS NULL
      AND poi.deleted_at IS NULL
      AND lower(coalesce(po.status, '')) IN ('pending', 'partial')
      AND poi.variant_id IN (SELECT variant_id FROM var_ids)
    GROUP BY poi.variant_id
  ),
  last_var AS (
    SELECT DISTINCT ON (pi.sku_id)
      pi.sku_id, pb.supplier_id, coalesce(sup.supplier_name, pb.supplier_name) AS supplier_name,
      pi.pur_price
    FROM purchase_items pi
    JOIN purchase_bills pb ON pb.id = pi.bill_id
    LEFT JOIN suppliers sup ON sup.id = pb.supplier_id
    WHERE pb.organization_id = p_org_id
      AND pb.deleted_at IS NULL AND pi.deleted_at IS NULL
      AND coalesce(pb.is_cancelled, false) = false
      AND pi.sku_id IN (SELECT variant_id FROM var_ids)
    ORDER BY pi.sku_id, pb.bill_date DESC, pb.created_at DESC
  ),
  last_prod AS (
    SELECT DISTINCT ON (pi.product_id)
      pi.product_id, pb.supplier_id, coalesce(sup.supplier_name, pb.supplier_name) AS supplier_name,
      pi.pur_price
    FROM purchase_items pi
    JOIN purchase_bills pb ON pb.id = pi.bill_id
    LEFT JOIN suppliers sup ON sup.id = pb.supplier_id
    WHERE pb.organization_id = p_org_id
      AND pb.deleted_at IS NULL AND pi.deleted_at IS NULL
      AND coalesce(pb.is_cancelled, false) = false
      AND pi.product_id IN (SELECT product_id FROM prod_ids)
    ORDER BY pi.product_id, pb.bill_date DESC, pb.created_at DESC
  )
  SELECT
    l.id::uuid, l.order_id::uuid, l.order_number::text, l.order_date::timestamptz,
    l.expected_delivery_date::timestamptz, l.customer_id::uuid,
    l.customer_name::text, l.customer_phone::text, l.salesman::text, l.created_by::uuid,
    l.status::text, l.acceptance_status::text,
    l.product_id::uuid, l.variant_id::uuid, l.product_name::text, p.brand::text, p.category::text,
    l.size::text, l.color::text, l.barcode::text,
    coalesce(l.order_qty, 0)::numeric, coalesce(l.fulfilled_qty, 0)::numeric, coalesce(l.pending_qty, 0)::numeric,
    coalesce(l.unit_price, 0)::numeric,
    coalesce(vars.stock_qty, 0)::numeric,
    coalesce(on_po.qty, 0)::numeric,
    coalesce(lv.supplier_id, lp.supplier_id)::uuid,
    (CASE WHEN lv.sku_id IS NOT NULL THEN lv.supplier_name ELSE lp.supplier_name END)::text,
    coalesce(nullif(lv.pur_price, 0), nullif(lp.pur_price, 0), nullif(vars.pur_price, 0), p.default_pur_price, 0)::numeric,
    coalesce(p.purchase_gst_percent, p.gst_per, l.sale_gst, 0)::numeric,
    coalesce(nullif(p.hsn_code, ''), l.sale_hsn)::text
  FROM lines l
  LEFT JOIN products p ON p.id = l.product_id
  LEFT JOIN vars ON vars.id = l.variant_id
  LEFT JOIN on_po ON on_po.variant_id = l.variant_id
  LEFT JOIN last_var lv ON lv.sku_id = l.variant_id
  LEFT JOIN last_prod lp ON lp.product_id = l.product_id
  ORDER BY l.order_date DESC, l.order_number DESC, l.product_name, l.size
  LIMIT 20000;
END;
$$;

REVOKE ALL ON FUNCTION public.get_pending_sale_order_items(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_pending_sale_order_items(uuid, date, date) TO authenticated, service_role;

-- Check (read-only) after running, with your shop's id:
--   SELECT count(*), sum(pending_qty) FROM public.get_pending_sale_order_items('<shop id>');
