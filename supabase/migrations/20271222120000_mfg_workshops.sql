-- SQL 184: Manufacturing workshops, part 1 of 2 (Dec 2026).
-- Workshop Master (outside units that take fabric and give ready-made pieces), the workshop
-- book (fabric issued, used, returned or wasted, ready pieces received) and its helpers.
-- Needs SQL 177. Safe to run more than once. Run SQL 185 after this one.

CREATE TABLE IF NOT EXISTS public.mfg_workshops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  contact_person text,
  phone text,
  address text,
  gstin text,
  notes text,
  active boolean NOT NULL DEFAULT true,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS mfg_workshops_org_name_uq
  ON public.mfg_workshops (organization_id, lower(btrim(name)));

DROP TRIGGER IF EXISTS mfg_workshops_touch ON public.mfg_workshops;
CREATE TRIGGER mfg_workshops_touch BEFORE INSERT OR UPDATE ON public.mfg_workshops
  FOR EACH ROW EXECUTE FUNCTION public.mfg_touch_row();

-- entry_type: issue = fabric sent to the workshop, used = fabric that went into ready pieces,
-- return = fabric sent back to the shop, wastage = fabric wasted at the workshop,
-- ready = ready-made pieces received. qty is metres (pieces on ready rows). rate is per metre
-- (cost per piece on ready rows, prev_rate = purchase price of the piece before the receipt).
-- Rows are written only by the SQL 185 functions and never deleted. A wrong entry is cancelled.
CREATE TABLE IF NOT EXISTS public.mfg_workshop_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  workshop_id uuid NOT NULL REFERENCES public.mfg_workshops(id) ON DELETE RESTRICT,
  entry_type text NOT NULL CHECK (entry_type IN ('issue', 'used', 'return', 'wastage', 'ready')),
  entry_date date NOT NULL DEFAULT CURRENT_DATE,
  group_id uuid NOT NULL DEFAULT gen_random_uuid(),
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  qty numeric(12,3) NOT NULL CHECK (qty > 0),
  rate numeric(12,2) NOT NULL DEFAULT 0,
  job_rate numeric(12,2) NOT NULL DEFAULT 0,
  prev_rate numeric(12,2),
  challan_no text,
  notes text,
  cancelled_at timestamptz,
  cancelled_by uuid,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mfg_workshop_entries_ws_idx ON public.mfg_workshop_entries (workshop_id, variant_id);
CREATE INDEX IF NOT EXISTS mfg_workshop_entries_org_idx ON public.mfg_workshop_entries (organization_id, created_at DESC);

-- Owner or manager of the shop.
CREATE OR REPLACE FUNCTION public._mfg_ws_owner(p_org uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.organization_members m
                  WHERE m.organization_id = p_org AND m.user_id = auth.uid() AND m.role IN ('admin', 'manager'));
$$;

-- Row level security: shop members read the workshop list, the owner and managers change it.
-- Only the owner and managers read the workshop book, and nobody writes it directly.
DO $$
BEGIN
  ALTER TABLE public.mfg_workshops ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.mfg_workshop_entries ENABLE ROW LEVEL SECURITY;

  DROP POLICY IF EXISTS mfg_workshops_select ON public.mfg_workshops;
  CREATE POLICY mfg_workshops_select ON public.mfg_workshops FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.organization_members om
            WHERE om.organization_id = mfg_workshops.organization_id AND om.user_id = auth.uid()));

  DROP POLICY IF EXISTS mfg_workshops_write ON public.mfg_workshops;
  CREATE POLICY mfg_workshops_write ON public.mfg_workshops FOR ALL TO authenticated
    USING (public._mfg_ws_owner(organization_id)) WITH CHECK (public._mfg_ws_owner(organization_id));

  DROP POLICY IF EXISTS mfg_workshop_entries_select ON public.mfg_workshop_entries;
  CREATE POLICY mfg_workshop_entries_select ON public.mfg_workshop_entries FOR SELECT TO authenticated
    USING (public._mfg_ws_owner(organization_id));

  GRANT SELECT, INSERT, UPDATE, DELETE ON public.mfg_workshops TO authenticated;
  GRANT SELECT ON public.mfg_workshop_entries TO authenticated;
END;
$$;

-- Metres of one fabric still lying with a workshop.
CREATE OR REPLACE FUNCTION public._mfg_ws_balance(p_workshop_id uuid, p_variant_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(SUM(CASE WHEN entry_type = 'issue' THEN qty ELSE -qty END), 0)
    FROM public.mfg_workshop_entries
   WHERE workshop_id = p_workshop_id AND variant_id = p_variant_id
     AND entry_type <> 'ready' AND cancelled_at IS NULL;
$$;

-- Average rate per metre of the fabric a workshop was issued.
CREATE OR REPLACE FUNCTION public._mfg_ws_rate(p_workshop_id uuid, p_variant_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(ROUND(SUM(qty * rate) / NULLIF(SUM(qty), 0), 2), 0)
    FROM public.mfg_workshop_entries
   WHERE workshop_id = p_workshop_id AND variant_id = p_variant_id
     AND entry_type = 'issue' AND cancelled_at IS NULL;
$$;

-- Fabric out of the shop (p_meters below 0) or back into it (above 0). Loose fabric moves
-- stock by the metres. A roll leaves stock when no metres are left on it and comes back when
-- metres return. Gives the rate per metre of the fabric.
CREATE OR REPLACE FUNCTION public._mfg_ws_fabric_move(p_org uuid, p_variant_id uuid, p_meters numeric, p_ref uuid, p_note text)
RETURNS numeric
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v record;
  v_roll boolean;
  v_size numeric;
  v_used numeric;
  v_left numeric;
BEGIN
  SELECT pv.size, COALESCE(pv.stock_qty, 0) AS stock_qty,
         COALESCE(NULLIF(pv.pur_price, 0), p.default_pur_price, 0) AS rate
    INTO v
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
   WHERE pv.id = p_variant_id AND pv.organization_id = p_org AND pv.deleted_at IS NULL
     AND upper(COALESCE(p.uom, '')) = 'MTR'
   FOR UPDATE OF pv;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This is not an MTR fabric of this shop';
  END IF;
  v_roll := public._mfg_is_roll_size(v.size);
  v_used := public._mfg_variant_meters_used(p_variant_id);
  IF v_roll THEN
    v_size := btrim(v.size)::numeric;
  END IF;

  IF p_meters < 0 THEN
    v_left := CASE WHEN NOT v_roll THEN v.stock_qty
                   WHEN v.stock_qty > 0 THEN v_size * v.stock_qty - v_used ELSE 0 END;
    IF -p_meters > v_left + 0.0005 THEN
      RAISE EXCEPTION 'Only % m left on this fabric', round(GREATEST(v_left, 0), 2);
    END IF;
    INSERT INTO public.mfg_fabric_ledger (organization_id, variant_id, entry_type, meters, reason)
    VALUES (p_org, p_variant_id, 'issue', -p_meters, p_note);
    IF NOT v_roll THEN
      PERFORM public._mfg_move_variant_stock(p_variant_id, p_org, p_meters, p_ref, NULL, 'Manufacturing: ' || p_note);
    ELSIF v_left + p_meters <= 0.0005 THEN
      PERFORM public._mfg_move_variant_stock(p_variant_id, p_org, -v.stock_qty, p_ref, NULL, 'Manufacturing: roll used up, ' || p_note);
    END IF;
  ELSE
    IF v_roll AND v.stock_qty <= 0 THEN
      PERFORM public._mfg_move_variant_stock(p_variant_id, p_org, GREATEST(1, round(v_used / NULLIF(v_size, 0))),
                                             p_ref, NULL, 'Manufacturing: roll back in stock, ' || p_note);
    END IF;
    INSERT INTO public.mfg_fabric_ledger (organization_id, variant_id, entry_type, meters, reason)
    VALUES (p_org, p_variant_id, 'return', p_meters, p_note);
    IF NOT v_roll THEN
      PERFORM public._mfg_move_variant_stock(p_variant_id, p_org, p_meters, p_ref, NULL, 'Manufacturing: ' || p_note);
    END IF;
  END IF;
  RETURN v.rate;
END;
$$;

REVOKE ALL ON FUNCTION public._mfg_ws_fabric_move(uuid, uuid, numeric, uuid, text) FROM PUBLIC, anon, authenticated;

-- One row per workshop (variant_id empty) with its totals, and one row for every fabric the
-- workshop still holds. balance = issued - used - returned - wasted.
CREATE OR REPLACE FUNCTION public.get_mfg_workshop_stock(p_organization_id uuid)
RETURNS TABLE (
  workshop_id uuid, variant_id uuid, product_id uuid, product_name text, color text, size text, barcode text,
  issued numeric, used numeric, returned numeric, wasted numeric, balance numeric, balance_value numeric,
  ready numeric, ready_value numeric, job_amount numeric, last_date date
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH f AS (
    SELECT e.workshop_id, e.variant_id,
           SUM(CASE WHEN e.entry_type = 'issue' THEN e.qty ELSE 0 END) AS issued,
           SUM(CASE WHEN e.entry_type = 'used' THEN e.qty ELSE 0 END) AS used,
           SUM(CASE WHEN e.entry_type = 'return' THEN e.qty ELSE 0 END) AS returned,
           SUM(CASE WHEN e.entry_type = 'wastage' THEN e.qty ELSE 0 END) AS wasted,
           SUM(CASE e.entry_type WHEN 'issue' THEN e.qty WHEN 'ready' THEN 0 ELSE -e.qty END) AS balance,
           SUM(CASE e.entry_type WHEN 'issue' THEN e.qty WHEN 'ready' THEN 0 ELSE -e.qty END * e.rate) AS balance_value,
           SUM(CASE WHEN e.entry_type = 'ready' THEN e.qty ELSE 0 END) AS ready,
           SUM(CASE WHEN e.entry_type = 'ready' THEN e.qty * e.rate ELSE 0 END) AS ready_value,
           SUM(CASE WHEN e.entry_type = 'ready' THEN e.qty * e.job_rate ELSE 0 END) AS job_amount,
           MAX(e.entry_date) AS last_date
      FROM public.mfg_workshop_entries e
     WHERE e.organization_id = p_organization_id AND e.cancelled_at IS NULL
     GROUP BY e.workshop_id, e.variant_id
  )
  SELECT x.workshop_id, x.variant_id, x.product_id, x.product_name, x.color, x.size, x.barcode,
         x.issued, x.used, x.returned, x.wasted, x.balance, ROUND(x.balance_value, 2),
         x.ready, ROUND(x.ready_value, 2), ROUND(x.job_amount, 2), x.last_date
    FROM (
      SELECT f.workshop_id, NULL::uuid AS variant_id, NULL::uuid AS product_id, NULL::text AS product_name,
             NULL::text AS color, NULL::text AS size, NULL::text AS barcode,
             SUM(f.issued) AS issued, SUM(f.used) AS used, SUM(f.returned) AS returned, SUM(f.wasted) AS wasted,
             SUM(f.balance) AS balance, SUM(f.balance_value) AS balance_value, SUM(f.ready) AS ready,
             SUM(f.ready_value) AS ready_value, SUM(f.job_amount) AS job_amount, MAX(f.last_date) AS last_date
        FROM f
       GROUP BY f.workshop_id
      UNION ALL
      SELECT f.workshop_id, f.variant_id, pv.product_id, p.product_name, pv.color, pv.size, pv.barcode,
             f.issued, f.used, f.returned, f.wasted, f.balance, f.balance_value, f.ready,
             f.ready_value, f.job_amount, f.last_date
        FROM f
        JOIN public.product_variants pv ON pv.id = f.variant_id
        JOIN public.products p ON p.id = pv.product_id
       WHERE f.balance > 0.0005
    ) x
   ORDER BY x.workshop_id, CASE WHEN x.variant_id IS NULL THEN 0 ELSE 1 END, x.product_name, x.color, x.size;
$$;

GRANT EXECUTE ON FUNCTION public.get_mfg_workshop_stock(uuid) TO authenticated;
