-- SQL 171 · Website store: product descriptions, store-wide discount, out-of-stock switch.
--
-- 1. get_public_website_product_details(slug): the website name, description and 360° photos of
--    the active listings of a PUBLISHED store, read by a server function. The store used to read
--    these straight from website_products, which depends on the table's public read rules (and the
--    website_settings rules inside them); when that read returns nothing the product page shows
--    no description. The store calls this function first and falls back to the old read.
-- 2. get_org_public_info now also passes
--      settings.storefront_discount           Website -> Theme -> "Discount on all products"
--      settings.storefront_hide_out_of_stock  Website -> Theme -> "Out of stock: remove from website"
--    (the second was saved by the Theme tab but never reached the public store).
--
-- Includes everything from 20270818120000 (store profile) and the files before it. Nothing is
-- written and no table changes. If an older get_org_public_info file is run later, run this one
-- again. Safe to re-run.

CREATE OR REPLACE FUNCTION public.get_public_website_product_details(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_published boolean;
  v_out jsonb;
BEGIN
  IF p_slug IS NULL OR length(btrim(p_slug)) = 0 THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT r.id INTO v_org FROM public.resolve_organization_by_public_slug(p_slug) r;
  IF v_org IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT ws.is_published INTO v_published
  FROM public.website_settings ws
  WHERE ws.organization_id = v_org;
  IF v_published IS NOT TRUE THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', wp.id,
           'display_name', wp.display_name,
           'description', wp.description,
           'spin_urls', to_jsonb(COALESCE(wp.spin_urls, '{}'::text[]))
         )), '[]'::jsonb)
    INTO v_out
  FROM public.website_products wp
  WHERE wp.organization_id = v_org
    AND wp.is_active = true
    AND (wp.display_name IS NOT NULL
         OR wp.description IS NOT NULL
         OR COALESCE(cardinality(wp.spin_urls), 0) > 0);

  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_website_product_details(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_website_product_details(text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_org_public_info(p_slug text)
RETURNS json
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT json_build_object(
    'id', o.id,
    'name', o.name,
    'slug', o.slug,
    -- What this database can do for the store, so the website only shows buttons that work.
    'store_features', json_build_array('reserve_try', 'restock_alert', 'trial_room', 'store_profile'),
    'settings', jsonb_strip_nulls(jsonb_build_object(
      'address', o.settings -> 'address',
      'mobile_number', o.settings -> 'mobile_number',
      'storefront_theme', o.settings -> 'storefront_theme',
      'storefront_banners', o.settings -> 'storefront_banners',
      'storefront_sections', o.settings -> 'storefront_sections',
      'storefront_product_sections', o.settings -> 'storefront_product_sections',
      'storefront_videos', o.settings -> 'storefront_videos',
      'storefront_showcase', o.settings -> 'storefront_showcase',
      'storefront_size_helper', o.settings -> 'storefront_size_helper',
      'storefront_requests', o.settings -> 'storefront_requests',
      'storefront_strips', o.settings -> 'storefront_strips',
      'storefront_currency', o.settings -> 'storefront_currency',
      'storefront_trial_room', o.settings -> 'storefront_trial_room',
      'storefront_profile', o.settings -> 'storefront_profile',
      'storefront_hide_out_of_stock', o.settings -> 'storefront_hide_out_of_stock',
      'storefront_discount', o.settings -> 'storefront_discount'
    )),
    'business_name', s.business_name,
    -- The address printed on the shop's bills, for the store footer. Only for a shop whose
    -- website is published; a shop with no website does not give its address to the public.
    'company_address', CASE
      WHEN EXISTS (
        SELECT 1 FROM public.website_settings ws
         WHERE ws.organization_id = o.id AND ws.is_published
      ) THEN NULLIF(btrim(s.address), '')
    END,
    'bill_barcode_settings', jsonb_strip_nulls(jsonb_build_object(
      'logo_url', s.bill_barcode_settings -> 'logo_url',
      'login_display_name', s.bill_barcode_settings -> 'login_display_name',
      'brand_color', s.bill_barcode_settings -> 'brand_color',
      'upi_id', s.bill_barcode_settings -> 'upi_id',
      'upi_id_2', s.bill_barcode_settings -> 'upi_id_2',
      'active_upi_id', s.bill_barcode_settings -> 'active_upi_id',
      'upi_business_name', s.bill_barcode_settings -> 'upi_business_name',
      'instagram_link', s.bill_barcode_settings -> 'instagram_link'
    ))
  )
  FROM public.resolve_organization_by_public_slug(p_slug) r
  JOIN public.organizations o ON o.id = r.id
  LEFT JOIN public.settings s ON s.organization_id = o.id
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_org_public_info(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_org_public_info(text) TO anon;
GRANT EXECUTE ON FUNCTION public.get_org_public_info(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_org_public_info(text) TO service_role;

NOTIFY pgrst, 'reload schema';
