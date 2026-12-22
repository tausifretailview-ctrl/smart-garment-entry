-- SQL 210: Common suppliers also match by supplier NAME (PATEL R CHOICE, 22 Dec 2026).
--
-- Before: a supplier was shared only when it had a GSTIN or a 10-digit mobile. A supplier saved
-- with only a name (e.g. VV ENTERPRISES in PATEL R CHOICE) stayed in the one shop.
-- Now:
-- * A supplier with no GSTIN and no mobile is shared by its name (capitals, spaces and dots
--   ignored: "V.V. Enterprises" = "VV ENTERPRISES").
-- * A shop that already has a supplier with the same name is not given a second copy (also for
--   suppliers with GSTIN/mobile), so no duplicates are made.
-- * When a name-only supplier gets a GSTIN or mobile in one shop, the same-name copies in the
--   other shops get it too.
-- * Running this file copies the name-only suppliers that are missing now, in every group that
--   has Common suppliers on. Dues stay per shop: copies start with opening balance 0.
--
-- Deleted suppliers stay deleted in their shop (as SQL 174). Groups without Common suppliers are
-- not affected. Safe to run more than once.

-- 1. Name key ------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.org_group_supplier_name_key(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT nullif(upper(regexp_replace(coalesce(p_name, ''), '[^[:alnum:]]', '', 'g')), '');
$$;

CREATE INDEX IF NOT EXISTS idx_suppliers_org_group_name_key
  ON public.suppliers (organization_id, public.org_group_supplier_name_key(supplier_name));

-- 2. Save / edit in one shop -> every shop ------------------------------------------------------

CREATE OR REPLACE FUNCTION public.trg_org_group_supplier_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group uuid;
  v_key text;
  v_match_key text;
  v_name text;
  v_match_name text;
BEGIN
  IF coalesce(current_setting('app.org_group_sync', true), '') = 'on' THEN
    RETURN NULL;
  END IF;
  SELECT g.id INTO v_group
  FROM public.org_group_members m
  JOIN public.org_groups g ON g.id = m.group_id
  WHERE m.organization_id = NEW.organization_id AND g.share_suppliers;
  IF v_group IS NULL OR NEW.deleted_at IS NOT NULL THEN
    RETURN NULL;
  END IF;

  v_key := public.org_group_supplier_key(NEW.gst_number, NEW.phone);
  v_name := public.org_group_supplier_name_key(NEW.supplier_name);
  IF TG_OP = 'INSERT' THEN
    v_match_key := v_key;
    v_match_name := v_name;
  ELSE
    IF NOT (NEW.supplier_name IS DISTINCT FROM OLD.supplier_name OR NEW.phone IS DISTINCT FROM OLD.phone
      OR NEW.email IS DISTINCT FROM OLD.email OR NEW.address IS DISTINCT FROM OLD.address
      OR NEW.gst_number IS DISTINCT FROM OLD.gst_number OR NEW.contact_person IS DISTINCT FROM OLD.contact_person
      OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL)) THEN
      RETURN NULL;
    END IF;
    v_match_key := coalesce(public.org_group_supplier_key(OLD.gst_number, OLD.phone), v_key);
    v_match_name := coalesce(public.org_group_supplier_name_key(OLD.supplier_name), v_name);
  END IF;
  IF v_key IS NULL AND v_name IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM set_config('app.org_group_sync', 'on', true);

  -- Other shops' copy: same GSTIN/mobile, or a name-only supplier with the same name.
  IF TG_OP = 'INSERT' THEN
    UPDATE public.suppliers s SET
      supplier_name = coalesce(nullif(btrim(NEW.supplier_name), ''), s.supplier_name),
      phone = coalesce(nullif(btrim(NEW.phone), ''), s.phone),
      email = coalesce(nullif(btrim(NEW.email), ''), s.email),
      address = coalesce(nullif(btrim(NEW.address), ''), s.address),
      gst_number = coalesce(nullif(btrim(NEW.gst_number), ''), s.gst_number),
      contact_person = coalesce(nullif(btrim(NEW.contact_person), ''), s.contact_person)
    FROM public.org_group_members m
    WHERE m.group_id = v_group
      AND s.organization_id = m.organization_id
      AND s.organization_id <> NEW.organization_id
      AND s.deleted_at IS NULL
      AND (public.org_group_supplier_key(s.gst_number, s.phone) = v_match_key
        OR (public.org_group_supplier_key(s.gst_number, s.phone) IS NULL
            AND public.org_group_supplier_name_key(s.supplier_name) = v_match_name));
  ELSE
    UPDATE public.suppliers s SET
      supplier_name = NEW.supplier_name, phone = NEW.phone, email = NEW.email,
      address = NEW.address, gst_number = NEW.gst_number, contact_person = NEW.contact_person
    FROM public.org_group_members m
    WHERE m.group_id = v_group
      AND s.organization_id = m.organization_id
      AND s.organization_id <> NEW.organization_id
      AND s.deleted_at IS NULL
      AND (public.org_group_supplier_key(s.gst_number, s.phone) = v_match_key
        OR (public.org_group_supplier_key(s.gst_number, s.phone) IS NULL
            AND public.org_group_supplier_name_key(s.supplier_name) = v_match_name));
  END IF;

  -- Copy to shops that have no supplier with the same GSTIN/mobile or the same name (dues 0).
  -- The supplier code is kept when that shop does not use it already. A shop that deleted its
  -- copy is left alone (SQL 174).
  INSERT INTO public.suppliers (
    organization_id, supplier_name, phone, email, address, gst_number, contact_person,
    supplier_code, opening_balance
  )
  SELECT m.organization_id, NEW.supplier_name, NEW.phone, NEW.email, NEW.address, NEW.gst_number,
    NEW.contact_person,
    CASE WHEN NEW.supplier_code IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.suppliers x
      WHERE x.organization_id = m.organization_id AND x.supplier_code = NEW.supplier_code
    ) THEN NEW.supplier_code END,
    0
  FROM public.org_group_members m
  WHERE m.group_id = v_group
    AND m.organization_id <> NEW.organization_id
    AND NOT EXISTS (
      SELECT 1 FROM public.suppliers s
      WHERE s.organization_id = m.organization_id
        AND public.org_group_supplier_key(s.gst_number, s.phone) IN (v_match_key, v_key)
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.suppliers s
      WHERE s.organization_id = m.organization_id
        AND public.org_group_supplier_name_key(s.supplier_name) IN (v_match_name, v_name)
    );

  PERFORM set_config('app.org_group_sync', 'off', true);
  RETURN NULL;
END;
$$;

-- 3. Copy every supplier to every shop of a group (switch on / shop joins / this file) ----------

CREATE OR REPLACE FUNCTION public.org_group_copy_suppliers(p_group_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer := 0;
  v_was text := coalesce(current_setting('app.org_group_sync', true), '');
BEGIN
  PERFORM set_config('app.org_group_sync', 'on', true);
  WITH keyed AS (
    SELECT s.*,
      public.org_group_supplier_name_key(s.supplier_name) AS nk,
      coalesce(public.org_group_supplier_key(s.gst_number, s.phone),
               'N' || public.org_group_supplier_name_key(s.supplier_name)) AS k
    FROM public.suppliers s
    JOIN public.org_group_members m ON m.organization_id = s.organization_id AND m.group_id = p_group_id
  ), src AS (
    -- One row per supplier (GSTIN, else mobile, else name); the latest edited copy is used.
    -- A name-only supplier is left out when a supplier with GSTIN/mobile has the same name.
    SELECT DISTINCT ON (k) * FROM keyed
    WHERE deleted_at IS NULL AND k IS NOT NULL
      AND NOT (k LIKE 'N%' AND EXISTS (
        SELECT 1 FROM keyed o WHERE o.deleted_at IS NULL AND o.nk = keyed.nk AND o.k NOT LIKE 'N%'))
    ORDER BY k, updated_at DESC NULLS LAST, created_at DESC NULLS LAST
  ), have AS (
    -- What each shop has, deleted copies included (not put back, SQL 174): its keys and names.
    SELECT organization_id, k FROM keyed WHERE k IS NOT NULL
    UNION
    SELECT organization_id, 'N' || nk FROM keyed WHERE nk IS NOT NULL
  ), codes AS (
    SELECT DISTINCT organization_id, supplier_code FROM keyed WHERE supplier_code IS NOT NULL
  ), ins AS (
    INSERT INTO public.suppliers (
      organization_id, supplier_name, phone, email, address, gst_number, contact_person,
      supplier_code, opening_balance
    )
    SELECT m.organization_id, s.supplier_name, s.phone, s.email, s.address, s.gst_number,
      s.contact_person,
      CASE WHEN NOT EXISTS (SELECT 1 FROM codes x WHERE x.organization_id = m.organization_id
                            AND x.supplier_code = s.supplier_code) THEN s.supplier_code END,
      0
    FROM src s
    CROSS JOIN public.org_group_members m
    WHERE m.group_id = p_group_id
      AND NOT EXISTS (SELECT 1 FROM have h WHERE h.organization_id = m.organization_id
                      AND h.k IN (s.k, 'N' || s.nk))
    RETURNING 1
  )
  SELECT count(*) INTO v_count FROM ins;
  PERFORM set_config('app.org_group_sync', v_was, true);
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.org_group_copy_suppliers(uuid) FROM PUBLIC, anon, authenticated;

-- (Same as SQL 174, the supplier part now uses org_group_copy_suppliers.)
CREATE OR REPLACE FUNCTION public.org_group_initial_sync(
  p_group_id uuid,
  p_copy_customers boolean,
  p_copy_suppliers boolean,
  p_points_new_orgs uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_customers integer := 0;
  v_suppliers integer := 0;
  v_points integer := 0;
BEGIN
  -- Only from save_org_group, for an admin of every shop in the group.
  IF auth.uid() IS NULL OR EXISTS (
    SELECT 1 FROM public.org_group_members m
    WHERE m.group_id = p_group_id AND NOT public.is_org_admin(auth.uid(), m.organization_id)
  ) THEN
    RAISE EXCEPTION 'Not admin in every shop of the group' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('app.org_group_sync', 'on', true);

  IF p_copy_customers THEN
    -- Every customer with a mobile goes to every shop that lacks it; the latest edited copy is used.
    WITH src AS (
      SELECT DISTINCT ON (public.org_group_phone_key(c.phone)) c.*, public.org_group_phone_key(c.phone) AS k
      FROM public.customers c
      JOIN public.org_group_members m ON m.organization_id = c.organization_id AND m.group_id = p_group_id
      WHERE c.deleted_at IS NULL AND public.org_group_phone_key(c.phone) IS NOT NULL
      ORDER BY public.org_group_phone_key(c.phone), c.updated_at DESC NULLS LAST, c.created_at DESC NULLS LAST
    ), have AS (
      -- A deleted copy counts: a customer a shop deleted is not put back there (SQL 174).
      SELECT DISTINCT c.organization_id, public.org_group_phone_key(c.phone) AS k
      FROM public.customers c
      JOIN public.org_group_members m ON m.organization_id = c.organization_id AND m.group_id = p_group_id
      WHERE public.org_group_phone_key(c.phone) IS NOT NULL
    ), ins AS (
      INSERT INTO public.customers (
        organization_id, customer_name, phone, email, address, gst_number, pan_number, contact_person,
        birthday, anniversary, print_name, print_address, print_place, print_state, print_pincode,
        print_country, opening_balance, points_balance, total_points_earned, points_redeemed
      )
      SELECT m.organization_id, s.customer_name, s.phone, s.email, s.address, s.gst_number, s.pan_number,
        s.contact_person, s.birthday, s.anniversary, s.print_name, s.print_address, s.print_place,
        s.print_state, s.print_pincode, s.print_country, 0, 0, 0, 0
      FROM src s
      CROSS JOIN public.org_group_members m
      WHERE m.group_id = p_group_id
        AND NOT EXISTS (SELECT 1 FROM have h WHERE h.organization_id = m.organization_id AND h.k = s.k)
      RETURNING 1
    )
    SELECT count(*) INTO v_customers FROM ins;
  END IF;

  IF p_copy_suppliers THEN
    v_suppliers := public.org_group_copy_suppliers(p_group_id);
  END IF;

  IF coalesce(array_length(p_points_new_orgs, 1), 0) > 0 THEN
    -- Shops joining the points pool, per customer (mobile):
    --   a shop that never shared points  -> its own points are added;
    --   a shop that shared before (it has a mark) already holds the common balance. Adding that
    --     again multiplied the points. Only what moved in that shop while it was out of the pool
    --     is added: its points history since it left.
    WITH rows AS (
      SELECT c.id, public.org_group_phone_key(c.phone) AS k,
        c.organization_id = ANY (p_points_new_orgs) AS is_new,
        pm.organization_id IS NOT NULL AS was_merged,
        coalesce(c.points_balance, 0) AS bal, coalesce(c.total_points_earned, 0) AS earned,
        coalesce(c.points_redeemed, 0) AS redeemed,
        CASE WHEN pm.unmerged_at IS NULL THEN 0 ELSE coalesce((
          SELECT sum(h.points) FROM public.customer_points_history h
          WHERE h.customer_id = c.id AND h.created_at >= pm.unmerged_at), 0) END AS moved
      FROM public.customers c
      JOIN public.org_group_members m ON m.organization_id = c.organization_id AND m.group_id = p_group_id
      LEFT JOIN public.org_group_points_marks pm ON pm.organization_id = c.organization_id
      WHERE c.deleted_at IS NULL AND public.org_group_phone_key(c.phone) IS NOT NULL
    ), totals AS (
      SELECT k,
        greatest(0,
          -- the common balance: shops still in the pool, and returning shops as they were on leaving
          coalesce(max(CASE WHEN NOT is_new THEN bal WHEN was_merged THEN bal - moved END), 0)
          -- plus first-time shops' own points, and what moved in returning shops meanwhile
          + coalesce(sum(CASE WHEN is_new AND NOT was_merged THEN bal WHEN is_new AND was_merged THEN moved ELSE 0 END), 0)
        ) AS bal,
        coalesce(max(earned) FILTER (WHERE NOT is_new OR was_merged), 0)
          + coalesce(sum(earned) FILTER (WHERE is_new AND NOT was_merged), 0) AS earned,
        coalesce(max(redeemed) FILTER (WHERE NOT is_new OR was_merged), 0)
          + coalesce(sum(redeemed) FILTER (WHERE is_new AND NOT was_merged), 0) AS redeemed
      FROM rows GROUP BY k
    ), upd AS (
      UPDATE public.customers c SET
        points_balance = t.bal, total_points_earned = t.earned, points_redeemed = t.redeemed
      FROM rows r JOIN totals t ON t.k = r.k
      WHERE c.id = r.id
        AND (coalesce(c.points_balance, 0) <> t.bal OR coalesce(c.total_points_earned, 0) <> t.earned
             OR coalesce(c.points_redeemed, 0) <> t.redeemed)
      RETURNING 1
    )
    SELECT count(*) INTO v_points FROM upd;

    -- Every shop of the group now holds the common balance.
    INSERT INTO public.org_group_points_marks (organization_id, merged_at, unmerged_at)
    SELECT m.organization_id, now(), NULL FROM public.org_group_members m WHERE m.group_id = p_group_id
    ON CONFLICT (organization_id) DO UPDATE SET merged_at = now(), unmerged_at = NULL;
  END IF;

  PERFORM set_config('app.org_group_sync', 'off', true);
  RETURN jsonb_build_object('customers_copied', v_customers, 'suppliers_copied', v_suppliers,
                            'points_updated', v_points);
END;
$$;

REVOKE ALL ON FUNCTION public.org_group_initial_sync(uuid, boolean, boolean, uuid[]) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.trg_org_group_supplier_sync() FROM PUBLIC, anon, authenticated;

-- 4. Copy the name-only suppliers that are missing now ------------------------------------------

DO $$
DECLARE
  g record;
  n integer;
BEGIN
  FOR g IN SELECT id, name FROM public.org_groups WHERE share_suppliers LOOP
    n := public.org_group_copy_suppliers(g.id);
    RAISE NOTICE 'Group %: % supplier copies added', g.name, n;
  END LOOP;
END;
$$;
