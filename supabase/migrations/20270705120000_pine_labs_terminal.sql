-- SQL 92: Pine Labs card machine (Plutus Smart) — Cloud Based Integration.
--
-- POS sends the bill amount to the shop's Pine Labs machine; the customer pays by card / UPI on
-- the machine; POS reads the result and saves the bill as paid.
--
--   pine_labs_settings      per shop: on/off, test (UAT) or live, Merchant ID, Store ID, the
--                           machine's Client (POS) ID, more machines by counter. No secret here.
--   pine_labs_secrets       the Security Token Pine Labs gives the merchant. No app role can read
--                           it; only the pine-labs-terminal edge function (service role) does.
--   pine_labs_transactions  every attempt: amount, reference, status, and on success the payment
--                           mode, RRN, approval code and card number mask. Written only by the edge
--                           function; shop members can read them (tally / reconciliation).
--
-- Nothing changes for a shop until it switches the machine on in Settings → Payment.
-- Safe to run more than once.

-- 1. Settings ----------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.pine_labs_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  environment text NOT NULL DEFAULT 'uat' CHECK (environment IN ('uat', 'production')),
  merchant_id text,
  store_id text,
  client_id text,
  -- More machines in one shop: [{"name": "Counter 2", "client_id": "2166993"}]
  terminals jsonb NOT NULL DEFAULT '[]'::jsonb,
  auto_cancel_minutes integer NOT NULL DEFAULT 5 CHECK (auto_cancel_minutes BETWEEN 1 AND 60),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

ALTER TABLE public.pine_labs_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Shop members can view Pine Labs settings" ON public.pine_labs_settings;
CREATE POLICY "Shop members can view Pine Labs settings" ON public.pine_labs_settings
  FOR SELECT TO authenticated
  USING (organization_id IN (SELECT public.get_user_organization_ids((SELECT auth.uid()))));

DROP POLICY IF EXISTS "Shop admins can manage Pine Labs settings" ON public.pine_labs_settings;
CREATE POLICY "Shop admins can manage Pine Labs settings" ON public.pine_labs_settings
  FOR ALL TO authenticated
  USING (public.is_org_admin((SELECT auth.uid()), organization_id))
  WITH CHECK (public.is_org_admin((SELECT auth.uid()), organization_id));

REVOKE ALL ON public.pine_labs_settings FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.pine_labs_settings TO authenticated;

-- 2. Security Token (backend only) -----------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.pine_labs_secrets (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  security_token text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON public.pine_labs_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pine_labs_secrets TO service_role;
ALTER TABLE public.pine_labs_secrets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_only_pine_labs_secrets" ON public.pine_labs_secrets;
CREATE POLICY "service_role_only_pine_labs_secrets" ON public.pine_labs_secrets
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Shop admins save the token through this function; it can never be read back.
-- NULL = leave unchanged, '' = clear.
CREATE OR REPLACE FUNCTION public.save_pine_labs_token(p_organization_id uuid, p_security_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_org_admin(auth.uid(), p_organization_id) THEN
    RAISE EXCEPTION 'Only a shop admin can save the Pine Labs token' USING ERRCODE = '42501';
  END IF;
  IF p_security_token IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.pine_labs_secrets AS s (organization_id, security_token)
  VALUES (p_organization_id, nullif(btrim(p_security_token), ''))
  ON CONFLICT (organization_id) DO UPDATE
    SET security_token = nullif(btrim(p_security_token), ''), updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.save_pine_labs_token(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_pine_labs_token(uuid, text) TO authenticated;

-- True when a token is saved (never the value).
CREATE OR REPLACE FUNCTION public.pine_labs_token_saved(p_organization_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE user_id = auth.uid() AND organization_id = p_organization_id
  ) THEN
    RAISE EXCEPTION 'Not a member of this shop' USING ERRCODE = '42501';
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.pine_labs_secrets
    WHERE organization_id = p_organization_id AND coalesce(security_token, '') <> ''
  );
END;
$$;

REVOKE ALL ON FUNCTION public.pine_labs_token_saved(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pine_labs_token_saved(uuid) TO authenticated;

-- 3. Payment attempts --------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.pine_labs_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  transaction_number text NOT NULL,
  sequence_number integer NOT NULL DEFAULT 1,
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  requested_mode text NOT NULL CHECK (requested_mode IN ('card', 'upi', 'any')),
  environment text NOT NULL CHECK (environment IN ('uat', 'production')),
  store_id text,
  client_id text,
  counter_name text,
  ptrn bigint,
  status text NOT NULL DEFAULT 'created'
    CHECK (status IN ('created', 'pending', 'approved', 'failed', 'cancelled')),
  response_code integer,
  response_message text,
  payment_mode text,
  rrn text,
  approval_code text,
  tid text,
  mid text,
  card_number text,
  card_type text,
  invoice_number text,
  batch_number text,
  acquirer_name text,
  transaction_data jsonb,
  sale_id uuid REFERENCES public.sales(id) ON DELETE SET NULL,
  sale_number text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, transaction_number, sequence_number)
);

CREATE INDEX IF NOT EXISTS idx_pine_labs_txn_org_created ON public.pine_labs_transactions (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pine_labs_txn_sale ON public.pine_labs_transactions (sale_id) WHERE sale_id IS NOT NULL;

ALTER TABLE public.pine_labs_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Shop members can view Pine Labs payments" ON public.pine_labs_transactions;
CREATE POLICY "Shop members can view Pine Labs payments" ON public.pine_labs_transactions
  FOR SELECT TO authenticated
  USING (organization_id IN (SELECT public.get_user_organization_ids((SELECT auth.uid()))));

-- Rows are written by the edge function (service role); the app only reads them.
REVOKE ALL ON public.pine_labs_transactions FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.pine_labs_transactions FROM authenticated;
GRANT SELECT ON public.pine_labs_transactions TO authenticated;
GRANT ALL ON public.pine_labs_transactions TO service_role;

-- After the bill is saved: put the bill on the approved payment (once; a payment belongs to one bill).
CREATE OR REPLACE FUNCTION public.link_pine_labs_payment(
  p_organization_id uuid,
  p_transaction_id uuid,
  p_sale_id uuid,
  p_sale_number text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rows integer;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE user_id = auth.uid() AND organization_id = p_organization_id
  ) THEN
    RAISE EXCEPTION 'Not a member of this shop' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sales WHERE id = p_sale_id AND organization_id = p_organization_id) THEN
    RAISE EXCEPTION 'Bill not found in this shop' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.pine_labs_transactions
     SET sale_id = p_sale_id, sale_number = p_sale_number, updated_at = now()
   WHERE id = p_transaction_id
     AND organization_id = p_organization_id
     AND status = 'approved'
     AND sale_id IS NULL;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.link_pine_labs_payment(uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_pine_labs_payment(uuid, uuid, uuid, text) TO authenticated;
