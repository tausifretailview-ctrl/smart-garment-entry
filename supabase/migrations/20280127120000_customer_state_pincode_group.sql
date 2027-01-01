-- SQL 245 (1 Jan 2027): Customer Master, separate State / Pin code / Country and a Customer Group.
--
-- Tausif asked for the Add New Customer window to have its own State, Pin code and Country boxes
-- beside the address, and a Group (like Tally's customer groups: an area, a route, "Retail",
-- "Wholesale" ...) so customers can be divided into groups. Customer Balances then filters by group
-- and shows that group's outstanding.
--
-- Only adds empty columns: existing addresses stay exactly as they are. The app keeps working
-- before this is run (the new boxes just don't save, and the Group filter stays hidden).
-- Safe to run more than once.
-- Undo: ALTER TABLE public.customers DROP COLUMN state, DROP COLUMN pincode,
--       DROP COLUMN country, DROP COLUMN customer_group;

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS state text,
  ADD COLUMN IF NOT EXISTS pincode text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS customer_group text;

COMMENT ON COLUMN public.customers.state IS 'Billing address state (Customer Master). SQL 245.';
COMMENT ON COLUMN public.customers.pincode IS 'Billing address pin code (Customer Master). SQL 245.';
COMMENT ON COLUMN public.customers.country IS 'Billing address country, blank = India (Customer Master). SQL 245.';
COMMENT ON COLUMN public.customers.customer_group IS 'Customer group, like Tally groups: area, route, type. Free text per shop, upper case. SQL 245.';

-- Group list on the form and the Customer Balances group filter read only customers that have a group.
CREATE INDEX IF NOT EXISTS idx_customers_org_customer_group
  ON public.customers (organization_id, customer_group)
  WHERE customer_group IS NOT NULL AND deleted_at IS NULL;

NOTIFY pgrst, 'reload schema';

-- Check: 4 rows (country, customer_group, pincode, state).
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'customers'
  AND column_name IN ('state', 'pincode', 'country', 'customer_group')
ORDER BY column_name;
