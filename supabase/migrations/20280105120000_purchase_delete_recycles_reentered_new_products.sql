-- SQL 221: Purchase bill delete recycles new products even after an earlier deleted bill (Dec 2026).
--
-- Report (Tausif, 25 Dec 2026): a user adds new products on a purchase, deletes the purchase,
-- makes a new purchase with + Add New Product again, and Product Master then has the product
-- twice: one at 0 stock, one with the stock.
--
-- soft_delete_purchase_bill already moves a product master to the Recycle Bin with the bill when
-- the bill created it and it has no other history (SQL of 31 Oct 2026). The "no other history"
-- check counted purchase lines of ANY other bill, also bills already in the Recycle Bin. So a
-- product that had been on an earlier deleted bill counted as "bought before" and was kept.
--
-- Change: only live lines on live bills count as other purchase history. Restoring a deleted bill
-- from the Recycle Bin still brings its products back (restore_purchase_bill undeletes them).
-- Sales, returns, orders, quotations, challans and opening stock still keep the product, deleted
-- or not, because restoring those does not bring a product back.
--
--
-- Part 2: products made with + Add New Product that never get saved on a bill.
-- Add New Product saves the product master at once. When the purchase is then discarded, the line
-- is removed, or a saved line is deleted while editing, the product stayed at 0 stock. The check
-- of 25 Dec 2026 found 286 such products across shops, most with a same-name product holding stock.
-- recycle_unsaved_purchase_products(shop, product ids) is called by Purchase Entry after a Save
-- and when a bill is discarded. It moves a product to the Recycle Bin only when ALL hold:
--   * made from Purchase Entry (created_in_purchase), live, every size at 0 stock, no opening qty
--   * no live line on a live purchase bill
--   * no sale / sale return / purchase return / purchase order / quotation / sale order / challan line
--   * not on another user's unsaved purchase draft
--
-- Only this helper is replaced; soft_delete_purchase_bill (as patched on the database) is untouched.
-- Safe to run more than once.

CREATE OR REPLACE FUNCTION public._product_is_new_without_other_history(
  p_organization_id uuid,
  p_product_id uuid,
  p_bill_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    NOT EXISTS (
      SELECT 1
      FROM public.purchase_items pi
      JOIN public.purchase_bills pb ON pb.id = pi.bill_id
      WHERE pi.product_id = p_product_id
        AND pi.bill_id IS DISTINCT FROM p_bill_id
        AND pi.deleted_at IS NULL
        AND pb.deleted_at IS NULL
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.sale_items si
      WHERE si.product_id = p_product_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.sale_items si
      JOIN public.product_variants pv ON pv.id = si.variant_id
      WHERE pv.product_id = p_product_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.sale_return_items sri
      WHERE sri.product_id = p_product_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.purchase_return_items pri
      WHERE pri.product_id = p_product_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.purchase_order_items poi
      WHERE poi.product_id = p_product_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.quotation_items qi
      WHERE qi.product_id = p_product_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.sale_order_items soi
      WHERE soi.product_id = p_product_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.delivery_challan_items dci
      WHERE dci.product_id = p_product_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.product_variants pv
      WHERE pv.product_id = p_product_id
        AND COALESCE(pv.opening_qty, 0) > 0
    )
    AND (
      COALESCE((SELECT p.created_in_purchase FROM public.products p WHERE p.id = p_product_id), false)
      OR EXISTS (
        SELECT 1
        FROM public.products p
        JOIN public.purchase_bills pb ON pb.id = p_bill_id
        WHERE p.id = p_product_id
          AND p.organization_id = p_organization_id
          AND p.created_at >= pb.created_at - INTERVAL '2 hours'
      )
    );
$$;

COMMENT ON FUNCTION public._product_is_new_without_other_history(uuid, uuid, uuid) IS
  'True when this product master was born on p_bill_id: no live purchase line on another live bill, no sale/return/order history, no opening stock, and either created_in_purchase or created within 2 hours of the bill (SQL 221).';

REVOKE EXECUTE ON FUNCTION public._product_is_new_without_other_history(uuid, uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._product_is_new_without_other_history(uuid, uuid, uuid) FROM anon;
-- Only soft_delete_purchase_bill (SECURITY DEFINER, runs as owner) calls this helper; app users
-- never call it directly, so it is not callable by them.
REVOKE EXECUTE ON FUNCTION public._product_is_new_without_other_history(uuid, uuid, uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public._product_is_new_without_other_history(uuid, uuid, uuid) TO service_role;

-- Part 2 -----------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.recycle_unsaved_purchase_products(
  p_organization_id uuid,
  p_product_ids uuid[]
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ids uuid[];
  v_count integer := 0;
BEGIN
  PERFORM public._assert_org_access(p_organization_id);

  IF p_product_ids IS NULL OR cardinality(p_product_ids) = 0 THEN
    RETURN 0;
  END IF;

  SELECT array_agg(p.id) INTO v_ids
  FROM public.products p
  WHERE p.organization_id = p_organization_id
    AND p.id = ANY (p_product_ids)
    AND p.deleted_at IS NULL
    AND COALESCE(p.created_in_purchase, false)
    AND NOT EXISTS (
      SELECT 1 FROM public.product_variants pv
      WHERE pv.product_id = p.id AND pv.deleted_at IS NULL
        AND (COALESCE(pv.stock_qty, 0) <> 0 OR COALESCE(pv.opening_qty, 0) > 0))
    AND NOT EXISTS (
      SELECT 1 FROM public.purchase_items pi
      JOIN public.purchase_bills pb ON pb.id = pi.bill_id
      WHERE pi.product_id = p.id AND pi.deleted_at IS NULL AND pb.deleted_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM public.sale_items x WHERE x.product_id = p.id)
    AND NOT EXISTS (
      SELECT 1 FROM public.sale_items x
      JOIN public.product_variants pv ON pv.id = x.variant_id
      WHERE pv.product_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.sale_return_items x WHERE x.product_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.purchase_return_items x WHERE x.product_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.purchase_order_items x WHERE x.product_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.quotation_items x WHERE x.product_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.sale_order_items x WHERE x.product_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.delivery_challan_items x WHERE x.product_id = p.id)
    AND NOT EXISTS (
      SELECT 1 FROM public.drafts d
      WHERE d.organization_id = p_organization_id
        AND d.created_by IS DISTINCT FROM auth.uid()
        AND strpos(d.draft_data::text, p.id::text) > 0);

  IF v_ids IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.product_variants
  SET deleted_at = now(), deleted_by = auth.uid(), updated_at = now()
  WHERE product_id = ANY (v_ids) AND deleted_at IS NULL;

  UPDATE public.products
  SET deleted_at = now(), deleted_by = auth.uid(), updated_at = now()
  WHERE id = ANY (v_ids) AND deleted_at IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  RETURN v_count;
END;
$$;

COMMENT ON FUNCTION public.recycle_unsaved_purchase_products(uuid, uuid[]) IS
  'SQL 221: Recycle Bin for products made by Purchase Entry + Add New Product that never got saved on a live bill and have no other history.';

REVOKE EXECUTE ON FUNCTION public.recycle_unsaved_purchase_products(uuid, uuid[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.recycle_unsaved_purchase_products(uuid, uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.recycle_unsaved_purchase_products(uuid, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.recycle_unsaved_purchase_products(uuid, uuid[]) TO service_role;

-- Result: is the delete step on this database? Both columns should say yes.
SELECT
  (pg_get_functiondef('public.soft_delete_purchase_bill(uuid, uuid)'::regprocedure)
     ILIKE '%_product_is_new_without_other_history%') AS bill_delete_recycles_new_products,
  (pg_get_functiondef('public._product_is_new_without_other_history(uuid, uuid, uuid)'::regprocedure)
     ILIKE '%pb.deleted_at IS NULL%') AS sql221_installed,
  EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'recycle_unsaved_purchase_products') AS unsaved_cleanup_installed;
