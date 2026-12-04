-- SQL 137: Merge products failed with "Line 1: purchase barcode 250002816 does not match stocked
-- item 27dd688c-… (barcode ) and no live item holds that barcode" (Lucky Sales, Dec 2026).
--
-- The purchase-line check (trg_purchase_item_match_existing_barcode, SQL of 08-12-2026) makes a
-- line's barcode match the item it stocked. It ran on EVERY change to a purchase line, so when
-- Merge products only moved old lines to the kept product, it re-checked old lines saved before
-- the check existed. One such line points at an item deleted long ago, so the whole merge was
-- refused (nothing was changed).
--
-- Change: an update that keeps the line's item (sku_id) and barcode, on a line that was not
-- deleted, is not checked again. New lines, a changed item or barcode, and restoring a deleted
-- line are still checked as before, so purchase saves are protected exactly as now.
-- Only this trigger function changes. Safe to run more than once.

CREATE OR REPLACE FUNCTION public.trg_purchase_item_match_existing_barcode()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $$
DECLARE
  v_org uuid;
  v_sku uuid;
  v_product uuid;
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- SQL 137: same item and barcode as before (e.g. merge moving the line to the kept product,
  -- or a note / price edit): nothing to re-match.
  IF TG_OP = 'UPDATE'
     AND OLD.deleted_at IS NULL
     AND NEW.sku_id IS NOT DISTINCT FROM OLD.sku_id
     AND NEW.barcode IS NOT DISTINCT FROM OLD.barcode THEN
    RETURN NEW;
  END IF;

  SELECT pb.organization_id
  INTO v_org
  FROM public.purchase_bills pb
  WHERE pb.id = NEW.bill_id;

  IF v_org IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT r.sku_id, r.product_id
  INTO v_sku, v_product
  FROM public.resolve_purchase_line_existing_barcode(
    v_org,
    NEW.sku_id,
    NEW.product_id,
    NEW.barcode,
    NEW.size,
    NEW.line_number
  ) r;

  IF v_sku IS NOT NULL THEN
    NEW.sku_id := v_sku;
    IF v_product IS NOT NULL THEN
      NEW.product_id := v_product;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.trg_purchase_item_match_existing_barcode() IS
  'BEFORE INSERT/UPDATE backstop: purchase_items.barcode must match the live barcode of sku_id, else rematch to the existing item. Not re-checked on an update that keeps sku_id and barcode (SQL 137). Runs during bulk purchase save (does not honour app.bulk_purchase_insert).';

-- Check (read-only) after running: prints true.
--   SELECT position('SQL 137' IN pg_get_functiondef('public.trg_purchase_item_match_existing_barcode'::regproc)) > 0;
--
-- Then run SQL 136 step 2 again (the FLEXI C1 merge), then its check.
