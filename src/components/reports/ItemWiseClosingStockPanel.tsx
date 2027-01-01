import { useState, useCallback, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { useProductFieldSettings, type ProductFieldKey } from "@/hooks/useSettings";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ReportSkeleton } from "@/components/ui/skeletons";
import { format } from "date-fns";
import {
  Search,
  Printer,
  FileSpreadsheet,
  Package,
  RefreshCw,
  Loader2,
  X,
  FileText,
  ChevronLeft,
  ChevronRight,
  Filter,
} from "lucide-react";
import type * as XLSXType from "xlsx";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

import type jsPDFType from "jspdf";
/** Lazily loaded on export — keeps jsPDF/html2canvas off this page's initial chunk. */
let jsPdfPromise: Promise<typeof jsPDFType> | null = null;
const loadJsPdf = (): Promise<typeof jsPDFType> =>
  (jsPdfPromise ??= import("jspdf").then((m) => m.default));

import { cn } from "@/lib/utils";
import {
  fetchAllItemWiseStockRows,
  fetchItemWiseStockFilterOptions,
  fetchItemWiseStockPage,
  fetchItemWiseStockTotals,
  ITEM_WISE_STOCK_PAGE_SIZE,
  sameOrgPlaceholder,
  type ItemWiseStockClosingFilter,
  type ItemWiseStockFilters,
  type ItemWiseStockGroupBy,
  type ItemWiseStockRow,
} from "@/utils/itemWiseStockQueries";

const STABLE_TAB_OPTIONS = {
  staleTime: 5 * 60 * 1000,
  gcTime: 30 * 60 * 1000,
  refetchOnWindowFocus: false as const,
  // Stock can change while this cached tab is hidden (sales, purchases, or
  // product merges). Always reconcile this report when the panel reopens.
  refetchOnMount: "always" as const,
  refetchOnReconnect: false as const,
};

const ALL_VALUE = "__all__";

export type ItemWiseClosingStockPanelProps = {
  embedded?: boolean;
  filters?: ItemWiseStockFilters;
  onFiltersChange?: (filters: ItemWiseStockFilters) => void;
  currentPage?: number;
  onCurrentPageChange?: (page: number) => void;
};

const DEFAULT_FILTERS: ItemWiseStockFilters = {
  groupBy: "product_name",
  searchQuery: "",
  brandFilter: ALL_VALUE,
  categoryFilter: ALL_VALUE,
  departmentFilter: ALL_VALUE,
  supplierFilter: ALL_VALUE,
  barcodeFilter: "",
  closingStockFilter: "all",
};

export function ItemWiseClosingStockPanel({
  embedded = false,
  filters: controlledFilters,
  onFiltersChange,
  currentPage: controlledPage,
  onCurrentPageChange,
}: ItemWiseClosingStockPanelProps) {
  const { currentOrganization } = useOrganization();
  const { hideDc, onlyDc } = useDcVisibility();
  const productFieldSettings = useProductFieldSettings();
  const fieldLabels = {
    brand: productFieldSettings.brand?.label || "Brand",
    category: productFieldSettings.category?.label || "Category",
    style: productFieldSettings.style?.label || "Style",
    color: productFieldSettings.color?.label || "Color",
  };
  const isProductFieldOn = (key: ProductFieldKey) => productFieldSettings[key]?.enabled !== false;
  const showBrand = isProductFieldOn("brand");
  const showCategory = isProductFieldOn("category");
  const showStyle = isProductFieldOn("style");

  const GROUP_BY_LABELS: Record<ItemWiseStockGroupBy, string> = {
    product_name: "Product Name",
    supplier: "Supplier",
    brand: fieldLabels.brand,
    category: fieldLabels.category,
    department: fieldLabels.style,
    barcode: "Barcode",
  };

  const CLOSING_STOCK_LABELS: Record<ItemWiseStockClosingFilter, string> = {
    all: "All Closing Stock",
    in_stock: "With Closing Stock (>0)",
    zero_stock: "Zero Closing Stock",
  };

  const [internalFilters, setInternalFilters] = useState<ItemWiseStockFilters>(DEFAULT_FILTERS);
  const [internalPage, setInternalPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const listFilters = controlledFilters ?? internalFilters;
  const setListFilters = useCallback(
    (updater: ItemWiseStockFilters | ((prev: ItemWiseStockFilters) => ItemWiseStockFilters)) => {
      const next = typeof updater === "function" ? updater(listFilters) : updater;
      if (onFiltersChange) onFiltersChange(next);
      else setInternalFilters(next);
    },
    [listFilters, onFiltersChange],
  );

  // DC (No GST) hidden: same filters plus the DC flag for the stock RPCs (DC User: key only).
  const rpcFilters = useMemo(
    () => (hideDc || onlyDc ? { ...listFilters, ...(hideDc ? { hideDc: true } : {}), ...(onlyDc ? { onlyDc: true } : {}) } : listFilters),
    [listFilters, hideDc, onlyDc],
  );

  const currentPage = controlledPage ?? internalPage;
  const setCurrentPage = onCurrentPageChange ?? setInternalPage;

  const { data: filterOptions } = useQuery({
    queryKey: ["item-stock-filters", currentOrganization?.id],
    queryFn: () => fetchItemWiseStockFilterOptions(currentOrganization!.id),
    enabled: !!currentOrganization?.id,
    ...STABLE_TAB_OPTIONS,
  });

  const {
    data: listPageData,
    isLoading: listLoading,
    isFetching: listFetching,
    isPlaceholderData: listIsPlaceholder,
    error: listError,
    refetch: refetchList,
  } = useQuery({
    queryKey: ["item-wise-stock", currentOrganization?.id, rpcFilters, currentPage],
    queryFn: () =>
      fetchItemWiseStockPage(currentOrganization!.id, rpcFilters, currentPage, ITEM_WISE_STOCK_PAGE_SIZE),
    enabled: !!currentOrganization?.id,
    ...STABLE_TAB_OPTIONS,
    // Page / filter change: keep this shop's last rows on screen (dimmed) until the new ones come.
    placeholderData: sameOrgPlaceholder(currentOrganization?.id),
  });

  const {
    data: grandTotalsData,
    isLoading: totalsLoading,
    isFetching: totalsFetching,
    refetch: refetchTotals,
  } = useQuery({
    queryKey: ["item-wise-stock-totals", currentOrganization?.id, rpcFilters],
    queryFn: () => fetchItemWiseStockTotals(currentOrganization!.id, rpcFilters),
    enabled: !!currentOrganization?.id,
    ...STABLE_TAB_OPTIONS,
    placeholderData: sameOrgPlaceholder(currentOrganization?.id),
  });

  const paginatedData: ItemWiseStockRow[] = listPageData?.rows ?? [];
  const totalCount = listPageData?.totalCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / ITEM_WISE_STOCK_PAGE_SIZE));

  const grandTotals = grandTotalsData ?? {
    total_qty: 0,
    purchase_value: 0,
    sale_value: 0,
    group_count: 0,
  };

  const isInitialLoading = listLoading || totalsLoading;
  const isRefreshing = (listFetching || totalsFetching) && !isInitialLoading;
  // Grey rows only when there is nothing to show yet. A refresh (the report reopens, Refresh,
  // stock changed elsewhere) keeps the rows on screen; "Refreshing…" shows it is updating.
  const showTableLoading = !listPageData && listLoading;

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages, setCurrentPage]);

  // Reset group-by / filters when Settings → Product disables a field
  useEffect(() => {
    setListFilters((prev) => {
      let changed = false;
      const next = { ...prev };
      if (!showBrand && (next.groupBy === "brand" || next.brandFilter !== ALL_VALUE)) {
        if (next.groupBy === "brand") next.groupBy = "product_name";
        next.brandFilter = ALL_VALUE;
        changed = true;
      }
      if (!showCategory && (next.groupBy === "category" || next.categoryFilter !== ALL_VALUE)) {
        if (next.groupBy === "category") next.groupBy = "product_name";
        next.categoryFilter = ALL_VALUE;
        changed = true;
      }
      if (!showStyle && (next.groupBy === "department" || next.departmentFilter !== ALL_VALUE)) {
        if (next.groupBy === "department") next.groupBy = "product_name";
        next.departmentFilter = ALL_VALUE;
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [showBrand, showCategory, showStyle, setListFilters]);

  const hasActiveFilters =
    (showBrand && listFilters.brandFilter !== ALL_VALUE) ||
    (showCategory && listFilters.categoryFilter !== ALL_VALUE) ||
    (showStyle && listFilters.departmentFilter !== ALL_VALUE) ||
    listFilters.supplierFilter !== ALL_VALUE ||
    listFilters.closingStockFilter !== "all" ||
    !!listFilters.searchQuery.trim() ||
    !!listFilters.barcodeFilter.trim();

  const clearFilters = useCallback(() => {
    setListFilters({
      ...listFilters,
      brandFilter: ALL_VALUE,
      categoryFilter: ALL_VALUE,
      departmentFilter: ALL_VALUE,
      supplierFilter: ALL_VALUE,
      barcodeFilter: "",
      closingStockFilter: "all",
      searchQuery: "",
    });
    setCurrentPage(1);
  }, [listFilters, setListFilters, setCurrentPage]);

  const loadAllRowsForExport = useCallback(async () => {
    if (!currentOrganization?.id) return [];
    return fetchAllItemWiseStockRows(currentOrganization.id, rpcFilters);
  }, [currentOrganization?.id, rpcFilters]);

  const groupBy = listFilters.groupBy;
  const groupLabel = GROUP_BY_LABELS[groupBy];

  const exportToExcel = async () => {
    if (!currentOrganization?.id) return;
    setIsExporting(true);
    try {
      const rows = await loadAllRowsForExport();
      const exportData = rows.map((item, idx) => ({
        "Sr.No": idx + 1,
        [groupLabel]: item.key,
        "Closing Stock": item.total_qty,
        "Purchase Value": item.purchase_value.toFixed(2),
        "Sales Value": item.sale_value.toFixed(2),
      }));
      exportData.push({
        "Sr.No": "" as any,
        [groupLabel]: "Grand Totals:",
        "Closing Stock": grandTotals.total_qty,
        "Purchase Value": grandTotals.purchase_value.toFixed(2),
        "Sales Value": grandTotals.sale_value.toFixed(2),
      });
      const XLSX = await loadXlsx();
      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, `${groupLabel} Wise Stock`);
      XLSX.writeFile(wb, `${groupLabel.toLowerCase().replace(/\s/g, "-")}-wise-stock-${format(new Date(), "yyyy-MM-dd")}.xlsx`);
    } finally {
      setIsExporting(false);
    }
  };

  const exportToPDF = async () => {
    if (!currentOrganization?.id) return;
    setIsExporting(true);
    try {
      const rows = await loadAllRowsForExport();
      const [JsPdf, { buildStockSummaryPdf }] = await Promise.all([loadJsPdf(), import("@/lib/stockSummaryPdf")]);
      const q = (v: number) => Number(v || 0).toLocaleString("en-IN");
      const amt = (v: number) => Math.round(Number(v) || 0).toLocaleString("en-IN");
      const filterChips = [
        listFilters.brandFilter && listFilters.brandFilter !== ALL_VALUE ? `Brand: ${listFilters.brandFilter}` : "",
        listFilters.categoryFilter && listFilters.categoryFilter !== ALL_VALUE ? `Category: ${listFilters.categoryFilter}` : "",
        listFilters.departmentFilter && listFilters.departmentFilter !== ALL_VALUE ? `Department: ${listFilters.departmentFilter}` : "",
        listFilters.supplierFilter && listFilters.supplierFilter !== ALL_VALUE ? `Supplier: ${listFilters.supplierFilter}` : "",
        listFilters.barcodeFilter?.trim() ? `Barcode: ${listFilters.barcodeFilter.trim()}` : "",
        listFilters.searchQuery?.trim() ? `Search: ${listFilters.searchQuery.trim()}` : "",
        listFilters.closingStockFilter === "in_stock" ? "In stock only" : listFilters.closingStockFilter === "zero_stock" ? "Zero stock only" : "",
      ].filter(Boolean);
      const doc = buildStockSummaryPdf(JsPdf, {
        title: `${groupLabel} Wise Closing Stock`,
        orgName: currentOrganization?.name || "",
        generatedAt: format(new Date(), "dd-MM-yyyy hh:mm a"),
        subtitle: `Item-wise Stock Report · ${rows.length.toLocaleString("en-IN")} ${groupLabel.toLowerCase()} rows`,
        filters: filterChips,
        kpis: [
          { label: "Closing Stock", value: q(grandTotals.total_qty), fill: [13, 148, 136] },
          { label: "Purchase Value", value: `Rs. ${amt(grandTotals.purchase_value)}`, fill: [37, 99, 235] },
          { label: "Sale Value", value: `Rs. ${amt(grandTotals.sale_value)}`, fill: [5, 150, 105] },
        ],
        columns: [
          { header: "Sr", weight: 0.5, align: "center" },
          { header: groupLabel, weight: 5, bold: true },
          { header: "Closing Stock", weight: 1.2, align: "right", bold: true, text: [15, 118, 110] },
          { header: "Purchase Value", weight: 1.5, align: "right" },
          { header: "Sale Value", weight: 1.5, align: "right", bold: true, text: [29, 78, 216] },
        ],
        rows: rows.map((item, idx) => [idx + 1, item.key, q(item.total_qty), amt(item.purchase_value), amt(item.sale_value)]),
        totalRow: ["", "Grand Totals", q(grandTotals.total_qty), amt(grandTotals.purchase_value), amt(grandTotals.sale_value)],
        orientation: "portrait",
      });
      doc.save(`${groupLabel.toLowerCase().replace(/\s/g, "-")}-wise-stock-${format(new Date(), "yyyy-MM-dd")}.pdf`);
    } finally {
      setIsExporting(false);
    }
  };

  const pageStart = totalCount === 0 ? 0 : (currentPage - 1) * ITEM_WISE_STOCK_PAGE_SIZE + 1;
  const pageEnd = Math.min(currentPage * ITEM_WISE_STOCK_PAGE_SIZE, totalCount);

  if (!currentOrganization?.id) {
    return (
      <div className="flex h-64 items-center justify-center text-muted-foreground">
        Select an organization to view stock report.
      </div>
    );
  }

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col gap-2", !embedded && "item-wise-stock-workspace h-full w-full overflow-hidden bg-slate-50 px-2 py-2 sm:px-3 print:bg-white print:p-2")}>
      {!embedded && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-lg font-bold text-teal-700">
              <Package className="h-5 w-5 shrink-0" />
              {groupLabel} Wise Closing Stock
            </h2>
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {isRefreshing ? (
                <span className="inline-flex items-center gap-1">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Refreshing…
                </span>
              ) : (
                <>
                  {format(new Date(), "dd-MM-yyyy hh:mm a")}
                  {grandTotals.group_count > 0
                    ? ` · ${grandTotals.group_count.toLocaleString("en-IN")} groups`
                    : ""}
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <Button variant="outline" size="sm" className="h-9 text-sm" onClick={() => { void refetchList(); void refetchTotals(); }} disabled={listFetching || totalsFetching}>
              <RefreshCw className={cn("mr-1.5 h-4 w-4", (listFetching || totalsFetching) && "animate-spin")} />
              Refresh
            </Button>
            <Button variant="outline" size="sm" className="h-9 gap-1.5 text-sm" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print
            </Button>
          </div>
        </div>
      )}

      <div className="grid shrink-0 grid-cols-3 gap-2 print:hidden">
        <div className="min-w-0 rounded-lg bg-gradient-to-br from-blue-500 to-blue-600 px-3 py-2 shadow-sm">
          <p className="text-xs font-medium leading-none text-white/80">Closing Stock</p>
          <p className="mt-1 truncate text-base font-black tabular-nums leading-tight text-white sm:text-lg">
            {grandTotals.total_qty.toLocaleString("en-IN")}
          </p>
        </div>
        <div className="min-w-0 rounded-lg bg-gradient-to-br from-amber-500 to-amber-600 px-3 py-2 shadow-sm">
          <p className="text-xs font-medium leading-none text-white/80">Purchase Value</p>
          <p className="mt-1 truncate text-base font-black tabular-nums leading-tight text-white sm:text-lg">
            ₹{Math.round(grandTotals.purchase_value).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="min-w-0 rounded-lg bg-gradient-to-br from-emerald-500 to-emerald-600 px-3 py-2 shadow-sm">
          <p className="text-xs font-medium leading-none text-white/80">Sale Value</p>
          <p className="mt-1 truncate text-base font-black tabular-nums leading-tight text-white sm:text-lg">
            ₹{Math.round(grandTotals.sale_value).toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-200 p-0 shadow-sm print:border-0 print:shadow-none">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-100 bg-white px-3 py-2 print:hidden">
          <Select
            value={groupBy}
            onValueChange={(v) => {
              setListFilters({ ...listFilters, groupBy: v as ItemWiseStockGroupBy, searchQuery: "" });
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="h-10 w-[160px] border-slate-200 bg-slate-50 text-sm font-medium">
              <SelectValue placeholder="Group By" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="product_name">Product Name</SelectItem>
              <SelectItem value="barcode">Barcode</SelectItem>
              <SelectItem value="supplier">Supplier</SelectItem>
              {showBrand && <SelectItem value="brand">{fieldLabels.brand}</SelectItem>}
              {showCategory && <SelectItem value="category">{fieldLabels.category}</SelectItem>}
              {showStyle && <SelectItem value="department">{fieldLabels.style}</SelectItem>}
            </SelectContent>
          </Select>

          <div className="relative min-w-[180px] max-w-md flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder={groupBy === "barcode" ? "Search barcode…" : `Search ${groupLabel}…`}
              value={listFilters.searchQuery}
              onChange={(e) => {
                setListFilters({ ...listFilters, searchQuery: e.target.value });
                setCurrentPage(1);
              }}
              className="h-10 border-slate-200 bg-slate-50 pl-10 text-base focus:bg-white"
            />
          </div>

          <Button
            variant={showFilters ? "secondary" : "outline"}
            onClick={() => setShowFilters(!showFilters)}
            className="h-10 gap-1.5 border-slate-200 text-sm"
          >
            <Filter className="h-4 w-4" />
            Filters
            {hasActiveFilters && <span className="ml-1 h-2 w-2 rounded-full bg-primary" />}
          </Button>

          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters} className="h-10 gap-1 text-sm">
              <X className="h-4 w-4" />
              Clear
            </Button>
          )}

          <div className="ml-auto flex shrink-0 gap-1.5">
            <Button variant="outline" size="sm" onClick={() => void exportToExcel()} disabled={isExporting || grandTotals.group_count === 0} className="h-9 gap-1.5 border-slate-200 text-sm">
              <FileSpreadsheet className="h-4 w-4" />
              Excel
            </Button>
            <Button variant="outline" size="sm" onClick={() => void exportToPDF()} disabled={isExporting || grandTotals.group_count === 0} className="h-9 gap-1.5 border-slate-200 text-sm">
              <FileText className="h-4 w-4" />
              PDF
            </Button>
          </div>
        </div>

        {showFilters && (
          <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-slate-100 bg-slate-50/80 px-3 py-2 md:grid-cols-3 lg:grid-cols-4 print:hidden">
            <div className="space-y-1">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Closing Stock</label>
              <Select
                value={listFilters.closingStockFilter}
                onValueChange={(v) => {
                  setListFilters({ ...listFilters, closingStockFilter: v as ItemWiseStockClosingFilter });
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger className="h-10 border-slate-200 bg-white text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CLOSING_STOCK_LABELS) as ItemWiseStockClosingFilter[]).map((key) => (
                    <SelectItem key={key} value={key}>
                      {CLOSING_STOCK_LABELS[key]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Barcode</label>
              <Input
                placeholder="Filter by barcode…"
                value={listFilters.barcodeFilter}
                onChange={(e) => {
                  setListFilters({ ...listFilters, barcodeFilter: e.target.value });
                  setCurrentPage(1);
                }}
                className="h-10 border-slate-200 bg-white font-mono text-sm no-uppercase"
              />
            </div>
            {showBrand && (
            <div className="space-y-1">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">{fieldLabels.brand}</label>
              <Select value={listFilters.brandFilter} onValueChange={(v) => { setListFilters({ ...listFilters, brandFilter: v }); setCurrentPage(1); }}>
                <SelectTrigger className="h-10 border-slate-200 bg-white text-sm"><SelectValue placeholder={`All ${fieldLabels.brand}`} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>All {fieldLabels.brand}</SelectItem>
                  {(filterOptions?.brands || []).map((brand) => (
                    <SelectItem key={brand} value={brand}>{brand}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            )}
            {showCategory && (
            <div className="space-y-1">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">{fieldLabels.category}</label>
              <Select value={listFilters.categoryFilter} onValueChange={(v) => { setListFilters({ ...listFilters, categoryFilter: v }); setCurrentPage(1); }}>
                <SelectTrigger className="h-10 border-slate-200 bg-white text-sm"><SelectValue placeholder={`All ${fieldLabels.category}`} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>All {fieldLabels.category}</SelectItem>
                  {(filterOptions?.categories || []).map((cat) => (
                    <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            )}
            {showStyle && (
            <div className="space-y-1">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">{fieldLabels.style}</label>
              <Select value={listFilters.departmentFilter} onValueChange={(v) => { setListFilters({ ...listFilters, departmentFilter: v }); setCurrentPage(1); }}>
                <SelectTrigger className="h-10 border-slate-200 bg-white text-sm"><SelectValue placeholder={`All ${fieldLabels.style}`} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>All {fieldLabels.style}</SelectItem>
                  {(filterOptions?.departments || []).map((dept) => (
                    <SelectItem key={dept} value={dept}>{dept}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            )}
            <div className="space-y-1">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Supplier</label>
              <Select value={listFilters.supplierFilter} onValueChange={(v) => { setListFilters({ ...listFilters, supplierFilter: v }); setCurrentPage(1); }}>
                <SelectTrigger className="h-10 border-slate-200 bg-white text-sm"><SelectValue placeholder="All Suppliers" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>All Suppliers</SelectItem>
                  {(filterOptions?.suppliers || []).map((sup) => (
                    <SelectItem key={sup} value={sup}>{sup}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        {listError ? (
          <div className="m-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            Failed to load stock data: {(listError as Error).message}
          </div>
        ) : showTableLoading ? (
          <div className="p-2"><ReportSkeleton /></div>
        ) : (
          <>
            <div
              className={cn(
                "tab-scroll-stable min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-white transition-opacity",
                listIsPlaceholder && "opacity-60",
              )}
              aria-busy={listFetching}
              data-testid="item-wise-stock-table"
            >
              <Table className="[&_td]:px-4 [&_th]:px-4">
                <TableHeader className="sticky top-0 z-10">
                  <TableRow className="border-none bg-slate-800 hover:bg-slate-800">
                    <TableHead className="h-10 w-[72px] text-xs font-bold uppercase tracking-wide text-white">Sr.No</TableHead>
                    <TableHead className="h-10 text-xs font-bold uppercase tracking-wide text-white">{groupLabel}</TableHead>
                    <TableHead className="h-10 w-[120px] text-right text-xs font-bold uppercase tracking-wide text-white">Closing Stock</TableHead>
                    <TableHead className="h-10 w-[150px] text-right text-xs font-bold uppercase tracking-wide text-white">Purchase Value</TableHead>
                    <TableHead className="h-10 w-[150px] text-right text-xs font-bold uppercase tracking-wide text-white">Sales Value</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedData.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-24 text-center text-base text-muted-foreground">
                        {hasActiveFilters ? "No stock data matches your filters." : "No stock data found."}
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginatedData.map((item, idx) => (
                      <TableRow key={`${item.key}-${idx}`} className="h-11 hover:bg-teal-50/80">
                        <TableCell className="py-2.5 text-sm font-medium tabular-nums text-muted-foreground">
                          {(currentPage - 1) * ITEM_WISE_STOCK_PAGE_SIZE + idx + 1}
                        </TableCell>
                        <TableCell className={cn("py-2.5 text-base font-medium", groupBy === "barcode" && "font-mono text-sm")}>
                          {item.key}
                        </TableCell>
                        <TableCell className="py-2.5 text-right text-base font-semibold tabular-nums">
                          {item.total_qty.toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="py-2.5 text-right text-base tabular-nums">{item.purchase_value.toFixed(2)}</TableCell>
                        <TableCell className="py-2.5 text-right text-base tabular-nums">{item.sale_value.toFixed(2)}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
                {grandTotals.group_count > 0 && (
                  <TableFooter className="sticky bottom-0 z-10 border-t-2 border-slate-300 bg-slate-100 [&>tr]:border-0">
                    <TableRow className="hover:bg-slate-100">
                      <TableCell />
                      <TableCell className="py-3 text-base font-bold text-teal-700">Grand Totals</TableCell>
                      <TableCell className="py-3 text-right text-base font-bold tabular-nums">{grandTotals.total_qty.toLocaleString("en-IN")}</TableCell>
                      <TableCell className="py-3 text-right text-base font-bold tabular-nums">{grandTotals.purchase_value.toFixed(2)}</TableCell>
                      <TableCell className="py-3 text-right text-base font-bold tabular-nums">{grandTotals.sale_value.toFixed(2)}</TableCell>
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
            </div>

            {totalPages > 1 && (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-white px-3 py-2 print:hidden">
                <p className="text-sm tabular-nums text-slate-600">
                  Showing {pageStart.toLocaleString("en-IN")}–{pageEnd.toLocaleString("en-IN")} of {totalCount.toLocaleString("en-IN")}
                </p>
                <div className="flex items-center gap-1.5">
                  <Button variant="outline" size="sm" className="h-9 border-slate-200 px-3 text-sm" onClick={() => setCurrentPage(Math.max(1, currentPage - 1))} disabled={currentPage === 1}>
                    <ChevronLeft className="mr-1 h-4 w-4" />
                    Previous
                  </Button>
                  <span className="px-1 text-sm font-medium tabular-nums text-slate-700">Page {currentPage} / {totalPages}</span>
                  <Button variant="outline" size="sm" className="h-9 border-slate-200 px-3 text-sm" onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))} disabled={currentPage >= totalPages}>
                    Next
                    <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
