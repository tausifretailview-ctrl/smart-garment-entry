-- SQL 231: Centralised settings: Common product master (stock stays per shop) (Dec 2026).
--
-- JOCKEY (2 shops, one login admin in both) want one product master and common customers and
-- suppliers, but each shop keeps its OWN stock. Common stock (SQL 213) shares items AND one qty, so
-- this adds a second switch, org_groups.share_products, that uses the same item copy and links
-- (product_variants.group_stock_key) without touching stock:
-- * Switching on copies every item a shop is missing (main shop first: name, brand, category, HSN,
--   GST, unit, prices, size, colour, barcode). A copied item starts at stock 0 in that shop. An item
--   a shop already has (same barcode + size + colour, or same name + size + colour) is linked and
--   keeps its own qty.
-- * A new item made in any shop of the group (Add Product, purchase, import) is copied to the other
--   shops at stock 0.
-- * A size group the other shop doesn't have (by name) is copied with the product (both switches).
-- * A change of barcode, sale price, MRP, purchase price or active on an item, and of product name,
--   brand, category, style, HSN, GST, unit, default prices, photo or status, is made in the other
--   shops too. Stock qty is never copied (unless Common stock is also on).
-- * Deleting an item or product is NOT copied. Reset stock / reconcile keep working (only Common
--   stock refuses them).
--
-- * org_groups.share_products: the switch (off by default; nothing changes for other groups).
-- * org_items_group(shop): the group with Common stock OR Common product master on (the copy
--   triggers of SQL 213 now use this). org_stock_group(shop) still means Common stock only.
-- * set_org_group_products(shop, on/off): the switch (admin of the main shop). Big master and the
--   app times out: run in the SQL editor  SELECT public._org_group_stock_sync('<group id>');
--
-- Needs SQL 84 (shop groups) and SQL 213 (common stock). Safe to run more than once.

DO $$
BEGIN
  IF to_regprocedure('public._group_stock_spread(uuid,uuid,boolean)') IS NULL THEN
    RAISE EXCEPTION 'Run SQL 213 (common stock) first.';
  END IF;
END;
$$;

ALTER TABLE public.org_groups ADD COLUMN IF NOT EXISTS share_products boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.org_groups.share_products IS
  'Common product master (SQL 231): every item in every shop of the group (linked by group_stock_key), each shop keeps its own stock qty.';

-- 1. The group whose shops share items (Common stock or Common product master), or NULL.
CREATE OR REPLACE FUNCTION public.org_items_group(p_shop uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT g.id
  FROM public.org_group_members m
  JOIN public.org_groups g ON g.id = m.group_id
  WHERE m.organization_id = p_shop AND (g.share_stock OR g.share_products);
$$;
REVOKE ALL ON FUNCTION public.org_items_group(uuid) FROM PUBLIC, anon, authenticated;

-- 2. Copy / link one item: stock only with Common stock.
CREATE OR REPLACE FUNCTION public._group_stock_spread(p_variant_id uuid, p_group_id uuid, p_overwrite boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.product_variants;
  vp public.products;
  v_shop uuid;
  v_target uuid;
  v_target_key uuid;
  v_product uuid;
  v_size_group uuid;
  v_copied int := 0;
  v_linked int := 0;
  -- Common stock: one qty in every shop. Common product master only: each shop keeps its own qty
  -- (a copied item starts at 0, a linked item keeps the qty it had).
  v_one_stock boolean := coalesce((SELECT share_stock FROM public.org_groups WHERE id = p_group_id), false);
BEGIN
  SELECT * INTO v FROM public.product_variants WHERE id = p_variant_id;
  IF v.id IS NULL OR v.deleted_at IS NOT NULL OR v.group_stock_key IS NULL THEN
    RETURN jsonb_build_object('copied', 0, 'linked', 0);
  END IF;
  SELECT * INTO vp FROM public.products WHERE id = v.product_id;
  IF vp.id IS NULL OR vp.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('copied', 0, 'linked', 0);
  END IF;

  FOR v_shop IN
    SELECT m.organization_id FROM public.org_group_members m
    WHERE m.group_id = p_group_id AND m.organization_id <> v.organization_id
    ORDER BY m.organization_id
  LOOP
    BEGIN
      -- Already linked in that shop.
      SELECT id INTO v_target FROM public.product_variants
      WHERE organization_id = v_shop AND group_stock_key = v.group_stock_key AND deleted_at IS NULL
      LIMIT 1;
      IF v_target IS NOT NULL THEN
        IF p_overwrite AND v_one_stock THEN
          UPDATE public.product_variants SET stock_qty = v.stock_qty
          WHERE id = v_target AND stock_qty IS DISTINCT FROM v.stock_qty;
        END IF;
        CONTINUE;
      END IF;

      -- The same item already there: same barcode + size + colour, else same name + size + colour.
      v_target := NULL;
      v_target_key := NULL;
      IF nullif(btrim(coalesce(v.barcode, '')), '') IS NOT NULL THEN
        SELECT pv.id, pv.group_stock_key INTO v_target, v_target_key
        FROM public.product_variants pv
        JOIN public.products p ON p.id = pv.product_id AND p.deleted_at IS NULL
        WHERE pv.organization_id = v_shop AND pv.deleted_at IS NULL
          AND pv.barcode = v.barcode
          AND lower(btrim(pv.size)) = lower(btrim(v.size))
          AND lower(btrim(coalesce(pv.color, ''))) = lower(btrim(coalesce(v.color, '')))
        ORDER BY (pv.group_stock_key IS NULL) DESC, pv.created_at
        LIMIT 1;
      END IF;
      IF v_target IS NULL THEN
        SELECT pv.id, pv.group_stock_key INTO v_target, v_target_key
        FROM public.products p
        JOIN public.product_variants pv ON pv.product_id = p.id AND pv.deleted_at IS NULL
        WHERE p.organization_id = v_shop AND p.deleted_at IS NULL
          AND lower(btrim(p.product_name)) = lower(btrim(vp.product_name))
          AND lower(btrim(pv.size)) = lower(btrim(v.size))
          AND lower(btrim(coalesce(pv.color, ''))) = lower(btrim(coalesce(v.color, '')))
        ORDER BY (pv.group_stock_key IS NULL) DESC, pv.created_at
        LIMIT 1;
      END IF;
      IF v_target IS NOT NULL THEN
        IF v_target_key IS NOT NULL THEN
          -- Linked to another item already: leave it.
          RAISE WARNING 'Common items: % % % not linked in shop % (that item is linked to another one)',
            vp.product_name, v.size, coalesce(v.color, ''), v_shop;
          CONTINUE;
        END IF;
        UPDATE public.product_variants
        SET group_stock_key = v.group_stock_key,
            stock_qty = CASE WHEN v_one_stock THEN v.stock_qty ELSE stock_qty END,
            -- A blank barcode there takes this item's barcode, so a scan finds it in every shop.
            barcode = coalesce(nullif(btrim(coalesce(barcode, '')), ''), v.barcode)
        WHERE id = v_target;
        v_linked := v_linked + 1;
        CONTINUE;
      END IF;

      -- Copy: the product (by name) and then the item.
      SELECT id INTO v_product FROM public.products
      WHERE organization_id = v_shop AND deleted_at IS NULL
        AND lower(btrim(product_name)) = lower(btrim(vp.product_name))
      LIMIT 1;
      IF v_product IS NULL THEN
        v_size_group := NULL;
        IF vp.size_group_id IS NOT NULL THEN
          SELECT mine.id INTO v_size_group
          FROM public.size_groups theirs
          JOIN public.size_groups mine
            ON mine.organization_id = v_shop
           AND lower(btrim(mine.group_name)) = lower(btrim(theirs.group_name))
          WHERE theirs.id = vp.size_group_id
          LIMIT 1;
          -- A new shop has no size groups yet: copy this one (same name and sizes).
          IF v_size_group IS NULL THEN
            INSERT INTO public.size_groups (organization_id, group_name, sizes)
            SELECT v_shop, theirs.group_name, theirs.sizes
            FROM public.size_groups theirs WHERE theirs.id = vp.size_group_id
            RETURNING id INTO v_size_group;
          END IF;
        END IF;
        INSERT INTO public.products (
          organization_id, product_name, product_type, brand, category, style, color,
          hsn_code, gst_per, purchase_gst_percent, sale_gst_percent, uom, alt_uom, alt_uom_factor,
          default_pur_price, default_sale_price, purchase_discount_type, purchase_discount_value,
          sale_discount_type, sale_discount_value, pricing_sale_disc_percent, markdown_percent,
          requires_imei, image_url, status, size_group_id, created_in_purchase
        ) VALUES (
          v_shop, vp.product_name, vp.product_type, vp.brand, vp.category,
          vp.style, vp.color, vp.hsn_code, vp.gst_per, vp.purchase_gst_percent,
          vp.sale_gst_percent, vp.uom, vp.alt_uom, vp.alt_uom_factor,
          vp.default_pur_price, vp.default_sale_price, vp.purchase_discount_type,
          vp.purchase_discount_value, vp.sale_discount_type, vp.sale_discount_value,
          vp.pricing_sale_disc_percent, vp.markdown_percent, vp.requires_imei,
          vp.image_url, vp.status, v_size_group, vp.created_in_purchase
        )
        RETURNING id INTO v_product;
      END IF;
      INSERT INTO public.product_variants (
        organization_id, product_id, size, color, barcode, barcode_source,
        pur_price, sale_price, mrp, active, stock_qty, opening_qty, group_stock_key
      ) VALUES (
        v_shop, v_product, v.size, v.color, v.barcode, coalesce(v.barcode_source, 'external'),
        v.pur_price, v.sale_price, v.mrp, coalesce(v.active, true),
        CASE WHEN v_one_stock THEN v.stock_qty ELSE 0 END, 0, v.group_stock_key
      );
      v_copied := v_copied + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Common items: could not copy % % % to shop %: %',
        vp.product_name, v.size, coalesce(v.color, ''), v_shop, SQLERRM;
    END;
  END LOOP;
  RETURN jsonb_build_object('copied', v_copied, 'linked', v_linked);
END;
$$;
REVOKE ALL ON FUNCTION public._group_stock_spread(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;

-- 3. Copy / link every item of the group (either switch).
CREATE OR REPLACE FUNCTION public._org_group_stock_sync(p_group_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_main uuid;
  v_shop record;
  v_var record;
  v_res jsonb;
  v_copied int := 0;
  v_linked int := 0;
  v_was text := current_setting('app.group_stock_sync', true);
BEGIN
  SELECT main_organization_id INTO v_main FROM public.org_groups WHERE id = p_group_id AND (share_stock OR share_products);
  IF v_main IS NULL THEN
    RAISE EXCEPTION 'Common stock / Common product master is not on for this group' USING ERRCODE = '22023';
  END IF;
  -- One sync per group at a time.
  PERFORM pg_advisory_xact_lock(hashtext('org_group_stock_sync:' || p_group_id::text));
  PERFORM set_config('app.group_stock_sync', 'on', true);

  FOR v_shop IN
    SELECT m.organization_id AS id, (m.organization_id = v_main) AS is_main
    FROM public.org_group_members m
    WHERE m.group_id = p_group_id
    ORDER BY (m.organization_id = v_main) DESC, m.joined_at, m.organization_id
  LOOP
    -- Items of this shop not linked yet get their own key.
    UPDATE public.product_variants pv SET group_stock_key = pv.id
    FROM public.products p
    WHERE p.id = pv.product_id AND p.deleted_at IS NULL
      AND pv.organization_id = v_shop.id AND pv.deleted_at IS NULL AND pv.group_stock_key IS NULL;

    FOR v_var IN
      SELECT pv.id
      FROM public.product_variants pv
      JOIN public.products p ON p.id = pv.product_id AND p.deleted_at IS NULL
      WHERE pv.organization_id = v_shop.id AND pv.deleted_at IS NULL AND pv.group_stock_key IS NOT NULL
        -- Skip items every other shop already has.
        AND (v_shop.is_main OR (
          SELECT count(DISTINCT o.organization_id) FROM public.product_variants o
          WHERE o.group_stock_key = pv.group_stock_key AND o.deleted_at IS NULL AND o.id <> pv.id
            AND o.organization_id IN (SELECT organization_id FROM public.org_group_members WHERE group_id = p_group_id)
        ) < (SELECT count(*) - 1 FROM public.org_group_members WHERE group_id = p_group_id))
      ORDER BY pv.created_at, pv.id
    LOOP
      v_res := public._group_stock_spread(v_var.id, p_group_id, v_shop.is_main);
      v_copied := v_copied + coalesce((v_res->>'copied')::int, 0);
      v_linked := v_linked + coalesce((v_res->>'linked')::int, 0);
    END LOOP;
  END LOOP;

  PERFORM set_config('app.group_stock_sync', coalesce(v_was, ''), true);
  RETURN jsonb_build_object('copied', v_copied, 'linked', v_linked);
END;
$$;
REVOKE ALL ON FUNCTION public._org_group_stock_sync(uuid) FROM PUBLIC, anon, authenticated;

-- 4. Triggers (as in SQL 213, for either switch; stock qty only with Common stock).
CREATE OR REPLACE FUNCTION public.trg_group_stock_variant_key()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.group_stock_key IS NULL AND NOT public._group_stock_busy()
     AND public.org_items_group(NEW.organization_id) IS NOT NULL THEN
    NEW.group_stock_key := NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_group_stock_variant_key ON public.product_variants;
CREATE TRIGGER trg_group_stock_variant_key
BEFORE INSERT ON public.product_variants
FOR EACH ROW EXECUTE FUNCTION public.trg_group_stock_variant_key();

CREATE OR REPLACE FUNCTION public.trg_group_stock_variant_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group uuid;
BEGIN
  IF NEW.deleted_at IS NOT NULL OR NEW.group_stock_key IS NULL OR public._group_stock_busy() THEN
    RETURN NULL;
  END IF;
  v_group := public.org_items_group(NEW.organization_id);
  IF v_group IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM set_config('app.group_stock_sync', 'on', true);
  PERFORM public._group_stock_spread(NEW.id, v_group, true);
  PERFORM set_config('app.group_stock_sync', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_group_stock_variant_insert ON public.product_variants;
CREATE TRIGGER trg_group_stock_variant_insert
AFTER INSERT ON public.product_variants
FOR EACH ROW EXECUTE FUNCTION public.trg_group_stock_variant_insert();

-- Stock or price change on a linked item: the same in every shop of the group.
CREATE OR REPLACE FUNCTION public.trg_group_stock_variant_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group uuid;
  v_stock boolean;
BEGIN
  IF NEW.group_stock_key IS NULL OR NEW.deleted_at IS NOT NULL OR public._group_stock_busy() THEN
    RETURN NULL;
  END IF;
  IF NEW.stock_qty IS NOT DISTINCT FROM OLD.stock_qty
     AND NEW.sale_price IS NOT DISTINCT FROM OLD.sale_price
     AND NEW.mrp IS NOT DISTINCT FROM OLD.mrp
     AND NEW.pur_price IS NOT DISTINCT FROM OLD.pur_price
     AND NEW.barcode IS NOT DISTINCT FROM OLD.barcode
     AND NEW.active IS NOT DISTINCT FROM OLD.active THEN
    RETURN NULL;
  END IF;
  v_group := public.org_items_group(NEW.organization_id);
  IF v_group IS NULL THEN
    RETURN NULL;
  END IF;
  -- Common product master only (no Common stock): the qty stays this shop's own.
  v_stock := coalesce((SELECT share_stock FROM public.org_groups WHERE id = v_group), false)
             AND NEW.stock_qty IS DISTINCT FROM OLD.stock_qty;
  IF NOT v_stock
     AND NEW.sale_price IS NOT DISTINCT FROM OLD.sale_price
     AND NEW.mrp IS NOT DISTINCT FROM OLD.mrp
     AND NEW.pur_price IS NOT DISTINCT FROM OLD.pur_price
     AND NEW.barcode IS NOT DISTINCT FROM OLD.barcode
     AND NEW.active IS NOT DISTINCT FROM OLD.active THEN
    RETURN NULL;
  END IF;

  PERFORM set_config('app.group_stock_sync', 'on', true);
  -- Lock the other shops' rows in one order, so two shops selling the same item wait, not deadlock.
  PERFORM 1 FROM public.product_variants t
  WHERE t.group_stock_key = NEW.group_stock_key AND t.id <> NEW.id AND t.deleted_at IS NULL
    AND t.organization_id IN (SELECT organization_id FROM public.org_group_members WHERE group_id = v_group)
  ORDER BY t.id
  FOR UPDATE;

  UPDATE public.product_variants t SET
    stock_qty  = CASE WHEN v_stock THEN NEW.stock_qty ELSE t.stock_qty END,
    sale_price = CASE WHEN NEW.sale_price IS DISTINCT FROM OLD.sale_price THEN NEW.sale_price ELSE t.sale_price END,
    mrp        = CASE WHEN NEW.mrp IS DISTINCT FROM OLD.mrp THEN NEW.mrp ELSE t.mrp END,
    pur_price  = CASE WHEN NEW.pur_price IS DISTINCT FROM OLD.pur_price THEN NEW.pur_price ELSE t.pur_price END,
    barcode    = CASE WHEN NEW.barcode IS DISTINCT FROM OLD.barcode THEN NEW.barcode ELSE t.barcode END,
    active     = CASE WHEN NEW.active IS DISTINCT FROM OLD.active THEN NEW.active ELSE t.active END
  WHERE t.group_stock_key = NEW.group_stock_key AND t.id <> NEW.id AND t.deleted_at IS NULL
    AND t.organization_id IN (SELECT organization_id FROM public.org_group_members WHERE group_id = v_group);

  PERFORM set_config('app.group_stock_sync', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_group_stock_variant_update ON public.product_variants;
CREATE TRIGGER trg_group_stock_variant_update
AFTER UPDATE OF stock_qty, sale_price, mrp, pur_price, barcode, active ON public.product_variants
FOR EACH ROW EXECUTE FUNCTION public.trg_group_stock_variant_update();

-- Product details changed: the same on the linked products of the other shops.
CREATE OR REPLACE FUNCTION public.trg_group_stock_product_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group uuid;
  v_target uuid;
BEGIN
  IF NEW.deleted_at IS NOT NULL OR public._group_stock_busy() THEN
    RETURN NULL;
  END IF;
  IF ROW(NEW.product_name, NEW.brand, NEW.category, NEW.style, NEW.hsn_code, NEW.gst_per,
         NEW.purchase_gst_percent, NEW.sale_gst_percent, NEW.uom, NEW.default_pur_price,
         NEW.default_sale_price, NEW.image_url, NEW.status)
     IS NOT DISTINCT FROM
     ROW(OLD.product_name, OLD.brand, OLD.category, OLD.style, OLD.hsn_code, OLD.gst_per,
         OLD.purchase_gst_percent, OLD.sale_gst_percent, OLD.uom, OLD.default_pur_price,
         OLD.default_sale_price, OLD.image_url, OLD.status) THEN
    RETURN NULL;
  END IF;
  v_group := public.org_items_group(NEW.organization_id);
  IF v_group IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM set_config('app.group_stock_sync', 'on', true);
  FOR v_target IN
    SELECT DISTINCT o.product_id
    FROM public.product_variants mine
    JOIN public.product_variants o
      ON o.group_stock_key = mine.group_stock_key AND o.organization_id <> mine.organization_id
     AND o.deleted_at IS NULL
    WHERE mine.product_id = NEW.id AND mine.group_stock_key IS NOT NULL
      AND o.organization_id IN (SELECT organization_id FROM public.org_group_members WHERE group_id = v_group)
  LOOP
    BEGIN
      UPDATE public.products t SET
        product_name = CASE WHEN NEW.product_name IS DISTINCT FROM OLD.product_name THEN NEW.product_name ELSE t.product_name END,
        brand = CASE WHEN NEW.brand IS DISTINCT FROM OLD.brand THEN NEW.brand ELSE t.brand END,
        category = CASE WHEN NEW.category IS DISTINCT FROM OLD.category THEN NEW.category ELSE t.category END,
        style = CASE WHEN NEW.style IS DISTINCT FROM OLD.style THEN NEW.style ELSE t.style END,
        hsn_code = CASE WHEN NEW.hsn_code IS DISTINCT FROM OLD.hsn_code THEN NEW.hsn_code ELSE t.hsn_code END,
        gst_per = CASE WHEN NEW.gst_per IS DISTINCT FROM OLD.gst_per THEN NEW.gst_per ELSE t.gst_per END,
        purchase_gst_percent = CASE WHEN NEW.purchase_gst_percent IS DISTINCT FROM OLD.purchase_gst_percent THEN NEW.purchase_gst_percent ELSE t.purchase_gst_percent END,
        sale_gst_percent = CASE WHEN NEW.sale_gst_percent IS DISTINCT FROM OLD.sale_gst_percent THEN NEW.sale_gst_percent ELSE t.sale_gst_percent END,
        uom = CASE WHEN NEW.uom IS DISTINCT FROM OLD.uom THEN NEW.uom ELSE t.uom END,
        default_pur_price = CASE WHEN NEW.default_pur_price IS DISTINCT FROM OLD.default_pur_price THEN NEW.default_pur_price ELSE t.default_pur_price END,
        default_sale_price = CASE WHEN NEW.default_sale_price IS DISTINCT FROM OLD.default_sale_price THEN NEW.default_sale_price ELSE t.default_sale_price END,
        image_url = CASE WHEN NEW.image_url IS DISTINCT FROM OLD.image_url THEN NEW.image_url ELSE t.image_url END,
        status = CASE WHEN NEW.status IS DISTINCT FROM OLD.status THEN NEW.status ELSE t.status END
      WHERE t.id = v_target AND t.deleted_at IS NULL;
    EXCEPTION WHEN OTHERS THEN
      -- e.g. the new name is taken by another product in that shop: leave that shop as it is.
      RAISE WARNING 'Common items: product % not updated in another shop: %', NEW.product_name, SQLERRM;
    END;
  END LOOP;
  PERFORM set_config('app.group_stock_sync', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_group_stock_product_update ON public.products;
CREATE TRIGGER trg_group_stock_product_update
AFTER UPDATE ON public.products
FOR EACH ROW EXECUTE FUNCTION public.trg_group_stock_product_update();

-- 5. Read and switch --------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_org_group_stock(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group public.org_groups;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE user_id = auth.uid() AND organization_id = p_organization_id
  ) THEN
    RAISE EXCEPTION 'Not a member of this shop' USING ERRCODE = '42501';
  END IF;
  SELECT g.* INTO v_group
  FROM public.org_group_members m JOIN public.org_groups g ON g.id = m.group_id
  WHERE m.organization_id = p_organization_id;
  IF v_group.id IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'share_stock', v_group.share_stock,
    'share_products', v_group.share_products,
    'group_id', v_group.id,
    'main_organization_id', v_group.main_organization_id,
    'main_name', (SELECT o.name FROM public.organizations o WHERE o.id = v_group.main_organization_id),
    'can_switch', public.is_org_admin(auth.uid(), v_group.main_organization_id),
    -- Items per shop, and how many of them are linked to common stock.
    'shops', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', s.id, 'name', s.name, 'items', s.items, 'linked', s.linked
             ) ORDER BY (s.id = v_group.main_organization_id) DESC, s.name)
      FROM (
        SELECT o.id, coalesce(nullif(btrim(o.settings->>'short_name'), ''), o.name) AS name,
               count(pv.id) AS items,
               count(pv.id) FILTER (WHERE pv.group_stock_key IS NOT NULL) AS linked
        FROM public.org_group_members m
        JOIN public.organizations o ON o.id = m.organization_id
        LEFT JOIN public.product_variants pv
          ON pv.organization_id = m.organization_id AND pv.deleted_at IS NULL
         AND EXISTS (SELECT 1 FROM public.products p WHERE p.id = pv.product_id AND p.deleted_at IS NULL)
        WHERE m.group_id = v_group.id
        GROUP BY o.id, o.name, o.settings
      ) s
    ), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_org_group_stock(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_org_group_stock(uuid) TO authenticated;

-- Switch Common product master on or off for the group of p_organization_id. Admin of the main
-- shop. On (or on again): copies and links the items every shop is missing, stock untouched.
CREATE OR REPLACE FUNCTION public.set_org_group_products(p_organization_id uuid, p_share boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group public.org_groups;
  v_sync jsonb := jsonb_build_object('copied', 0, 'linked', 0);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  SELECT g.* INTO v_group
  FROM public.org_group_members m JOIN public.org_groups g ON g.id = m.group_id
  WHERE m.organization_id = p_organization_id
  FOR UPDATE OF g;
  IF v_group.id IS NULL THEN
    RAISE EXCEPTION 'This shop is not in a shop group' USING ERRCODE = '22023';
  END IF;
  IF NOT public.is_org_admin(auth.uid(), v_group.main_organization_id) THEN
    RAISE EXCEPTION 'Only an admin of the main shop can change Common product master' USING ERRCODE = '42501';
  END IF;

  UPDATE public.org_groups SET share_products = coalesce(p_share, false), updated_at = now()
  WHERE id = v_group.id;
  IF coalesce(p_share, false) THEN
    v_sync := public._org_group_stock_sync(v_group.id);
  END IF;
  RETURN public.get_org_group_stock(p_organization_id) || jsonb_build_object('sync', v_sync);
END;
$$;
REVOKE ALL ON FUNCTION public.set_org_group_products(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_org_group_products(uuid, boolean) TO authenticated;

-- Checks (read-only) after running:
--   SELECT to_regprocedure('public.set_org_group_products(uuid,boolean)') IS NOT NULL AS sql_231_in;
--   SELECT g.name, g.share_products, g.share_stock FROM public.org_groups g ORDER BY g.name;
