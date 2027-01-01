import { useState, useMemo, useEffect } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from "@/components/ui/table";
import {
  Loader2,
  Download,
  Printer,
  TrendingUp,
  Users,
  Package,
  Search,
  Calendar,
  ArrowLeft,
  Building2,
  Clock,
  FileText,
  UserRound,
  UserCheck,
  Layers,
  RefreshCw,
} from "lucide-react";
import { ReportPageSkeleton } from "@/components/skeletons/ReportPageSkeleton";
import { format, startOfMonth, endOfMonth, startOfWeek, endOfWeek } from "date-fns";
import { toast } from "sonner";
import type * as XLSXType from "xlsx";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

import type jsPDFType from "jspdf";
/** Lazily loaded on export — keeps jsPDF off this page's initial chunk. */
let jsPdfPromise: Promise<typeof jsPDFType> | null = null;
const loadJsPdf = (): Promise<typeof jsPDFType> =>
  (jsPdfPromise ??= import("jspdf").then((m) => m.default));

import { getIndiaFinancialYear, getCurrentQuarter } from "@/utils/accountingReportUtils";
import { useLocation } from "react-router-dom";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useProductFieldLabels } from "@/hooks/useSettings";
import { cn } from "@/lib/utils";
import {
  loadProfitDataset,
  applySrAdjusted,
  aggregateForTab,
  sumAggregates,
  rowsHaveReturns,
  FIELD_DIMENSION_OPTIONS,
  type ProfitAggregateRow,
  type NetProfitTab,
  type NetProfitFieldDimension,
} from "@/utils/netProfitAnalysis";
import { STALE_DASHBOARD_TAB_RETURN } from "@/lib/queryStaleTimes";

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  }).format(amount);

const formatPdfAmount = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);

type PdfCol = {
  header: string;
  width: number;
  align: "left" | "right";
  get: (row: ProfitAggregateRow) => string;
};

const FYPresets = ({
  onSelect,
  currentSelection,
}: {
  onSelect: (from: string, to: string, key: string) => void;
  currentSelection?: string;
}) => {
  const currentFY = getIndiaFinancialYear(0);
  const currentQ = getCurrentQuarter();
  const now = new Date();

  const todayStart = format(now, "yyyy-MM-dd");
  const todayEnd = format(now, "yyyy-MM-dd");
  const weekStart = format(startOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd");
  const weekEnd = format(endOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd");
  const monthStart = format(startOfMonth(now), "yyyy-MM-dd");
  const monthEnd = format(endOfMonth(now), "yyyy-MM-dd");

  return (
    <>
      {(
        [
          ["today", "Today", todayStart, todayEnd],
          ["week", "This Week", weekStart, weekEnd],
          ["month", "This Month", monthStart, monthEnd],
          ["currentQ", currentQ.label, currentQ.fromDate, currentQ.toDate],
          ["currentFY", currentFY.label, currentFY.fromDate, currentFY.toDate],
        ] as const
      ).map(([key, label, from, to]) => (
        <Button
          key={key}
          variant={currentSelection === key ? "default" : "outline"}
          size="sm"
          className="h-9 shrink-0 px-3 text-base font-semibold"
          onClick={() => onSelect(from, to, key)}
        >
          {key === "currentFY" && <Calendar className="mr-1 h-4 w-4" />}
          {label}
        </Button>
      ))}
    </>
  );
};

const CUSTOM_RANGE_KEY = "custom";

type ColumnDef = {
  key: string;
  header: string;
  align?: "left" | "right";
  money?: boolean;
  accent?: "orange" | "amber" | "green" | "red" | "margin";
  get: (row: ProfitAggregateRow) => string | number;
  title?: string;
};

function ProfitBreakdownTable({
  rows,
  columns,
  totals,
  emptyLabel,
  loading,
}: {
  rows: ProfitAggregateRow[];
  columns: ColumnDef[];
  totals: ReturnType<typeof sumAggregates>;
  emptyLabel: string;
  loading: boolean;
}) {
  const tableHeadClass = "h-10 text-sm font-bold uppercase tracking-wide text-white";
  const tableRowClass = "h-10 hover:bg-teal-50/80 dark:hover:bg-teal-950/20";
  const tableCellClass = "text-base font-medium tabular-nums text-slate-900 dark:text-slate-100";
  const tableMoneyClass = "text-right text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100";
  const marginBadgeClass = "px-2 py-0.5 text-sm font-bold tabular-nums";
  // Every column but the first shrinks to its content; the first (name) column takes the rest.
  const fitCol = (idx: number) => (idx > 0 ? "w-px print:w-auto" : undefined);

  if (loading) {
    return (
      <ReportPageSkeleton
        showFilters={false}
        kpiCount={0}
        chartBlocks={0}
        tableRows={10}
        className="flex-1 p-0"
      />
    );
  }
  const renderMoney = (value: number, accent?: ColumnDef["accent"]) => {
    if (accent === "orange") {
      // Discounts are non-negative; never prepend minus onto an already-negative formatCurrency.
      const disc = Math.max(0, Number(value) || 0);
      return (
        <span className={cn(tableMoneyClass, "text-orange-600 dark:text-orange-400")}>
          {disc > 0 ? `−${formatCurrency(disc)}` : formatCurrency(0)}
        </span>
      );
    }
    if (accent === "amber") {
      return (
        <span className={cn(tableMoneyClass, "text-amber-600 dark:text-amber-400")}>
          {formatCurrency(value)}
        </span>
      );
    }
    if (accent === "red") {
      return (
        <span className={cn(tableMoneyClass, "text-red-600 dark:text-red-400")}>
          {formatCurrency(value)}
        </span>
      );
    }
    if (accent === "green") {
      return (
        <span className={cn(tableMoneyClass, "text-green-600 dark:text-green-400")}>
          {formatCurrency(value)}
        </span>
      );
    }
    return <span className={tableMoneyClass}>{formatCurrency(value)}</span>;
  };

  const renderMargin = (pct: number, destructiveWhenNegative = true) => (
    <Badge
      variant={
        pct >= 20 ? "default" : pct >= 0 || !destructiveWhenNegative ? "secondary" : "destructive"
      }
      className={marginBadgeClass}
    >
      <TrendingUp className="mr-1 h-3.5 w-3.5" />
      {pct.toFixed(1)}%
    </Badge>
  );

  return (
    <div className="net-profit-table-scroll min-h-0 flex-1 overflow-y-auto overflow-x-auto tab-scroll-stable bg-white">
      <Table className="border-collapse [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap [&_td]:border [&_td]:border-slate-300 [&_td]:px-3 [&_td]:py-1.5 [&_th]:border [&_th]:border-slate-600 [&_th]:px-3 [&_th]:py-1.5 dark:[&_td]:border-slate-700">
        <TableHeader className="sticky top-0 z-10">
          <TableRow className="border-none bg-slate-800 hover:bg-slate-800">
            {columns.map((col, colIdx) => (
              <TableHead
                key={col.key}
                className={cn(
                  tableHeadClass,
                  fitCol(colIdx),
                  col.align === "right" && "text-right net-profit-print-num",
                  col.accent === "orange" && "text-orange-300",
                  col.accent === "red" && "text-red-200",
                  col.accent === "margin" && "print:hidden",
                )}
                title={col.title}
              >
                {col.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={columns.length}
                className="h-20 text-center text-base text-muted-foreground"
              >
                {emptyLabel}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow key={row.key} className={tableRowClass}>
                {columns.map((col) => {
                  if (col.accent === "margin") {
                    return (
                      <TableCell key={col.key} className="text-right print:hidden">
                        {renderMargin(Number(col.get(row)))}
                      </TableCell>
                    );
                  }
                  if (col.money) {
                    return (
                      <TableCell key={col.key} className="text-right net-profit-print-num">
                        {renderMoney(Number(col.get(row)), col.accent)}
                        {col.key === "cogs" && row.zeroCostQty > 0 && (
                          <span
                            className="ml-1 text-sm text-amber-700 dark:text-amber-300"
                            aria-hidden
                            title={`${row.zeroCostQty} qty with no purchase rate`}
                          >
                            ⚠
                          </span>
                        )}
                      </TableCell>
                    );
                  }
                  const val = col.get(row);
                    return (
                    <TableCell
                      key={col.key}
                      className={cn(
                        tableCellClass,
                        col.align === "right" && "text-right",
                        col.key === "label" && "font-semibold !whitespace-normal",
                        (col.key === "items" || col.key === "qty" || col.key === "returnedQty" || col.key === "bills") &&
                          "net-profit-print-num",
                        col.accent === "red" && "text-red-600 dark:text-red-400",
                      )}
                      title={col.key === "label" ? String(val) : undefined}
                    >
                      {val === null || val === undefined || val === "" ? "-" : val}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))
          )}
        </TableBody>
        {rows.length > 0 && (
          <TableFooter className="sticky bottom-0 z-10 border-t-2 border-slate-400 bg-slate-100 font-bold">
            <TableRow className="h-10">
              {columns.map((col, idx) => {
                if (idx === 0) {
                  return (
                    <TableCell key={col.key} className="text-base font-bold">
                      TOTAL
                    </TableCell>
                  );
                }
                if (col.accent === "margin") {
                  return (
                    <TableCell key={col.key} className="text-right print:hidden">
                      <Badge
                        variant={totals.grossProfit >= 0 ? "default" : "destructive"}
                        className={marginBadgeClass}
                      >
                        {totals.marginPercent.toFixed(1)}%
                      </Badge>
                    </TableCell>
                  );
                }
                if (col.key === "qty" || col.key === "items") {
                  return (
                    <TableCell key={col.key} className={cn(tableCellClass, "text-right font-bold net-profit-print-num")}>
                      {totals.itemsSold}
                    </TableCell>
                  );
                }
                if (col.key === "bills") {
                  return (
                    <TableCell key={col.key} className={cn(tableCellClass, "text-right font-bold net-profit-print-num")}>
                      {rows.reduce((s, r) => s + (r.billCount ?? 0), 0)}
                    </TableCell>
                  );
                }
                if (col.key === "returnedQty") {
                  return (
                    <TableCell
                      key={col.key}
                      className={cn(
                        tableCellClass,
                        "text-right font-bold net-profit-print-num text-red-600 dark:text-red-400",
                      )}
                    >
                      {totals.qtyReturned}
                    </TableCell>
                  );
                }
                if (col.key === "secondary" || col.key === "tertiary" || col.key === "brand") {
                  return (
                    <TableCell key={col.key} className="text-base font-bold">
                      -
                    </TableCell>
                  );
                }
                if (col.money) {
                  const map: Record<string, number> = {
                    gross: totals.grossSales,
                    discounts: totals.totalDiscounts,
                    roundOff: totals.roundOff,
                    net: totals.netSales,
                    returnAmount: totals.returnAmount,
                    cogs: totals.totalCOGS,
                    profit: totals.grossProfit,
                  };
                  return (
                    <TableCell key={col.key} className="text-right net-profit-print-num">
                      {renderMoney(map[col.key] ?? 0, col.accent)}
                    </TableCell>
                  );
                }
                return <TableCell key={col.key} className="text-base font-bold">-</TableCell>;
              })}
            </TableRow>
          </TableFooter>
        )}
      </Table>
    </div>
  );
}

export default function NetProfitAnalysis() {
  const { currentOrganization } = useOrganization();
  const { hideDc, onlyDc } = useDcVisibility();
  const location = useLocation();
  const { orgNavigate } = useOrgNavigation();
  const fieldLabels = useProductFieldLabels();

  const searchParams = new URLSearchParams(location.search);
  const urlFromDate = searchParams.get("from");
  const urlToDate = searchParams.get("to");

  const todayIso = format(new Date(), "yyyy-MM-dd");
  const [fromDate, setFromDate] = useState(urlFromDate || todayIso);
  const [toDate, setToDate] = useState(urlToDate || todayIso);
  /** Highlight Today unless deep-linked with ?from= / ?to= */
  const [fyPreset, setFyPreset] = useState<string>(urlFromDate || urlToDate ? "" : "today");

  const [activeTab, setActiveTab] = useState<NetProfitTab>("supplier-wise");
  const [fieldDimension, setFieldDimension] = useState<NetProfitFieldDimension>("brand");
  const [search, setSearch] = useState("");
  /** false = Sale Profit (returns info only), true = S/R Adjusted (returns deducted). Opens on S/R Adjusted. */
  const [srAdjusted, setSrAdjusted] = useState(true);
  const [debouncedFrom, setDebouncedFrom] = useState(fromDate);
  const [debouncedTo, setDebouncedTo] = useState(toDate);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedFrom(fromDate);
      setDebouncedTo(toDate);
    }, 300);
    return () => window.clearTimeout(t);
  }, [fromDate, toDate]);

  const {
    data: dataset,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["net-profit-analysis", currentOrganization?.id, debouncedFrom, debouncedTo, hideDc, onlyDc],
    queryFn: () => loadProfitDataset(currentOrganization!.id, debouncedFrom, debouncedTo, { hideDc, onlyDc }),
    enabled: !!currentOrganization?.id && !!debouncedFrom && !!debouncedTo,
    placeholderData: keepPreviousData,
    staleTime: STALE_DASHBOARD_TAB_RETURN,
  });

  useEffect(() => {
    if (isError) toast.error("Failed to load net profit data");
  }, [isError]);

  const aggregatedRows = useMemo(() => {
    if (!dataset) return [] as ProfitAggregateRow[];
    const lines = srAdjusted ? applySrAdjusted(dataset.lines) : dataset.lines;
    return aggregateForTab(lines, activeTab, fieldDimension);
  }, [dataset, activeTab, fieldDimension, srAdjusted]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return aggregatedRows;
    return aggregatedRows.filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        (r.secondary && String(r.secondary).toLowerCase().includes(q)) ||
        (r.tertiary && String(r.tertiary).toLowerCase().includes(q)),
    );
  }, [aggregatedRows, search]);

  const activeTotals = useMemo(() => sumAggregates(filteredRows), [filteredRows]);
  const showReturnColumns = useMemo(() => rowsHaveReturns(filteredRows), [filteredRows]);

  // Empty preset = dates came from the link, so show them as a custom range.
  const isCustomRange = fyPreset === CUSTOM_RANGE_KEY || fyPreset === "";

  const handleFYPresetSelect = (from: string, to: string, key: string) => {
    setFromDate(from);
    setToDate(to);
    setFyPreset(key);
  };

  const fieldDimOpt = FIELD_DIMENSION_OPTIONS.find((o) => o.value === fieldDimension);
  const fieldDimensionLabel = fieldDimOpt?.labelKey
    ? fieldLabels[fieldDimOpt.labelKey]
    : fieldDimOpt?.fallbackLabel || "Field";

  const handleExportExcel = async () => {
    if (filteredRows.length === 0) {
      toast.error("No data to export");
      return;
    }

    const sheetRows = filteredRows.map((r) => {
      const base: Record<string, string | number> = {};
      if (activeTab === "bill-wise") {
        base["Bill No"] = r.label;
        base["Date"] = r.secondary || "";
        base["Customer"] = r.tertiary || "";
      } else if (activeTab === "date-wise") {
        base["Date"] = r.label;
        base["Bills"] = r.billCount ?? 0;
      } else if (activeTab === "product-wise") {
        base["Product"] = r.label;
        base["Brand"] = r.secondary || "";
        base["Category"] = r.tertiary || "";
      } else if (activeTab === "field-wise") {
        base[fieldDimensionLabel] = r.label;
      } else if (activeTab === "customer-wise") {
        base["Customer"] = r.label;
      } else if (activeTab === "salesman-wise") {
        base["Salesman"] = r.label;
      } else {
        base["Supplier"] = r.label;
      }
      base["Items / Qty"] = r.itemsSold;
      if (showReturnColumns) base["Qty Returned"] = r.qtyReturned;
      base["Gross Sales"] = r.grossSales;
      base["Discounts"] = r.totalDiscounts;
      base["Round Off"] = r.roundOff;
      base["Net Sales"] = r.netSales;
      if (showReturnColumns) base["Return Amount"] = r.returnAmount;
      base["COGS"] = r.totalCOGS;
      base["Gross Profit"] = r.grossProfit;
      base["Margin %"] = Number(r.marginPercent.toFixed(2));
      return base;
    });

    const XLSX = await loadXlsx();
    const ws = XLSX.utils.json_to_sheet(sheetRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, activeTab.slice(0, 28));
    XLSX.writeFile(
      wb,
      `net-profit-${activeTab}${srAdjusted ? "-sr-adjusted" : ""}-${fromDate}-to-${toDate}.xlsx`,
    );
    toast.success("Excel exported");
  };

  const handleExportPdf = async () => {
    if (filteredRows.length === 0) {
      toast.error("No data to export");
      return;
    }

    const qtyHeader =
      activeTab === "product-wise" ||
      activeTab === "date-wise" ||
      activeTab === "field-wise"
        ? "Qty"
        : "Items";

    // Portrait A4 (~210mm). Primary label narrowed to fit Margin %.
    const moneyCols: PdfCol[] = [
      {
        header: qtyHeader,
        width: 12,
        align: "right",
        get: (r) => String(r.itemsSold),
      },
      ...(showReturnColumns
        ? [
            {
              header: "Qty Ret.",
              width: 12,
              align: "right" as const,
              get: (r: ProfitAggregateRow) => String(r.qtyReturned),
            },
          ]
        : []),
      {
        header: "Gross Sales",
        width: 24,
        align: "right",
        get: (r) => formatPdfAmount(r.grossSales),
      },
      {
        header: "Discounts",
        width: 20,
        align: "right",
        get: (r) => {
          const d = Math.max(0, r.totalDiscounts);
          return d > 0 ? `-${formatPdfAmount(d)}` : formatPdfAmount(0);
        },
      },
      {
        header: "Round Off",
        width: 18,
        align: "right",
        get: (r) => formatPdfAmount(r.roundOff),
      },
      {
        header: "Net Sales",
        width: 24,
        align: "right",
        get: (r) => formatPdfAmount(r.netSales),
      },
      ...(showReturnColumns
        ? [
            {
              header: "Return Amt",
              width: 20,
              align: "right" as const,
              get: (r: ProfitAggregateRow) => formatPdfAmount(r.returnAmount),
            },
          ]
        : []),
      {
        header: "COGS",
        width: 22,
        align: "right",
        get: (r) => formatPdfAmount(r.totalCOGS),
      },
      {
        header: "Gross Profit",
        width: 24,
        align: "right",
        get: (r) => formatPdfAmount(r.grossProfit),
      },
      {
        header: "Margin %",
        width: 14,
        align: "right",
        get: (r) => `${r.marginPercent.toFixed(1)}%`,
      },
    ];

    let labelCols: PdfCol[];
    if (activeTab === "bill-wise") {
      labelCols = [
        { header: "Bill No", width: 24, align: "left", get: (r) => r.label },
        { header: "Date", width: 16, align: "left", get: (r) => r.secondary || "-" },
        { header: "Customer", width: 24, align: "left", get: (r) => r.tertiary || "-" },
      ];
    } else if (activeTab === "date-wise") {
      labelCols = [
        { header: "Date", width: 22, align: "left", get: (r) => r.label },
        { header: "Bills", width: 12, align: "right", get: (r) => String(r.billCount ?? 0) },
      ];
    } else if (activeTab === "product-wise") {
      labelCols = [
        { header: "Product", width: 38, align: "left", get: (r) => r.label },
        { header: "Brand", width: 22, align: "left", get: (r) => r.secondary || "-" },
      ];
    } else if (activeTab === "customer-wise") {
      labelCols = [{ header: "Customer", width: 40, align: "left", get: (r) => r.label }];
    } else if (activeTab === "salesman-wise") {
      labelCols = [{ header: "Salesman", width: 40, align: "left", get: (r) => r.label }];
    } else if (activeTab === "field-wise") {
      labelCols = [
        { header: fieldDimensionLabel, width: 40, align: "left", get: (r) => r.label },
      ];
    } else {
      // Supplier column narrowed (~54→40) so Margin % fits on portrait A4.
      labelCols = [{ header: "Supplier", width: 40, align: "left", get: (r) => r.label }];
    }

    const cols = [...labelCols, ...moneyCols];
    const jsPDF = await loadJsPdf();
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const marginX = 8;
    const marginTop = 12;
    const usableWidth = pageWidth - marginX * 2;
    const colTotal = cols.reduce((s, c) => s + c.width, 0);
    const scale = usableWidth / colTotal;
    const scaled = cols.map((c) => ({ ...c, width: c.width * scale }));

    const tabLabelMap: Record<NetProfitTab, string> = {
      "supplier-wise": "Supplier-wise",
      "product-wise": "Product-wise",
      "bill-wise": "Bill-wise",
      "date-wise": "Date-wise",
      "customer-wise": "Customer-wise",
      "salesman-wise": "Salesman-wise",
      "field-wise": "Field-wise",
    };
    const tabLabel = tabLabelMap[activeTab];
    const maxCharsForWidth = (wMm: number, fontSize: number) =>
      Math.max(4, Math.floor((wMm * 2.4) / (fontSize * 0.35)));

    const truncate = (text: string, wMm: number, fontSize: number) => {
      const max = maxCharsForWidth(wMm, fontSize);
      return text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text;
    };

    let y = marginTop;

    const drawHeader = () => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text(srAdjusted ? "Net Profit Analysis (S/R Adjusted)" : "Net Profit Analysis", marginX, y);
      y += 5;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.text(
        `${currentOrganization?.name || "Organization"} · ${tabLabel}${
          activeTab === "field-wise" ? ` (${fieldDimensionLabel})` : ""
        }`,
        marginX,
        y,
      );
      y += 4;
      doc.text(
        `Period: ${fromDate} to ${toDate} · ${filteredRows.length.toLocaleString("en-IN")} rows · ${format(
          new Date(),
          "dd-MM-yyyy HH:mm",
        )}`,
        marginX,
        y,
      );
      y += 5;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.5);
      let x = marginX;
      for (const col of scaled) {
        const label = truncate(col.header, col.width - 1, 6.5);
        if (col.align === "right") {
          doc.text(label, x + col.width - 0.5, y, { align: "right" });
        } else {
          doc.text(label, x, y);
        }
        x += col.width;
      }
      y += 1.2;
      doc.setDrawColor(120);
      doc.setLineWidth(0.2);
      doc.line(marginX, y, pageWidth - marginX, y);
      y += 3.5;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.5);
    };

    drawHeader();

    const rowH = 4.2;
    const footerReserve = 18;

    for (const row of filteredRows) {
      if (y > pageHeight - footerReserve) {
        doc.addPage();
        y = marginTop;
        drawHeader();
      }
      let x = marginX;
      for (const col of scaled) {
        const raw = col.get(row);
        const text = truncate(raw, col.width - 1, 6.5);
        if (col.align === "right") {
          doc.text(text, x + col.width - 0.5, y, { align: "right" });
        } else {
          doc.text(text, x, y);
        }
        x += col.width;
      }
      y += rowH;
    }

    if (y > pageHeight - footerReserve) {
      doc.addPage();
      y = marginTop;
      drawHeader();
    }

    y += 1;
    doc.setDrawColor(120);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 4;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);

    const totalsCells: string[] = [
      ...labelCols.map((c, i) =>
        i === 0
          ? "TOTAL"
          : c.header === "Bills"
            ? String(filteredRows.reduce((s, r) => s + (r.billCount ?? 0), 0))
            : "",
      ),
      String(activeTotals.itemsSold),
      ...(showReturnColumns ? [String(activeTotals.qtyReturned)] : []),
      formatPdfAmount(activeTotals.grossSales),
      (() => {
        const d = Math.max(0, activeTotals.totalDiscounts);
        return d > 0 ? `-${formatPdfAmount(d)}` : formatPdfAmount(0);
      })(),
      formatPdfAmount(activeTotals.roundOff),
      formatPdfAmount(activeTotals.netSales),
      ...(showReturnColumns ? [formatPdfAmount(activeTotals.returnAmount)] : []),
      formatPdfAmount(activeTotals.totalCOGS),
      formatPdfAmount(activeTotals.grossProfit),
      `${activeTotals.marginPercent.toFixed(1)}%`,
    ];

    {
      let x = marginX;
      scaled.forEach((col, i) => {
        const text = truncate(totalsCells[i] || "", col.width - 1, 6.5);
        if (col.align === "right") {
          doc.text(text, x + col.width - 0.5, y, { align: "right" });
        } else {
          doc.text(text, x, y);
        }
        x += col.width;
      });
    }

    doc.save(`net-profit-${activeTab}-${fromDate}-to-${toDate}.pdf`);
    toast.success("PDF exported");
  };

  const columnsForTab = useMemo((): ColumnDef[] => {
    const qtyHeader =
      activeTab === "product-wise" ||
      activeTab === "date-wise" ||
      activeTab === "field-wise"
        ? "Qty Sold"
        : "Items Sold";
    const moneyCols: ColumnDef[] = [
      { key: "items", header: qtyHeader, align: "right", get: (r) => r.itemsSold },
      ...(showReturnColumns
        ? [
            {
              key: "returnedQty",
              header: "Qty Returned",
              align: "right" as const,
              accent: "red" as const,
              title:
                "Units returned in this period — informational only; not deducted from Qty Sold or profit",
              get: (r: ProfitAggregateRow) => r.qtyReturned,
            },
          ]
        : []),
      { key: "gross", header: "Gross Sales", align: "right", money: true, get: (r) => r.grossSales },
      {
        key: "discounts",
        header: "Discounts",
        align: "right",
        money: true,
        accent: "orange",
        title:
          "Item discount + bill-level flat discount only (does not include round-off — see the Round Off column)",
        get: (r) => r.totalDiscounts,
      },
      {
        key: "roundOff",
        header: "Round Off",
        align: "right",
        money: true,
        title:
          "Bill-level paise rounding (± a few paise/rupees per bill). Already included in Net Sales — shown separately so Gross Sales − Discounts + Round Off = Net Sales reconciles visibly.",
        get: (r) => r.roundOff,
      },
      { key: "net", header: "Net Sales", align: "right", money: true, get: (r) => r.netSales },
      ...(showReturnColumns
        ? [
            {
              key: "returnAmount",
              header: "Return Amount",
              align: "right" as const,
              money: true,
              accent: "red" as const,
              title:
                "₹ value of returns in this period — informational only; not deducted from Net Sales or profit",
              get: (r: ProfitAggregateRow) => r.returnAmount,
            },
          ]
        : []),
      {
        key: "cogs",
        header: "COGS",
        align: "right",
        money: true,
        accent: "amber",
        get: (r) => r.totalCOGS,
      },
      {
        key: "profit",
        header: "Gross Profit",
        align: "right",
        money: true,
        accent: "green",
        get: (r) => r.grossProfit,
      },
      {
        key: "margin",
        header: "Margin %",
        align: "right",
        accent: "margin",
        get: (r) => r.marginPercent,
      },
    ];

    if (activeTab === "bill-wise") {
      return [
        { key: "label", header: "Bill No", get: (r) => r.label },
        { key: "secondary", header: "Date", get: (r) => r.secondary || "-" },
        { key: "tertiary", header: "Customer", get: (r) => r.tertiary || "-" },
        ...moneyCols,
      ];
    }
    if (activeTab === "date-wise") {
      return [
        { key: "label", header: "Date", get: (r) => r.label },
        { key: "bills", header: "Bills", align: "right", get: (r) => r.billCount ?? 0 },
        ...moneyCols,
      ];
    }
    if (activeTab === "product-wise") {
      return [
        { key: "label", header: "Product", get: (r) => r.label },
        { key: "brand", header: "Brand", get: (r) => r.secondary || "-" },
        ...moneyCols,
      ];
    }
    if (activeTab === "customer-wise") {
      return [{ key: "label", header: "Customer", get: (r) => r.label }, ...moneyCols];
    }
    if (activeTab === "salesman-wise") {
      return [{ key: "label", header: "Salesman", get: (r) => r.label }, ...moneyCols];
    }
    if (activeTab === "field-wise") {
      return [{ key: "label", header: fieldDimensionLabel, get: (r) => r.label }, ...moneyCols];
    }
    return [{ key: "label", header: "Supplier", get: (r) => r.label }, ...moneyCols];
  }, [activeTab, fieldDimensionLabel, showReturnColumns]);

  const searchPlaceholder =
    activeTab === "supplier-wise"
      ? "SEARCH SUPPLIER..."
      : activeTab === "product-wise"
        ? "SEARCH PRODUCT, BRAND, CATEGORY..."
        : activeTab === "bill-wise"
          ? "SEARCH BILL NO, CUSTOMER..."
          : activeTab === "date-wise"
            ? "SEARCH DATE (YYYY-MM-DD)..."
            : activeTab === "customer-wise"
              ? "SEARCH CUSTOMER..."
              : activeTab === "salesman-wise"
                ? "SEARCH SALESMAN..."
                : `SEARCH ${fieldDimensionLabel.toUpperCase()}...`;

  const countLabel =
    activeTab === "supplier-wise"
      ? "suppliers"
      : activeTab === "product-wise"
        ? "products"
        : activeTab === "bill-wise"
          ? "bills"
          : activeTab === "date-wise"
            ? "days"
            : activeTab === "customer-wise"
              ? "customers"
              : activeTab === "salesman-wise"
                ? "salesmen"
                : "groups";

  const kpiItems = useMemo(
    () => [
      {
        label: "Gross Sales",
        value: formatCurrency(activeTotals.grossSales),
        gradient: "bg-gradient-to-br from-blue-500 to-blue-600",
      },
      {
        label: srAdjusted ? "Net Sales (after S/R)" : "Net Sales",
        value: formatCurrency(activeTotals.netSales),
        gradient: "bg-gradient-to-br from-violet-500 to-violet-600",
      },
      {
        label: srAdjusted ? "Gross Profit (after S/R)" : "Gross Profit",
        value: formatCurrency(activeTotals.grossProfit),
        gradient: "bg-gradient-to-br from-emerald-500 to-emerald-600",
      },
      {
        label: "Margin",
        value: `${activeTotals.marginPercent.toFixed(1)}%`,
        gradient: "bg-gradient-to-br from-amber-500 to-amber-600",
      },
      {
        label: "Sale Returns (net)",
        value: formatCurrency(activeTotals.returnAmount),
        gradient: "bg-gradient-to-br from-slate-500 to-slate-600",
        hint: srAdjusted
          ? "Deducted from sales, cost added back to stock"
          : "Informational — not deducted from profit above",
      },
    ],
    [activeTotals, srAdjusted],
  );

  const tabs: { value: NetProfitTab; label: string; icon: typeof Users }[] = [
    { value: "supplier-wise", label: "Supplier-wise", icon: Users },
    { value: "product-wise", label: "Product-wise", icon: Package },
    { value: "bill-wise", label: "Bill-wise", icon: FileText },
    { value: "date-wise", label: "Date-wise", icon: Calendar },
    { value: "customer-wise", label: "Customer-wise", icon: UserRound },
    { value: "salesman-wise", label: "Salesman-wise", icon: UserCheck },
    { value: "field-wise", label: "Field-wise", icon: Layers },
  ];

  return (
    <div className="net-profit-workspace net-profit-report flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-50 px-2 py-2 sm:px-3 print:min-h-screen print:h-auto print:overflow-visible print:bg-white print:p-4">
      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-2">
        <div className="print:hidden shrink-0 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-9 shrink-0 px-3 text-base"
              onClick={() => orgNavigate("/reports")}
            >
              <ArrowLeft className="mr-1 h-4 w-4" />
              Reports
            </Button>
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 text-xl font-bold leading-none tracking-tight text-blue-700">
                <TrendingUp className="h-5 w-5 shrink-0" />
                Net Profit Analysis
                <span className="truncate text-sm font-medium tracking-normal text-slate-500">
                  · {currentOrganization?.name || "Organization"}
                </span>
              </h1>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 border-slate-300 text-base"
              onClick={() => window.print()}
            >
              <Printer className="h-4 w-4" />
              Print
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 border-slate-300 text-base"
              onClick={handleExportExcel}
            >
              <Download className="h-4 w-4" />
              Excel
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 border-slate-300 text-base"
              onClick={() => void handleExportPdf()}
            >
              <FileText className="h-4 w-4" />
              PDF
            </Button>
          </div>
        </div>

        {dataset && (
          <div className="grid shrink-0 grid-cols-2 gap-2 print:hidden sm:grid-cols-3 lg:grid-cols-5">
            {kpiItems.map((item) => (
              <div
                key={item.label}
                className={cn(
                  "flex min-w-0 flex-col justify-center rounded-lg px-3 py-2 shadow-sm",
                  item.gradient,
                  "hint" in item && item.hint ? "ring-2 ring-white/40 ring-offset-1 ring-offset-slate-50" : null,
                )}
                title={"hint" in item ? item.hint : undefined}
              >
                <p className="truncate text-[11px] font-semibold uppercase tracking-wide leading-none text-white/85 sm:text-xs">
                  {item.label}
                </p>
                <p className="mt-1 truncate text-lg font-black tabular-nums leading-tight text-white sm:text-xl lg:text-[1.35rem]">
                  {item.value}
                </p>
                {"hint" in item && item.hint ? (
                  <p className="mt-0.5 truncate text-[10px] font-medium leading-tight text-white/80">
                    {item.hint}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}

        <Card className="shrink-0 rounded-lg border border-slate-200 shadow-sm print:hidden">
          <CardContent className="p-1.5">
            <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto">
              <FYPresets onSelect={handleFYPresetSelect} currentSelection={fyPreset} />
              <Button
                variant={isCustomRange ? "default" : "outline"}
                size="sm"
                className="h-9 shrink-0 px-3 text-base font-semibold"
                onClick={() => setFyPreset(CUSTOM_RANGE_KEY)}
              >
                <Calendar className="mr-1 h-4 w-4" />
                Custom Range
              </Button>
              {isCustomRange && (
                <>
                  <Label className="shrink-0 text-sm font-semibold uppercase text-slate-600">From</Label>
                  <Input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="h-9 w-[10.5rem] shrink-0 border-slate-300 bg-slate-50 px-2 text-base"
                  />
                  <Label className="shrink-0 text-sm font-semibold uppercase text-slate-600">To</Label>
                  <Input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="h-9 w-[10.5rem] shrink-0 border-slate-300 bg-slate-50 px-2 text-base"
                  />
                </>
              )}
              <Button
                onClick={() => void refetch()}
                disabled={isFetching}
                size="sm"
                variant="outline"
                className="h-9 shrink-0 px-3 text-base font-semibold"
                title="Refresh"
              >
                {isFetching ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-1 h-4 w-4" />
                )}
                Refresh
              </Button>
              <div
                className="flex h-9 shrink-0 items-center rounded-md border border-slate-300 bg-slate-50 p-0.5"
                role="group"
                aria-label="Profit view"
              >
                <Button
                  type="button"
                  size="sm"
                  variant={srAdjusted ? "ghost" : "default"}
                  className="h-7 whitespace-nowrap px-2.5 text-sm font-semibold sm:text-base"
                  onClick={() => setSrAdjusted(false)}
                  title="Profit on sales only. Returns are shown but not deducted."
                >
                  Sale Profit
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={srAdjusted ? "default" : "ghost"}
                  className="h-7 whitespace-nowrap px-2.5 text-sm font-semibold sm:text-base"
                  onClick={() => setSrAdjusted(true)}
                  title="Sale returns in this period are deducted from sales, and their cost is added back."
                >
                  S/R Adjusted
                </Button>
              </div>
              {!isCustomRange && (
                <span className="ml-auto shrink-0 whitespace-nowrap pl-2 text-sm font-medium text-slate-600">
                  {format(new Date(fromDate), "dd MMM yyyy")} – {format(new Date(toDate), "dd MMM yyyy")}
                </span>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="hidden border-b p-4 print:block">
          <div className="text-center">
            <div className="mb-2 flex items-center justify-center gap-2">
              <Building2 className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-bold">{currentOrganization?.name || "Organization"}</h1>
            <h2 className="mt-1 text-lg font-semibold">
              Net Profit Analysis - {tabs.find((t) => t.value === activeTab)?.label}
              {activeTab === "field-wise" ? ` (${fieldDimensionLabel})` : ""}
              {srAdjusted ? " · S/R Adjusted" : ""}
            </h2>
            <p className="text-sm text-gray-600">
              Period: {format(new Date(fromDate), "dd MMM yyyy")} -{" "}
              {format(new Date(toDate), "dd MMM yyyy")}
            </p>
            <p className="mt-1 flex items-center justify-center gap-1 text-xs text-gray-500">
              <Clock className="h-3 w-3" />
              Generated: {format(new Date(), "dd MMM yyyy, hh:mm a")}
            </p>
          </div>
        </div>

        <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border-2 border-teal-600/70 p-0 shadow-md ring-2 ring-teal-500/20">
          <div className="flex h-full min-h-0 flex-col">
            <div className="flex shrink-0 items-center gap-2 border-b border-teal-700/30 bg-gradient-to-r from-teal-700 to-teal-600 px-3 py-1 print:hidden">
              <TrendingUp className="h-4 w-4 shrink-0 text-white" />
              <h2 className="text-sm font-bold uppercase tracking-wide text-white sm:text-base">
                Net Profit Calculations
              </h2>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white px-2 py-1.5 print:hidden">
              <Tabs
                value={activeTab}
                onValueChange={(v) => {
                  setActiveTab(v as NetProfitTab);
                  setSearch("");
                }}
              >
                <TabsList className="flex h-auto max-w-full flex-wrap justify-start gap-1.5 bg-transparent p-0">
                  {tabs.map((tab) => {
                    const Icon = tab.icon;
                    return (
                      <TabsTrigger
                        key={tab.value}
                        value={tab.value}
                        className={cn(
                          "inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-input bg-background px-2.5 text-base font-semibold text-foreground shadow-sm",
                          "transition-[background-color,border-color,color,box-shadow] duration-150",
                          "hover:!bg-primary hover:!border-primary hover:!text-primary-foreground hover:shadow-md hover:[&_svg]:!text-primary-foreground",
                          "data-[state=active]:!bg-primary data-[state=active]:!border-primary data-[state=active]:!text-primary-foreground data-[state=active]:shadow-md data-[state=active]:[&_svg]:!text-primary-foreground",
                        )}
                      >
                        <Icon className="h-4 w-4" />
                        {tab.label}
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
              </Tabs>
              {activeTab === "field-wise" && (
                <div className="flex items-center gap-2">
                  <Label className="text-sm font-semibold text-slate-600">Group by</Label>
                  <Select
                    value={fieldDimension}
                    onValueChange={(v) => setFieldDimension(v as NetProfitFieldDimension)}
                  >
                    <SelectTrigger className="h-9 w-44 text-base">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FIELD_DIMENSION_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value} className="text-base">
                          {opt.labelKey ? fieldLabels[opt.labelKey] : opt.fallbackLabel}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="relative min-w-[180px] max-w-sm flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder={searchPlaceholder}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-9 border-slate-300 bg-slate-50 pl-10 text-base uppercase placeholder:normal-case"
                />
              </div>
              <span className="ml-auto shrink-0 text-base font-medium tabular-nums text-muted-foreground">
                {filteredRows.length.toLocaleString("en-IN")} {countLabel}
              </span>
            </div>

            <div className="flex min-h-0 flex-1 flex-col">
              <ProfitBreakdownTable
                rows={filteredRows}
                columns={columnsForTab}
                totals={activeTotals}
                emptyLabel="No data available for the selected period"
                loading={isLoading && !dataset}
              />
            </div>
          </div>
        </Card>
      </div>

      {/* A4 report print: isolate content, fit page width, readable type, no Margin % */}
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 8mm 8mm;
          }
          body * {
            visibility: hidden;
          }
          .net-profit-report,
          .net-profit-report * {
            visibility: visible;
          }
          .net-profit-report {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 210mm !important;
            max-width: 210mm !important;
            margin: 0 !important;
            padding: 0 2mm !important;
            height: auto !important;
            max-height: none !important;
            overflow: visible !important;
            background: white !important;
            color: black !important;
            page: a4;
          }
          .net-profit-report .print\\:hidden {
            display: none !important;
            visibility: hidden !important;
          }
          .net-profit-report .print\\:block {
            display: block !important;
            visibility: visible !important;
          }
          .net-profit-report h1 {
            font-size: 14pt !important;
            line-height: 1.2 !important;
          }
          .net-profit-report h2 {
            font-size: 11pt !important;
            line-height: 1.25 !important;
          }
          .net-profit-report p {
            font-size: 9pt !important;
          }
          .net-profit-table-scroll,
          .net-profit-report .overflow-hidden,
          .net-profit-report .overflow-y-auto,
          .net-profit-report .overflow-x-auto,
          .net-profit-report .min-h-0,
          .net-profit-report .h-full {
            overflow: visible !important;
            height: auto !important;
            max-height: none !important;
            min-height: 0 !important;
          }
          .net-profit-report table {
            width: 100% !important;
            table-layout: fixed !important;
            font-size: 10pt !important;
          }
          .net-profit-report table thead th {
            font-size: 8pt !important;
            padding: 2.5mm 1.2mm !important;
          }
          .net-profit-report table tbody td,
          .net-profit-report table tfoot td {
            font-size: 10pt !important;
            line-height: 1.25 !important;
            padding: 1.6mm 1.2mm !important;
          }
          .net-profit-report table .net-profit-print-num {
            white-space: nowrap !important;
          }
          .net-profit-report table tbody td:first-child,
          .net-profit-report table tfoot td:first-child {
            word-break: break-word !important;
            overflow-wrap: anywhere !important;
          }
          .net-profit-report .sticky {
            position: static !important;
          }
        }
      `}</style>
    </div>
  );
}
