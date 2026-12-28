import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { shopsWithoutMovedCopies } from "@/lib/myShopLinks";
import { dispatchAppHomePath, dispatchAppShopChoices, isMissingDispatchAppSql } from "@/lib/dispatchApp";

// SQL 201 columns are not in the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const dispatchAppShopsQueryKey = (userId: string | undefined) => ["dispatch-app-shops", userId] as const;

/**
 * Shops where this login may use the Dispatch app (owner/manager, or "Dispatch App Access" in
 * that shop's Employee Master), for the header's shop switch. The row rules show only the
 * login's own employee rows, so no shop list is sent.
 */
export function useDispatchAppShops() {
  const { user } = useAuth();
  const { currentOrganization, organizations, switchOrganization } = useOrganization();
  const navigate = useNavigate();
  const userId = user?.id;
  // Only a login in two or more shops can switch: one shop needs no read.
  const enabled = !!userId && organizations.length > 1;

  const { data: accessShopIds } = useQuery({
    queryKey: dispatchAppShopsQueryKey(userId),
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await db
        .from("employees")
        .select("organization_id")
        .eq("user_id", userId!)
        .eq("dispatch_app_access", true)
        .is("deleted_at", null);
      if (error) {
        if (isMissingDispatchAppSql(error)) return [];
        throw error;
      }
      return [...new Set(((data ?? []) as { organization_id: string }[]).map((r) => String(r.organization_id)))];
    },
    enabled,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const shops = useMemo(
    () => (enabled ? dispatchAppShopChoices(shopsWithoutMovedCopies(organizations), accessShopIds ?? []) : []),
    [enabled, accessShopIds, organizations],
  );

  // The login's other shops, where the Dispatch app is not turned on: listed (not to open) so
  // the staff see every shop of the login, like the Owner app's shop switch.
  const otherShops = useMemo(() => {
    if (!enabled || !accessShopIds) return [];
    const open = new Set(shops.map((s) => s.id));
    return shopsWithoutMovedCopies(organizations).filter((s) => !s.is_suspended && !open.has(s.id) && s.id !== currentOrganization?.id);
  }, [enabled, accessShopIds, shops, organizations, currentOrganization?.id]);

  const openShop = useCallback(
    (shopId: string) => {
      const shop = shops.find((s) => s.id === shopId);
      if (!shop) return;
      if (shop.id !== currentOrganization?.id) switchOrganization(shop.id);
      navigate(dispatchAppHomePath(shop.slug));
    },
    [shops, currentOrganization?.id, switchOrganization, navigate],
  );

  return {
    shops,
    otherShops,
    /** More than one shop: the header offers the switch. */
    canSwitch: shops.length > 1,
    openShop,
  };
}
