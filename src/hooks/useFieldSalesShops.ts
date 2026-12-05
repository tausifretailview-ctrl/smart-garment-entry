import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { fieldSalesHomePath, fieldSalesShopChoices } from "@/lib/fieldSalesShops";

export const fieldSalesShopsQueryKey = (userId: string | undefined) => ["field-sales-shops", userId] as const;

/**
 * Shops where this login has Field Sales (an Employee Master row with this login and Field
 * Sales on). The row rules show only the login's own shops, so no shop list is sent.
 */
export function useFieldSalesShops() {
  const { user } = useAuth();
  const { currentOrganization, organizations, switchOrganization } = useOrganization();
  const navigate = useNavigate();
  const userId = user?.id;
  // Only a login in two or more shops can switch: one shop needs no read.
  const enabled = !!userId && organizations.length > 1;

  const { data: accessShopIds } = useQuery({
    queryKey: fieldSalesShopsQueryKey(userId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("employees")
        .select("organization_id")
        .eq("user_id", userId!)
        .eq("field_sales_access", true)
        .is("deleted_at", null);
      if (error) throw error;
      return [...new Set((data ?? []).map((r) => String((r as { organization_id: string }).organization_id)))];
    },
    enabled,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const shops = useMemo(
    () => (enabled && accessShopIds ? fieldSalesShopChoices(organizations, accessShopIds) : []),
    [enabled, accessShopIds, organizations],
  );

  const openShop = useCallback(
    (shopId: string) => {
      const shop = shops.find((s) => s.id === shopId);
      if (!shop) return;
      if (shop.id !== currentOrganization?.id) switchOrganization(shop.id);
      navigate(fieldSalesHomePath(shop.slug));
    },
    [shops, currentOrganization?.id, switchOrganization, navigate],
  );

  return {
    shops,
    /** More than one shop: the header offers the switch. */
    canSwitch: shops.length > 1,
    openShop,
  };
}
