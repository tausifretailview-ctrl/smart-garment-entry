-- SQL 220: Accounts → Outstanding age buckets worked out in the database.
--
-- The Outstanding tab downloaded every customer, every live bill and the shop's receipt
-- vouchers to build the age buckets in the browser (Mulund Mobility: 18,041 customers =
-- 19 trips to the database for customers alone). The voucher read also had no paging, so
-- the server stopped at 1,000 receipts and later receipts were left out (Ella Noor has 7,329).
-- This returns one small row per customer with something outstanding instead.
--
-- Same rules as OutstandingDashboardTab.tsx (client fallback stays there):
--   bills   = not deleted, not cancelled, payment_status <> 'hold', with a live customer
--   paid    = greatest(bill paid_amount, receipt vouchers against the bill); advance and credit
--             note adjustment receipts are skipped (payment_method or description)
--   owed    = round(net - paid - sale_return_adjust), counted when >= 1
--   age     = whole days since sale_date: <=7, <=30, <=60, <=90, more
--   overdue = today (India) - due_date (else the bill's India day): <=0 not due, <=30, <=60, <=90, more
--   opening balance - receipts against the customer = 90+ (oldest 365 days)
-- Read-only, additive. Safe to re-run.
-- UNDO: DROP FUNCTION public.get_outstanding_aging(uuid);

CREATE OR REPLACE FUNCTION public.get_outstanding_aging(p_organization_id uuid)
RETURNS TABLE(
  customer_id uuid,
  customer_name text,
  phone text,
  total_outstanding numeric,
  invoice_count int,
  oldest_days int,
  age_current numeric, age_d30 numeric, age_d60 numeric, age_d90 numeric, age_d90plus numeric,
  due_current numeric, due_d30 numeric, due_d60 numeric, due_d90 numeric, due_d90plus numeric,
  max_overdue_days int
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF p_organization_id IS NULL THEN
    RAISE EXCEPTION 'p_organization_id is required';
  END IF;
  IF auth.role() = 'anon' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF auth.role() = 'authenticated'
     AND NOT (p_organization_id IN (SELECT public.get_user_organization_ids(auth.uid()))) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH cust AS (
    SELECT c.id, c.customer_name, c.phone, coalesce(c.opening_balance, 0) AS ob
    FROM customers c
    WHERE c.organization_id = p_organization_id AND c.deleted_at IS NULL
  ), bills AS (
    SELECT s.id, s.customer_id, s.sale_date, s.due_date,
           coalesce(s.net_amount, 0) AS net, coalesce(s.paid_amount, 0) AS paid,
           coalesce(s.sale_return_adjust, 0) AS sra
    FROM sales s
    WHERE s.organization_id = p_organization_id
      AND s.deleted_at IS NULL
      AND s.payment_status <> 'hold'  -- like the app's neq: a blank status is left out too
      AND s.is_cancelled = false
  ), rcpt AS (
    SELECT v.reference_id, v.reference_type, coalesce(v.total_amount, 0) AS amt
    FROM voucher_entries v
    WHERE v.organization_id = p_organization_id
      AND v.voucher_type = 'receipt'
      AND v.deleted_at IS NULL
      AND v.reference_id IS NOT NULL
      AND v.payment_method IS DISTINCT FROM 'advance_adjustment'
      AND v.payment_method IS DISTINCT FROM 'credit_note_adjustment'
      AND lower(coalesce(v.description, '')) NOT LIKE '%adjusted from advance balance%'
      AND lower(coalesce(v.description, '')) NOT LIKE '%advance adjusted%'
      AND lower(coalesce(v.description, '')) NOT LIKE '%credit note adjusted%'
      AND lower(coalesce(v.description, '')) NOT LIKE '%cn adjusted%'
  ), bill_rcpt AS (
    -- a receipt counts for a bill when it says "sale", or when its id is a bill with a customer
    SELECT r.reference_id AS sale_id, sum(r.amt) AS amt
    FROM rcpt r
    WHERE r.reference_type = 'sale'
       OR EXISTS (SELECT 1 FROM bills b WHERE b.id = r.reference_id AND b.customer_id IS NOT NULL)
    GROUP BY r.reference_id
  ), ob_rcpt AS (
    SELECT r.reference_id AS cust_id, sum(r.amt) AS amt
    FROM rcpt r
    WHERE r.reference_type = 'customer'
      AND NOT EXISTS (SELECT 1 FROM bills b WHERE b.id = r.reference_id AND b.customer_id IS NOT NULL)
    GROUP BY r.reference_id
  ), owed AS (
    SELECT b.customer_id,
           greatest(0, round(b.net - greatest(b.paid, coalesce(br.amt, 0)) - b.sra)) AS amt,
           trunc(extract(epoch FROM (now() - b.sale_date)) / 86400)::int AS days_old,
           (v_today - coalesce(b.due_date::date, (b.sale_date AT TIME ZONE 'Asia/Kolkata')::date))::int AS overdue
    FROM bills b
    JOIN cust c ON c.id = b.customer_id
    LEFT JOIN bill_rcpt br ON br.sale_id = b.id
  ), per_bill AS (
    SELECT o.customer_id,
           sum(o.amt) AS total,
           count(*)::int AS n,
           max(o.days_old) AS oldest,
           sum(o.amt) FILTER (WHERE o.days_old <= 7) AS a0,
           sum(o.amt) FILTER (WHERE o.days_old > 7 AND o.days_old <= 30) AS a30,
           sum(o.amt) FILTER (WHERE o.days_old > 30 AND o.days_old <= 60) AS a60,
           sum(o.amt) FILTER (WHERE o.days_old > 60 AND o.days_old <= 90) AS a90,
           sum(o.amt) FILTER (WHERE o.days_old > 90) AS a90p,
           sum(o.amt) FILTER (WHERE o.overdue <= 0) AS d0,
           sum(o.amt) FILTER (WHERE o.overdue > 0 AND o.overdue <= 30) AS d30,
           sum(o.amt) FILTER (WHERE o.overdue > 30 AND o.overdue <= 60) AS d60,
           sum(o.amt) FILTER (WHERE o.overdue > 60 AND o.overdue <= 90) AS d90,
           sum(o.amt) FILTER (WHERE o.overdue > 90) AS d90p,
           greatest(0, max(o.overdue)) AS max_overdue
    FROM owed o
    WHERE o.amt >= 1
    GROUP BY o.customer_id
  ), ob AS (
    SELECT c.id AS customer_id, greatest(0, round(c.ob - coalesce(r.amt, 0))) AS amt
    FROM cust c LEFT JOIN ob_rcpt r ON r.cust_id = c.id
  )
  SELECT c.id, c.customer_name, c.phone,
         coalesce(p.total, 0) + coalesce(CASE WHEN o.amt >= 1 THEN o.amt END, 0),
         coalesce(p.n, 0),
         CASE WHEN o.amt >= 1 THEN greatest(coalesce(p.oldest, 999), 365) ELSE coalesce(p.oldest, 0) END,
         coalesce(p.a0, 0), coalesce(p.a30, 0), coalesce(p.a60, 0), coalesce(p.a90, 0),
         coalesce(p.a90p, 0) + coalesce(CASE WHEN o.amt >= 1 THEN o.amt END, 0),
         coalesce(p.d0, 0), coalesce(p.d30, 0), coalesce(p.d60, 0), coalesce(p.d90, 0),
         coalesce(p.d90p, 0) + coalesce(CASE WHEN o.amt >= 1 THEN o.amt END, 0),
         CASE WHEN o.amt >= 1 THEN greatest(coalesce(p.max_overdue, 0), 365) ELSE coalesce(p.max_overdue, 0) END
  FROM cust c
  LEFT JOIN per_bill p ON p.customer_id = c.id
  LEFT JOIN ob o ON o.customer_id = c.id
  WHERE p.customer_id IS NOT NULL OR o.amt >= 1;
END;
$$;

COMMENT ON FUNCTION public.get_outstanding_aging(uuid) IS
  'Accounts → Outstanding: per customer owed amount, bill count and age / overdue buckets (SQL 220).';

REVOKE ALL ON FUNCTION public.get_outstanding_aging(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_outstanding_aging(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_outstanding_aging(uuid) TO authenticated, service_role;
