-- SQL 237: Post-dated cheques (PDC) from customers (Dec 2026).
--
-- A customer hands over a cheque dated later. It is kept here as "pending" and does NOT
-- change the customer's balance. On (or after) the cheque date the office clicks Clear on
-- Accounts → PDC Cheques: that opens Record Payments filled in (customer, amount, cheque
-- no. / date, bills oldest first) and saving the receipt posts it in the customer ledger.
-- The receipt number is then saved on the cheque (status "cleared").
-- Salesmen can add a PDC from the Field Sales app (source = 'field_app').
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.pdc_cheques (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  cheque_number TEXT NOT NULL,
  cheque_date DATE NOT NULL,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  bank_name TEXT,
  received_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'deposited', 'cleared', 'bounced', 'cancelled')),
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'office' CHECK (source IN ('office', 'field_app')),
  received_by_name TEXT,
  created_by UUID DEFAULT auth.uid(),
  deposited_at TIMESTAMPTZ,
  cleared_at TIMESTAMPTZ,
  cleared_voucher_number TEXT,
  bounced_at TIMESTAMPTZ,
  bounce_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.pdc_cheques IS
  'Post-dated customer cheques. Pending cheques do not change the ledger; Clear posts a normal receipt voucher (cleared_voucher_number).';

ALTER TABLE public.pdc_cheques ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view pdc cheques in their org" ON public.pdc_cheques;
CREATE POLICY "Users can view pdc cheques in their org"
ON public.pdc_cheques FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.get_user_organization_ids((select auth.uid()))));

DROP POLICY IF EXISTS "Users can insert pdc cheques in their org" ON public.pdc_cheques;
CREATE POLICY "Users can insert pdc cheques in their org"
ON public.pdc_cheques FOR INSERT TO authenticated
WITH CHECK (organization_id IN (SELECT public.get_user_organization_ids((select auth.uid()))));

DROP POLICY IF EXISTS "Users can update pdc cheques in their org" ON public.pdc_cheques;
CREATE POLICY "Users can update pdc cheques in their org"
ON public.pdc_cheques FOR UPDATE TO authenticated
USING (organization_id IN (SELECT public.get_user_organization_ids((select auth.uid()))));

DROP POLICY IF EXISTS "Users can delete pdc cheques in their org" ON public.pdc_cheques;
CREATE POLICY "Users can delete pdc cheques in their org"
ON public.pdc_cheques FOR DELETE TO authenticated
USING (organization_id IN (SELECT public.get_user_organization_ids((select auth.uid()))));

CREATE INDEX IF NOT EXISTS idx_pdc_cheques_org_status_date
  ON public.pdc_cheques (organization_id, status, cheque_date);
CREATE INDEX IF NOT EXISTS idx_pdc_cheques_customer
  ON public.pdc_cheques (customer_id, cheque_date);

CREATE OR REPLACE FUNCTION public.pdc_cheques_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pdc_cheques_updated_at ON public.pdc_cheques;
CREATE TRIGGER trg_pdc_cheques_updated_at
  BEFORE UPDATE ON public.pdc_cheques
  FOR EACH ROW EXECUTE FUNCTION public.pdc_cheques_touch_updated_at();

GRANT SELECT, INSERT, UPDATE, DELETE ON public.pdc_cheques TO authenticated;

NOTIFY pgrst, 'reload schema';
