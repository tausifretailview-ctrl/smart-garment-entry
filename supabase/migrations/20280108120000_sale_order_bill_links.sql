-- SQL 224: Deleting a converted Sale Bill gives its qty back to the Sale Order (Dec 2026).
--
-- Before: Sale Order Dashboard → Convert to Sale Bill moved qty from pending to billed on each
-- order line, but nothing tied the bill to those lines. Deleting (or cancelling) the bill put the
-- stock back and left the order showing the items as billed, so they never came back as pending
-- (ARK COLLECTION SO/26-27/1, 25 Dec).
--
-- Now:
--   * sale_order_bill_links: one row per order line a bill took, with the qty it took. Written by
--     link_sale_to_order_lines right after Convert saves the bill (also for Merge into one bill).
--   * A trigger on sales: when a linked bill is deleted or cancelled, each line gets its qty back
--     (pending up, billed down) and the order goes back to Pending / Partial. Restoring the bill
--     (Recycle Bin) takes the qty again and the order becomes Partial / Completed again.
--   * Removing a bill for good (Recycle Bin → delete forever) after a delete changes nothing more;
--     removing a live linked bill for good gives the qty back first.
-- Bills converted before this SQL have no links, so they are not changed.
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.sale_order_bill_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  sale_id uuid NOT NULL,
  order_id uuid NOT NULL,
  sale_order_item_id uuid NOT NULL,
  qty numeric NOT NULL CHECK (qty > 0),
  -- Set while the bill is deleted / cancelled and the qty is back on the order.
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid()
);

CREATE INDEX IF NOT EXISTS idx_sale_order_bill_links_sale ON public.sale_order_bill_links (sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_order_bill_links_item ON public.sale_order_bill_links (sale_order_item_id);
CREATE INDEX IF NOT EXISTS idx_sale_order_bill_links_org ON public.sale_order_bill_links (organization_id, created_at DESC);

ALTER TABLE public.sale_order_bill_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members read their shop's order bill links" ON public.sale_order_bill_links;
CREATE POLICY "Members read their shop's order bill links" ON public.sale_order_bill_links
  FOR SELECT TO authenticated
  USING (organization_id IN (SELECT public.get_user_organization_ids(auth.uid())));
-- Rows are written only by link_sale_to_order_lines and the trigger below (SECURITY DEFINER).

-- ---------------------------------------------------------------------------
-- Record which order lines a converted bill took.
-- p_links: [{"sale_order_item_id": "...", "qty": 4}, ...]
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.link_sale_to_order_lines(
  p_org_id uuid,
  p_sale_id uuid,
  p_links jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  IF p_org_id IS NULL OR p_sale_id IS NULL THEN
    RAISE EXCEPTION 'p_org_id and p_sale_id are required';
  END IF;
  IF auth.role() = 'anon'
     OR (auth.role() = 'authenticated'
         AND NOT (p_org_id IN (SELECT public.get_user_organization_ids(auth.uid())))) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM sales WHERE id = p_sale_id AND organization_id = p_org_id) THEN
    RAISE EXCEPTION 'Bill not found in this shop';
  END IF;

  INSERT INTO sale_order_bill_links (organization_id, sale_id, order_id, sale_order_item_id, qty)
  SELECT p_org_id, p_sale_id, soi.order_id, soi.id, sum(x.qty)
  FROM jsonb_to_recordset(coalesce(p_links, '[]'::jsonb)) AS x(sale_order_item_id uuid, qty numeric)
  JOIN sale_order_items soi ON soi.id = x.sale_order_item_id
  JOIN sale_orders so ON so.id = soi.order_id AND so.organization_id = p_org_id
  WHERE coalesce(x.qty, 0) > 0
    -- A retry of the same call does not count the same line twice.
    AND NOT EXISTS (
      SELECT 1 FROM sale_order_bill_links l WHERE l.sale_id = p_sale_id AND l.sale_order_item_id = soi.id
    )
  GROUP BY soi.order_id, soi.id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.link_sale_to_order_lines(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_sale_to_order_lines(uuid, uuid, jsonb) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Give the qty back (p_back = true) or take it again (false) for one bill's links,
-- then set each touched order's status from its lines.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sale_order_links_apply(p_sale_id uuid, p_back boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_orders uuid[];
BEGIN
  IF p_back THEN
    WITH l AS (
      UPDATE sale_order_bill_links
      SET released_at = now()
      WHERE sale_id = p_sale_id AND released_at IS NULL
      RETURNING sale_order_item_id, order_id, qty
    ), per_item AS (
      SELECT sale_order_item_id, sum(qty) AS qty FROM l GROUP BY sale_order_item_id
    ), upd AS (
      UPDATE sale_order_items soi
      SET pending_qty = least(coalesce(soi.order_qty, 0), coalesce(soi.pending_qty, 0) + per_item.qty),
          fulfilled_qty = greatest(0, coalesce(soi.fulfilled_qty, 0) - per_item.qty)
      FROM per_item
      WHERE soi.id = per_item.sale_order_item_id
      RETURNING soi.order_id
    )
    SELECT array_agg(DISTINCT order_id) INTO v_orders FROM upd;
  ELSE
    WITH l AS (
      UPDATE sale_order_bill_links
      SET released_at = NULL
      WHERE sale_id = p_sale_id AND released_at IS NOT NULL
      RETURNING sale_order_item_id, order_id, qty
    ), per_item AS (
      SELECT sale_order_item_id, sum(qty) AS qty FROM l GROUP BY sale_order_item_id
    ), upd AS (
      UPDATE sale_order_items soi
      SET pending_qty = greatest(0, coalesce(soi.pending_qty, 0) - per_item.qty),
          fulfilled_qty = least(coalesce(soi.order_qty, 0), coalesce(soi.fulfilled_qty, 0) + per_item.qty)
      FROM per_item
      WHERE soi.id = per_item.sale_order_item_id
      RETURNING soi.order_id
    )
    SELECT array_agg(DISTINCT order_id) INTO v_orders FROM upd;
  END IF;

  IF v_orders IS NULL THEN
    RETURN;
  END IF;

  -- Status from the lines: nothing billed → pending, nothing pending → confirmed (Completed),
  -- else partial. Only orders still in that flow (not cancelled, invoiced by hand or deleted).
  UPDATE sale_orders so
  SET status = CASE
        WHEN t.pending <= 0 THEN 'confirmed'
        WHEN t.billed <= 0 THEN 'pending'
        ELSE 'partial'
      END,
      updated_at = now()
  FROM (
    SELECT soi.order_id,
           sum(coalesce(soi.pending_qty, 0)) AS pending,
           sum(coalesce(soi.fulfilled_qty, 0)) AS billed
    FROM sale_order_items soi
    WHERE soi.order_id = ANY (v_orders) AND soi.deleted_at IS NULL
    GROUP BY soi.order_id
  ) t
  WHERE so.id = t.order_id
    AND so.deleted_at IS NULL
    AND lower(coalesce(so.status, '')) IN ('pending', 'partial', 'confirmed');
END;
$$;

REVOKE ALL ON FUNCTION public.sale_order_links_apply(uuid, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_sale_order_links_follow_bill()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_was_live boolean;
  v_is_live boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.sale_order_links_apply(OLD.id, true);
    DELETE FROM sale_order_bill_links WHERE sale_id = OLD.id;
    RETURN OLD;
  END IF;

  v_was_live := OLD.deleted_at IS NULL AND coalesce(OLD.is_cancelled, false) = false;
  v_is_live := NEW.deleted_at IS NULL AND coalesce(NEW.is_cancelled, false) = false;
  IF v_was_live = v_is_live THEN
    RETURN NEW;
  END IF;
  -- Cheap skip for the many bills that never came from an order.
  IF NOT EXISTS (SELECT 1 FROM sale_order_bill_links WHERE sale_id = NEW.id) THEN
    RETURN NEW;
  END IF;
  PERFORM public.sale_order_links_apply(NEW.id, v_was_live AND NOT v_is_live);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sale_order_links_follow_bill ON public.sales;
CREATE TRIGGER trg_sale_order_links_follow_bill
  AFTER UPDATE OF deleted_at, is_cancelled ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sale_order_links_follow_bill();

DROP TRIGGER IF EXISTS trg_sale_order_links_follow_bill_delete ON public.sales;
CREATE TRIGGER trg_sale_order_links_follow_bill_delete
  BEFORE DELETE ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sale_order_links_follow_bill();

-- Checks (read-only) after running:
--   SELECT count(*) FROM public.sale_order_bill_links;
--   SELECT tgname FROM pg_trigger WHERE tgname LIKE 'trg_sale_order_links_follow_bill%';
