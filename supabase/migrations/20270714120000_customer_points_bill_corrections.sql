-- Loyalty points follow the bill (Patel R Choice review, Nov 2026).
--
-- Points were written once, when a bill was first saved. Afterwards nothing corrected them:
--   - a bill cancelled or deleted kept the points it earned, and points used on it were lost;
--   - a bill edited to a smaller amount kept the points of the old amount.
--
-- sync_customer_points_for_sale brings a bill's points to the figures it should have now, by
-- writing "adjusted" rows for the difference (history is never edited or deleted):
--     earned   = points the bill should have earned
--     redeemed = points used on the bill
-- A trigger on sales calls it with 0 / 0 when a bill is cancelled or deleted, and puts the
-- bill's own figures back when it is restored. The app calls it after a bill is edited, and
-- after goods of the bill are returned (step "return": the bill then earns on what was kept).
--
-- The rows it writes start with "Earn correction" / "Redeem correction", which is how it knows
-- its own rows. The balance never goes below 0 (points already spent cannot be taken back).
-- Safe to run more than once.

CREATE OR REPLACE FUNCTION public.sync_customer_points_for_sale(
  p_organization_id uuid,
  p_sale_id uuid,
  p_customer_id uuid,
  p_earned numeric,
  p_redeemed numeric,
  p_reason text DEFAULT 'bill edited',
  p_step text DEFAULT 'edit'          -- 'edit' | 'return' | 'void' | 'restore'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_step text := CASE WHEN p_step IN ('void', 'restore', 'return') THEN p_step ELSE 'edit' END;
  v_balance numeric;
  v_cur_earned numeric;
  v_cur_redeemed numeric;
  v_base_earned numeric;
  v_base_redeemed numeric;
  v_target_earned numeric;
  v_target_redeemed numeric;
  v_d_earned numeric;
  v_d_redeemed numeric;
  v_new_balance numeric;
BEGIN
  IF p_sale_id IS NULL OR p_customer_id IS NULL THEN
    RETURN jsonb_build_object('earned_change', 0, 'redeemed_change', 0);
  END IF;

  SELECT coalesce(points_balance, 0) INTO v_balance
  FROM customers
  WHERE id = p_customer_id AND organization_id = p_organization_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('earned_change', 0, 'redeemed_change', 0, 'reason', 'customer not found');
  END IF;

  -- What the bill holds now, and what it held before any cancel / restore step.
  SELECT
    coalesce(sum(h.points) FILTER (WHERE h.transaction_type = 'earned'
               OR (h.transaction_type = 'adjusted' AND h.description LIKE 'Earn correction%')), 0),
    coalesce(-sum(h.points) FILTER (WHERE h.transaction_type = 'redeemed'
               OR (h.transaction_type = 'adjusted' AND h.description LIKE 'Redeem correction%')), 0),
    coalesce(sum(h.points) FILTER (WHERE h.transaction_type = 'earned'
               OR (h.transaction_type = 'adjusted' AND h.description LIKE 'Earn correction%'
                   AND h.description NOT LIKE 'Earn correction (void)%'
                   AND h.description NOT LIKE 'Earn correction (restore)%')), 0),
    coalesce(-sum(h.points) FILTER (WHERE h.transaction_type = 'redeemed'
               OR (h.transaction_type = 'adjusted' AND h.description LIKE 'Redeem correction%'
                   AND h.description NOT LIKE 'Redeem correction (void)%'
                   AND h.description NOT LIKE 'Redeem correction (restore)%')), 0)
  INTO v_cur_earned, v_cur_redeemed, v_base_earned, v_base_redeemed
  FROM customer_points_history h
  WHERE h.customer_id = p_customer_id AND h.sale_id = p_sale_id;

  IF v_step = 'void' THEN
    v_target_earned := 0;
    v_target_redeemed := 0;
  ELSIF v_step = 'restore' THEN
    v_target_earned := greatest(0, v_base_earned);
    v_target_redeemed := greatest(0, v_base_redeemed);
  ELSIF v_step = 'return' THEN
    -- Goods of the bill came back (or a return was deleted): the bill earns what its amount
    -- less returns earns. Points used on it are not touched, and a bill that never earned
    -- points (credit bill, a bill from before the scheme) does not start earning here.
    v_target_redeemed := v_cur_redeemed;
    IF EXISTS (SELECT 1 FROM customer_points_history h
               WHERE h.customer_id = p_customer_id AND h.sale_id = p_sale_id AND h.transaction_type = 'earned') THEN
      v_target_earned := greatest(0, coalesce(p_earned, v_cur_earned));
    ELSE
      v_target_earned := v_cur_earned;
    END IF;
  ELSE
    v_target_earned := greatest(0, coalesce(p_earned, 0));
    v_target_redeemed := greatest(0, coalesce(p_redeemed, 0));
  END IF;

  v_d_earned := v_target_earned - v_cur_earned;
  v_d_redeemed := v_target_redeemed - v_cur_redeemed;
  IF v_d_earned = 0 AND v_d_redeemed = 0 THEN
    RETURN jsonb_build_object('earned_change', 0, 'redeemed_change', 0, 'balance', v_balance);
  END IF;

  IF v_d_earned <> 0 THEN
    INSERT INTO customer_points_history (
      organization_id, customer_id, sale_id, transaction_type, points, description, created_by
    ) VALUES (
      p_organization_id, p_customer_id, p_sale_id, 'adjusted', v_d_earned,
      format('Earn correction (%s): %s', v_step, coalesce(nullif(btrim(p_reason), ''), 'bill changed')),
      auth.uid()
    );
  END IF;
  IF v_d_redeemed <> 0 THEN
    INSERT INTO customer_points_history (
      organization_id, customer_id, sale_id, transaction_type, points, description, created_by
    ) VALUES (
      p_organization_id, p_customer_id, p_sale_id, 'adjusted', -v_d_redeemed,
      format('Redeem correction (%s): %s', v_step, coalesce(nullif(btrim(p_reason), ''), 'bill changed')),
      auth.uid()
    );
  END IF;

  UPDATE customers
     SET points_balance = greatest(0, coalesce(points_balance, 0) + v_d_earned - v_d_redeemed),
         total_points_earned = greatest(0, coalesce(total_points_earned, 0) + v_d_earned),
         points_redeemed = greatest(0, coalesce(points_redeemed, 0) + v_d_redeemed)
   WHERE id = p_customer_id AND organization_id = p_organization_id
  RETURNING points_balance INTO v_new_balance;

  RETURN jsonb_build_object('earned_change', v_d_earned, 'redeemed_change', v_d_redeemed, 'balance', v_new_balance);
END;
$$;

REVOKE ALL ON FUNCTION public.sync_customer_points_for_sale(uuid, uuid, uuid, numeric, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_customer_points_for_sale(uuid, uuid, uuid, numeric, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sync_customer_points_for_sale(uuid, uuid, uuid, numeric, numeric, text, text) TO service_role;

-- A bill cancelled or deleted gives back the points used on it and loses the points it earned;
-- a bill restored gets its own figures back. Runs for every way a bill is cancelled / deleted.
CREATE OR REPLACE FUNCTION public.sales_points_follow_bill_state()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_was_void boolean := coalesce(OLD.is_cancelled, false) OR OLD.deleted_at IS NOT NULL;
  v_is_void boolean := coalesce(NEW.is_cancelled, false) OR NEW.deleted_at IS NOT NULL;
BEGIN
  IF v_was_void = v_is_void OR NEW.customer_id IS NULL THEN
    RETURN NEW;
  END IF;
  -- Only bills that have points rows (most have none): no work, no customer lock, otherwise.
  IF NOT EXISTS (
    SELECT 1 FROM public.customer_points_history h
    WHERE h.sale_id = NEW.id AND h.customer_id = NEW.customer_id
  ) THEN
    RETURN NEW;
  END IF;
  PERFORM public.sync_customer_points_for_sale(
    NEW.organization_id, NEW.id, NEW.customer_id, 0, 0,
    CASE WHEN v_is_void
         THEN CASE WHEN coalesce(NEW.is_cancelled, false) THEN 'bill cancelled' ELSE 'bill deleted' END
         ELSE 'bill restored' END || ' ' || coalesce(NEW.sale_number, ''),
    CASE WHEN v_is_void THEN 'void' ELSE 'restore' END
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Points must never stop a bill from being cancelled, deleted or restored.
  RAISE WARNING 'sales_points_follow_bill_state: % (sale %)', SQLERRM, NEW.id;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sales_points_follow_bill_state() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sales_points_follow_bill_state ON public.sales;
CREATE TRIGGER trg_sales_points_follow_bill_state
AFTER UPDATE OF is_cancelled, deleted_at ON public.sales
FOR EACH ROW
EXECUTE FUNCTION public.sales_points_follow_bill_state();
