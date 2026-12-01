import { useOrganization } from "@/contexts/OrganizationContext";
import { useIsLgUp, useIsNarrowViewport } from "@/hooks/use-mobile";
import { shopIdentityLabel } from "@/lib/shopIdentity";
import { useForceDesktopView } from "@/hooks/useDesktopViewPreference";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useLocation } from "react-router-dom";
import { format } from "date-fns";
import { STALE_REFERENCE } from "@/lib/queryStaleTimes";
import { BackgroundSyncBadge } from "@/components/BackgroundSyncBadge";
import { fetchDashboardStockSummary } from "@/utils/dashboardSummaryRpcs";
import { fetchWebStockReportTotals } from "@/utils/mobileStockReportQuery";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { shopDisplayName } from "@/lib/shopShortName";

const getCurrentPageName = (path: string): string => {
  const PAGE_NAMES: Record<string, string> = {
    'sales-invoice': 'Sale Invoice Entry',
    'sales-invoice-dashboard': 'Invoice Dashboard',
    'pos-sales': 'POS Billing',
    'pos-dashboard': 'POS Dashboard',
    'purchase-entry': 'Purchase Entry',
    'purchase-bills': 'Purchase Dashboard',
    'stock-report': 'Stock Report',
    'stock-summary': 'Stock Summary',
    'stock-analysis': 'Stock Analysis',
    'accounts': 'Accounts',
    'fee-collection': 'Fee Collection',
    'customer-master': 'Customer Master',
    'supplier-master': 'Supplier Master',
    'product-dashboard': 'Product Dashboard',
    'product-entry': 'Product Entry',
    'barcode-printing': 'Barcode Printing',
    'daily-tally': 'Daily Tally',
    'account-tally': 'Account Tally',
    'sale-return-entry': 'Sale Return',
    'purchase-return-entry': 'Purchase Return',
    'quotation-entry': 'Quotation Entry',
    'sale-order-entry': 'Sale Order Entry',
    'delivery-challan-entry': 'Delivery Challan',
    'debit-notes': 'Debit Notes',
    'eway-bills': 'E-Way Bills',
    'godowns': 'Godowns',
    'godown-transfers': 'Godown Transfers',
    'godown-transfer-entry': 'Godown Transfer',
    'settings': 'Settings',
    'gst-reports': 'GST Reports',
    'gst-analysis': 'GST Analysis',
    'gst-readiness': 'GST Readiness',
    'gst-filing': 'GST Filing',
    'item-wise-sales': 'Item Wise Sales',
  };
  const segment = path.split('/').filter(Boolean).pop() || '';
  return PAGE_NAMES[segment] || '';
};

function StatusSep() {
  return <div className="erp-status-bar__sep" aria-hidden />;
}

export const StatusBar = () => {
  const isLgUp = useIsLgUp();
  const isNarrow = useIsNarrowViewport();
  const forceDesktop = useForceDesktopView();
  const { currentOrganization } = useOrganization();
  const { hideDc, onlyDc } = useDcVisibility();
  const location = useLocation();

  const now = new Date();
  const fyStart = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const fy = `FY ${fyStart}-${(fyStart + 1).toString().slice(-2)}`;

  const { data: summary } = useQuery({
    queryKey: ["statusbar-summary", currentOrganization?.id, hideDc, onlyDc],
    queryFn: async () => {
      if (!currentOrganization?.id) return null;
      const [stockRow, recvRes] = await Promise.all([
        // DC hidden: Stock Report totals without DC barcodes (DC User: the database keeps only DC).
        hideDc || onlyDc
          ? fetchWebStockReportTotals(currentOrganization.id, hideDc).then((t) => ({ total_stock_qty: t.totalStock }))
          : fetchDashboardStockSummary(supabase, currentOrganization.id),
        onlyDc
          ? // DC User: dues of bills with a DC line only (dashboard RPC, DC share).
            supabase
              .rpc("get_erp_dashboard_stats", {
                p_org_id: currentOrganization.id,
                p_start_date: format(now, "yyyy-MM-dd"),
                p_end_date: format(now, "yyyy-MM-dd"),
              })
              .then(({ data, error }) => ({
                data: error ? null : { total_receivables: Number((data as { total_receivables?: number } | null)?.total_receivables) || 0 },
              }))
          : supabase
              .from("v_dashboard_receivables")
              .select("total_receivables")
              .eq("organization_id", currentOrganization.id)
              .maybeSingle(),
      ]);
      return {
        stockQty: stockRow?.total_stock_qty ?? 0,
        dueAmount: recvRes.data?.total_receivables ?? 0,
      };
    },
    enabled: !!currentOrganization?.id,
    // F2 / Phase-0 #7: StatusBar mounts on every page. Was STALE_FREQUENT (~10–30s)
    // and burned thousands of stock-summary reads/week. Reference-tier
    // (2 min) exceeds the STALE_FREQUENT floor; save paths invalidate
    // ["statusbar-summary"] so stock/due stay fresh after mutations.
    staleTime: STALE_REFERENCE,
    refetchOnWindowFocus: false,
  });

  const stockQty = summary?.stockQty ?? 0;
  const dueAmount = summary?.dueAmount ?? 0;
  const pageName = getCurrentPageName(location.pathname);

  const showOnPhoneForcedDesktop = forceDesktop && isNarrow;
  if (!isLgUp && !showOnPhoneForcedDesktop) return null;

  return (
    <div
      className={cn(
        "erp-status-bar print:hidden",
        showOnPhoneForcedDesktop ? "erp-status-bar--fixed safe-area-pb" : "erp-status-bar--inset hidden lg:flex",
      )}
      style={
        showOnPhoneForcedDesktop
          ? { bottom: "env(safe-area-inset-bottom, 0px)" }
          : undefined
      }
    >
      <div className="erp-status-bar__left">
        <div className="status-item shrink-0">
          <span className="status-dot" />
          <span>Connected</span>
        </div>
        <StatusSep />
        <div className="status-item truncate">
          <span className="truncate">{shopDisplayName(currentOrganization, "—")}</span>
        </div>
        {shopIdentityLabel(currentOrganization) ? (
          <>
            <StatusSep />
            <div
              className="status-item shrink-0 tabular-nums"
              data-testid="status-shop-identity"
              title="Shop number and login link (sign in at app.inventoryshop.in followed by this link)"
            >
              <span>{shopIdentityLabel(currentOrganization)}</span>
            </div>
          </>
        ) : null}
        <StatusSep />
        <div className="status-item shrink-0">
          <span>{fy}</span>
        </div>
        <StatusSep />
        <div className="status-item shrink-0 tabular-nums">
          <span>Stock: {Number(stockQty).toLocaleString("en-IN")}</span>
        </div>
        <StatusSep />
        <div className="status-item shrink-0 tabular-nums" style={{ color: "hsl(38 92% 70%)" }}>
          <span>Due: ₹{Number(dueAmount).toLocaleString("en-IN")}</span>
        </div>
        {pageName && (
          <>
            <StatusSep />
            <div className="status-item shrink-0">
              <span>{pageName}</span>
            </div>
          </>
        )}
      </div>
      <div className="erp-status-bar__right">
        <BackgroundSyncBadge />
        <StatusSep />
        <div className="status-item shrink-0 text-[var(--erp-chrome-ink)]">
          <span className="text-[0.9375rem] opacity-70">EzzyERP v2.0</span>
        </div>
      </div>
    </div>
  );
};
