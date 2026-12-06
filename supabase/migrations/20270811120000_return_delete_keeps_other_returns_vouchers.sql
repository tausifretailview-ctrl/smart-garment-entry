-- Deleting a sale return or purchase return must not delete the vouchers of other returns.
--
-- Same fault as 20270808120000 fixed for bills, in the four return functions
-- (soft_delete_sale_return, restore_sale_return, soft_delete_purchase_return,
-- restore_purchase_return). They delete / restore every voucher of the shop whose description
-- contains the return number:
--
--     description ILIKE '%' || v_return_number || '%'
--
-- Deleting SR/26-27/1 also deleted the vouchers that name SR/26-27/10 ... SR/26-27/19 (refunds,
-- credit-note adjustments on bills). There is no voucher-type filter here, so any voucher with
-- that digit run in its text went with it; a return with an empty number matched every voucher.
--
-- What this does: the expression gets the whole-number check of 20270808120000
-- (public.text_names_bill_number) added. The LIVE definition of each function is read and only
-- that expression is rewritten, so everything else that is live stays as it is. Running this
-- twice changes nothing more. No table data is changed; vouchers already deleted in the past
-- are not brought back here (see the read-only check that goes with this file).
--
-- Needs 20270808120000 (SQL 144) on the database first.

DO $patch$
DECLARE
  v_fn record;
  v_live text;
  v_patched text;
  v_changed integer := 0;
BEGIN
  IF to_regprocedure('public.text_names_bill_number(text, text)') IS NULL THEN
    RAISE EXCEPTION 'Run SQL 144 (20270808120000) first: public.text_names_bill_number is missing';
  END IF;

  FOR v_fn IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.proname IN (
        'soft_delete_sale_return', 'restore_sale_return',
        'soft_delete_purchase_return', 'restore_purchase_return'
      )
    ORDER BY p.proname
  LOOP
    v_live := pg_get_functiondef(v_fn.oid);
    IF v_live ~* 'text_names_bill_number' THEN
      CONTINUE;
    END IF;
    v_patched := regexp_replace(
      v_live,
      '(description\s+ILIKE\s+''%''\s*\|\|\s*v_return_number\s*\|\|\s*''%'')',
      '(\1 AND public.text_names_bill_number(description, v_return_number))',
      'gi'
    );
    IF v_patched IS DISTINCT FROM v_live THEN
      EXECUTE v_patched;
      v_changed := v_changed + 1;
      RAISE NOTICE 'return vouchers: % changed', v_fn.proname;
    END IF;
  END LOOP;
  RAISE NOTICE 'return vouchers: % function(s) changed', v_changed;
END
$patch$;

-- Result: one row per function. Every row should say "whole return number".
SELECT
  f.name AS return_function,
  CASE
    WHEN p.oid IS NULL THEN 'not on this database'
    WHEN pg_get_functiondef(p.oid) ~* 'text_names_bill_number' THEN 'whole return number'
    WHEN pg_get_functiondef(p.oid) ~* 'description\s+ILIKE' THEN 'STILL ANY TEXT WITH THE NUMBER'
    ELSE 'no match by text'
  END AS voucher_match
FROM unnest(ARRAY[
  'soft_delete_sale_return', 'restore_sale_return',
  'soft_delete_purchase_return', 'restore_purchase_return'
]) AS f(name)
LEFT JOIN pg_proc p
  ON p.proname = f.name
 AND p.pronamespace = 'public'::regnamespace
 AND p.prokind = 'f'
ORDER BY f.name;
