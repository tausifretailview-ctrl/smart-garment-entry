-- SQL 229 (27 Dec 2026): Sales Invoice dashboard totals timed out on searches.
--
-- Lovable counted about 100 "request took too long" (8-second limit) errors in 6 hours. Since
-- noon on 27 Dec get_invoice_dashboard_stats ran ~9,800 times at ~2.2 s on average (slowest 8 s).
-- With a search typed, its "bill has an item matching the text" test read the items of EVERY
-- shop: the test is a hashed lookup (nested loops are off here), and it had no shop filter. One
-- or two letters cannot use the trigram indexes, so it read the whole sale_items table.
--
-- Now the item test reads only this shop's items (sale_items.organization_id, NOT NULL since
-- 20261130120000, kept by trigger), so it uses the shop + trigram indexes. Same numbers: local
-- test with 245k bills / 735k items gave identical results for 12 searches and periods; one
-- letter 0.95 s -> 0.13 s, two letters 0.74 s -> 0.22 s.
-- Also planned per call (force_custom_plan), like the POS totals: with no search the whole
-- item test drops out of the plan.
-- Otherwise unchanged from 20280102140000_sales_pos_totals_speed_2.sql.

CREATE OR REPLACE FUNCTION public.get_invoice_dashboard_stats(
  p_organization_id uuid,
  p_date_from timestamptz DEFAULT NULL,
  p_date_to timestamptz DEFAULT NULL,
  p_filters jsonb DEFAULT '{}'::jsonb,
  p_search text DEFAULT NULL,
  p_customer_id uuid DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
-- The planner guesses 1 receipt where there are thousands and then picks nested loops
-- (every bill x every receipt). Hash joins are right for every shop size here.
SET enable_nestloop = off
SET plan_cache_mode = force_custom_plan
SET jit = off
AS $$
DECLARE
  v_search text := COALESCE(
    NULLIF(trim(p_search), ''),
    NULLIF(trim(COALESCE(p_filters->>'search', '')), '')
  );
  v_delivery text := COALESCE(NULLIF(trim(p_filters->>'deliveryFilter'), ''), 'all');
  v_shop text := COALESCE(NULLIF(trim(p_filters->>'shopFilter'), ''), 'all');
  v_user text := COALESCE(NULLIF(trim(p_filters->>'userFilter'), ''), 'all');
  v_voucher_from date := NULLIF(trim(COALESCE(p_filters->>'voucherDateFrom', '')), '')::date;
  v_voucher_to date := NULLIF(trim(COALESCE(p_filters->>'voucherDateTo', '')), '')::date;
  v_payment_filter jsonb := COALESCE(p_filters->'paymentStatusFilter', '[]'::jsonb);
  v_has_payment_filter boolean := jsonb_array_length(COALESCE(p_filters->'paymentStatusFilter', '[]'::jsonb)) > 0;
  v_result json;
BEGIN
  PERFORM public.assert_org_member(p_organization_id);

  IF p_organization_id IS NULL THEN
    RAISE EXCEPTION 'organization_id required';
  END IF;

  WITH filtered_sales AS (
    SELECT
      s.id,
      s.sale_number,
      s.customer_id,
      s.net_amount,
      s.sale_return_adjust,
      s.paid_amount,
      s.discount_amount,
      s.flat_discount_amount,
      s.total_qty,
      s.delivery_status,
      s.payment_status,
      s.is_cancelled
    FROM sales s
    WHERE s.organization_id = p_organization_id
      AND s.sale_type = 'invoice'
      AND s.deleted_at IS NULL
      AND (p_date_from IS NULL OR s.sale_date >= p_date_from)
      AND (p_date_to IS NULL OR s.sale_date <= p_date_to)
      AND (p_customer_id IS NULL OR s.customer_id = p_customer_id)
      AND (v_delivery = 'all' OR s.delivery_status = v_delivery)
      AND (v_shop = 'all' OR s.shop_name = v_shop)
      AND (v_user = 'all' OR v_user = '__pending__' OR s.created_by::text = v_user)
      AND (
        v_search IS NULL
        OR s.sale_number ILIKE '%' || v_search || '%'
        OR s.customer_name ILIKE '%' || v_search || '%'
        OR s.customer_phone ILIKE '%' || v_search || '%'
        OR s.salesman ILIKE '%' || v_search || '%'
        OR EXISTS (
          SELECT 1
          FROM sale_items si
          WHERE si.sale_id = s.id
            AND si.organization_id = p_organization_id
            AND si.deleted_at IS NULL
            AND (
              si.barcode ILIKE '%' || v_search || '%'
              OR si.product_name ILIKE '%' || v_search || '%'
              OR si.size ILIKE '%' || v_search || '%'
              OR si.color ILIKE '%' || v_search || '%'
            )
        )
      )
  ),
  sale_ids AS (
    SELECT id FROM filtered_sales
  ),
  customer_ids AS (
    SELECT DISTINCT customer_id AS id
    FROM filtered_sales
    WHERE customer_id IS NOT NULL
  ),
  -- Only vouchers pointing at filtered sales or their customers (uuid IN — indexable).
  -- Do NOT scan all org receipts with description ILIKE sale_number.
  receipt_rows AS (
    SELECT
      ve.reference_id,
      ve.reference_type,
      ve.total_amount,
      ve.discount_amount,
      ve.payment_method,
      ve.description
    FROM voucher_entries ve
    WHERE ve.organization_id = p_organization_id
      AND lower(ve.voucher_type) = 'receipt'
      AND ve.deleted_at IS NULL
      AND lower(COALESCE(ve.reference_type, '')) IN (
        'sale', 'customer', 'customer_payment', 'customerreceipt'
      )
      AND (v_voucher_from IS NULL OR ve.voucher_date >= v_voucher_from)
      AND (v_voucher_to IS NULL OR ve.voucher_date <= v_voucher_to)
      AND (
        ve.reference_id IN (SELECT id FROM sale_ids)
        OR ve.reference_id IN (SELECT id FROM customer_ids)
      )
  ),
  -- A customer with 1,000 bills and 1,000 receipts is 1,000,000 "does this receipt name this
  -- bill" checks. ILIKE lower-cased both texts again on every check; here each text is
  -- lower-cased once and compared with a plain search. A bill number holding an ILIKE
  -- wildcard (% _ \) still goes through ILIKE, so the matches are the same.
  bill_numbers AS MATERIALIZED (
    SELECT
      fs.id AS sale_id,
      fs.customer_id,
      fs.sale_number,
      lower(fs.sale_number) COLLATE "C" AS number_lower,
      fs.sale_number ~ '[%_\\]' AS has_wildcard
    FROM filtered_sales fs
    WHERE fs.customer_id IS NOT NULL
      AND fs.sale_number IS NOT NULL
      AND btrim(fs.sale_number) <> ''
  ),
  customer_receipts AS MATERIALIZED (
    SELECT r.*, lower(r.description) COLLATE "C" AS description_lower
    FROM receipt_rows r
    WHERE r.description IS NOT NULL
  ),
  -- Same pairs as the old single join "rr.reference_id = fs.id OR (customer receipt
  -- naming the bill)", split in two so each half is a hash join. The OR forced a
  -- nested loop of every bill against every receipt (bills x receipts), which is what
  -- made the totals take seconds. The second half skips the pair the first half
  -- already has, so no receipt is counted twice.
  receipt_matches AS (
    SELECT fs.id AS sale_id, r.*
    FROM filtered_sales fs
    INNER JOIN receipt_rows r ON r.reference_id = fs.id
    UNION ALL
    SELECT b.sale_id, r.reference_id, r.reference_type, r.total_amount, r.discount_amount,
      r.payment_method, r.description
    FROM bill_numbers b
    INNER JOIN customer_receipts r ON r.reference_id = b.customer_id
    WHERE r.reference_id IS DISTINCT FROM b.sale_id
      AND CASE
        WHEN b.has_wildcard THEN r.description ILIKE '%' || b.sale_number || '%'
        ELSE strpos(r.description_lower, b.number_lower) > 0
      END
  ),
  receipt_attributed AS (
    SELECT
      rr.sale_id,
      CASE
        WHEN (
          rr.payment_method = 'advance_adjustment'
          OR lower(COALESCE(rr.description, '')) LIKE '%adjusted from advance balance%'
          OR lower(COALESCE(rr.description, '')) LIKE '%advance adjusted%'
        ) THEN COALESCE(rr.total_amount, 0)
        ELSE 0
      END AS adv_amt,
      CASE
        WHEN (
          rr.payment_method = 'credit_note_adjustment'
          OR lower(COALESCE(rr.description, '')) LIKE '%credit note adjusted%'
          OR lower(COALESCE(rr.description, '')) LIKE '%cn adjusted%'
        ) THEN COALESCE(rr.total_amount, 0)
        ELSE 0
      END AS cn_amt,
      CASE
        WHEN NOT (
          rr.payment_method = 'advance_adjustment'
          OR lower(COALESCE(rr.description, '')) LIKE '%adjusted from advance balance%'
          OR lower(COALESCE(rr.description, '')) LIKE '%advance adjusted%'
          OR rr.payment_method = 'credit_note_adjustment'
          OR lower(COALESCE(rr.description, '')) LIKE '%credit note adjusted%'
          OR lower(COALESCE(rr.description, '')) LIKE '%cn adjusted%'
        ) THEN COALESCE(rr.total_amount, 0)
        ELSE 0
      END AS cash_amt,
      CASE
        WHEN NOT (
          rr.payment_method = 'advance_adjustment'
          OR lower(COALESCE(rr.description, '')) LIKE '%adjusted from advance balance%'
          OR lower(COALESCE(rr.description, '')) LIKE '%advance adjusted%'
          OR rr.payment_method = 'credit_note_adjustment'
          OR lower(COALESCE(rr.description, '')) LIKE '%credit note adjusted%'
          OR lower(COALESCE(rr.description, '')) LIKE '%cn adjusted%'
        ) THEN COALESCE(rr.discount_amount, 0)
        ELSE 0
      END AS discount_amt
    FROM receipt_matches rr
  ),
  receipt_splits AS (
    SELECT
      sale_id,
      COALESCE(SUM(cash_amt), 0) AS cash,
      COALESCE(SUM(cn_amt), 0) AS cn,
      COALESCE(SUM(adv_amt), 0) AS adv,
      COALESCE(SUM(discount_amt), 0) AS discount
    FROM receipt_attributed
    GROUP BY sale_id
  ),
  reconciled_base AS (
    SELECT
      fs.*,
      COALESCE(rs.cash, 0) AS split_cash,
      COALESCE(rs.cn, 0) AS split_cn,
      COALESCE(rs.adv, 0) AS split_adv,
      COALESCE(rs.discount, 0) AS split_discount,
      public.invoice_reconcile_outstanding(
        COALESCE(fs.net_amount, 0),
        COALESCE(fs.sale_return_adjust, 0),
        GREATEST(
          0,
          COALESCE(fs.paid_amount, 0)
            - (COALESCE(rs.cash, 0) + COALESCE(rs.adv, 0) + COALESCE(rs.cn, 0))
        ),
        COALESCE(rs.cash, 0),
        COALESCE(rs.cn, 0),
        COALESCE(rs.adv, 0),
        COALESCE(rs.discount, 0),
        -- Only bills with a return adjusted need it. A lookup per bill, not a join: joins here
        -- are hash joins (enable_nestloop off), which would read every shop's bill items.
        CASE WHEN COALESCE(fs.sale_return_adjust, 0) > 0 THEN (
          SELECT SUM(COALESCE(si.quantity, 0) * COALESCE(si.mrp, 0))::numeric
          FROM sale_items si
          WHERE si.sale_id = fs.id AND si.deleted_at IS NULL
        ) END
      ) AS outstanding
    FROM filtered_sales fs
    LEFT JOIN receipt_splits rs ON rs.sale_id = fs.id
  ),
  reconciled AS (
    SELECT
      rb.*,
      CASE
        WHEN rb.is_cancelled = true OR rb.payment_status = 'cancelled' THEN 'cancelled'::text
        WHEN rb.payment_status = 'hold' THEN 'hold'::text
        WHEN rb.outstanding <= 0.01 THEN 'completed'::text
        WHEN COALESCE(rb.split_cash, 0) > 0.01
          OR COALESCE(rb.split_adv, 0) > 0.01
          OR GREATEST(0, COALESCE(rb.split_cn, 0) - GREATEST(0, COALESCE(rb.sale_return_adjust, 0))) > 0.01
          THEN 'partial'::text
        ELSE 'pending'::text
      END AS derived_status
    FROM reconciled_base rb
  ),
  stats_rows AS (
    SELECT r.*
    FROM reconciled r
    WHERE
      CASE
        WHEN NOT v_has_payment_filter THEN
          r.is_cancelled IS NOT TRUE
          AND r.payment_status <> 'cancelled'
          AND r.payment_status <> 'hold'
        WHEN v_payment_filter ? 'cancelled' AND jsonb_array_length(v_payment_filter) = 1 THEN
          r.is_cancelled = true OR r.payment_status = 'cancelled'
        WHEN v_payment_filter ? 'cancelled' THEN
          (r.is_cancelled = true OR r.payment_status = 'cancelled')
          OR (
            r.derived_status = ANY (SELECT jsonb_array_elements_text(v_payment_filter))
            AND r.is_cancelled IS NOT TRUE
          )
        ELSE
          r.derived_status = ANY (SELECT jsonb_array_elements_text(v_payment_filter))
          AND r.is_cancelled IS NOT TRUE
      END
  )
  SELECT json_build_object(
    'totalInvoices', COUNT(*)::integer,
    'totalAmount', COALESCE(SUM(GREATEST(0, COALESCE(net_amount, 0))), 0),
    'totalDiscount', COALESCE(SUM(COALESCE(discount_amount, 0) + COALESCE(flat_discount_amount, 0)), 0),
    'totalQty', COALESCE(SUM(COALESCE(total_qty, 0)), 0)::integer,
    'pendingAmount', COALESCE(SUM(
      CASE WHEN is_cancelled = true THEN 0 ELSE outstanding END
    ), 0),
    'deliveredCount', COUNT(*) FILTER (WHERE delivery_status = 'delivered')::integer,
    'deliveredAmount', COALESCE(SUM(GREATEST(0, COALESCE(net_amount, 0))) FILTER (WHERE delivery_status = 'delivered'), 0),
    'undeliveredCount', COUNT(*) FILTER (WHERE COALESCE(delivery_status, 'undelivered') <> 'delivered')::integer,
    'undeliveredAmount', COALESCE(SUM(GREATEST(0, COALESCE(net_amount, 0))) FILTER (WHERE COALESCE(delivery_status, 'undelivered') <> 'delivered'), 0)
  )
  INTO v_result
  FROM stats_rows;

  RETURN COALESCE(v_result, json_build_object(
    'totalInvoices', 0,
    'totalAmount', 0,
    'totalDiscount', 0,
    'totalQty', 0,
    'pendingAmount', 0,
    'deliveredCount', 0,
    'deliveredAmount', 0,
    'undeliveredCount', 0,
    'undeliveredAmount', 0
  ));
END;
$$;

REVOKE ALL ON FUNCTION public.get_invoice_dashboard_stats(uuid, timestamptz, timestamptz, jsonb, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_invoice_dashboard_stats(uuid, timestamptz, timestamptz, jsonb, text, uuid) TO authenticated, service_role;
