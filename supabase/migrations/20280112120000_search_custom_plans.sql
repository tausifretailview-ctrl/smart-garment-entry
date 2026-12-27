-- SQL 228: bill searches plan for the typed text every time (growth plan Phase 2, 27 Dec 2026).
--
-- search_sales_header_ids (Sales / POS dashboard search) and search_line_item_sale_ids (search by
-- item) are plpgsql. After a connection has run one of them five times, Postgres keeps a "generic"
-- plan made without knowing the typed text, and on the app's long-lived connections that plan
-- reads every bill of the shop instead of using the text indexes. Live (20-27 Dec): 18,264
-- header searches at 280 ms average and 4,695 item searches at 358 ms.
-- Test database, 45,000-bill shop, a rare text: 67-78 ms with the kept plan, 0.3-2 ms when it
-- plans for the text. Planning each call costs about 1 ms.
--
-- Changes only how the two functions are planned; results are the same. Safe to run twice.
-- Undo: ALTER FUNCTION ... RESET plan_cache_mode; for each.

ALTER FUNCTION public.search_sales_header_ids(uuid, text, text[], timestamptz, timestamptz, int, boolean)
  SET plan_cache_mode = force_custom_plan;

ALTER FUNCTION public.search_line_item_sale_ids(uuid, text, date, date, int, text[])
  SET plan_cache_mode = force_custom_plan;

-- Check: both rows say force_custom_plan.
SELECT p.proname AS function_name,
       coalesce((SELECT c FROM unnest(p.proconfig) c WHERE c LIKE 'plan_cache_mode=%'), 'not set') AS planning
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
WHERE p.proname IN ('search_sales_header_ids', 'search_line_item_sale_ids');
