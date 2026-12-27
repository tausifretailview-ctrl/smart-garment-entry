import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import {
  getEffectiveUnitSalePrice,
  getGarmentSlabPrice,
  resolveGarmentGstForLine,
  type GarmentGstRuleSettings,
} from "@/utils/gstRules";
import { useState, useEffect, useMemo, useCallback } from "react";
import { SaleOrderHistoryDialog } from "@/components/SaleOrderHistoryDialog";
import { useIsRestoring, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSettings } from "@/hooks/useSettings";
import { isNegativeStockSaleAllowed } from "@/utils/negativeStockSale";
import { useOrganization } from "@/contexts/OrganizationContext";
import { Card, CardHeader, CardContent, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

import { Search, Edit, ChevronDown, ChevronUp, Trash2, Loader2, ClipboardList, ArrowRight, Plus, CheckCircle, AlertTriangle, Printer, Clock, Package, IndianRupee, MessageCircle, CalendarIcon, Download, FileDown, PauseCircle } from "lucide-react";
import { useContextMenu, useIsDesktop } from "@/hooks/useContextMenu";
import { DesktopContextMenu, ContextMenuItem } from "@/components/DesktopContextMenu";
import { ListTableSkeleton } from "@/components/skeletons/ListPageSkeleton";
import { useQuietRefreshActive } from "@/components/QuietRefreshBar";
import { useWhatsAppTemplates } from "@/hooks/useWhatsAppTemplates";
import { format } from "date-fns";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  SALE_ORDER_STAGE_BADGE,
  SALE_ORDER_STAGE_HELP_ORDER,
  saleOrderStage,
  type SaleOrderStageRow,
} from "@/lib/data/saleOrderStage";
import { useAuth } from "@/contexts/AuthContext";
import { markSaleOrdersSeen } from "@/lib/data/newSaleOrders";
import { dispatchStatusLabel } from "@/lib/data/saleOrderDispatch";
import {
  readSaleOrderAcceptance,
  SALE_ORDER_ACCEPTANCE_OPTIONS,
  saleOrderAcceptanceLabel,
  setSaleOrderAcceptance,
  type SaleOrderAcceptance,
  type SaleOrderAcceptanceDb,
} from "@/lib/data/saleOrderAcceptance";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { useSoftDelete } from "@/hooks/useSoftDelete";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { FileText, PackageSearch, X } from "lucide-react";
import { useIndustrialMode } from "@/hooks/useIndustrialMode";
import { SaleOrderPendingItemsDialog } from "@/components/sales/SaleOrderPendingItemsDialog";
import { useDraftSave } from "@/hooks/useDraftSave";
import { formatDistanceToNow } from "date-fns";
import { useOpenCustomerAccount } from "@/hooks/useOpenCustomerAccount";
import { isDashboardFilterRestoring, useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import { restoreDashboardFilters } from "@/lib/dashboardFilterPersistence";
import {
  fetchSaleOrderCustomerOptions,
  fetchSaleOrderDashboardStats,
  fetchSaleOrderHoldCount,
  SALE_ORDER_HOLD_FILTER,
  fetchSaleOrderLineItems,
  fetchSaleOrderListPage,
  fetchSaleOrderStaff,
  fetchSaleOrderWithItems,
  saleOrderSalesmanName,
  saleOrderSalesmanOptions,
  SALE_ORDER_LIST_PAGE_SIZE,
  sumSaleOrderItemQtys,
  type SaleOrderListFilters,
} from "@/utils/saleOrderListQueries";
import {
  isSaleOrderDashboardThisMonthRange,
  resolveSaleOrderDashboardDates,
  SALE_ORDER_DASHBOARD_PERIOD_CUSTOM,
  SALE_ORDER_DASHBOARD_PERIOD_THIS_MONTH,
  saleOrderDashboardThisMonthRange,
  type SaleOrderDashboardPeriodFilter,
} from "@/utils/saleOrderDashboardDates";
import { sizeMatrixKey } from "@/utils/sizeSort";
import { fetchInvoicedSaleNumbers } from "@/lib/saleOrderInvoiceLink";
import {
  aggregateArticleStock,
  articleCodeKey,
  articleSizeStockList,
} from "@/utils/sizeWiseStockLookup";
import { useTabCacheLayout } from "@/contexts/TabCacheLayoutContext";
import { useSharedAppShell } from "@/contexts/SharedAppShellContext";
import { onWheelScrollContainer } from "@/lib/scrollWheel";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { postSaleJournalInBackground } from "@/utils/accounting/journalService";
import { saveSaleHeaderAndLines } from "@/lib/data/saveSaleHeaderAndLines";
import { isAtomicBillSaveEnabled } from "@/lib/saveSaleAtomic";
import {
  CONVERTIBLE_SALE_ORDER_STATUSES,
  claimSaleOrderLines,
  fetchOrderForConversion,
  planSaleOrderConversion,
  releaseSaleOrderLines,
  linkBillToOrderLines,
  convertedFromNote,
  mergeOrdersProblem,
  overStockLine,
  shareStockAcrossLines,
  type ConversionPlan,
  type OrderLineClaim,
} from "@/lib/data/saleOrderConversion";
import { mergeSaleOrders } from "@/lib/data/saleOrderMergeOrders";
import { PrintSaleOrderDialog, type ConversionItem } from "@/components/sale-order/PrintSaleOrderDialog";
import { linePendingQty, orderHasBilledAndPending, type SaleOrderPrintLine, type SaleOrderPrintPart } from "@/lib/saleOrderPrintPart";

/** A Convert dialog line: which order it is from, and the key its stock is shared under. */
type OrderConversionItem = ConversionItem & { order_id: string; order_number: string; stockKey: string };


// Order list grid: thin column + row lines, compact rows, columns only as wide as their content.
const SO_TH =
  "h-9 border-r border-slate-600 px-2.5 py-0 text-[13px] font-bold uppercase tracking-wide text-white whitespace-nowrap last:border-r-0";
const SO_TD =
  "border-b border-r border-slate-200 px-2.5 py-1 align-middle text-[15px] last:border-r-0";
const formatOrderAmount = (value: number | null | undefined) =>
  `₹${Number(value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function SaleOrderDashboard() {
  const { toast } = useToast();
  const { orgNavigate: navigate } = useOrgNavigation();
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const industrialMode = useIndustrialMode();
  const [showPendingItems, setShowPendingItems] = useState(false);

  const isDesktop = useIsDesktop();
  const rowContextMenu = useContextMenu<any>();
  const { hasSpecialPermission, hasMenuAccess, isAdmin: isAdminPermissions } = useUserPermissions();
  // Delete right: same "Delete Records" special permission as the other dashboards.
  const canDeleteSaleOrder = hasSpecialPermission("delete_records");

  const getOrderContextMenuItems = (order: any): ContextMenuItem[] => [
    {
      label: "Print",
      icon: Printer,
      onClick: () => {
        void handlePrintOrder(order);
      },
    },
    {
      label: "Download PDF",
      icon: FileDown,
      onClick: () => {
        void handleDownloadOrderPdf(order);
      },
    },
    {
      label: "Print Available Stock",
      icon: Package,
      onClick: () => {
        void handlePrintAvailableStock(order);
      },
      hidden: order.status === "confirmed" || order.status === "invoiced",
    },
    {
      label: "Edit",
      icon: Edit,
      onClick: () => {
        void handleEditOrder(order);
      },
    },
    {
      label: "Convert to Sale Bill",
      icon: ArrowRight,
      onClick: () => void handleOpenConversion([order]),
      hidden: order.status === "confirmed" || order.status === "invoiced",
    },
    { label: "", separator: true, onClick: () => {} },
    {
      label: "Delete",
      icon: Trash2,
      onClick: () => handleDeleteClick(order),
      destructive: true,
      disabled: !canDeleteSaleOrder,
    },
  ];

  const handleRowContextMenu = (e: React.MouseEvent, order: any) => {
    if (!isDesktop) return;
    rowContextMenu.openMenu(e, order);
  };

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [customerFilter, setCustomerFilter] = useState<string>("all");
  // Salesman filter (Dec 2026): staff id from the Salesman drop-down, or "all".
  const [salesmanFilter, setSalesmanFilter] = useState<string>("all");
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [orderToDelete, setOrderToDelete] = useState<any>(null);
  // History window from the Order No (Dec 2026).
  const [historyOrderId, setHistoryOrderId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const queryClient = useQueryClient();
  const [expandedLineItems, setExpandedLineItems] = useState<Record<string, any[]>>({});
  const [expandedLoadingIds, setExpandedLoadingIds] = useState<Set<string>>(new Set());
  const [rowActionLoadingId, setRowActionLoadingId] = useState<string | null>(null);
  
  // Conversion dialog state
  const [showConversionDialog, setShowConversionDialog] = useState(false);
  const [conversionLoading, setConversionLoading] = useState(false);
  // One order, or several of one customer merged into one bill (Dec 2026). Oldest first.
  const [conversionOrders, setConversionOrders] = useState<any[]>([]);
  const selectedOrder = conversionOrders[0] ?? null;
  const [conversionItems, setConversionItems] = useState<OrderConversionItem[]>([]);
  const [mergeIds, setMergeIds] = useState<Set<string>>(new Set());
  const [mergeOrdersById, setMergeOrdersById] = useState<Record<string, any>>({});
  const [isConverting, setIsConverting] = useState(false);
  const [convertStep, setConvertStep] = useState("");
  const [orderToPrint, setOrderToPrint] = useState<{
    order: any;
    mode: "order" | "available-stock";
    part?: SaleOrderPrintPart;
    conversionItems?: ConversionItem[];
    printedAt?: Date;
  } | null>(null);
  // Partly billed order: Print / Download PDF first asks which items (all, pending/short, billed).
  const [printPartChoice, setPrintPartChoice] = useState<{ order: { order_number?: string; sale_order_items?: SaleOrderPrintLine[] } } | null>(null);
  // Expanded rows showing only the short (pending) lines.
  const [shortOnlyRows, setShortOnlyRows] = useState<Set<string>>(new Set());
  const inTabCache = useTabCacheLayout();
  const sharedShell = useSharedAppShell();
  const { formatSaleOrderMessage } = useWhatsAppTemplates();
  const [fromDate, setFromDate] = useState<Date>(() => saleOrderDashboardThisMonthRange().fromDate);
  const [toDate, setToDate] = useState<Date>(() => saleOrderDashboardThisMonthRange().toDate);
  const [periodFilter, setPeriodFilter] = useState<SaleOrderDashboardPeriodFilter>(
    SALE_ORDER_DASHBOARD_PERIOD_THIS_MONTH,
  );

  const saleOrderFilterSnapshot = useMemo(
    () => ({
      searchQuery,
      statusFilter,
      customerFilter,
      salesmanFilter,
      fromDate,
      toDate,
      periodFilter,
      currentPage,
    }),
    [searchQuery, statusFilter, customerFilter, salesmanFilter, fromDate, toDate, periodFilter, currentPage],
  );

  const { filtersReady } = useDashboardFilterPersistence(
    "sale-order-dashboard",
    currentOrganization?.id,
    saleOrderFilterSnapshot,
    (saved) => {
      restoreDashboardFilters(saved, {
        strings: [
          ["searchQuery", setSearchQuery],
          ["statusFilter", setStatusFilter],
          ["customerFilter", setCustomerFilter],
          ["salesmanFilter", setSalesmanFilter],
        ],
        numbers: [["currentPage", setCurrentPage]],
      });
      const restoredDates = resolveSaleOrderDashboardDates(saved);
      setFromDate(restoredDates.fromDate);
      setToDate(restoredDates.toDate);
      setPeriodFilter(restoredDates.periodFilter);
    },
  );

  const applyThisMonthFilter = useCallback(() => {
    const { fromDate: from, toDate: to } = saleOrderDashboardThisMonthRange();
    setFromDate(from);
    setToDate(to);
    setPeriodFilter(SALE_ORDER_DASHBOARD_PERIOD_THIS_MONTH);
  }, []);

  const onFromDateSelect = useCallback((next: Date | undefined) => {
    if (!next) return;
    setFromDate(next);
    setPeriodFilter(
      isSaleOrderDashboardThisMonthRange(next, toDate)
        ? SALE_ORDER_DASHBOARD_PERIOD_THIS_MONTH
        : SALE_ORDER_DASHBOARD_PERIOD_CUSTOM,
    );
  }, [toDate]);

  const onToDateSelect = useCallback((next: Date | undefined) => {
    if (!next) return;
    setToDate(next);
    setPeriodFilter(
      isSaleOrderDashboardThisMonthRange(fromDate, next)
        ? SALE_ORDER_DASHBOARD_PERIOD_THIS_MONTH
        : SALE_ORDER_DASHBOARD_PERIOD_CUSTOM,
    );
  }, [fromDate]);

  const [acceptanceSaving, setAcceptanceSaving] = useState<string | null>(null);
  
  // Draft save hook
  const { hasDraft, draftData, deleteDraft, lastSaved } = useDraftSave('sale_order');
  const openCustomerAccount = useOpenCustomerAccount();

  const calculateLineTotal = (item: ConversionItem, taxType: string) => {
    const gross = (item.unit_price || 0) * (item.convert_qty || 0);
    const discountPercent = item.discount_percent || 0;
    const discAmount = discountPercent > 0
      ? (gross * discountPercent) / 100
      : 0;
    const afterDisc = gross - discAmount;

    if (taxType === "exclusive") {
      return afterDisc + (afterDisc * (item.gst_percent || 0) / 100);
    }
    return afterDisc;
  };

  // Fetch settings for print (centralized, cached 5min)
  const { data: settings } = useSettings();
  // Settings > Sale "Allow Sale Without Stock": Convert to Sale Bill may bill the full pending
  // qty and the stock goes negative (Dec 2026, ARK COLLECTION: bill 948 of 948, not 945).
  const allowNegativeStock = isNegativeStockSaleAllowed((settings as { sale_settings?: unknown } | null)?.sale_settings);

  // Wait until typing pauses before querying: each keystroke used to run a new
  // list fetch with an exact row count.
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState(searchQuery);
  useEffect(() => {
    if (searchQuery === debouncedSearchQuery) return;
    const timer = window.setTimeout(() => setDebouncedSearchQuery(searchQuery), 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery, debouncedSearchQuery]);

  // Staff list: names the salesman of each order and fills the Salesman filter.
  const { data: saleOrderStaff = [], isFetched: staffFetched } = useQuery({
    queryKey: ["employees", "sale-order-salesmen", currentOrganization?.id],
    queryFn: () => fetchSaleOrderStaff(currentOrganization!.id),
    enabled: !!currentOrganization?.id,
    staleTime: 5 * 60_000,
  });
  const salesmanOptions = useMemo(() => saleOrderSalesmanOptions(saleOrderStaff), [saleOrderStaff]);
  const selectedSalesmanOption = useMemo(
    () => salesmanOptions.find((o) => o.key === salesmanFilter),
    [salesmanOptions, salesmanFilter],
  );

  const listFilters = useMemo<SaleOrderListFilters>(
    () => ({
      searchQuery: debouncedSearchQuery,
      statusFilter,
      customerFilter,
      salesmanFilter,
      salesmanOptions: selectedSalesmanOption ? [selectedSalesmanOption] : undefined,
      fromDate,
      toDate,
    }),
    [debouncedSearchQuery, statusFilter, customerFilter, salesmanFilter, selectedSalesmanOption, fromDate, toDate],
  );

  useEffect(() => {
    if (isDashboardFilterRestoring()) return;
    setCurrentPage(1);
  }, [searchQuery, statusFilter, customerFilter, salesmanFilter, fromDate, toDate]);

  const invalidateSaleOrderQueries = useCallback(() => {
    const orgId = currentOrganization?.id;
    if (!orgId) return;
    void queryClient.invalidateQueries({ queryKey: ["sale-orders-list", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["sale-orders-stats", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["sale-order-customers", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["sale-order-pending-items", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["sale-orders-hold-count", orgId] });
  }, [currentOrganization?.id, queryClient]);

  // Hold card: orders put on Hold from the acceptance drop-down (hidden before SQL 75).
  const { data: holdCount } = useQuery({
    queryKey: ["sale-orders-hold-count", currentOrganization?.id],
    enabled: !!currentOrganization?.id,
    staleTime: 30_000,
    queryFn: () => fetchSaleOrderHoldCount(currentOrganization!.id),
  });

  const {
    data: listPageData,
    isLoading,
    dataUpdatedAt: listUpdatedAt,
  } = useQuery({
    queryKey: ["sale-orders-list", currentOrganization?.id, listFilters, currentPage],
    queryFn: () =>
      fetchSaleOrderListPage(
        currentOrganization!.id,
        listFilters,
        currentPage,
        SALE_ORDER_LIST_PAGE_SIZE,
      ),
    // A saved Salesman filter needs the staff list to know that person's login.
    enabled: !!currentOrganization?.id && filtersReady && (salesmanFilter === "all" || staffFetched),
    placeholderData: (previous) => previous,
  });

  // Menu badge of new orders (like missed calls): cleared while this screen is on show — when
  // it opens, when a kept-open window tab comes back to the front, and when the list reloads.
  // A hidden window tab reads as "restoring" (HiddenTabQueryPause).
  const tabHidden = useIsRestoring();
  useEffect(() => {
    if (!tabHidden && currentOrganization?.id && user?.id && listUpdatedAt > 0) {
      markSaleOrdersSeen(currentOrganization.id, user.id);
    }
  }, [tabHidden, currentOrganization?.id, user?.id, listUpdatedAt]);

  const listQuietRefreshing = useQuietRefreshActive([
    "sale-orders-list",
    currentOrganization?.id,
    listFilters,
    currentPage,
  ]);

  const {
    data: statsData,
    isLoading: statsLoading,
    isError: statsError,
    error: statsQueryError,
  } = useQuery({
    queryKey: ["sale-orders-stats", currentOrganization?.id],
    queryFn: () => fetchSaleOrderDashboardStats(currentOrganization!.id),
    enabled: !!currentOrganization?.id,
    staleTime: 60_000,
    retry: (failureCount, error) => {
      const code = (error as { code?: string })?.code;
      if (code === "PGRST202" || code === "42883") return false;
      return failureCount < 2;
    },
  });

  useEffect(() => {
    if (!statsError || !statsQueryError) return;
    const code = (statsQueryError as { code?: string })?.code;
    const missingRpc = code === "PGRST202" || code === "42883";
    toast({
      title: "Dashboard stats unavailable",
      description: missingRpc
        ? "Run docs/deploy-get_sale_order_dashboard_stats.sql in Supabase SQL Editor, then refresh."
        : statsQueryError instanceof Error
          ? statsQueryError.message
          : "Could not load sale order summary.",
      variant: "destructive",
    });
  }, [statsError, statsQueryError, toast]);

  const { data: uniqueCustomers = [] } = useQuery({
    queryKey: ["sale-order-customers", currentOrganization?.id],
    queryFn: () => fetchSaleOrderCustomerOptions(currentOrganization!.id),
    // Stagger after KPI stats to avoid two heavy all-time scans hitting statement_timeout together.
    enabled: !!currentOrganization?.id && (!statsLoading || statsError),
    staleTime: 5 * 60_000,
  });

  const paginatedOrders = listPageData?.rows ?? [];
  // Bill numbers of orders invoiced by hand (Sale Bill → Sale Order No.); empty before SQL 56.
  const invoicedOrderIds = useMemo(
    () =>
      (paginatedOrders as unknown as Array<{ id: string; status?: string }>)
        .filter((o) => o.status === "invoiced")
        .map((o) => o.id),
    [paginatedOrders],
  );
  const { data: invoicedBillNumbers = {} } = useQuery({
    queryKey: ["sale-orders-invoiced-bills", currentOrganization?.id, invoicedOrderIds],
    enabled: invoicedOrderIds.length > 0,
    staleTime: 60_000,
    queryFn: () => fetchInvoicedSaleNumbers(supabase, invoicedOrderIds),
  });
  const totalCount = listPageData?.totalCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / SALE_ORDER_LIST_PAGE_SIZE));

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const handleWhatsAppShare = async (order: any) => {
    if (!order.customer_phone) {
      toast({ title: "Error", description: "Customer phone number not available", variant: "destructive" });
      return;
    }

    setRowActionLoadingId(order.id);
    try {
      const fullOrder = await fetchSaleOrderWithItems(order.id);
      if (!fullOrder) throw new Error("Order not found");

    // Build itemized list with color
    const itemLines = (fullOrder.sale_order_items || [])
      .filter((item: any) => !item.deleted_at)
      .map((item: any) => {
        const colorPart = item.color ? ` - ${item.color}` : '';
        return `• ${item.product_name}${colorPart} (${item.size}) x ${item.order_qty} = ₹${Number(item.line_total).toLocaleString('en-IN')}`;
      })
      .join('\n');

    const message = formatSaleOrderMessage({
      order_number: order.order_number,
      customer_name: order.customer_name,
      customer_phone: order.customer_phone,
      order_date: order.order_date,
      net_amount: order.net_amount,
      status: order.status,
      expected_delivery_date: order.expected_delivery_date,
    }, itemLines);

    // Copy to clipboard with improved UX
    const isMac = navigator.platform?.toUpperCase().indexOf("MAC") >= 0;
    const shortcut = isMac ? "Cmd+V" : "Ctrl+V";
    
    navigator.clipboard.writeText(message).then(() => {
      toast({ title: "WhatsApp", description: `✓ Message copied! Paste with ${shortcut} if it doesn't auto-fill` });
    });

    // Open WhatsApp
    const phone = order.customer_phone.replace(/\D/g, '');
    const whatsappUrl = `https://wa.me/91${phone}?text=${encodeURIComponent(message)}`;
    
    setTimeout(() => {
      window.open(whatsappUrl, '_blank');
    }, 300);
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Could not load order items", variant: "destructive" });
    } finally {
      setRowActionLoadingId(null);
    }
  };

  // Fetch current stock for conversion
  const fetchStockForConversion = async (order: any) => {
    const lineItems = (order.sale_order_items || []).filter(
      (item: any) => !item.deleted_at,
    );
    const variantIds: string[] = [
      ...new Set(
        (lineItems as any[])
          .map((item: any) => item.variant_id)
          .filter((id: unknown): id is string => typeof id === "string" && id.length > 0),
      ),
    ];

    let variantMap = new Map<string, { id: string; color?: string | null; stock_qty?: number | null }>();
    if (variantIds.length > 0 && currentOrganization?.id) {
      const orgId = currentOrganization.id;
      const variants = await fetchInIdBatches<{ id: string; color: string | null; stock_qty: number | null }>(
        variantIds,
        (batch) =>
          supabase
            .from("product_variants")
            .select("id, color, stock_qty")
            .eq("organization_id", orgId)
            .in("id", batch)
            .order("id"),
      );
      variantMap = new Map(variants.map((v) => [v.id, v]));
    }

    // Same product+colour+size can exist as several variant rows (separate barcodes /
    // purchase batches). The printed "stock" must be the total on hand, not just the
    // one row the order line happens to be bound to.
    const productIds: string[] = [
      ...new Set(
        (lineItems as any[])
          .map((item: any) => item.product_id)
          .filter((id: unknown): id is string => typeof id === "string" && id.length > 0),
      ),
    ];
    // Size-wise Stock Report groups name + brand + colour + style and sums stock_qty
    // across barcodes / re-created product rows. The pick list must use that same map.
    type ProductMeta = { product_name: string; brand: string; style: string };
    const productMeta = new Map<string, ProductMeta>();
    let sizeWiseByGroup = new Map<string, Map<string, number>>();
    if (productIds.length > 0 && currentOrganization?.id) {
      const orgId = currentOrganization.id;
      // Dec 2026 (KS FOOTWEAR SO/26-27/2299): these reads used to stop at the server's
      // 1,000-row cap. A big order's article families have more size rows than that, so
      // the rest were silently dropped and the pick list printed less stock (or 0) than
      // the shop had. Every read below now pages through all rows.
      type ProductRow = { id: string; product_name: string | null; brand: string | null; style: string | null };
      const baseProducts = await fetchInIdBatches<ProductRow>(productIds, (batch) =>
        supabase.from("products").select("id, product_name, brand, style").in("id", batch).order("id"),
      );
      for (const p of baseProducts) {
        productMeta.set(p.id, {
          product_name: p.product_name || "",
          brand: p.brand || "",
          style: p.style || "",
        });
      }
      const names = [...new Set(baseProducts.map((p) => p.product_name).filter(Boolean))] as string[];

      // Same article can live on several product rows with different styles or a
      // suffixed name (PUL228 / PUL228-PUL-RLX-LD). Match on article code + brand only.
      const familyKey = (p: { product_name?: string | null; brand?: string | null }) =>
        `${articleCodeKey(p.product_name)}|${(p.brand || "").trim().toUpperCase()}`;
      const orderedFamilies = new Set(baseProducts.map(familyKey));

      let expandedIds = productIds;
      const codes = [...new Set(names.map((n) => articleCodeKey(n)).filter(Boolean))];
      if (codes.length > 0) {
        // Codes in groups so a long order does not make one over-long request URL.
        const sameName: ProductRow[] = [];
        for (let i = 0; i < codes.length; i += 40) {
          const codeBatch = codes.slice(i, i + 40);
          const rows = await fetchAllRows<ProductRow>(() =>
            supabase
              .from("products")
              .select("id, product_name, brand, style")
              .eq("organization_id", orgId)
              .is("deleted_at", null)
              .or(codeBatch.map((c) => `product_name.ilike.${pgFilterValue(`${c}%`)}`).join(","))
              .order("id"),
          );
          sameName.push(...rows);
        }
        const siblingsOfFamily = sameName.filter((p) => orderedFamilies.has(familyKey(p)));
        for (const p of siblingsOfFamily) {
          productMeta.set(p.id, {
            product_name: p.product_name || "",
            brand: p.brand || "",
            style: p.style || "",
          });
        }
        expandedIds = [...new Set([...productIds, ...siblingsOfFamily.map((p) => p.id)])];
      }

      const siblings = await fetchInIdBatches<{ product_id: string; color: string | null; size: string | null; stock_qty: number | null }>(
        expandedIds,
        (batch) =>
          supabase
            .from("product_variants")
            .select("id, product_id, color, size, stock_qty")
            .eq("organization_id", orgId)
            .in("product_id", batch)
            .is("deleted_at", null)
            .eq("active", true)
            .order("id"),
      );
      sizeWiseByGroup = aggregateArticleStock(
        siblings.map((v) => {
          const meta = productMeta.get(v.product_id);
          return {
            product_name: meta?.product_name,
            brand: meta?.brand,
            color: v.color,
            style: meta?.style,
            size: v.size,
            stock_qty: v.stock_qty,
          };
        }),
      );
    }

    const items: ConversionItem[] = lineItems
      .filter((item: any) => Number(item.pending_qty) > 0)
      .map((item: any) => {
        const variantMeta = item.variant_id ? variantMap.get(item.variant_id) : undefined;
        const meta = productMeta.get(item.product_id);
        const article = meta?.product_name || item.product_name || "";
        const brand = meta?.brand || "";
        const style = meta?.style || "";
        const color = item.color || variantMeta?.color || "";
        const sizeStock = articleSizeStockList(sizeWiseByGroup, article, brand, color);
        const sizeKey = sizeMatrixKey(item.size);
        const groupOnHand =
          sizeStock.find((s) => s.size === sizeKey)?.qty ?? 0;
        // Prefer family on-hand (same article/brand/colour across duplicate masters
        // and barcodes). Bound variant alone is often 0 when stock was received on
        // a sibling product row — that produced blank pick-list dashes.
        const boundStockQty = Number(variantMeta?.stock_qty) || 0;
        const totalStockQty = Math.max(boundStockQty, groupOnHand);
        const pendingQty = Number(item.pending_qty) || 0;
        const maxConvert = allowNegativeStock ? pendingQty : Math.min(pendingQty, totalStockQty);
        return {
          id: item.id,
          product_name: item.product_name,
          size: item.size,
          order_qty: Number(item.order_qty) || 0,
          pending_qty: pendingQty,
          stock_qty: totalStockQty,
          total_stock_qty: totalStockQty,
          size_stock: sizeStock,
          convert_qty: maxConvert,
          selected: maxConvert > 0,
          variant_id: item.variant_id,
          product_id: item.product_id,
          unit_price: item.unit_price,
          mrp: item.mrp,
          discount_percent: item.discount_percent,
          gst_percent: item.gst_percent,
          barcode: item.barcode,
          color: color || null,
          brand,
          style,
          uom: item.uom || "NOS",
          hsn_code: item.hsn_code,
        };
      });

    return items;
  };

  const handleOpenConversion = async (orders: any[]) => {
    if (orders.length === 0) return;
    setRowActionLoadingId(orders.length === 1 ? orders[0].id : null);
    setConversionOrders(orders);
    setConversionItems([]);
    setConversionLoading(true);
    setShowConversionDialog(true);
    try {
      const fullOrders = await Promise.all(orders.map((o) => fetchSaleOrderWithItems(o.id)));
      if (fullOrders.some((o) => !o)) throw new Error("Order not found");
      // Oldest order first: it gets the stock first when two orders ask for the same item.
      const sorted = [...(fullOrders as any[])].sort(
        (a, b) => String(a.order_date ?? "").localeCompare(String(b.order_date ?? "")) || String(a.order_number ?? "").localeCompare(String(b.order_number ?? ""), undefined, { numeric: true }),
      );
      const problem = sorted.length > 1 ? mergeOrdersProblem(sorted) : null;
      if (problem) throw new Error(problem);
      const orderOfLine = new Map<string, any>();
      for (const o of sorted) for (const it of o.sale_order_items || []) orderOfLine.set(it.id, o);
      const items = await fetchStockForConversion({
        ...sorted[0],
        sale_order_items: sorted.flatMap((o) => o.sale_order_items || []),
      });
      const tagged = items.map((it) => {
        const o = orderOfLine.get(it.id);
        return {
          ...it,
          order_id: o?.id ?? "",
          order_number: o?.order_number ?? "",
          stockKey: `${it.product_id}|${String(it.color ?? "").trim().toLowerCase()}|${sizeMatrixKey(it.size)}`,
        };
      });
      setConversionItems(sorted.length > 1 ? shareStockAcrossLines(tagged, allowNegativeStock) : tagged);
      setConversionOrders(sorted);
    } catch (error: any) {
      setShowConversionDialog(false);
      toast({ title: "Error", description: error.message || "Could not load order", variant: "destructive" });
    } finally {
      setConversionLoading(false);
      setRowActionLoadingId(null);
    }
  };

  const canMergeOrder = (order: any) => (CONVERTIBLE_SALE_ORDER_STATUSES as readonly string[]).includes(String(order.status ?? ""));
  const toggleMergeOrder = (order: any, on: boolean) => {
    setMergeIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(order.id);
      else next.delete(order.id);
      return next;
    });
    setMergeOrdersById((prev) => {
      const next = { ...prev };
      if (on) next[order.id] = order;
      else delete next[order.id];
      return next;
    });
  };
  const mergeOrdersPicked = Object.values(mergeOrdersById).filter((o: any) => mergeIds.has(o.id));
  const mergePickedProblem = mergeOrdersPicked.length >= 2 ? mergeOrdersProblem(mergeOrdersPicked) : null;
  const mergePickedOldestFirst = [...mergeOrdersPicked].sort(
    (a: any, b: any) =>
      String(a.order_date ?? "").localeCompare(String(b.order_date ?? "")) ||
      String(a.order_number ?? "").localeCompare(String(b.order_number ?? ""), undefined, { numeric: true }),
  );
  const [confirmMergeOrders, setConfirmMergeOrders] = useState(false);
  const [mergingOrders, setMergingOrders] = useState(false);
  const handleMergeIntoOneOrder = async () => {
    if (!currentOrganization?.id) return;
    setMergingOrders(true);
    try {
      const { keptOrderNumber, mergedCount } = await mergeSaleOrders(
        supabase,
        currentOrganization.id,
        mergeOrdersPicked.map((o: any) => o.id),
      );
      toast({ title: "Orders merged", description: `${mergedCount} orders are now one order: ${keptOrderNumber}` });
      setMergeIds(new Set());
      setMergeOrdersById({});
      setExpandedLineItems({});
      setConfirmMergeOrders(false);
    } catch (error: any) {
      toast({ title: "Not merged", description: error.message || "Could not merge the orders", variant: "destructive" });
    } finally {
      setMergingOrders(false);
      invalidateSaleOrderQueries();
    }
  };

  const handleConvertToSaleBill = async () => {
    if (!selectedOrder) return;

    // Garment / footwear GST slab (Settings → Purchase): order lines carry the product's GST
    // as it was, so judge the slab here on the piece price after line discount, as Sale Bill does
    // (ARK COLLECTION, 26 Dec 2026: bills from orders kept 5% above ₹2,625).
    const purchaseSettings = (settings as { purchase_settings?: GarmentGstRuleSettings } | null)?.purchase_settings;
    const slabSettings: GarmentGstRuleSettings = {
      garment_gst_rule_enabled: purchaseSettings?.garment_gst_rule_enabled === true,
      garment_gst_threshold: purchaseSettings?.garment_gst_threshold,
      garment_gst_below_rate: purchaseSettings?.garment_gst_below_rate,
    };
    const itemsToConvert = conversionItems
      .filter(item => item.selected && item.convert_qty > 0)
      .map((item) => {
        if (!slabSettings.garment_gst_rule_enabled) return item;
        const net = getEffectiveUnitSalePrice({
          unitPrice: item.unit_price || 0,
          quantity: item.convert_qty,
          discountPercent: item.discount_percent || 0,
        });
        const slab = getGarmentSlabPrice(net, { priceIncludesGst: selectedOrder.tax_type !== "exclusive" }, slabSettings);
        const gst = resolveGarmentGstForLine(slab, item.gst_percent || 0, item.gst_percent || 0, slabSettings);
        return gst === item.gst_percent ? item : { ...item, gst_percent: gst };
      });
    if (itemsToConvert.length === 0) {
      toast({ title: "Error", description: "No items selected for conversion", variant: "destructive" });
      return;
    }
    const overStock = conversionOrders.length > 1 && !allowNegativeStock ? overStockLine(itemsToConvert) : null;
    if (overStock) {
      toast({
        title: "More than stock",
        description: `${overStock.product_name} size ${overStock.size}: the orders together take more than the ${overStock.stock_qty} in stock. Lower one of them.`,
        variant: "destructive",
      });
      return;
    }

    setIsConverting(true);
    const orgId = currentOrganization?.id;
    // Quantities taken on the order for this bill; given back when the bill is not saved (B9).
    let claims: OrderLineClaim[] = [];
    let billSaved = false;
    try {
      if (!orgId) throw new Error("No shop selected");
      // Each order as it is now: another screen may have converted it since this dialog opened.
      const plans: Array<{ order: any; plan: Extract<ConversionPlan, { ok: true }> }> = [];
      for (const order of conversionOrders) {
        const fresh = await fetchOrderForConversion(supabase, orgId, order.id);
        const plan = planSaleOrderConversion(
          fresh.order,
          fresh.lines,
          itemsToConvert
            .filter((item) => item.order_id === order.id)
            .map((item) => ({ id: item.id, convert_qty: item.convert_qty })),
        );
        if (plan.ok === false) {
          throw new Error(conversionOrders.length > 1 ? `${order.order_number}: ${plan.message}` : plan.message);
        }
        plans.push({ order, plan });
      }
      setConvertStep(`Updating ${plans.reduce((n, p) => n + p.plan.claims.length, 0)} order lines…`);
      for (const { plan } of plans) {
        await claimSaleOrderLines(supabase, plan.claims);
        claims = [...claims, ...plan.claims];
      }

      setConvertStep(`Saving bill (${itemsToConvert.length} lines)…`);
      // Generate sale number
      const { data: saleNumber, error: numberError } = await supabase.rpc('generate_sale_number_atomic', {
        p_organization_id: orgId
      });
      if (numberError) throw numberError;
      if (!saleNumber) throw new Error("Could not get a bill number. Nothing was billed.");

      // Calculate totals
      const grossAmount = itemsToConvert.reduce((sum, item) => sum + (item.unit_price * item.convert_qty), 0);
      const discountAmount = itemsToConvert.reduce((sum, item) => {
        const lineAmount = item.unit_price * item.convert_qty;
        return sum + (lineAmount * item.discount_percent / 100);
      }, 0);
      const gstAmount = selectedOrder.tax_type === "exclusive" 
        ? itemsToConvert.reduce((sum, item) => {
            const lineAmount = item.unit_price * item.convert_qty;
            const lineDiscount = lineAmount * item.discount_percent / 100;
            return sum + ((lineAmount - lineDiscount) * item.gst_percent / 100);
          }, 0)
        : 0;
      const netAmount = grossAmount - discountAmount + gstAmount;

      // The bill and its lines in one step: a failed line save used to leave a bill with no items.
      const sale = (await saveSaleHeaderAndLines(supabase, {
        organizationId: orgId,
        userId: user?.id,
        oneStep: isAtomicBillSaveEnabled((settings as { sale_settings?: { atomic_bill_save?: unknown } } | null)?.sale_settings),
        header: {
          organization_id: orgId,
          sale_number: saleNumber,
          sale_date: new Date().toISOString(),
          sale_type: 'invoice',
          customer_id: selectedOrder.customer_id,
          customer_name: selectedOrder.customer_name,
          customer_phone: selectedOrder.customer_phone,
          customer_email: selectedOrder.customer_email,
          customer_address: selectedOrder.customer_address,
          gross_amount: grossAmount,
          discount_amount: discountAmount,
          net_amount: netAmount,
          // Exclusive orders add GST into line_total (calculateLineTotal), as a Sales Invoice does.
          tax_type: selectedOrder.tax_type === "exclusive" ? "exclusive" : "inclusive",
          payment_method: 'pay_later',
          payment_status: 'pending',
          notes: convertedFromNote(conversionOrders.map((o) => String(o.order_number ?? ""))),
          terms_conditions: selectedOrder.terms_conditions,
          shipping_address: selectedOrder.shipping_address,
          // Industrial mode: the buyer's PO from the order goes on the bill's Order & dispatch details.
          ...(() => {
            if (!industrialMode.enabled) return {};
            const pos = [...new Set(conversionOrders.map((o) => String(o.customer_po_no ?? "").trim()).filter(Boolean))];
            if (pos.length === 0) return {};
            const withPo = conversionOrders.find((o) => String(o.customer_po_no ?? "").trim());
            return {
              b2b_details: {
                customer_po_no: pos.join(", "),
                ...(pos.length === 1 && withPo?.customer_po_date ? { customer_po_date: String(withPo.customer_po_date).slice(0, 10) } : {}),
              },
            };
          })(),
        },
        lines: (saleId) => itemsToConvert.map(item => ({
          organization_id: orgId,
          sale_id: saleId,
          product_id: item.product_id,
          variant_id: item.variant_id,
          product_name: item.product_name,
          size: item.size,
          color: item.color || null,
          barcode: item.barcode || null,
          quantity: item.convert_qty,
          unit_price: item.unit_price,
          mrp: item.mrp || 0,
          discount_percent: item.discount_percent || 0,
          gst_percent: item.gst_percent || 0,
          line_total: calculateLineTotal(item, selectedOrder.tax_type),
          hsn_code: item.hsn_code || null,
        })),
      })) as { id: string; net_amount?: number | null; sale_date?: string | null };
      billSaved = true;
      // SQL 224: deleting this bill later gives the qty back to the order(s); restore takes it again.
      const linked = await linkBillToOrderLines(supabase, orgId, sale.id, claims);

      if (isAccountingEngineEnabled(settings as { accounting_engine_enabled?: boolean } | null)) {
        postSaleJournalInBackground(
          sale.id,
          orgId,
          Number(sale.net_amount ?? netAmount),
          0,
          'pay_later',
          sale.sale_date ?? new Date().toISOString(),
          supabase,
        );
      }

      setConvertStep("Finishing…");
      // Each order's status, only while nobody else changed it.
      const statusFailed: string[] = [];
      for (const { order, plan } of plans) {
        const { data: statusRows, error: statusError } = await supabase
          .from('sale_orders')
          .update({ status: plan.newStatus })
          .eq('id', order.id)
          .in('status', [...CONVERTIBLE_SALE_ORDER_STATUSES])
          .select('id');
        if (statusError || (statusRows ?? []).length === 0) statusFailed.push(String(order.order_number ?? ""));
      }
      if (linked === "failed") {
        toast({
          title: `Sale Bill ${saleNumber} created`,
          description: "The bill is linked to the order lines only partly: if you delete this bill, check the order's pending qty by hand.",
        });
      }
      if (statusFailed.length > 0) {
        toast({
          title: `Sale Bill ${saleNumber} created`,
          description: `The order quantities are updated, but the status of ${statusFailed.join(", ")} could not be changed. Check it on this list; do not convert it again.`,
        });
      } else {
        toast({
          title: "Success",
          description: plans.length > 1
            ? `Sale Bill ${saleNumber} created from ${plans.length} orders`
            : `Sale Bill ${saleNumber} created from order`,
        });
      }
      setShowConversionDialog(false);
      setMergeIds(new Set());
      setMergeOrdersById({});
      invalidateSaleOrderQueries();
    } catch (error: any) {
      let message = error?.message || "Could not convert the order";
      if (!billSaved && claims.length > 0 && !(await releaseSaleOrderLines(supabase, claims))) {
        message += " The order's pending quantities could not be put back: check the order before converting it again.";
      }
      toast({ title: "Error", description: message, variant: "destructive" });
      invalidateSaleOrderQueries();
    } finally {
      setIsConverting(false);
      setConvertStep("");
    }
  };

  const { softDelete } = useSoftDelete();

  const handleDeleteClick = (order: any) => {
    if (!canDeleteSaleOrder) {
      toast({
        title: "Permission Denied",
        description: "You don't have permission to delete sale orders. Ask admin to enable 'Delete Records' in User Rights.",
        variant: "destructive",
      });
      return;
    }
    setOrderToDelete(order);
  };

  const handleDeleteOrder = async () => {
    if (!orderToDelete) return;
    if (!canDeleteSaleOrder) return;

    setIsDeleting(true);
    try {
      const success = await softDelete("sale_orders", orderToDelete.id);
      if (!success) throw new Error("Failed to delete sale order");

      toast({ title: "Success", description: `Sale Order ${orderToDelete.order_number} moved to recycle bin` });
      invalidateSaleOrderQueries();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsDeleting(false);
      setOrderToDelete(null);
    }
  };

  const handleAcceptanceChange = async (order: { id: string; order_number: string }, value: SaleOrderAcceptance) => {
    if (!currentOrganization?.id) return;
    setAcceptanceSaving(order.id);
    try {
      await setSaleOrderAcceptance(
        supabase as unknown as SaleOrderAcceptanceDb,
        currentOrganization.id,
        order.id,
        value,
      );
      toast({ title: saleOrderAcceptanceLabel(value), description: `Sale Order ${order.order_number}` });
      invalidateSaleOrderQueries();
    } catch (error: any) {
      toast({ title: "Not saved", description: error.message, variant: "destructive" });
    } finally {
      setAcceptanceSaving(null);
    }
  };

  const toggleExpanded = async (id: string) => {
    if (expandedRows.has(id)) {
      const next = new Set(expandedRows);
      next.delete(id);
      setExpandedRows(next);
      return;
    }

    const next = new Set(expandedRows);
    next.add(id);
    setExpandedRows(next);

    if (expandedLineItems[id]) return;

    setExpandedLoadingIds((prev) => new Set(prev).add(id));
    try {
      const items = await fetchSaleOrderLineItems(id);
      setExpandedLineItems((prev) => ({ ...prev, [id]: items }));
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Could not load line items", variant: "destructive" });
      const rolledBack = new Set(expandedRows);
      rolledBack.delete(id);
      setExpandedRows(rolledBack);
    } finally {
      setExpandedLoadingIds((prev) => {
        const copy = new Set(prev);
        copy.delete(id);
        return copy;
      });
    }
  };

  const handleEditOrder = async (order: any) => {
    setRowActionLoadingId(order.id);
    try {
      const fullOrder = await fetchSaleOrderWithItems(order.id);
      if (!fullOrder) throw new Error("Order not found");
      navigate("/sale-order-entry", { state: { orderData: fullOrder } });
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Could not load order", variant: "destructive" });
    } finally {
      setRowActionLoadingId(null);
    }
  };

  /** Print / PDF: a partly billed order asks first whether to print all, pending or billed items. */
  const openOrderPrint = async (order: any) => {
    setRowActionLoadingId(order.id);
    try {
      const fullOrder = await fetchSaleOrderWithItems(order.id);
      if (!fullOrder) throw new Error("Order not found");
      if (orderHasBilledAndPending(fullOrder.sale_order_items)) {
        setPrintPartChoice({ order: fullOrder });
      } else {
        setOrderToPrint({ order: fullOrder, mode: "order" });
      }
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Could not load order", variant: "destructive" });
    } finally {
      setRowActionLoadingId(null);
    }
  };

  const handlePrintOrder = (order: any) => openOrderPrint(order);
  const handleDownloadOrderPdf = (order: any) => openOrderPrint(order);

  const choosePrintPart = (part: SaleOrderPrintPart) => {
    if (!printPartChoice) return;
    setOrderToPrint({ order: printPartChoice.order, mode: "order", part });
    setPrintPartChoice(null);
  };

  /** "N short" in the Billed column: open the row showing only the pending lines. */
  const showShortItems = (id: string) => {
    setShortOnlyRows((prev) => new Set(prev).add(id));
    if (!expandedRows.has(id)) void toggleExpanded(id);
  };

  const handlePrintAvailableStock = async (order: any) => {
    if (order.status === "confirmed" || order.status === "invoiced") {
      toast({
        title: order.status === "invoiced" ? "Invoiced" : "Fully fulfilled",
        description: "This order has no pending lines to pick.",
        variant: "destructive",
      });
      return;
    }
    setRowActionLoadingId(order.id);
    try {
      const fullOrder = await fetchSaleOrderWithItems(order.id);
      if (!fullOrder) throw new Error("Order not found");
      // Same stock source as Convert to Sale Bill — do not query stock separately.
      const conversionItems = await fetchStockForConversion(fullOrder);
      if (conversionItems.length === 0) {
        toast({
          title: "Nothing to pick",
          description: "This order has no pending line items.",
          variant: "destructive",
        });
        return;
      }
      // Always open the pick list when pending lines exist — including Available=0
      // shortfall rows (booking list). Blocking on convert_qty>0 hid the document.
      setOrderToPrint({
        order: fullOrder,
        mode: "available-stock",
        conversionItems,
        printedAt: new Date(),
      });
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Could not load available stock",
        variant: "destructive",
      });
    } finally {
      setRowActionLoadingId(null);
    }
  };

  const stats = statsData ?? {
    total: 0,
    totalValue: 0,
    pending: 0,
    partial: 0,
    confirmed: 0,
    pendingItems: 0,
    pendingValue: 0,
    conversionRate: "0",
  };

  const formatKpiValue = (value: number | string) => {
    if (statsLoading) return "…";
    return value;
  };

  // Where the order stands: Pending → Confirmed (accepted) → Delivered, Partial / Completed by billing.
  const getStatusBadge = (order: SaleOrderStageRow) => {
    const config = SALE_ORDER_STAGE_BADGE[saleOrderStage(order)];
    return (
      <Badge data-testid="sale-order-status" title={config.hint} className={cn("min-w-[84px] justify-center rounded-md px-2 py-0.5 text-[13px] font-semibold", config.className)}>
        {config.label}
      </Badge>
    );
  };


  const handleCardClick = (status: string) => {
    setStatusFilter(status);
    setCurrentPage(1);
  };

  // Summary strip: flat white tiles (no gradients / hover zoom), a tick filters the list.
  const kpiCards: Array<{
    key: string;
    label: string;
    hint: string;
    value: number | string;
    icon: typeof ClipboardList;
    chip: string;
    active: string;
    filter?: string;
    testId?: string;
    valueTestId?: string;
  }> = [
    { key: "all", label: "Total Orders", hint: "All orders", value: formatKpiValue(stats.total), icon: ClipboardList, chip: "bg-blue-100 text-blue-700", active: "border-blue-600 bg-blue-50 ring-1 ring-blue-600", filter: "all" },
    { key: "pending", label: "Pending", hint: "Awaiting action", value: formatKpiValue(stats.pending), icon: Clock, chip: "bg-amber-100 text-amber-700", active: "border-amber-500 bg-amber-50 ring-1 ring-amber-500", filter: "pending" },
    { key: "partial", label: "Partial", hint: "Partially fulfilled", value: formatKpiValue(stats.partial), icon: Package, chip: "bg-orange-100 text-orange-700", active: "border-orange-500 bg-orange-50 ring-1 ring-orange-500", filter: "partial" },
    { key: "confirmed", label: "Completed", hint: "All items billed", value: formatKpiValue(stats.confirmed), icon: CheckCircle, chip: "bg-emerald-100 text-emerald-700", active: "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600", filter: "confirmed" },
    ...(holdCount != null
      ? [{ key: "hold", label: "On Hold", hint: "Paused orders", value: formatKpiValue(holdCount), icon: PauseCircle, chip: "bg-slate-200 text-slate-700", active: "border-slate-600 bg-slate-100 ring-1 ring-slate-600", filter: SALE_ORDER_HOLD_FILTER, testId: "sale-order-hold-card", valueTestId: "sale-order-hold-count" }]
      : []),
    { key: "pendingItems", label: "Pending Items", hint: "To be fulfilled", value: formatKpiValue(stats.pendingItems), icon: AlertTriangle, chip: "bg-rose-100 text-rose-700", active: "" },
    { key: "pendingValue", label: "Pending Value", hint: "Outstanding", value: statsLoading ? "…" : `₹${stats.pendingValue.toLocaleString("en-IN")}`, icon: IndianRupee, chip: "bg-violet-100 text-violet-700", active: "" },
  ];

  return (
    <div
      className={cn(
        "erp-dashboard-readable sale-order-dashboard relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-100 pl-[18px] pr-[8px] py-[6px]",
        !inTabCache && !sharedShell && "h-[calc(100vh-3.5rem)]",
      )}
    >
      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-[6px]">

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h1 className="text-[20px] font-bold leading-7 tracking-tight text-slate-900">
            Sale Orders
          </h1>
          <p className="hidden truncate text-[14px] text-slate-600 md:block">Customer orders and fulfilment</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {industrialMode.enabled && (
            <Button
              variant="outline"
              onClick={() => setShowPendingItems(true)}
              className="h-9 gap-1.5 px-3 text-[14px] font-semibold border-sky-300 text-sky-800 hover:bg-sky-50"
            >
              <PackageSearch className="h-4 w-4" />
              Pending by item
            </Button>
          )}
          {(isAdminPermissions || hasMenuAccess("pending_order_items")) && (
          <Button
            variant="outline"
            onClick={() => navigate('/pending-order-items')}
            className="h-9 gap-1.5 px-3 text-[14px] font-semibold border-amber-300 text-amber-800 hover:bg-amber-50"
            data-testid="sale-order-pending-items-page"
          >
            <ClipboardList className="h-4 w-4" />
            Pending Items
          </Button>
          )}
          <Button
            onClick={() => navigate('/sale-order-entry')}
            className="h-9 gap-1.5 px-3.5 text-[14px] font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm"
          >
            <Plus className="h-4 w-4" />
            New Sale Order
          </Button>
        </div>
      </div>

      {industrialMode.enabled && (
        <SaleOrderPendingItemsDialog
          open={showPendingItems}
          onOpenChange={setShowPendingItems}
          organizationId={currentOrganization?.id}
        />
      )}

      {hasDraft && draftData && (
        <Card className="shrink-0 border border-amber-400/60 bg-amber-50 rounded-lg shadow-sm">
          <CardHeader className="py-1.5 px-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 bg-amber-100 dark:bg-amber-900/30 rounded-md flex items-center justify-center flex-shrink-0">
                  <FileText className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-200 leading-tight">
                    Unsaved Sale Order Found
                  </h3>
                  <CardDescription className="text-xs text-black dark:text-black font-bold leading-tight">
                    {lastSaved ? `Draft available • Last saved ${formatDistanceToNow(lastSaved, { addSuffix: true })}` : 'Draft available'}
                    {draftData.lineItems?.length > 0 && ` • ${draftData.lineItems.length} item(s)`}
                    {draftData.billData?.customer_name && ` • ${draftData.billData.customer_name}`}
                  </CardDescription>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    await deleteDraft();
                    toast({
                      title: "Draft Discarded",
                      description: "The unsaved sale order has been removed",
                    });
                  }}
                  className="gap-1.5 h-7 text-xs border-amber-300 text-amber-700 hover:bg-amber-100 dark:border-amber-700 dark:text-amber-300 dark:hover:bg-amber-900/30"
                >
                  <X className="h-3.5 w-3.5" />
                  Discard
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    navigate("/sale-order-entry", { state: { loadDraft: true } });
                  }}
                  className="gap-1.5 h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white"
                >
                  <Edit className="h-3.5 w-3.5" />
                  Resume Draft
                </Button>
              </div>
            </div>
          </CardHeader>
        </Card>
      )}

      <div
        className={cn(
          "grid shrink-0 grid-cols-2 gap-[6px] sm:grid-cols-3 w-full",
          holdCount != null ? "sm:grid-cols-4 lg:grid-cols-7" : "lg:grid-cols-6",
        )}
      >
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const active = card.filter != null && statusFilter === card.filter;
          const body = (
            <>
              <span className={cn("flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-md", card.chip)}>
                <Icon className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate text-[13px] font-semibold leading-4 text-slate-600">
                  {card.label}
                </span>
                <span
                  className="block truncate text-[22px] font-bold leading-7 text-slate-900 tabular-nums"
                  data-testid={card.valueTestId}
                >
                  {card.value}
                </span>
              </span>
            </>
          );
          const base =
            "flex min-w-0 items-center gap-[9px] rounded-lg border bg-white px-[9px] py-[6px] shadow-[0_1px_2px_rgba(15,23,42,0.06)]";
          return card.filter != null ? (
            <button
              key={card.key}
              type="button"
              title={card.hint}
              data-testid={card.testId}
              aria-pressed={active}
              onClick={() => handleCardClick(card.filter!)}
              className={cn(
                base,
                "cursor-pointer transition-colors hover:border-slate-400",
                active ? card.active : "border-slate-200",
              )}
            >
              {body}
            </button>
          ) : (
            <div key={card.key} title={card.hint} className={cn(base, "border-slate-200")}>
              {body}
            </div>
          );
        })}
      </div>
      
      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-300 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06)] p-0">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-[8px] py-[6px] overflow-x-auto">
          <div className="relative flex-1 min-w-[180px] max-w-full sm:max-w-md md:max-w-lg">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by order no, customer..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-[14px] border-slate-300 bg-white no-uppercase"
            />
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="h-9 w-[118px] justify-start px-2.5 text-left text-[14px] font-medium tabular-nums border-slate-300 bg-white hover:bg-slate-50">
                <CalendarIcon className="mr-1.5 h-4 w-4 text-slate-500" />
                {format(fromDate, "dd/MM/yy")}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar mode="single" selected={fromDate} onSelect={onFromDateSelect} initialFocus className="pointer-events-auto" />
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="h-9 w-[118px] justify-start px-2.5 text-left text-[14px] font-medium tabular-nums border-slate-300 bg-white hover:bg-slate-50">
                <CalendarIcon className="mr-1.5 h-4 w-4 text-slate-500" />
                {format(toDate, "dd/MM/yy")}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar mode="single" selected={toDate} onSelect={onToDateSelect} initialFocus className="pointer-events-auto" />
            </PopoverContent>
          </Popover>
          {periodFilter !== SALE_ORDER_DASHBOARD_PERIOD_THIS_MONTH && (
            <Button variant="ghost" size="sm" onClick={applyThisMonthFilter}>
              This Month
            </Button>
          )}
          <Select value={customerFilter} onValueChange={setCustomerFilter}>
            <SelectTrigger className="h-9 w-44 text-[14px] border-slate-300 bg-white hover:bg-slate-50">
              <SelectValue placeholder="Customer" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Customers</SelectItem>
              {uniqueCustomers.map((customer: any) => (
                <SelectItem key={customer.id || customer.name} value={customer.id || customer.name}>
                  {customer.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={salesmanFilter} onValueChange={setSalesmanFilter}>
            <SelectTrigger
              aria-label="Salesman"
              data-testid="sale-order-salesman-filter"
              className="h-9 w-44 text-[14px] border-slate-300 bg-white hover:bg-slate-50"
            >
              <SelectValue placeholder="Salesman" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Salesmen</SelectItem>
              {salesmanOptions.map((option) => (
                <SelectItem key={option.key} value={option.key}>
                  {option.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-36 text-[14px] border-slate-300 bg-white hover:bg-slate-50">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="partial">Partial</SelectItem>
              <SelectItem value="confirmed">Completed</SelectItem>
              {holdCount != null ? <SelectItem value={SALE_ORDER_HOLD_FILTER}>On Hold</SelectItem> : null}
              <SelectItem value="invoiced">Invoiced</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {mergeIds.size > 0 && (
          <div
            data-testid="sale-order-merge-bar"
            className="flex shrink-0 flex-wrap items-center gap-2 border-b border-blue-200 bg-blue-50 px-2 py-1.5 text-[13px]"
          >
            <span className="font-semibold text-blue-900">
              {mergeIds.size} order{mergeIds.size > 1 ? "s" : ""} ticked
              {mergeOrdersPicked[0]?.customer_name ? ` · ${mergeOrdersPicked[0].customer_name}` : ""}
            </span>
            {mergeIds.size < 2 ? (
              <span className="text-blue-800">Tick one more order of the same customer to merge them.</span>
            ) : mergePickedProblem ? (
              <span className="text-red-700">{mergePickedProblem}</span>
            ) : null}
            <div className="ml-auto flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => { setMergeIds(new Set()); setMergeOrdersById({}); }}>
                Clear
              </Button>
              <Button
                size="sm"
                variant="outline"
                data-testid="sale-order-merge-order"
                disabled={mergeIds.size < 2 || !!mergePickedProblem || mergingOrders}
                onClick={() => setConfirmMergeOrders(true)}
              >
                <ClipboardList className="h-4 w-4 mr-2" />
                Merge into one Sale Order
              </Button>
              <Button
                size="sm"
                data-testid="sale-order-merge-convert"
                disabled={mergeIds.size < 2 || !!mergePickedProblem || conversionLoading}
                onClick={() => void handleOpenConversion(mergeOrdersPicked)}
              >
                <ArrowRight className="h-4 w-4 mr-2" />
                Merge into one Sale Bill
              </Button>
            </div>
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col">
        {isLoading ? (
          <ListTableSkeleton rows={10} columns={8} className="py-1" />
        ) : paginatedOrders.length === 0 ? (
          <div className="flex items-center justify-center py-10 text-muted-foreground">
            No sale orders found
          </div>
        ) : (
          <div
            className="sale-order-dashboard-table-panel flex-1 min-h-0 overflow-y-auto overflow-x-auto tab-scroll-stable overscroll-y-contain"
            onWheel={onWheelScrollContainer}
          >
            <Table className="border-separate border-spacing-0">
              <TableHeader className="bg-slate-800">
                <TableRow className="bg-slate-800 hover:bg-slate-800 even:bg-slate-800">
                  <TableHead className={cn(SO_TH, "w-px px-1")}></TableHead>
                  <TableHead className={cn(SO_TH, "w-px px-1")} title="Tick 2 or more pending orders of one customer to make one bill">
                    <span className="sr-only">Merge</span>
                  </TableHead>
                  <TableHead className={cn(SO_TH, "w-px")}>Order No</TableHead>
                  <TableHead className={cn(SO_TH, "w-px")}>Date</TableHead>
                  <TableHead className={cn(SO_TH, "min-w-[190px]")}>Customer</TableHead>
                  <TableHead className={cn(SO_TH, "w-px")}>Salesman</TableHead>
                  <TableHead className={cn(SO_TH, "w-px text-right")}>Amount</TableHead>
                  <TableHead className={cn(SO_TH, "w-px text-center")} title="Billed qty / ordered qty">Billed</TableHead>
                  <TableHead className={cn(SO_TH, "w-px")}>
                    <span className="inline-flex items-center gap-1">
                      Status
                      <Popover>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            aria-label="What each status means"
                            data-testid="sale-order-status-help"
                            className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white/20 text-[10px] font-bold normal-case hover:bg-white/40"
                          >
                            ?
                          </button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="w-80 p-3 text-xs normal-case">
                          <p className="mb-2 text-sm font-semibold">What each status means</p>
                          <ul className="space-y-1.5">
                            {SALE_ORDER_STAGE_HELP_ORDER.map((st) => (
                              <li key={st} className="flex items-start gap-2">
                                <Badge className={cn("min-w-[78px] shrink-0 justify-center text-[10px]", SALE_ORDER_STAGE_BADGE[st].className)}>
                                  {SALE_ORDER_STAGE_BADGE[st].label}
                                </Badge>
                                <span className="text-muted-foreground">{SALE_ORDER_STAGE_BADGE[st].hint}</span>
                              </li>
                            ))}
                          </ul>
                        </PopoverContent>
                      </Popover>
                    </span>
                  </TableHead>
                  <TableHead className={cn(SO_TH, "w-px")}>Accept</TableHead>
                  <TableHead className={cn(SO_TH, "w-px text-center")}>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="[&_tr:last-child]:border-b">
                {paginatedOrders.map((order: any) => {
                  const { totalItems, fulfilledItems, pendingItems } = sumSaleOrderItemQtys(order.sale_order_items);
                  const shortQty = fulfilledItems > 0 ? pendingItems : 0;
                  const expandedItems = expandedLineItems[order.id];
                  const isRowBusy = rowActionLoadingId === order.id;
                  
                  return (
                    <>
                      <TableRow
                        key={order.id}
                        className="bg-white even:bg-slate-50 hover:bg-blue-50"
                        onContextMenu={(e) => handleRowContextMenu(e, order)}
                      >
                        <TableCell className={cn(SO_TD, "px-1")}>
                          <Button variant="ghost" size="icon" className="h-[30px] w-[30px] text-slate-600" aria-label={expandedRows.has(order.id) ? "Hide items" : "Show items"} onClick={() => void toggleExpanded(order.id)}>
                            {expandedRows.has(order.id) ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                          </Button>
                        </TableCell>
                        <TableCell className={cn(SO_TD, "px-2 text-center")}>
                          {canMergeOrder(order) ? (
                            <Checkbox
                              aria-label={`Merge ${order.order_number}`}
                              data-testid="sale-order-merge-tick"
                              checked={mergeIds.has(order.id)}
                              onCheckedChange={(v) => toggleMergeOrder(order, !!v)}
                            />
                          ) : null}
                        </TableCell>
                        <TableCell className={cn(SO_TD, "whitespace-nowrap font-semibold text-slate-900 tabular-nums")}>
                          <button
                            type="button"
                            className="font-semibold text-slate-900 underline-offset-4 hover:text-blue-700 hover:underline"
                            title="Open history: every change with its time"
                            data-testid="sale-order-history-open"
                            onClick={() => setHistoryOrderId(order.id)}
                          >
                            {order.order_number}
                          </button>
                        </TableCell>
                        <TableCell className={cn(SO_TD, "whitespace-nowrap text-slate-700 tabular-nums")}>
                          <div className="leading-5">{format(new Date(order.order_date), 'dd/MM/yyyy')}</div>
                          {order.created_at ? (
                            <div className="text-xs leading-4 text-slate-500" data-testid="sale-order-time">
                              {format(new Date(order.created_at), 'hh:mm a')}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className={SO_TD}>
                          <div className="leading-5">
                            <button
                              className="text-blue-700 font-semibold hover:underline cursor-pointer bg-transparent border-none p-0 text-left"
                              onClick={(e) => {
                                e.stopPropagation();
                                openCustomerAccount(order.customer_id, order.customer_name);
                              }}
                            >
                              {order.customer_name}
                            </button>
                          </div>
                          <div className="text-[13px] leading-4 text-slate-600 tabular-nums">{order.customer_phone}</div>
                        </TableCell>
                        <TableCell
                          className={cn(SO_TD, "whitespace-nowrap font-medium text-slate-800")}
                          data-testid="sale-order-salesman"
                        >
                          {saleOrderSalesmanName(order, saleOrderStaff) || <span className="text-slate-400">—</span>}
                        </TableCell>
                        <TableCell className={cn(SO_TD, "whitespace-nowrap text-right font-semibold text-slate-900 tabular-nums")}>
                          {formatOrderAmount(order.net_amount)}
                        </TableCell>
                        <TableCell
                          className={cn(SO_TD, "whitespace-nowrap text-center tabular-nums text-slate-700")}
                          title={`${fulfilledItems} of ${totalItems} items billed`}
                        >
                          <span className={cn("font-semibold", fulfilledItems > 0 && fulfilledItems >= totalItems ? "text-emerald-700" : fulfilledItems > 0 ? "text-orange-700" : "text-slate-900")}>{fulfilledItems}</span>
                          <span className="text-slate-600"> / {totalItems}</span>
                          {shortQty > 0 && (
                            <button
                              type="button"
                              className="mt-0.5 block w-full rounded border border-rose-300 bg-rose-50 px-1 text-[12px] font-semibold text-rose-700 hover:bg-rose-100"
                              onClick={() => showShortItems(order.id)}
                              title="Items not billed yet. Click to see them."
                              data-testid="sale-order-short-chip"
                            >
                              {shortQty} short
                            </button>
                          )}
                        </TableCell>
                        <TableCell className={cn(SO_TD, "whitespace-nowrap")}>
                          {getStatusBadge(order)}
                          {order.status === "invoiced" && invoicedBillNumbers[order.id] ? (
                            <div className="mt-0.5 text-[13px] font-semibold text-green-700" data-testid="sale-order-invoiced-bill">
                              {invoicedBillNumbers[order.id]}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className={cn(SO_TD, "whitespace-nowrap")}>
                          {(() => {
                            const acceptance = readSaleOrderAcceptance(order);
                            return (
                              <Select
                                value={acceptance ?? ""}
                                onValueChange={(v) => void handleAcceptanceChange(order, v as SaleOrderAcceptance)}
                                disabled={acceptanceSaving === order.id}
                              >
                                <SelectTrigger
                                  aria-label={`Acceptance ${order.order_number}`}
                                  data-testid="sale-order-acceptance"
                                  className={cn(
                                    "h-[30px] w-[116px] px-2 text-[14px] font-semibold border-slate-300 bg-white text-slate-700",
                                    acceptance === "accepted" && "border-green-600 bg-green-50 text-green-800",
                                    acceptance === "hold" && "border-amber-500 bg-amber-50 text-amber-800",
                                    acceptance === "rejected" && "border-red-500 bg-red-50 text-red-700",
                                  )}
                                >
                                  <SelectValue placeholder="Select" />
                                </SelectTrigger>
                                <SelectContent>
                                  {SALE_ORDER_ACCEPTANCE_OPTIONS.map((o) => (
                                    <SelectItem key={o.value} value={o.value}>
                                      {o.value === acceptance ? saleOrderAcceptanceLabel(o.value) : o.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            );
                          })()}
                          {readSaleOrderAcceptance(order) === "accepted" && order.dispatch_status ? (
                            <div
                              data-testid="sale-order-dispatch-status"
                              className={cn(
                                "mt-0.5 text-[13px] font-semibold",
                                order.dispatch_status === "delivered" ? "text-green-700" : order.dispatch_status === "in_process" ? "text-blue-700" : "text-amber-700",
                              )}
                            >
                              Dispatch: {dispatchStatusLabel(order.dispatch_status)}
                              {order.dispatch_staff ? ` · ${order.dispatch_staff}` : ""}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className={cn(SO_TD, "px-1.5")}>
                          <div className="flex items-center justify-end gap-px">
                            <Button variant="ghost" size="icon" className="h-[30px] w-[30px] text-green-700 hover:bg-green-100 hover:text-green-800" disabled={isRowBusy} onClick={() => void handleWhatsAppShare(order)} title="WhatsApp">
                              <MessageCircle className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-[30px] w-[30px] text-slate-700 hover:bg-slate-200" disabled={isRowBusy} onClick={() => void handlePrintOrder(order)} title="Print">
                              <Printer className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-[30px] w-[30px] text-rose-700 hover:bg-rose-100 hover:text-rose-800" disabled={isRowBusy} onClick={() => void handleDownloadOrderPdf(order)} title="Download PDF">
                              <FileDown className="h-4 w-4" />
                            </Button>
                            {order.status !== "confirmed" && order.status !== "invoiced" && (
                              <Button
                                variant="ghost"
                                size="icon" className="h-[30px] w-[30px] text-amber-700 hover:bg-amber-100 hover:text-amber-800"
                                disabled={isRowBusy}
                                onClick={() => void handlePrintAvailableStock(order)}
                                title="Print Available Stock"
                              >
                                <Package className="h-4 w-4" />
                              </Button>
                            )}
                            <Button variant="ghost" size="icon" className="h-[30px] w-[30px] text-blue-700 hover:bg-blue-100 hover:text-blue-800" title="Edit" disabled={isRowBusy} onClick={() => void handleEditOrder(order)}>
                              <Edit className="h-4 w-4" />
                            </Button>
                            {order.status !== 'confirmed' && order.status !== 'invoiced' && (
                              <Button 
                                variant="ghost" 
                                size="icon" className="h-[30px] w-[30px] text-indigo-700 hover:bg-indigo-100 hover:text-indigo-800" 
                                onClick={() => void handleOpenConversion([order])}
                                title="Convert to Sale Bill"
                              >
                                <ArrowRight className="h-4 w-4" />
                              </Button>
                            )}
                            <Button variant="ghost" size="icon" className="h-[30px] w-[30px] text-red-600 hover:bg-red-100 hover:text-red-700" title="Delete" disabled={isRowBusy} onClick={() => handleDeleteClick(order)}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                      {expandedRows.has(order.id) && (
                        <TableRow>
                          <TableCell colSpan={11} className="border-b border-slate-200 bg-slate-100 p-0">
                            <div className="px-3 py-2">
                              {(() => {
                                const lines = (expandedItems ?? []) as SaleOrderPrintLine[];
                                const short = lines.filter((it) => linePendingQty(it) > 0);
                                const shortPcs = short.reduce((sum, it) => sum + linePendingQty(it), 0);
                                const onlyShort = shortOnlyRows.has(order.id);
                                const setOnlyShort = (on: boolean) =>
                                  setShortOnlyRows((prev) => {
                                    const copy = new Set(prev);
                                    if (on) copy.add(order.id);
                                    else copy.delete(order.id);
                                    return copy;
                                  });
                                return (
                                  <div className="mb-1.5 flex flex-wrap items-center gap-2">
                                    <h4 className="text-[13px] font-semibold text-slate-800">{onlyShort ? "Short Items (not billed)" : "Order Items"}</h4>
                                    {short.length > 0 && fulfilledItems > 0 && (
                                      <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[12px] font-semibold text-rose-700" data-testid="sale-order-short-summary">
                                        {short.length} {short.length === 1 ? "item" : "items"} · {shortPcs} pcs short
                                      </span>
                                    )}
                                    {short.length > 0 && (
                                      <div className="ml-auto flex overflow-hidden rounded border border-slate-300 text-[12px]">
                                        <button type="button" className={cn("px-2 py-0.5", !onlyShort ? "bg-slate-800 text-white" : "bg-white text-slate-700")} onClick={() => setOnlyShort(false)}>All items</button>
                                        <button type="button" className={cn("px-2 py-0.5", onlyShort ? "bg-rose-600 text-white" : "bg-white text-slate-700")} onClick={() => setOnlyShort(true)} data-testid="sale-order-short-only">Short only</button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                              {expandedLoadingIds.has(order.id) ? (
                                <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                  Loading line items…
                                </div>
                              ) : (
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>Product</TableHead>
                                    <TableHead>Size</TableHead>
                                    <TableHead>Color</TableHead>
                                    <TableHead>Order Qty</TableHead>
                                    <TableHead>Fulfilled</TableHead>
                                    <TableHead>Pending</TableHead>
                                    <TableHead>Price</TableHead>
                                    <TableHead>Total</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {(expandedItems ?? [])
                                    .filter((item: SaleOrderPrintLine) => !shortOnlyRows.has(order.id) || linePendingQty(item) > 0)
                                    .map((item: any) => (
                                    <TableRow key={item.id} className={fulfilledItems > 0 && linePendingQty(item) > 0 ? "bg-rose-50" : undefined}>
                                      <TableCell>{item.product_name}</TableCell>
                                      <TableCell>{item.size}</TableCell>
                                      <TableCell>{item.color || "—"}</TableCell>
                                      <TableCell>{item.order_qty}</TableCell>
                                      <TableCell className="text-green-600">{item.fulfilled_qty}</TableCell>
                                      <TableCell className={item.pending_qty > 0 ? "font-semibold text-rose-700" : ""}>{item.pending_qty}</TableCell>
                                      <TableCell>₹{item.unit_price?.toFixed(2)}</TableCell>
                                      <TableCell>₹{item.line_total?.toFixed(2)}</TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-3 py-1.5 border-t border-slate-200 bg-white">
            <div className="text-[13px] text-slate-600">
              Showing {totalCount === 0 ? 0 : (currentPage - 1) * SALE_ORDER_LIST_PAGE_SIZE + 1} to {Math.min(currentPage * SALE_ORDER_LIST_PAGE_SIZE, totalCount)} of {totalCount}
              {listQuietRefreshing ? " · refreshing…" : ""}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="h-8 text-[13px] border-slate-300" onClick={() => setCurrentPage(p => p - 1)} disabled={currentPage === 1}>Previous</Button>
              <span className="text-sm text-slate-600 font-medium self-center tabular-nums">Page {currentPage} of {totalPages}</span>
              <Button variant="outline" className="h-8 text-[13px] border-slate-300" onClick={() => setCurrentPage(p => p + 1)} disabled={currentPage === totalPages}>Next</Button>
            </div>
          </div>
        )}
        </div>
      </Card>
      </div>

      {/* Delete Dialog */}
      <SaleOrderHistoryDialog
        open={!!historyOrderId}
        onOpenChange={(open) => { if (!open) setHistoryOrderId(null); }}
        orderId={historyOrderId}
        organizationId={currentOrganization?.id}
      />

      <AlertDialog open={confirmMergeOrders} onOpenChange={(open) => { if (!mergingOrders) setConfirmMergeOrders(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Merge {mergePickedOldestFirst.length} orders into one Sale Order?</AlertDialogTitle>
            <AlertDialogDescription>
              All items go into the oldest order, {mergePickedOldestFirst[0]?.order_number}, and its amount becomes the total of all.{" "}
              {mergePickedOldestFirst.slice(1).map((o: any) => o.order_number).join(", ")} will show as Cancelled with
              "Merged into {mergePickedOldestFirst[0]?.order_number}". This cannot be split back.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mergingOrders}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              data-testid="sale-order-merge-order-confirm"
              disabled={mergingOrders}
              onClick={(e) => {
                e.preventDefault();
                void handleMergeIntoOneOrder();
              }}
            >
              {mergingOrders ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Merge
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!orderToDelete} onOpenChange={() => setOrderToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Sale Order?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete sale order {orderToDelete?.order_number}. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteOrder} disabled={isDeleting}>
              {isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>



      {/* Conversion Dialog */}
      <Dialog
        open={showConversionDialog}
        onOpenChange={(open) => {
          // Converting: the window stays open until the bill is saved (closing it hid a running save).
          if ((conversionLoading || isConverting) && !open) return;
          setShowConversionDialog(open);
        }}
      >
        <DialogContent className={conversionOrders.length > 1 ? "max-w-4xl" : "max-w-3xl"}>
          <DialogHeader>
            <DialogTitle>
              {conversionOrders.length > 1 ? `Merge ${conversionOrders.length} orders into one Sale Bill` : "Convert to Sale Bill"}
            </DialogTitle>
            <DialogDescription>
              {conversionOrders.length > 1
                ? `${conversionOrders.map((o) => o.order_number).join(", ")} for ${selectedOrder?.customer_name ?? ""}. Each order keeps its own pending quantity; when two orders ask for the same item, the older order gets the stock first.`
                : "Select items and quantities to convert to a sale bill. " + (allowNegativeStock ? "Allow Sale Without Stock is on: items with no stock can be billed too (stock goes negative)." : "Only items with available stock can be converted.")}
            </DialogDescription>
          </DialogHeader>
          
          <div className="max-h-96 overflow-auto">
            {conversionLoading ? (
              <div className="flex flex-col items-center justify-center gap-3 py-16 text-muted-foreground" aria-busy="true">
                <Loader2 className="h-8 w-8 animate-spin" />
                <p className="text-sm">Loading order items…</p>
              </div>
            ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10"></TableHead>
                  {conversionOrders.length > 1 && <TableHead>Order</TableHead>}
                  <TableHead>Product</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Pending</TableHead>
                  <TableHead>Stock</TableHead>
                  <TableHead>Convert Qty</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {conversionItems.map((item, index) => {
                  const canConvert = allowNegativeStock || item.stock_qty > 0;
                  return (
                    <TableRow key={item.id} className={!canConvert ? "opacity-50" : ""}>
                      <TableCell>
                        <Checkbox
                          checked={item.selected}
                          disabled={!canConvert}
                          onCheckedChange={(checked) => {
                            const newItems = [...conversionItems];
                            newItems[index].selected = !!checked;
                            setConversionItems(newItems);
                          }}
                        />
                      </TableCell>
                      {conversionOrders.length > 1 && (
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{item.order_number}</TableCell>
                      )}
                      <TableCell>{item.product_name}</TableCell>
                      <TableCell>{item.size}</TableCell>
                      <TableCell>{item.pending_qty}</TableCell>
                      <TableCell>
                        <Badge variant={item.stock_qty > 0 ? "default" : "destructive"}>
                          {item.stock_qty}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          max={allowNegativeStock ? item.pending_qty : Math.min(item.pending_qty, item.stock_qty)}
                          value={item.convert_qty}
                          disabled={!canConvert}
                          onChange={(e) => {
                            const newItems = [...conversionItems];
                            newItems[index].convert_qty = Math.max(0, Math.min(
                              parseInt(e.target.value) || 0,
                              item.pending_qty,
                              allowNegativeStock ? item.pending_qty : item.stock_qty
                            ));
                            setConversionItems(newItems);
                          }}
                          className="w-20 h-8"
                        />
                      </TableCell>
                      <TableCell>
                        {item.stock_qty >= item.pending_qty ? (
                          <div className="flex items-center gap-1 text-green-600">
                            <CheckCircle className="h-4 w-4" />
                            Full
                          </div>
                        ) : allowNegativeStock && item.convert_qty > Math.max(0, item.stock_qty) ? (
                          <div className="flex items-center gap-1 text-amber-700" title="Allow Sale Without Stock is on: this qty is billed and stock goes negative" data-testid="conversion-negative-stock">
                            <AlertTriangle className="h-4 w-4" />
                            Negative stock ({Math.max(0, item.stock_qty) - item.convert_qty})
                          </div>
                        ) : item.stock_qty > 0 ? (
                          <div className="flex items-center gap-1 text-orange-600">
                            <AlertTriangle className="h-4 w-4" />
                            Partial
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 text-red-600">
                            <AlertTriangle className="h-4 w-4" />
                            No Stock
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowConversionDialog(false)} disabled={conversionLoading || isConverting}>Cancel</Button>
            <Button onClick={handleConvertToSaleBill} disabled={isConverting || conversionLoading || conversionItems.length === 0}>
              {isConverting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <ArrowRight className="h-4 w-4 mr-2" />}
              {isConverting && convertStep ? convertStep : "Create Sale Bill"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Print Preview Dialog */}
      {orderToPrint && (
        <PrintSaleOrderDialog 
          order={orderToPrint.order}
          part={orderToPrint.part}
          settings={settings}
          mode={orderToPrint.mode}
          conversionItems={orderToPrint.conversionItems}
          printedAt={orderToPrint.printedAt}
          onClose={() => setOrderToPrint(null)}
        />
      )}

      <Dialog open={!!printPartChoice} onOpenChange={(open) => { if (!open) setPrintPartChoice(null); }}>
        <DialogContent className="max-w-md" data-testid="sale-order-print-part-dialog">
          <DialogHeader>
            <DialogTitle>Which items to print?</DialogTitle>
            <DialogDescription>
              {printPartChoice?.order?.order_number} is partly billed. Choose the items for the print or PDF.
            </DialogDescription>
          </DialogHeader>
          {(() => {
            const lines = (printPartChoice?.order?.sale_order_items ?? []).filter((l) => !l.deleted_at);
            const ordered = lines.reduce((s, l) => s + (Number(l.order_qty) || 0), 0);
            const pending = lines.reduce((s, l) => s + linePendingQty(l), 0);
            const billed = Math.max(0, ordered - pending);
            const option = (part: SaleOrderPrintPart, label: string, hint: string, pcs: number, tone: string) => (
              <button
                type="button"
                key={part}
                onClick={() => choosePrintPart(part)}
                className={cn("flex w-full items-center justify-between rounded-md border px-3 py-2.5 text-left hover:shadow-sm", tone)}
                data-testid={`sale-order-print-part-${part}`}
              >
                <span>
                  <span className="block text-[15px] font-semibold">{label}</span>
                  <span className="block text-[12px] opacity-80">{hint}</span>
                </span>
                <span className="text-[15px] font-bold tabular-nums">{pcs} pcs</span>
              </button>
            );
            return (
              <div className="grid gap-2">
                {option("pending", "Pending (short) items", "Not billed yet, still to send", pending, "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100")}
                {option("billed", "Billed (converted) items", "Already in the Sale Bill", billed, "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100")}
                {option("full", "Full order", "All items as ordered", ordered, "border-slate-300 bg-white text-slate-800 hover:bg-slate-50")}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {isDesktop && (
        <DesktopContextMenu
          isOpen={rowContextMenu.isOpen}
          position={rowContextMenu.position}
          items={rowContextMenu.contextData ? getOrderContextMenuItems(rowContextMenu.contextData) : []}
          onClose={rowContextMenu.closeMenu}
        />
      )}
    </div>
  );
}
