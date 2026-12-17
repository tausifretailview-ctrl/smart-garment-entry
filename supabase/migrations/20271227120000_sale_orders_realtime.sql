-- SQL 189: Field Sales order status updates live (Dec 2026).
--
-- The salesman's phone showed an order as Pending after the shop accepted it, until he pressed
-- Refresh or closed and opened the app. The Field Sales app now listens for changes to his own
-- sale orders (filter created_by = his user id; row security still decides what he can see) and
-- reloads the Orders list, Home and the order screen at once. That needs sale_orders in the
-- supabase_realtime publication.
--
-- Safe to run more than once. Undo: ALTER PUBLICATION supabase_realtime DROP TABLE public.sale_orders;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.sale_orders;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Check: one row = live updates are on for sale orders.
SELECT schemaname, tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime' AND tablename = 'sale_orders';
