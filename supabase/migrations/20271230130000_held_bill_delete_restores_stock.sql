-- SQL197: a held (parked) POS bill can only be deleted in a way that puts its stock back.
--
-- A held bill takes its items out of stock when it is parked. The POS "Delete held bill"
-- button used to set sales.deleted_at directly, so the bill disappeared but its items stayed
-- out of stock (VELVET, Hold/26-27/3, deleted 31 Aug 2026: ENAMOR A027 PEARL stock stayed 0
-- until the 17 Dec stock repair). The app now calls soft_delete_sale, which adds the stock
-- back and marks the lines deleted before it marks the bill deleted.
--
-- This trigger refuses the old way for held bills: deleting a held bill while it still has
-- live item lines is stopped with a message, so an old open POS tab cannot do it again.
-- soft_delete_sale is not affected (its lines are already marked deleted by then).
-- Only held bills (status hold or number Hold/...) are checked. No data is changed when this
-- is run. Safe to run twice. To undo: DROP TRIGGER trg_sales_held_delete_keeps_stock ON public.sales;

CREATE OR REPLACE FUNCTION public.guard_held_sale_delete_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
     AND (lower(coalesce(OLD.payment_status, '')) = 'hold' OR coalesce(OLD.sale_number, '') LIKE 'Hold/%')
     AND EXISTS (
       SELECT 1 FROM public.sale_items si
       WHERE si.sale_id = OLD.id
         AND si.deleted_at IS NULL
         AND si.variant_id IS NOT NULL
         AND coalesce(si.quantity, 0) > 0
     ) THEN
    RAISE EXCEPTION 'This held bill still has items. Reload the page (Ctrl+F5) and delete it again so its stock is put back.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_held_sale_delete_stock() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sales_held_delete_keeps_stock ON public.sales;
CREATE TRIGGER trg_sales_held_delete_keeps_stock
BEFORE UPDATE OF deleted_at ON public.sales
FOR EACH ROW
EXECUTE FUNCTION public.guard_held_sale_delete_stock();
