-- SQL 212: Business Insights → Overview and Customers tabs, added up in the database (Dec 2026).
--
-- Each screen gets one small answer (a few KB) instead of every bill of the period.
--
--   get_business_overview          sales, bills, payment split, daily sales, top categories,
--                                  unpaid bills by age, "needs attention" counts
--   get_customer_analysis          new / repeat customers, groups, top 20, areas
--   get_customer_group_members     the names behind one customer group (for the WhatsApp list)
--
-- Part 2 also corrects the last day of the older Business Insights tabs (see there).
--
-- Rules shared by all three (business_insights_bills):
--   * not deleted, not cancelled, not on hold, not a sale_return row; days are India days.
--   * Walk-in = no customer, or a customer called "Walk in …".
--   * "Hide DC" takes the DC lines out; a DC User login (User Rights) sees only DC lines.
--     A mixed bill keeps its share, same as src/utils/dcSaleShare.ts.
--
-- Safe to run again. Adds functions only: no table and no data is changed.

-- ---------------------------------------------------------------------------
-- Part 1: new functions
-- ---------------------------------------------------------------------------

-- Bills of a shop with money columns already scaled for the DC view. Internal: not callable
-- by the app (the callers below check the shop first).
CREATE OR REPLACE FUNCTION public.business_insights_bills(
  p_org_id uuid,
  p_start timestamptz,
  p_end timestamptz,
  p_hide_dc boolean,
  p_only_dc boolean
)
RETURNS TABLE (
  id uuid,
  day date,
  customer_id uuid,
  is_pos boolean,
  net numeric,
  cash numeric,
  upi numeric,
  card numeric,
  finance numeric,
  due numeric
)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  WITH dc AS (
    SELECT li.sale_id,
           SUM(COALESCE(li.net_after_discount, li.line_total, 0)) FILTER (WHERE li.is_dc_item) AS dc_net,
           SUM(COALESCE(li.net_after_discount, li.line_total, 0)) AS all_net
    FROM public.sale_items li
    WHERE (p_hide_dc OR p_only_dc)
      AND li.deleted_at IS NULL
      AND li.sale_id IN (
        SELECT d.sale_id FROM public.sale_items d
        WHERE d.organization_id = p_org_id AND d.is_dc_item = true AND d.deleted_at IS NULL
      )
    GROUP BY li.sale_id
  ),
  b AS (
    SELECT s.id,
           (timezone('Asia/Kolkata', s.sale_date))::date AS day,
           CASE WHEN c.customer_name ~* '^\s*walk[\s-]?in' THEN NULL ELSE s.customer_id END AS customer_id,
           COALESCE(s.sale_type, '') = 'pos' AS is_pos,
           COALESCE(s.net_amount, 0)::numeric AS net_amount,
           GREATEST(COALESCE(s.cash_amount, 0), 0)::numeric AS cash,
           GREATEST(COALESCE(s.upi_amount, 0), 0)::numeric AS upi,
           GREATEST(COALESCE(s.card_amount, 0), 0)::numeric AS card,
           GREATEST(COALESCE(s.finance_amount, 0), 0)::numeric AS finance,
           COALESCE(s.paid_amount, 0)::numeric AS paid,
           COALESCE(s.sale_return_adjust, 0)::numeric AS sra,
           (COALESCE(s.gross_amount, 0) - COALESCE(s.discount_amount, 0) - COALESCE(s.flat_discount_amount, 0)
             - COALESCE(s.points_redeemed_amount, 0) + COALESCE(s.round_off, 0))::numeric AS base,
           CASE
             WHEN p_only_dc THEN
               CASE WHEN dc.sale_id IS NULL THEN 0
                    WHEN dc.all_net <= 0 THEN 1
                    ELSE LEAST(1, GREATEST(0, dc.dc_net / dc.all_net)) END
             WHEN p_hide_dc AND dc.dc_net > 0 AND dc.all_net > 0
               THEN LEAST(1, GREATEST(0, (dc.all_net - dc.dc_net) / dc.all_net))
             ELSE 1
           END::numeric AS share
    FROM public.sales s
    LEFT JOIN public.customers c ON c.id = s.customer_id
    LEFT JOIN dc ON dc.sale_id = s.id
    WHERE s.organization_id = p_org_id
      AND s.deleted_at IS NULL
      AND COALESCE(s.is_cancelled, false) = false
      AND lower(COALESCE(s.payment_status, '')) NOT IN ('cancelled', 'hold')
      AND COALESCE(s.sale_type, '') <> 'sale_return'
      AND (p_start IS NULL OR s.sale_date >= p_start)
      AND (p_end IS NULL OR s.sale_date < p_end)
      AND NOT (p_hide_dc AND COALESCE(s.is_dc_bill, false))
      AND NOT (p_only_dc AND dc.sale_id IS NULL)
  ),
  n AS (
    SELECT b.*,
           CASE WHEN b.sra > 0 AND b.net_amount = 0 THEN b.base - b.sra ELSE b.net_amount END AS payable
    FROM b
  )
  SELECT n.id, n.day, n.customer_id, n.is_pos,
         n.net_amount * n.share,
         n.cash * n.share, n.upi * n.share, n.card * n.share, n.finance * n.share,
         -- Unpaid part, same steps as getPosSaleOutstandingBalance (posDashboardSettlement.ts):
         -- a return already taken off the bill total is not taken off again.
         GREATEST(0,
           n.payable
           - LEAST(GREATEST(n.payable, 0), GREATEST(n.paid, n.cash + n.upi + n.card))
           - CASE WHEN n.sra > 0.01 AND ABS(n.payable + n.sra - n.base) > 0.01 THEN n.sra ELSE 0 END
         ) * n.share
  FROM n
$$;

REVOKE ALL ON FUNCTION public.business_insights_bills(uuid, timestamptz, timestamptz, boolean, boolean)
  FROM PUBLIC, anon, authenticated;

-- One group per named customer who ever bought, as of today (India day). First match wins:
--   champion    last bill within 30 days, 5+ bills and top 20% spend in the last 12 months
--   new         first ever bill within 30 days
--   lost        no bill for more than 120 days
--   at_risk     3+ bills in 12 months, last one 61 to 120 days ago
--   loyal       3+ bills in 12 months, last one within 60 days
--   occasional  everyone else (1 or 2 bills)
CREATE OR REPLACE FUNCTION public.business_insights_customer_groups(
  p_org_id uuid,
  p_hide_dc boolean,
  p_only_dc boolean
)
RETURNS TABLE (
  customer_id uuid,
  grp text,
  bills_12m bigint,
  sales_12m numeric,
  sales_all numeric,
  first_day date,
  last_day date
)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  WITH t AS (SELECT (timezone('Asia/Kolkata', now()))::date AS today),
  a AS (
    SELECT b.customer_id,
           COUNT(*) FILTER (WHERE b.day > t.today - 365) AS bills_12m,
           COALESCE(SUM(b.net) FILTER (WHERE b.day > t.today - 365), 0) AS sales_12m,
           SUM(b.net) AS sales_all,
           MIN(b.day) AS first_day,
           MAX(b.day) AS last_day
    FROM public.business_insights_bills(p_org_id, NULL, NULL, p_hide_dc, p_only_dc) b
    CROSS JOIN t
    WHERE b.customer_id IS NOT NULL
    GROUP BY b.customer_id
  ),
  r AS (
    SELECT a.*,
           RANK() OVER (ORDER BY a.sales_12m DESC)
             <= CEIL(0.2 * COUNT(*) FILTER (WHERE a.sales_12m > 0) OVER ()) AS top20
    FROM a
    JOIN public.customers c
      ON c.id = a.customer_id AND c.organization_id = p_org_id AND c.deleted_at IS NULL
  )
  SELECT r.customer_id,
         CASE
           WHEN r.last_day >= t.today - 30 AND r.bills_12m >= 5 AND r.top20 THEN 'champion'
           WHEN r.first_day >= t.today - 30 THEN 'new'
           WHEN r.last_day < t.today - 120 THEN 'lost'
           WHEN r.bills_12m >= 3 AND r.last_day < t.today - 60 THEN 'at_risk'
           WHEN r.bills_12m >= 3 THEN 'loyal'
           ELSE 'occasional'
         END,
         r.bills_12m, r.sales_12m, r.sales_all, r.first_day, r.last_day
  FROM r CROSS JOIN t
$$;

REVOKE ALL ON FUNCTION public.business_insights_customer_groups(uuid, boolean, boolean)
  FROM PUBLIC, anon, authenticated;

-- Area of a customer: the place saved for printing, else the PIN code (print PIN, or a
-- 6-digit PIN written in the address). NULL = not known.
CREATE OR REPLACE FUNCTION public.business_insights_area(p_place text, p_pin text, p_address text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    NULLIF(initcap(btrim(p_place)), ''),
    'PIN ' || COALESCE(
      substring(p_pin from '\m[1-9][0-9]{5}\M'),
      substring(p_address from '\m[1-9][0-9]{5}\M')
    )
  )
$$;

CREATE OR REPLACE FUNCTION public.get_business_overview(
  p_org_id uuid,
  p_from date,
  p_to date,
  p_compare_from date,
  p_compare_to date,
  p_hide_dc boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_only_dc boolean := public.dc_only_user(p_org_id);
  v_hide boolean := COALESCE(p_hide_dc, false) AND NOT public.dc_only_user(p_org_id);
  v_today date := (timezone('Asia/Kolkata', now()))::date;
  v_profit boolean;
  v_result jsonb;
BEGIN
  IF p_org_id IS NULL OR p_from IS NULL OR p_to IS NULL OR p_compare_from IS NULL OR p_compare_to IS NULL THEN
    RAISE EXCEPTION 'shop and dates are required';
  END IF;
  IF auth.role() = 'anon' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF auth.role() = 'authenticated'
     AND NOT (p_org_id IN (SELECT public.get_user_organization_ids(auth.uid()))) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;

  -- Same rule as the home dashboard: admin, or User Rights "view gross profit" (no saved
  -- rights = allowed). Without it no cost, margin or stock value leaves the database.
  v_profit := auth.uid() IS NULL
    OR EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.organization_id = p_org_id AND m.user_id = auth.uid() AND m.role::text = 'admin'
    )
    OR COALESCE((
      SELECT COALESCE(up.permissions -> 'special' ->> 'view_gross_profit', 'false') = 'true'
      FROM public.user_permissions up
      WHERE up.organization_id = p_org_id AND up.user_id = auth.uid()
      LIMIT 1
    ), true);

  WITH cur AS MATERIALIZED (
    SELECT * FROM public.business_insights_bills(
      p_org_id,
      p_from::timestamp AT TIME ZONE 'Asia/Kolkata',
      (p_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata',
      v_hide, v_only_dc)
  ),
  prv AS MATERIALIZED (
    SELECT * FROM public.business_insights_bills(
      p_org_id,
      p_compare_from::timestamp AT TIME ZONE 'Asia/Kolkata',
      (p_compare_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata',
      v_hide, v_only_dc)
  ),
  cat AS (
    SELECT COALESCE(NULLIF(btrim(p.category), ''), 'No category') AS name,
           SUM(COALESCE(si.line_total, 0)) AS sales,
           SUM(COALESCE(si.quantity, 0) * COALESCE(pv.pur_price, 0)) AS cost
    FROM cur
    JOIN public.sale_items si ON si.sale_id = cur.id AND si.deleted_at IS NULL
    LEFT JOIN public.product_variants pv ON pv.id = si.variant_id
    LEFT JOIN public.products p ON p.id = si.product_id
    WHERE NOT (v_hide AND COALESCE(si.is_dc_item, false))
      AND NOT (v_only_dc AND NOT COALESCE(si.is_dc_item, false))
    GROUP BY 1
    ORDER BY 2 DESC
    LIMIT 6
  ),
  unpaid AS (
    SELECT b.customer_id, b.due, v_today - b.day AS age
    FROM public.business_insights_bills(p_org_id, NULL, NULL, v_hide, v_only_dc) b
    WHERE b.due >= 1
  ),
  sold AS (
    SELECT si.variant_id, MAX(s.sale_date) AS last_sold
    FROM public.sales s
    JOIN public.sale_items si ON si.sale_id = s.id AND si.deleted_at IS NULL
    WHERE s.organization_id = p_org_id
      AND s.deleted_at IS NULL
      AND COALESCE(s.is_cancelled, false) = false
      AND s.sale_date >= now() - interval '180 days'
      AND si.variant_id IS NOT NULL
    GROUP BY si.variant_id
  ),
  stock AS (
    SELECT
      COUNT(*) FILTER (WHERE COALESCE(pv.stock_qty, 0) <= 0 AND sold.last_sold >= now() - interval '30 days') AS sold_out,
      COUNT(*) FILTER (WHERE pv.stock_qty > 0 AND sold.variant_id IS NULL
                         AND pv.created_at < now() - interval '180 days') AS dead_sizes,
      COALESCE(SUM(pv.stock_qty * COALESCE(pv.pur_price, 0))
        FILTER (WHERE pv.stock_qty > 0 AND sold.variant_id IS NULL
                  AND pv.created_at < now() - interval '180 days'), 0) AS dead_value,
      COUNT(DISTINCT pv.product_id) FILTER (WHERE pv.stock_qty > 0 AND COALESCE(pv.pur_price, 0) <= 0) AS no_rate
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    LEFT JOIN sold ON sold.variant_id = pv.id
    WHERE pv.organization_id = p_org_id
      AND pv.deleted_at IS NULL
      AND p.deleted_at IS NULL
      AND pv.active IS DISTINCT FROM false
      AND p.product_type IS DISTINCT FROM 'service'
      AND NOT (v_hide AND COALESCE(pv.is_dc_product, false))
      AND NOT (v_only_dc AND NOT COALESCE(pv.is_dc_product, false))
  )
  SELECT jsonb_build_object(
    'can_view_profit', v_profit,
    'current', (
      SELECT jsonb_build_object(
        'sales', COALESCE(SUM(net), 0),
        'bills', COUNT(*),
        'pos_sales', COALESCE(SUM(net) FILTER (WHERE is_pos), 0),
        'other_sales', COALESCE(SUM(net) FILTER (WHERE NOT is_pos), 0),
        'cash', COALESCE(SUM(cash), 0),
        'upi', COALESCE(SUM(upi), 0),
        'card', COALESCE(SUM(card), 0),
        'finance', COALESCE(SUM(finance), 0)
      ) FROM cur
    ),
    'compare', (SELECT jsonb_build_object('sales', COALESCE(SUM(net), 0), 'bills', COUNT(*)) FROM prv),
    'daily', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('day', d.day, 'sales', d.sales) ORDER BY d.day)
      FROM (SELECT day, SUM(net) AS sales FROM cur GROUP BY day) d
    ), '[]'::jsonb),
    'compare_daily', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('day', d.day, 'sales', d.sales) ORDER BY d.day)
      FROM (SELECT day, SUM(net) AS sales FROM prv GROUP BY day) d
    ), '[]'::jsonb),
    'categories', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'name', cat.name,
        'sales', cat.sales,
        'margin_pct', CASE WHEN v_profit AND cat.sales > 0 AND cat.cost > 0
                           THEN ROUND((cat.sales - cat.cost) / cat.sales * 100, 1) END
      ) ORDER BY cat.sales DESC) FROM cat
    ), '[]'::jsonb),
    'unpaid', (
      SELECT jsonb_build_object(
        'd30', COALESCE(SUM(due) FILTER (WHERE age <= 30), 0),
        'd60', COALESCE(SUM(due) FILTER (WHERE age BETWEEN 31 AND 60), 0),
        'd90', COALESCE(SUM(due) FILTER (WHERE age BETWEEN 61 AND 90), 0),
        'd90plus', COALESCE(SUM(due) FILTER (WHERE age > 90), 0),
        'bills_90plus', COUNT(*) FILTER (WHERE age > 90)
      ) FROM unpaid
    ),
    'attention', (
      SELECT jsonb_build_object(
        'at_risk', (SELECT COUNT(*) FROM public.business_insights_customer_groups(p_org_id, v_hide, v_only_dc) g
                    WHERE g.grp = 'at_risk'),
        'sold_out', stock.sold_out,
        'dead_sizes', stock.dead_sizes,
        'dead_value', CASE WHEN v_profit THEN stock.dead_value END,
        'no_rate', CASE WHEN v_profit THEN stock.no_rate END
      ) FROM stock
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_customer_analysis(
  p_org_id uuid,
  p_from date,
  p_to date,
  p_compare_from date,
  p_compare_to date,
  p_hide_dc boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_only_dc boolean := public.dc_only_user(p_org_id);
  v_hide boolean := COALESCE(p_hide_dc, false) AND NOT public.dc_only_user(p_org_id);
  -- The month chart always covers at least 6 months, so a short period still shows a trend.
  v_month_from date := LEAST(date_trunc('month', p_from), date_trunc('month', p_to) - interval '5 months')::date;
  v_result jsonb;
BEGIN
  IF p_org_id IS NULL OR p_from IS NULL OR p_to IS NULL OR p_compare_from IS NULL OR p_compare_to IS NULL THEN
    RAISE EXCEPTION 'shop and dates are required';
  END IF;
  IF auth.role() = 'anon' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF auth.role() = 'authenticated'
     AND NOT (p_org_id IN (SELECT public.get_user_organization_ids(auth.uid()))) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;

  WITH b AS MATERIALIZED (
    SELECT * FROM public.business_insights_bills(p_org_id, NULL, NULL, v_hide, v_only_dc)
  ),
  f AS MATERIALIZED (
    SELECT customer_id, MIN(day) AS first_day FROM b WHERE customer_id IS NOT NULL GROUP BY customer_id
  ),
  cur AS (
    SELECT b.customer_id, COUNT(*) AS bills, SUM(b.net) AS sales
    FROM b WHERE b.day BETWEEN p_from AND p_to GROUP BY b.customer_id
  ),
  prv AS (
    SELECT b.customer_id, COUNT(*) AS bills, SUM(b.net) AS sales
    FROM b WHERE b.day BETWEEN p_compare_from AND p_compare_to GROUP BY b.customer_id
  ),
  named AS (
    SELECT cur.customer_id, cur.bills, cur.sales, c.customer_name,
           public.business_insights_area(c.print_place, c.print_pincode, c.address) AS area
    FROM cur JOIN public.customers c ON c.id = cur.customer_id
  ),
  months AS (
    SELECT date_trunc('month', b.day)::date AS month,
           COUNT(DISTINCT b.customer_id) AS customers,
           COUNT(DISTINCT b.customer_id) FILTER (WHERE date_trunc('month', f.first_day) = date_trunc('month', b.day)) AS new_customers
    FROM b JOIN f USING (customer_id)
    WHERE b.day BETWEEN v_month_from AND p_to
    GROUP BY 1
  ),
  areas AS (
    SELECT area, SUM(sales) AS sales, COUNT(*) AS customers,
           ROW_NUMBER() OVER (ORDER BY (area IS NULL), SUM(sales) DESC) AS rn
    FROM named GROUP BY area
  )
  SELECT jsonb_build_object(
    'current', (
      SELECT jsonb_build_object(
        'customers', COUNT(cur.customer_id),
        'new_customers', COUNT(*) FILTER (WHERE f.first_day >= p_from),
        'named_sales', COALESCE(SUM(cur.sales) FILTER (WHERE cur.customer_id IS NOT NULL), 0),
        'walkin_sales', COALESCE(SUM(cur.sales) FILTER (WHERE cur.customer_id IS NULL), 0)
      ) FROM cur LEFT JOIN f ON f.customer_id = cur.customer_id
    ),
    'compare', (
      SELECT jsonb_build_object(
        'customers', COUNT(prv.customer_id),
        'new_customers', COUNT(*) FILTER (WHERE f.first_day >= p_compare_from),
        'named_sales', COALESCE(SUM(prv.sales) FILTER (WHERE prv.customer_id IS NOT NULL), 0),
        'walkin_sales', COALESCE(SUM(prv.sales) FILTER (WHERE prv.customer_id IS NULL), 0)
      ) FROM prv LEFT JOIN f ON f.customer_id = prv.customer_id
    ),
    'months', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('month', month, 'customers', customers, 'new_customers', new_customers) ORDER BY month)
      FROM months
    ), '[]'::jsonb),
    'groups', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('grp', g.grp, 'customers', g.customers, 'sales_12m', g.sales_12m, 'sales_all', g.sales_all))
      FROM (
        SELECT grp, COUNT(*) AS customers, SUM(sales_12m) AS sales_12m, SUM(sales_all) AS sales_all
        FROM public.business_insights_customer_groups(p_org_id, v_hide, v_only_dc)
        GROUP BY grp
      ) g
    ), '[]'::jsonb),
    'top', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'customer_id', t.customer_id, 'name', t.customer_name, 'area', t.area,
        'bills', t.bills, 'sales', t.sales,
        'last_day', (SELECT MAX(b.day) FROM b WHERE b.customer_id = t.customer_id)
      ) ORDER BY t.sales DESC)
      FROM (SELECT * FROM named ORDER BY sales DESC LIMIT 20) t
    ), '[]'::jsonb),
    'areas', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('area', x.area, 'kind', x.kind, 'sales', x.sales, 'customers', x.customers) ORDER BY x.ord)
      FROM (
        SELECT area, 'area' AS kind, sales, customers, rn AS ord FROM areas WHERE area IS NOT NULL AND rn <= 7
        UNION ALL
        SELECT NULL, 'other', SUM(sales), SUM(customers), 1000 FROM areas WHERE area IS NOT NULL AND rn > 7 HAVING COUNT(*) > 0
        UNION ALL
        SELECT NULL, 'unknown', sales, customers, 1001 FROM areas WHERE area IS NULL
      ) x
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_customer_group_members(
  p_org_id uuid,
  p_group text,
  p_hide_dc boolean DEFAULT false
)
RETURNS TABLE (
  customer_id uuid,
  customer_name text,
  phone text,
  area text,
  bills_12m bigint,
  sales_12m numeric,
  sales_all numeric,
  last_day date
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_only_dc boolean := public.dc_only_user(p_org_id);
BEGIN
  IF p_org_id IS NULL THEN
    RAISE EXCEPTION 'p_org_id is required';
  END IF;
  IF auth.role() = 'anon' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF auth.role() = 'authenticated'
     AND NOT (p_org_id IN (SELECT public.get_user_organization_ids(auth.uid()))) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT g.customer_id, c.customer_name::text, c.phone::text,
         public.business_insights_area(c.print_place, c.print_pincode, c.address),
         g.bills_12m, g.sales_12m, g.sales_all, g.last_day
  FROM public.business_insights_customer_groups(p_org_id, COALESCE(p_hide_dc, false) AND NOT v_only_dc, v_only_dc) g
  JOIN public.customers c ON c.id = g.customer_id
  WHERE g.grp = p_group;
END;
$$;

REVOKE ALL ON FUNCTION public.get_business_overview(uuid, date, date, date, date, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_customer_analysis(uuid, date, date, date, date, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_customer_group_members(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_business_overview(uuid, date, date, date, date, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_customer_analysis(uuid, date, date, date, date, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_customer_group_members(uuid, text, boolean) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Part 2: the older Business Insights tabs left out the last day of the period.
-- They compared sale_date (date and time) with a plain end date, which means 5:30 am that
-- morning, so "today" was missing and a one-day period showed nearly nothing. Only the two
-- date comparisons change; everything else in the live functions stays as it is.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
  v_def text;
BEGIN
  FOR r IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('get_product_performance', 'get_brand_performance',
                        'get_category_performance', 'get_supplier_performance')
  LOOP
    v_def := pg_get_functiondef(r.oid);
    IF position('s.sale_date <= p_end_date' IN v_def) > 0 THEN
      v_def := replace(v_def, 's.sale_date <= p_end_date',
        's.sale_date < ((p_end_date + 1)::timestamp AT TIME ZONE ''Asia/Kolkata'')');
      v_def := replace(v_def, 's.sale_date >= p_start_date',
        's.sale_date >= (p_start_date::timestamp AT TIME ZONE ''Asia/Kolkata'')');
      EXECUTE v_def;
    END IF;
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';

-- Check: 5 rows named get_business_overview, get_customer_analysis, get_customer_group_members,
-- business_insights_bills, business_insights_customer_groups, all "ok".
SELECT p.proname AS function_name, 'ok' AS status
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('get_business_overview', 'get_customer_analysis', 'get_customer_group_members',
                    'business_insights_bills', 'business_insights_customer_groups')
ORDER BY 1;
