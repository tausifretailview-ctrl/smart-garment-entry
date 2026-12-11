-- POS / sale bill edit history: items added, removed, qty / price / discount changed, and
-- customer phone changes, with the user who saved the edit (Dec 2026).
--
-- 1. An edited bill is saved by save_document_with_lines: its lines are deleted and written
--    again in one transaction. Two statement triggers on sale_items compare the lines before
--    and after and write ONE Activity Log row per edit, action SALE_ITEMS_EDITED, with lines
--    like "Added: SHIRT (M) x 2 @ ₹499" or "JEANS (32): qty 1 → 2, price ₹999 → ₹899".
--    A new bill, a held bill and an edit that changes no line write nothing.
--    The user is the person who saved (log_audit reads the login), so the owner sees who did it.
-- 2. audit_sales_changes (the bill header log) now also keeps customer_phone, and a change of
--    phone alone is logged. Everything else in it is the same as
--    20270217120000_activity_log_all_transactions.sql.
--
-- Stock, points and payments are not touched. A failed log write never stops a save.
-- Safe to re-run. UNDO: DROP TRIGGER trg_sale_items_edit_old ON public.sale_items;
--                       DROP TRIGGER trg_sale_items_edit_new ON public.sale_items;
--                       then run 20270217120000_activity_log_all_transactions.sql again.

-- ---------------------------------------------------------------------------------------------
-- 1. Line changes
-- ---------------------------------------------------------------------------------------------

-- Readable change lines between two line lists ([{k,n,s,q,p,d}], k = variant / barcode key).
CREATE OR REPLACE FUNCTION public.sale_lines_change_text(p_old jsonb, p_new jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  WITH o AS (
    SELECT e->>'k' AS k, max(e->>'n') AS n, max(e->>'s') AS s,
           sum(coalesce((e->>'q')::numeric, 0)) AS q,
           max(coalesce((e->>'p')::numeric, 0)) AS p,
           max(coalesce((e->>'d')::numeric, 0)) AS d
    FROM jsonb_array_elements(coalesce(p_old, '[]'::jsonb)) e
    GROUP BY 1
  ), nw AS (
    SELECT e->>'k' AS k, max(e->>'n') AS n, max(e->>'s') AS s,
           sum(coalesce((e->>'q')::numeric, 0)) AS q,
           max(coalesce((e->>'p')::numeric, 0)) AS p,
           max(coalesce((e->>'d')::numeric, 0)) AS d
    FROM jsonb_array_elements(coalesce(p_new, '[]'::jsonb)) e
    GROUP BY 1
  ), j AS (
    SELECT
      coalesce(nw.n, o.n, 'Item') || CASE WHEN coalesce(nullif(btrim(coalesce(nw.s, o.s)), ''), '-') = '-' THEN ''
                                          ELSE ' (' || btrim(coalesce(nw.s, o.s)) || ')' END AS label,
      o.k AS ok, nw.k AS nk,
      o.q AS oq, nw.q AS nq, o.p AS op, nw.p AS np, o.d AS od, nw.d AS nd
    FROM o FULL JOIN nw ON nw.k = o.k
  ), lines AS (
    SELECT 1 AS ord, label,
           'Removed: ' || label || ' x ' || trim_scale(oq) AS line
    FROM j WHERE nk IS NULL
    UNION ALL
    SELECT 2, label,
           'Added: ' || label || ' x ' || trim_scale(nq) || ' @ ₹' || trim_scale(round(np, 2))
             || CASE WHEN nd > 0 THEN ' (disc ' || trim_scale(round(nd, 2)) || '%)' ELSE '' END
    FROM j WHERE ok IS NULL
    UNION ALL
    SELECT 3, label,
           label || ': ' || concat_ws(', ',
             CASE WHEN oq <> nq THEN 'qty ' || trim_scale(oq) || ' → ' || trim_scale(nq) END,
             CASE WHEN abs(op - np) >= 0.005 THEN 'price ₹' || trim_scale(round(op, 2)) || ' → ₹' || trim_scale(round(np, 2)) END,
             CASE WHEN abs(od - nd) >= 0.005 THEN 'disc ' || trim_scale(round(od, 2)) || '% → ' || trim_scale(round(nd, 2)) || '%' END)
    FROM j
    WHERE ok IS NOT NULL AND nk IS NOT NULL
      AND (oq <> nq OR abs(op - np) >= 0.005 OR abs(od - nd) >= 0.005)
  )
  SELECT coalesce(jsonb_agg(line ORDER BY ord, label), '[]'::jsonb)
  FROM (SELECT * FROM lines ORDER BY ord, label LIMIT 60) x;
$$;

-- Lines being removed: kept for this transaction only, per bill.
CREATE OR REPLACE FUNCTION public.sale_items_edit_keep_old()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r record;
BEGIN
  BEGIN
    FOR r IN
      SELECT o.sale_id,
             jsonb_agg(jsonb_build_object(
               'k', coalesce(o.variant_id::text, nullif(o.barcode, ''), coalesce(o.product_name, '') || '|' || coalesce(o.size, '')),
               'n', o.product_name, 's', o.size, 'q', o.quantity,
               'p', o.unit_price, 'd', o.discount_percent)) AS lines
      FROM old_lines o
      WHERE o.deleted_at IS NULL AND o.sale_id IS NOT NULL
      GROUP BY o.sale_id
    LOOP
      PERFORM set_config('app.sale_lines_old_' || replace(r.sale_id::text, '-', '_'), r.lines::text, true);
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NULL;
END;
$$;

-- Lines written again: compare with the kept ones and log one row per bill.
CREATE OR REPLACE FUNCTION public.sale_items_edit_log_new()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r record;
  v_key text;
  v_old text;
  v_sale record;
  v_changes jsonb;
BEGIN
  BEGIN
    FOR r IN
      SELECT n.sale_id,
             jsonb_agg(jsonb_build_object(
               'k', coalesce(n.variant_id::text, nullif(n.barcode, ''), coalesce(n.product_name, '') || '|' || coalesce(n.size, '')),
               'n', n.product_name, 's', n.size, 'q', n.quantity,
               'p', n.unit_price, 'd', n.discount_percent)) AS lines
      FROM new_lines n
      WHERE n.sale_id IS NOT NULL
      GROUP BY n.sale_id
    LOOP
      v_key := 'app.sale_lines_old_' || replace(r.sale_id::text, '-', '_');
      v_old := current_setting(v_key, true);
      CONTINUE WHEN v_old IS NULL OR v_old = '';
      PERFORM set_config(v_key, '', true);

      SELECT s.organization_id, s.sale_number, s.customer_name, s.payment_status, s.net_amount
      INTO v_sale
      FROM public.sales s WHERE s.id = r.sale_id;
      CONTINUE WHEN v_sale.organization_id IS NULL OR v_sale.payment_status = 'hold';

      v_changes := public.sale_lines_change_text(v_old::jsonb, r.lines);
      CONTINUE WHEN jsonb_array_length(v_changes) = 0;

      PERFORM public.log_audit_safe(
        'SALE_ITEMS_EDITED',
        'sale',
        r.sale_id,
        jsonb_build_object('sale_number', v_sale.sale_number, 'customer_name', v_sale.customer_name,
                           'items', v_old::jsonb),
        jsonb_build_object('sale_number', v_sale.sale_number, 'customer_name', v_sale.customer_name,
                           'item_changes', v_changes, 'items', r.lines),
        jsonb_build_object('table', 'sale_items', 'organization_id', v_sale.organization_id)
      );
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sale_items_edit_keep_old() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sale_items_edit_log_new() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sale_items_edit_old ON public.sale_items;
CREATE TRIGGER trg_sale_items_edit_old
AFTER DELETE ON public.sale_items
REFERENCING OLD TABLE AS old_lines
FOR EACH STATEMENT
EXECUTE FUNCTION public.sale_items_edit_keep_old();

DROP TRIGGER IF EXISTS trg_sale_items_edit_new ON public.sale_items;
CREATE TRIGGER trg_sale_items_edit_new
AFTER INSERT ON public.sale_items
REFERENCING NEW TABLE AS new_lines
FOR EACH STATEMENT
EXECUTE FUNCTION public.sale_items_edit_log_new();

-- ---------------------------------------------------------------------------------------------
-- 2. Bill header: customer phone too
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_sales_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_action text;
  v_old jsonb;
  v_new jsonb;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old := jsonb_build_object(
      'sale_number', OLD.sale_number,
      'sale_type', OLD.sale_type,
      'sale_date', OLD.sale_date,
      'customer_name', OLD.customer_name,
      'customer_phone', OLD.customer_phone,
      'salesman', OLD.salesman,
      'gross_amount', OLD.gross_amount,
      'net_amount', OLD.net_amount,
      'payment_status', OLD.payment_status,
      'discount_amount', OLD.discount_amount,
      'flat_discount_amount', OLD.flat_discount_amount,
      'flat_discount_percent', OLD.flat_discount_percent,
      'points_redeemed_amount', OLD.points_redeemed_amount,
      'sale_return_adjust', OLD.sale_return_adjust,
      'paid_amount', OLD.paid_amount,
      'cash_amount', OLD.cash_amount,
      'upi_amount', OLD.upi_amount,
      'card_amount', OLD.card_amount,
      'payment_method', OLD.payment_method,
      'is_cancelled', OLD.is_cancelled,
      'cancelled_reason', OLD.cancelled_reason,
      'deleted_at', OLD.deleted_at
    );
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new := jsonb_build_object(
      'sale_number', NEW.sale_number,
      'sale_type', NEW.sale_type,
      'sale_date', NEW.sale_date,
      'customer_name', NEW.customer_name,
      'customer_phone', NEW.customer_phone,
      'salesman', NEW.salesman,
      'gross_amount', NEW.gross_amount,
      'net_amount', NEW.net_amount,
      'payment_status', NEW.payment_status,
      'discount_amount', NEW.discount_amount,
      'flat_discount_amount', NEW.flat_discount_amount,
      'flat_discount_percent', NEW.flat_discount_percent,
      'points_redeemed_amount', NEW.points_redeemed_amount,
      'sale_return_adjust', NEW.sale_return_adjust,
      'paid_amount', NEW.paid_amount,
      'cash_amount', NEW.cash_amount,
      'upi_amount', NEW.upi_amount,
      'card_amount', NEW.card_amount,
      'payment_method', NEW.payment_method,
      'is_cancelled', NEW.is_cancelled,
      'cancelled_reason', NEW.cancelled_reason,
      'deleted_at', NEW.deleted_at
    );
  END IF;

  IF TG_OP = 'INSERT' THEN
    PERFORM public.log_audit_safe(
      'SALE_CREATED',
      'sale',
      NEW.id,
      NULL,
      v_new,
      jsonb_build_object(
        'table', 'sales',
        'organization_id', NEW.organization_id,
        'has_discount', (COALESCE(NEW.discount_amount, 0) > 0
                         OR COALESCE(NEW.flat_discount_amount, 0) > 0
                         OR COALESCE(NEW.flat_discount_percent, 0) > 0)
      )
    );
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      v_action := 'SALE_DELETED';
    ELSIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
      v_action := 'SALE_RESTORED';
    ELSIF COALESCE(OLD.is_cancelled, false) = false AND COALESCE(NEW.is_cancelled, false) = true THEN
      v_action := 'SALE_CANCELLED';
    ELSIF COALESCE(OLD.is_cancelled, false) = true AND COALESCE(NEW.is_cancelled, false) = false THEN
      v_action := 'SALE_UNCANCELLED';
    ELSIF OLD.payment_status = 'hold' AND NEW.payment_status IS DISTINCT FROM 'hold' THEN
      v_action := 'SALE_CREATED';
    ELSIF now() - NEW.created_at < interval '60 seconds'
      AND OLD.net_amount IS NOT DISTINCT FROM NEW.net_amount
      AND OLD.gross_amount IS NOT DISTINCT FROM NEW.gross_amount
      AND OLD.discount_amount IS NOT DISTINCT FROM NEW.discount_amount
      AND OLD.flat_discount_amount IS NOT DISTINCT FROM NEW.flat_discount_amount
      AND OLD.flat_discount_percent IS NOT DISTINCT FROM NEW.flat_discount_percent
      AND OLD.customer_id IS NOT DISTINCT FROM NEW.customer_id
      AND OLD.customer_name IS NOT DISTINCT FROM NEW.customer_name
      AND OLD.customer_phone IS NOT DISTINCT FROM NEW.customer_phone
      AND OLD.sale_date IS NOT DISTINCT FROM NEW.sale_date
      AND OLD.sale_type IS NOT DISTINCT FROM NEW.sale_type THEN
      -- Only payment / settlement fields changed right after the save.
      v_action := 'SALE_AUTO_UPDATED';
    ELSE
      v_action := 'SALE_UPDATED';
    END IF;

    PERFORM public.log_audit_safe(
      v_action,
      'sale',
      NEW.id,
      CASE WHEN v_action = 'SALE_CREATED' THEN NULL ELSE v_old END,
      v_new,
      jsonb_build_object(
        'table', 'sales',
        'organization_id', NEW.organization_id,
        'seconds_since_created', round(EXTRACT(EPOCH FROM (now() - NEW.created_at))),
        'has_discount', (COALESCE(NEW.discount_amount, 0) > 0
                         OR COALESCE(NEW.flat_discount_amount, 0) > 0
                         OR COALESCE(NEW.flat_discount_percent, 0) > 0)
      )
    );
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.log_audit_safe(
      'SALE_PERMANENTLY_DELETED',
      'sale',
      OLD.id,
      v_old,
      NULL,
      jsonb_build_object('table', 'sales', 'organization_id', OLD.organization_id)
    );
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

-- Same column guard as 20270217120000, plus customer_phone.
DROP TRIGGER IF EXISTS audit_sales_trigger ON public.sales;
CREATE TRIGGER audit_sales_trigger
AFTER UPDATE ON public.sales
FOR EACH ROW
WHEN (
  OLD.net_amount               IS DISTINCT FROM NEW.net_amount
  OR OLD.gross_amount          IS DISTINCT FROM NEW.gross_amount
  OR OLD.discount_amount       IS DISTINCT FROM NEW.discount_amount
  OR OLD.flat_discount_amount  IS DISTINCT FROM NEW.flat_discount_amount
  OR OLD.flat_discount_percent IS DISTINCT FROM NEW.flat_discount_percent
  OR OLD.points_redeemed_amount IS DISTINCT FROM NEW.points_redeemed_amount
  OR OLD.other_charges         IS DISTINCT FROM NEW.other_charges
  OR OLD.round_off             IS DISTINCT FROM NEW.round_off
  OR OLD.customer_id           IS DISTINCT FROM NEW.customer_id
  OR OLD.customer_name         IS DISTINCT FROM NEW.customer_name
  OR OLD.customer_phone        IS DISTINCT FROM NEW.customer_phone
  OR OLD.sale_date             IS DISTINCT FROM NEW.sale_date
  OR OLD.payment_status        IS DISTINCT FROM NEW.payment_status
  OR OLD.sale_type             IS DISTINCT FROM NEW.sale_type
  OR OLD.deleted_at            IS DISTINCT FROM NEW.deleted_at
  OR OLD.is_cancelled          IS DISTINCT FROM NEW.is_cancelled
  OR OLD.sale_return_adjust    IS DISTINCT FROM NEW.sale_return_adjust
  OR OLD.paid_amount           IS DISTINCT FROM NEW.paid_amount
  OR OLD.cash_amount           IS DISTINCT FROM NEW.cash_amount
  OR OLD.upi_amount            IS DISTINCT FROM NEW.upi_amount
  OR OLD.card_amount           IS DISTINCT FROM NEW.card_amount
  OR OLD.salesman              IS DISTINCT FROM NEW.salesman
)
EXECUTE FUNCTION public.audit_sales_changes();
