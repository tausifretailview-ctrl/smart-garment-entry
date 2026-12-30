import { useQuery } from "@tanstack/react-query";
import { fetchLinkedShops, fetchSavedLinks } from "@/lib/data/waApp";
import { useWaApp } from "./WaAppContext";

/**
 * Can this shop send now: `loggedOut` = its number is not linked, `meta` = WhatsApp's own API,
 * which takes a free text only within 24 hours. The open shop is asked live; another shop (all
 * shops on the screen) is known from what the server saved last, to its owner and manager only.
 */
export function useShopLink(shopId: string): { loggedOut: boolean; meta: boolean } {
  const { scope, orgId, shopNumber, shopLink } = useWaApp();
  const live = !scope.all && shopId === orgId;
  const saved = useQuery({
    queryKey: ["wa-app", "shop-link", shopId],
    queryFn: async () => {
      const [linked, rows] = await Promise.all([fetchLinkedShops([shopId]), fetchSavedLinks([shopId])]);
      return { loggedOut: linked[shopId] === false, meta: rows[0]?.send_provider === "existing" };
    },
    enabled: !live && !scope.every,
    staleTime: 30_000,
  });
  if (live) return { loggedOut: shopNumber.kind === "own" && shopLink.loggedOut, meta: shopNumber.kind === "meta" };
  return saved.data ?? { loggedOut: false, meta: false };
}
