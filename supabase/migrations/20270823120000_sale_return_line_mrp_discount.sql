-- SQL 170: Sale Return lines keep their MRP, price before discount and Disc % (Dec 2026).
--
-- KS Footwear gives customers brand-wise discounts on the Sale Bill; the Sale Return screen now
-- shows MRP, Price, Disc % and Total like the Sale Bill, and these columns keep them so an
-- opened return shows the same. unit_price stays the price after discount (what the credit
-- note is worked out from), so no amount and no report changes.
-- Empty on old returns. Safe to run more than once.

ALTER TABLE public.sale_return_items
  ADD COLUMN IF NOT EXISTS mrp numeric,
  ADD COLUMN IF NOT EXISTS price_before_discount numeric,
  ADD COLUMN IF NOT EXISTS discount_percent numeric;

COMMENT ON COLUMN public.sale_return_items.mrp IS 'MRP of the returned barcode (display only).';
COMMENT ON COLUMN public.sale_return_items.price_before_discount IS 'Rate before the line discount; unit_price is after it.';
COMMENT ON COLUMN public.sale_return_items.discount_percent IS 'Line Disc % (customer brand-wise discount or as billed).';

NOTIFY pgrst, 'reload schema';
