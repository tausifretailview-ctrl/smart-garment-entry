-- SQL 244 (1 Jan 2027): Barcode series with a letter in front (JINDAL TRADING: J25734, J25735 ...).
--
-- JINDAL TRADING's old software made barcodes like J25724 (letter J + number), and those codes are
-- already on the app's items and on printed labels. The app's own series gave new items numbers
-- like 890001205 instead. With a letter series set for a shop (Settings -> Barcode), every new
-- barcode of that shop is the letter + the next number, continuing the old software's numbers:
--   * next number = above the highest number already used with that letter in the shop (live AND
--     deleted items, and extra barcodes), so no old number is ever given out again;
--   * Settings can also set a higher start (e.g. when the old software went further than the
--     items imported into the app); a start at or below a used number is refused;
--   * digits grow by themselves (J99999 -> J100000);
--   * a number already on any item or extra barcode of the shop is skipped.
-- Shops without a letter series are not changed. A shop with Common barcode series (SQL 175) keeps
-- the group series.
--
-- * barcode_letter_series: one row per shop that uses a letter series (no row = off).
-- * get_barcode_letter_series(shop, letter): what Settings shows (highest used, next barcode).
-- * set_barcode_letter_series(shop, letter, start): turn on / change / turn off (empty letter).
--   Shop admin or platform admin.
-- * generate_next_barcode(shop): Common group series, else letter series, else the shop series.
--
-- Needs SQL 175. Safe to run more than once.
-- UNDO: run SQL 175's generate_next_barcode again, then DROP TABLE public.barcode_letter_series.

DO $$
BEGIN
  IF to_regprocedure('public.generate_next_barcode_shop(uuid)') IS NULL
     OR to_regprocedure('public.org_barcode_group(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Run SQL 175 (common barcode series) first';
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.barcode_letter_series (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  prefix text NOT NULL CHECK (prefix ~ '^[A-Z][A-Z0-9]{0,3}$'),
  next_number bigint NOT NULL DEFAULT 1 CHECK (next_number >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid()
);
ALTER TABLE public.barcode_letter_series ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read letter series" ON public.barcode_letter_series;
CREATE POLICY "Members read letter series" ON public.barcode_letter_series FOR SELECT TO authenticated
  USING (organization_id IN (SELECT public.get_user_organization_ids(auth.uid())));
GRANT SELECT ON public.barcode_letter_series TO authenticated;

-- 1. Helpers --------------------------------------------------------------------------------------

-- A letter as saved: upper case, 1 to 4 characters, starts with a letter. NULL when empty.
CREATE OR REPLACE FUNCTION public.barcode_letter_clean(p_prefix text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v text := upper(btrim(coalesce(p_prefix, '')));
BEGIN
  IF v = '' THEN RETURN NULL; END IF;
  IF v !~ '^[A-Z][A-Z0-9]{0,3}$' THEN
    RAISE EXCEPTION 'Barcode letter must be 1 to 4 letters or digits and start with a letter (e.g. J)'
      USING ERRCODE = '22023';
  END IF;
  RETURN v;
END;
$$;

-- Highest number used after the letter in the shop: items (deleted too, their labels may still be
-- around) and extra barcodes. Upper/lower case counted the same. 0 when none.
CREATE OR REPLACE FUNCTION public.barcode_letter_highest(p_org uuid, p_prefix text)
RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_re text := '^' || p_prefix || '[0-9]{1,15}$';
  v_len int := length(p_prefix);
  v_max bigint;
  v_extra bigint;
BEGIN
  SELECT max(substr(pv.barcode, v_len + 1)::bigint) INTO v_max
  FROM public.product_variants pv
  WHERE pv.organization_id = p_org AND pv.barcode ~* v_re;
  IF to_regclass('public.variant_barcodes') IS NOT NULL THEN
    EXECUTE 'SELECT max(substr(vb.barcode, $3 + 1)::bigint) FROM public.variant_barcodes vb
             WHERE vb.organization_id = $1 AND vb.barcode ~* $2'
      INTO v_extra USING p_org, v_re, v_len;
  END IF;
  RETURN greatest(coalesce(v_max, 0), coalesce(v_extra, 0));
END;
$$;
REVOKE ALL ON FUNCTION public.barcode_letter_highest(uuid, text) FROM PUBLIC, anon, authenticated;

-- How many barcodes of the shop carry the letter + number.
CREATE OR REPLACE FUNCTION public.barcode_letter_count(p_org uuid, p_prefix text)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT count(DISTINCT upper(pv.barcode))
  FROM public.product_variants pv
  WHERE pv.organization_id = p_org AND pv.deleted_at IS NULL
    AND pv.barcode ~* ('^' || p_prefix || '[0-9]{1,15}$');
$$;
REVOKE ALL ON FUNCTION public.barcode_letter_count(uuid, text) FROM PUBLIC, anon, authenticated;

-- Is this code on any item (deleted too) or extra barcode of the shop? Case ignored.
CREATE OR REPLACE FUNCTION public.barcode_letter_taken(p_org uuid, p_code text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_taken boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.product_variants pv
    WHERE pv.organization_id = p_org AND pv.barcode IN (p_code, lower(p_code))
  ) INTO v_taken;
  IF NOT v_taken AND to_regclass('public.variant_barcodes') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.variant_barcodes vb
               WHERE vb.organization_id = $1 AND upper(vb.barcode) = upper($2))'
      INTO v_taken USING p_org, p_code;
  END IF;
  RETURN coalesce(v_taken, false);
END;
$$;
REVOKE ALL ON FUNCTION public.barcode_letter_taken(uuid, text) FROM PUBLIC, anon, authenticated;

-- 2. New barcodes ---------------------------------------------------------------------------------

-- Next letter barcode of the shop; claims it (the next call gets a higher one). NULL when the shop
-- has no letter series.
CREATE OR REPLACE FUNCTION public.barcode_letter_next(p_org uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.barcode_letter_series%ROWTYPE;
  v_next bigint;
  v_tries int := 0;
BEGIN
  SELECT * INTO v_row FROM public.barcode_letter_series WHERE organization_id = p_org FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_next := greatest(v_row.next_number, public.barcode_letter_highest(p_org, v_row.prefix) + 1);
  WHILE public.barcode_letter_taken(p_org, v_row.prefix || v_next::text) LOOP
    v_next := v_next + 1;
    v_tries := v_tries + 1;
    IF v_tries > 100000 THEN
      RAISE EXCEPTION 'No free barcode found in the letter series' USING ERRCODE = '54000';
    END IF;
  END LOOP;
  UPDATE public.barcode_letter_series SET next_number = v_next + 1 WHERE organization_id = p_org;
  RETURN v_row.prefix || v_next::text;
END;
$$;
REVOKE ALL ON FUNCTION public.barcode_letter_next(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.generate_next_barcode(p_organization_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group uuid;
  v_code text;
BEGIN
  IF p_organization_id IS NULL THEN
    RAISE EXCEPTION 'p_organization_id is required';
  END IF;
  IF auth.role() = 'anon'
  OR (
    auth.role() = 'authenticated'
    AND NOT (p_organization_id IN (SELECT public.get_user_organization_ids(auth.uid())))
  ) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;

  v_group := public.org_barcode_group(p_organization_id);
  IF v_group IS NOT NULL THEN
    RETURN public.org_group_next_barcode(v_group);
  END IF;
  v_code := public.barcode_letter_next(p_organization_id);
  IF v_code IS NOT NULL THEN
    RETURN v_code;
  END IF;
  RETURN public.generate_next_barcode_shop(p_organization_id);
END;
$$;
COMMENT ON FUNCTION public.generate_next_barcode(uuid) IS
  'Next barcode: shop group series when Common barcode series is on (SQL 175), else the shop''s letter series (SQL 244, e.g. J25734), else the shop series (generate_next_barcode_shop).';
REVOKE ALL ON FUNCTION public.generate_next_barcode(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_next_barcode(uuid) TO authenticated, service_role;

-- 3. Settings -------------------------------------------------------------------------------------

-- What Settings shows. p_prefix: a letter typed but not saved yet (preview); NULL = the saved one.
CREATE OR REPLACE FUNCTION public.get_barcode_letter_series(p_organization_id uuid, p_prefix text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.barcode_letter_series%ROWTYPE;
  v_prefix text;
  v_highest bigint;
  v_next bigint;
BEGIN
  IF v_uid IS NULL OR NOT (
    p_organization_id IN (SELECT public.get_user_organization_ids(v_uid))
    OR public.has_role(v_uid, 'platform_admin'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM public.barcode_letter_series WHERE organization_id = p_organization_id;
  v_prefix := coalesce(public.barcode_letter_clean(p_prefix), v_row.prefix);
  IF v_prefix IS NOT NULL THEN
    v_highest := public.barcode_letter_highest(p_organization_id, v_prefix);
    v_next := CASE WHEN v_row.prefix = v_prefix THEN greatest(v_row.next_number, v_highest + 1)
                   ELSE v_highest + 1 END;
  END IF;
  RETURN jsonb_build_object(
    'saved_prefix', v_row.prefix,
    'prefix', v_prefix,
    'highest_used', CASE WHEN v_highest > 0 THEN v_prefix || v_highest::text END,
    'highest_number', coalesce(v_highest, 0),
    'used_count', CASE WHEN v_prefix IS NOT NULL THEN public.barcode_letter_count(p_organization_id, v_prefix) ELSE 0 END,
    'next_number', v_next,
    'next_barcode', CASE WHEN v_prefix IS NOT NULL THEN v_prefix || v_next::text END,
    'in_common_group', public.org_barcode_group(p_organization_id) IS NOT NULL,
    'can_change', public.is_org_admin(v_uid, p_organization_id)
                  OR public.has_role(v_uid, 'platform_admin'::public.app_role)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_barcode_letter_series(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_barcode_letter_series(uuid, text) TO authenticated;

-- Turn on / change (letter + optional start number) or off (empty letter).
-- p_start NULL = right after the highest number used with that letter.
CREATE OR REPLACE FUNCTION public.set_barcode_letter_series(p_organization_id uuid, p_prefix text, p_start bigint DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prefix text := public.barcode_letter_clean(p_prefix);
  v_highest bigint;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_org_admin(v_uid, p_organization_id)
    OR public.has_role(v_uid, 'platform_admin'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Only a shop admin can change the barcode series' USING ERRCODE = '42501';
  END IF;

  IF v_prefix IS NULL THEN
    DELETE FROM public.barcode_letter_series WHERE organization_id = p_organization_id;
    RETURN public.get_barcode_letter_series(p_organization_id, NULL);
  END IF;

  IF public.org_barcode_group(p_organization_id) IS NOT NULL THEN
    RAISE EXCEPTION 'This shop uses Common barcode series for its shop group. Turn that off first.'
      USING ERRCODE = '22023';
  END IF;

  v_highest := public.barcode_letter_highest(p_organization_id, v_prefix);
  IF p_start IS NOT NULL AND p_start < 1 THEN
    RAISE EXCEPTION 'Start number must be 1 or more' USING ERRCODE = '22023';
  END IF;
  IF p_start IS NOT NULL AND p_start <= v_highest THEN
    RAISE EXCEPTION '% is already used. Start at % or higher.', v_prefix || v_highest::text, v_prefix || (v_highest + 1)::text
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.barcode_letter_series (organization_id, prefix, next_number, updated_at, updated_by)
  VALUES (p_organization_id, v_prefix, coalesce(p_start, v_highest + 1), now(), v_uid)
  ON CONFLICT (organization_id) DO UPDATE
    SET prefix = EXCLUDED.prefix,
        next_number = EXCLUDED.next_number,
        updated_at = now(),
        updated_by = v_uid;
  RETURN public.get_barcode_letter_series(p_organization_id, NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.set_barcode_letter_series(uuid, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_barcode_letter_series(uuid, text, bigint) TO authenticated;

NOTIFY pgrst, 'reload schema';
