-- SQL194: Purchase Return round off (Dec 2026).
-- The return's net_amount already includes the round off; this column keeps the round off
-- itself so the page and the print can show it. Safe to run more than once.
ALTER TABLE public.purchase_returns
  ADD COLUMN IF NOT EXISTS round_off numeric NOT NULL DEFAULT 0;

NOTIFY pgrst, 'reload schema';
