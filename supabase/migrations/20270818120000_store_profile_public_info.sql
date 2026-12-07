-- Website -> Store profile: the shop's own name, logo and address for its public store.
--
-- get_org_public_info now also returns
--   settings.storefront_profile  the store name / logo / address typed in Website -> Store profile
--                                (organizations.settings.storefront_profile); an empty value keeps
--                                the company name, company logo and company address
--   company_address              the address printed on the shop's bills (settings.address), so
--                                the store footer shows it without typing it again; only for a
--                                shop whose website is published
-- and lists 'store_profile' in store_features, so the Store profile tab can tell that the store
-- will show what is typed there.
--
-- Includes everything from 20270511120000 (AI trial room) and the files before it. Nothing is
-- written and no table changes. If an older get_org_public_info file is run later, run this one
-- again.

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
      'storefront_profile', o.settings -> 'storefront_profile'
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
