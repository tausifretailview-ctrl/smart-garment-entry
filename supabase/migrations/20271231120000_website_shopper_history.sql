-- SQL 198: Website shoppers are remembered, saved as customers, and can see their own orders.
--
-- What it does
--   * website_shoppers: one row per shopper per phone/computer (browser). The browser keeps a
--     long random key; only its SHA-256 is stored here. Holds the last name, mobile, address
--     and PIN the shopper typed at checkout, and the customer it was saved as.
--   * website_enquiries.shopper_id: the website orders placed from that browser.
--   * submit_public_storefront_order_v2(...): the website checkout. Saves the order exactly as
--     submit_public_storefront_order (SQL 190: stock check, stock hold, rate limit), then
--       - saves the shopper's details against the browser key, and
--       - finds the customer with the same mobile in Customer Master, or adds a new one
--         (name, mobile, address, PIN). An existing customer's details are never overwritten;
--         only a blank address / PIN is filled.
--   * get_public_storefront_shopper(slug, key): what "My orders" on the website shows. Only
--     the orders placed from this browser (not every order of the mobile number, because
--     anyone can type any mobile number at checkout), with the bill made from each order
--     (bill no, amount, paid, balance).
--
-- Safe to run more than once. Needs SQL 190 (website Order Book) first.
-- UNDO: DROP FUNCTION public.get_public_storefront_shopper(text, text);
--       DROP FUNCTION public.submit_public_storefront_order_v2(text, text, text, text, uuid, jsonb, jsonb);
--       ALTER TABLE public.website_enquiries DROP COLUMN shopper_id;
--       DROP TABLE public.website_shoppers;

CREATE TABLE IF NOT EXISTS public.website_shoppers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  key_hash text NOT NULL,
  customer_name text,
  phone text,
  address text,
  pincode text,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT website_shoppers_key_uniq UNIQUE (organization_id, key_hash)
);

COMMENT ON TABLE public.website_shoppers IS
  'Website shopper remembered on one browser (SHA-256 of the browser key). SQL 198.';

ALTER TABLE public.website_shoppers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS website_shoppers_shop_read ON public.website_shoppers;
CREATE POLICY website_shoppers_shop_read ON public.website_shoppers
  FOR SELECT TO authenticated
  USING (organization_id IN (SELECT public.get_user_organization_ids(auth.uid())));

CREATE INDEX IF NOT EXISTS website_shoppers_org_phone_idx ON public.website_shoppers (organization_id, phone);

ALTER TABLE public.website_enquiries
  ADD COLUMN IF NOT EXISTS shopper_id uuid REFERENCES public.website_shoppers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS website_enquiries_shopper_idx
  ON public.website_enquiries (shopper_id, created_at DESC)
  WHERE shopper_id IS NOT NULL;

-- ---------- website checkout that also remembers the shopper ----------
CREATE OR REPLACE FUNCTION public.submit_public_storefront_order_v2(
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
  v_org uuid;
  v_key text := btrim(coalesce(p_shopper ->> 'key', ''));
  v_hash text;
  v_name text := left(btrim(coalesce(p_customer_name, '')), 120);
  v_digits text := regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g');
  v_last10 text;
  v_phone text;
  v_address text := left(btrim(regexp_replace(coalesce(p_shopper ->> 'address', ''), '\s+', ' ', 'g')), 300);
  v_pin text := left(regexp_replace(coalesce(p_shopper ->> 'pincode', ''), '\D', '', 'g'), 6);
  v_customer uuid;
  v_shopper uuid;
BEGIN
  v_result := public.submit_public_storefront_order(
    p_slug, p_customer_name, p_customer_phone, p_message, p_product_id, p_lines
  );
  IF COALESCE((v_result ->> 'ok')::boolean, false) IS NOT TRUE THEN
    RETURN v_result;
  END IF;

  -- Order is saved. Remembering the shopper must never undo it.
  BEGIN
    v_order := nullif(v_result ->> 'id', '')::uuid;
    IF v_order IS NULL OR length(v_key) < 32 OR length(v_key) > 128 OR length(v_digits) < 10 THEN
      RETURN v_result;
    END IF;
    v_last10 := right(v_digits, 10);
    -- Indian mobiles are kept as 10 digits (as POS does); a foreign number keeps its country code.
    v_phone := CASE WHEN length(v_digits) > 12 THEN '+' || v_digits ELSE v_last10 END;
    v_hash := encode(sha256(convert_to(v_key, 'UTF8')), 'hex');

    SELECT e.organization_id INTO v_org FROM public.website_enquiries e WHERE e.id = v_order;
    IF v_org IS NULL THEN
      RETURN v_result;
    END IF;

    -- Customer Master: same mobile → that customer (most recently billed when several).
    SELECT c.id INTO v_customer
    FROM public.customers c
    WHERE c.organization_id = v_org
      AND c.deleted_at IS NULL
      AND c.phone LIKE '%' || v_last10
      AND right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 10) = v_last10
    ORDER BY (SELECT max(s.sale_date) FROM public.sales s WHERE s.customer_id = c.id AND s.deleted_at IS NULL) DESC NULLS LAST,
             c.created_at
    LIMIT 1;

    IF v_customer IS NULL THEN
      INSERT INTO public.customers (organization_id, customer_name, phone, address, print_pincode)
      VALUES (v_org, coalesce(nullif(v_name, ''), 'Website customer'), v_phone, nullif(v_address, ''), nullif(v_pin, ''))
      RETURNING id INTO v_customer;
    ELSE
      UPDATE public.customers c
      SET address = CASE WHEN nullif(btrim(coalesce(c.address, '')), '') IS NULL THEN nullif(v_address, '') ELSE c.address END,
          print_pincode = CASE WHEN nullif(btrim(coalesce(c.print_pincode, '')), '') IS NULL THEN nullif(v_pin, '') ELSE c.print_pincode END
      WHERE c.id = v_customer
        AND (nullif(btrim(coalesce(c.address, '')), '') IS NULL OR nullif(btrim(coalesce(c.print_pincode, '')), '') IS NULL);
    END IF;

    INSERT INTO public.website_shoppers AS ws (organization_id, key_hash, customer_name, phone, address, pincode, customer_id)
    VALUES (v_org, v_hash, nullif(v_name, ''), v_phone, nullif(v_address, ''), nullif(v_pin, ''), v_customer)
    ON CONFLICT (organization_id, key_hash) DO UPDATE
    SET customer_name = EXCLUDED.customer_name,
        phone = EXCLUDED.phone,
        address = EXCLUDED.address,
        pincode = EXCLUDED.pincode,
        customer_id = EXCLUDED.customer_id,
        last_seen_at = now()
    RETURNING ws.id INTO v_shopper;

    UPDATE public.website_enquiries
    SET shopper_id = v_shopper
    WHERE id = v_order AND shopper_id IS NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'website shopper not saved for order %: %', v_order, SQLERRM;
  END;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_storefront_order_v2(text, text, text, text, uuid, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_public_storefront_order_v2(text, text, text, text, uuid, jsonb, jsonb)
  TO anon, authenticated, service_role;

-- ---------- "My orders" on the website ----------
CREATE OR REPLACE FUNCTION public.get_public_storefront_shopper(p_slug text, p_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text := btrim(coalesce(p_key, ''));
  v_org uuid;
  v_shopper public.website_shoppers%ROWTYPE;
  v_orders jsonb;
  v_sub text;
  v_page_on boolean;
BEGIN
  IF length(v_key) < 32 OR length(v_key) > 128 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unknown_shopper');
  END IF;

  SELECT r.id INTO v_org FROM public.resolve_organization_by_public_slug(lower(trim(coalesce(p_slug, '')))) r;
  IF v_org IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'store_not_found');
  END IF;

  SELECT * INTO v_shopper
  FROM public.website_shoppers ws
  WHERE ws.organization_id = v_org
    AND ws.key_hash = encode(sha256(convert_to(v_key, 'UTF8')), 'hex');
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unknown_shopper');
  END IF;

  UPDATE public.website_shoppers SET last_seen_at = now()
  WHERE id = v_shopper.id AND last_seen_at < now() - interval '1 hour';

  SELECT coalesce(jsonb_agg(o ORDER BY o ->> 'created_at' DESC), '[]'::jsonb) INTO v_orders
  FROM (
    SELECT jsonb_build_object(
      'id', e.id,
      'created_at', e.created_at,
      'status', e.status,
      'message', e.message,
      'items', (
        SELECT coalesce(jsonb_agg(jsonb_build_object(
          'name', p.product_name,
          'size', pv.size,
          'colour', pv.color,
          'qty', (l ->> 'qty')::int
        )), '[]'::jsonb)
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(e.order_lines) = 'array' THEN e.order_lines ELSE '[]'::jsonb END
        ) l
        LEFT JOIN public.product_variants pv ON pv.id::text = l ->> 'variant_id'
        LEFT JOIN public.products p ON p.id::text = l ->> 'product_id'
      ),
      'bill', (
        SELECT jsonb_build_object(
          'number', s.sale_number,
          'date', s.sale_date,
          'amount', s.net_amount,
          'paid', s.paid_amount,
          'status', s.payment_status
        )
        FROM public.sales s
        WHERE s.id = e.sale_id AND s.organization_id = v_org AND s.deleted_at IS NULL
      )
    ) AS o
    FROM public.website_enquiries e
    WHERE e.organization_id = v_org
      AND e.shopper_id = v_shopper.id
      AND e.kind = 'order'
    ORDER BY e.created_at DESC
    LIMIT 50
  ) x;

  SELECT o.public_subdomain INTO v_sub FROM public.organizations o WHERE o.id = v_org;
  SELECT cps.enabled INTO v_page_on FROM public.customer_page_settings cps WHERE cps.organization_id = v_org;

  RETURN jsonb_build_object(
    'ok', true,
    'shopper', jsonb_build_object(
      'name', v_shopper.customer_name,
      'phone', v_shopper.phone,
      'address', v_shopper.address,
      'pincode', v_shopper.pincode
    ),
    'orders', v_orders,
    'app_subdomain', CASE WHEN v_page_on IS TRUE THEN nullif(btrim(coalesce(v_sub, '')), '') ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_storefront_shopper(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_storefront_shopper(text, text) TO anon, authenticated, service_role;
