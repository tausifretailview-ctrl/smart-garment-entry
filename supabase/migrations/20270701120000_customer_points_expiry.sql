-- SQL 90: Loyalty points expire after N months (Settings → Sale → Points: "Points expire after").
--
-- Patel R Choice (Nov 2026): points earned on a bill expire 6 months later if not used.
-- Oldest points are used first: a redemption uses up the oldest points, so what expires is only
-- what is still left of points earned before the cut-off date.
--
--   still unused from old earnings = points earned before the cut-off
--                                    − every point used so far (redeemed, expired, minus adjustments)
--   expires now = that amount (never more than the customer's balance)
--
-- An "expired" history row is written and the balance goes down. Running it again expires nothing
-- more (the expired row counts as used). With a shop group that shares points (SQL 84), the
-- customer's history in every shop of the group is counted (same mobile number), and the balance
-- change is copied to the other shops by the group trigger.
--
-- The setting is read from settings.sale_settings: points_expiry_months (or points_expiry_days).
-- 0 / not set = points never expire (nothing changes for shops that do not use it).
--
-- Called by the app before POS / Sales Invoice show a customer's points, and from the Customer
-- Points report ("Expire old points now"). Safe to run more than once.

CREATE OR REPLACE FUNCTION public.expire_customer_points(
  p_organization_id uuid,
  p_customer_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sale jsonb;
  v_months integer;
  v_days integer;
  v_cutoff timestamptz;
  v_shared_group uuid;
  v_cust record;
  v_ids uuid[];
  v_old_earned numeric;
  v_used numeric;
  v_expire numeric;
  v_customers integer := 0;
  v_points numeric := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE user_id = auth.uid() AND organization_id = p_organization_id
  ) THEN
    RAISE EXCEPTION 'Not a member of this shop' USING ERRCODE = '42501';
  END IF;

  SELECT sale_settings INTO v_sale FROM public.settings WHERE organization_id = p_organization_id;
  IF coalesce((v_sale->>'enable_points_system')::boolean, false) IS NOT TRUE THEN
    RETURN jsonb_build_object('customers', 0, 'points', 0, 'reason', 'points off');
  END IF;
  v_months := CASE WHEN coalesce(v_sale->>'points_expiry_months', '') ~ '^\d+$' THEN (v_sale->>'points_expiry_months')::integer ELSE 0 END;
  v_days := CASE WHEN coalesce(v_sale->>'points_expiry_days', '') ~ '^\d+$' THEN (v_sale->>'points_expiry_days')::integer ELSE 0 END;
  IF v_months > 0 THEN
    v_cutoff := now() - make_interval(months => v_months);
  ELSIF v_days > 0 THEN
    v_cutoff := now() - make_interval(days => v_days);
  ELSE
    RETURN jsonb_build_object('customers', 0, 'points', 0, 'reason', 'no expiry set');
  END IF;

  -- Shop group sharing points (SQL 84), when it is installed.
  IF to_regclass('public.org_group_members') IS NOT NULL THEN
    EXECUTE 'SELECT g.id FROM public.org_group_members m JOIN public.org_groups g ON g.id = m.group_id
             WHERE m.organization_id = $1 AND g.share_points'
      INTO v_shared_group USING p_organization_id;
  END IF;

  FOR v_cust IN
    SELECT c.id, c.phone, coalesce(c.points_balance, 0) AS balance
    FROM public.customers c
    WHERE c.organization_id = p_organization_id
      AND c.deleted_at IS NULL
      AND coalesce(c.points_balance, 0) > 0
      AND (p_customer_id IS NULL OR c.id = p_customer_id)
    FOR UPDATE OF c
  LOOP
    v_ids := ARRAY[v_cust.id];
    IF v_shared_group IS NOT NULL THEN
      -- Dynamic, so this function also installs where SQL 84 (shop groups) is not run.
      EXECUTE 'SELECT array_agg(c.id) FROM public.customers c
               JOIN public.org_group_members m ON m.organization_id = c.organization_id AND m.group_id = $1
               WHERE c.deleted_at IS NULL
                 AND public.org_group_phone_key($2) IS NOT NULL
                 AND public.org_group_phone_key(c.phone) = public.org_group_phone_key($2)'
        INTO v_ids USING v_shared_group, v_cust.phone;
      IF v_ids IS NULL OR NOT (v_cust.id = ANY (v_ids)) THEN
        v_ids := array_append(coalesce(v_ids, '{}'::uuid[]), v_cust.id);
      END IF;
    END IF;

    SELECT
      coalesce(sum(h.points) FILTER (WHERE h.points > 0 AND h.created_at < v_cutoff
                                     AND h.transaction_type IN ('earned', 'adjusted')), 0),
      coalesce(sum(-h.points) FILTER (WHERE h.points < 0), 0)
    INTO v_old_earned, v_used
    FROM public.customer_points_history h
    WHERE h.customer_id = ANY (v_ids);

    v_expire := least(v_cust.balance, greatest(0, v_old_earned - v_used));
    IF v_expire > 0 THEN
      INSERT INTO public.customer_points_history (
        organization_id, customer_id, transaction_type, points, description, created_by
      ) VALUES (
        p_organization_id, v_cust.id, 'expired', -v_expire,
        format('Points expired (earned before %s, not used in %s)',
               to_char(v_cutoff AT TIME ZONE 'Asia/Kolkata', 'DD-Mon-YYYY'),
               CASE WHEN v_months > 0 THEN v_months || ' months' ELSE v_days || ' days' END),
        auth.uid()
      );
      UPDATE public.customers
         SET points_balance = greatest(0, coalesce(points_balance, 0) - v_expire)
       WHERE id = v_cust.id;
      v_customers := v_customers + 1;
      v_points := v_points + v_expire;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('customers', v_customers, 'points', v_points, 'cutoff', v_cutoff);
END;
$$;

REVOKE ALL ON FUNCTION public.expire_customer_points(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.expire_customer_points(uuid, uuid) TO authenticated;
