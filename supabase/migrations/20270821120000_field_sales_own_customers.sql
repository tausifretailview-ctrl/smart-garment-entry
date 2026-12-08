-- SQL 168: Field Sales: a salesman sees the balance and ledger of his own customers only (Dec 2026).
--
-- * customers.salesman_employee_id: the salesman a customer is assigned to (Customer Master).
-- * employees.field_sales_all_customers: this salesman may see every customer's balance and
--   ledger (Employee Master).
-- * get_field_sales_customer_scope(p_org_id): what the Field Sales app may show to the signed-in
--   user. {"restricted": false} when Settings → Sale → "Salesmen see only their own customers"
--   is off, for an admin or manager, for a salesman with "all customers" ticked, and for a login
--   that is no salesman. Otherwise {"restricted": true, "customer_ids": [...]}: the customers
--   assigned to him plus the customers he booked a sale order for.
-- New columns are empty / off, so nothing changes until the setting is turned on. Safe to run
-- more than once.

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS salesman_employee_id uuid REFERENCES public.employees(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_customers_org_salesman
  ON public.customers (organization_id, salesman_employee_id)
  WHERE salesman_employee_id IS NOT NULL;

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS field_sales_all_customers boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.get_field_sales_customer_scope(p_org_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_on boolean;
  v_role text;
  v_emp record;
  v_ids uuid[];
BEGIN
  IF p_org_id IS NULL OR v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF NOT (p_org_id IN (SELECT public.get_user_organization_ids(v_uid))) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(s.sale_settings->>'field_sales_own_customers_only' = 'true', false)
    INTO v_on
    FROM public.settings s
   WHERE s.organization_id = p_org_id
   LIMIT 1;
  IF NOT coalesce(v_on, false) THEN
    RETURN jsonb_build_object('restricted', false);
  END IF;

  SELECT m.role::text INTO v_role
    FROM public.organization_members m
   WHERE m.organization_id = p_org_id AND m.user_id = v_uid
   ORDER BY CASE m.role::text WHEN 'admin' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END
   LIMIT 1;
  IF v_role IN ('admin', 'manager', 'platform_admin') THEN
    RETURN jsonb_build_object('restricted', false);
  END IF;

  SELECT e.id, e.field_sales_all_customers INTO v_emp
    FROM public.employees e
   WHERE e.organization_id = p_org_id
     AND e.user_id = v_uid
     AND e.deleted_at IS NULL
     AND e.field_sales_access IS TRUE
   ORDER BY e.field_sales_all_customers DESC
   LIMIT 1;
  IF v_emp.id IS NULL OR v_emp.field_sales_all_customers THEN
    RETURN jsonb_build_object('restricted', false);
  END IF;

  SELECT coalesce(array_agg(DISTINCT x.id), ARRAY[]::uuid[]) INTO v_ids
    FROM (
      SELECT c.id FROM public.customers c
       WHERE c.organization_id = p_org_id
         AND c.deleted_at IS NULL
         AND c.salesman_employee_id = v_emp.id
      UNION
      SELECT o.customer_id FROM public.sale_orders o
       WHERE o.organization_id = p_org_id
         AND o.created_by = v_uid
         AND o.customer_id IS NOT NULL
         AND o.deleted_at IS NULL
    ) x;

  RETURN jsonb_build_object('restricted', true, 'customer_ids', to_jsonb(v_ids));
END;
$$;

REVOKE ALL ON FUNCTION public.get_field_sales_customer_scope(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_field_sales_customer_scope(uuid) TO authenticated, service_role;

-- Check (read-only) after running:
--   SELECT column_name FROM information_schema.columns
--    WHERE (table_name = 'customers' AND column_name = 'salesman_employee_id')
--       OR (table_name = 'employees' AND column_name = 'field_sales_all_customers');
