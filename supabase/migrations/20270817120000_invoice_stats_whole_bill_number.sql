-- SQL 165 — Code review: Sales Invoice dashboard counted another bill's receipt as paid.
--
-- get_invoice_dashboard_stats (the totals above the Sales Invoice list: Pending amount, and the
-- Paid / Partial / Pending filter counts) links a customer receipt to a bill when the receipt
-- text contains the bill number:
--
--     rr.description ILIKE '%' || fs.sale_number || '%'
--
-- A receipt "Against INV/26-27/120" also matched INV/26-27/12 (and INV/26-27/1, /1200 ...) of
-- the same customer, so those bills could show as paid / partly paid and Pending was too low.
--
-- What this does: keeps the ILIKE (fast first filter) and adds the whole-number check from
-- SQL 144, public.text_names_bill_number. As in SQL 144, the LIVE definition is read and only
-- that expression is rewritten, so everything else that is live (shop check, other hotfixes)
-- stays as it is. Running it twice changes nothing more. No table data is changed.
--
-- NEEDS SQL 144 (it created text_names_bill_number); it stops with a clear message if missing.
-- UNDO: run supabase/migrations/20261217120000_scope_invoice_dashboard_stats_items_gross.sql
--       again (it has no extra changes from later hotfixes, if any were applied).

DO $patch$
DECLARE
  v_oid oid;
  v_live text;
  v_patched text;
BEGIN
  IF to_regprocedure('public.text_names_bill_number(text, text)') IS NULL THEN
    RAISE EXCEPTION 'Run SQL 144 first: public.text_names_bill_number is missing';
  END IF;

  SELECT p.oid INTO v_oid
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace
    AND p.proname = 'get_invoice_dashboard_stats'
    AND p.prokind = 'f'
  ORDER BY p.oid DESC
  LIMIT 1;
  IF v_oid IS NULL THEN
    RAISE NOTICE 'invoice stats: get_invoice_dashboard_stats is not on this database - nothing to do';
    RETURN;
  END IF;

  v_live := pg_get_functiondef(v_oid);
  IF v_live LIKE '%text_names_bill_number%' THEN
    RAISE NOTICE 'invoice stats: already checks the whole bill number';
    RETURN;
  END IF;

  v_patched := regexp_replace(
    v_live,
    '(rr\.description\s+ILIKE\s+''%''\s*\|\|\s*fs\.sale_number\s*\|\|\s*''%'')',
    '\1 AND public.text_names_bill_number(rr.description, fs.sale_number)',
    'gi'
  );
  IF v_patched IS DISTINCT FROM v_live THEN
    EXECUTE v_patched;
    RAISE NOTICE 'invoice stats: now checks the whole bill number';
  ELSE
    RAISE NOTICE 'invoice stats: no receipt match by bill number text found - left alone';
  END IF;
END
$patch$;

-- Result: one row. It should say "whole bill number".
SELECT
  'get_invoice_dashboard_stats' AS dashboard_function,
  CASE
    WHEN p.oid IS NULL THEN 'not on this database'
    WHEN pg_get_functiondef(p.oid) LIKE '%text_names_bill_number%' THEN 'whole bill number'
    WHEN pg_get_functiondef(p.oid) ~* 'description\s+ILIKE' THEN 'STILL MATCHES PART OF A NUMBER'
    ELSE 'no receipt match by text'
  END AS receipt_match
FROM (SELECT 1) one
LEFT JOIN pg_proc p
  ON p.proname = 'get_invoice_dashboard_stats'
 AND p.pronamespace = 'public'::regnamespace
 AND p.prokind = 'f';
