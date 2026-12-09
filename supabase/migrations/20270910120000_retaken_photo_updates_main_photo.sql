-- SQL 173: Field Sales review (Dec 2026): a retaken product photo shows everywhere.
--
-- set_product_color_photo (Product photos from the phone and Product Master → Photos) put a
-- colour photo on the product's main photo only when the product had none. A retake changed the
-- colour photo but the catalogue, Field Sales and reports kept the first photo, and the first
-- file stayed in storage for ever. Now a main photo that was this colour's old photo is replaced
-- too. A main photo the shop set by hand (another picture) is left alone. Same function, same
-- arguments; only that one UPDATE changes. Safe to run more than once.

CREATE OR REPLACE FUNCTION public.set_product_color_photo(
  p_org_id uuid,
  p_product_ids uuid[],
  p_color text,
  p_image_url text
)
RETURNS TABLE (unused_url text)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_col text := btrim(coalesce(p_color, ''));
  v_url text := nullif(btrim(coalesce(p_image_url, '')), '');
  v_ids uuid[];
  v_old text[];
BEGIN
  IF p_org_id IS NULL THEN
    RAISE EXCEPTION 'p_org_id is required';
  END IF;
  IF auth.role() = 'anon'
     OR (auth.role() = 'authenticated'
         AND NOT (p_org_id IN (SELECT public.get_user_organization_ids(auth.uid())))) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;
  IF coalesce(cardinality(p_product_ids), 0) = 0 OR cardinality(p_product_ids) > 5000 THEN
    RAISE EXCEPTION 'Give 1 to 5000 products';
  END IF;
  IF v_url IS NOT NULL AND v_url !~* '^https?://' THEN
    RAISE EXCEPTION 'Photo address must start with http(s)://';
  END IF;

  -- Only this shop's products.
  SELECT array_agg(DISTINCT p.id) INTO v_ids
  FROM products p
  WHERE p.id = ANY (p_product_ids) AND p.organization_id = p_org_id AND p.deleted_at IS NULL;
  IF v_ids IS NULL THEN
    RAISE EXCEPTION 'Products not found';
  END IF;

  SELECT array_agg(DISTINCT ci.image_url) INTO v_old
  FROM product_color_images ci
  WHERE ci.organization_id = p_org_id AND ci.product_id = ANY (v_ids) AND lower(btrim(ci.color)) = lower(v_col);

  IF v_url IS NULL THEN
    DELETE FROM product_color_images ci
    WHERE ci.organization_id = p_org_id AND ci.product_id = ANY (v_ids) AND lower(btrim(ci.color)) = lower(v_col);
  ELSE
    INSERT INTO product_color_images AS ci (organization_id, product_id, color, image_url)
    SELECT p_org_id, x.id, v_col, v_url FROM unnest(v_ids) AS x(id)
    ON CONFLICT (product_id, lower(btrim(color)))
    DO UPDATE SET image_url = EXCLUDED.image_url, updated_at = now();
    -- Screens that show one photo per product (catalogue, reports) get this one when they have
    -- none, and a retaken colour photo replaces the old one there too (SQL 173: the catalogue
    -- kept the first photo after a retake, and its file was never freed).
    UPDATE products p SET image_url = v_url
    WHERE p.id = ANY (v_ids) AND p.organization_id = p_org_id
      AND (nullif(btrim(coalesce(p.image_url, '')), '') IS NULL
           OR p.image_url = ANY (coalesce(v_old, ARRAY[]::text[])));
  END IF;

  RETURN QUERY
  SELECT u FROM unnest(coalesce(v_old, ARRAY[]::text[])) AS u
  WHERE u IS DISTINCT FROM v_url
    AND NOT EXISTS (SELECT 1 FROM product_color_images ci WHERE ci.image_url = u)
    AND NOT EXISTS (SELECT 1 FROM products p WHERE p.image_url = u);
END;
$$;

REVOKE ALL ON FUNCTION public.set_product_color_photo(uuid, uuid[], text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_product_color_photo(uuid, uuid[], text, text) TO authenticated, service_role;
