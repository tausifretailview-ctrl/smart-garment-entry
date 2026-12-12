-- SQL 177: Manufacturing: a photo at every step and warehouse packing (Dec 2026).
--
-- Needs Manufacturer ERP phase 1 + 2 (20270314120000, 20270315120000). Only the Manufacturing
-- page reads these tables, and that page shows only for a shop with Manufacturer ERP turned on,
-- so retail shops see no change.
--
-- * mfg_photos: photos of a lot at each step (fabric, cutting, a stage / job card, ready pieces,
--   packing). The files go to the existing "product-images" bucket under <organization_id>/mfg/.
-- * mfg_packings + mfg_packing_items: ready pieces of a lot packed into cartons in the warehouse
--   (packing no. PCK-0001, rack / location, cartons), then marked dispatched. Packing does not move
--   stock: the pieces went into stock when the lot was finished. A lot cannot pack more pieces of a
--   size than went into stock from it.
-- * mfg_save_packing / mfg_set_packing_status: the RPCs the page calls.
--
-- Safe to run more than once.

-- 1. Photos ----------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mfg_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lot_id uuid REFERENCES public.mfg_lots(id) ON DELETE CASCADE,
  step text NOT NULL CHECK (step IN ('fabric', 'cutting', 'stage', 'finished', 'packing')),
  stage_id uuid REFERENCES public.mfg_stages(id) ON DELETE SET NULL,
  job_card_id uuid REFERENCES public.mfg_job_cards(id) ON DELETE SET NULL,
  packing_id uuid,
  image_url text NOT NULL CHECK (char_length(image_url) BETWEEN 1 AND 2000),
  caption text CHECK (caption IS NULL OR char_length(caption) <= 200),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mfg_photos_lot_idx ON public.mfg_photos (lot_id, created_at);
CREATE INDEX IF NOT EXISTS mfg_photos_org_idx ON public.mfg_photos (organization_id, created_at DESC);

-- 2. Packing ---------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mfg_packings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lot_id uuid NOT NULL REFERENCES public.mfg_lots(id) ON DELETE RESTRICT,
  packing_no text NOT NULL,
  packed_date date NOT NULL DEFAULT CURRENT_DATE,
  warehouse_location text CHECK (warehouse_location IS NULL OR char_length(warehouse_location) <= 120),
  cartons integer NOT NULL DEFAULT 1 CHECK (cartons >= 0),
  packed_by text CHECK (packed_by IS NULL OR char_length(packed_by) <= 120),
  status text NOT NULL DEFAULT 'packed' CHECK (status IN ('packed', 'dispatched')),
  dispatched_at timestamptz,
  dispatch_note text CHECK (dispatch_note IS NULL OR char_length(dispatch_note) <= 300),
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS mfg_packings_no_uq ON public.mfg_packings (organization_id, lower(packing_no));
CREATE INDEX IF NOT EXISTS mfg_packings_lot_idx ON public.mfg_packings (lot_id);
CREATE INDEX IF NOT EXISTS mfg_packings_org_idx ON public.mfg_packings (organization_id, status, packed_date DESC);

CREATE TABLE IF NOT EXISTS public.mfg_packing_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  packing_id uuid NOT NULL REFERENCES public.mfg_packings(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  qty numeric(12,3) NOT NULL CHECK (qty > 0),
  UNIQUE (packing_id, variant_id)
);

CREATE INDEX IF NOT EXISTS mfg_packing_items_packing_idx ON public.mfg_packing_items (packing_id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mfg_photos_packing_fk') THEN
    ALTER TABLE public.mfg_photos
      ADD CONSTRAINT mfg_photos_packing_fk FOREIGN KEY (packing_id) REFERENCES public.mfg_packings(id) ON DELETE SET NULL;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS mfg_packings_touch ON public.mfg_packings;
CREATE TRIGGER mfg_packings_touch BEFORE INSERT OR UPDATE ON public.mfg_packings
  FOR EACH ROW EXECUTE FUNCTION public.mfg_touch_row();

-- 3. Row level security: shop members read and add; members remove photos (wrong photo picked);
--    packing items are written only through mfg_save_packing; only admins delete a packing.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mfg_photos', 'mfg_packings', 'mfg_packing_items']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (
         EXISTS (SELECT 1 FROM public.organization_members om
                 WHERE om.organization_id = %I.organization_id AND om.user_id = auth.uid()))',
      t || '_select', t, t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (
         EXISTS (SELECT 1 FROM public.organization_members om
                 WHERE om.organization_id = %I.organization_id AND om.user_id = auth.uid()))',
      t || '_insert', t, t);
  END LOOP;
END;
$$;

DROP POLICY IF EXISTS mfg_photos_update ON public.mfg_photos;
CREATE POLICY mfg_photos_update ON public.mfg_photos
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.organization_members om
                 WHERE om.organization_id = mfg_photos.organization_id AND om.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.organization_members om
                 WHERE om.organization_id = mfg_photos.organization_id AND om.user_id = auth.uid()));

DROP POLICY IF EXISTS mfg_photos_delete ON public.mfg_photos;
CREATE POLICY mfg_photos_delete ON public.mfg_photos
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.organization_members om
                 WHERE om.organization_id = mfg_photos.organization_id AND om.user_id = auth.uid()));

DROP POLICY IF EXISTS mfg_packings_update ON public.mfg_packings;
CREATE POLICY mfg_packings_update ON public.mfg_packings
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.organization_members om
                 WHERE om.organization_id = mfg_packings.organization_id AND om.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.organization_members om
                 WHERE om.organization_id = mfg_packings.organization_id AND om.user_id = auth.uid()));

DROP POLICY IF EXISTS mfg_packings_delete ON public.mfg_packings;
CREATE POLICY mfg_packings_delete ON public.mfg_packings
  FOR DELETE TO authenticated
  USING (public.has_org_role(auth.uid(), organization_id, 'admin'::public.app_role));

-- 4. Guard: a lot never packs more pieces of a size than went into stock from it ----------------
CREATE OR REPLACE FUNCTION public._mfg_guard_packing_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_pk public.mfg_packings%ROWTYPE;
  v_ready numeric;
  v_packed numeric;
BEGIN
  SELECT * INTO v_pk FROM public.mfg_packings WHERE id = NEW.packing_id;
  IF NOT FOUND OR v_pk.organization_id <> NEW.organization_id THEN
    RAISE EXCEPTION 'Packing not found';
  END IF;
  -- One lock per lot so two people packing the same lot at once cannot both pass the check.
  PERFORM 1 FROM public.mfg_lots WHERE id = v_pk.lot_id FOR UPDATE;
  SELECT COALESCE(SUM(finished_qty), 0) INTO v_ready
    FROM public.mfg_lot_sizes WHERE lot_id = v_pk.lot_id AND variant_id = NEW.variant_id;
  SELECT COALESCE(SUM(pi.qty), 0) INTO v_packed
    FROM public.mfg_packing_items pi
    JOIN public.mfg_packings p ON p.id = pi.packing_id
   WHERE p.lot_id = v_pk.lot_id AND pi.variant_id = NEW.variant_id
     AND (TG_OP = 'INSERT' OR pi.id <> NEW.id);
  IF v_packed + NEW.qty > v_ready + 0.0005 THEN
    RAISE EXCEPTION 'Only % ready pieces of this size are left to pack', round(GREATEST(v_ready - v_packed, 0), 3);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS mfg_packing_items_guard ON public.mfg_packing_items;
CREATE TRIGGER mfg_packing_items_guard BEFORE INSERT OR UPDATE ON public.mfg_packing_items
  FOR EACH ROW EXECUTE FUNCTION public._mfg_guard_packing_item();

-- 5. Save a packing: p_items = [{"variant_id": "...", "qty": 12}, ...] ---------------------------
CREATE OR REPLACE FUNCTION public.mfg_save_packing(
  p_lot_id uuid,
  p_packed_date date,
  p_warehouse_location text,
  p_cartons integer,
  p_packed_by text,
  p_notes text,
  p_items jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_lot public.mfg_lots%ROWTYPE;
  v_next integer;
  v_id uuid;
  v_lines integer;
BEGIN
  SELECT * INTO v_lot FROM public.mfg_lots WHERE id = p_lot_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lot not found';
  END IF;
  IF v_lot.status NOT IN ('cut', 'finished') THEN
    RAISE EXCEPTION 'Put ready pieces into stock before packing';
  END IF;

  SELECT COALESCE(MAX((regexp_match(packing_no, '^PCK-([0-9]+)$'))[1]::integer), 0) + 1
    INTO v_next
    FROM public.mfg_packings
   WHERE organization_id = v_lot.organization_id;

  INSERT INTO public.mfg_packings (organization_id, lot_id, packing_no, packed_date, warehouse_location, cartons, packed_by, notes)
  VALUES (
    v_lot.organization_id,
    p_lot_id,
    'PCK-' || lpad(v_next::text, 4, '0'),
    COALESCE(p_packed_date, CURRENT_DATE),
    NULLIF(btrim(COALESCE(p_warehouse_location, '')), ''),
    GREATEST(COALESCE(p_cartons, 1), 0),
    NULLIF(btrim(COALESCE(p_packed_by, '')), ''),
    NULLIF(btrim(COALESCE(p_notes, '')), '')
  )
  RETURNING id INTO v_id;

  INSERT INTO public.mfg_packing_items (organization_id, packing_id, variant_id, qty)
  SELECT v_lot.organization_id, v_id, ls.variant_id, SUM(GREATEST(COALESCE((x.item->>'qty')::numeric, 0), 0))
    FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) AS x(item)
    JOIN public.mfg_lot_sizes ls ON ls.lot_id = p_lot_id AND ls.variant_id = (x.item->>'variant_id')::uuid
   WHERE COALESCE((x.item->>'qty')::numeric, 0) > 0
   GROUP BY ls.variant_id;

  GET DIAGNOSTICS v_lines = ROW_COUNT;
  IF v_lines = 0 THEN
    RAISE EXCEPTION 'Enter pieces packed for at least one size';
  END IF;

  RETURN v_id;
END;
$$;

-- Mark a packing dispatched from the warehouse (or back to packed if marked by mistake).
CREATE OR REPLACE FUNCTION public.mfg_set_packing_status(p_packing_id uuid, p_status text, p_note text)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF p_status NOT IN ('packed', 'dispatched') THEN
    RAISE EXCEPTION 'Unknown packing status %', p_status;
  END IF;
  UPDATE public.mfg_packings
     SET status = p_status,
         dispatched_at = CASE WHEN p_status = 'dispatched' THEN now() END,
         dispatch_note = CASE WHEN p_status = 'dispatched' THEN NULLIF(btrim(COALESCE(p_note, '')), '') END
   WHERE id = p_packing_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Packing not found';
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.mfg_save_packing(uuid, date, text, integer, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mfg_set_packing_status(uuid, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
