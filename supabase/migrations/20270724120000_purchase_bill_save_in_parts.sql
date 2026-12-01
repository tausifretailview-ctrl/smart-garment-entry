-- SQL 108: a large purchase bill is saved in parts (Dec 2026).
--
-- An Excel import of 5,036 lines (30,440 pieces, opening stock) could not be saved:
--   "canceling statement due to statement timeout (code: 57014)".
-- save_purchase_bill_with_items_atomic writes the whole bill in one statement. It asks for more
-- time with set_config('statement_timeout', ...) inside its body, but a statement's time limit is
-- fixed when the statement starts, so that line changes nothing for the statement it runs in.
--
-- * append_purchase_bill_items_atomic(shop, bill, items, first line number): adds the next lines
--   to a bill that save_purchase_bill_with_items_atomic has just created. The app saves the first
--   lines with the existing function and the rest with this one, a few hundred at a time, so every
--   statement is short. Each call is all-or-nothing, with the same checks as the first one
--   (item exists in the shop, quantity above 0, barcode matches the stocked item, stock movements
--   equal the quantity saved).
--   Safe to repeat: a line number already on the bill is skipped, so a part that is sent again
--   after a lost connection is never added twice.
--   With no items it changes nothing and answers {"ok": true}: the app asks this first, to know
--   the function is installed before it starts a bill it could not finish.
-- * _apply_purchase_chunk_effects(bill, items): stock, batch stock, stock movements and last
--   purchase price for the items of one part only (the whole-bill version would redo every earlier
--   line on every part). Same rules as _apply_bulk_purchase_insert_effects: only the quantity not
--   yet moved is added, service products are skipped.
-- * Both save functions get statement_timeout = 120s as a FUNCTION SETTING. The API reads that
--   setting before it runs the function, which is the way that works; the line inside the body
--   stays but was never effective.
-- Nothing changes for a bill of up to 300 lines: it is still saved in one step.
-- Safe to run more than once.

-- 1. Stock effects for the items of one part ------------------------------------------------------

-- Not SECURITY DEFINER: called only by append_purchase_bill_items_atomic (which is), never by users.
CREATE OR REPLACE FUNCTION public._apply_purchase_chunk_effects(p_bill_id uuid, p_sku_ids uuid[])
RETURNS void
LANGUAGE plpgsql
SET search_path TO public
AS $function$
DECLARE
  v_purchase_date timestamptz;
  v_bill_number text;
  v_org_id uuid;
BEGIN
  SELECT bill_date, software_bill_no, organization_id
  INTO v_purchase_date, v_bill_number, v_org_id
  FROM public.purchase_bills
  WHERE id = p_bill_id;

  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Purchase bill % not found for stock effects', p_bill_id;
  END IF;

  UPDATE public.purchase_bills
  SET
    total_qty = (
      SELECT COALESCE(SUM(pi.qty), 0)::integer
      FROM public.purchase_items pi
      WHERE pi.bill_id = p_bill_id AND pi.deleted_at IS NULL
    ),
    total_items = (
      SELECT COUNT(*)::integer
      FROM public.purchase_items pi
      WHERE pi.bill_id = p_bill_id AND pi.deleted_at IS NULL
    )
  WHERE id = p_bill_id;

  IF COALESCE(cardinality(p_sku_ids), 0) = 0 THEN
    RETURN;
  END IF;

  -- Per item: quantity on the bill so far minus quantity already moved (so a repeat adds nothing).
  -- One statement: the three writes all work from the same list.
  WITH delta AS MATERIALIZED (
    SELECT items.sku_id, items.qty - COALESCE(mov.qty, 0) AS qty
    FROM (
      SELECT pi.sku_id, SUM(pi.qty) AS qty
      FROM public.purchase_items pi
      WHERE pi.bill_id = p_bill_id
        AND pi.deleted_at IS NULL
        AND pi.sku_id = ANY (p_sku_ids)
        AND NOT EXISTS (
          SELECT 1
          FROM public.product_variants pv
          JOIN public.products p ON p.id = pv.product_id
          WHERE pv.id = pi.sku_id AND p.product_type = 'service'
        )
      GROUP BY pi.sku_id
    ) items
    LEFT JOIN (
      SELECT sm.variant_id AS sku_id, SUM(sm.quantity) AS qty
      FROM public.stock_movements sm
      WHERE sm.reference_id = p_bill_id
        AND sm.movement_type = 'purchase'
        AND sm.variant_id = ANY (p_sku_ids)
      GROUP BY sm.variant_id
    ) mov ON mov.sku_id = items.sku_id
    WHERE items.qty - COALESCE(mov.qty, 0) > 0
  ),
  stock AS (
    UPDATE public.product_variants pv
    SET stock_qty = pv.stock_qty + delta.qty::integer,
        updated_at = NOW()
    FROM delta
    WHERE pv.id = delta.sku_id
    RETURNING pv.id
  ),
  batches AS (
    INSERT INTO public.batch_stock (variant_id, bill_number, quantity, purchase_bill_id, purchase_date, organization_id)
    SELECT delta.sku_id, v_bill_number, delta.qty::integer, p_bill_id, v_purchase_date, v_org_id
    FROM delta
    ON CONFLICT (variant_id, bill_number)
    DO UPDATE SET
      quantity = public.batch_stock.quantity + EXCLUDED.quantity,
      updated_at = NOW()
    RETURNING variant_id
  )
  INSERT INTO public.stock_movements (variant_id, movement_type, quantity, reference_id, bill_number, notes, organization_id, user_id)
  SELECT delta.sku_id, 'purchase', delta.qty, p_bill_id, v_bill_number,
         'Stock added from purchase bill ' || v_bill_number, v_org_id, auth.uid()
  FROM delta;

  UPDATE public.product_variants pv
  SET
    last_purchase_pur_price = latest.pur_price,
    last_purchase_sale_price = latest.sale_price,
    last_purchase_mrp = latest.mrp,
    last_purchase_date = NOW(),
    updated_at = NOW()
  FROM (
    SELECT DISTINCT ON (pi.sku_id) pi.sku_id, pi.pur_price, pi.sale_price, pi.mrp
    FROM public.purchase_items pi
    WHERE pi.bill_id = p_bill_id
      AND pi.deleted_at IS NULL
      AND pi.sku_id = ANY (p_sku_ids)
    ORDER BY pi.sku_id, pi.line_number ASC NULLS LAST, pi.ctid DESC
  ) AS latest
  WHERE pv.id = latest.sku_id;
END;
$function$;

REVOKE ALL ON FUNCTION public._apply_purchase_chunk_effects(uuid, uuid[]) FROM PUBLIC, anon, authenticated;

-- 2. Add the next lines to a bill being saved ------------------------------------------------------

CREATE OR REPLACE FUNCTION public.append_purchase_bill_items_atomic(
  p_organization_id uuid,
  p_bill_id uuid,
  p_items jsonb,
  p_first_line_number integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
SET statement_timeout TO '120s'
AS $$
DECLARE
  v_bill public.purchase_bills%ROWTYPE;
  v_bad_line integer;
  v_bad_sku text;
  v_bad_barcode text;
  v_bad_sku_barcode text;
  v_first integer := COALESCE(p_first_line_number, 0);
  v_count integer;
  v_inserted integer := 0;
  v_sku_ids uuid[];
  v_expected_qty numeric;
  v_actual_movements numeric;
BEGIN
  IF p_organization_id IS NULL THEN
    RAISE EXCEPTION 'organization_id is required';
  END IF;

  IF auth.role() = 'anon'
     OR (auth.uid() IS NOT NULL
         AND NOT (p_organization_id IN (SELECT public.get_user_organization_ids(auth.uid())))) THEN
    RAISE EXCEPTION 'Not authorized for organization %', p_organization_id USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'p_items (array) is required';
  END IF;

  v_count := jsonb_array_length(p_items);
  -- Asked with no items: "is this function installed?" Nothing is read or changed.
  IF v_count = 0 THEN
    RETURN jsonb_build_object('ok', true, 'inserted', 0);
  END IF;

  IF p_bill_id IS NULL THEN
    RAISE EXCEPTION 'bill id is required';
  END IF;
  IF v_first < 1 THEN
    RAISE EXCEPTION 'first line number must be 1 or more';
  END IF;

  -- One part of a bill at a time.
  SELECT * INTO v_bill FROM public.purchase_bills WHERE id = p_bill_id FOR UPDATE;
  IF v_bill.id IS NULL OR v_bill.organization_id IS DISTINCT FROM p_organization_id THEN
    RAISE EXCEPTION 'Purchase bill not found in this shop' USING ERRCODE = 'P0001';
  END IF;
  IF v_bill.deleted_at IS NOT NULL OR COALESCE(v_bill.is_cancelled, false) THEN
    RAISE EXCEPTION 'Purchase bill % is cancelled or deleted; lines cannot be added', v_bill.software_bill_no USING ERRCODE = 'P0001';
  END IF;

  SELECT (v_first + t.ordinality - 1)::integer
  INTO v_bad_line
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(value, ordinality)
  WHERE COALESCE(t.value->>'sku_id', '') = ''
  ORDER BY t.ordinality
  LIMIT 1;
  IF v_bad_line IS NOT NULL THEN
    RAISE EXCEPTION 'Line %: sku_id is required', v_bad_line;
  END IF;

  SELECT (v_first + t.ordinality - 1)::integer
  INTO v_bad_line
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(value, ordinality)
  WHERE COALESCE((t.value->>'qty')::numeric, 0) <= 0
  ORDER BY t.ordinality
  LIMIT 1;
  IF v_bad_line IS NOT NULL THEN
    RAISE EXCEPTION 'Line %: qty must be greater than 0', v_bad_line;
  END IF;

  SELECT (v_first + t.ordinality - 1)::integer
  INTO v_bad_line
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(value, ordinality)
  WHERE COALESCE(t.value->>'product_id', '') = ''
  ORDER BY t.ordinality
  LIMIT 1;
  IF v_bad_line IS NOT NULL THEN
    RAISE EXCEPTION 'Line %: product_id is required', v_bad_line;
  END IF;

  SELECT (v_first + t.ordinality - 1)::integer, t.value->>'sku_id'
  INTO v_bad_line, v_bad_sku
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(value, ordinality)
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.product_variants pv
    WHERE pv.id = (t.value->>'sku_id')::uuid
      AND pv.deleted_at IS NULL
      AND pv.organization_id = p_organization_id
  )
  ORDER BY t.ordinality
  LIMIT 1;
  IF v_bad_line IS NOT NULL THEN
    RAISE EXCEPTION 'Line %: variant % not found for organization', v_bad_line, v_bad_sku;
  END IF;

  -- Lines whose line number is already on the bill were saved by an earlier try of this part.
  SELECT COALESCE(jsonb_agg(t.value || jsonb_build_object('_line', (v_first + t.ordinality - 1)::integer) ORDER BY t.ordinality), '[]'::jsonb)
  INTO p_items
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(value, ordinality)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.purchase_items pi
    WHERE pi.bill_id = p_bill_id
      AND pi.line_number = (v_first + t.ordinality - 1)::integer
      AND pi.deleted_at IS NULL
  );

  IF jsonb_array_length(p_items) > 0 THEN
    -- Attach lines whose barcode already exists on a live item (before stock apply).
    SELECT COALESCE(
      jsonb_agg(
        t.value || jsonb_build_object('sku_id', resolved.sku_id, 'product_id', resolved.product_id)
        ORDER BY t.ordinality
      ),
      '[]'::jsonb
    )
    INTO p_items
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(value, ordinality)
    CROSS JOIN LATERAL public.resolve_purchase_line_existing_barcode(
      p_organization_id,
      NULLIF(t.value->>'sku_id', '')::uuid,
      NULLIF(t.value->>'product_id', '')::uuid,
      t.value->>'barcode',
      t.value->>'size',
      (t.value->>'_line')::integer
    ) AS resolved;

    PERFORM set_config('app.bulk_purchase_insert', '1', true);

    INSERT INTO public.purchase_items (
      bill_id, product_id, sku_id, product_name, size, qty, pur_price, sale_price, mrp, gst_per,
      hsn_code, barcode, line_total, bill_number, brand, category, color, style, is_dc_item, line_number
    )
    SELECT
      p_bill_id,
      (item.value->>'product_id')::uuid,
      (item.value->>'sku_id')::uuid,
      item.value->>'product_name',
      COALESCE(item.value->>'size', ''),
      COALESCE((item.value->>'qty')::numeric, 0),
      COALESCE((item.value->>'pur_price')::numeric, 0),
      COALESCE((item.value->>'sale_price')::numeric, 0),
      COALESCE((item.value->>'mrp')::numeric, 0),
      COALESCE((item.value->>'gst_per')::numeric, 0),
      NULLIF(item.value->>'hsn_code', ''),
      NULLIF(item.value->>'barcode', ''),
      COALESCE((item.value->>'line_total')::numeric, 0),
      v_bill.software_bill_no,
      NULLIF(item.value->>'brand', ''),
      NULLIF(item.value->>'category', ''),
      NULLIF(item.value->>'color', ''),
      NULLIF(item.value->>'style', ''),
      COALESCE((item.value->>'is_dc_item')::boolean, false),
      (item.value->>'_line')::integer
    FROM jsonb_array_elements(p_items) AS item(value);
    GET DIAGNOSTICS v_inserted = ROW_COUNT;

    SELECT array_agg(DISTINCT (item.value->>'sku_id')::uuid)
    INTO v_sku_ids
    FROM jsonb_array_elements(p_items) AS item(value);

    PERFORM public._apply_purchase_chunk_effects(p_bill_id, v_sku_ids);

    PERFORM set_config('app.bulk_purchase_insert', '', true);

    -- Guardrail: for the items of this part, stock moved for the bill equals the quantity on it.
    SELECT COALESCE(SUM(pi.qty), 0) INTO v_expected_qty
    FROM public.purchase_items pi
    WHERE pi.bill_id = p_bill_id
      AND pi.deleted_at IS NULL
      AND pi.sku_id = ANY (v_sku_ids)
      AND NOT EXISTS (
        SELECT 1
        FROM public.product_variants pv
        JOIN public.products p ON p.id = pv.product_id
        WHERE pv.id = pi.sku_id AND p.product_type = 'service'
      );

    SELECT COALESCE(SUM(sm.quantity), 0) INTO v_actual_movements
    FROM public.stock_movements sm
    WHERE sm.reference_id = p_bill_id
      AND sm.movement_type = 'purchase'
      AND sm.variant_id = ANY (v_sku_ids);

    IF v_actual_movements <> v_expected_qty THEN
      RAISE EXCEPTION
        'Purchase save guardrail failed: bill % expected stock movements totalling %, found %. Refusing to add lines with missing stock updates.',
        p_bill_id, v_expected_qty, v_actual_movements
        USING ERRCODE = 'P0001';
    END IF;

    -- Guardrail: line barcode must equal the barcode of the item that received stock.
    SELECT pi.line_number, pi.barcode, pv.barcode
    INTO v_bad_line, v_bad_barcode, v_bad_sku_barcode
    FROM public.purchase_items pi
    JOIN public.product_variants pv ON pv.id = pi.sku_id
    WHERE pi.bill_id = p_bill_id
      AND pi.deleted_at IS NULL
      AND pi.line_number >= v_first
      AND pi.line_number < v_first + v_count
      AND NULLIF(btrim(COALESCE(pi.barcode, '')), '') IS NOT NULL
      AND COALESCE(btrim(pv.barcode), '') IS DISTINCT FROM btrim(pi.barcode)
    ORDER BY pi.line_number
    LIMIT 1;

    IF v_bad_line IS NOT NULL THEN
      RAISE EXCEPTION
        'Purchase save guardrail failed: line % barcode % differs from stocked item barcode %',
        v_bad_line, v_bad_barcode, v_bad_sku_barcode
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'bill_id', p_bill_id,
    'inserted', v_inserted,
    'skipped', v_count - v_inserted,
    'total_items', (SELECT COUNT(*) FROM public.purchase_items pi WHERE pi.bill_id = p_bill_id AND pi.deleted_at IS NULL),
    'total_qty', (SELECT COALESCE(SUM(pi.qty), 0) FROM public.purchase_items pi WHERE pi.bill_id = p_bill_id AND pi.deleted_at IS NULL)
  );
END;
$$;

COMMENT ON FUNCTION public.append_purchase_bill_items_atomic(uuid, uuid, jsonb, integer) IS
  'Adds the next lines to a purchase bill that is being saved in parts (large Excel imports). Same checks as save_purchase_bill_with_items_atomic; a line number already on the bill is skipped, so a part can be sent again safely.';

REVOKE ALL ON FUNCTION public.append_purchase_bill_items_atomic(uuid, uuid, jsonb, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.append_purchase_bill_items_atomic(uuid, uuid, jsonb, integer) TO authenticated, service_role;

-- 3. More time for the one-step save, set the way the API honours ---------------------------------

ALTER FUNCTION public.save_purchase_bill_with_items_atomic(uuid, jsonb, jsonb) SET statement_timeout TO '120s';

-- Checks (read-only) after running:
--   SELECT p.proname, p.proconfig
--   FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--   WHERE n.nspname = 'public'
--     AND p.proname IN ('save_purchase_bill_with_items_atomic', 'append_purchase_bill_items_atomic');
--   -- both rows should list statement_timeout=120s
