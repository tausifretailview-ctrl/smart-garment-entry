-- Sale Order history (Dec 2026): who created, edited, accepted / held, dispatched or cancelled
-- an order and when, shown in the History window that opens from the Order No on the
-- Sale Order Dashboard (same idea as the Sale Bill history).
--
-- 1. sale_orders: one Activity Log row (audit_logs, entity_type 'sale_order') per change:
--      SALE_ORDER_CREATED    new order
--      SALE_ORDER_UPDATED    customer, dates, amounts, discount, salesman or notes changed
--      SALE_ORDER_ACCEPTANCE Accept / Hold / Reject
--      SALE_ORDER_DISPATCH   dispatch status changed
--      SALE_ORDER_STATUS     order status changed (partly billed, billed, cancelled ...)
--      SALE_ORDER_DELETED / SALE_ORDER_RESTORED   recycle bin
--    The row keeps the old and new values, and the user who saved (log_audit reads the login).
-- 2. sale_order_items: an edited order is saved by deleting its lines and writing them again in
--    one transaction (save_document_with_lines, salesman_update_sale_order). Two statement
--    triggers compare the lines before and after and write ONE row per edit,
--    action SALE_ORDER_ITEMS_EDITED, with lines like "Added: SHIRT (M) x 2 @ ₹499" or
--    "JEANS (32): qty 1 → 2". A new order and an edit that changes no line write nothing.
--    Billing an order only changes fulfilled qty (an UPDATE), which is not logged here.
--
-- Stock, bills and payments are not touched. A failed log write never stops a save.
-- Safe to re-run. UNDO:
--   DROP TRIGGER audit_sale_orders_insert_trigger ON public.sale_orders;
--   DROP TRIGGER audit_sale_orders_update_trigger ON public.sale_orders;
--   DROP TRIGGER trg_sale_order_items_edit_old ON public.sale_order_items;
--   DROP TRIGGER trg_sale_order_items_edit_new ON public.sale_order_items;

-- ---------------------------------------------------------------------------------------------
-- 1. Order header
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_sale_orders_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old jsonb;
  v_new jsonb;
  v_action text;
BEGIN
  BEGIN
    v_new := jsonb_build_object(
      'order_number', NEW.order_number,
      'order_date', NEW.order_date,
      'expected_delivery_date', NEW.expected_delivery_date,
      'customer_name', NEW.customer_name,
      'customer_phone', NEW.customer_phone,
      'salesman', NEW.salesman,
      'gross_amount', NEW.gross_amount,
      'discount_amount', NEW.discount_amount,
      'flat_discount_amount', NEW.flat_discount_amount,
      'flat_discount_percent', NEW.flat_discount_percent,
      'net_amount', NEW.net_amount,
      'notes', NEW.notes,
      'status', NEW.status,
      'acceptance_status', NEW.acceptance_status,
      'dispatch_status', NEW.dispatch_status,
      'order_source', NEW.order_source,
      'deleted_at', NEW.deleted_at
    );

    IF TG_OP = 'INSERT' THEN
      PERFORM public.log_audit_safe(
        'SALE_ORDER_CREATED', 'sale_order', NEW.id, NULL, v_new,
        jsonb_build_object('table', 'sale_orders', 'organization_id', NEW.organization_id)
      );
      RETURN NEW;
    END IF;

    v_old := jsonb_build_object(
      'order_number', OLD.order_number,
      'order_date', OLD.order_date,
      'expected_delivery_date', OLD.expected_delivery_date,
      'customer_name', OLD.customer_name,
      'customer_phone', OLD.customer_phone,
      'salesman', OLD.salesman,
      'gross_amount', OLD.gross_amount,
      'discount_amount', OLD.discount_amount,
      'flat_discount_amount', OLD.flat_discount_amount,
      'flat_discount_percent', OLD.flat_discount_percent,
      'net_amount', OLD.net_amount,
      'notes', OLD.notes,
      'status', OLD.status,
      'acceptance_status', OLD.acceptance_status,
      'dispatch_status', OLD.dispatch_status,
      'order_source', OLD.order_source,
      'deleted_at', OLD.deleted_at
    );

    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      v_action := 'SALE_ORDER_DELETED';
    ELSIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
      v_action := 'SALE_ORDER_RESTORED';
    ELSIF OLD.customer_id IS DISTINCT FROM NEW.customer_id
       OR OLD.customer_name IS DISTINCT FROM NEW.customer_name
       OR OLD.customer_phone IS DISTINCT FROM NEW.customer_phone
       OR OLD.order_date IS DISTINCT FROM NEW.order_date
       OR OLD.expected_delivery_date IS DISTINCT FROM NEW.expected_delivery_date
       OR OLD.salesman IS DISTINCT FROM NEW.salesman
       OR OLD.gross_amount IS DISTINCT FROM NEW.gross_amount
       OR OLD.discount_amount IS DISTINCT FROM NEW.discount_amount
       OR OLD.flat_discount_amount IS DISTINCT FROM NEW.flat_discount_amount
       OR OLD.flat_discount_percent IS DISTINCT FROM NEW.flat_discount_percent
       OR OLD.net_amount IS DISTINCT FROM NEW.net_amount
       OR OLD.notes IS DISTINCT FROM NEW.notes THEN
      v_action := 'SALE_ORDER_UPDATED';
    ELSIF OLD.acceptance_status IS DISTINCT FROM NEW.acceptance_status THEN
      v_action := 'SALE_ORDER_ACCEPTANCE';
    ELSIF OLD.dispatch_status IS DISTINCT FROM NEW.dispatch_status THEN
      v_action := 'SALE_ORDER_DISPATCH';
    ELSE
      v_action := 'SALE_ORDER_STATUS';
    END IF;

    PERFORM public.log_audit_safe(
      v_action, 'sale_order', NEW.id, v_old, v_new,
      jsonb_build_object('table', 'sale_orders', 'organization_id', NEW.organization_id,
                         'seconds_since_created', round(EXTRACT(EPOCH FROM (now() - NEW.created_at))))
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.audit_sale_orders_changes() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS audit_sale_orders_insert_trigger ON public.sale_orders;
CREATE TRIGGER audit_sale_orders_insert_trigger
AFTER INSERT ON public.sale_orders
FOR EACH ROW
EXECUTE FUNCTION public.audit_sale_orders_changes();

DROP TRIGGER IF EXISTS audit_sale_orders_update_trigger ON public.sale_orders;
CREATE TRIGGER audit_sale_orders_update_trigger
AFTER UPDATE ON public.sale_orders
FOR EACH ROW
WHEN (
  OLD.customer_id               IS DISTINCT FROM NEW.customer_id
  OR OLD.customer_name          IS DISTINCT FROM NEW.customer_name
  OR OLD.customer_phone         IS DISTINCT FROM NEW.customer_phone
  OR OLD.order_date             IS DISTINCT FROM NEW.order_date
  OR OLD.expected_delivery_date IS DISTINCT FROM NEW.expected_delivery_date
  OR OLD.salesman               IS DISTINCT FROM NEW.salesman
  OR OLD.gross_amount           IS DISTINCT FROM NEW.gross_amount
  OR OLD.discount_amount        IS DISTINCT FROM NEW.discount_amount
  OR OLD.flat_discount_amount   IS DISTINCT FROM NEW.flat_discount_amount
  OR OLD.flat_discount_percent  IS DISTINCT FROM NEW.flat_discount_percent
  OR OLD.net_amount             IS DISTINCT FROM NEW.net_amount
  OR OLD.notes                  IS DISTINCT FROM NEW.notes
  OR OLD.status                 IS DISTINCT FROM NEW.status
  OR OLD.acceptance_status      IS DISTINCT FROM NEW.acceptance_status
  OR OLD.dispatch_status        IS DISTINCT FROM NEW.dispatch_status
  OR OLD.deleted_at             IS DISTINCT FROM NEW.deleted_at
)
EXECUTE FUNCTION public.audit_sale_orders_changes();

-- ---------------------------------------------------------------------------------------------
-- 2. Order lines
-- ---------------------------------------------------------------------------------------------

-- Readable change lines between two line lists ([{k,n,s,q,p,d}]). Same text as the sale bill's
-- sale_lines_change_text (20271211120000), kept here so this file runs on its own.
CREATE OR REPLACE FUNCTION public.order_lines_change_text(p_old jsonb, p_new jsonb)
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

-- Lines being removed: kept for this transaction only, per order.
CREATE OR REPLACE FUNCTION public.sale_order_items_edit_keep_old()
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
      SELECT o.order_id,
             jsonb_agg(jsonb_build_object(
               'k', coalesce(o.variant_id::text, nullif(o.barcode, ''),
                             coalesce(o.product_name, '') || '|' || coalesce(o.size, '') || '|' || coalesce(o.color, '')),
               'n', o.product_name,
               's', concat_ws(' ', nullif(btrim(coalesce(o.color, '')), ''), nullif(btrim(coalesce(o.size, '')), '')),
               'q', o.order_qty, 'p', o.unit_price, 'd', o.discount_percent)) AS lines
      FROM old_lines o
      WHERE o.deleted_at IS NULL AND o.order_id IS NOT NULL
      GROUP BY o.order_id
    LOOP
      PERFORM set_config('app.so_lines_old_' || replace(r.order_id::text, '-', '_'), r.lines::text, true);
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NULL;
END;
$$;

-- Lines written again: compare with the kept ones and log one row per order.
CREATE OR REPLACE FUNCTION public.sale_order_items_edit_log_new()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r record;
  v_key text;
  v_old text;
  v_order record;
  v_changes jsonb;
BEGIN
  BEGIN
    FOR r IN
      SELECT n.order_id,
             jsonb_agg(jsonb_build_object(
               'k', coalesce(n.variant_id::text, nullif(n.barcode, ''),
                             coalesce(n.product_name, '') || '|' || coalesce(n.size, '') || '|' || coalesce(n.color, '')),
               'n', n.product_name,
               's', concat_ws(' ', nullif(btrim(coalesce(n.color, '')), ''), nullif(btrim(coalesce(n.size, '')), '')),
               'q', n.order_qty, 'p', n.unit_price, 'd', n.discount_percent)) AS lines
      FROM new_lines n
      WHERE n.order_id IS NOT NULL
      GROUP BY n.order_id
    LOOP
      v_key := 'app.so_lines_old_' || replace(r.order_id::text, '-', '_');
      v_old := current_setting(v_key, true);
      CONTINUE WHEN v_old IS NULL OR v_old = '';
      PERFORM set_config(v_key, '', true);

      SELECT s.organization_id, s.order_number, s.customer_name
      INTO v_order
      FROM public.sale_orders s WHERE s.id = r.order_id;
      CONTINUE WHEN v_order.organization_id IS NULL;

      v_changes := public.order_lines_change_text(v_old::jsonb, r.lines);
      CONTINUE WHEN jsonb_array_length(v_changes) = 0;

      PERFORM public.log_audit_safe(
        'SALE_ORDER_ITEMS_EDITED',
        'sale_order',
        r.order_id,
        jsonb_build_object('order_number', v_order.order_number, 'customer_name', v_order.customer_name,
                           'items', v_old::jsonb),
        jsonb_build_object('order_number', v_order.order_number, 'customer_name', v_order.customer_name,
                           'item_changes', v_changes, 'items', r.lines),
        jsonb_build_object('table', 'sale_order_items', 'organization_id', v_order.organization_id)
      );
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sale_order_items_edit_keep_old() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sale_order_items_edit_log_new() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sale_order_items_edit_old ON public.sale_order_items;
CREATE TRIGGER trg_sale_order_items_edit_old
AFTER DELETE ON public.sale_order_items
REFERENCING OLD TABLE AS old_lines
FOR EACH STATEMENT
EXECUTE FUNCTION public.sale_order_items_edit_keep_old();

DROP TRIGGER IF EXISTS trg_sale_order_items_edit_new ON public.sale_order_items;
CREATE TRIGGER trg_sale_order_items_edit_new
AFTER INSERT ON public.sale_order_items
REFERENCING NEW TABLE AS new_lines
FOR EACH STATEMENT
EXECUTE FUNCTION public.sale_order_items_edit_log_new();
