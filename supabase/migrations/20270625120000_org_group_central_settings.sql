-- SQL 84: Centralised settings for a group of shops (Patel R Choice: one owner, main shop + 5 shops).
--
-- The owner (admin in every shop) makes a shop group in Settings → Company Profile and switches on
-- the common features:
--   share_customers: a customer added or edited in one shop is in every shop of the group
--                    (same mobile number = same customer). Name, mobile, e-mail, address, GSTIN,
--                    PAN, contact person, birthday, anniversary and print details are copied.
--                    Dues stay per shop: the copies start with opening balance 0, and bills,
--                    receipts, credit limit and discount stay in the shop that made them.
--   share_suppliers: the same for suppliers (same GSTIN, or same mobile when there is no GSTIN).
--   share_points:    loyalty points are one balance for the customer in every shop: earned in one
--                    shop, redeemable in any shop. When switched on (or a shop joins), the points
--                    the customer already has in each shop are added together.
--
-- Deleting a customer or supplier is not copied. Leaving or deleting the group keeps all data.
-- A shop can be in one group only. Shops not in a group are not affected (one index lookup per
-- saved customer / supplier).
--
-- Safe to run more than once.

-- 1. Tables ---------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.org_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  main_organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  share_customers boolean NOT NULL DEFAULT false,
  share_suppliers boolean NOT NULL DEFAULT false,
  share_points boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.org_group_members (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES public.org_groups(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_org_group_members_group ON public.org_group_members (group_id);

ALTER TABLE public.org_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_group_members ENABLE ROW LEVEL SECURITY;

-- Read: members of a shop in the group. Changes only through save_org_group / delete_org_group.
DROP POLICY IF EXISTS "Shop members can view their group" ON public.org_groups;
CREATE POLICY "Shop members can view their group" ON public.org_groups
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.org_group_members m
    WHERE m.group_id = org_groups.id
      AND m.organization_id IN (SELECT public.get_user_organization_ids(auth.uid()))
  ));

DROP POLICY IF EXISTS "Shop members can view their group shops" ON public.org_group_members;
CREATE POLICY "Shop members can view their group shops" ON public.org_group_members
  FOR SELECT TO authenticated
  USING (organization_id IN (SELECT public.get_user_organization_ids(auth.uid())));

REVOKE ALL ON public.org_groups, public.org_group_members FROM anon;
GRANT SELECT ON public.org_groups, public.org_group_members TO authenticated;

-- 2. Matching keys --------------------------------------------------------------------------------

-- Last 10 digits of a mobile number; NULL when it has fewer than 10 digits.
CREATE OR REPLACE FUNCTION public.org_group_phone_key(p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN length(d) >= 10 THEN right(d, 10) END
  FROM (SELECT regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') AS d) x;
$$;

-- Supplier: GSTIN (15 characters) first, else mobile.
CREATE OR REPLACE FUNCTION public.org_group_supplier_key(p_gst text, p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN length(g) = 15 THEN 'G' || g
    WHEN public.org_group_phone_key(p_phone) IS NOT NULL THEN 'P' || public.org_group_phone_key(p_phone)
  END
  FROM (SELECT upper(regexp_replace(coalesce(p_gst, ''), '\s', '', 'g')) AS g) x;
$$;

-- 3. Customers ------------------------------------------------------------------------------------

-- A new customer whose mobile is already in another shop of the group takes the group's points.
CREATE OR REPLACE FUNCTION public.trg_org_group_customer_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group uuid;
  v_key text;
  v_src record;
BEGIN
  IF coalesce(current_setting('app.org_group_sync', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  SELECT g.id INTO v_group
  FROM public.org_group_members m
  JOIN public.org_groups g ON g.id = m.group_id
  WHERE m.organization_id = NEW.organization_id AND g.share_points;
  IF v_group IS NULL OR NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  v_key := public.org_group_phone_key(NEW.phone);
  IF v_key IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT c.points_balance, c.total_points_earned, c.points_redeemed INTO v_src
  FROM public.customers c
  JOIN public.org_group_members m ON m.organization_id = c.organization_id AND m.group_id = v_group
  WHERE c.organization_id <> NEW.organization_id
    AND c.deleted_at IS NULL
    AND public.org_group_phone_key(c.phone) = v_key
  ORDER BY c.updated_at DESC NULLS LAST
  LIMIT 1;
  IF FOUND THEN
    NEW.points_balance := coalesce(v_src.points_balance, 0) + coalesce(NEW.points_balance, 0);
    NEW.total_points_earned := coalesce(v_src.total_points_earned, 0) + coalesce(NEW.total_points_earned, 0);
    NEW.points_redeemed := coalesce(v_src.points_redeemed, 0) + coalesce(NEW.points_redeemed, 0);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_org_group_customer_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_g record;
  v_key text;
  v_match_key text;
  v_profile boolean := false;
  v_points boolean := false;
BEGIN
  IF coalesce(current_setting('app.org_group_sync', true), '') = 'on' THEN
    RETURN NULL;
  END IF;
  SELECT g.id, g.share_customers, g.share_points INTO v_g
  FROM public.org_group_members m
  JOIN public.org_groups g ON g.id = m.group_id
  WHERE m.organization_id = NEW.organization_id;
  IF v_g.id IS NULL OR NOT (v_g.share_customers OR v_g.share_points) OR NEW.deleted_at IS NOT NULL THEN
    RETURN NULL;
  END IF;

  v_key := public.org_group_phone_key(NEW.phone);
  IF TG_OP = 'INSERT' THEN
    v_match_key := v_key;
    v_profile := v_g.share_customers;
    v_points := v_g.share_points;
  ELSE
    v_match_key := coalesce(public.org_group_phone_key(OLD.phone), v_key);
    v_profile := v_g.share_customers AND (
      NEW.customer_name IS DISTINCT FROM OLD.customer_name OR NEW.phone IS DISTINCT FROM OLD.phone
      OR NEW.email IS DISTINCT FROM OLD.email OR NEW.address IS DISTINCT FROM OLD.address
      OR NEW.gst_number IS DISTINCT FROM OLD.gst_number OR NEW.pan_number IS DISTINCT FROM OLD.pan_number
      OR NEW.contact_person IS DISTINCT FROM OLD.contact_person
      OR NEW.birthday IS DISTINCT FROM OLD.birthday OR NEW.anniversary IS DISTINCT FROM OLD.anniversary
      OR NEW.print_name IS DISTINCT FROM OLD.print_name OR NEW.print_address IS DISTINCT FROM OLD.print_address
      OR NEW.print_place IS DISTINCT FROM OLD.print_place OR NEW.print_state IS DISTINCT FROM OLD.print_state
      OR NEW.print_pincode IS DISTINCT FROM OLD.print_pincode OR NEW.print_country IS DISTINCT FROM OLD.print_country
      OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL));
    v_points := v_g.share_points AND (
      NEW.points_balance IS DISTINCT FROM OLD.points_balance
      OR NEW.total_points_earned IS DISTINCT FROM OLD.total_points_earned
      OR NEW.points_redeemed IS DISTINCT FROM OLD.points_redeemed)
      -- "Reset data" of one shop sets every customer's points to 0: that does not empty the
      -- other shops' points.
      AND NOT (coalesce(NEW.points_balance, 0) = 0 AND coalesce(NEW.total_points_earned, 0) = 0
               AND coalesce(NEW.points_redeemed, 0) = 0);
  END IF;
  IF v_match_key IS NULL OR v_key IS NULL OR NOT (v_profile OR v_points) THEN
    RETURN NULL;
  END IF;

  PERFORM set_config('app.org_group_sync', 'on', true);

  IF v_profile THEN
    IF TG_OP = 'INSERT' THEN
      -- A quick new customer (name + mobile) does not empty details another shop has.
      UPDATE public.customers c SET
        customer_name = coalesce(nullif(btrim(NEW.customer_name), ''), c.customer_name),
        email = coalesce(nullif(btrim(NEW.email), ''), c.email),
        address = coalesce(nullif(btrim(NEW.address), ''), c.address),
        gst_number = coalesce(nullif(btrim(NEW.gst_number), ''), c.gst_number),
        pan_number = coalesce(nullif(btrim(NEW.pan_number), ''), c.pan_number),
        contact_person = coalesce(nullif(btrim(NEW.contact_person), ''), c.contact_person),
        birthday = coalesce(NEW.birthday, c.birthday),
        anniversary = coalesce(NEW.anniversary, c.anniversary),
        print_name = coalesce(nullif(btrim(NEW.print_name), ''), c.print_name),
        print_address = coalesce(nullif(btrim(NEW.print_address), ''), c.print_address),
        print_place = coalesce(nullif(btrim(NEW.print_place), ''), c.print_place),
        print_state = coalesce(nullif(btrim(NEW.print_state), ''), c.print_state),
        print_pincode = coalesce(nullif(btrim(NEW.print_pincode), ''), c.print_pincode),
        print_country = coalesce(nullif(btrim(NEW.print_country), ''), c.print_country)
      FROM public.org_group_members m
      WHERE m.group_id = v_g.id
        AND c.organization_id = m.organization_id
        AND c.organization_id <> NEW.organization_id
        AND c.deleted_at IS NULL
        AND public.org_group_phone_key(c.phone) = v_match_key;
    ELSE
      UPDATE public.customers c SET
        customer_name = NEW.customer_name, phone = NEW.phone, email = NEW.email, address = NEW.address,
        gst_number = NEW.gst_number, pan_number = NEW.pan_number, contact_person = NEW.contact_person,
        birthday = NEW.birthday, anniversary = NEW.anniversary,
        print_name = NEW.print_name, print_address = NEW.print_address, print_place = NEW.print_place,
        print_state = NEW.print_state, print_pincode = NEW.print_pincode, print_country = NEW.print_country
      FROM public.org_group_members m
      WHERE m.group_id = v_g.id
        AND c.organization_id = m.organization_id
        AND c.organization_id <> NEW.organization_id
        AND c.deleted_at IS NULL
        AND public.org_group_phone_key(c.phone) = v_match_key;
    END IF;

    -- Shops that do not have this customer yet get a copy (dues 0).
    INSERT INTO public.customers (
      organization_id, customer_name, phone, email, address, gst_number, pan_number, contact_person,
      birthday, anniversary, print_name, print_address, print_place, print_state, print_pincode,
      print_country, opening_balance, points_balance, total_points_earned, points_redeemed
    )
    SELECT m.organization_id, NEW.customer_name, NEW.phone, NEW.email, NEW.address, NEW.gst_number,
      NEW.pan_number, NEW.contact_person, NEW.birthday, NEW.anniversary, NEW.print_name,
      NEW.print_address, NEW.print_place, NEW.print_state, NEW.print_pincode, NEW.print_country, 0,
      CASE WHEN v_g.share_points THEN coalesce(NEW.points_balance, 0) ELSE 0 END,
      CASE WHEN v_g.share_points THEN coalesce(NEW.total_points_earned, 0) ELSE 0 END,
      CASE WHEN v_g.share_points THEN coalesce(NEW.points_redeemed, 0) ELSE 0 END
    FROM public.org_group_members m
    WHERE m.group_id = v_g.id
      AND m.organization_id <> NEW.organization_id
      AND NOT EXISTS (
        SELECT 1 FROM public.customers c
        WHERE c.organization_id = m.organization_id
          AND c.deleted_at IS NULL
          AND public.org_group_phone_key(c.phone) IN (v_match_key, v_key)
      );
  END IF;

  IF v_points THEN
    UPDATE public.customers c SET
      points_balance = NEW.points_balance,
      total_points_earned = NEW.total_points_earned,
      points_redeemed = NEW.points_redeemed
    FROM public.org_group_members m
    WHERE m.group_id = v_g.id
      AND c.organization_id = m.organization_id
      AND c.id <> NEW.id
      AND c.deleted_at IS NULL
      AND public.org_group_phone_key(c.phone) IN (v_match_key, v_key)
      AND (c.points_balance IS DISTINCT FROM NEW.points_balance
           OR c.total_points_earned IS DISTINCT FROM NEW.total_points_earned
           OR c.points_redeemed IS DISTINCT FROM NEW.points_redeemed);
  END IF;

  PERFORM set_config('app.org_group_sync', 'off', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_org_group_customer_before_insert ON public.customers;
CREATE TRIGGER trg_org_group_customer_before_insert
  BEFORE INSERT ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.trg_org_group_customer_before_insert();

DROP TRIGGER IF EXISTS trg_org_group_customer_sync_insert ON public.customers;
CREATE TRIGGER trg_org_group_customer_sync_insert
  AFTER INSERT ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.trg_org_group_customer_sync();

DROP TRIGGER IF EXISTS trg_org_group_customer_sync_update ON public.customers;
CREATE TRIGGER trg_org_group_customer_sync_update
  AFTER UPDATE OF customer_name, phone, email, address, gst_number, pan_number, contact_person,
    birthday, anniversary, print_name, print_address, print_place, print_state, print_pincode,
    print_country, points_balance, total_points_earned, points_redeemed, deleted_at
  ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.trg_org_group_customer_sync();

-- 4. Suppliers ------------------------------------------------------------------------------------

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
  IF TG_OP = 'INSERT' THEN
    v_match_key := v_key;
  ELSE
    IF NOT (NEW.supplier_name IS DISTINCT FROM OLD.supplier_name OR NEW.phone IS DISTINCT FROM OLD.phone
      OR NEW.email IS DISTINCT FROM OLD.email OR NEW.address IS DISTINCT FROM OLD.address
      OR NEW.gst_number IS DISTINCT FROM OLD.gst_number OR NEW.contact_person IS DISTINCT FROM OLD.contact_person
      OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL)) THEN
      RETURN NULL;
    END IF;
    v_match_key := coalesce(public.org_group_supplier_key(OLD.gst_number, OLD.phone), v_key);
  END IF;
  IF v_key IS NULL OR v_match_key IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM set_config('app.org_group_sync', 'on', true);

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
      AND public.org_group_supplier_key(s.gst_number, s.phone) = v_match_key;
  ELSE
    UPDATE public.suppliers s SET
      supplier_name = NEW.supplier_name, phone = NEW.phone, email = NEW.email,
      address = NEW.address, gst_number = NEW.gst_number, contact_person = NEW.contact_person
    FROM public.org_group_members m
    WHERE m.group_id = v_group
      AND s.organization_id = m.organization_id
      AND s.organization_id <> NEW.organization_id
      AND s.deleted_at IS NULL
      AND public.org_group_supplier_key(s.gst_number, s.phone) = v_match_key;
  END IF;

  -- Copy to shops that do not have it (dues 0). The supplier code is kept when that shop does not
  -- use it already.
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
        AND s.deleted_at IS NULL
        AND public.org_group_supplier_key(s.gst_number, s.phone) IN (v_match_key, v_key)
    );

  PERFORM set_config('app.org_group_sync', 'off', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_org_group_supplier_sync_insert ON public.suppliers;
CREATE TRIGGER trg_org_group_supplier_sync_insert
  AFTER INSERT ON public.suppliers
  FOR EACH ROW EXECUTE FUNCTION public.trg_org_group_supplier_sync();

DROP TRIGGER IF EXISTS trg_org_group_supplier_sync_update ON public.suppliers;
CREATE TRIGGER trg_org_group_supplier_sync_update
  AFTER UPDATE OF supplier_name, phone, email, address, gst_number, contact_person, deleted_at
  ON public.suppliers
  FOR EACH ROW EXECUTE FUNCTION public.trg_org_group_supplier_sync();

-- 5. First sync when a feature is switched on or a shop joins ------------------------------------
-- p_new_orgs: shops whose points are added in (all shops when points sharing was just switched on).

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
      SELECT DISTINCT c.organization_id, public.org_group_phone_key(c.phone) AS k
      FROM public.customers c
      JOIN public.org_group_members m ON m.organization_id = c.organization_id AND m.group_id = p_group_id
      WHERE c.deleted_at IS NULL AND public.org_group_phone_key(c.phone) IS NOT NULL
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
    WITH src AS (
      SELECT DISTINCT ON (public.org_group_supplier_key(s.gst_number, s.phone)) s.*,
        public.org_group_supplier_key(s.gst_number, s.phone) AS k
      FROM public.suppliers s
      JOIN public.org_group_members m ON m.organization_id = s.organization_id AND m.group_id = p_group_id
      WHERE s.deleted_at IS NULL AND public.org_group_supplier_key(s.gst_number, s.phone) IS NOT NULL
      ORDER BY public.org_group_supplier_key(s.gst_number, s.phone), s.updated_at DESC NULLS LAST, s.created_at DESC NULLS LAST
    ), have AS (
      SELECT DISTINCT s.organization_id, public.org_group_supplier_key(s.gst_number, s.phone) AS k
      FROM public.suppliers s
      JOIN public.org_group_members m ON m.organization_id = s.organization_id AND m.group_id = p_group_id
      WHERE s.deleted_at IS NULL AND public.org_group_supplier_key(s.gst_number, s.phone) IS NOT NULL
    ), codes AS (
      SELECT DISTINCT s.organization_id, s.supplier_code
      FROM public.suppliers s
      JOIN public.org_group_members m ON m.organization_id = s.organization_id AND m.group_id = p_group_id
      WHERE s.supplier_code IS NOT NULL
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
        AND NOT EXISTS (SELECT 1 FROM have h WHERE h.organization_id = m.organization_id AND h.k = s.k)
      RETURNING 1
    )
    SELECT count(*) INTO v_suppliers FROM ins;
  END IF;

  IF coalesce(array_length(p_points_new_orgs, 1), 0) > 0 THEN
    -- Per customer (mobile): the balance the sharing shops already hold in common (the highest,
    -- they are equal) plus each joining shop's own points.
    WITH rows AS (
      SELECT c.id, public.org_group_phone_key(c.phone) AS k, c.organization_id = ANY (p_points_new_orgs) AS is_new,
        coalesce(c.points_balance, 0) AS bal, coalesce(c.total_points_earned, 0) AS earned,
        coalesce(c.points_redeemed, 0) AS redeemed
      FROM public.customers c
      JOIN public.org_group_members m ON m.organization_id = c.organization_id AND m.group_id = p_group_id
      WHERE c.deleted_at IS NULL AND public.org_group_phone_key(c.phone) IS NOT NULL
    ), totals AS (
      SELECT k,
        coalesce(max(bal) FILTER (WHERE NOT is_new), 0) + coalesce(sum(bal) FILTER (WHERE is_new), 0) AS bal,
        coalesce(max(earned) FILTER (WHERE NOT is_new), 0) + coalesce(sum(earned) FILTER (WHERE is_new), 0) AS earned,
        coalesce(max(redeemed) FILTER (WHERE NOT is_new), 0) + coalesce(sum(redeemed) FILTER (WHERE is_new), 0) AS redeemed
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
  END IF;

  PERFORM set_config('app.org_group_sync', 'off', true);
  RETURN jsonb_build_object('customers_copied', v_customers, 'suppliers_copied', v_suppliers,
                            'points_updated', v_points);
END;
$$;

REVOKE ALL ON FUNCTION public.org_group_initial_sync(uuid, boolean, boolean, uuid[]) FROM PUBLIC, anon, authenticated;

-- 6. Read / save / delete -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_org_group(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group public.org_groups;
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
  RETURN jsonb_build_object(
    'id', v_group.id,
    'name', v_group.name,
    'main_organization_id', v_group.main_organization_id,
    'share_customers', v_group.share_customers,
    'share_suppliers', v_group.share_suppliers,
    'share_points', v_group.share_points,
    'updated_at', v_group.updated_at,
    'shops', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug,
                                          'is_main', o.id = v_group.main_organization_id)
                       ORDER BY (o.id = v_group.main_organization_id) DESC, o.name)
      FROM public.org_group_members m JOIN public.organizations o ON o.id = m.organization_id
      WHERE m.group_id = v_group.id
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_org_group(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_org_group(uuid) TO authenticated;

-- Create or change the group of p_organization_id (the main shop when creating). The caller must be
-- admin in every shop of the group, before and after the change.
CREATE OR REPLACE FUNCTION public.save_org_group(
  p_organization_id uuid,
  p_name text,
  p_shop_ids uuid[],
  p_share_customers boolean,
  p_share_suppliers boolean,
  p_share_points boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_group public.org_groups;
  v_shops uuid[];
  v_old_shops uuid[] := '{}';
  v_added uuid[];
  v_bad text;
  v_sync jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  IF nullif(btrim(coalesce(p_name, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Give the group a name' USING ERRCODE = '22023';
  END IF;

  SELECT array_agg(DISTINCT s) INTO v_shops
  FROM unnest(array_append(coalesce(p_shop_ids, '{}'), p_organization_id)) s
  WHERE s IS NOT NULL;
  IF coalesce(array_length(v_shops, 1), 0) < 2 THEN
    RAISE EXCEPTION 'Pick at least one other shop' USING ERRCODE = '22023';
  END IF;

  SELECT g.* INTO v_group
  FROM public.org_group_members m JOIN public.org_groups g ON g.id = m.group_id
  WHERE m.organization_id = p_organization_id
  FOR UPDATE OF g;
  IF v_group.id IS NOT NULL THEN
    SELECT coalesce(array_agg(organization_id), '{}') INTO v_old_shops
    FROM public.org_group_members WHERE group_id = v_group.id;
    IF NOT (v_group.main_organization_id = ANY (v_shops)) THEN
      RAISE EXCEPTION 'The main shop cannot leave its group; delete the group instead' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Admin in every shop, old and new.
  SELECT string_agg(coalesce(o.name, s::text), ', ') INTO v_bad
  FROM unnest(v_shops || v_old_shops) s
  LEFT JOIN public.organizations o ON o.id = s
  WHERE NOT public.is_org_admin(v_uid, s);
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'You are not admin in: %', v_bad USING ERRCODE = '42501';
  END IF;

  -- A shop is in one group only.
  SELECT string_agg(o.name, ', ') INTO v_bad
  FROM public.org_group_members m JOIN public.organizations o ON o.id = m.organization_id
  WHERE m.organization_id = ANY (v_shops)
    AND (v_group.id IS NULL OR m.group_id <> v_group.id);
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'Already in another group: %', v_bad USING ERRCODE = '23505';
  END IF;

  IF v_group.id IS NULL THEN
    INSERT INTO public.org_groups (name, main_organization_id, share_customers, share_suppliers, share_points, created_by)
    VALUES (btrim(p_name), p_organization_id, coalesce(p_share_customers, false),
            coalesce(p_share_suppliers, false), coalesce(p_share_points, false), v_uid)
    RETURNING * INTO v_group;
    -- Treat as "all off before" for the first sync.
    v_group.share_customers := false;
    v_group.share_suppliers := false;
    v_group.share_points := false;
  ELSE
    UPDATE public.org_groups SET
      name = btrim(p_name),
      share_customers = coalesce(p_share_customers, false),
      share_suppliers = coalesce(p_share_suppliers, false),
      share_points = coalesce(p_share_points, false),
      updated_at = now()
    WHERE id = v_group.id;
  END IF;

  DELETE FROM public.org_group_members WHERE group_id = v_group.id AND NOT (organization_id = ANY (v_shops));
  INSERT INTO public.org_group_members (organization_id, group_id)
  SELECT s, v_group.id FROM unnest(v_shops) s
  ON CONFLICT (organization_id) DO NOTHING;

  SELECT coalesce(array_agg(s), '{}') INTO v_added FROM unnest(v_shops) s WHERE NOT (s = ANY (v_old_shops));

  v_sync := public.org_group_initial_sync(
    v_group.id,
    coalesce(p_share_customers, false) AND (NOT v_group.share_customers OR array_length(v_added, 1) > 0),
    coalesce(p_share_suppliers, false) AND (NOT v_group.share_suppliers OR array_length(v_added, 1) > 0),
    CASE
      WHEN NOT coalesce(p_share_points, false) THEN '{}'::uuid[]
      WHEN NOT v_group.share_points THEN v_shops
      ELSE v_added
    END
  );

  RETURN public.get_org_group(p_organization_id) || jsonb_build_object('sync', v_sync);
END;
$$;

REVOKE ALL ON FUNCTION public.save_org_group(uuid, text, uuid[], boolean, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_org_group(uuid, text, uuid[], boolean, boolean, boolean) TO authenticated;

-- Delete the group (admin of the main shop). Customers, suppliers and points stay as they are.
CREATE OR REPLACE FUNCTION public.delete_org_group(p_organization_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group public.org_groups;
BEGIN
  SELECT g.* INTO v_group
  FROM public.org_group_members m JOIN public.org_groups g ON g.id = m.group_id
  WHERE m.organization_id = p_organization_id;
  IF v_group.id IS NULL THEN
    RETURN;
  END IF;
  IF auth.uid() IS NULL OR NOT public.is_org_admin(auth.uid(), v_group.main_organization_id) THEN
    RAISE EXCEPTION 'Only an admin of the main shop can delete the group' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.org_groups WHERE id = v_group.id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_org_group(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_org_group(uuid) TO authenticated;
