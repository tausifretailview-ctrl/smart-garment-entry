-- SQL 230 (27 Dec 2026): a website order paid online counts as placed only after payment.
--
-- Before: "Place order & pay" saved the order as Booked (status new) first, so a shopper who
-- closed Razorpay without paying still had an order in Order Book holding stock.
-- Now the store saves it with submit_public_storefront_order_online: status 'awaiting_payment',
-- hold_until = now() + 30 minutes.
--   * Order Book, menu counts and the shopper's "My orders" leave it out; Website → Enquiries
--     lists it as "Payment not completed" so the shop can follow up (Move to Order Book / Close).
--   * It holds its sizes for 30 minutes only (website_order_reserved_qty below), so two shoppers
--     can't pay for the last piece; after that the stock is free again and the row stays hidden.
--   * Razorpay / PhonePe confirms (popup check or webhook) → Payment approved (contacted) and it
--     shows in Order Book with "Paid online ₹X", even if the shopper closed the browser.
-- UPI QR shops (no gateway) are unchanged: their orders are saved as Booked as before.
-- Safe to run more than once.
-- UNDO: DROP FUNCTION public.submit_public_storefront_order_online(text, text, text, text, uuid, jsonb, jsonb);
--       UPDATE public.website_enquiries SET status = 'closed' WHERE status = 'awaiting_payment';
--       then run 20271228120000_website_order_book.sql's website_order_reserved_qty again and put
--       the old status check back (new, contacted, converted, closed).

ALTER TABLE public.website_enquiries DROP CONSTRAINT IF EXISTS website_enquiries_status_chk;
ALTER TABLE public.website_enquiries
  ADD CONSTRAINT website_enquiries_status_chk
  CHECK (status IN ('new', 'contacted', 'converted', 'closed', 'awaiting_payment'));

DROP INDEX IF EXISTS public.website_enquiries_open_orders_idx;
CREATE INDEX IF NOT EXISTS website_enquiries_open_orders_idx
  ON public.website_enquiries (organization_id)
  WHERE kind = 'order' AND status IN ('new', 'contacted', 'awaiting_payment');

-- ---------- pieces of one size held by open website orders ----------
CREATE OR REPLACE FUNCTION public.website_order_reserved_qty(p_org uuid, p_variant uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(SUM(GREATEST(COALESCE((l ->> 'qty')::int, 0), 0)), 0)::int
  FROM public.website_enquiries e
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(e.order_lines) = 'array' THEN e.order_lines ELSE '[]'::jsonb END
  ) l
  WHERE e.organization_id = p_org
    AND e.kind = 'order'
    AND e.status IN ('new', 'contacted', 'awaiting_payment')
    AND (e.status <> 'awaiting_payment' OR e.hold_until > now())
    AND l ->> 'variant_id' = p_variant::text
    AND COALESCE((l ->> 'reserved')::boolean, true);
$$;

REVOKE ALL ON FUNCTION public.website_order_reserved_qty(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.website_order_reserved_qty(uuid, uuid) TO service_role;

-- ---------- "Place order & pay": saved, waiting for the gateway ----------
CREATE OR REPLACE FUNCTION public.submit_public_storefront_order_online(
  p_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_message text,
  p_product_id uuid,
  p_lines jsonb,
  p_shopper jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
  v_order uuid;
BEGIN
  -- Same checks, stock check and shopper memory as a normal website order.
  IF p_shopper IS NOT NULL THEN
    v_result := public.submit_public_storefront_order_v2(
      p_slug, p_customer_name, p_customer_phone, p_message, p_product_id, p_lines, p_shopper
    );
  ELSE
    v_result := public.submit_public_storefront_order(
      p_slug, p_customer_name, p_customer_phone, p_message, p_product_id, p_lines
    );
  END IF;
  IF COALESCE((v_result ->> 'ok')::boolean, false) IS NOT TRUE THEN
    RETURN v_result;
  END IF;

  v_order := nullif(v_result ->> 'id', '')::uuid;
  IF v_order IS NOT NULL THEN
    UPDATE public.website_enquiries
    SET status = 'awaiting_payment',
        hold_until = now() + interval '30 minutes'
    WHERE id = v_order
      AND kind = 'order'
      AND status = 'new';
  END IF;
  RETURN v_result || jsonb_build_object('awaiting_payment', v_order IS NOT NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_storefront_order_online(text, text, text, text, uuid, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_public_storefront_order_online(text, text, text, text, uuid, jsonb, jsonb) TO anon, authenticated;

-- Check: SELECT status, count(*) FROM public.website_enquiries WHERE kind = 'order' GROUP BY 1;
