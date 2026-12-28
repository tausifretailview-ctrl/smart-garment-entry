-- SQL 233: Leads app for staff (Dec 2026).
--
-- A separate phone app for Sales → Leads: /<shop>/leads-app (login /<shop>/leads-app-login,
-- mobile number + password made in Employee Master).
-- * employees.leads_app_access / leads_app_only: the "Leads App Access" switch, and "opens only
--   the Leads app" (default on). leads_app_see_all: this staff sees every lead of the shop.
--   leads_app_max_discount: highest discount % on a quotation (empty = no limit).
-- * leads.temperature (hot / warm / cold, empty on old leads) and leads.stage (new / talking /
--   quotation; Confirmed is the status). Old leads that already have a follow-up start as Talking.
-- * lead_followups.kind / outcome / quotation_id: what was done (call, WhatsApp, quotation...).
-- * quotations.lead_id: the lead a quotation was made for.
-- * lead_app_settings: the shop's own ready WhatsApp messages.
-- * Row rule: a staff login (role "user") with Leads App Access and without "sees all leads" gets
--   only the leads it added or was given. Every other login works as before.
-- * leads_app_save_quotation / leads_app_quotation_sent / leads_app_make_order: quotation and sale
--   order from a lead, header and lines together, same number series as the office pages.
-- * field_sales_mobile_logins: the login of the other shop also works on the Leads login page.
--
-- Needs SQL 83 (leads), SQL 187 and SQL 201. Safe to run more than once.

-- 1. Columns ---------------------------------------------------------------------------------------

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS leads_app_access boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS leads_app_only boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS leads_app_see_all boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS leads_app_max_discount numeric(5, 2)
    CHECK (leads_app_max_discount IS NULL OR leads_app_max_discount BETWEEN 0 AND 100);

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS temperature text
    CHECK (temperature IS NULL OR temperature IN ('hot', 'warm', 'cold'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'stage'
  ) THEN
    ALTER TABLE public.leads
      ADD COLUMN stage text NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'talking', 'quotation'));
    UPDATE public.leads l SET stage = 'talking'
     WHERE EXISTS (SELECT 1 FROM public.lead_followups f WHERE f.lead_id = l.id);
  END IF;
END $$;

ALTER TABLE public.quotations
  ADD COLUMN IF NOT EXISTS lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS quotations_lead_idx ON public.quotations (lead_id) WHERE lead_id IS NOT NULL;

ALTER TABLE public.lead_followups
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'note'
    CHECK (kind IN ('call', 'note', 'whatsapp', 'quotation', 'closed')),
  ADD COLUMN IF NOT EXISTS outcome text CHECK (outcome IS NULL OR length(outcome) <= 40),
  ADD COLUMN IF NOT EXISTS quotation_id uuid REFERENCES public.quotations(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS lead_followups_org_day_idx ON public.lead_followups (organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.lead_app_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  messages jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (length(messages::text) <= 40000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid()
);
ALTER TABLE public.lead_app_settings ENABLE ROW LEVEL SECURITY;

-- 2. Who is signed in ------------------------------------------------------------------------------

-- May the signed-in login use the Leads app of this shop?
CREATE OR REPLACE FUNCTION public.leads_app_allowed(p_org uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;
  IF public.has_role(v_uid, 'platform_admin'::public.app_role) THEN
    RETURN true;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.organization_members m
                  WHERE m.organization_id = p_org AND m.user_id = v_uid) THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM public.organization_members m
              WHERE m.organization_id = p_org AND m.user_id = v_uid AND m.role IN ('admin', 'manager')) THEN
    RETURN true;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.employees e
     WHERE e.organization_id = p_org AND e.user_id = v_uid AND e.leads_app_access
       AND e.deleted_at IS NULL AND COALESCE(e.status, 'active') = 'active'
  );
END;
$$;

-- Shops where the signed-in login sees only its own leads. A removed employee's login stays limited.
CREATE OR REPLACE FUNCTION public.leads_own_only_orgs()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT x.organization_id
    FROM (
      SELECT DISTINCT ON (e.organization_id)
             e.organization_id, e.leads_app_access, e.leads_app_see_all
        FROM public.employees e
       WHERE e.user_id = auth.uid()
       ORDER BY e.organization_id, (e.deleted_at IS NULL) DESC, e.leads_app_access DESC, e.leads_app_see_all DESC
    ) x
    JOIN public.organization_members m ON m.organization_id = x.organization_id AND m.user_id = auth.uid()
   WHERE x.leads_app_access AND NOT x.leads_app_see_all AND m.role NOT IN ('admin', 'manager');
$$;

-- The signed-in login's own rows in Employee Master (one per shop).
CREATE OR REPLACE FUNCTION public.my_leads_employee_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT e.id FROM public.employees e WHERE e.user_id = auth.uid() AND e.deleted_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.leads_app_allowed(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leads_own_only_orgs() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_leads_employee_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leads_app_allowed(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leads_own_only_orgs() TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_leads_employee_ids() TO authenticated;

-- 3. Row rules -------------------------------------------------------------------------------------

-- leads_touch of SQL 83, plus the limits of an own-leads login.
CREATE OR REPLACE FUNCTION public.leads_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  NEW.updated_at := now();
  IF NEW.status IN ('confirmed', 'cancelled') THEN
    IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status THEN
      NEW.closed_at := now();
    END IF;
  ELSE
    NEW.closed_at := NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    -- The shop and the author of a lead do not change.
    NEW.organization_id := OLD.organization_id;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  END IF;
  IF v_uid IS NOT NULL AND EXISTS (SELECT 1 FROM public.leads_own_only_orgs() AS o(id) WHERE o.id = NEW.organization_id) THEN
    IF TG_OP = 'INSERT' THEN
      NEW.created_by := v_uid;
      IF NEW.assigned_employee_id IS NULL THEN
        SELECT e.id INTO NEW.assigned_employee_id
          FROM public.employees e
         WHERE e.organization_id = NEW.organization_id AND e.id IN (SELECT public.my_leads_employee_ids())
         LIMIT 1;
      END IF;
    ELSIF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
      RAISE EXCEPTION 'Only the owner or manager can remove a lead';
    END IF;
    IF NEW.assigned_employee_id IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.assigned_employee_id IS DISTINCT FROM OLD.assigned_employee_id)
       AND NEW.assigned_employee_id NOT IN (SELECT public.my_leads_employee_ids()) THEN
      RAISE EXCEPTION 'Only the owner or manager can give a lead to another staff';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP POLICY IF EXISTS leads_select ON public.leads;
CREATE POLICY leads_select ON public.leads
  FOR SELECT TO authenticated
  USING (
    organization_id IN (SELECT public.get_user_organization_ids((SELECT auth.uid())))
    AND (
      organization_id NOT IN (SELECT public.leads_own_only_orgs())
      OR created_by = (SELECT auth.uid())
      OR assigned_employee_id IN (SELECT public.my_leads_employee_ids())
    ));

DROP POLICY IF EXISTS leads_update ON public.leads;
CREATE POLICY leads_update ON public.leads
  FOR UPDATE TO authenticated
  USING (
    organization_id IN (SELECT public.get_user_organization_ids((SELECT auth.uid())))
    AND (
      organization_id NOT IN (SELECT public.leads_own_only_orgs())
      OR created_by = (SELECT auth.uid())
      OR assigned_employee_id IN (SELECT public.my_leads_employee_ids())
    ))
  WITH CHECK (
    organization_id IN (SELECT public.get_user_organization_ids((SELECT auth.uid())))
    AND (customer_id IS NULL OR EXISTS (
      SELECT 1 FROM public.customers c WHERE c.id = customer_id AND c.organization_id = leads.organization_id)));

-- The history of a lead is seen by whoever sees the lead (the leads rule above runs inside).
DROP POLICY IF EXISTS lead_followups_select ON public.lead_followups;
CREATE POLICY lead_followups_select ON public.lead_followups
  FOR SELECT TO authenticated
  USING (
    organization_id IN (SELECT public.get_user_organization_ids((SELECT auth.uid())))
    AND (
      organization_id NOT IN (SELECT public.leads_own_only_orgs())
      OR EXISTS (SELECT 1 FROM public.leads l WHERE l.id = lead_id)
    ));

DROP POLICY IF EXISTS lead_app_settings_select ON public.lead_app_settings;
CREATE POLICY lead_app_settings_select ON public.lead_app_settings
  FOR SELECT TO authenticated
  USING (organization_id IN (SELECT public.get_user_organization_ids((SELECT auth.uid()))));

DROP POLICY IF EXISTS lead_app_settings_write ON public.lead_app_settings;
CREATE POLICY lead_app_settings_write ON public.lead_app_settings
  FOR ALL TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, 'admin')
      OR public.has_org_role((SELECT auth.uid()), organization_id, 'manager'))
  WITH CHECK (public.has_org_role((SELECT auth.uid()), organization_id, 'admin')
      OR public.has_org_role((SELECT auth.uid()), organization_id, 'manager'));

GRANT SELECT, INSERT, UPDATE ON public.lead_app_settings TO authenticated;

-- 4. Quotation from a lead ---------------------------------------------------------------------------

-- May the signed-in login work on this lead? (The row rule, for the functions below.)
CREATE OR REPLACE FUNCTION public._leads_app_can_see(p_org uuid, p_lead uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.leads_app_allowed(p_org) AND EXISTS (
    SELECT 1 FROM public.leads l
     WHERE l.id = p_lead AND l.organization_id = p_org AND l.deleted_at IS NULL
       AND (p_org NOT IN (SELECT public.leads_own_only_orgs())
            OR l.created_by = auth.uid()
            OR l.assigned_employee_id IN (SELECT public.my_leads_employee_ids())));
$$;
REVOKE ALL ON FUNCTION public._leads_app_can_see(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Save a quotation of a lead, header and lines together.
--   p_header: quotation_date, valid_until, tax_type, gross_amount, discount_amount, gst_amount,
--             round_off, net_amount, notes, terms_conditions
--   p_items:  [{product_id, variant_id, product_name, size, color, barcode, hsn_code, quantity,
--              unit_price, mrp, discount_percent, gst_percent, line_total}]
--   p_quotation: the draft being changed; anything already sent stays and a new number is made.
CREATE OR REPLACE FUNCTION public.leads_app_save_quotation(
  p_org uuid,
  p_lead uuid,
  p_header jsonb,
  p_items jsonb,
  p_quotation uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_boss boolean;
  v_lead public.leads%ROWTYPE;
  v_limit numeric;
  v_name text;
  v_id uuid;
  v_number text;
  v_net numeric := COALESCE((p_header ->> 'net_amount')::numeric, 0);
  v_exclusive boolean := COALESCE(p_header ->> 'tax_type', 'inclusive') = 'exclusive';
  v_sum numeric;
  v_count integer;
  v_saved integer;
BEGIN
  IF NOT public._leads_app_can_see(p_org, p_lead) THEN
    RAISE EXCEPTION 'This lead was not found for this login';
  END IF;
  SELECT * INTO v_lead FROM public.leads WHERE id = p_lead FOR UPDATE;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Add an item first';
  END IF;
  v_count := jsonb_array_length(p_items);
  IF v_count > 300 THEN
    RAISE EXCEPTION 'A quotation can have up to 300 lines';
  END IF;
  v_boss := public.has_role(v_uid, 'platform_admin'::public.app_role) OR EXISTS (
    SELECT 1 FROM public.organization_members m
     WHERE m.organization_id = p_org AND m.user_id = v_uid AND m.role IN ('admin', 'manager'));
  SELECT e.employee_name, e.leads_app_max_discount INTO v_name, v_limit
    FROM public.employees e
   WHERE e.organization_id = p_org AND e.user_id = v_uid AND e.deleted_at IS NULL
   ORDER BY e.leads_app_access DESC
   LIMIT 1;

  -- Every line must be this shop's item; amounts are worked out again to compare the total.
  SELECT count(*),
         COALESCE(sum(i.quantity * i.unit_price * (1 - COALESCE(i.discount_percent, 0) / 100)
           * CASE WHEN v_exclusive THEN 1 + COALESCE(i.gst_percent, 0) / 100 ELSE 1 END), 0)
    INTO v_saved, v_sum
    FROM jsonb_to_recordset(p_items) AS i(
      product_id uuid, variant_id uuid, quantity numeric, unit_price numeric,
      discount_percent numeric, gst_percent numeric)
    JOIN public.product_variants v ON v.id = i.variant_id AND v.product_id = i.product_id
    JOIN public.products p ON p.id = v.product_id AND p.organization_id = p_org
   WHERE i.quantity > 0 AND i.unit_price >= 0 AND COALESCE(i.discount_percent, 0) BETWEEN 0 AND 100;
  IF v_saved <> v_count THEN
    RAISE EXCEPTION 'An item is not in Product Master, or its qty is wrong';
  END IF;
  IF abs(v_sum - v_net) > 1 + v_count * 0.05 THEN
    RAISE EXCEPTION 'The total does not match the items. Open the quotation again.';
  END IF;

  IF v_limit IS NOT NULL AND NOT v_boss AND EXISTS (
    SELECT 1
      FROM jsonb_to_recordset(p_items) AS i(variant_id uuid, unit_price numeric, discount_percent numeric)
      JOIN public.product_variants v ON v.id = i.variant_id
      JOIN public.products p ON p.id = v.product_id
     WHERE COALESCE(i.discount_percent, 0) > v_limit
        OR i.unit_price * (1 - COALESCE(i.discount_percent, 0) / 100)
           < COALESCE(v.sale_price, p.default_sale_price, 0) * (1 - v_limit / 100) - 0.5
  ) THEN
    RAISE EXCEPTION '%', 'You can give up to ' || trim_scale(v_limit) || '% discount. Ask the owner for more.';
  END IF;

  IF p_quotation IS NOT NULL THEN
    UPDATE public.quotations q
       SET valid_until = NULLIF(p_header ->> 'valid_until', '')::date,
           customer_id = v_lead.customer_id,
           customer_name = v_lead.name,
           customer_phone = v_lead.mobile,
           customer_email = v_lead.email,
           customer_address = NULLIF(concat_ws(', ', v_lead.address, v_lead.city), ''),
           gross_amount = COALESCE((p_header ->> 'gross_amount')::numeric, 0),
           discount_amount = COALESCE((p_header ->> 'discount_amount')::numeric, 0),
           gst_amount = COALESCE((p_header ->> 'gst_amount')::numeric, 0),
           round_off = COALESCE((p_header ->> 'round_off')::numeric, 0),
           net_amount = v_net,
           tax_type = CASE WHEN v_exclusive THEN 'exclusive' ELSE 'inclusive' END,
           notes = NULLIF(btrim(p_header ->> 'notes'), ''),
           terms_conditions = NULLIF(btrim(p_header ->> 'terms_conditions'), ''),
           updated_at = now()
     WHERE q.id = p_quotation AND q.organization_id = p_org AND q.lead_id = p_lead
       AND q.status = 'draft' AND q.deleted_at IS NULL AND (v_boss OR q.created_by = v_uid)
     RETURNING q.id, q.quotation_number INTO v_id, v_number;
    IF v_id IS NOT NULL THEN
      DELETE FROM public.quotation_items WHERE quotation_id = v_id;
    END IF;
  END IF;

  IF v_id IS NULL THEN
    -- Same number series as Sales → Quotation. Two people saving together: take the next number.
    FOR v_try IN 1..8 LOOP
      v_number := public.generate_quotation_number(p_org);
      BEGIN
        INSERT INTO public.quotations (
          organization_id, quotation_number, quotation_date, valid_until, customer_id, customer_name,
          customer_phone, customer_email, customer_address, gross_amount, discount_amount, gst_amount,
          round_off, net_amount, status, tax_type, notes, terms_conditions, salesman, created_by, lead_id)
        VALUES (
          p_org, v_number, COALESCE(NULLIF(p_header ->> 'quotation_date', '')::timestamptz, now()),
          NULLIF(p_header ->> 'valid_until', '')::date, v_lead.customer_id, v_lead.name,
          v_lead.mobile, v_lead.email, NULLIF(concat_ws(', ', v_lead.address, v_lead.city), ''),
          COALESCE((p_header ->> 'gross_amount')::numeric, 0), COALESCE((p_header ->> 'discount_amount')::numeric, 0),
          COALESCE((p_header ->> 'gst_amount')::numeric, 0), COALESCE((p_header ->> 'round_off')::numeric, 0),
          v_net, 'draft', CASE WHEN v_exclusive THEN 'exclusive' ELSE 'inclusive' END,
          NULLIF(btrim(p_header ->> 'notes'), ''), NULLIF(btrim(p_header ->> 'terms_conditions'), ''),
          v_name, v_uid, p_lead)
        RETURNING id INTO v_id;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        v_id := NULL;
      END;
    END LOOP;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Quotation number is busy. Please try again.';
    END IF;
  END IF;

  INSERT INTO public.quotation_items (
    quotation_id, product_id, variant_id, product_name, size, color, barcode, hsn_code,
    quantity, unit_price, mrp, discount_percent, gst_percent, line_total, created_at)
  SELECT v_id, i.product_id, i.variant_id, COALESCE(NULLIF(btrim(i.product_name), ''), p.product_name),
         COALESCE(v.size, ''), v.color, v.barcode, p.hsn_code, i.quantity, i.unit_price,
         COALESCE(i.mrp, v.mrp, i.unit_price), COALESCE(i.discount_percent, 0), COALESCE(i.gst_percent, 0),
         round(i.quantity * i.unit_price * (1 - COALESCE(i.discount_percent, 0) / 100)
           * CASE WHEN v_exclusive THEN 1 + COALESCE(i.gst_percent, 0) / 100 ELSE 1 END, 2),
         -- One millisecond apart, so the lines always read back in the order they were added.
         now() + a.ord * interval '1 millisecond'
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS a(j, ord)
    CROSS JOIN LATERAL jsonb_to_record(a.j) AS i(
      product_id uuid, variant_id uuid, product_name text, quantity numeric, unit_price numeric,
      mrp numeric, discount_percent numeric, gst_percent numeric)
    JOIN public.product_variants v ON v.id = i.variant_id
    JOIN public.products p ON p.id = v.product_id
   ORDER BY a.ord;

  RETURN jsonb_build_object('id', v_id, 'quotation_number', v_number, 'net_amount', v_net);
END;
$$;

-- The quotation went to the customer: Sent, lead stage Quotation, one line in the lead's history.
CREATE OR REPLACE FUNCTION public.leads_app_quotation_sent(p_org uuid, p_quotation uuid, p_note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_q record;
  v_name text;
BEGIN
  PERFORM public._assert_org_access(p_org);
  SELECT q.id, q.lead_id, q.net_amount INTO v_q
    FROM public.quotations q
   WHERE q.id = p_quotation AND q.organization_id = p_org AND q.deleted_at IS NULL;
  IF v_q.lead_id IS NULL OR NOT public._leads_app_can_see(p_org, v_q.lead_id) THEN
    RAISE EXCEPTION 'This quotation was not found for this login';
  END IF;
  SELECT e.employee_name INTO v_name FROM public.employees e
   WHERE e.organization_id = p_org AND e.user_id = auth.uid() AND e.deleted_at IS NULL LIMIT 1;
  UPDATE public.quotations SET status = 'sent', updated_at = now() WHERE id = p_quotation AND status = 'draft';
  UPDATE public.leads
     SET stage = 'quotation',
         expected_value = CASE WHEN COALESCE(expected_value, 0) = 0 THEN v_q.net_amount ELSE expected_value END
   WHERE id = v_q.lead_id AND status IN ('open', 'hold');
  INSERT INTO public.lead_followups (organization_id, lead_id, note, kind, outcome, quotation_id, created_by, created_by_name)
  VALUES (p_org, v_q.lead_id, left(COALESCE(NULLIF(btrim(p_note), ''), 'Quotation sent'), 2000),
          'quotation', 'sent', p_quotation, auth.uid(), left(v_name, 120));
END;
$$;

-- 5. Sale order from the quotation of a confirmed lead -------------------------------------------------

CREATE OR REPLACE FUNCTION public.leads_app_make_order(p_org uuid, p_quotation uuid, p_customer uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_q public.quotations%ROWTYPE;
  v_id uuid;
  v_number text;
  v_customer uuid;
BEGIN
  PERFORM public._assert_org_access(p_org);
  SELECT * INTO v_q FROM public.quotations
   WHERE id = p_quotation AND organization_id = p_org AND deleted_at IS NULL
   FOR UPDATE;
  IF v_q.lead_id IS NULL OR NOT public._leads_app_can_see(p_org, v_q.lead_id) THEN
    RAISE EXCEPTION 'This quotation was not found for this login';
  END IF;
  -- Tapped twice, or already made in the office: the same order.
  SELECT o.id, o.order_number INTO v_id, v_number FROM public.sale_orders o
   WHERE o.quotation_id = p_quotation AND o.organization_id = p_org AND o.deleted_at IS NULL LIMIT 1;
  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('id', v_id, 'order_number', v_number, 'existed', true);
  END IF;
  SELECT c.id INTO v_customer FROM public.customers c
   WHERE c.id = COALESCE(p_customer, v_q.customer_id) AND c.organization_id = p_org;

  FOR v_try IN 1..8 LOOP
    v_number := public.generate_sale_order_number(p_org);
    BEGIN
      INSERT INTO public.sale_orders (
        organization_id, order_number, order_date, expected_delivery_date, customer_id, customer_name,
        customer_phone, customer_email, customer_address, gross_amount, discount_amount,
        flat_discount_percent, flat_discount_amount, gst_amount, round_off, net_amount, status, tax_type,
        quotation_id, notes, terms_conditions, shipping_address, salesman, created_by)
      VALUES (
        p_org, v_number, now(), (now() AT TIME ZONE 'Asia/Kolkata')::date + 7, v_customer, v_q.customer_name,
        v_q.customer_phone, v_q.customer_email, v_q.customer_address, v_q.gross_amount, v_q.discount_amount,
        v_q.flat_discount_percent, v_q.flat_discount_amount, v_q.gst_amount, v_q.round_off, v_q.net_amount,
        'pending', v_q.tax_type, p_quotation, v_q.notes, v_q.terms_conditions, v_q.shipping_address,
        v_q.salesman, auth.uid())
      RETURNING id INTO v_id;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      v_id := NULL;
    END;
  END LOOP;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Order number is busy. Please try again.';
  END IF;

  INSERT INTO public.sale_order_items (
    order_id, product_id, variant_id, product_name, size, color, barcode, hsn_code, order_qty,
    fulfilled_qty, pending_qty, unit_price, mrp, discount_percent, gst_percent, line_total, uom, created_at)
  SELECT v_id, qi.product_id, qi.variant_id, qi.product_name, qi.size, qi.color, qi.barcode, qi.hsn_code,
         qi.quantity, 0, qi.quantity, qi.unit_price, qi.mrp, qi.discount_percent, qi.gst_percent,
         qi.line_total, COALESCE(NULLIF(p.uom, ''), 'NOS'),
         now() + row_number() OVER (ORDER BY qi.created_at, qi.id) * interval '1 millisecond'
    FROM public.quotation_items qi
    LEFT JOIN public.products p ON p.id = qi.product_id
   WHERE qi.quotation_id = p_quotation AND qi.deleted_at IS NULL
   ORDER BY qi.created_at, qi.id;

  UPDATE public.quotations SET status = 'confirmed', updated_at = now() WHERE id = p_quotation;
  RETURN jsonb_build_object('id', v_id, 'order_number', v_number, 'existed', false);
END;
$$;

-- Adding a lead: the staff may not see another staff's lead, but must know that the customer is
-- already being called. Gives only that staff's name and the status, nothing else of the lead.
CREATE OR REPLACE FUNCTION public.leads_app_mobile_taken(p_org uuid, p_mobile text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_digits text := right(regexp_replace(coalesce(p_mobile, ''), '\D', '', 'g'), 10);
  v_staff text;
  v_status text;
BEGIN
  PERFORM public._assert_org_access(p_org);
  IF length(v_digits) < 10 OR NOT public.leads_app_allowed(p_org) THEN
    RETURN NULL;
  END IF;
  SELECT e.employee_name, l.status INTO v_staff, v_status
    FROM public.leads l
    LEFT JOIN public.employees e ON e.id = l.assigned_employee_id
   WHERE l.organization_id = p_org AND l.deleted_at IS NULL AND l.status IN ('open', 'hold')
     AND right(regexp_replace(coalesce(l.mobile, ''), '\D', '', 'g'), 10) = v_digits
   ORDER BY l.created_at DESC
   LIMIT 1;
  IF v_status IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object('staff', v_staff, 'status', v_status);
END;
$$;

REVOKE ALL ON FUNCTION public.leads_app_save_quotation(uuid, uuid, jsonb, jsonb, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leads_app_quotation_sent(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leads_app_make_order(uuid, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leads_app_mobile_taken(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leads_app_save_quotation(uuid, uuid, jsonb, jsonb, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leads_app_quotation_sent(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leads_app_make_order(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leads_app_mobile_taken(uuid, text) TO authenticated;

-- 6. One login for two shops, and live updates --------------------------------------------------------

CREATE OR REPLACE FUNCTION public.field_sales_mobile_logins(p_organization_id uuid, p_mobile text)
RETURNS SETOF text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_digits text := regexp_replace(coalesce(p_mobile, ''), '\D', '', 'g');
BEGIN
  IF length(v_digits) = 12 AND left(v_digits, 2) = '91' THEN
    v_digits := substr(v_digits, 3);
  ELSIF length(v_digits) = 11 AND left(v_digits, 1) = '0' THEN
    v_digits := substr(v_digits, 2);
  END IF;
  IF p_organization_id IS NULL OR length(v_digits) < 8 OR length(v_digits) > 15 THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT DISTINCT lower(u.email)::text
  FROM public.employees e
  JOIN public.organization_members m
    ON m.organization_id = e.organization_id AND m.user_id = e.user_id
  JOIN auth.users u ON u.id = e.user_id
  WHERE e.organization_id = p_organization_id
    AND (e.field_sales_access = true OR e.dispatch_app_access = true OR e.leads_app_access = true)
    AND e.deleted_at IS NULL
    AND lower(u.email) LIKE v_digits || '.%@fieldsales.ezzy.shop'
  LIMIT 5;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.field_sales_mobile_logins(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.field_sales_mobile_logins(uuid, text) TO anon, authenticated, service_role;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.leads;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

NOTIFY pgrst, 'reload schema';

-- Checks (read-only) after running, all should say true:
--   SELECT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
--             AND table_name = 'employees' AND column_name LIKE 'leads_app%') = 4 AS staff_columns,
--          (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
--             AND table_name = 'leads' AND column_name IN ('temperature', 'stage')) = 2 AS lead_columns,
--          to_regprocedure('public.leads_app_save_quotation(uuid,uuid,jsonb,jsonb,uuid)') IS NOT NULL AS quotation_ready,
--          to_regprocedure('public.leads_app_make_order(uuid,uuid,uuid)') IS NOT NULL AS order_ready;
