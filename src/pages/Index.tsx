import { getOrgSettingsRow, useSettings } from "@/hooks/useSettings";
import { WholesaleLauncher } from "@/components/dashboard/WholesaleLauncher";
import { LAUNCHER_VIEW_KEY, isWholesaleDashboardEnabled } from "@/lib/wholesaleLauncher";
import { CleanDashboard } from "@/components/dashboard/CleanDashboard";
import { isCleanDashboardShown, isCleanOverviewHidden } from "@/lib/cleanDashboard";
import { useForceDesktopView } from "@/hooks/useDesktopViewPreference";
import { useState, useRef, useEffect, useMemo } from "react";
import { flushSync } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { prefetchTabPage } from "@/lib/tabPageRegistry";
import { useFieldSalesAccess } from "@/hooks/useFieldSalesAccess";
import { isNativeShell, isStandaloneDisplay } from "@/hooks/useInstallPrompt";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { resolveFirstAllowedPath } from "@/lib/menuPermissions";

import { useContextMenu, useIsDesktop } from "@/hooks/useContextMenu";
import {
  DASHBOARD_MANUAL_REFRESH_OPTIONS,
  DASHBOARD_REFRESH_QUERY_KEYS,
  isDashboardMetricsQueryEnabled,
} from "@/lib/dashboardQueryOptions";
import { fetchCustomerSegmentCounts, type CustomerSegmentCounts } from "@/utils/customerSegments";
import { fetchTotalCustomerCount } from "@/utils/salePartyCustomerMaster";
import {
  NET_PROFIT_KPI_QUERY_HEAD,
  STORED_NET_CAPTION,
  dashboardProfit,
  fetchNetProfitKpis,
} from "@/utils/netProfitKpis";
import { fetchErpDashboardStatsAfterSr } from "@/utils/saleReturnAdjustTotal";
import { isStatementTimeout } from "@/utils/statementTimeout";
import { PageContextMenu, ContextMenuItem } from "@/components/DesktopContextMenu";
import { DashboardSkeleton, MetricCardSkeleton } from "@/components/ui/skeletons";
import {
  Package,
  ShoppingCart,
  FileText,
  TrendingUp,
  Users,
  Store,
  DollarSign,
  Calendar,
  RotateCcw,
  AlertCircle,
  Smartphone,
  MapPin,
  ClipboardList,
  IndianRupee,
  Loader2,
  RefreshCw,
  TrendingDown,
  Minus,
  Megaphone,
  Calculator,
  Layers,
  Building2,
  Archive,
  Eye,
  EyeOff,
  Wallet,
  Download,
} from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { dcViewKeyParts } from "@/utils/dcView";
import { StatsChartsSection } from "@/components/dashboard/StatsChartsSection";
import { ShopSetupChecklist } from "@/components/dashboard/ShopSetupChecklist";
import {
  DashboardMetricCard as AnimatedMetricCard,
  DashboardFiguresHiddenContext,
  HIDDEN_FIGURE_MASK,
} from "@/components/dashboard/DashboardMetricCard";
import { useSlowMovingStock } from "@/hooks/useBusinessInsights";
import {
  DASHBOARD_SLOW_MOVING_IDLE_DAYS,
  INSIGHTS_DEAD_SLOW_MOVING_STATE,
} from "@/utils/dashboardStockHealth";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  TooltipProvider,
} from "@/components/ui/tooltip";
import {
  format,
  formatDistanceToNow,
  startOfMonth,
  startOfQuarter,
  startOfYear,
  endOfMonth,
  endOfQuarter,
  endOfYear,
  subMonths,
  parse,
} from "date-fns";
import { cn } from "@/lib/utils";
import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import { restoreDashboardFilters } from "@/lib/dashboardFilterPersistence";
import { SizeStockDialog } from "@/components/SizeStockDialog";
import { isDashboardCacheDataEvent } from "@/utils/dashboardCacheEvents";
import { useShopScope } from "@/hooks/useShopScope";
import { ShopScopePicker } from "@/components/ShopScopePicker";
import { fetchShopsHideDc, sumNetProfitKpis, sumShopFigures } from "@/lib/data/shopScope";

type DateRangeType = "monthly" | "quarterly" | "yearly" | "all";

type DashStats = {
  total_sales: number;
  invoice_count: number;
  sold_qty: number;
  total_purchase: number;
  purchase_count: number;
  purchase_qty: number;
  customer_count: number;
  supplier_count: number;
  product_count: number;
  total_stock_qty: number;
  total_stock_value: number;
  total_receivables: number;
  pending_count: number;
  gross_profit: number | null;
  cash_collection: number;
  sale_return_total: number;
  sale_return_count: number;
  sale_return_qty: number;
  purchase_return_total: number;
  purchase_return_count: number;
  purchase_return_qty: number;
};

/** Hint only — never auto-fetch when cache is older than this. */
const DASHBOARD_CACHE_STALE_MS = 30 * 60 * 1000;

const MONTH_PICKER_OPTIONS_COUNT = 36;

function buildMonthPickerOptions(count = MONTH_PICKER_OPTIONS_COUNT) {
  const anchor = startOfMonth(new Date());
  return Array.from({ length: count }, (_, i) => {
    const d = subMonths(anchor, i);
    return {
      value: format(d, "yyyy-MM"),
      label: format(d, "MMMM yyyy"),
    };
  });
}

function monthKeyToDate(monthKey: string): Date {
  const parsed = parse(monthKey, "yyyy-MM", new Date());
  return Number.isNaN(parsed.getTime()) ? startOfMonth(new Date()) : startOfMonth(parsed);
}

const getDateRange = (type: DateRangeType, referenceDate?: Date) => {
  const now = referenceDate ?? new Date();
  switch (type) {
    case "monthly":
      return {
        start: format(startOfMonth(now), "yyyy-MM-dd"),
        end: format(endOfMonth(now), "yyyy-MM-dd"),
        label: format(now, "MMMM yyyy"),
      };
    case "quarterly":
      return {
        start: format(startOfQuarter(now), "yyyy-MM-dd"),
        end: format(endOfQuarter(now), "yyyy-MM-dd"),
        label: `Q${Math.ceil((now.getMonth() + 1) / 3)} ${format(now, "yyyy")}`,
      };
    case "yearly":
      return {
        start: format(startOfYear(now), "yyyy-MM-dd"),
        end: format(endOfYear(now), "yyyy-MM-dd"),
        label: format(now, "yyyy"),
      };
    case "all":
      return {
        start: "2000-01-01",
        end: format(endOfYear(now), "yyyy-MM-dd"),
        label: "All Time",
      };
  }
};

/** Per-device "Hide figures" choice for the main dashboard (default: shown). */
const DASHBOARD_HIDE_FIGURES_KEY = "ezzy.dashboard.hideFigures";

function readDashboardFiguresHidden(): boolean {
  try {
    return localStorage.getItem(DASHBOARD_HIDE_FIGURES_KEY) === "1";
  } catch {
    return false;
  }
}

const DesktopDashboard = () => {
  const { currentOrganization, organizationRole } = useOrganization();
  const { hideDc, onlyDc } = useDcVisibility();
  // Owner of several shops: this shop's figures, or several shops' added up.
  const shopScope = useShopScope("dashboard");
  const scopeKeyParts = useMemo(
    () => (shopScope.scopeKey ? (["shops", shopScope.scopeKey] as const) : ([] as const)),
    [shopScope.scopeKey],
  );
  const { orgNavigate: navigate } = useOrgNavigation();
  const { hasAccess: hasFieldSalesAccess, employeeName } = useFieldSalesAccess();
  // Hide the card's Install button only inside an installed / native shell.
  const isFieldAppInstalled = isStandaloneDisplay() || isNativeShell();
  const { isAdmin, hasSpecialPermission, hasMenuAccess, permissions, loading: permissionsLoading } = useUserPermissions();
  // Custom rights: Main Dashboard off → no page, no KPI values, no stats fetch.
  const canAccessMainDashboard =
    permissions === null || hasMenuAccess("main_dashboard");
  const [dateRange, setDateRange] = useState<DateRangeType>("monthly");
  const [selectedMonthKey, setSelectedMonthKey] = useState(() =>
    format(startOfMonth(new Date()), "yyyy-MM"),
  );
  const monthPickerOptions = useMemo(() => {
    const base = buildMonthPickerOptions();
    if (base.some((o) => o.value === selectedMonthKey)) return base;
    const d = monthKeyToDate(selectedMonthKey);
    return [{ value: selectedMonthKey, label: format(d, "MMMM yyyy") }, ...base];
  }, [selectedMonthKey]);

  useDashboardFilterPersistence(
    "",
    currentOrganization?.id,
    useMemo(() => ({ dateRange, selectedMonthKey }), [dateRange, selectedMonthKey]),
    (saved) => {
      restoreDashboardFilters(saved, {
        strings: [
          ["dateRange", (v) => setDateRange(v as DateRangeType)],
          ["selectedMonthKey", setSelectedMonthKey],
        ],
      });
    },
  );

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [metricsLoadRequested, setMetricsLoadRequested] = useState(false);
  const [auxiliaryMetricsEnabled, setAuxiliaryMetricsEnabled] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [cacheTick, setCacheTick] = useState(0);
  const queryClient = useQueryClient();
  const [showSizeStock, setShowSizeStock] = useState(false);
  const [figuresHidden, setFiguresHidden] = useState(readDashboardFiguresHidden);
  const toggleFiguresHidden = () => {
    setFiguresHidden((prev) => {
      const next = !prev;
      try {
        if (next) localStorage.setItem(DASHBOARD_HIDE_FIGURES_KEY, "1");
        else localStorage.removeItem(DASHBOARD_HIDE_FIGURES_KEY);
      } catch {
        /* storage blocked — choice lasts for this session only */
      }
      return next;
    });
  };
  
  // Context menu for desktop right-click
  const isDesktop = useIsDesktop();
  const pageContextMenu = useContextMenu<void>();

  // Dashboard context menu items
  const getDashboardContextMenuItems = (): ContextMenuItem[] => [
    {
      label: "POS Billing",
      icon: ShoppingCart,
      shortcut: "Ctrl+N",
      onClick: () => navigate("/pos-sales"),
    },
    {
      label: "Stock Report",
      icon: Package,
      shortcut: "Ctrl+G",
      onClick: () => navigate("/stock-report"),
    },
    {
      label: "Daily Cash Report",
      icon: Calculator,
      shortcut: "Ctrl+T",
      onClick: () => navigate("/daily-cashier-report"),
    },
    {
      label: "Account Tally (day close)",
      icon: Wallet,
      onClick: () => navigate("/account-tally"),
    },
    {
      label: "Size-wise Stock",
      icon: Layers,
      onClick: () => setShowSizeStock(true),
    },
    { label: "", separator: true, onClick: () => {} },
    {
      label: "Today Sales",
      icon: TrendingUp,
      onClick: () => navigate("/sales-invoice-dashboard"),
    },
    {
      label: "Refresh Dashboard",
      icon: RefreshCw,
      shortcut: "F5",
      onClick: () => handleRefreshAll(),
    },
  ];

  // Handle page right-click (empty area)
  const handlePageContextMenu = (e: React.MouseEvent) => {
    if (!isDesktop) return;
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('a') || target.closest('[role="button"]')) return;
    pageContextMenu.openMenu(e, undefined);
  };
  
  const canViewGrossProfit = isAdmin || hasSpecialPermission("view_gross_profit");
  const canViewNetProfit =
    !permissionsLoading && (permissions === null || hasMenuAccess("net_profit_analysis"));
  const canViewSupplierBalance =
    !permissionsLoading && (permissions === null || hasMenuAccess("supplier_party_balances"));
  
  const { start: startDate, end: endDate, label: dateLabel } = getDateRange(
    dateRange,
    dateRange === "monthly" ? monthKeyToDate(selectedMonthKey) : undefined,
  );

  // "dc-hidden" only while DC is hidden, so the login prefetch still fills the normal key.
  const dashStatsQueryKey = useMemo(
    () =>
      [
        "dashboard-stats",
        currentOrganization?.id,
        startDate,
        endDate,
        ...dcViewKeyParts({ hideDc, onlyDc }),
        ...scopeKeyParts,
      ] as const,
    [currentOrganization?.id, startDate, endDate, hideDc, onlyDc, scopeKeyParts],
  );
  const customerSegmentsQueryKey = useMemo(
    () => ["customer-segment-counts", currentOrganization?.id] as const,
    [currentOrganization?.id],
  );

  const metricsQueryEnabled =
    !permissionsLoading &&
    canAccessMainDashboard &&
    isDashboardMetricsQueryEnabled(
      currentOrganization?.id,
      metricsLoadRequested,
    );

  useEffect(() => {
    if (!currentOrganization?.id || permissionsLoading) return;
    if (!canAccessMainDashboard) {
      setMetricsLoadRequested(false);
      setAuxiliaryMetricsEnabled(false);
      return;
    }
    setMetricsLoadRequested(true);
    setAuxiliaryMetricsEnabled(false);
  }, [currentOrganization?.id, permissionsLoading, canAccessMainDashboard]);

  // Leave dashboard when Main Dashboard right is disabled
  useEffect(() => {
    if (permissionsLoading) return;
    if (canAccessMainDashboard) return;
    const fallback = resolveFirstAllowedPath(hasMenuAccess, permissions, organizationRole);
    navigate(fallback ? `/${fallback}` : "/");
  }, [
    permissionsLoading,
    canAccessMainDashboard,
    hasMenuAccess,
    permissions,
    organizationRole,
    navigate,
  ]);

  useEffect(() => {
    const updatedAt = queryClient.getQueryState(dashStatsQueryKey)?.dataUpdatedAt;
    setLastUpdated(updatedAt ? new Date(updatedAt) : null);
  }, [dateRange, dashStatsQueryKey, queryClient]);

  // Re-render when persisted cache hydrates from IndexedDB (no network).
  useEffect(() => {
    const syncFromCache = () => {
      setCacheTick((n) => n + 1);
      const updatedAt = queryClient.getQueryState(dashStatsQueryKey)?.dataUpdatedAt;
      if (updatedAt && !metricsLoadRequested) {
        setLastUpdated(new Date(updatedAt));
      }
    };
    syncFromCache();
    return queryClient.getQueryCache().subscribe((event) => {
      // Data events only. Every render of this screen tells its queries about their options
      // ("observerOptionsUpdated"), so reacting to observer events redrew the Dashboard without
      // end (Dec 2026: ~100 redraws a second, the PC fully busy while the Dashboard was open).
      if (!isDashboardCacheDataEvent(event)) return;
      const head = String(event.query?.queryKey?.[0] ?? "");
      if (
        head === "dashboard-stats" ||
        head === "net-profit-kpis" ||
        head === "customer-segment-counts"
      ) {
        syncFromCache();
      }
    });
  }, [queryClient, dashStatsQueryKey, metricsLoadRequested]);

  // Manual refresh — only time dashboard cards/charts hit Supabase
  const handleRefreshAll = async () => {
    if (!canAccessMainDashboard) return;
    setIsRefreshing(true);
    try {
      flushSync(() => {
        setMetricsLoadRequested(true);
        setAuxiliaryMetricsEnabled(true);
      });
      // Refetch the period on screen, and drop cached other periods (Monthly /
      // All Time …). Refetching those in the background failed for disk-restored
      // keys with no queryFn, so switching period later showed old figures
      // (FASHION STUDIO: Monthly Gross Profit ₹8,131 vs fresh ₹5,576).
      DASHBOARD_REFRESH_QUERY_KEYS.forEach((key) =>
        queryClient.removeQueries({ queryKey: [key], type: "inactive" }),
      );
      await Promise.all(
        DASHBOARD_REFRESH_QUERY_KEYS.map((key) =>
          queryClient.refetchQueries({ queryKey: [key], type: "active" }),
        ),
      );
      setLastUpdated(new Date());
    } finally {
      setIsRefreshing(false);
    }
  };

  // Master rows plus named bills that were never saved as customers. The stats
  // RPC only counts the customers table, which under-reports the shop.
  const { data: liveCustomerTotal, isFetching: customerTotalFetching, isError: customerTotalError } = useQuery({
    queryKey: ["dashboard-customer-total", currentOrganization?.id, ...scopeKeyParts],
    queryFn: async () => {
      if (!currentOrganization?.id) return 0;
      if (!shopScope.isCrossShop) return fetchTotalCustomerCount(currentOrganization.id);
      const counts = await Promise.all(shopScope.shopIds.map((id) => fetchTotalCustomerCount(id)));
      return counts.reduce((a, b) => a + b, 0);
    },
    enabled: metricsQueryEnabled,
    ...DASHBOARD_MANUAL_REFRESH_OPTIONS,
  });

  // Single RPC call replaces 8-10 separate queries
  const { data: liveDashStats, isFetching: isLoading } = useQuery({
    queryKey: dashStatsQueryKey,
    queryFn: async () => {
      if (!currentOrganization) return null;
      
      if (!shopScope.isCrossShop) {
        const stats = await fetchErpDashboardStatsAfterSr<DashStats>(currentOrganization.id, startDate, endDate, { hideDc, onlyDc });
        setLastUpdated(new Date());
        return stats;
      }
      const shopHideDc = await fetchShopsHideDc((id) => getOrgSettingsRow(queryClient, id), shopScope.shopIds, currentOrganization.id, hideDc);
      const perShop = await Promise.all(
        shopScope.shopIds.map((id) =>
          fetchErpDashboardStatsAfterSr<DashStats>(id, startDate, endDate, { hideDc: shopHideDc.get(id) ?? false, onlyDc }),
        ),
      );
      setLastUpdated(new Date());
      return sumShopFigures(perShop);
    },
    enabled: metricsQueryEnabled,
    ...DASHBOARD_MANUAL_REFRESH_OPTIONS,
    refetchOnMount: true,
  });

  const npaKpisQueryKey = useMemo(
    () =>
      [
        NET_PROFIT_KPI_QUERY_HEAD,
        currentOrganization?.id,
        startDate,
        endDate,
        ...dcViewKeyParts({ hideDc, onlyDc }),
        ...scopeKeyParts,
      ] as const,
    [currentOrganization?.id, startDate, endDate, hideDc, onlyDc, scopeKeyParts],
  );

  const { data: liveNpaKpis, isFetching: npaKpisFetching } = useQuery({
    queryKey: npaKpisQueryKey,
    queryFn: async () => {
      if (!currentOrganization) return null;
      if (!shopScope.isCrossShop) return fetchNetProfitKpis(currentOrganization.id, startDate, endDate, hideDc);
      const shopHideDc = await fetchShopsHideDc((id) => getOrgSettingsRow(queryClient, id), shopScope.shopIds, currentOrganization.id, hideDc);
      const perShop = await Promise.all(
        shopScope.shopIds.map((id) => fetchNetProfitKpis(id, startDate, endDate, shopHideDc.get(id) ?? false)),
      );
      return sumNetProfitKpis(perShop);
    },
    enabled: metricsQueryEnabled && canViewGrossProfit,
    ...DASHBOARD_MANUAL_REFRESH_OPTIONS,
    // staleTime is Infinity, so this only refetches a period a sale/purchase save marked stale.
    refetchOnMount: true,
  });

  const displayedDashStats = useMemo(() => {
    // Never surface cached KPI numbers when Main Dashboard is disabled / rights loading.
    if (permissionsLoading || !canAccessMainDashboard) return null;
    return (
      liveDashStats ??
      queryClient.getQueryData<DashStats>(dashStatsQueryKey) ??
      null
    );
  }, [
    permissionsLoading,
    canAccessMainDashboard,
    liveDashStats,
    queryClient,
    dashStatsQueryKey,
    cacheTick,
  ]);

  const displayedNpaKpis = useMemo(() => {
    if (permissionsLoading || !canAccessMainDashboard || !canViewGrossProfit) return null;
    return (
      liveNpaKpis ??
      queryClient.getQueryData<NonNullable<typeof liveNpaKpis>>(npaKpisQueryKey) ??
      null
    );
  }, [
    permissionsLoading,
    canAccessMainDashboard,
    canViewGrossProfit,
    liveNpaKpis,
    queryClient,
    npaKpisQueryKey,
    cacheTick,
  ]);

  // Defer charts + customer segments until main RPC tiles are ready (faster first paint).
  useEffect(() => {
    if (!metricsLoadRequested) return;
    let cancelled = false;
    const enable = () => {
      if (!cancelled) setAuxiliaryMetricsEnabled(true);
    };
    if (displayedDashStats) {
      if (typeof requestIdleCallback !== "undefined") {
        const id = requestIdleCallback(enable, { timeout: 2500 });
        return () => {
          cancelled = true;
          cancelIdleCallback(id);
        };
      }
      const t = window.setTimeout(enable, 800);
      return () => {
        cancelled = true;
        window.clearTimeout(t);
      };
    }
    const fallback = window.setTimeout(enable, 5000);
    return () => {
      cancelled = true;
      window.clearTimeout(fallback);
    };
  }, [metricsLoadRequested, displayedDashStats]);

  const cachedStatsUpdatedAt = queryClient.getQueryState(dashStatsQueryKey)?.dataUpdatedAt ?? null;

  const { data: liveCustomerSegments, isFetching: segmentsLoading } = useQuery({
    queryKey: customerSegmentsQueryKey,
    enabled: metricsQueryEnabled && auxiliaryMetricsEnabled,
    ...DASHBOARD_MANUAL_REFRESH_OPTIONS,
    queryFn: async () => {
      try {
        return await fetchCustomerSegmentCounts(currentOrganization!.id);
      } catch (error) {
        if (isStatementTimeout(error)) {
          return { vip: 0, regular: 0, risk: 0, lost: 0, total: 0 };
        }
        throw error;
      }
    },
  });

  const {
    data: slowMovingStock,
    isLoading: slowMovingLoading,
    isFetching: slowMovingFetching,
    isError: slowMovingError,
  } = useSlowMovingStock(
    currentOrganization?.id,
    DASHBOARD_SLOW_MOVING_IDLE_DAYS,
    metricsQueryEnabled && auxiliaryMetricsEnabled,
  );
  const slowMovingCount = slowMovingStock?.length ?? 0;
  const slowMovingPending = slowMovingStock === undefined && !slowMovingError;

  const displayedCustomerSegments = useMemo(
    () =>
      liveCustomerSegments ??
      queryClient.getQueryData<CustomerSegmentCounts>(customerSegmentsQueryKey) ??
      null,
    [liveCustomerSegments, queryClient, customerSegmentsQueryKey, cacheTick],
  );


  // Extract metrics from single RPC result (live or persisted cache)
  const salesData = { total: displayedDashStats?.total_sales || 0, count: displayedDashStats?.invoice_count || 0, soldQty: displayedDashStats?.sold_qty || 0 };
  const purchaseData = { total: displayedDashStats?.total_purchase || 0, count: displayedDashStats?.purchase_count || 0, purchaseQty: displayedDashStats?.purchase_qty || 0 };
  const customersCount =
    liveCustomerTotal ??
    (customerTotalError ? displayedDashStats?.customer_count || 0 : 0);
  const customersCountPending =
    metricsLoadRequested && liveCustomerTotal == null && !customerTotalError && customerTotalFetching;
  // product_count / total_stock_qty are get_erp_dashboard_stats aggregates
  // (one RPC), not N product rows painted on this page. A 500ms+ main-thread
  // task after Dashboard load is not explained by these two numbers.
  const productsCount = displayedDashStats?.product_count || 0;
  const suppliersCount = displayedDashStats?.supplier_count || 0;
  const stockData = displayedDashStats?.total_stock_qty || 0;
  const stockValue = displayedDashStats?.total_stock_value || 0;
  // After sale returns (same as Total Sales tile and Net Profit Analysis "S/R Adjusted").
  const profitView = dashboardProfit(displayedNpaKpis);
  const profitData = profitView.profit;
  const npaKpisReady = displayedNpaKpis != null;
  const profitLoading = metricsLoadRequested && npaKpisFetching && npaKpisReady;
  const receivablesData = { total: displayedDashStats?.total_receivables || 0 };
  const saleReturnData = { total: displayedDashStats?.sale_return_total || 0, count: displayedDashStats?.sale_return_count || 0, returnQty: displayedDashStats?.sale_return_qty || 0 };
  const purchaseReturnData = { total: displayedDashStats?.purchase_return_total || 0, count: displayedDashStats?.purchase_return_count || 0, returnQty: displayedDashStats?.purchase_return_qty || 0 };

  // New Updates Panel Component - Maximized height to show all updates
  const NewUpdatesPanel = () => {
    const updates = [
      {
        version: "v1.4.5",
        date: "27/03/2026",
        changes: [
          "Sales Dashboard: actions column sticky to right edge",
          "Customer name single-line display in invoice table",
          "Action icon buttons compact size (h-7 w-7)",
          "Toolbar buttons (Comfortable/Columns/Reset) polished"
        ]
      },
      {
        version: "v1.4.4",
        date: "27/03/2026",
        changes: [
          "Sales Dashboard filter bar right-side blank gap fixed",
          "Stat cards stretch full width with truncation",
          "Filter bar stays in single row with overflow scroll"
        ]
      },
      {
        version: "v1.4.3",
        date: "27/03/2026",
        changes: [
          "Sidebar auto-hide: icon-only mode by default (44px)",
          "Hover to expand sidebar with smooth 0.22s transition",
          "Lock/unlock toggle button at sidebar bottom",
          "Sidebar preference saved to localStorage"
        ]
      },
      {
        version: "v1.4.2",
        date: "26/03/2026",
        changes: [
          "Purchase Bill: Auto-Focus Search Bar setting added",
          "Size Grid Review Mode setting — check prices before adding to bill",
          "Ctrl+A shortcut to add product to purchase bill",
          "Both settings under Settings → Purchase tab"
        ]
      },
      {
        version: "v1.4.1",
        date: "25/03/2026",
        changes: [
          "Purchase Bill: size grid review mode with editable Pur/Sale/MRP per size",
          "Cursor position setting — auto-focus search bar on product add",
          "After size qty entry: direct add to bill or review variant details"
        ]
      },
      {
        version: "v1.4.0",
        date: "20/03/2026",
        changes: [
          "Stock Settlement module with file import support",
          "Product Modify feature inside Purchase Bill screen",
          "DC Purchase feature for non-GST supplier purchases"
        ]
      },
      {
        version: "v1.3.9",
        date: "15/03/2026",
        changes: [
          "Barcode label printing fixes: 38×25mm and 40×25mm 2-up thermal",
          "TSC 80mm roll label layout improvements",
          "Label Designer settings sync via localStorage"
        ]
      },
      {
        version: "v1.3.8",
        date: "10/03/2026",
        changes: [
          "Brand-wise sale report bug fixes",
          "Size-group-based quantity entry with per-org feature flag",
          "Org-level barcode mode: Auto Generate vs Scan/Manual"
        ]
      },
      {
        version: "v1.3.7",
        date: "08/03/2026",
        changes: [
          "IST-aware Supabase date queries for accurate daily reports",
          "Inline calculator for price fields in purchase entry",
          "SIZE_ORDER constant for consistent size sorting"
        ]
      },
      {
        version: "v1.3.6",
        date: "05/03/2026",
        changes: [
          "KS Footwear: PDF download fix on mobile devices",
          "Customer account statement WhatsApp message fix",
          "Payment allocation mismatch fix (Tally bill-by-bill model)"
        ]
      },
      {
        version: "v1.3.5",
        date: "01/03/2026",
        changes: [
          "Purchase Discount and Sale Discount feature with Settings toggle",
          "Discounts auto-apply in Purchase Bills, Sales, and POS",
          "UI color system polish across all dashboards"
        ]
      },
      {
        version: "v1.3.4",
        date: "24/02/2026",
        changes: [
          "Five-phase mobile app redesign — read-only owner dashboard",
          "Mobile POS improvements and bottom navigation polish",
          "Offline indicator for mobile ERP mode"
        ]
      },
      {
        version: "v1.3.3",
        date: "18/02/2026",
        changes: [
          "A4 invoice print footer section fixed",
          "Size selection checkboxes in Add Product",
          "Auto-focus on Product Name in new product dialog"
        ]
      },
      {
        version: "v1.3.2",
        date: "16/02/2026",
        changes: [
          "Improved A4 print layout with proper page sizing",
          "Enhanced print font scaling for all formats"
        ]
      },
      {
        version: "v1.3.1",
        date: "10/02/2026",
        changes: [
          "Purchase entry product cursor position fix",
          "Size group partial selection feature"
        ]
      },
      {
        version: "v1.3.0",
        date: "05/02/2026",
        changes: [
          "Purple theme with improved contrast",
          "White text on sidebar for better visibility",
          "Header & footer styling improvements"
        ]
      },
      {
        version: "v1.2.9",
        date: "04/02/2026",
        changes: [
          "Sidebar font size increased for readability",
          "Menu alignment improvements"
        ]
      },
      {
        version: "v1.2.8",
        date: "02/02/2026",
        changes: [
          "WhatsApp duplicate prevention for invoices",
          "Improved message delivery tracking"
        ]
      },
      {
        version: "v1.2.7",
        date: "31/01/2026",
        changes: [
          "Windows Native UI redesign - WinUI/Fluent style",
          "Clean white dashboard cards with accent borders",
          "Professional enterprise color system"
        ]
      },
      {
        version: "v1.2.6",
        date: "29/01/2026",
        changes: [
          "Draft resume fix for Sale Order Dashboard",
          "Removed total qty box from sales invoice"
        ]
      },
      {
        version: "v1.2.5",
        date: "28/01/2026",
        changes: [
          "Stock validation improvements during invoice edit",
          "Fixed aggregation for same variant multiple entries"
        ]
      },
      {
        version: "v1.2.4",
        date: "27/01/2026",
        changes: [
          "Draft management moved to dashboard banners",
          "Improved draft resume functionality"
        ]
      },
      {
        version: "v1.2.3",
        date: "25/01/2026",
        changes: [
          "Dashboard resolution enhanced to match ERP style",
          "Larger metric cards with better readability"
        ]
      },
      {
        version: "v1.2.2",
        date: "22/01/2026",
        changes: [
          "Bold black font for draft notifications",
          "Enhanced visual hierarchy"
        ]
      },
      {
        version: "v1.2.1",
        date: "20/01/2026",
        changes: [
          "Fixed bugs for better user experience",
          "Performance optimizations"
        ]
      },
      {
        version: "v1.2.0",
        date: "18/01/2026",
        changes: [
          "New dark theme with VASY ERP styling",
          "Vibrant gradient card backgrounds"
        ]
      }
    ];

    return (
      <Card className="border border-border bg-card shadow-elevated h-fit">
        <CardHeader className="bg-muted/30 border-b border-border p-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2 text-card-foreground">
            <div className="p-1.5 rounded-md bg-primary/10">
              <Megaphone className="h-4 w-4 text-primary" />
            </div>
            New Updates
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <ScrollArea className="h-[520px]" showScrollbar>
            <div className="p-3 space-y-3">
              {updates.map((update, index) => (
                <div key={index} className="border-b border-border pb-2 last:border-0 last:pb-0">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm font-semibold text-card-foreground">{update.version}</span>
                    <span className="text-xs text-muted-foreground">{update.date}</span>
                  </div>
                  <ul className="space-y-0.5">
                    {update.changes.map((change, changeIndex) => (
                      <li key={changeIndex} className="text-xs text-muted-foreground flex items-start gap-2">
                        <span className="h-1.5 w-1.5 rounded-full bg-primary mt-1.5 flex-shrink-0" />
                        {change}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </ScrollArea>
        </CardContent>
      </Card>
    );
  };

  const hasMetrics = Boolean(displayedDashStats);
  const showPlaceholders =
    permissionsLoading ||
    !canAccessMainDashboard ||
    (!hasMetrics && (!metricsLoadRequested || isLoading));

  if (!permissionsLoading && !canAccessMainDashboard) {
    return <DashboardSkeleton />;
  }
  const metricsLoading = metricsLoadRequested && isLoading && hasMetrics;
  const displayUpdatedAt =
    lastUpdated ?? (cachedStatsUpdatedAt ? new Date(cachedStatsUpdatedAt) : null);
  const cacheAgeMs = displayUpdatedAt ? Date.now() - displayUpdatedAt.getTime() : null;
  const isCacheStale =
    cacheAgeMs !== null && cacheAgeMs > DASHBOARD_CACHE_STALE_MS && hasMetrics && !isLoading;
  const staleHint = isCacheStale ? " · Data may be stale — Refresh" : "";
  const statusLabel = isLoading && metricsLoadRequested && !hasMetrics
    ? "Loading…"
    : displayUpdatedAt
      ? `Last updated ${formatDistanceToNow(displayUpdatedAt, { addSuffix: true })}${staleHint}`
      : hasMetrics
        ? "Showing last loaded figures · click Refresh for latest"
        : metricsLoadRequested
          ? "Loading dashboard…"
          : "Click Refresh to load dashboard data";
  const scopeLabel = shopScope.isCrossShop
    ? shopScope.shopIds.length > 1
      ? `${shopScope.shopIds.length} shops added up · `
      : `${shopScope.shopName(shopScope.shopIds[0])} · `
    : "";
  const segmentsBusy = metricsLoadRequested && segmentsLoading && !displayedCustomerSegments;

  return (
    <>
    <DashboardFiguresHiddenContext.Provider value={figuresHidden}>
    <TooltipProvider>
    <div 
      className="dashboard-workspace flex w-full min-h-0 flex-1 flex-col bg-slate-50 px-2 pb-2 pt-0 sm:px-3"
      onContextMenu={handlePageContextMenu}
    >
      {/* Desktop Context Menu */}
      <PageContextMenu
        isOpen={pageContextMenu.isOpen}
        position={pageContextMenu.position}
        items={getDashboardContextMenuItems()}
        onClose={pageContextMenu.closeMenu}
        title="Quick Actions"
      />

      {/* Dashboard toolbar — title | filters | actions (right) on one row */}
      <div className="dashboard-toolbar mb-2.5 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
        <div className="mr-1 min-w-0 shrink-0">
          <h1 className="text-lg font-bold leading-none tracking-tight text-teal-700 sm:text-xl">
            Dashboard
          </h1>
          <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            <div className={cn("h-2 w-2 shrink-0 rounded-full", isLoading ? "animate-pulse bg-amber-400" : "bg-emerald-500")} />
            <span className="truncate" data-testid="dashboard-status">{scopeLabel}{statusLabel}</span>
          </div>
        </div>
        <div className="hidden h-9 w-px shrink-0 bg-slate-200 lg:block" aria-hidden />
        {/* Filters */}
        <div className="flex shrink-0 flex-nowrap items-center gap-2" data-testid="dashboard-filters">
          <ShopScopePicker state={shopScope} />
          <div className="flex h-9 items-stretch overflow-hidden rounded-lg border border-slate-200 bg-slate-50 shadow-sm">
            <div className="flex items-center gap-1.5 pl-2.5 pr-1">
              <Calendar className="h-4 w-4 shrink-0 text-slate-500" />
              <Select value={dateRange} onValueChange={(v: DateRangeType) => setDateRange(v)}>
                <SelectTrigger className="h-full w-auto gap-1.5 border-0 bg-transparent px-1 text-sm font-medium text-slate-700 shadow-none focus:ring-0 focus:ring-offset-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-border bg-popover">
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="quarterly">Quarterly</SelectItem>
                  <SelectItem value="yearly">Yearly</SelectItem>
                  <SelectItem value="all">All Time</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center border-l border-slate-200 bg-white px-1">
              {isLoading ? (
                <span className="flex items-center px-2">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
                </span>
              ) : dateRange === "monthly" ? (
                <Select value={selectedMonthKey} onValueChange={setSelectedMonthKey}>
                  <SelectTrigger className="h-full w-auto gap-1.5 border-0 bg-transparent px-2 text-sm font-semibold text-primary shadow-none focus:ring-0 focus:ring-offset-0">
                    <SelectValue placeholder="Select month" />
                  </SelectTrigger>
                  <SelectContent className="max-h-[min(20rem,70vh)] border-border bg-popover">
                    {monthPickerOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="text-sm">
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <span className="whitespace-nowrap px-2 text-sm font-semibold text-primary">{dateLabel}</span>
              )}
            </div>
          </div>
        </div>
        {/* Actions — pinned right */}
        <div className="ml-auto flex shrink-0 flex-nowrap items-center gap-2">
          <div className="flex h-9 items-stretch overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRefreshAll}
              disabled={isRefreshing || isLoading}
              title="Load latest sales, stock, and charts from the server (F5)"
              className="h-full shrink-0 rounded-none px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={cn("mr-1.5 h-4 w-4", (isRefreshing || isLoading) && "animate-spin")} />
              Refresh
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleFiguresHidden}
              aria-pressed={figuresHidden}
              title={figuresHidden ? "Show dashboard figures" : "Hide dashboard figures"}
              className="h-full shrink-0 rounded-none border-l border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {figuresHidden ? (
                <Eye className="mr-1.5 h-4 w-4" />
              ) : (
                <EyeOff className="mr-1.5 h-4 w-4" />
              )}
              {figuresHidden ? "Show" : "Hide"}
            </Button>
          </div>
          {canViewNetProfit && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate("/net-profit-analysis")}
              onPointerEnter={() => prefetchTabPage("net-profit-analysis")}
              onTouchStart={() => prefetchTabPage("net-profit-analysis", { intent: true })}
              title="Open Net Profit Analysis report"
              className="h-9 shrink-0 rounded-lg border-emerald-200 bg-emerald-50 px-3 text-sm font-medium text-emerald-800 shadow-sm hover:bg-emerald-100"
            >
              <TrendingUp className="mr-1.5 h-4 w-4" />
              Net Profit
            </Button>
          )}
          {canViewSupplierBalance && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate("/supplier-party-balances")}
              onPointerEnter={() => prefetchTabPage("supplier-party-balances")}
              onTouchStart={() => prefetchTabPage("supplier-party-balances", { intent: true })}
              title="Open Supplier Balance"
              className="h-9 shrink-0 rounded-lg border-amber-200 bg-amber-50 px-3 text-sm font-medium text-amber-900 shadow-sm hover:bg-amber-100"
            >
              <Building2 className="mr-1.5 h-4 w-4" />
              Supplier Balance
            </Button>
          )}
        </div>
      </div>

      {/* Main Content — single scroll region */}
      <div className="dashboard-body tab-scroll-stable flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
        <div className="space-y-2.5 pb-3 pr-1">
        {isAdmin && currentOrganization?.id && currentOrganization.organization_type === "business" && (
          <ShopSetupChecklist organizationId={currentOrganization.id} />
        )}
        <div className="space-y-2.5 dashboard-metrics-panel">
          {/* Row 1 - Sales Metrics */}
          <section className="dashboard-kpi-section rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
            <h3 className="mb-2 flex items-center gap-2 px-0.5 text-xs font-bold uppercase tracking-wider text-slate-500">
              <span className="h-3.5 w-1 rounded-full bg-sky-500" />
              Sales
            </h3>
            <div className="dashboard-metric-grid grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
            <AnimatedMetricCard
              title="Total Sales"
              value={salesData?.total || 0}
              icon={DollarSign}
              accentColor="bg-blue-500"
              prefetchPath="sales-invoice-dashboard"
              onClick={() => navigate("/sales-invoice-dashboard")}
              tooltip="Stored net after discount and sale-return adjust (dashboard sales summary). Not NPA net. Click to view Sales Dashboard."
              caption={STORED_NET_CAPTION}
              isCurrency
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            <AnimatedMetricCard
              title="Invoices"
              value={salesData?.count || 0}
              icon={FileText}
              accentColor="bg-orange-500"
              prefetchPath="sales-invoice-dashboard"
              onClick={() => navigate("/sales-invoice-dashboard")}
              tooltip="Number of sales invoices generated. Click to view all invoices."
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            <AnimatedMetricCard
              title="Sold Qty"
              value={salesData?.soldQty || 0}
              icon={ShoppingCart}
              accentColor="bg-green-500"
              prefetchPath="stock-report"
              onClick={() => navigate("/stock-report")}
              tooltip="Total quantity of items sold. Click to view Stock Report."
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            <AnimatedMetricCard
              title="S/R Amount"
              value={saleReturnData?.total || 0}
              icon={RotateCcw}
              accentColor="bg-amber-500"
              prefetchPath="sale-returns"
              onClick={() => navigate("/sale-returns")}
              tooltip="Total sale return amount. Click to view Sale Returns."
              isCurrency
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            <AnimatedMetricCard
              title="S/R Qty"
              value={saleReturnData?.returnQty || 0}
              icon={RotateCcw}
              accentColor="bg-slate-500"
              prefetchPath="sale-returns"
              onClick={() => navigate("/sale-returns")}
              tooltip="Total sale return quantity. Click to view Sale Returns."
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            <AnimatedMetricCard
              title="Customers"
              value={customersCount || 0}
              icon={Users}
              accentColor="bg-pink-500"
              prefetchPath="customers"
              onClick={() => navigate("/customers")}
              tooltip="Total customers, including names on bills. Walk-in bills are not counted. Click to manage customers."
              placeholder={showPlaceholders || customersCountPending}
              loading={metricsLoading || customersCountPending}
            />
            </div>
          </section>

          {/* Row 2 - Purchase Metrics */}
          <section className="dashboard-kpi-section rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
            <h3 className="mb-2 flex items-center gap-2 px-0.5 text-xs font-bold uppercase tracking-wider text-slate-500">
              <span className="h-3.5 w-1 rounded-full bg-emerald-500" />
              Purchase
            </h3>
            <div className="dashboard-metric-grid grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
            <AnimatedMetricCard
              title="Total Purchase"
              value={purchaseData?.total || 0}
              icon={ShoppingCart}
              accentColor="bg-emerald-500"
              prefetchPath="purchase-bills"
              onClick={() => navigate("/purchase-bills")}
              tooltip="Purchase bill net: taxable amount plus GST, other charges, and round off. Click to view Purchase Dashboard."
              caption="Incl. GST"
              isCurrency
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            <AnimatedMetricCard
              title="Bills"
              value={purchaseData?.count || 0}
              icon={FileText}
              accentColor="bg-teal-500"
              prefetchPath="purchase-bills"
              onClick={() => navigate("/purchase-bills")}
              tooltip="Number of purchase bills recorded. Click to view all bills."
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            <AnimatedMetricCard
              title="Purchase Qty"
              value={purchaseData?.purchaseQty || 0}
              icon={Package}
              accentColor="bg-orange-500"
              prefetchPath="stock-report"
              onClick={() => navigate("/stock-report")}
              tooltip="Total quantity of items purchased. Click to view Stock Report."
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            <AnimatedMetricCard
              title="P/R Amount"
              value={purchaseReturnData?.total || 0}
              icon={RotateCcw}
              accentColor="bg-amber-500"
              prefetchPath="purchase-return-dashboard"
              onClick={() => navigate("/purchase-return-dashboard")}
              tooltip="Purchase return net, including GST. Click to view Purchase Returns."
              caption="Incl. GST"
              isCurrency
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            <AnimatedMetricCard
              title="P/R Qty"
              value={purchaseReturnData?.returnQty || 0}
              icon={RotateCcw}
              accentColor="bg-slate-500"
              prefetchPath="purchase-return-dashboard"
              onClick={() => navigate("/purchase-return-dashboard")}
              tooltip="Total purchase return quantity. Click to view Purchase Returns."
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            <AnimatedMetricCard
              title="Suppliers"
              value={suppliersCount || 0}
              icon={Store}
              accentColor="bg-violet-500"
              prefetchPath="suppliers"
              onClick={() => navigate("/suppliers")}
              tooltip="Total registered suppliers. Click to manage suppliers."
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            </div>
          </section>

          {/* Row 3 - Inventory & Financial Metrics */}
          <section className="dashboard-kpi-section rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
            <h3 className="mb-2 flex items-center gap-2 px-0.5 text-xs font-bold uppercase tracking-wider text-slate-500">
              <span className="h-3.5 w-1 rounded-full bg-violet-500" />
              Inventory &amp; Financial Overview
            </h3>
            <div className="dashboard-metric-grid grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
            <AnimatedMetricCard
              title="Products"
              value={productsCount || 0}
              icon={Package}
              accentColor="bg-indigo-500"
              prefetchPath="products"
              onClick={() => navigate("/products")}
              tooltip="Total unique products in inventory. Click to view Product Dashboard."
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            <AnimatedMetricCard
              title="Stock Qty"
              value={stockData || 0}
              icon={Package}
              accentColor="bg-cyan-500"
              prefetchPath="stock-report"
              onClick={() => navigate("/stock-report")}
              tooltip="Total items in stock across all variants. Click to view Stock Report."
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            <AnimatedMetricCard
              title="Stock Value"
              value={stockValue || 0}
              icon={DollarSign}
              accentColor="bg-purple-500"
              prefetchPath="stock-report"
              onClick={() => navigate("/stock-report")}
              tooltip="On-hand quantity times purchase rate. GST is not added. Click to view Stock Report."
              caption="Excl. GST"
              isCurrency
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            {canViewGrossProfit && (
              <AnimatedMetricCard
                title="Gross Profit"
                value={profitData || 0}
                icon={TrendingUp}
                accentColor="bg-green-600"
                prefetchPath={canViewNetProfit ? "net-profit-analysis" : "daily-cashier-report"}
                onClick={() => navigate(canViewNetProfit ? "/net-profit-analysis" : "/daily-cashier-report")}
                tooltip="Net sale after sale returns minus purchase cost. Returned goods' cost goes back to stock. Same as Net Profit Analysis with S/R Adjusted."
                caption={profitView.caption}
                isCurrency
                placeholder={showPlaceholders || !npaKpisReady}
                loading={profitLoading}
              />
            )}
            <AnimatedMetricCard
              title="Receivables"
              value={receivablesData?.total || 0}
              icon={AlertCircle}
              accentColor="bg-red-500"
              prefetchPath="customer-party-balances"
              onClick={() => navigate("/customer-party-balances")}
              tooltip="Outstanding on pending/partial invoices (from dashboard stats). For full customer net balance including OB, advance, and CN, open Customer Balances."
              isCurrency
              placeholder={showPlaceholders}
              loading={metricsLoading}
            />
            <AnimatedMetricCard
              title="Stock Health"
              value={slowMovingError ? 0 : slowMovingCount}
              icon={Archive}
              accentColor="bg-amber-500"
              onClick={() => navigate("/insights", { state: INSIGHTS_DEAD_SLOW_MOVING_STATE })}
              tooltip={`${shopScope.isCrossShop ? "This shop only. " : ""}In-stock variants with no sale in 60 days. Click to open Dead / Slow Moving.`}
              caption="Dead / Slow Moving"
              placeholder={showPlaceholders || (slowMovingPending && (slowMovingLoading || !auxiliaryMetricsEnabled))}
              loading={slowMovingFetching && slowMovingStock !== undefined}
            />
            </div>
          </section>

          {/* Field Sales App Section - Only visible for users with field sales access */}
          {hasFieldSalesAccess && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-600">
                <div className="h-1 w-8 rounded-full bg-amber-500" />
                Field Sales App
              </h2>
              <Card className="border border-border bg-card shadow-sm border-l-[3px] border-l-warning">
                <CardHeader className="p-3 pb-2">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-md bg-warning/10">
                      <Smartphone className="h-4 w-4 text-warning" />
                    </div>
                    <div>
                      <CardTitle className="text-sm text-card-foreground">Field Sales Mobile App</CardTitle>
                      <CardDescription className="text-xs text-muted-foreground">
                        Welcome, {employeeName || "Salesman"}
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-4 pt-2">
                  <div className="flex flex-wrap gap-2">
                    <Button 
                      size="sm"
                      onClick={() => navigate("/salesman")}
                      className="h-9 text-sm"
                    >
                      <Smartphone className="mr-1 h-3.5 w-3.5" />
                      Open App
                    </Button>
                    <Button 
                      size="sm"
                      variant="outline" 
                      onClick={() => navigate("/salesman/order/new")}
                      className="h-9 text-sm border-border"
                    >
                      <ClipboardList className="mr-1 h-3.5 w-3.5" />
                      New Order
                    </Button>
                    <Button 
                      size="sm"
                      variant="outline" 
                      onClick={() => navigate("/salesman/customers")}
                      className="h-9 text-sm border-border"
                    >
                      <MapPin className="mr-1 h-3.5 w-3.5" />
                      Customers
                    </Button>
                    <Button 
                      size="sm"
                      variant="outline" 
                      onClick={() => navigate("/salesman/outstanding")}
                      className="h-9 text-sm border-border"
                    >
                      <IndianRupee className="mr-1 h-3.5 w-3.5" />
                      Outstanding
                    </Button>
                    {!isFieldAppInstalled && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate("/salesman?install=1")}
                        className="h-9 text-sm border-warning text-warning hover:bg-warning/10"
                      >
                        <Download className="mr-1 h-3.5 w-3.5" />
                        Install App
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Charts Section */}
          {shopScope.isCrossShop && (
            <p className="-mb-1 text-xs text-muted-foreground" data-testid="dashboard-charts-this-shop">
              Charts and customer groups below are for this shop only.
            </p>
          )}
          <div className="relative">
            <div
              className={cn(figuresHidden && "pointer-events-none select-none blur-md")}
              aria-hidden={figuresHidden || undefined}
            >
              <StatsChartsSection loadEnabled={metricsLoadRequested && auxiliaryMetricsEnabled} />
            </div>
            {figuresHidden && (
              <button
                type="button"
                onClick={toggleFiguresHidden}
                className="absolute inset-0 flex items-center justify-center"
                title="Show dashboard figures"
              >
                <span className="flex items-center gap-2 rounded-full border border-slate-200 bg-white/90 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm">
                  <EyeOff className="h-4 w-4" />
                  Charts hidden · click to show
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Customer Category Cards */}
        <div className="dashboard-segment-grid grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-4">
          <Card
            className="min-h-[88px] cursor-pointer rounded-xl border border-amber-200/70 bg-amber-50 shadow-sm transition-shadow hover:bg-amber-100/80 hover:shadow-md"
            onClick={() => navigate("/sales-analytics?tab=customers")}
            title="Last sale within 90 days and (5+ invoices or ₹50k+ lifetime revenue)"
          >
            <CardContent className="flex min-h-[88px] flex-col items-center justify-center p-4 text-center">
              <div className="flex min-h-[32px] items-center justify-center text-2xl font-bold tabular-nums text-amber-900 sm:text-[1.65rem]">
                {showPlaceholders ? (
                  <span className="text-slate-400">—</span>
                ) : figuresHidden ? (
                  HIDDEN_FIGURE_MASK
                ) : segmentsBusy ? (
                  <Loader2 className="h-6 w-6 animate-spin opacity-70" />
                ) : (
                  displayedCustomerSegments?.vip ?? 0
                )}
              </div>
              <div className="mt-1 text-sm font-semibold text-slate-600">VIP Customer</div>
            </CardContent>
          </Card>
          <Card
            className="min-h-[88px] cursor-pointer rounded-xl border border-emerald-200/70 bg-emerald-50 shadow-sm transition-shadow hover:bg-emerald-100/80 hover:shadow-md"
            onClick={() => navigate("/sales-analytics?tab=customers")}
            title="Active in last 90 days, below VIP thresholds, or no sales yet (CRM only)"
          >
            <CardContent className="flex min-h-[88px] flex-col items-center justify-center p-4 text-center">
              <div className="flex min-h-[32px] items-center justify-center text-2xl font-bold tabular-nums text-emerald-800 sm:text-[1.65rem]">
                {showPlaceholders ? (
                  <span className="text-slate-400">—</span>
                ) : figuresHidden ? (
                  HIDDEN_FIGURE_MASK
                ) : segmentsBusy ? (
                  <Loader2 className="h-6 w-6 animate-spin opacity-70" />
                ) : (
                  displayedCustomerSegments?.regular ?? 0
                )}
              </div>
              <div className="mt-1 text-sm font-semibold text-slate-600">Regular Customer</div>
            </CardContent>
          </Card>
          <Card
            className="min-h-[88px] cursor-pointer rounded-xl border border-orange-200/70 bg-orange-50 shadow-sm transition-shadow hover:bg-orange-100/80 hover:shadow-md"
            onClick={() => navigate("/sales-analytics?tab=customers")}
            title="Last sale between 91 and 365 days ago"
          >
            <CardContent className="flex min-h-[88px] flex-col items-center justify-center p-4 text-center">
              <div className="flex min-h-[32px] items-center justify-center text-2xl font-bold tabular-nums text-orange-900 sm:text-[1.65rem]">
                {showPlaceholders ? (
                  <span className="text-slate-400">—</span>
                ) : figuresHidden ? (
                  HIDDEN_FIGURE_MASK
                ) : segmentsBusy ? (
                  <Loader2 className="h-6 w-6 animate-spin opacity-70" />
                ) : (
                  displayedCustomerSegments?.risk ?? 0
                )}
              </div>
              <div className="mt-1 text-sm font-semibold text-slate-600">Risk Customer</div>
            </CardContent>
          </Card>
          <Card
            className="min-h-[88px] cursor-pointer rounded-xl border border-rose-200/70 bg-rose-50 shadow-sm transition-shadow hover:bg-rose-100/80 hover:shadow-md"
            onClick={() => navigate("/sales-analytics?tab=customers")}
            title="Last sale over 365 days ago (inactive)"
          >
            <CardContent className="flex min-h-[88px] flex-col items-center justify-center p-4 text-center">
              <div className="flex min-h-[32px] items-center justify-center text-2xl font-bold tabular-nums text-rose-800 sm:text-[1.65rem]">
                {showPlaceholders ? (
                  <span className="text-slate-400">—</span>
                ) : figuresHidden ? (
                  HIDDEN_FIGURE_MASK
                ) : segmentsBusy ? (
                  <Loader2 className="h-6 w-6 animate-spin opacity-70" />
                ) : (
                  displayedCustomerSegments?.lost ?? 0
                )}
              </div>
              <div className="mt-1 text-sm font-semibold text-slate-600">Lost Customer</div>
            </CardContent>
          </Card>
        </div>

        {/* New Updates — Collapsible below main content */}
        <details className="group shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1 shadow-sm">
          <summary className="flex cursor-pointer select-none items-center gap-2 py-2 text-sm font-semibold uppercase tracking-wide text-slate-600">
            <Megaphone className="h-4 w-4 text-teal-600" />
            New Updates &amp; Changelog
            <span className="text-xs transition-transform group-open:rotate-180">▼</span>
          </summary>
          <div className="mt-2">
            <NewUpdatesPanel />
          </div>
        </details>
        </div>
      </div>
    </div>
    </TooltipProvider>
    </DashboardFiguresHiddenContext.Provider>
    <SizeStockDialog open={showSizeStock} onOpenChange={setShowSizeStock} />
    </>
  );
};

function readLauncherView(): "apps" | "overview" {
  try {
    return window.localStorage.getItem(LAUNCHER_VIEW_KEY) === "overview" ? "overview" : "apps";
  } catch {
    return "apps";
  }
}

/**
 * Settings → Company → Home page "Wholesale Dashboard" (off by default): home opens on the app
 * icons, with a switch to the usual figures. The figures page (and its queries) loads only when
 * "Overview" is chosen.
 */
const DashboardContent = () => {
  const { data: settings } = useSettings();
  const saleSettings = (settings as { sale_settings?: unknown } | null)?.sale_settings;
  /** Settings → Company "Clean Dashboard": the board of chosen buttons (wins over the Apps launcher). Not on phones. */
  const forceDesktopView = useForceDesktopView();
  const cleanOn = isCleanDashboardShown(saleSettings, forceDesktopView);
  const launcherOn = cleanOn || isWholesaleDashboardEnabled(saleSettings);
  /** Settings → Company "Hide Overview tab": only the buttons, no figures page. */
  const overviewHidden = cleanOn && isCleanOverviewHidden(saleSettings);
  const [savedView, setView] = useState<"apps" | "overview">(readLauncherView);
  const view = overviewHidden ? "apps" : savedView;
  const choose = (next: "apps" | "overview") => {
    setView(next);
    try {
      window.localStorage.setItem(LAUNCHER_VIEW_KEY, next);
    } catch {
      /* storage blocked — the choice lasts for this visit */
    }
  };

  if (!launcherOn) {
    return (
      <div className="h-full min-h-0 flex flex-col">
        <DesktopDashboard />
      </div>
    );
  }
  return (
    <div className="relative h-full min-h-0 flex flex-col">
      {!overviewHidden && (
      <div className="absolute right-3 top-3 z-10 flex rounded-full border border-slate-200 bg-white/90 p-0.5 text-xs font-semibold shadow-sm backdrop-blur" role="tablist" aria-label="Home view">
        {(["apps", "overview"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => choose(v)}
            className={cn(
              "rounded-full px-3 py-1.5 transition-colors",
              view === v ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900",
            )}
          >
            {v === "apps" ? (cleanOn ? "Buttons" : "Apps") : "Overview"}
          </button>
        ))}
      </div>
      )}
      <div className={cn("min-h-0 flex-1", view === "overview" && "pt-10")}>
        {view !== "apps" ? <DesktopDashboard /> : cleanOn ? <CleanDashboard /> : <WholesaleLauncher />}
      </div>
    </div>
  );
};

const Index = () => {
  const { currentOrganization, organizations, loading } = useOrganization();

  // Only redirect if user genuinely has no organizations
  // If organizations exist, we're just waiting for currentOrganization to be set by OrgLayout
  if (!loading && organizations.length === 0) {
    window.location.href = "/organization-setup";
    return null;
  }

  // Show skeleton loader while waiting for currentOrganization to be set
  if (!currentOrganization) {
    return <DashboardSkeleton />;
  }

  return <DashboardContent />;
};

export default Index;
