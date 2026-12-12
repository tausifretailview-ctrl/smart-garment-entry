-- SQL 176: Common barcode series: a new price of a product keeps the product's barcode (Dec 2026).
--
-- Patel R Choice: one barcode is one product, and the items under it differ only by sale price
-- (barcode 95 carries 55 prices). With Common barcode series on (SQL 175), Purchase → Add New
-- Product drew the next number (35559, ...) even when the typed product name already had a
-- barcode in this shop or another shop of the group, so the same product ended up on two codes.
--
-- org_group_barcode_for_name(shop, product name): the barcode the group already uses for that
-- product name (same rule as the SQL 175 lock: name compared trimmed, any case), or NULL.
-- * Only for a shop whose group has Common barcode series ON; every other shop gets NULL, so
--   nothing changes for them.
-- * A barcode that the group also uses for a DIFFERENT name (made before the switch, e.g.
--   barcode 1) is never given out.
-- * Several barcodes for the name (RELAY SHIRT: 23085 and 1050001001..): the product code (a plain
--   number below 10,000,000) first, then this shop's own, then the one on most items, then newest.
--
-- Needs SQL 175. Read only. Safe to run more than once.

CREATE OR REPLACE FUNCTION public.org_group_barcode_for_name(p_organization_id uuid, p_product_name text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group uuid;
  v_name text := lower(btrim(coalesce(p_product_name, '')));
  v_barcode text;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE user_id = auth.uid() AND organization_id = p_organization_id
  ) THEN
    RAISE EXCEPTION 'Not a member of this shop' USING ERRCODE = '42501';
  END IF;
  IF v_name = '' THEN
    RETURN NULL;
  END IF;
  v_group := public.org_barcode_group(p_organization_id);
  IF v_group IS NULL THEN
    RETURN NULL;
  END IF;

  WITH shops AS (
    SELECT m.organization_id FROM public.org_group_members m WHERE m.group_id = v_group
  ), named AS (
    SELECT btrim(pv.barcode) AS barcode, pv.organization_id, pv.created_at
    FROM shops s
    JOIN public.products p ON p.organization_id = s.organization_id AND p.deleted_at IS NULL
    JOIN public.product_variants pv ON pv.product_id = p.id AND pv.deleted_at IS NULL
    WHERE lower(btrim(p.product_name)) = v_name
      AND nullif(btrim(pv.barcode), '') IS NOT NULL
  )
  SELECT n.barcode INTO v_barcode
  FROM named n
  WHERE NOT EXISTS (
    SELECT 1
    FROM shops s
    JOIN public.product_variants pv2 ON pv2.organization_id = s.organization_id AND pv2.deleted_at IS NULL
    JOIN public.products p2 ON p2.id = pv2.product_id AND p2.deleted_at IS NULL
    WHERE pv2.barcode = n.barcode
      AND lower(btrim(p2.product_name)) <> v_name
  )
  GROUP BY n.barcode
  ORDER BY (n.barcode ~ '^[1-9][0-9]{0,6}$') DESC,
           bool_or(n.organization_id = p_organization_id) DESC, count(*) DESC, max(n.created_at) DESC
  LIMIT 1;

  RETURN v_barcode;
END;
$$;
COMMENT ON FUNCTION public.org_group_barcode_for_name(uuid, text) IS
  'Common barcode series (SQL 176): the barcode the shop group already uses for this product name, or NULL.';
REVOKE ALL ON FUNCTION public.org_group_barcode_for_name(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_group_barcode_for_name(uuid, text) TO authenticated;

-- Check after running (true = it is in):
--   SELECT to_regprocedure('public.org_group_barcode_for_name(uuid,text)') IS NOT NULL AS sql_176_in;
