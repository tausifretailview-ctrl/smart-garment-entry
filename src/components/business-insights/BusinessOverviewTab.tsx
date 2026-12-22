import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useCustomerPartyBalanceOrgWindow } from "@/hooks/useCustomerPartyBalanceOrgWindow";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { cn } from "@/lib/utils";
import { fetchBusinessOverview } from "@/lib/data/businessAnalysisData";
import { dashboardProfit, fetchNetProfitKpis, NET_PROFIT_KPI_QUERY_HEAD } from "@/utils/netProfitKpis";
import type { PeriodRange } from "@/components/business-insights/executiveSummaryUtils";
import {
  buildSalesTrend,
  isMonthlyTrend,
  shortINR,
  trendPointRange,
  weekdayAverages,
} from "@/components/business-insights/businessAnalysisUtils";
import {
  AnalysisCard,
  AnalysisError,
  AnalysisLoading,
  AnalysisTile,
  BarList,
  ChangeNote,
} from "@/components/business-insights/businessAnalysisParts";

const STALE = 5 * 60 * 1000;
const count = (n: number) => n.toLocaleString("en-IN");
const percent = (n: number) => `${n.toFixed(1)}%`;
const dates = (r: PeriodRange) => {
  const a = format(parseISO(r.startDate), "d MMM yyyy");
  return r.startDate === r.endDate ? a : `${a} – ${format(parseISO(r.endDate), "d MMM yyyy")}`;
};

export type AttentionTarget = "at-risk" | "reorder" | "dead-stock";

const AGE_BANDS = [
  { key: "d30", label: "0–30 days", bar: "bg-teal-600" },
  { key: "d60", label: "31–60", bar: "bg-amber-500" },
  { key: "d90", label: "61–90", bar: "bg-orange-500" },
  { key: "d90plus", label: "90+ days", bar: "bg-red-600" },
] as const;

export function BusinessOverviewTab({
  range,
  compare,
  onPickRange,
  onOpen,
}: {
  range: PeriodRange;
  compare: PeriodRange;
  onPickRange: (range: PeriodRange) => void;
  onOpen: (target: AttentionTarget) => void;
}) {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  const { orgNavigate } = useOrgNavigation();
  const { hideDc, onlyDc } = useDcVisibility();
  const { isAdmin, hasSpecialPermission, loading: permissionsLoading } = useUserPermissions();
  const canViewProfit = !permissionsLoading && (isAdmin || hasSpecialPermission("view_gross_profit"));
  const reduceMotion = usePrefersReducedMotion();
  const validRange = !!range.startDate && !!range.endDate && range.startDate <= range.endDate;

  const overview = useQuery({
    queryKey: ["business-overview", orgId, range, compare, hideDc, onlyDc],
    queryFn: () =>
      fetchBusinessOverview(
        orgId!,
        { from: range.startDate, to: range.endDate, compareFrom: compare.startDate, compareTo: compare.endDate },
        hideDc,
      ),
    enabled: !!orgId && validRange,
    staleTime: STALE,
    // Keeps the charts on screen while another period loads, but never another shop's.
    placeholderData: (previous, query) => (query?.queryKey[1] === orgId ? previous : undefined),
    retry: 1,
  });

  // Same profit figure as the home dashboard and Net Profit Analysis (after sale returns).
  const profitQuery = (r: PeriodRange) => ({
    queryKey: [NET_PROFIT_KPI_QUERY_HEAD, "business-overview", orgId, r.startDate, r.endDate, hideDc, onlyDc],
    queryFn: () => fetchNetProfitKpis(orgId!, r.startDate, r.endDate, hideDc),
    enabled: !!orgId && validRange && canViewProfit,
    staleTime: STALE,
    retry: 1,
  });
  const profitNow = useQuery(profitQuery(range));
  const profitThen = useQuery(profitQuery(compare));

  // Same figure as Customer Balances. It is the whole balance, so a DC-only login does not see it.
  const dues = useCustomerPartyBalanceOrgWindow(orgId, { enabled: !!orgId && !onlyDc, staleTime: STALE });

  const data = overview.data;
  const trend = useMemo(
    () => (data ? buildSalesTrend(range, compare, data.daily, data.compareDaily) : []),
    [data, range, compare],
  );
  const weekdays = useMemo(() => (data ? weekdayAverages(range, data.daily) : []), [data, range]);

  if (!validRange) return <p className="py-10 text-center text-slate-500">Pick a From date before the To date.</p>;
  if (overview.error) return <AnalysisError error={overview.error} onRetry={() => void overview.refetch()} />;
  if (!data) return <AnalysisLoading text="Loading overview…" />;

  const cur = data.current;
  const avg = cur.bills ? cur.sales / cur.bills : 0;
  const avgThen = data.compare.bills ? data.compare.sales / data.compare.bills : 0;
  const now = dashboardProfit(profitNow.data);
  const then = dashboardProfit(profitThen.data);
  const profitReady = !!profitNow.data && !!profitThen.data;
  const profitText = (v: string) => (profitReady ? v : profitNow.isError || profitThen.isError ? "—" : "…");

  const monthly = isMonthlyTrend(range);
  const bestDay = Math.max(0, ...weekdays.map((d) => d.average));
  const later = Math.max(0, cur.sales - cur.cash - cur.upi - cur.card - cur.finance);
  const payments = [
    { key: "upi", label: "UPI", value: cur.upi },
    { key: "cash", label: "Cash", value: cur.cash },
    { key: "card", label: "Card", value: cur.card },
    { key: "finance", label: "Finance", value: cur.finance },
    { key: "later", label: "Credit / later", value: later },
  ].filter((p) => p.value > 0);
  const paymentTotal = payments.reduce((s, p) => s + p.value, 0);
  const unpaidTotal = AGE_BANDS.reduce((s, b) => s + data.unpaid[b.key], 0);
  const att = data.attention;
  const attention = [
    {
      key: "risk",
      show: att.atRisk > 0,
      dot: "bg-red-600",
      strong: `${count(att.atRisk)} regular customers`,
      text: "have not bought for 61 to 120 days",
      link: "Customers",
      open: () => onOpen("at-risk"),
    },
    {
      key: "dues",
      show: data.unpaid.d90plus > 0,
      dot: "bg-red-600",
      strong: shortINR(data.unpaid.d90plus),
      text: `unpaid for more than 90 days (${count(data.unpaid.bills90plus)} bills)`,
      link: "Dues",
      open: () => orgNavigate("/accounts?tab=outstanding"),
    },
    {
      key: "sold-out",
      show: att.soldOut > 0,
      dot: "bg-amber-500",
      strong: `${count(att.soldOut)} sizes`,
      text: "sold in the last 30 days are now out of stock",
      link: "Reorder",
      open: () => onOpen("reorder"),
    },
    {
      key: "dead",
      show: att.deadSizes > 0,
      dot: "bg-amber-500",
      strong: att.deadValue === null ? `${count(att.deadSizes)} sizes` : shortINR(att.deadValue),
      text: att.deadValue === null ? "in stock, no sale in 180 days" : `stock with no sale in 180 days (${count(att.deadSizes)} sizes)`,
      link: "Stock",
      open: () => onOpen("dead-stock"),
    },
    {
      key: "rate",
      show: (att.noRate ?? 0) > 0,
      dot: "bg-slate-400",
      strong: `${count(att.noRate ?? 0)} products`,
      text: "in stock have no purchase rate, so profit shows too high",
      link: "Products",
      open: () => orgNavigate("/products"),
    },
  ].filter((a) => a.show);

  return (
    <div
      className={cn("flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-2", overview.isPlaceholderData && "opacity-60")}
      data-testid="business-overview"
    >
      <div className="grid shrink-0 grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))]">
        <AnalysisTile label="Sales" value={shortINR(cur.sales)} testId="overview-sales">
          <ChangeNote current={cur.sales} compare={data.compare.sales} format={shortINR} />
        </AnalysisTile>
        {canViewProfit ? (
          <>
            <AnalysisTile label="Gross profit" value={profitText(shortINR(now.profit))} testId="overview-profit">
              {profitReady ? <ChangeNote current={now.profit} compare={then.profit} format={shortINR} /> : null}
            </AnalysisTile>
            <AnalysisTile label="Margin" value={profitText(percent(now.marginPercent))}>
              {profitReady && then.hasSales ? (
                <ChangeNote current={now.marginPercent} compare={then.marginPercent} format={percent} points />
              ) : null}
            </AnalysisTile>
          </>
        ) : null}
        <AnalysisTile label="Bills" value={count(cur.bills)}>
          <ChangeNote current={cur.bills} compare={data.compare.bills} format={count} />
        </AnalysisTile>
        <AnalysisTile label="Average bill" value={shortINR(avg)}>
          <ChangeNote current={avg} compare={avgThen} format={shortINR} />
        </AnalysisTile>
        {!onlyDc ? (
          <AnalysisTile
            label="Customer dues"
            value={dues.isLoading ? "…" : dues.error ? "—" : shortINR(dues.window.netReceivable)}
          >
            as on today
          </AnalysisTile>
        ) : null}
      </div>

      <div className="grid shrink-0 gap-2 lg:grid-cols-[2.1fr_1fr]">
        <AnalysisCard
          title={monthly ? "Monthly sales" : "Daily sales"}
          note={
            <>
              <span className="font-semibold text-teal-700">━ {dates(range)}</span>
              {"  "}
              <span className="font-semibold text-slate-400">┅ {dates(compare)}</span>
              <span className="hidden xl:inline"> · click a {monthly ? "month" : "day"} to open it</span>
            </>
          }
        >
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={trend}
                margin={{ top: 12, right: 16, bottom: 0, left: 0 }}
                className="cursor-pointer"
                onClick={(e) => {
                  const key = (e?.activePayload?.[0]?.payload as { key?: string } | undefined)?.key;
                  if (key) onPickRange(trendPointRange(key, range));
                }}
              >
                <CartesianGrid vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 13, fill: "#64748b" }} tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis tickFormatter={shortINR} width={74} tick={{ fontSize: 13, fill: "#64748b" }} tickLine={false} axisLine={false} />
                <Tooltip
                  formatter={(v: number, name: string) => [`₹${Math.round(v).toLocaleString("en-IN")}`, name]}
                  contentStyle={{ fontSize: 14 }}
                />
                <Area
                  dataKey="current"
                  name="This period"
                  stroke="#0d9488"
                  strokeWidth={2.5}
                  fill="#0d9488"
                  fillOpacity={0.1}
                  dot={trend.length < 3}
                  isAnimationActive={!reduceMotion}
                />
                <Line
                  dataKey="compare"
                  name="Compared"
                  stroke="#94a3b8"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={trend.length < 3}
                  isAnimationActive={!reduceMotion}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </AnalysisCard>
        <AnalysisCard title="Sales by day of week" note="average per day">
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weekdays} margin={{ top: 22, right: 4, bottom: 0, left: 4 }}>
                <XAxis dataKey="label" tick={{ fontSize: 13, fill: "#64748b" }} tickLine={false} axisLine={false} />
                <Tooltip
                  cursor={{ fill: "#f1f5f9" }}
                  formatter={(v: number) => [`₹${Math.round(v).toLocaleString("en-IN")}`, "Average sale"]}
                  contentStyle={{ fontSize: 14 }}
                />
                <Bar dataKey="average" radius={[3, 3, 0, 0]} maxBarSize={46} isAnimationActive={!reduceMotion}>
                  {weekdays.map((d) => (
                    <Cell key={d.label} fill={d.average > 0 && d.average >= bestDay * 0.9 ? "#0d9488" : "#cbd5e1"} />
                  ))}
                  <LabelList
                    dataKey="average"
                    position="top"
                    formatter={(v: number) => (v > 0 ? shortINR(v) : "")}
                    style={{ fontSize: 12, fontWeight: 600, fill: "#334155" }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </AnalysisCard>
      </div>

      <div className="grid gap-2 lg:min-h-[300px] lg:flex-1 lg:grid-cols-[1.15fr_1.15fr_1fr]">
        <AnalysisCard title="Top categories" note={data.canViewProfit ? "sales · margin" : "sales"}>
          <BarList
            empty="No sales in this period."
            rows={data.categories.map((c) => ({
              key: c.name,
              label: c.name,
              value: c.sales,
              valueText: shortINR(c.sales),
              ...(data.canViewProfit
                ? {
                    right: (
                      <span
                        className={cn(
                          "font-semibold",
                          c.marginPct === null
                            ? "text-slate-400"
                            : c.marginPct > 30
                              ? "text-emerald-600"
                              : c.marginPct >= 15
                                ? "text-amber-600"
                                : "text-red-600",
                        )}
                      >
                        {c.marginPct === null ? "—" : `${Math.round(c.marginPct)}%`}
                      </span>
                    ),
                  }
                : {}),
            }))}
          />
        </AnalysisCard>

        <AnalysisCard title="Needs attention" note="as on today">
          {attention.length === 0 ? (
            <p className="flex flex-1 items-center justify-center py-8 text-sm text-slate-500">Nothing urgent today.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {attention.map((a) => (
                <li key={a.key}>
                  <button
                    type="button"
                    onClick={a.open}
                    className="flex w-full items-center gap-2.5 py-2 text-left text-[15px] text-slate-700 hover:bg-slate-50"
                  >
                    <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", a.dot)} />
                    <span className="min-w-0 flex-1">
                      <b className="text-slate-900">{a.strong}</b> {a.text}
                    </span>
                    <span className="shrink-0 text-sm font-semibold text-teal-700">{a.link} ›</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {unpaidTotal > 0 ? (
            <div className="mt-auto border-t border-slate-200 pt-2">
              <div className="mb-1.5 flex justify-between text-sm font-bold text-slate-900">
                <span>Unpaid bills by age</span>
                <span>{shortINR(unpaidTotal)}</span>
              </div>
              <div className="flex h-5 gap-px overflow-hidden rounded">
                {AGE_BANDS.map((b) =>
                  data.unpaid[b.key] > 0 ? (
                    <span key={b.key} className={b.bar} style={{ width: `${(data.unpaid[b.key] / unpaidTotal) * 100}%` }} />
                  ) : null,
                )}
              </div>
              <div className="mt-1.5 grid grid-cols-4 gap-1 text-[13px]">
                {AGE_BANDS.map((b) => (
                  <span key={b.key} className="min-w-0">
                    <span className="flex items-center gap-1 text-slate-500">
                      <span className={cn("h-2 w-2 shrink-0 rounded-sm", b.bar)} />
                      <span className="truncate">{b.label}</span>
                    </span>
                    <b className="tabular-nums text-slate-800">{shortINR(data.unpaid[b.key])}</b>
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </AnalysisCard>

        <AnalysisCard title="How bills were paid" note="share of sales">
          <BarList
            empty="No sales in this period."
            rows={payments.map((p) => ({
              key: p.key,
              label: p.label,
              value: p.value,
              valueText: `${Math.round((p.value / paymentTotal) * 100)}%`,
              muted: p.key === "later",
            }))}
          />
          <div className="mt-2 grid grid-cols-2 gap-2">
            {[
              { label: "POS", value: cur.posSales },
              { label: "Sale bills", value: cur.otherSales },
            ].map((s) => (
              <div key={s.label} className="rounded-lg border border-slate-200 px-2.5 py-1.5">
                <p className="text-xs font-bold uppercase text-slate-500">{s.label}</p>
                <p className="text-lg font-extrabold tabular-nums text-slate-900">
                  {shortINR(s.value)}{" "}
                  <span className="text-[13px] font-medium text-slate-500">
                    {cur.sales > 0 ? `${Math.round((s.value / cur.sales) * 100)}%` : ""}
                  </span>
                </p>
              </div>
            ))}
          </div>
        </AnalysisCard>
      </div>
    </div>
  );
}
