-- SQL 186: Purchase: a barcode another shop of the group already has loads that product (Dec 2026).
--
-- Patel R Choice: every shop uses the same product codes (barcode 196 = one product, the items
-- under it differ only by sale price). When a shop typed or scanned 196 in Purchase and only
-- another shop of the group had it, the search found nothing, and Add New Product then drew a new
-- number. Now the shop can load the product into its own master with the same barcode and buy it.
--
-- org_group_product_by_barcode(shop, barcode, load):
-- * Only for a shop whose group has Common barcode series ON (SQL 175); every other shop gets NULL,
--   so nothing changes for them.
-- * status 'in_shop': this shop already has the barcode (nothing to load).
-- * status 'found': another shop has it. Returns the product name, that shop's short name, how
--   many items (prices) carry the barcode there, and their sale prices. Read only.
-- * With load = true, the items of that shop that carry the barcode are copied into this shop
--   (name, brand, category, HSN, GST, unit, prices, same barcode; stock 0, no opening qty), and
--   status 'loaded' with the count is returned. The purchase bill then adds them as usual.
--   The source shop is the one with the most items on that barcode (main shop first on a tie).
--
-- Needs SQL 175. Safe to run more than once.

CREATE OR REPLACE FUNCTION public.org_group_product_by_barcode(
  p_organization_id uuid,
  p_barcode text,
  p_load boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group uuid;
  v_code text := btrim(coalesce(p_barcode, ''));
  v_source uuid;
  v_shop text;
  v_name text;
  v_items int;
  v_prices jsonb;
  v_prod record;
  v_var record;
  v_new_product uuid;
  v_size_group uuid;
  v_loaded int := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE user_id = auth.uid() AND organization_id = p_organization_id
  ) THEN
    RAISE EXCEPTION 'Not a member of this shop' USING ERRCODE = '42501';
  END IF;
  IF v_code = '' THEN
    RETURN NULL;
  END IF;
  v_group := public.org_barcode_group(p_organization_id);
  IF v_group IS NULL THEN
    RETURN NULL;
  END IF;

  IF p_load THEN
    -- Two clicks / two tills loading the same code at once: copy once.
    PERFORM pg_advisory_xact_lock(hashtext('org_group_product_by_barcode:' || p_organization_id::text || ':' || v_code));
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id AND p.deleted_at IS NULL
    WHERE pv.organization_id = p_organization_id
      AND pv.deleted_at IS NULL
      AND pv.barcode = v_code
  ) THEN
    RETURN jsonb_build_object('status', 'in_shop', 'barcode', v_code);
  END IF;

  SELECT pv.organization_id INTO v_source
  FROM public.org_group_members m
  JOIN public.org_groups g ON g.id = m.group_id
  JOIN public.product_variants pv ON pv.organization_id = m.organization_id AND pv.deleted_at IS NULL
  JOIN public.products p ON p.id = pv.product_id AND p.deleted_at IS NULL
  WHERE m.group_id = v_group
    AND m.organization_id <> p_organization_id
    AND pv.barcode = v_code
  GROUP BY pv.organization_id, g.main_organization_id
  ORDER BY count(*) DESC, (pv.organization_id = g.main_organization_id) DESC, max(pv.created_at) DESC
  LIMIT 1;

  IF v_source IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(nullif(btrim(o.settings->>'short_name'), ''), o.name) INTO v_shop
  FROM public.organizations o WHERE o.id = v_source;

  SELECT
    (array_agg(btrim(p.product_name) ORDER BY pv.created_at DESC))[1],
    count(*)::int,
    coalesce(
      (SELECT jsonb_agg(s ORDER BY s)
       FROM (SELECT DISTINCT pv2.sale_price AS s
             FROM public.product_variants pv2
             JOIN public.products p2 ON p2.id = pv2.product_id AND p2.deleted_at IS NULL
             WHERE pv2.organization_id = v_source AND pv2.deleted_at IS NULL
               AND pv2.barcode = v_code AND pv2.sale_price IS NOT NULL
             ORDER BY 1
             LIMIT 30) x),
      '[]'::jsonb)
    INTO v_name, v_items, v_prices
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id AND p.deleted_at IS NULL
  WHERE pv.organization_id = v_source AND pv.deleted_at IS NULL AND pv.barcode = v_code;

  IF NOT p_load THEN
    RETURN jsonb_build_object(
      'status', 'found',
      'barcode', v_code,
      'product_name', v_name,
      'shop', v_shop,
      'items', v_items,
      'sale_prices', v_prices
    );
  END IF;

  FOR v_prod IN
    SELECT DISTINCT p.*
    FROM public.products p
    JOIN public.product_variants pv ON pv.product_id = p.id AND pv.deleted_at IS NULL
    WHERE p.organization_id = v_source
      AND p.deleted_at IS NULL
      AND pv.barcode = v_code
  LOOP
    -- Size groups are per shop: use this shop's group of the same name, or none.
    v_size_group := NULL;
    IF v_prod.size_group_id IS NOT NULL THEN
      SELECT mine.id INTO v_size_group
      FROM public.size_groups theirs
      JOIN public.size_groups mine
        ON mine.organization_id = p_organization_id
       AND lower(btrim(mine.group_name)) = lower(btrim(theirs.group_name))
      WHERE theirs.id = v_prod.size_group_id
      LIMIT 1;
    END IF;

    INSERT INTO public.products (
      organization_id, product_name, product_type, brand, category, style, color,
      hsn_code, gst_per, purchase_gst_percent, sale_gst_percent, uom, alt_uom, alt_uom_factor,
      default_pur_price, default_sale_price, purchase_discount_type, purchase_discount_value,
      sale_discount_type, sale_discount_value, pricing_sale_disc_percent, markdown_percent,
      requires_imei, image_url, status, size_group_id, created_in_purchase
    ) VALUES (
      p_organization_id, v_prod.product_name, v_prod.product_type, v_prod.brand, v_prod.category,
      v_prod.style, v_prod.color, v_prod.hsn_code, v_prod.gst_per, v_prod.purchase_gst_percent,
      v_prod.sale_gst_percent, v_prod.uom, v_prod.alt_uom, v_prod.alt_uom_factor,
      v_prod.default_pur_price, v_prod.default_sale_price, v_prod.purchase_discount_type,
      v_prod.purchase_discount_value, v_prod.sale_discount_type, v_prod.sale_discount_value,
      v_prod.pricing_sale_disc_percent, v_prod.markdown_percent, v_prod.requires_imei,
      v_prod.image_url, v_prod.status, v_size_group, true
    )
    RETURNING id INTO v_new_product;

    FOR v_var IN
      SELECT pv.*
      FROM public.product_variants pv
      WHERE pv.product_id = v_prod.id
        AND pv.deleted_at IS NULL
        AND pv.barcode = v_code
      ORDER BY pv.created_at
    LOOP
      INSERT INTO public.product_variants (
        organization_id, product_id, size, color, barcode, barcode_source,
        pur_price, sale_price, mrp, active, stock_qty, opening_qty
      ) VALUES (
        p_organization_id, v_new_product, v_var.size, v_var.color, v_var.barcode,
        coalesce(v_var.barcode_source, 'external'), v_var.pur_price, v_var.sale_price, v_var.mrp,
        true, 0, 0
      );
      v_loaded := v_loaded + 1;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'status', 'loaded',
    'barcode', v_code,
    'product_name', v_name,
    'shop', v_shop,
    'items', v_loaded,
    'sale_prices', v_prices
  );
END;
$$;
COMMENT ON FUNCTION public.org_group_product_by_barcode(uuid, text, boolean) IS
  'Common barcode series (SQL 186): find, and with load = true copy, a product another shop of the group has on this barcode.';
REVOKE ALL ON FUNCTION public.org_group_product_by_barcode(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_group_product_by_barcode(uuid, text, boolean) TO authenticated;

-- Check after running (true = it is in):
--   SELECT to_regprocedure('public.org_group_product_by_barcode(uuid,text,boolean)') IS NOT NULL AS sql_186_in;
