import { heldCartFromSale } from "@/utils/posHoldBill";
import { CodStatusChip, useCodPendingSummary } from "@/components/CodStatusChip";
import { isCashOnDeliveryEnabled } from "@/utils/cashOnDelivery";
import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { reportIfFails } from "@/lib/reportIfFails";
import { isWappConnectSendProvider } from "@/constants/whatsappSendProvider";
import { createPortal, flushSync } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { useNavPerfPage, useNavPerfQueryWatch } from "@/hooks/useNavigationPerf";
import { DASHBOARD_TAB_RETURN_QUERY_OPTIONS } from "@/lib/dashboardQueryOptions";
import {
  fetchPosDashboardExportRows,
  fetchPosDashboardPage,
  fetchPosDashboardSummary,
  correctPosDashboardSummaryModeTotals,
  posDashboardModeTotalsNeedCorrection,
  invalidatePosDashboardQueries,
  patchPosDashboardSalePayment,
  patchPosDashboardSaleDelete,
  type PosDashboardDeletedSaleFigures,
  POS_DASHBOARD_UNPAID_STATUS_FILTER,
  parsePosPaymentMethodFilter,
  serializePosPaymentMethodFilter,
  normalizePosSalesmanFilter,
  posDashboardPeopleFilterLabel,
  posDashboardSummaryLooksValid,
  reconcilePosDashboardRows,
  buildPosDashboardListKey,
  posReconcileRowsSignature,
  posDashboardTodayRollover,
  resolvePosDashboardQueryDates,
  resolvePosDashboardDateRange,
  resolvePosDashboardVoucherLookbackFrom,
  type PosDashboardSummaryStats,
  fetchPosDashboardPointsRedeemed,
} from "@/utils/posDashboardSales";
import {
  POS_DASHBOARD_SEARCH_HINT,
  POS_DASHBOARD_SEARCH_PLACEHOLDER,
  rankPosDashboardSearchResults,
} from "@/utils/posDashboardSearch";
import { invalidateStockReportQueries } from "@/utils/invalidateDashboardQueries";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useToast, dismissToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { fetchCustomerFinancialSnapshot, snapshotBillsDueAndAdvance } from "@/utils/customerFinancialSnapshot";
import { fetchInvoicePrintAccountFacets } from "@/utils/customerAccountStateView";
import { saleRowThermalTender } from "@/utils/thermalReceiptSettlement";
import { deleteLedgerEntries } from "@/lib/customerLedger";
import { isStatementTimeout, statementTimeoutMessage } from "@/utils/statementTimeout";
import { DashboardStatTile, type DashboardStatTone } from "@/components/dashboard/DashboardStatTile";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import { Calendar } from "@/components/ui/calendar";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Receipt, Search, ChevronDown, ChevronRight, Printer, Plus, Edit, Trash2, MessageCircle, Eye, Link2, Settings2, IndianRupee, Send, CheckCircle2, Clock, RefreshCcw, ShoppingCart, Pause, FileText, Lock, FileSpreadsheet, FileCheck, XCircle, Download, FileDown, Ban, Home, Star, History, Truck } from "lucide-react";
import { openReviewLinkOnWhatsApp } from "@/lib/productReviews";
import { useContextMenu, useIsDesktop } from "@/hooks/useContextMenu";
import { DesktopContextMenu, ContextMenuItem } from "@/components/DesktopContextMenu";
import type * as XLSXType from "xlsx";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

import { format } from "date-fns";

import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { InvoiceWrapper } from "@/components/InvoiceWrapper";
import { normalizeGstTaxType, resolvePosDefaultTaxType } from "@/utils/gstRegisterUtils";
import { SettleCustomerAccountDialog } from "@/components/SettleCustomerAccountDialog";
import { PrintPreviewDialog } from "@/components/PrintPreviewDialog";
import { InvoiceHistoryDialog } from "@/components/InvoiceHistoryDialog";
import { EInvoicePrint } from "@/components/EInvoicePrint";
import type html2canvasType from "html2canvas";
import type jsPDFType from "jspdf";
/** Lazily loaded on export — keeps jsPDF/html2canvas off this page's initial chunk. */
let jsPdfPromise: Promise<typeof jsPDFType> | null = null;
const loadJsPdf = (): Promise<typeof jsPDFType> =>
  (jsPdfPromise ??= import("jspdf").then((m) => m.default));
let html2canvasPromise: Promise<typeof html2canvasType> | null = null;
const loadHtml2Canvas = (): Promise<typeof html2canvasType> =>
  (html2canvasPromise ??= import("html2canvas").then((m) => m.default));

import { useWhatsAppTemplates } from "@/hooks/useWhatsAppTemplates";
import { PaymentReceiptPrint, usePaymentReceiptDialogClassName } from "@/components/PaymentReceiptPrint";
import { MixReceiptInputs } from "@/components/MixReceiptInputs";
import {
  EMPTY_MIX_RECEIPT_AMOUNTS,
  MIX_RECEIPT_METHOD,
  applyMixAmountEdit,
  formatMixReceiptLabel,
  mixVoucherSuffix,
  validateMixReceipt,
  type MixReceiptAmounts,
  type MixReceiptLeg,
  type MixReceiptMethod,
} from "@/utils/mixReceiptSplit";
import {
  getPaymentReceiptPrintPageStyle,
  PAYMENT_RECEIPT_DIALOG_BODY_CLASS,
  PAYMENT_RECEIPT_DIALOG_FOOTER_CLASS,
} from "@/utils/paymentReceiptPrintConfig";
import { mapSaleFinancerDetailsForInvoice } from "@/utils/saleFinancerDetailsForInvoice";
import { useCustomerPoints } from "@/hooks/useCustomerPoints";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  deleteJournalEntryByReference,
  recordCustomerReceiptJournalEntry,
} from "@/utils/accounting/journalService";
import { advanceBeyondTender, applyExistingAdvanceToSale, fetchSaleAdvanceAdjusted } from "@/utils/posApplyAdvance";
import { invalidateMoneyViewsAfterMutation } from "@/utils/moneyViewFreshnessInvalidation";
import { useSettings } from "@/hooks/useSettings";
import { fetchSalePrintFirm, resolveSecondFirm, type PrintFirm } from "@/utils/secondFirm";
import { useDashboardColumnSettings } from "@/hooks/useDashboardColumnSettings";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { useWhatsAppAPI } from "@/hooks/useWhatsAppAPI";
import { captureElementToPdfBase64 } from "@/utils/captureInvoicePdf";
import { resendSaleInvoiceWhatsApp } from "@/utils/resendSaleInvoiceWhatsApp";
import {
  appendCustomerPageLinkLine,
  customerPointsOn,
  createCustomerPageLinkForSale,
  createCustomerPageLinkForWhatsApp,
  customerPageLinkFailureMessage,
} from "@/utils/customerPageLink";
import { useOpenCustomerAccount } from "@/hooks/useOpenCustomerAccount";
import { useSoftDelete } from "@/hooks/useSoftDelete";
import { DeleteBillReturnsDialog } from "@/components/pos/DeleteBillReturnsDialog";
import { fetchBillAdjustedReturns, type BillAdjustedReturn } from "@/utils/billAdjustedReturns";
import { fetchOtherBillsUsingReturns } from "@/utils/saleReturnOtherBills";
import { fetchSaleReturnIrnStates } from "@/utils/saleReturnEInvoice";
import { findLiveReturnsLinkedToSale, saleDeleteBlockedByReturnMessage } from "@/utils/saleDeleteReturnGuard";
import {
  POS_BULK_DELETE_CONFIRM_WORD,
  requiresTypedPosDeleteConfirm,
  selectionIncludesProtectedPosSale,
  typedBulkDeleteMatches,
  typedSaleNumberMatches,
} from "@/utils/posSaleDeleteGuard";
import { waitForPrintReady } from "@/utils/printReady";
import { autoSendPaymentReceiptWhatsApp, chequeDescriptionSuffix, whatsappPaymentReceiptDiscountLines, whatsappPaymentReceiptPaymentDetailLines } from "@/utils/paymentReceiptWhatsApp";
import { ChequeDetailsInputs } from "@/components/payments/ChequeDetailsInputs";
import { buildPublicInvoiceViewUrl } from "@/utils/publicInvoiceLink";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useEntryOwnership } from "@/hooks/useEntryOwnership";
import { useMobileERP } from "@/hooks/useMobileERP";
import {
  SaleFinancerDetailsPanel,
  mapSaleFinancerRow,
  type SaleFinancerDetailsDisplay,
} from "@/components/SaleFinancerDetailsPanel";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobilePageHeader } from "@/components/mobile/MobilePageHeader";
import { MobileStatStrip } from "@/components/mobile/MobileStatStrip";
import { MobilePeriodChips } from "@/components/mobile/MobilePeriodChips";
import { MobileModuleNavStrip } from "@/components/mobile/MobileModuleNavStrip";
import { MobileListCard } from "@/components/mobile/MobileListCard";
import { cn } from "@/lib/utils";
import { useTabCacheLayout } from "@/contexts/TabCacheLayoutContext";
import { useSharedAppShell } from "@/contexts/SharedAppShellContext";
import { onWheelScrollContainer } from "@/lib/scrollWheel";
import {
  consumePendingPosSalesRefresh,
  POS_SALES_REFRESH_EVENT,
  posSaleDateToLocalYmd,
  type PosSalesChangedDetail,
} from "@/utils/posSalesRefresh";
import { useVisibilityInvalidate } from "@/hooks/useVisibilityRefetch";
import { usePosDashboardRealtimeRefresh } from "@/hooks/usePosDashboardRealtimeRefresh";
import { getMoneyViewVisibilityQueryKeys } from "@/utils/moneyViewFreshnessInvalidation";
import { patchInvoiceDashboardPaymentFields } from "@/utils/invoiceDashboardData";
import { isSaleInvoiceCancelled } from "@/utils/saleInvoiceStatus";
import { syncSalePaymentFromVouchers } from "@/utils/customerBalanceUtils";
import { assertCustomerPaymentWithinOutstandingCap } from "@/utils/invoiceOverpaymentGuard";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { createReceiptVoucher } from "@/utils/saleSettlement";
import {
  describeReceiptGuardError,
  newReceiptSubmissionId,
  receiptRequestId,
} from "@/utils/receiptIdempotency";
import { applyRecomputedSalePaymentState } from "@/utils/recomputeSalePaymentState";
import {
  getEffectivePaidAmountForPosDashboard,
  getPosDashboardDisplayOutstanding,
  getPosSettlementNetAmount,
  isHoldLikePosSale,
  isPosSalePaidCompleted,
} from "@/utils/posDashboardSettlement";
import { saleBillFigures, saleInvoicePrintAccountOpts, saleRefundForPrint, saleRefundForReprint } from "@/utils/saleBillFigures";
import {
  findLeftoverExchangeRefunds,
  leftoverExchangeRefundMessage,
  type LeftoverExchangeRefund,
} from "@/utils/exchangeRefundAfterDelete";
import {
  resolvePosBillFormat,
  resolvePosInvoiceTemplate,
  resolvePosThermalPaper,
  posThermalPageCss,
  toInvoiceWrapperFormat,
  getRealTastA4PrintPageStyle,
  getKrishnaA5HorizontalPrintPageStyle,
  isA4LandscapeInvoiceTemplate,
  isA5PortraitInvoiceTemplate,
  type PosBillFormat,
} from "@/utils/invoicePrintFormat";
import { resolveWappConnectPdfInvoiceTemplate } from "@/utils/resolveWappConnectPdfInvoiceTemplate";
import {
  getThermalReceiptPageStyleFragment,
  INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS,
} from "@/utils/thermalReceiptPrintDocument";
import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import {
  isDashboardFilterRestoring,
  restoreDashboardFilters,
} from "@/lib/dashboardFilterPersistence";
import { ResetPersistedFiltersButton } from "@/components/ResetPersistedFiltersButton";
import { invalidateAndRefetchWithQueryFn } from "@/utils/refetchQueriesWithFn";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { useShopScope } from "@/hooks/useShopScope";
import { ShopScopePicker } from "@/components/ShopScopePicker";
import { fetchMergedShopPage, fetchShopsHideDc, sumShopFigures } from "@/lib/data/shopScope";
import { getOrgSettingsRow } from "@/hooks/useSettings";
import { dcViewKeyParts, saleLineInDcView } from "@/utils/dcView";
import {
  encodePosLinePurchaseCode,
  resolvePosDashboardPurchaseCodeEnabled,
  type PosPurchaseCodeSettings,
  resolvePurchaseCodeDiscount,
  resolvePurchaseCodeGstPer,
  type PurchaseCodeDiscount,
} from "@/utils/purchaseCodeEncoder";
import { formatDateDMY } from "@/lib/dateDisplay";
import { useActiveStaff } from "@/lib/data/employees";
import { useShopUsers } from "@/lib/data/shopUsers";
import { bestEffortWrite, rollbackStep } from "@/lib/rollbackStep";

interface SaleItem {
  id: string;
  product_id: string;
  product_name: string;
  size: string;
  quantity: number;
  unit_price: number;
  mrp: number;
  discount_percent: number;
  gst_percent: number;
  line_total: number;
  barcode: string;
  variant_id: string;
  hsn_code?: string;
  brand?: string;
  color?: string;
  style?: string;
  item_notes?: string | null;
}

interface Sale {
  /** Cash on Delivery bill (SQL 234). */
  is_cod?: boolean | null;
  /** Set on "All shops" lists: the shop the bill belongs to. */
  organization_id?: string;
  id: string;
  sale_number: string;
  customer_id?: string | null;
  customer_name: string;
  customer_phone: string | null;
  customer_address: string | null;
  sale_date: string;
  gross_amount: number;
  discount_amount: number;
  flat_discount_amount: number;
  round_off: number;
  net_amount: number;
  payment_method: string;
  payment_status: string;
  paid_amount?: number;
  cash_amount?: number;
  card_amount?: number;
  upi_amount?: number;
  credit_amount?: number;
  refund_amount?: number;
  finance_amount?: number;
  credit_note_id?: string | null;
  credit_note_amount?: number;
  sale_return_adjust?: number | null;
  /** Advance / gift voucher used on the bill (not in the cash/card/UPI columns). */
  advance_adjusted?: number | null;
  salesman?: string | null;
  notes?: string | null;
  tax_type?: string | null;
  created_at: string;
  created_by?: string | null;
  sale_type?: string;
  status?: string | null;
  is_cancelled?: boolean | null;
  total_qty?: number | null;
  // E-Invoice fields
  irn?: string | null;
  ack_no?: string | null;
  ack_date?: string | null;
  einvoice_status?: string | null;
  einvoice_error?: string | null;
  einvoice_qr_code?: string | null;
  customers?: { gst_number?: string | null } | null;
}

const isHoldLikeSale = isHoldLikePosSale;
const getSettlementNetAmount = getPosSettlementNetAmount;
const getEffectivePaidAmountForDashboard = getEffectivePaidAmountForPosDashboard;
const isPaidCompletedForDashboard = isPosSalePaidCompleted;

function getSaleRowQty(
  sale: Sale,
  loadedItems?: SaleItem[],
): number | null {
  if (loadedItems?.length) {
    return loadedItems.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  }
  if (sale.total_qty != null && Number.isFinite(Number(sale.total_qty))) {
    return Number(sale.total_qty);
  }
  return null;
}

// Default columns - defined OUTSIDE component to prevent re-render loops
const DEFAULT_POS_COLUMNS = {
  phone: false,
  status: true,
  refund: false,
  refundStatus: false,
  creditNoteAmt: false,
  creditNoteStatus: false,
  // Extra row icons are hidden by default; turn on from the Column Settings (sliders) button.
  // New keys (…Icon) so older saved "on" values don't bring them back.
  whatsappIcon: false,
  copyLinkIcon: false,
  previewIcon: false,
  print: true,
  modify: true,
};

function PosKpiCard({
  title,
  subtitle,
  value,
  shellClass,
  valueClass,
  tag,
  tagTitle,
  onClick,
}: {
  title: string;
  subtitle?: string;
  value: string;
  shellClass: string;
  valueClass: string;
  /** Small secondary pill under the subtitle (e.g. S/R adjustment deducted). */
  tag?: string;
  tagTitle?: string;
  onClick?: () => void;
}) {
  const tone = (/text-(\w+)-\d+/.exec(valueClass)?.[1] ?? "blue") as DashboardStatTone;
  void shellClass;
  return (
    <DashboardStatTile
      label={title}
      value={value}
      sub={[subtitle, tag].filter(Boolean).join(" · ") || undefined}
      hint={tagTitle}
      tone={tone}
      onClick={onClick}
    />
  );
}

const PERF_PATH = "pos-dashboard";

const POSDashboard = () => {
  useNavPerfPage(PERF_PATH);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const location = useLocation();
  const { orgNavigate: navigate, orgSlug } = useOrgNavigation();
  const { currentOrganization, organizationRole } = useOrganization();
  const { hideDc, onlyDc } = useDcVisibility();
  // Owner of several shops: this shop, all shops, or one other shop (Patel R Choice, Dec 2026).
  const shopScope = useShopScope("pos-dashboard");
  const routerNavigate = useNavigate();
  const shopScopeKeyParts = shopScope.scopeKey ? (["shops", shopScope.scopeKey] as const) : ([] as const);
  /** A bill of another shop on an "All shops" list: shown, never changed, from here. */
  const isOtherShopSale = useCallback(
    (sale: { organization_id?: string | null }) =>
      shopScope.isCrossShop && !!sale.organization_id && sale.organization_id !== currentOrganization?.id,
    [shopScope.isCrossShop, currentOrganization?.id],
  );
  const openInShop = useCallback(
    (orgId: string | null | undefined) => {
      const slug = shopScope.shops.find((s) => s.id === orgId)?.slug;
      if (slug) routerNavigate(`/${slug}/pos-dashboard`);
    },
    [shopScope.shops, routerNavigate],
  );
  const moneyViewVisibilityKeys = useMemo(
    () =>
      currentOrganization?.id
        ? getMoneyViewVisibilityQueryKeys(currentOrganization.id)
        : [],
    [currentOrganization?.id],
  );
  useVisibilityInvalidate(moneyViewVisibilityKeys);
  // Live cards/table via Realtime; manual Refresh + mutation-time
  // invalidation remain as fallback when Realtime is blocked.
  usePosDashboardRealtimeRefresh(currentOrganization?.id);
  const refreshPosDashboard = useCallback(() => {
    invalidatePosDashboardQueries(queryClient, currentOrganization?.id);
  }, [queryClient, currentOrganization?.id]);

  const routePathSegment = useMemo(() => {
    const fullPath = location.pathname;
    if (orgSlug && fullPath.startsWith(`/${orgSlug}`)) {
      return fullPath.slice(orgSlug.length + 2).split("/")[0] || "";
    }
    return fullPath.replace(/^\//, "").split("/")[0] || "";
  }, [location.pathname, orgSlug]);
  const { user, session } = useAuth();
  const { formatMessage } = useWhatsAppTemplates();
  const { sendWhatsApp, copyInvoiceLink, copyToClipboard } = useWhatsAppSend();
  const { settings: whatsAppAPISettings, sendMessageAsync, isSending: isSendingWhatsAppAPI } = useWhatsAppAPI();
  const { hasSpecialPermission } = useUserPermissions();
  const mobileERP = useMobileERP();
  const showFinancerOnExpand = mobileERP.enabled && mobileERP.financer_billing;
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [historySaleId, setHistorySaleId] = useState<string | null>(null);
  // Default to today's date
  const today = format(new Date(), 'yyyy-MM-dd');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [periodFilter, setPeriodFilter] = useState<string>("daily");
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string>("all");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<string[]>([]);
  const [saleTypeFilter, setSaleTypeFilter] = useState<string>("all");
  const [refundFilter, setRefundFilter] = useState<string>("all");
  const [creditNoteFilter, setCreditNoteFilter] = useState<string>("all");
  const [userFilter, setUserFilter] = useState<string>("__pending__");
  const [salesmanFilter, setSalesmanFilter] = useState<string[]>([]);
  // Cancellation visibility filter — default hides cancelled invoices so reports stay accurate
  const [cancelFilter, setCancelFilter] = useState<string>("active"); // active | cancelled | all
  const [showSettleDialog, setShowSettleDialog] = useState(false);
  const [settleCustomerId, setSettleCustomerId] = useState<string | null>(null);
  const [settleCustomerName, setSettleCustomerName] = useState("");

  const { data: orgUsers = [], isFetched: orgUsersFetched } = useShopUsers();

  const { data: activeStaff } = useActiveStaff();
  const salesmanOptions = useMemo(
    () => normalizePosSalesmanFilter((activeStaff ?? []).map((row) => row.employee_name ?? "")),
    [activeStaff],
  );

  const salesmanChoices = useMemo(
    () => normalizePosSalesmanFilter([...salesmanOptions, ...salesmanFilter]),
    [salesmanOptions, salesmanFilter],
  );

  // Default userFilter: admins see all users; non-admins default to themselves
  useEffect(() => {
    const pending = !userFilter || userFilter === "__pending__";
    if (!pending) return;
    if (orgUsers.length > 0 && user?.id) {
      if (orgUsers.length === 1 || organizationRole === "admin" || organizationRole === "manager") {
        setUserFilter("all");
      } else {
        const isOrgMember = orgUsers.some((u: any) => u.id === user.id);
        setUserFilter(isOrgMember ? user.id : "all");
      }
    } else if (orgUsersFetched) {
      setUserFilter("all");
    }
  }, [userFilter, orgUsers, orgUsersFetched, user?.id, organizationRole]);

  const [expandedSale, setExpandedSale] = useState<string | null>(null);

  // Creator-scoped Modify/Delete (multi-user POS protection)
  const { canModify: canModifyEntry } = useEntryOwnership();
  const orgUserEmailById = useMemo(() => {
    const m = new Map<string, string>();
    (orgUsers || []).forEach((u: any) => { if (u?.id) m.set(u.id, u.email || ""); });
    return m;
  }, [orgUsers]);
  const creatorLabel = useCallback(
    (createdBy?: string | null) => {
      if (!createdBy) return undefined;
      const email = orgUserEmailById.get(createdBy);
      if (!email) return undefined;
      return email.split("@")[0] || email;
    },
    [orgUserEmailById],
  );
  const [saleItems, setSaleItems] = useState<Record<string, SaleItem[]>>({});
  const [saleFinancerDetails, setSaleFinancerDetails] = useState<Record<string, SaleFinancerDetailsDisplay | null>>({});
  const [saleReturns, setSaleReturns] = useState<Record<string, any[]>>({});
  const [selectedSales, setSelectedSales] = useState<Set<string>>(new Set());
  const [saleToDelete, setSaleToDelete] = useState<Sale | null>(null);
  const [itemCountToDelete, setItemCountToDelete] = useState<number | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  /** Bill whose adjusted sale return must be deleted before the bill itself. */
  const [returnsBeforeDelete, setReturnsBeforeDelete] = useState<{
    sale: Sale;
    returns: BillAdjustedReturn[];
    otherBills: string[];
  } | null>(null);
  const [isDeletingReturns, setIsDeletingReturns] = useState(false);
  /** Returns just deleted for the bill in the delete window (shown there). */
  const [returnsDeletedForBill, setReturnsDeletedForBill] = useState<string[]>([]);
  const [showBulkDeleteDialog, setShowBulkDeleteDialog] = useState(false);
  const [bulkDeleteConfirmText, setBulkDeleteConfirmText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [showBulkCancelDialog, setShowBulkCancelDialog] = useState(false);
  const [bulkCancelReason, setBulkCancelReason] = useState("");
  const [isBulkCancelling, setIsBulkCancelling] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(50);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const posFilterSnapshot = useMemo(
    () => ({
      searchQuery,
      // Persist absolute dates only for custom / daily (same-day day-pick).
      // Relative periods re-resolve from today; day-boundary sanitize drops stale daily.
      startDate:
        periodFilter === "custom" || periodFilter === "daily" ? startDate : "",
      endDate:
        periodFilter === "custom" || periodFilter === "daily" ? endDate : "",
      periodFilter,
      paymentMethodFilter,
      paymentStatusFilter,
      saleTypeFilter,
      refundFilter,
      creditNoteFilter,
      userFilter: userFilter === "__pending__" ? undefined : userFilter,
      salesmanFilter,
      cancelFilter,
      currentPage,
      itemsPerPage,
    }),
    [
      searchQuery,
      startDate,
      endDate,
      periodFilter,
      paymentMethodFilter,
      paymentStatusFilter,
      saleTypeFilter,
      refundFilter,
      creditNoteFilter,
      userFilter,
      salesmanFilter,
      cancelFilter,
      currentPage,
      itemsPerPage,
    ],
  );

  const { clearPersistedFilters } = useDashboardFilterPersistence(
    routePathSegment || "pos-dashboard",
    currentOrganization?.id,
    posFilterSnapshot,
    (saved) => {
      restoreDashboardFilters(saved, {
        strings: [
          ["searchQuery", setSearchQuery],
          ["startDate", setStartDate],
          ["endDate", setEndDate],
          ["periodFilter", setPeriodFilter],
          ["paymentMethodFilter", setPaymentMethodFilter],
          ["saleTypeFilter", setSaleTypeFilter],
          ["refundFilter", setRefundFilter],
          ["creditNoteFilter", setCreditNoteFilter],
          ["cancelFilter", setCancelFilter],
          ["userFilter", setUserFilter],
        ],
        stringArrays: [
          ["paymentStatusFilter", setPaymentStatusFilter],
          ["salesmanFilter", setSalesmanFilter],
        ],
        numbers: [
          ["currentPage", setCurrentPage],
          ["itemsPerPage", setItemsPerPage],
        ],
      });
    },
  );

  const [printData, setPrintData] = useState<any>(null);
  const invoicePrintRef = useRef<HTMLDivElement>(null);
  const [showPreviewDialog, setShowPreviewDialog] = useState(false);
  const [previewSale, setPreviewSale] = useState<Sale | null>(null);
  const [previewHydrating, setPreviewHydrating] = useState(false);
  const [previewFinancerDetails, setPreviewFinancerDetails] = useState<any>(null);
  const [previewVoucherRefund, setPreviewVoucherRefund] = useState(0);
  const [previewAccount, setPreviewAccount] = useState({ previousBalance: 0, unusedAdvance: 0 });
  const [previewCustomerData, setPreviewCustomerData] = useState<{ gst_number?: string; transport_details?: string; address?: string; points_balance?: number | null } | null>(null);
  const [posBillFormat, setPosBillFormat] = useState<string | null>(null);
  const [posInvoiceTemplate, setPosInvoiceTemplate] = useState<string>('professional');

  // Handle period filter changes
  const handlePeriodChange = (period: string) => {
    setPeriodFilter(period);
    const now = new Date();
    const todayStr = format(now, 'yyyy-MM-dd');
    
    switch (period) {
      case 'daily':
        setStartDate(todayStr);
        setEndDate(todayStr);
        break;
      case 'monthly':
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        setStartDate(format(monthStart, 'yyyy-MM-dd'));
        setEndDate(todayStr);
        break;
      case 'quarterly':
        const quarterMonth = Math.floor(now.getMonth() / 3) * 3;
        const quarterStart = new Date(now.getFullYear(), quarterMonth, 1);
        setStartDate(format(quarterStart, 'yyyy-MM-dd'));
        setEndDate(todayStr);
        break;
      case 'all':
        setStartDate('');
        setEndDate('');
        break;
      case 'custom':
        // Keep current range; ensure end is not before start
        if (startDate && endDate && startDate > endDate) {
          setEndDate(startDate);
        }
        if (!startDate) setStartDate(todayStr);
        if (!endDate) setEndDate(startDate || todayStr);
        break;
    }
  };

  const todayYmd = format(new Date(), "yyyy-MM-dd");
  const posFiltersDirty =
    searchQuery !== "" ||
    periodFilter !== "daily" ||
    startDate !== todayYmd ||
    endDate !== todayYmd ||
    paymentMethodFilter !== "all" ||
    paymentStatusFilter.length > 0 ||
    saleTypeFilter !== "all" ||
    refundFilter !== "all" ||
    creditNoteFilter !== "all" ||
    cancelFilter !== "active" ||
    (userFilter !== "__pending__" && userFilter !== "all" && userFilter !== "") ||
    salesmanFilter.length > 0;

  const resetPosFilters = () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    setSearchQuery("");
    setPeriodFilter("daily");
    setStartDate(todayStr);
    setEndDate(todayStr);
    setPaymentMethodFilter("all");
    setPaymentStatusFilter([]);
    setSaleTypeFilter("all");
    setRefundFilter("all");
    setCreditNoteFilter("all");
    setCancelFilter("active");
    setUserFilter("all");
    setSalesmanFilter([]);
    setCurrentPage(1);
    clearPersistedFilters();
  };
  
  const { columnSettings, updateColumnSetting } = useDashboardColumnSettings(
    "pos_dashboard",
    DEFAULT_POS_COLUMNS
  );

  // Payment recording state
  const [showPaymentDialog, setShowPaymentDialog] = useState(false);
  const [selectedSaleForPayment, setSelectedSaleForPayment] = useState<any>(null);
  const [paidAmount, setPaidAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState<Date>(new Date());
  const [paymentMode, setPaymentMode] = useState("cash");
  const [paymentNarration, setPaymentNarration] = useState("");
  const [paymentChequeNumber, setPaymentChequeNumber] = useState("");
  const [paymentChequeDate, setPaymentChequeDate] = useState("");
  const [mixAmounts, setMixAmounts] = useState<MixReceiptAmounts>(EMPTY_MIX_RECEIPT_AMOUNTS);
  const [mixTouched, setMixTouched] = useState<Set<MixReceiptMethod>>(new Set());
  const [isRecordingPayment, setIsRecordingPayment] = useState(false);
  const recordingPaymentRef = useRef(false);
  const [advanceBalance, setAdvanceBalance] = useState(0);
  
  // Receipt state
  const [showReceiptDialog, setShowReceiptDialog] = useState(false);
  const [receiptData, setReceiptData] = useState<any>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const receiptDialogClassName = usePaymentReceiptDialogClassName();
  
  const openCustomerAccount = useOpenCustomerAccount();
  // E-Invoice state
  const [isGeneratingEInvoice, setIsGeneratingEInvoice] = useState<string | null>(null);
  const [isCancellingIRN, setIsCancellingIRN] = useState<string | null>(null);
  const [isDownloadingEInvoice, setIsDownloadingEInvoice] = useState<string | null>(null);
  const [eInvoiceToPrint, setEInvoiceToPrint] = useState<any>(null);
  const eInvoicePrintRef = useRef<HTMLDivElement>(null);

  // Virtual scrolling ref
  const tableContainerRef = useRef<HTMLDivElement>(null);

  // Fetch company settings (centralized, cached 5min)
  const { data: settings } = useSettings();
  const secondFirmEnabled = useMemo(() => !!resolveSecondFirm(settings as Record<string, any> | null), [settings]);
  const [previewPrintFirm, setPreviewPrintFirm] = useState<PrintFirm>(null);

  // Get item display settings from settings
  const saleSettings = settings?.sale_settings as any;
  // Settings → Sale "Cash on Delivery option": COD filter and the "COD to collect" bar.
  const codEnabled = isCashOnDeliveryEnabled(saleSettings);
  const { data: codPending } = useCodPendingSummary(currentOrganization?.id, "pos", codEnabled);
  const showItemBrand = saleSettings?.show_item_brand ?? false;
  const showItemColor = saleSettings?.show_item_color ?? false;
  const showItemStyle = saleSettings?.show_item_style ?? false;
  const showItemBarcode = saleSettings?.show_item_barcode ?? true;
  const showItemHsn = saleSettings?.show_item_hsn ?? false;
  const showItemMrp = saleSettings?.show_item_mrp ?? saleSettings?.show_mrp_column ?? false;
  const isEInvoiceEnabled = saleSettings?.einvoice_settings?.enabled ?? false;
  // P.Code column in expanded Sale Items (Settings → POS). Display only; cost read from current variant.
  const showItemPurchaseCode = resolvePosDashboardPurchaseCodeEnabled(saleSettings);
  const purchaseCodeSettings = (settings as any)?.purchase_settings as PosPurchaseCodeSettings | undefined;
  const [variantPurchaseInfo, setVariantPurchaseInfo] = useState<
    Record<string, { purPrice: number; purchaseGstPer: number; purchaseDiscount?: PurchaseCodeDiscount }>
  >({});
  const itemPurchaseCode = (item: SaleItem): string => {
    const info = item.variant_id ? variantPurchaseInfo[item.variant_id] : undefined;
    if (!info) return "";
    return encodePosLinePurchaseCode(info, purchaseCodeSettings);
  };

  const isDesktop = useIsDesktop();
  const rowContextMenu = useContextMenu<Sale>();

  const getSaleContextMenuItems = (sale: Sale): ContextMenuItem[] => {
    const cancelled = isSaleInvoiceCancelled(sale);
    const own = canModifyEntry((sale as any).created_by, creatorLabel((sale as any).created_by));
    const noopEvent = { stopPropagation: () => {} } as React.MouseEvent;
    return [
      {
        label: "Print Invoice",
        icon: Printer,
        onClick: () => {
          void handlePrintClick(sale, noopEvent);
        },
        hidden: !columnSettings.print,
      },
      {
        label: "Record Payment",
        icon: IndianRupee,
        onClick: () => openPaymentDialog(sale),
        hidden: isPaidCompletedForDashboard(sale) || sale.payment_status === "hold",
      },
      {
        label: "Copy Link",
        icon: Link2,
        onClick: () => {
          void handleCopyLink(sale, noopEvent);
        },
      },
      {
        // Website reviews: WhatsApp opens with the "rate your products" link ready to send.
        label: "Send review link (WhatsApp)",
        icon: Star,
        onClick: () =>
          openReviewLinkOnWhatsApp({
            saleId: sale.id,
            shopName: currentOrganization?.name || "our shop",
            customerName: sale.customer_name,
            customerPhone: sale.customer_phone,
          }),
        hidden: sale.payment_status === "hold" || sale.is_cancelled === true,
      },
      {
        label: "Preview Invoice",
        icon: Eye,
        onClick: () => {
          void handlePreviewClick(sale, noopEvent);
        },
      },
      {
        label: "Generate E-Invoice",
        icon: FileCheck,
        onClick: () => handleGenerateEInvoice(sale),
        hidden:
          !(saleSettings?.einvoice_settings?.enabled ?? false) ||
          sale.sale_type === "delivery_challan" ||
          !!sale.irn ||
          sale.einvoice_status === "cancelled" ||
          sale.status === "cancelled",
        disabled: isGeneratingEInvoice === sale.id,
      },
      {
        label: "Print/Download E-Invoice",
        icon: FileCheck,
        onClick: () => handleDownloadEInvoicePDF(sale),
        hidden:
          !isEInvoiceEnabled ||
          !sale.irn ||
          sale.einvoice_status === "cancelled" ||
          sale.status === "cancelled",
        disabled: isDownloadingEInvoice === sale.id,
      },
      {
        label: "Edit History",
        icon: History,
        onClick: () => setHistorySaleId(sale.id),
        hidden: sale.payment_status === "hold",
      },
      { label: "", separator: true, onClick: () => {} },
      {
        label: "Modify",
        icon: Edit,
        onClick: () => handleEditSale(sale.id, noopEvent),
        hidden: !columnSettings.modify || !hasSpecialPermission("modify_records") || cancelled,
        disabled: !own.allowed,
      },
      {
        label: "Delete cancelled invoice",
        icon: Trash2,
        onClick: () => {
          void handleInitiateDelete(sale);
        },
        hidden: !cancelled || !hasSpecialPermission("delete_records"),
        disabled: !own.allowed,
        destructive: true,
      },
    ];
  };

  const handleRowContextMenu = (e: React.MouseEvent, sale: Sale) => {
    if (!isDesktop) return;
    if (isOtherShopSale(sale)) return;
    rowContextMenu.openMenu(e, sale);
  };

  // Sync POS bill format / invoice template from cached settings
  useEffect(() => {
    const sale = (settings as any)?.sale_settings;
    if (!sale) return;
    if (sale.pos_bill_format) setPosBillFormat(sale.pos_bill_format);
    setPosInvoiceTemplate(resolvePosInvoiceTemplate(sale));
  }, [settings]);

  const effectivePosBillFormat = useMemo((): PosBillFormat => {
    const raw = (posBillFormat || saleSettings?.pos_bill_format || "thermal") as PosBillFormat;
    return resolvePosBillFormat(
      posInvoiceTemplate,
      raw,
      saleSettings?.invoice_paper_format,
    );
  }, [posBillFormat, posInvoiceTemplate, saleSettings?.pos_bill_format, saleSettings?.invoice_paper_format]);

  const posInvoiceWrapperFormat = useMemo(
    () => toInvoiceWrapperFormat(effectivePosBillFormat),
    [effectivePosBillFormat],
  );

  const posThermalPaper = resolvePosThermalPaper(
    (settings as any)?.bill_barcode_settings?.direct_print_pos_paper,
  );

  const posPrintSourceStyle = useMemo(
    (): React.CSSProperties => {
      const thermalCss =
        effectivePosBillFormat === "thermal"
          ? posThermalPageCss(posThermalPaper)
          : null;
      return {
      width:
        effectivePosBillFormat === "a4"
          ? isA4LandscapeInvoiceTemplate(posInvoiceTemplate)
            ? "297mm"
            : "210mm"
          : effectivePosBillFormat === "a5-horizontal"
            ? "210mm"
            : thermalCss
              ? thermalCss.sourceWidth
              : "148mm",
      minHeight:
        posInvoiceTemplate === "real-tast"
          ? "auto"
          : effectivePosBillFormat === "a4"
            ? "297mm"
            : effectivePosBillFormat === "thermal"
              ? "auto"
              : effectivePosBillFormat === "a5-horizontal"
                ? "148mm"
                : "210mm",
      maxHeight:
        posInvoiceTemplate === "real-tast" ||
        posInvoiceTemplate === "tally-tax-invoice" ||
        effectivePosBillFormat === "thermal"
          ? "none"
          : effectivePosBillFormat === "a4"
            ? "297mm"
            : effectivePosBillFormat === "a5-horizontal"
              ? "148mm"
              : "210mm",
    };
    },
    [effectivePosBillFormat, posThermalPaper, posInvoiceTemplate],
  );

  const queryDateRange = useMemo(
    () => resolvePosDashboardQueryDates(periodFilter, startDate, endDate),
    [periodFilter, startDate, endDate],
  );

  const posDashboardFilters = useMemo(
    () => ({
      organizationId: currentOrganization?.id ?? "",
      search: debouncedSearch,
      startDate: queryDateRange.startDate,
      endDate: queryDateRange.endDate,
      paymentMethodFilter,
      paymentStatusFilter,
      saleTypeFilter,
      refundFilter,
      creditNoteFilter,
      userFilter: userFilter && userFilter !== "__pending__" ? userFilter : "all",
      salesmanFilter: normalizePosSalesmanFilter(salesmanFilter),
      cancelFilter,
      hideDc,
      onlyDc,
    }),
    [
      hideDc,
      onlyDc,
      currentOrganization?.id,
      debouncedSearch,
      queryDateRange.startDate,
      queryDateRange.endDate,
      paymentMethodFilter,
      paymentStatusFilter,
      saleTypeFilter,
      refundFilter,
      creditNoteFilter,
      userFilter,
      salesmanFilter,
      cancelFilter,
    ],
  );

  const posQueryEnabled =
    !!currentOrganization?.id &&
    routePathSegment === "pos-dashboard" &&
    userFilter !== "__pending__";

  const posDashboardQueryKey = [...buildPosDashboardListKey({
    organizationId: currentOrganization?.id,
    search: debouncedSearch,
    period: periodFilter,
    startDate: queryDateRange.startDate,
    endDate: queryDateRange.endDate,
    paymentMethod: paymentMethodFilter,
    paymentStatus: paymentStatusFilter,
    saleType: saleTypeFilter,
    refund: refundFilter,
    creditNote: creditNoteFilter,
    user: userFilter && userFilter !== "__pending__" ? userFilter : "all",
    salesman: normalizePosSalesmanFilter(salesmanFilter),
    cancel: cancelFilter,
    page: currentPage,
    pageSize: itemsPerPage,
    // Only when DC is hidden / DC User, so normal keys (and the save-time cache seeding) stay as they were.
    dcParts: dcViewKeyParts({ hideDc, onlyDc }),
  }), ...shopScopeKeyParts] as const;

  /** This screen's filters for one shop of an "All shops" list: DC follows each shop's own setting. */
  const posFiltersForShops = useCallback(async () => {
    const currentId = currentOrganization!.id;
    const hideDcByShop = await fetchShopsHideDc(
      (id) => getOrgSettingsRow(queryClient, id),
      shopScope.shopIds,
      currentId,
      hideDc,
    );
    return (orgId: string) => ({
      ...posDashboardFilters,
      organizationId: orgId,
      hideDc: hideDcByShop.get(orgId) ?? false,
      onlyDc: orgId === currentId ? onlyDc : false,
    });
  }, [currentOrganization, queryClient, shopScope.shopIds, hideDc, onlyDc, posDashboardFilters]);

  const {
    data: salesPayload,
    isLoading: salesQueryLoading,
    isFetching: salesQueryFetching,
    error: salesQueryError,
    refetch: refetchSales,
  } = useQuery({
    queryKey: posDashboardQueryKey,
    queryFn: async () => {
      if (!currentOrganization?.id) {
        return {
          sales: [] as Sale[],
          creditNoteUsage: {} as Record<string, { credit_amount: number; used_amount: number; status: string }>,
          totalCount: 0,
        };
      }
      if (shopScope.isCrossShop) {
        // Each shop's first pages (settled), merged newest first.
        const filtersFor = await posFiltersForShops();
        const creditNoteUsage: Record<string, { credit_amount: number; used_amount: number; status: string }> = {};
        const merged = await fetchMergedShopPage(
          shopScope.shopIds,
          currentPage,
          itemsPerPage,
          async (orgId, limit) => {
            const p = await fetchPosDashboardPage(supabase, filtersFor(orgId), { page: 1, pageSize: limit, reconcile: true });
            Object.assign(creditNoteUsage, p.creditNoteUsage);
            return { rows: p.sales as Sale[], totalCount: p.totalCount, summary: null };
          },
          (a, b) => {
            const ta = new Date(a.sale_date || 0).getTime();
            const tb = new Date(b.sale_date || 0).getTime();
            if (ta !== tb) return tb - ta;
            return String(b.id).localeCompare(String(a.id));
          },
        );
        return { sales: merged.rows, creditNoteUsage, totalCount: merged.totalCount };
      }
      return fetchPosDashboardPage(supabase, posDashboardFilters, {
        page: currentPage,
        pageSize: itemsPerPage,
        reconcile: false,
      });
    },
    enabled: posQueryEnabled,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    // Failed CN filters used to retry 3×, each retry re-firing the error toast
    // while this pane stays mounted in the tab cache.
    retry: false,
  });

  // The rows' payment fields are part of the key: an edited or re-tendered bill keeps its id, and
  // an id-only key kept showing the old amounts and status until a manual refresh.
  const posReconcileSourceKey = useMemo(
    () => posReconcileRowsSignature(salesPayload?.sourceRows),
    [salesPayload?.sourceRows],
  );

  const posSettlementOpts = useMemo(() => {
    const bounded = resolvePosDashboardDateRange(
      posDashboardFilters.startDate,
      posDashboardFilters.endDate,
    );
    return {
      voucherDateFrom: resolvePosDashboardVoucherLookbackFrom(
        bounded.startDate,
        bounded.endDate,
      ),
      voucherDateTo: bounded.endDate || null,
    };
  }, [posDashboardFilters.startDate, posDashboardFilters.endDate]);

  const { data: reconciledPosSalesData, isPlaceholderData: reconcileIsPlaceholder } = useQuery({
    queryKey: [...posDashboardQueryKey, "reconcile", posReconcileSourceKey],
    queryFn: async () => {
      const sourceRows = salesPayload?.sourceRows;
      if (!sourceRows?.length || !currentOrganization?.id) return [];
      const settled = await reconcilePosDashboardRows(
        supabase,
        currentOrganization.id,
        sourceRows,
        posSettlementOpts,
      );
      return posDashboardFilters.search.trim()
        ? rankPosDashboardSearchResults(settled, posDashboardFilters.search)
        : settled;
    },
    enabled: posQueryEnabled && posReconcileSourceKey.length > 0,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
  });

  // Summary KPIs ignore status/method table filters (see buildPosDashboardSummaryScopeFilters).
  // Keep org id as 2nd key segment so invalidatePosDashboardQueries([key, orgId]) still matches.
  const posDashboardSummaryQueryKey = [
    "pos-dashboard-sales",
    currentOrganization?.id,
    "summary",
    debouncedSearch,
    periodFilter,
    queryDateRange.startDate,
    queryDateRange.endDate,
    saleTypeFilter,
    refundFilter,
    creditNoteFilter,
    userFilter && userFilter !== "__pending__" ? userFilter : "all",
    normalizePosSalesmanFilter(salesmanFilter),
    cancelFilter,
    ...dcViewKeyParts({ hideDc, onlyDc }),
    ...shopScopeKeyParts,
  ] as const;

  const {
    data: posSummaryStats,
    isLoading: summaryQueryLoading,
    error: summaryQueryError,
  } = useQuery({
    queryKey: posDashboardSummaryQueryKey,
    queryFn: async () => {
      if (!currentOrganization?.id) {
        return {
          totalBills: 0,
          totalQty: 0,
          totalAmount: 0,
          totalDiscount: 0,
          netSale: 0,
          completedCount: 0,
          completedAmount: 0,
          pendingCount: 0,
          pendingAmount: 0,
          holdCount: 0,
          holdAmount: 0,
          refundCount: 0,
          refundAmount: 0,
          creditNoteCount: 0,
          creditNoteAmount: 0,
          totalCash: 0,
          totalCard: 0,
          totalUpi: 0,
          totalBalance: 0,
          totalSaleReturnAdjust: 0,
          totalRoundOff: 0,
          cashBillCount: 0,
          cardBillCount: 0,
          upiBillCount: 0,
        } satisfies PosDashboardSummaryStats;
      }
      if (shopScope.isCrossShop) {
        const filtersFor = await posFiltersForShops();
        const perShop = await Promise.all(
          shopScope.shopIds.map((orgId) =>
            fetchPosDashboardSummary(supabase, filtersFor(orgId), { correctModeTotals: true }),
          ),
        );
        return sumShopFigures(perShop)!;
      }
      return fetchPosDashboardSummary(supabase, posDashboardFilters, {
        correctModeTotals: false,
      });
    },
    enabled: posQueryEnabled,
    retry: 2,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
  });

  // "Points Redeemed" card in place of Pending, only for shops with CRM points on.
  const { isPointsEnabled: crmPointsOn, calculateRedemptionValue: pointsToRupees } = useCustomerPoints();
  const { data: pointsRedeemedStats } = useQuery({
    queryKey: [...posDashboardSummaryQueryKey, "points-redeemed"],
    queryFn: async () => {
      if (!currentOrganization?.id) return { amount: 0, bills: 0 };
      if (shopScope.isCrossShop) {
        const filtersFor = await posFiltersForShops();
        const perShop = await Promise.all(
          shopScope.shopIds.map((orgId) => fetchPosDashboardPointsRedeemed(supabase, filtersFor(orgId))),
        );
        return perShop.reduce((a, b) => ({ amount: a.amount + b.amount, bills: a.bills + b.bills }), { amount: 0, bills: 0 });
      }
      return fetchPosDashboardPointsRedeemed(supabase, posDashboardFilters);
    },
    enabled: posQueryEnabled && crmPointsOn,
    retry: 1,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
  });
  const pointValue = pointsToRupees(1) || 1;
  const pointsRedeemedAmount = pointsRedeemedStats?.amount ?? 0;
  const pointsRedeemedPts = Math.round(pointsRedeemedAmount / pointValue);

  const summaryNeedsModeCorrection =
    posSummaryStats != null && posDashboardModeTotalsNeedCorrection(posSummaryStats);

  // Signature of the stats object a mode correction is computed from (see
  // version-gating on the mode-correct query below). Covers every numeric
  // card field so ANY change a delete (or patch/refetch) can produce flips
  // the signature — a narrower subset could let a bucket-only shift slip
  // through with a stale correction.
  const summaryCorrectionSignature = posSummaryStats
    ? [
        posSummaryStats.totalBills,
        posSummaryStats.totalQty,
        posSummaryStats.totalAmount,
        posSummaryStats.totalDiscount,
        posSummaryStats.netSale,
        posSummaryStats.completedCount,
        posSummaryStats.completedAmount,
        posSummaryStats.pendingCount,
        posSummaryStats.pendingAmount,
        posSummaryStats.holdCount,
        posSummaryStats.holdAmount,
        posSummaryStats.refundCount,
        posSummaryStats.refundAmount,
        posSummaryStats.creditNoteCount,
        posSummaryStats.creditNoteAmount,
        posSummaryStats.totalCash,
        posSummaryStats.totalCard,
        posSummaryStats.totalUpi,
        posSummaryStats.totalBalance,
        posSummaryStats.totalSaleReturnAdjust,
        posSummaryStats.totalRoundOff,
        posSummaryStats.cashBillCount,
        posSummaryStats.cardBillCount,
        posSummaryStats.upiBillCount,
      ].join("|")
    : null;

  const { data: modeCorrectedSummary } = useQuery({
    // Versioned by the base stats signature: the correction query can outlive
    // its inputs (a disabled query keeps last data), so without the signature
    // in the key a stale correction could outrank fresher main-query stats in
    // the ?? fallback below (frozen KPI cards after delete). The render-time
    // baseSignature check covers the in-flight race.
    queryKey: [...posDashboardSummaryQueryKey, "mode-correct", summaryCorrectionSignature],
    queryFn: async () => {
      if (!currentOrganization?.id || !posSummaryStats || !summaryCorrectionSignature) return null;
      const corrected = await correctPosDashboardSummaryModeTotals(
        supabase,
        posDashboardFilters,
        posSummaryStats,
      );
      return { corrected, baseSignature: summaryCorrectionSignature };
    },
    // "All shops": each shop's totals were corrected before they were added up.
    enabled:
      posQueryEnabled && !shopScope.isCrossShop && summaryNeedsModeCorrection && summaryCorrectionSignature != null,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
  });

  // While the settled rows load for a new list (a bill just added), show the fresh rows, not the
  // previous list (which did not have the new bill).
  const reconciledPosSales = reconcileIsPlaceholder ? undefined : reconciledPosSalesData;
  const paginatedSales = reconciledPosSales ?? salesPayload?.sales ?? [];
  const creditNoteUsage = salesPayload?.creditNoteUsage ?? {};
  const totalCount = salesPayload?.totalCount ?? 0;

  const filteredCustomer = useMemo(() => {
    if (!debouncedSearch || !paginatedSales.length) return null;
    const customerIds = new Set(
      paginatedSales.map((sale) => sale.customer_id).filter(Boolean),
    );
    if (customerIds.size === 1) {
      const sale = paginatedSales.find((s) => s.customer_id);
      return sale ? { id: sale.customer_id!, name: sale.customer_name } : null;
    }
    return null;
  }, [debouncedSearch, paginatedSales]);

  const sales = paginatedSales;
  const selectedSalesForBulkDelete = useMemo(
    () =>
      Array.from(selectedSales)
        .map((sid) => sales.find((x: any) => x.id === sid))
        .filter(Boolean) as Sale[],
    [selectedSales, sales],
  );
  const bulkDeleteNeedsTypedConfirm = selectionIncludesProtectedPosSale(selectedSalesForBulkDelete);
  const loading = salesQueryLoading && paginatedSales.length === 0;
  const isRefreshing = salesQueryFetching && paginatedSales.length > 0;

  useNavPerfQueryWatch("pos-sales-list", PERF_PATH, {
    isLoading: salesQueryLoading,
    isFetching: salesQueryFetching,
    rowCount: sales.length,
    blockedUi: loading,
  });

  const posDashboardLoadErrorToastIdRef = useRef<string | null>(null);
  const lastPosDashboardLoadErrorKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!salesQueryError) {
      if (posDashboardLoadErrorToastIdRef.current) {
        dismissToast(posDashboardLoadErrorToastIdRef.current);
        posDashboardLoadErrorToastIdRef.current = null;
      }
      lastPosDashboardLoadErrorKeyRef.current = null;
      return;
    }
    const message =
      isStatementTimeout(salesQueryError)
        ? statementTimeoutMessage().message
        : salesQueryError instanceof Error
          ? salesQueryError.message
          : typeof salesQueryError === "object" &&
              salesQueryError !== null &&
              "message" in salesQueryError
            ? String((salesQueryError as { message?: string }).message)
            : "Failed to load sales";
    const errorKey = `${message}`;
    if (lastPosDashboardLoadErrorKeyRef.current === errorKey) return;
    lastPosDashboardLoadErrorKeyRef.current = errorKey;

    if (isStatementTimeout(salesQueryError)) {
      const { title, message: timeoutMessage } = statementTimeoutMessage();
      const shown = toast({ title, description: timeoutMessage, variant: "destructive" });
      posDashboardLoadErrorToastIdRef.current = shown.id;
      return;
    }
    const shown = toast({
      title: "Error",
      description: message || "Failed to load sales",
      variant: "destructive",
    });
    posDashboardLoadErrorToastIdRef.current = shown.id;
  }, [salesQueryError, toast]);

  const posDashboardWasActiveRef = useRef(false);

  // After a POS save while this tab was inactive, snap daily filter + refetch on activation.
  useEffect(() => {
    if (!posQueryEnabled || !currentOrganization?.id) {
      posDashboardWasActiveRef.current = false;
      return;
    }

    const justActivated = !posDashboardWasActiveRef.current;
    posDashboardWasActiveRef.current = true;
    if (!justActivated) return;

    const pending = consumePendingPosSalesRefresh(currentOrganization.id);
    if (pending?.saleDate && periodFilter === "daily") {
      const saleDay = posSaleDateToLocalYmd(pending.saleDate);
      if (saleDay && (startDate !== saleDay || endDate !== saleDay)) {
        setStartDate(saleDay);
        setEndDate(saleDay);
        return;
      }
    }

    if (pending) {
      // Seeded cache already shows the new bill; background refetch settles KPIs/payments.
      void refetchSales();
      void queryClient.invalidateQueries({
        queryKey: ["pos-dashboard-sales", currentOrganization.id, "summary"],
        refetchType: "active",
      });
      return;
    }

    const cachedQueries = queryClient.getQueryCache().findAll({
      queryKey: ["pos-dashboard-sales", currentOrganization.id],
    });
    if (cachedQueries.some((q) => q.state.isInvalidated)) {
      void refetchSales();
      void queryClient.invalidateQueries({
        queryKey: ["pos-dashboard-sales", currentOrganization.id, "summary"],
        refetchType: "active",
      });
    }
  }, [posQueryEnabled, currentOrganization?.id, periodFilter, startDate, endDate, queryClient, refetchSales]);

  // Kept open past midnight on "today": move on to the new day when the dashboard is looked at
  // again or a bill is saved (it kept asking for yesterday's bills).
  const followedTodayRef = useRef(today);
  const rollToToday = useCallback(() => {
    const now = format(new Date(), "yyyy-MM-dd");
    const next = posDashboardTodayRollover({
      period: periodFilter,
      startDate,
      endDate,
      followedToday: followedTodayRef.current,
      today: now,
    });
    followedTodayRef.current = now;
    if (next) {
      setStartDate(next);
      setEndDate(next);
    }
  }, [periodFilter, startDate, endDate]);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") rollToToday();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [rollToToday]);
  useEffect(() => {
    if (posQueryEnabled) rollToToday();
    // Each time this dashboard becomes the screen on show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posQueryEnabled]);

  useEffect(() => {
    const onPosSalesChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<PosSalesChangedDetail>).detail;
      if (detail?.organizationId && detail.organizationId !== currentOrganization?.id) return;

      rollToToday();
      if (detail?.saleDate && periodFilter === "daily") {
        const saleDay = posSaleDateToLocalYmd(detail.saleDate);
        if (saleDay && (startDate !== saleDay || endDate !== saleDay)) {
          setStartDate(saleDay);
          setEndDate(saleDay);
        }
      }

      // Same refresh as the save and the live listener ask for: they share one window, so a
      // bill reloads this dashboard once (plus one follow-up), not once per request.
      invalidatePosDashboardQueries(queryClient, currentOrganization?.id);
    };
    window.addEventListener(POS_SALES_REFRESH_EVENT, onPosSalesChanged);
    return () => window.removeEventListener(POS_SALES_REFRESH_EVENT, onPosSalesChanged);
  }, [currentOrganization?.id, queryClient, periodFilter, startDate, endDate, rollToToday]);

  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "p") {
        e.preventDefault();
        if (expandedSale && sales.length > 0) {
          const sale = sales.find(s => s.id === expandedSale);
          if (sale) {
            handlePrintClick(sale, { stopPropagation: () => {} } as React.MouseEvent);
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyPress);
    return () => window.removeEventListener("keydown", handleKeyPress);
  }, [expandedSale, sales]);

  const fetchSaleItems = async (saleId: string): Promise<SaleItem[]> => {
    if (saleItems[saleId]) return saleItems[saleId];

    // A held bill has no sale_items: its cart is in held_cart_data (or, older bills, JSON in
    // notes). The list does not load held_cart_data, so read it for this bill. Reading only
    // notes showed no items for every current held bill.
    const sale = sales.find(s => s.id === saleId);
    if (sale && isHoldLikeSale(sale)) {
      try {
        let holdData = heldCartFromSale(sale as { notes?: string | null });
        if (!holdData) {
          const { data: heldRow } = await supabase
            .from("sales")
            .select("held_cart_data, notes")
            .eq("id", saleId)
            .maybeSingle();
          holdData = heldCartFromSale(heldRow as { held_cart_data?: unknown; notes?: string | null } | null);
        }
        if (holdData) {
          const parsedItems: SaleItem[] = (holdData.items as any[]).map((item: any, idx: number) => ({
            id: `hold-${saleId}-${idx}`,
            sale_id: saleId,
            product_id: item.productId || item.product_id || '',
            product_name: item.productName || item.product_name || '',
            size: item.size || '',
            barcode: item.barcode || '',
            variant_id: item.variantId || item.variant_id || '',
            quantity: item.quantity || item.qty || 0,
            // POS cart lines (held_cart_data) use unitCost / netAmount / gstPer.
            unit_price: item.unitCost || item.salePrice || item.unit_price || item.rate || 0,
            mrp: item.mrp || 0,
            line_total: item.netAmount || item.lineTotal || item.line_total || item.total || 0,
            discount_percent: item.discountPercent || item.discount_percent || 0,
            gst_percent: item.gstPer || item.gstPercent || item.gst_percent || 0,
            hsn_code: item.hsnCode || item.hsn_code || '',
            brand: item.brand || '',
            color: item.color || '',
            style: item.style || '',
            item_notes: item.itemNotes || item.item_notes || null,
          }));
          setSaleItems((prev) => ({ ...prev, [saleId]: parsedItems }));
          return parsedItems;
        }
      } catch (e) {
        console.error('Error parsing hold bill items:', e);
      }
    }

    try {
      const { data, error } = await supabase
        .from("sale_items")
        .select("*")
        .eq("sale_id", saleId);

      if (error) throw error;

      setSaleItems((prev) => ({ ...prev, [saleId]: data || [] }));
      return data || [];
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to load sale items",
        variant: "destructive",
      });
      return [];
    }
  };

  const fetchSaleFinancerDetails = async (saleId: string): Promise<SaleFinancerDetailsDisplay | null> => {
    if (!showFinancerOnExpand || !currentOrganization?.id) return null;
    if (saleId in saleFinancerDetails) return saleFinancerDetails[saleId];

    try {
      const { data, error } = await supabase
        .from("sale_financer_details")
        .select("*")
        .eq("sale_id", saleId)
        .eq("organization_id", currentOrganization.id)
        .maybeSingle();

      if (error) throw error;
      const mapped = mapSaleFinancerRow(data as Record<string, unknown> | null);
      setSaleFinancerDetails((prev) => ({ ...prev, [saleId]: mapped }));
      return mapped;
    } catch (error: any) {
      console.error("Failed to load financer details:", error);
      setSaleFinancerDetails((prev) => ({ ...prev, [saleId]: null }));
      return null;
    }
  };

  const fetchSaleReturns = async (saleNumber: string): Promise<any[]> => {
    if (saleReturns[saleNumber]) return saleReturns[saleNumber];

    try {
      const { data, error } = await supabase
        .from("sale_returns")
        .select("*, sale_return_items(id, product_name, size, color, barcode, hsn_code, quantity, unit_price, gst_percent, line_total)")
        .eq("organization_id", currentOrganization?.id)
        .eq("original_sale_number", saleNumber);

      if (error) throw error;

      const returns = data || [];
      setSaleReturns((prev) => ({ ...prev, [saleNumber]: returns }));
      return returns;
    } catch (error: any) {
      console.error("Failed to load sale returns:", error);
      return [];
    }
  };

  const expandedItemsForCode = expandedSale ? saleItems[expandedSale] : undefined;
  useEffect(() => {
    if (!showItemPurchaseCode || !expandedItemsForCode?.length) return;
    const missing = Array.from(
      new Set(expandedItemsForCode.map((i) => i.variant_id).filter((id): id is string => !!id && !(id in variantPurchaseInfo))),
    );
    if (!missing.length) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase
        .from("product_variants")
        .select("id, pur_price, products(purchase_gst_percent, gst_per, purchase_discount_type, purchase_discount_value)")
        .in("id", missing);
      if (cancelled || error) {
        if (error) console.error("Failed to load purchase codes:", error);
        return;
      }
      const next: Record<string, { purPrice: number; purchaseGstPer: number; purchaseDiscount?: PurchaseCodeDiscount }> = {};
      for (const row of (data || []) as any[]) {
        const product = Array.isArray(row.products) ? row.products[0] : row.products;
        next[row.id] = {
          purPrice: Number(row.pur_price) || 0,
          purchaseGstPer: resolvePurchaseCodeGstPer(product, 0),
          purchaseDiscount: resolvePurchaseCodeDiscount(product),
        };
      }
      // Remember misses too so a deleted variant is not re-queried on every expand.
      for (const id of missing) if (!next[id]) next[id] = { purPrice: 0, purchaseGstPer: 0 };
      setVariantPurchaseInfo((prev) => ({ ...prev, ...next }));
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- variantPurchaseInfo read only to skip known ids
  }, [showItemPurchaseCode, expandedItemsForCode]);

  const toggleExpanded = useCallback(async (saleId: string) => {
    if (expandedSale === saleId) {
      setExpandedSale(null);
    } else {
      setExpandedSale(saleId);
      const sale = sales.find(s => s.id === saleId);
      if (sale) {
        const tasks: Promise<unknown>[] = [
          fetchSaleItems(saleId),
          fetchSaleReturns(sale.sale_number),
        ];
        if (showFinancerOnExpand) {
          tasks.push(fetchSaleFinancerDetails(saleId));
        }
        await Promise.all(tasks);
      }
    }
  }, [expandedSale, sales, showFinancerOnExpand]);


  // Stock restoration is now handled automatically by database triggers
  // No need for manual stock restoration code
  const { softDelete, bulkSoftDelete } = useSoftDelete();

  const handleInitiateDelete = async (sale: Sale) => {
    const ownership = canModifyEntry((sale as any).created_by, creatorLabel((sale as any).created_by));
    if (!ownership.allowed) {
      toast({
        title: "Not allowed",
        description: ownership.reason || "Only the creator or an admin can delete this entry.",
        variant: "destructive",
      });
      return;
    }

    // Sale return adjusted on this bill: it is deleted first, in its own window.
    if (currentOrganization?.id) {
      try {
        const returns = await fetchBillAdjustedReturns(supabase, {
          organizationId: currentOrganization.id,
          saleId: sale.id,
        });
        if (returns.length > 0) {
          const otherBills = await fetchOtherBillsUsingReturns(supabase, {
            organizationId: currentOrganization.id,
            saleId: sale.id,
            returnIds: returns.map((r) => r.id),
          }).catch((): string[] => []);
          setReturnsBeforeDelete({ sale, returns, otherBills });
          return;
        }
      } catch (err) {
        // softDelete checks again before the bill goes, so the bill window can still open.
        console.error("Sale return check before bill delete failed:", err);
      }
    }
    setReturnsDeletedForBill([]);
    await openBillDeleteDialog(sale);
  };

  const openBillDeleteDialog = async (sale: Sale) => {
    setItemCountToDelete(null);
    setDeleteConfirmText("");
    setSaleToDelete(sale);
    // Cancelled invoices have line items removed on cancel — skip stock count.
    if (!isSaleInvoiceCancelled(sale) && currentOrganization?.id) {
      try {
        const { count } = await supabase
          .from('sale_items')
          .select('id', { count: 'exact', head: true })
          .eq('sale_id', sale.id);
        setItemCountToDelete(count ?? null);
      } catch { /* non-blocking */ }
    }
  };

  const handleDeleteReturnsBeforeBill = async () => {
    if (!returnsBeforeDelete || !currentOrganization?.id || !hasSpecialPermission('delete_records')) return;
    const { sale, returns, otherBills } = returnsBeforeDelete;
    const orgId = currentOrganization.id;
    setIsDeletingReturns(true);
    const deleted: BillAdjustedReturn[] = [];
    try {
      // A return reported to the GST portal can't go until its IRN is cancelled (as in Sale Returns).
      const { rows: irnRows } = await fetchSaleReturnIrnStates(orgId, returns.map((r) => r.id));
      const locked = returns.find((r) => {
        const irn = irnRows.get(r.id);
        return !!irn?.irn && irn.einvoice_status === "generated";
      });
      if (locked) {
        toast({
          title: "IRN generated",
          description: `${locked.returnNumber || "This return"} is reported to the GST portal as a credit note, so it can't be deleted. Cancel its IRN first (within 24 hours).`,
          variant: "destructive",
        });
        return;
      }
      for (const ret of returns) {
        // softDelete shows its own error; the returns not deleted stay in the window.
        if (!(await softDelete("sale_returns", ret.id))) return;
        deleted.push(ret);
        if (ret.returnNumber) {
          await deleteLedgerEntries({ organizationId: orgId, voucherNo: ret.returnNumber, voucherTypes: ['SALE_RETURN'] });
        }
      }
      setReturnsBeforeDelete(null);
      setReturnsDeletedForBill(deleted.map((r) => r.returnNumber || "Sale return"));
      await openBillDeleteDialog(sale);
    } catch (error: any) {
      console.error("Error deleting sale return before bill:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to delete sale return",
        variant: "destructive",
      });
    } finally {
      setIsDeletingReturns(false);
      if (deleted.length > 0) {
        const left = returns.filter((r) => !deleted.includes(r));
        setReturnsBeforeDelete(left.length > 0 ? { sale, returns: left, otherBills } : null);
        invalidateStockReportQueries(queryClient, orgId);
        invalidateMoneyViewsAfterMutation(queryClient, orgId, sale.customer_id);
        refreshPosDashboard();
      }
    }
  };

  const saleDeleteFigures = (sale: Sale): PosDashboardDeletedSaleFigures => ({
    qty: getSaleRowQty(sale, saleItems[sale.id]) ?? 0,
    grossAmount: Number(sale.gross_amount || 0),
    discountAmount:
      Number(sale.discount_amount || 0) + Number((sale as { flat_discount_amount?: number }).flat_discount_amount || 0),
    netAmount: Number(sale.net_amount || 0),
    cashAmount: Number((sale as { cash_amount?: number }).cash_amount || 0),
    cardAmount: Number((sale as { card_amount?: number }).card_amount || 0),
    upiAmount: Number((sale as { upi_amount?: number }).upi_amount || 0),
    paidAmount: Number(sale.paid_amount || 0),
    saleReturnAdjust: Number(sale.sale_return_adjust || 0),
    paymentStatus: sale.payment_status,
  });

  const handleDeleteSale = async () => {
    if (!saleToDelete || !hasSpecialPermission('delete_records')) return;
    if (
      requiresTypedPosDeleteConfirm(saleToDelete) &&
      !typedSaleNumberMatches(deleteConfirmText, saleToDelete.sale_number)
    ) {
      toast({
        title: "Type the invoice number to delete",
        description: `Enter ${saleToDelete.sale_number} to confirm. Completed POS bills are not deleted automatically.`,
        variant: "destructive",
      });
      return;
    }

    setIsDeleting(true);
    try {
      let qtyRestored = 0;
      let refundVouchersDeleted: LeftoverExchangeRefund[] = [];
      const success = await softDelete("sales", saleToDelete.id, {
        onSaleStockRestored: (info) => {
          qtyRestored = info.qtyRestored;
        },
        onExchangeRefundVouchersDeleted: (vouchers) => {
          refundVouchersDeleted = vouchers;
        },
      });
      // softDelete already showed why; a second message here would replace it.
      if (!success) return;

      // Confirm soft-delete stuck (stock only reverses when deleted_at is set)
      if (currentOrganization?.id) {
        const { data: checkRow } = await supabase
          .from("sales")
          .select("id, deleted_at")
          .eq("id", saleToDelete.id)
          .eq("organization_id", currentOrganization.id)
          .maybeSingle();
        if (checkRow && checkRow.deleted_at == null) {
          throw new Error(
            "Sale is still active — delete did not complete. Stock was not reversed. Try again or check permissions.",
          );
        }
      }

      if (saleToDelete?.sale_number && currentOrganization?.id) {
        await deleteLedgerEntries({ organizationId: currentOrganization.id, voucherNo: saleToDelete.sale_number, voucherTypes: ['SALE', 'RECEIPT'] });
      }

      toast({
        title: "Success",
        description:
          qtyRestored > 0
            ? `Sale ${saleToDelete.sale_number} moved to recycle bin. Stock restored: ${qtyRestored} qty.`
            : `Sale ${saleToDelete.sale_number} moved to recycle bin.`,
      });

      if (refundVouchersDeleted.length > 0) {
        const total = refundVouchersDeleted.reduce((sum, v) => sum + v.total_amount, 0);
        toast({
          title: "Exchange refund removed too",
          description: `${refundVouchersDeleted.map((v) => v.voucher_number).join(", ")} (₹${Math.round(total).toLocaleString("en-IN")}) moved to the Recycle Bin with ${saleToDelete.sale_number}.`,
        });
      }

      if (currentOrganization?.id) {
        // Only left if removing it with the bill failed; tell the user.
        const leftover = await findLeftoverExchangeRefunds(
          supabase,
          currentOrganization.id,
          saleToDelete.sale_number,
          saleToDelete.id,
        );
        if (leftover.length > 0) {
          toast({
            title: "Exchange refund is still on the books",
            description: leftoverExchangeRefundMessage(saleToDelete.sale_number, leftover),
            variant: "destructive",
            duration: 20000,
          });
        }
      }

      invalidateStockReportQueries(queryClient, currentOrganization?.id);
      if (saleToDelete && currentOrganization?.id) {
        // Instant card update — the summary refetch (RPC + scans) lands later
        // and reconciles any rounding the optimistic patch can't know.
        patchPosDashboardSaleDelete(queryClient, currentOrganization.id, [
          saleDeleteFigures(saleToDelete),
        ]);
      }
      refreshPosDashboard();
    } catch (error: any) {
      console.error("Error deleting sale:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to delete sale",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
      setSaleToDelete(null);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedSales.size === 0 || !hasSpecialPermission('delete_records')) return;

    if (
      selectionIncludesProtectedPosSale(selectedSalesForBulkDelete) &&
      !typedBulkDeleteMatches(bulkDeleteConfirmText)
    ) {
      toast({
        title: "Type DELETE to confirm",
        description: `Completed POS bills need an extra confirm. Type ${POS_BULK_DELETE_CONFIRM_WORD} to continue.`,
        variant: "destructive",
      });
      return;
    }

    // Block bulk delete that includes another user's bills.
    const blocked = Array.from(selectedSales)
      .map((sid) => sales.find((x: any) => x.id === sid))
      .filter((s: any) => s && !canModifyEntry(s.created_by, creatorLabel(s.created_by)).allowed);
    if (blocked.length > 0) {
      toast({
        title: "Some bills are owned by another user",
        description: `Cannot delete ${blocked.length} bill(s) created by other users. Ask an admin or the original biller to delete those.`,
        variant: "destructive",
      });
      return;
    }

    setIsDeleting(true);
    try {
      const salesToDelete = Array.from(selectedSales);
      // Bills with a sale return adjusted go one by one (the return is deleted first).
      for (const sid of salesToDelete) {
        const linked = await findLiveReturnsLinkedToSale(supabase, sid);
        if (linked.length > 0) {
          const billNo = sales.find((x: any) => x.id === sid)?.sale_number;
          toast({
            title: "No bill was deleted",
            description: `${saleDeleteBlockedByReturnMessage(billNo, linked)} Use Delete on that bill's own row, or untick it.`,
            variant: "destructive",
            duration: 15000,
          });
          return;
        }
      }
      let totalQtyRestored = 0;
      let count = 0;
      for (const sid of salesToDelete) {
        const ok = await softDelete("sales", sid, {
          onSaleStockRestored: (info) => {
            totalQtyRestored += info.qtyRestored;
          },
        });
        if (ok) count++;
      }

      if (currentOrganization?.id) {
        const { data: stillActive } = await supabase
          .from("sales")
          .select("id")
          .in("id", salesToDelete)
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null);
        if (stillActive && stillActive.length > 0) {
          throw new Error(
            `${stillActive.length} sale(s) are still active — delete incomplete. Stock may be only partly restored. Refresh and retry failed bills.`,
          );
        }
        for (const sid of salesToDelete) {
          const s: any = sales.find((x: any) => x.id === sid);
          if (s?.sale_number) {
            await deleteLedgerEntries({ organizationId: currentOrganization.id, voucherNo: s.sale_number, voucherTypes: ['SALE', 'RECEIPT'] });
          }
        }
      }

      toast({
        title: "Success",
        description:
          totalQtyRestored > 0
            ? `${count} sale(s) moved to recycle bin. Stock restored: ${totalQtyRestored} qty.`
            : `${count} sale(s) moved to recycle bin`,
      });

      invalidateStockReportQueries(queryClient, currentOrganization?.id);
      setSelectedSales(new Set());
      setShowBulkDeleteDialog(false);
      if (currentOrganization?.id) {
        patchPosDashboardSaleDelete(
          queryClient,
          currentOrganization.id,
          salesToDelete
            .map((sid) => sales.find((saleRow) => saleRow.id === sid))
            .filter((saleRow): saleRow is Sale => Boolean(saleRow))
            .map((saleRow) => saleDeleteFigures(saleRow)),
        );
      }
      refreshPosDashboard();
    } catch (error: any) {
      console.error("Error deleting sales:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to delete sales",
        variant: "destructive",
      });
      invalidateStockReportQueries(queryClient, currentOrganization?.id);
      refreshPosDashboard();
    } finally {
      setIsDeleting(false);
    }
  };

  const handleBulkCancel = async () => {
    if (selectedSales.size === 0 || !hasSpecialPermission('cancel_invoice')) return;
    setIsBulkCancelling(true);
    try {
      const ids = Array.from(selectedSales).filter((id) => {
        const s: any = sales.find((x: any) => x.id === id);
        return s && !isSaleInvoiceCancelled(s);
      });
      const skipped = selectedSales.size - ids.length;
      if (ids.length === 0) {
        toast({
          title: "Nothing to cancel",
          description: "All selected sales are already cancelled.",
          variant: "destructive",
        });
        return;
      }
      let successCount = 0;
      let failCount = 0;
      for (const id of ids) {
        try {
          const s: any = sales.find((x: any) => x.id === id);
          const { data, error } = await supabase.rpc('cancel_invoice', {
            p_sale_id: id,
            p_reason: bulkCancelReason.trim() || null,
          });
          if (error) {
            failCount++;
            continue;
          }
          const result = data as any;
          if (result?.success === true) {
            successCount++;
            if (s?.sale_number && currentOrganization?.id) {
              await deleteLedgerEntries({ organizationId: currentOrganization.id, voucherNo: s.sale_number, voucherTypes: ['SALE', 'RECEIPT'] });
            }
          } else if (result?.success === false && result?.error) {
            failCount++;
            console.error('Cancel invoice rejected:', id, result.error);
          } else if (result && (result === true)) {
            successCount++;
            if (s?.sale_number && currentOrganization?.id) {
              await deleteLedgerEntries({ organizationId: currentOrganization.id, voucherNo: s.sale_number, voucherTypes: ['SALE', 'RECEIPT'] });
            }
          } else {
            failCount++;
          }
        } catch {
          failCount++;
        }
      }
      toast({
        title: 'Invoices Cancelled',
        description: `${successCount} sale(s) cancelled${failCount > 0 ? `, ${failCount} failed` : ''}${skipped > 0 ? `, ${skipped} already cancelled (skipped)` : ''}. Stock restored.`,
      });
      setSelectedSales(new Set());
      setShowBulkCancelDialog(false);
      setBulkCancelReason('');
      if (successCount > 0) {
        invalidateStockReportQueries(queryClient, currentOrganization?.id);
      }
      refreshPosDashboard();
    } catch (error: any) {
      toast({ title: 'Error', description: error.message || 'Failed to cancel sales', variant: 'destructive' });
    } finally {
      setIsBulkCancelling(false);
    }
  };

  // Note: toggleSelectAll moved after filteredSales is defined

  const getPageStyle = () => {
    if (posInvoiceTemplate === "real-tast") {
      return `${getRealTastA4PrintPageStyle()}
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}
    `;
    }

    if (posInvoiceTemplate === "krishna-mobile-a5") {
      return `${getKrishnaA5HorizontalPrintPageStyle()}
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}
    `;
    }

    if (posInvoiceTemplate === "retail-erp-preprinted") {
      const isA5 =
        effectivePosBillFormat === "a5" || effectivePosBillFormat === "a5-horizontal";
      const isA5Landscape = effectivePosBillFormat === "a5-horizontal";
      const pageSize = isA5Landscape
        ? "210mm 148mm"
        : isA5
          ? "148mm 210mm"
          : "210mm 297mm";
      const contentW = isA5Landscape ? "210mm" : isA5 ? "148mm" : "210mm";
      const contentH = isA5Landscape ? "148mm" : isA5 ? "210mm" : "297mm";
      return `
      @page {
        size: ${pageSize};
        margin: 0;
      }
      @media print {
        html, body {
          width: ${contentW} !important;
          height: ${contentH} !important;
          max-width: ${contentW} !important;
          max-height: ${contentH} !important;
          margin: 0 !important;
          padding: 0 !important;
          overflow: hidden !important;
          background: #fff !important;
        }
        .invoice-print-source,
        .invoice-print-source-screen,
        .invoice-print-root,
        .retail-erp-all-pages {
          width: ${contentW} !important;
          max-width: ${contentW} !important;
          margin: 0 !important;
          padding: 0 !important;
          overflow: hidden !important;
        }
        .retail-erp-invoice-template {
          width: ${contentW} !important;
          max-width: ${contentW} !important;
          height: ${contentH} !important;
          max-height: ${contentH} !important;
          margin: 0 !important;
          box-sizing: border-box !important;
          overflow: hidden !important;
          padding-left: ${isA5 ? "5.5mm" : "8mm"} !important;
          padding-right: ${isA5 ? "7mm" : "10mm"} !important;
          padding-bottom: ${isA5 ? "7mm" : "8mm"} !important;
          page-break-after: avoid !important;
          page-break-inside: avoid !important;
        }
      }
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}
    `;
    }

    if (isA5PortraitInvoiceTemplate(posInvoiceTemplate)) {
      return `
      @page {
        size: A5 portrait;
        margin: 0;
      }
      @media print {
        html, body {
          width: 100%;
          margin: 0;
          padding: 0;
        }
        .retail-tax-ezzy-page,
        .retail-erp-invoice-template {
          width: 100% !important;
          max-width: none !important;
          /* Keep hidden so A5 SN grid cannot paint over Note/totals (PDF/print align). */
          overflow: hidden !important;
        }
        .retail-erp-page-border {
          border: 2px solid #000 !important;
          box-sizing: border-box !important;
        }
        .retail-erp-items-grow {
          overflow: hidden !important;
          min-height: 0 !important;
        }
        .retail-erp-footer,
        .retail-erp-terms-qr {
          flex-shrink: 0 !important;
          page-break-inside: avoid !important;
          break-inside: avoid !important;
        }
        .retail-erp-footer {
          margin-top: auto !important;
        }
      }
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}
    `;
    }

    const format = effectivePosBillFormat;
    let size = 'A5 portrait';
    let margin = '5mm';

    switch (format) {
      case 'a5-horizontal':
        size = 'A5 landscape';
        margin = '5mm';
        break;
      case 'a4':
        size = isA4LandscapeInvoiceTemplate(posInvoiceTemplate) ? 'A4 landscape' : 'A4 portrait';
        margin = '10mm';
        break;
      case 'thermal': {
        const thermalPage = posThermalPageCss(posThermalPaper);
        return `
      @page {
        size: ${thermalPage.pageSize};
        margin: 0;
      }
      ${getThermalReceiptPageStyleFragment(posThermalPaper)}
      @media print {
        * {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          width: ${thermalPage.sourceWidth} !important;
          max-width: ${thermalPage.sourceWidth} !important;
          height: auto !important;
          overflow: visible !important;
        }
        .invoice-print-root,
        .invoice-print-source,
        .invoice-print-source-screen,
        .thermal-print-80mm,
        .thermal-receipt-container,
        .modern-thermal-receipt {
          visibility: visible !important;
          opacity: 1 !important;
          display: block !important;
          clip: auto !important;
          clip-path: none !important;
          transform: none !important;
          overflow: visible !important;
        }
        .invoice-print-source-screen,
        .invoice-print-source,
        .invoice-print-root {
          width: ${thermalPage.sourceWidth} !important;
          max-width: ${thermalPage.sourceWidth} !important;
          margin: 0 !important;
          padding: 0 !important;
          transform: none !important;
          zoom: 1 !important;
        }
      }
    `;
      }
      default:
        size = 'A5 portrait';
        margin = '10mm';
        break;
    }

    /* Do NOT use universal page-break-* on * — it breaks pagination and often yields a blank first page. */
    return `
      @page {
        size: ${size};
        margin: ${margin};
      }
      @media print {
        * {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          width: 100% !important;
          height: auto !important;
          overflow: visible !important;
        }
        .invoice-print-root,
        .invoice-print-source,
        .invoice-print-source-screen,
        .thermal-print-80mm,
        .thermal-receipt-container,
        .modern-thermal-receipt {
          visibility: visible !important;
          opacity: 1 !important;
          display: block !important;
          clip: auto !important;
          clip-path: none !important;
          transform: none !important;
          overflow: visible !important;
        }
        .invoice-print-root {
          margin: 0 !important;
          padding: 0 !important;
          page-break-before: avoid !important;
          break-before: avoid !important;
          width: auto !important;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          page-break-inside: auto;
        }
        thead {
          display: table-header-group;
        }
        tfoot {
          display: table-footer-group;
        }
        tr {
          page-break-inside: avoid;
          page-break-after: auto;
        }
        .tax-invoice-totals-section {
          page-break-inside: avoid;
          break-inside: avoid;
        }
      }
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}
    `;
  };

  const handlePrint = useReactToPrint({
    contentRef: invoicePrintRef,
    documentTitle: printData?.billNo || "Invoice",
    pageStyle: getPageStyle(),
    onBeforePrint: () =>
      new Promise<void>((resolve) => {
        waitForPrintReady(invoicePrintRef, resolve, { maxWait: 8000 });
      }),
    onAfterPrint: () => {
      setPrintData(null);
      toast({
        title: "Success",
        description: "Invoice printed successfully",
      });
    },
  });

  const buildPrintDataFromSale = useCallback(
    async (sale: Sale, items: SaleItem[]) => {
      const saleDate = new Date(sale.sale_date);

      let financerDetails = null;
      let financerQuery = supabase.from("sale_financer_details").select("*").eq("sale_id", sale.id);
      if (currentOrganization?.id) {
        financerQuery = financerQuery.eq("organization_id", currentOrganization.id);
      }
      const [{ data: finData }, { data: customerData }, accountFacets, printFirm, advanceAdjusted] = await Promise.all([
        financerQuery.maybeSingle(),
        sale.customer_id
          ? supabase.from("customers").select("gst_number, transport_details, points_balance").eq("id", sale.customer_id).maybeSingle()
          : Promise.resolve({ data: null }),
        (async () => {
          if (!sale.customer_id || !currentOrganization?.id) {
            return { previousBalance: 0, unusedAdvance: 0 };
          }
          try {
            return await fetchInvoicePrintAccountFacets(
              supabase,
              currentOrganization.id,
              sale.customer_id,
              saleInvoicePrintAccountOpts(sale),
            );
          } catch {
            return { previousBalance: 0, unusedAdvance: 0 };
          }
        })(),
        secondFirmEnabled ? fetchSalePrintFirm(sale.id) : Promise.resolve(null as PrintFirm),
        // Advance / gift voucher used on the bill prints as its own payment line.
        currentOrganization?.id
          ? fetchSaleAdvanceAdjusted(supabase, currentOrganization.id, sale.id)
              .then((adv) => advanceBeyondTender(sale, adv))
              .catch(() => Number(sale.advance_adjusted) || 0)
          : Promise.resolve(Number(sale.advance_adjusted) || 0),
      ]);

      financerDetails = mapSaleFinancerDetailsForInvoice(finData as Record<string, unknown>);

      // Saved refund_amount can be 0 while the cash refund voucher exists; read the voucher then.
      let voucherRefund = 0;
      if (saleRefundForPrint(sale) <= 0 && sale.customer_id && currentOrganization?.id) {
        const refunds = await findLeftoverExchangeRefunds(
          supabase,
          currentOrganization.id,
          sale.sale_number,
          sale.id,
        );
        voucherRefund = refunds.reduce((sum, r) => sum + r.total_amount, 0);
      }

      return {
        billNo: sale.sale_number,
        date: saleDate,
        customerId: sale.customer_id ?? null,
        customerName: sale.customer_name,
        customerAddress: sale.customer_address || "",
        customerMobile: sale.customer_phone || "",
        customerGSTIN: customerData?.gst_number || "",
        customerTransportDetails: customerData?.transport_details || "",
        items: items.map((item, index) => ({
          sr: index + 1,
          particulars: item.product_name,
          productId: item.product_id,
          itemNotes: item.item_notes || "",
          productNameOnly:
            (item.product_name || "").split("-")[0]?.trim() || item.product_name || "",
          size: item.size,
          barcode: item.barcode || "",
          hsn: item.hsn_code || "",
          sp: Number(item.unit_price || 0),
          mrp: Math.max(Number(item.mrp || 0), Number(item.unit_price || 0)),
          qty: item.quantity,
          rate: item.unit_price,
          total: item.line_total,
          gstPercent: item.gst_percent || 0,
          discountPercent: item.discount_percent || 0,
        })),
        subTotal: sale.gross_amount,
        discount: sale.discount_amount + sale.flat_discount_amount,
        saleReturnAdjust: sale.sale_return_adjust || 0,
        grandTotal: saleBillFigures(sale).payable,
        billNetAmount: saleBillFigures(sale).billAmount,
        roundOff: sale.round_off || 0,
        ...saleRowThermalTender(sale, advanceAdjusted),
        advanceAdjusted,
        paymentMethod: sale.payment_method,
        cashAmount: sale.cash_amount,
        cardAmount: sale.card_amount,
        upiAmount: sale.upi_amount,
        creditAmount: sale.credit_amount,
        financeAmount: Number(sale.finance_amount) || 0,
        // Exchange excess paid back to the customer; the original print showed this line.
        refundCash: saleRefundForReprint(sale, voucherRefund),
        previousBalance: accountFacets.previousBalance ?? 0,
        unusedAdvance: accountFacets.unusedAdvance ?? 0,
        salesman: sale.salesman || "",
        notes: sale.notes || "",
        pointsBalance: sale.customer_id ? Number(customerData?.points_balance ?? 0) : undefined,
        taxType: normalizeGstTaxType(sale.tax_type),
        financerDetails,
        printFirm,
      };
    },
    [currentOrganization?.id, secondFirmEnabled],
  );

  const capturePosSalePdfForWhatsApp = useCallback(
    async (sale: Sale, items: SaleItem[]) => {
      try {
        const invoiceData = await buildPrintDataFromSale(sale, items);
        const wappConnectTemplate = resolveWappConnectPdfInvoiceTemplate(
          posInvoiceTemplate,
          whatsAppAPISettings?.wappconnect_pdf_invoice_template,
        );
        flushSync(() =>
          setPrintData({
            ...invoiceData,
            wappConnectTemplate,
          }),
        );
        await new Promise<void>((resolve) => {
          waitForPrintReady(invoicePrintRef, resolve, { maxWait: 8000 });
        });
        if (!invoicePrintRef.current) return null;
        return (
          (await captureElementToPdfBase64(invoicePrintRef.current, {
            extraSettleMs: 700,
            pageFormat:
              effectivePosBillFormat === "thermal"
                ? "thermal"
                : effectivePosBillFormat === "a5" || effectivePosBillFormat === "a5-horizontal"
                  ? "a5"
                  : "a4",
            thermalPaper: posThermalPaper,
            wappConnectPdf: isWappConnectSendProvider(whatsAppAPISettings?.send_provider),
          })) ||
          null
        );
      } finally {
        setPrintData(null);
      }
    },
    [
      buildPrintDataFromSale,
      effectivePosBillFormat,
      posThermalPaper,
      whatsAppAPISettings?.send_provider,
      whatsAppAPISettings?.wappconnect_pdf_invoice_template,
      posInvoiceTemplate,
    ],
  );

  const sendPosSaleWhatsAppViaAPI = useCallback(
    async (sale: Sale) => {
      if (!whatsAppAPISettings?.is_active || !currentOrganization?.id) {
        throw new Error("Enable WhatsApp API integration before sending");
      }
      if (!sale.customer_phone) {
        throw new Error("Customer phone number is required");
      }

      const items = await fetchSaleItems(sale.id);
      const totalQty = items.reduce((sum, item) => sum + item.quantity, 0);

      const saleData = {
        sale_id: sale.id,
        org_slug: currentOrganization.slug,
        sale_number: sale.sale_number,
        customer_name: sale.customer_name,
        customer_phone: sale.customer_phone,
        sale_date: sale.sale_date,
        net_amount: sale.net_amount,
        gross_amount: sale.gross_amount,
        discount_amount: sale.discount_amount,
        paid_amount: getEffectivePaidAmountForDashboard(sale),
        sale_return_adjust: Number(sale.sale_return_adjust || 0),
        payment_status: sale.payment_status,
        items_count: totalQty,
        salesman: sale.salesman,
        organization_name: currentOrganization.name,
        organization_id: currentOrganization.id,
        bill_context: "pos",
        sale_source: "pos",
        pos_bill_format: effectivePosBillFormat,
        invoice_paper_format: saleSettings?.invoice_paper_format || "",
        sales_bill_format: saleSettings?.sales_bill_format || "",
        invoice_template: posInvoiceTemplate,
        // "" unless Customer page + "Add bill link to WhatsApp" are on.
        customer_page_link: await createCustomerPageLinkForWhatsApp(currentOrganization.id, sale.id),
      };

      await resendSaleInvoiceWhatsApp({
        phone: sale.customer_phone,
        saleId: sale.id,
        saleNumber: sale.sale_number,
        customerName: sale.customer_name,
        netAmount: Number(sale.net_amount || 0),
        saleData,
        waSettings: whatsAppAPISettings,
        organizationId: currentOrganization.id,
        organizationName: currentOrganization.name || "",
        sendMessageAsync,
        capturePdfBase64: () => capturePosSalePdfForWhatsApp(sale, items),
        manualResend: true,
      });
    },
    [
      whatsAppAPISettings,
      currentOrganization,
      effectivePosBillFormat,
      saleSettings,
      posInvoiceTemplate,
      sendMessageAsync,
      capturePosSalePdfForWhatsApp,
    ],
  );

  const handlePrintClick = async (sale: Sale, event: React.MouseEvent) => {
    event.stopPropagation();
    
    const items = await fetchSaleItems(sale.id);
    
    try {
      const invoiceData = await buildPrintDataFromSale(sale, items);
      flushSync(() => setPrintData(invoiceData));
      handlePrint();

      toast({
        title: "Printing Invoice",
        description: `Invoice ${sale.sale_number} sent to printer`,
      });
    } catch (error: any) {
      console.error('Error printing invoice:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to print invoice",
      });
    }
  };

  const handleWhatsAppShare = async (sale: Sale, event: React.MouseEvent) => {
    event.stopPropagation();
    
    if (!sale.customer_phone) {
      toast({
        title: "No Phone Number",
        description: "Customer phone number is required to send WhatsApp message",
        variant: "destructive",
      });
      return;
    }

    if (whatsAppAPISettings?.is_active) {
      try {
        await sendPosSaleWhatsAppViaAPI(sale);
        toast({
          title: "Message Sent",
          description: "WhatsApp invoice sent via WappConnect",
        });
      } catch (error: any) {
        toast({
          title: "Failed to Send",
          description: error.message || "Failed to send WhatsApp message",
          variant: "destructive",
        });
      }
      return;
    }

    const items = await fetchSaleItems(sale.id);
    
    const itemsList = items.map((item, index) => 
      `${index + 1}. ${item.product_name} (${item.size}) - Qty: ${item.quantity} - ₹${item.line_total.toFixed(2)}`
    ).join('\n');

    // Generate invoice URL - include org slug for branding
    const orgSlug = currentOrganization?.slug || localStorage.getItem("selectedOrgSlug") || '';
    const invoiceUrl = buildPublicInvoiceViewUrl({
      orgSlug,
      saleId: sale.id,
      billContext: 'pos',
      saleSettings,
      baseUrl: window.location.origin,
    });
    
    // Customer balance = bills still unpaid, advance beside it (shop rule, Nov 2026).
    let customerBalance = 0;
    let customerAdvance = 0;
    if (sale.customer_id && currentOrganization?.id) {
      try {
        const snap = await fetchCustomerFinancialSnapshot(
          supabase,
          currentOrganization.id,
          sale.customer_id,
        );
        ({ billsDue: customerBalance, advance: customerAdvance } = snapshotBillsDueAndAdvance(snap));
      } catch {
        customerBalance = 0;
      }
    }
    
    // Use template for message
    const templateMessage = formatMessage('sales_invoice', {
      sale_number: sale.sale_number,
      customer_name: sale.customer_name,
      customer_phone: sale.customer_phone,
      sale_date: sale.sale_date,
      net_amount: sale.net_amount,
      payment_status: sale.payment_status,
      cash_amount: sale.cash_amount,
      card_amount: sale.card_amount,
      upi_amount: sale.upi_amount,
      paid_amount: sale.paid_amount,
      sale_return_adjust: Number(sale.sale_return_adjust || 0),
      customer_id: sale.customer_id,
      organization_id: currentOrganization?.id,
    }, `${itemsList}\n\n📄 View Invoice Online:\n${invoiceUrl}`, customerBalance, { advanceAvailable: customerAdvance });

    const customerPageLink = await createCustomerPageLinkForWhatsApp(currentOrganization?.id ?? "", sale.id);
    sendWhatsApp(
      sale.customer_phone,
      appendCustomerPageLinkLine(templateMessage, customerPageLink, { pointsLine: customerPointsOn(saleSettings) }),
    );
  };

  // Resend WhatsApp using API (for WhatsApp API enabled customers)
  const handleResendWhatsAppAPI = async (sale: Sale, event: React.MouseEvent) => {
    event.stopPropagation();
    
    if (!sale.customer_phone) {
      toast({
        title: "No Phone Number",
        description: "Customer phone number is required to send WhatsApp message",
        variant: "destructive",
      });
      return;
    }

    try {
      await sendPosSaleWhatsAppViaAPI(sale);
      toast({
        title: "Message Sent",
        description: "WhatsApp message sent successfully via API",
      });
    } catch (error: any) {
      toast({
        title: "Failed to Send",
        description: error.message || "Failed to send WhatsApp message",
        variant: "destructive",
      });
    }
  };

  const handleCopyLink = async (sale: Sale, event: React.MouseEvent) => {
    event.stopPropagation();
    const orgSlug = currentOrganization?.slug || localStorage.getItem("selectedOrgSlug") || '';
    const invoiceUrl = buildPublicInvoiceViewUrl({
      orgSlug,
      saleId: sale.id,
      billContext: 'pos',
      saleSettings,
      baseUrl: window.location.origin,
    });
    // Customer bill page link (customer can open the bill and turn on notifications) when the
    // shop has Customer page on; otherwise the plain invoice link exactly as before.
    if (sale.customer_phone && currentOrganization?.id) {
      const result = await createCustomerPageLinkForSale(currentOrganization.id, sale.id);
      if (result.ok === false) {
        // Customer page off is just "feature not on"; anything else means the shop turned it
        // on but no customer link could be made, so say why.
        if (result.reason !== "page_off") {
          toast({
            title: "Copied the invoice link instead",
            description: customerPageLinkFailureMessage(result),
          });
        }
      } else {
        const copied = await copyToClipboard(result.url);
        toast({ title: copied ? "Customer bill link copied" : "Customer bill link", description: result.url });
        return;
      }
    }
    copyInvoiceLink(invoiceUrl);
  };

  const handlePreviewClick = async (sale: Sale, event: React.MouseEvent) => {
    event.stopPropagation();
    // Open immediately so the click is acknowledged; hydrate items/extras in background.
    setPreviewSale(sale);
    setPreviewFinancerDetails(null);
    setPreviewCustomerData(null);
    setPreviewVoucherRefund(0);
    setPreviewAccount({ previousBalance: 0, unusedAdvance: 0 });
    setPreviewPrintFirm(null);
    setPreviewHydrating(true);
    setShowPreviewDialog(true);
    try {
      await fetchSaleItems(sale.id);
      let financerQuery = supabase.from('sale_financer_details').select('*').eq('sale_id', sale.id);
      if (currentOrganization?.id) {
        financerQuery = financerQuery.eq('organization_id', currentOrganization.id);
      }
      const [{ data: finData }, { data: custData }, accountFacets, printFirm] = await Promise.all([
        financerQuery.maybeSingle(),
        sale.customer_id
          ? supabase.from('customers').select('gst_number, transport_details, address, points_balance').eq('id', sale.customer_id).maybeSingle()
          : Promise.resolve({ data: null }),
        sale.customer_id && currentOrganization?.id
          ? fetchInvoicePrintAccountFacets(
              supabase,
              currentOrganization.id,
              sale.customer_id,
              saleInvoicePrintAccountOpts(sale),
            ).catch(() => ({ previousBalance: 0, unusedAdvance: 0 }))
          : Promise.resolve({ previousBalance: 0, unusedAdvance: 0 }),
        secondFirmEnabled ? fetchSalePrintFirm(sale.id) : Promise.resolve(null as PrintFirm),
      ]);
      setPreviewFinancerDetails(mapSaleFinancerDetailsForInvoice(finData as Record<string, unknown>));
      setPreviewCustomerData(custData);
      setPreviewPrintFirm(printFirm);
      setPreviewAccount({
        previousBalance: accountFacets.previousBalance ?? 0,
        unusedAdvance: accountFacets.unusedAdvance ?? 0,
      });
      if (saleRefundForPrint(sale) <= 0 && sale.customer_id && currentOrganization?.id) {
        const refunds = await findLeftoverExchangeRefunds(
          supabase,
          currentOrganization.id,
          sale.sale_number,
          sale.id,
        );
        setPreviewVoucherRefund(refunds.reduce((sum, r) => sum + r.total_amount, 0));
      }
    } finally {
      setPreviewHydrating(false);
    }
  };

  const openPaymentDialog = (sale: Sale) => {
    setSelectedSaleForPayment(sale);
    const pending = Math.round(
      sale.net_amount - getEffectivePaidAmountForDashboard(sale) - (Number(sale.sale_return_adjust) || 0),
    );
    setPaidAmount(pending !== 0 ? pending.toString() : "");
    setPaymentDate(new Date());
    setPaymentMode("cash");
    setPaymentNarration("");
    setPaymentChequeNumber("");
    setPaymentChequeDate("");
    setMixAmounts(EMPTY_MIX_RECEIPT_AMOUNTS);
    setMixTouched(new Set());
    setAdvanceBalance(0);
    setShowPaymentDialog(true);

    // Fetch advance balance if customer exists
    if (sale.customer_id && currentOrganization?.id) {
      supabase
        .from('customer_advances')
        .select('amount, used_amount')
        .eq('customer_id', sale.customer_id)
        .eq('organization_id', currentOrganization.id)
        .in('status', ['active', 'partially_used'])
        .then(({ data }) => {
          const unused = (data || []).reduce((sum, a) => sum + Math.max(0, (a.amount || 0) - (a.used_amount || 0)), 0);
          setAdvanceBalance(unused);
        });
    }
  };

  const handleRecordPayment = async () => {
    if (!selectedSaleForPayment || !paidAmount) return;
    if (recordingPaymentRef.current || isRecordingPayment) return;
    recordingPaymentRef.current = true;

    const amount = parseFloat(paidAmount);
    if (isNaN(amount) || amount <= 0) {
      recordingPaymentRef.current = false;
      toast({
        title: "Invalid Amount",
        description: "Please enter a valid payment amount",
        variant: "destructive",
      });
      return;
    }

    const isMix = paymentMode === MIX_RECEIPT_METHOD;
    let mixLegs: MixReceiptLeg[] = [];
    if (isMix) {
      const mixCheck = validateMixReceipt(mixAmounts, amount);
      if (!mixCheck.ok) {
        recordingPaymentRef.current = false;
        toast({
          title: "Check mix payment",
          description: "message" in mixCheck ? mixCheck.message : "Invalid mix split",
          variant: "destructive",
        });
        return;
      }
      mixLegs = mixCheck.legs;
    }
    // Sale row / receipt label: "multiple" shows as Mix like a POS mix bill.
    const saleMethodForMode = isMix ? "multiple" : paymentMode;
    const receiptMethodLabel = isMix ? formatMixReceiptLabel(mixLegs) : paymentMode;

    const currentPaid = getEffectivePaidAmountForDashboard(selectedSaleForPayment);
    const currentCNAdjust = selectedSaleForPayment.sale_return_adjust || 0;
    const prevOutstanding = Math.max(
      0,
      Number(selectedSaleForPayment.net_amount || 0) - currentPaid - currentCNAdjust,
    );

    try {
      await assertCustomerPaymentWithinOutstandingCap(supabase, {
        organizationId: currentOrganization!.id,
        saleIds: [selectedSaleForPayment.id],
        proposedSettlement: amount,
      });
    } catch (overpayErr) {
      recordingPaymentRef.current = false;
      toast({
        title: "Amount too high",
        description: overpayErr instanceof Error ? overpayErr.message : "Payment exceeds outstanding",
        variant: "destructive",
      });
      return;
    }

    setIsRecordingPayment(true);

    const voucherDateYmd = format(paymentDate, "yyyy-MM-dd");
    const postLedger = isAccountingEngineEnabled(settings);
    const orgId = currentOrganization!.id;
    const saleId = selectedSaleForPayment.id;

    let insertedVoucherId: string | null = null;
    // Mix writes one voucher per mode; all of them are rolled back together on error.
    const insertedReceiptIds: string[] = [];
    const journalPromises: Promise<unknown>[] = [];
    const isAdvanceApply = paymentMode === "advance";
    // One id per submit: a retry of THIS submit is rejected by the DB, a new
    // deliberate payment gets a new id and is never blocked.
    const receiptSubmissionId = newReceiptSubmissionId();

    try {
      let voucherData = "";
      let recomputedPaid = currentPaid;
      let recomputedStatus = String(selectedSaleForPayment.payment_status || "pending");

      if (isAdvanceApply) {
        if (!selectedSaleForPayment.customer_id) {
          throw new Error("This sale has no customer — cannot apply advance");
        }
        const pending = prevOutstanding;
        const requested = Math.min(amount, advanceBalance, pending);
        if (requested <= 0.01) {
          throw new Error("No unused advance or pending amount to apply");
        }
        const { consumed, vouchers } = await applyExistingAdvanceToSale({
          client: supabase,
          customerId: selectedSaleForPayment.customer_id,
          organizationId: orgId,
          saleId,
          saleNumber: selectedSaleForPayment.sale_number,
          requestedAmount: requested,
          voucherDate: voucherDateYmd,
          createdBy: user?.id ?? null,
        });
        insertedVoucherId = vouchers[vouchers.length - 1] || null;
        if (insertedVoucherId) {
          const { data: vrow } = await supabase
            .from("voucher_entries")
            .select("voucher_number")
            .eq("id", insertedVoucherId)
            .maybeSingle();
          voucherData = String(vrow?.voucher_number || "");
        }
        // applyExistingAdvanceToSale already persisted paid_amount / payment_status.
        recomputedPaid = currentPaid + consumed;
        const payable = Math.max(
          0,
          Number(selectedSaleForPayment.net_amount || 0) - Number(selectedSaleForPayment.sale_return_adjust || 0),
        );
        recomputedStatus =
          recomputedPaid >= payable - 0.5
            ? "completed"
            : recomputedPaid > 0
              ? "partial"
              : "pending";
        const { error: metaErr } = await supabase
          .from("sales")
          .update({ payment_date: voucherDateYmd })
          .eq("id", saleId)
          .eq("organization_id", orgId);
        if (metaErr) throw metaErr;
        if (consumed + 0.01 < requested) {
          toast({
            title: "Advance shortfall",
            description: `Applied ₹${Math.round(consumed).toLocaleString("en-IN")} of ₹${Math.round(requested).toLocaleString("en-IN")}. Remaining due stays on the bill.`,
          });
        }
      } else {
        const receiptDescription = `Payment received for POS sale ${selectedSaleForPayment.sale_number}${paymentNarration ? " - " + paymentNarration : ""}${paymentMode === "cheque" ? chequeDescriptionSuffix(paymentChequeNumber, paymentChequeDate) : ""}`;
        const legs: { method: string; amount: number }[] = isMix
          ? mixLegs
          : [{ method: paymentMode, amount }];
        let firstVoucherNumber = "";
        for (let li = 0; li < legs.length; li++) {
          const leg = legs[li];
          const created = await createReceiptVoucher(supabase, {
            organizationId: orgId,
            referenceId: saleId,
            amount: leg.amount,
            paymentMethod: leg.method,
            description: receiptDescription,
            voucherDate: voucherDateYmd,
            createdBy: user?.id ?? null,
            // Mix: later legs share the first receipt number (RCP/…/12-B) and skip the
            // at-sale tender backfill, which the first leg already ran.
            voucherNumber: li > 0 && firstVoucherNumber ? `${firstVoucherNumber}-${mixVoucherSuffix(li)}` : undefined,
            skipAtSaleTenderBackfill: li > 0 ? true : undefined,
            clientRequestId: receiptRequestId(
              receiptSubmissionId,
              isMix ? `${saleId}:${leg.method}` : saleId,
            ),
          });
          insertedReceiptIds.push(created.id);
          insertedVoucherId = created.id;
          if (li === 0) firstVoucherNumber = created.voucher_number;
          if (postLedger) {
            const journal = recordCustomerReceiptJournalEntry(
              created.id,
              orgId,
              leg.amount,
              0,
              leg.method,
              voucherDateYmd,
              receiptDescription,
              supabase,
            );
            // Awaited below; the no-op catch only stops an early "unhandled" warning.
            journal.catch(() => {});
            journalPromises.push(journal);
          }
        }
        voucherData = firstVoucherNumber;

        const [recomputed] = await Promise.all([
          applyRecomputedSalePaymentState(saleId, orgId, supabase),
          Promise.all(journalPromises),
        ]);
        if (!recomputed.skipped) {
          recomputedPaid = recomputed.paidAmount;
          recomputedStatus = recomputed.paymentStatus;
        } else {
          recomputedPaid = currentPaid + amount;
        }

        const { error: metaErr } = await supabase
          .from("sales")
          .update({
            payment_date: voucherDateYmd,
            payment_method: saleMethodForMode,
          })
          .eq("id", saleId)
          .eq("organization_id", orgId);
        if (metaErr) throw metaErr;
      }

      const latestSra = Number(selectedSaleForPayment.sale_return_adjust || 0);
      const latestNet = Number(selectedSaleForPayment.net_amount || 0);
      const currentBalance = Math.max(0, Math.round(latestNet - recomputedPaid - latestSra));

      patchPosDashboardSalePayment(queryClient, orgId, saleId, {
        paid_amount: recomputedPaid,
        payment_status: recomputedStatus,
        payment_method: isAdvanceApply ? undefined : saleMethodForMode,
        prevPaymentStatus: selectedSaleForPayment.payment_status,
        netAmount: latestNet,
        outstandingCleared: Math.max(0, prevOutstanding - currentBalance),
      });
      patchInvoiceDashboardPaymentFields(queryClient, orgId, saleId, {
        paid_amount: recomputedPaid,
        payment_status: recomputedStatus,
        outstanding: currentBalance,
        sale_return_adjust: latestSra,
      });

      toast({
        title: "Payment Recorded",
        description: `Payment of ₹${Math.round(amount).toLocaleString('en-IN')} recorded successfully`,
      });

      const newReceiptData = {
        voucherNumber: voucherData,
        voucherDate: format(paymentDate, 'yyyy-MM-dd'),
        customerName: selectedSaleForPayment.customer_name,
        customerPhone: selectedSaleForPayment.customer_phone || '',
        customerAddress: selectedSaleForPayment.customer_address || '',
        invoiceNumber: selectedSaleForPayment.sale_number,
        invoiceDate: selectedSaleForPayment.sale_date,
        invoiceAmount: selectedSaleForPayment.net_amount,
        paidAmount: amount,
        previousBalance: Math.round(prevOutstanding),
        currentBalance,
        paymentMethod: receiptMethodLabel,
        narration: paymentNarration,
        chequeNumber: paymentMode === "cheque" ? paymentChequeNumber.trim() : "",
        chequeDate: paymentMode === "cheque" ? paymentChequeDate : "",
      };

      setReceiptData(newReceiptData);
      setShowPaymentDialog(false);
      setShowReceiptDialog(true);
      // Settings → WhatsApp "Auto-send Payment Receipt": the customer gets the receipt without a click.
      void autoSendPaymentReceiptWhatsApp(supabase, {
        organizationId: orgId,
        phone: newReceiptData.customerPhone,
        message: buildReceiptWhatsAppMessage(newReceiptData),
        saleId,
      }).then((sent) => {
        if (sent === "sent") {
          toast({ title: "Receipt sent on WhatsApp", description: `To ${newReceiptData.customerPhone}` });
        }
      });
      // Patch already shows Paid in this tab; broadcast to other tabs / PCs.
      invalidateMoneyViewsAfterMutation(
        queryClient,
        orgId,
        selectedSaleForPayment.customer_id,
      );
      invalidatePosDashboardQueries(queryClient, orgId, { refetchType: "active" });
      queryClient.invalidateQueries({ queryKey: ["journal-vouchers"] });
    } catch (error: any) {
      // Let any in-flight journal posts land so the rollback below removes them too.
      await Promise.allSettled(journalPromises);
      const rollbackIds = isAdvanceApply
        ? (insertedVoucherId ? [insertedVoucherId] : [])
        : insertedReceiptIds;
      if (rollbackIds.length > 0 && currentOrganization?.id) {
        for (const rollbackId of rollbackIds) {
          await deleteJournalEntryByReference(
            currentOrganization.id,
            isAdvanceApply ? "CustomerAdvanceApplication" : "CustomerReceipt",
            rollbackId,
            supabase
          );
          await rollbackStep("pos-payment:delete-voucher", () => supabase.from("voucher_entries").delete().eq("id", rollbackId), {
            organizationId: currentOrganization.id,
            recordId: rollbackId,
          });
        }
        try {
          await syncSalePaymentFromVouchers(
            selectedSaleForPayment.id,
            currentOrganization.id,
            voucherDateYmd,
            supabase,
          );
        } catch {
          // Best-effort restore sale row from remaining vouchers.
        }
      }
      const guardMessage = describeReceiptGuardError(error);
      toast({
        title: guardMessage ? "Payment not recorded" : "Error",
        description: guardMessage || error.message || "Failed to record payment",
        variant: "destructive",
      });
    } finally {
      recordingPaymentRef.current = false;
      setIsRecordingPayment(false);
    }
  };

  const handlePrintReceipt = useReactToPrint({
    contentRef: receiptRef,
    documentTitle: `Receipt_${receiptData?.voucherNumber || 'receipt'}`,
    pageStyle: getPaymentReceiptPrintPageStyle(settings ?? undefined),
    onAfterPrint: () => {
      toast({
        title: "Receipt Printed",
        description: "Payment receipt printed successfully",
      });
    },
  });

  const buildReceiptWhatsAppMessage = (data: NonNullable<typeof receiptData>) => {
    const fmt = (n: number) => Math.round(n).toLocaleString("en-IN");
    const disc = whatsappPaymentReceiptDiscountLines(data.discountAmount, data.discountReason, fmt);
    return `*PAYMENT RECEIPT*\n\nReceipt No: ${data.voucherNumber}\nDate: ${data.voucherDate ? format(new Date(data.voucherDate), 'dd/MM/yyyy') : '-'}\n\nCustomer: ${data.customerName?.toUpperCase()}\nInvoice: ${data.invoiceNumber}\n\nInvoice Amount: ₹${fmt(data.invoiceAmount)}\nPaid Amount: ₹${fmt(data.paidAmount)}${disc}\nBalance: ₹${fmt(data.currentBalance)}\n\nPayment Mode: ${data.paymentMethod.toUpperCase()}${whatsappPaymentReceiptPaymentDetailLines(data)}\n${data.narration ? `\nNotes: ${data.narration}` : ''}\n\nThank you for your payment!`;
  };

  const handleSendReceiptWhatsApp = () => {
    if (!receiptData || !receiptData.customerPhone) {
      toast({
        title: "No Phone Number",
        description: "Customer phone number is required",
        variant: "destructive",
      });
      return;
    }

    sendWhatsApp(receiptData.customerPhone, buildReceiptWhatsAppMessage(receiptData));
  };

  const emptySummaryStats: PosDashboardSummaryStats = {
    totalBills: 0,
    totalQty: 0,
    totalAmount: 0,
    totalDiscount: 0,
    netSale: 0,
    completedCount: 0,
    completedAmount: 0,
    pendingCount: 0,
    pendingAmount: 0,
    holdCount: 0,
    holdAmount: 0,
    refundCount: 0,
    refundAmount: 0,
    creditNoteCount: 0,
    creditNoteAmount: 0,
    totalCash: 0,
    totalCard: 0,
    totalUpi: 0,
    totalBalance: 0,
    totalSaleReturnAdjust: 0,
    totalRoundOff: 0,
    cashBillCount: 0,
    cardBillCount: 0,
    upiBillCount: 0,
  };

  const statsLookValid =
    posSummaryStats &&
    !summaryQueryLoading &&
    !summaryQueryError &&
    posDashboardSummaryLooksValid(posSummaryStats, totalCount);

  // A correction computed from older stats must never outrank fresher
  // main-query stats. When the base moves on (delete/refetch/optimistic
  // patch), fall through to the fresh main stats; the versioned query key
  // above refetches the correction for the new base in the background.
  const gatedModeCorrection =
    modeCorrectedSummary && modeCorrectedSummary.baseSignature === summaryCorrectionSignature
      ? modeCorrectedSummary.corrected
      : null;
  if (
    import.meta.env.DEV &&
    modeCorrectedSummary &&
    modeCorrectedSummary.baseSignature !== summaryCorrectionSignature
  ) {
    console.warn(
      "[POSDashboard] dropped stale mode-corrected summary (base mismatch) — showing fresh main stats",
    );
  }

  const resolvedSummaryStats =
    gatedModeCorrection ?? (statsLookValid ? posSummaryStats : null);

  const summaryStats = resolvedSummaryStats
    ? resolvedSummaryStats
    : {
        ...emptySummaryStats,
        totalBills: summaryQueryLoading ? 0 : totalCount,
      };

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(totalCount / itemsPerPage)),
    [totalCount, itemsPerPage],
  );

  const handleExportExcel = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentOrganization?.id) return;
    try {
      toast({ title: "Exporting...", description: "Fetching all matching records" });
      // "All shops": every shop in the picker, newest first, with a Shop column.
      let exportSales: Sale[];
      if (shopScope.isCrossShop) {
        const filtersFor = await posFiltersForShops();
        const perShop = await Promise.all(
          shopScope.shopIds.map(async (orgId) => {
            const { sales } = await fetchPosDashboardExportRows(supabase, filtersFor(orgId));
            return (sales as Sale[]).map((s) => ({ ...s, organization_id: orgId }));
          }),
        );
        exportSales = perShop
          .flat()
          .sort((a, b) => new Date(b.sale_date || 0).getTime() - new Date(a.sale_date || 0).getTime());
      } else {
        ({ sales: exportSales } = await fetchPosDashboardExportRows(supabase, posDashboardFilters));
      }
      const exportData = exportSales.map((sale: Sale) => ({
        ...(shopScope.isCrossShop ? { Shop: shopScope.shopName(sale.organization_id) } : {}),
        'Bill No': sale.sale_number || '',
        'Date': sale.sale_date ? format(new Date(sale.sale_date), 'dd/MM/yyyy') : '',
        'Customer': sale.customer_name || '',
        'Phone': sale.customer_phone || '',
        'Qty': getSaleRowQty(sale, saleItems[sale.id]) ?? 0,
        'Gross Amount': sale.gross_amount || 0,
        'Discount': (sale.discount_amount || 0) + (sale.flat_discount_amount || 0),
        'Net Amount': sale.net_amount || 0,
        'Paid Amount': getEffectivePaidAmountForDashboard(sale),
        'Balance': getPosDashboardDisplayOutstanding(sale),
        'Cash': sale.cash_amount || 0,
        'Card': sale.card_amount || 0,
        'UPI': sale.upi_amount || 0,
        'Payment Status': sale.payment_status || '',
        'Payment Method': sale.payment_method || '',
        'Salesman': sale.salesman || '',
      }));
      const XLSX = await loadXlsx();
      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'POS Sales');
      XLSX.writeFile(wb, `POS_Sales_All_${format(new Date(), 'dd-MM-yyyy')}.xlsx`);
      toast({ title: "Exported", description: `${exportData.length} records exported to Excel` });
    } catch (err: any) {
      toast({
        title: "Export failed",
        description: err?.message || "Could not export POS sales",
        variant: "destructive",
      });
    }
  }, [currentOrganization?.id, posDashboardFilters, toast, shopScope, posFiltersForShops]);

  // Memoized event handlers (defined after filteredSales/paginatedSales)
  // Bills of other shops ("All shops") are never selected: bulk actions change this shop only.
  const selectableSales = useMemo(
    () => paginatedSales.filter((s) => !isOtherShopSale(s)),
    [paginatedSales, isOtherShopSale],
  );

  const toggleSelectAll = useCallback(() => {
    if (selectableSales.length > 0 && selectedSales.size === selectableSales.length) {
      setSelectedSales(new Set());
    } else {
      setSelectedSales(new Set(selectableSales.map((s) => s.id)));
    }
  }, [selectedSales.size, selectableSales]);

  const toggleSelectSale = useCallback((saleId: string) => {
    setSelectedSales(prev => {
      const newSelected = new Set(prev);
      if (newSelected.has(saleId)) {
        newSelected.delete(saleId);
      } else {
        newSelected.add(saleId);
      }
      return newSelected;
    });
  }, []);

  const handleEditSale = useCallback((saleId: string, event: React.MouseEvent) => {
    event.stopPropagation();
    const target: any = sales.find((s: any) => s.id === saleId);
    if (target) {
      const check = canModifyEntry(target.created_by, creatorLabel(target.created_by));
      if (!check.allowed) {
        toast({
          title: "Not allowed",
          description: check.reason || "Only the creator or an admin can modify this entry.",
          variant: "destructive",
        });
        return;
      }
    }
    navigate(`/pos-sales?saleId=${saleId}`);
  }, [navigate, sales, canModifyEntry, creatorLabel, toast]);

  // ── E-Invoice handlers ──
  const handleGenerateEInvoice = async (sale: Sale) => {
    if (sale.sale_type === 'delivery_challan') {
      toast({
        title: "Not Eligible",
        description: "E-Invoice can be generated only for POS/Invoice sales, not delivery challans.",
        variant: "destructive",
      });
      return;
    }
    if (sale.status === "cancelled" || sale.einvoice_status === "cancelled") {
      toast({
        title: "Not Eligible",
        description: "Cancelled invoices are not eligible for E-Invoice generation.",
        variant: "destructive",
      });
      return;
    }
    let customerGstin = sale.customers?.gst_number;
    if ((!customerGstin || customerGstin === "") && sale.customer_id) {
      // Fallback: if customers join wasn't present for this row, fetch GSTIN on demand.
      const { data: cust } = await supabase
        .from("customers")
        .select("gst_number")
        .eq("id", sale.customer_id)
        .maybeSingle();
      customerGstin = cust?.gst_number;
    }
    if (!customerGstin) {
      toast({ title: "GSTIN Required", description: "Customer GSTIN is required for e-Invoice generation (B2B requirement).", variant: "destructive" });
      return;
    }
    if (sale.irn) {
      toast({ title: "Already Generated", description: `E-Invoice already exists. IRN: ${sale.irn.substring(0, 20)}...` });
      return;
    }
    const sellerGstin =
      (saleSettings?.einvoice_settings as any)?.seller_gstin ||
      (settings as any)?.gst_number;
    if (!sellerGstin) {
      toast({ title: "Seller GSTIN Missing", description: "Configure Business GSTIN in Settings → Business Details.", variant: "destructive" });
      return;
    }

    setIsGeneratingEInvoice(sale.id);
    try {
      const testMode = saleSettings?.einvoice_settings?.test_mode ?? true;
      const response = await supabase.functions.invoke('generate-einvoice', {
        body: { saleId: sale.id, organizationId: currentOrganization?.id, testMode },
      });
      if (response.error) throw new Error(response.error.message);
      const result = response.data;
      if (!result) throw new Error("No response received from e-Invoice service");
      if (result.success) {
        toast({ title: "✅ E-Invoice Generated Successfully!", description: `IRN: ${result.irn?.substring(0, 30)}...${result.ackNo ? ` | Ack No: ${result.ackNo}` : ''}` });
        refreshPosDashboard();
      } else {
        const errorMsg = safeErrorString(result.error || result.message) || "E-Invoice generation failed";
        toast({ title: "E-Invoice Failed", description: errorMsg, variant: "destructive" });
      }
    } catch (error: any) {
      toast({ title: "Error", description: safeErrorString(error?.message || error) || "Failed to generate e-Invoice", variant: "destructive" });
    } finally {
      setIsGeneratingEInvoice(null);
    }
  };

  const safeErrorString = (val: any): string => {
    if (!val) return '';
    if (typeof val === 'string') return val;
    if (typeof val === 'object') {
      return val.ErrorMessage || val.message || val.error || JSON.stringify(val);
    }
    return String(val);
  };

  const handleCancelIRN = async (sale: Sale) => {
    if (!sale.irn) return;
    if (sale.einvoice_status === 'cancelled') {
      toast({ title: "Already Cancelled", description: "This IRN has already been cancelled." });
      return;
    }
    if (sale.status === 'cancelled') {
      toast({ title: "Invoice Not Active", description: "This invoice has been cancelled. IRN cannot be cancelled for inactive invoices.", variant: "destructive" });
      return;
    }
    const ackDate = sale.ack_date ? new Date(sale.ack_date) : new Date(sale.created_at);
    const hoursSince = (Date.now() - ackDate.getTime()) / (1000 * 60 * 60);
    if (hoursSince > 24) {
      toast({ title: "Cannot Cancel", description: "IRN can only be cancelled within 24 hours of generation.", variant: "destructive" });
      return;
    }
    const cancelReasonCode = window.prompt(
      `Cancel IRN for ${sale.sale_number}\n\nEnter reason:\n1 = Duplicate\n2 = Data Entry Mistake\n3 = Order Cancelled\n4 = Others\n\nType 1, 2, 3 or 4:`
    );
    if (!cancelReasonCode) return;

    const reasonMap: Record<string, string> = {
      '1': 'duplicate', '2': 'data_error', '3': 'cancelled', '4': 'others'
    };
    const reason = reasonMap[cancelReasonCode.trim()] || 'others';
    const remarks = window.prompt('Enter remarks (optional):') || reason;

    setIsCancellingIRN(sale.id);
    try {
      const testMode = saleSettings?.einvoice_settings?.test_mode ?? true;
      const response = await supabase.functions.invoke('cancel-einvoice', {
        body: { saleId: sale.id, organizationId: currentOrganization?.id, reason, remarks: remarks.substring(0, 100), testMode },
      });
      if (response.error) throw new Error(response.error.message);
      const result = response.data;
      if (!result) throw new Error("No response from cancel service");
      if (result.success) {
        toast({ title: "IRN Cancelled", description: "The e-Invoice IRN has been cancelled successfully." });
        refreshPosDashboard();
      } else {
        const errorMsg = safeErrorString(result.error) || "Cancellation failed";
        // If PeriOne says "not active" or already cancelled, sync local status
        if (errorMsg.toLowerCase().includes('not active') || errorMsg.toLowerCase().includes('already cancelled')) {
          await bestEffortWrite(
            "einvoice:mark-cancelled",
            () => supabase.from('sales').update({ einvoice_status: 'cancelled' }).eq('id', sale.id),
            { organizationId: currentOrganization?.id, recordId: sale.id },
          );
          toast({ title: "IRN Already Cancelled", description: "This IRN was already cancelled. Status has been updated.", variant: "destructive" });
          refreshPosDashboard();
        } else {
          toast({ title: "Cancellation Failed", description: errorMsg, variant: "destructive" });
        }
      }
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Failed to cancel IRN", variant: "destructive" });
    } finally {
      setIsCancellingIRN(null);
    }
  };

  // E-Invoice PDF Download handler
  const handleDownloadEInvoicePDF = async (sale: Sale) => {
    if (!sale.irn) {
      toast({ title: "E-Invoice Not Generated", description: "Please generate e-Invoice first.", variant: "destructive" });
      return;
    }
    setIsDownloadingEInvoice(sale.id);
    // Fetch sale_items so EInvoicePrint can render product details
    const items = await fetchSaleItems(sale.id);
    setEInvoiceToPrint({ ...sale, sale_items: items });
    setTimeout(async () => {
      try {
        if (!eInvoicePrintRef.current) throw new Error("Print component not ready");
        const html2canvas = await loadHtml2Canvas();
        const jsPDF = await loadJsPdf();
        const canvas = await html2canvas(eInvoicePrintRef.current, { scale: 2, useCORS: true, logging: false, backgroundColor: "#ffffff" });
        const imgData = canvas.toDataURL("image/png");
        const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = pdf.internal.pageSize.getHeight();
        const scaledHeight = (canvas.height * pdfWidth) / canvas.width;
        if (scaledHeight <= pdfHeight * 1.05) {
          pdf.addImage(imgData, "PNG", 0, 0, pdfWidth, Math.min(scaledHeight, pdfHeight), undefined, "FAST");
        } else {
          const pixelsPerPage = (pdfHeight / scaledHeight) * canvas.height;
          const totalPages = Math.ceil(scaledHeight / pdfHeight);
          for (let page = 0; page < totalPages; page++) {
            if (page > 0) pdf.addPage();
            const sourceY = page * pixelsPerPage;
            const sourceH = Math.min(pixelsPerPage, canvas.height - sourceY);
            const sliceH = (sourceH * pdfWidth) / canvas.width;
            const pageCanvas = document.createElement('canvas');
            pageCanvas.width = canvas.width;
            pageCanvas.height = Math.ceil(sourceH);
            const ctx = pageCanvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(canvas, 0, sourceY, canvas.width, sourceH, 0, 0, canvas.width, Math.ceil(sourceH));
              pdf.addImage(pageCanvas.toDataURL('image/png'), "PNG", 0, 0, pdfWidth, sliceH, undefined, "FAST");
            }
          }
        }
        pdf.save(`e-Invoice_${sale.sale_number}.pdf`);
        toast({ title: "Download Complete", description: `e-Invoice PDF saved as e-Invoice_${sale.sale_number}.pdf` });
      } catch (error: any) {
        toast({ title: "Download Failed", description: error.message, variant: "destructive" });
      } finally {
        setIsDownloadingEInvoice(null);
        setEInvoiceToPrint(null);
      }
    }, 500);
  };

  const handleNextPage = () => {
    if (currentPage < totalPages) {
      setCurrentPage(currentPage + 1);
    }
  };

  const handlePreviousPage = () => {
    if (currentPage > 1) {
      setCurrentPage(currentPage - 1);
    }
  };

  useEffect(() => {
    if (isDashboardFilterRestoring()) return;
    setCurrentPage(1);
  }, [
    debouncedSearch,
    startDate,
    endDate,
    itemsPerPage,
    paymentMethodFilter,
    paymentStatusFilter,
    refundFilter,
    creditNoteFilter,
    saleTypeFilter,
    userFilter,
    salesmanFilter,
    cancelFilter,
  ]);

  const handlePageSizeChange = (value: string) => {
    setItemsPerPage(Number(value));
    setCurrentPage(1);
  };

  const isMobile = useIsMobile();
  const inTabCache = useTabCacheLayout();
  const sharedShell = useSharedAppShell();
  const fmtAmt = (n: number) =>
    n >= 100000 ? `₹${(n / 100000).toFixed(1)}L` : `₹${Math.round(n).toLocaleString("en-IN")}`;

  const mobilePaymentMethodChips = [
    { v: "all", l: "All" },
    { v: "cash", l: "Cash" },
    { v: "upi", l: "UPI" },
    { v: "card", l: "Card" },
    { v: "multiple", l: "Mix" },
    { v: "pay_later", l: "Later" },
    ...(codEnabled ? [{ v: "cod", l: "COD" }] : []),
  ];

  const selectedPaymentMethods = parsePosPaymentMethodFilter(paymentMethodFilter);
  const togglePaymentMethod = (method: string) => {
    if (method === "all") {
      setPaymentMethodFilter("all");
      return;
    }
    setPaymentMethodFilter((prev) => {
      const current = parsePosPaymentMethodFilter(prev);
      return serializePosPaymentMethodFilter(
        current.includes(method) ? current.filter((m) => m !== method) : [...current, method],
      );
    });
  };
  const paymentMethodOptions = [
    { v: "cash", l: "Cash" },
    { v: "upi", l: "UPI" },
    { v: "card", l: "Card" },
    { v: "multiple", l: "Mix Payment" },
    { v: "pay_later", l: "Pay Later" },
    ...(codEnabled ? [{ v: "cod", l: "Cash on Delivery" }] : []),
  ];
  const paymentMethodFilterLabel =
    selectedPaymentMethods.length === 0
      ? "All Methods"
      : selectedPaymentMethods
          .map((m) => paymentMethodOptions.find((o) => o.v === m)?.l ?? m)
          .join(" + ");

  const mobileStatusChips = [
    { v: "all", l: "All" },
    { v: "completed", l: "Paid" },
    { v: "partial", l: "Partial" },
    { v: "pending", l: "Pending" },
    { v: "hold", l: "Hold" },
  ];

  return (
    <>
      {isMobile ? (
        <div className="flex flex-col min-h-full bg-muted/30 -mx-3 sm:-mx-4">
          <MobilePageHeader
            title="POS Dashboard"
            backTo="/mobile-sales"
            subtitle={`${summaryStats.totalBills} bills`}
            rightContent={
              <button
                type="button"
                onClick={() => navigate("/pos-sales")}
                className="w-9 h-9 bg-primary rounded-xl flex items-center justify-center shadow-sm active:scale-90 touch-manipulation"
              >
                <Plus className="h-5 w-5 text-primary-foreground" />
              </button>
            }
          />

          <MobileModuleNavStrip />

          <div className="px-4 pt-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={POS_DASHBOARD_SEARCH_PLACEHOLDER}
                title={POS_DASHBOARD_SEARCH_HINT}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 h-10 bg-card border-border/60 rounded-xl text-sm"
              />
            </div>
            {salesPayload?.searchMeta?.lineItemCapped && (
              <p className="text-xs text-amber-600 mt-1.5 px-0.5">
                Showing first {salesPayload.searchMeta.lineItemCount} matches — narrow your search
              </p>
            )}
          </div>


          <MobilePeriodChips
            value={periodFilter}
            onChange={handlePeriodChange}
            periods={[
              { value: "daily", label: "Today" },
              { value: "monthly", label: "Month" },
              { value: "quarterly", label: "Quarter" },
              { value: "all", label: "All" },
            ]}
          />

          {periodFilter === "daily" && (
            <div className="px-4 pt-2">
              <Input
                type="date"
                value={startDate}
                onChange={(e) => {
                  const v = e.target.value;
                  setStartDate(v);
                  setEndDate(v);
                }}
                className="h-10 bg-card rounded-xl text-sm"
                aria-label="Sale date"
              />
            </div>
          )}

          <MobileStatStrip
            stats={[
              {
                label: "Bills",
                value: String(summaryStats.totalBills),
                color: "text-blue-600",
                bg: "bg-blue-50",
                onClick: () => setPaymentStatusFilter([]),
              },
              {
                label: "Paid",
                value: String(summaryStats.completedCount),
                color: "text-emerald-600",
                bg: "bg-emerald-50",
                onClick: () => setPaymentStatusFilter(["completed"]),
              },
              crmPointsOn
                ? {
                    label: "Points",
                    value: fmtAmt(pointsRedeemedAmount),
                    color: "text-pink-600",
                    bg: "bg-pink-50",
                  }
                : {
                    label: "Pending",
                    value: String(summaryStats.pendingCount),
                    color: "text-amber-600",
                    bg: "bg-amber-50",
                    onClick: () =>
                      setPaymentStatusFilter([...POS_DASHBOARD_UNPAID_STATUS_FILTER]),
                  },
              {
                label: "Amount",
                value: fmtAmt(summaryStats.totalAmount),
                color: "text-purple-600",
                bg: "bg-purple-50",
              },
            ]}
          />

          <div className="grid grid-cols-2 gap-2 px-4 py-2">
            {[
              { label: "Cash", value: summaryStats.totalCash, filter: "cash", bg: "bg-emerald-500" },
              { label: "Card", value: summaryStats.totalCard, filter: "card", bg: "bg-blue-500" },
              { label: "UPI", value: summaryStats.totalUpi, filter: "upi", bg: "bg-purple-500" },
              {
                label: "Balance",
                value: summaryStats.totalBalance,
                filter: null,
                bg: "bg-rose-500",
                onClick: () =>
                  setPaymentStatusFilter([...POS_DASHBOARD_UNPAID_STATUS_FILTER]),
              },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  if (p.filter) setPaymentMethodFilter(p.filter);
                  else if (p.onClick) p.onClick();
                }}
                className={cn(
                  "rounded-2xl p-3 text-left text-white active:scale-[0.98] touch-manipulation",
                  p.bg,
                )}
              >
                <p className="text-[10px] font-medium opacity-90">{p.label}</p>
                <p className="text-lg font-bold tabular-nums mt-0.5">{fmtAmt(p.value)}</p>
              </button>
            ))}
          </div>

          <div className="flex shrink-0 gap-2 px-4 py-1 overflow-x-auto no-scrollbar">
            {mobilePaymentMethodChips.map((s) => (
              <button
                key={s.v}
                type="button"
                onClick={() => togglePaymentMethod(s.v)}
                className={cn(
                  "flex-shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-all touch-manipulation",
                  (s.v === "all"
                    ? selectedPaymentMethods.length === 0
                    : selectedPaymentMethods.includes(s.v))
                    ? "bg-foreground text-background border-transparent"
                    : "bg-card text-muted-foreground border-border",
                )}
              >
                {s.l}
              </button>
            ))}
          </div>

          <div className="flex shrink-0 gap-2 px-4 py-1 overflow-x-auto no-scrollbar">
            {mobileStatusChips.map((s) => (
              <button
                key={s.v}
                type="button"
                onClick={() =>
                  setPaymentStatusFilter(
                    s.v === "all"
                      ? []
                      : s.v === "pending"
                        ? [...POS_DASHBOARD_UNPAID_STATUS_FILTER]
                        : [s.v],
                  )
                }
                className={cn(
                  "flex-shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-all touch-manipulation",
                  (s.v === "all" && paymentStatusFilter.length === 0) ||
                    (s.v !== "all" &&
                      s.v !== "pending" &&
                      paymentStatusFilter.length === 1 &&
                      paymentStatusFilter[0] === s.v) ||
                    (s.v === "pending" &&
                      paymentStatusFilter.includes("pending") &&
                      paymentStatusFilter.includes("partial"))
                    ? "bg-foreground text-background border-transparent"
                    : "bg-card text-muted-foreground border-border",
                )}
              >
                {s.l}
              </button>
            ))}
          </div>

          <div className="flex-1 px-4 space-y-2.5 pb-4 pt-2">
            {loading && sales.length === 0 ? (
              Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-20 bg-card rounded-2xl animate-pulse" />
              ))
            ) : paginatedSales.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                <Receipt className="h-12 w-12 mb-3 opacity-30" />
                <p className="text-sm font-medium">No sales found</p>
              </div>
            ) : (
              paginatedSales.map((sale) => {
                const totalSettled =
                  getEffectivePaidAmountForDashboard(sale) + Number(sale.sale_return_adjust || 0);
                const cancelled = isSaleInvoiceCancelled(sale);
                const effectiveStatus =
                  cancelled
                    ? "cancelled"
                    : sale.payment_status === "hold"
                      ? "hold"
                      : totalSettled >= (sale.net_amount || 0)
                        ? "completed"
                        : totalSettled > 0
                          ? "partial"
                          : "pending";
                const statusClass: Record<string, string> = {
                  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
                  partial: "bg-amber-50 text-amber-700 border-amber-200",
                  pending: "bg-rose-50 text-rose-700 border-rose-200",
                  hold: "bg-slate-50 text-slate-700 border-slate-200",
                  cancelled: "bg-red-50 text-red-700 border-red-200",
                };
                return (
                  <MobileListCard
                    key={sale.id}
                    muted={cancelled}
                    onClick={() => !cancelled && !isOtherShopSale(sale) && navigate(`/pos-sales?saleId=${sale.id}`)}
                    title={shopScope.isCrossShop ? `${sale.sale_number} · ${shopScope.shopName(sale.organization_id)}` : sale.sale_number}
                    subtitle={(sale.customer_name || "Walk-in").toUpperCase()}
                    badge={
                      <span
                        className={cn(
                          "text-[10px] font-semibold px-2 py-0.5 rounded-full border capitalize",
                          statusClass[effectiveStatus] || statusClass.pending,
                        )}
                      >
                        {effectiveStatus === "cancelled" ? "Cancelled" : effectiveStatus}
                      </span>
                    }
                    amount={fmtAmt(sale.net_amount || 0)}
                    amountClassName={cancelled ? "line-through decoration-red-500/70 text-muted-foreground" : undefined}
                    meta={
                      sale.sale_date
                        ? format(new Date(sale.sale_date), "dd MMM · hh:mm a")
                        : undefined
                    }
                    footer={
                      <span className="text-[10px] text-muted-foreground capitalize">
                        {sale.payment_method || "—"}
                        {Number(sale.advance_adjusted) > 0.5 && (
                          <span className="normal-case text-violet-600">
                            {" "}+ Adv/GV ₹{Math.round(Number(sale.advance_adjusted)).toLocaleString("en-IN")}
                          </span>
                        )}
                      </span>
                    }
                  />
                );
              })
            )}
          </div>

          {totalCount > itemsPerPage && (
            <div className="flex items-center justify-between px-4 pb-4 gap-2">
              <Button variant="outline" size="sm" onClick={handlePreviousPage} disabled={currentPage === 1}>
                Prev
              </Button>
              <span className="text-xs text-muted-foreground">
                {currentPage} / {totalPages}
              </span>
              <Button variant="outline" size="sm" onClick={handleNextPage} disabled={currentPage === totalPages}>
                Next
              </Button>
            </div>
          )}
        </div>
      ) : (
    <div
      className={cn(
        "pos-dashboard-workspace erp-grid-dashboard flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-100 pl-[18px] pr-[8px] py-[6px]",
        !inTabCache && !sharedShell && "h-[calc(100vh-3.5rem)]",
      )}
    >
      <div className="erp-dashboard-readable flex min-h-0 w-full min-w-0 flex-1 flex-col gap-[6px]">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h1 className="text-[20px] font-bold leading-7 tracking-tight text-slate-900">
              POS Sales
            </h1>
            <p className="hidden items-center gap-1.5 truncate text-[14px] text-slate-600 md:flex">
              {isRefreshing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Updating…
                </>
              ) : (
                "View and manage all POS sales"
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 justify-end">
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 border-slate-200 text-sm"
              onClick={() => refreshPosDashboard()}
              disabled={isRefreshing}
            >
              {isRefreshing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCcw className="h-4 w-4" />
              )}
              Refresh
            </Button>
            <Button variant="outline" onClick={handleExportExcel} className="gap-1.5 h-9 text-sm border-slate-300 text-slate-600 hover:bg-slate-100 font-medium">
              <FileSpreadsheet className="h-4 w-4" />
              Export Excel
            </Button>
            <Button onClick={() => navigate("/pos-sales")} className="h-9 px-4 text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm gap-1.5">
              <Plus className="h-4 w-4" />
              New Sale
            </Button>
            {selectedSales.size > 0 && hasSpecialPermission('delete_records') && (
              <Button
                onClick={() => {
                  setBulkDeleteConfirmText("");
                  setShowBulkDeleteDialog(true);
                }}
                disabled={isDeleting}
                variant="destructive"
                className="gap-2"
              >
                <Trash2 className="h-4 w-4" />
                Delete Selected ({selectedSales.size})
              </Button>
            )}
            {selectedSales.size > 0 && hasSpecialPermission('cancel_invoice') && (
              <Button
                onClick={() => setShowBulkCancelDialog(true)}
                disabled={isBulkCancelling}
                variant="outline"
                className="gap-2 border-orange-500 text-orange-600 hover:bg-orange-50 hover:text-orange-700"
              >
                {isBulkCancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-4 w-4" />}
                Cancel Selected ({selectedSales.size})
              </Button>
            )}
          </div>
        </div>

        {codEnabled && (codPending?.count ?? 0) > 0 && (
          <button
            type="button"
            onClick={() => {
              setPaymentMethodFilter("cod");
              setPaymentStatusFilter(["pending", "partial"]);
            }}
            className="flex shrink-0 items-center gap-2 rounded-md border border-orange-300 bg-orange-50 px-3 py-1 text-left text-[13px] font-semibold text-orange-900 hover:bg-orange-100 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-100"
            title="Show Cash on Delivery bills still to collect (in the dates picked above)"
          >
            <Truck className="h-4 w-4" />
            COD to collect: {codPending!.count} bill{codPending!.count === 1 ? "" : "s"} · ₹{codPending!.amount.toLocaleString("en-IN")}
            <span className="ml-1 text-[11.5px] font-medium text-orange-700 dark:text-orange-300">(all dates) · Show</span>
          </button>
        )}

        {/* Summary — Vasy pastel KPI strip */}
        <div className="grid shrink-0 grid-cols-3 gap-[6px] sm:grid-cols-5 xl:grid-cols-9">
          <PosKpiCard
            title="Total Bills"
            subtitle={`Qty: ${summaryStats.totalQty}`}
            value={String(summaryStats.totalBills)}
            shellClass="bg-sky-50 border-sky-200/70 hover:bg-sky-100/80"
            valueClass="text-sky-800"
            onClick={() => setPaymentStatusFilter([])}
          />
          <PosKpiCard
            title="Paid"
            subtitle={`₹${summaryStats.completedAmount.toFixed(0)}`}
            value={String(summaryStats.completedCount)}
            shellClass="bg-emerald-50 border-emerald-200/70 hover:bg-emerald-100/80"
            valueClass="text-emerald-800"
            onClick={() => setPaymentStatusFilter(["completed"])}
          />
          {crmPointsOn ? (
            <PosKpiCard
              title="Points Redeemed"
              subtitle={`${pointsRedeemedPts.toLocaleString("en-IN")} pts · ${pointsRedeemedStats?.bills ?? 0} bills`}
              value={`₹${pointsRedeemedAmount.toFixed(0)}`}
              shellClass="bg-pink-50 border-pink-200/70"
              valueClass="text-pink-800"
            />
          ) : (
            <PosKpiCard
              title="Pending"
              subtitle={`₹${summaryStats.pendingAmount.toFixed(0)}`}
              value={String(summaryStats.pendingCount)}
              shellClass="bg-orange-50 border-orange-200/70 hover:bg-orange-100/80"
              valueClass="text-orange-800"
              onClick={() =>
                setPaymentStatusFilter([...POS_DASHBOARD_UNPAID_STATUS_FILTER])
              }
            />
          )}
          <PosKpiCard
            title="Sale Amount"
            subtitle={`Disc ₹${summaryStats.totalDiscount.toFixed(0)}`}
            value={`₹${summaryStats.totalAmount.toFixed(0)}`}
            tag={
              Math.abs(summaryStats.totalRoundOff) >= 0.5
                ? `R/O ${summaryStats.totalRoundOff > 0 ? "+" : "−"}₹${Math.round(Math.abs(summaryStats.totalRoundOff)).toLocaleString("en-IN")}`
                : undefined
            }
            tagTitle={`Sale ₹${Math.round(summaryStats.totalAmount).toLocaleString("en-IN")} − Disc ₹${Math.round(summaryStats.totalDiscount).toLocaleString("en-IN")} ${summaryStats.totalRoundOff < 0 ? "−" : "+"} Round off ₹${Math.round(Math.abs(summaryStats.totalRoundOff)).toLocaleString("en-IN")} = ₹${Math.round(summaryStats.netSale).toLocaleString("en-IN")}`}
            shellClass="bg-violet-50 border-violet-200/70 hover:bg-violet-100/80"
            valueClass="text-violet-800"
            onClick={() => setPaymentStatusFilter([])}
          />
          <PosKpiCard
            title="Net Sale"
            subtitle="After disc/SR"
            value={`₹${(summaryStats.netSale - summaryStats.totalSaleReturnAdjust).toFixed(0)}`}
            tag={
              summaryStats.totalSaleReturnAdjust > 0.5
                ? `S/R Adj −₹${Math.round(summaryStats.totalSaleReturnAdjust).toLocaleString("en-IN")}`
                : undefined
            }
            tagTitle={`Sale after discount ₹${Math.round(summaryStats.netSale).toLocaleString("en-IN")} − return credit used on bills ₹${Math.round(summaryStats.totalSaleReturnAdjust).toLocaleString("en-IN")}`}
            shellClass="bg-teal-50 border-teal-200/70 hover:bg-teal-100/80"
            valueClass="text-teal-800"
            onClick={() => setPaymentStatusFilter([])}
          />
          <PosKpiCard
            title="Cash"
            subtitle={`${summaryStats.cashBillCount} bills`}
            value={`₹${summaryStats.totalCash.toFixed(0)}`}
            shellClass="bg-green-50 border-green-200/70 hover:bg-green-100/80"
            valueClass="text-green-800"
            onClick={() => setPaymentMethodFilter("cash")}
          />
          <PosKpiCard
            title="Card"
            subtitle={`${summaryStats.cardBillCount} bills`}
            value={`₹${summaryStats.totalCard.toFixed(0)}`}
            shellClass="bg-cyan-50 border-cyan-200/70 hover:bg-cyan-100/80"
            valueClass="text-cyan-800"
            onClick={() => setPaymentMethodFilter("card")}
          />
          <PosKpiCard
            title="UPI"
            subtitle={`${summaryStats.upiBillCount} bills`}
            value={`₹${summaryStats.totalUpi.toFixed(0)}`}
            shellClass="bg-purple-50 border-purple-200/70 hover:bg-purple-100/80"
            valueClass="text-purple-800"
            onClick={() => setPaymentMethodFilter("upi")}
          />
          <PosKpiCard
            title="Balance"
            subtitle="Outstanding"
            value={`₹${summaryStats.totalBalance.toFixed(0)}`}
            shellClass="bg-rose-50 border-rose-200/70 hover:bg-rose-100/80"
            valueClass="text-rose-800"
            onClick={() =>
              setPaymentStatusFilter([...POS_DASHBOARD_UNPAID_STATUS_FILTER])
            }
          />
        </div>

        <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-300 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06)] p-0">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-[8px] py-[6px]">
              <div className="relative flex-[2] min-w-[160px]">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder={POS_DASHBOARD_SEARCH_PLACEHOLDER}
                  title={POS_DASHBOARD_SEARCH_HINT}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10 h-9 w-full text-sm border-slate-300 bg-white no-uppercase"
                />
                {salesPayload?.searchMeta?.lineItemCapped && (
                  <p className="absolute left-0 -bottom-5 text-xs text-amber-600 whitespace-nowrap">
                    Showing first {salesPayload.searchMeta.lineItemCount} matches — narrow your search
                  </p>
                )}
              </div>

              <div className="flex-1 min-w-[88px]">
              <Select value={periodFilter} onValueChange={handlePeriodChange}>
                <SelectTrigger className="w-full h-9 text-sm border-slate-300 bg-white hover:bg-slate-50">
                  <SelectValue placeholder="Period" />
                </SelectTrigger>
                <SelectContent className="bg-popover z-50">
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="quarterly">Quarterly</SelectItem>
                  <SelectItem value="custom">Custom</SelectItem>
                  <SelectItem value="all">All Time</SelectItem>
                </SelectContent>
              </Select>
              </div>
              <ResetPersistedFiltersButton
                visible={posFiltersDirty}
                onReset={resetPosFilters}
              />
              {periodFilter !== 'all' &&
                (periodFilter === 'daily' ? (
                  <div className="flex-1 min-w-[110px]">
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      const v = e.target.value;
                      setStartDate(v);
                      setEndDate(v);
                    }}
                    className="w-full h-9 text-sm"
                    aria-label="Sale date"
                  />
                  </div>
                ) : periodFilter === 'custom' ? (
                  <>
                    <div className="flex-1 min-w-[110px]">
                    <Input
                      type="date"
                      value={startDate}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        setPeriodFilter('custom');
                      }}
                      className="w-full h-9 text-sm"
                      aria-label="Start date"
                    />
                    </div>
                    <div className="flex-1 min-w-[110px]">
                    <Input
                      type="date"
                      value={endDate}
                      onChange={(e) => {
                        setEndDate(e.target.value);
                        setPeriodFilter('custom');
                      }}
                      className="w-full h-9 text-sm"
                      aria-label="End date"
                    />
                    </div>
                  </>
                ) : (
                  <div className="flex-1 min-w-[110px]">
                  <Input
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (!v) return;
                      const [y, mo, da] = v.split('-').map(Number);
                      const d = new Date(y, mo - 1, da);
                      if (periodFilter === 'monthly') {
                        const monthStart = new Date(d.getFullYear(), d.getMonth(), 1);
                        setStartDate(format(monthStart, 'yyyy-MM-dd'));
                        setEndDate(v);
                      } else {
                        const quarterMonth = Math.floor(d.getMonth() / 3) * 3;
                        const quarterStart = new Date(d.getFullYear(), quarterMonth, 1);
                        setStartDate(format(quarterStart, 'yyyy-MM-dd'));
                        setEndDate(v);
                      }
                    }}
                    className="w-full h-9 text-sm"
                    aria-label={periodFilter === 'monthly' ? 'Month up to date' : 'Quarter up to date'}
                  />
                  </div>
                ))}
              <div className="flex-1 min-w-[88px]">
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className="w-full h-9 text-sm border-slate-300 bg-white hover:bg-slate-50 justify-between px-2"
                    title={paymentMethodFilterLabel}
                  >
                    <span className="truncate">{paymentMethodFilterLabel}</span>
                    <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[180px] p-2" align="start">
                  <div className="space-y-1">
                    <label className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer text-sm">
                      <Checkbox
                        checked={selectedPaymentMethods.length === 0}
                        onCheckedChange={() => togglePaymentMethod("all")}
                      />
                      All Methods
                    </label>
                    {paymentMethodOptions.map((m) => (
                      <label key={m.v} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer text-sm">
                        <Checkbox
                          checked={selectedPaymentMethods.includes(m.v)}
                          onCheckedChange={() => togglePaymentMethod(m.v)}
                        />
                        {m.l}
                      </label>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
              </div>
              <div className="flex-1 min-w-[100px]">
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="w-full h-9 text-sm border-slate-300 bg-white hover:bg-slate-50 justify-between px-2">
                    {paymentStatusFilter.length === 0
                      ? "All Status"
                      : paymentStatusFilter.length === 1
                        ? paymentStatusFilter[0] === "completed"
                          ? "Paid"
                          : paymentStatusFilter[0].charAt(0).toUpperCase() +
                            paymentStatusFilter[0].slice(1)
                        : paymentStatusFilter.includes("pending") &&
                            paymentStatusFilter.includes("partial") &&
                            paymentStatusFilter.length === 2
                          ? "Unpaid"
                          : `${paymentStatusFilter.length} Sel`}
                    <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[180px] p-2" align="start">
                  <div className="space-y-1">
                    {[{v:"hold",l:"On Hold"},{v:"completed",l:"Paid"},{v:"partial",l:"Partial"},{v:"pending",l:"Pending"}].map((s) => (
                      <label key={s.v} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer text-sm">
                        <Checkbox
                          checked={paymentStatusFilter.includes(s.v)}
                          onCheckedChange={(checked) => {
                            setPaymentStatusFilter(prev =>
                              checked ? [...prev, s.v] : prev.filter(f => f !== s.v)
                            );
                          }}
                        />
                        {s.l}
                      </label>
                    ))}
                    {paymentStatusFilter.length > 0 && (
                      <Button variant="ghost" size="sm" className="w-full text-xs mt-1" onClick={() => setPaymentStatusFilter([])}>
                        Clear All
                      </Button>
                    )}
                  </div>
                </PopoverContent>
              </Popover>
              </div>
              {shopScope.multiShop && (
                <div className="shrink-0">
                  <ShopScopePicker state={shopScope} />
                </div>
              )}
              <div className="flex-1 min-w-[88px]">
              <Select value={saleTypeFilter} onValueChange={setSaleTypeFilter}>
                <SelectTrigger className="w-full h-9 text-sm border-slate-300 bg-white hover:bg-slate-50">
                  <SelectValue placeholder="Bills" />
                </SelectTrigger>
                <SelectContent className="bg-popover z-50">
                  <SelectItem value="all">All Bills</SelectItem>
                  <SelectItem value="pos">POS Bills</SelectItem>
                  <SelectItem value="dc">DC Only</SelectItem>
                  <SelectItem value="cn">CN Only</SelectItem>
                </SelectContent>
              </Select>
              </div>
              <div className="flex-1 min-w-[88px]">
              <Select value={cancelFilter} onValueChange={setCancelFilter}>
                <SelectTrigger className="w-full h-9 text-sm border-slate-300 bg-white hover:bg-slate-50" title="Cancellation status filter">
                  <SelectValue placeholder="Active" />
                </SelectTrigger>
                <SelectContent className="bg-popover z-50">
                  <SelectItem value="active">Active Only</SelectItem>
                  <SelectItem value="cancelled">Cancelled Only</SelectItem>
                  <SelectItem value="all">All (Active + Cancelled)</SelectItem>
                </SelectContent>
              </Select>
              </div>
              <div className="flex-1 min-w-[88px]">
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className="w-full h-9 text-sm border-slate-300 bg-white hover:bg-slate-50 justify-between font-normal px-3"
                    title="Filter by user or salesman"
                  >
                    <span className="truncate">
                      {posDashboardPeopleFilterLabel({
                        userFilter,
                        userLabel: orgUsers.find((u: { id: string }) => u.id === userFilter)?.email?.split("@")[0],
                        salesmanNames: salesmanFilter,
                      })}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[240px] p-2" align="start">
                  <div className="max-h-72 space-y-1 overflow-y-auto">
                    <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">Users</p>
                    <label className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer text-sm">
                      <Checkbox
                        checked={userFilter === "all"}
                        onCheckedChange={() => setUserFilter("all")}
                      />
                      All Users
                    </label>
                    {orgUsers.map((orgUser: { id: string; email: string }) => (
                      <label key={orgUser.id} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer text-sm" title={orgUser.email}>
                        <Checkbox
                          checked={userFilter === orgUser.id}
                          onCheckedChange={(checked) => setUserFilter(checked ? orgUser.id : "all")}
                        />
                        <span className="truncate">{orgUser.email.split("@")[0]}</span>
                      </label>
                    ))}
                    <p className="px-2 pt-2 text-xs font-medium text-muted-foreground">Salesman</p>
                    {salesmanChoices.length === 0 ? (
                      <p className="px-2 py-1.5 text-sm text-muted-foreground">No salesman in Employee Master</p>
                    ) : (
                      salesmanChoices.map((name) => (
                        <label key={name} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer text-sm">
                          <Checkbox
                            checked={salesmanFilter.some((picked) => picked.toLowerCase() === name.toLowerCase())}
                            onCheckedChange={(checked) => {
                              setSalesmanFilter((prev) =>
                                normalizePosSalesmanFilter(
                                  checked ? [...prev, name] : prev.filter((picked) => picked.toLowerCase() !== name.toLowerCase()),
                                ),
                              );
                            }}
                          />
                          <span className="truncate">{name}</span>
                        </label>
                      ))
                    )}
                    {(userFilter !== "all" && userFilter !== "__pending__") || salesmanFilter.length > 0 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="w-full text-xs mt-1"
                        onClick={() => {
                          setUserFilter("all");
                          setSalesmanFilter([]);
                        }}
                      >
                        Clear
                      </Button>
                    ) : null}
                  </div>
                </PopoverContent>
              </Popover>
              </div>
              {/* Column Settings Popover */}
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="icon" className="h-9 w-9 shrink-0 border-slate-200 flex-shrink-0" title="Column Settings">
                    <Settings2 className="h-4 w-4" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-56 bg-popover z-50" align="end">
                  <div className="space-y-3">
                    <h4 className="font-medium text-sm">Show/Hide Columns</h4>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="col-phone" className="text-sm">Phone Number</Label>
                        <Checkbox
                          id="col-phone"
                          checked={columnSettings.phone}
                          onCheckedChange={(checked) => updateColumnSetting('phone', !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="col-status" className="text-sm">Status</Label>
                        <Checkbox
                          id="col-status"
                          checked={columnSettings.status}
                          onCheckedChange={(checked) => updateColumnSetting('status', !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="col-refund" className="text-sm">Refund Amount</Label>
                        <Checkbox
                          id="col-refund"
                          checked={columnSettings.refund}
                          onCheckedChange={(checked) => updateColumnSetting('refund', !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="col-refundStatus" className="text-sm">Refund Status</Label>
                        <Checkbox
                          id="col-refundStatus"
                          checked={columnSettings.refundStatus}
                          onCheckedChange={(checked) => updateColumnSetting('refundStatus', !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="col-creditNoteAmt" className="text-sm">C/Note Amt</Label>
                        <Checkbox
                          id="col-creditNoteAmt"
                          checked={columnSettings.creditNoteAmt}
                          onCheckedChange={(checked) => updateColumnSetting('creditNoteAmt', !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="col-creditNoteStatus" className="text-sm">C/Note Status</Label>
                        <Checkbox
                          id="col-creditNoteStatus"
                          checked={columnSettings.creditNoteStatus}
                          onCheckedChange={(checked) => updateColumnSetting('creditNoteStatus', !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="col-whatsapp" className="text-sm">WhatsApp</Label>
                        <Checkbox
                          id="col-whatsapp"
                          checked={columnSettings.whatsappIcon}
                          onCheckedChange={(checked) => updateColumnSetting('whatsappIcon', !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="col-link" className="text-sm">Copy Link</Label>
                        <Checkbox
                          id="col-link"
                          checked={columnSettings.copyLinkIcon}
                          onCheckedChange={(checked) => updateColumnSetting('copyLinkIcon', !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="col-preview" className="text-sm">Preview</Label>
                        <Checkbox
                          id="col-preview"
                          checked={columnSettings.previewIcon}
                          onCheckedChange={(checked) => updateColumnSetting('previewIcon', !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="col-print" className="text-sm">Print</Label>
                        <Checkbox
                          id="col-print"
                          checked={columnSettings.print}
                          onCheckedChange={(checked) => updateColumnSetting('print', !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="col-modify" className="text-sm">Modify</Label>
                        <Checkbox
                          id="col-modify"
                          checked={columnSettings.modify}
                          onCheckedChange={(checked) => updateColumnSetting('modify', !!checked)}
                        />
                      </div>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
              {filteredCustomer && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 shrink-0 gap-1.5 border-emerald-400 bg-emerald-50 text-sm font-medium text-emerald-700 hover:bg-emerald-100"
                  onClick={() => {
                    setSettleCustomerId(filteredCustomer.id);
                    setSettleCustomerName(filteredCustomer.name || "");
                    setShowSettleDialog(true);
                  }}
                >
                  <Receipt className="h-3.5 w-3.5" />
                  Settle Account
                </Button>
              )}
          </div>

          <div className="flex-1 min-h-0 flex flex-col">
            {loading && sales.length === 0 ? (
              <div className="flex-1 min-h-0 border-t overflow-hidden">
                <div className="h-10 bg-muted/70 border-b" />
                <div className="divide-y">
                  {Array.from({ length: 10 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-3 px-3 py-2.5">
                      <div className="h-4 w-4 rounded bg-muted animate-pulse" />
                      <div className="h-4 w-20 rounded bg-muted animate-pulse" />
                      <div className="h-4 w-28 rounded bg-muted animate-pulse" />
                      <div className="h-4 flex-1 rounded bg-muted animate-pulse" />
                      <div className="h-4 w-16 rounded bg-muted animate-pulse" />
                      <div className="h-4 w-20 rounded bg-muted animate-pulse" />
                      <div className="h-4 w-16 rounded bg-muted animate-pulse" />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div
                ref={tableContainerRef}
                data-tab-scroll
                onWheel={onWheelScrollContainer}
                className="pos-dashboard-table-panel flex-1 min-h-0 overflow-y-auto overflow-x-auto border-t tab-scroll-stable overscroll-y-contain"
              >
                <Table className="pos-dashboard-table erp-desktop-table w-full min-w-[1100px] table-auto [&_thead_th]:uppercase">
                  <TableHeader className="sticky top-0 z-20">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-10 px-2 text-white">
                        <Checkbox
                          checked={
                            selectableSales.length > 0 &&
                            selectedSales.size === selectableSales.length
                          }
                          onCheckedChange={toggleSelectAll}
                          disabled={selectableSales.length === 0}
                        />
                      </TableHead>
                      <TableHead className="w-10 px-2 text-white"></TableHead>
                      <TableHead className="font-semibold min-w-[7rem] text-white">Sale No</TableHead>
                      <TableHead className="font-semibold min-w-[8rem] text-white">Customer</TableHead>
                      {columnSettings.phone && <TableHead className="font-semibold w-[5rem] text-white">Phone</TableHead>}
                      <TableHead className="font-semibold w-[4.5rem] text-white">Salesman</TableHead>
                      <TableHead className="font-semibold w-[4.25rem] text-white">Date</TableHead>
                      <TableHead className="text-center font-semibold w-[2.75rem] text-white">Qty</TableHead>
                      <TableHead className="text-right font-semibold w-[4.5rem] text-white">Amount</TableHead>
                      <TableHead className="text-right font-semibold w-[3.5rem] text-white">Cash</TableHead>
                      <TableHead className="text-right font-semibold w-[3.5rem] text-white">Card</TableHead>
                      <TableHead className="text-right font-semibold w-[3.5rem] text-white">UPI</TableHead>
                      <TableHead className="text-right font-semibold w-[3.5rem] text-white">Paid</TableHead>
                      <TableHead className="text-right font-semibold w-[4rem] text-white">Balance</TableHead>
                      {columnSettings.refund && <TableHead className="text-right font-semibold w-[3.5rem] text-white">Refund</TableHead>}
                      {columnSettings.refundStatus && <TableHead className="font-semibold w-[4rem] text-white">Ref. Status</TableHead>}
                      {columnSettings.creditNoteAmt && <TableHead className="text-right font-semibold w-[4rem] text-white">C/Note</TableHead>}
                      {columnSettings.creditNoteStatus && <TableHead className="font-semibold w-[4rem] text-white">CN St</TableHead>}
                      {columnSettings.status && <TableHead className="font-semibold w-[5rem] text-white">Status</TableHead>}
                      {isEInvoiceEnabled && <TableHead className="font-semibold w-[4.5rem] text-white">E-Inv</TableHead>}
                      <TableHead className="text-right font-semibold w-[8rem] text-white">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedSales.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={(columnSettings.status ? 1 : 0) + (columnSettings.refund ? 1 : 0) + (columnSettings.refundStatus ? 1 : 0) + (columnSettings.creditNoteAmt ? 1 : 0) + (columnSettings.creditNoteStatus ? 1 : 0) + (isEInvoiceEnabled ? 1 : 0) + 15} className="text-center text-muted-foreground py-8">
                          No sales found
                        </TableCell>
                      </TableRow>
                    ) : (
                      paginatedSales.map((sale) => {
                        const cancelled = isSaleInvoiceCancelled(sale);
                        const cancelStrike = cancelled
                          ? "line-through decoration-red-500/70 text-muted-foreground"
                          : "";
                        return (
                        <React.Fragment key={sale.id}>
                          <TableRow
                            className={cn(
                              "cursor-pointer h-14 active:bg-muted/50",
                              cancelled && "bg-red-50/50 dark:bg-red-950/20",
                              expandedSale === sale.id && !cancelled && "bg-muted/40",
                            )}
                            onContextMenu={(e) => handleRowContextMenu(e, sale)}
                          >
                            <TableCell className="px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                              {isOtherShopSale(sale) ? null : (
                                <Checkbox
                                  checked={selectedSales.has(sale.id)}
                                  onCheckedChange={() => toggleSelectSale(sale.id)}
                                />
                              )}
                            </TableCell>
                            <TableCell className="px-2 py-2.5" onClick={() => toggleExpanded(sale.id)}>
                              {expandedSale === sale.id ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </TableCell>
                            <TableCell className="text-base font-medium py-2.5" onClick={() => toggleExpanded(sale.id)}>
                              <div className="flex flex-col gap-0.5 min-w-0">
                                <div className="flex items-center gap-1 flex-wrap">
                                  <span className={cn("whitespace-nowrap text-blue-600 hover:text-blue-800 font-semibold", cancelStrike)}>
                                    {sale.sale_number}
                                  </span>
                                  {shopScope.isCrossShop && (
                                    <span
                                      className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-bold bg-violet-50 text-violet-700 border border-violet-200 leading-none"
                                      data-testid="pos-sale-shop"
                                    >
                                      {shopScope.shopName(sale.organization_id)}
                                    </span>
                                  )}
                                  {cancelled && (
                                    <Badge variant="destructive" className="text-[10px] px-1.5 py-0 font-bold leading-none">
                                      Cancelled
                                    </Badge>
                                  )}
                                  {sale.sale_type === 'delivery_challan' && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-bold bg-orange-100 text-orange-700 border border-orange-300 leading-none">
                                      DC
                                    </span>
                                  )}
                                </div>
                                <span className="text-xs text-foreground/70">
                                  {sale.sale_date ? format(new Date(sale.sale_date), "hh:mm a") : ''}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell 
                              className={cn(
                                "px-2 py-2.5 text-base cursor-pointer text-blue-600 hover:text-blue-800 hover:underline font-semibold",
                                cancelStrike,
                              )}
                              onClick={(e) => {
                                e.stopPropagation();
                                // Another shop's customer: their account is in that shop.
                                if (isOtherShopSale(sale)) return;
                                openCustomerAccount(sale.customer_id, sale.customer_name);
                              }}
                            >
                              {(sale.customer_name || "Walk-in").toUpperCase()}
                            </TableCell>
                            {columnSettings.phone && (
                              <TableCell className="px-2 py-1.5 text-sm" onClick={() => toggleExpanded(sale.id)}>
                                {sale.customer_phone || '-'}
                              </TableCell>
                            )}
                            <TableCell className="px-2 py-1.5 text-sm" onClick={() => toggleExpanded(sale.id)}>
                              {sale.salesman || '-'}
                            </TableCell>
                            <TableCell className="px-2 py-1.5 text-sm" onClick={() => toggleExpanded(sale.id)}>
                              {sale.sale_date ? format(new Date(sale.sale_date), "dd/MM/yyyy") : '-'}
                            </TableCell>
                            <TableCell className="px-2 py-1.5 text-sm text-right tabular-nums" onClick={() => toggleExpanded(sale.id)}>
                              {(() => {
                                const qty = getSaleRowQty(sale, saleItems[sale.id]);
                                return qty != null ? qty : '-';
                              })()}
                            </TableCell>
                            <TableCell className={cn("px-2 py-1.5 text-sm text-right tabular-nums font-semibold text-primary", cancelStrike)} onClick={() => toggleExpanded(sale.id)}>
                              {(() => {
                                const discountTotal = (sale.discount_amount || 0) + (sale.flat_discount_amount || 0) + ((sale as any).points_redeemed_amount || 0);
                                const srAdjust = Number(sale.sale_return_adjust || 0);
                                const figures = saleBillFigures(sale);
                                const displayAmount = figures.billAmount;
                                const baseBillBeforeSR = figures.billAmount;
                                const roundOff = Number(sale.round_off || 0);
                                const showRoundOff = Math.abs(roundOff) >= 0.5;
                                return (
                                  <div className="flex flex-col items-end gap-0.5">
                                    <div className="flex items-center justify-end gap-1">
                                      {srAdjust > 0 && (
                                        <Badge variant="outline" className="text-xs px-1 py-0 font-semibold border-orange-300 text-orange-600 bg-orange-50 dark:bg-orange-950 dark:border-orange-700 dark:text-orange-400 whitespace-nowrap">
                                          S/R Adj
                                        </Badge>
                                      )}
                                      <span className={displayAmount < 0 ? 'text-red-600' : ''}>
                                        ₹{Math.round(displayAmount).toLocaleString('en-IN')}
                                      </span>
                                    </div>
                                    {(discountTotal > 0 || showRoundOff) && (
                                      <div
                                        className="text-xs font-medium text-muted-foreground whitespace-nowrap leading-tight"
                                        title={`Gross ₹${Math.round(sale.gross_amount || 0).toLocaleString('en-IN')} − Disc ₹${Math.round(discountTotal).toLocaleString('en-IN')}${showRoundOff ? ` ${roundOff < 0 ? '−' : '+'} Round off ₹${Math.round(Math.abs(roundOff)).toLocaleString('en-IN')}` : ''} = ₹${Math.round(baseBillBeforeSR).toLocaleString('en-IN')}`}
                                      >
                                        ₹{Math.round(sale.gross_amount || 0).toLocaleString('en-IN')}
                                        {discountTotal > 0 && (
                                          <span className="text-rose-600"> − ₹{Math.round(discountTotal).toLocaleString('en-IN')}</span>
                                        )}
                                        {showRoundOff && (
                                          <span className="text-slate-600"> {roundOff < 0 ? '−' : '+'} R/O ₹{Math.round(Math.abs(roundOff)).toLocaleString('en-IN')}</span>
                                        )}
                                      </div>
                                    )}
                                    {srAdjust > 0 && (
                                      <div
                                        className="text-xs font-semibold text-foreground whitespace-nowrap leading-tight"
                                        title={`Bill ₹${Math.round(figures.billAmount).toLocaleString('en-IN')} − S/R / CN ₹${Math.round(srAdjust).toLocaleString('en-IN')} = Payable ₹${Math.round(figures.payable).toLocaleString('en-IN')}`}
                                      >
                                        Payable ₹{Math.round(figures.payable).toLocaleString('en-IN')}
                                        <span className="text-orange-600"> − ₹{Math.round(srAdjust).toLocaleString('en-IN')}</span>
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </TableCell>
                            <TableCell className={cn("px-2 py-1.5 text-sm text-right tabular-nums", cancelStrike)} onClick={() => toggleExpanded(sale.id)}>
                              {cancelled ? "-" : sale.cash_amount ? `₹${Math.round(sale.cash_amount).toLocaleString('en-IN')}` : '-'}
                            </TableCell>
                            <TableCell className={cn("px-2 py-1.5 text-sm text-right tabular-nums", cancelStrike)} onClick={() => toggleExpanded(sale.id)}>
                              {cancelled ? "-" : sale.card_amount ? `₹${Math.round(sale.card_amount).toLocaleString('en-IN')}` : '-'}
                            </TableCell>
                            <TableCell className={cn("px-2 py-1.5 text-sm text-right tabular-nums", cancelStrike)} onClick={() => toggleExpanded(sale.id)}>
                              {cancelled ? "-" : sale.upi_amount ? `₹${Math.round(sale.upi_amount).toLocaleString('en-IN')}` : '-'}
                            </TableCell>
                            <TableCell className={cn("px-2 py-1.5 text-sm text-right tabular-nums", cancelStrike)} onClick={() => toggleExpanded(sale.id)}>
                              {cancelled ? "-" : (
                                <div className="flex flex-col items-end leading-tight">
                                  <span>₹{Math.round(getEffectivePaidAmountForDashboard(sale)).toLocaleString('en-IN')}</span>
                                  {Number(sale.advance_adjusted) > 0.5 && (
                                    <span
                                      className="text-[11px] font-medium text-violet-600 whitespace-nowrap"
                                      title="Advance / gift voucher used on this bill"
                                    >
                                      incl. Adv/GV ₹{Math.round(Number(sale.advance_adjusted)).toLocaleString('en-IN')}
                                    </span>
                                  )}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className={cn("px-2 py-1.5 text-sm text-right tabular-nums", cancelStrike)} onClick={() => toggleExpanded(sale.id)}>
                              {(() => {
                                if (cancelled) {
                                  return <span className="text-muted-foreground">-</span>;
                                }
                                const outstanding = getPosDashboardDisplayOutstanding(sale);
                                return outstanding >= 1 ? (
                                  <span className="font-semibold text-orange-600">
                                    ₹{Math.round(outstanding).toLocaleString("en-IN")}
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">-</span>
                                );
                              })()}
                            </TableCell>
                            {columnSettings.refund && (
                              <TableCell className="px-2 py-1.5 text-sm text-right tabular-nums" onClick={() => toggleExpanded(sale.id)}>
                                {(sale.refund_amount || 0) > 0 ? (
                                  <span className="font-semibold text-red-600">
                                    ₹{Math.round(sale.refund_amount || 0).toLocaleString('en-IN')}
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">-</span>
                                )}
                              </TableCell>
                            )}
                            {columnSettings.refundStatus && (
                              <TableCell className="px-2 py-1.5" onClick={() => toggleExpanded(sale.id)}>
                                {(sale.refund_amount || 0) > 0 ? (
                                  <Badge variant="destructive" className="bg-red-500 text-white text-xs px-1.5 py-0">
                                    Refunded
                                  </Badge>
                                ) : (
                                  <Badge variant="outline" className="text-muted-foreground text-xs px-1.5 py-0">
                                    No Refund
                                  </Badge>
                                )}
                              </TableCell>
                            )}
                            {columnSettings.creditNoteAmt && (
                              <TableCell className="px-2 py-1.5 text-sm text-right tabular-nums" onClick={() => toggleExpanded(sale.id)}>
                                {(() => {
                                  // Only show a CN amount when a real credit note exists.
                                  // Negative net_amount alone is NOT a credit note — it may be
                                  // an unsettled cash refund (S/R Adj exchange) which is
                                  // surfaced in the CN-status column as "Refund".
                                  const cnAmt = sale.credit_note_amount || sale.credit_amount || 0;
                                  if (cnAmt > 0 || sale.credit_note_id) {
                                    return (
                                      <span className="font-semibold text-violet-600">
                                        ₹{Math.round(cnAmt).toLocaleString('en-IN')}
                                      </span>
                                    );
                                  }
                                  return <span className="text-muted-foreground">-</span>;
                                })()}
                              </TableCell>
                            )}
                            {columnSettings.creditNoteStatus && (
                              <TableCell className="px-2 py-1.5" onClick={() => toggleExpanded(sale.id)}>
                                {(() => {
                                  const hasRealCN = !!sale.credit_note_id || (sale.credit_amount || 0) > 0 || (sale.credit_note_amount || 0) > 0;
                                  const refundDone = (sale.refund_amount || 0) > 0;
                                  // Negative net_amount with no CN and no refund => money owed back to customer.
                                  if (!hasRealCN && (sale.net_amount || 0) < 0 && !refundDone) {
                                    return (
                                      <Badge className="bg-orange-500 hover:bg-orange-600 text-white text-xs px-1.5 py-0 font-bold" title={`Customer is owed ₹${Math.round(Math.abs(sale.net_amount)).toLocaleString('en-IN')} — refund due`}>
                                        Refund
                                      </Badge>
                                    );
                                  }
                                  if (!hasRealCN) {
                                    return (
                                      <Badge variant="outline" className="text-muted-foreground text-xs px-1.5 py-0">
                                        None
                                      </Badge>
                                    );
                                  }
                                  const cn = sale.credit_note_id ? creditNoteUsage[sale.credit_note_id] : null;
                                  const used = cn?.used_amount || 0;
                                  const total = cn?.credit_amount || sale.credit_amount || sale.credit_note_amount || 0;
                                  if (used > 0 && used >= total) {
                                    return (
                                      <Badge className="bg-green-600 hover:bg-green-700 text-white text-xs px-1.5 py-0 font-bold" title={`Adjusted ₹${Math.round(used).toLocaleString('en-IN')}`}>
                                        CN AD
                                      </Badge>
                                    );
                                  }
                                  if (!sale.credit_note_id && (sale.credit_amount || 0) > 0) {
                                    return (
                                      <Badge className="bg-green-600 hover:bg-green-700 text-white text-xs px-1.5 py-0 font-bold" title={`Adjusted ₹${Math.round(sale.credit_amount || 0).toLocaleString('en-IN')}`}>
                                        CN AD
                                      </Badge>
                                    );
                                  }
                                  if (used > 0) {
                                    return (
                                      <Badge className="bg-green-500 hover:bg-green-600 text-white text-xs px-1.5 py-0 font-bold" title={`Partially adjusted ₹${Math.round(used).toLocaleString('en-IN')} of ₹${Math.round(total).toLocaleString('en-IN')}`}>
                                        CN AD
                                      </Badge>
                                    );
                                  }
                                  return (
                                    <Badge className="bg-violet-500 hover:bg-violet-600 text-white text-xs px-1.5 py-0 font-bold">
                                      CN
                                    </Badge>
                                  );
                                })()}
                              </TableCell>
                            )}
                            {columnSettings.status && (
                              <TableCell className="px-2 py-1.5" onClick={() => toggleExpanded(sale.id)}>
                                {cancelled ? (
                                  <Badge className="min-w-[72px] justify-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide border-0 bg-red-500 text-white hover:bg-red-500">
                                    Cancelled
                                  </Badge>
                                ) : (() => {
                                  const es = isHoldLikeSale(sale)
                                    ? "hold"
                                    : isPaidCompletedForDashboard(sale)
                                      ? "completed"
                                      : getEffectivePaidAmountForDashboard(sale) > 0
                                        ? "partial"
                                        : "pending";
                                  return (
                                    <>
                                    <Badge 
                                      className={cn(
                                        "min-w-[72px] justify-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide border-0",
                                        es === "completed" 
                                          ? "bg-emerald-500 text-white hover:bg-emerald-500" 
                                          : es === "partial" 
                                            ? "bg-orange-500 text-white hover:bg-orange-500" 
                                            : es === "hold"
                                              ? "bg-amber-500 text-white hover:bg-amber-500" 
                                              : "bg-red-500 text-white hover:bg-red-500",
                                      )}
                                    >
                                      {es === "completed" ? "Paid" : es === "partial" ? "Partial" : es === "hold" ? "Hold" : "Not Paid"}
                                    </Badge>
                                    {sale.is_cod && (
                                      <div><CodStatusChip sale={sale} collected={es === "completed"} /></div>
                                    )}
                                    </>
                                  );
                                })()}
                              </TableCell>
                            )}
                            {isEInvoiceEnabled && (
                              <TableCell className="px-2 py-1.5" onClick={() => toggleExpanded(sale.id)}>
                                {sale.irn ? (
                                  sale.einvoice_status === 'cancelled' ? (
                                    <Badge variant="destructive" className="text-xs px-1.5 py-0">Cancelled</Badge>
                                  ) : (
                                    <Badge className="bg-green-500 hover:bg-green-600 text-white text-xs px-1.5 py-0">
                                      <FileCheck className="h-3 w-3 mr-1" />
                                      Generated
                                    </Badge>
                                  )
                                ) : sale.customer_id && sale.customers?.gst_number ? (
                                  <Badge variant="outline" className="text-muted-foreground text-xs px-1.5 py-0">Pending</Badge>
                                ) : (
                                  <span className="text-muted-foreground text-xs">-</span>
                                )}
                              </TableCell>
                            )}
                            <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                              {isOtherShopSale(sale) ? (
                                <div className="flex items-center justify-end">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 border-violet-200 px-2 text-xs text-violet-700 hover:bg-violet-50"
                                    onClick={() => openInShop(sale.organization_id)}
                                    title="This bill belongs to another shop: open that shop to change, print or send it"
                                    data-testid="pos-sale-open-in-shop"
                                  >
                                    Open in shop
                                  </Button>
                                </div>
                              ) : (
                              <div className="flex items-center justify-end gap-1">
                                {columnSettings.print && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={(e) => handlePrintClick(sale, e)}
                                    title="Print Invoice (Ctrl+P)"
                                  >
                                    <Printer className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                                {sale.payment_status !== 'hold' && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setHistorySaleId(sale.id);
                                    }}
                                    title="Edit History (who changed this bill)"
                                    data-testid="pos-sale-history"
                                  >
                                    <History className="h-3.5 w-3.5 text-slate-600" />
                                  </Button>
                                )}
                                {columnSettings.modify && hasSpecialPermission('modify_records') && !cancelled && (() => {
                                  const own = canModifyEntry((sale as any).created_by, creatorLabel((sale as any).created_by));
                                  return (
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      onClick={(e) => handleEditSale(sale.id, e)}
                                      disabled={!own.allowed}
                                      title={own.allowed ? "Modify" : own.reason}
                                    >
                                      <Edit className="h-3.5 w-3.5" />
                                    </Button>
                                  );
                                })()}
                                {(!isPaidCompletedForDashboard(sale) && sale.payment_status !== 'hold') && (
                                  <Button 
                                    variant="ghost" 
                                    size="icon"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openPaymentDialog(sale);
                                    }}
                                    title="Record Payment"
                                  >
                                    <IndianRupee className="h-3.5 w-3.5 text-purple-600" />
                                  </Button>
                                )}
                                {columnSettings.copyLinkIcon && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={(e) => handleCopyLink(sale, e)}
                                    title="Copy Link (customer bill link when Customer page is on)"
                                  >
                                    <Link2 className="h-3.5 w-3.5 text-blue-600" />
                                  </Button>
                                )}
                                {columnSettings.previewIcon && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={(e) => handlePreviewClick(sale, e)}
                                    title="Preview Invoice"
                                  >
                                    <Eye className="h-3.5 w-3.5 text-primary" />
                                  </Button>
                                )}
                                {columnSettings.whatsappIcon && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={(e) => handleWhatsAppShare(sale, e)}
                                    title={whatsAppAPISettings?.is_active ? "Send via WappConnect (with PDF)" : "Share on WhatsApp"}
                                    disabled={!sale.customer_phone || isSendingWhatsAppAPI}
                                  >
                                    <MessageCircle className="h-3.5 w-3.5 text-green-600" />
                                  </Button>
                                )}
                                {whatsAppAPISettings?.is_active && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={(e) => handleResendWhatsAppAPI(sale, e)}
                                    title="Resend via WhatsApp API"
                                    disabled={!sale.customer_phone || isSendingWhatsAppAPI}
                                  >
                                    <Send className="h-3.5 w-3.5 text-teal-600" />
                                  </Button>
                                )}
                                {(saleSettings?.einvoice_settings?.enabled ?? false) &&
                                  sale.sale_type !== "delivery_challan" &&
                                  !sale.irn &&
                                  sale.einvoice_status !== "cancelled" &&
                                  sale.status !== "cancelled" && (
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleGenerateEInvoice(sale);
                                      }}
                                      title="Generate E-Invoice"
                                      disabled={isGeneratingEInvoice === sale.id}
                                    >
                                      {isGeneratingEInvoice === sale.id ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <FileCheck className="h-3.5 w-3.5 text-green-600" />
                                      )}
                                    </Button>
                                  )}
                                {isEInvoiceEnabled && sale.irn && sale.einvoice_status !== 'cancelled' && sale.status !== 'cancelled' && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={(e) => { e.stopPropagation(); handleDownloadEInvoicePDF(sale); }}
                                    title="Print/Download E-Invoice"
                                    disabled={isDownloadingEInvoice === sale.id}
                                  >
                                    {isDownloadingEInvoice === sale.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileCheck className="h-3.5 w-3.5 text-green-600" />}
                                  </Button>
                                )}
                                {cancelled && hasSpecialPermission('delete_records') && (() => {
                                  const own = canModifyEntry((sale as any).created_by, creatorLabel((sale as any).created_by));
                                  return (
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        reportIfFails(handleInitiateDelete(sale), "delete the bill");
                                      }}
                                      disabled={!own.allowed}
                                      title={own.allowed ? "Delete cancelled invoice" : own.reason}
                                      className="text-destructive hover:text-destructive"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  );
                                })()}
                              </div>
                              )}
                            </TableCell>
                          </TableRow>
                          {expandedSale === sale.id && saleItems[sale.id] && (
                            <TableRow>
                              <TableCell colSpan={(columnSettings.status ? 1 : 0) + (columnSettings.refund ? 1 : 0) + (isEInvoiceEnabled ? 1 : 0) + 16} className="bg-muted/30 p-3">
                                <div className="space-y-3">
                                  {cancelled && (
                                    <div className="flex flex-col gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-400 sm:flex-row sm:items-center sm:justify-between">
                                      <div>
                                        <p>This invoice has been cancelled.</p>
                                        <p className="mt-1 text-xs font-normal text-red-600/90 dark:text-red-400/90">
                                          Delete it to move to Recycle Bin and free this POS bill number for reuse.
                                        </p>
                                      </div>
                                      {hasSpecialPermission('delete_records') && (() => {
                                        const own = canModifyEntry((sale as any).created_by, creatorLabel((sale as any).created_by));
                                        return (
                                          <Button
                                            variant="outline"
                                            size="sm"
                                            className="shrink-0 border-red-300 text-red-700 hover:bg-red-100 hover:text-red-800 dark:border-red-700 dark:text-red-400"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              reportIfFails(handleInitiateDelete(sale), "delete the bill");
                                            }}
                                            disabled={!own.allowed}
                                            title={own.allowed ? "Delete cancelled invoice" : own.reason}
                                          >
                                            <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                                            Delete
                                          </Button>
                                        );
                                      })()}
                                    </div>
                                  )}
                                  <div>
                                    <h4 className="font-semibold text-[13px] mb-1.5">Sale Items:</h4>
                                    <div className="rounded-md border">
                                      <Table>
                                        <TableHeader>
                                          <TableRow className="h-9 bg-muted/50">
                                            <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold">Product</TableHead>
                                            {showItemBrand && <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold">Brand</TableHead>}
                                            {showItemColor && <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold">Color</TableHead>}
                                            {showItemStyle && <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold">Style</TableHead>}
                                            <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold">Size</TableHead>
                                            {showItemBarcode && <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold">Barcode</TableHead>}
                                            {showItemHsn && <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold">HSN</TableHead>}
                                            {showItemPurchaseCode && <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold" title="Purchase price code (same letters as barcode label)">P.Code</TableHead>}
                                            <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold text-right">Qty</TableHead>
                                            {showItemMrp && <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold text-right">MRP</TableHead>}
                                            <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold text-right">Rate</TableHead>
                                            <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold text-right">Disc%</TableHead>
                                            <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold text-right">GST%</TableHead>
                                            <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold text-right">Total</TableHead>
                                          </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                          {/* DC hidden: leave DC lines out of this list only (prints use the full bill). DC User: only DC lines. */}
                                          {saleItems[sale.id]
                                            .filter((item) => saleLineInDcView(item as { is_dc_item?: boolean | null }, { hideDc, onlyDc }))
                                            .map((item) => (
                                            <TableRow key={item.id} className="h-9">
                                              <TableCell className="px-2 py-1 text-sm">{item.product_name}</TableCell>
                                              {showItemBrand && <TableCell className="px-2 py-1 text-sm">{item.brand || '-'}</TableCell>}
                                              {showItemColor && <TableCell className="px-2 py-1 text-sm">{item.color || '-'}</TableCell>}
                                              {showItemStyle && <TableCell className="px-2 py-1 text-sm">{item.style || '-'}</TableCell>}
                                              <TableCell className="px-2 py-1 text-sm">{item.size}</TableCell>
                                              {showItemBarcode && <TableCell className="px-2 py-1 text-xs font-mono">{item.barcode || '-'}</TableCell>}
                                              {showItemHsn && <TableCell className="px-2 py-1 text-xs">{item.hsn_code || '-'}</TableCell>}
                                              {showItemPurchaseCode && <TableCell className="px-2 py-1 text-xs font-mono font-semibold tracking-wider">{itemPurchaseCode(item) || '-'}</TableCell>}
                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums">{item.quantity}</TableCell>
                                              {showItemMrp && <TableCell className="px-2 py-1 text-sm text-right tabular-nums">₹{Math.round(item.mrp).toLocaleString('en-IN')}</TableCell>}
                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums">₹{Math.round(item.unit_price).toLocaleString('en-IN')}</TableCell>
                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums">{item.discount_percent}%</TableCell>
                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums">{item.gst_percent}%</TableCell>
                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums font-semibold">₹{Math.round(item.line_total).toLocaleString('en-IN')}</TableCell>
                                            </TableRow>
                                          ))}
                                          {(saleReturns[sale.sale_number] || []).flatMap((ret: any) =>
                                            Array.isArray(ret.sale_return_items)
                                              ? ret.sale_return_items.map((ri: any) => ({ ...ri, _retNum: ret.return_number }))
                                              : []
                                          ).map((ri: any, idx: number) => (
                                            <TableRow key={`sr-${ri.id || idx}`} className="h-9 bg-red-50/40 dark:bg-red-950/20">
                                              <TableCell className="px-2 py-1 text-sm">
                                                <div className="flex items-center gap-1.5">
                                                  <Badge variant="destructive" className="text-[10px] px-1 py-0 font-bold">SR</Badge>
                                                  <span className="text-red-700 dark:text-red-400">{ri.product_name}</span>
                                                </div>
                                              </TableCell>
                                              {showItemBrand && <TableCell className="px-2 py-1 text-sm text-red-700 dark:text-red-400">-</TableCell>}
                                              {showItemColor && <TableCell className="px-2 py-1 text-sm text-red-700 dark:text-red-400">{ri.color || '-'}</TableCell>}
                                              {showItemStyle && <TableCell className="px-2 py-1 text-sm text-red-700 dark:text-red-400">-</TableCell>}
                                              <TableCell className="px-2 py-1 text-sm text-red-700 dark:text-red-400">{ri.size || '-'}</TableCell>
                                              {showItemBarcode && <TableCell className="px-2 py-1 text-xs font-mono text-red-700 dark:text-red-400">{ri.barcode || '-'}</TableCell>}
                                              {showItemHsn && <TableCell className="px-2 py-1 text-xs text-red-700 dark:text-red-400">-</TableCell>}
                                              {showItemPurchaseCode && <TableCell className="px-2 py-1 text-xs text-red-700 dark:text-red-400">-</TableCell>}
                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums text-red-700 dark:text-red-400">-{ri.quantity}</TableCell>
                                              {showItemMrp && <TableCell className="px-2 py-1 text-sm text-right tabular-nums text-red-700 dark:text-red-400">-</TableCell>}
                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums text-red-700 dark:text-red-400">₹{Math.round(ri.unit_price).toLocaleString('en-IN')}</TableCell>
                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums text-red-700 dark:text-red-400">-</TableCell>
                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums text-red-700 dark:text-red-400">{ri.gst_percent || 0}%</TableCell>
                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums font-semibold text-red-600">-₹{Math.round(ri.line_total).toLocaleString('en-IN')}</TableCell>
                                            </TableRow>
                                          ))}
                                        </TableBody>
                                      </Table>
                                    </div>
                                  </div>

                                  {showFinancerOnExpand && (
                                    <SaleFinancerDetailsPanel
                                      variant="compact"
                                      details={saleFinancerDetails[sale.id]}
                                    />
                                  )}

                                  {saleReturns[sale.sale_number] && saleReturns[sale.sale_number].length > 0 && (
                                    <div>
                                      <h4 className="font-semibold text-[13px] mb-1.5 text-red-600">Linked Sale Returns:</h4>
                                      <div className="rounded-md border border-red-200 bg-red-50/50">
                                        <Table>
                                          <TableHeader>
                                            <TableRow className="h-9 bg-muted/50">
                                              <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold">Return No</TableHead>
                                              <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold">Return Date</TableHead>
                                              <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold">Customer</TableHead>
                                              <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold text-right">Return Amt</TableHead>
                                              <TableHead className="px-2 py-1 text-[12px] uppercase tracking-wider font-semibold">Notes</TableHead>
                                            </TableRow>
                                          </TableHeader>
                                          <TableBody>
                                            {saleReturns[sale.sale_number].map((ret: any) => (
                                              <React.Fragment key={ret.id}>
                                              <TableRow className="h-9">
                                                <TableCell className="px-2 py-1">
                                                  <Badge variant="destructive" className="text-xs px-1.5 py-0">{ret.return_number || "-"}</Badge>
                                                </TableCell>
                                                <TableCell className="px-2 py-1 text-sm">{formatDateDMY(ret.return_date)}</TableCell>
                                                <TableCell className="px-2 py-1 text-sm">{ret.customer_name?.toUpperCase()}</TableCell>
                                                <TableCell className="px-2 py-1 text-sm text-right font-medium text-red-600 tabular-nums">
                                                  ₹{Math.round(ret.net_amount).toLocaleString('en-IN')}
                                                </TableCell>
                                                <TableCell className="px-2 py-1 text-sm text-muted-foreground">
                                                  {ret.notes || "-"}
                                                </TableCell>
                                              </TableRow>
                                              {Array.isArray(ret.sale_return_items) && ret.sale_return_items.length > 0 && (
                                                <TableRow>
                                                  <TableCell colSpan={5} className="p-2 bg-red-50/30">
                                                    <div className="rounded border border-red-200 bg-background">
                                                      <Table>
                                                        <TableHeader>
                                                          <TableRow className="h-8 bg-muted/40">
                                                            <TableHead className="px-2 py-1 text-[11px] uppercase tracking-wider font-semibold">Product</TableHead>
                                                            <TableHead className="px-2 py-1 text-[11px] uppercase tracking-wider font-semibold">Size</TableHead>
                                                            <TableHead className="px-2 py-1 text-[11px] uppercase tracking-wider font-semibold">Color</TableHead>
                                                            <TableHead className="px-2 py-1 text-[11px] uppercase tracking-wider font-semibold">Barcode</TableHead>
                                                            <TableHead className="px-2 py-1 text-[11px] uppercase tracking-wider font-semibold text-right">Qty</TableHead>
                                                            <TableHead className="px-2 py-1 text-[11px] uppercase tracking-wider font-semibold text-right">Rate</TableHead>
                                                            <TableHead className="px-2 py-1 text-[11px] uppercase tracking-wider font-semibold text-right">GST%</TableHead>
                                                            <TableHead className="px-2 py-1 text-[11px] uppercase tracking-wider font-semibold text-right">Total</TableHead>
                                                          </TableRow>
                                                        </TableHeader>
                                                        <TableBody>
                                                          {ret.sale_return_items.map((ri: any) => (
                                                            <TableRow key={ri.id} className="h-8">
                                                              <TableCell className="px-2 py-1 text-sm">{ri.product_name}</TableCell>
                                                              <TableCell className="px-2 py-1 text-sm">{ri.size || '-'}</TableCell>
                                                              <TableCell className="px-2 py-1 text-sm">{ri.color || '-'}</TableCell>
                                                              <TableCell className="px-2 py-1 text-xs font-mono">{ri.barcode || '-'}</TableCell>
                                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums">{ri.quantity}</TableCell>
                                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums">₹{Math.round(ri.unit_price).toLocaleString('en-IN')}</TableCell>
                                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums">{ri.gst_percent}%</TableCell>
                                                              <TableCell className="px-2 py-1 text-sm text-right tabular-nums font-semibold text-red-600">₹{Math.round(ri.line_total).toLocaleString('en-IN')}</TableCell>
                                                            </TableRow>
                                                          ))}
                                                        </TableBody>
                                                      </Table>
                                                    </div>
                                                  </TableCell>
                                                </TableRow>
                                              )}
                                              </React.Fragment>
                                            ))}
                                          </TableBody>
                                        </Table>
                                      </div>
                                    </div>
                                  )}

                                  {/* E-Invoice Actions */}
                                  {isEInvoiceEnabled && sale.sale_type !== "delivery_challan" && (
                                    <div className="flex items-center gap-2 pt-2 border-t">
                                      <span className="text-xs font-semibold text-muted-foreground mr-1">E-Invoice:</span>
                                      {sale.irn ? (
                                        <>
                                          <Badge className="bg-green-500 text-white text-xs">
                                            <FileCheck className="h-3 w-3 mr-1" />
                                            IRN Generated
                                          </Badge>
                                          <span className="text-xs text-muted-foreground font-mono truncate max-w-[200px]" title={sale.irn}>
                                            {sale.irn.substring(0, 25)}...
                                          </span>
                                          {sale.ack_no && (
                                            <span className="text-xs text-green-600 font-medium">Ack No: {sale.ack_no}</span>
                                          )}
                                          {sale.einvoice_status !== 'cancelled' && sale.status !== 'cancelled' && (
                                            <Button
                                              variant="outline"
                                              size="sm"
                                              className="h-7 text-xs text-destructive border-destructive/30"
                                              onClick={() => handleCancelIRN(sale)}
                                              disabled={isCancellingIRN === sale.id}
                                            >
                                              {isCancellingIRN === sale.id ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <XCircle className="h-3 w-3 mr-1" />}
                                              Cancel IRN
                                            </Button>
                                          )}
                                          <Button
                                            variant="outline"
                                            size="sm"
                                            className="h-7 text-xs"
                                            onClick={() => handleDownloadEInvoicePDF(sale)}
                                            disabled={isDownloadingEInvoice === sale.id}
                                          >
                                            {isDownloadingEInvoice === sale.id ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <FileDown className="h-3 w-3 mr-1" />}
                                            Download E-Invoice
                                          </Button>
                                          {sale.einvoice_status === 'cancelled' && (
                                            <Badge variant="destructive" className="text-xs">IRN Cancelled</Badge>
                                          )}
                                        </>
                                      ) : (
                                        <>
                                          {sale.customers?.gst_number ? (
                                            <Button
                                              variant="outline"
                                              size="sm"
                                              className="h-7 text-xs"
                                              onClick={() => handleGenerateEInvoice(sale)}
                                              disabled={isGeneratingEInvoice === sale.id}
                                            >
                                              {isGeneratingEInvoice === sale.id ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <FileCheck className="h-3 w-3 mr-1" />}
                                              Generate E-Invoice
                                            </Button>
                                          ) : (
                                            <span className="text-xs text-muted-foreground italic">Customer GSTIN required for E-Invoice</span>
                                          )}
                                          {sale.einvoice_error && (
                                            sale.einvoice_error.toLowerCase().includes('success') ? (
                                              <span className="text-xs text-green-600 font-medium">✓ {sale.einvoice_error}</span>
                                            ) : (
                                              <span className="text-xs text-destructive">Last error: {sale.einvoice_error}</span>
                                            )
                                          )}
                                        </>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </React.Fragment>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            )}

            {totalCount > 0 && (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-white px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="text-sm text-slate-500 tabular-nums">
                    Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, totalCount)} of {totalCount} sales
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-slate-500">Show:</span>
                    <Select value={itemsPerPage.toString()} onValueChange={handlePageSizeChange}>
                      <SelectTrigger className="w-20 h-9 text-sm border-slate-200">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-popover z-50">
                        <SelectItem value="10">10</SelectItem>
                        <SelectItem value="25">25</SelectItem>
                        <SelectItem value="50">50</SelectItem>
                        <SelectItem value="100">100</SelectItem>
                        <SelectItem value="200">200</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handlePreviousPage}
                    disabled={currentPage === 1}
                    className="h-9 text-sm px-3 border-slate-200"
                  >
                    Previous
                  </Button>
                  <span className="text-sm text-slate-600 font-medium tabular-nums px-1">
                    Page {currentPage} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleNextPage}
                    disabled={currentPage === totalPages}
                    className="h-9 text-sm px-3 border-slate-200"
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
      )}

      {/* Edit history: who changed the bill (items, qty, price, discount, customer), payments, points */}
      <InvoiceHistoryDialog
        open={!!historySaleId}
        onOpenChange={(o) => { if (!o) setHistorySaleId(null); }}
        saleId={historySaleId}
        organizationId={currentOrganization?.id}
      />

      {/* Print Preview Dialog */}
      {previewSale && (
        <PrintPreviewDialog
          open={showPreviewDialog}
          onOpenChange={setShowPreviewDialog}
          defaultFormat={posInvoiceWrapperFormat}
          thermalPaper={posThermalPaper}
          renderInvoice={(format) => (
            previewHydrating ? (
              <div data-invoice-loading className="p-6 text-sm text-muted-foreground">Loading preview…</div>
            ) : (
            <InvoiceWrapper
              customerId={previewSale.customer_id ?? null}
              format={format}
              billNo={previewSale.sale_number}
              date={new Date(previewSale.sale_date)}
              customerName={previewSale.customer_name}
              customerAddress={previewSale.customer_address || previewCustomerData?.address || ''}
              customerMobile={previewSale.customer_phone || ''}
              customerGSTIN={previewCustomerData?.gst_number || ''}
              customerTransportDetails={previewCustomerData?.transport_details || ''}
              pointsBalance={previewSale.customer_id ? Number(previewCustomerData?.points_balance ?? 0) : undefined}
              template={posInvoiceTemplate}
              thermalPaper={posThermalPaper}
              items={(saleItems[previewSale.id] || []).map((item, index) => ({
                sr: index + 1,
                particulars: item.product_name,
                productId: item.product_id,
                itemNotes: item.item_notes || '',
                productNameOnly:
                  (item.product_name || "").split("-")[0]?.trim() || item.product_name || "",
                size: item.size,
                barcode: item.barcode || '',
                hsn: item.hsn_code || '',
                sp: Number(item.unit_price || 0),
                mrp: Math.max(Number(item.mrp || 0), Number(item.unit_price || 0)),
                qty: item.quantity,
                rate: item.unit_price,
                total: item.line_total,
                gstPercent: item.gst_percent || 0,
                discountPercent: item.discount_percent || 0,
              }))}
              subTotal={previewSale.gross_amount}
              discount={previewSale.discount_amount + previewSale.flat_discount_amount}
              saleReturnAdjust={previewSale.sale_return_adjust || 0}
              grandTotal={saleBillFigures(previewSale).payable}
              billNetAmount={saleBillFigures(previewSale).billAmount}
              refundCash={saleRefundForReprint(previewSale, previewVoucherRefund)}
              roundOff={previewSale.round_off || 0}
              cashPaid={saleRowThermalTender(previewSale, Number(previewSale.advance_adjusted) || 0).cashPaid}
              upiPaid={saleRowThermalTender(previewSale, Number(previewSale.advance_adjusted) || 0).upiPaid}
              cardPaid={saleRowThermalTender(previewSale, Number(previewSale.advance_adjusted) || 0).cardPaid}
              creditPaid={saleRowThermalTender(previewSale, Number(previewSale.advance_adjusted) || 0).creditPaid}
              advanceAdjusted={Number(previewSale.advance_adjusted) || 0}
              previousBalance={previewAccount.previousBalance}
              unusedAdvance={previewAccount.unusedAdvance}
              paymentMethod={previewSale.payment_method}
              cashAmount={previewSale.cash_amount}
              cardAmount={previewSale.card_amount}
              upiAmount={previewSale.upi_amount}
              creditAmount={previewSale.credit_amount}
              financeAmount={Number(previewSale.finance_amount) || 0}
              paidAmount={getEffectivePaidAmountForDashboard(previewSale)}
              salesman={previewSale.salesman || ''}
              notes={previewSale.notes || ''}
              taxType={normalizeGstTaxType(
                previewSale.tax_type ?? resolvePosDefaultTaxType(saleSettings),
              )}
              financerDetails={previewFinancerDetails}
              printFirm={previewPrintFirm}
            />
            )
          )}
        />
      )}

      <DeleteBillReturnsDialog
        saleNumber={returnsBeforeDelete?.sale.sale_number ?? null}
        returns={returnsBeforeDelete?.returns ?? []}
        otherBills={returnsBeforeDelete?.otherBills ?? []}
        deleting={isDeletingReturns}
        onDeleteReturns={() => void handleDeleteReturnsBeforeBill()}
        onClose={() => setReturnsBeforeDelete(null)}
      />

      <AlertDialog open={!!saleToDelete} onOpenChange={() => { setSaleToDelete(null); setItemCountToDelete(null); setDeleteConfirmText(""); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {saleToDelete && isSaleInvoiceCancelled(saleToDelete) ? "Delete Cancelled Invoice" : "Delete Sale"}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-1">
                {returnsDeletedForBill.length > 0 && (
                  <p className="font-medium text-amber-700">
                    Sale return {returnsDeletedForBill.join(", ")} deleted. Now delete the invoice too: until then it
                    still shows that return as adjusted.
                  </p>
                )}
                <p>Are you sure you want to delete sale <strong>{saleToDelete?.sale_number}</strong>?</p>
                {saleToDelete && isSaleInvoiceCancelled(saleToDelete) ? (
                  <p>
                    This cancelled invoice will move to the Recycle Bin. After all cancelled bills using earlier
                    numbers are deleted, the next POS bill can reuse the lowest available number (e.g. POS/26-27/1).
                  </p>
                ) : itemCountToDelete !== null ? (
                  <p>This will reverse <strong>{itemCountToDelete} stock movement{itemCountToDelete !== 1 ? 's' : ''}</strong> across {itemCountToDelete} line item{itemCountToDelete !== 1 ? 's' : ''}.</p>
                ) : null}
                {requiresTypedPosDeleteConfirm(saleToDelete) && (
                  <p className="text-destructive font-medium">
                    This completed POS bill will not be auto-deleted. Type the invoice number to confirm a manual delete.
                  </p>
                )}
                <p className="text-muted-foreground text-sm">You can restore it from Recycle Bin unless permanently purged.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          {requiresTypedPosDeleteConfirm(saleToDelete) && (
            <div className="space-y-1.5">
              <Label htmlFor="pos-delete-confirm-number">Type {saleToDelete?.sale_number} to confirm</Label>
              <Input
                id="pos-delete-confirm-number"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                autoComplete="off"
                placeholder={saleToDelete?.sale_number || ""}
              />
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteSale}
              className="bg-destructive hover:bg-destructive/90"
              disabled={
                isDeleting ||
                (requiresTypedPosDeleteConfirm(saleToDelete) &&
                  !typedSaleNumberMatches(deleteConfirmText, saleToDelete?.sale_number))
              }
            >
              {isDeleting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={showBulkDeleteDialog}
        onOpenChange={(open) => {
          setShowBulkDeleteDialog(open);
          if (!open) setBulkDeleteConfirmText("");
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {selectedSales.size} Sale(s)</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-1">
                <p>Are you sure you want to delete <strong>{selectedSales.size}</strong> selected sale(s)? Stock quantities will be restored for all items.</p>
                {selectedSales.size >= 5 && (
                  <p className="text-destructive font-medium">⚠️ High Impact: Deleting {selectedSales.size} sales will reverse stock for many products.</p>
                )}
                {bulkDeleteNeedsTypedConfirm && (
                  <p className="text-destructive font-medium">
                    Selection includes completed POS bills. Type {POS_BULK_DELETE_CONFIRM_WORD} to confirm a manual delete (never automatic).
                  </p>
                )}
                <p className="text-destructive font-medium">This action cannot be undone.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          {bulkDeleteNeedsTypedConfirm && (
            <div className="space-y-1.5">
              <Label htmlFor="pos-bulk-delete-confirm">Type {POS_BULK_DELETE_CONFIRM_WORD} to confirm</Label>
              <Input
                id="pos-bulk-delete-confirm"
                value={bulkDeleteConfirmText}
                onChange={(e) => setBulkDeleteConfirmText(e.target.value)}
                autoComplete="off"
                placeholder={POS_BULK_DELETE_CONFIRM_WORD}
              />
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleBulkDelete} 
              className="bg-destructive hover:bg-destructive/90"
              disabled={
                isDeleting ||
                (bulkDeleteNeedsTypedConfirm && !typedBulkDeleteMatches(bulkDeleteConfirmText))
              }
            >
              {isDeleting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  Deleting...
                </>
              ) : (
                'Delete All'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showBulkCancelDialog} onOpenChange={setShowBulkCancelDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel {selectedSales.size} Sale(s)</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>Are you sure you want to cancel <strong>{selectedSales.size}</strong> selected sale(s)? Stock quantities will be restored for all items.</p>
                <p className="text-orange-600 font-medium">Cancelled bills remain in records for audit but are excluded from sales totals.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-2">
            <Label htmlFor="bulkCancelReason" className="text-sm font-medium">Reason (optional)</Label>
            <Textarea
              id="bulkCancelReason"
              value={bulkCancelReason}
              onChange={(e) => setBulkCancelReason(e.target.value)}
              placeholder="Enter reason for cancellation..."
              className="mt-1"
              rows={3}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBulkCancelling}>Back</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkCancel}
              className="bg-orange-600 hover:bg-orange-700"
              disabled={isBulkCancelling}
            >
              {isBulkCancelling ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  Cancelling...
                </>
              ) : (
                'Cancel All'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Hidden invoice for direct print — portaled to body so react-to-print iframe gets full content */}
      {typeof document !== "undefined" &&
        createPortal(
          <div
            className={`invoice-print-source-screen invoice-print-source${effectivePosBillFormat === "thermal" ? " thermal-print-page" : ""}${effectivePosBillFormat === "thermal" && posThermalPaper === "58mm" ? " thermal-paper-58" : ""}`}
            data-print-format={effectivePosBillFormat === "thermal" ? "thermal" : undefined}
            style={posPrintSourceStyle}
          >
            <div
              ref={invoicePrintRef}
              className="invoice-print-source"
              style={{ position: "relative" }}
            >
              {printData && (
                <InvoiceWrapper
                  customerId={printData.customerId ?? null}
                  billNo={printData.billNo}
            date={printData.date}
            customerName={printData.customerName}
            customerAddress={printData.customerAddress}
            customerMobile={printData.customerMobile}
            customerGSTIN={printData.customerGSTIN || ''}
            customerTransportDetails={printData.customerTransportDetails || ''}
            items={printData.items}
            subTotal={printData.subTotal}
            discount={printData.discount}
            saleReturnAdjust={printData.saleReturnAdjust}
            grandTotal={printData.grandTotal}
            billNetAmount={printData.billNetAmount}
            refundCash={printData.refundCash ?? 0}
            advanceAdjusted={printData.advanceAdjusted ?? 0}
            financeAmount={printData.financeAmount ?? 0}
            roundOff={printData.roundOff}
            cashPaid={printData.cashPaid}
            upiPaid={printData.upiPaid}
            cardPaid={printData.cardPaid}
            creditPaid={printData.creditPaid}
            paymentMethod={printData.paymentMethod}
            cashAmount={printData.cashAmount}
            cardAmount={printData.cardAmount}
            upiAmount={printData.upiAmount}
            creditAmount={printData.creditAmount}
            paidAmount={printData.paidAmount}
            previousBalance={printData.previousBalance}
            unusedAdvance={printData.unusedAdvance ?? 0}
            salesman={printData.salesman || ''}
            notes={printData.notes || ''}
            pointsBalance={printData.pointsBalance}
            taxType={normalizeGstTaxType(
              printData.taxType ?? resolvePosDefaultTaxType(saleSettings),
            )}
            financerDetails={printData.financerDetails || null}
            printFirm={printData.printFirm ?? null}
                  format={posInvoiceWrapperFormat}
                  template={printData.wappConnectTemplate ?? posInvoiceTemplate}
                  thermalPaper={posThermalPaper}
                />
              )}
            </div>
          </div>,
          document.body,
        )}

      {/* Payment Recording Dialog */}
      <Dialog open={showPaymentDialog} onOpenChange={setShowPaymentDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{selectedSaleForPayment?.is_cod ? "Collect Cash on Delivery payment" : "Record Payment"}</DialogTitle>
            <DialogDescription>
              Record payment for POS Sale {selectedSaleForPayment?.sale_number}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Customer:</span>
                <span className="font-medium">{selectedSaleForPayment?.customer_name?.toUpperCase()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Invoice Amount:</span>
                <span className="font-medium">₹{Math.round(selectedSaleForPayment?.net_amount || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Already Paid:</span>
                <span className="font-medium">₹{Math.round(selectedSaleForPayment ? getEffectivePaidAmountForDashboard(selectedSaleForPayment) : 0).toLocaleString('en-IN')}</span>
              </div>
              {(selectedSaleForPayment?.sale_return_adjust || 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">CN Adjusted:</span>
                  <span className="font-medium">₹{Math.round(selectedSaleForPayment.sale_return_adjust).toLocaleString('en-IN')}</span>
                </div>
              )}
              <div className="flex justify-between font-semibold border-t pt-1">
                <span>Pending:</span>
                <span className={((selectedSaleForPayment?.net_amount || 0) - (selectedSaleForPayment ? getEffectivePaidAmountForDashboard(selectedSaleForPayment) : 0) - (selectedSaleForPayment?.sale_return_adjust || 0)) < 0 ? "text-emerald-600" : "text-destructive"}>
                  ₹{Math.round((selectedSaleForPayment?.net_amount || 0) - (selectedSaleForPayment ? getEffectivePaidAmountForDashboard(selectedSaleForPayment) : 0) - (selectedSaleForPayment?.sale_return_adjust || 0)).toLocaleString('en-IN')}
                </span>
              </div>
            </div>
            <div>
              <Label>Payment Amount *</Label>
              <Input
                type="number"
                value={paidAmount}
                onChange={(e) => {
                  setPaidAmount(e.target.value);
                  // Untouched mix follows the amount (all in cash until split).
                  if (paymentMode === MIX_RECEIPT_METHOD && mixTouched.size === 0) {
                    setMixAmounts({ ...EMPTY_MIX_RECEIPT_AMOUNTS, cash: e.target.value });
                  }
                }}
                placeholder="Enter amount"
                step="0.01"
              />
            </div>
            {/* Date + mode share one row so the Mix boxes fit without growing the dialog. */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Payment Date *</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="w-full justify-start">
                      {format(paymentDate, 'dd/MM/yyyy')}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={paymentDate}
                      onSelect={(date) => date && setPaymentDate(date)}
                    />
                  </PopoverContent>
                </Popover>
              </div>
              <div>
                <Label>Payment Mode *</Label>
                <Select
                  value={paymentMode}
                  onValueChange={(value) => {
                    setPaymentMode(value);
                    if (value === MIX_RECEIPT_METHOD) {
                      setMixAmounts({ ...EMPTY_MIX_RECEIPT_AMOUNTS, cash: paidAmount });
                      setMixTouched(new Set());
                    }
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                    <SelectItem value="card">Card</SelectItem>
                    <SelectItem value="cheque">Cheque</SelectItem>
                    <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                    <SelectItem value={MIX_RECEIPT_METHOD}>Mix (Cash + UPI …)</SelectItem>
                    {advanceBalance > 0 && (
                      <SelectItem value="advance">
                        Advance (₹{Math.round(advanceBalance).toLocaleString('en-IN')})
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {paymentMode === "cheque" && (
              <ChequeDetailsInputs
                chequeNumber={paymentChequeNumber}
                chequeDate={paymentChequeDate}
                onChequeNumberChange={setPaymentChequeNumber}
                onChequeDateChange={setPaymentChequeDate}
              />
            )}
            {paymentMode === MIX_RECEIPT_METHOD && (
              <MixReceiptInputs
                amounts={mixAmounts}
                target={parseFloat(paidAmount) || 0}
                onEdit={(method, raw) => {
                  setMixAmounts((prev) =>
                    applyMixAmountEdit(prev, mixTouched, method, raw, parseFloat(paidAmount) || 0),
                  );
                  setMixTouched((prev) => new Set(prev).add(method));
                }}
              />
            )}
            <div>
              <Label>Narration</Label>
              <Textarea
                value={paymentNarration}
                onChange={(e) => setPaymentNarration(e.target.value)}
                placeholder="Optional notes..."
                rows={paymentMode === MIX_RECEIPT_METHOD ? 1 : 2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowPaymentDialog(false)}>
              Cancel
            </Button>
            <Button onClick={handleRecordPayment} disabled={isRecordingPayment}>
              {isRecordingPayment && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Record Payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Payment Receipt Dialog */}
      <Dialog open={showReceiptDialog} onOpenChange={setShowReceiptDialog}>
        <DialogContent className={receiptDialogClassName}>
          <DialogHeader>
            <DialogTitle>Payment Receipt</DialogTitle>
            <DialogDescription>
              Payment recorded successfully. Print or send via WhatsApp
            </DialogDescription>
          </DialogHeader>
          
          <div className="hidden">
            <PaymentReceiptPrint ref={receiptRef} receiptData={receiptData} />
          </div>
          
          <div className={PAYMENT_RECEIPT_DIALOG_BODY_CLASS}>
            <PaymentReceiptPrint receiptData={receiptData} preview />
          </div>

          <DialogFooter className={PAYMENT_RECEIPT_DIALOG_FOOTER_CLASS}>
            <Button variant="outline" onClick={() => setShowReceiptDialog(false)}>
              Close
            </Button>
            <Button variant="outline" onClick={handlePrintReceipt}>
              <Printer className="h-4 w-4 mr-2" />
              Print Receipt
            </Button>
            <Button onClick={handleSendReceiptWhatsApp}>
              <Send className="h-4 w-4 mr-2" />
              Send via WhatsApp
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Hidden E-Invoice Print Component for PDF Generation */}
      {eInvoiceToPrint && (
        <div style={{ position: 'fixed', left: '-9999px', top: 0, opacity: 0, pointerEvents: 'none', zIndex: -9999 }}>
          <EInvoicePrint
            ref={eInvoicePrintRef}
            invoice={eInvoiceToPrint}
            settings={{
              company_name: settings?.business_name || currentOrganization?.name || '',
              company_address: settings?.address || '',
              company_phone: settings?.mobile_number || '',
              company_email: settings?.email_id || '',
              gst_number: settings?.gst_number || '',
              logo_url: (settings as any)?.logo_url || '',
            }}
          />
        </div>
      )}

      <SettleCustomerAccountDialog
        open={showSettleDialog}
        onOpenChange={setShowSettleDialog}
        customerId={settleCustomerId}
        customerName={settleCustomerName}
        organizationId={currentOrganization?.id || ""}
        onSuccess={() => {
          setShowSettleDialog(false);
          refreshPosDashboard();
          queryClient.invalidateQueries({ queryKey: ["sales-invoices"] });
          queryClient.invalidateQueries({ queryKey: ["customer-balance"] });
        }}
      />

      {isDesktop && (
        <DesktopContextMenu
          isOpen={rowContextMenu.isOpen}
          position={rowContextMenu.position}
          items={rowContextMenu.contextData ? getSaleContextMenuItems(rowContextMenu.contextData) : []}
          onClose={rowContextMenu.closeMenu}
        />
      )}
    </>
  );
};

export default POSDashboard;
