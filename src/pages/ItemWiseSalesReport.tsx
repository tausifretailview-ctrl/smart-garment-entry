import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import React, { useState, useMemo, useEffect, type ReactNode } from "react";

import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { saleLineInDcView } from "@/utils/dcView";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useProductFieldSettings } from "@/hooks/useSettings";
import { fetchAllSaleItems } from "@/utils/fetchAllRows";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { format, startOfDay, endOfDay, startOfMonth, endOfMonth, startOfQuarter, endOfQuarter, startOfYear, endOfYear, subMonths } from "date-fns";
import { CalendarIcon, Search, ArrowLeft, Printer, FileSpreadsheet, FileText, Filter, X, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { QuietRefreshBar } from "@/components/QuietRefreshBar";
import type * as XLSXType from "xlsx";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));
import type jsPDFType from "jspdf";
import type { PdfCell, PdfColumn } from "@/lib/stockSummaryPdf";
/** Lazily loaded on PDF export — keeps jsPDF off this page's initial chunk. */
let jsPdfModulePromise: Promise<typeof jsPDFType> | null = null;
const loadJsPdf = (): Promise<typeof jsPDFType> => (jsPdfModulePromise ??= import("jspdf").then((m) => m.default));

import { multiTokenMatch } from "@/utils/multiTokenSearch";
import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import { parsePersistedDate, restoreDashboardFilters, WINDOW_FILTER_IDS } from "@/lib/dashboardFilterPersistence";
import { ResetPersistedFiltersButton } from "@/components/ResetPersistedFiltersButton";
import {
  isReportDateRangeTooWide,
  reportDateRangeTooWideMessage,
  splitReportDateRangeIntoChunks,
} from "@/utils/reportDateRangeGuard";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import type { SearchableSelectOption } from "@/components/ui/searchable-select";
import { parseItemWiseUserFilter } from "@/utils/itemWiseSalesUserFilter";
import { buildSupplierWiseSales, fetchSaleItemSuppliers } from "@/utils/saleItemSupplier";
import { getShopUsers } from "@/lib/data/shopUsers";

type PeriodType = "daily" | "monthly" | "quarterly" | "yearly" | "all" | "custom";
type ItemWiseTab = "itemwise" | "customerwise" | "brandwise" | "saledetails" | "supplierwise";

interface SaleItemData {
  barcode: string | null;
  product_name: string;
  size: string;
  brand: string | null;
  category: string | null;
  style: string | null;
  color: string | null;
  customer_name: string | null;
  total_qty: number;
  stock_qty: number;
  total_amount: number;
}

interface FilterOptions {
  brands: string[];
  categories: string[];
  departments: string[];
  customers: string[];
  colors: string[];
  /** Login users (created_by) + salesman names for the User filter. */
  users: SearchableSelectOption[];
}

function normFilterText(value: string | null | undefined): string {
  return (value || "").trim().replace(/\s+/g, " ");
}

function filterTextEquals(a: string | null | undefined, b: string | null | undefined): boolean {
  return normFilterText(a).toLowerCase() === normFilterText(b).toLowerCase();
}

/** Prefer one display label per case/space-insensitive key. */
function uniqueNormSorted(values: Array<string | null | undefined>): string[] {
  const byKey = new Map<string, string>();
  for (const raw of values) {
    const cleaned = normFilterText(raw);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    const prev = byKey.get(key);
    if (
      !prev ||
      cleaned.length > prev.length ||
      (cleaned === cleaned.toUpperCase() && prev !== prev.toUpperCase())
    ) {
      byKey.set(key, cleaned);
    }
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

const SALES_TABLE_SCROLL = "item-wise-sales-table-scroll tab-scroll-stable min-w-0";
const SALES_VASY_HEAD_ROW = "border-none bg-slate-800 hover:bg-slate-800";
const SALES_VASY_TH = "h-10 text-xs font-bold uppercase tracking-wide text-white whitespace-nowrap";
const SALES_VASY_FOOTER = "sticky bottom-0 z-10 border-t-2 border-slate-300 bg-slate-100 [&>tr]:border-0";
const SALES_BODY_ROW = "h-11 hover:bg-teal-50/80";
const SALES_PRODUCT_CELL =
  "py-2.5 px-4 align-middle text-sm font-semibold text-foreground bg-blue-50/40 dark:bg-blue-950/20 whitespace-nowrap";
const SALES_DETAIL_CELL = "py-2.5 px-4 align-middle text-sm text-foreground whitespace-nowrap";
const SALES_QTY_CELL = "py-2.5 px-4 align-middle text-sm font-semibold text-right tabular-nums text-foreground";
/** Whole-rupee display: line totals carry paise drift (e.g. 4,499.997) from GST/discount splits. */
const rupees = (n: number) => Math.round(Number(n) || 0).toLocaleString("en-IN");
const SALES_AMOUNT_CELL = "py-2.5 px-4 align-middle text-sm font-bold text-right tabular-nums text-primary";

/** Empty for column-visibility + cell display: null/undefined/"" / whitespace / "-" / "None". */
function isBlankSalesField(value: string | null | undefined): boolean {
  const t = (value ?? "").trim();
  if (!t) return true;
  if (t === "-") return true;
  if (t.toLowerCase() === "none") return true;
  return false;
}

function emptySalesPlaceholder(): ReactNode {
  return <span className="text-muted-foreground">—</span>;
}

function displaySalesField(value: string | null | undefined): ReactNode {
  if (isBlankSalesField(value)) return emptySalesPlaceholder();
  return (value ?? "").trim();
}

function highlightSearchText(text: string, query: string): ReactNode {
  if (isBlankSalesField(text)) return emptySalesPlaceholder();

  const raw = (text ?? "").trim();
  const q = query.trim();
  if (!q) return raw;

  const lower = raw.toLowerCase();
  const needle = q.toLowerCase();
  const idx = lower.indexOf(needle);
  if (idx === -1) return raw;

  return (
    <>
      {raw.slice(0, idx)}
      <mark className="bg-amber-300/90 text-foreground font-bold px-0.5 rounded-sm not-italic">
        {raw.slice(idx, idx + q.length)}
      </mark>
      {raw.slice(idx + q.length)}
    </>
  );
}

const ITEM_WISE_KPI_EXPANDED_KEY = (userId: string) => `item-wise-sales-kpi-expanded:${userId}`;

export default function ItemWiseSalesReport() {
  const { currentOrganization } = useOrganization();
  const { hideDc, onlyDc } = useDcVisibility();
  const { user, session } = useAuth();
  const queryClient = useQueryClient();
  const { orgNavigate } = useOrgNavigation();
  const productFieldSettings = useProductFieldSettings();
  const fieldLabels = {
    brand: productFieldSettings.brand?.label?.trim() || "Brand",
    category: productFieldSettings.category?.label?.trim() || "Category",
    style: productFieldSettings.style?.label?.trim() || "Style",
    color: productFieldSettings.color?.label?.trim() || "Color",
  };
  const showBrand = productFieldSettings.brand?.enabled !== false;
  const showCategory = productFieldSettings.category?.enabled !== false;
  const showStyle = productFieldSettings.style?.enabled !== false;
  const showColor = productFieldSettings.color?.enabled !== false;
  // Size is not in ProductFieldKey today; same enabled≠false pattern so a future setting works.
  const showSize =
    (productFieldSettings as { size?: { enabled?: boolean } }).size?.enabled !== false;
  const [kpiExpanded, setKpiExpanded] = useState(true);

  useEffect(() => {
    if (!user?.id) return;
    const stored = localStorage.getItem(ITEM_WISE_KPI_EXPANDED_KEY(user.id));
    if (stored === "0") setKpiExpanded(false);
    else if (stored === "1") setKpiExpanded(true);
  }, [user?.id]);

  const toggleKpiExpanded = () => {
    setKpiExpanded((prev) => {
      const next = !prev;
      if (user?.id) {
        localStorage.setItem(ITEM_WISE_KPI_EXPANDED_KEY(user.id), next ? "1" : "0");
      }
      return next;
    });
  };
  const [periodType, setPeriodType] = useState<PeriodType>("daily");
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [customDateRange, setCustomDateRange] = useState<{ from: Date; to: Date }>({
    from: new Date(),
    to: new Date(),
  });
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [selectedBrand, setSelectedBrand] = useState<string>("all");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedDepartment, setSelectedDepartment] = useState<string>("all");
  const [selectedCustomer, setSelectedCustomer] = useState<string>("all");
  const [selectedColor, setSelectedColor] = useState<string>("all");
  const [selectedUser, setSelectedUser] = useState<string>("all");
  const [activeTab, setActiveTab] = useState<ItemWiseTab>("itemwise");
  const [supplierLevel, setSupplierLevel] = useState<"product" | "variant">("product");
  const [supplierSearch, setSupplierSearch] = useState("");
  const [expandedSupplier, setExpandedSupplier] = useState<string | null>(null);
  const [saleDetailsGroupBy, setSaleDetailsGroupBy] = useState<"product_name" | "brand" | "category" | "department" | "barcode">("product_name");
  const [saleDetailsSearch, setSaleDetailsSearch] = useState("");
  const [saleDetailsPage, setSaleDetailsPage] = useState(1);

  useEffect(() => {
    if (!showBrand) {
      setSelectedBrand("all");
      setSaleDetailsGroupBy((g) => (g === "brand" ? "product_name" : g));
    }
    if (!showCategory) {
      setSelectedCategory("all");
      setSaleDetailsGroupBy((g) => (g === "category" ? "product_name" : g));
    }
    if (!showStyle) {
      setSelectedDepartment("all");
      setSaleDetailsGroupBy((g) => (g === "department" ? "product_name" : g));
    }
    if (!showColor) setSelectedColor("all");
  }, [showBrand, showCategory, showStyle, showColor]);
  const SALE_DETAILS_PAGE_SIZE = 200;
  const [filterOptions, setFilterOptions] = useState<FilterOptions>({
    brands: [],
    categories: [],
    departments: [],
    customers: [],
    colors: [],
    users: [],
  });

  // Tab-return stable: never refetch on focus/mount/reconnect; keep previous rows while any
  // background refetch is in flight so switching browser/ERP tabs never flashes a skeleton.
  const REPORT_CACHE = {
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false as const,
    refetchOnMount: false as const,
    refetchOnReconnect: false as const,
    placeholderData: keepPreviousData,
  };

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [customerPage, setCustomerPage] = useState(1);
  const [brandPage, setBrandPage] = useState(1);
  const [expandedCustomer, setExpandedCustomer] = useState<string | null>(null);
  const ITEMS_PER_PAGE = 100;

  const itemWiseSalesFilterSnapshot = useMemo(
    () => ({
      periodType,
      selectedDate,
      customDateFrom: customDateRange.from,
      customDateTo: customDateRange.to,
      searchQuery,
      selectedBrand,
      selectedCategory,
      selectedDepartment,
      selectedCustomer,
      selectedColor,
      selectedUser,
      activeTab,
      saleDetailsGroupBy,
      saleDetailsSearch,
      currentPage,
      customerPage,
      brandPage,
      saleDetailsPage,
    }),
    [
      periodType,
      selectedDate,
      customDateRange,
      searchQuery,
      selectedBrand,
      selectedCategory,
      selectedDepartment,
      selectedCustomer,
      selectedColor,
      selectedUser,
      activeTab,
      saleDetailsGroupBy,
      saleDetailsSearch,
      currentPage,
      customerPage,
      brandPage,
      saleDetailsPage,
    ],
  );

  const { clearPersistedFilters } = useDashboardFilterPersistence(
    WINDOW_FILTER_IDS.itemWiseSales,
    currentOrganization?.id,
    itemWiseSalesFilterSnapshot,
    (saved) => {
      restoreDashboardFilters(saved, {
        strings: [
          ["periodType", (v) => setPeriodType(v as PeriodType)],
          ["searchQuery", (v) => {
            setSearchQuery(v);
            setSearchInput(v);
          }],
          ["selectedBrand", setSelectedBrand],
          ["selectedCategory", setSelectedCategory],
          ["selectedDepartment", setSelectedDepartment],
          ["selectedColor", setSelectedColor],
          ["selectedUser", setSelectedUser],
          ["activeTab", (v) => setActiveTab(v === "closingstock" ? "saledetails" : (v as typeof activeTab))],
          ["saleDetailsGroupBy", (v) => setSaleDetailsGroupBy(v as typeof saleDetailsGroupBy)],
          ["saleDetailsSearch", setSaleDetailsSearch],
        ],
        entityIds: [["selectedCustomer", setSelectedCustomer]],
        requiredDates: [["selectedDate", setSelectedDate]],
        numbers: [
          ["currentPage", setCurrentPage],
          ["customerPage", setCustomerPage],
          ["brandPage", setBrandPage],
          ["saleDetailsPage", setSaleDetailsPage],
        ],
      });
      const from = parsePersistedDate(saved.customDateFrom);
      const to = parsePersistedDate(saved.customDateTo);
      if (from && to) setCustomDateRange({ from, to });
    },
  );

  const todayYmd = format(new Date(), "yyyy-MM-dd");
  const itemWiseFiltersDirty =
    periodType !== "daily" ||
    format(selectedDate, "yyyy-MM-dd") !== todayYmd ||
    searchQuery !== "" ||
    searchInput !== "" ||
    selectedBrand !== "all" ||
    selectedCategory !== "all" ||
    selectedDepartment !== "all" ||
    selectedCustomer !== "all" ||
    selectedColor !== "all" ||
    selectedUser !== "all" ||
    activeTab !== "itemwise" ||
    saleDetailsGroupBy !== "product_name" ||
    saleDetailsSearch !== "" ||
    currentPage !== 1 ||
    customerPage !== 1 ||
    brandPage !== 1 ||
    saleDetailsPage !== 1;

  const resetItemWiseFilters = () => {
    const today = new Date();
    setPeriodType("daily");
    setSelectedDate(today);
    setCustomDateRange({ from: today, to: today });
    setSearchInput("");
    setSearchQuery("");
    setSelectedBrand("all");
    setSelectedCategory("all");
    setSelectedDepartment("all");
    setSelectedCustomer("all");
    setSelectedColor("all");
    setSelectedUser("all");
    setActiveTab("itemwise");
    setSaleDetailsGroupBy("product_name");
    setSaleDetailsSearch("");
    setCurrentPage(1);
    setCustomerPage(1);
    setBrandPage(1);
    setSaleDetailsPage(1);
    clearPersistedFilters();
  };

  // Customer / salesman lists from sales + org login users (admin/manager/…) for User filter.
  const { data: filterOptionsData } = useQuery({
    queryKey: ["item-wise-filter-options", currentOrganization?.id, !!session?.access_token],
    queryFn: async () => {
      if (!currentOrganization?.id) {
        return { brands: [], categories: [], departments: [], customers: [], colors: [], users: [] as SearchableSelectOption[] };
      }

      // Every bill: customers and salesmen past the first 1,000 bills were missing from the filters.
      const sales = await fetchAllRows<{ customer_name: string | null; salesman: string | null }>(() =>
        supabase
          .from("sales")
          .select("customer_name, salesman")
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .order("id"),
      ).catch(() => []);

      const salesmen = uniqueNormSorted(sales.map((s) => s.salesman));
      const salesmanOptions: SearchableSelectOption[] = salesmen.map((name) => ({
        value: `salesman:${name}`,
        label: name,
      }));

      let loginOptions: SearchableSelectOption[] = [];
      try {
        if (session?.access_token) {
          const shopUsers = await getShopUsers(queryClient, currentOrganization.id, session.access_token);
          const roleByUserId = new Map(shopUsers.map((u) => [u.id, u.role]));
          loginOptions = shopUsers
            .map((u) => {
              const email = (u.email || "").trim();
              const name = email.includes("@") ? email.split("@")[0] : email || u.id.slice(0, 8);
              const role = String(roleByUserId.get(u.id) || "").trim();
              return {
                value: `created:${u.id}`,
                label: role ? `${name} (${role})` : name,
              };
            })
            .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
        }
      } catch (err) {
        console.warn("Item-wise sales: failed to load login users for filter", err);
      }

      // Login users first (created_by), then salesmen — both searchable in User filter.
      const users: SearchableSelectOption[] = [...loginOptions, ...salesmanOptions];

      return {
        brands: [] as string[],
        categories: [] as string[],
        departments: [] as string[],
        customers: uniqueNormSorted(sales.map((s) => s.customer_name)),
        colors: [] as string[],
        users,
      };
    },
    enabled: !!currentOrganization?.id,
    ...REPORT_CACHE,
  });

  // Sync customer/user options from query
  useEffect(() => {
    if (!filterOptionsData) return;
    setFilterOptions((prev) => ({
      ...prev,
      customers: filterOptionsData.customers,
      users: filterOptionsData.users,
    }));
  }, [filterOptionsData]);

  // Calculate date range based on period type
  const dateRange = useMemo(() => {
    const today = selectedDate;
    switch (periodType) {
      case "daily":
        return { from: startOfDay(today), to: endOfDay(today) };
      case "monthly":
        return { from: startOfMonth(today), to: endOfMonth(today) };
      case "quarterly":
        return { from: startOfQuarter(today), to: endOfQuarter(today) };
      case "yearly":
        // Financial year (April - March)
        const month = today.getMonth();
        const year = today.getFullYear();
        const fyStart = month >= 3 ? new Date(year, 3, 1) : new Date(year - 1, 3, 1);
        const fyEnd = month >= 3 ? new Date(year + 1, 2, 31) : new Date(year, 2, 31);
        return { from: fyStart, to: fyEnd };
      case "all":
        // Rolling 12 months — unbounded "all time" scanned every sale row and timed out on large orgs.
        return { from: startOfDay(subMonths(new Date(), 12)), to: endOfDay(new Date()) };
      case "custom":
        return { from: startOfDay(customDateRange.from), to: endOfDay(customDateRange.to) };
      default:
        return { from: startOfDay(today), to: endOfDay(today) };
    }
  }, [periodType, selectedDate, customDateRange]);

  const dateRangeTooWide = useMemo(
    () => isReportDateRangeTooWide(dateRange.from, dateRange.to),
    [dateRange.from, dateRange.to],
  );

  useEffect(() => {
    if (!dateRangeTooWide) return;
    toast.warning(reportDateRangeTooWideMessage(), {
      description: "Loading the range in smaller chunks — this may take a moment.",
    });
  }, [dateRangeTooWide]);

  // Fetch sale items with product details
  const { data: saleItems = [], isLoading, isFetching, isError } = useQuery({
    queryKey: ["item-wise-sales", currentOrganization?.id, dateRange.from, dateRange.to, selectedCustomer, selectedUser, hideDc, onlyDc],
    queryFn: async () => {
      if (!currentOrganization?.id) return [];

      const dateChunks = splitReportDateRangeIntoChunks(dateRange.from, dateRange.to);
      const allSales: any[] = [];
      const seenSaleIds = new Set<string>();

      for (const chunk of dateChunks) {
        let offset = 0;
        const pageSize = 1000;
        let hasMore = true;

        while (hasMore) {
          let salesQuery = supabase
            .from("sales")
            .select("id, customer_name, salesman, created_by")
            .eq("organization_id", currentOrganization.id)
            .is("deleted_at", null)
            .gte("sale_date", chunk.from.toISOString())
            .lte("sale_date", chunk.to.toISOString())
            .order("sale_date", { ascending: false })
            .order("id")
            .range(offset, offset + pageSize - 1);

          if (selectedCustomer !== "all") {
            salesQuery = salesQuery.eq("customer_name", selectedCustomer);
          }
          const { createdById, salesmanName } = parseItemWiseUserFilter(selectedUser);
          if (createdById) {
            salesQuery = salesQuery.eq("created_by", createdById);
          } else if (salesmanName) {
            salesQuery = salesQuery.eq("salesman", salesmanName);
          }

          const { data: salesData, error: salesError } = await salesQuery;
          if (salesError) throw salesError;

          if (salesData && salesData.length > 0) {
            for (const row of salesData) {
              if (!seenSaleIds.has(row.id)) {
                seenSaleIds.add(row.id);
                allSales.push(row);
              }
            }
            offset += pageSize;
            if (salesData.length < pageSize) hasMore = false;
          } else {
            hasMore = false;
          }
        }
      }

      if (allSales.length === 0) return [];
      

      const saleIds = allSales.map((s) => s.id);
      const salesMap = new Map(allSales.map(s => [s.id, s.customer_name]));

      // Use paginated fetch to bypass 1000 row limit
      const fetchedItems = await fetchAllSaleItems(saleIds);
      // DC (No GST) hidden: DC lines are left out of every tab and total (DC User: only DC lines).
      const saleItemsData = (fetchedItems || []).filter((i: any) => saleLineInDcView(i, { hideDc, onlyDc }));
      if (!saleItemsData || saleItemsData.length === 0) return [];

      // Get unique product IDs and fetch product details - use batched fetch to bypass 1000 limit
      const productIds = [...new Set(saleItemsData.map(item => item.product_id).filter(Boolean))];
      
      let productsMap: Record<string, { brand: string | null; category: string | null; color: string | null; style: string | null }> = {};
      
      if (productIds.length > 0) {
        const { fetchProductsByIds } = await import("@/utils/fetchAllRows");
        const productsData = await fetchProductsByIds(productIds, "id, brand, category, color, style");
        
        if (productsData) {
          productsMap = productsData.reduce((acc: any, p: any) => {
            acc[p.id] = { brand: p.brand, category: p.category, color: p.color, style: p.style };
            return acc;
          }, {} as Record<string, { brand: string | null; category: string | null; color: string | null; style: string | null }>);
        }
      }

      // Fetch variant stock quantities
      const variantIds = [...new Set(saleItemsData.map(item => item.variant_id).filter(Boolean))];
      let variantStockMap: Record<string, number> = {};
      if (variantIds.length > 0) {
        const batchSize = 200; // UUIDs in the URL: 500 (~20 KB) is over the gateway limit
        for (let i = 0; i < variantIds.length; i += batchSize) {
          const batch = variantIds.slice(i, i + batchSize);
          const { data: variants } = await supabase
            .from("product_variants")
            .select("id, stock_qty")
            .in("id", batch);
          if (variants) {
            variants.forEach((v: any) => { variantStockMap[v.id] = v.stock_qty || 0; });
          }
        }
      }

      // Merge product details, customer name, and stock into sale items
      return saleItemsData.map(item => ({
        ...item,
        customer_name: salesMap.get(item.sale_id) || null,
        products: item.product_id ? productsMap[item.product_id] || null : null,
        stock_qty: item.variant_id ? (variantStockMap[item.variant_id] || 0) : 0,
      }));
    },
    enabled: !!currentOrganization?.id,
    ...REPORT_CACHE,
  });

  // Aggregate data by product
  const aggregatedData: SaleItemData[] = useMemo(() => {
    const productMap = new Map<string, SaleItemData & { _variantStocks: Map<string, number> }>();

    saleItems.forEach((item: any) => {
      const key = `${item.barcode || ""}-${item.product_name}-${item.size}`;
      const existing = productMap.get(key);

      if (existing) {
        existing.total_qty += item.quantity;
        existing.total_amount += Number(item.line_total);
        if (item.variant_id) existing._variantStocks.set(item.variant_id, item.stock_qty || 0);
      } else {
        const variantStocks = new Map<string, number>();
        if (item.variant_id) variantStocks.set(item.variant_id, item.stock_qty || 0);
        productMap.set(key, {
          barcode: item.barcode,
          product_name: item.product_name,
          size: item.size,
          brand: item.products?.brand || null,
          category: item.products?.category || null,
          style: item.products?.style || null,
          color: item.color || item.products?.color || null,
          customer_name: item.customer_name || null,
          total_qty: item.quantity,
          stock_qty: 0,
          total_amount: Number(item.line_total),
          _variantStocks: variantStocks,
        });
      }
    });

    // Sum unique variant stocks per aggregated row
    return Array.from(productMap.values()).map(({ _variantStocks, ...rest }) => {
      let totalStock = 0;
      _variantStocks.forEach(v => totalStock += v);
      return { ...rest, stock_qty: totalStock };
    }).sort((a, b) => b.total_amount - a.total_amount);
  }, [saleItems]);

  // Brand / category / style / color from rows actually in the selected period
  // (catalog-wide options listed brands with no sales → empty table after select).
  const periodFilterOptions = useMemo(
    () => ({
      brands: uniqueNormSorted(aggregatedData.map((item) => item.brand)),
      categories: uniqueNormSorted(aggregatedData.map((item) => item.category)),
      departments: uniqueNormSorted(aggregatedData.map((item) => item.style)),
      colors: uniqueNormSorted(aggregatedData.map((item) => item.color)),
    }),
    [aggregatedData],
  );

  // Drop / normalize persisted selections against current period options
  useEffect(() => {
    // Avoid clearing filters while the period query is still loading (empty options).
    if (isLoading || isFetching) return;

    if (selectedBrand !== "all") {
      const match = periodFilterOptions.brands.find((b) => filterTextEquals(b, selectedBrand));
      if (!match) setSelectedBrand("all");
      else if (match !== selectedBrand) setSelectedBrand(match);
    }
    if (selectedCategory !== "all") {
      const match = periodFilterOptions.categories.find((c) => filterTextEquals(c, selectedCategory));
      if (!match) setSelectedCategory("all");
      else if (match !== selectedCategory) setSelectedCategory(match);
    }
    if (selectedDepartment !== "all") {
      const match = periodFilterOptions.departments.find((d) => filterTextEquals(d, selectedDepartment));
      if (!match) setSelectedDepartment("all");
      else if (match !== selectedDepartment) setSelectedDepartment(match);
    }
    if (selectedColor !== "all") {
      const match = periodFilterOptions.colors.find((c) => filterTextEquals(c, selectedColor));
      if (!match) setSelectedColor("all");
      else if (match !== selectedColor) setSelectedColor(match);
    }
  }, [periodFilterOptions, selectedBrand, selectedCategory, selectedDepartment, selectedColor, isLoading, isFetching]);

  // Selecting a filter while on page 2+ can show an empty slice even when matches exist
  useEffect(() => {
    setCurrentPage(1);
    setCustomerPage(1);
    setBrandPage(1);
    setSaleDetailsPage(1);
  }, [selectedBrand, selectedCategory, selectedDepartment, selectedColor]);

  useEffect(() => {
    setCurrentPage(1);
    setCustomerPage(1);
    setBrandPage(1);
    setSaleDetailsPage(1);
  }, [periodType, dateRange.from, dateRange.to]);

  // Filter data based on search and dropdown filters
  const filteredData = useMemo(() => {
    let data = aggregatedData;

    // Apply dropdown filters
    if (selectedBrand !== "all") {
      data = data.filter((item) => filterTextEquals(item.brand, selectedBrand));
    }
    if (selectedCategory !== "all") {
      data = data.filter((item) => filterTextEquals(item.category, selectedCategory));
    }
    if (selectedDepartment !== "all") {
      data = data.filter((item) => filterTextEquals(item.style, selectedDepartment));
    }
    if (selectedColor !== "all") {
      data = data.filter((item) => filterTextEquals(item.color, selectedColor));
    }

    // Apply search query — multi-token AND logic
    if (searchQuery.trim()) {
      data = data.filter((item) =>
        multiTokenMatch(
          searchQuery,
          item.product_name,
          item.barcode,
          item.brand,
          item.category,
          item.style,
          item.color,
          item.size,
        ),
      );
    }

    return data;
  }, [aggregatedData, searchQuery, selectedBrand, selectedCategory, selectedDepartment, selectedColor]);

  // Settings allow + at least one non-blank value in the current filtered set
  const itemWiseCols = useMemo(() => {
    const hasValue = (getter: (row: SaleItemData) => string | null | undefined) =>
      filteredData.some((row) => !isBlankSalesField(getter(row)));
    return {
      brand: showBrand && hasValue((r) => r.brand),
      category: showCategory && hasValue((r) => r.category),
      color: showColor && hasValue((r) => r.color),
      size: showSize && hasValue((r) => r.size),
    };
  }, [filteredData, showBrand, showCategory, showColor, showSize]);

  const itemWiseLeadingColSpan =
    2 +
    (itemWiseCols.brand ? 1 : 0) +
    (itemWiseCols.category ? 1 : 0) +
    (itemWiseCols.color ? 1 : 0) +
    (itemWiseCols.size ? 1 : 0);
  const itemWiseTotalColSpan = itemWiseLeadingColSpan + 3;

  const itemWiseTotals = useMemo(() => ({
    total_qty: filteredData.reduce((s, r) => s + r.total_qty, 0),
    stock_qty: filteredData.reduce((s, r) => s + r.stock_qty, 0),
    total_amount: filteredData.reduce((s, r) => s + r.total_amount, 0),
  }), [filteredData]);

  // Brand-wise data: aggregate saleItems by customer_name + brand
  const brandWiseData = useMemo(() => {
    const groups = new Map<string, { customer_name: string; brand: string; total_qty: number; total_amount: number }>();

    saleItems.forEach((item: any) => {
      const customerName = item.customer_name || "Walk-in";
      const brand = item.products?.brand || "Unbranded";
      const lineColor = item.color || item.products?.color || null;

      // Apply same client-side filters
      if (selectedBrand !== "all" && !filterTextEquals(brand, selectedBrand)) return;
      if (selectedCategory !== "all" && !filterTextEquals(item.products?.category, selectedCategory)) return;
      if (selectedDepartment !== "all" && !filterTextEquals(item.products?.style, selectedDepartment)) return;
      if (selectedColor !== "all" && !filterTextEquals(lineColor, selectedColor)) return;
      if (searchQuery.trim()) {
        if (
          !multiTokenMatch(
            searchQuery,
            item.product_name,
            item.barcode,
            brand,
            item.products?.category,
            item.products?.style,
            lineColor,
          )
        ) {
          return;
        }
      }

      const key = `${customerName}|||${brand}`;
      const existing = groups.get(key);
      if (existing) {
        existing.total_qty += item.quantity;
        existing.total_amount += Number(item.line_total);
      } else {
        groups.set(key, { customer_name: customerName, brand, total_qty: item.quantity, total_amount: Number(item.line_total) });
      }
    });

    return Array.from(groups.values()).sort((a, b) =>
      a.customer_name.localeCompare(b.customer_name) || a.brand.localeCompare(b.brand)
    );
  }, [saleItems, selectedBrand, selectedCategory, selectedDepartment, selectedColor, searchQuery]);

  // Customer-wise aggregation with product breakdown
  const customerWiseData = useMemo(() => {
    const groups = new Map<string, { customer_name: string; total_qty: number; total_amount: number; item_count: number; products: Map<string, { product_name: string; qty: number; amount: number }> }>();
    saleItems.forEach((item: any) => {
      const customerName = item.customer_name || "Walk-in Customer";
      const lineColor = item.color || item.products?.color || null;
      if (selectedBrand !== "all" && !filterTextEquals(item.products?.brand, selectedBrand)) return;
      if (selectedCategory !== "all" && !filterTextEquals(item.products?.category, selectedCategory)) return;
      if (selectedDepartment !== "all" && !filterTextEquals(item.products?.style, selectedDepartment)) return;
      if (selectedColor !== "all" && !filterTextEquals(lineColor, selectedColor)) return;
      if (searchQuery.trim()) {
        if (
          !multiTokenMatch(
            searchQuery,
            item.product_name,
            item.barcode,
            item.products?.brand,
            item.products?.category,
            item.products?.style,
            lineColor,
          )
        ) {
          return;
        }
      }
      const existing = groups.get(customerName);
      const productName = item.product_name || "Unknown";
      if (existing) {
        existing.total_qty += item.quantity;
        existing.total_amount += Number(item.line_total);
        existing.item_count += 1;
        const ep = existing.products.get(productName);
        if (ep) { ep.qty += item.quantity; ep.amount += Number(item.line_total); }
        else { existing.products.set(productName, { product_name: productName, qty: item.quantity, amount: Number(item.line_total) }); }
      } else {
        const products = new Map<string, { product_name: string; qty: number; amount: number }>();
        products.set(productName, { product_name: productName, qty: item.quantity, amount: Number(item.line_total) });
        groups.set(customerName, { customer_name: customerName, total_qty: item.quantity, total_amount: Number(item.line_total), item_count: 1, products });
      }
    });
    return Array.from(groups.values())
      .map(g => ({ ...g, productList: Array.from(g.products.values()).sort((a, b) => b.qty - a.qty) }))
      .sort((a, b) => b.total_amount - a.total_amount);
  }, [saleItems, selectedBrand, selectedCategory, selectedDepartment, selectedColor, searchQuery]);

  // Supplier per sold item = supplier of its latest purchase bill (barcode/size first, then product).
  // Only fetched once the Supplier tab is opened.
  const {
    data: supplierLookup,
    isLoading: supplierLookupLoading,
    isError: supplierLookupError,
    isPlaceholderData: supplierLookupStale,
  } = useQuery({
    queryKey: ["item-wise-sales-suppliers", currentOrganization?.id, dateRange.from, dateRange.to, selectedCustomer, selectedUser, saleItems.length, hideDc, onlyDc],
    queryFn: () => fetchSaleItemSuppliers(saleItems, currentOrganization!.id),
    enabled: !!currentOrganization?.id && activeTab === "supplierwise" && !isFetching && saleItems.length > 0,
    ...REPORT_CACHE,
  });

  // Supplier-wise aggregation with its products ranked by qty sold
  const supplierWiseData = useMemo(() => {
    // Previous period's lookup would mislabel new items as "no purchase" until the refetch lands.
    if (!supplierLookup || supplierLookupStale) return [];
    const lines = saleItems.filter((item: any) => {
      const lineColor = item.color || item.products?.color || null;
      if (selectedBrand !== "all" && !filterTextEquals(item.products?.brand, selectedBrand)) return false;
      if (selectedCategory !== "all" && !filterTextEquals(item.products?.category, selectedCategory)) return false;
      if (selectedDepartment !== "all" && !filterTextEquals(item.products?.style, selectedDepartment)) return false;
      if (selectedColor !== "all" && !filterTextEquals(lineColor, selectedColor)) return false;
      if (
        searchQuery.trim() &&
        !multiTokenMatch(
          searchQuery,
          item.product_name,
          item.barcode,
          item.products?.brand,
          item.products?.category,
          item.products?.style,
          lineColor,
          item.size,
        )
      ) {
        return false;
      }
      return true;
    });
    let rows = buildSupplierWiseSales(lines, supplierLookup, supplierLevel);
    if (supplierSearch.trim()) {
      rows = rows.filter((r) => multiTokenMatch(supplierSearch, r.supplier_name));
    }
    return rows;
  }, [saleItems, supplierLookup, supplierLookupStale, supplierLevel, supplierSearch, selectedBrand, selectedCategory, selectedDepartment, selectedColor, searchQuery]);

  const supplierTotals = useMemo(() => ({
    total_qty: supplierWiseData.reduce((s, r) => s + r.total_qty, 0),
    total_amount: supplierWiseData.reduce((s, r) => s + r.total_amount, 0),
    products: supplierWiseData.reduce((s, r) => s + r.products.length, 0),
  }), [supplierWiseData]);

  // Product columns shown in the supplier drill-down: setting on + some value present
  const supplierProductCols = useMemo(() => {
    const all = supplierWiseData.flatMap((r) => r.products);
    const hasValue = (getter: (p: (typeof all)[number]) => string) => all.some((p) => !isBlankSalesField(getter(p)));
    return {
      barcode: supplierLevel === "variant" && hasValue((p) => p.barcode),
      brand: showBrand && hasValue((p) => p.brand),
      category: showCategory && hasValue((p) => p.category),
      style: showStyle && hasValue((p) => p.style),
      color: showColor && hasValue((p) => p.color),
      size: showSize && hasValue((p) => p.size),
    };
  }, [supplierWiseData, supplierLevel, showBrand, showCategory, showStyle, showColor, showSize]);

  // Summary via RPC (single JSON instead of client-side aggregation; skipped when range is chunked)
  const { data: rpcSummary } = useQuery({
    queryKey: ["item-sales-summary-rpc", currentOrganization?.id, dateRange.from, dateRange.to, selectedCustomer],
    queryFn: async () => {
      if (!currentOrganization?.id) return null;
      const params = {
        p_organization_id: currentOrganization.id,
        p_start_date: dateRange.from.toISOString(),
        p_end_date: dateRange.to.toISOString(),
        ...(selectedCustomer !== "all" ? { p_customer_name: selectedCustomer } : {}),
      };
      const { data, error } = await supabase.rpc("get_item_sales_summary", params);
      if (error) throw error;
      return data as { total_qty?: number; total_amount?: number; unique_products?: number; avg_price?: number };
    },
    // The summary RPC does not know DC; totals come from the loaded lines while hidden / DC User.
    enabled: !!currentOrganization?.id && !dateRangeTooWide && !hideDc && !onlyDc,
    ...REPORT_CACHE,
  });

  // Sale Details: aggregate by selected group
  const saleDetailsData = useMemo(() => {
    const groups = new Map<string, { key: string; total_qty: number; purchase_value: number; sale_value: number; product_name?: string; brand?: string; size?: string; color?: string; category?: string }>();

    saleItems.forEach((item: any) => {
      const lineColor = item.color || item.products?.color || null;
      // Apply same client-side filters
      if (selectedBrand !== "all" && !filterTextEquals(item.products?.brand, selectedBrand)) return;
      if (selectedCategory !== "all" && !filterTextEquals(item.products?.category, selectedCategory)) return;
      if (selectedDepartment !== "all" && !filterTextEquals(item.products?.style, selectedDepartment)) return;
      if (selectedColor !== "all" && !filterTextEquals(lineColor, selectedColor)) return;

      let groupKey = "";
      switch (saleDetailsGroupBy) {
        case "product_name": groupKey = item.product_name || "Unknown"; break;
        case "brand": groupKey = item.products?.brand || "Unbranded"; break;
        case "category": groupKey = item.products?.category || "Uncategorized"; break;
        case "department": groupKey = item.products?.style || "No Department"; break;
        case "barcode": groupKey = item.barcode || "(No Barcode)"; break;
      }

      const existing = groups.get(groupKey);
      const qty = item.quantity || 0;
      const saleVal = Number(item.line_total) || 0;
      const purchaseVal = Number(item.purchase_price || 0) * qty;

      if (existing) {
        existing.total_qty += qty;
        existing.sale_value += saleVal;
        existing.purchase_value += purchaseVal;
      } else {
        groups.set(groupKey, {
          key: groupKey,
          total_qty: qty,
          purchase_value: purchaseVal,
          sale_value: saleVal,
          product_name: item.product_name || "",
          brand: item.products?.brand || "",
          size: item.size || "",
          color: lineColor || "",
          category: item.products?.category || "",
        });
      }
    });

    let result = Array.from(groups.values()).sort((a, b) => b.sale_value - a.sale_value);

    // Apply search
    if (saleDetailsSearch.trim()) {
      const q = saleDetailsSearch.toLowerCase();
      result = result.filter(r =>
        r.key.toLowerCase().includes(q) ||
        (r.product_name || "").toLowerCase().includes(q) ||
        (r.brand || "").toLowerCase().includes(q)
      );
    }

    return result;
  }, [saleItems, saleDetailsGroupBy, selectedBrand, selectedCategory, selectedDepartment, selectedColor, saleDetailsSearch]);

  const saleDetailsTotals = useMemo(() => ({
    total_qty: saleDetailsData.reduce((s, r) => s + r.total_qty, 0),
    purchase_value: saleDetailsData.reduce((s, r) => s + r.purchase_value, 0),
    sale_value: saleDetailsData.reduce((s, r) => s + r.sale_value, 0),
  }), [saleDetailsData]);

  const saleDetailsBarcodeCols = useMemo(() => {
    const hasValue = (getter: (row: (typeof saleDetailsData)[number]) => string | null | undefined) =>
      saleDetailsData.some((row) => !isBlankSalesField(getter(row)));
    return {
      brand: showBrand && hasValue((r) => r.brand),
      size: showSize && hasValue((r) => r.size),
      color: showColor && hasValue((r) => r.color),
    };
  }, [saleDetailsData, showBrand, showSize, showColor]);

  const saleDetailsBarcodeLeadingColSpan =
    3 +
    (saleDetailsBarcodeCols.brand ? 1 : 0) +
    (saleDetailsBarcodeCols.size ? 1 : 0) +
    (saleDetailsBarcodeCols.color ? 1 : 0);
  const saleDetailsColSpan =
    saleDetailsGroupBy === "barcode" ? saleDetailsBarcodeLeadingColSpan + 3 : 5;
  const saleDetailsFooterLeadingColSpan =
    saleDetailsGroupBy === "barcode" ? saleDetailsBarcodeLeadingColSpan : 2;

  const hasClientFilters = selectedBrand !== "all" || selectedCategory !== "all" || selectedDepartment !== "all" || selectedColor !== "all" || searchQuery.trim() !== "";

  const summary = useMemo(() => {
    const clientSource = hasClientFilters ? filteredData : aggregatedData;
    if (hasClientFilters || dateRangeTooWide || hideDc || onlyDc) {
      const totalQty = clientSource.reduce((sum, item) => sum + item.total_qty, 0);
      const totalAmount = clientSource.reduce((sum, item) => sum + item.total_amount, 0);
      const uniqueProducts = clientSource.length;
      const avgPrice = totalQty > 0 ? totalAmount / totalQty : 0;
      return { totalQty, totalAmount, uniqueProducts, avgPrice };
    }
    return {
      totalQty: rpcSummary?.total_qty ?? 0,
      totalAmount: rpcSummary?.total_amount ?? 0,
      uniqueProducts: rpcSummary?.unique_products ?? 0,
      avgPrice: rpcSummary?.avg_price ?? 0,
    };
  }, [rpcSummary, filteredData, aggregatedData, hasClientFilters, dateRangeTooWide, hideDc, onlyDc]);

  // Export to Excel
  const exportToExcel = async () => {
    const XLSX = await loadXlsx();
    if (activeTab === "customerwise") {
      const exportRows: any[] = [];
      customerWiseData.forEach((row, i) => {
        exportRows.push({ "Sr No": i + 1, "Customer Name": row.customer_name, "Product Name": "", "Items": row.item_count, "Total Qty": row.total_qty, "Total Value": Math.round(row.total_amount), "Avg Item Value": row.total_qty > 0 ? Math.round(row.total_amount / row.total_qty) : 0 });
        row.productList.forEach((p, pi) => {
          exportRows.push({ "Sr No": "", "Customer Name": "", "Product Name": p.product_name, "Items": "", "Total Qty": p.qty, "Total Value": Math.round(p.amount), "Avg Item Value": "" });
        });
      });
      const ws = XLSX.utils.json_to_sheet(exportRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Customer-wise Sales");
      XLSX.writeFile(wb, `customer-wise-sales-${format(dateRange.from, "yyyy-MM-dd")}.xlsx`);
    } else if (activeTab === "saledetails") {
      const groupLabel = { product_name: "Product Name", brand: "Brand", category: "Category", department: "Department", barcode: "Barcode" }[saleDetailsGroupBy];
      const exportData = saleDetailsData.map((item, i) => {
        const base: any = {
          "Sr No": i + 1,
          [groupLabel]: item.key,
        };
        if (saleDetailsGroupBy === "barcode") {
          base["Product Name"] = item.product_name || "";
          base["Brand"] = item.brand || "";
          base["Category"] = item.category || "";
          base["Color"] = item.color || "";
          base["Size"] = item.size || "";
        }
        base["Total Qty"] = item.total_qty;
        base["Purchase Value"] = Math.round(item.purchase_value);
        base["Sale Value"] = Math.round(item.sale_value);
        return base;
      });
      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Sale Details");
      XLSX.writeFile(wb, `sale-details-${saleDetailsGroupBy}-${format(dateRange.from, "yyyy-MM-dd")}.xlsx`);
    } else if (activeTab === "supplierwise") {
      const exportRows: any[] = [];
      supplierWiseData.forEach((row, i) => {
        exportRows.push({
          "Sr No": i + 1,
          Supplier: row.supplier_name,
          "Product Name": "",
          ...(supplierProductCols.barcode ? { Barcode: "" } : {}),
          [fieldLabels.brand]: "",
          [fieldLabels.category]: "",
          [fieldLabels.style]: "",
          [fieldLabels.color]: "",
          Size: "",
          "Qty Sold": row.total_qty,
          "Sale Value": Math.round(row.total_amount),
          "Share %": supplierTotals.total_amount > 0 ? Number(((row.total_amount / supplierTotals.total_amount) * 100).toFixed(1)) : 0,
        });
        row.products.forEach((p) => {
          exportRows.push({
            "Sr No": "",
            Supplier: "",
            "Product Name": p.product_name,
            ...(supplierProductCols.barcode ? { Barcode: p.barcode } : {}),
            [fieldLabels.brand]: p.brand,
            [fieldLabels.category]: p.category,
            [fieldLabels.style]: p.style,
            [fieldLabels.color]: p.color,
            Size: p.size,
            "Qty Sold": p.qty,
            "Sale Value": Math.round(p.amount),
            "Share %": "",
          });
        });
      });
      const ws = XLSX.utils.json_to_sheet(exportRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Supplier-wise Sales");
      XLSX.writeFile(wb, `supplier-wise-sales-${format(dateRange.from, "yyyy-MM-dd")}.xlsx`);
    } else if (activeTab === "brandwise") {
      const exportData = brandWiseData.map((item) => ({
        "Customer Name": item.customer_name,
        Brand: item.brand,
        "Total Qty": item.total_qty,
        "Total Amount": Math.round(item.total_amount),
      }));
      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Brand-wise Sales");
      XLSX.writeFile(wb, `brand-wise-sales-${format(dateRange.from, "yyyy-MM-dd")}.xlsx`);
    } else {
      const exportData = filteredData.map((item) => ({
        Barcode: item.barcode || "-",
        "Product Name": item.product_name,
        Brand: item.brand || "-",
        Category: item.category || "-",
        Color: item.color || "-",
        Size: item.size,
        "Qty Sold": item.total_qty,
        "Stock Qty": item.stock_qty,
        "Total Amount": Math.round(item.total_amount),
      }));
      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Item-wise Sales");
      XLSX.writeFile(wb, `item-wise-sales-${format(dateRange.from, "yyyy-MM-dd")}.xlsx`);
    }
  };

  // Export to PDF — same rows as the tab on screen, Grand Total at the end
  const [isPdfExporting, setIsPdfExporting] = useState(false);
  const exportToPdf = async () => {
    setIsPdfExporting(true);
    try {
      const [JsPdf, { buildStockSummaryPdf }] = await Promise.all([loadJsPdf(), import("@/lib/stockSummaryPdf")]);
      const n = (v: number) => Math.round(Number(v) || 0).toLocaleString("en-IN");
      const dash = (v: string | null | undefined) => (isBlankSalesField(v) ? "-" : String(v));
      const NUM = { align: "right" as const };
      const AMT: Partial<PdfColumn> = { align: "right", bold: true, text: [29, 78, 216] };
      let title = "Item-wise Sales";
      let file = "item-wise-sales";
      let columns: PdfColumn[] = [];
      let rows: PdfCell[][] = [];
      let totalRow: PdfCell[] | undefined;

      if (activeTab === "customerwise") {
        title = "Customer-wise Sales";
        file = "customer-wise-sales";
        columns = [
          { header: "Sr", weight: 0.5, align: "center" },
          { header: "Customer / Product", weight: 5, bold: true },
          { header: "Items", weight: 0.9, align: "center" },
          { header: "Total Qty", weight: 1, ...NUM },
          { header: "Total Value", weight: 1.4, ...AMT },
          { header: "Avg Item Value", weight: 1.3, ...NUM },
        ];
        customerWiseData.forEach((row, i) => {
          rows.push([i + 1, row.customer_name, row.item_count, n(row.total_qty), n(row.total_amount), row.total_qty > 0 ? n(row.total_amount / row.total_qty) : "0"]);
          row.productList.forEach((p) => rows.push(["", `    ${p.product_name}`, "", n(p.qty), n(p.amount), ""]));
        });
        totalRow = [
          "",
          "Grand Total",
          customerWiseData.reduce((s, r) => s + r.item_count, 0),
          n(customerWiseData.reduce((s, r) => s + r.total_qty, 0)),
          n(customerWiseData.reduce((s, r) => s + r.total_amount, 0)),
          "",
        ];
      } else if (activeTab === "saledetails") {
        const groupLabel = { product_name: "Product Name", brand: "Brand", category: "Category", department: "Department", barcode: "Barcode" }[saleDetailsGroupBy];
        title = `Product Wise Sale (${groupLabel})`;
        file = `sale-details-${saleDetailsGroupBy}`;
        const isBarcode = saleDetailsGroupBy === "barcode";
        columns = [
          { header: "Sr", weight: 0.5, align: "center" },
          { header: groupLabel, weight: isBarcode ? 1.6 : 5, bold: !isBarcode },
          ...(isBarcode ? [{ header: "Product Name", weight: 3.5, bold: true } as PdfColumn] : []),
          ...(isBarcode && saleDetailsBarcodeCols.brand ? [{ header: fieldLabels.brand, weight: 1.4 } as PdfColumn] : []),
          ...(isBarcode && saleDetailsBarcodeCols.color ? [{ header: fieldLabels.color, weight: 1.2 } as PdfColumn] : []),
          ...(isBarcode && saleDetailsBarcodeCols.size ? [{ header: "Size", weight: 0.8, align: "center" } as PdfColumn] : []),
          { header: "Total Qty", weight: 1, ...NUM },
          { header: "Purchase Value", weight: 1.4, ...NUM },
          { header: "Sale Value", weight: 1.4, ...AMT },
        ];
        rows = saleDetailsData.map((item, i) => [
          i + 1,
          item.key,
          ...(isBarcode ? [item.product_name || ""] : []),
          ...(isBarcode && saleDetailsBarcodeCols.brand ? [dash(item.brand)] : []),
          ...(isBarcode && saleDetailsBarcodeCols.color ? [dash(item.color)] : []),
          ...(isBarcode && saleDetailsBarcodeCols.size ? [dash(item.size)] : []),
          n(item.total_qty),
          n(item.purchase_value),
          n(item.sale_value),
        ]);
        totalRow = ["", "Grand Total", ...Array(columns.length - 5).fill(""), n(saleDetailsTotals.total_qty), n(saleDetailsTotals.purchase_value), n(saleDetailsTotals.sale_value)];
      } else if (activeTab === "supplierwise") {
        title = "Supplier-wise Sales";
        file = "supplier-wise-sales";
        const c = supplierProductCols;
        columns = [
          { header: "Sr", weight: 0.5, align: "center" },
          { header: "Supplier / Product", weight: 4.5, bold: true },
          ...(c.barcode ? [{ header: "Barcode", weight: 1.5 } as PdfColumn] : []),
          ...(c.brand ? [{ header: fieldLabels.brand, weight: 1.3 } as PdfColumn] : []),
          ...(c.category ? [{ header: fieldLabels.category, weight: 1.3 } as PdfColumn] : []),
          ...(c.style ? [{ header: fieldLabels.style, weight: 1.2 } as PdfColumn] : []),
          ...(c.color ? [{ header: fieldLabels.color, weight: 1.1 } as PdfColumn] : []),
          ...(c.size ? [{ header: "Size", weight: 0.8, align: "center" } as PdfColumn] : []),
          { header: "Qty Sold", weight: 1, ...NUM },
          { header: "Sale Value", weight: 1.4, ...AMT },
          { header: "Share %", weight: 0.9, ...NUM },
        ];
        const blanks = (p?: (typeof supplierWiseData)[number]["products"][number]): PdfCell[] => [
          ...(c.barcode ? [p ? dash(p.barcode) : ""] : []),
          ...(c.brand ? [p ? dash(p.brand) : ""] : []),
          ...(c.category ? [p ? dash(p.category) : ""] : []),
          ...(c.style ? [p ? dash(p.style) : ""] : []),
          ...(c.color ? [p ? dash(p.color) : ""] : []),
          ...(c.size ? [p ? dash(p.size) : ""] : []),
        ];
        supplierWiseData.forEach((row, i) => {
          const share = supplierTotals.total_amount > 0 ? `${((row.total_amount / supplierTotals.total_amount) * 100).toFixed(1)}%` : "0%";
          rows.push([i + 1, row.supplier_name, ...blanks(), n(row.total_qty), n(row.total_amount), share]);
          row.products.forEach((p) => rows.push(["", `    ${p.product_name}`, ...blanks(p), n(p.qty), n(p.amount), ""]));
        });
        totalRow = ["", "Grand Total", ...blanks(), n(supplierTotals.total_qty), n(supplierTotals.total_amount), supplierTotals.total_amount > 0 ? "100%" : ""];
      } else if (activeTab === "brandwise") {
        title = "Brand-wise Sale by Customer";
        file = "brand-wise-sales";
        columns = [
          { header: "Customer Name", weight: 4, bold: true },
          { header: "Brand", weight: 2.5 },
          { header: "Total Qty", weight: 1, ...NUM },
          { header: "Total Amount", weight: 1.4, ...AMT },
        ];
        let lastCustomer = "";
        rows = brandWiseData.map((item) => {
          const show = item.customer_name !== lastCustomer;
          lastCustomer = item.customer_name;
          return [show ? item.customer_name : "", item.brand, n(item.total_qty), n(item.total_amount)];
        });
        totalRow = [
          "Grand Total",
          "",
          n(brandWiseData.reduce((s, r) => s + r.total_qty, 0)),
          n(brandWiseData.reduce((s, r) => s + r.total_amount, 0)),
        ];
      } else {
        const c = itemWiseCols;
        columns = [
          { header: "Sr", weight: 0.5, align: "center" },
          { header: "Barcode", weight: 1.5 },
          { header: "Product Name", weight: 4, bold: true },
          ...(c.brand ? [{ header: fieldLabels.brand, weight: 1.4 } as PdfColumn] : []),
          ...(c.category ? [{ header: fieldLabels.category, weight: 1.4 } as PdfColumn] : []),
          ...(c.color ? [{ header: fieldLabels.color, weight: 1.2 } as PdfColumn] : []),
          ...(c.size ? [{ header: "Size", weight: 0.8, align: "center" } as PdfColumn] : []),
          { header: "Qty Sold", weight: 1, ...NUM },
          { header: "Stock Qty", weight: 1, ...NUM },
          { header: "Total Amount", weight: 1.4, ...AMT },
        ];
        const extra = (item?: SaleItemData): PdfCell[] => [
          ...(c.brand ? [item ? dash(item.brand) : ""] : []),
          ...(c.category ? [item ? dash(item.category) : ""] : []),
          ...(c.color ? [item ? dash(item.color) : ""] : []),
          ...(c.size ? [item ? dash(item.size) : ""] : []),
        ];
        rows = filteredData.map((item, i) => [i + 1, item.barcode || "-", item.product_name, ...extra(item), n(item.total_qty), n(item.stock_qty), n(item.total_amount)]);
        totalRow = ["", "", "Grand Total", ...extra(), n(itemWiseTotals.total_qty), n(itemWiseTotals.stock_qty), n(itemWiseTotals.total_amount)];
      }

      if (rows.length === 0) {
        toast.error("Nothing to export for this tab");
        return;
      }
      const period = `${format(dateRange.from, "dd MMM yyyy")} – ${format(dateRange.to, "dd MMM yyyy")}`;
      const doc = buildStockSummaryPdf(JsPdf, {
        title,
        orgName: currentOrganization?.name || "",
        generatedAt: format(new Date(), "dd-MM-yyyy hh:mm a"),
        subtitle: `Item-wise Sales Report · ${period.replace("–", "to")}`,
        filters: [
          selectedBrand !== "all" ? `Brand: ${selectedBrand}` : "",
          selectedCategory !== "all" ? `Category: ${selectedCategory}` : "",
          selectedDepartment !== "all" ? `Department: ${selectedDepartment}` : "",
          selectedColor !== "all" ? `Colour: ${selectedColor}` : "",
          searchQuery.trim() ? `Search: ${searchQuery.trim()}` : "",
        ].filter(Boolean),
        kpis: [
          { label: "Total Qty Sold", value: n(summary.totalQty), fill: [37, 99, 235] },
          { label: "Total Sales", value: `Rs. ${n(summary.totalAmount)}`, fill: [5, 150, 105] },
          { label: "Unique Products", value: n(summary.uniqueProducts), fill: [124, 58, 237] },
          { label: "Avg Sale Price", value: `Rs. ${n(summary.avgPrice)}`, fill: [217, 119, 6] },
        ],
        columns,
        rows,
        totalRow,
        orientation: columns.length <= 6 ? "portrait" : "landscape",
      });
      doc.save(`${file}-${format(dateRange.from, "yyyy-MM-dd")}.pdf`);
    } catch (err) {
      console.error("Item-wise sales PDF export failed", err);
      toast.error("Could not make the PDF. Please try again.");
    } finally {
      setIsPdfExporting(false);
    }
  };

  // Print report
  const handlePrint = () => {
    window.print();
  };

  const handleSearch = () => {
    setSearchQuery(searchInput.trim());
    setCurrentPage(1);
    setCustomerPage(1);
    setBrandPage(1);
    setSaleDetailsPage(1);
  };

  const handleClearSearch = () => {
    setSearchInput("");
    setSearchQuery("");
    setCurrentPage(1);
    setCustomerPage(1);
    setBrandPage(1);
    setSaleDetailsPage(1);
  };

  const salesKpiItems = useMemo(
    () => [
      { label: "Total Qty Sold", value: summary.totalQty.toLocaleString("en-IN"), gradient: "bg-gradient-to-br from-blue-500 to-blue-600" },
      { label: "Total Sales", value: `₹${rupees(summary.totalAmount)}`, gradient: "bg-gradient-to-br from-emerald-500 to-emerald-600" },
      { label: "Unique Products", value: summary.uniqueProducts.toLocaleString("en-IN"), gradient: "bg-gradient-to-br from-violet-500 to-violet-600" },
      { label: "Avg Sale Price", value: `₹${rupees(summary.avgPrice)}`, gradient: "bg-gradient-to-br from-amber-500 to-amber-600" },
    ],
    [summary],
  );

  return (
    <div className="item-wise-sales-workspace item-wise-sales-report relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-50 px-2 py-2 sm:px-3 print:min-h-screen print:h-auto print:overflow-visible print:bg-white print:p-4">
      <QuietRefreshBar
        queryKeys={[
          ["item-wise-sales", currentOrganization?.id],
          ["item-sales-summary-rpc", currentOrganization?.id],
        ]}
      />
      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-2">
      <div className="print:hidden shrink-0 flex flex-wrap items-center justify-between gap-2 [&_button]:mb-0">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-9 shrink-0 px-3 text-sm"
            onClick={() => orgNavigate("/reports")}
          >
            <ArrowLeft className="mr-1 h-4 w-4" />
            Reports
          </Button>
          <div className="min-w-0">
            <h1 className="text-xl font-bold leading-none tracking-tight text-blue-700">Item-wise Sales Report</h1>
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {format(dateRange.from, "dd MMM yyyy")} – {format(dateRange.to, "dd MMM yyyy")}
              {searchQuery && (
                <span className="ml-2 font-semibold text-amber-700 dark:text-amber-400">
                  · {filteredData.length.toLocaleString("en-IN")} of {aggregatedData.length.toLocaleString("en-IN")} items
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button variant="outline" size="sm" className="h-9 gap-1.5 text-sm border-slate-300" onClick={handlePrint}>
            <Printer className="h-4 w-4" />
            Print
          </Button>
          <Button variant="outline" size="sm" className="h-9 gap-1.5 text-sm border-slate-300" onClick={exportToExcel}>
            <FileSpreadsheet className="h-4 w-4" />
            Excel
          </Button>
          <Button variant="outline" size="sm" className="h-9 gap-1.5 text-sm border-slate-300" onClick={() => void exportToPdf()} disabled={isPdfExporting}>
            <FileText className="h-4 w-4" />
            {isPdfExporting ? "PDF…" : "PDF"}
          </Button>
        </div>
      </div>

      <div className="flex shrink-0 items-stretch gap-1 print:hidden">
        {kpiExpanded && (
          <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5 lg:grid-cols-4">
            {salesKpiItems.map((item) => (
              <div
                key={item.label}
                className={cn(
                  "flex min-w-0 items-center justify-between gap-2 rounded-md px-2.5 py-2 shadow-sm",
                  item.gradient,
                )}
              >
                <p className="truncate text-[10px] font-medium leading-none text-white/80">{item.label}</p>
                <p className="truncate text-xs font-black tabular-nums leading-none text-white sm:text-sm">{item.value}</p>
              </div>
            ))}
          </div>
        )}
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-9 w-9 shrink-0 border-slate-200 bg-white"
          onClick={toggleKpiExpanded}
          aria-label={kpiExpanded ? "Hide summary" : "Show summary"}
          aria-expanded={kpiExpanded}
        >
          {kpiExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </Button>
      </div>

      <Card className="rounded-lg border border-slate-200 shadow-sm shrink-0 print:hidden">
        <CardContent className="p-2 space-y-1.5">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
              <div className="md:col-span-2 space-y-1">
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Period</label>
                <Select value={periodType} onValueChange={(v) => setPeriodType(v as PeriodType)}>
                  <SelectTrigger className="h-10 text-sm border-slate-200 bg-slate-50">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="daily">Today</SelectItem>
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="quarterly">Quarterly</SelectItem>
                    <SelectItem value="yearly">Yearly (FY)</SelectItem>
                    <SelectItem value="all">All Time</SelectItem>
                    <SelectItem value="custom">Custom Range</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {periodType !== "custom" && periodType !== "all" && (
                <div className="md:col-span-2 space-y-1">
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Date</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="h-10 w-full justify-start text-left font-normal text-sm px-2 border-slate-200 bg-slate-50">
                        <CalendarIcon className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{format(selectedDate, "dd MMM yyyy")}</span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                      <Calendar mode="single" selected={selectedDate} onSelect={(date) => date && setSelectedDate(date)} initialFocus />
                    </PopoverContent>
                  </Popover>
                </div>
              )}

              {periodType === "custom" && (
                <>
                  <div className="md:col-span-2 space-y-1">
                    <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">From</label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className="h-10 w-full justify-start text-left font-normal text-sm px-2 border-slate-200 bg-slate-50">
                          <CalendarIcon className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{format(customDateRange.from, "dd MMM yyyy")}</span>
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0">
                        <Calendar mode="single" selected={customDateRange.from} onSelect={(date) => date && setCustomDateRange((prev) => ({ ...prev, from: date }))} initialFocus />
                      </PopoverContent>
                    </Popover>
                  </div>
                  <div className="md:col-span-2 space-y-1">
                    <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">To</label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className="h-10 w-full justify-start text-left font-normal text-sm px-2 border-slate-200 bg-slate-50">
                          <CalendarIcon className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{format(customDateRange.to, "dd MMM yyyy")}</span>
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0">
                        <Calendar mode="single" selected={customDateRange.to} onSelect={(date) => date && setCustomDateRange((prev) => ({ ...prev, to: date }))} initialFocus />
                      </PopoverContent>
                    </Popover>
                  </div>
                </>
              )}

              <div className={cn("space-y-1", periodType === "custom" ? "md:col-span-4" : periodType === "all" ? "md:col-span-8" : "md:col-span-6")}>
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Search</label>
                <div className="flex gap-2 items-center">
                  <div className="relative flex-1 min-w-0">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Name, brand, barcode, color… (multi-word AND)"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") handleSearch(); }}
                      className="h-10 pl-10 pr-9 text-sm no-uppercase border-slate-200 bg-slate-50 focus:bg-white"
                    />
                    {searchInput && (
                      <button type="button" onClick={handleClearSearch} className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-muted">
                        <X className="h-4 w-4 text-muted-foreground" />
                      </button>
                    )}
                  </div>
                  <Button onClick={handleSearch} className="h-10 px-4 text-sm font-semibold bg-blue-600 hover:bg-blue-700 shrink-0 gap-1.5">
                    <Search className="h-4 w-4" />
                    Search
                  </Button>
                  <ResetPersistedFiltersButton
                    visible={itemWiseFiltersDirty}
                    onReset={resetItemWiseFilters}
                  />
                </div>
              </div>

              <div className="md:col-span-2 space-y-1">
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-500 invisible md:visible">Filters</label>
                <Button
                  variant={showFilters ? "secondary" : "outline"}
                  onClick={() => setShowFilters(!showFilters)}
                  className="h-10 w-full text-sm border-slate-200"
                >
                  <Filter className="h-4 w-4 mr-1.5" />
                  Filters
                </Button>
              </div>
            </div>

            {showFilters && (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 pt-1.5 border-t border-slate-100">
                {showBrand && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">{fieldLabels.brand}</label>
                  <SearchableSelect value={selectedBrand} onValueChange={setSelectedBrand} options={periodFilterOptions.brands} placeholder={`All ${fieldLabels.brand}`} allLabel={`All ${fieldLabels.brand}`} allValue="all" />
                </div>
                )}
                {showCategory && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">{fieldLabels.category}</label>
                  <SearchableSelect value={selectedCategory} onValueChange={setSelectedCategory} options={periodFilterOptions.categories} placeholder={`All ${fieldLabels.category}`} allLabel={`All ${fieldLabels.category}`} allValue="all" />
                </div>
                )}
                {showStyle && (
                <div className="space-y-0.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">{fieldLabels.style}</label>
                  <SearchableSelect value={selectedDepartment} onValueChange={setSelectedDepartment} options={periodFilterOptions.departments} placeholder={`All ${fieldLabels.style}`} allLabel={`All ${fieldLabels.style}`} allValue="all" />
                </div>
                )}
                {showColor && (
                <div className="space-y-0.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">{fieldLabels.color}</label>
                  <SearchableSelect value={selectedColor} onValueChange={setSelectedColor} options={periodFilterOptions.colors} placeholder={`All ${fieldLabels.color}`} allLabel={`All ${fieldLabels.color}`} allValue="all" />
                </div>
                )}
                <div className="space-y-0.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Customer</label>
                  <SearchableSelect value={selectedCustomer} onValueChange={setSelectedCustomer} options={filterOptions.customers} placeholder="All Customers" allLabel="All Customers" allValue="all" />
                </div>
                <div className="space-y-0.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">User</label>
                  <SearchableSelect value={selectedUser} onValueChange={setSelectedUser} options={filterOptions.users} placeholder="All Users" allLabel="All Users" allValue="all" />
                </div>
              </div>
            )}

            {(selectedBrand !== "all" || selectedCategory !== "all" || selectedDepartment !== "all" || selectedColor !== "all" || selectedCustomer !== "all" || selectedUser !== "all") && (
              <p className="text-sm text-primary font-medium">Filters applied</p>
            )}
        </CardContent>
      </Card>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as ItemWiseTab)} className="flex min-h-0 flex-1 flex-col">
        <TabsList className="h-9 bg-slate-100 p-1 rounded-md shrink-0 w-fit print:hidden">
          <TabsTrigger value="itemwise" className="rounded text-sm font-semibold px-3 data-[state=active]:bg-white data-[state=active]:text-blue-700">Item-wise</TabsTrigger>
          <TabsTrigger value="customerwise" className="rounded text-sm font-semibold px-3 data-[state=active]:bg-white data-[state=active]:text-blue-700">Customer-wise</TabsTrigger>
          <TabsTrigger value="brandwise" className="rounded text-sm font-semibold px-3 data-[state=active]:bg-white data-[state=active]:text-blue-700">Brand-wise</TabsTrigger>
          <TabsTrigger value="saledetails" className="rounded text-sm font-semibold px-3 data-[state=active]:bg-white data-[state=active]:text-blue-700">Product Wise Sale</TabsTrigger>
          <TabsTrigger value="supplierwise" className="rounded text-sm font-semibold px-3 data-[state=active]:bg-white data-[state=active]:text-blue-700">Supplier-wise</TabsTrigger>
        </TabsList>

        <TabsContent value="itemwise" className="mt-2 flex-1 min-h-0 flex flex-col focus-visible:outline-none data-[state=inactive]:hidden">
          <Card className="rounded-lg border border-slate-200 shadow-sm flex-1 min-h-0 flex flex-col overflow-hidden print:border-0 print:shadow-none">
            <CardHeader className="py-2 px-3 shrink-0 border-b border-slate-100 bg-white">
              <CardTitle className="text-sm font-semibold text-slate-700">Item-wise Details ({filteredData.length.toLocaleString("en-IN")} items)</CardTitle>
            </CardHeader>
            <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
              <div className={SALES_TABLE_SCROLL}>
                <Table className="w-full min-w-max [&_td]:px-4 [&_th]:px-4">
                  <TableHeader className="sticky top-0 z-10">
                    <TableRow className={SALES_VASY_HEAD_ROW}>
                      <TableHead className={cn("w-[110px]", SALES_VASY_TH)}>Barcode</TableHead>
                      <TableHead className={cn("min-w-[180px]", SALES_VASY_TH)}>Product Name</TableHead>
                      {itemWiseCols.brand && <TableHead className={cn("w-[100px]", SALES_VASY_TH)}>{fieldLabels.brand}</TableHead>}
                      {itemWiseCols.category && <TableHead className={cn("w-[100px]", SALES_VASY_TH)}>{fieldLabels.category}</TableHead>}
                      {itemWiseCols.color && <TableHead className={cn("w-[90px]", SALES_VASY_TH)}>{fieldLabels.color}</TableHead>}
                      {itemWiseCols.size && <TableHead className={cn("w-[70px] text-center", SALES_VASY_TH)}>Size</TableHead>}
                      <TableHead className={cn("w-[90px] text-right", SALES_VASY_TH)}>Qty Sold</TableHead>
                      <TableHead className={cn("w-[90px] text-right", SALES_VASY_TH)}>Stock Qty</TableHead>
                      <TableHead className={cn("w-[120px] text-right", SALES_VASY_TH)}>Total Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      <TableRow>
                        <TableCell colSpan={itemWiseTotalColSpan} className="text-center py-4 text-muted-foreground">Loading...</TableCell>
                      </TableRow>
                    ) : filteredData.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={itemWiseTotalColSpan} className="h-24 text-center text-sm text-muted-foreground">No sales data found for the selected period</TableCell>
                      </TableRow>
                    ) : (() => {
                      const paginatedData = filteredData.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);
                      const rowMatches = (item: SaleItemData) =>
                        searchQuery.trim() &&
                        multiTokenMatch(
                          searchQuery,
                          item.product_name,
                          item.barcode,
                          item.brand,
                          item.category,
                          item.style,
                          item.color,
                          item.size,
                        );
                      return paginatedData.map((item, idx) => (
                            <TableRow
                              key={idx}
                              className={cn(
                                SALES_BODY_ROW,
                                rowMatches(item) && "bg-amber-50/80 dark:bg-amber-950/25 ring-1 ring-inset ring-amber-300/50",
                              )}
                            >
                              <TableCell className="font-mono text-sm">{highlightSearchText(item.barcode, searchQuery)}</TableCell>
                              <TableCell className={SALES_PRODUCT_CELL}>{highlightSearchText(item.product_name, searchQuery)}</TableCell>
                              {itemWiseCols.brand && (
                                <TableCell className={SALES_DETAIL_CELL}>{highlightSearchText(item.brand, searchQuery)}</TableCell>
                              )}
                              {itemWiseCols.category && (
                                <TableCell className={SALES_DETAIL_CELL}>{highlightSearchText(item.category, searchQuery)}</TableCell>
                              )}
                              {itemWiseCols.color && (
                                <TableCell className={SALES_DETAIL_CELL}>{highlightSearchText(item.color, searchQuery)}</TableCell>
                              )}
                              {itemWiseCols.size && (
                                <TableCell className={cn(SALES_DETAIL_CELL, "text-center")}>{highlightSearchText(item.size, searchQuery)}</TableCell>
                              )}
                              <TableCell className={SALES_QTY_CELL}>{item.total_qty.toLocaleString("en-IN")}</TableCell>
                              <TableCell className={SALES_QTY_CELL}>{item.stock_qty.toLocaleString("en-IN")}</TableCell>
                              <TableCell className={SALES_AMOUNT_CELL}>₹{rupees(item.total_amount)}</TableCell>
                            </TableRow>
                          ));
                    })()}
                  </TableBody>
                  {filteredData.length > 0 && (
                    <TableFooter className={SALES_VASY_FOOTER}>
                      <TableRow className="hover:bg-slate-100">
                        <TableCell colSpan={itemWiseLeadingColSpan} className="py-3 text-sm font-bold text-teal-700">Grand Total</TableCell>
                        <TableCell className={cn(SALES_QTY_CELL, "py-3 text-base font-bold")}>{itemWiseTotals.total_qty.toLocaleString()}</TableCell>
                        <TableCell className={cn(SALES_QTY_CELL, "py-3 text-base font-bold text-muted-foreground")}>{emptySalesPlaceholder()}</TableCell>
                        <TableCell className={cn(SALES_AMOUNT_CELL, "py-3 text-base font-bold")}>₹{rupees(itemWiseTotals.total_amount)}</TableCell>
                      </TableRow>
                    </TableFooter>
                  )}
                </Table>
              </div>
              {filteredData.length > ITEMS_PER_PAGE && (() => {
                const totalPages = Math.ceil(filteredData.length / ITEMS_PER_PAGE);
                const pageStart = (currentPage - 1) * ITEMS_PER_PAGE + 1;
                const pageEnd = Math.min(currentPage * ITEMS_PER_PAGE, filteredData.length);
                return (
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-white px-3 py-2 print:hidden">
                    <p className="text-sm tabular-nums text-slate-600">
                      Showing {pageStart.toLocaleString("en-IN")}–{pageEnd.toLocaleString("en-IN")} of {filteredData.length.toLocaleString("en-IN")}
                    </p>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" className="h-9 text-sm" onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1}>Previous</Button>
                      <span className="text-sm text-muted-foreground">Page {currentPage} of {totalPages}</span>
                      <Button variant="outline" size="sm" className="h-9 text-sm" onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages}>Next</Button>
                    </div>
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="customerwise" className="mt-2 flex-1 min-h-0 flex flex-col focus-visible:outline-none data-[state=inactive]:hidden">
          <Card className="rounded-lg border border-slate-200 shadow-sm flex-1 min-h-0 flex flex-col overflow-hidden">
            <CardHeader className="py-2 px-3 shrink-0 border-b border-slate-100 bg-white">
              <CardTitle className="text-sm font-semibold text-slate-700">Customer-wise Sale ({customerWiseData.length.toLocaleString("en-IN")} customers)</CardTitle>
            </CardHeader>
            <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
              <div className={SALES_TABLE_SCROLL}>
                <Table className="w-full min-w-max [&_td]:px-4 [&_th]:px-4">
                  <TableHeader className="sticky top-0 z-10">
                     <TableRow className={SALES_VASY_HEAD_ROW}>
                      <TableHead className={cn("w-14", SALES_VASY_TH)}>#</TableHead>
                      <TableHead className={SALES_VASY_TH}>Customer Name</TableHead>
                      <TableHead className={cn("w-[90px] text-center", SALES_VASY_TH)}>Items</TableHead>
                      <TableHead className={cn("w-[110px] text-right", SALES_VASY_TH)}>Total Qty</TableHead>
                      <TableHead className={cn("w-[130px] text-right", SALES_VASY_TH)}>Total Value (₹)</TableHead>
                      <TableHead className={cn("w-[130px] text-right", SALES_VASY_TH)}>Avg Item Value (₹)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                          Loading sales data...
                        </TableCell>
                      </TableRow>
                    ) : isError ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-8 text-destructive">
                          Failed to load data. Try a smaller date range.
                        </TableCell>
                      </TableRow>
                    ) : customerWiseData.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                          No sales data found for the selected period
                        </TableCell>
                      </TableRow>
                    ) : (
                      customerWiseData
                        .slice((customerPage - 1) * ITEMS_PER_PAGE, customerPage * ITEMS_PER_PAGE)
                        .map((row, index) => {
                          const globalIdx = (customerPage - 1) * ITEMS_PER_PAGE + index;
                          return (
                            <React.Fragment key={row.customer_name}>
                              <TableRow
                                className={cn(SALES_BODY_ROW, "cursor-pointer", globalIdx % 2 === 0 ? "" : "bg-muted/20")}
                                onClick={() => setExpandedCustomer(expandedCustomer === row.customer_name ? null : row.customer_name)}
                              >
                                <TableCell className="font-mono text-sm text-muted-foreground">{globalIdx + 1}</TableCell>
                                <TableCell className="text-sm font-semibold text-primary">
                                  <span className="mr-1 text-xs">{expandedCustomer === row.customer_name ? "▼" : "▶"}</span>
                                  {row.customer_name}
                                </TableCell>
                                <TableCell className="text-center text-sm font-semibold">{row.item_count}</TableCell>
                                <TableCell className={SALES_QTY_CELL}>{row.total_qty.toLocaleString("en-IN")}</TableCell>
                                <TableCell className={SALES_AMOUNT_CELL}>₹{Math.round(row.total_amount).toLocaleString("en-IN")}</TableCell>
                                <TableCell className="text-right text-sm font-semibold tabular-nums text-muted-foreground">₹{row.total_qty > 0 ? Math.round(row.total_amount / row.total_qty).toLocaleString("en-IN") : 0}</TableCell>
                              </TableRow>
                              {expandedCustomer === row.customer_name && (
                                <TableRow>
                                  <TableCell colSpan={6} className="p-0">
                                    <div className="bg-muted/20 border-y">
                                      <Table>
                                        <TableHeader>
                                          <TableRow className={SALES_VASY_HEAD_ROW}>
                                            <TableHead className={cn("w-14 pl-10", SALES_VASY_TH)}>#</TableHead>
                                            <TableHead className={cn("pl-10", SALES_VASY_TH)}>Product Name</TableHead>
                                            <TableHead className={cn("w-[90px] text-right", SALES_VASY_TH)}>Qty</TableHead>
                                            <TableHead className={cn("w-[120px] text-right", SALES_VASY_TH)}>Amount (₹)</TableHead>
                                          </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                          {row.productList.map((p, pi) => (
                                            <TableRow key={pi} className="hover:bg-muted/30">
                                              <TableCell className="pl-10 font-mono text-xs text-muted-foreground">{pi + 1}</TableCell>
                                              <TableCell className="pl-10 text-sm font-bold text-foreground">{p.product_name}</TableCell>
                                              <TableCell className={SALES_QTY_CELL}>{p.qty}</TableCell>
                                              <TableCell className={SALES_AMOUNT_CELL}>₹{Math.round(p.amount).toLocaleString("en-IN")}</TableCell>
                                            </TableRow>
                                          ))}
                                        </TableBody>
                                      </Table>
                                    </div>
                                  </TableCell>
                                </TableRow>
                              )}
                            </React.Fragment>
                          );
                        })
                    )}
                  </TableBody>
                  {customerWiseData.length > 0 && (
                    <TableFooter className={SALES_VASY_FOOTER}>
                      <TableRow className="hover:bg-slate-100">
                        <TableCell colSpan={2} className="py-3 text-sm font-bold text-teal-700">Grand Total</TableCell>
                        <TableCell className="py-3 text-center text-sm font-bold">{customerWiseData.reduce((s, r) => s + r.item_count, 0)}</TableCell>
                        <TableCell className="py-3 text-right text-sm font-bold tabular-nums">{customerWiseData.reduce((s, r) => s + r.total_qty, 0).toLocaleString()}</TableCell>
                        <TableCell className="py-3 text-right text-sm font-bold tabular-nums text-primary">₹{Math.round(customerWiseData.reduce((s, r) => s + r.total_amount, 0)).toLocaleString("en-IN")}</TableCell>
                        <TableCell className="py-3 text-right text-sm font-bold">-</TableCell>
                      </TableRow>
                    </TableFooter>
                  )}
                </Table>
              </div>
              {customerWiseData.length > ITEMS_PER_PAGE && (() => {
                const totalPages = Math.ceil(customerWiseData.length / ITEMS_PER_PAGE);
                const pageStart = (customerPage - 1) * ITEMS_PER_PAGE + 1;
                const pageEnd = Math.min(customerPage * ITEMS_PER_PAGE, customerWiseData.length);
                return (
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-white px-3 py-2 print:hidden">
                    <p className="text-sm tabular-nums text-slate-600">
                      Showing {pageStart.toLocaleString("en-IN")}–{pageEnd.toLocaleString("en-IN")} of {customerWiseData.length.toLocaleString("en-IN")} customers
                    </p>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" className="h-9 text-sm" onClick={() => setCustomerPage(p => Math.max(1, p - 1))} disabled={customerPage === 1}>Previous</Button>
                      <span className="text-sm text-muted-foreground">Page {customerPage} of {totalPages}</span>
                      <Button variant="outline" size="sm" className="h-9 text-sm" onClick={() => setCustomerPage(p => Math.min(totalPages, p + 1))} disabled={customerPage === totalPages}>Next</Button>
                    </div>
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="brandwise" className="mt-2 flex-1 min-h-0 flex flex-col focus-visible:outline-none data-[state=inactive]:hidden">
          <Card className="rounded-lg border border-slate-200 shadow-sm flex-1 min-h-0 flex flex-col overflow-hidden">
            <CardHeader className="py-2 px-3 shrink-0 border-b border-slate-100 bg-white">
              <CardTitle className="text-sm font-semibold text-slate-700">Brand-wise Sale by Customer ({brandWiseData.length.toLocaleString("en-IN")} rows)</CardTitle>
            </CardHeader>
            <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
              <div className={SALES_TABLE_SCROLL}>
                <Table className="w-full min-w-max [&_td]:px-4 [&_th]:px-4">
                  <TableHeader className="sticky top-0 z-10">
                     <TableRow className={SALES_VASY_HEAD_ROW}>
                      <TableHead className={SALES_VASY_TH}>Customer Name</TableHead>
                      <TableHead className={cn("w-[140px]", SALES_VASY_TH)}>Brand</TableHead>
                      <TableHead className={cn("w-[110px] text-right", SALES_VASY_TH)}>Total Qty</TableHead>
                      <TableHead className={cn("w-[130px] text-right", SALES_VASY_TH)}>Total Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">
                          Loading sales data...
                        </TableCell>
                      </TableRow>
                    ) : isError ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center py-8 text-destructive">
                          Failed to load data. Try a smaller date range.
                        </TableCell>
                      </TableRow>
                    ) : brandWiseData.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">
                          No sales data found for the selected period
                        </TableCell>
                      </TableRow>
                    ) : (() => {
                      const totalPages = Math.ceil(brandWiseData.length / ITEMS_PER_PAGE);
                      const pageData = brandWiseData.slice((brandPage - 1) * ITEMS_PER_PAGE, brandPage * ITEMS_PER_PAGE);
                      let lastCustomer = brandPage > 1 ? "" : "";
                      return (
                        <>
                          {pageData.map((item, idx) => {
                            const showCustomer = item.customer_name !== lastCustomer;
                            lastCustomer = item.customer_name;
                            return (
                              <TableRow key={idx} className={cn(SALES_BODY_ROW, showCustomer && idx > 0 && "border-t-2 border-border")}>
                                <TableCell className="text-sm font-semibold text-primary">
                                  {showCustomer ? item.customer_name : ""}
                                </TableCell>
                                <TableCell className={SALES_DETAIL_CELL}>{item.brand}</TableCell>
                                <TableCell className={SALES_QTY_CELL}>{item.total_qty.toLocaleString("en-IN")}</TableCell>
                                <TableCell className={SALES_AMOUNT_CELL}>₹{rupees(item.total_amount)}</TableCell>
                              </TableRow>
                            );
                          })}
                          {totalPages > 1 && (
                            <TableRow>
                              <TableCell colSpan={4}>
                                <div className="flex items-center justify-between py-2">
                                  <p className="text-sm text-muted-foreground">
                                    Showing {(brandPage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(brandPage * ITEMS_PER_PAGE, brandWiseData.length)} of {brandWiseData.length}
                                  </p>
                                  <div className="flex items-center gap-2">
                                    <Button variant="outline" size="sm" onClick={() => setBrandPage(p => Math.max(1, p - 1))} disabled={brandPage === 1}>Previous</Button>
                                    <span className="text-sm text-muted-foreground">Page {brandPage} of {totalPages}</span>
                                    <Button variant="outline" size="sm" onClick={() => setBrandPage(p => Math.min(totalPages, p + 1))} disabled={brandPage === totalPages}>Next</Button>
                                  </div>
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </>
                      );
                    })()}
                  </TableBody>
                  {brandWiseData.length > 0 && (
                    <TableFooter className={SALES_VASY_FOOTER}>
                      <TableRow className="hover:bg-slate-100">
                        <TableCell colSpan={2} className="py-3 text-sm font-bold text-teal-700">Grand Total</TableCell>
                        <TableCell className="py-3 text-right text-sm font-bold tabular-nums">
                          {brandWiseData.reduce((s, r) => s + r.total_qty, 0).toLocaleString()}
                        </TableCell>
                        <TableCell className="py-3 text-right text-sm font-bold tabular-nums text-primary">
                          ₹{rupees(brandWiseData.reduce((s, r) => s + r.total_amount, 0))}
                        </TableCell>
                      </TableRow>
                    </TableFooter>
                  )}
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Sale Details Tab */}
        <TabsContent value="saledetails" className="mt-2 flex-1 min-h-0 flex flex-col focus-visible:outline-none data-[state=inactive]:hidden">
          <Card className="rounded-lg border border-slate-200 shadow-sm flex-1 min-h-0 flex flex-col overflow-hidden">
            <CardHeader className="py-2 px-3 shrink-0 border-b border-slate-100 bg-white space-y-2">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                <CardTitle className="text-sm font-semibold text-slate-700">
                  {({ product_name: "Product Name", brand: fieldLabels.brand, category: fieldLabels.category, department: fieldLabels.style, barcode: "Barcode" })[saleDetailsGroupBy]} Wise Sale Details ({saleDetailsData.length.toLocaleString("en-IN")} rows)
                </CardTitle>
              </div>
              <div className="flex flex-col md:flex-row gap-2">
                <Select value={saleDetailsGroupBy} onValueChange={(v) => { setSaleDetailsGroupBy(v as any); setSaleDetailsPage(1); }}>
                  <SelectTrigger className="h-10 w-full md:w-48 border-slate-200 bg-slate-50 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="product_name">Product Name</SelectItem>
                    {showBrand && <SelectItem value="brand">{fieldLabels.brand}</SelectItem>}
                    {showCategory && <SelectItem value="category">{fieldLabels.category}</SelectItem>}
                    {showStyle && <SelectItem value="department">{fieldLabels.style}</SelectItem>}
                    <SelectItem value="barcode">Barcode</SelectItem>
                  </SelectContent>
                </Select>
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder={`Search ${({ product_name: "product name", brand: "brand", category: "category", department: "department", barcode: "barcode / product / brand" })[saleDetailsGroupBy]}...`}
                    value={saleDetailsSearch}
                    onChange={(e) => { setSaleDetailsSearch(e.target.value); setSaleDetailsPage(1); }}
                    className="h-10 pl-10 pr-9 no-uppercase border-slate-200 bg-slate-50 focus:bg-white text-sm"
                  />
                  {saleDetailsSearch && (
                    <button type="button" onClick={() => setSaleDetailsSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-muted">
                      <X className="h-4 w-4 text-muted-foreground" />
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-md bg-blue-50 px-3 py-2 border border-blue-100">
                  <p className="text-xs text-muted-foreground">Total Qty</p>
                  <p className="text-base font-bold tabular-nums">{saleDetailsTotals.total_qty.toLocaleString()}</p>
                </div>
                <div className="rounded-md bg-emerald-50 px-3 py-2 border border-emerald-100">
                  <p className="text-xs text-muted-foreground">Purchase Value</p>
                  <p className="text-base font-bold tabular-nums">₹{saleDetailsTotals.purchase_value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}</p>
                </div>
                <div className="rounded-md bg-amber-50 px-3 py-2 border border-amber-100">
                  <p className="text-xs text-muted-foreground">Sale Value</p>
                  <p className="text-base font-bold tabular-nums">₹{saleDetailsTotals.sale_value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}</p>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
              <div className={SALES_TABLE_SCROLL}>
                <Table className="w-full min-w-max [&_td]:px-4 [&_th]:px-4">
                  <TableHeader className="sticky top-0 z-10">
                     <TableRow className={SALES_VASY_HEAD_ROW}>
                      <TableHead className={cn("w-14", SALES_VASY_TH)}>Sr No</TableHead>
                      <TableHead className={SALES_VASY_TH}>{({ product_name: "Product Name", brand: "Brand", category: "Category", department: "Department", barcode: "Barcode" })[saleDetailsGroupBy]}</TableHead>
                      {saleDetailsGroupBy === "barcode" && (
                        <>
                          <TableHead className={SALES_VASY_TH}>Product</TableHead>
                          {saleDetailsBarcodeCols.brand && <TableHead className={SALES_VASY_TH}>Brand</TableHead>}
                          {saleDetailsBarcodeCols.size && <TableHead className={cn("w-[70px]", SALES_VASY_TH)}>Size</TableHead>}
                          {saleDetailsBarcodeCols.color && <TableHead className={cn("w-[90px]", SALES_VASY_TH)}>Color</TableHead>}
                        </>
                      )}
                      <TableHead className={cn("w-[90px] text-right", SALES_VASY_TH)}>Qty Sold</TableHead>
                      <TableHead className={cn("w-[130px] text-right", SALES_VASY_TH)}>Purchase Value</TableHead>
                      <TableHead className={cn("w-[120px] text-right", SALES_VASY_TH)}>Sales Value</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      <TableRow>
                        <TableCell colSpan={saleDetailsColSpan} className="text-center py-8 text-muted-foreground">Loading...</TableCell>
                      </TableRow>
                    ) : saleDetailsData.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={saleDetailsColSpan} className="text-center py-8 text-muted-foreground">No data found</TableCell>
                      </TableRow>
                    ) : (() => {
                      const totalPages = Math.ceil(saleDetailsData.length / SALE_DETAILS_PAGE_SIZE);
                      const pageData = saleDetailsData.slice((saleDetailsPage - 1) * SALE_DETAILS_PAGE_SIZE, saleDetailsPage * SALE_DETAILS_PAGE_SIZE);
                      return (
                        <>
                          {pageData.map((row, idx) => (
                            <TableRow key={row.key} className={SALES_BODY_ROW}>
                              <TableCell className="font-mono text-sm text-muted-foreground">{(saleDetailsPage - 1) * SALE_DETAILS_PAGE_SIZE + idx + 1}</TableCell>
                              <TableCell className="text-sm font-semibold text-primary">{displaySalesField(row.key)}</TableCell>
                              {saleDetailsGroupBy === "barcode" && (
                                <>
                                  <TableCell>{displaySalesField(row.product_name)}</TableCell>
                                  {saleDetailsBarcodeCols.brand && <TableCell>{displaySalesField(row.brand)}</TableCell>}
                                  {saleDetailsBarcodeCols.size && <TableCell>{displaySalesField(row.size)}</TableCell>}
                                  {saleDetailsBarcodeCols.color && <TableCell>{displaySalesField(row.color)}</TableCell>}
                                </>
                              )}
                              <TableCell className={SALES_QTY_CELL}>{row.total_qty}</TableCell>
                              <TableCell className={SALES_DETAIL_CELL + " text-right tabular-nums"}>{rupees(row.purchase_value)}</TableCell>
                              <TableCell className={SALES_AMOUNT_CELL}>{rupees(row.sale_value)}</TableCell>
                            </TableRow>
                          ))}
                          {totalPages > 1 && (
                            <TableRow>
                              <TableCell colSpan={saleDetailsColSpan}>
                                <div className="flex items-center justify-between py-2">
                                  <p className="text-sm text-muted-foreground">
                                    Showing {(saleDetailsPage - 1) * SALE_DETAILS_PAGE_SIZE + 1}–{Math.min(saleDetailsPage * SALE_DETAILS_PAGE_SIZE, saleDetailsData.length)} of {saleDetailsData.length}
                                  </p>
                                  <div className="flex items-center gap-2">
                                    <Button variant="outline" size="sm" onClick={() => setSaleDetailsPage(p => Math.max(1, p - 1))} disabled={saleDetailsPage === 1}>Previous</Button>
                                    <span className="text-sm text-muted-foreground">Page {saleDetailsPage} of {totalPages}</span>
                                    <Button variant="outline" size="sm" onClick={() => setSaleDetailsPage(p => Math.min(totalPages, p + 1))} disabled={saleDetailsPage === totalPages}>Next</Button>
                                  </div>
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </>
                      );
                    })()}
                  </TableBody>
                  {saleDetailsData.length > 0 && (
                    <TableFooter className={SALES_VASY_FOOTER}>
                      <TableRow className="hover:bg-slate-100">
                        <TableCell colSpan={saleDetailsFooterLeadingColSpan} className="py-3 text-sm font-bold text-teal-700">Grand Total</TableCell>
                        <TableCell className="py-3 text-right text-sm font-bold tabular-nums">{saleDetailsTotals.total_qty.toLocaleString()}</TableCell>
                        <TableCell className="py-3 text-right text-sm font-bold tabular-nums">{rupees(saleDetailsTotals.purchase_value)}</TableCell>
                        <TableCell className="py-3 text-right text-sm font-bold tabular-nums text-primary">₹{rupees(saleDetailsTotals.sale_value)}</TableCell>
                      </TableRow>
                    </TableFooter>
                  )}
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="supplierwise" className="mt-2 flex-1 min-h-0 flex flex-col focus-visible:outline-none data-[state=inactive]:hidden">
          <Card className="rounded-lg border border-slate-200 shadow-sm flex-1 min-h-0 flex flex-col overflow-hidden">
            <CardHeader className="py-2 px-3 shrink-0 border-b border-slate-100 bg-white space-y-2">
              <CardTitle className="text-sm font-semibold text-slate-700">
                Supplier-wise Sale ({supplierWiseData.length.toLocaleString("en-IN")} suppliers, {supplierTotals.products.toLocaleString("en-IN")} {supplierLevel === "product" ? "products" : "items"})
              </CardTitle>
              <div className="flex flex-col md:flex-row gap-2 print:hidden">
                <Select value={supplierLevel} onValueChange={(v) => setSupplierLevel(v as "product" | "variant")}>
                  <SelectTrigger className="h-10 w-full md:w-56 border-slate-200 bg-slate-50 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="product">Products (sizes together)</SelectItem>
                    <SelectItem value="variant">Barcode / size wise</SelectItem>
                  </SelectContent>
                </Select>
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search supplier..."
                    value={supplierSearch}
                    onChange={(e) => setSupplierSearch(e.target.value)}
                    className="h-10 pl-10 pr-9 no-uppercase border-slate-200 bg-slate-50 focus:bg-white text-sm"
                  />
                  {supplierSearch && (
                    <button type="button" onClick={() => setSupplierSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-muted">
                      <X className="h-4 w-4 text-muted-foreground" />
                    </button>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted-foreground print:hidden">
                Supplier = the supplier on the item's latest purchase bill. Tap a supplier to see its products, most sold first.
              </p>
            </CardHeader>
            <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
              {(() => {
                const detailCols = [
                  supplierProductCols.barcode && { key: "barcode" as const, label: "Barcode" },
                  supplierProductCols.brand && { key: "brand" as const, label: fieldLabels.brand },
                  supplierProductCols.category && { key: "category" as const, label: fieldLabels.category },
                  supplierProductCols.style && { key: "style" as const, label: fieldLabels.style },
                  supplierProductCols.color && { key: "color" as const, label: fieldLabels.color },
                  supplierProductCols.size && { key: "size" as const, label: "Size" },
                ].filter(Boolean) as { key: "barcode" | "brand" | "category" | "style" | "color" | "size"; label: string }[];
                const colSpan = 5 + detailCols.length;
                const loading = isLoading || isFetching || supplierLookupLoading || supplierLookupStale;
                return (
                  <div className={SALES_TABLE_SCROLL}>
                    <Table className="w-full min-w-max [&_td]:px-4 [&_th]:px-4">
                      <TableHeader className="sticky top-0 z-10">
                        <TableRow className={SALES_VASY_HEAD_ROW}>
                          <TableHead className={cn("w-14", SALES_VASY_TH)}>#</TableHead>
                          <TableHead className={SALES_VASY_TH}>Supplier / Product</TableHead>
                          {detailCols.map((c) => (
                            <TableHead key={c.key} className={SALES_VASY_TH}>{c.label}</TableHead>
                          ))}
                          <TableHead className={cn("w-[110px] text-right", SALES_VASY_TH)}>Qty Sold</TableHead>
                          <TableHead className={cn("w-[130px] text-right", SALES_VASY_TH)}>Sale Value (₹)</TableHead>
                          <TableHead className={cn("w-[90px] text-right", SALES_VASY_TH)}>Share %</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {loading && supplierWiseData.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={colSpan} className="text-center py-8 text-muted-foreground">
                              Loading supplier data...
                            </TableCell>
                          </TableRow>
                        ) : isError || supplierLookupError ? (
                          <TableRow>
                            <TableCell colSpan={colSpan} className="text-center py-8 text-destructive">
                              Failed to load data. Try a smaller date range.
                            </TableCell>
                          </TableRow>
                        ) : supplierWiseData.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={colSpan} className="text-center py-8 text-muted-foreground">
                              No sales data found for the selected period
                            </TableCell>
                          </TableRow>
                        ) : (
                          supplierWiseData.map((row, index) => {
                            const open = expandedSupplier === row.key;
                            const share = supplierTotals.total_amount > 0 ? (row.total_amount / supplierTotals.total_amount) * 100 : 0;
                            return (
                              <React.Fragment key={row.key}>
                                <TableRow
                                  className={cn(SALES_BODY_ROW, "cursor-pointer", index % 2 === 0 ? "" : "bg-muted/20")}
                                  onClick={() => setExpandedSupplier(open ? null : row.key)}
                                >
                                  <TableCell className="font-mono text-sm text-muted-foreground">{index + 1}</TableCell>
                                  <TableCell className="text-sm font-semibold text-primary">
                                    <span className="mr-1 text-xs print:hidden">{open ? "▼" : "▶"}</span>
                                    {row.supplier_name}
                                    <span className="ml-2 text-xs font-normal text-muted-foreground">({row.products.length})</span>
                                  </TableCell>
                                  {detailCols.map((c) => <TableCell key={c.key} />)}
                                  <TableCell className={SALES_QTY_CELL}>{row.total_qty.toLocaleString("en-IN")}</TableCell>
                                  <TableCell className={SALES_AMOUNT_CELL}>₹{Math.round(row.total_amount).toLocaleString("en-IN")}</TableCell>
                                  <TableCell className="text-right text-sm font-semibold tabular-nums text-muted-foreground">{share.toFixed(1)}%</TableCell>
                                </TableRow>
                                {row.products.map((p, pi) => (
                                  <TableRow key={p.key} className={cn("bg-muted/10 hover:bg-muted/30", open ? "" : "hidden print:table-row")}>
                                    <TableCell className="pl-8 font-mono text-xs text-muted-foreground">{pi + 1}</TableCell>
                                    <TableCell className="pl-8 text-sm font-bold text-foreground">{p.product_name}</TableCell>
                                    {detailCols.map((c) => (
                                      <TableCell key={c.key} className="text-sm">{displaySalesField(p[c.key])}</TableCell>
                                    ))}
                                    <TableCell className={SALES_QTY_CELL}>{p.qty.toLocaleString("en-IN")}</TableCell>
                                    <TableCell className={SALES_AMOUNT_CELL}>₹{Math.round(p.amount).toLocaleString("en-IN")}</TableCell>
                                    <TableCell className="text-right text-xs tabular-nums text-muted-foreground">
                                      {row.total_qty > 0 ? `${((p.qty / row.total_qty) * 100).toFixed(1)}% qty` : "-"}
                                    </TableCell>
                                  </TableRow>
                                ))}
                              </React.Fragment>
                            );
                          })
                        )}
                      </TableBody>
                      {supplierWiseData.length > 0 && (
                        <TableFooter className={SALES_VASY_FOOTER}>
                          <TableRow className="hover:bg-slate-100">
                            <TableCell colSpan={2 + detailCols.length} className="py-3 text-sm font-bold text-teal-700">Grand Total</TableCell>
                            <TableCell className="py-3 text-right text-sm font-bold tabular-nums">{supplierTotals.total_qty.toLocaleString("en-IN")}</TableCell>
                            <TableCell className="py-3 text-right text-sm font-bold tabular-nums text-primary">₹{Math.round(supplierTotals.total_amount).toLocaleString("en-IN")}</TableCell>
                            <TableCell className="py-3 text-right text-sm font-bold">100%</TableCell>
                          </TableRow>
                        </TableFooter>
                      )}
                    </Table>
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      </div>
    </div>
  );
}
