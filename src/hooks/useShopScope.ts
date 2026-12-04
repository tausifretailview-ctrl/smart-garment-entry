import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useGroupShops } from "@/hooks/useGroupShops";
import {
  ALL_SHOPS,
  THIS_SHOP,
  defaultShopScope,
  scopeShopIds,
  shopHasNoBills,
  shopScopeKey,
  type ShopScope,
} from "@/lib/data/shopScope";
import type { GroupShop } from "@/lib/data/groupShops";

const storageKey = (page: string, orgId: string) => `ezzy:shop-scope:${page}:${orgId}`;

function readScope(page: string, orgId: string | undefined): ShopScope | null {
  if (!orgId) return null;
  try {
    return localStorage.getItem(storageKey(page, orgId)) || null;
  } catch {
    return null;
  }
}

export type ShopScopeState = {
  /** The login is admin in 2+ shops: the picker shows. */
  multiShop: boolean;
  shops: GroupShop[];
  scope: ShopScope;
  setScope: (scope: ShopScope) => void;
  /** Organization ids the screen reads (the current shop alone by default). */
  shopIds: string[];
  /** For query keys: null while only this shop is shown, so existing keys stay unchanged. */
  scopeKey: string | null;
  /** Other shops are in the figures. */
  isCrossShop: boolean;
  shopName: (orgId: string | null | undefined) => string;
  /** This login's shop has no bills of its own (the owner's head-office account): opens on all shops. */
  headOffice: boolean;
};

/**
 * Shop picker state for a dashboard (`page` names the screen). The choice is kept per screen
 * and per current shop on this computer. With no saved choice, a head-office login (no bills of
 * its own, e.g. Patel R Choice "ADMIN") opens on all shops; any other shop opens on itself.
 */
export function useShopScope(page: string): ShopScopeState {
  const { currentOrganization, organizationRole } = useOrganization();
  const orgId = currentOrganization?.id;
  const shops = useGroupShops(organizationRole === "admin");
  const multiShop = shops.length > 1;
  const [saved, setSaved] = useState<ShopScope | null>(() => readScope(page, orgId));
  const { data: headOffice = false } = useQuery({
    queryKey: ["shop-scope-head-office", orgId],
    enabled: multiShop && !!orgId,
    staleTime: 30 * 60_000,
    queryFn: () => shopHasNoBills(supabase as never, orgId!),
  });
  const scope = defaultShopScope(saved, headOffice);

  useEffect(() => {
    setSaved(readScope(page, orgId));
  }, [page, orgId]);

  const setScope = useCallback(
    (next: ShopScope) => {
      setSaved(next);
      if (!orgId) return;
      try {
        // Saved even for "This shop": a head office would otherwise reopen on all shops.
        localStorage.setItem(storageKey(page, orgId), next);
      } catch {
        // Private window: the choice lasts until the screen closes.
      }
    },
    [page, orgId],
  );

  const shopIds = useMemo(
    () => scopeShopIds(multiShop ? scope : THIS_SHOP, orgId, shops.map((s) => s.id)),
    [multiShop, scope, orgId, shops],
  );
  const scopeKey = shopScopeKey(orgId, shopIds);

  const shopName = useCallback(
    (id: string | null | undefined) =>
      shops.find((s) => s.id === id)?.name ?? (id === orgId ? currentOrganization?.name ?? "This shop" : "Other shop"),
    [shops, orgId, currentOrganization?.name],
  );

  return {
    multiShop,
    shops,
    scope: multiShop && (scope === ALL_SHOPS || shops.some((s) => s.id === scope)) ? scope : THIS_SHOP,
    setScope,
    shopIds,
    scopeKey,
    isCrossShop: scopeKey !== null,
    shopName,
    headOffice,
  };
}
