-- SQL 190: Website → Order Book. A website order holds (reserves) its stock until the shop
-- makes the bill or cancels the order.
--
-- What it does
--   * website_enquiries.kind gets a 4th value 'order' (the website checkout's "STORE ORDER · …"
--     rows; older ones are moved over below so they show in the Order Book tab).
--   * order_lines  [{variant_id, product_id, qty, reserved}]  saved with every new order.
--     A line holds stock while the order status is 'new' (Booked) or 'contacted' (Payment checked).
--     'converted' (Billed) and 'closed' (Cancelled) let it go. Billing takes the stock out for real.
--   * sale_id / billed_at  the bill made from the order (POS "Make bill").
--   * submit_public_storefront_order(...)  the website checkout: checks every size still has
--     enough free stock (stock minus other open website orders), then saves the order through
--     the existing submit_public_storefront_enquiry (same checks, rate limit and WhatsApp
--     confirmation as before) and stores the lines.
--   * get_public_storefront: sizes show stock minus open website orders, so the website cannot
--     sell the same piece twice.
--   * mark_website_order_billed(order, sale)  any login of the shop (cashier too) marks the
--     order Billed after saving its bill in POS.
--
-- Safe to run more than once.
-- UNDO: DROP FUNCTION public.submit_public_storefront_order(text, text, text, text, uuid, jsonb);
--       DROP FUNCTION public.mark_website_order_billed(uuid, uuid);
--       then run 20261125120000_storefront_slug_hyphen_alias.sql again (old get_public_storefront)
--       and DROP FUNCTION public.website_order_reserved_qty(uuid, uuid);

ALTER TABLE public.website_enquiries
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'enquiry',
  ADD COLUMN IF NOT EXISTS hold_until timestamptz,
  ADD COLUMN IF NOT EXISTS order_lines jsonb,
  ADD COLUMN IF NOT EXISTS sale_id uuid,
  ADD COLUMN IF NOT EXISTS billed_at timestamptz;

ALTER TABLE public.website_enquiries DROP CONSTRAINT IF EXISTS website_enquiries_kind_chk;
ALTER TABLE public.website_enquiries
  ADD CONSTRAINT website_enquiries_kind_chk CHECK (kind IN ('enquiry', 'reserve', 'restock', 'order'));

COMMENT ON COLUMN public.website_enquiries.order_lines IS
  'Website order lines [{variant_id, product_id, qty, reserved}]. Reserved lines hold stock while status is new/contacted.';
COMMENT ON COLUMN public.website_enquiries.sale_id IS 'Bill made from this website order (POS Make bill).';

-- Orders placed before this file: show them in Order Book (they hold no stock: no order_lines).
UPDATE public.website_enquiries
SET kind = 'order'
WHERE kind = 'enquiry'
  AND message LIKE 'STORE ORDER · %';

CREATE INDEX IF NOT EXISTS website_enquiries_open_orders_idx
  ON public.website_enquiries (organization_id)
  WHERE kind = 'order' AND status IN ('new', 'contacted');

-- ---------- pieces of one size held by open website orders ----------
CREATE OR REPLACE FUNCTION public.website_order_reserved_qty(p_org uuid, p_variant uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(SUM(GREATEST(COALESCE((l ->> 'qty')::int, 0), 0)), 0)::int
  FROM public.website_enquiries e
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(e.order_lines) = 'array' THEN e.order_lines ELSE '[]'::jsonb END
  ) l
  WHERE e.organization_id = p_org
    AND e.kind = 'order'
    AND e.status IN ('new', 'contacted')
    AND l ->> 'variant_id' = p_variant::text
    AND COALESCE((l ->> 'reserved')::boolean, true);
$$;

REVOKE ALL ON FUNCTION public.website_order_reserved_qty(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.website_order_reserved_qty(uuid, uuid) TO service_role;

-- ---------- website checkout ----------
CREATE OR REPLACE FUNCTION public.submit_public_storefront_order(
  p_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_message text,
  p_product_id uuid,
  p_lines jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_phone text := regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g');
  v_message text := trim(coalesce(p_message, ''));
  v_org uuid;
  v_line jsonb;
  v_variant uuid;
  v_product uuid;
  v_qty int;
  v_mto boolean;
  v_lines jsonb := '[]'::jsonb;
  v_short record;
  v_result jsonb;
  v_id uuid;
BEGIN
  IF v_message NOT LIKE 'STORE ORDER · %' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'This is not an order');
  END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_lines) = 0 OR jsonb_array_length(p_lines) > 60 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Your bag is empty');
  END IF;

  SELECT r.id INTO v_org FROM public.resolve_organization_by_public_slug(v_slug) r;
  IF v_org IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Store not found');
  END IF;

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
    v_qty := CASE WHEN (v_line ->> 'qty') ~ '^\d{1,4}$' THEN (v_line ->> 'qty')::int ELSE 0 END;
    IF v_qty <= 0 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Please check the quantities in your bag');
    END IF;
    v_mto := COALESCE((v_line ->> 'mto')::boolean, false);
    v_variant := NULL;
    v_product := NULL;
    IF (v_line ->> 'variant_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      SELECT pv.id, pv.product_id INTO v_variant, v_product
      FROM public.product_variants pv
      WHERE pv.id = (v_line ->> 'variant_id')::uuid
        AND pv.organization_id = v_org
        AND pv.deleted_at IS NULL;
    ELSIF (v_line ->> 'product_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      -- No size picked: a product with a single size still holds that size.
      SELECT min(pv.id::text)::uuid, min(pv.product_id::text)::uuid INTO v_variant, v_product
      FROM public.product_variants pv
      WHERE pv.product_id = (v_line ->> 'product_id')::uuid
        AND pv.organization_id = v_org
        AND pv.deleted_at IS NULL
      HAVING count(*) = 1;
    END IF;
    IF v_variant IS NOT NULL THEN
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'variant_id', v_variant, 'product_id', v_product, 'qty', v_qty, 'reserved', NOT v_mto
      ));
    END IF;
  END LOOP;

  -- One checkout per shop at a time, so two shoppers cannot both take the last piece.
  PERFORM pg_advisory_xact_lock(hashtext('website_order_stock:' || v_org::text));

  SELECT pv.size, p.product_name, GREATEST(COALESCE(pv.stock_qty, 0) - public.website_order_reserved_qty(v_org, pv.id), 0) AS free_qty
    INTO v_short
  FROM (
    SELECT (l ->> 'variant_id')::uuid AS variant_id, SUM((l ->> 'qty')::int) AS qty
    FROM jsonb_array_elements(v_lines) l
    WHERE (l ->> 'reserved')::boolean
    GROUP BY 1
  ) want
  JOIN public.product_variants pv ON pv.id = want.variant_id
  JOIN public.products p ON p.id = pv.product_id
  WHERE GREATEST(COALESCE(pv.stock_qty, 0) - public.website_order_reserved_qty(v_org, pv.id), 0) < want.qty
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', CASE WHEN v_short.free_qty <= 0
        THEN coalesce(v_short.product_name, 'A piece') || coalesce(' size ' || v_short.size, '') || ' was just sold out. Please remove it from your bag.'
        ELSE 'Only ' || v_short.free_qty || ' left of ' || coalesce(v_short.product_name, 'a piece') || coalesce(' size ' || v_short.size, '') || '. Please lower the quantity.'
      END
    );
  END IF;

  v_result := public.submit_public_storefront_enquiry(p_slug, p_customer_name, p_customer_phone, p_message, p_product_id);
  IF COALESCE((v_result ->> 'ok')::boolean, false) IS NOT TRUE THEN
    RETURN v_result;
  END IF;

  SELECT e.id INTO v_id
  FROM public.website_enquiries e
  WHERE e.organization_id = v_org
    AND e.customer_phone = v_phone
    AND e.message = v_message
    AND e.created_at >= now() - interval '1 minute'
  ORDER BY e.created_at DESC
  LIMIT 1;

  IF v_id IS NOT NULL THEN
    UPDATE public.website_enquiries
    SET kind = 'order', order_lines = v_lines
    WHERE id = v_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_storefront_order(text, text, text, text, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_public_storefront_order(text, text, text, text, uuid, jsonb)
  TO anon, authenticated, service_role;

-- ---------- bill saved from a website order ----------
CREATE OR REPLACE FUNCTION public.mark_website_order_billed(p_order_id uuid, p_sale_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
BEGIN
  SELECT e.organization_id INTO v_org
  FROM public.website_enquiries e
  WHERE e.id = p_order_id;
  IF v_org IS NULL OR v_org NOT IN (SELECT public.get_user_organization_ids(auth.uid())) THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sales s WHERE s.id = p_sale_id AND s.organization_id = v_org) THEN
    RETURN false;
  END IF;
  UPDATE public.website_enquiries
  SET status = 'converted', sale_id = p_sale_id, billed_at = now()
  WHERE id = p_order_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_website_order_billed(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_website_order_billed(uuid, uuid) TO authenticated, service_role;

-- ---------- website stock = stock minus open website orders ----------
CREATE OR REPLACE FUNCTION public.get_public_storefront(p_slug text)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid;
  v_org_name text;
  v_org_slug text;
  v_settings public.website_settings%ROWTYPE;
  v_products json;
BEGIN
  IF p_slug IS NULL OR length(btrim(p_slug)) = 0 THEN
    RETURN json_build_object('published', false);
  END IF;

  SELECT r.id, r.name, r.slug
    INTO v_org_id, v_org_name, v_org_slug
  FROM public.resolve_organization_by_public_slug(p_slug) r;

  IF v_org_id IS NULL THEN
    RETURN json_build_object('published', false);
  END IF;

  SELECT * INTO v_settings
  FROM public.website_settings ws
  WHERE ws.organization_id = v_org_id;

  IF v_settings.organization_id IS NULL OR v_settings.is_published IS NOT TRUE THEN
    RETURN json_build_object(
      'published', false,
      'shop', json_build_object('name', v_org_name, 'slug', v_org_slug)
    );
  END IF;

  SELECT COALESCE(json_agg(row_to_json(listed) ORDER BY listed.display_order, listed.name), '[]'::json)
    INTO v_products
  FROM (
    SELECT
      wp.id,
      wp.product_id,
      p.product_name AS name,
      p.brand,
      p.category,
      wp.display_order,
      COALESCE(
        wp.display_price,
        CASE
          WHEN wp.variant_id IS NOT NULL THEN (
            SELECT pv.sale_price
            FROM public.product_variants pv
            WHERE pv.id = wp.variant_id
              AND pv.deleted_at IS NULL
          )
          ELSE (
            SELECT MIN(pv.sale_price)
            FROM public.product_variants pv
            WHERE pv.product_id = wp.product_id
              AND pv.organization_id = wp.organization_id
              AND pv.deleted_at IS NULL
              AND pv.sale_price IS NOT NULL
          )
        END,
        p.default_sale_price
      ) AS display_price,
      CASE
        WHEN COALESCE(cardinality(wp.photo_urls), 0) > 0 THEN wp.photo_urls
        WHEN p.image_url IS NOT NULL AND p.image_url <> '' THEN ARRAY[p.image_url]
        ELSE COALESCE((
          SELECT array_agg(pi.image_url ORDER BY pi.display_order)
          FROM (
            SELECT pim.image_url, pim.display_order
            FROM public.product_images pim
            WHERE pim.product_id = p.id
              AND pim.organization_id = wp.organization_id
            ORDER BY pim.display_order
            LIMIT 5
          ) pi
        ), ARRAY[]::text[])
      END AS photo_urls,
      CASE
        WHEN COALESCE(stock.qty, 0) <= 0 THEN 'out_of_stock'
        WHEN stock.qty <= 5 THEN 'low_stock'
        ELSE 'in_stock'
      END AS stock_status,
      CASE
        WHEN COALESCE(stock.qty, 0) > 0 AND stock.qty <= 5 THEN stock.qty
        ELSE NULL
      END AS stock_left,
      COALESCE((
        SELECT json_agg(json_build_object(
          'id', sized.id,
          'size', sized.size,
          'color', sized.color,
          'display_price', COALESCE(wp.display_price, sized.sale_price, p.default_sale_price),
          'stock_status', CASE
            WHEN sized.free_qty <= 0 THEN 'out_of_stock'
            WHEN sized.free_qty <= 5 THEN 'low_stock'
            ELSE 'in_stock'
          END,
          'stock_left', CASE
            WHEN sized.free_qty > 0 AND sized.free_qty <= 5 THEN sized.free_qty
            ELSE NULL
          END
        ) ORDER BY sized.size, sized.color)
        FROM (
          SELECT
            pv.id, pv.size, pv.color, pv.sale_price,
            GREATEST(COALESCE(pv.stock_qty, 0) - public.website_order_reserved_qty(wp.organization_id, pv.id), 0) AS free_qty
          FROM public.product_variants pv
          WHERE pv.product_id = wp.product_id
            AND pv.organization_id = wp.organization_id
            AND pv.deleted_at IS NULL
            AND (wp.variant_id IS NULL OR pv.id = wp.variant_id)
        ) sized
      ), '[]'::json) AS variants
    FROM public.website_products wp
    JOIN public.products p
      ON p.id = wp.product_id
     AND p.organization_id = wp.organization_id
     AND p.deleted_at IS NULL
    LEFT JOIN LATERAL (
      SELECT COALESCE(SUM(
        GREATEST(COALESCE(pv.stock_qty, 0) - public.website_order_reserved_qty(wp.organization_id, pv.id), 0)
      ), 0)::int AS qty
      FROM public.product_variants pv
      WHERE pv.product_id = wp.product_id
        AND pv.organization_id = wp.organization_id
        AND pv.deleted_at IS NULL
        AND (wp.variant_id IS NULL OR pv.id = wp.variant_id)
    ) stock ON true
    WHERE wp.organization_id = v_org_id
      AND wp.is_active = true
  ) listed;

  RETURN json_build_object(
    'published', true,
    'shop', json_build_object(
      'name', v_org_name,
      'slug', v_org_slug,
      'whatsapp_number', v_settings.whatsapp_number,
      'instagram_url', v_settings.instagram_url,
      'facebook_url', v_settings.facebook_url,
      'theme_accent_color', v_settings.theme_accent_color
    ),
    'products', COALESCE(v_products, '[]'::json)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_storefront(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_storefront(text) TO anon;
GRANT EXECUTE ON FUNCTION public.get_public_storefront(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_storefront(text) TO service_role;
