import { useCallback } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import {
  findExactBrandDiscount,
  resolveBrandDiscountForProduct,
} from "@/utils/customerBrandDiscountLookup";

interface BrandDiscount {
  brand: string;
  discount_percent: number;
}

/** React Query key used by Sales Invoice / POS brand-discount lookup. */
export function customerBrandDiscountsMapQueryKey(customerId: string | null | undefined) {
  return ["customer-brand-discounts-map", customerId] as const;
}

/** React Query key used by BrandDiscountDialog list. */
export function customerBrandDiscountsDialogQueryKey(customerId: string | null | undefined) {
  return ["customer-brand-discounts", customerId] as const;
}

/** Invalidate every cache that reads customer_brand_discounts for a customer. */
export function invalidateCustomerBrandDiscountQueries(
  queryClient: QueryClient,
  customerId: string | null | undefined,
) {
  queryClient.invalidateQueries({ queryKey: customerBrandDiscountsDialogQueryKey(customerId) });
  queryClient.invalidateQueries({ queryKey: customerBrandDiscountsMapQueryKey(customerId) });
}

export function useCustomerBrandDiscounts(customerId: string | null) {
  const { currentOrganization } = useOrganization();
  const queryClient = useQueryClient();
  const orgId = currentOrganization?.id;

  const loadBrandDiscounts = useCallback(async (): Promise<BrandDiscount[]> => {
    if (!customerId || !orgId) return [];
    const { data, error } = await supabase
      .from("customer_brand_discounts")
      .select("brand, discount_percent")
      .eq("customer_id", customerId)
      .eq("organization_id", orgId);
    if (error) throw error;
    return (data || []) as BrandDiscount[];
  }, [customerId, orgId]);

  const { data: brandDiscounts = [], isLoading } = useQuery({
    queryKey: customerBrandDiscountsMapQueryKey(customerId),
    queryFn: loadBrandDiscounts,
    enabled: !!customerId && !!orgId,
    staleTime: 30000, // Cache for 30 seconds
  });

  // Get discount for a specific brand (0 when not configured or configured at 0%).
  const getBrandDiscount = useCallback((brand: string | null | undefined): number => {
    return findExactBrandDiscount(brandDiscounts, brand) ?? 0;
  }, [brandDiscounts]);

  /**
   * Match product brand field (including intentional 0%), then fall back to
   * tokens in product name only when that brand has no discount row.
   */
  const getBrandDiscountForProduct = useCallback((
    brand: string | null | undefined,
    productName?: string | null,
  ): number => {
    return resolveBrandDiscountForProduct(brandDiscounts, brand, productName);
  }, [brandDiscounts]);

  /**
   * Same as getBrandDiscountForProduct, but waits for the customer's list when it has not loaded
   * yet (an item scanned right after picking the customer). Reads the cache, so it is the same
   * list the screen shows; a failed read gives 0, as before.
   */
  const ensureBrandDiscountForProduct = useCallback(
    async (brand: string | null | undefined, productName?: string | null): Promise<number> => {
      if (!customerId || !orgId) return 0;
      try {
        const list = await queryClient.ensureQueryData({
          queryKey: customerBrandDiscountsMapQueryKey(customerId),
          queryFn: loadBrandDiscounts,
          staleTime: 30000,
        });
        return resolveBrandDiscountForProduct(list, brand, productName);
      } catch {
        return 0;
      }
    },
    [customerId, orgId, queryClient, loadBrandDiscounts],
  );

  // Check if customer has any brand discounts configured
  const hasBrandDiscounts = brandDiscounts.length > 0;

  return {
    brandDiscounts,
    getBrandDiscount,
    getBrandDiscountForProduct,
    ensureBrandDiscountForProduct,
    hasBrandDiscounts,
    isLoading,
  };
}
