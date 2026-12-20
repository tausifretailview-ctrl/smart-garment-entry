-- SQL 205: phone owner app → Sales tab totals, top products, top customers and brand sales in
-- one small answer from the database.
--
-- The Sales tab downloaded every bill AND every bill line of the chosen period (This Month at a
-- busy shop: thousands of bills and 10k+ lines, each line with its bill attached) and added them
-- up on the phone, again every 30 seconds the tab was reopened. This returns a few KB instead.
--
-- Same rules as OwnerSalesDashboard.tsx (src/components/mobile):
--   bills  = sales of the shop, not deleted, not cancelled, sale_date between p_start and p_end.
--   lines  = sale_items of those bills (no line filter, as before).
--   top products  = by product_name + size, most qty first, 10 rows.
--   top customers = by customer_name ('' or none = 'Walk-in'), biggest total first, 10 rows.
--   brands        = products.brand ('' or none = 'Unknown'), all rows, biggest first.
-- SECURITY INVOKER: row-level security still limits rows to the caller's shops.
-- The app keeps the old download as a fallback while this function does not exist.

CREATE OR REPLACE FUNCTION public.get_owner_sales_summary(
  p_organization_id uuid,
  p_start timestamptz,
  p_end timestamptz
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH bills AS (
    SELECT s.id, s.customer_name, s.net_amount, s.cash_amount, s.upi_amount, s.card_amount, s.total_qty
    FROM public.sales s
    WHERE s.organization_id = p_organization_id
      AND s.deleted_at IS NULL
      AND s.is_cancelled = false
      AND s.sale_date >= p_start
      AND s.sale_date <= p_end
  ),
  lines AS (
    SELECT si.product_name, si.product_id, si.size, si.quantity, si.line_total
    FROM public.sale_items si
    JOIN bills b ON b.id = si.sale_id
  ),
  totals AS (
    SELECT
      coalesce(sum(coalesce(net_amount, 0)), 0) AS total,
      count(*) AS bill_count,
      coalesce(sum(coalesce(total_qty, 0)), 0) AS qty,
      coalesce(sum(coalesce(cash_amount, 0)), 0) AS cash,
      coalesce(sum(coalesce(upi_amount, 0)), 0) AS upi,
      coalesce(sum(coalesce(card_amount, 0)), 0) AS card
    FROM bills
  ),
  top_products AS (
    SELECT product_name AS name, size, sum(coalesce(quantity, 0)) AS qty, sum(coalesce(line_total, 0)) AS revenue
    FROM lines
    GROUP BY product_name, size
    ORDER BY qty DESC, revenue DESC
    LIMIT 10
  ),
  top_customers AS (
    SELECT coalesce(nullif(customer_name, ''), 'Walk-in') AS name, count(*) AS bills, sum(coalesce(net_amount, 0)) AS total
    FROM bills
    GROUP BY 1
    ORDER BY total DESC
    LIMIT 10
  ),
  brands AS (
    SELECT coalesce(nullif(p.brand, ''), 'Unknown') AS name, sum(coalesce(l.line_total, 0)) AS total
    FROM lines l
    LEFT JOIN public.products p ON p.id = l.product_id
    GROUP BY 1
    ORDER BY total DESC
  )
  SELECT jsonb_build_object(
    'total', t.total,
    'count', t.bill_count,
    'qty', t.qty,
    'cash', t.cash,
    'upi', t.upi,
    'card', t.card,
    'line_count', (SELECT count(*) FROM lines),
    'top_products', coalesce((SELECT jsonb_agg(to_jsonb(tp)) FROM top_products tp), '[]'::jsonb),
    'top_customers', coalesce((SELECT jsonb_agg(to_jsonb(tc)) FROM top_customers tc), '[]'::jsonb),
    'brands', coalesce((SELECT jsonb_agg(to_jsonb(br)) FROM brands br), '[]'::jsonb)
  )
  FROM totals t;
$$;

REVOKE ALL ON FUNCTION public.get_owner_sales_summary(uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_owner_sales_summary(uuid, timestamptz, timestamptz) TO authenticated, service_role;
