import { useCallback, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useOrganization } from "@/contexts/OrganizationContext";
import { getOrgSettingsRow } from "@/hooks/useSettings";
import { fetchShopRights } from "@/lib/data/waApp";
import { shopsWithoutMovedCopies } from "@/lib/myShopLinks";
import { shopDisplayName } from "@/lib/shopShortName";
import { waAppHomePath } from "@/lib/waApp";
import type { AppShop, ShopsOfLogin } from "@/lib/waAppScope";

const ALL_KEY = "ezzy:whatsapp-app-all-shops";
const readAll = (userId: string) => {
  try {
    return window.localStorage.getItem(ALL_KEY) === userId;
  } catch {
    return false;
  }
};

/** Every shop of this login and what it may use there. A shop without a right to WhatsApp says so when it opens. */
export function useWaAppShops(userId: string): ShopsOfLogin & { rightsPending: boolean } {
  const { currentOrganization, organizations, switchOrganization } = useOrganization();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const here = currentOrganization?.id;
  const mine = useMemo(() => shopsWithoutMovedCopies(organizations).filter((s) => !s.is_suspended || s.id === here), [organizations, here]);
  const shops = useMemo<AppShop[]>(
    () => mine.map((s) => ({ id: s.id, slug: s.slug, name: shopDisplayName(s, s.name || s.slug) })).sort((a, b) => Number(b.id === here) - Number(a.id === here) || a.name.localeCompare(b.name)),
    [mine, here],
  );
  const rights = useQuery({
    queryKey: ["wa-app-rights", userId, mine.map((s) => `${s.id}:${s.member_role ?? ""}`).sort().join(",")],
    queryFn: () => fetchShopRights(userId, mine, (id) => getOrgSettingsRow(queryClient, id)),
    enabled: !!userId && mine.length > 1,
    staleTime: 5 * 60_000,
  });

  // Kept on the phone, so the app opens again with all shops.
  const [picked, setPicked] = useState<boolean | null>(null);
  const saved = useMemo(() => readAll(userId), [userId]);
  const setAll = useCallback(
    (on: boolean) => {
      setPicked(on);
      try {
        if (on) window.localStorage.setItem(ALL_KEY, userId);
        else window.localStorage.removeItem(ALL_KEY);
      } catch {
        /* the next opening shows one shop */
      }
    },
    [userId],
  );

  const choose = useCallback(
    (id: string | null, sub = "") => {
      setAll(id === null);
      const shop = shops.find((s) => s.id === (id ?? here));
      if (!shop) return;
      if (shop.id !== here) switchOrganization(shop.id);
      navigate(`${waAppHomePath(shop.slug)}${sub ? `/${sub}` : ""}`, { replace: true });
    },
    [shops, here, switchOrganization, navigate, setAll],
  );

  const all = picked ?? saved;
  return useMemo(() => ({ shops, rights: rights.data, rightsPending: rights.isLoading, all, choose }), [shops, rights.data, rights.isLoading, all, choose]);
}
