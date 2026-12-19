-- WhatsApp for website only (Settings > WhatsApp, 19 Dec 2026).
-- When on, the shop's linked WhatsApp number only sends website order messages
-- (storefront-order-whatsapp). Bills, quotations, sale orders, receipts, pick lists,
-- owner day close and birthday/anniversary wishes are not sent from it.
-- Test messages and Inbox replies still work.
ALTER TABLE public.whatsapp_api_settings
  ADD COLUMN IF NOT EXISTS website_only boolean NOT NULL DEFAULT false;
