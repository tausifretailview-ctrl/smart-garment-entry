-- SQL 174: Centralised settings (shop groups) review, Dec 2026 (Patel R Choice: one owner, six shops).
--
-- 1. Speed. Every customer saved, and every bill that earns or uses points, made the database read
--    every customer of every shop of the group (no index on the matching mobile number): about
--    0.6 s per bill with 6 shops x 30,000 customers. Indexes on the matching keys make it a few
--    milliseconds. (They are built by STEP 1 and STEP 2 of the SQL file, without locking the
--    tables; the CREATE INDEX lines below are for a database that does not have them yet.)
-- 2. A cancelled or edited bill that takes a customer's points back to 0 now reaches every shop.
--    Before, a balance of exactly 0 was never copied (that rule was there for "Reset data"), so
--    the other shops kept the points of the cancelled bill.
-- 3. "Reset data" in one shop of the group (its points history is deleted and its customers'
--    points set to 0) no longer leaves that shop out of step: its customers take the group's
--    balance again. Before, the next bill there wrote its small balance over every shop's.
--    (A zero with no points history in that shop = Reset data; a zero with history = a real
--    change, as in 2.)
-- 4. A customer or supplier deleted in one shop stays deleted there. Before, an edit of the same
--    customer in another shop (or a shop joining the group) put the deleted customer back.
-- 5. Common WhatsApp: when the main shop moves off Ezzy ERP WhatsApp, the other shops are shown
--    as not linked (they cannot send through it any more). Before, they still showed "linked".
--
-- Same functions, same arguments. Safe to run more than once. No data is changed when it is run.

CREATE INDEX IF NOT EXISTS idx_customers_org_group_phone_key
  ON public.customers (public.org_group_phone_key(phone));
CREATE INDEX IF NOT EXISTS idx_suppliers_org_group_supplier_key
  ON public.suppliers (public.org_group_supplier_key(gst_number, phone));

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
  v_rejoin boolean := false;
  v_src record;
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
      OR NEW.points_redeemed IS DISTINCT FROM OLD.points_redeemed);
    -- All three back to 0 (SQL 174):
    --  * with points history in this shop: a real change (a cancelled or edited bill took the
    --    points back). Every shop gets the 0, like any other change.
    --  * with no points history in this shop: "Reset data" (it deletes the shop's points history,
    --    then sets its customers' points to 0). The other shops keep their points and this shop
    --    takes the group's balance again, so its next bill does not write over every shop's.
    IF v_points AND coalesce(NEW.points_balance, 0) = 0 AND coalesce(NEW.total_points_earned, 0) = 0
       AND coalesce(NEW.points_redeemed, 0) = 0
       AND NOT EXISTS (SELECT 1 FROM public.customer_points_history h WHERE h.customer_id = NEW.id) THEN
      v_points := false;
      v_rejoin := true;
    END IF;
  END IF;
  IF v_match_key IS NULL OR v_key IS NULL OR NOT (v_profile OR v_points OR v_rejoin) THEN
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

    -- Shops that do not have this customer yet get a copy (dues 0). A shop that deleted its copy
    -- is left alone: it stays deleted there (SQL 174).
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
          AND public.org_group_phone_key(c.phone) IN (v_match_key, v_key)
      );
  END IF;

  IF v_rejoin THEN
    SELECT c.points_balance, c.total_points_earned, c.points_redeemed INTO v_src
    FROM public.customers c
    JOIN public.org_group_members m ON m.organization_id = c.organization_id AND m.group_id = v_g.id
    WHERE c.organization_id <> NEW.organization_id
      AND c.deleted_at IS NULL
      AND public.org_group_phone_key(c.phone) = v_key
    ORDER BY c.updated_at DESC NULLS LAST
    LIMIT 1;
    IF FOUND THEN
      UPDATE public.customers c SET
        points_balance = v_src.points_balance,
        total_points_earned = v_src.total_points_earned,
        points_redeemed = v_src.points_redeemed
      WHERE c.id = NEW.id
        AND (c.points_balance IS DISTINCT FROM v_src.points_balance
             OR c.total_points_earned IS DISTINCT FROM v_src.total_points_earned
             OR c.points_redeemed IS DISTINCT FROM v_src.points_redeemed);
    END IF;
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
  -- use it already. A shop that deleted its copy is left alone (SQL 174).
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
    );

  PERFORM set_config('app.org_group_sync', 'off', true);
  RETURN NULL;
END;
$$;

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
      WHERE public.org_group_supplier_key(s.gst_number, s.phone) IS NOT NULL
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

CREATE OR REPLACE FUNCTION public.trg_whatsapp_settings_group_follow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group_id uuid;
BEGIN
  SELECT g.id INTO v_group_id
  FROM public.org_groups g
  WHERE g.main_organization_id = NEW.organization_id AND g.share_whatsapp;
  IF v_group_id IS NOT NULL THEN
    IF TG_OP = 'UPDATE' AND OLD.send_provider = 'builtin' AND NEW.send_provider IS DISTINCT FROM 'builtin' THEN
      -- The main shop left Ezzy ERP WhatsApp (SQL 174): the other shops cannot send through it
      -- any more, so they are shown as not linked (they link their own number, or the main shop
      -- comes back). Before, they kept showing the main shop's last status.
      PERFORM public.org_group_whatsapp_release(ARRAY(
        SELECT m.organization_id FROM public.org_group_members m
        WHERE m.group_id = v_group_id AND m.organization_id <> NEW.organization_id
      ));
    ELSE
      PERFORM public.org_group_whatsapp_follow(v_group_id);
    END IF;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Never block the main shop's own link update because another shop's row could not follow.
  RAISE WARNING 'whatsapp_settings_group_follow: %', SQLERRM;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_org_group_customer_sync() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_org_group_supplier_sync() FROM PUBLIC, anon, authenticated;
