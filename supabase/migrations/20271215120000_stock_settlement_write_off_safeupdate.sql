-- SQL 178: Stock Settlement "Write off stock" failed with
--   "DELETE requires a WHERE clause (21000)"
-- The database has pg_safeupdate on, which refuses a DELETE with no WHERE.
-- zero_unscanned_stock_settlement cleared its temp table with a bare DELETE.
-- Same function as before; only that line now says WHERE true.
-- Safe to run more than once.

CREATE OR REPLACE FUNCTION public.zero_unscanned_stock_settlement(
  p_organization_id uuid,
  p_session_id uuid,
  p_exclude_variant_ids uuid[] DEFAULT '{}',
  p_confirm_token text DEFAULT NULL,
  p_expected_count integer DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_existing public.stock_settlement_zero_runs%ROWTYPE;
  v_run_id uuid;
  v_count integer := 0;
  v_units integer := 0;
  v_cost numeric := 0;
  v_note_suffix text;
  v_excludes uuid[];
BEGIN
  PERFORM public.assert_org_member(p_organization_id);
  v_user_id := auth.uid();

  IF NOT (
    public.has_org_role(v_user_id, p_organization_id, 'admin'::app_role)
    OR public.has_org_role(v_user_id, p_organization_id, 'manager'::app_role)
  ) THEN
    RAISE EXCEPTION 'Only org admin or manager can write off unscanned stock';
  END IF;

  IF p_confirm_token IS NULL OR upper(btrim(p_confirm_token)) <> 'ZERO' THEN
    RAISE EXCEPTION 'Confirmation token must be ZERO';
  END IF;

  IF p_expected_count IS NULL OR p_expected_count < 0 THEN
    RAISE EXCEPTION 'Expected count is required';
  END IF;

  -- Idempotency: active run for this session returns prior result.
  SELECT * INTO v_existing
  FROM public.stock_settlement_zero_runs
  WHERE organization_id = p_organization_id
    AND settlement_session_id = p_session_id
    AND reversed_at IS NULL
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'already_applied', true,
      'run_id', v_existing.id,
      'session_id', p_session_id,
      'variant_count', v_existing.variant_count,
      'total_units', v_existing.total_units,
      'cost_value', v_existing.cost_value
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.stock_settlement_scans
    WHERE organization_id = p_organization_id
      AND settlement_session_id = p_session_id
      AND settled = true
  ) THEN
    RAISE EXCEPTION 'Settle scanned items for this session before writing off unscanned stock';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.stock_settlement_scans
    WHERE organization_id = p_organization_id
      AND settlement_session_id = p_session_id
      AND settled = false
  ) THEN
    RAISE EXCEPTION 'Session still has open (unsettled) scans — finish settlement first';
  END IF;

  v_excludes := COALESCE(p_exclude_variant_ids, '{}');

  CREATE TEMP TABLE IF NOT EXISTS tmp_zero_unscanned_candidates (
    variant_id uuid PRIMARY KEY,
    prior_qty integer NOT NULL,
    pur_price numeric NOT NULL
  ) ON COMMIT DROP;
  DELETE FROM tmp_zero_unscanned_candidates WHERE true;

  INSERT INTO tmp_zero_unscanned_candidates (variant_id, prior_qty, pur_price)
  SELECT c.variant_id, c.prior_qty, c.pur_price
  FROM public._zero_unscanned_candidates(p_organization_id, p_session_id, v_excludes) c;

  SELECT COUNT(*), COALESCE(SUM(c.prior_qty), 0), COALESCE(SUM(c.prior_qty * c.pur_price), 0)
  INTO v_count, v_units, v_cost
  FROM tmp_zero_unscanned_candidates c;

  IF v_count <> p_expected_count THEN
    RAISE EXCEPTION 'Expected count mismatch: client %, server % — refresh the list and try again',
      p_expected_count, v_count;
  END IF;

  IF v_count = 0 THEN
    RAISE EXCEPTION 'No unscanned stock to write off for this session';
  END IF;

  v_note_suffix := CASE
    WHEN p_note IS NOT NULL AND btrim(p_note) <> '' THEN ' | ' || btrim(p_note)
    ELSE ''
  END;

  INSERT INTO public.stock_settlement_zero_runs (
    organization_id,
    settlement_session_id,
    variant_count,
    total_units,
    cost_value,
    excluded_variant_ids,
    note,
    created_by
  ) VALUES (
    p_organization_id,
    p_session_id,
    v_count,
    v_units,
    round(v_cost::numeric, 2),
    v_excludes,
    NULLIF(btrim(COALESCE(p_note, '')), ''),
    v_user_id
  )
  RETURNING id INTO v_run_id;

  INSERT INTO public.stock_settlement_zero_items (
    run_id, organization_id, variant_id, prior_qty, pur_price
  )
  SELECT v_run_id, p_organization_id, c.variant_id, c.prior_qty, c.pur_price
  FROM tmp_zero_unscanned_candidates c;

  -- Opening moves with stock so Stock Reconciliation (opening + bills) still matches.
  UPDATE public.product_variants pv
  SET stock_qty = 0,
      opening_qty = COALESCE(pv.opening_qty, 0) - c.prior_qty,
      updated_at = now()
  FROM tmp_zero_unscanned_candidates c
  WHERE pv.id = c.variant_id
    AND pv.organization_id = p_organization_id;

  INSERT INTO public.stock_movements (
    variant_id,
    organization_id,
    movement_type,
    quantity,
    reference_id,
    notes,
    user_id
  )
  SELECT
    c.variant_id,
    p_organization_id,
    'reconciliation',
    -c.prior_qty,
    p_session_id,
    'Stock Settlement write off (not found): ' || c.prior_qty || ' → 0 (session '
      || left(p_session_id::text, 8) || ')' || v_note_suffix,
    v_user_id
  FROM tmp_zero_unscanned_candidates c
  WHERE c.prior_qty <> 0;

  RETURN jsonb_build_object(
    'already_applied', false,
    'run_id', v_run_id,
    'session_id', p_session_id,
    'variant_count', v_count,
    'total_units', v_units,
    'cost_value', round(v_cost::numeric, 2)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.zero_unscanned_stock_settlement(uuid, uuid, uuid[], text, integer, text) TO authenticated;
