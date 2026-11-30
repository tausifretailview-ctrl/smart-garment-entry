-- Lead management (Nov 2026), SQL 83: customer enquiries and their follow-ups.
--
-- leads: one row per enquiry. Its own name / mobile / email / address — never copied into
-- Customer Master. When the deal is done the shop creates the customer with the real details;
-- customer_id only links the lead to that customer for reports.
-- * status: open | hold | confirmed | cancelled (status_reason for hold / cancel).
-- * follow_up_date / follow_up_time: next follow-up, shown on Calendar - Planner while the lead
--   is open or on hold (red from that day on).
-- * source: walk_in | phone | whatsapp | website | reference | social | field_sales | other
-- * assigned_employee_id: the staff member (Employee Master) following it up.
-- * deleted_at: removed leads stay for history.
-- lead_followups: what was said at each follow-up ("called, will visit Sunday"), with who wrote
-- it, the status after it and the next date.
-- Row rules: members of the organization read and write their organization's leads; a linked
-- customer must be the same organization's. No hard delete from the app.
-- New tables only: no existing table, row or screen changes. Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lead_date date NOT NULL DEFAULT current_date,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  mobile text CHECK (mobile IS NULL OR length(mobile) <= 20),
  email text CHECK (email IS NULL OR length(email) <= 160),
  address text CHECK (address IS NULL OR length(address) <= 500),
  city text CHECK (city IS NULL OR length(city) <= 80),
  source text CHECK (source IS NULL OR source IN ('walk_in', 'phone', 'whatsapp', 'website', 'reference', 'social', 'field_sales', 'other')),
  requirement text CHECK (requirement IS NULL OR length(requirement) <= 2000),
  expected_value numeric(14, 2) CHECK (expected_value IS NULL OR expected_value >= 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'hold', 'confirmed', 'cancelled')),
  status_reason text CHECK (status_reason IS NULL OR length(status_reason) <= 500),
  follow_up_date date,
  follow_up_time time,
  assigned_employee_id uuid,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  closed_at timestamptz,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS leads_org_status_idx
  ON public.leads (organization_id, status, lead_date DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS leads_org_follow_up_idx
  ON public.leads (organization_id, follow_up_date)
  WHERE deleted_at IS NULL AND status IN ('open', 'hold');

CREATE TABLE IF NOT EXISTS public.lead_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  note text NOT NULL CHECK (length(btrim(note)) BETWEEN 1 AND 2000),
  status text CHECK (status IS NULL OR status IN ('open', 'hold', 'confirmed', 'cancelled')),
  next_follow_up_date date,
  created_by uuid DEFAULT auth.uid(),
  created_by_name text CHECK (created_by_name IS NULL OR length(created_by_name) <= 120),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lead_followups_lead_idx
  ON public.lead_followups (lead_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.leads_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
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
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS leads_touch ON public.leads;
CREATE TRIGGER leads_touch
  BEFORE INSERT OR UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.leads_touch();

ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_followups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS leads_select ON public.leads;
CREATE POLICY leads_select ON public.leads
  FOR SELECT TO authenticated
  USING (organization_id IN (SELECT public.get_user_organization_ids(auth.uid())));

DROP POLICY IF EXISTS leads_insert ON public.leads;
CREATE POLICY leads_insert ON public.leads
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id IN (SELECT public.get_user_organization_ids(auth.uid()))
    AND (customer_id IS NULL OR EXISTS (
      SELECT 1 FROM public.customers c WHERE c.id = customer_id AND c.organization_id = leads.organization_id)));

DROP POLICY IF EXISTS leads_update ON public.leads;
CREATE POLICY leads_update ON public.leads
  FOR UPDATE TO authenticated
  USING (organization_id IN (SELECT public.get_user_organization_ids(auth.uid())))
  WITH CHECK (
    organization_id IN (SELECT public.get_user_organization_ids(auth.uid()))
    AND (customer_id IS NULL OR EXISTS (
      SELECT 1 FROM public.customers c WHERE c.id = customer_id AND c.organization_id = leads.organization_id)));

-- Leads are removed by setting deleted_at (an update); no hard delete from the app.
DROP POLICY IF EXISTS leads_delete ON public.leads;

DROP POLICY IF EXISTS lead_followups_select ON public.lead_followups;
CREATE POLICY lead_followups_select ON public.lead_followups
  FOR SELECT TO authenticated
  USING (organization_id IN (SELECT public.get_user_organization_ids(auth.uid())));

DROP POLICY IF EXISTS lead_followups_insert ON public.lead_followups;
CREATE POLICY lead_followups_insert ON public.lead_followups
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id IN (SELECT public.get_user_organization_ids(auth.uid()))
    AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = lead_id AND l.organization_id = lead_followups.organization_id));

-- Follow-up notes are history: no update or delete from the app.
DROP POLICY IF EXISTS lead_followups_update ON public.lead_followups;
DROP POLICY IF EXISTS lead_followups_delete ON public.lead_followups;

GRANT SELECT, INSERT, UPDATE ON public.leads TO authenticated;
GRANT SELECT, INSERT ON public.lead_followups TO authenticated;

-- Checks (read-only) after running:
--   SELECT count(*) FROM public.leads;
--   SELECT count(*) FROM public.lead_followups;
