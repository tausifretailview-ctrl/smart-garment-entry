-- SQL 185: Manufacturing workshops, part 2 of 2 (Dec 2026): issue fabric, receive ready
-- pieces, fabric back or wasted, and undo. Fabric issued to a workshop leaves the fabric stock
-- of the shop the same way as fabric issued to a lot, and ready pieces received go into stock.
-- Only the owner or a manager can use these. Needs SQL 184. Safe to run more than once.
-- These run with the rights of the database, so each one checks the shop and role of the caller.

-- Issue fabric to a workshop. p_items is a list of variant_id and meters.
CREATE OR REPLACE FUNCTION public.mfg_workshop_issue(p_workshop_id uuid, p_date date, p_challan text, p_notes text, p_items jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  w public.mfg_workshops%ROWTYPE;
  v_group uuid := gen_random_uuid();
  r record;
  v_rate numeric;
  v_n integer := 0;
BEGIN
  SELECT * INTO w FROM public.mfg_workshops WHERE id = p_workshop_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.organization_members m
                               WHERE m.organization_id = w.organization_id AND m.user_id = auth.uid()
                                 AND m.role IN ('admin', 'manager')) THEN
    RAISE EXCEPTION 'Workshop not found, or only the owner or a manager can do this';
  END IF;
  IF NOT w.active THEN
    RAISE EXCEPTION '% is marked not active in Workshop Master', w.name;
  END IF;
  FOR r IN
    SELECT (x.item->>'variant_id')::uuid AS variant_id, SUM((x.item->>'meters')::numeric) AS m
      FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) AS x(item)
     WHERE COALESCE((x.item->>'meters')::numeric, 0) > 0
     GROUP BY 1
  LOOP
    v_rate := public._mfg_ws_fabric_move(w.organization_id, r.variant_id, -r.m, w.id, 'fabric issued to workshop ' || w.name);
    INSERT INTO public.mfg_workshop_entries (organization_id, workshop_id, entry_type, entry_date, group_id, variant_id, qty, rate, challan_no, notes)
    VALUES (w.organization_id, w.id, 'issue', COALESCE(p_date, CURRENT_DATE), v_group, r.variant_id, r.m, v_rate,
            NULLIF(btrim(p_challan), ''), NULLIF(btrim(p_notes), ''));
    v_n := v_n + 1;
  END LOOP;
  IF v_n = 0 THEN
    RAISE EXCEPTION 'Enter metres to issue';
  END IF;
  RETURN v_group;
END;
$$;

-- Ready-made pieces received from a workshop go into stock, and the fabric they used comes off
-- the fabric lying with the workshop. Cost per piece = fabric used per piece + job rate.
-- p_items is a list of variant_id and qty, p_fabric is a list of variant_id and meters.
CREATE OR REPLACE FUNCTION public.mfg_workshop_receive(
  p_workshop_id uuid, p_date date, p_challan text, p_notes text, p_items jsonb, p_fabric jsonb, p_job_rate numeric
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  w public.mfg_workshops%ROWTYPE;
  v_group uuid := gen_random_uuid();
  v_date date := COALESCE(p_date, CURRENT_DATE);
  v_challan text := NULLIF(btrim(p_challan), '');
  v_notes text := NULLIF(btrim(p_notes), '');
  v_job numeric := round(GREATEST(COALESCE(p_job_rate, 0), 0), 2);
  v_fabric numeric := 0;
  v_pcs numeric;
  v_cost numeric;
  v_bal numeric;
  v_rate numeric;
  v_prev numeric;
  r record;
BEGIN
  SELECT * INTO w FROM public.mfg_workshops WHERE id = p_workshop_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.organization_members m
                               WHERE m.organization_id = w.organization_id AND m.user_id = auth.uid()
                                 AND m.role IN ('admin', 'manager')) THEN
    RAISE EXCEPTION 'Workshop not found, or only the owner or a manager can do this';
  END IF;
  SELECT COALESCE(SUM((x.item->>'qty')::numeric), 0) INTO v_pcs
    FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) AS x(item)
   WHERE COALESCE((x.item->>'qty')::numeric, 0) > 0;
  IF v_pcs <= 0 THEN
    RAISE EXCEPTION 'Enter ready pieces received for at least one size';
  END IF;

  FOR r IN
    SELECT (x.item->>'variant_id')::uuid AS variant_id, SUM((x.item->>'meters')::numeric) AS m
      FROM jsonb_array_elements(COALESCE(p_fabric, '[]'::jsonb)) AS x(item)
     WHERE COALESCE((x.item->>'meters')::numeric, 0) > 0
     GROUP BY 1
  LOOP
    v_bal := public._mfg_ws_balance(w.id, r.variant_id);
    IF r.m > v_bal + 0.0005 THEN
      RAISE EXCEPTION 'Only % m of this fabric is with %', round(GREATEST(v_bal, 0), 2), w.name;
    END IF;
    v_rate := public._mfg_ws_rate(w.id, r.variant_id);
    INSERT INTO public.mfg_workshop_entries (organization_id, workshop_id, entry_type, entry_date, group_id, variant_id, qty, rate, challan_no, notes)
    VALUES (w.organization_id, w.id, 'used', v_date, v_group, r.variant_id, r.m, v_rate, v_challan, v_notes);
    v_fabric := v_fabric + r.m * v_rate;
  END LOOP;

  v_cost := round(v_fabric / v_pcs + v_job, 2);
  FOR r IN
    SELECT (x.item->>'variant_id')::uuid AS variant_id, SUM((x.item->>'qty')::numeric) AS qty
      FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) AS x(item)
     WHERE COALESCE((x.item->>'qty')::numeric, 0) > 0
     GROUP BY 1
  LOOP
    PERFORM public._mfg_move_variant_stock(r.variant_id, w.organization_id, r.qty, w.id, v_challan,
                                           'Manufacturing: ready pieces from workshop ' || w.name);
    v_prev := NULL;
    IF v_fabric > 0 THEN
      SELECT COALESCE(pur_price, 0) INTO v_prev FROM public.product_variants WHERE id = r.variant_id;
      UPDATE public.product_variants SET pur_price = v_cost WHERE id = r.variant_id AND organization_id = w.organization_id;
    END IF;
    INSERT INTO public.mfg_workshop_entries (organization_id, workshop_id, entry_type, entry_date, group_id, variant_id, qty, rate, job_rate, prev_rate, challan_no, notes)
    VALUES (w.organization_id, w.id, 'ready', v_date, v_group, r.variant_id, r.qty, v_cost, v_job, v_prev, v_challan, v_notes);
  END LOOP;
  RETURN v_group;
END;
$$;

-- Fabric the workshop sends back to the shop (p_kind return) or wasted there (p_kind wastage).
CREATE OR REPLACE FUNCTION public.mfg_workshop_fabric_back(
  p_workshop_id uuid, p_variant_id uuid, p_meters numeric, p_kind text, p_date date, p_notes text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  w public.mfg_workshops%ROWTYPE;
  v_kind text := CASE WHEN p_kind = 'wastage' THEN 'wastage' ELSE 'return' END;
  v_bal numeric;
  v_id uuid;
BEGIN
  IF COALESCE(p_meters, 0) <= 0 THEN
    RAISE EXCEPTION 'Enter metres';
  END IF;
  SELECT * INTO w FROM public.mfg_workshops WHERE id = p_workshop_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.organization_members m
                               WHERE m.organization_id = w.organization_id AND m.user_id = auth.uid()
                                 AND m.role IN ('admin', 'manager')) THEN
    RAISE EXCEPTION 'Workshop not found, or only the owner or a manager can do this';
  END IF;
  v_bal := public._mfg_ws_balance(w.id, p_variant_id);
  IF p_meters > v_bal + 0.0005 THEN
    RAISE EXCEPTION 'Only % m of this fabric is with %', round(GREATEST(v_bal, 0), 2), w.name;
  END IF;
  IF v_kind = 'return' THEN
    PERFORM public._mfg_ws_fabric_move(w.organization_id, p_variant_id, p_meters, w.id, 'fabric back from workshop ' || w.name);
  END IF;
  INSERT INTO public.mfg_workshop_entries (organization_id, workshop_id, entry_type, entry_date, variant_id, qty, rate, notes)
  VALUES (w.organization_id, w.id, v_kind, COALESCE(p_date, CURRENT_DATE), p_variant_id, p_meters,
          public._mfg_ws_rate(w.id, p_variant_id), NULLIF(btrim(p_notes), ''))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Undo a wrong entry. A receipt is undone whole: its ready pieces leave stock, the fabric they
-- used is with the workshop again, and the old purchase price of the piece comes back.
CREATE OR REPLACE FUNCTION public.mfg_workshop_cancel(p_entry_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e public.mfg_workshop_entries%ROWTYPE;
  w public.mfg_workshops%ROWTYPE;
  r record;
  v_bal numeric;
BEGIN
  SELECT * INTO e FROM public.mfg_workshop_entries WHERE id = p_entry_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entry not found';
  END IF;
  SELECT * INTO w FROM public.mfg_workshops WHERE id = e.workshop_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.organization_members m
                               WHERE m.organization_id = w.organization_id AND m.user_id = auth.uid()
                                 AND m.role IN ('admin', 'manager')) THEN
    RAISE EXCEPTION 'Workshop not found, or only the owner or a manager can do this';
  END IF;
  SELECT * INTO e FROM public.mfg_workshop_entries WHERE id = p_entry_id FOR UPDATE;
  IF e.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'This entry is already cancelled';
  END IF;

  IF e.entry_type = 'issue' THEN
    v_bal := public._mfg_ws_balance(w.id, e.variant_id);
    IF e.qty > v_bal + 0.0005 THEN
      RAISE EXCEPTION 'Only % m of this fabric is still with %; cancel the later entries first', round(GREATEST(v_bal, 0), 2), w.name;
    END IF;
    PERFORM public._mfg_ws_fabric_move(w.organization_id, e.variant_id, e.qty, w.id, 'issue to workshop ' || w.name || ' cancelled');
  ELSIF e.entry_type = 'return' THEN
    PERFORM public._mfg_ws_fabric_move(w.organization_id, e.variant_id, -e.qty, w.id, 'fabric back from workshop ' || w.name || ' cancelled');
  ELSIF e.entry_type IN ('ready', 'used') THEN
    FOR r IN
      SELECT en.variant_id, en.qty, en.rate, en.prev_rate, COALESCE(pv.stock_qty, 0) AS stock_qty, pv.pur_price
        FROM public.mfg_workshop_entries en
        JOIN public.product_variants pv ON pv.id = en.variant_id
       WHERE en.group_id = e.group_id AND en.entry_type = 'ready' AND en.cancelled_at IS NULL
       FOR UPDATE OF pv
    LOOP
      IF r.stock_qty < r.qty - 0.0005 THEN
        RAISE EXCEPTION 'Only % of these pieces are still in stock; the rest are already sold', round(GREATEST(r.stock_qty, 0), 3);
      END IF;
      PERFORM public._mfg_move_variant_stock(r.variant_id, w.organization_id, -r.qty, w.id, e.challan_no,
                                             'Manufacturing: receipt from workshop ' || w.name || ' cancelled');
      IF r.prev_rate IS NOT NULL AND r.pur_price = r.rate THEN
        UPDATE public.product_variants SET pur_price = r.prev_rate WHERE id = r.variant_id;
      END IF;
    END LOOP;
    UPDATE public.mfg_workshop_entries SET cancelled_at = now(), cancelled_by = auth.uid()
     WHERE group_id = e.group_id AND entry_type IN ('ready', 'used') AND cancelled_at IS NULL;
    RETURN;
  END IF;
  UPDATE public.mfg_workshop_entries SET cancelled_at = now(), cancelled_by = auth.uid() WHERE id = e.id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.mfg_workshop_issue(uuid, date, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mfg_workshop_receive(uuid, date, text, text, jsonb, jsonb, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mfg_workshop_fabric_back(uuid, uuid, numeric, text, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mfg_workshop_cancel(uuid) TO authenticated;
