-- SQL 142 (Dec 2026): Accounts → Loans & EMI.
-- A business loan (lender, amount, rate, tenure, EMI) and the payments made on it.
-- The money side is posted as ordinary vouchers + journals (voucher_entries reference_type
-- 'third_party' / journal 'ThirdPartyVoucher'), so the bank ledger, Day Book, cash tally and
-- GL reports show every loan entry with no other change. These tables only hold the loan
-- terms and which voucher paid which EMI (with its principal / interest split).
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lender_name text NOT NULL,
  loan_name text NOT NULL,
  loan_account_id uuid NOT NULL REFERENCES public.chart_of_accounts(id),
  interest_account_id uuid REFERENCES public.chart_of_accounts(id),
  cash_bank_account_id uuid REFERENCES public.chart_of_accounts(id),
  principal numeric(14,2) NOT NULL CHECK (principal > 0),
  interest_rate numeric(6,3) NOT NULL DEFAULT 0 CHECK (interest_rate >= 0),
  interest_method text NOT NULL DEFAULT 'reducing' CHECK (interest_method IN ('reducing', 'flat')),
  tenure_months integer NOT NULL CHECK (tenure_months BETWEEN 1 AND 600),
  emi_amount numeric(14,2) NOT NULL CHECK (emi_amount > 0),
  disbursed_on date NOT NULL,
  first_emi_date date NOT NULL,
  processing_fee numeric(14,2) NOT NULL DEFAULT 0 CHECK (processing_fee >= 0),
  account_number text,
  disbursal_voucher_id uuid REFERENCES public.voucher_entries(id) ON DELETE SET NULL,
  -- Loan taken before EzzyERP: no "loan received" entry (its opening balance is on the ledger).
  opening_loan boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  closed_on date,
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_loans_org_active
  ON public.loans (organization_id, status)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.loan_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  loan_id uuid NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('emi', 'part_payment', 'closure')),
  installment_no integer CHECK (installment_no IS NULL OR installment_no > 0),
  due_date date,
  paid_on date NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  principal_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (principal_amount >= 0),
  interest_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (interest_amount >= 0),
  cash_bank_account_id uuid REFERENCES public.chart_of_accounts(id),
  voucher_id uuid REFERENCES public.voucher_entries(id) ON DELETE SET NULL,
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT loan_payments_split_matches CHECK (abs(amount - (principal_amount + interest_amount)) < 0.01),
  CONSTRAINT loan_payments_emi_has_number CHECK (kind <> 'emi' OR installment_no IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_loan_payments_loan
  ON public.loan_payments (loan_id, paid_on)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_loan_payments_voucher
  ON public.loan_payments (voucher_id)
  WHERE voucher_id IS NOT NULL;
-- One payment per EMI number (an undone payment frees the number).
CREATE UNIQUE INDEX IF NOT EXISTS uq_loan_payments_emi_once
  ON public.loan_payments (loan_id, installment_no)
  WHERE kind = 'emi' AND deleted_at IS NULL;

ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_payments ENABLE ROW LEVEL SECURITY;

-- Members of the shop can see its loans; admins and managers add, pay and change them.
DROP POLICY IF EXISTS "Org members can view loans" ON public.loans;
CREATE POLICY "Org members can view loans"
  ON public.loans FOR SELECT
  USING (organization_id IN (SELECT public.get_user_organization_ids((select auth.uid()))));

DROP POLICY IF EXISTS "Admins and managers can add loans" ON public.loans;
CREATE POLICY "Admins and managers can add loans"
  ON public.loans FOR INSERT
  WITH CHECK (
    public.user_belongs_to_org((select auth.uid()), organization_id)
    AND (
      public.has_org_role((select auth.uid()), organization_id, 'admin'::public.app_role)
      OR public.has_org_role((select auth.uid()), organization_id, 'manager'::public.app_role)
    )
  );

DROP POLICY IF EXISTS "Admins and managers can update loans" ON public.loans;
CREATE POLICY "Admins and managers can update loans"
  ON public.loans FOR UPDATE
  USING (
    public.user_belongs_to_org((select auth.uid()), organization_id)
    AND (
      public.has_org_role((select auth.uid()), organization_id, 'admin'::public.app_role)
      OR public.has_org_role((select auth.uid()), organization_id, 'manager'::public.app_role)
    )
  )
  WITH CHECK (
    public.user_belongs_to_org((select auth.uid()), organization_id)
    AND (
      public.has_org_role((select auth.uid()), organization_id, 'admin'::public.app_role)
      OR public.has_org_role((select auth.uid()), organization_id, 'manager'::public.app_role)
    )
  );

DROP POLICY IF EXISTS "Org members can view loan payments" ON public.loan_payments;
CREATE POLICY "Org members can view loan payments"
  ON public.loan_payments FOR SELECT
  USING (organization_id IN (SELECT public.get_user_organization_ids((select auth.uid()))));

DROP POLICY IF EXISTS "Admins and managers can add loan payments" ON public.loan_payments;
CREATE POLICY "Admins and managers can add loan payments"
  ON public.loan_payments FOR INSERT
  WITH CHECK (
    public.user_belongs_to_org((select auth.uid()), organization_id)
    AND (
      public.has_org_role((select auth.uid()), organization_id, 'admin'::public.app_role)
      OR public.has_org_role((select auth.uid()), organization_id, 'manager'::public.app_role)
    )
    AND EXISTS (SELECT 1 FROM public.loans l WHERE l.id = loan_id AND l.organization_id = loan_payments.organization_id)
  );

DROP POLICY IF EXISTS "Admins and managers can update loan payments" ON public.loan_payments;
CREATE POLICY "Admins and managers can update loan payments"
  ON public.loan_payments FOR UPDATE
  USING (
    public.user_belongs_to_org((select auth.uid()), organization_id)
    AND (
      public.has_org_role((select auth.uid()), organization_id, 'admin'::public.app_role)
      OR public.has_org_role((select auth.uid()), organization_id, 'manager'::public.app_role)
    )
  )
  WITH CHECK (
    public.user_belongs_to_org((select auth.uid()), organization_id)
    AND (
      public.has_org_role((select auth.uid()), organization_id, 'admin'::public.app_role)
      OR public.has_org_role((select auth.uid()), organization_id, 'manager'::public.app_role)
    )
  );

-- Rows are never hard-deleted from the app (deleted_at instead), so no DELETE grant.
GRANT SELECT, INSERT, UPDATE ON public.loans TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.loan_payments TO authenticated;

COMMENT ON TABLE public.loans IS 'Accounts → Loans & EMI: business loans (terms). Postings are vouchers + journals.';
COMMENT ON TABLE public.loan_payments IS 'Accounts → Loans & EMI: EMI / part payment / closure, with principal and interest split and the voucher that paid it.';

NOTIFY pgrst, 'reload schema';
