-- SQL 175: Centralised settings: one barcode series for every shop of a group (Dec 2026).
--
-- Patel R Choice (one owner, six shops) imported their own barcode numbers into every shop
-- (1 to 35558: a barcode is a product code, the items under it differ only by sale price, and the
-- same number means the same product in every shop). Each shop then made new barcodes from its
-- own app series (shop number x 10,000,000 + 1001, e.g. 1050001001), so a new product in one shop
-- did not continue the PRC numbers and two shops could give one number to different products.
--
-- With "Common barcode series" switched on for a shop group:
-- * A new barcode in ANY shop of the group is the next number of ONE group series, continuing the
--   shop's own numbers: the highest series barcode used in the group + 1 (e.g. 35559). A "series
--   barcode" is a plain number below 10,000,000 (no leading 0); app numbers (10001001 and up) and
--   company barcodes (EAN etc.) are not counted. A number used by any shop of the group is skipped.
--   "Use missing numbers" first gives out the numbers missing from the imported series (lowest
--   first, e.g. 2 when 1 and 3 are used), then carries on after the highest.
-- * One barcode = one product name in the whole group: saving an item with a barcode that another
--   item of the group already carries under a DIFFERENT product name is refused (same name, e.g. a
--   new price of the same product, is fine). Existing items are not changed or checked.
-- * Existing barcodes stay as they are.
--
-- * org_groups.share_barcodes: the switch (off by default; nothing changes for other groups).
-- * org_groups.barcode_next: the group's next number.
-- * get_org_group_barcodes(shop): what Settings shows (next number, highest used, conflicts).
-- * set_org_group_barcodes(shop, on/off, start number, use missing numbers): the switch and where
--   the series starts. Admin of the main shop only. Numbers in use are always skipped.
-- * generate_next_barcode(shop): unchanged for shops outside such a group (the old function is
--   kept as generate_next_barcode_shop and called as before).
--
-- Needs SQL 84 (shop groups). Safe to run more than once.

ALTER TABLE public.org_groups ADD COLUMN IF NOT EXISTS share_barcodes boolean NOT NULL DEFAULT false;
ALTER TABLE public.org_groups ADD COLUMN IF NOT EXISTS barcode_next bigint;

-- 1. Helpers --------------------------------------------------------------------------------------

-- The group (with Common barcode series on) of a shop, or NULL.
CREATE OR REPLACE FUNCTION public.org_barcode_group(p_shop uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT g.id
  FROM public.org_group_members m
  JOIN public.org_groups g ON g.id = m.group_id
  WHERE m.organization_id = p_shop AND g.share_barcodes;
$$;
REVOKE ALL ON FUNCTION public.org_barcode_group(uuid) FROM PUBLIC, anon, authenticated;

-- Highest series barcode (plain number below 10,000,000, no leading 0) on a live item of the group.
CREATE OR REPLACE FUNCTION public.org_group_barcode_highest(p_group_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT max(pv.barcode::bigint)
  FROM public.org_group_members m
  JOIN public.product_variants pv ON pv.organization_id = m.organization_id
  WHERE m.group_id = p_group_id
    AND pv.deleted_at IS NULL
    AND pv.barcode ~ '^[1-9][0-9]{0,6}$';
$$;
REVOKE ALL ON FUNCTION public.org_group_barcode_highest(uuid) FROM PUBLIC, anon, authenticated;

-- How many numbers from 1 to the highest series barcode no live item of the group carries.
CREATE OR REPLACE FUNCTION public.org_group_barcode_missing(p_group_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(public.org_group_barcode_highest(p_group_id), 0) - count(DISTINCT pv.barcode)
  FROM public.org_group_members m
  JOIN public.product_variants pv ON pv.organization_id = m.organization_id
  WHERE m.group_id = p_group_id
    AND pv.deleted_at IS NULL
    AND pv.barcode ~ '^[1-9][0-9]{0,6}$';
$$;
REVOKE ALL ON FUNCTION public.org_group_barcode_missing(uuid) FROM PUBLIC, anon, authenticated;

-- Lowest number at or after p_from that no live item of the group carries.
CREATE OR REPLACE FUNCTION public.org_group_barcode_first_free(p_group_id uuid, p_from bigint)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce((
    SELECT gs
    FROM generate_series(greatest(p_from, 1),
                         greatest(p_from, 1, coalesce(public.org_group_barcode_highest(p_group_id), 0) + 1)) AS gs
    WHERE NOT EXISTS (
      SELECT 1 FROM public.product_variants pv
      JOIN public.org_group_members m ON m.organization_id = pv.organization_id
      WHERE m.group_id = p_group_id AND pv.barcode = gs::text AND pv.deleted_at IS NULL
    )
    ORDER BY gs
    LIMIT 1
  ), greatest(p_from, 1));
$$;
REVOKE ALL ON FUNCTION public.org_group_barcode_first_free(uuid, bigint) FROM PUBLIC, anon, authenticated;

-- Is this barcode on a live item (or an extra barcode) of any shop of the group?
CREATE OR REPLACE FUNCTION public.org_group_barcode_taken(p_group_id uuid, p_barcode text)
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
    JOIN public.org_group_members m ON m.organization_id = pv.organization_id
    WHERE m.group_id = p_group_id AND pv.barcode = p_barcode AND pv.deleted_at IS NULL
  ) INTO v_taken;
  IF NOT v_taken AND to_regclass('public.variant_barcodes') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.variant_barcodes vb
               JOIN public.org_group_members m ON m.organization_id = vb.organization_id
               WHERE m.group_id = $1 AND vb.barcode = $2)'
      INTO v_taken USING p_group_id, p_barcode;
  END IF;
  RETURN coalesce(v_taken, false);
END;
$$;
REVOKE ALL ON FUNCTION public.org_group_barcode_taken(uuid, text) FROM PUBLIC, anon, authenticated;

-- Barcodes that one shop or another of the group uses for different product names (made before
-- the switch; the lock refuses new ones). At most p_limit, with where each name is.
CREATE OR REPLACE FUNCTION public.org_group_barcode_conflicts(p_group_id uuid, p_limit integer DEFAULT 50)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH items AS (
    SELECT DISTINCT pv.barcode,
           lower(btrim(p.product_name)) AS name_key,
           btrim(p.product_name) AS product_name,
           coalesce(nullif(btrim(o.settings->>'short_name'), ''), o.name) AS shop
    FROM public.org_group_members m
    JOIN public.organizations o ON o.id = m.organization_id
    JOIN public.product_variants pv ON pv.organization_id = m.organization_id AND pv.deleted_at IS NULL
    JOIN public.products p ON p.id = pv.product_id AND p.deleted_at IS NULL
    WHERE m.group_id = p_group_id AND nullif(btrim(pv.barcode), '') IS NOT NULL
  ),
  codes AS (
    SELECT barcode FROM items GROUP BY barcode HAVING count(DISTINCT name_key) > 1
  )
  SELECT jsonb_build_object(
    'count', (SELECT count(*) FROM codes),
    'list', coalesce((
      SELECT jsonb_agg(x ORDER BY x->>'barcode')
      FROM (
        SELECT jsonb_build_object(
                 'barcode', c.barcode,
                 'items', (SELECT jsonb_agg(DISTINCT jsonb_build_object('shop', i.shop, 'product_name', i.product_name))
                           FROM items i WHERE i.barcode = c.barcode)
               ) AS x
        FROM codes c
        ORDER BY c.barcode
        LIMIT greatest(coalesce(p_limit, 50), 0)
      ) s
    ), '[]'::jsonb)
  );
$$;
REVOKE ALL ON FUNCTION public.org_group_barcode_conflicts(uuid, integer) FROM PUBLIC, anon, authenticated;

-- 2. New barcodes ---------------------------------------------------------------------------------

-- Keep today's per-shop series as generate_next_barcode_shop (whatever body production has).
DO $$
BEGIN
  IF to_regprocedure('public.generate_next_barcode_shop(uuid)') IS NULL
     AND to_regprocedure('public.generate_next_barcode(uuid)') IS NOT NULL THEN
    ALTER FUNCTION public.generate_next_barcode(uuid) RENAME TO generate_next_barcode_shop;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.generate_next_barcode_shop(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_next_barcode_shop(uuid) TO service_role;

-- The group's next free number at or after the group's cursor; claims it (the next call gets a
-- higher one). With "Use missing numbers" the cursor starts at 1, so numbers missing from the
-- imported series (e.g. 2 to 20 when 1 and 21 are used) are given out first, lowest first.
CREATE OR REPLACE FUNCTION public.org_group_next_barcode(p_group_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_from bigint;
  v_next bigint;
  v_tries integer := 0;
BEGIN
  SELECT greatest(coalesce(barcode_next, 1), 1) INTO v_from
  FROM public.org_groups WHERE id = p_group_id FOR UPDATE;
  -- First number from the cursor not on a live item of the group (one query, not one per number).
  v_next := public.org_group_barcode_first_free(p_group_id, v_from);
  -- Extra barcodes (and anything saved meanwhile) are checked one by one.
  WHILE public.org_group_barcode_taken(p_group_id, v_next::text) LOOP
    v_next := v_next + 1;
    v_tries := v_tries + 1;
    IF v_tries > 100000 THEN
      RAISE EXCEPTION 'No free barcode found in the group series' USING ERRCODE = '54000';
    END IF;
  END LOOP;
  UPDATE public.org_groups SET barcode_next = v_next + 1, updated_at = now() WHERE id = p_group_id;
  RETURN v_next::text;
END;
$$;
REVOKE ALL ON FUNCTION public.org_group_next_barcode(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.generate_next_barcode(p_organization_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group uuid;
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
  RETURN public.generate_next_barcode_shop(p_organization_id);
END;
$$;
COMMENT ON FUNCTION public.generate_next_barcode(uuid) IS
  'Next barcode: the shop group series when Common barcode series is on (SQL 175), else the shop series (generate_next_barcode_shop).';
REVOKE ALL ON FUNCTION public.generate_next_barcode(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_next_barcode(uuid) TO authenticated, service_role;

-- 3. One barcode = one product name in the group --------------------------------------------------

CREATE OR REPLACE FUNCTION public.trg_org_group_barcode_lock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group uuid;
  v_name text;
  v_other record;
BEGIN
  IF NEW.deleted_at IS NOT NULL OR nullif(btrim(coalesce(NEW.barcode, '')), '') IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.barcode IS NOT DISTINCT FROM OLD.barcode
     AND NEW.product_id IS NOT DISTINCT FROM OLD.product_id
     AND OLD.deleted_at IS NULL THEN
    RETURN NEW;
  END IF;
  v_group := public.org_barcode_group(NEW.organization_id);
  IF v_group IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT lower(btrim(product_name)) INTO v_name FROM public.products WHERE id = NEW.product_id;
  SELECT btrim(p.product_name) AS product_name,
         coalesce(nullif(btrim(o.settings->>'short_name'), ''), o.name) AS shop
    INTO v_other
  FROM public.org_group_members m
  JOIN public.product_variants pv ON pv.organization_id = m.organization_id
  JOIN public.products p ON p.id = pv.product_id AND p.deleted_at IS NULL
  JOIN public.organizations o ON o.id = m.organization_id
  WHERE m.group_id = v_group
    AND pv.barcode = NEW.barcode
    AND pv.deleted_at IS NULL
    AND pv.id <> NEW.id
    AND lower(btrim(p.product_name)) IS DISTINCT FROM v_name
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Barcode % is already "%" in %. Use that product, or leave the barcode empty for the next number.',
      NEW.barcode, v_other.product_name, v_other.shop
      USING ERRCODE = 'P0001', HINT = 'Common barcode series (Settings > Company Profile > Centralised settings)';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS org_group_barcode_lock ON public.product_variants;
CREATE TRIGGER org_group_barcode_lock
BEFORE INSERT OR UPDATE OF barcode, product_id, deleted_at ON public.product_variants
FOR EACH ROW EXECUTE FUNCTION public.trg_org_group_barcode_lock();

-- 4. Read and switch ------------------------------------------------------------------------------

-- What Settings shows: NULL when the shop is in no group.
CREATE OR REPLACE FUNCTION public.get_org_group_barcodes(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group public.org_groups;
  v_highest bigint;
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
  v_highest := public.org_group_barcode_highest(v_group.id);
  RETURN jsonb_build_object(
    'share_barcodes', v_group.share_barcodes,
    'highest_used', v_highest,
    -- The number the next new product gets (first free one at or after the group's cursor).
    'next_barcode', public.org_group_barcode_first_free(v_group.id, coalesce(v_group.barcode_next, coalesce(v_highest, 0) + 1)),
    -- Numbers from 1 to the highest that no live item of the group carries.
    'missing_count', public.org_group_barcode_missing(v_group.id),
    'first_missing', public.org_group_barcode_first_free(v_group.id, 1),
    'conflicts', public.org_group_barcode_conflicts(v_group.id, 20),
    'main_organization_id', v_group.main_organization_id,
    'main_name', (SELECT o.name FROM public.organizations o WHERE o.id = v_group.main_organization_id),
    'can_switch', public.is_org_admin(auth.uid(), v_group.main_organization_id),
    'shops', (SELECT count(*) FROM public.org_group_members m WHERE m.group_id = v_group.id)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_org_group_barcodes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_org_group_barcodes(uuid) TO authenticated;

-- Switch Common barcode series on or off for the group of p_organization_id, and optionally set the
-- next number (must be above the highest series barcode used). Admin of the main shop.
CREATE OR REPLACE FUNCTION public.set_org_group_barcodes(
  p_organization_id uuid,
  p_share boolean,
  p_next bigint DEFAULT NULL,
  p_fill_gaps boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group public.org_groups;
  v_highest bigint;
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
    RAISE EXCEPTION 'Only an admin of the main shop can change Common barcode series' USING ERRCODE = '42501';
  END IF;

  v_highest := coalesce(public.org_group_barcode_highest(v_group.id), 0);
  IF p_next IS NOT NULL AND p_next < 1 THEN
    RAISE EXCEPTION 'The next barcode must be 1 or more' USING ERRCODE = '22023';
  END IF;
  IF p_next IS NOT NULL AND p_next >= 10000000 THEN
    RAISE EXCEPTION 'The next barcode must be below 10000000' USING ERRCODE = '22023';
  END IF;

  UPDATE public.org_groups SET
    share_barcodes = coalesce(p_share, false),
    -- Use missing numbers: start again from 1 (numbers in use are skipped). A number typed in:
    -- start there. Else keep the cursor, or start after the highest number used.
    barcode_next = CASE
      WHEN coalesce(p_fill_gaps, false) THEN 1
      WHEN p_next IS NOT NULL THEN p_next
      ELSE coalesce(barcode_next, v_highest + 1)
    END,
    updated_at = now()
  WHERE id = v_group.id;
  RETURN public.get_org_group_barcodes(p_organization_id);
END;
$$;
DROP FUNCTION IF EXISTS public.set_org_group_barcodes(uuid, boolean, bigint);
REVOKE ALL ON FUNCTION public.set_org_group_barcodes(uuid, boolean, bigint, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_org_group_barcodes(uuid, boolean, bigint, boolean) TO authenticated;

-- Checks (read-only) after running:
--   SELECT g.name, g.share_barcodes, g.barcode_next, public.org_group_barcode_highest(g.id) AS highest_used
--   FROM public.org_groups g ORDER BY g.name;
