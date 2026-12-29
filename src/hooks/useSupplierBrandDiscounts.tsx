import { useCallback } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { resolveBrandDiscountForProduct } from "@/utils/customerBrandDiscountLookup";

export interface SupplierBrandDiscount {
  brand: string;
  discount_percent: number;
}

/** React Query key used by Purchase Bill brand-discount lookup. */
export function supplierBrandDiscountsMapQueryKey(supplierId: string | null | undefined) {
  return ["supplier-brand-discounts-map", supplierId] as const;
}

/** React Query key used by the Supplier Master brand discount window. */
export function supplierBrandDiscountsDialogQueryKey(supplierId: string | null | undefined) {
  return ["supplier-brand-discounts", supplierId] as const;
}

export function invalidateSupplierBrandDiscountQueries(
  queryClient: QueryClient,
  supplierId: string | null | undefined,
) {
  void queryClient.invalidateQueries({ queryKey: supplierBrandDiscountsDialogQueryKey(supplierId) });
  void queryClient.invalidateQueries({ queryKey: supplierBrandDiscountsMapQueryKey(supplierId) });
}

/**
 * Supplier Master → Brand-wise Discount (SQL 235). Purchase Bill uses it to fill an item's
 * DISC % from the supplier's row for the item's brand. A shop that has not run SQL 235 yet
 * gets an empty list (no error on screen).
 */
export function useSupplierBrandDiscounts(supplierId: string | null | undefined) {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;

  const { data: brandDiscounts = [], isLoading, isFetched } = useQuery({
    queryKey: supplierBrandDiscountsMapQueryKey(supplierId),
    queryFn: async (): Promise<SupplierBrandDiscount[]> => {
      if (!supplierId || !orgId) return [];
      const { data, error } = await supabase
        .from("supplier_brand_discounts")
        .select("brand, discount_percent")
        .eq("supplier_id", supplierId)
        .eq("organization_id", orgId)
        .order("brand");
      if (error) {
        console.warn("Supplier brand discounts not loaded:", error.message);
        return [];
      }
      return (data || []) as SupplierBrandDiscount[];
    },
    enabled: !!supplierId && !!orgId,
    staleTime: 30000,
  });

  /** Brand match first (0% counts), then product-name words, same as customer brand discount. */
  const getBrandDiscountForProduct = useCallback(
    (brand: string | null | undefined, productName?: string | null): number =>
      resolveBrandDiscountForProduct(brandDiscounts, brand, productName),
    [brandDiscounts],
  );

  return {
    brandDiscounts,
    getBrandDiscountForProduct,
    hasBrandDiscounts: brandDiscounts.length > 0,
    isLoading,
    isFetched,
  };
}
