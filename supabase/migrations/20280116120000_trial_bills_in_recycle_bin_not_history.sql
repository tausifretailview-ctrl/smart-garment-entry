-- SQL 232: Bills in the Recycle Bin no longer keep a product in Product Master (Dec 2026).
--
-- Report (Tausif, 28 Dec 2026, SONIBROS): a trial purchase and trial sale were made, both deleted,
-- but the products stayed at 0 qty, and Product Dashboard > Delete said "Nothing deleted: still
-- have stock or live transactions". Check SQL showed: T SHIRT D/S-MADE IN 90S and PANT had only
-- deleted purchase bills and deleted sales (movements purchase / soft_delete_purchase / sale /
-- soft_delete_sale).
--
-- Why:
--   * Purchase bill delete (SQL 221 helper) and recycle_unsaved_purchase_products counted ANY sale
--     line, also of a sale in the Recycle Bin.
--   * Product delete (_product_has_active_references) counted every stock movement except a purchase
--     line that no longer exists at all. A deleted bill keeps its lines (soft deleted), so its
--     purchase + reversal movements, and a deleted sale's sale + reversal movements, always blocked.
--
-- After:
--   * Lines of documents in the Recycle Bin are not history: only live lines on live documents count.
--   * Stock movements of one document + item that net to zero are ignored when that document is a
--     purchase bill or sale in the Recycle Bin (or, as before, the purchase line is gone).
--   * Restoring a sale, return, order, quotation, challan or purchase from the Recycle Bin brings its
--     products and sizes back too (trigger on the item tables), so nothing points at a deleted item.
-- Needs SQL 221 (run that first). Safe to run more than once.

-- 1. Restoring a line brings back its product and size ---------------------------------------------

CREATE OR REPLACE FUNCTION public._restore_product_of_restored_line()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row jsonb := to_jsonb(NEW);
  v_product uuid := NULLIF(v_row->>'product_id', '')::uuid;
  v_variant uuid := NULLIF(COALESCE(v_row->>'variant_id', v_row->>'sku_id'), '')::uuid;
BEGIN
  IF v_variant IS NOT NULL THEN
    UPDATE public.product_variants
    SET deleted_at = NULL, deleted_by = NULL, updated_at = now()
    WHERE id = v_variant AND deleted_at IS NOT NULL;
    IF v_product IS NULL THEN
      SELECT product_id INTO v_product FROM public.product_variants WHERE id = v_variant;
    END IF;
  END IF;
  IF v_product IS NOT NULL THEN
    UPDATE public.products
    SET deleted_at = NULL, deleted_by = NULL, updated_at = now()
    WHERE id = v_product AND deleted_at IS NOT NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public._restore_product_of_restored_line() FROM PUBLIC, anon, authenticated;

DO $t$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'sale_items', 'sale_return_items', 'purchase_return_items', 'purchase_order_items',
    'quotation_items', 'sale_order_items', 'delivery_challan_items', 'purchase_items'
  ] LOOP
    IF to_regclass('public.' || v_table) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS trg_restore_product_of_restored_line ON public.%I', v_table);
    EXECUTE format(
      'CREATE TRIGGER trg_restore_product_of_restored_line AFTER UPDATE OF deleted_at ON public.%I
         FOR EACH ROW WHEN (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL)
         EXECUTE FUNCTION public._restore_product_of_restored_line()', v_table);
  END LOOP;
END
$t$;

-- 2. Live history only ---------------------------------------------------------------------------

-- True when the product is on a live line of a live sale / return / order / quotation / challan.
CREATE OR REPLACE FUNCTION public._product_has_live_document_lines(p_product_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    EXISTS (SELECT 1 FROM public.sale_items x JOIN public.sales h ON h.id = x.sale_id
            WHERE x.product_id = p_product_id AND x.deleted_at IS NULL AND h.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.sale_items x JOIN public.sales h ON h.id = x.sale_id
               JOIN public.product_variants pv ON pv.id = x.variant_id
               WHERE pv.product_id = p_product_id AND x.deleted_at IS NULL AND h.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.sale_return_items x JOIN public.sale_returns h ON h.id = x.return_id
               WHERE x.product_id = p_product_id AND x.deleted_at IS NULL AND h.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.purchase_return_items x JOIN public.purchase_returns h ON h.id = x.return_id
               WHERE x.product_id = p_product_id AND x.deleted_at IS NULL AND h.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.purchase_order_items x JOIN public.purchase_orders h ON h.id = x.order_id
               WHERE x.product_id = p_product_id AND x.deleted_at IS NULL AND h.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.quotation_items x JOIN public.quotations h ON h.id = x.quotation_id
               WHERE x.product_id = p_product_id AND x.deleted_at IS NULL AND h.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.sale_order_items x JOIN public.sale_orders h ON h.id = x.order_id
               WHERE x.product_id = p_product_id AND x.deleted_at IS NULL AND h.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.delivery_challan_items x JOIN public.delivery_challans h ON h.id = x.challan_id
               WHERE x.product_id = p_product_id AND x.deleted_at IS NULL AND h.deleted_at IS NULL);
$$;
REVOKE ALL ON FUNCTION public._product_has_live_document_lines(uuid) FROM PUBLIC, anon, authenticated;

-- Purchase bill delete: a product born on this bill goes with it unless it has LIVE history.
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
    AND NOT public._product_has_live_document_lines(p_product_id)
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
REVOKE EXECUTE ON FUNCTION public._product_is_new_without_other_history(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Purchase Entry cleanup (SQL 221 part 2), live history only.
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
    AND NOT public._product_has_live_document_lines(p.id)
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
REVOKE EXECUTE ON FUNCTION public.recycle_unsaved_purchase_products(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recycle_unsaved_purchase_products(uuid, uuid[]) TO authenticated, service_role;

-- 3. Product Dashboard delete: movements of a bill / sale in the Recycle Bin that net to zero -----

CREATE OR REPLACE FUNCTION public._stock_movement_is_reversed_purchase_line(
  p_reference_id uuid,
  p_variant_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_reference_id IS NOT NULL
    AND COALESCE((
      SELECT SUM(sm.quantity)
      FROM public.stock_movements sm
      WHERE sm.reference_id = p_reference_id
        AND sm.variant_id = p_variant_id
    ), 0) = 0
    AND (
      -- Document in the Recycle Bin: its own movements reversed each other.
      EXISTS (SELECT 1 FROM public.purchase_bills pb
              WHERE pb.id = p_reference_id AND pb.deleted_at IS NOT NULL)
      OR EXISTS (SELECT 1 FROM public.sales s
                 WHERE s.id = p_reference_id AND s.deleted_at IS NOT NULL)
      -- As before: the purchase line was taken off the bill (purchase movements only).
      OR (
        NOT EXISTS (
          SELECT 1 FROM public.purchase_items pi
          WHERE pi.bill_id = p_reference_id AND pi.sku_id = p_variant_id)
        AND NOT EXISTS (
          SELECT 1 FROM public.stock_movements sm
          WHERE sm.reference_id = p_reference_id
            AND sm.variant_id = p_variant_id
            AND sm.movement_type NOT IN (
              'purchase', 'purchase_delete', 'purchase_increase', 'purchase_decrease',
              'purchase_sku_change_in', 'purchase_sku_change_out', 'purchase_edit',
              'soft_delete_purchase', 'restore_purchase'))
      )
    );
$$;

COMMENT ON FUNCTION public._stock_movement_is_reversed_purchase_line(uuid, uuid) IS
  'SQL 232: true when the movements for (document, variant) net to zero and the document is a purchase bill or sale in the Recycle Bin, or the purchase line was taken off the bill.';
REVOKE EXECUTE ON FUNCTION public._stock_movement_is_reversed_purchase_line(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Result: both should say true.
SELECT
  EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'recycle_unsaved_purchase_products') AS sql221_run,
  EXISTS (SELECT 1 FROM pg_proc WHERE proname = '_product_has_live_document_lines') AS sql232_run;
