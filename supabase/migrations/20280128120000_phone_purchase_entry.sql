-- SQL 246 (1 Jan 2027): Purchase entry on the phone (Field Sales app and owner app).
--
-- Tausif, 1 Jan 2027: give salesmen the right to add purchase entry in the Field Sales app, from
-- Settings -> Sale; proper barcode series; 2-3 users adding purchases at the same time must save
-- properly.
--
-- * employees.field_purchase_access: this salesman may add purchases (ticked in Settings -> Sale ->
--   Field Sales purchase entry, or Employee Master). Works only while the shop's switch is on
--   (sale_settings.field_sales_purchase_entry). Off for everyone until the owner ticks.
-- * can_add_phone_purchase(shop): has this login the right. Admin / manager always.
-- * save_phone_purchase(shop, bill, products, items): new products, new sizes, their barcodes and
--   the bill in ONE step. All of it is saved, or nothing. One shop's phone purchases are saved one
--   after the other, so two users never get the same barcode or bill number and a product both are
--   adding is made once. The same bill sent twice (weak signal) is saved once.
--   Barcodes: the shop's own series (generate_next_barcode: common group / letter / shop series).
--   Rules follow Settings -> Purchase, as on the computer (src/pages/PurchaseEntry.tsx):
--     no barcode       one row per size, no barcode, the new rate goes on that row;
--     company barcode  kept; a new sale price / MRP is a second price under the same barcode;
--     same barcode     kept in the same way for the shop's own barcodes (same_barcode_series);
--     otherwise        a size bought again gets a new barcode, the old stock keeps its price.
-- * phone_purchase_bills / phone_purchase_bill_items: the user's own purchases (admin / manager see
--   all phone users' bills on the computer as before).
--
-- Nothing of today's purchase save is changed: the bill itself is saved by
-- save_purchase_bill_with_items_atomic. Safe to run more than once.
-- UNDO: DROP the functions below; the column can stay (it does nothing by itself).

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS field_purchase_access boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.employees.field_purchase_access IS
  'May add purchase bills in the Field Sales app while sale_settings.field_sales_purchase_entry is on (SQL 246).';

-- 1. The right --------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.can_add_phone_purchase(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.user_id = auth.uid() AND m.organization_id = p_organization_id
        AND m.role::text IN ('admin', 'manager')
    )
    OR (
      EXISTS (
        SELECT 1 FROM public.organization_members m
        WHERE m.user_id = auth.uid() AND m.organization_id = p_organization_id
      )
      AND EXISTS (
        SELECT 1 FROM public.settings s
        WHERE s.organization_id = p_organization_id
          AND s.sale_settings::jsonb ->> 'field_sales_purchase_entry' = 'true'
      )
      AND EXISTS (
        SELECT 1 FROM public.employees e
        WHERE e.organization_id = p_organization_id
          AND e.user_id = auth.uid()
          AND e.deleted_at IS NULL
          AND e.field_sales_access IS TRUE
          AND e.field_purchase_access IS TRUE
      )
    )
  );
$$;
REVOKE ALL ON FUNCTION public.can_add_phone_purchase(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_add_phone_purchase(uuid) TO authenticated;

-- 2. Helpers (not callable from the app) --------------------------------------------------------------

-- Same price batch? Same rule as purchasePriceTiersMatch (purchaseVariantPriceTierFork.ts).
CREATE OR REPLACE FUNCTION public.phone_purchase_same_price(
  p_mrp numeric, p_sale numeric, p_new_mrp numeric, p_new_sale numeric
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN greatest(coalesce(p_mrp, 0), coalesce(p_sale, 0)) <= 0
      OR greatest(coalesce(p_new_mrp, 0), coalesce(p_new_sale, 0)) <= 0 THEN true
    WHEN coalesce(p_mrp, 0) <= 0 OR coalesce(p_new_mrp, 0) <= 0
      THEN round(coalesce(p_sale, 0), 2) = round(coalesce(p_new_sale, 0), 2)
    ELSE round(p_mrp, 2) = round(p_new_mrp, 2)
     AND round(coalesce(p_sale, 0), 2) = round(coalesce(p_new_sale, 0), 2)
  END;
$$;
REVOKE ALL ON FUNCTION public.phone_purchase_same_price(numeric, numeric, numeric, numeric) FROM PUBLIC, anon, authenticated;

-- Never billed: on no purchase and no sale line.
CREATE OR REPLACE FUNCTION public.phone_purchase_never_billed(p_variant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.purchase_items pi WHERE pi.sku_id = p_variant_id AND pi.deleted_at IS NULL)
     AND NOT EXISTS (SELECT 1 FROM public.sale_items si WHERE si.variant_id = p_variant_id AND si.deleted_at IS NULL);
$$;
REVOKE ALL ON FUNCTION public.phone_purchase_never_billed(uuid) FROM PUBLIC, anon, authenticated;

-- A company (EAN-13 / UPC / GTIN-14) code by its check digit; 0000... is an old-software number.
-- Same rule as isUniversalBrandBarcode (sizeGridBrandBarcode.ts).
CREATE OR REPLACE FUNCTION public.phone_purchase_is_company_code(p_code text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE WHEN p_code ~ '^[0-9]{12,14}$' AND p_code !~ '^0000' THEN (
    SELECT (10 - sum(substr(reverse(p_code), i + 1, 1)::int * CASE WHEN i % 2 = 1 THEN 3 ELSE 1 END) % 10) % 10
    FROM generate_series(1, length(p_code) - 1) AS i
  ) = right(p_code, 1)::int ELSE false END;
$$;
REVOKE ALL ON FUNCTION public.phone_purchase_is_company_code(text) FROM PUBLIC, anon, authenticated;

-- The stock row (size) one line of the bill goes on: an old one, or a new one with its barcode.
-- p_used: rows already taken by other prices of this bill.
CREATE OR REPLACE FUNCTION public.phone_purchase_pick_size(
  p_organization_id uuid,
  p_mode text,            -- auto / scan / none
  p_same_series boolean,
  p_keep_company boolean, -- size_grid_brand_barcode: company codes saved as the shop's own are kept too
  p_product_id uuid,
  p_variant_id uuid,      -- the size the user picked; NULL = a new size / colour
  p_size text,
  p_color text,
  p_scanned text,         -- barcode scanned for it, if any
  p_pur numeric,
  p_sale numeric,
  p_mrp numeric,
  p_used uuid[],
  p_name_code text        -- Common barcode series: the barcode the group has for the name (SQL 176)
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_size text := coalesce(nullif(btrim(coalesce(p_size, '')), ''), 'None');
  v_color text := nullif(btrim(coalesce(p_color, '')), '');
  v_scan text := nullif(btrim(coalesce(p_scanned, '')), '');
  v_mrp numeric := CASE WHEN coalesce(p_mrp, 0) > 0 THEN p_mrp END;
  v_src public.product_variants%ROWTYPE;
  v_prod public.products%ROWTYPE;
  v_found boolean := false;
  v_external boolean;
  v_code text;
  v_source text;
  v_product uuid := p_product_id;
  v_id uuid;
  v_other text;
BEGIN
  IF p_variant_id IS NOT NULL THEN
    SELECT * INTO v_src FROM public.product_variants
    WHERE id = p_variant_id AND organization_id = p_organization_id AND deleted_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Size % was deleted at the shop. Take it off the bill and add it again.', v_size
        USING ERRCODE = 'P0001';
    END IF;
    v_found := true;
    v_product := v_src.product_id;
    v_size := v_src.size;
    v_color := nullif(btrim(coalesce(v_src.color, '')), '');
  END IF;

  SELECT * INTO v_prod FROM public.products
  WHERE id = v_product AND organization_id = p_organization_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A product on the bill was deleted at the shop. Take it off the bill and add it again.'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT v_found THEN
    -- The same article may already have this size (added by another phone a moment ago, or under
    -- its other price).
    SELECT pv.* INTO v_src
    FROM public.products p
    JOIN public.product_variants pv ON pv.product_id = p.id AND pv.deleted_at IS NULL
    WHERE p.organization_id = p_organization_id AND p.deleted_at IS NULL
      AND p.product_name = v_prod.product_name
      AND lower(btrim(coalesce(p.brand, ''))) = lower(btrim(coalesce(v_prod.brand, '')))
      AND lower(btrim(coalesce(p.category, ''))) = lower(btrim(coalesce(v_prod.category, '')))
      AND lower(btrim(coalesce(p.style, ''))) = lower(btrim(coalesce(v_prod.style, '')))
      AND upper(btrim(pv.size)) = upper(v_size)
      AND upper(btrim(coalesce(pv.color, ''))) = upper(coalesce(v_color, ''))
      AND (v_scan IS NULL OR btrim(coalesce(pv.barcode, '')) = v_scan)
    ORDER BY public.phone_purchase_same_price(pv.mrp, pv.sale_price, v_mrp, p_sale) DESC,
             (pv.product_id = v_product) DESC, pv.stock_qty DESC, pv.created_at DESC
    LIMIT 1;
    v_found := FOUND;
  ELSIF v_scan IS NOT NULL AND v_scan IS DISTINCT FROM btrim(coalesce(v_src.barcode, '')) THEN
    -- Another company barcode was scanned for a size the shop has: a row of its own.
    v_found := false;
    SELECT pv.* INTO v_src
    FROM public.product_variants pv
    WHERE pv.organization_id = p_organization_id AND pv.deleted_at IS NULL AND pv.barcode = v_scan
      AND pv.product_id = v_product
      AND upper(btrim(pv.size)) = upper(btrim(v_size))
      AND upper(btrim(coalesce(pv.color, ''))) = upper(coalesce(v_color, ''))
    LIMIT 1;
    v_found := FOUND;
  END IF;

  -- A new size / colour ------------------------------------------------------------------------------
  IF NOT v_found THEN
    IF v_scan IS NOT NULL THEN
      SELECT p.product_name || CASE WHEN coalesce(pv.size, '') IN ('', 'None') THEN '' ELSE ' size ' || pv.size END
        INTO v_other
      FROM public.product_variants pv
      JOIN public.products p ON p.id = pv.product_id AND p.deleted_at IS NULL
      WHERE pv.organization_id = p_organization_id AND pv.deleted_at IS NULL AND pv.barcode = v_scan
      LIMIT 1;
      IF FOUND THEN
        RAISE EXCEPTION 'Barcode % is already on %. Scan the right barcode.', v_scan, v_other USING ERRCODE = 'P0001';
      END IF;
      v_code := v_scan;
      v_source := 'external';
    ELSIF p_mode = 'none' THEN
      v_code := '';
      v_source := 'none';
    ELSIF p_mode = 'scan' THEN
      RAISE EXCEPTION 'Scan the barcode of % size %.', v_prod.product_name, v_size USING ERRCODE = 'P0001';
    ELSE
      v_code := nullif(btrim(coalesce(p_name_code, '')), '');
      IF v_code IS NULL THEN
        v_code := public.generate_next_barcode(p_organization_id);
      END IF;
      v_source := 'generated';
    END IF;

  -- A size the shop has ------------------------------------------------------------------------------
  ELSE
    IF p_mode = 'none' OR lower(btrim(coalesce(v_src.barcode_source, ''))) = 'none' THEN
      RETURN v_src.id;
    END IF;

    v_external := lower(btrim(coalesce(v_src.barcode_source, ''))) = 'external'
      OR (lower(btrim(coalesce(v_src.barcode_source, ''))) <> 'generated'
          AND btrim(coalesce(v_src.barcode, '')) ~ '[^0-9]')
      OR (p_keep_company AND public.phone_purchase_is_company_code(btrim(coalesce(v_src.barcode, ''))));

    IF v_external OR p_same_series THEN
      IF nullif(btrim(coalesce(v_src.barcode, '')), '') IS NULL THEN
        IF p_mode = 'auto' THEN
          UPDATE public.product_variants
          SET barcode = public.generate_next_barcode(p_organization_id), barcode_source = 'generated', updated_at = now()
          WHERE id = v_src.id;
        END IF;
        RETURN v_src.id;
      END IF;
      IF public.phone_purchase_same_price(v_src.mrp, v_src.sale_price, v_mrp, p_sale) THEN
        RETURN v_src.id;
      END IF;
      -- The price batch this barcode already has for the size.
      SELECT pv.id INTO v_id
      FROM public.product_variants pv
      WHERE pv.organization_id = p_organization_id AND pv.deleted_at IS NULL
        AND pv.barcode = v_src.barcode
        AND upper(btrim(pv.size)) = upper(btrim(v_src.size))
        AND upper(btrim(coalesce(pv.color, ''))) = upper(btrim(coalesce(v_src.color, '')))
        AND public.phone_purchase_same_price(pv.mrp, pv.sale_price, v_mrp, p_sale)
      ORDER BY (pv.product_id = v_src.product_id) DESC, pv.stock_qty DESC
      LIMIT 1;
      IF v_id IS NOT NULL THEN
        RETURN v_id;
      END IF;
      -- Never bought or sold yet: the price was only a first guess.
      IF NOT v_external AND v_src.stock_qty = 0 AND NOT (v_src.id = ANY (coalesce(p_used, '{}'::uuid[])))
         AND public.phone_purchase_never_billed(v_src.id) THEN
        RETURN v_src.id;
      END IF;
      -- A new price under the same barcode: a second row, as the computer makes it. One row per
      -- product + colour + size + barcode, so it sits on the article's product row of that price.
      v_code := v_src.barcode;
      v_source := 'external';
      SELECT p.id INTO v_product
      FROM public.products p
      WHERE p.organization_id = p_organization_id AND p.deleted_at IS NULL
        AND p.product_name = v_prod.product_name
        AND lower(btrim(coalesce(p.brand, ''))) = lower(btrim(coalesce(v_prod.brand, '')))
        AND lower(btrim(coalesce(p.category, ''))) = lower(btrim(coalesce(v_prod.category, '')))
        AND lower(btrim(coalesce(p.style, ''))) = lower(btrim(coalesce(v_prod.style, '')))
        AND round(coalesce(p.default_sale_price, 0), 2) = round(coalesce(p_sale, 0), 2)
        AND NOT EXISTS (
          SELECT 1 FROM public.product_variants x
          WHERE x.product_id = p.id AND x.deleted_at IS NULL AND x.barcode = v_code
            AND coalesce(x.size, '') = coalesce(v_src.size, '') AND coalesce(x.color, '') = coalesce(v_src.color, '')
        )
      ORDER BY p.created_at, p.id
      LIMIT 1;
      IF v_product IS NULL THEN
        INSERT INTO public.products (
          organization_id, product_type, product_name, brand, category, color, style, hsn_code, gst_per,
          purchase_gst_percent, sale_gst_percent, uom, requires_imei, size_group_id,
          default_pur_price, default_sale_price, status, created_in_purchase
        ) VALUES (
          p_organization_id, v_prod.product_type, v_prod.product_name, v_prod.brand, v_prod.category, v_prod.color,
          v_prod.style, v_prod.hsn_code, v_prod.gst_per, v_prod.purchase_gst_percent, v_prod.sale_gst_percent,
          v_prod.uom, v_prod.requires_imei, v_prod.size_group_id, p_pur, p_sale, 'active', true
        )
        RETURNING id INTO v_product;
      END IF;
    ELSE
      -- The shop's own barcodes, "Same barcode series" off: every purchase has its own barcode.
      -- A size left unused by a bill that was not saved is used first (lowest barcode).
      SELECT pv.id INTO v_id
      FROM public.product_variants pv
      WHERE pv.organization_id = p_organization_id AND pv.product_id = v_src.product_id AND pv.deleted_at IS NULL
        AND upper(btrim(pv.size)) = upper(btrim(v_src.size))
        AND upper(btrim(coalesce(pv.color, ''))) = upper(btrim(coalesce(v_src.color, '')))
        AND lower(btrim(coalesce(pv.barcode_source, ''))) = 'generated'
        AND nullif(btrim(coalesce(pv.barcode, '')), '') IS NOT NULL
        AND pv.stock_qty = 0
        -- Not a size an open bill on a computer made just now.
        AND pv.created_at < now() - interval '12 hours'
        AND NOT (pv.id = ANY (coalesce(p_used, '{}'::uuid[])))
        AND public.phone_purchase_never_billed(pv.id)
      ORDER BY length(pv.barcode), pv.barcode
      LIMIT 1;
      IF v_id IS NOT NULL THEN
        RETURN v_id;
      END IF;
      v_product := v_src.product_id;
      v_code := public.generate_next_barcode(p_organization_id);
      v_source := 'generated';
    END IF;
    v_size := v_src.size;
    v_color := v_src.color;
  END IF;

  INSERT INTO public.product_variants (
    organization_id, product_id, size, color, barcode, barcode_source, pur_price, sale_price, mrp,
    stock_qty, opening_qty, active
  ) VALUES (
    p_organization_id, v_product, v_size, v_color, v_code, v_source, p_pur, p_sale, v_mrp, 0, 0, true
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.phone_purchase_pick_size(uuid, text, boolean, boolean, uuid, uuid, text, text, text, numeric, numeric, numeric, uuid[], text)
  FROM PUBLIC, anon, authenticated;

-- What the phone gets back: the bill and its lines with their barcodes.
CREATE OR REPLACE FUNCTION public.phone_purchase_bill_json(p_bill_id uuid, p_already_saved boolean)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'id', b.id,
    'software_bill_no', b.software_bill_no,
    'supplier_id', b.supplier_id,
    'supplier_name', b.supplier_name,
    'supplier_invoice_no', b.supplier_invoice_no,
    'bill_date', b.bill_date,
    'net_amount', b.net_amount,
    'total_qty', b.total_qty,
    'already_saved', p_already_saved,
    'items', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'product_name', pi.product_name, 'brand', pi.brand, 'color', pi.color, 'size', pi.size,
        'barcode', pi.barcode, 'qty', pi.qty, 'pur_price', pi.pur_price, 'sale_price', pi.sale_price,
        'mrp', pi.mrp, 'line_total', pi.line_total
      ) ORDER BY pi.line_number)
      FROM public.purchase_items pi WHERE pi.bill_id = b.id AND pi.deleted_at IS NULL
    ), '[]'::jsonb)
  )
  FROM public.purchase_bills b WHERE b.id = p_bill_id;
$$;
REVOKE ALL ON FUNCTION public.phone_purchase_bill_json(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- 3. Save --------------------------------------------------------------------------------------------

-- p_bill      as for save_purchase_bill_with_items_atomic, plus supplier_phone, supplier_gst (new
--             supplier), allow_same_invoice.
-- p_products  new products: [{key, product_name, brand, category, style, hsn_code, color, uom,
--             size_group_id, purchase_gst_percent, sale_gst_percent, pur_price, sale_price}]
-- p_items     [{product_key | product_id, variant_id, size, color, barcode (scanned only), qty, uom,
--             pur_price, sale_price, mrp, gst_per, line_total}]
CREATE OR REPLACE FUNCTION public.save_phone_purchase(
  p_organization_id uuid,
  p_bill jsonb,
  p_products jsonb,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_entry_at timestamptz;
  v_bill_id uuid;
  v_purchase jsonb;
  v_business text;
  v_mode text;
  v_same_series boolean;
  v_keep_company boolean;
  v_per_piece boolean;
  v_pieces integer;
  v_total numeric;
  v_supplier uuid;
  v_supplier_name text;
  v_invoice text;
  v_is_dc boolean := coalesce((p_bill ->> 'is_dc_purchase')::boolean, false);
  v_keys jsonb := '{}'::jsonb;     -- product key -> product id
  v_taken jsonb := '{}'::jsonb;    -- product | size | colour | prices -> variant id
  v_used uuid[] := '{}'::uuid[];
  v_codes jsonb := '{}'::jsonb;    -- product -> its group barcode before this bill ('' = none)
  v_lines jsonb := '[]'::jsonb;
  v_row jsonb;
  v_key text;
  v_name text;
  v_known text;
  v_product uuid;
  v_variant uuid;
  v_pur numeric;
  v_sale numeric;
  v_mrp numeric;
  v_qty numeric;
  v_line integer := 0;
  v_piece integer;
  v_who text;
  v_clash text;
  v_saved jsonb;
BEGIN
  IF v_uid IS NULL OR p_organization_id IS NULL THEN
    RAISE EXCEPTION 'Please log in again' USING ERRCODE = '42501';
  END IF;
  PERFORM public._assert_org_access(p_organization_id);
  IF NOT public.can_add_phone_purchase(p_organization_id) THEN
    RAISE EXCEPTION 'You do not have the right to add purchase entry. Ask the shop owner (Settings -> Sale).'
      USING ERRCODE = '42501';
  END IF;
  IF p_bill IS NULL OR p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Add at least one product with a qty' USING ERRCODE = 'P0001';
  END IF;
  v_entry_at := (p_bill ->> 'bill_entry_at')::timestamptz;
  IF v_entry_at IS NULL THEN
    RAISE EXCEPTION 'bill_entry_at is required' USING ERRCODE = 'P0001';
  END IF;

  -- One phone purchase of the shop at a time (the next one waits for this one, a second or less).
  -- Same lock as allocate_supplier_invoice_number.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_organization_id::text, 0));

  -- The same bill sent again after a lost signal: give back the saved one.
  SELECT b.id INTO v_bill_id FROM public.purchase_bills b
  WHERE b.organization_id = p_organization_id AND b.created_by = v_uid
    AND b.bill_entry_at = v_entry_at AND b.deleted_at IS NULL
  LIMIT 1;
  IF v_bill_id IS NOT NULL THEN
    RETURN public.phone_purchase_bill_json(v_bill_id, true);
  END IF;

  SELECT coalesce(s.purchase_settings::jsonb, '{}'::jsonb), s.product_settings::jsonb ->> 'business_type'
    INTO v_purchase, v_business
  FROM public.settings s WHERE s.organization_id = p_organization_id;
  v_mode := CASE
    WHEN v_business = 'wholesale' THEN 'none'
    WHEN v_purchase ->> 'barcode_mode' IN ('scan', 'none') THEN v_purchase ->> 'barcode_mode'
    ELSE 'auto' END;
  v_same_series := coalesce(v_purchase ->> 'same_barcode_series', '') = 'true';
  v_keep_company := coalesce(v_purchase ->> 'size_grid_brand_barcode', '') = 'true';
  v_per_piece := v_mode = 'auto' AND NOT v_same_series AND coalesce(v_purchase ->> 'per_piece_barcode', '') = 'true';

  -- Supplier -----------------------------------------------------------------------------------------
  v_supplier := nullif(p_bill ->> 'supplier_id', '')::uuid;
  v_supplier_name := nullif(btrim(regexp_replace(coalesce(p_bill ->> 'supplier_name', ''), '\s+', ' ', 'g')), '');
  IF v_supplier IS NOT NULL THEN
    SELECT s.supplier_name INTO v_supplier_name FROM public.suppliers s
    WHERE s.id = v_supplier AND s.organization_id = p_organization_id AND s.deleted_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'This supplier was deleted at the shop. Pick the supplier again.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF v_supplier_name IS NULL THEN
    RAISE EXCEPTION 'Pick the supplier' USING ERRCODE = 'P0001';
  ELSE
    SELECT s.id, s.supplier_name INTO v_supplier, v_supplier_name FROM public.suppliers s
    WHERE s.organization_id = p_organization_id AND s.deleted_at IS NULL
      AND lower(btrim(s.supplier_name)) = lower(v_supplier_name)
    ORDER BY s.created_at, s.id LIMIT 1;
    IF NOT FOUND THEN
      INSERT INTO public.suppliers (organization_id, supplier_name, phone, gst_number)
      VALUES (
        p_organization_id,
        btrim(regexp_replace(p_bill ->> 'supplier_name', '\s+', ' ', 'g')),
        nullif(btrim(coalesce(p_bill ->> 'supplier_phone', '')), ''),
        nullif(upper(btrim(coalesce(p_bill ->> 'supplier_gst', ''))), '')
      )
      RETURNING id, supplier_name INTO v_supplier, v_supplier_name;
    END IF;
  END IF;

  v_invoice := nullif(btrim(coalesce(p_bill ->> 'supplier_invoice_no', '')), '');
  IF v_invoice IS NULL THEN
    v_invoice := public.allocate_supplier_invoice_number(p_organization_id, v_supplier);
    p_bill := p_bill || jsonb_build_object('supplier_inv_auto_generated', true);
  ELSIF coalesce(p_bill ->> 'allow_same_invoice', '') <> 'true' THEN
    -- Two users typing the same paper bill.
    SELECT b.software_bill_no INTO v_clash FROM public.purchase_bills b
    WHERE b.organization_id = p_organization_id AND b.supplier_id = v_supplier AND b.deleted_at IS NULL
      AND coalesce(b.is_cancelled, false) = false
      AND upper(btrim(b.supplier_invoice_no)) = upper(v_invoice)
    LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'Bill no % of % is already saved as %.', v_invoice, v_supplier_name, v_clash
        USING ERRCODE = 'P0001', HINT = 'same_supplier_invoice';
    END IF;
  END IF;

  -- New products -------------------------------------------------------------------------------------
  FOR v_row IN SELECT value FROM jsonb_array_elements(coalesce(p_products, '[]'::jsonb)) LOOP
    v_key := v_row ->> 'key';
    v_name := nullif(btrim(regexp_replace(coalesce(v_row ->> 'product_name', ''), '\s+', ' ', 'g')), '');
    IF v_key IS NULL OR v_name IS NULL THEN
      RAISE EXCEPTION 'Type the name of the new product' USING ERRCODE = 'P0001';
    END IF;
    -- The shop's own spelling of the name (spaces, - _ . / and case ignored).
    v_known := NULL;
    SELECT p.product_name INTO v_known FROM public.products p
    WHERE p.organization_id = p_organization_id AND p.deleted_at IS NULL
      AND public.normalize_product_name_key(p.product_name) = public.normalize_product_name_key(v_name)
    ORDER BY p.created_at, p.id LIMIT 1;
    v_name := coalesce(v_known, v_name);
    v_product := NULL;
    SELECT p.id INTO v_product FROM public.products p
    WHERE p.organization_id = p_organization_id AND p.deleted_at IS NULL
      AND coalesce(p.product_type, 'goods') <> 'service'
      AND public.normalize_product_name_key(p.product_name) = public.normalize_product_name_key(v_name)
      AND lower(btrim(coalesce(p.brand, ''))) = lower(btrim(coalesce(v_row ->> 'brand', '')))
      AND lower(btrim(coalesce(p.category, ''))) = lower(btrim(coalesce(v_row ->> 'category', '')))
      AND lower(btrim(coalesce(p.style, ''))) = lower(btrim(coalesce(v_row ->> 'style', '')))
    ORDER BY coalesce((SELECT sum(x.stock_qty) FROM public.product_variants x
                       WHERE x.product_id = p.id AND x.deleted_at IS NULL), 0) DESC, p.created_at, p.id
    LIMIT 1;
    IF v_product IS NULL THEN
      INSERT INTO public.products (
        organization_id, product_type, product_name, brand, category, style, color, hsn_code, gst_per,
        purchase_gst_percent, sale_gst_percent, uom, size_group_id, default_pur_price, default_sale_price,
        status, created_in_purchase
      ) VALUES (
        p_organization_id, 'goods', v_name,
        nullif(btrim(coalesce(v_row ->> 'brand', '')), ''), nullif(btrim(coalesce(v_row ->> 'category', '')), ''),
        nullif(btrim(coalesce(v_row ->> 'style', '')), ''), nullif(btrim(coalesce(v_row ->> 'color', '')), ''),
        nullif(btrim(coalesce(v_row ->> 'hsn_code', '')), ''),
        coalesce((v_row ->> 'purchase_gst_percent')::numeric, 0), coalesce((v_row ->> 'purchase_gst_percent')::numeric, 0),
        coalesce((v_row ->> 'sale_gst_percent')::numeric, (v_row ->> 'purchase_gst_percent')::numeric, 0),
        coalesce(nullif(btrim(coalesce(v_row ->> 'uom', '')), ''), 'NOS'),
        (SELECT sg.id FROM public.size_groups sg
          WHERE sg.id = nullif(v_row ->> 'size_group_id', '')::uuid AND sg.organization_id = p_organization_id),
        coalesce((v_row ->> 'pur_price')::numeric, 0), coalesce((v_row ->> 'sale_price')::numeric, 0),
        'active', true
      )
      RETURNING id INTO v_product;
    END IF;
    v_keys := v_keys || jsonb_build_object(v_key, v_product);
  END LOOP;

  -- Lines --------------------------------------------------------------------------------------------
  FOR v_row IN SELECT t.value FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(value, n) ORDER BY t.n LOOP
    v_line := v_line + 1;
    v_qty := coalesce((v_row ->> 'qty')::numeric, 0);
    v_pur := coalesce((v_row ->> 'pur_price')::numeric, 0);
    v_sale := coalesce((v_row ->> 'sale_price')::numeric, 0);
    v_mrp := coalesce((v_row ->> 'mrp')::numeric, 0);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Line %: qty must be more than 0', v_line USING ERRCODE = 'P0001';
    END IF;
    IF v_pur < 0 OR v_sale < 0 OR v_mrp < 0 THEN
      RAISE EXCEPTION 'Line %: a rate is below 0', v_line USING ERRCODE = 'P0001';
    END IF;
    v_product := coalesce((v_keys ->> (v_row ->> 'product_key'))::uuid, nullif(v_row ->> 'product_id', '')::uuid);
    IF v_product IS NULL AND nullif(v_row ->> 'variant_id', '') IS NULL THEN
      RAISE EXCEPTION 'Line %: product is missing', v_line USING ERRCODE = 'P0001';
    END IF;

    -- "Individual barcode for every piece": a size with qty 3 is 3 lines of 1, each with its own
    -- new barcode. Company barcodes, measured units and more than 200 pieces stay one line.
    v_total := coalesce((v_row ->> 'line_total')::numeric, 0);
    v_pieces := 1;
    IF v_per_piece AND v_qty = trunc(v_qty) AND v_qty BETWEEN 2 AND 200
       AND nullif(btrim(coalesce(v_row ->> 'barcode', '')), '') IS NULL
       AND upper(btrim(coalesce(v_row ->> 'uom', ''))) NOT IN ('MTR', 'KG', 'GM', 'LTR', 'ML', 'CM', 'FT', 'YARD', 'YRD')
       AND NOT EXISTS (
         SELECT 1 FROM public.product_variants pv
         WHERE pv.id = nullif(v_row ->> 'variant_id', '')::uuid
           AND (lower(btrim(coalesce(pv.barcode_source, ''))) <> 'generated'
                OR (v_keep_company AND public.phone_purchase_is_company_code(btrim(coalesce(pv.barcode, '')))))
       ) THEN
      v_pieces := v_qty::integer;
    END IF;

    FOR v_piece IN 1 .. v_pieces LOOP
      -- The same size at the same rates twice on the bill is one stock row.
      v_key := concat_ws('|', coalesce(nullif(v_row ->> 'variant_id', ''), v_product::text),
        upper(btrim(coalesce(v_row ->> 'size', ''))), upper(btrim(coalesce(v_row ->> 'color', ''))),
        btrim(coalesce(v_row ->> 'barcode', '')), round(v_pur, 2), round(v_sale, 2), round(v_mrp, 2),
        CASE WHEN v_pieces > 1 THEN v_line::text || ':' || v_piece::text END);
      v_variant := (v_taken ->> v_key)::uuid;
      IF v_variant IS NULL THEN
        -- Asked once per product, before its first size is made: a name new to the group gets a
        -- number for each size, as on the computer.
        IF v_mode = 'auto' AND v_product IS NOT NULL AND NOT (v_codes ? v_product::text) THEN
          v_codes := v_codes || jsonb_build_object(v_product::text, coalesce((
            SELECT public.org_group_barcode_for_name(p_organization_id, p.product_name)
            FROM public.products p WHERE p.id = v_product AND p.organization_id = p_organization_id), ''));
        END IF;
        v_variant := public.phone_purchase_pick_size(
          p_organization_id, v_mode, v_same_series, v_keep_company, v_product, nullif(v_row ->> 'variant_id', '')::uuid,
          v_row ->> 'size', v_row ->> 'color', v_row ->> 'barcode', v_pur, v_sale, v_mrp, v_used,
          v_codes ->> v_product::text
        );
        v_taken := v_taken || jsonb_build_object(v_key, v_variant);
        v_used := v_used || v_variant;
        -- A size never billed takes this bill's price now, so another price on this bill is a row of
        -- its own. Sizes with a history take the new rates after the bill is saved (below).
        IF v_pur > 0 AND v_sale > 0 THEN
          UPDATE public.product_variants pv
          SET pur_price = v_pur, sale_price = v_sale, mrp = CASE WHEN v_mrp > 0 THEN v_mrp ELSE pv.mrp END, updated_at = now()
          WHERE pv.id = v_variant AND pv.stock_qty = 0
            AND (pv.pur_price, pv.sale_price) IS DISTINCT FROM (v_pur, v_sale)
            AND public.phone_purchase_never_billed(pv.id);
        END IF;
      END IF;

      v_lines := v_lines || (
        SELECT jsonb_build_array(jsonb_build_object(
          'product_id', p.id, 'sku_id', pv.id, 'product_name', p.product_name, 'size', pv.size,
          'qty', v_qty / v_pieces, 'pur_price', v_pur, 'sale_price', v_sale, 'mrp', v_mrp,
          'gst_per', CASE WHEN v_is_dc THEN 0 ELSE coalesce((v_row ->> 'gst_per')::numeric, 0) END,
          'hsn_code', p.hsn_code, 'barcode', btrim(coalesce(pv.barcode, '')),
          'line_total', CASE WHEN v_piece < v_pieces THEN round(v_total / v_pieces, 2)
                             ELSE v_total - round(v_total / v_pieces, 2) * (v_pieces - 1) END,
          'brand', p.brand, 'category', p.category, 'color', coalesce(nullif(btrim(pv.color), ''), p.color),
          'style', p.style, 'is_dc_item', v_is_dc
        ))
        FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
        WHERE pv.id = v_variant
      );
    END LOOP;
  END LOOP;

  -- The bill, its stock and its number ----------------------------------------------------------------
  v_saved := public.save_purchase_bill_with_items_atomic(
    p_organization_id,
    p_bill || jsonb_build_object(
      'supplier_id', v_supplier, 'supplier_name', v_supplier_name, 'supplier_invoice_no', v_invoice
    ),
    v_lines
  );
  v_bill_id := (v_saved ->> 'id')::uuid;

  -- The rates on the items (master + last purchase), as after a purchase on the computer.
  UPDATE public.product_variants pv
  SET pur_price = l.pur_price,
      sale_price = l.sale_price,
      mrp = CASE WHEN l.mrp > 0 THEN l.mrp ELSE pv.mrp END,
      last_purchase_pur_price = l.pur_price,
      last_purchase_sale_price = l.sale_price,
      last_purchase_mrp = CASE WHEN l.mrp > 0 THEN l.mrp ELSE pv.last_purchase_mrp END,
      is_dc_product = CASE WHEN v_is_dc THEN true ELSE pv.is_dc_product END,
      updated_at = now()
  FROM (
    SELECT DISTINCT ON (pi.sku_id) pi.sku_id, pi.pur_price, pi.sale_price, coalesce(pi.mrp, 0) AS mrp
    FROM public.purchase_items pi
    WHERE pi.bill_id = v_bill_id AND pi.deleted_at IS NULL AND pi.sku_id IS NOT NULL
    ORDER BY pi.sku_id, pi.line_number DESC
  ) l
  WHERE pv.id = l.sku_id AND l.pur_price > 0 AND l.sale_price > 0;
  IF v_is_dc THEN
    UPDATE public.product_variants pv SET is_dc_product = true
    WHERE pv.is_dc_product IS DISTINCT FROM true
      AND pv.id IN (SELECT pi.sku_id FROM public.purchase_items pi WHERE pi.bill_id = v_bill_id);
  END IF;
  UPDATE public.products p SET user_cancelled_at = NULL
  WHERE p.user_cancelled_at IS NOT NULL
    AND p.id IN (SELECT pi.product_id FROM public.purchase_items pi WHERE pi.bill_id = v_bill_id);

  -- Who added it, shown in the bill's details on the computer.
  SELECT e.employee_name INTO v_who FROM public.employees e
  WHERE e.organization_id = p_organization_id AND e.user_id = v_uid AND e.deleted_at IS NULL LIMIT 1;
  UPDATE public.purchase_bills b
  SET notes = concat_ws(' | ', nullif(btrim(coalesce(p_bill ->> 'notes', '')), ''), 'Added on phone' || coalesce(' by ' || v_who, ''))
  WHERE b.id = v_bill_id;

  RETURN public.phone_purchase_bill_json(v_bill_id, false);
END;
$$;
COMMENT ON FUNCTION public.save_phone_purchase(uuid, jsonb, jsonb, jsonb) IS
  'Phone purchase entry (SQL 246): new products, sizes, barcodes and the bill in one transaction. Needs can_add_phone_purchase. Saved once per user + bill_entry_at.';
REVOKE ALL ON FUNCTION public.save_phone_purchase(uuid, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_phone_purchase(uuid, jsonb, jsonb, jsonb) TO authenticated;

-- 4. The user's own purchases --------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.phone_purchase_bills(p_organization_id uuid, p_limit integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._assert_org_access(p_organization_id);
  IF NOT public.can_add_phone_purchase(p_organization_id) THEN
    RAISE EXCEPTION 'No right to see purchase entry' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC)
    FROM (
      SELECT b.id, b.software_bill_no, b.supplier_name, b.supplier_invoice_no, b.bill_date, b.net_amount,
             b.total_qty, b.total_items, b.created_at, coalesce(b.is_cancelled, false) AS is_cancelled
      FROM public.purchase_bills b
      WHERE b.organization_id = p_organization_id AND b.created_by = auth.uid() AND b.deleted_at IS NULL
      ORDER BY b.created_at DESC
      LIMIT least(greatest(coalesce(p_limit, 30), 1), 100)
    ) r
  ), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.phone_purchase_bills(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.phone_purchase_bills(uuid, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.phone_purchase_bill(p_organization_id uuid, p_bill_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._assert_org_access(p_organization_id);
  IF NOT public.can_add_phone_purchase(p_organization_id) OR NOT EXISTS (
    SELECT 1 FROM public.purchase_bills b
    WHERE b.id = p_bill_id AND b.organization_id = p_organization_id AND b.created_by = auth.uid() AND b.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Bill not found' USING ERRCODE = '42501';
  END IF;
  RETURN public.phone_purchase_bill_json(p_bill_id, true);
END;
$$;
REVOKE ALL ON FUNCTION public.phone_purchase_bill(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.phone_purchase_bill(uuid, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- Check (read-only): one row, all true.
--   SELECT to_regprocedure('public.save_phone_purchase(uuid,jsonb,jsonb,jsonb)') IS NOT NULL AS save_ready,
--          to_regprocedure('public.can_add_phone_purchase(uuid)') IS NOT NULL AS right_ready,
--          EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
--                  AND table_name = 'employees' AND column_name = 'field_purchase_access') AS tick_ready;
