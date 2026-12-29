import { useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useOrganization } from "@/contexts/OrganizationContext";
import { shopsWithoutMovedCopies } from "@/lib/myShopLinks";
import { shopDisplayName } from "@/lib/shopShortName";
import { waAppHomePath } from "@/lib/waApp";

/** Every shop of this login, to switch between. A shop where the login has no right to WhatsApp says so when it opens. */
export function useWaAppShops() {
  const { currentOrganization, organizations, switchOrganization } = useOrganization();
  const navigate = useNavigate();
  const here = currentOrganization?.id;
  const shops = useMemo(
    () =>
      shopsWithoutMovedCopies(organizations)
        .filter((s) => !s.is_suspended || s.id === here)
        .map((s) => ({ id: s.id, slug: s.slug, name: shopDisplayName(s, s.name || s.slug) }))
        .sort((a, b) => Number(b.id === here) - Number(a.id === here)),
    [organizations, here],
  );
  const openShop = useCallback(
    (id: string) => {
      const shop = shops.find((s) => s.id === id);
      if (!shop || shop.id === here) return;
      switchOrganization(shop.id);
      navigate(waAppHomePath(shop.slug), { replace: true });
    },
    [shops, here, switchOrganization, navigate],
  );
  return { shops, openShop };
}
export type WaAppShops = ReturnType<typeof useWaAppShops>;
