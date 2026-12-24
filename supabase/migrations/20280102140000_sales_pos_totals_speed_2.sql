-- Sales and POS dashboard totals speed, part 2 (23 Dec 2026). Same numbers, less work.
--
-- 1) get_invoice_dashboard_stats: "does this customer receipt name this bill" ran ILIKE for every
--    bill x receipt of a customer, lower-casing both texts each time. Each text is now lower-cased
--    once. A bill number holding an ILIKE wildcard still uses ILIKE. Nested loops are off.
-- 2) get_pos_dashboard_stats: the dates sat inside an OR (a search ignores them), so no index
--    could use them and every POS bill of the shop was read. The same limits are now also
--    written plainly. plpgsql, so each call is planned for its own dates.
-- Otherwise copied from 20271228120000_dashboard_totals_speed.sql and 20270306120000_dc_only_user.sql.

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

CREATE OR REPLACE FUNCTION public.get_pos_dashboard_stats(
  p_organization_id uuid,
  p_date_from timestamptz DEFAULT NULL,
  p_date_to timestamptz DEFAULT NULL,
  p_filters jsonb DEFAULT '{}'::jsonb,
  p_search text DEFAULT NULL,
  p_customer_id uuid DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
-- Plan with the real dates: a shop's one day and its all time need different plans.
SET plan_cache_mode = force_custom_plan
-- One small query: compiling it takes longer than running it.
SET jit = off
AS $fn$
BEGIN
RETURN COALESCE((
  WITH params AS (
    SELECT
      NULLIF(trim(p_search), '') AS v_search,
      COALESCE(NULLIF(trim(p_filters->>'cancelFilter'), ''), 'active') AS v_cancel,
      COALESCE(NULLIF(trim(p_filters->>'paymentMethodFilter'), ''), 'all') AS v_payment_method,
      COALESCE(NULLIF(trim(p_filters->>'saleTypeFilter'), ''), 'all') AS v_sale_type,
      COALESCE(NULLIF(trim(p_filters->>'refundFilter'), ''), 'all') AS v_refund,
      COALESCE(NULLIF(trim(p_filters->>'creditNoteFilter'), ''), 'all') AS v_credit_note,
      COALESCE(NULLIF(trim(p_filters->>'userFilter'), ''), 'all') AS v_user,
      CASE
        WHEN jsonb_typeof(p_filters->'salesmanFilter') = 'array' THEN p_filters->'salesmanFilter'
        ELSE '[]'::jsonb
      END AS v_salesmen,
      COALESCE(p_filters->'paymentStatusFilter', '[]'::jsonb) AS v_payment_status,
      (NULLIF(trim(p_search), '') IS NOT NULL) AS v_bypass_dates,
      (COALESCE(p_filters->>'hideDc', '') = 'true'
        AND NOT public.dc_only_user(p_organization_id)) AS v_hide_dc,
      -- DC User login (User Rights "DC only"): only bills with a DC line, DC share only.
      public.dc_only_user(p_organization_id) AS v_only_dc
  ),
  guard AS MATERIALIZED (
    SELECT public.assert_org_member(p_organization_id) AS checked
  ),
  filtered_raw AS (
    SELECT
      s.id,
      s.gross_amount,
      s.discount_amount,
      s.flat_discount_amount,
      s.points_redeemed_amount,
      s.net_amount,
      s.paid_amount,
      s.payment_status,
      s.payment_method,
      s.sale_number,
      s.cash_amount,
      s.card_amount,
      s.upi_amount,
      s.refund_amount,
      s.credit_note_id,
      s.credit_note_amount,
      s.sale_return_adjust,
      s.round_off,
      s.total_qty,
      s.is_cancelled
    FROM public.sales s
    CROSS JOIN params p
    CROSS JOIN guard g
    WHERE s.organization_id = p_organization_id
      AND s.deleted_at IS NULL
      -- Already implied by the sale type and date tests below. Written plainly so the
      -- (organization_id, sale_type, sale_date) index reads only the asked days; before,
      -- "Today" read every POS bill the shop ever made. A search still covers all dates.
      AND s.sale_type IN ('pos', 'delivery_challan')
      AND s.sale_date >= CASE
        WHEN p_date_from IS NULL OR NULLIF(trim(p_search), '') IS NOT NULL
          THEN '-infinity'::timestamptz ELSE p_date_from END
      AND s.sale_date <= CASE
        WHEN p_date_to IS NULL OR NULLIF(trim(p_search), '') IS NOT NULL
          THEN 'infinity'::timestamptz ELSE p_date_to END
      AND (
        p.v_sale_type = 'dc' AND s.sale_type = 'delivery_challan'
        OR p.v_sale_type = 'pos' AND s.sale_type = 'pos'
        OR p.v_sale_type NOT IN ('dc', 'pos')
          AND s.sale_type IN ('pos', 'delivery_challan')
      )
      AND (
        NOT p.v_bypass_dates
        AND (p_date_from IS NULL OR s.sale_date >= p_date_from)
        AND (p_date_to IS NULL OR s.sale_date <= p_date_to)
        OR p.v_bypass_dates
      )
      AND (p_customer_id IS NULL OR s.customer_id = p_customer_id)
      AND NOT (p.v_hide_dc AND COALESCE(s.is_dc_bill, false))
      AND (
        NOT p.v_only_dc
        OR EXISTS (
          SELECT 1 FROM public.sale_items di
          WHERE di.sale_id = s.id AND di.is_dc_item = true AND di.deleted_at IS NULL
        )
      )
      AND (
        p.v_search IS NULL
        OR s.sale_number ILIKE '%' || p.v_search || '%'
        OR s.customer_name ILIKE '%' || p.v_search || '%'
        OR s.customer_phone ILIKE '%' || p.v_search || '%'
        OR (
          p.v_search ~ '^\d{1,6}$'
          AND s.sale_number ILIKE '%/' || p.v_search
        )
      )
      AND (
        p.v_cancel = 'all'
        OR (p.v_cancel = 'cancelled' AND s.is_cancelled = true)
        OR (p.v_cancel = 'active' AND (s.is_cancelled IS NULL OR s.is_cancelled = false))
      )
      AND (p.v_user = 'all' OR p.v_user = '__pending__' OR s.created_by::text = p.v_user)
      AND (
        NOT (jsonb_typeof(p.v_salesmen) = 'array' AND jsonb_array_length(p.v_salesmen) > 0)
        OR s.salesman = ANY (SELECT jsonb_array_elements_text(p.v_salesmen))
      )
      AND (p.v_payment_method = 'all' OR s.payment_method = p.v_payment_method)
      AND (
        NOT (jsonb_typeof(p.v_payment_status) = 'array' AND jsonb_array_length(p.v_payment_status) > 0)
        OR s.payment_status = ANY (SELECT jsonb_array_elements_text(p.v_payment_status))
      )
      AND (
        p.v_sale_type <> 'cn'
        OR s.credit_note_id IS NOT NULL
        OR COALESCE(s.credit_note_amount, 0) > 0
      )
      AND (
        p.v_refund = 'all'
        OR (p.v_refund = 'with_refund' AND COALESCE(s.refund_amount, 0) > 0)
        OR (p.v_refund = 'without_refund' AND (s.refund_amount IS NULL OR s.refund_amount = 0))
      )
      AND (
        p.v_credit_note = 'all'
        OR (p.v_credit_note = 'with_credit_note' AND (s.credit_note_id IS NOT NULL OR COALESCE(s.credit_note_amount, 0) > 0))
        OR (
          p.v_credit_note = 'without_credit_note'
          AND s.credit_note_id IS NULL
          AND (s.credit_note_amount IS NULL OR s.credit_note_amount = 0)
        )
      )
  ),
  -- DC hidden: a mixed bill counts only its non-DC share (DC lines' share of the line totals
  -- after bill discount / round-off), and its DC quantity is taken off.
  filtered_sales AS (
    SELECT
      fr.id,
      fr.gross_amount * k.r AS gross_amount,
      fr.discount_amount * k.r AS discount_amount,
      fr.flat_discount_amount * k.r AS flat_discount_amount,
      fr.points_redeemed_amount * k.r AS points_redeemed_amount,
      fr.net_amount * k.r AS net_amount,
      fr.paid_amount * k.r AS paid_amount,
      fr.payment_status,
      fr.payment_method,
      fr.sale_number,
      fr.cash_amount * k.r AS cash_amount,
      fr.card_amount * k.r AS card_amount,
      fr.upi_amount * k.r AS upi_amount,
      fr.refund_amount * k.r AS refund_amount,
      fr.credit_note_id,
      fr.credit_note_amount * k.r AS credit_note_amount,
      fr.sale_return_adjust * k.r AS sale_return_adjust,
      fr.round_off * k.r AS round_off,
      CASE
        WHEN p.v_only_dc THEN k.dc_qty
        ELSE GREATEST(0, COALESCE(fr.total_qty, 0) - k.dc_qty)
      END AS total_qty,
      fr.is_cancelled
    FROM filtered_raw fr
    CROSS JOIN params p
    LEFT JOIN LATERAL (
      SELECT
        SUM(COALESCE(si.net_after_discount, si.line_total, 0)) AS dc_net,
        SUM(COALESCE(si.quantity, 0)) AS dc_qty
      FROM public.sale_items si
      WHERE (p.v_hide_dc OR p.v_only_dc)
        AND si.sale_id = fr.id
        AND si.is_dc_item = true
        AND si.deleted_at IS NULL
    ) d ON true
    LEFT JOIN LATERAL (
      SELECT SUM(COALESCE(si.net_after_discount, si.line_total, 0)) AS all_net
      FROM public.sale_items si
      WHERE (COALESCE(d.dc_net, 0) > 0 OR p.v_only_dc)
        AND si.sale_id = fr.id
        AND si.deleted_at IS NULL
    ) t ON true
    CROSS JOIN LATERAL (
      SELECT
        CASE
          WHEN p.v_only_dc THEN
            CASE
              WHEN COALESCE(t.all_net, 0) <= 0 THEN 1::numeric
              ELSE GREATEST(0::numeric, LEAST(1::numeric, COALESCE(d.dc_net, 0) / t.all_net))
            END
          WHEN COALESCE(d.dc_net, 0) <= 0 OR COALESCE(t.all_net, 0) <= 0 THEN 1::numeric
          ELSE GREATEST(0::numeric, LEAST(1::numeric, (t.all_net - d.dc_net) / t.all_net))
        END AS r,
        COALESCE(d.dc_qty, 0) AS dc_qty
    ) k
  ),
  sale_metrics AS (
    SELECT
      fs.*,
      (
        fs.payment_status = 'hold'
        OR (
          fs.payment_status = 'pending'
          AND fs.sale_number LIKE 'Hold/%'
          AND fs.payment_method = 'pay_later'
        )
      ) AS is_hold,
      GREATEST(0, COALESCE(fs.net_amount, 0))::numeric AS net_amt,
      ROUND(
        (COALESCE(fs.cash_amount, 0) + COALESCE(fs.card_amount, 0) + COALESCE(fs.upi_amount, 0))::numeric,
        2
      ) AS tender_amt
    FROM filtered_sales fs
  ),
  computed AS (
    SELECT
      sm.*,
      CASE
        WHEN sm.is_hold THEN COALESCE(sm.paid_amount, 0)
        WHEN sm.tender_amt <= 0.01 THEN LEAST(sm.net_amt, GREATEST(0, COALESCE(sm.paid_amount, 0)))
        ELSE LEAST(sm.net_amt, GREATEST(COALESCE(sm.paid_amount, 0), sm.tender_amt))
      END AS effective_paid
    FROM sale_metrics sm
  ),
  classified AS (
    SELECT
      c.*,
      (
        NOT c.is_hold
        AND c.effective_paid + COALESCE(c.sale_return_adjust, 0) >= c.net_amt - 0.01
      ) AS is_completed,
      GREATEST(
        0,
        c.net_amt - c.effective_paid - COALESCE(c.sale_return_adjust, 0)
      ) AS outstanding
    FROM computed c
  )
  SELECT json_build_object(
    'totalBills', COUNT(*)::integer,
    'totalQty', COALESCE(SUM(CASE WHEN NOT is_hold THEN COALESCE(total_qty, 0) ELSE 0 END), 0)::integer,
    'totalAmount', COALESCE(SUM(
      CASE WHEN NOT is_hold THEN
        CASE
          WHEN COALESCE(gross_amount, 0) > 0 THEN COALESCE(gross_amount, 0)
          ELSE COALESCE(net_amt, 0)
        END
      ELSE 0 END
    ), 0),
    'totalDiscount', COALESCE(SUM(
      CASE WHEN NOT is_hold THEN
        COALESCE(discount_amount, 0) + COALESCE(flat_discount_amount, 0) + COALESCE(points_redeemed_amount, 0)
      ELSE 0 END
    ), 0),
    'netSale', COALESCE(SUM(CASE WHEN NOT is_hold THEN net_amt ELSE 0 END), 0),
    'completedCount', COUNT(*) FILTER (WHERE NOT is_hold AND is_completed)::integer,
    'completedAmount', COALESCE(SUM(CASE WHEN NOT is_hold AND is_completed THEN net_amt ELSE 0 END), 0),
    'pendingCount', COUNT(*) FILTER (WHERE NOT is_hold AND NOT is_completed)::integer,
    'pendingAmount', COALESCE(SUM(CASE WHEN NOT is_hold AND NOT is_completed THEN outstanding ELSE 0 END), 0),
    'holdCount', COUNT(*) FILTER (WHERE is_hold)::integer,
    'holdAmount', COALESCE(SUM(CASE WHEN is_hold THEN net_amt ELSE 0 END), 0),
    'refundCount', COUNT(*) FILTER (WHERE NOT is_hold AND COALESCE(refund_amount, 0) > 0)::integer,
    'refundAmount', COALESCE(SUM(CASE WHEN NOT is_hold THEN COALESCE(refund_amount, 0) ELSE 0 END), 0),
    'creditNoteCount', COUNT(*) FILTER (
      WHERE NOT is_hold AND (credit_note_id IS NOT NULL OR COALESCE(credit_note_amount, 0) > 0)
    )::integer,
    'creditNoteAmount', COALESCE(SUM(
      CASE WHEN NOT is_hold THEN COALESCE(credit_note_amount, 0) ELSE 0 END
    ), 0),
    'totalCash', COALESCE(SUM(CASE WHEN NOT is_hold THEN COALESCE(cash_amount, 0) ELSE 0 END), 0),
    'totalCard', COALESCE(SUM(CASE WHEN NOT is_hold THEN COALESCE(card_amount, 0) ELSE 0 END), 0),
    'totalUpi', COALESCE(SUM(CASE WHEN NOT is_hold THEN COALESCE(upi_amount, 0) ELSE 0 END), 0),
    'totalBalance', COALESCE(SUM(CASE WHEN NOT is_hold THEN outstanding ELSE 0 END), 0),
    'totalSaleReturnAdjust', COALESCE(SUM(CASE WHEN NOT is_hold THEN COALESCE(sale_return_adjust, 0) ELSE 0 END), 0),
    'totalRoundOff', COALESCE(SUM(CASE WHEN NOT is_hold THEN COALESCE(round_off, 0) ELSE 0 END), 0),
    'cashBillCount', COUNT(*) FILTER (WHERE NOT is_hold AND COALESCE(cash_amount, 0) > 0)::integer,
    'cardBillCount', COUNT(*) FILTER (WHERE NOT is_hold AND COALESCE(card_amount, 0) > 0)::integer,
    'upiBillCount', COUNT(*) FILTER (WHERE NOT is_hold AND COALESCE(upi_amount, 0) > 0)::integer,
    'salesmanFilterApplied', true,
    'dcHideApplied', true,
    'dcOnlyApplied', (SELECT v_only_dc FROM params)
  )
  FROM classified
), json_build_object(
  'totalBills', 0,
  'totalQty', 0,
  'totalAmount', 0,
  'totalDiscount', 0,
  'netSale', 0,
  'completedCount', 0,
  'completedAmount', 0,
  'pendingCount', 0,
  'pendingAmount', 0,
  'holdCount', 0,
  'holdAmount', 0,
  'refundCount', 0,
  'refundAmount', 0,
  'creditNoteCount', 0,
  'creditNoteAmount', 0,
  'totalCash', 0,
  'totalCard', 0,
  'totalUpi', 0,
  'totalBalance', 0,
  'totalSaleReturnAdjust', 0,
  'totalRoundOff', 0,
  'cashBillCount', 0,
  'cardBillCount', 0,
  'upiBillCount', 0,
  'salesmanFilterApplied', true,
  'dcHideApplied', true
));
END;
$fn$;

REVOKE ALL ON FUNCTION public.get_invoice_dashboard_stats(uuid, timestamptz, timestamptz, jsonb, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_invoice_dashboard_stats(uuid, timestamptz, timestamptz, jsonb, text, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_pos_dashboard_stats(uuid, timestamptz, timestamptz, jsonb, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_pos_dashboard_stats(uuid, timestamptz, timestamptz, jsonb, text, uuid) TO authenticated, service_role;
