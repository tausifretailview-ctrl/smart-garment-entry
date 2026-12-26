import { fetchSaleLinesOfPeriod } from "@/lib/data/periodLines";
import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { dcViewKeyParts, filterPurchasesForDcView, filterSaleLinesForDcView, filterSalesForDcView, filterVariantsForDcView, salesSelectForDcView } from "@/utils/dcView";
import { saleRowsForDcView } from "@/utils/dcSaleShare";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import {
  TrendingUp, BarChart3, AlertTriangle, WifiOff, RefreshCw,
  IndianRupee, ShoppingCart, Wallet, Users, Building2, ArrowUpRight,
  ArrowDownRight, Clock, Star, AlertCircle, ReceiptText, Package,
} from "lucide-react";
import { format, subDays, formatDistanceToNow, startOfMonth, endOfMonth } from "date-fns";
import { formatLastFetchedLabel } from "@/utils/formatLastFetched";
import {
  NET_PROFIT_KPI_QUERY_HEAD,
  STORED_NET_CAPTION,
  dashboardProfit,
  fetchNetProfitKpis,
} from "@/utils/netProfitKpis";
import { fetchErpDashboardStatsAfterSr } from "@/utils/saleReturnAdjustTotal";
import { localDayBounds, saleRowCalendarYmd, todayLocalYmd } from "@/lib/localDayBounds";
import {
  MOBILE_ACCOUNTS_PATH,
  MOBILE_HOME_SALE_TYPES,
  MOBILE_POS_PATH,
  MOBILE_PURCHASE_ENTRY_PATH,
  MOBILE_REPORTS_PATH,
  MOBILE_SALES_PATH,
} from "@/lib/mobileShell";
import { useEffect, useState } from "react";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { PullToRefreshIndicator } from "@/components/mobile/PullToRefreshIndicator";
import { invalidateOwnerDashboardQueries } from "@/lib/mobileHubRefresh";
import { withMobileQueryTimeout } from "@/lib/mobileQueryTimeout";
import { MobileModuleNavStrip } from "@/components/mobile/MobileModuleNavStrip";
import { OwnerAllShopsHomeCard } from "@/components/mobile/OwnerAllShopsScreen";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip as RechartsTooltip,
  AreaChart, Area,
} from "recharts";
import { useCustomerPartyBalanceOrgWindow } from "@/hooks/useCustomerPartyBalanceOrgWindow";
import { useSupplierOrgBalanceWindow } from "@/hooks/useSupplierOrgBalanceWindow";
import { resolveFirstAllowedPath } from "@/lib/menuPermissions";
import { useMobileUiTheme } from "@/hooks/useMobileUiTheme";
import { OwnerNotificationsButton } from "@/components/OwnerNotificationsButton";
import { ShopChatButton } from "@/components/shop-chat/ShopChatButton";
import { ShellHeader, StatCell, SectionHead, ListRow, Panel, EmptyNote } from "@/components/mobile/premium";
import { shopDisplayName } from "@/lib/shopShortName";
import { OwnerShopName } from "@/components/mobile/OwnerShopSwitcher";

/* ─── helpers ─── */
const fmt = (v: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(v);

const fmtShort = (v: number) =>
  v >= 10000000 ? `₹${(v / 10000000).toFixed(1)}Cr` :
  v >= 100000 ? `₹${(v / 100000).toFixed(1)}L` :
  v >= 1000 ? `₹${(v / 1000).toFixed(1)}K` :
  `₹${Math.round(v).toLocaleString("en-IN")}`;

const BALANCE_STALE_MS = 2 * 60 * 1000;

type ErpDashboardStats = {
  total_sales: number;
  invoice_count: number;
  total_purchase: number;
  purchase_count: number;
  gross_profit: number | null;
  cash_collection: number;
};

type StatCardConfig = {
  label: string;
  value: number;
  sub: string;
  icon: React.ElementType;
  gradient: string;
  iconBg: string;
  iconColor: string;
  valueClass?: string;
  loading: boolean;
  path: string;
};

/* ─── Skeleton for stat cards ─── */
const StatCardSkeleton = () => (
  <div className="rounded-2xl p-3.5 border border-border/30 shadow-sm bg-card">
    <Skeleton className="h-3 w-16 mb-2" />
    <Skeleton className="h-6 w-24 mb-1" />
    <Skeleton className="h-3 w-12" />
  </div>
);

const TodayHeroSkeleton = () => (
  <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-4">
    <Skeleton className="h-3 w-28 mb-4 bg-white/10" />
    <div className="grid grid-cols-2 gap-4 mb-4">
      <Skeleton className="h-10 w-full bg-white/10" />
      <Skeleton className="h-10 w-full bg-white/10" />
    </div>
    <Skeleton className="h-3 w-full mb-2 bg-white/10" />
    <Skeleton className="h-3 w-4/5 bg-white/10" />
  </div>
);

/* ─── Main Component ─── */
export const OwnerDashboard = () => {
  const theme = useMobileUiTheme();
  const { currentOrganization, organizationRole } = useOrganization();
  const { hideDc, onlyDc } = useDcVisibility();
  const { orgNavigate } = useOrgNavigation();
  const { isOnline } = useNetworkStatus();
  const queryClient = useQueryClient();
  const { hasMenuAccess, permissions, loading: permissionsLoading } = useUserPermissions();
  // User Rights: Main Dashboard off → no KPI cards / values (same as desktop Index).
  const canAccessMainDashboard =
    permissions === null || hasMenuAccess("main_dashboard");

  const today = todayLocalYmd();
  const monthStart = format(startOfMonth(new Date()), "yyyy-MM-dd");
  const monthEnd = format(endOfMonth(new Date()), "yyyy-MM-dd");
  const [heroPeriod, setHeroPeriod] = useState<"today" | "month">("today");
  const statsStart = theme === "premium" && heroPeriod === "month" ? monthStart : today;
  const statsEnd = theme === "premium" && heroPeriod === "month" ? monthEnd : today;
  const { startIso: todayStartIso, endIso: todayEndIso } = localDayBounds(today, today);
  const orgId = currentOrganization?.id;
  const kpisEnabled = !!orgId && !permissionsLoading && canAccessMainDashboard;

  const { scrollRef, isRefreshing, pullHandlers, refresh: handleRefresh } = usePullToRefresh(
    () => invalidateOwnerDashboardQueries(queryClient)
  );

  /* Greeting */
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good Morning" : hour < 17 ? "Good Afternoon" : "Good Evening";

  /* ── Primary KPI: today's stats (single RPC) ── */
  const {
    data: dashStats,
    isLoading: dashLoading,
    isSuccess: dashReady,
    isFetching: dashFetching,
    dataUpdatedAt: dashUpdatedAt,
  } = useQuery({
    queryKey: ["owner-erp-dashboard-stats", orgId, statsStart, statsEnd, hideDc, ...dcViewKeyParts({ onlyDc })],
    queryFn: async () => {
      if (!orgId) return null;
      return withMobileQueryTimeout(() =>
        fetchErpDashboardStatsAfterSr<ErpDashboardStats>(orgId, statsStart, statsEnd, { hideDc, onlyDc }),
      );
    },
    enabled: kpisEnabled,
    staleTime: BALANCE_STALE_MS,
    refetchInterval: false,
    retry: 1,
  });

  const {
    data: npaKpis,
    isLoading: npaKpisLoading,
  } = useQuery({
    queryKey: [NET_PROFIT_KPI_QUERY_HEAD, orgId, statsStart, statsEnd, ...dcViewKeyParts({ hideDc, onlyDc })],
    queryFn: async () => {
      if (!orgId) return null;
      return withMobileQueryTimeout(() => fetchNetProfitKpis(orgId, statsStart, statsEnd, hideDc));
    },
    enabled: kpisEnabled,
    staleTime: BALANCE_STALE_MS,
    refetchInterval: false,
    retry: 1,
  });

  /* ── Primary KPI: same Net Receivable as Customer Balances ── */
  const { window: partyReceivablesWindow, isLoading: receivablesLoading } =
    useCustomerPartyBalanceOrgWindow(orgId, {
      staleTime: BALANCE_STALE_MS,
      enabled: kpisEnabled,
    });

  /* ── Primary KPI: org supplier payables (S-JS — same as Accounts Outstanding) ── */
  const { window: supplierOrgWindow, isLoading: supplierLoading } = useSupplierOrgBalanceWindow(
    orgId,
    {
      staleTime: BALANCE_STALE_MS,
      enabled: kpisEnabled,
    },
  );

  /* Defer secondary sections until main KPI cards are ready */
  const [deferredReady, setDeferredReady] = useState(false);
  useEffect(() => {
    if (!dashReady) return;
    let cancelled = false;
    const enable = () => {
      if (!cancelled) setDeferredReady(true);
    };
    if (typeof requestIdleCallback !== "undefined") {
      const id = requestIdleCallback(enable, { timeout: 1200 });
      return () => {
        cancelled = true;
        cancelIdleCallback(id);
      };
    }
    const t = window.setTimeout(enable, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [dashReady]);

  const deferredEnabled = deferredReady && kpisEnabled;

  /* ── Deferred: Sales trend (7 days) ── */
  const { data: salesTrend } = useQuery({
    queryKey: ["owner-sales-trend", currentOrganization?.id, hideDc, ...dcViewKeyParts({ onlyDc })],
    queryFn: async () => {
      if (!currentOrganization) return [];
      return withMobileQueryTimeout(async () => {
        const days = Array.from({ length: 7 }, (_, i) => subDays(new Date(), 6 - i));
        const startDate = format(days[0], "yyyy-MM-dd");
        const endDate = format(days[6], "yyyy-MM-dd");
        const { startIso, endIso } = localDayBounds(startDate, endDate);
        // Every bill of the week, past the server's 1,000-row limit.
        const trendRows = await fetchAllRows<{ id: string; net_amount: number | null; sale_date: string; created_at: string }>(() => {
          let trendQuery = supabase
            .from("sales")
            .select("id, net_amount, sale_date, created_at")
            .eq("organization_id", currentOrganization.id)
            .is("deleted_at", null)
            .eq("is_cancelled", false)
            .in("sale_type", [...MOBILE_HOME_SALE_TYPES])
            .gte("sale_date", startIso)
            .lte("sale_date", endIso);
          // DC hidden: all-DC bills out, DC share of mixed bills out.
          if (hideDc) trendQuery = trendQuery.eq("is_dc_bill", false);
          return trendQuery.order("sale_date").order("id");
        });
        const data = await saleRowsForDcView(supabase, trendRows, { hideDc, onlyDc });
        return days.map((d) => {
          const dayStr = format(d, "yyyy-MM-dd");
          const label = format(d, "EEE");
          const daySales = data?.filter((s) => saleRowCalendarYmd(s) === dayStr) || [];
          return { name: label, sales: daySales.reduce((s, r) => s + (r.net_amount || 0), 0) };
        });
      });
    },
    enabled: deferredEnabled,
    staleTime: 120000,
    retry: 1,
  });

  /* ── Deferred: Recent activity (last 10) ── */
  const { data: recentActivity, isLoading: activityLoading } = useQuery({
    queryKey: ["owner-recent-activity", currentOrganization?.id, hideDc, ...dcViewKeyParts({ onlyDc })],
    queryFn: async () => {
      if (!currentOrganization) return [];
      return withMobileQueryTimeout(async () => {
        let recentSales = supabase
          .from("sales")
          .select(salesSelectForDcView("id, sale_number, net_amount, created_at, customer_name", { onlyDc }))
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null);
        let recentPurchases = supabase
          .from("purchase_bills")
          .select("id, software_bill_no, net_amount, created_at, supplier_name")
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null);
        // DC hidden: all-DC bills and DC purchase bills left out of the feed.
        // DC User: only bills with a DC line and DC purchase bills, no receipts.
        recentSales = filterSalesForDcView(recentSales, { hideDc, onlyDc });
        recentPurchases = filterPurchasesForDcView(recentPurchases, { hideDc, onlyDc });
        const [{ data: sales }, { data: purchases }, { data: vouchers }] = await Promise.all([
          recentSales.order("created_at", { ascending: false }).limit(5),
          recentPurchases.order("created_at", { ascending: false }).limit(5),
          onlyDc
            ? Promise.resolve({ data: [] as Array<{ id: string; voucher_number: string; total_amount: number | null; created_at: string | null; description: string | null }> })
            : supabase
                .from("voucher_entries")
                .select("id, voucher_number, total_amount, created_at, voucher_type, description")
                .eq("organization_id", currentOrganization.id)
                .eq("voucher_type", "receipt")
                .is("deleted_at", null)
                .order("created_at", { ascending: false })
                .limit(5),
        ]);

        const items = [
          ...(sales || []).map((s) => ({
            id: s.id, type: "sale" as const, desc: `Sale ${s.sale_number} — ${s.customer_name || "Walk-in"}`,
            amount: s.net_amount || 0, time: s.created_at,
          })),
          ...(purchases || []).map((p) => ({
            id: p.id, type: "purchase" as const, desc: `Purchase ${p.software_bill_no || ""} — ${p.supplier_name || ""}`,
            amount: Number(p.net_amount) || 0, time: p.created_at,
          })),
          ...(vouchers || []).map((v) => ({
            id: v.id, type: "payment" as const, desc: `Receipt ${v.voucher_number} — ${v.description || ""}`,
            amount: Number(v.total_amount) || 0, time: v.created_at,
          })),
        ];
        items.sort((a, b) => new Date(b.time!).getTime() - new Date(a.time!).getTime());
        return items.slice(0, 10);
      });
    },
    enabled: deferredEnabled,
    staleTime: 60000,
    retry: 1,
  });

  /* ── Deferred: CN drift alerts ── */
  const { data: cnDrift, isLoading: cnDriftLoading } = useQuery({
    queryKey: ["owner-cn-drift", currentOrganization?.id, today],
    queryFn: async () => {
      if (!currentOrganization) return { count: 0, customers: [] as string[] };
      return withMobileQueryTimeout(async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sb = supabase as any;
        const { data, error } = await sb
          .from("cn_drift_alerts")
          .select("customer_id, delta, severity")
          .eq("organization_id", currentOrganization.id)
          .eq("check_date", today)
          .neq("severity", "ok");
        if (error) {
          console.warn("cn_drift_alerts query failed (table may not be deployed yet):", error.message);
          return { count: 0, customers: [] };
        }
        const rows = (data || []) as unknown as Array<{ customer_id: string }>;
        return { count: rows.length, customers: rows.map((r) => r.customer_id) };
      });
    },
    enabled: deferredEnabled,
    staleTime: 300000,
    retry: 1,
  });

  /* ── Deferred: Low stock (qty < 5) ── */
  const { data: lowStock, isLoading: lowStockLoading } = useQuery({
    queryKey: ["owner-low-stock", currentOrganization?.id, hideDc, ...dcViewKeyParts({ onlyDc })],
    queryFn: async () => {
      if (!currentOrganization) return [];
      return withMobileQueryTimeout(async () => {
        let lowQuery = supabase
          .from("product_variants")
          .select("id, size, color, stock_qty, barcode, products!inner(product_name, brand, organization_id)")
          .eq("organization_id", currentOrganization.id)
          .eq("products.organization_id", currentOrganization.id)
          .lt("stock_qty", 5)
          .gte("stock_qty", 0);
        lowQuery = filterVariantsForDcView(lowQuery, { hideDc, onlyDc });
        const { data } = await lowQuery.order("stock_qty", { ascending: true }).limit(5);
        return (data || []).map((v) => ({
          id: v.id,
          name: v.products.product_name,
          brand: v.products.brand,
          size: v.size,
          color: v.color,
          qty: v.stock_qty || 0,
        }));
      });
    },
    enabled: deferredEnabled,
    staleTime: 120000,
    retry: 1,
  });

  /* ── Deferred: Top selling today ── */
  const { data: topSelling, isLoading: topSellingLoading } = useQuery({
    queryKey: ["owner-top-selling", currentOrganization?.id, today, hideDc, ...dcViewKeyParts({ onlyDc })],
    queryFn: async () => {
      if (!currentOrganization) return [];
      return withMobileQueryTimeout(async () => {
        const data = await fetchSaleLinesOfPeriod<{ product_name: string; size: string; quantity: number | null; line_total: number | null }>({
          organizationId: currentOrganization.id,
          startIso: todayStartIso,
          endIso: todayEndIso,
          columns: "product_name, size, quantity, line_total",
          refine: (query) => filterSaleLinesForDcView(query, { hideDc, onlyDc }),
        });

        const map = new Map<string, { name: string; size: string; qty: number; revenue: number }>();
        data.forEach((item) => {
          const key = `${item.product_name}||${item.size}`;
          const existing = map.get(key) || { name: item.product_name, size: item.size, qty: 0, revenue: 0 };
          existing.qty += item.quantity || 0;
          existing.revenue += item.line_total || 0;
          map.set(key, existing);
        });
        return [...map.values()].sort((a, b) => b.qty - a.qty).slice(0, 5);
      });
    },
    enabled: deferredEnabled,
    staleTime: 60000,
    retry: 1,
  });

  const totalSales = dashStats?.total_sales ?? 0;
  const salesCount = dashStats?.invoice_count ?? 0;
  const totalPurchase = dashStats?.total_purchase ?? 0;
  const purchaseCount = dashStats?.purchase_count ?? 0;
  // After sale returns (same as Net Profit Analysis "S/R Adjusted").
  const profitView = dashboardProfit(npaKpis);
  const grossProfit = profitView.profit;
  const cashCollection = dashStats?.cash_collection ?? 0;
  const profitMarginPct = profitView.hasSales ? profitView.marginPercent.toFixed(1) : "0.0";
  const profitLoading = dashLoading || npaKpisLoading;

  const periodIsMonth = theme === "premium" && heroPeriod === "month";
  const periodSaleLabel = periodIsMonth ? "This Month's Sale" : "Today's Sale";
  const periodPurchaseLabel = periodIsMonth ? "This Month's Purchase" : "Today's Purchase";
  const periodProfitLabel = periodIsMonth ? "This Month's Profit" : "Today's Profit";
  const periodBillsSub = periodIsMonth ? "this month" : "today";
  const lastFetchedLabel = formatLastFetchedLabel(dashUpdatedAt, {
    fetching: isRefreshing || (dashFetching && !dashLoading),
  });

  const customerOs = partyReceivablesWindow.netReceivable;
  const supplierOs = supplierOrgWindow.totalPayableCr;
  const suppliersPending = supplierOrgWindow.payableSupplierCount;

  /* ── Stat cards config ── */
  const statCards: StatCardConfig[] = [
    {
      label: periodSaleLabel,
      value: totalSales,
      sub: `${STORED_NET_CAPTION} · ${salesCount} bill${salesCount === 1 ? "" : "s"} ${periodBillsSub}`,
      icon: IndianRupee,
      gradient: "bg-gradient-to-br from-emerald-500/15 via-emerald-500/8 to-card",
      iconBg: "bg-emerald-500/20",
      iconColor: "text-emerald-600",
      loading: dashLoading,
      path: MOBILE_SALES_PATH,
    },
    {
      label: periodPurchaseLabel,
      value: totalPurchase,
      sub: `${purchaseCount} bill${purchaseCount === 1 ? "" : "s"} ${periodBillsSub}`,
      icon: ShoppingCart,
      gradient: "bg-gradient-to-br from-amber-500/15 via-amber-500/8 to-card",
      iconBg: "bg-amber-500/20",
      iconColor: "text-amber-600",
      loading: dashLoading,
      path: "/owner-purchases",
    },
    {
      label: periodProfitLabel,
      value: grossProfit,
      sub: `${profitView.caption} · ${profitMarginPct}% ${profitView.marginCaption}`,
      icon: TrendingUp,
      gradient: "bg-gradient-to-br from-primary/15 via-primary/8 to-card",
      iconBg: "bg-primary/20",
      iconColor: "text-primary",
      valueClass: grossProfit >= 0 ? "text-emerald-600" : "text-destructive",
      loading: profitLoading,
      path: `${MOBILE_REPORTS_PATH}?report=profit-loss`,
    },
    {
      label: "Payment Received",
      value: cashCollection,
      sub: "Cash + UPI + Card",
      icon: Wallet,
      gradient: "bg-gradient-to-br from-teal-500/15 via-teal-500/8 to-card",
      iconBg: "bg-teal-500/20",
      iconColor: "text-teal-600",
      loading: dashLoading,
      path: `${MOBILE_REPORTS_PATH}?report=payment-collection`,
    },
    {
      label: "Customer O/S",
      value: customerOs,
      sub: "Net receivable (Customer Balances)",
      icon: Users,
      gradient: "bg-gradient-to-br from-rose-500/15 via-rose-500/8 to-card",
      iconBg: "bg-rose-500/20",
      iconColor: "text-rose-600",
      valueClass: "text-destructive",
      loading: receivablesLoading,
      path: "/customer-party-balances",
    },
    {
      label: "Supplier O/S",
      value: supplierOs,
      sub: `${suppliersPending} supplier${suppliersPending === 1 ? "" : "s"} pending`,
      icon: Building2,
      gradient: "bg-gradient-to-br from-orange-500/15 via-orange-500/8 to-card",
      iconBg: "bg-orange-500/20",
      iconColor: "text-orange-600",
      valueClass: "text-destructive",
      loading: supplierLoading,
      path: `${MOBILE_REPORTS_PATH}?report=supplier-balance`,
    },
  ];

  const activityIcon = { sale: ArrowUpRight, purchase: ArrowDownRight, payment: Wallet };
  const activityColor = { sale: "text-success", purchase: "text-warning", payment: "text-primary" };
  const activityBg = { sale: "bg-success/10", purchase: "bg-warning/10", payment: "bg-primary/10" };

  useEffect(() => {
    if (permissionsLoading) return;
    if (canAccessMainDashboard) return;
    const fallback = resolveFirstAllowedPath(hasMenuAccess, permissions, organizationRole);
    orgNavigate(fallback ? `/${fallback}` : "/pos-sales");
  }, [
    permissionsLoading,
    canAccessMainDashboard,
    hasMenuAccess,
    permissions,
    organizationRole,
    orgNavigate,
  ]);

  if (permissionsLoading || !canAccessMainDashboard) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (theme === "premium") {
    const quickActions = [
      { label: "New bill", icon: ReceiptText, path: MOBILE_POS_PATH, tint: "bg-blue-50 text-blue-600" },
      { label: "Purchase", icon: ShoppingCart, path: MOBILE_PURCHASE_ENTRY_PATH, tint: "bg-amber-50 text-amber-600" },
      { label: "Stock", icon: Package, path: "/owner-stock", tint: "bg-emerald-50 text-emerald-600" },
      { label: "Accounts", icon: Wallet, path: MOBILE_ACCOUNTS_PATH, tint: "bg-violet-50 text-violet-600" },
    ];
    const shellIconButton =
      "ez-press h-10 w-10 rounded-full bg-[var(--ez-shell-fill)] text-[var(--ez-shell-text)] ring-1 ring-inset ring-[var(--ez-shell-line)] hover:bg-white/20 hover:text-white active:bg-white/25";
    return (
      <div
        ref={scrollRef}
        className="ez h-full min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-[var(--ez-ground)] pb-[calc(4.25rem+env(safe-area-inset-bottom,0px)+1.5rem)]"
        {...pullHandlers}
      >
        <PullToRefreshIndicator visible={isRefreshing} />

        {/* ── HEADER: greeting + the period's two headline numbers ── */}
        <ShellHeader
          title={greeting}
          kicker={
            <>
              <OwnerShopName label={shopDisplayName(currentOrganization)} className="align-bottom" /> ·{" "}
              {format(new Date(), "EEE, d MMM")}
            </>
          }
          action={
            <div className="flex shrink-0 items-center gap-1.5">
              <ShopChatButton className={shellIconButton} iconClassName="h-5 w-5" badgeClassName="-top-0.5 -right-0.5" />
              <OwnerNotificationsButton
                className={shellIconButton}
                iconClassName="h-5 w-5"
                badgeClassName="-top-0.5 -right-0.5"
              />
              <button
                type="button"
                onClick={handleRefresh}
                aria-label="Refresh dashboard"
                className={cn(shellIconButton, "flex items-center justify-center")}
              >
                <RefreshCw className={cn("h-[18px] w-[18px]", isRefreshing && "animate-spin")} />
              </button>
            </div>
          }
        >
          <div className="mb-3 flex items-center gap-3">
            <div className="flex flex-1 rounded-full bg-[var(--ez-shell-fill)] p-1 ring-1 ring-inset ring-[var(--ez-shell-line)]">
              {(["today", "month"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setHeroPeriod(p)}
                  aria-pressed={heroPeriod === p}
                  className={cn(
                    "h-9 flex-1 rounded-full px-3 text-[13px] font-semibold transition-colors duration-200",
                    heroPeriod === p ? "bg-white text-[var(--ez-accent-700)] shadow-sm" : "text-[var(--ez-shell-text)]",
                  )}
                >
                  {p === "today" ? "Today" : "This month"}
                </button>
              ))}
            </div>
            {lastFetchedLabel ? (
              <p className="shrink-0 text-right text-[11px] font-medium leading-tight text-[var(--ez-shell-muted)]">
                {lastFetchedLabel}
              </p>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="min-w-0 rounded-2xl bg-[var(--ez-shell-fill)] px-3.5 py-3 ring-1 ring-inset ring-[var(--ez-shell-line)]">
              <p className="truncate text-[12px] font-medium leading-tight text-[var(--ez-shell-muted)]">
                {periodIsMonth ? "Revenue this month" : "Revenue today"}
              </p>
              <p className="num mt-1.5 truncate text-[26px] font-bold leading-none tracking-[-0.02em]">
                {dashLoading ? "—" : fmtShort(totalSales)}
              </p>
              <p className="mt-1.5 line-clamp-2 text-[10.5px] font-medium leading-tight text-[var(--ez-shell-muted)]">
                {STORED_NET_CAPTION}
              </p>
            </div>
            <div className="min-w-0 rounded-2xl bg-[var(--ez-shell-fill)] px-3.5 py-3 ring-1 ring-inset ring-[var(--ez-shell-line)]">
              <p className="truncate text-[12px] font-medium leading-tight text-[var(--ez-shell-muted)]">Gross profit</p>
              <p
                className={cn(
                  "num mt-1.5 truncate text-[26px] font-bold leading-none tracking-[-0.02em]",
                  grossProfit >= 0 ? "text-[var(--ez-shell-credit)]" : "text-[var(--ez-shell-debit)]",
                )}
              >
                {profitLoading ? "—" : fmtShort(grossProfit)}
              </p>
              <p className="mt-1.5 line-clamp-2 text-[10.5px] font-medium leading-tight text-[var(--ez-shell-muted)]">
                {profitView.caption}
              </p>
            </div>
          </div>
          <div className="num mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] font-medium leading-[1.4] text-[var(--ez-shell-muted)]">
            <span>
              Bills <strong className="font-semibold text-[var(--ez-shell-text)]">{salesCount}</strong> sales ·{" "}
              <strong className="font-semibold text-[var(--ez-shell-text)]">{purchaseCount}</strong> purchases
            </span>
            <span>
              Collected <strong className="font-semibold text-[var(--ez-shell-credit)]">{fmtShort(cashCollection)}</strong>
            </span>
            <span>
              O/S{" "}
              <strong className="font-semibold text-[var(--ez-shell-debit)]">
                {receivablesLoading ? "…" : fmtShort(customerOs)}
              </strong>
            </span>
          </div>
        </ShellHeader>

        <div className="ez-stagger space-y-3 px-3 pt-3">
          {!isOnline && (
            <p className="rounded-2xl bg-red-50 px-3.5 py-3 text-[13px] font-semibold text-[var(--ez-debit)]">
              Offline — showing cached data
            </p>
          )}

          {/* ── QUICK ACTIONS: the entries used most, one tap from Home ── */}
          <div className="ez-card grid grid-cols-4 gap-1 px-2 py-3" data-testid="home-quick-actions">
            {quickActions.map((a) => (
              <button
                key={a.label}
                type="button"
                onClick={() => orgNavigate(a.path)}
                className="ez-press flex min-w-0 flex-col items-center gap-1.5 rounded-xl py-1"
              >
                <span className={cn("flex h-12 w-12 items-center justify-center rounded-2xl", a.tint)}>
                  <a.icon className="h-[22px] w-[22px]" strokeWidth={2} />
                </span>
                <span className="w-full truncate text-center text-[12px] font-semibold leading-tight text-[var(--ez-ink)]">
                  {a.label}
                </span>
              </button>
            ))}
          </div>

          {/* ── ALL SHOPS: owner of several shops (Patel R Choice) ── */}
          <OwnerAllShopsHomeCard premium onOpen={() => orgNavigate("/owner-all-shops")} />

          {/* ── KPI CARDS — the same six statCards, 2-up ── */}
          <div className="grid grid-cols-2 gap-2.5">
            {statCards.map((card) => (
              <StatCell
                key={card.label}
                label={card.label}
                value={fmtShort(card.value)}
                sub={card.sub}
                icon={
                  <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full", card.iconBg)}>
                    <card.icon className={cn("h-3.5 w-3.5", card.iconColor)} />
                  </span>
                }
                tone={
                  card.valueClass?.includes("destructive")
                    ? "debit"
                    : card.valueClass?.includes("emerald")
                      ? "credit"
                      : "ink"
                }
                loading={card.loading}
                onClick={() => orgNavigate(card.path)}
              />
            ))}
          </div>

          {/* ── 7-DAY BARS ── */}
          {salesTrend && salesTrend.length > 0 ? (
            <Panel className="px-3.5 pb-3.5 pt-3">
              <div className="mb-3 flex items-baseline justify-between">
                <p className="ez-section">Sales · last 7 days</p>
                <p className="text-[12px] font-medium text-[var(--ez-muted)]">
                  avg {fmtShort(salesTrend.reduce((s, d) => s + d.sales, 0) / salesTrend.length)}
                </p>
              </div>
              {(() => {
                const peak = Math.max(...salesTrend.map((d) => d.sales), 1);
                return (
                  <>
                    <div className="grid h-[84px] grid-cols-7 items-end gap-2">
                      {salesTrend.map((d) => (
                        <div
                          key={d.name}
                          style={{ height: `${Math.max(4, (d.sales / peak) * 100)}%` }}
                          className={cn(
                            "rounded-t-md transition-[height] duration-500 ease-out",
                            d.sales >= peak ? "bg-[var(--ez-accent)]" : "bg-[#bfdbfe]",
                          )}
                        />
                      ))}
                    </div>
                    <div className="mt-2 grid grid-cols-7 gap-2">
                      {salesTrend.map((d) => (
                        <p key={d.name} className="text-center text-[11px] font-medium leading-none text-[var(--ez-muted)]">
                          {d.name}
                        </p>
                      ))}
                    </div>
                  </>
                );
              })()}
            </Panel>
          ) : null}

          {/* ── RECENT ACTIVITY ── */}
          <div>
            <SectionHead title="Recent activity" />
            <Panel>
              {activityLoading ? (
                <EmptyNote>Loading…</EmptyNote>
              ) : recentActivity && recentActivity.length > 0 ? (
                recentActivity.map((item) => (
                  <ListRow
                    key={item.id}
                    label={item.desc}
                    sub={item.time ? formatDistanceToNow(new Date(item.time), { addSuffix: true }) : undefined}
                    value={item.type === "purchase" ? `-${fmtShort(item.amount)}` : fmtShort(item.amount)}
                    tone={item.type === "purchase" ? "debit" : item.type === "payment" ? "credit" : "ink"}
                    onClick={() => {
                      if (item.type === "sale") orgNavigate(MOBILE_SALES_PATH);
                      else if (item.type === "purchase") orgNavigate("/owner-purchases");
                      else orgNavigate(`${MOBILE_REPORTS_PATH}?report=payment-collection`);
                    }}
                  />
                ))
              ) : (
                <EmptyNote>No activity today</EmptyNote>
              )}
            </Panel>
          </div>

          {/* ── NEEDS ATTENTION (low stock) ── */}
          <div>
            <SectionHead
              title="Needs attention"
              right={
                <button
                  type="button"
                  onClick={() => orgNavigate("/owner-stock")}
                  className="ez-btn-label shrink-0 text-[var(--ez-accent-700)]"
                >
                  All stock
                </button>
              }
            />
            <Panel>
              {(lowStock ?? []).map((item) => (
                <ListRow
                  key={item.id}
                  label={`${item.name}${item.color ? ` (${item.color})` : ""}`}
                  sub={`${item.brand ?? ""} • ${item.size ?? ""}`}
                  value={`${item.qty} pc`}
                  tone="debit"
                  onClick={() => orgNavigate("/owner-stock")}
                />
              ))}
              {(lowStock?.length ?? 0) === 0 ? <EmptyNote>All stock levels OK</EmptyNote> : null}
            </Panel>
          </div>

          <div>
            <SectionHead title="Top selling today" />
            <Panel>
              {(topSelling ?? []).map((item, idx) => (
                <ListRow
                  key={`${item.name}-${item.size}`}
                  label={`${idx + 1}. ${item.name}`}
                  sub={`Size ${item.size} · Qty ${item.qty}`}
                  value={fmtShort(item.revenue)}
                  onClick={() => orgNavigate(`${MOBILE_REPORTS_PATH}?report=item-wise-sales`)}
                />
              ))}
              {(topSelling?.length ?? 0) === 0 ? <EmptyNote>No sales today yet</EmptyNote> : null}
            </Panel>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      className="h-full min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-muted/30 pb-24"
      {...pullHandlers}
    >
      <PullToRefreshIndicator visible={isRefreshing} />

      {/* ── HEADER + TODAY HERO ── */}
      <div className="relative bg-gradient-to-br from-[#0a0f1e] via-[#111827] to-[#1e2a4a] px-4 pb-5 overflow-hidden pt-[max(1.25rem,env(safe-area-inset-top,0px))]">
        <div className="absolute top-0 right-0 w-40 h-40 bg-primary/10 rounded-full blur-3xl" />
        <div className="absolute bottom-0 left-0 w-32 h-32 bg-blue-500/5 rounded-full blur-2xl" />
        <div className="relative flex items-start justify-between mb-1">
          <div>
            <h1 className="text-lg font-semibold text-white">{greeting}!</h1>
            <p className="text-xs text-white/60 mt-0.5">
              <OwnerShopName label={shopDisplayName(currentOrganization)} />
            </p>
          </div>
          <div className="flex flex-col items-end gap-0.5">
            <div className="flex items-center gap-2">
            <ShopChatButton
              className="w-8 h-8 rounded-full bg-white/10 text-white/80 active:scale-90 transition-all"
              badgeClassName="-top-1 -right-1"
            />
            <OwnerNotificationsButton
              className="w-8 h-8 rounded-full bg-white/10 text-white/80 active:scale-90 transition-all"
              badgeClassName="-top-1 -right-1"
            />
            <button
              onClick={handleRefresh}
              className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center active:scale-90 transition-all touch-manipulation"
              aria-label="Refresh dashboard"
            >
              <RefreshCw className={cn("h-4 w-4 text-white/70", isRefreshing && "animate-spin")} />
            </button>
            </div>
            {lastFetchedLabel ? (
              <p className="max-w-[7.5rem] text-right text-[9px] font-medium tabular-nums text-white/50">
                {lastFetchedLabel}
              </p>
            ) : null}
          </div>
        </div>

        {/* Today at a glance — reuses dashStats + receivables (no extra query) */}
        {dashLoading ? (
          <TodayHeroSkeleton />
        ) : (
          <div className="relative mt-4 rounded-2xl border border-white/10 bg-white/[0.07] backdrop-blur-sm p-4 shadow-lg shadow-black/20">
            <p className="text-xs font-medium text-white/70">
              Today · {format(new Date(), "EEE, d MMM")}
            </p>

            <div className="mt-3 grid grid-cols-2 gap-4">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-white/50">Revenue</p>
                <p className="text-[9px] text-white/40">{STORED_NET_CAPTION}</p>
                <p className="text-xl font-bold text-white tabular-nums mt-0.5">{fmtShort(totalSales)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-white/50">Profit</p>
                <p className="text-[9px] text-white/40">{profitView.caption}</p>
                <p
                  className={cn(
                    "text-xl font-bold tabular-nums mt-0.5",
                    grossProfit >= 0 ? "text-emerald-300" : "text-rose-300",
                  )}
                >
                  {profitLoading ? "—" : fmtShort(grossProfit)}
                </p>
              </div>
            </div>

            <p className="mt-3 text-xs text-white/60 tabular-nums">
              Bills:{" "}
              <span className="text-white/90 font-medium">{salesCount}</span> sales ·{" "}
              <span className="text-white/90 font-medium">{purchaseCount}</span> purchases
            </p>
            <p className="mt-1.5 text-xs text-white/60 tabular-nums">
              Collected:{" "}
              <span className="text-emerald-300 font-medium">{fmtShort(cashCollection)}</span>
              {" · "}
              Outstanding:{" "}
              {receivablesLoading ? (
                <span className="text-white/40">…</span>
              ) : (
                <span className="text-rose-300 font-medium">{fmtShort(customerOs)}</span>
              )}
            </p>
          </div>
        )}
      </div>

      {/* ── STAT CARDS 2×3 ── */}
      <div className="px-4 mt-3 relative z-10">
        <div className="grid grid-cols-2 gap-2.5">
          {statCards.map((card) => {
            const Icon = card.icon;
            return card.loading ? (
              <StatCardSkeleton key={card.label} />
            ) : (
              <button
                type="button"
                key={card.label}
                onClick={() => orgNavigate(card.path)}
                className={cn(
                  "rounded-2xl p-3.5 border border-border/30 shadow-sm text-left",
                  "active:scale-[0.98] touch-manipulation transition-transform",
                  card.gradient,
                )}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                    {card.label}
                  </span>
                  <div className={cn("w-7 h-7 rounded-full flex items-center justify-center", card.iconBg)}>
                    <Icon className={cn("h-3.5 w-3.5", card.iconColor)} />
                  </div>
                </div>
                <p className={cn("text-lg font-bold tabular-nums leading-tight", card.valueClass || "text-foreground")}>
                  {fmtShort(card.value)}
                </p>
                <p className="text-[10px] text-muted-foreground mt-0.5">{card.sub}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-4 px-4">
        <OwnerAllShopsHomeCard onOpen={() => orgNavigate("/owner-all-shops")} />
      </div>

      <MobileModuleNavStrip className="mt-4" />

      {/* ── SALES TREND — Last 7 Days ── */}
      <div className="px-4 mt-5">
        <Card className="border-border/40">
          <CardHeader className="pb-2 px-4 pt-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" />
              Sales Trend — Last 7 Days
            </CardTitle>
          </CardHeader>
          <CardContent className="px-2 pb-3">
            {salesTrend !== undefined ? (
              <ResponsiveContainer width="100%" height={160}>
                <AreaChart data={salesTrend} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 9 }} tickLine={false} axisLine={false} tickFormatter={(v) => v >= 1000 ? `${(v/1000).toFixed(0)}K` : v} />
                  <RechartsTooltip
                    contentStyle={{ fontSize: 11, borderRadius: 8, border: "1px solid hsl(var(--border))" }}
                    formatter={(v: number) => [fmt(v), "Sales"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="sales"
                    stroke="hsl(var(--primary))"
                    strokeWidth={2}
                    fill="url(#salesGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[160px] flex items-center justify-center">
                <Skeleton className="h-full w-full rounded-lg" />
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── RECENT ACTIVITY ── */}
      <div className="px-4 mt-5">
        <Card className="border-border/40">
          <CardHeader className="pb-2 px-4 pt-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Clock className="h-4 w-4 text-muted-foreground" />
              Recent Activity
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3">
            {activityLoading ? (
              <div className="space-y-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton className="h-8 w-8 rounded-lg shrink-0" />
                    <div className="flex-1">
                      <Skeleton className="h-3 w-3/4 mb-1" />
                      <Skeleton className="h-2.5 w-16" />
                    </div>
                    <Skeleton className="h-4 w-14" />
                  </div>
                ))}
              </div>
            ) : recentActivity && recentActivity.length > 0 ? (
              <div className="space-y-0">
                {recentActivity.map((item, idx) => {
                  const Icon = activityIcon[item.type];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.type === "sale") orgNavigate(MOBILE_SALES_PATH);
                        else if (item.type === "purchase") orgNavigate("/owner-purchases");
                        else orgNavigate(`${MOBILE_REPORTS_PATH}?report=payment-collection`);
                      }}
                      className={cn(
                        "w-full flex items-center gap-3 py-2.5 touch-manipulation active:bg-muted/50 transition-colors",
                        idx < recentActivity.length - 1 && "border-b border-border/40"
                      )}
                    >
                      <div className={cn("w-8 h-8 rounded-lg flex items-center justify-center shrink-0", activityBg[item.type])}>
                        <Icon className={cn("h-4 w-4", activityColor[item.type])} />
                      </div>
                      <div className="flex-1 text-left min-w-0">
                        <p className="text-xs font-medium text-foreground truncate">{item.desc}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {item.time ? formatDistanceToNow(new Date(item.time), { addSuffix: true }) : ""}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-foreground tabular-nums shrink-0">
                        {fmtShort(item.amount)}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground text-center py-4">No recent activity</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── CN DRIFT ALERTS ── */}
      {(cnDriftLoading || (cnDrift?.count ?? 0) > 0) && (
        <div className="px-4 mt-5">
          <Card className="border-destructive/30 bg-destructive/5">
            <CardHeader className="pb-2 px-4 pt-4">
              <CardTitle className="text-sm font-semibold flex items-center gap-2 text-destructive">
                <AlertCircle className="h-4 w-4" />
                CN Drift
                {!cnDriftLoading && cnDrift && cnDrift.count > 0 && (
                  <span className="ml-auto text-[10px] bg-destructive/15 text-destructive font-bold px-2 py-0.5 rounded-full">
                    {cnDrift.count} customer{cnDrift.count === 1 ? "" : "s"}
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-3">
              {cnDriftLoading ? (
                <Skeleton className="h-4 w-full" />
              ) : (
                <p className="text-xs text-muted-foreground">
                  Credit-note voucher totals diverge from CN headers for {cnDrift?.count} customer
                  {cnDrift?.count === 1 ? "" : "s"} today. Review in Accounts → Customer reconciliation.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── LOW STOCK ALERTS ── */}
      <div className="px-4 mt-5">
        <Card className="border-border/40">
          <CardHeader className="pb-2 px-4 pt-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-warning" />
              Low Stock
              {lowStock && lowStock.length > 0 && (
                <span className="ml-auto text-[10px] bg-warning/15 text-warning font-bold px-2 py-0.5 rounded-full">
                  {lowStock.length}
                </span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3">
            {lowStockLoading ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="flex justify-between">
                    <Skeleton className="h-3 w-32" />
                    <Skeleton className="h-3 w-8" />
                  </div>
                ))}
              </div>
            ) : lowStock && lowStock.length > 0 ? (
              <div className="space-y-0">
                {lowStock.map((item, idx) => (
                  <div
                    key={item.id}
                    className={cn(
                      "flex items-center justify-between py-2",
                      idx < lowStock.length - 1 && "border-b border-border/40"
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-foreground truncate">
                        {item.name} {item.color ? `(${item.color})` : ""}
                      </p>
                      <p className="text-[10px] text-muted-foreground">{item.brand} • {item.size}</p>
                    </div>
                    <span className="text-xs font-bold text-destructive tabular-nums ml-2">
                      {item.qty}
                    </span>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => orgNavigate("/owner-stock")}
                  className="w-full text-center text-[11px] font-medium text-primary pt-2 touch-manipulation"
                >
                  View All →
                </button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground text-center py-4">All stock levels OK</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── TOP SELLING TODAY ── */}
      <div className="px-4 mt-5 mb-6">
        <Card className="border-border/40">
          <CardHeader className="pb-2 px-4 pt-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Star className="h-4 w-4 text-warning" />
              Top Selling Today
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3">
            {topSellingLoading ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="flex justify-between">
                    <Skeleton className="h-3 w-40" />
                    <Skeleton className="h-3 w-16" />
                  </div>
                ))}
              </div>
            ) : topSelling && topSelling.length > 0 ? (
              <div className="space-y-0">
                {topSelling.map((item, idx) => (
                  <div
                    key={`${item.name}-${item.size}`}
                    className={cn(
                      "flex items-center gap-2.5 py-2",
                      idx < topSelling.length - 1 && "border-b border-border/40"
                    )}
                  >
                    <span className="text-xs font-bold text-muted-foreground w-5 text-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-foreground truncate">{item.name}</p>
                      <p className="text-[10px] text-muted-foreground">Size: {item.size} • Qty: {item.qty}</p>
                    </div>
                    <span className="text-xs font-semibold text-foreground tabular-nums shrink-0">
                      {fmtShort(item.revenue)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground text-center py-4">No sales today yet</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Offline banner */}
      {!isOnline && (
        <div className="mx-4 mb-6 bg-warning/10 border border-warning/30 rounded-2xl px-4 py-3 flex items-center gap-2">
          <WifiOff className="h-4 w-4 text-warning shrink-0" />
          <p className="text-xs text-warning">You're offline — showing cached data</p>
        </div>
      )}
    </div>
  );
};
