-- Loyalty points: a bill can never use more points than the customer has (Dec 2026).
--
-- PRCW bill POS/26-27/72 used 1,100 points when the customer had 800. The app capped the box
-- when typing, but some save paths did not check the balance again, and the redeem step
-- (apply_customer_points) only floors the balance at 0, so the extra 300 points' discount went
-- through.
--
-- This trigger checks every bill as it is written (POS, Sales Invoice, held bill resumed,
-- edit): the points on the bill (points_redeemed_amount / the shop's point value) may not be
-- more than the customer's balance now plus what this same bill already used. If it is, the
-- bill is not saved and the cashier sees the message. It only runs when the points on the bill
-- go up or the bill moves to another customer, so old bills can still be edited and cancelled.
--
-- Safe to run more than once.

CREATE OR REPLACE FUNCTION public.sales_points_within_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amount numeric := coalesce(NEW.points_redeemed_amount, 0);
  v_point_value numeric;
  v_wanted numeric;
  v_already numeric := 0;
  v_balance numeric;
BEGIN
  IF NEW.customer_id IS NULL OR v_amount <= 0.005 THEN
    RETURN NEW;
  END IF;
  IF coalesce(NEW.is_cancelled, false) OR NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  -- Edit with the same customer and no more points than before: nothing new to check.
  IF TG_OP = 'UPDATE'
     AND OLD.customer_id IS NOT DISTINCT FROM NEW.customer_id
     AND v_amount <= coalesce(OLD.points_redeemed_amount, 0) + 0.005 THEN
    RETURN NEW;
  END IF;

  SELECT coalesce(nullif(s.sale_settings::jsonb ->> 'points_redemption_value', '')::numeric, 1)
    INTO v_point_value
  FROM public.settings s
  WHERE s.organization_id = NEW.organization_id;
  v_point_value := coalesce(nullif(v_point_value, 0), 1);
  v_wanted := round(v_amount / v_point_value);
  IF v_wanted <= 0 THEN
    RETURN NEW;
  END IF;

  -- Points this same bill already took from this customer (redeem + redeem corrections).
  IF TG_OP = 'UPDATE' THEN
    SELECT greatest(0, -coalesce(sum(h.points), 0)) INTO v_already
    FROM public.customer_points_history h
    WHERE h.sale_id = NEW.id
      AND h.customer_id = NEW.customer_id
      AND (h.transaction_type = 'redeemed'
           OR (h.transaction_type = 'adjusted' AND h.description LIKE 'Redeem correction%'));
  END IF;

  SELECT coalesce(c.points_balance, 0) INTO v_balance
  FROM public.customers c
  WHERE c.id = NEW.customer_id;

  IF v_wanted - v_already > coalesce(v_balance, 0) + 0.5 THEN
    RAISE EXCEPTION 'Not enough points: this customer has only % points to use on this bill, but the bill uses %. Lower the points and save again.',
      floor(coalesce(v_balance, 0) + v_already), v_wanted
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sales_points_within_balance() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sales_points_within_balance ON public.sales;
CREATE TRIGGER trg_sales_points_within_balance
BEFORE INSERT OR UPDATE OF points_redeemed_amount, customer_id ON public.sales
FOR EACH ROW
EXECUTE FUNCTION public.sales_points_within_balance();

-- Checks (read-only) after running:
--   SELECT tgname FROM pg_trigger WHERE tgname = 'trg_sales_points_within_balance';
--   -- expect one row
