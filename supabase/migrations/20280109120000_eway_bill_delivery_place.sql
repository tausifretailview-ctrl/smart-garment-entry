-- SQL 225 — E-way bill print: Place of Delivery as sent (25 Dec 2026).
--
-- The town, PIN and state typed in the e-way bill window went to the government but were not
-- kept, so the print showed the customer's address instead. These columns keep what was sent.
-- Only adds empty columns: e-way bills made before stay as they are and print as before.
--
-- Safe to run more than once. Can run before or after the eway-bill function is deployed.
-- UNDO: ALTER TABLE public.eway_bills DROP COLUMN to_place, DROP COLUMN to_pin, DROP COLUMN to_state_code;

ALTER TABLE public.eway_bills ADD COLUMN IF NOT EXISTS to_place text;
ALTER TABLE public.eway_bills ADD COLUMN IF NOT EXISTS to_pin text;
ALTER TABLE public.eway_bills ADD COLUMN IF NOT EXISTS to_state_code text;

COMMENT ON COLUMN public.eway_bills.to_place IS 'Town the goods go to, as sent for the e-way bill';
COMMENT ON COLUMN public.eway_bills.to_pin IS 'PIN code the goods go to, as sent for the e-way bill';
COMMENT ON COLUMN public.eway_bills.to_state_code IS 'GST state code (2 digits) the goods go to, as sent for the e-way bill';

NOTIFY pgrst, 'reload schema';
