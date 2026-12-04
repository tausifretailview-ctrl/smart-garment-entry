-- SQL 134: Sale Bills on Sales → Dispatch (Dec 2026).
--
-- With Settings → Sale → "Dispatch Sale Bills too", Sale Bills made without a sale order are
-- listed on Dispatch next to accepted orders. The step is the bill's own delivery status
-- (sales.delivery_status: undelivered = Pending, in_process = Dispatching, delivered =
-- Delivered), so Dispatch, the Delivery dashboard and the Sale Bill badge agree.
-- This adds the staff who dispatches and the times, as on sale_orders (SQL 76):
-- * dispatch_staff (name, as printed) and dispatch_staff_id (employee, if picked from the list)
-- * dispatch_started_at / delivered_at
-- Writes are plain updates under the existing sales row rules (organization members).
-- Before this runs, Dispatch still moves the bill's status; only staff and times wait.
-- Safe to run more than once.

ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS dispatch_staff text;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS dispatch_staff_id uuid;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS dispatch_started_at timestamptz;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS delivered_at timestamptz;

-- No new index: Dispatch reads one shop's Sale Bills from a date with the existing
-- idx_sales_org_date (organization_id, sale_date DESC), and leaves out bills made for a sale
-- order with the existing idx_sale_orders_invoiced_sale_id. Adding a column with no default
-- does not rewrite the table, so this is quick and does not hold up billing.

-- Checks (read-only) after running:
--   SELECT column_name FROM information_schema.columns
--   WHERE table_schema = 'public' AND table_name = 'sales'
--     AND column_name IN ('dispatch_staff', 'dispatch_staff_id', 'dispatch_started_at', 'delivered_at');
