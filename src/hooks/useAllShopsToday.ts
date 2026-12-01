import { useQuery } from "@tanstack/react-query";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useGroupShops } from "@/hooks/useGroupShops";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { groupPeriodRange, toShopStats, type ShopStats } from "@/lib/data/groupShops";
import { fetchErpDashboardStatsAfterSr } from "@/utils/saleReturnAdjustTotal";

export const OWNER_ALL_SHOPS_STATS_HEAD = "owner-all-shops-today";

/** Today's figures of each of the owner's shops (the same as each shop's own dashboard). */
export function useAllShopsToday(enabled: boolean) {
  const { organizationRole } = useOrganization();
  const shops = useGroupShops(enabled && organizationRole === "admin");
  const { hideDc } = useDcVisibility();
  const today = groupPeriodRange("today", new Date());
  const stats = useQuery({
    queryKey: [OWNER_ALL_SHOPS_STATS_HEAD, shops.map((s) => s.id).join(","), today.from, hideDc],
    enabled: shops.length > 1,
    staleTime: 60_000,
    queryFn: async () => {
      const rows = await Promise.all(
        shops.map(async (s) => {
          try {
            return [s.id, toShopStats(await fetchErpDashboardStatsAfterSr(s.id, today.from, today.to, { hideDc }))] as const;
          } catch {
            return [s.id, null] as const;
          }
        }),
      );
      return Object.fromEntries(rows) as Record<string, ShopStats | null>;
    },
  });
  return { shops, stats, hideDc };
}

