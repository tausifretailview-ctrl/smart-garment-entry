import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { Cake, Heart } from "lucide-react";
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { useSettings } from "@/hooks/useSettings";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { cn } from "@/lib/utils";
import { fetchCustomerAnalysis, type CustomerGroupKey } from "@/lib/data/businessAnalysisData";
import { upcomingSpecialDays } from "@/utils/customerSpecialDays";
import { fetchSpecialDayCustomers } from "@/utils/customerSpecialDaysFetch";
import { isBulkWhatsAppEnabled } from "@/utils/whatsappFeatureSwitches";
import { CustomerAnalysisDialog } from "@/components/customers/CustomerAnalysisDialog";
import { CustomerSpecialDaysDialog } from "@/components/customers/CustomerSpecialDaysDialog";
import { CustomerGroupDialog } from "@/components/business-insights/CustomerGroupDialog";
import type { PeriodRange } from "@/components/business-insights/executiveSummaryUtils";
import { CUSTOMER_GROUPS, fillMonths, shortINR } from "@/components/business-insights/businessAnalysisUtils";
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
const wholePercent = (n: number) => `${Math.round(n)}%`;
const MAIN_GROUPS: CustomerGroupKey[] = ["champion", "loyal", "new", "at_risk", "lost"];

export function CustomerAnalysisTab({
  range,
  compare,
  group,
  onGroupChange,
}: {
  range: PeriodRange;
  compare: PeriodRange;
  /** The group whose names are open (also set from Overview → Needs attention). */
  group: CustomerGroupKey | null;
  onGroupChange: (group: CustomerGroupKey | null) => void;
}) {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  const { hideDc, onlyDc } = useDcVisibility();
  const { isAdmin, hasMenuAccess } = useUserPermissions();
  const { data: settings } = useSettings();
  const reduceMotion = usePrefersReducedMotion();
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const [showAllTop, setShowAllTop] = useState(false);
  const [showDays, setShowDays] = useState(false);
  const validRange = !!range.startDate && !!range.endDate && range.startDate <= range.endDate;

  // Same gate as the Bulk WhatsApp menu.
  const canWhatsApp =
    isBulkWhatsAppEnabled((settings as { sale_settings?: unknown } | null)?.sale_settings) &&
    (isAdmin || hasMenuAccess("bulk_whatsapp"));

  const q = useQuery({
    queryKey: ["business-customer-analysis", orgId, range, compare, hideDc, onlyDc],
    queryFn: () =>
      fetchCustomerAnalysis(
        orgId!,
        { from: range.startDate, to: range.endDate, compareFrom: compare.startDate, compareTo: compare.endDate },
        hideDc,
      ),
    enabled: !!orgId && validRange,
    staleTime: STALE,
    placeholderData: (previous, query) => (query?.queryKey[1] === orgId ? previous : undefined),
    retry: 1,
  });
  const specialDays = useQuery({
    queryKey: ["customer-special-days", orgId],
    queryFn: () => fetchSpecialDayCustomers(orgId!),
    enabled: !!orgId,
    staleTime: STALE,
    retry: false,
  });

  const months = useMemo(() => fillMonths(q.data?.months ?? []), [q.data]);
  const upcoming = useMemo(() => upcomingSpecialDays(specialDays.data ?? [], new Date(), 7), [specialDays.data]);

  if (!validRange) return <p className="py-10 text-center text-slate-500">Pick a From date before the To date.</p>;
  if (q.error) return <AnalysisError error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <AnalysisLoading text="Loading customers…" />;

  const { current: cur, compare: prev, groups, top, areas } = q.data;
  const sales = cur.namedSales + cur.walkinSales;
  const prevSales = prev.namedSales + prev.walkinSales;
  const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
  const repeat = cur.customers - cur.newCustomers;
  const groupSales = Object.values(groups).reduce((s, g) => s + g.sales12m, 0);
  const biggest = top[0]?.sales ?? 0;

  return (
    <div
      className={cn("flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-2", q.isPlaceholderData && "opacity-60")}
      data-testid="customer-analysis"
    >
      <div className="grid shrink-0 grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        <AnalysisTile label="Customers billed" value={count(cur.customers)} testId="customers-billed">
          <ChangeNote current={cur.customers} compare={prev.customers} format={count} />
        </AnalysisTile>
        <AnalysisTile label="New customers" value={count(cur.newCustomers)}>
          <ChangeNote current={cur.newCustomers} compare={prev.newCustomers} format={count} />
        </AnalysisTile>
        <AnalysisTile label="Came back" value={wholePercent(share(repeat, cur.customers))}>
          {count(repeat)} old customers
        </AnalysisTile>
        <AnalysisTile label="Avg spend each" value={shortINR(cur.customers ? cur.namedSales / cur.customers : 0)}>
          <ChangeNote
            current={cur.customers ? cur.namedSales / cur.customers : 0}
            compare={prev.customers ? prev.namedSales / prev.customers : 0}
            format={shortINR}
          />
        </AnalysisTile>
        <AnalysisTile label="Walk-in (no name)" value={wholePercent(share(cur.walkinSales, sales))}>
          of sales · was {wholePercent(share(prev.walkinSales, prevSales))}
        </AnalysisTile>
        <AnalysisTile label="At risk + lost" value={count(groups.at_risk.customers + groups.lost.customers)}>
          as on today
        </AnalysisTile>
      </div>

      <div className="grid shrink-0 gap-2 lg:grid-cols-[1.05fr_1.7fr]">
        <AnalysisCard
          title="New and repeat customers by month"
          note={
            <>
              <span className="font-semibold text-teal-700">■ Repeat</span>{" "}
              <span className="font-semibold text-amber-600">■ New</span>
            </>
          }
        >
          {months.length === 0 ? (
            <p className="flex flex-1 items-center justify-center py-10 text-sm text-slate-500">No bills with a customer name.</p>
          ) : (
            <div className="h-[250px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={months} margin={{ top: 22, right: 4, bottom: 0, left: 4 }}>
                  <XAxis dataKey="label" tick={{ fontSize: 13, fill: "#64748b" }} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: "#f1f5f9" }} contentStyle={{ fontSize: 14 }} />
                  <Bar dataKey="repeat" name="Repeat" stackId="c" fill="#0d9488" maxBarSize={44} isAnimationActive={!reduceMotion} />
                  <Bar dataKey="fresh" name="New" stackId="c" fill="#f59e0b" radius={[3, 3, 0, 0]} maxBarSize={44} isAnimationActive={!reduceMotion}>
                    <LabelList
                      position="top"
                      valueAccessor={(_: unknown, i: number) => count(months[i]?.total ?? 0)}
                      style={{ fontSize: 12.5, fontWeight: 600, fill: "#334155" }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </AnalysisCard>

        <AnalysisCard title="Customer groups" note="as on today · click a group to see the names">
          <div className="grid flex-1 grid-cols-2 gap-2 md:grid-cols-5">
            {MAIN_GROUPS.map((key) => {
              const g = groups[key];
              const info = CUSTOMER_GROUPS[key];
              const gone = key === "at_risk" || key === "lost";
              return (
                <button
                  key={key}
                  type="button"
                  data-testid={`customer-group-${key}`}
                  onClick={() => onGroupChange(key)}
                  className={cn(
                    "flex min-w-0 flex-col rounded-lg border border-t-4 border-slate-200 px-3 py-2 text-left hover:bg-slate-50",
                    info.accent,
                  )}
                >
                  <span className={cn("text-base font-extrabold", info.text)}>{info.label}</span>
                  <span className="text-[28px] font-extrabold leading-tight tabular-nums text-slate-900">{count(g.customers)}</span>
                  <span className="text-sm text-slate-700">
                    {gone ? (
                      <>
                        <b>{shortINR(g.salesAll)}</b> bought so far
                      </>
                    ) : (
                      <>
                        <b>{wholePercent(share(g.sales12m, groupSales))}</b> of 1-year sales
                      </>
                    )}
                  </span>
                  <span className="mb-2 mt-1 text-[13px] leading-snug text-slate-500">{info.rule}</span>
                  <span
                    className={cn(
                      "mt-auto flex h-8 w-full items-center justify-center rounded-md px-1 text-center text-[13px] font-bold leading-tight",
                      canWhatsApp ? "bg-green-600 text-white" : "bg-slate-100 text-slate-700",
                    )}
                  >
                    {canWhatsApp ? info.action : "See names"}
                  </span>
                </button>
              );
            })}
          </div>
          {groups.occasional.customers > 0 ? (
            <button
              type="button"
              className="mt-2 text-left text-sm text-slate-600 hover:underline"
              onClick={() => onGroupChange("occasional")}
            >
              <b>{count(groups.occasional.customers)} occasional</b> customers: {CUSTOMER_GROUPS.occasional.rule} ›
            </button>
          ) : null}
        </AnalysisCard>
      </div>

      <div className="grid gap-2 lg:grid-cols-[2fr_0.9fr_0.8fr]">
        <AnalysisCard
          title="Top customers"
          note={
            top.length > 10 ? (
              <button type="button" className="font-semibold text-teal-700" onClick={() => setShowAllTop((v) => !v)}>
                {showAllTop ? "Show 10" : `See all ${top.length} ›`}
              </button>
            ) : null
          }
        >
          {top.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">No customer was billed in this period.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse whitespace-nowrap text-[15px]" data-testid="top-customers">
                <thead>
                  <tr className="bg-slate-800 text-left text-sm [&>th]:!text-white">
                    <th className="px-2 py-1.5 text-right font-semibold">#</th>
                    <th className="px-2 py-1.5 font-semibold">Customer</th>
                    <th className="px-2 py-1.5 font-semibold">Area</th>
                    <th className="px-2 py-1.5 text-right font-semibold">Bills</th>
                    <th className="px-2 py-1.5 text-right font-semibold">Sales</th>
                    <th className="px-2 py-1.5 font-semibold" title="Share of all sales in the period">Share</th>
                    <th className="px-2 py-1.5 font-semibold">Last bill</th>
                  </tr>
                </thead>
                <tbody>
                  {top.slice(0, showAllTop ? 20 : 10).map((t, i) => {
                    const quiet = t.lastDay ? differenceInCalendarDays(new Date(), parseISO(t.lastDay)) > 60 : false;
                    return (
                      <tr key={t.customerId} className="[&>td]:border [&>td]:border-slate-200 [&>td]:px-2 [&>td]:py-1">
                        <td className="text-right tabular-nums">{i + 1}</td>
                        <td className="max-w-[16rem] truncate">
                          <button
                            type="button"
                            className="font-semibold text-slate-900 hover:text-teal-700 hover:underline"
                            onClick={() => setCustomer({ id: t.customerId, name: t.name })}
                          >
                            {t.name}
                          </button>
                        </td>
                        <td className="max-w-[9rem] truncate">{t.area ?? "—"}</td>
                        <td className="text-right tabular-nums">{count(t.bills)}</td>
                        <td className="text-right font-bold tabular-nums">{shortINR(t.sales)}</td>
                        <td>
                          <span
                            className="mr-1.5 inline-block h-2.5 rounded-sm bg-teal-300 align-middle"
                            style={{ width: biggest > 0 ? Math.max(2, (t.sales / biggest) * 44) : 2 }}
                          />
                          {share(t.sales, sales).toFixed(1)}%
                        </td>
                        <td
                          className={cn(quiet && "font-semibold text-amber-700")}
                          title={quiet ? "No bill for more than 60 days" : undefined}
                        >
                          {t.lastDay ? format(parseISO(t.lastDay), "d MMM yy") : "—"}
                          {quiet ? " ⚠" : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </AnalysisCard>

        <AnalysisCard title="Sales by area" note="place or PIN code">
          <BarList
            empty="No customer was billed in this period."
            rows={areas.map((a) => ({
              key: a.area ?? a.kind,
              label: a.kind === "unknown" ? "Not known" : a.kind === "other" ? "Other areas" : (a.area ?? "—"),
              value: a.sales,
              valueText: shortINR(a.sales),
              muted: a.kind !== "area",
            }))}
          />
          {areas.some((a) => a.kind === "unknown") ? (
            <p className="mt-2 text-[13px] text-slate-500">
              Save the city or PIN code in Customer Master to shrink “Not known”.
            </p>
          ) : null}
        </AnalysisCard>

        <AnalysisCard title="Birthdays & anniversaries" note="next 7 days">
          {specialDays.isError ? (
            <p className="py-8 text-center text-sm text-slate-500">Could not load birthdays.</p>
          ) : upcoming.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              {specialDays.isLoading ? "Loading…" : "None in the next 7 days. Add dates in Customer Master."}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {upcoming.slice(0, 8).map((d) => (
                <li key={`${d.customer.id}-${d.kind}`}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 py-1.5 text-left text-[15px] hover:bg-slate-50"
                    onClick={() => setShowDays(true)}
                  >
                    <span className="w-14 shrink-0 text-[13px] text-slate-500">
                      {d.daysAway === 0 ? "Today" : format(d.on, "d MMM")}
                    </span>
                    {d.kind === "birthday" ? (
                      <Cake className="h-4 w-4 shrink-0 text-pink-500" aria-label="Birthday" />
                    ) : (
                      <Heart className="h-4 w-4 shrink-0 text-rose-500" aria-label="Anniversary" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-slate-800">{d.customer.customer_name || "Customer"}</span>
                    <span className="shrink-0 text-sm font-semibold text-green-700">Wish ›</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {upcoming.length > 8 ? (
            <button type="button" className="mt-1 text-left text-sm font-semibold text-teal-700" onClick={() => setShowDays(true)}>
              {upcoming.length - 8} more ›
            </button>
          ) : null}
        </AnalysisCard>
      </div>

      {orgId && group ? (
        <CustomerGroupDialog
          key={group}
          organizationId={orgId}
          group={group}
          canWhatsApp={canWhatsApp}
          onClose={() => onGroupChange(null)}
          onOpenCustomer={setCustomer}
        />
      ) : null}
      {orgId && customer ? (
        <CustomerAnalysisDialog
          open
          onOpenChange={(open) => !open && setCustomer(null)}
          organizationId={orgId}
          customerId={customer.id}
          customerName={customer.name}
        />
      ) : null}
      {orgId ? (
        <CustomerSpecialDaysDialog
          organizationId={orgId}
          shopName={currentOrganization?.name ?? null}
          open={showDays}
          onOpenChange={setShowDays}
        />
      ) : null}
    </div>
  );
}
