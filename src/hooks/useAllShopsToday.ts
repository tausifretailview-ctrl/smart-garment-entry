import { useQuery } from "@tanstack/react-query";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useGroupShops } from "@/hooks/useGroupShops";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { supabase } from "@/integrations/supabase/client";
import { fetchPipelineByShop, groupPeriodRange, toShopStats, type GroupShop, type ShopStats } from "@/lib/data/groupShops";
import { fetchShopDayClose, type ShopDayClose } from "@/lib/data/allShopsDayClose";
import { fetchErpDashboardStatsAfterSr } from "@/utils/saleReturnAdjustTotal";

export const OWNER_ALL_SHOPS_STATS_HEAD = "owner-all-shops-today";
export const ALL_SHOPS_DAY_CLOSE_HEAD = "all-shops-day-close";
export const ALL_SHOPS_TRANSFERS_HEAD = "all-shops-transfers";

/**
 * All Shops, desktop and phone: each shop's day close (Account Tally: the latest day saved in the
 * period) and its stock transfers waiting (to accept / in transit).
 */
export function useAllShopsCloseAndTransfers(shops: readonly GroupShop[], range: { from: string; to: string }) {
  const shopKey = shops.map((s) => s.id).join(",");
  const dayClose = useQuery({
    queryKey: [ALL_SHOPS_DAY_CLOSE_HEAD, shopKey, range.from, range.to],
    enabled: shops.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const rows = await Promise.all(
        shops.map(async (s) => [s.id, await fetchShopDayClose(supabase as never, s.id, range.from, range.to).catch(() => null)] as const),
      );
      return Object.fromEntries(rows) as Record<string, ShopDayClose | null>;
    },
  });
  const pipeline = useQuery({
    queryKey: [ALL_SHOPS_TRANSFERS_HEAD, shopKey],
    enabled: shops.length > 0,
    staleTime: 60_000,
    queryFn: () => fetchPipelineByShop(supabase as never, shops.map((s) => s.id)),
  });
  return { dayClose, pipeline };
}

/**
 * Each of the owner's shops' figures for a period (the same as each shop's own dashboard); today
 * when no period is given. The phone's All Shops cards follow the period picked below them.
 */
export function useAllShopsToday(enabled: boolean, period?: { from: string; to: string }) {
  const { organizationRole } = useOrganization();
  const shops = useGroupShops(enabled && organizationRole === "admin");
  const { hideDc } = useDcVisibility();
  const today = groupPeriodRange("today", new Date());
  const range = period ?? today;
  const stats = useQuery({
    queryKey: [OWNER_ALL_SHOPS_STATS_HEAD, shops.map((s) => s.id).join(","), range.from, range.to, hideDc],
    enabled: shops.length > 1,
    staleTime: 60_000,
    queryFn: async () => {
      const rows = await Promise.all(
        shops.map(async (s) => {
          try {
            return [s.id, toShopStats(await fetchErpDashboardStatsAfterSr(s.id, range.from, range.to, { hideDc }))] as const;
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

