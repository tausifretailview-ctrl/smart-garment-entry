import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, ExternalLink, RefreshCw, Store } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useGroupShops } from "@/hooks/useGroupShops";
import { WorkspacePage } from "@/components/workspace/WorkspacePage";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table";
import {
  INSIGHTS_BODY_CELL,
  INSIGHTS_BODY_CELL_NUM,
  INSIGHTS_BODY_ROW,
  INSIGHTS_NEUTRAL_TH,
  InsightsKpiCard,
  InsightsPanel,
  InsightsTableHeader,
} from "@/components/business-insights/insightsLayout";
import {
  GROUP_PERIODS,
  fetchPipelineByShop,
  groupPeriodRange,
  sumShopStats,
  toShopStats,
  type GroupPeriod,
  type ShopStats,
} from "@/lib/data/groupShops";
import { fetchErpDashboardStatsAfterSr } from "@/utils/saleReturnAdjustTotal";
import { fetchShopDayClose, type ShopDayClose } from "@/lib/data/allShopsDayClose";
import { AllShopsTransactions } from "@/components/all-shops/AllShopsTransactions";
import { SendDayCloseToOwner } from "@/components/all-shops/SendDayCloseToOwner";
import type { GroupTxnType } from "@/lib/data/groupTransactions";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { cn } from "@/lib/utils";

const inr = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const qty = (v: number) => Math.round(v).toLocaleString("en-IN");

/**
 * All Shops (Nov 2026): for an owner whose login is admin in several shops (separate
 * organizations). Each shop's figures for the period side by side — the same numbers as that
 * shop's own dashboard — with the group total, and transfers waiting between the shops. "Open"
 * switches to the shop.
 */
export default function AllShops() {
  const { currentOrganization, organizationRole } = useOrganization();
  const navigate = useNavigate();
  const shops = useGroupShops(organizationRole === "admin");
  const [period, setPeriod] = useState<GroupPeriod>("today");
  // Summary (figures per shop) or Transactions (every bill / payment of the shops in one list).
  const [view, setView] = useState<"summary" | "transactions">("summary");
  const [drill, setDrill] = useState<{ shops?: string[]; types?: GroupTxnType[] }>({});
  const { hideDc } = useDcVisibility();
  const openTransactions = (shopId: string, types: GroupTxnType[]) => {
    setDrill({ shops: [shopId], types });
    setView("transactions");
  };
  // "Today" follows the calendar: a screen left open past midnight kept yesterday's date, and
  // Refresh did not move it.
  const dayOf = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const [todayKey, setTodayKey] = useState(() => dayOf(new Date()));
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") setTodayKey(dayOf(new Date()));
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- todayKey moves the range to the new day
  const range = useMemo(() => groupPeriodRange(period, new Date()), [period, todayKey]);
  const shopKey = shops.map((s) => s.id).join(",");

  const stats = useQuery({
    queryKey: ["all-shops-stats", shopKey, range.from, range.to],
    enabled: shops.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const rows = await Promise.all(
        shops.map(async (s) => {
          try {
            return [s.id, toShopStats(await fetchErpDashboardStatsAfterSr(s.id, range.from, range.to))] as const;
          } catch {
            return [s.id, null] as const;
          }
        }),
      );
      return Object.fromEntries(rows) as Record<string, ShopStats | null>;
    },
  });
  // Day close (Account Tally) of each shop: the latest day saved in the period.
  const dayClose = useQuery({
    queryKey: ["all-shops-day-close", shopKey, range.from, range.to],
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
    queryKey: ["all-shops-transfers", shopKey],
    enabled: shops.length > 0,
    staleTime: 60_000,
    queryFn: () => fetchPipelineByShop(supabase as never, shops.map((s) => s.id)),
  });

  const byShop = stats.data ?? {};
  const total = sumShopStats(shops.map((s) => byShop[s.id]));
  const loading = stats.isLoading;
  const periodLabel = GROUP_PERIODS.find((p) => p.id === period)?.label ?? "";

  return (
    <WorkspacePage
      testId="all-shops-page"
      icon={Store}
      title="All Shops"
      subtitle={`${shops.length} shop${shops.length === 1 ? "" : "s"} where you are admin · same figures as each shop's dashboard`}
      scrollBody={false}
      actions={
        <>
          <div className="flex rounded-md border border-slate-200 bg-white p-0.5" role="tablist" aria-label="View">
            {(
              [
                ["summary", "Summary"],
                ["transactions", "Transactions"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={view === id}
                data-testid={`all-shops-view-${id}`}
                onClick={() => {
                  if (id === "transactions") setDrill({});
                  setView(id);
                }}
                className={cn(
                  "rounded px-3 py-1.5 text-sm font-semibold",
                  view === id ? "bg-sky-700 text-white" : "text-slate-600 hover:bg-slate-100",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {view === "summary" ? (
          <>
          <div className="flex rounded-md border border-slate-200 bg-white p-0.5" role="tablist" aria-label="Period">
            {GROUP_PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={period === p.id}
                onClick={() => setPeriod(p.id)}
                className={cn(
                  "rounded px-3 py-1.5 text-sm font-semibold",
                  period === p.id ? "bg-slate-700 text-white" : "text-slate-600 hover:bg-slate-100",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          <Button
            variant="outline"
            size="sm"
            className="h-9 text-sm"
            onClick={() => {
              setTodayKey(dayOf(new Date()));
              void stats.refetch();
              void dayClose.refetch();
              void pipeline.refetch();
            }}
            disabled={stats.isFetching}
          >
            <RefreshCw className={cn("mr-1.5 h-4 w-4", stats.isFetching && "animate-spin")} />
            Refresh
          </Button>
          <SendDayCloseToOwner shops={shops} hideDc={hideDc} />
          </>
          ) : null}
        </>
      }
    >
      {organizationRole === "admin" && shops.length <= 1 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="all-shops-single">
          This login is admin of only <b>{currentOrganization?.name ?? "this shop"}</b>. To see your other shops here, add this
          login to each of them as <b>Admin</b> (Platform Admin → Organizations → Assign User).
        </div>
      ) : null}

      {view === "transactions" ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <AllShopsTransactions
            shops={shops}
            initialPeriod={period}
            initialShops={drill.shops}
            initialTypes={drill.types}
            hideDc={hideDc}
          />
        </div>
      ) : (
      <>
      <div className="grid shrink-0 grid-cols-2 gap-2 lg:grid-cols-5" data-testid="all-shops-kpis">
        <InsightsKpiCard label={`Sales · ${periodLabel}`} value={total.total_sales} valueFormat="inr" tone="positive" sub={`${qty(total.invoice_count)} bills`} />
        <InsightsKpiCard label={`Purchases · ${periodLabel}`} value={total.total_purchase} valueFormat="inr" sub={`${qty(total.purchase_count)} bills`} />
        <InsightsKpiCard label={`Cash collected · ${periodLabel}`} value={total.cash_collection} valueFormat="inr" />
        <InsightsKpiCard label="Customer dues (now)" value={total.total_receivables} valueFormat="inr" tone={total.total_receivables > 0 ? "attention" : "neutral"} />
        <InsightsKpiCard label="Stock value (now)" value={total.total_stock_value} valueFormat="inr" sub={`${qty(total.total_stock_qty)} pcs`} />
      </div>

      <InsightsPanel className="flex-1 min-h-0" title="Shop by shop" subtitle={`${range.from === range.to ? range.from : `${range.from} to ${range.to}`} · sales net of sale returns used on bills`}>
        <Table className="w-full min-w-[60rem]">
          <InsightsTableHeader>
            <TableHead className={INSIGHTS_NEUTRAL_TH}>Shop</TableHead>
            <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Sales</TableHead>
            <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Purchases</TableHead>
            <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Cash collected</TableHead>
            <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Customer dues</TableHead>
            <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Stock value</TableHead>
            <TableHead className={INSIGHTS_NEUTRAL_TH} title="Account Tally: the latest day saved in this period">Day close</TableHead>
            <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-center")} title="Stock transfers waiting: to accept / in transit">Transfers</TableHead>
            <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "w-12 text-right")}>
              <span className="sr-only">Open</span>
            </TableHead>
          </InsightsTableHeader>
          <TableBody>
            {shops.map((s) => {
              const r = byShop[s.id];
              const t = pipeline.data?.[s.id];
              const isCurrent = s.id === currentOrganization?.id;
              const cell = (v: number | undefined, fmt: (n: number) => string) =>
                loading ? <span className="text-slate-300">…</span> : r ? fmt(v ?? 0) : <span className="text-slate-400">—</span>;
              return (
                <TableRow key={s.id} className={INSIGHTS_BODY_ROW} data-testid="all-shops-row">
                  <TableCell className={cn(INSIGHTS_BODY_CELL, "max-w-[16rem] whitespace-normal font-semibold leading-tight text-slate-900")}>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      {s.name}
                      {isCurrent ? <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-bold text-teal-700">THIS SHOP</span> : null}
                    </span>
                    {!loading && !r ? <span className="block text-xs font-normal text-red-600">Could not read this shop</span> : null}
                  </TableCell>
                  <TableCell className={INSIGHTS_BODY_CELL_NUM}>
                    <button
                      type="button"
                      className="block w-full text-right font-bold text-emerald-700 hover:underline"
                      data-testid="all-shops-sales"
                      title={`See ${s.name}'s bills`}
                      onClick={() => openTransactions(s.id, ["sale", "sale_return"])}
                    >
                      {cell(r?.total_sales, inr)}
                    </button>
                    {r ? (
                      <span className="block text-xs text-slate-500">
                        {qty(r.invoice_count)} bills{r.sale_return_total > 0 ? ` · returns ${inr(r.sale_return_total)}` : ""}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className={INSIGHTS_BODY_CELL_NUM}>
                    <button
                      type="button"
                      className="block w-full text-right hover:underline"
                      title={`See ${s.name}'s purchases`}
                      onClick={() => openTransactions(s.id, ["purchase"])}
                    >
                      {cell(r?.total_purchase, inr)}
                    </button>
                    {r ? <span className="block text-xs text-slate-500">{qty(r.purchase_count)} bills</span> : null}
                  </TableCell>
                  <TableCell className={INSIGHTS_BODY_CELL_NUM}>{cell(r?.cash_collection, inr)}</TableCell>
                  <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "text-amber-800")}>{cell(r?.total_receivables, inr)}</TableCell>
                  <TableCell className={INSIGHTS_BODY_CELL_NUM}>
                    {cell(r?.total_stock_value, inr)}
                    {r ? <span className="block text-xs text-slate-500">{qty(r.total_stock_qty)} pcs</span> : null}
                  </TableCell>
                  <TableCell className={cn(INSIGHTS_BODY_CELL, "max-w-[11.5rem] whitespace-normal leading-tight")} data-testid="all-shops-day-close">
                    <DayCloseCell close={dayClose.data?.[s.id]} loading={dayClose.isLoading} oneDay={range.from === range.to} onOpen={() => navigate(`/${s.slug}/account-tally`)} />
                  </TableCell>
                  <TableCell className={cn(INSIGHTS_BODY_CELL, "text-center")} data-testid="all-shops-transfers">
                    {t && (t.toAccept.count > 0 || t.inTransit.count > 0) ? (
                      <button
                        type="button"
                        onClick={() => navigate(`/${s.slug}/stock-transfer`)}
                        className="inline-flex flex-col items-center text-xs font-semibold hover:underline"
                        title="Open this shop's Stock Transfer"
                      >
                        {t.toAccept.count > 0 ? <span className="text-red-600">{t.toAccept.count} to accept</span> : null}
                        {t.inTransit.count > 0 ? <span className="text-orange-600">{t.inTransit.count} in transit</span> : null}
                      </button>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </TableCell>
                  <TableCell className={cn(INSIGHTS_BODY_CELL, "text-right")}>
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => navigate(`/${s.slug}`)}
                      aria-label={`Open ${s.name}`}
                      title={`Open ${s.name}`}
                    >
                      <ExternalLink className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
            {shops.length > 1 ? (
              <TableRow className="h-11 font-bold hover:bg-transparent [&>td]:bg-slate-900 [&>td]:text-white" data-testid="all-shops-total">
                <TableCell className={INSIGHTS_BODY_CELL}>
                  Total · {shops.length} shops
                  {/* A shop that could not be read is not in the total: say so. */}
                  {!loading && shops.some((s) => !byShop[s.id]) ? (
                    <span className="block text-xs font-semibold text-amber-300">
                      without {shops.filter((s) => !byShop[s.id]).length} shop not read
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className={INSIGHTS_BODY_CELL_NUM}>
                  {inr(total.total_sales)}
                  <span className="block text-xs font-semibold text-white/70">{qty(total.invoice_count)} bills</span>
                </TableCell>
                <TableCell className={INSIGHTS_BODY_CELL_NUM}>{inr(total.total_purchase)}</TableCell>
                <TableCell className={INSIGHTS_BODY_CELL_NUM}>{inr(total.cash_collection)}</TableCell>
                <TableCell className={INSIGHTS_BODY_CELL_NUM}>{inr(total.total_receivables)}</TableCell>
                <TableCell className={INSIGHTS_BODY_CELL_NUM}>
                  {inr(total.total_stock_value)}
                  <span className="block text-xs font-semibold text-white/70">{qty(total.total_stock_qty)} pcs</span>
                </TableCell>
                <TableCell className={INSIGHTS_BODY_CELL}>
                  {dayClose.data ? (
                    <span className="text-xs font-semibold text-white/80">
                      {shops.filter((s) => dayClose.data?.[s.id]?.closed).length} of {shops.length} closed
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className={cn(INSIGHTS_BODY_CELL, "text-center")}>
                  <ArrowLeftRight className="mx-auto h-4 w-4 opacity-60" aria-hidden />
                </TableCell>
                <TableCell className={INSIGHTS_BODY_CELL} />
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </InsightsPanel>
      </>
      )}
    </WorkspacePage>
  );
}

/** A shop's day close: closed or not, by whom and when, cash counted and any short / excess. */
function DayCloseCell({
  close,
  loading,
  oneDay,
  onOpen,
}: {
  close: ShopDayClose | null | undefined;
  loading: boolean;
  /** The period is one day (Today / Yesterday): "Not closed" is then a clear answer. */
  oneDay: boolean;
  onOpen: () => void;
}) {
  if (loading) return <span className="text-slate-300">…</span>;
  const day = (ymd: string) => {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
  };
  if (!close) {
    return (
      <button type="button" onClick={onOpen} className="text-left text-xs font-semibold text-red-600 hover:underline" title="Open this shop's Account Tally">
        {oneDay ? "Not closed" : "No day closed"}
      </button>
    );
  }
  const time = close.closedAt
    ? new Date(close.closedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })
    : "";
  const short = close.difference <= -1;
  const excess = close.difference >= 1;
  return (
    <button type="button" onClick={onOpen} className="block text-left text-xs hover:underline" title="Open this shop's Account Tally">
      <span className={cn("block font-bold", close.closed ? "text-emerald-700" : "text-amber-700")}>
        {close.closed ? "Closed" : "Counted, not closed"}
        {oneDay ? "" : ` · ${day(close.date)}`}
        {close.closed && time ? ` · ${time}` : ""}
      </span>
      <span className="block text-slate-600">
        Cash {inr(close.counted)}
        {short ? <span className="font-semibold text-red-600"> · short {inr(-close.difference)}</span> : null}
        {excess ? <span className="font-semibold text-amber-700"> · excess {inr(close.difference)}</span> : null}
      </span>
      {close.closed ? (
        <span className="block text-slate-500">
          Owner {inr(close.toOwner)} · Bank {inr(close.toBank)} · Kept {inr(close.keptInDrawer)}
        </span>
      ) : null}
      {close.closedBy ? <span className="block text-slate-400">{close.closedBy}</span> : null}
    </button>
  );
}
