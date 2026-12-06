-- Deleting a bill must not delete the receipts of other bills.
--
-- soft_delete_sale (bill to Recycle Bin) and restore_sale (bill back from Recycle Bin) also
-- delete / restore receipt and credit-note vouchers that are not tied to the bill by id but
-- name it in their description:
--
--     description ILIKE '%' || v_sale_number || '%'
--
-- That matches any description that merely CONTAINS the number. Deleting INV/26-27/12 also
-- deleted the receipts of INV/26-27/120 ... INV/26-27/129 (and of INV/26-27/1200 ...); a shop
-- that numbers bills 1, 2, 3 lost every receipt with that digit run anywhere in its text.
-- Those other bills kept paid_amount, so they still looked paid while their receipts were gone.
--
-- What this does:
--   1. text_names_bill_number(text, number): true only when the text holds the number as a
--      whole number - not as part of a longer one (INV/26-27/12 is not in "INV/26-27/120",
--      "12" is not in "INV/26-27/12").
--   2. voucher_text_belongs_to_sale(...): the description names this bill as a whole number
--      AND the voucher is not tied by id to another bill or to another customer.
--   3. The two functions keep their ILIKE (it is the fast first filter) and get the check
--      added to it. As in 20270517120000, the LIVE definition is read and only that
--      expression is rewritten, so everything else that is live stays as it is. Running this
--      twice changes nothing more.
--
-- No table data is changed. Receipts already deleted in the past are not brought back here
-- (see the read-only check that goes with this file).

CREATE OR REPLACE FUNCTION public.text_names_bill_number(p_text text, p_number text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_text text := lower(COALESCE(p_text, ''));
  v_number text := lower(btrim(COALESCE(p_number, '')));
  v_len integer := length(v_number);
  v_from integer := 1;
  v_at integer;
  v_before text;
  v_before2 text;
  v_after text;
  v_after2 text;
BEGIN
  IF v_len = 0 THEN
    RETURN false;
  END IF;
  LOOP
    v_at := position(v_number IN substr(v_text, v_from));
    EXIT WHEN v_at = 0;
    v_at := v_from + v_at - 1;
    -- substr() with a start below 1 or past the end gives '', which counts as "no character".
    v_before := substr(v_text, v_at - 1, 1);
    v_before2 := CASE WHEN v_at >= 3 THEN substr(v_text, v_at - 2, 1) ELSE '' END;
    v_after := substr(v_text, v_at + v_len, 1);
    v_after2 := substr(v_text, v_at + v_len + 1, 1);
    -- A letter or digit right before / after, or one joined by "/" or "-", means the match is
    -- a piece of a longer number.
    IF v_before !~ '[a-z0-9]'
       AND NOT (v_before IN ('/', '-') AND v_before2 ~ '[a-z0-9]')
       AND v_after !~ '[a-z0-9]'
       AND NOT (v_after IN ('/', '-') AND v_after2 ~ '[a-z0-9]')
    THEN
      RETURN true;
    END IF;
    v_from := v_at + 1;
  END LOOP;
  RETURN false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.voucher_text_belongs_to_sale(
  p_reference_id uuid,
  p_description text,
  p_sale_id uuid,
  p_sale_number text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_customer_id uuid;
BEGIN
  IF NOT public.text_names_bill_number(p_description, p_sale_number) THEN
    RETURN false;
  END IF;
  IF p_reference_id IS NULL OR p_reference_id = p_sale_id THEN
    RETURN true;
  END IF;
  -- A voucher tied to another bill is that bill's voucher, whatever its text says
  -- (for example a payment moved from this bill to another one).
  IF EXISTS (SELECT 1 FROM sales s WHERE s.id = p_reference_id) THEN
    RETURN false;
  END IF;
  -- A voucher tied to a customer counts only for this bill's own customer.
  IF EXISTS (SELECT 1 FROM customers c WHERE c.id = p_reference_id) THEN
    SELECT s.customer_id INTO v_customer_id FROM sales s WHERE s.id = p_sale_id;
    RETURN v_customer_id IS NOT NULL AND v_customer_id = p_reference_id;
  END IF;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.text_names_bill_number(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.voucher_text_belongs_to_sale(uuid, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.text_names_bill_number(text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.voucher_text_belongs_to_sale(uuid, text, uuid, text) TO authenticated, service_role;

DO $patch$
DECLARE
  v_fn record;
  v_live text;
  v_patched text;
  v_changed integer := 0;
BEGIN
  FOR v_fn IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.proname IN ('soft_delete_sale', 'restore_sale')
    ORDER BY p.proname
  LOOP
    v_live := pg_get_functiondef(v_fn.oid);
    IF v_live LIKE '%voucher_text_belongs_to_sale%' THEN
      RAISE NOTICE 'bill receipts: % already checks the whole bill number', v_fn.proname;
      CONTINUE;
    END IF;
    v_patched := regexp_replace(
      v_live,
      '(description\s+ILIKE\s+''%''\s*\|\|\s*v_sale_number\s*\|\|\s*''%'')',
      '\1 AND public.voucher_text_belongs_to_sale(reference_id, description, p_sale_id, v_sale_number)',
      'gi'
    );
    IF v_patched IS DISTINCT FROM v_live THEN
      EXECUTE v_patched;
      v_changed := v_changed + 1;
      RAISE NOTICE 'bill receipts: % now checks the whole bill number', v_fn.proname;
    ELSE
      RAISE NOTICE 'bill receipts: % has no receipt match by bill number text - left alone', v_fn.proname;
    END IF;
  END LOOP;
  RAISE NOTICE 'bill receipts: % function(s) changed', v_changed;
END
$patch$;

-- Result: one row per function. Both rows should say "whole bill number".
SELECT
  f.name AS bill_function,
  CASE
    WHEN p.oid IS NULL THEN 'not on this database'
    WHEN pg_get_functiondef(p.oid) LIKE '%voucher_text_belongs_to_sale%' THEN 'whole bill number'
    WHEN pg_get_functiondef(p.oid) ~* 'description\s+ILIKE' THEN 'STILL MATCHES PART OF A NUMBER'
    ELSE 'no receipt match by text'
  END AS receipt_match
FROM unnest(ARRAY['soft_delete_sale', 'restore_sale']) AS f(name)
LEFT JOIN pg_proc p
  ON p.proname = f.name
 AND p.pronamespace = 'public'::regnamespace
 AND p.prokind = 'f'
ORDER BY f.name;
