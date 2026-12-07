-- SQL 163 — Review B22 (Dec 2026): opening balances for loans taken before EzzyERP.
--
-- A loan added with "Loan taken before EzzyERP" ticked made no entry at all, so its loan ledger
-- started at zero and the first EMI showed the loan as a negative liability on the Balance
-- Sheet. From this PR the app adds the balance owed as the ledger's opening balance when the loan
-- is saved. This adds the same row for opening loans saved before:
--   credit = the loan amount entered, as of the loan date, in the loan's ledger,
--   notes  = 'Loan taken before EzzyERP: <name> [loan:<id>]' (deleting the loan removes it).
--
-- Skipped: a ledger that already has any opening balance (for example one typed in Ledger
-- opening balances by hand), so no loan is counted twice. When two opening loans share one
-- ledger, only the first gets the row; add the other's balance in Ledger opening balances.
--
-- Changes data only. Safe to run more than once.
-- UNDO:
--   DELETE FROM public.ledger_opening_balances
--   WHERE notes LIKE 'Loan taken before EzzyERP:%[loan:%]';

INSERT INTO public.ledger_opening_balances (
  organization_id, account_id, as_of_date, debit_amount, credit_amount, notes
)
SELECT DISTINCT ON (l.organization_id, l.loan_account_id)
  l.organization_id,
  l.loan_account_id,
  l.disbursed_on,
  0,
  round(l.principal, 2),
  'Loan taken before EzzyERP: ' || l.loan_name || ' [loan:' || l.id || ']'
FROM public.loans l
WHERE l.opening_loan
  AND l.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.ledger_opening_balances b
    WHERE b.organization_id = l.organization_id
      AND b.account_id = l.loan_account_id
  )
ORDER BY l.organization_id, l.loan_account_id, l.created_at
ON CONFLICT (organization_id, account_id, as_of_date) DO NOTHING;
