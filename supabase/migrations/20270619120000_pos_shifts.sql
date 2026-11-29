-- SQL 82 — Supermarket phase 2, step 4 (Nov 2026): counter shifts.
--
-- A cashier opens a shift on a counter (the counter is picked once per computer) with the cash
-- in the drawer, bills on it, and closes it with a cash count. Each POS bill made during the shift
-- carries the shift and the counter. Safe to run more than once.
--
-- pos_shifts: one row per shift.
-- * status: open | closed. One open shift per counter, and one per cashier, at a time.
-- * opening_cash: cash in the drawer at the start (float).
-- * closing_cash: cash counted at the close; expected_cash: what the app worked out
--   (opening + cash taken on the shift's bills); difference = closing − expected (minus = short).
-- * totals: the shift's figures when it was closed (bills, cash / UPI / card / credit, discount).
-- * denominations: the note count, e.g. {"500": 12, "200": 5, "coins": 37}.
-- A closed shift does not change any more. A cashier closes their own shift; the owner or a
-- manager can close anyone's (e.g. a shift left open).
-- sales.pos_shift_id / sales.pos_counter: the shift and counter of a POS bill. The counter is
-- copied from the shift by the database, and a shift of another shop is never kept on a bill.

CREATE TABLE IF NOT EXISTS public.pos_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  counter_name text NOT NULL CHECK (length(btrim(counter_name)) > 0),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  cashier_name text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opened_at timestamptz NOT NULL DEFAULT now(),
  opening_cash numeric(14, 2) NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
  closed_at timestamptz,
  closed_by uuid,
  closing_cash numeric(14, 2) CHECK (closing_cash IS NULL OR closing_cash >= 0),
  expected_cash numeric(14, 2),
  difference numeric(14, 2),
  totals jsonb,
  denominations jsonb,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS pos_shifts_one_open_per_counter
  ON public.pos_shifts (organization_id, lower(btrim(counter_name)))
  WHERE status = 'open';
CREATE UNIQUE INDEX IF NOT EXISTS pos_shifts_one_open_per_cashier
  ON public.pos_shifts (organization_id, user_id)
  WHERE status = 'open';
CREATE INDEX IF NOT EXISTS pos_shifts_org_opened_idx
  ON public.pos_shifts (organization_id, opened_at DESC);

CREATE OR REPLACE FUNCTION public.pos_shifts_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    NEW.status := 'open';
    NEW.opened_at := now();
    NEW.closed_at := NULL;
    NEW.closed_by := NULL;
    NEW.closing_cash := NULL;
    NEW.expected_cash := NULL;
    NEW.difference := NULL;
    NEW.counter_name := btrim(NEW.counter_name);
    RETURN NEW;
  END IF;

  IF OLD.status = 'closed' THEN
    RAISE EXCEPTION 'This shift is already closed' USING ERRCODE = 'P0001';
  END IF;
  -- Who, where and the start of a shift do not change.
  NEW.organization_id := OLD.organization_id;
  NEW.user_id := OLD.user_id;
  NEW.counter_name := OLD.counter_name;
  NEW.opened_at := OLD.opened_at;
  NEW.opening_cash := OLD.opening_cash;
  NEW.created_at := OLD.created_at;
  IF NEW.status = 'closed' THEN
    IF NEW.closing_cash IS NULL THEN
      RAISE EXCEPTION 'Count the cash to close the shift' USING ERRCODE = 'P0001';
    END IF;
    NEW.closed_at := now();
    NEW.closed_by := auth.uid();
    IF NEW.expected_cash IS NOT NULL THEN
      NEW.difference := round(NEW.closing_cash - NEW.expected_cash, 2);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS pos_shifts_guard ON public.pos_shifts;
CREATE TRIGGER pos_shifts_guard
  BEFORE INSERT OR UPDATE ON public.pos_shifts
  FOR EACH ROW EXECUTE FUNCTION public.pos_shifts_guard();

ALTER TABLE public.pos_shifts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pos_shifts_select ON public.pos_shifts;
CREATE POLICY pos_shifts_select ON public.pos_shifts
  FOR SELECT TO authenticated
  USING (organization_id IN (SELECT public.get_user_organization_ids(auth.uid())));

DROP POLICY IF EXISTS pos_shifts_insert ON public.pos_shifts;
CREATE POLICY pos_shifts_insert ON public.pos_shifts
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id IN (SELECT public.get_user_organization_ids(auth.uid()))
    AND user_id = auth.uid()
  );

DROP POLICY IF EXISTS pos_shifts_update ON public.pos_shifts;
CREATE POLICY pos_shifts_update ON public.pos_shifts
  FOR UPDATE TO authenticated
  USING (
    organization_id IN (SELECT public.get_user_organization_ids(auth.uid()))
    AND (
      user_id = auth.uid()
      OR public.has_org_role(auth.uid(), organization_id, 'admin')
      OR public.has_org_role(auth.uid(), organization_id, 'manager')
    )
  )
  WITH CHECK (organization_id IN (SELECT public.get_user_organization_ids(auth.uid())));

-- Shifts are kept for the report: no delete from the app.
DROP POLICY IF EXISTS pos_shifts_delete ON public.pos_shifts;

GRANT SELECT, INSERT, UPDATE ON public.pos_shifts TO authenticated;

-- The shift and counter on each POS bill.
ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS pos_shift_id uuid REFERENCES public.pos_shifts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pos_counter text;

CREATE INDEX IF NOT EXISTS sales_pos_shift_idx
  ON public.sales (pos_shift_id)
  WHERE pos_shift_id IS NOT NULL;

-- The counter comes from the shift; a shift of another shop is dropped (the bill still saves).
CREATE OR REPLACE FUNCTION public.sales_pos_shift_fill()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_counter text;
BEGIN
  IF NEW.pos_shift_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT s.counter_name INTO v_counter
    FROM public.pos_shifts s
   WHERE s.id = NEW.pos_shift_id
     AND s.organization_id = NEW.organization_id;
  IF NOT FOUND THEN
    NEW.pos_shift_id := NULL;
    NEW.pos_counter := NULL;
  ELSE
    NEW.pos_counter := v_counter;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sales_pos_shift_fill() FROM PUBLIC;

DROP TRIGGER IF EXISTS sales_pos_shift_fill ON public.sales;
CREATE TRIGGER sales_pos_shift_fill
  BEFORE INSERT OR UPDATE OF pos_shift_id ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.sales_pos_shift_fill();

-- Checks (read-only) after running:
--   SELECT count(*) FROM public.pos_shifts;
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'sales' AND column_name IN ('pos_shift_id', 'pos_counter');
