-- SQL207: Purchase Return manual lines (Dec 2026).
-- Wholesale shops add lines that are not stock to a purchase return / debit note, e.g. a
-- scheme, a discount, or a CM given to a customer against the supplier, with name, HSN,
-- qty, rate and GST % typed by hand. They are kept on the return as a JSON list; they are
-- already included in gross_amount, gst_amount and net_amount, and never change stock.
-- Safe to run more than once.
ALTER TABLE public.purchase_returns
  ADD COLUMN IF NOT EXISTS manual_lines jsonb;

COMMENT ON COLUMN public.purchase_returns.manual_lines IS
  'Hand-typed non-stock lines (scheme, discount, CM): [{id, description, hsn_code, qty, rate, gst_per, line_total}]. Included in the return totals.';

NOTIFY pgrst, 'reload schema';
