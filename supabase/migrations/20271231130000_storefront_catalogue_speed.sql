-- SQL 199: faster website catalogue + higher order limit per internet connection (19 Dec 2026)
--
-- 1. get_public_storefront: same answer, but the pieces held by open website orders are counted
--    once per page view instead of twice per size (Ella Noor: ~2,180 counts per visitor, each
--    reading every open order). The catalogue is the heaviest public read on the shared database.
-- 2. submit_public_storefront_enquiry: a shopper's internet connection may send 20 orders /
--    enquiries per hour to one shop (was 5). Many phones on one mobile network or one Wi-Fi share
--    one address, so 5 could turn real buyers away during a sale. Patched in place (only the
--    number changes); skipped with a notice if the live function does not have the old line.
--
-- UNDO: run supabase/migrations/20271228120000_website_order_book.sql's get_public_storefront
--       again, and change ">= 20 THEN" back to ">= 5 THEN" in submit_public_storefront_enquiry.

-- ---------- 1. catalogue ----------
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
  -- Pieces held by open website orders, per size: worked out ONCE here (SQL 199). Before, every
  -- size of every product called website_order_reserved_qty twice (Ella Noor: ~2,180 calls per
  -- page view), each one reading all open orders again.
  v_reserved jsonb;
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

  -- Same rule as website_order_reserved_qty: open orders (new / contacted), lines not made to order.
  SELECT COALESCE(jsonb_object_agg(r.variant_key, r.qty), '{}'::jsonb)
    INTO v_reserved
  FROM (
    SELECT l ->> 'variant_id' AS variant_key,
           SUM(GREATEST(COALESCE((l ->> 'qty')::int, 0), 0))::int AS qty
    FROM public.website_enquiries e
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(e.order_lines) = 'array' THEN e.order_lines ELSE '[]'::jsonb END
    ) l
    WHERE e.organization_id = v_org_id
      AND e.kind = 'order'
      AND e.status IN ('new', 'contacted')
      AND COALESCE((l ->> 'reserved')::boolean, true)
      AND l ->> 'variant_id' IS NOT NULL
    GROUP BY 1
  ) r;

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
            GREATEST(COALESCE(pv.stock_qty, 0) - COALESCE((v_reserved ->> pv.id::text)::int, 0), 0) AS free_qty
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
        GREATEST(COALESCE(pv.stock_qty, 0) - COALESCE((v_reserved ->> pv.id::text)::int, 0), 0)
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

-- ---------- 2. order / enquiry limit per internet connection: 5 → 20 an hour ----------
DO $patch$
DECLARE
  v_def text;
  v_new text;
  v_pattern constant text := '(coalesce\(\s*v_hits\s*,\s*0\s*\)\s*>=\s*)5(\s+THEN)';
BEGIN
  SELECT pg_get_functiondef(p) INTO v_def
  FROM to_regprocedure('public.submit_public_storefront_enquiry(text, text, text, text, uuid)') p
  WHERE p IS NOT NULL;
  IF v_def IS NULL OR (SELECT count(*) FROM regexp_matches(v_def, v_pattern, 'gi')) <> 1 THEN
    RAISE NOTICE 'SQL 199: submit_public_storefront_enquiry limit line not found as expected; limit left as it is.';
    RETURN;
  END IF;
  v_new := regexp_replace(v_def, v_pattern, '\120\2', 'i');
  EXECUTE v_new;
END
$patch$;
