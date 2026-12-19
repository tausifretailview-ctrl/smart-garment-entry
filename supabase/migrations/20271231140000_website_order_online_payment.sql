-- SQL 200: website orders paid through the shop's own payment gateway (Razorpay / PhonePe PG)
-- (20 Dec 2026)
--
-- NPCI lets a website open Google Pay / PhonePe / Paytm with the amount only for a verified
-- (gateway-onboarded) merchant: a plain UPI ID gets "declined for security reasons" or
-- "exceeded the bank limit". So, for a shop with a gateway set up in Settings → Payments, the
-- website makes a payment link for every order (edge function storefront-payment-link). When the
-- gateway reports the payment (razorpay-webhook / phonepe-webhook), the order is marked paid
-- online and moves to Payment approved in Website → Order Book.
--
-- Safe to run more than once. Nothing else changes for bills' payment links.
--
-- UNDO: ALTER TABLE public.payment_links DROP COLUMN IF EXISTS website_order_id;
--       ALTER TABLE public.website_enquiries DROP COLUMN IF EXISTS online_paid_amount,
--         DROP COLUMN IF EXISTS online_paid_at, DROP COLUMN IF EXISTS online_payment_id;

ALTER TABLE public.payment_links
  ADD COLUMN IF NOT EXISTS website_order_id uuid REFERENCES public.website_enquiries(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS payment_links_website_order_idx
  ON public.payment_links (website_order_id)
  WHERE website_order_id IS NOT NULL;

COMMENT ON COLUMN public.payment_links.website_order_id IS
  'Website order (website_enquiries kind order) this gateway link collects for. No sale yet: the webhook marks the order paid instead of writing a receipt.';

ALTER TABLE public.website_enquiries
  ADD COLUMN IF NOT EXISTS online_paid_amount numeric(12,2),
  ADD COLUMN IF NOT EXISTS online_paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS online_payment_id text;

COMMENT ON COLUMN public.website_enquiries.online_paid_amount IS
  'Amount the payment gateway confirmed for this website order (Razorpay / PhonePe webhook).';

-- Check: both lines should say 1.
SELECT count(*) AS payment_links_has_website_order_id
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'payment_links' AND column_name = 'website_order_id'
UNION ALL
SELECT count(*)
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'website_enquiries' AND column_name = 'online_paid_amount';
