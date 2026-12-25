-- SQL222: Sale Bill edit can change the invoice number (Settings → Sale "Type invoice number on
-- every bill"). Renames one active bill and everything that stores its number, all or nothing:
-- customer ledger (moved first: the sales trigger deletes ledger rows by the NEW number only),
-- receipt texts, the converted Sale Order, Sale Returns and salesman commission.
-- Refuses a number another bill of the shop already has, active or in the Recycle Bin.
CREATE OR REPLACE FUNCTION public.rename_sale_number(p_sale_id uuid, p_new_number text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_old text;
  v_new text := btrim(coalesce(p_new_number, ''));
  v_pat text;
BEGIN
  SELECT organization_id, sale_number INTO v_org, v_old
  FROM sales WHERE id = p_sale_id AND deleted_at IS NULL
  FOR UPDATE;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'Bill not found (deleted?).' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public._assert_org_access(v_org);

  IF v_new = '' THEN
    RAISE EXCEPTION 'Type the invoice number.' USING ERRCODE = '22023';
  END IF;
  IF v_new = v_old THEN
    RETURN v_old;
  END IF;
  -- Same lock as the number generator: no new bill takes this number meanwhile.
  PERFORM pg_advisory_xact_lock(hashtext(v_org::text || ':sale'));
  IF EXISTS (SELECT 1 FROM sales WHERE organization_id = v_org AND sale_number = v_new AND id <> p_sale_id) THEN
    RAISE EXCEPTION 'Invoice number % is already used by another bill (or one in the Recycle Bin).', v_new
      USING ERRCODE = '23505';
  END IF;

  -- The old number as a whole word in texts: INV/26-27/4 must not touch INV/26-27/40.
  v_pat := regexp_replace(v_old, '([.^$|()\[\]{}*+?\\])', '\\\1', 'g') || '(?![0-9A-Za-z])';

  UPDATE customer_ledger_entries
     SET voucher_no = v_new,
         particulars = regexp_replace(coalesce(particulars, ''), v_pat, v_new, 'g')
   WHERE organization_id = v_org AND voucher_no = v_old AND voucher_type IN ('SALE', 'RECEIPT');

  UPDATE customer_ledger_entries
     SET particulars = regexp_replace(particulars, v_pat, v_new, 'g')
   WHERE organization_id = v_org AND voucher_no IS DISTINCT FROM v_new AND particulars ~ v_pat;

  UPDATE voucher_entries
     SET description = regexp_replace(description, v_pat, v_new, 'g')
   WHERE organization_id = v_org AND description ~ v_pat;

  UPDATE sale_orders SET invoiced_sale_number = v_new
   WHERE organization_id = v_org AND invoiced_sale_number = v_old;
  UPDATE sale_returns SET original_sale_number = v_new
   WHERE organization_id = v_org AND original_sale_number = v_old;
  UPDATE salesman_commissions SET sale_number = v_new
   WHERE organization_id = v_org AND sale_id = p_sale_id;

  UPDATE sales SET sale_number = v_new, updated_at = now() WHERE id = p_sale_id;
  RETURN v_new;
END;
$$;

REVOKE ALL ON FUNCTION public.rename_sale_number(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rename_sale_number(uuid, text) TO authenticated;
