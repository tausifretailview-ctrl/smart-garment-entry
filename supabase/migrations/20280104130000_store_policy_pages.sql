-- SQL 219 · Website policy pages (Privacy, Terms, Refund & cancellation, Shipping, Contact us).
--
-- Payment gateways (Razorpay, PhonePe) check a shop website for these pages. The store shows
-- them with standard text without this file. This file lets the rules a shop saves in
-- Website -> Policies (organizations.settings.storefront_policies) reach the public store:
-- get_org_public_info now also passes settings.storefront_policies and lists 'store_policies'
-- in store_features.
--
-- Includes everything from 20270824120000 (SQL 171) and the files before it. Nothing is
-- written and no table changes. If an older get_org_public_info file is run later, run this one
-- again. Safe to re-run.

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
    'store_features', json_build_array('reserve_try', 'restock_alert', 'trial_room', 'store_profile', 'store_policies'),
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
      'storefront_discount', o.settings -> 'storefront_discount',
      'storefront_policies', o.settings -> 'storefront_policies'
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
