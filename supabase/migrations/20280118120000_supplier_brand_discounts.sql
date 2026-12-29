-- SQL 235: Supplier brand-wise purchase discount (Dec 2026).
--
-- Supplier Master → "Brand-wise Discount" button (same window as Customer Master).
-- On Purchase Bill, after the supplier is picked, each item gets DISC % from the
-- supplier's row for the item's brand (when the product has no own Purchase Discount).
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.supplier_brand_discounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
  brand TEXT NOT NULL,
  discount_percent NUMERIC NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (supplier_id, brand)
);

ALTER TABLE public.supplier_brand_discounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view supplier brand discounts in their org" ON public.supplier_brand_discounts;
CREATE POLICY "Users can view supplier brand discounts in their org"
ON public.supplier_brand_discounts FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.get_user_organization_ids((select auth.uid()))));

DROP POLICY IF EXISTS "Users can insert supplier brand discounts in their org" ON public.supplier_brand_discounts;
CREATE POLICY "Users can insert supplier brand discounts in their org"
ON public.supplier_brand_discounts FOR INSERT TO authenticated
WITH CHECK (organization_id IN (SELECT public.get_user_organization_ids((select auth.uid()))));

DROP POLICY IF EXISTS "Users can update supplier brand discounts in their org" ON public.supplier_brand_discounts;
CREATE POLICY "Users can update supplier brand discounts in their org"
ON public.supplier_brand_discounts FOR UPDATE TO authenticated
USING (organization_id IN (SELECT public.get_user_organization_ids((select auth.uid()))));

DROP POLICY IF EXISTS "Users can delete supplier brand discounts in their org" ON public.supplier_brand_discounts;
CREATE POLICY "Users can delete supplier brand discounts in their org"
ON public.supplier_brand_discounts FOR DELETE TO authenticated
USING (organization_id IN (SELECT public.get_user_organization_ids((select auth.uid()))));

CREATE INDEX IF NOT EXISTS idx_supplier_brand_discounts_supplier_id ON public.supplier_brand_discounts(supplier_id);
CREATE INDEX IF NOT EXISTS idx_supplier_brand_discounts_org_id ON public.supplier_brand_discounts(organization_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.supplier_brand_discounts TO authenticated;

NOTIFY pgrst, 'reload schema';
