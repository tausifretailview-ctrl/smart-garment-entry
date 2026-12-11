import { Fragment, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { format, startOfMonth, subDays } from "date-fns";
import { FileSpreadsheet, FileText, PackageCheck, Printer, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import type * as XLSXType from "xlsx";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useGroupShops } from "@/hooks/useGroupShops";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { WorkspacePage } from "@/components/workspace/WorkspacePage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table";
import {
  INSIGHTS_NEUTRAL_TH,
  InsightsKpiCard,
  InsightsPanel,
  InsightsTableHeader,
} from "@/components/business-insights/insightsLayout";
import { loadProfitDataset } from "@/utils/netProfitAnalysis";
import {
  PRODUCTS_SOLD_GROUP_LABELS,
  buildProductsSold,
  filterProductsSold,
  productsSoldPrintHtml,
  productsSoldSheetRows,
  productsSoldShopSummary,
  type ProductsSoldFigures,
  type ProductsSoldGroupBy,
  type ProductsSoldShopSection,
} from "@/utils/productsSoldReport";
import { printHtmlInFrame } from "@/utils/printHtmlFrame";
import { shopDisplayName } from "@/lib/shopShortName";
import { STALE_DASHBOARD_TAB_RETURN } from "@/lib/queryStaleTimes";
import { cn } from "@/lib/utils";
import { DayEndReportDialog } from "@/components/reports/DayEndReportDialog";

/** Lazily loaded on export — keeps the xlsx bundle off this page's first chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

const money = (n: number) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyText = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const pctText = (n: number) => `${n.toFixed(2)}`;
const dayIso = (d: Date) => format(d, "yyyy-MM-dd");

const TH = cn(INSIGHTS_NEUTRAL_TH, "px-2 text-right whitespace-nowrap");
const TH_LEFT = cn(INSIGHTS_NEUTRAL_TH, "px-2");
const TD = "px-2 py-1.5 text-sm align-middle";
const TDN = cn(TD, "text-right tabular-nums whitespace-nowrap");

type Preset = "today" | "yesterday" | "month";
const PRESETS: { id: Preset; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "month", label: "This month" },
];

function presetRange(p: Preset, now = new Date()): { from: string; to: string } {
  if (p === "yesterday") {
    const y = dayIso(subDays(now, 1));
    return { from: y, to: y };
  }
  if (p === "month") return { from: dayIso(startOfMonth(now)), to: dayIso(now) };
  return { from: dayIso(now), to: dayIso(now) };
}

function FigureCells({ f, bold }: { f: ProductsSoldFigures; bold?: boolean }) {
  const cell = cn(TDN, bold && "font-bold");
  return (
    <>
      <TableCell className={cell}>{qtyText(f.qty)}</TableCell>
      <TableCell className={cell}>{money(f.mrpValue)}</TableCell>
      <TableCell className={cell}>{money(f.net)}</TableCell>
      <TableCell className={cell}>{money(f.saving)}</TableCell>
      <TableCell className={cell}>{pctText(f.savingPct)}</TableCell>
      <TableCell
        className={cell}
        title={f.zeroCostQty > 0 ? `${qtyText(f.zeroCostQty)} pcs have no purchase cost (counted as 0)` : undefined}
      >
        {money(f.cost)}
        {f.zeroCostQty > 0 ? <span className="ml-0.5 text-amber-600">*</span> : null}
      </TableCell>
      <TableCell className={cn(cell, f.marginPct < 0 && "text-red-600")}>{pctText(f.marginPct)}</TableCell>
      <TableCell className={cell}>{pctText(f.supplierMarginPct)}</TableCell>
    </>
  );
}

function FigureHeads() {
  return (
    <>
      <TableHead className={TH}>Qty</TableHead>
      <TableHead className={TH}>MRP value</TableHead>
      <TableHead className={TH}>Net</TableHead>
      <TableHead className={TH}>Saving</TableHead>
      <TableHead className={TH} title="Saving % = (MRP − Net) ÷ MRP">Sav %</TableHead>
      <TableHead className={TH}>Cost</TableHead>
      <TableHead className={TH} title="Actual margin % = (Net − Cost) ÷ Net">Act. mrg %</TableHead>
      <TableHead className={TH} title="Supplier margin % = (MRP − Cost) ÷ MRP">Sup. mrg %</TableHead>
    </>
  );
}

/**
 * Products Sold (Dec 2026, asked by Patel R Choice after their old software's report): each
 * shop's products sold in a period under their category (or brand / supplier) with MRP value,
 * net, saving %, cost, actual margin % and supplier margin %, a shop summary for an owner of
 * several shops, A4 print and Excel. Figures come from loadProfitDataset (same as Net Profit).
 */
export default function ProductsSoldReport() {
  const { currentOrganization, organizationRole } = useOrganization();
  const isAdmin = organizationRole === "admin";
  const groupShops = useGroupShops(isAdmin);
  const { hideDc, onlyDc } = useDcVisibility();
  // Shows purchase cost and margins: the same right as Net Profit Analysis.
  const { hasMenuAccess, loading: rightsLoading } = useUserPermissions();
  const allowed = !rightsLoading && hasMenuAccess("net_profit_analysis");

  const [preset, setPreset] = useState<Preset | "">("today");
  const [fromDate, setFromDate] = useState(() => presetRange("today").from);
  const [toDate, setToDate] = useState(() => presetRange("today").to);
  const [groupBy, setGroupBy] = useState<ProductsSoldGroupBy>("category");
  /** "this", "all" or one shop's id. */
  const [shopScope, setShopScope] = useState<string>("this");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState({ from: fromDate, to: toDate });
  const [dayEndOpen, setDayEndOpen] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced({ from: fromDate, to: toDate }), 300);
    return () => window.clearTimeout(t);
  }, [fromDate, toDate]);

  const thisShop = useMemo(() => {
    if (!currentOrganization) return null;
    const own = groupShops.find((s) => s.id === currentOrganization.id);
    return {
      id: currentOrganization.id,
      name: own?.name ?? shopDisplayName(currentOrganization, currentOrganization.name),
    };
  }, [currentOrganization, groupShops]);

  const shops = useMemo(() => {
    if (!thisShop) return [];
    if (shopScope === "all" && groupShops.length > 1) return groupShops.map((s) => ({ id: s.id, name: s.name }));
    const one = groupShops.find((s) => s.id === shopScope);
    return one ? [{ id: one.id, name: one.name }] : [thisShop];
  }, [shopScope, groupShops, thisShop]);
  const shopKey = shops.map((s) => s.id).join(",");
  const validRange = !!debounced.from && !!debounced.to && debounced.from <= debounced.to;

  const query = useQuery({
    queryKey: ["products-sold", shopKey, debounced.from, debounced.to, hideDc, onlyDc],
    enabled: allowed && shops.length > 0 && validRange,
    placeholderData: keepPreviousData,
    staleTime: STALE_DASHBOARD_TAB_RETURN,
    queryFn: async () => {
      const results = await Promise.all(
        shops.map(async (s) => {
          try {
            const ds = await loadProfitDataset(s.id, debounced.from, debounced.to, { hideDc, onlyDc });
            return { shopId: s.id, lines: ds.lines, failed: false };
          } catch {
            return { shopId: s.id, lines: [], failed: true };
          }
        }),
      );
      return results;
    },
  });

  const failedShops = useMemo(() => {
    const names = new Map(shops.map((s) => [s.id, s.name]));
    return (query.data ?? []).filter((r) => r.failed).map((r) => names.get(r.shopId) ?? r.shopId);
  }, [query.data, shops]);

  useEffect(() => {
    if (failedShops.length) toast.error(`Could not load ${failedShops.join(", ")}. Press Refresh to try again.`);
  }, [failedShops]);

  const fullSections = useMemo<ProductsSoldShopSection[]>(() => {
    const byId = new Map((query.data ?? []).map((r) => [r.shopId, r]));
    return shops
      .filter((s) => byId.has(s.id))
      .map((s) => ({ shopId: s.id, shopName: s.name, report: buildProductsSold(byId.get(s.id)!.lines, groupBy) }));
  }, [query.data, shops, groupBy]);

  const sections = useMemo(
    () => fullSections.map((s) => ({ ...s, report: filterProductsSold(s.report, search) })),
    [fullSections, search],
  );
  const summary = useMemo(() => productsSoldShopSummary(sections), [sections]);
  const groupLabel = PRODUCTS_SOLD_GROUP_LABELS[groupBy];
  const periodText = debounced.from === debounced.to ? debounced.from : `${debounced.from} to ${debounced.to}`;
  const loading = query.isLoading;
  const hasRows = sections.some((s) => s.report.groups.length > 0);

  // Day-End Sales Report: one shop, one day (the To date). An owner picks any of the shops.
  const dayEndShops = useMemo(() => {
    if (!thisShop) return [];
    const others = isAdmin ? groupShops.filter((s) => s.id !== thisShop.id).map((s) => ({ id: s.id, name: s.name })) : [];
    return [thisShop, ...others];
  }, [thisShop, groupShops, isAdmin]);
  const dayEndShopId = shops.length === 1 ? shops[0].id : thisShop?.id;

  const applyPreset = (p: Preset) => {
    const r = presetRange(p);
    setPreset(p);
    setFromDate(r.from);
    setToDate(r.to);
  };

  const printReport = () => {
    void printHtmlInFrame(
      productsSoldPrintHtml({ title: "Products Sold", period: periodText, groupLabel, sections }),
    ).catch((e) => toast.error(e instanceof Error ? e.message : "Could not print"));
  };

  const exportExcel = async () => {
    try {
      const XLSX = await loadXlsx();
      const ws = XLSX.utils.aoa_to_sheet(productsSoldSheetRows(sections, groupLabel));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Products Sold");
      XLSX.writeFile(wb, `products-sold-${debounced.from}-to-${debounced.to}.xlsx`);
    } catch {
      toast.error("Could not make the Excel file");
    }
  };

  return (
    <WorkspacePage
      testId="products-sold-page"
      icon={PackageCheck}
      title="Products Sold"
      subtitle="Shop-wise products sold with saving and margin · sale returns taken off"
      back={{ label: "Reports", to: "/reports" }}
      scrollBody={false}
      actions={
        <>
          <div className="flex rounded-md border border-slate-200 bg-white p-0.5" role="tablist" aria-label="Period">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={preset === p.id}
                data-testid={`products-sold-preset-${p.id}`}
                onClick={() => applyPreset(p.id)}
                className={cn(
                  "rounded px-3 py-1.5 text-sm font-semibold",
                  preset === p.id ? "bg-slate-700 text-white" : "text-slate-600 hover:bg-slate-100",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          <Input
            type="date"
            aria-label="From"
            data-testid="products-sold-from"
            className="h-9 w-[9.5rem]"
            value={fromDate}
            onChange={(e) => {
              setPreset("");
              setFromDate(e.target.value);
            }}
          />
          <Input
            type="date"
            aria-label="To"
            data-testid="products-sold-to"
            className="h-9 w-[9.5rem]"
            value={toDate}
            onChange={(e) => {
              setPreset("");
              setToDate(e.target.value);
            }}
          />
          {isAdmin && groupShops.length > 1 ? (
            <Select value={shopScope} onValueChange={setShopScope}>
              <SelectTrigger className="h-9 w-[11rem]" data-testid="products-sold-shops" aria-label="Shops">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="this">This shop</SelectItem>
                <SelectItem value="all">All shops ({groupShops.length})</SelectItem>
                {groupShops
                  .filter((s) => s.id !== currentOrganization?.id)
                  .map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          ) : null}
          <Select value={groupBy} onValueChange={(v) => setGroupBy(v as ProductsSoldGroupBy)}>
            <SelectTrigger className="h-9 w-[10rem]" data-testid="products-sold-group-by" aria-label="Group by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(PRODUCTS_SOLD_GROUP_LABELS) as ProductsSoldGroupBy[]).map((g) => (
                <SelectItem key={g} value={g}>
                  By {PRODUCTS_SOLD_GROUP_LABELS[g].toLowerCase()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
            data-testid="products-sold-refresh"
          >
            <RefreshCw className={cn("mr-1.5 h-4 w-4", query.isFetching && "animate-spin")} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" className="h-9" onClick={printReport} disabled={!hasRows} data-testid="products-sold-print">
            <Printer className="mr-1.5 h-4 w-4" />
            Print
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() => setDayEndOpen(true)}
            disabled={!thisShop}
            data-testid="products-sold-day-end"
            title="Day-End Sales Report of one day: print or download PDF"
          >
            <FileText className="mr-1.5 h-4 w-4" />
            Day-End Report
          </Button>
          <Button variant="outline" size="sm" className="h-9" onClick={() => void exportExcel()} disabled={!hasRows} data-testid="products-sold-excel">
            <FileSpreadsheet className="mr-1.5 h-4 w-4" />
            Excel
          </Button>
        </>
      }
    >
      <DayEndReportDialog
        open={dayEndOpen}
        onOpenChange={setDayEndOpen}
        date={toDate || dayIso(new Date())}
        shops={dayEndShops}
        initialShopId={dayEndShopId}
      />
      {!rightsLoading && !allowed ? (
        <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900" data-testid="products-sold-no-right">
          This report shows purchase cost and margins. Ask the admin to tick <b>Net Profit Analysis</b> for your login in
          User Rights.
        </div>
      ) : null}
      {!validRange ? (
        <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          The From date must be on or before the To date.
        </div>
      ) : null}

      <div className="grid shrink-0 grid-cols-2 gap-2 pb-2 lg:grid-cols-6" data-testid="products-sold-kpis">
        <InsightsKpiCard label="Qty sold" value={summary.totals.qty} valueFormat="int" sub={periodText} />
        <InsightsKpiCard label="MRP value" value={summary.totals.mrpValue} valueFormat="inr" />
        <InsightsKpiCard label="Net" value={summary.totals.net} valueFormat="inr" tone="positive" />
        <InsightsKpiCard label="Saving %" value={`${pctText(summary.totals.savingPct)} %`} sub={`₹${money(summary.totals.saving)} off MRP`} />
        <InsightsKpiCard
          label="Actual margin %"
          value={`${pctText(summary.totals.marginPct)} %`}
          tone={summary.totals.marginPct < 0 ? "critical" : "neutral"}
          sub={`Profit ₹${money(summary.totals.profit)}`}
        />
        <InsightsKpiCard label="Supplier margin %" value={`${pctText(summary.totals.supplierMarginPct)} %`} sub={`Cost ₹${money(summary.totals.cost)}`} />
      </div>

      <InsightsPanel
        className="flex-1 min-h-0"
        title={sections.length > 1 ? `${sections.length} shops` : (sections[0]?.shopName ?? thisShop?.name ?? "")}
        subtitle={`${periodText} · by ${groupLabel.toLowerCase()} · * = some pieces have no purchase cost`}
        toolbar={
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search product, code, group"
              className="h-9 w-56 pl-8"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              data-testid="products-sold-search"
            />
          </div>
        }
      >
        <Table className="w-full min-w-[56rem]" data-testid="products-sold-table">
          <InsightsTableHeader>
            <TableHead className={TH_LEFT}>Product</TableHead>
            <TableHead className={TH_LEFT}>Code</TableHead>
            <FigureHeads />
          </InsightsTableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={10} className="py-8 text-center text-slate-500">
                  Loading…
                </TableCell>
              </TableRow>
            ) : null}

            {!loading && sections.length > 1 ? (
              <>
                <TableRow className="bg-sky-50 hover:bg-sky-50">
                  <TableCell colSpan={10} className={cn(TD, "font-bold text-sky-900")}>
                    Shop summary
                  </TableCell>
                </TableRow>
                {summary.rows.map((r) => (
                  <TableRow key={`sum-${r.shopId}`} data-testid="products-sold-shop-summary">
                    <TableCell colSpan={2} className={cn(TD, "font-semibold")}>
                      {r.shopName}
                    </TableCell>
                    <FigureCells f={r} />
                  </TableRow>
                ))}
                <TableRow className="bg-slate-200 hover:bg-slate-200" data-testid="products-sold-grand-total">
                  <TableCell colSpan={2} className={cn(TD, "font-bold")}>
                    All shops
                  </TableCell>
                  <FigureCells f={summary.totals} bold />
                </TableRow>
              </>
            ) : null}

            {!loading &&
              sections.map((s) => (
                <Fragment key={s.shopId}>
                  {sections.length > 1 ? (
                    <TableRow className="bg-slate-700 hover:bg-slate-700">
                      <TableCell colSpan={10} className={cn(TD, "font-bold text-white")}>
                        {s.shopName}
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {s.report.groups.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={10} className="py-6 text-center text-slate-500" data-testid="products-sold-empty">
                        {search.trim() ? "No product matches the search." : "No sales in this period."}
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {s.report.groups.map((g) => (
                    <Fragment key={`${s.shopId}-${g.name}`}>
                      <TableRow className="bg-slate-100 hover:bg-slate-100" data-testid="products-sold-group">
                        <TableCell colSpan={10} className={cn(TD, "font-bold text-slate-800")}>
                          {g.name}
                        </TableCell>
                      </TableRow>
                      {g.rows.map((r) => (
                        <TableRow key={`${s.shopId}-${g.name}-${r.key}`} data-testid="products-sold-row">
                          <TableCell className={cn(TD, "pl-5")}>{r.productName}</TableCell>
                          <TableCell className={cn(TD, "text-slate-600")}>{r.code}</TableCell>
                          <FigureCells f={r} />
                        </TableRow>
                      ))}
                      <TableRow className="border-b-2 border-slate-300" data-testid="products-sold-group-total">
                        <TableCell colSpan={2} className={cn(TD, "pl-5 font-semibold text-slate-700")}>
                          {g.name} total
                        </TableCell>
                        <FigureCells f={g.totals} bold />
                      </TableRow>
                    </Fragment>
                  ))}
                  <TableRow className="bg-slate-200 hover:bg-slate-200" data-testid="products-sold-shop-total">
                    <TableCell colSpan={2} className={cn(TD, "font-bold")}>
                      {s.shopName} total
                    </TableCell>
                    <FigureCells f={s.report.totals} bold />
                  </TableRow>
                </Fragment>
              ))}
          </TableBody>
        </Table>
      </InsightsPanel>
    </WorkspacePage>
  );
}
