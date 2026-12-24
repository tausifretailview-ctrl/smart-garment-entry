-- SQL 217 — Packet barcodes (Soni Brothers, T-shirt wholesale, Dec 2026).
--
-- The shop buys an article as one LOOSE total (3,000 pcs, no sizes). Staff split it into size
-- group packets (32-38 = 4 pcs), print one barcode per packet, and a packet scanned on the Sale
-- Bill adds 4 pcs. Stock stays in pieces everywhere; a packet barcode is a size line whose
-- pack_pcs says how many pieces one scan stands for.
--
-- 1. product_variants.pack_pcs: pieces in one packet of this size line (NULL = a normal line).
-- 2. make_packets(org, loose line, lines jsonb, notes): in one transaction
--      * saves pack_pcs on every line given;
--      * takes packets × pack_pcs pieces out of the loose line and puts them into each packet
--        line (stock and opening move together, like Repack / Stock Adjustment);
--      * packet cost per piece = weighted average of the pieces already there and the loose cost;
--      * stock_movements 'reconciliation' rows, bill number PKT-YYYYMMDD-HHMISS;
--      * stops if the loose line does not have enough pieces.
--    lines = [{"variant_id": "...", "pack_pcs": 4, "packets": 100}, ...]
-- SECURITY INVOKER + membership check: same RLS and triggers as Repack.
-- Safe to run more than once.
-- UNDO: DROP FUNCTION public.make_packets(uuid, uuid, jsonb, text);
--       ALTER TABLE public.product_variants DROP COLUMN pack_pcs;

ALTER TABLE public.product_variants ADD COLUMN IF NOT EXISTS pack_pcs numeric;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_variants_pack_pcs_check') THEN
    ALTER TABLE public.product_variants
      ADD CONSTRAINT product_variants_pack_pcs_check CHECK (pack_pcs IS NULL OR (pack_pcs >= 1 AND pack_pcs <= 10000));
  END IF;
END $$;

COMMENT ON COLUMN public.product_variants.pack_pcs IS
  'Packet barcodes: pieces in one packet of this size line (one scan adds this many). NULL = normal line.';

CREATE OR REPLACE FUNCTION public.make_packets(
  p_organization_id uuid,
  p_from_variant_id uuid,
  p_lines jsonb,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_from record;
  v_to record;
  v_line jsonb;
  v_id uuid;
  v_pack numeric;
  v_packets numeric;
  v_pcs numeric;
  v_total numeric := 0;
  v_total_packets numeric := 0;
  v_bill text;
  v_note text;
  v_on_hand numeric;
  v_cost numeric;
  v_made jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_organization_id IS NULL
     OR NOT (p_organization_id IN (SELECT public.get_user_organization_ids(auth.uid()))) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;
  IF p_from_variant_id IS NULL THEN
    RAISE EXCEPTION 'Pick the loose stock line' USING ERRCODE = '22023';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'No packet lines' USING ERRCODE = '22023';
  END IF;

  -- Check every line and add up the pieces first.
  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_id := nullif(v_line->>'variant_id', '')::uuid;
    v_pack := coalesce(nullif(v_line->>'pack_pcs', '')::numeric, 0);
    v_packets := coalesce(nullif(v_line->>'packets', '')::numeric, 0);
    IF v_id IS NULL OR v_id = p_from_variant_id THEN
      RAISE EXCEPTION 'A packet line cannot be the loose line' USING ERRCODE = '22023';
    END IF;
    IF v_pack < 1 OR v_pack > 10000 OR v_pack <> trunc(v_pack) THEN
      RAISE EXCEPTION 'Pieces per packet must be a whole number from 1' USING ERRCODE = '22023';
    END IF;
    IF v_packets < 0 OR v_packets <> trunc(v_packets) THEN
      RAISE EXCEPTION 'Packets must be a whole number' USING ERRCODE = '22023';
    END IF;
    v_total := v_total + v_pack * v_packets;
    v_total_packets := v_total_packets + v_packets;
  END LOOP;

  -- Lock the loose line and every packet line, lowest id first.
  PERFORM 1 FROM product_variants
  WHERE organization_id = p_organization_id
    AND id IN (SELECT p_from_variant_id UNION SELECT (e->>'variant_id')::uuid FROM jsonb_array_elements(p_lines) e)
  ORDER BY id
  FOR UPDATE;

  SELECT v.id, coalesce(v.stock_qty, 0) AS stock_qty, coalesce(v.opening_qty, 0) AS opening_qty,
         coalesce(v.pur_price, 0) AS pur_price, v.product_id, v.size, p.product_name
  INTO v_from
  FROM product_variants v JOIN products p ON p.id = v.product_id
  WHERE v.id = p_from_variant_id AND v.organization_id = p_organization_id AND v.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loose stock line not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_total > v_from.stock_qty THEN
    RAISE EXCEPTION 'Not enough loose stock: % pcs needed, % pcs in stock', trim_scale(v_total), trim_scale(v_from.stock_qty)
      USING ERRCODE = '22023';
  END IF;

  v_bill := 'PKT-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD-HH24MISS');
  v_note := 'Packets: ' || trim_scale(v_total_packets) || ' packets (' || trim_scale(v_total) || ' pcs) from '
         || v_from.product_name || coalesce(' (' || nullif(v_from.size, '') || ')', '')
         || coalesce(' · ' || nullif(btrim(p_notes), ''), '');

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_id := (v_line->>'variant_id')::uuid;
    v_pack := (v_line->>'pack_pcs')::numeric;
    v_packets := coalesce(nullif(v_line->>'packets', '')::numeric, 0);
    v_pcs := v_pack * v_packets;

    SELECT v.id, coalesce(v.stock_qty, 0) AS stock_qty, coalesce(v.opening_qty, 0) AS opening_qty,
           coalesce(v.pur_price, 0) AS pur_price, v.size
    INTO v_to
    FROM product_variants v
    WHERE v.id = v_id AND v.organization_id = p_organization_id AND v.deleted_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Packet line not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_pcs > 0 THEN
      v_on_hand := greatest(v_to.stock_qty, 0);
      v_cost := round((v_on_hand * v_to.pur_price + v_pcs * v_from.pur_price) / (v_on_hand + v_pcs), 2);
      UPDATE product_variants
      SET pack_pcs = v_pack,
          stock_qty = v_to.stock_qty + v_pcs,
          opening_qty = v_to.opening_qty + v_pcs,
          pur_price = v_cost,
          updated_at = now()
      WHERE id = v_id AND organization_id = p_organization_id;
      INSERT INTO stock_movements (variant_id, organization_id, movement_type, quantity, notes, user_id, bill_number)
      VALUES (v_id, p_organization_id, 'reconciliation', v_pcs, v_note, auth.uid(), v_bill);
      v_made := v_made || jsonb_build_object('variant_id', v_id, 'packets', v_packets, 'pcs', v_pcs,
                                             'stock_after', v_to.stock_qty + v_pcs);
    ELSE
      UPDATE product_variants SET pack_pcs = v_pack, updated_at = now()
      WHERE id = v_id AND organization_id = p_organization_id AND pack_pcs IS DISTINCT FROM v_pack;
    END IF;
  END LOOP;

  IF v_total > 0 THEN
    UPDATE product_variants
    SET stock_qty = v_from.stock_qty - v_total,
        opening_qty = v_from.opening_qty - v_total,
        updated_at = now()
    WHERE id = p_from_variant_id AND organization_id = p_organization_id;
    INSERT INTO stock_movements (variant_id, organization_id, movement_type, quantity, notes, user_id, bill_number)
    VALUES (p_from_variant_id, p_organization_id, 'reconciliation', -v_total, v_note, auth.uid(), v_bill);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'bill_number', CASE WHEN v_total > 0 THEN v_bill ELSE NULL END,
    'pieces', v_total,
    'packets', v_total_packets,
    'loose_after', v_from.stock_qty - v_total,
    'made', v_made
  );
END;
$$;

REVOKE ALL ON FUNCTION public.make_packets(uuid, uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.make_packets(uuid, uuid, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- Checks (read-only) after running:
--   SELECT column_name FROM information_schema.columns WHERE table_name = 'product_variants' AND column_name = 'pack_pcs';
--   SELECT proname, prosecdef FROM pg_proc WHERE proname = 'make_packets';   -- prosecdef = false
--   SELECT bill_number, quantity, notes FROM stock_movements WHERE bill_number LIKE 'PKT-%' ORDER BY created_at DESC LIMIT 6;
