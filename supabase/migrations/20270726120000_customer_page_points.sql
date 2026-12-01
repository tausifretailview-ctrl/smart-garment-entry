-- Customer bill link: points on the page (Patel R Choice, Dec 2026).
--
-- The link in the WhatsApp bill message opens the customer's bill. The customer also wants to
-- see their points there, without logging in: the balance, what this bill earned or used, and
-- the shop's points rule.
--
-- customer_page_points(token) answers for the customer of that bill link only. The token is the
-- same private one the bill page already uses (customer_page_resolve_link finds the link), so
-- nothing is shown that the holder of the link could not already ask for. Read only: it changes
-- no data. A revoked or expired link, or a shop with points off, returns no figures.
-- Safe to run more than once.

CREATE OR REPLACE FUNCTION public.customer_page_points(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link public.customer_links;
  v_settings jsonb;
  v_customer_id uuid;
  v_balance numeric;
  v_total_earned numeric;
  v_total_used numeric;
  v_bill_earned numeric := 0;
  v_bill_used numeric := 0;
BEGIN
  IF coalesce(btrim(p_token), '') = '' THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  v_link := public.customer_page_resolve_link(p_token);
  IF v_link.id IS NULL
     OR v_link.revoked_at IS NOT NULL
     OR greatest(v_link.invoice_expires_at, v_link.engage_expires_at) < now() THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  SELECT s.sale_settings INTO v_settings
  FROM settings s
  WHERE s.organization_id = v_link.organization_id
  LIMIT 1;
  v_settings := coalesce(v_settings, '{}'::jsonb);
  IF jsonb_typeof(v_settings) <> 'object' OR v_settings->'enable_points_system' IS DISTINCT FROM 'true'::jsonb THEN
    RETURN jsonb_build_object('ok', true, 'enabled', false);
  END IF;

  -- The customer of the bill; a bill saved with only a mobile number is matched by that number.
  IF v_link.sale_id IS NOT NULL THEN
    SELECT sa.customer_id INTO v_customer_id
    FROM sales sa
    WHERE sa.id = v_link.sale_id AND sa.organization_id = v_link.organization_id;
  END IF;
  IF v_customer_id IS NULL AND length(coalesce(v_link.customer_phone_last10, '')) = 10 THEN
    SELECT c.id INTO v_customer_id
    FROM customers c
    WHERE c.organization_id = v_link.organization_id
      AND c.deleted_at IS NULL
      AND right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 10) = v_link.customer_phone_last10
    ORDER BY coalesce(c.points_balance, 0) DESC, c.created_at
    LIMIT 1;
  END IF;

  IF v_customer_id IS NOT NULL THEN
    SELECT coalesce(c.points_balance, 0), coalesce(c.total_points_earned, 0), coalesce(c.points_redeemed, 0)
      INTO v_balance, v_total_earned, v_total_used
    FROM customers c
    WHERE c.id = v_customer_id AND c.organization_id = v_link.organization_id AND c.deleted_at IS NULL;
    IF NOT FOUND THEN
      v_customer_id := NULL;
    END IF;
  END IF;

  IF v_customer_id IS NOT NULL AND v_link.sale_id IS NOT NULL THEN
    -- The same reading of a bill's rows as sync_customer_points_for_sale (corrections included).
    SELECT
      coalesce(sum(h.points) FILTER (WHERE h.transaction_type = 'earned'
                 OR (h.transaction_type = 'adjusted' AND h.description LIKE 'Earn correction%')), 0),
      coalesce(-sum(h.points) FILTER (WHERE h.transaction_type = 'redeemed'
                 OR (h.transaction_type = 'adjusted' AND h.description LIKE 'Redeem correction%')), 0)
      INTO v_bill_earned, v_bill_used
    FROM customer_points_history h
    WHERE h.customer_id = v_customer_id AND h.sale_id = v_link.sale_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'enabled', true,
    'has_customer', v_customer_id IS NOT NULL,
    'balance', greatest(0, coalesce(v_balance, 0)),
    'total_earned', greatest(0, coalesce(v_total_earned, 0)),
    'total_used', greatest(0, coalesce(v_total_used, 0)),
    'bill_earned', greatest(0, coalesce(v_bill_earned, 0)),
    'bill_used', greatest(0, coalesce(v_bill_used, 0)),
    -- Only the points keys of the shop's settings; the page works the rule out from them.
    'rules', jsonb_build_object(
      'points_ratio_amount', v_settings->'points_ratio_amount',
      'points_per_ratio', v_settings->'points_per_ratio',
      'min_purchase_for_points', v_settings->'min_purchase_for_points',
      'enable_points_redemption', v_settings->'enable_points_redemption',
      'points_redemption_value', v_settings->'points_redemption_value',
      'min_points_for_redemption', v_settings->'min_points_for_redemption',
      'max_redemption_percent', v_settings->'max_redemption_percent',
      'points_expiry_months', v_settings->'points_expiry_months',
      'no_points_on_discount', v_settings->'no_points_on_discount',
      'shop_earns_no_points', v_settings->'shop_earns_no_points'
    )
  );
EXCEPTION WHEN OTHERS THEN
  -- The bill page must open even when points cannot be read.
  RETURN jsonb_build_object('ok', false);
END;
$$;

REVOKE ALL ON FUNCTION public.customer_page_points(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.customer_page_points(text) TO anon, authenticated, service_role;
