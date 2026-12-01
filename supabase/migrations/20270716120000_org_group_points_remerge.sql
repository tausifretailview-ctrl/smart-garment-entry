-- Shop group: switching "share points" off and on again must not add the balances together.
--
-- When points sharing starts, each joining shop's points are ADDED to the customer's common
-- balance. That is right the first time. But a shop that had shared before already holds the
-- common balance: switching sharing off and on (or removing and re-adding a shop, or deleting and
-- re-creating the group) added it again, once per shop. Six shops each holding 500 became 3,000.
--
-- A mark per shop remembers that its points were merged, and when it left the pool. A returning
-- shop then adds only what moved in it meanwhile (its points history since it left).
-- No balance changes when this is run. Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.org_group_points_marks (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  merged_at timestamptz NOT NULL DEFAULT now(),
  -- When the shop stopped sharing points (sharing switched off, shop removed, group deleted).
  unmerged_at timestamptz
);
ALTER TABLE public.org_group_points_marks ENABLE ROW LEVEL SECURITY;
-- No policies: only the functions below (SECURITY DEFINER) read and write it.
REVOKE ALL ON TABLE public.org_group_points_marks FROM PUBLIC, anon, authenticated;

-- Shops sharing points today are already merged.
INSERT INTO public.org_group_points_marks (organization_id)
SELECT m.organization_id
  FROM public.org_group_members m JOIN public.org_groups g ON g.id = m.group_id
 WHERE g.share_points
ON CONFLICT (organization_id) DO NOTHING;

-- A shop leaves the pool: sharing switched off, the shop removed, or the group deleted.
CREATE OR REPLACE FUNCTION public.org_group_points_left()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_TABLE_NAME = 'org_groups' THEN
    IF TG_OP = 'DELETE' OR (OLD.share_points AND NOT NEW.share_points) THEN
      IF OLD.share_points THEN
        UPDATE public.org_group_points_marks pm SET unmerged_at = now()
         WHERE pm.unmerged_at IS NULL
           AND pm.organization_id IN (SELECT m.organization_id FROM public.org_group_members m WHERE m.group_id = OLD.id);
      END IF;
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  -- org_group_members: one shop removed from a group that shares points.
  IF EXISTS (SELECT 1 FROM public.org_groups g WHERE g.id = OLD.group_id AND g.share_points) THEN
    UPDATE public.org_group_points_marks pm SET unmerged_at = now()
     WHERE pm.organization_id = OLD.organization_id AND pm.unmerged_at IS NULL;
  END IF;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.org_group_points_left() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_org_groups_points_left_upd ON public.org_groups;
CREATE TRIGGER trg_org_groups_points_left_upd
AFTER UPDATE OF share_points ON public.org_groups
FOR EACH ROW EXECUTE FUNCTION public.org_group_points_left();

DROP TRIGGER IF EXISTS trg_org_groups_points_left_del ON public.org_groups;
CREATE TRIGGER trg_org_groups_points_left_del
BEFORE DELETE ON public.org_groups
FOR EACH ROW EXECUTE FUNCTION public.org_group_points_left();

DROP TRIGGER IF EXISTS trg_org_group_members_points_left ON public.org_group_members;
CREATE TRIGGER trg_org_group_members_points_left
BEFORE DELETE ON public.org_group_members
FOR EACH ROW EXECUTE FUNCTION public.org_group_points_left();

-- The first sync of a group (unchanged, except the points step and the marks).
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
