-- SQL 181: separate barcode series for SERVICE products (Dec 2026).
--
-- Shops add services (stitching, alteration, fall-pico, delivery...) from the Purchase Bill
-- "Add New Product" window. They want short numbers 1, 2, 3 ... for services instead of
-- remembering the last one used, while goods keep the normal shop series.
--
-- next_service_barcode(shop) returns the number the window shows (it reserves nothing; the
-- product is saved with whatever is in the box, and the user may type their own):
--   * the highest short number (1 to 9,999,999) already on a live SERVICE item of the shop, + 1;
--     starts at 1 when the shop has none;
--   * any number already on a live item of the shop (goods too) or an extra barcode is skipped;
--   * with Common barcode series on (shop group), numbers used by any shop of the group are
--     skipped too, so a service never takes a goods code of another shop.
--
-- Read only. Safe to run more than once.

CREATE OR REPLACE FUNCTION public.next_service_barcode(p_organization_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group uuid;
  v_next bigint;
  v_taken boolean;
  v_has_extra boolean := to_regclass('public.variant_barcodes') IS NOT NULL;
  v_tries int := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT (p_organization_id IN (SELECT public.get_user_organization_ids(auth.uid()))) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  IF to_regprocedure('public.org_barcode_group(uuid)') IS NOT NULL THEN
    EXECUTE 'SELECT public.org_barcode_group($1)' INTO v_group USING p_organization_id;
  END IF;

  SELECT coalesce(max(pv.barcode::bigint), 0) + 1
  INTO v_next
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  WHERE pv.organization_id = p_organization_id
    AND pv.deleted_at IS NULL
    AND p.deleted_at IS NULL
    AND p.product_type = 'service'
    AND pv.barcode ~ '^[1-9][0-9]{0,6}$';

  LOOP
    v_tries := v_tries + 1;
    IF v_group IS NOT NULL THEN
      EXECUTE 'SELECT public.org_group_barcode_taken($1, $2)' INTO v_taken USING v_group, v_next::text;
    ELSE
      SELECT EXISTS (
        SELECT 1 FROM public.product_variants pv
        WHERE pv.organization_id = p_organization_id
          AND pv.barcode = v_next::text
          AND pv.deleted_at IS NULL
      ) INTO v_taken;
      IF NOT v_taken AND v_has_extra THEN
        EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.variant_barcodes vb
                   WHERE vb.organization_id = $1 AND vb.barcode = $2)'
          INTO v_taken USING p_organization_id, v_next::text;
      END IF;
    END IF;
    EXIT WHEN NOT coalesce(v_taken, false) OR v_tries > 200000;
    v_next := v_next + 1;
  END LOOP;

  IF coalesce(v_taken, false) THEN
    RETURN NULL; -- nothing free nearby: the window leaves the box blank (normal series on save)
  END IF;
  RETURN v_next::text;
END;
$$;

REVOKE ALL ON FUNCTION public.next_service_barcode(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_service_barcode(uuid) TO authenticated;
