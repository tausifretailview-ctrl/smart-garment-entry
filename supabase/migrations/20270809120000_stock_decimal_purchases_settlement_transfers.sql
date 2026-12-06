-- Stock: decimal purchases, stock settlement, stuck transfers, service lines.
--
-- Five faults found in the December 2026 code review. No table data is changed by this file.
--
-- 1. A purchase in kg / metres is rounded when it is added to stock. Quantity columns have been
--    NUMERIC(10,3) since 20260410190232, but the purchase stock functions still cast the
--    quantity to a whole number: 2.5 kg adds 3, 0.4 kg adds 0. Deleting or restoring the bill
--    rounds the same way. The cast is removed.
-- 2. Stock settlement sets stock to the counted figure. Stock that moved between the scan and
--    Settle (a purchase, a sale return, a transfer) is overwritten: counted 8 against 10, a
--    purchase of 20 is saved, Settle sets 8 instead of 28. Each scan now notes the stock at that
--    moment, and Settle applies the difference the count found (here -2). A decimal count is
--    kept as counted.
-- 3. A stock transfer cannot be accepted, rejected or cancelled when its batch row already
--    exists (two lines landing on one item, or another shop's transfer with the same number).
--    The quantity is now added to that batch row.
-- 4. A service line (alteration, freight) carries no stock, but deleting / cancelling /
--    restoring a bill treated it as stock: a purchase bill with a service line could not be
--    deleted or cancelled, and restoring a bill moved the service item's stock.
-- 5. Permanently deleting a purchase bill after one of its items was changed to another item
--    took the old item out of stock a second time.
--
-- How: where the live function may differ from the migration files, its live definition is read
-- (pg_get_functiondef), only the named expression is rewritten, and the function is re-created
-- from that text. A function that is missing or already changed is left alone, so running this
-- twice changes nothing more.

-- 0. "This item is a service" ----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.variant_is_service(p_variant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    WHERE pv.id = p_variant_id
      AND p.product_type = 'service'
  );
$$;

REVOKE ALL ON FUNCTION public.variant_is_service(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.variant_is_service(uuid) TO authenticated;

-- 1, 3, 4, 5. Rewrite the named expressions in the live functions ------------------------------

DO $patch$
DECLARE
  v_fn record;
  v_live text;
  v_patched text;
  v_changed integer := 0;
BEGIN
  FOR v_fn IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.proname IN (
        '_apply_bulk_purchase_insert_effects', '_apply_purchase_chunk_effects',
        'soft_delete_purchase_bill', 'restore_purchase_bill', 'hard_delete_purchase_bill',
        'cancel_purchase_bill',
        'accept_stock_transfer', '_stock_transfer_return_to_sender', 'cancel_stock_transfer',
        'restore_sale', 'soft_delete_sale_return', 'restore_sale_return',
        'soft_delete_purchase_return', 'restore_purchase_return'
      )
    ORDER BY p.proname
  LOOP
    v_live := pg_get_functiondef(v_fn.oid);
    v_patched := v_live;

    -- 1. Purchase quantity keeps its decimals (delta.qty::integer -> delta.qty).
    IF v_fn.proname IN (
      '_apply_bulk_purchase_insert_effects', '_apply_purchase_chunk_effects',
      'soft_delete_purchase_bill', 'restore_purchase_bill', 'hard_delete_purchase_bill'
    ) THEN
      v_patched := regexp_replace(
        v_patched,
        '(\m(?:delta|agg|a|i)\.(?:qty|net_qty))\s*::\s*(?:integer|int4|int)\M',
        '\1',
        'gi'
      );
    END IF;

    -- 3. Transfer stock joins the batch row that is already there.
    IF v_fn.proname IN ('accept_stock_transfer', '_stock_transfer_return_to_sender', 'cancel_stock_transfer')
       AND v_patched !~* 'ON\s+CONFLICT\s*\(\s*variant_id\s*,\s*bill_number\s*\)' THEN
      v_patched := regexp_replace(
        v_patched,
        '(INSERT\s+INTO\s+(?:public\.)?batch_stock\s*\([^)]*\)\s*VALUES\s*\([^;]*\))\s*;',
        E'\\1\n    ON CONFLICT (variant_id, bill_number)\n    DO UPDATE SET quantity = batch_stock.quantity + EXCLUDED.quantity, updated_at = now();',
        'gi'
      );
    END IF;

    -- 4. A service line moves no stock.
    IF v_fn.proname IN (
      'soft_delete_purchase_bill', 'restore_purchase_bill', 'cancel_purchase_bill',
      'restore_sale', 'soft_delete_sale_return', 'restore_sale_return',
      'soft_delete_purchase_return', 'restore_purchase_return'
    ) AND v_patched !~* 'variant_is_service' THEN
      -- Set-based statements: "... deleted_at IS [NOT] NULL AND [pi.]sku_id IS NOT NULL".
      v_patched := regexp_replace(
        v_patched,
        '(deleted_at\s+IS\s+(?:NOT\s+)?NULL\s+AND\s+((?:pi\.)?)sku_id\s+IS\s+NOT\s+NULL)',
        '\1 AND NOT public.variant_is_service(\2sku_id)',
        'gi'
      );
      -- Line loops: "IF v_item.variant_id IS NOT NULL THEN" / "IF v_item.sku_id IS NOT NULL THEN".
      v_patched := regexp_replace(
        v_patched,
        'IF\s+v_item\.(variant_id|sku_id)\s+IS\s+NOT\s+NULL\s+THEN',
        'IF v_item.\1 IS NOT NULL AND NOT public.variant_is_service(v_item.\1) THEN',
        'gi'
      );
    END IF;

    -- 5. Permanent delete also counts "item changed on the bill" movements.
    IF v_fn.proname = 'hard_delete_purchase_bill' AND v_patched !~* 'purchase_sku_change_out' THEN
      v_patched := regexp_replace(
        v_patched,
        '(''purchase_decrease'')(\s*\))',
        E'\\1,\n      ''purchase_sku_change_out'',\n      ''purchase_sku_change_in''\\2',
        'gi'
      );
    END IF;

    IF v_patched IS DISTINCT FROM v_live THEN
      EXECUTE v_patched;
      v_changed := v_changed + 1;
      RAISE NOTICE 'stock fixes: % changed', v_fn.proname;
    END IF;
  END LOOP;
  RAISE NOTICE 'stock fixes: % function(s) changed', v_changed;
END
$patch$;

-- 2. Stock settlement ------------------------------------------------------------------------

ALTER TABLE public.stock_settlement_scans
  ADD COLUMN IF NOT EXISTS stock_at_scan numeric;

COMMENT ON COLUMN public.stock_settlement_scans.stock_at_scan IS
  'Stock of the item in the database at the moment of the scan (set by trigger). Settle applies counted_qty - stock_at_scan to the stock of that moment. NULL for scans made before this column.';

CREATE OR REPLACE FUNCTION public._settlement_scan_note_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.settled THEN
    RETURN NEW;
  END IF;
  NEW.stock_at_scan := (
    SELECT pv.stock_qty
    FROM public.product_variants pv
    WHERE pv.id = NEW.variant_id
      AND pv.organization_id = NEW.organization_id
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public._settlement_scan_note_stock() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_settlement_scan_note_stock ON public.stock_settlement_scans;
CREATE TRIGGER trg_settlement_scan_note_stock
  BEFORE INSERT OR UPDATE OF counted_qty, system_qty, scanned_at
  ON public.stock_settlement_scans
  FOR EACH ROW
  EXECUTE FUNCTION public._settlement_scan_note_stock();

CREATE OR REPLACE FUNCTION public.settle_stock_session(
  p_organization_id uuid,
  p_session_id uuid,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_scan RECORD;
  v_current numeric;
  v_new numeric;
  v_delta numeric;
  v_count integer := 0;
  v_changed integer := 0;
  v_user_id uuid;
  v_note_suffix text;
BEGIN
  PERFORM public.assert_org_member(p_organization_id);
  v_user_id := auth.uid();

  IF NOT EXISTS (
    SELECT 1
    FROM public.stock_settlement_scans
    WHERE organization_id = p_organization_id
      AND settlement_session_id = p_session_id
      AND settled = false
  ) THEN
    RAISE EXCEPTION 'No open settlement session found for this organization';
  END IF;

  v_note_suffix := CASE
    WHEN p_note IS NOT NULL AND btrim(p_note) <> '' THEN ' | ' || btrim(p_note)
    ELSE ''
  END;

  FOR v_scan IN
    SELECT *
    FROM public.stock_settlement_scans
    WHERE organization_id = p_organization_id
      AND settlement_session_id = p_session_id
      AND settled = false
    ORDER BY scanned_at ASC
  LOOP
    v_count := v_count + 1;

    -- Match (counted = software qty on the page): nothing to settle. Leave the
    -- live qty alone so later sales/purchases are not overwritten.
    IF v_scan.counted_qty = v_scan.system_qty THEN
      CONTINUE;
    END IF;

    SELECT COALESCE(pv.stock_qty, 0) INTO v_current
    FROM public.product_variants pv
    WHERE pv.id = v_scan.variant_id
      AND pv.organization_id = p_organization_id
    FOR UPDATE;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    IF v_scan.stock_at_scan IS NULL THEN
      -- Scanned before the stock of the moment was noted: the count is the new stock.
      v_new := GREATEST(0, ROUND(v_scan.counted_qty, 3));
    ELSE
      -- The count is compared with the stock at the moment of the scan; that difference is
      -- applied to the stock now, so a purchase or return saved after the scan is kept.
      v_new := GREATEST(0, ROUND(v_current + v_scan.counted_qty - v_scan.stock_at_scan, 3));
    END IF;
    v_delta := v_new - v_current;

    IF v_delta = 0 THEN
      CONTINUE;
    END IF;

    -- Opening moves with stock so Stock Reconciliation (opening + bills) still matches.
    UPDATE public.product_variants
    SET stock_qty = v_new,
        opening_qty = COALESCE(opening_qty, 0) + v_delta,
        updated_at = now()
    WHERE id = v_scan.variant_id
      AND organization_id = p_organization_id;

    INSERT INTO public.stock_movements (
      variant_id,
      organization_id,
      movement_type,
      quantity,
      reference_id,
      notes,
      user_id
    ) VALUES (
      v_scan.variant_id,
      p_organization_id,
      'reconciliation',
      v_delta,
      p_session_id,
      'Stock Settlement: ' || trim_scale(v_current) || ' → ' || trim_scale(v_new)
        || ' (counted ' || trim_scale(v_scan.counted_qty) || ', software ' || trim_scale(v_scan.system_qty)
        || CASE
             WHEN v_scan.stock_at_scan IS NOT NULL AND v_scan.stock_at_scan <> v_current
               THEN ', stock when scanned ' || trim_scale(v_scan.stock_at_scan)
             ELSE ''
           END
        || ')'
        || v_note_suffix,
      v_user_id
    );

    v_changed := v_changed + 1;
  END LOOP;

  UPDATE public.stock_settlement_scans
  SET settled = true
  WHERE organization_id = p_organization_id
    AND settlement_session_id = p_session_id
    AND settled = false;

  RETURN jsonb_build_object(
    'settled_count', v_count,
    'changed_count', v_changed,
    'session_id', p_session_id
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.settle_stock_session(uuid, uuid, text) TO authenticated;

-- Result: one row per function. "what_to_check" should be empty on every row.
SELECT
  f.name AS stock_function,
  CASE WHEN p.oid IS NULL THEN 'not on this database' ELSE 'found' END AS on_database,
  concat_ws(
    '; ',
    CASE WHEN p.oid IS NOT NULL AND f.decimals
          AND pg_get_functiondef(p.oid) ~* '\m(delta|agg|a|i)\.(qty|net_qty)\s*::\s*(integer|int4|int)\M'
         THEN 'STILL ROUNDS QUANTITY' END,
    CASE WHEN p.oid IS NOT NULL AND f.batch
          AND pg_get_functiondef(p.oid) !~* 'ON\s+CONFLICT\s*\(\s*variant_id\s*,\s*bill_number\s*\)'
         THEN 'BATCH ROW NOT JOINED' END,
    CASE WHEN p.oid IS NOT NULL AND f.service
          AND pg_get_functiondef(p.oid) !~* 'variant_is_service'
         THEN 'SERVICE LINE NOT SKIPPED' END,
    CASE WHEN p.oid IS NOT NULL AND f.name = 'hard_delete_purchase_bill'
          AND pg_get_functiondef(p.oid) !~* 'purchase_sku_change_out'
         THEN 'ITEM CHANGE NOT COUNTED' END,
    CASE WHEN p.oid IS NOT NULL AND f.name = 'settle_stock_session'
          AND pg_get_functiondef(p.oid) !~* 'stock_at_scan'
         THEN 'SETTLE STILL OVERWRITES' END
  ) AS what_to_check
FROM (VALUES
  ('_apply_bulk_purchase_insert_effects', true,  false, false),
  ('_apply_purchase_chunk_effects',       true,  false, false),
  ('soft_delete_purchase_bill',           true,  false, true),
  ('restore_purchase_bill',               true,  false, true),
  ('hard_delete_purchase_bill',           true,  false, false),
  ('cancel_purchase_bill',                false, false, true),
  ('accept_stock_transfer',               false, true,  false),
  ('_stock_transfer_return_to_sender',    false, true,  false),
  ('cancel_stock_transfer',               false, true,  false),
  ('restore_sale',                        false, false, true),
  ('soft_delete_sale_return',             false, false, true),
  ('restore_sale_return',                 false, false, true),
  ('soft_delete_purchase_return',         false, false, true),
  ('restore_purchase_return',             false, false, true),
  ('settle_stock_session',                false, false, false)
) AS f(name, decimals, batch, service)
LEFT JOIN pg_proc p
  ON p.proname = f.name
 AND p.pronamespace = 'public'::regnamespace
 AND p.prokind = 'f'
ORDER BY f.name;
