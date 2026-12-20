-- SQL 204: last order date and last payment date per customer, worked out in the database.
--
-- Field Sales → Customers sorted customers by "days since last payment". To find those dates the
-- phone downloaded EVERY sale the shop ever made and EVERY receipt voucher, each time the tab was
-- opened (receipts were not even cached). For a shop with 10k+ bills that is several MB per open,
-- per salesman. This returns one small row per customer instead.
--
-- Same rules as buildActivityMaps (src/utils/salesmanCustomerList.ts):
--   last order   = latest sale_date over the ledger sales summary (not deleted, not cancelled,
--                  payment_status <> 'hold'), with a customer.
--   last payment = latest COALESCE(voucher_date, created_at) of customer receipt vouchers
--                  (isCustomerReceiptVoucher in src/utils/paymentVoucherFilters.ts). A receipt
--                  belongs to reference_id when reference_type is customer / customer_payment,
--                  otherwise to the customer of the sale it points at.
-- SECURITY INVOKER: row-level security still limits rows to the caller's shops.
-- The app keeps the old download as a fallback while this function does not exist.

CREATE OR REPLACE FUNCTION public.get_customer_last_activity(p_organization_id uuid)
RETURNS TABLE (customer_id uuid, last_order_date text, last_payment_date text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH ledger_sales AS (
    SELECT s.id, s.customer_id, s.sale_date
    FROM public.sales s
    WHERE s.organization_id = p_organization_id
      AND s.deleted_at IS NULL
      AND s.payment_status <> 'hold'
      AND s.is_cancelled = false
      AND s.customer_id IS NOT NULL
  ),
  last_order AS (
    SELECT ls.customer_id, max(ls.sale_date::timestamptz) AS d
    FROM ledger_sales ls
    GROUP BY ls.customer_id
  ),
  receipts AS (
    SELECT
      CASE
        WHEN lower(coalesce(v.reference_type, '')) IN ('customer', 'customer_payment') THEN v.reference_id
        ELSE ls.customer_id
      END AS customer_id,
      coalesce(v.voucher_date::timestamptz, v.created_at) AS d
    FROM public.voucher_entries v
    LEFT JOIN ledger_sales ls ON ls.id = v.reference_id
    WHERE v.organization_id = p_organization_id
      AND lower(v.voucher_type) = 'receipt'
      AND v.deleted_at IS NULL
      AND v.reference_id IS NOT NULL
      AND lower(coalesce(v.reference_type, '')) NOT IN ('supplier', 'employee', 'expense', 'third_party')
      AND (
        lower(coalesce(v.reference_type, '')) IN ('sale', 'customer', 'customer_payment', 'customerreceipt')
        OR upper(coalesce(v.voucher_number, '')) LIKE 'RCP/%'
        OR lower(coalesce(v.description, '')) LIKE '%payment for%'
        OR lower(coalesce(v.description, '')) LIKE '%opening balance%'
        OR coalesce(v.reference_type, '') = ''
      )
  ),
  last_payment AS (
    SELECT r.customer_id, max(r.d) AS d
    FROM receipts r
    WHERE r.customer_id IS NOT NULL AND r.d IS NOT NULL
    GROUP BY r.customer_id
  )
  SELECT
    coalesce(o.customer_id, p.customer_id) AS customer_id,
    to_char(o.d AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_order_date,
    to_char(p.d AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_payment_date
  FROM last_order o
  FULL JOIN last_payment p ON p.customer_id = o.customer_id;
$$;

REVOKE ALL ON FUNCTION public.get_customer_last_activity(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_customer_last_activity(uuid) TO authenticated, service_role;
