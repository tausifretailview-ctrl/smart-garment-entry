-- sale_order_items lookups by product_id (product delete / usage checks) had no index:
-- 57 ms avg, max 1.6 s in pg_stat_statements (17 Dec 2026). Applied live as SQL 193.
CREATE INDEX IF NOT EXISTS idx_sale_order_items_product_id
  ON public.sale_order_items (product_id);
