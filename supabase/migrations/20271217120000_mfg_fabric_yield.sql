-- SQL 180: Manufacturing fabric forecast: why a lot gave fewer pieces (Dec 2026).
-- One row per lot: the design card metres per piece the lot is judged by, and the reason the
-- cutter gave when the pieces cut were short of what the fabric should give.
-- Needs SQL 177. Run SQL 179 (process logins) before this one. Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.mfg_lot_yields (
  lot_id uuid PRIMARY KEY REFERENCES public.mfg_lots(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  std_per_piece numeric(12,3) NOT NULL DEFAULT 0 CHECK (std_per_piece >= 0),
  short_reason text,
  short_note text,
  reason_by uuid,
  reason_by_name text,
  reason_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mfg_lot_yields_org ON public.mfg_lot_yields (organization_id);

ALTER TABLE public.mfg_lot_yields ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mfg_lot_yields_select ON public.mfg_lot_yields;
CREATE POLICY mfg_lot_yields_select ON public.mfg_lot_yields FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.organization_members om
          WHERE om.organization_id = mfg_lot_yields.organization_id AND om.user_id = auth.uid()));

DROP POLICY IF EXISTS mfg_lot_yields_insert ON public.mfg_lot_yields;
CREATE POLICY mfg_lot_yields_insert ON public.mfg_lot_yields FOR INSERT TO authenticated WITH CHECK (
  EXISTS (SELECT 1 FROM public.organization_members om
          WHERE om.organization_id = mfg_lot_yields.organization_id AND om.user_id = auth.uid()));

DROP POLICY IF EXISTS mfg_lot_yields_update ON public.mfg_lot_yields;
CREATE POLICY mfg_lot_yields_update ON public.mfg_lot_yields FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.organization_members om
                 WHERE om.organization_id = mfg_lot_yields.organization_id AND om.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.organization_members om
                 WHERE om.organization_id = mfg_lot_yields.organization_id AND om.user_id = auth.uid()));

GRANT SELECT, INSERT, UPDATE ON public.mfg_lot_yields TO authenticated;

-- The shop always comes from the lot. The standard is fixed once cutting is saved; who gave
-- the reason and when are filled here, not by the screen.
CREATE OR REPLACE FUNCTION public._mfg_lot_yield_fill()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_status text;
BEGIN
  SELECT organization_id, status INTO v_org, v_status FROM public.mfg_lots WHERE id = NEW.lot_id;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'Lot not found';
  END IF;
  NEW.organization_id := v_org;
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' THEN
    NEW.created_at := OLD.created_at;
    IF v_status <> 'open' THEN
      NEW.std_per_piece := OLD.std_per_piece;
    END IF;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.short_reason IS DISTINCT FROM OLD.short_reason
     OR NEW.short_note IS DISTINCT FROM OLD.short_note THEN
    NEW.reason_by := CASE WHEN NEW.short_reason IS NULL THEN NULL ELSE auth.uid() END;
    NEW.reason_at := CASE WHEN NEW.short_reason IS NULL THEN NULL ELSE now() END;
  ELSE
    NEW.reason_by := OLD.reason_by;
    NEW.reason_at := OLD.reason_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS mfg_lot_yields_fill ON public.mfg_lot_yields;
CREATE TRIGGER mfg_lot_yields_fill BEFORE INSERT OR UPDATE ON public.mfg_lot_yields
  FOR EACH ROW EXECUTE FUNCTION public._mfg_lot_yield_fill();

-- Process logins (SQL 179): only the owner, a manager or a cutting login may write the reason.
-- (Runs after the trigger above: triggers fire in name order.)
DO $$
BEGIN
  IF to_regprocedure('public._mfg_guard_process()') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS mfg_lot_yields_process ON public.mfg_lot_yields;
    CREATE TRIGGER mfg_lot_yields_process BEFORE INSERT OR UPDATE ON public.mfg_lot_yields
      FOR EACH ROW EXECUTE FUNCTION public._mfg_guard_process('cutting');
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
