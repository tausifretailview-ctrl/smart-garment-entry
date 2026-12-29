-- SQL 234: Cash on Delivery (COD) tag on bills.
-- A COD bill is saved like a credit bill (payment_method 'pay_later', nothing paid), with
-- is_cod = true. Ledgers, outstanding and Day Tally treat it as credit until the money is
-- collected with Record Payment, which saves the real mode (cash / UPI / card / bank).
-- Safe to run more than once.

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS is_cod boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.sales.is_cod IS
  'Cash on Delivery bill (Settings → Sale "Cash on Delivery option"). Pending until paid; payment_method shows how it was collected.';

-- Dashboards look up a shop's COD bills still to collect.
CREATE INDEX IF NOT EXISTS idx_sales_cod_open
  ON public.sales (organization_id, sale_date DESC)
  WHERE is_cod AND deleted_at IS NULL;

NOTIFY pgrst, 'reload schema';
