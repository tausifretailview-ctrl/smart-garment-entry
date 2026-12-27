import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { MobileHubHeader } from "@/components/mobile/MobileHubHeader";
import { useMobileUiTheme } from "@/hooks/useMobileUiTheme";
import { useState, useCallback, useEffect } from "react";
import { STALE_LIVE } from "@/lib/queryStaleTimes";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { PullToRefreshIndicator } from "@/components/mobile/PullToRefreshIndicator";
import { invalidateMobileSalesHubQueries } from "@/lib/mobileHubRefresh";
import { withMobileQueryTimeout } from "@/lib/mobileQueryTimeout";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { MobileModuleNavStrip } from "@/components/mobile/MobileModuleNavStrip";
import { MobileSalePrintPreviewDialog } from "@/components/mobile/MobileSalePrintPreviewDialog";
import { MobileInvoiceDetail } from "@/components/mobile/MobileInvoiceDetail";
import { buildSaleWhatsAppMessage, resolveSaleWhatsAppPhone } from "@/utils/mobileInvoicePreviewData";
import { MobileDateFilterChips } from "@/components/mobile/MobileDateFilterChips";
import { MOBILE_HOME_SALE_TYPES, mobileSalesDateBounds } from "@/lib/mobileShell";
import { formatTimestampIST } from "@/lib/localDayBounds";
import { useOpenCustomerAccount } from "@/hooks/useOpenCustomerAccount";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Search, TrendingUp, FileText, Eye, MessageCircle, Download, ShoppingCart } from "lucide-react";
import { format, subDays } from "date-fns";
import { cn } from "@/lib/utils";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { toast } from "sonner";
import { MOBILE_POS_PATH } from "@/lib/mobileShell";
import { Button } from "@/components/ui/button";

const SALES_LIST_PAGE = 50;

export default function MobileSalesHub() {
  const { currentOrganization } = useOrganization();
  const { orgNavigate } = useOrgNavigation();
  const premium = useMobileUiTheme() === "premium";
  const { sendWhatsApp } = useWhatsAppSend();
  const queryClient = useQueryClient();
  const { scrollRef, isRefreshing, pullHandlers } = usePullToRefresh(
    useCallback(() => invalidateMobileSalesHubQueries(queryClient), [queryClient])
  );
  const [period, setPeriod] = useState("today");
  const [search, setSearch] = useState("");
  // One bill search per typing pause, not one per letter (a 10-digit phone was 10 searches).
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  // The list loads 50 bills at a time. It used to stop at the latest 50 with no way to see the
  // rest, so a busy day or a month's older bills could not be opened from the phone.
  // A new period or search starts again at 50.
  const listFilterKey = `${period}|${debouncedSearch}`;
  const [moreBills, setMoreBills] = useState({ key: "", limit: SALES_LIST_PAGE });
  const listLimit = moreBills.key === listFilterKey ? moreBills.limit : SALES_LIST_PAGE;

  const openCustomerAccount = useOpenCustomerAccount();
  const [detailSaleId, setDetailSaleId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [previewSaleId, setPreviewSaleId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHint, setPreviewHint] = useState<{ sale_type?: string | null; sale_number?: string | null } | null>(null);

  const getDateRange = () => {
    const now = new Date();
    const today = format(now, "yyyy-MM-dd");
    if (period === "today") return { start: today, end: today };
    if (period === "yesterday") {
      const y = format(subDays(now, 1), "yyyy-MM-dd");
      return { start: y, end: y };
    }
    if (period === "week") return { start: format(subDays(now, 7), "yyyy-MM-dd"), end: today };
    if (period === "month") return { start: format(new Date(now.getFullYear(), now.getMonth(), 1), "yyyy-MM-dd"), end: today };
    return { start: today, end: today };
  };

  const { start, end } = getDateRange();
  const { startIso, endIso } = mobileSalesDateBounds(start, end);

  /** Combined ERP + POS totals (same logic as OwnerDashboard — full day range, not list slice). */
  const { data: salesSummary, isLoading: summaryLoading } = useQuery({
    queryKey: ["mobile-sales-summary", currentOrganization?.id, start, end],
    queryFn: async () => {
      return withMobileQueryTimeout(async () => {
        // Every bill of the period, past the server's 1,000-row limit.
        const rows = await fetchAllRows<{ net_amount: number | null; sale_type: string | null }>(() =>
          supabase
            .from("sales")
            .select("net_amount, sale_type")
            .eq("organization_id", currentOrganization!.id)
            .is("deleted_at", null)
            .eq("is_cancelled", false)
            .in("sale_type", [...MOBILE_HOME_SALE_TYPES])
            .gte("sale_date", startIso)
            .lte("sale_date", endIso)
            .order("id"),
        );
        let invoiceTotal = 0;
        let posTotal = 0;
        let invoiceCount = 0;
        let posCount = 0;
        for (const row of rows) {
          const amt = row.net_amount || 0;
          if (row.sale_type === "pos") {
            posTotal += amt;
            posCount += 1;
          } else {
            invoiceTotal += amt;
            invoiceCount += 1;
          }
        }
        return {
          total: invoiceTotal + posTotal,
          count: rows.length,
          invoiceTotal,
          posTotal,
          invoiceCount,
          posCount,
        };
      });
    },
    enabled: !!currentOrganization?.id,
    staleTime: STALE_LIVE,
    retry: 1,
  });

  const {
    data: salesPage,
    isLoading: listLoading,
    isError: listFailed,
    isFetching: listFetching,
    refetch: refetchList,
  } = useQuery({
    queryKey: ["mobile-sales-list", currentOrganization?.id, start, end, debouncedSearch, listLimit],
    queryFn: async () => {
      return withMobileQueryTimeout(async () => {
        let q = supabase
          .from("sales")
          .select("id, sale_number, sale_date, created_at, customer_name, customer_id, net_amount, paid_amount, payment_status, sale_type, gross_amount, discount_amount, flat_discount_amount, sale_return_adjust, payment_method, salesman, notes, customer_address, customer_phone, customers(gst_number, phone)")
          .eq("organization_id", currentOrganization!.id)
          .is("deleted_at", null)
          .eq("is_cancelled", false)
          .in("sale_type", [...MOBILE_HOME_SALE_TYPES])
          .gte("sale_date", startIso)
          .lte("sale_date", endIso)
          .order("created_at", { ascending: false })
          // One more than shown: tells whether "Show more bills" is needed.
          .limit(listLimit + 1);
        if (debouncedSearch) {
          q = q.or(`sale_number.ilike.${pgFilterValue(`%${debouncedSearch}%`)},customer_name.ilike.${pgFilterValue(`%${debouncedSearch}%`)}`);
        }
        const { data, error } = await q;
        if (error) throw error;
        return data || [];
      });
    },
    enabled: !!currentOrganization?.id,
    staleTime: STALE_LIVE,
    retry: 1,
    // "Show more bills" keeps the bills on screen while the next 50 load (same period and
    // search only: another period's bills must not show under this one).
    placeholderData: (prev, prevQuery) => {
      const k = prevQuery?.queryKey;
      return k && k[1] === currentOrganization?.id && k[2] === start && k[3] === end && k[4] === debouncedSearch ? prev : undefined;
    },
  });
  const salesData = salesPage?.slice(0, listLimit);
  const hasMoreBills = (salesPage?.length ?? 0) > listLimit;

  const isLoading = summaryLoading || listLoading;
  const totalSales = salesSummary?.total ?? 0;
  const totalCount = salesSummary?.count ?? 0;
  const posTotal = salesSummary?.posTotal ?? 0;
  const invoiceTotal = salesSummary?.invoiceTotal ?? 0;

  const statusColor = (status: string) => {
    if (status === "paid") return "bg-emerald-100 text-emerald-700 border-emerald-200";
    if (status === "partial") return "bg-amber-100 text-amber-700 border-amber-200";
    return "bg-rose-100 text-rose-700 border-rose-200";
  };

  const handleCustomerClick = (sale: any) => {
    if (sale.customer_name && sale.customer_name !== 'Walk-in') {
      openCustomerAccount(sale.customer_id, sale.customer_name);
    }
  };

  const handleOpenDetail = (saleId: string) => {
    setDetailSaleId(saleId);
    setDetailOpen(true);
  };

  const handleOpenPrint = (sale: { id: string; sale_type?: string | null; sale_number?: string | null }) => {
    setPreviewSaleId(sale.id);
    setPreviewHint({ sale_type: sale.sale_type, sale_number: sale.sale_number });
    setPreviewOpen(true);
  };

  const handleSendWhatsApp = (sale: {
    id: string;
    sale_number: string;
    net_amount: number;
    customer_name?: string | null;
    customer_phone?: string | null;
    customers?: { phone?: string | null } | { phone?: string | null }[] | null;
  }) => {
    const phone = resolveSaleWhatsAppPhone(sale);
    if (!phone) {
      toast.error("Add a customer mobile number to send on WhatsApp");
      return;
    }
    void sendWhatsApp(phone, buildSaleWhatsAppMessage(sale));
  };

  return (
    <div
      ref={scrollRef}
      className="h-full min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-slate-50 dark:bg-background pb-24"
      {...pullHandlers}
    >
      <PullToRefreshIndicator visible={isRefreshing} />
      {/* Header: title, New bill and search stay on screen; the period chips scroll with the list */}
      <MobileHubHeader
        title="Sales"
        subtitle="Bill list · create a bill in POS"
        right={
          <Button
            type="button"
            size="sm"
            className={cn(
              "h-10 shrink-0 gap-1.5 rounded-full px-4",
              premium && "bg-white font-semibold text-blue-700 shadow-sm hover:bg-white/90 active:scale-95",
            )}
            onClick={() => orgNavigate(MOBILE_POS_PATH)}
          >
            <ShoppingCart className="h-4 w-4" />
            New Bill
          </Button>
        }
      >
        <div className="relative mt-3">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search invoice or customer..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={cn(
              "h-11 rounded-2xl border-0 pl-10 text-base",
              premium ? "bg-white text-slate-900 shadow-sm" : "bg-muted/50",
            )}
          />
        </div>
      </MobileHubHeader>
      <div className="bg-white px-4 pb-2 pt-3 dark:bg-card">
        <MobileDateFilterChips selectedPeriod={period} onPeriodChange={setPeriod} />
      </div>

      {/* Stats strip — ERP + POS combined (matches owner home dashboard) */}
      <div className="px-4 py-3 bg-white dark:bg-card border-b border-border/40 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1">
              <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
              <span className="text-xs text-muted-foreground">Total Sales</span>
            </div>
            {summaryLoading ? (
              <Skeleton className="h-5 w-20" />
            ) : (
              <span className="text-sm font-bold tabular-nums text-foreground">
                ₹{totalSales >= 100000 ? `${(totalSales / 100000).toFixed(1)}L` : totalSales.toLocaleString("en-IN")}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1">
              <FileText className="h-3.5 w-3.5 text-blue-500" />
              <span className="text-xs text-muted-foreground">Bills</span>
            </div>
            {summaryLoading ? (
              <Skeleton className="h-5 w-8" />
            ) : (
              <span className="text-sm font-bold tabular-nums text-foreground">{totalCount}</span>
            )}
          </div>
        </div>
        {!summaryLoading && totalCount > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
            <span>
              POS{" "}
              <span className="font-semibold text-foreground tabular-nums">
                ₹{posTotal >= 100000 ? `${(posTotal / 100000).toFixed(1)}L` : posTotal.toLocaleString("en-IN")}
              </span>
              {salesSummary?.posCount ? ` (${salesSummary.posCount})` : ""}
            </span>
            <span>
              Invoice{" "}
              <span className="font-semibold text-foreground tabular-nums">
                ₹{invoiceTotal >= 100000 ? `${(invoiceTotal / 100000).toFixed(1)}L` : invoiceTotal.toLocaleString("en-IN")}
              </span>
              {salesSummary?.invoiceCount ? ` (${salesSummary.invoiceCount})` : ""}
            </span>
          </div>
        )}
      </div>

      <MobileModuleNavStrip className="pt-2" />

      {/* Invoice List */}
      <div className="px-4 py-3 space-y-2.5">
        {listLoading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="bg-white dark:bg-card rounded-2xl p-4 border border-border/40 shadow-sm space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-48" />
            </div>
          ))
        ) : listFailed && !salesData ? (
          <div className="text-center py-12" data-testid="mobile-sales-error">
            <FileText className="h-10 w-10 text-muted-foreground/30 mx-auto mb-2" />
            <p className="text-sm text-foreground">Could not load the bills.</p>
            <p className="text-xs text-muted-foreground">Check the internet and try again.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetchList()}>
              Try again
            </Button>
          </div>
        ) : salesData?.length === 0 ? (
          <div className="text-center py-12">
            <FileText className="h-10 w-10 text-muted-foreground/30 mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">No invoices found</p>
          </div>
        ) : (
          salesData?.map((sale) => (
            <div
              key={sale.id}
              data-testid="mobile-sale-row"
              className="w-full bg-white dark:bg-card rounded-2xl border border-border/40 shadow-sm text-left overflow-hidden"
            >
              <button
                type="button"
                onClick={() => handleOpenDetail(sale.id)}
                className="w-full p-4 text-left active:bg-muted/30 touch-manipulation"
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-foreground font-mono">{sale.sale_number}</span>
                      <Badge variant="outline" className={cn("text-[10px] px-1.5 py-0 h-4 border", statusColor(sale.payment_status || 'unpaid'))}>
                        {sale.payment_status}
                      </Badge>
                      {sale.sale_type === 'pos' && (
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4">POS</Badge>
                      )}
                    </div>
                    {/* Clickable customer name */}
                    <button
                      onClick={() => handleCustomerClick(sale)}
                      className={cn(
                        "text-xs mt-1 truncate max-w-full text-left",
                        sale.customer_name && sale.customer_name !== 'Walk-in'
                          ? "text-primary underline underline-offset-2 active:text-primary/70"
                          : "text-muted-foreground cursor-default"
                      )}
                    >
                      {sale.customer_name || 'Walk-in'}
                    </button>
                    <p className="text-[10px] text-muted-foreground/60 mt-0.5">
                      {formatTimestampIST(sale.created_at || sale.sale_date)}
                    </p>
                  </div>
                  <div className="text-right flex flex-col items-end gap-1 ml-2">
                    <p className="text-sm font-bold tabular-nums text-foreground">₹{(sale.net_amount || 0).toLocaleString("en-IN")}</p>
                    {sale.payment_status === 'partial' && (
                      <span className="text-[10px] text-rose-500">
                        Pending: ₹{Math.max(0, (sale.net_amount || 0) - (sale.paid_amount || 0)).toLocaleString("en-IN")}
                      </span>
                    )}
                  </div>
                </div>
              </button>
              {/* Action buttons row */}
              <div className="flex items-center border-t border-border/40 divide-x divide-border/40">
                <button
                  onClick={() => handleOpenDetail(sale.id)}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-primary active:bg-primary/5 transition-colors touch-manipulation"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Details</span>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSendWhatsApp(sale);
                  }}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-emerald-600 active:bg-emerald-50 transition-colors touch-manipulation"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>WhatsApp</span>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOpenPrint(sale);
                  }}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-violet-600 active:bg-violet-50 transition-colors touch-manipulation"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>PDF</span>
                </button>
              </div>
            </div>
          ))
        )}
        {!listLoading && hasMoreBills ? (
          <Button
            variant="outline"
            className="h-11 w-full rounded-2xl"
            disabled={listFetching}
            onClick={() => setMoreBills({ key: listFilterKey, limit: listLimit + SALES_LIST_PAGE })}
            data-testid="mobile-sales-more"
          >
            {listFetching ? "Loading…" : "Show more bills"}
          </Button>
        ) : null}
        {!listLoading && !hasMoreBills && (salesData?.length ?? 0) > SALES_LIST_PAGE ? (
          <p className="py-1 text-center text-xs text-muted-foreground" data-testid="mobile-sales-all">
            All {salesData?.length} bills shown
          </p>
        ) : null}
      </div>

      <MobileInvoiceDetail
        saleId={detailSaleId}
        open={detailOpen}
        onOpenChange={(open) => {
          setDetailOpen(open);
          if (!open) setDetailSaleId(null);
        }}
      />

      <MobileSalePrintPreviewDialog
        saleId={previewSaleId}
        saleHint={previewHint}
        open={previewOpen}
        onOpenChange={(open) => {
          setPreviewOpen(open);
          if (!open) {
            setPreviewSaleId(null);
            setPreviewHint(null);
          }
        }}
      />
    </div>
  );
}
