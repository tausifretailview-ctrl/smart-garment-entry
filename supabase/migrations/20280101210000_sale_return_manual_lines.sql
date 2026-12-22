-- SQL211: Sale Return manual lines (Dec 2026).
-- Wholesale shops give a customer a credit note for things that are not stock coming back,
-- e.g. a scheme, a payment (cash) discount, or an old product that is not on any sale bill,
-- with name, HSN, qty, rate and GST % typed by hand. They are kept on the return as a JSON
-- list; they are already included in gross_amount, gst_amount and net_amount (so in the
-- credit note), and never change stock. Safe to run more than once.
ALTER TABLE public.sale_returns
  ADD COLUMN IF NOT EXISTS manual_lines jsonb;

COMMENT ON COLUMN public.sale_returns.manual_lines IS
  'Hand-typed non-stock lines (scheme, payment discount, old product): [{id, description, hsn_code, qty, rate, gst_per, line_total}]. Included in the return totals.';

NOTIFY pgrst, 'reload schema';
