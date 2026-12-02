import { useCallback, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Store } from "lucide-react";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useGroupShops } from "@/hooks/useGroupShops";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { MobileHubHeader } from "@/components/mobile/MobileHubHeader";
import { PullToRefreshIndicator } from "@/components/mobile/PullToRefreshIndicator";
import {
  AllShopsTransactions,
  GROUP_TXN_QUERY_HEAD,
  type GroupListPeriodPick,
} from "@/components/all-shops/AllShopsTransactions";
import { SendDayCloseToOwner } from "@/components/all-shops/SendDayCloseToOwner";
import { groupPeriodRange, sumShopStats } from "@/lib/data/groupShops";
import { OWNER_ALL_SHOPS_STATS_HEAD, useAllShopsToday } from "@/hooks/useAllShopsToday";
import type { GroupTxnType } from "@/lib/data/groupTransactions";
import { cn } from "@/lib/utils";

const inr = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const dm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

/** "today", "yesterday", "this month", "last month", "01/11 – 15/11" (header and cards). */
export function allShopsPeriodLabel(pick: GroupListPeriodPick): string {
  switch (pick.period) {
    case "today":
      return "today";
    case "yesterday":
      return "yesterday";
    case "month":
      return "this month";
    case "last_month":
      return "last month";
    default:
      return pick.from === pick.to ? dm(pick.from) : `${dm(pick.from)} – ${dm(pick.to)}`;
  }
}

/**
 * Owner phone app → All Shops (Patel R Choice, Dec 2026): every shop's figures for the period
 * picked (Today, Yesterday, This month, Last month, Dates), then every shop's bills, returns,
 * purchases and payments in one list, without switching shop. The cards used to show today
 * whatever period was picked, and tapping a card put the list back on Today.
 */
export function OwnerAllShopsScreen() {
  const queryClient = useQueryClient();
  const [pick, setPick] = useState<GroupListPeriodPick>(() => ({ period: "today", ...groupPeriodRange("today", new Date()) }));
  const { shops, stats, hideDc } = useAllShopsToday(true, pick);
  const [drill, setDrill] = useState<{ shops?: string[]; types?: GroupTxnType[]; n: number }>({ n: 0 });
  const onPeriodChange = useCallback((next: GroupListPeriodPick) => {
    setPick((p) => (p.period === next.period && p.from === next.from && p.to === next.to ? p : next));
  }, []);
  const refreshCards = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: [OWNER_ALL_SHOPS_STATS_HEAD] });
  }, [queryClient]);
  const periodLabel = allShopsPeriodLabel(pick);
  const total = useMemo(() => sumShopStats(shops.map((s) => stats.data?.[s.id])), [shops, stats.data]);
  const { scrollRef, isRefreshing, pullHandlers } = usePullToRefresh(
    useCallback(async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [OWNER_ALL_SHOPS_STATS_HEAD] }),
        queryClient.invalidateQueries({ queryKey: [GROUP_TXN_QUERY_HEAD] }),
      ]);
    }, [queryClient]),
  );

  return (
    <div
      ref={scrollRef}
      className="h-full min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-muted/30 pb-24"
      {...pullHandlers}
      data-testid="owner-all-shops"
    >
      <PullToRefreshIndicator visible={isRefreshing} />
      <MobileHubHeader title="All Shops" subtitle={`${shops.length} shops · ${periodLabel} ${stats.isLoading ? "…" : inr(total.total_sales)} sales`} />

      {shops.length <= 1 ? (
        <p className="m-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          This login is admin of one shop only. Add it to your other shops as Admin to see them here.
        </p>
      ) : (
        <div className="space-y-3 px-3 pt-3">
          <SendDayCloseToOwner shops={shops} hideDc={hideDc} phone />
          <div className="flex items-baseline justify-between px-0.5" data-testid="owner-all-shops-period">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Sales · {periodLabel}</span>
            <span className="text-[11px] text-slate-400">Change the period below</span>
          </div>
          <div className="grid grid-cols-2 gap-2" data-testid="owner-all-shops-cards">
            {shops.map((s) => {
              const r = stats.data?.[s.id];
              const picked = drill.shops?.length === 1 && drill.shops[0] === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setDrill((d) => (picked ? { n: d.n + 1 } : { shops: [s.id], n: d.n + 1 }))}
                  className={cn(
                    "rounded-xl border bg-white p-3 text-left shadow-sm active:scale-[0.98]",
                    picked ? "border-sky-500 ring-2 ring-sky-200" : "border-slate-200",
                  )}
                  data-testid="owner-all-shops-card"
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <Store className="h-3.5 w-3.5 text-slate-400" />
                    <span className="truncate">{s.name}</span>
                  </div>
                  <div className="mt-1 text-lg font-extrabold tabular-nums text-emerald-700">
                    {stats.isLoading ? "…" : r ? inr(r.total_sales) : "—"}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {r ? `${r.invoice_count} bills · cash ${inr(r.cash_collection)}` : stats.isLoading ? "" : "Could not read"}
                  </div>
                </button>
              );
            })}
          </div>

          <AllShopsTransactions
            key={drill.n}
            shops={shops}
            phone
            initialShops={drill.shops}
            initialTypes={drill.types}
            initialPeriod={pick.period}
            initialCustom={pick.period === "custom" ? { from: pick.from, to: pick.to } : undefined}
            onPeriodChange={onPeriodChange}
            onRefresh={refreshCards}
            hideDc={hideDc}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Home card for an owner of two or more shops: opens All Shops. Reads only the list of shops
 * (cached for ten minutes), never the shops' figures, so Home loads no slower.
 */
export function OwnerAllShopsHomeCard({ onOpen, premium = false }: { onOpen: () => void; premium?: boolean }) {
  const { organizationRole } = useOrganization();
  const shops = useGroupShops(organizationRole === "admin");
  if (shops.length < 2) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl border p-3 text-left shadow-sm active:scale-[0.99]",
        premium ? "ez-card border-transparent" : "border-sky-200 bg-sky-50",
      )}
      data-testid="home-all-shops"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white">
        <Store className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold text-slate-900">All Shops · {shops.length} shops</span>
        <span className="block truncate text-xs text-slate-600">Every shop's bills, purchases and payments in one list</span>
      </span>
      <span className="text-lg font-bold text-sky-700">›</span>
    </button>
  );
}
