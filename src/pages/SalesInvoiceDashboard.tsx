import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { CodStatusChip, useCodPendingSummary } from "@/components/CodStatusChip";
import { isCashOnDeliveryEnabled } from "@/utils/cashOnDelivery";
import { isExportSupply, saleSupplyShortLabel, type SaleB2BDetails } from "@/utils/industrialMode";
import { useIndustrialMode } from "@/hooks/useIndustrialMode";
import { useEwayBillOn } from "@/hooks/useEwayBillOn";
import { useSaleSupplyTypes } from "@/hooks/useSaleSupplyTypes";
import { invokeSaleEInvoice } from "@/utils/saleEInvoiceRoute";
import { isWappConnectSendProvider } from "@/constants/whatsappSendProvider";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSettings } from "@/hooks/useSettings";
import { STALE_DASHBOARD_TAB_RETURN, STALE_SETTINGS } from "@/lib/queryStaleTimes";
import { DASHBOARD_KPI_QUERY_OPTIONS, DASHBOARD_TAB_RETURN_QUERY_OPTIONS } from "@/lib/dashboardQueryOptions";
import { supabase } from "@/integrations/supabase/client";
import { deleteLedgerEntries } from "@/lib/customerLedger";
import { isStatementTimeout, statementTimeoutMessage } from "@/utils/statementTimeout";
import { isMissingQueryFnError } from "@/utils/refetchQueriesWithFn";
import {
  deleteJournalEntryByReference,
  recordCustomerAdvanceApplicationJournalEntry,
  recordCustomerCreditNoteApplicationJournalEntry,
  recordCustomerReceiptJournalEntry,
} from "@/utils/accounting/journalService";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { reverseCustomerAdvanceFifo } from "@/utils/reverseCustomerAdvanceFifo";
import {
  diagnoseExcessAdvanceForCustomer,
  releaseExcessAdvanceForCustomer,
} from "@/utils/releaseExcessAdvanceSettlement";
import { resolveCnAdjustDateForSale } from "@/utils/customerAuditBundle";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { dcViewKeyParts, saleLineInDcView } from "@/utils/dcView";
import { useAuth } from "@/contexts/AuthContext";
import { DashboardStatTile, type DashboardStatTone } from "@/components/dashboard/DashboardStatTile";
import { Card, CardHeader, CardContent, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { ReportSkeleton, TableSkeleton } from "@/components/ui/skeletons";
import { LoadingButton } from "@/components/ui/loading-button";
import { SkeletonKpiCards } from "@/components/skeletons/SkeletonKpiCards";
import { SkeletonMobileListRows, SkeletonTableRows } from "@/components/skeletons/SkeletonTableRows";
import { SALES_INVOICE_TABLE_SKELETON_COLUMNS } from "@/components/skeletons/dashboardSkeletonPresets";
import { QuietRefreshBar, useQuietRefreshActive } from "@/components/QuietRefreshBar";

import { Search, Printer, Edit, ChevronDown, ChevronUp, Trash2, Loader2, MessageCircle, Link2, Settings2, Package, IndianRupee, Send, FileText, TrendingUp, CheckCircle2, Clock, CalendarIcon, Download, Percent, Zap, FileDown, Lock, X, Plus, RefreshCw, Copy, Ban, Eye, MoreHorizontal, FileSpreadsheet, User, Phone, AlertTriangle, Receipt, Truck, Star } from "lucide-react";
import { openReviewLinkOnWhatsApp } from "@/lib/productReviews";
import type * as XLSXType from "xlsx";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { captureElementToPdfBase64 } from "@/utils/captureInvoicePdf";
import { captureElementToPdfBlob } from "@/utils/invoiceElementToPdf";
import { resendSaleInvoiceWhatsApp } from "@/utils/resendSaleInvoiceWhatsApp";
import { createCustomerPageLinkForWhatsApp } from "@/utils/customerPageLink";
import { deliverPdfBlob, shouldUseMobileDocumentDelivery } from "@/utils/mobileDocumentDelivery";
import { useIsNativeApp } from "@/hooks/useNativeApp";
import type html2canvasType from "html2canvas";
import type jsPDFType from "jspdf";
/** Lazily loaded on export — keeps jsPDF/html2canvas off this page's initial chunk. */
let jsPdfPromise: Promise<typeof jsPDFType> | null = null;
const loadJsPdf = (): Promise<typeof jsPDFType> =>
  (jsPdfPromise ??= import("jspdf").then((m) => m.default));
let html2canvasPromise: Promise<typeof html2canvasType> | null = null;
const loadHtml2Canvas = (): Promise<typeof html2canvasType> =>
  (html2canvasPromise ??= import("html2canvas").then((m) => m.default));

import { format, startOfDay, endOfDay, startOfMonth, endOfMonth, startOfYear, endOfYear, startOfWeek, endOfWeek, subDays } from "date-fns";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useSearchParams, useLocation } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { InvoiceWrapper } from "@/components/InvoiceWrapper";
import { PrintPreviewDialog } from "@/components/PrintPreviewDialog";
import { PrintFormatPickerDialog } from "@/components/print/PrintFormatPickerDialog";
import { getPrintFormatChoices } from "@/utils/invoicePrintFormatChoice";
import { EInvoicePrint } from "@/components/EInvoicePrint";
import { SaleEwayBillDialog } from "@/components/ewaybill/SaleEwayBillDialog";
import { EwayBillAlertStrip } from "@/components/ewaybill/EwayBillAlertStrip";
import { useSaleEwayBills } from "@/hooks/useSaleEwayBills";
import { EWB_VALUE_LIMIT, formatEwbNo, formatIstDateTime } from "@/utils/ewayBill";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import {
  resolveSaleBillFormat,
  resolveSaleInvoiceTemplate,
  toInvoiceWrapperFormat,
  resolvePosThermalPaper,
  posThermalPageCss,
  getKrishnaA5HorizontalPrintPageStyle,
  isA4LandscapeInvoiceTemplate,
  isA5PortraitInvoiceTemplate,
  type PosBillFormat,
} from "@/utils/invoicePrintFormat";
import { resolveWappConnectPdfInvoiceTemplate } from "@/utils/resolveWappConnectPdfInvoiceTemplate";
import {
  getThermalReceiptPageStyleFragment,
  appendInvoicePrintVisibilityCss,
  INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS,
} from "@/utils/thermalReceiptPrintDocument";
import { buildPublicInvoiceViewUrl } from "@/utils/publicInvoiceLink";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import { Calendar } from "@/components/ui/calendar";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useWhatsAppTemplates } from "@/hooks/useWhatsAppTemplates";
import { PaymentReceiptPrint, usePaymentReceiptDialogClassName } from "@/components/PaymentReceiptPrint";
import {
  getPaymentReceiptPrintPageStyle,
  PAYMENT_RECEIPT_DIALOG_BODY_CLASS,
  PAYMENT_RECEIPT_DIALOG_FOOTER_CLASS,
} from "@/utils/paymentReceiptPrintConfig";
import { mapSaleFinancerDetailsForInvoice } from "@/utils/saleFinancerDetailsForInvoice";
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
import { useDashboardColumnSettings } from "@/hooks/useDashboardColumnSettings";
import { isDuplicateInvoiceEnabled } from "@/lib/saleDuplicateInvoice";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { useWhatsAppAPI } from "@/hooks/useWhatsAppAPI";
import { useOpenCustomerAccount } from "@/hooks/useOpenCustomerAccount";
import { InvoiceHistoryDialog } from "@/components/InvoiceHistoryDialog";
import { useSoftDelete } from "@/hooks/useSoftDelete";
import { useDraftSave } from "@/hooks/useDraftSave";
import { useCustomerAdvances } from "@/hooks/useCustomerAdvances";
import { InvoiceDashboardBulkBar } from "@/components/sales-invoice-dashboard/InvoiceDashboardBulkBar";
import {
  invoiceOutstandingAmount,
  saleReturnAdjustAmount,
  recordInvoiceFullCashPayment,
} from "@/utils/recordInvoiceDashboardCashPayment";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useEntryOwnership } from "@/hooks/useEntryOwnership";
import { formatDistanceToNow } from "date-fns";
import { useContextMenu, useIsDesktop } from "@/hooks/useContextMenu";
import { DesktopContextMenu, PageContextMenu, ContextMenuItem } from "@/components/DesktopContextMenu";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobilePageHeader } from "@/components/mobile/MobilePageHeader";
import { MobileStatStrip } from "@/components/mobile/MobileStatStrip";
import { MobilePeriodChips } from "@/components/mobile/MobilePeriodChips";
import { cn } from "@/lib/utils";
import { useTabCacheLayout } from "@/contexts/TabCacheLayoutContext";
import { useSharedAppShell } from "@/contexts/SharedAppShellContext";
import { mergeActivityNavigationState } from "@/lib/activityCenterNavigation";
import { onWheelScrollContainer } from "@/lib/scrollWheel";
import { waitForPrintReady } from "@/utils/printReady";
import { appPrint, isElectron } from "@/utils/appPrint";
import { extractInvoiceHTML } from "@/utils/directInvoicePrint";
import {
  BULK_INVOICE_PRINT_PAGE_CLASS,
  BULK_INVOICE_PRINT_ROOT_CLASS,
  buildBulkInvoicePrintCss,
  injectCssIntoHtmlDocument,
} from "@/utils/bulkInvoicePrint";
import { loadBulkPrintInvoices } from "@/lib/data/bulkInvoicePrintData";
import { autoSendPaymentReceiptWhatsApp, chequeDescriptionSuffix, whatsappPaymentReceiptDiscountLines, whatsappPaymentReceiptPaymentDetailLines } from "@/utils/paymentReceiptWhatsApp";
import { ChequeDetailsInputs } from "@/components/payments/ChequeDetailsInputs";
import {
  applyCreditNoteFifoToSale,
  createReceiptVoucher,
  consumeAdvanceFIFO,
  getAvailableCN,
  type CnFifoVoucherChunk,
} from "@/utils/saleSettlement";
import { fetchCustomerFinancialSnapshot, snapshotBillsDueAndAdvance } from "@/utils/customerFinancialSnapshot";
import { applyRecomputedSalePaymentState } from "@/utils/recomputeSalePaymentState";
import { assertCustomerPaymentWithinOutstandingCap } from "@/utils/invoiceOverpaymentGuard";
import {
  fetchInvoiceDashboardPage,
  fetchInvoiceDashboardStats,
  fetchInvoiceDashboardReconciledPendingAmount,
  INVOICE_DASHBOARD_RECONCILE_PENDING_MAX_ROWS,
  fetchInvoiceDashboardExportRows,
  formatInvoiceDashboardPaymentStatusLabel,
  getInvoiceDashboardDisplayStatus,
  invoiceDashboardReconcileSourceKey,
  patchInvoiceDashboardDeliveryStatus,
  patchInvoiceDashboardPaymentFields,
  reconcileInvoiceDashboardRows,
  refetchInvoiceDashboardQueries,
  resolveInvoiceDashboardDisplayRows,
  syncVisibleInvoiceStaleFields,
} from "@/utils/invoiceDashboardData";
import { isSaleInvoiceCancelled } from "@/utils/saleInvoiceStatus";
import { buildSalesExportRow, fetchSalesExportExtras, salesExportTotalRow } from "@/utils/salesInvoiceExport";
import type { SaleSettingsTaxDefaults } from "@/utils/gstRegisterUtils";
import { invalidateAfterCustomerPaymentMutation } from "@/utils/invalidateDashboardQueries";
import { patchPosDashboardSalePayment } from "@/utils/posDashboardSales";
import { invalidateSalesQueriesNow } from "@/utils/deferredSalesInvalidation";
import { formatCnApplyError } from "@/utils/saleReturnCnBalance";
import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import {
  isDashboardFilterRestoring,
  restoreDashboardFilters,
} from "@/lib/dashboardFilterPersistence";
import { ResetPersistedFiltersButton } from "@/components/ResetPersistedFiltersButton";
import { ReceivingBankAccountPicker } from "@/components/accounts/ReceivingBankAccountPicker";
import { useOrganizationBankAccounts } from "@/hooks/useOrganizationBankAccounts";
import {
  appendReceivingBankToDescription,
  paymentMethodNeedsReceivingBank,
  validateReceivingBankForSave,
} from "@/utils/organizationBankAccounts";
import { useShopMembers, useShopUsers } from "@/lib/data/shopUsers";
import { rollbackStep } from "@/lib/rollbackStep";

const safeErrorString = (val: any): string => {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'object') {
    return val.ErrorMessage || val.message || val.error || JSON.stringify(val);
  }
  return String(val);
};

/** Header amount but no qty on file — usually missing or soft-deleted sale_items. */
const invoiceLikelyMissingLines = (inv: { net_amount?: number; total_qty?: number }) =>
  Number(inv.net_amount || 0) > 0 && Number(inv.total_qty || 0) === 0;

/** Inclusive calendar-day bounds for sale_date (avoids UTC midnight cutting off same-day invoices). */
function salesDashboardSaleDateFilterBounds(startYmd: string | null, endYmd: string | null) {
  if (!startYmd && !endYmd) return { start: null as string | null, end: null as string | null };
  return {
    start: startYmd ? `${startYmd}T00:00:00` : null,
    end: endYmd ? `${endYmd}T23:59:59.999` : null,
  };
}

interface ColumnSettings {
  [key: string]: boolean;
  phone: boolean;
  status: boolean;
  deliveryColumn: boolean;
  packedBy: boolean;
  whatsappActions: boolean;
  copyLinkIcon: boolean;
  print: boolean;
  download: boolean;
  modify: boolean;
  delete: boolean;
}

const defaultColumnSettings: ColumnSettings = {
  phone: true,  // Visible by default
  status: true,
  // Delivery and Packed by: hidden by default for every shop (Tausif, 18 Dec 2026). New key
  // "deliveryColumn" so a shop's older saved "delivery: on" no longer shows it.
  deliveryColumn: false,
  packedBy: false,
  whatsappActions: false,
  // Hidden by default; turn on from Column Settings. New key so older saved "on" values don't apply.
  copyLinkIcon: false,
  print: true,
  download: true,
  modify: true,
  delete: true,
};


/** Layouts Sales → Dispatch may ask for when it opens a bill's Print Preview. */
const DISPATCH_PRINT_TEMPLATES = new Set(['wholesale-size-a4-landscape', 'wholesale-size-a4']);

export default function SalesInvoiceDashboard() {
  const { toast } = useToast();
  const { orgNavigate: navigate, orgSlug } = useOrgNavigation();
  const { user, session } = useAuth();
  const { currentOrganization, organizationRole } = useOrganization();
  const { hideDc, onlyDc } = useDcVisibility();
  const { accounts: bankAccounts } = useOrganizationBankAccounts(currentOrganization?.id ?? "");
  const { hasSpecialPermission } = useUserPermissions();
  const { formatMessage } = useWhatsAppTemplates();
  const { sendWhatsApp, copyInvoiceLink } = useWhatsAppSend();
  const { settings: whatsAppAPISettings, sendMessageAsync, isSending: isSendingWhatsAppAPI } = useWhatsAppAPI();
  const queryClient = useQueryClient();
  const refreshInvoiceDashboard = useCallback(() => {
    if (!currentOrganization?.id) return;
    void refetchInvoiceDashboardQueries(queryClient, currentOrganization.id);
  }, [queryClient, currentOrganization?.id]);
  const isMobile = useIsMobile();
  const isNativeApp = useIsNativeApp();
  const inTabCache = useTabCacheLayout();
  const sharedShell = useSharedAppShell();
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loadedItems, setLoadedItems] = useState<Record<string, any[]>>({});
  /** Brand / style / colour of products on expanded bills (the item columns read these). */
  const [productsById, setProductsById] = useState<Record<string, { brand?: string | null; style?: string | null; color?: string | null }>>({});
  const productsByIdRef = useRef(productsById);
  productsByIdRef.current = productsById;
  const loadedItemsRef = useRef<Record<string, any[]>>({});
  const [deliveryFilter, setDeliveryFilter] = useState<string>("all");
  /** KPI strip visibility — default expanded; persisted per browser. */
  const [kpiStripExpanded, setKpiStripExpanded] = useState(() => {
    try {
      const v = localStorage.getItem("ezzy_sales_invoice_kpi_expanded");
      return v === null ? true : v === "1";
    } catch {
      return true;
    }
  });
  const toggleKpiStrip = useCallback(() => {
    setKpiStripExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("ezzy_sales_invoice_kpi_expanded", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
  const [periodFilter, setPeriodFilter] = useState<string>("weekly");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<string[]>([]);
  // "COD to collect" bar: show only Cash on Delivery bills (sales.is_cod, SQL 234).
  const [codOnly, setCodOnly] = useState(false);
  const [shopFilter, setShopFilter] = useState<string>("all");
  const [userFilter, setUserFilter] = useState<string>("__pending__");

  // Org members (one quick table read) pick the default billing-user filter, so the invoice
  // list does not wait on the slower get-users call; emails label the filter. Both lists are
  // shared with the other screens (src/lib/data/shopUsers.ts).
  const { data: orgMembers, isFetched: orgMembersFetched } = useShopMembers();
  const { data: orgUsers = [] } = useShopUsers();

  // Creator-scoped Modify/Delete (multi-user invoice protection)
  const { canModify: canModifyEntry } = useEntryOwnership();
  const invoiceCreatorLabel = useCallback(
    (createdBy?: string | null) => {
      if (!createdBy) return undefined;
      const u: any = (orgUsers || []).find((x: any) => x?.id === createdBy);
      const email = u?.email as string | undefined;
      if (!email) return undefined;
      return email.split("@")[0] || email;
    },
    [orgUsers],
  );

  // Default userFilter: admins (and mobile) see all users; non-admins default to themselves.
  // Decided from organization_members, not get-users, so the list loads once with the
  // right filter instead of loading "all" first and reloading when get-users returns.
  useEffect(() => {
    const pending = !userFilter || userFilter === "__pending__";
    if (!pending) return;
    if (isMobile || organizationRole === "admin") {
      setUserFilter("all");
      return;
    }
    if (orgMembers && orgMembers.length > 0 && user?.id) {
      const me = orgMembers.find((m) => m.user_id === user.id);
      if (orgMembers.length === 1 || !me || me.role === "admin") {
        setUserFilter("all");
      } else {
        setUserFilter(user.id);
      }
    } else if (orgMembersFetched) {
      setUserFilter("all");
    }
  }, [userFilter, orgMembers, orgMembersFetched, user?.id, isMobile, organizationRole]);

  const [startDate, setStartDate] = useState<Date | undefined>(undefined);
  const [endDate, setEndDate] = useState<Date | undefined>(undefined);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [selectedInvoices, setSelectedInvoices] = useState<Set<string>>(new Set());
  const [bulkBusyAction, setBulkBusyAction] = useState<string | null>(null);
  const [bulkProgressLabel, setBulkProgressLabel] = useState<string | null>(null);
  const [showBulkMarkPaidDialog, setShowBulkMarkPaidDialog] = useState(false);
  const [isBulkMarkingPaid, setIsBulkMarkingPaid] = useState(false);
  /** Holds clones of every selected invoice so bulk Print is one print job. */
  const bulkPrintRef = useRef<HTMLDivElement>(null);
  const [invoiceToDelete, setInvoiceToDelete] = useState<any>(null);
  const [itemCountToDelete, setItemCountToDelete] = useState<number | null>(null);
  const [showBulkDeleteDialog, setShowBulkDeleteDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
   // Cancel invoice state
   const [invoiceToCancel, setInvoiceToCancel] = useState<any>(null);
   const [cancelReason, setCancelReason] = useState('');
   const [isCancelling, setIsCancelling] = useState(false);
   // Bulk cancel state
   const [showBulkCancelDialog, setShowBulkCancelDialog] = useState(false);
   const [bulkCancelReason, setBulkCancelReason] = useState('');
   const [isBulkCancelling, setIsBulkCancelling] = useState(false);
   // Hard delete state
   const [invoiceToHardDelete, setInvoiceToHardDelete] = useState<any>(null);
   const [isHardDeleting, setIsHardDeleting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(100);

  const invoiceFilterSnapshot = useMemo(
    () => ({
      searchQuery,
      // "All Time" is not remembered: a shop that picked it once kept searching
      // every year of bills (avg 450 ms, 77k calls, 8 Nov 2026). Reopen on 7 days.
      periodFilter: periodFilter === "all" ? "weekly" : periodFilter,
      paymentStatusFilter,
      deliveryFilter,
      shopFilter,
      userFilter: userFilter === "__pending__" ? undefined : userFilter,
      // Absolute dates only for custom — relative periods recompute from today.
      startDate: periodFilter === "custom" ? startDate : undefined,
      endDate: periodFilter === "custom" ? endDate : undefined,
      currentPage,
      itemsPerPage,
    }),
    [
      searchQuery,
      periodFilter,
      paymentStatusFilter,
      deliveryFilter,
      shopFilter,
      userFilter,
      startDate,
      endDate,
      currentPage,
      itemsPerPage,
    ],
  );

  const { clearPersistedFilters } = useDashboardFilterPersistence(
    "sales-invoice-dashboard",
    currentOrganization?.id,
    invoiceFilterSnapshot,
    (saved) => {
      // Older saves may still hold "all"; open those on last 7 days too.
      const restored = saved.periodFilter === "all" ? { ...saved, periodFilter: "weekly" } : saved;
      restoreDashboardFilters(restored, {
        strings: [
          ["searchQuery", setSearchQuery],
          ["periodFilter", setPeriodFilter],
          ["deliveryFilter", setDeliveryFilter],
          ["shopFilter", setShopFilter],
          ["userFilter", setUserFilter],
        ],
        stringArrays: [["paymentStatusFilter", setPaymentStatusFilter]],
        optionalDates: [
          ["startDate", setStartDate],
          ["endDate", setEndDate],
        ],
        numbers: [
          ["currentPage", setCurrentPage],
          ["itemsPerPage", setItemsPerPage],
        ],
      });
    },
  );

  const salesFiltersDirty =
    searchQuery !== "" ||
    periodFilter !== "weekly" ||
    paymentStatusFilter.length > 0 ||
    codOnly ||
    deliveryFilter !== "all" ||
    shopFilter !== "all" ||
    (userFilter !== "__pending__" && userFilter !== "all" && userFilter !== "") ||
    startDate != null ||
    endDate != null;

  const resetSalesFilters = () => {
    setSearchQuery("");
    setPeriodFilter("weekly");
    setPaymentStatusFilter([]);
    setCodOnly(false);
    setDeliveryFilter("all");
    setShopFilter("all");
    setUserFilter("all");
    setStartDate(undefined);
    setEndDate(undefined);
    setCurrentPage(1);
    clearPersistedFilters();
  };

  const [invoiceToPrint, setInvoiceToPrint] = useState<any>(null);
  const [wappConnectCaptureTemplate, setWappConnectCaptureTemplate] = useState<string | null>(null);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  // Print Preview opened from Sales → Dispatch "Print Invoice": that bill in a chosen layout
  // (A4 landscape size-wise, with its cartons / bundles / transport) instead of the shop's own.
  const [previewTemplateOverride, setPreviewTemplateOverride] = useState<string | null>(null);
  /** Bill waiting for a Landscape / Portrait pick (Settings → Sale → Choose format when printing). */
  const [formatPickInvoice, setFormatPickInvoice] = useState<any>(null);
  /** Layout picked there: the hidden print copy and @page use it, then it prints directly. */
  const [directPrintTemplate, setDirectPrintTemplate] = useState<string | null>(null);
  const [previewHydrating, setPreviewHydrating] = useState(false);
  const [billFormat, setBillFormat] = useState<'a4' | 'a5' | 'a5-horizontal' | 'thermal' | null>(null);
  const [invoiceTemplate, setInvoiceTemplate] = useState<string>('professional');
  const printRef = useRef<HTMLDivElement>(null);
  
  // Delivery status update dialog state
  const [showStatusDialog, setShowStatusDialog] = useState(false);
  const [selectedInvoiceForStatus, setSelectedInvoiceForStatus] = useState<any>(null);
  const [newDeliveryStatus, setNewDeliveryStatus] = useState<string>("");
  const [statusDate, setStatusDate] = useState<Date>(new Date());
  const [statusNarration, setStatusNarration] = useState("");
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [deliveryHistory, setDeliveryHistory] = useState<Record<string, any[]>>({});
  
  const { columnSettings, updateColumnSetting } = useDashboardColumnSettings(
    "sales_invoice_dashboard",
    defaultColumnSettings
  );

  /** Full column count must match header/body rows or colspan breaks table alignment (incl. optional phone). */
  const invoiceTableColumnCount = useMemo(
    () =>
      9 +
      (columnSettings.phone ? 1 : 0) +
      (columnSettings.status ? 2 : 0) +
      (columnSettings.deliveryColumn ? 1 : 0) +
      (columnSettings.packedBy ? 1 : 0),
    [columnSettings.phone, columnSettings.status, columnSettings.deliveryColumn, columnSettings.packedBy]
  );

  /** Columns from checkbox through date (inclusive), before qty — for "Page total" label cell. */
  const invoiceTableColSpanBeforeQty = useMemo(
    () => 5 + (columnSettings.phone ? 1 : 0),
    [columnSettings.phone]
  );

  /** Scale column % widths to 100% so the grid fits one page without horizontal scroll. */
  const invoiceTableColWidths = useMemo(() => {
    const slots: { pct: number }[] = [
      { pct: 2 },
      { pct: 2 },
      { pct: 12.5 },
      { pct: 13.75 },
    ];
    if (columnSettings.phone) slots.push({ pct: 8 });
    slots.push({ pct: 7.25 }, { pct: 3.5 }, { pct: 4.5 }, { pct: 7 });
    if (columnSettings.status) slots.push({ pct: 6.5 }, { pct: 6.5 });
    if (columnSettings.deliveryColumn) slots.push({ pct: 5.5 });
    if (columnSettings.packedBy) slots.push({ pct: 7 });
    slots.push({ pct: columnSettings.whatsappActions ? 14 : 11 });
    const total = slots.reduce((sum, slot) => sum + slot.pct, 0);
    const scale = 100 / total;
    return slots.map((slot) => `${(slot.pct * scale).toFixed(2)}%`);
  }, [
    columnSettings.phone,
    columnSettings.status,
    columnSettings.deliveryColumn,
    columnSettings.packedBy,
    columnSettings.whatsappActions,
  ]);

  // Sale returns state
  const [saleReturns, setSaleReturns] = useState<Record<string, any[]>>({});

  // Payment recording state
  const [showPaymentDialog, setShowPaymentDialog] = useState(false);
  const [selectedInvoiceForPayment, setSelectedInvoiceForPayment] = useState<any>(null);
  const [paidAmount, setPaidAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState<Date>(new Date());
  const [paymentMode, setPaymentMode] = useState("cash");
  const [receivingBankAccountId, setReceivingBankAccountId] = useState<string | null>(null);
  const [paymentNarration, setPaymentNarration] = useState("");
  const [paymentChequeNumber, setPaymentChequeNumber] = useState("");
  const [paymentChequeDate, setPaymentChequeDate] = useState("");
  const [isRecordingPayment, setIsRecordingPayment] = useState(false);
  const recordingPaymentRef = useRef(false);
  const [advanceBalance, setAdvanceBalance] = useState<number>(0);
  const [advanceFromBookings, setAdvanceFromBookings] = useState<number>(0);
  const [lockedAdvanceReleasable, setLockedAdvanceReleasable] = useState<number>(0);
  const [isRepairingLockedAdvance, setIsRepairingLockedAdvance] = useState(false);
  const [isFetchingAdvance, setIsFetchingAdvance] = useState(false);
  const [availableCNBalance, setAvailableCNBalance] = useState<number>(0);
  const [isFetchingCN, setIsFetchingCN] = useState(false);
  // Receipt state
  const [showReceiptDialog, setShowReceiptDialog] = useState(false);
  const [receiptData, setReceiptData] = useState<any>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const receiptDialogClassName = usePaymentReceiptDialogClassName();
  const openCustomerAccount = useOpenCustomerAccount();

  // Invoice history dialog state
  const [showInvoiceHistory, setShowInvoiceHistory] = useState(false);
  const [selectedInvoiceForHistory, setSelectedInvoiceForHistory] = useState<{ id: string } | null>(null);
  
  // E-Invoice state
  const [isGeneratingEInvoice, setIsGeneratingEInvoice] = useState<string | null>(null);
  const [isDownloadingEInvoice, setIsDownloadingEInvoice] = useState<string | null>(null);
  const [isCancellingIRN, setIsCancellingIRN] = useState<string | null>(null);
  const [eInvoiceToPrint, setEInvoiceToPrint] = useState<any>(null);
  const eInvoicePrintRef = useRef<HTMLDivElement>(null);
  
  // Virtual scrolling ref
  const tableContainerRef = useRef<HTMLDivElement>(null);
  
  // Draft save hook
  const { hasDraft, draftData, deleteDraft, lastSaved } = useDraftSave('sale_invoice');
  // Draft rows include the blank grid rows; count only lines with a product.
  const draftFilledItemCount = Array.isArray(draftData?.lineItems)
    ? draftData.lineItems.filter((item: { productId?: string }) => item?.productId).length
    : 0;
  const { getAvailableAdvanceBalance, applyAdvance } = useCustomerAdvances(currentOrganization?.id || null);
  
  // Bulk advance adjust state

  // Context menu for desktop right-click
  const isDesktop = useIsDesktop();
  const rowContextMenu = useContextMenu<any>();
  const pageContextMenu = useContextMenu<void>();

  // Get context menu items for invoice row
  const getInvoiceContextMenuItems = (invoice: any): ContextMenuItem[] => {
    const cancelled = isSaleInvoiceCancelled(invoice);
    const isLocked = invoice.payment_status === 'completed';
    const ownership = canModifyEntry((invoice as any).created_by, invoiceCreatorLabel((invoice as any).created_by));
    const canModify = (hasSpecialPermission('modify_records') || !isLocked) && ownership.allowed;
    const canDelete = hasSpecialPermission('delete_records') && ownership.allowed;
    const canCancelInvoice = hasSpecialPermission('cancel_invoice');
    
    return [
      {
        label: "Open Invoice",
        icon: Eye,
        onClick: () => toggleExpanded(invoice.id, invoice.sale_number),
      },
      {
        label: "Edit Invoice",
        icon: Edit,
        onClick: () => navigate('/sales-invoice', { state: { editInvoiceId: invoice.id } }),
        disabled: !canModify || cancelled,
      },
      { label: "", separator: true, onClick: () => {} },
      {
        label: "Print Invoice",
        icon: Printer,
        onClick: () => {
          void handleViewInvoicePreview(invoice);
        },
      },
      {
        label: "Download PDF",
        icon: Download,
        onClick: () => handleDownloadPDF(invoice),
      },
      ...(columnSettings.whatsappActions
        ? [{
            label: "Send on WhatsApp",
            icon: MessageCircle,
            onClick: () => {
              if (invoice.customer_phone) {
                const invoiceUrl = buildSaleInvoiceViewUrl(invoice.id);
                const message = formatMessage("sales_invoice", invoice, undefined, 0, {
                  invoiceLink: invoiceUrl,
                  organizationName: currentOrganization?.name || '',
                }) || `Invoice ${invoice.sale_number} - ₹${invoice.net_amount}`;
                sendWhatsApp(invoice.customer_phone, message);
              }
            },
            disabled: !invoice.customer_phone,
          } satisfies ContextMenuItem]
        : []),
      {
        label: "Copy Invoice Link",
        icon: Link2,
        onClick: () => copyInvoiceLink(invoice),
      },
      {
        // Website reviews: WhatsApp opens with the "rate your products" link ready to send.
        label: "Send review link (WhatsApp)",
        icon: Star,
        onClick: () =>
          openReviewLinkOnWhatsApp({
            saleId: invoice.id,
            shopName: currentOrganization?.name || "our shop",
            customerName: invoice.customer_name,
            customerPhone: invoice.customer_phone,
          }),
      },
      { label: "", separator: true, onClick: () => {} },
      {
        label: "Copy Customer Name",
        icon: User,
        onClick: () => {
          navigator.clipboard.writeText(invoice.customer_name || '');
          toast({ title: "Customer name copied" });
        },
        disabled: !invoice.customer_name,
      },
      {
        label: "Copy Mobile Number",
        icon: Phone,
        onClick: () => {
          navigator.clipboard.writeText(invoice.customer_phone || '');
          toast({ title: "Mobile number copied" });
        },
        disabled: !invoice.customer_phone,
      },
      ...(duplicateInvoiceOn
        ? [
            {
              label: "Duplicate Invoice",
              icon: Copy,
              onClick: () => navigate('/sales-invoice', { state: { duplicateInvoiceId: invoice.id } }),
            },
          ]
        : []),
      { label: "", separator: true, onClick: () => {} },
      {
        label: "Cancel Invoice",
        icon: Ban,
        onClick: () => {
          if (isSaleInvoiceCancelled(invoice)) return;
          setCancelReason('');
          setInvoiceToCancel(invoice);
        },
        disabled: !canCancelInvoice || cancelled,
        destructive: true,
      },
      {
        label: "Permanently Delete",
        icon: Trash2,
        onClick: () => setInvoiceToHardDelete(invoice),
        disabled: !canDelete,
        destructive: true,
      },
    ];
  };

  // Get page-level context menu items
  const getPageContextMenuItems = (): ContextMenuItem[] => [
    {
      label: "POS Billing",
      icon: Zap,
      onClick: () => navigate("/pos-sales"),
    },
    {
      label: "Stock Report",
      icon: Package,
      onClick: () => navigate("/stock-report"),
    },
    {
      label: "Daily Cash Report",
      icon: TrendingUp,
      onClick: () => navigate("/daily-cashier-report"),
    },
    {
      label: "Size-wise Stock",
      icon: Percent,
      onClick: () => navigate("/item-wise-stock-report"),
    },
    { label: "", separator: true, onClick: () => {} },
    {
      label: "New Invoice",
      icon: Plus,
      onClick: () => navigate("/sales-invoice"),
    },
    {
      label: "Add New Party",
      icon: Send,
      onClick: () => navigate("/customers"),
    },
    {
      label: "Refresh List",
      icon: RefreshCw,
      onClick: () => refreshInvoiceDashboard(),
    },
  ];

  // Handle row right-click
  const handleRowContextMenu = (e: React.MouseEvent, invoice: any) => {
    if (!isDesktop) return;
    rowContextMenu.openMenu(e, invoice);
  };

  // Handle page right-click (empty area)
  const handlePageContextMenu = (e: React.MouseEvent) => {
    if (!isDesktop) return;
    // Only trigger if clicking on empty area (not on rows)
    const target = e.target as HTMLElement;
    if (target.closest('tr') || target.closest('button') || target.closest('a')) return;
    pageContextMenu.openMenu(e, undefined);
  };

  // Fetch company settings (centralized, cached 5min)
  const { data: settings } = useSettings();

  // Sync bill format / template from cached settings
  useEffect(() => {
    const sale = (settings as any)?.sale_settings;
    if (!sale) return;
    setBillFormat(sale.sales_bill_format || 'a4');
    setInvoiceTemplate(resolveSaleInvoiceTemplate(sale));
  }, [settings]);

  const saleSettings = (settings as any)?.sale_settings;
  // Settings → Sale "Cash on Delivery option": COD chips and the "COD to collect" bar.
  const codEnabled = isCashOnDeliveryEnabled(saleSettings);
  const { data: codPending } = useCodPendingSummary(currentOrganization?.id, "invoice", codEnabled);
  // Settings → Sale → Duplicate invoice (off by default).
  const duplicateInvoiceOn = isDuplicateInvoiceEnabled(saleSettings);

  const buildSaleInvoiceViewUrl = useCallback(
    (saleId: string) =>
      buildPublicInvoiceViewUrl({
        orgSlug: currentOrganization?.slug || localStorage.getItem("selectedOrgSlug") || "",
        saleId,
        billContext: "sale",
        saleSettings,
        baseUrl: window.location.origin,
      }),
    [currentOrganization?.slug, saleSettings],
  );

  /** Template the hidden print copy uses: the format picked at print time, else the shop's. */
  const activePrintTemplate = directPrintTemplate ?? invoiceTemplate;

  const effectiveSaleBillFormat = useMemo((): PosBillFormat => {
    const raw = (billFormat || saleSettings?.sales_bill_format || "a4") as PosBillFormat;
    return resolveSaleBillFormat(
      activePrintTemplate,
      raw,
      saleSettings?.invoice_paper_format,
    );
  }, [billFormat, activePrintTemplate, saleSettings?.sales_bill_format, saleSettings?.invoice_paper_format]);

  const saleInvoiceWrapperFormat = useMemo(
    () => toInvoiceWrapperFormat(effectiveSaleBillFormat),
    [effectiveSaleBillFormat],
  );

  const saleThermalPaper = resolvePosThermalPaper(
    (settings as any)?.bill_barcode_settings?.direct_print_sale_paper,
  );

  const salePrintSourceStyle = useMemo(
    (): React.CSSProperties => ({
      width:
        effectiveSaleBillFormat === "a4"
          ? isA4LandscapeInvoiceTemplate(activePrintTemplate)
            ? "297mm"
            : "210mm"
          : effectiveSaleBillFormat === "thermal"
            ? "80mm"
            : effectiveSaleBillFormat === "a5-horizontal"
              ? "210mm"
              : "148mm",
      minHeight:
        effectiveSaleBillFormat === "a4"
          ? "297mm"
          : effectiveSaleBillFormat === "thermal"
            ? "auto"
            : effectiveSaleBillFormat === "a5-horizontal"
              ? "148mm"
              : "210mm",
      maxHeight:
        activePrintTemplate === "tally-tax-invoice" || effectiveSaleBillFormat === "thermal"
          ? "none"
          : effectiveSaleBillFormat === "a4"
            ? "297mm"
            : effectiveSaleBillFormat === "a5-horizontal"
              ? "148mm"
              : "210mm",
    }),
    [effectiveSaleBillFormat, activePrintTemplate],
  );

  // Debounce search input — keeps invoice line-item RPC off the keystroke path.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Compute date range for query
  const queryDateRange = useMemo(() => {
    const today = new Date();
    switch (periodFilter) {
      case 'daily':
        return { start: format(today, 'yyyy-MM-dd'), end: format(today, 'yyyy-MM-dd') };
      case 'weekly':
        return {
          // Rolling last 7 days (including today) — avoids empty result on
          // Monday mornings when ISO week has only the current day.
          start: format(subDays(today, 6), 'yyyy-MM-dd'),
          end: format(today, 'yyyy-MM-dd'),
        };
      case 'monthly':
        return { start: format(startOfMonth(today), 'yyyy-MM-dd'), end: format(endOfMonth(today), 'yyyy-MM-dd') };
      case 'yearly':
        return { start: format(startOfYear(today), 'yyyy-MM-dd'), end: format(endOfYear(today), 'yyyy-MM-dd') };
      case 'all':
        return { start: null, end: null };
      case 'custom':
        return { 
          start: startDate ? format(startOfDay(startDate), 'yyyy-MM-dd') : null, 
          end: endDate ? format(endDate, 'yyyy-MM-dd') : null 
        };
      default:
        return { start: null, end: null };
    }
  }, [periodFilter, startDate, endDate]);

  const saleDateFilter = useMemo(
    () => salesDashboardSaleDateFilterBounds(queryDateRange.start, queryDateRange.end),
    [queryDateRange.start, queryDateRange.end],
  );

  const dashboardFilters = useMemo(
    () => ({
      organizationId: currentOrganization?.id ?? "",
      debouncedSearch,
      deliveryFilter,
      paymentStatusFilter,
      shopFilter,
      userFilter: userFilter && userFilter !== "__pending__" ? userFilter : "all",
      saleDateFilter,
      voucherDateFrom: queryDateRange.start,
      voucherDateTo: queryDateRange.end,
      hideDc,
      onlyDc,
      codOnly,
    }),
    [
      hideDc,
      onlyDc,
      codOnly,
      currentOrganization?.id,
      debouncedSearch,
      deliveryFilter,
      paymentStatusFilter,
      shopFilter,
      userFilter,
      saleDateFilter,
      queryDateRange.start,
      queryDateRange.end,
    ],
  );

  // Wait for the default billing-user filter (one quick members read) so the
  // page is not fetched twice: once as "all", then again filtered to this user.
  const dashboardQueryEnabled = !!currentOrganization?.id && userFilter !== "__pending__";

  const dashboardQueryKey = [
    "invoice-dashboard-unified",
    currentOrganization?.id,
    debouncedSearch,
    deliveryFilter,
    paymentStatusFilter,
    shopFilter,
    userFilter && userFilter !== "__pending__" ? userFilter : "all",
    queryDateRange.start,
    queryDateRange.end,
    currentPage,
    itemsPerPage,
    // Only when DC is hidden / DC User, so the normal key still matches the login prefetch.
    ...dcViewKeyParts({ hideDc, onlyDc }),
    ...(codOnly ? ["cod"] : []),
  ] as const;

  // Fast server-side summary tiles (parallel with table fetch).
  const {
    data: dashboardStats,
    isLoading: isStatsLoading,
  } = useQuery({
    queryKey: [...dashboardQueryKey, "stats"],
    queryFn: async () => {
      if (!currentOrganization?.id) {
        return {
          totalInvoices: 0,
          totalAmount: 0,
          totalDiscount: 0,
          totalQty: 0,
          pendingAmount: 0,
          deliveredCount: 0,
          deliveredAmount: 0,
          undeliveredCount: 0,
          undeliveredAmount: 0,
        };
      }
      return fetchInvoiceDashboardStats(supabase, dashboardFilters, {
        reconcilePending: false,
      });
    },
    enabled: dashboardQueryEnabled,
    ...DASHBOARD_KPI_QUERY_OPTIONS,
  });

  const { data: reconciledPendingAmount } = useQuery({
    queryKey: [...dashboardQueryKey, "reconciled-pending"],
    queryFn: async () => {
      if (!currentOrganization?.id) return null;
      return fetchInvoiceDashboardReconciledPendingAmount(supabase, dashboardFilters);
    },
    enabled:
      dashboardQueryEnabled &&
      dashboardStats != null &&
      dashboardStats.totalInvoices > 0 &&
      // Big ranges (All Time / This Year on large tenants) keep the RPC value
      // instead of downloading every invoice in the range on each visit.
      dashboardStats.totalInvoices <= INVOICE_DASHBOARD_RECONCILE_PENDING_MAX_ROWS,
    // Also runs with a Pending/Partial/... filter on: the reconcile applies the same status
    // filter, so the tile sums the same balances the table rows show. Without it a filtered
    // view showed the raw RPC total, which did not match the listed balances.
    ...DASHBOARD_KPI_QUERY_OPTIONS,
    // Full-org receipt reconcile (dozens of round-trips on large orgs) exists only
    // because RPC pendingAmount can diverge from row reconcile on split vouchers.
    // Tiles already paint from the RPC value; refresh this correction at most once
    // per 2 minutes per filter set and never on tab-return remount.
    staleTime: STALE_DASHBOARD_TAB_RETURN,
    refetchOnMount: false,
  });

  // Table rows: server-side page + per-page reconcile (stats come from RPC above).
  const {
    data: dashboardPage,
    isLoading,
    isFetching: isPageFetching,
    refetch,
    error: invoicesError,
    dataUpdatedAt: invoicesUpdatedAt,
  } = useQuery({
    queryKey: dashboardQueryKey,
    queryFn: async () => {
      if (!currentOrganization?.id) {
        return { invoices: [] as any[], totalCount: 0 };
      }
      return fetchInvoiceDashboardPage(supabase, dashboardFilters, {
        page: currentPage,
        pageSize: itemsPerPage,
        reconcile: false,
      });
    },
    enabled: dashboardQueryEnabled,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
  });

  const reconcileSourceKey = useMemo(
    () => invoiceDashboardReconcileSourceKey(dashboardPage?.sourceRows),
    [dashboardPage?.sourceRows],
  );

  const { data: reconciledPageInvoices } = useQuery({
    queryKey: [...dashboardQueryKey, "reconcile", reconcileSourceKey],
    queryFn: async () => {
      const sourceRows = dashboardPage?.sourceRows;
      if (!sourceRows?.length || !currentOrganization?.id) return [];
      const normalized = await reconcileInvoiceDashboardRows(
        supabase,
        dashboardFilters,
        sourceRows,
      );
      return dashboardFilters.paymentStatusFilter.length > 0
        ? normalized.filter((inv: any) =>
            dashboardFilters.paymentStatusFilter.includes(inv.payment_status),
          )
        : normalized;
    },
    enabled: dashboardQueryEnabled && reconcileSourceKey.length > 0,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    // Do not keep prior search/page reconcile rows while filters change.
    placeholderData: undefined,
  });

  // A cache restored from disk has data but no queryFn. Refetching it stores
  // "Missing queryFn: [invoice-dashboard-unified, …]" and this screen toasts
  // that as "Sales dashboard load failed". Ignore it and load through the
  // queryFn this page just subscribed.
  const missingDashboardQueryFn = isMissingQueryFnError(invoicesError);
  const dashboardInvoicesError = missingDashboardQueryFn ? null : invoicesError;
  const isDashboardInitialLoad =
    dashboardPage === undefined && (isLoading || missingDashboardQueryFn);
  // useIsFetching-based — app notifyOnChangeProps silences useQuery isFetching flips
  const isDashboardBackgroundRefresh = useQuietRefreshActive(dashboardQueryKey, dashboardQueryEnabled);
  const missingQueryFnRetryRef = useRef(false);

  useEffect(() => {
    if (!invoicesError) {
      missingQueryFnRetryRef.current = false;
      return;
    }
    if (isMissingQueryFnError(invoicesError)) {
      if (missingQueryFnRetryRef.current) return;
      missingQueryFnRetryRef.current = true;
      void refetch();
      return;
    }
    if (isStatementTimeout(invoicesError)) {
      const { title, message } = statementTimeoutMessage();
      toast({ title, description: message, variant: "destructive" });
      return;
    }
    const message =
      invoicesError instanceof Error
        ? invoicesError.message
        : typeof invoicesError === "object" &&
            invoicesError !== null &&
            "message" in invoicesError
          ? String((invoicesError as { message?: string }).message)
          : "Failed to load sales invoices";
    toast({
      title: "Sales dashboard load failed",
      description: message || "Failed to load sales invoices",
      variant: "destructive",
    });
  }, [invoicesError, refetch, toast]);

  const paginatedInvoices = useMemo(() => {
    const rows = resolveInvoiceDashboardDisplayRows({
      dashboardPage,
      reconciledPageInvoices,
      reconcileSourceKey,
    });
    if (
      debouncedSearch.trim() &&
      dashboardStats &&
      dashboardStats.totalInvoices === 0 &&
      !isStatsLoading &&
      isPageFetching &&
      (dashboardPage?.totalCount ?? 0) > 0
    ) {
      return [];
    }
    return rows;
  }, [
    dashboardPage,
    reconciledPageInvoices,
    reconcileSourceKey,
    debouncedSearch,
    dashboardStats,
    isStatsLoading,
    isPageFetching,
  ]);

  // Cash on Delivery bills on this page (is_cod is read apart, so the list still loads before
  // SQL 234 is run). id → payment_method, for the "COD · UPI" chip.
  const codPageIdsKey = useMemo(
    () => (codEnabled ? paginatedInvoices.map((inv: any) => String(inv.id)).join(",") : ""),
    [codEnabled, paginatedInvoices],
  );
  const { data: codSaleMethods = new Map<string, string>() } = useQuery({
    queryKey: ["invoice-dashboard-cod-ids", currentOrganization?.id, codPageIdsKey],
    enabled: !!currentOrganization?.id && codPageIdsKey !== "",
    staleTime: 30_000,
    retry: false,
    queryFn: async () => {
      const ids = codPageIdsKey.split(",").filter(Boolean);
      const { data, error } = await supabase
        .from("sales")
        .select("id, payment_method")
        .eq("organization_id", currentOrganization!.id)
        .eq("is_cod", true)
        .in("id", ids);
      const out = new Map<string, string>();
      if (error) return out;
      for (const r of data || []) out.set(String(r.id), String(r.payment_method || ""));
      return out;
    },
  });
  // Industrial mode, Phase 2 step 3: export / SEZ bills on this page (their IRN goes through einvoice-note).
  const industrialMode = useIndustrialMode();
  const einvoiceSwitchOn =
    (settings?.sale_settings as unknown as { einvoice_settings?: { enabled?: boolean } } | null)?.einvoice_settings?.enabled ?? false;
  const exportIrnOn = industrialMode.enabled && einvoiceSwitchOn;
  // E-way bill from the IRN (truck button on e-invoiced bills): any shop with E-Invoice and the
  // E-Way Bill switch on in Settings > Sale. Other shops make no e-way bill query.
  const ewbOn = useEwayBillOn();
  const pageSaleIds = useMemo(
    () =>
      exportIrnOn || ewbOn
        ? (paginatedInvoices as Array<{ id?: string }>).map((i) => String(i.id ?? "")).filter(Boolean)
        : [],
    [exportIrnOn, ewbOn, paginatedInvoices],
  );
  const pageSupplyTypes = useSaleSupplyTypes(currentOrganization?.id, pageSaleIds, exportIrnOn);
  const pageEwb = useSaleEwayBills(currentOrganization?.id, pageSaleIds, ewbOn);
  const [ewbInvoice, setEwbInvoice] = useState<any | null>(null);
  /**
   * Truck button: bills with an IRN (from the IRN), and bills without one (direct e-way bill). B2B bills
   * of an e-invoice shop wait for their IRN. In the row, a bill without one shows it only above the
   * ₹50,000 limit or once it has an e-way bill; the menu shows it on every bill.
   */
  const ewbButtonFor = (
    invoice: { id?: string; is_cancelled?: boolean | null; net_amount?: number | null; customers?: { gst_number?: string | null } | null },
    inMenu = false,
  ) => {
    if (!ewbOn) return null;
    const id = String(invoice.id ?? "");
    const ewb = pageEwb.rows.get(id);
    const on = ewb?.status === "active";
    const title = on ? `E-way bill ${formatEwbNo(ewb!.ewb_no)}` : "Generate e-way bill";
    if (on || pageEwb.irns.get(id)?.status === "generated") return { on, title };
    if (invoice.is_cancelled) return null;
    if (einvoiceSwitchOn && canEInvoice(invoice)) return null;
    if (!inMenu && !ewb && Number(invoice.net_amount ?? 0) <= EWB_VALUE_LIMIT) return null;
    return { on, title };
  };
  /** E-invoice buttons: registered buyers, plus export bills (buyer abroad has no GSTIN). */
  const canEInvoice = (invoice: { id?: string; customers?: { gst_number?: string | null } | null }) =>
    !!invoice.customers?.gst_number || (exportIrnOn && pageSupplyTypes.has(String(invoice.id ?? "")));
  const reconciledStats = dashboardStats;
  const totalCount =
    paymentStatusFilter.length > 0 &&
    dashboardStats &&
    dashboardStats.totalInvoices > 0
      ? dashboardStats.totalInvoices
      : (dashboardPage?.totalCount ?? 0);

  // Repair stale paid_amount / payment_status for visible rows only (not on every dashboard load).
  const visiblePageSyncKey = useMemo(
    () => paginatedInvoices.map((inv: any) => inv.id).join(","),
    [paginatedInvoices],
  );
  useEffect(() => {
    if (!currentOrganization?.id || !visiblePageSyncKey || !reconciledPageInvoices) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const didUpdate = await syncVisibleInvoiceStaleFields(
            supabase,
            currentOrganization.id,
            paginatedInvoices,
            queryDateRange.start,
            queryDateRange.end,
          );
          if (!cancelled && didUpdate) {
            refreshInvoiceDashboard();
          }
        } catch {
          // Non-blocking background repair; table already shows reconciled display values.
        }
      })();
    }, 2500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    currentOrganization?.id,
    visiblePageSyncKey,
    reconciledPageInvoices,
    paginatedInvoices,
    queryDateRange.start,
    queryDateRange.end,
    refreshInvoiceDashboard,
  ]);

  // Auto-download PDF when navigated from mobile with downloadPdf param
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const salesDashboardWasActiveRef = useRef(false);
  const salesDashboardRouteActive = useMemo(() => {
    const fullPath = location.pathname;
    const segment =
      orgSlug && fullPath.startsWith(`/${orgSlug}`)
        ? fullPath.slice(orgSlug.length + 2).split("/")[0] || ""
        : fullPath.replace(/^\//, "").split("/")[0] || "";
    return segment === "sales-invoice-dashboard";
  }, [location.pathname, orgSlug]);

  // Window-tab return: refetchOnMount is off, and a shrunk/unmounted pane misses
  // an active-only refetch. If a receipt invalidated this cache, load it now.
  useEffect(() => {
    if (!salesDashboardRouteActive || !currentOrganization?.id) {
      salesDashboardWasActiveRef.current = false;
      return;
    }
    const justActivated = !salesDashboardWasActiveRef.current;
    salesDashboardWasActiveRef.current = true;
    if (!justActivated) return;
    const orgId = currentOrganization.id;
    const cached = queryClient.getQueryCache().findAll({
      queryKey: ["invoice-dashboard-unified", orgId],
    });
    if (cached.some((query) => query.state.isInvalidated)) {
      void refetchInvoiceDashboardQueries(queryClient, orgId);
    }
  }, [salesDashboardRouteActive, currentOrganization?.id, queryClient]);
  const downloadPdfId = searchParams.get('downloadPdf');
  const downloadTriggeredRef = useRef<string | null>(null);

  useEffect(() => {
    if (!downloadPdfId || isDashboardInitialLoad || downloadTriggeredRef.current === downloadPdfId) return;
    downloadTriggeredRef.current = downloadPdfId;
    // Find the invoice in loaded data or fetch it directly
    const found = paginatedInvoices.find((inv: any) => inv.id === downloadPdfId);
    if (found) {
      handleDownloadPDF(found);
    } else {
      // Fetch the specific invoice
      (async () => {
        const { data } = await supabase
          .from('sales')
          .select('*')
          .eq('id', downloadPdfId)
          .single();
        if (data) handleDownloadPDF(data);
      })();
    }
    // Clean up the URL param
    searchParams.delete('downloadPdf');
    setSearchParams(searchParams, { replace: true });
  }, [downloadPdfId, isDashboardInitialLoad, paginatedInvoices]);

  // Sales → Dispatch "Print Invoice": open this bill's Print Preview in the asked layout
  // (?printInvoice=<sale id>&printTemplate=wholesale-size-a4-landscape), packing details included.
  const printInvoiceId = searchParams.get('printInvoice');
  const printInvoiceTriggeredRef = useRef<string | null>(null);
  useEffect(() => {
    if (!printInvoiceId || !currentOrganization?.id || printInvoiceTriggeredRef.current === printInvoiceId) return;
    printInvoiceTriggeredRef.current = printInvoiceId;
    const askedTemplate = searchParams.get('printTemplate');
    searchParams.delete('printInvoice');
    searchParams.delete('printTemplate');
    setSearchParams(searchParams, { replace: true });
    void (async () => {
      const { data, error } = await supabase
        .from('sales')
        .select('*')
        .eq('id', printInvoiceId)
        .eq('organization_id', currentOrganization.id)
        .maybeSingle();
      if (error || !data) {
        toast({ title: "Bill not found", description: error?.message, variant: "destructive" });
        return;
      }
      setPreviewTemplateOverride(
        askedTemplate && DISPATCH_PRINT_TEMPLATES.has(askedTemplate) ? askedTemplate : null,
      );
      await handleViewInvoicePreview(data);
    })();
  }, [printInvoiceId, currentOrganization?.id]);

  // Fetch distinct shop names for filter
  const { data: shopNames = [] } = useQuery({
    queryKey: ['shop-names', currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return [];
      const { data } = await supabase
        .from('organization_members')
        .select('shop_name')
        .eq('organization_id', currentOrganization.id)
        .not('shop_name', 'is', null);
      const names = [...new Set((data || []).map((m: any) => m.shop_name).filter(Boolean))];
      return names as string[];
    },
    enabled: !!currentOrganization?.id,
    staleTime: STALE_SETTINGS,
    refetchOnWindowFocus: false,
  });


  // Get item display settings from settings (saleSettings declared above with bill-format helpers)
  const showItemBrand = saleSettings?.show_item_brand ?? false;
  const showItemColor = saleSettings?.show_item_color ?? false;
  const showItemStyle = saleSettings?.show_item_style ?? false;
  const showItemBarcode = saleSettings?.show_item_barcode ?? true;
  const showItemHsn = saleSettings?.show_item_hsn ?? false;
  const showItemMrp = saleSettings?.show_item_mrp ?? saleSettings?.show_mrp_column ?? false;

  // Single customer on current page (KPI tooltip when search narrows to one party)
  const filteredCustomer = useMemo(() => {
    if (!debouncedSearch || !paginatedInvoices.length) return null;
    const customerIds = new Set(
      paginatedInvoices.map((inv: any) => inv.customer_id).filter(Boolean),
    );
    if (customerIds.size === 1) {
      const inv = paginatedInvoices.find((i: any) => i.customer_id);
      return inv ? { id: inv.customer_id, name: inv.customer_name } : null;
    }
    return null;
  }, [debouncedSearch, paginatedInvoices]);

  // Stock restoration is now handled automatically by database triggers
  // No need for manual stock restoration code
  const { softDelete, bulkSoftDelete, hardDelete } = useSoftDelete();
  
  const handleInitiateDelete = async (invoice: any) => {
    setItemCountToDelete(null);
    setInvoiceToDelete(invoice);
    // Fetch item count in background to show in dialog
    if (currentOrganization?.id) {
      try {
        const { count } = await supabase
          .from('sale_items')
          .select('id', { count: 'exact', head: true })
          .eq('sale_id', invoice.id);
        setItemCountToDelete(count ?? null);
      } catch { /* non-blocking */ }
    }
  };

  const handleDeleteInvoice = async () => {
    if (!invoiceToDelete) return;

    setIsDeleting(true);
    try {
      const success = await softDelete("sales", invoiceToDelete.id);
      if (!success) throw new Error("Failed to delete invoice");

      toast({
        title: "Success",
        description: `Invoice ${invoiceToDelete.sale_number} moved to recycle bin`,
      });

      refreshInvoiceDashboard();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to delete invoice",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
      setInvoiceToDelete(null);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedInvoices.size === 0) return;

    setIsDeleting(true);
    try {
      const invoicesToDelete = Array.from(selectedInvoices);
      const count = await bulkSoftDelete("sales", invoicesToDelete);

      toast({
        title: "Success",
        description: `${count} invoice(s) moved to recycle bin`,
      });

      setSelectedInvoices(new Set());
      setShowBulkDeleteDialog(false);
      refreshInvoiceDashboard();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to delete invoices",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleBulkCancel = async () => {
    if (selectedInvoices.size === 0) return;
    setIsBulkCancelling(true);
    try {
      const invoiceIds = Array.from(selectedInvoices).filter((id) => {
        const inv = (paginatedInvoices as any[])?.find?.((x: any) => x.id === id);
        return inv && !isSaleInvoiceCancelled(inv);
      });
      const skipped = selectedInvoices.size - invoiceIds.length;
      if (invoiceIds.length === 0) {
        toast({
          title: "Nothing to cancel",
          description: "All selected invoices are already cancelled.",
          variant: "destructive",
        });
        return;
      }
      let successCount = 0;
      let failCount = 0;
      for (const id of invoiceIds) {
        try {
          const inv: any = (paginatedInvoices as any[])?.find?.((x: any) => x.id === id);
          const { data, error } = await supabase.rpc('cancel_invoice', {
            p_sale_id: id,
            p_reason: bulkCancelReason.trim() || null,
          });
          
          if (error) {
            console.error('Cancel invoice error:', id, error);
            failCount++;
          } else if (data && typeof data === 'object' && (data as any).success) {
            successCount++;
            if (inv?.sale_number && currentOrganization?.id) {
              await deleteLedgerEntries({ organizationId: currentOrganization.id, voucherNo: inv.sale_number, voucherTypes: ['SALE', 'RECEIPT'] });
            }
          } else if (typeof data === 'boolean' && data === true) {
            successCount++;
            if (inv?.sale_number && currentOrganization?.id) {
              await deleteLedgerEntries({ organizationId: currentOrganization.id, voucherNo: inv.sale_number, voucherTypes: ['SALE', 'RECEIPT'] });
            }
          } else {
            console.error('Cancel invoice unexpected result:', id, data);
            failCount++;
          }
        } catch (e) {
          console.error('Cancel invoice exception:', id, e);
          failCount++;
        }
      }
      toast({
        title: 'Invoices Cancelled',
        description: `${successCount} invoice(s) cancelled successfully${failCount > 0 ? `, ${failCount} failed` : ''}${skipped > 0 ? `, ${skipped} already cancelled (skipped)` : ''}. Stock has been restored.`,
      });
      setSelectedInvoices(new Set());
      setShowBulkCancelDialog(false);
      setBulkCancelReason('');
      queryClient.invalidateQueries({ queryKey: ['invoice-dashboard-unified'] });
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } finally {
      setIsBulkCancelling(false);
    }
  };

  const handleCancelInvoice = async () => {
    if (!invoiceToCancel) return;
    if (isSaleInvoiceCancelled(invoiceToCancel)) {
      toast({
        title: "Already cancelled",
        description: `Invoice ${invoiceToCancel.sale_number} is already cancelled.`,
        variant: "destructive",
      });
      setInvoiceToCancel(null);
      setCancelReason('');
      return;
    }
    setIsCancelling(true);
    try {
      const { data, error } = await supabase.rpc('cancel_invoice', {
        p_sale_id: invoiceToCancel.id,
        p_reason: cancelReason.trim() || null,
      });

      if (error) throw error;
      const result = data as any;
      if (!result.success) throw new Error(result.error);

      toast({ title: 'Invoice Cancelled', description: result.message });
      if (invoiceToCancel?.sale_number && currentOrganization?.id) {
        await deleteLedgerEntries({ organizationId: currentOrganization.id, voucherNo: invoiceToCancel.sale_number, voucherTypes: ['SALE', 'RECEIPT'] });
      }
      setInvoiceToCancel(null);
      setCancelReason('');
      queryClient.invalidateQueries({ queryKey: ['invoice-dashboard-unified'] });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setIsCancelling(false);
    }
  };

  const handleHardDeleteInvoice = async () => {
    if (!invoiceToHardDelete) return;
    setIsHardDeleting(true);
    try {
      const success = await hardDelete('sales', invoiceToHardDelete.id);
      if (!success) throw new Error('Failed to permanently delete invoice');

      toast({
        title: 'Invoice Permanently Deleted',
        description: `Invoice ${invoiceToHardDelete.sale_number} has been permanently deleted and stock restored.`,
      });
      if (invoiceToHardDelete?.sale_number && currentOrganization?.id) {
        await deleteLedgerEntries({ organizationId: currentOrganization.id, voucherNo: invoiceToHardDelete.sale_number, voucherTypes: ['SALE', 'RECEIPT'] });
      }
      setInvoiceToHardDelete(null);
      queryClient.invalidateQueries({ queryKey: ['invoice-dashboard-unified'] });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setIsHardDeleting(false);
    }
  };

  // Note: toggleSelectAll moved after filteredInvoices is defined

  const fetchSaleReturns = async (saleNumber: string, saleId: string) => {
    try {
      const { data, error } = await supabase
        .from('sale_returns')
        .select('*')
        .eq('organization_id', currentOrganization?.id)
        .eq('original_sale_number', saleNumber)
        .order('created_at', { ascending: false });

      if (error) throw error;
      
      setSaleReturns(prev => ({
        ...prev,
        [saleId]: data || []
      }));
    } catch (error) {
      console.error('Error fetching sale returns:', error);
    }
  };

  const fetchSaleItems = useCallback(async (saleId: string) => {
    if (loadedItemsRef.current[saleId]) return;
    try {
      const { data, error } = await supabase
        .from('sale_items')
        .select('*')
        .eq('sale_id', saleId)
        .is('deleted_at', null)
        .order('created_at', { ascending: true });
      if (error) throw error;
      loadedItemsRef.current[saleId] = data || [];
      setLoadedItems(prev => ({ ...prev, [saleId]: data || [] }));
      // Brand / style / colour columns: this bill's products not loaded yet (one small read).
      // These were never loaded, so the columns always showed "-".
      const missing = [...new Set((data || []).map((i: any) => i.product_id).filter(Boolean))].filter(
        (id) => !productsByIdRef.current[id as string],
      ) as string[];
      if (missing.length > 0 && currentOrganization?.id) {
        const { data: products, error: productsError } = await supabase
          .from('products')
          .select('id, brand, style, color')
          .eq('organization_id', currentOrganization.id)
          .in('id', missing);
        if (!productsError && products?.length) {
          setProductsById((prev) => {
            const next = { ...prev };
            for (const p of products) next[p.id] = p;
            return next;
          });
        }
      }
    } catch (error) {
      console.error('Error fetching sale items:', error);
    }
  }, [currentOrganization?.id]);

  const toggleExpanded = useCallback((id: string, saleNumber?: string) => {
    setExpandedRows(prev => {
      const newExpanded = new Set(prev);
      if (newExpanded.has(id)) {
        newExpanded.delete(id);
      } else {
        newExpanded.add(id);
        fetchSaleItems(id);
        if (saleNumber) {
          fetchSaleReturns(saleNumber, id);
        }
      }
      return newExpanded;
    });
  }, [currentOrganization?.id, fetchSaleItems]);

  // Server-side handles all filtering — paginatedInvoices is the current page
  const totalPages = Math.max(1, Math.ceil(totalCount / itemsPerPage));

  // Page totals — balance column matches reconciled `outstanding` per row
  const pageTotals = useMemo(() => {
    const activeInvoices = paginatedInvoices.filter((inv: any) => !isSaleInvoiceCancelled(inv));
    const balanceDue = (inv: any) =>
      isSaleInvoiceCancelled(inv) ? 0 : Math.round(invoiceOutstandingAmount(inv));
    return {
      qty: activeInvoices.reduce((sum: number, inv: any) => sum + (inv.total_qty || 0), 0),
      discount: activeInvoices.reduce((sum: number, inv: any) => sum + (inv.discount_amount || 0) + (inv.flat_discount_amount || 0), 0),
      amount: activeInvoices.reduce((sum: number, inv: any) => sum + (inv.net_amount || 0), 0),
      balance: activeInvoices.reduce((sum: number, inv: any) => sum + balanceDue(inv), 0),
    };
  }, [paginatedInvoices]);

  // Summary tiles prefer RPC stats (client fallback when RPC missing); ignore empty RPC while table has rows.
  const statsLookValid =
    reconciledStats &&
    !isStatsLoading &&
    (reconciledStats.totalInvoices > 0 || totalCount === 0);
  const baseStats = statsLookValid
    ? reconciledStats
    : {
        totalInvoices: isStatsLoading ? 0 : totalCount,
        totalAmount: 0,
        totalDiscount: 0,
        totalQty: 0,
        pendingAmount: 0,
        deliveredCount: 0,
        deliveredAmount: 0,
        undeliveredCount: 0,
        undeliveredAmount: 0,
      };

  const effectiveStats = useMemo(() => {
    if (reconciledPendingAmount == null || Number.isNaN(reconciledPendingAmount)) {
      return baseStats;
    }
    return { ...baseStats, pendingAmount: reconciledPendingAmount };
  }, [baseStats, reconciledPendingAmount]);

  /** Excel rows with taxable value, GST, other charges and round off (salesInvoiceExport.ts). */
  const buildInvoiceExportSheetRows = useCallback(
    async (rows: any[], balanceOf: (inv: any) => number) => {
      const { linesBySale, extrasBySale } = await fetchSalesExportExtras(rows.map((inv: any) => String(inv.id)));
      const businessGstin = String((settings as any)?.gst_number || "");
      const saleSettingsForTax = ((settings as any)?.sale_settings as SaleSettingsTaxDefaults | null) || null;
      return rows.map((inv: any) =>
        buildSalesExportRow({
          inv,
          lines: linesBySale.get(String(inv.id)) || [],
          extras: extrasBySale.get(String(inv.id)),
          balance: balanceOf(inv),
          creditNoteAdj: saleReturnAdjustAmount(inv),
          paymentStatus: formatInvoiceDashboardPaymentStatusLabel(inv),
          formattedDate: inv.sale_date ? format(new Date(inv.sale_date), "dd/MM/yyyy") : "",
          businessGstin,
          saleSettings: saleSettingsForTax,
          cancelled: isSaleInvoiceCancelled(inv),
        }),
      );
    },
    [settings],
  );

  const handleExportExcel = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentOrganization?.id) return;
    try {
      toast({ title: "Exporting...", description: "Fetching filtered invoices for export" });

      const allRows = await fetchInvoiceDashboardExportRows(supabase, dashboardFilters);

      const exportData = await buildInvoiceExportSheetRows(allRows, invoiceOutstandingAmount);
      const XLSX = await loadXlsx();
      const ws = XLSX.utils.json_to_sheet([...exportData, salesExportTotalRow(exportData)]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Sales Invoices');
      XLSX.writeFile(wb, `Sales_Invoices_All_${format(new Date(), 'dd-MM-yyyy')}.xlsx`);
      toast({ title: "Exported", description: `${exportData.length} records exported to Excel` });
    } catch (err: any) {
      toast({ title: "Export Failed", description: err.message, variant: "destructive" });
    }
  }, [buildInvoiceExportSheetRows, currentOrganization?.id, dashboardFilters, toast]);

  // Memoized event handlers
  const selectableInvoices = useMemo(
    () => paginatedInvoices.filter((inv: any) => !isSaleInvoiceCancelled(inv)),
    [paginatedInvoices],
  );

  const toggleSelectAll = useCallback(() => {
    if (
      selectableInvoices.length > 0 &&
      selectedInvoices.size === selectableInvoices.length
    ) {
      setSelectedInvoices(new Set());
    } else {
      setSelectedInvoices(new Set(selectableInvoices.map((i: any) => i.id)));
    }
  }, [selectedInvoices.size, selectableInvoices]);

  const toggleSelectInvoice = useCallback((invoiceId: string) => {
    const inv = paginatedInvoices.find((i: any) => i.id === invoiceId);
    if (inv && isSaleInvoiceCancelled(inv)) return;
    setSelectedInvoices(prev => {
      const newSelected = new Set(prev);
      if (newSelected.has(invoiceId)) {
        newSelected.delete(invoiceId);
      } else {
        newSelected.add(invoiceId);
      }
      return newSelected;
    });
  }, [paginatedInvoices]);

  const selectedInvoiceIds = useMemo(
    () => Array.from(selectedInvoices).sort(),
    [selectedInvoices],
  );

  const { data: bulkSelectedRows = [] } = useQuery({
    queryKey: ["invoice-dashboard-bulk-selection", currentOrganization?.id, selectedInvoiceIds],
    enabled: selectedInvoiceIds.length > 0 && !!currentOrganization?.id,
    staleTime: 30_000,
    queryFn: async () => {
      const orgId = currentOrganization!.id;
      const { data, error } = await supabase
        .from("sales")
        .select(
          "id, sale_number, sale_date, customer_id, customer_name, customer_phone, customer_address, total_qty, gross_amount, discount_amount, flat_discount_amount, net_amount, paid_amount, sale_return_adjust, credit_applied, payment_status, payment_method, delivery_status, salesman, due_date, is_cancelled, cash_amount, card_amount, upi_amount, notes, other_charges, round_off, tax_type",
        )
        .eq("organization_id", orgId)
        .eq("sale_type", "invoice")
        .is("deleted_at", null)
        .in("id", selectedInvoiceIds);
      if (error) throw error;
      return data || [];
    },
  });

  const invoiceBalanceDue = useCallback((inv: any) => {
    if (isSaleInvoiceCancelled(inv)) return 0;
    return invoiceOutstandingAmount(inv);
  }, []);

  const bulkSelectionSummary = useMemo(
    () => ({
      count: selectedInvoiceIds.length,
      total: bulkSelectedRows.reduce((sum, inv) => sum + invoiceBalanceDue(inv), 0),
    }),
    [selectedInvoiceIds.length, bulkSelectedRows, invoiceBalanceDue],
  );

  const bulkMarkPaidSummary = useMemo(() => {
    const eligible = bulkSelectedRows.filter(
      (inv) =>
        !isSaleInvoiceCancelled(inv) &&
        inv.payment_status !== "completed" &&
        invoiceBalanceDue(inv) > 0.5,
    );
    return {
      count: eligible.length,
      total: eligible.reduce((sum, inv) => sum + invoiceBalanceDue(inv), 0),
    };
  }, [bulkSelectedRows, invoiceBalanceDue]);

  const describeBulkOutcome = useCallback(
    (succeeded: number, skipped: number, failed: number, verb: string) => {
      const parts = [`${succeeded} ${verb}`];
      if (skipped > 0) parts.push(`${skipped} skipped`);
      if (failed > 0) parts.push(`${failed} failed`);
      return parts.join(", ");
    },
    [],
  );

  const handleBulkClearSelection = useCallback(() => {
    setSelectedInvoices(new Set());
  }, []);

  const handleBulkSendReminder = useCallback(async () => {
    if (!bulkSelectedRows.length || !currentOrganization?.id) return;
    setBulkBusyAction("reminder");
    let succeeded = 0;
    let skipped = 0;
    let failed = 0;
    const eligible = bulkSelectedRows.filter(
      (inv) => inv.customer_phone && invoiceBalanceDue(inv) > 0.5,
    );
    skipped = bulkSelectedRows.length - eligible.length;

    for (let i = 0; i < eligible.length; i++) {
      const invoice = eligible[i];
      setBulkProgressLabel(`Sending ${i + 1}/${eligible.length}…`);
      try {
        const invoiceUrl = buildSaleInvoiceViewUrl(invoice.id);
        let customerBalance = invoiceBalanceDue(invoice);
        let customerAdvance = 0;
        if (invoice.customer_id) {
          try {
            const snap = await fetchCustomerFinancialSnapshot(
              supabase,
              currentOrganization.id,
              invoice.customer_id,
            );
            // Bills still unpaid, advance beside it (shop rule, Nov 2026).
            ({ billsDue: customerBalance, advance: customerAdvance } = snapshotBillsDueAndAdvance(snap));
          } catch {
            /* keep invoice balance */
          }
        }
        const reminderMessage = formatMessage(
          "payment_reminder",
          {
            sale_number: invoice.sale_number,
            customer_name: invoice.customer_name,
            customer_phone: invoice.customer_phone,
            sale_date: invoice.sale_date,
            net_amount: invoice.net_amount,
            payment_status: invoice.payment_status,
            paid_amount: invoice.paid_amount || 0,
            sale_return_adjust: Number(invoice.sale_return_adjust || 0),
            due_date: invoice.due_date,
          },
          undefined,
          customerBalance,
          {
            invoiceLink: invoiceUrl,
            organizationName: currentOrganization.name || "",
            advanceAvailable: customerAdvance,
          },
        );
        await sendWhatsApp(invoice.customer_phone!, reminderMessage);
        succeeded++;
        if (i < eligible.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 600));
        }
      } catch {
        failed++;
      }
    }

    setBulkBusyAction(null);
    setBulkProgressLabel(null);
    toast({
      title: "Reminders sent",
      description: describeBulkOutcome(succeeded, skipped, failed, "sent"),
    });
  }, [
    bulkSelectedRows,
    buildSaleInvoiceViewUrl,
    currentOrganization?.id,
    currentOrganization?.name,
    describeBulkOutcome,
    formatMessage,
    invoiceBalanceDue,
    sendWhatsApp,
    toast,
  ]);



  const handleBulkExport = useCallback(async () => {
    if (!bulkSelectedRows.length) return;
    setBulkBusyAction("export");
    try {
      const exportData = await buildInvoiceExportSheetRows(bulkSelectedRows, invoiceBalanceDue);
      const XLSX = await loadXlsx();
      const ws = XLSX.utils.json_to_sheet([...exportData, salesExportTotalRow(exportData)]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Sales Invoices");
      XLSX.writeFile(
        wb,
        `Sales_Invoices_Selected_${format(new Date(), "dd-MM-yyyy")}.xlsx`,
      );
      toast({
        title: "Exported",
        description: `${exportData.length} selected invoice(s) exported to Excel`,
      });
    } catch (err: any) {
      toast({
        title: "Export Failed",
        description: err.message || "Could not export selection",
        variant: "destructive",
      });
    } finally {
      setBulkBusyAction(null);
    }
  }, [bulkSelectedRows, buildInvoiceExportSheetRows, invoiceBalanceDue, toast]);

  const handleBulkMarkPaidConfirm = useCallback(async () => {
    if (!currentOrganization?.id || !bulkSelectedRows.length) return;
    setIsBulkMarkingPaid(true);
    setBulkBusyAction("markPaid");
    const orgId = currentOrganization.id;
    let succeeded = 0;
    let skipped = 0;
    let failed = 0;

    const eligible = bulkSelectedRows.filter(
      (inv) =>
        !isSaleInvoiceCancelled(inv) &&
        inv.payment_status !== "completed" &&
        invoiceBalanceDue(inv) > 0.5,
    );
    skipped = bulkSelectedRows.length - eligible.length;

    for (let i = 0; i < eligible.length; i++) {
      const inv = eligible[i];
      setBulkProgressLabel(`Marking paid ${i + 1}/${eligible.length}…`);
      const result = await recordInvoiceFullCashPayment(supabase, {
        organizationId: orgId,
        invoice: inv,
        createdBy: user?.id ?? null,
        narrationSuffix: "(bulk)",
      });
      if (result.ok) {
        succeeded++;
        patchInvoiceDashboardPaymentFields(queryClient, orgId, inv.id, {
          paid_amount: result.paidAmount,
          payment_status: result.paymentStatus,
          outstanding: result.outstanding,
          sale_return_adjust: inv.sale_return_adjust || 0,
        });
      } else {
        const reason = (result as { reason?: string }).reason;
        if (reason === "no_balance" || reason === "already_paid") {
          skipped++;
        } else {
          failed++;
        }
      }
    }

    refreshInvoiceDashboard();
    setShowBulkMarkPaidDialog(false);
    setIsBulkMarkingPaid(false);
    setBulkBusyAction(null);
    setBulkProgressLabel(null);
    setSelectedInvoices(new Set());
    toast({
      title: "Mark paid complete",
      description: describeBulkOutcome(succeeded, skipped, failed, "settled"),
    });
  }, [
    bulkSelectedRows,
    currentOrganization?.id,
    describeBulkOutcome,
    invoiceBalanceDue,
    queryClient,
    refreshInvoiceDashboard,
    toast,
    user?.id,
  ]);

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
  }, [debouncedSearch, itemsPerPage, periodFilter, paymentStatusFilter, deliveryFilter, userFilter, startDate, endDate]);

  useEffect(() => {
    const merged = mergeActivityNavigationState(
      location.state as { refreshSalesList?: boolean; paymentStatusFilter?: string[] } | null,
      currentOrganization?.id,
      "sales-invoice-dashboard",
    );
    if (merged?.paymentStatusFilter && Array.isArray(merged.paymentStatusFilter) && merged.paymentStatusFilter.length > 0) {
      setPaymentStatusFilter(merged.paymentStatusFilter);
      setCurrentPage(1);
      window.history.replaceState({}, document.title);
      return;
    }
    if (!merged?.refreshSalesList) return;
    setCurrentPage(1);
    void queryClient.invalidateQueries({ queryKey: ["invoice-dashboard-unified"] });
    void queryClient.invalidateQueries({ queryKey: ["sales-invoice-dashboard"] });
    window.history.replaceState({}, document.title);
  }, [location.key, location.state, currentOrganization?.id, queryClient]);

  const handlePageSizeChange = (value: string) => {
    setItemsPerPage(Number(value));
    setCurrentPage(1);
  };

  const getPageStyle = () => {
    if (activePrintTemplate === 'krishna-mobile-a5') {
      return appendInvoicePrintVisibilityCss(getKrishnaA5HorizontalPrintPageStyle());
    }

    if (activePrintTemplate === 'retail-erp-preprinted') {
      const isA5 =
        effectiveSaleBillFormat === 'a5' || effectiveSaleBillFormat === 'a5-horizontal';
      const isA5Landscape = effectiveSaleBillFormat === 'a5-horizontal';
      const pageSize = isA5Landscape
        ? '210mm 148mm'
        : isA5
          ? '148mm 210mm'
          : '210mm 297mm';
      const contentW = isA5Landscape ? '210mm' : isA5 ? '148mm' : '210mm';
      const contentH = isA5Landscape ? '148mm' : isA5 ? '210mm' : '297mm';
      return appendInvoicePrintVisibilityCss(`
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
    `);
    }

    if (isA5PortraitInvoiceTemplate(activePrintTemplate)) {
      return appendInvoicePrintVisibilityCss(`
      @page {
        size: A5 portrait;
        margin: 4mm;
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
        .retail-erp-items-grow {
          overflow: hidden !important;
          min-height: 0 !important;
        }
      }
    `);
    }

    const format = effectiveSaleBillFormat;
    let size = 'A4 portrait';
    let margin = '5mm';
    
    switch (format) {
      case 'a5':
        size = 'A5 portrait';
        margin = '2mm';
        break;
      case 'a5-horizontal':
        size = 'A5 landscape';
        margin = '2mm';
        break;
      case 'thermal': {
        const thermalPage = posThermalPageCss(saleThermalPaper);
        return `
      @page {
        size: ${thermalPage.pageSize};
        margin: 0;
      }
      ${getThermalReceiptPageStyleFragment(saleThermalPaper)}
      @media print {
        html, body {
          width: ${thermalPage.sourceWidth} !important;
          max-width: ${thermalPage.sourceWidth} !important;
          margin: 0 !important;
          padding: 0 !important;
          height: auto !important;
        }
        .invoice-print-source-screen,
        .invoice-print-source,
        .invoice-print-root {
          width: ${thermalPage.sourceWidth} !important;
          max-width: ${thermalPage.sourceWidth} !important;
          margin: 0 !important;
          transform: none !important;
          zoom: 1 !important;
        }
      }
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}
    `;
      }
      default: // a4
        size = isA4LandscapeInvoiceTemplate(activePrintTemplate) ? 'A4 landscape' : 'A4 portrait';
        margin = '6mm';
        break;
    }
    
    return appendInvoicePrintVisibilityCss(`
      @page {
        size: ${size};
        margin: ${margin};
      }
      @media print {
        html, body {
          width: 100%;
          height: auto;
          margin: 0;
          padding: 0;
          overflow: visible;
        }
      }
    `);
  };

  const handlePrintRef = useRef<() => void>(() => {});
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    pageStyle: getPageStyle(),
    onAfterPrint: () => {
      setInvoiceToPrint(null);
      setDirectPrintTemplate(null);
      toast({
        title: "Success",
        description: "Invoice printed successfully",
      });
    },
  });

  // Latest handlePrint (its page style follows the format picked at print time).
  handlePrintRef.current = handlePrint;

  const ensureSaleItems = async (invoice: any) => {
    const needsItems = !invoice.sale_items || invoice.sale_items.length === 0;
    const needsCustomerGst = invoice.customer_id && !invoice.customers?.gst_number;
    const needsCustomerPoints = invoice.customer_id && invoice.customers?.points_balance == null;
    const needsCnAdjustDate =
      Number(invoice.sale_return_adjust || 0) > 0.005 && !invoice.cn_adjust_date;
    // The bill's own GST type: without it the print falls back to the shop's default (RAJHANS
    // INV/26-27/2, Inclusive, printed as Exclusive with a made-up Disc 4.76 %).
    const needsTaxType = invoice.tax_type === undefined;
    
    if (!needsItems && !needsCustomerGst && !needsCustomerPoints && !needsCnAdjustDate && !needsTaxType && invoice.financerDetails) {
      return invoice;
    }
    
    try {
      let saleItems = invoice.sale_items || [];
      let updatedInvoice = { ...invoice };
      
      // Fetch sale items if needed
      if (needsItems) {
        const { data: items, error } = await supabase
          .from('sale_items')
          .select('*')
          .eq('sale_id', invoice.id)
          .is('deleted_at', null)
          .order('created_at', { ascending: true });
        if (error) throw error;
        saleItems = items || [];
        
        // Fetch product details (brand, color, style) for the items
        if (saleItems.length > 0) {
          const productIds = [...new Set(saleItems.map((i: any) => i.product_id).filter(Boolean))] as string[];
          if (productIds.length > 0) {
            const { data: products } = await supabase
              .from('products')
              .select('id, brand, color, style')
              .in('id', productIds);
            
            if (products) {
              const productMap = Object.fromEntries(products.map(p => [p.id, p]));
              saleItems.forEach((item: any) => {
                item.products = productMap[item.product_id] || null;
              });
            }
          }
        }
        updatedInvoice.sale_items = saleItems;
      }
      
      if (needsTaxType) {
        const { data: sale } = await supabase.from('sales').select('tax_type').eq('id', invoice.id).maybeSingle();
        updatedInvoice.tax_type = (sale as { tax_type?: string | null } | null)?.tax_type ?? null;
      }

      // Fetch customer GST number if not already loaded via join
      if (needsCustomerGst || needsCustomerPoints) {
        const { data: customer } = await supabase
          .from('customers')
          .select('gst_number, transport_details, points_balance')
          .eq('id', invoice.customer_id)
          .single();
        if (customer) {
          updatedInvoice.customers = {
            ...(invoice.customers || {}),
            gst_number: customer.gst_number,
            transport_details: customer.transport_details,
            points_balance: customer.points_balance,
          };
        }
      }
      
      // Fetch financer/EMI details if available
      if (!updatedInvoice.financerDetails) {
        let financerQuery = supabase
          .from('sale_financer_details')
          .select('*')
          .eq('sale_id', invoice.id);
        if (currentOrganization?.id) {
          financerQuery = financerQuery.eq('organization_id', currentOrganization.id);
        }
        const { data: financer } = await financerQuery.maybeSingle();
        updatedInvoice.financerDetails =
          mapSaleFinancerDetailsForInvoice(financer as Record<string, unknown>) ?? undefined;
      }

      // Resolve CN adjust date for bill print Note when list row lacked cn_adjust_date.
      if (
        Number(updatedInvoice.sale_return_adjust || 0) > 0.005 &&
        !updatedInvoice.cn_adjust_date
      ) {
        const [{ data: cnVouchers }, { data: linkedReturns }] = await Promise.all([
          supabase
            .from("voucher_entries")
            .select("reference_id, voucher_date, voucher_type, payment_method, description")
            .eq("reference_id", invoice.id)
            .eq("voucher_type", "receipt")
            .is("deleted_at", null),
          supabase
            .from("sale_returns")
            .select("linked_sale_id, return_date")
            .eq("linked_sale_id", invoice.id)
            .is("deleted_at", null),
        ]);
        updatedInvoice.cn_adjust_date = resolveCnAdjustDateForSale(
          invoice.id,
          cnVouchers || [],
          linkedReturns || [],
        );
      }
      
      return updatedInvoice;
    } catch (err) {
      console.error('Error fetching sale items for print:', err);
      return { ...invoice, sale_items: invoice.sale_items || [] };
    }
  };

  const isThermalSaleBill = effectiveSaleBillFormat === "thermal";

  const handleBulkPrintJob = useReactToPrint({
    contentRef: bulkPrintRef,
    pageStyle: `${getPageStyle()}\n${buildBulkInvoicePrintCss(isThermalSaleBill)}`,
    onAfterPrint: () => {
      bulkPrintRef.current?.replaceChildren();
    },
  });

  /**
   * Bulk Print: render each selected invoice once, keep a copy, then send all of
   * them as ONE job. Desktop app prints straight to the printer (no dialog);
   * the browser shows a single print dialog for every bill.
   */
  const handleBulkPrint = useCallback(async () => {
    const container = bulkPrintRef.current;
    if (!bulkSelectedRows.length || !container) return;
    const rows = [...bulkSelectedRows];
    const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    let ready = 0;
    let failed = 0;

    setBulkBusyAction("print");
    container.replaceChildren();
    try {
      // Every ticked bill's lines, customer and finance details in a few batched reads (was 4-5
      // requests per bill, bill after bill). A failed load falls back to one bill at a time.
      let prepared: Awaited<ReturnType<typeof loadBulkPrintInvoices>>["invoices"] | null = null;
      if (currentOrganization?.id) {
        setBulkProgressLabel(`Loading ${rows.length} invoice${rows.length === 1 ? "" : "s"}…`);
        try {
          const loaded = await loadBulkPrintInvoices(currentOrganization.id, rows);
          prepared = loaded.invoices;
          // The invoice looks up the customer's "Print on bill" details itself: answer it now.
          loaded.customerPrint?.forEach((details, customerId) => {
            queryClient.setQueryData(["invoice-customer-print", currentOrganization.id, customerId], details);
          });
        } catch {
          prepared = null;
        }
      }
      for (let i = 0; i < rows.length; i++) {
        setBulkProgressLabel(`Preparing ${i + 1}/${rows.length}…`);
        try {
          const withItems = prepared?.[i] ?? (await ensureSaleItems(rows[i]));
          // Unmount the previous bill first so we never copy stale content.
          setInvoiceToPrint(null);
          await nextFrame();
          setInvoiceToPrint(withItems);
          await new Promise<void>((resolve) => waitForPrintReady(printRef, resolve));
          const el = printRef.current;
          if (!el) throw new Error("Invoice not rendered");
          const page = document.createElement("div");
          page.className = BULK_INVOICE_PRINT_PAGE_CLASS;
          page.appendChild(el.cloneNode(true));
          container.appendChild(page);
          ready++;
        } catch {
          failed++;
        }
      }
      setInvoiceToPrint(null);

      if (ready === 0) {
        toast({ title: "Print failed", description: "Could not prepare the selected invoices.", variant: "destructive" });
        return;
      }

      setBulkProgressLabel(`Printing ${ready} invoice${ready === 1 ? "" : "s"}…`);
      await nextFrame();

      if (isElectron()) {
        const html = injectCssIntoHtmlDocument(
          extractInvoiceHTML(container, isThermalSaleBill ? { thermalPaper: saleThermalPaper } : undefined),
          `${getPageStyle()}\n${buildBulkInvoicePrintCss(isThermalSaleBill)}`,
        );
        const result = await appPrint(
          isThermalSaleBill
            ? { type: "receipt", html, thermalPaper: saleThermalPaper }
            : { type: "invoice", html, preferCSSPageSize: true },
        );
        if (result.success) {
          container.replaceChildren();
          toast({ title: "Sent to printer", description: describeBulkOutcome(ready, 0, failed, "printed") });
          return;
        }
        toast({
          title: "Direct print failed, opening the print dialog",
          description: result.error || undefined,
          variant: "destructive",
        });
      }

      handleBulkPrintJob();
      toast({
        title: "Print ready",
        description: describeBulkOutcome(ready, 0, failed, "in one print job"),
      });
    } finally {
      setBulkBusyAction(null);
      setBulkProgressLabel(null);
    }
  }, [bulkSelectedRows, currentOrganization?.id, describeBulkOutcome, handleBulkPrintJob, isThermalSaleBill, queryClient, saleThermalPaper, toast]);

  const printFormatChoices = useMemo(() => getPrintFormatChoices(saleSettings), [saleSettings]);

  const handlePrintInvoice = async (invoice: any) => {
    if (printFormatChoices) {
      setFormatPickInvoice(invoice);
      return;
    }
    const invoiceWithItems = await ensureSaleItems(invoice);
    setInvoiceToPrint(invoiceWithItems);
    // Direct print without preview (Invoice Preview Dialog setting removed Dec 2026).
    // The row's Preview action still opens the preview.
    waitForPrintReady(printRef, () => {
      handlePrint();
    });
  };

  const getInvoicePreviewItems = useCallback(
    (invoice: any) =>
      (loadedItems[invoice.id] || invoice.sale_items || []).map((item: any, index: number) => ({
        sr: index + 1,
        particulars: item.product_name,
        productId: item.product_id,
        size: item.size,
        barcode: item.barcode || "",
        hsn: item.hsn_code || "",
        sp: item.mrp,
        mrp: item.mrp,
        qty: item.quantity,
        rate: item.unit_price,
        total: item.line_total,
        color: item.color || item.products?.color || "",
        brand: item.products?.brand || "",
        style: item.products?.style || "",
        gstPercent: item.gst_percent || 0,
        discountPercent: item.discount_percent || 0,
        itemNotes: item.item_notes || "",
      })),
    [loadedItems],
  );

  const renderInvoiceForPreview = useCallback(
    (format: string) => {
      if (!invoiceToPrint) return null;
      const needsItems =
        previewHydrating &&
        (!invoiceToPrint.sale_items || invoiceToPrint.sale_items.length === 0);
      if (needsItems) {
        return (
          <div data-invoice-loading className="p-6 text-sm text-muted-foreground">
            Loading preview…
          </div>
        );
      }
      return (
        <InvoiceWrapper
          customerId={(invoiceToPrint as { customer_id?: string | null }).customer_id ?? null}
          format={format}
          billNo={invoiceToPrint.sale_number}
          b2bDetails={(invoiceToPrint as { b2b_details?: SaleB2BDetails | null }).b2b_details ?? null}
          date={new Date(invoiceToPrint.sale_date)}
          dueDate={invoiceToPrint.due_date || null}
          customerName={invoiceToPrint.customer_name}
          customerAddress={invoiceToPrint.customer_address || ""}
          shippingAddress={invoiceToPrint.shipping_address || ""}
          customerMobile={invoiceToPrint.customer_phone || ""}
          customerGSTIN={invoiceToPrint.customers?.gst_number || ""}
          template={previewTemplateOverride || invoiceTemplate}
          showMRP={(settings?.sale_settings as any)?.show_mrp_column ?? false}
          showHSN={(settings?.sale_settings as any)?.show_hsn_column ?? true}
          items={getInvoicePreviewItems(invoiceToPrint)}
          subTotal={invoiceToPrint.gross_amount}
          discount={(invoiceToPrint.discount_amount || 0) + (invoiceToPrint.flat_discount_amount || 0)}
          saleReturnAdjust={invoiceToPrint.sale_return_adjust || 0}
          grandTotal={invoiceToPrint.net_amount}
          cashPaid={invoiceToPrint.payment_method === "cash" ? invoiceToPrint.net_amount : 0}
          upiPaid={invoiceToPrint.payment_method === "upi" ? invoiceToPrint.net_amount : 0}
          paymentMethod={invoiceToPrint.payment_method}
          cashAmount={invoiceToPrint.cash_amount || 0}
          upiAmount={invoiceToPrint.upi_amount || 0}
          cardAmount={invoiceToPrint.card_amount || 0}
          paidAmount={invoiceToPrint.paid_amount || 0}
          salesman={invoiceToPrint.salesman || ""}
          notes={invoiceToPrint.notes || ""}
          pointsBalance={invoiceToPrint.customer_id ? Number(invoiceToPrint.customers?.points_balance ?? 0) : undefined}
          cnAdjustDate={invoiceToPrint.cn_adjust_date || null}
          otherCharges={invoiceToPrint.other_charges || 0}
          roundOff={Number(invoiceToPrint.round_off ?? 0)}
          taxType={invoiceToPrint.tax_type || undefined}
          financerDetails={invoiceToPrint.financerDetails || null}
        />
      );
    },
    [getInvoicePreviewItems, invoiceTemplate, invoiceToPrint, previewHydrating, previewTemplateOverride, settings?.sale_settings],
  );

  /** Format picked: print straight away in that layout, no Print Preview window (Tausif, 18 Dec 2026). */
  const handlePrintFormatChosen = useCallback(
    (template: string) => {
      const invoice = formatPickInvoice;
      setFormatPickInvoice(null);
      if (!invoice) return;
      void (async () => {
        const invoiceWithItems = await ensureSaleItems(invoice);
        setDirectPrintTemplate(template === invoiceTemplate ? null : template);
        setInvoiceToPrint(invoiceWithItems);
        // One frame so the hidden copy redraws in the picked layout before the wait starts.
        requestAnimationFrame(() =>
          waitForPrintReady(printRef, () => {
            handlePrintRef.current();
          }),
        );
      })();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [formatPickInvoice, invoiceTemplate],
  );

  const previewDefaultFormat = previewTemplateOverride
    ? resolveSaleBillFormat(
        previewTemplateOverride,
        (billFormat || saleSettings?.sales_bill_format || "a4") as PosBillFormat,
        saleSettings?.invoice_paper_format,
      )
    : effectiveSaleBillFormat || "a4";

  const closeOrOpenPrintPreview = (open: boolean) => {
    setShowPrintPreview(open);
    if (!open) setPreviewTemplateOverride(null);
  };

  const handleViewInvoicePreview = async (invoice: any) => {
    setInvoiceToPrint(invoice);
    setPreviewHydrating(true);
    setShowPrintPreview(true);
    try {
      const invoiceWithItems = await ensureSaleItems(invoice);
      setInvoiceToPrint(invoiceWithItems);
    } finally {
      setPreviewHydrating(false);
    }
  };

  const waitForInvoicePrintDom = useCallback((): Promise<HTMLElement | null> => {
    const MAX_WAIT = 10000;
    const startTime = Date.now();
    return new Promise((resolve) => {
      const poll = () => {
        const el = printRef.current;
        const text = (el?.textContent || "").trim();
        const hasLoadingAttr = el?.querySelector("[data-invoice-loading]") !== null;
        const isReady =
          !!el &&
          el.childElementCount > 0 &&
          !hasLoadingAttr &&
          text.length > 32 &&
          !/^loading\.?\.?\.?$/i.test(text);
        if (isReady) return resolve(el);
        if (Date.now() - startTime > MAX_WAIT) return resolve(null);
        setTimeout(poll, 250);
      };
      poll();
    });
  }, []);

  const captureInvoicePdfForWhatsApp = useCallback(
    async (invoice: any): Promise<string | null> => {
      const invoiceWithItems = await ensureSaleItems(invoice);
      const pdfTemplate = resolveWappConnectPdfInvoiceTemplate(
        invoiceTemplate,
        whatsAppAPISettings?.wappconnect_pdf_invoice_template,
      );
      setWappConnectCaptureTemplate(pdfTemplate);
      setInvoiceToPrint(invoiceWithItems);
      try {
        await new Promise((resolve) => setTimeout(resolve, isMobile ? 600 : 200));
        const el = await waitForInvoicePrintDom();
        if (!el) return null;
        return (
          (await captureElementToPdfBase64(el, {
            extraSettleMs: 300,
            wappConnectPdf: isWappConnectSendProvider(whatsAppAPISettings?.send_provider),
          })) || null
        );
      } finally {
        setWappConnectCaptureTemplate(null);
        setInvoiceToPrint(null);
      }
    },
    [
      ensureSaleItems,
      invoiceTemplate,
      isMobile,
      waitForInvoicePrintDom,
      whatsAppAPISettings?.send_provider,
      whatsAppAPISettings?.wappconnect_pdf_invoice_template,
    ],
  );

  const handleDownloadPDF = async (invoice: any) => {
    const invoiceWithItems = await ensureSaleItems(invoice);
    setInvoiceToPrint(invoiceWithItems);
    toast({
      title: "Generating PDF",
      description: "Please wait while PDF is being generated...",
    });

    try {
      await new Promise((resolve) => setTimeout(resolve, isMobile ? 600 : 200));

      const ready = await waitForInvoicePrintDom();
      if (!ready) {
        throw new Error('Invoice template failed to render');
      }

      const pageFormat =
        effectiveSaleBillFormat === 'thermal'
          ? 'thermal'
          : effectiveSaleBillFormat === 'a5' || effectiveSaleBillFormat === 'a5-horizontal'
            ? 'a5'
            : 'a4';

      const blob = await captureElementToPdfBlob(ready, {
        pageFormat,
        thermalPaper: saleThermalPaper,
        mobileOptimized: isNativeApp || shouldUseMobileDocumentDelivery(),
      });

      const fileName = `Invoice_${invoice.sale_number}_${format(new Date(invoice.sale_date), 'ddMMyyyy')}.pdf`;
      const result = await deliverPdfBlob(blob, fileName);

      toast({
        title: 'Success',
        description:
          result === 'shared'
            ? 'Invoice shared — choose Save to Files or a printer app'
            : result === 'opened'
              ? 'Invoice PDF opened — use Save or Print from the viewer'
              : 'PDF downloaded successfully',
      });
    } catch (error) {
      console.error('Error generating PDF:', error);
      toast({
        title: 'Error',
        description: 'Failed to generate PDF',
        variant: 'destructive',
      });
    } finally {
      setInvoiceToPrint(null);
    }
  };

  const handleWhatsAppShare = async (invoice: any) => {
    if (!invoice.customer_phone) {
      toast({
        title: "No Phone Number",
        description: "Customer phone number is required to send WhatsApp message",
        variant: "destructive",
      });
      return;
    }

    const invoiceUrl = buildSaleInvoiceViewUrl(invoice.id);
    
    let customerBalance = 0;
    let customerAdvance = 0;
    if (invoice.customer_id && currentOrganization?.id) {
      try {
        const snap = await fetchCustomerFinancialSnapshot(
          supabase,
          currentOrganization.id,
          invoice.customer_id
        );
        // Bills still unpaid, advance beside it (shop rule, Nov 2026).
        ({ billsDue: customerBalance, advance: customerAdvance } = snapshotBillsDueAndAdvance(snap));
      } catch {
        customerBalance = 0;
      }
    }
    
    // Use template for message - no product items, just invoice details + link
    const templateMessage = formatMessage('sales_invoice', {
      sale_number: invoice.sale_number,
      customer_name: invoice.customer_name,
      customer_phone: invoice.customer_phone,
      sale_date: invoice.sale_date,
      net_amount: invoice.net_amount,
      payment_status: invoice.payment_status,
      cash_amount: invoice.cash_amount,
      card_amount: invoice.card_amount,
      upi_amount: invoice.upi_amount,
      paid_amount: invoice.paid_amount,
      sale_return_adjust: Number(invoice.sale_return_adjust || 0),
      customer_id: invoice.customer_id,
      organization_id: currentOrganization?.id,
    }, undefined, customerBalance, {
      invoiceLink: invoiceUrl,
      organizationName: currentOrganization?.name || '',
      advanceAvailable: customerAdvance,
    });

    sendWhatsApp(invoice.customer_phone, templateMessage);
  };

  // Resend WhatsApp using API (for WhatsApp API enabled customers)
  const handleResendWhatsAppAPI = async (invoice: any) => {
    if (!invoice.customer_phone) {
      toast({
        title: "No Phone Number",
        description: "Customer phone number is required to send WhatsApp message",
        variant: "destructive",
      });
      return;
    }

    if (!whatsAppAPISettings?.is_active || !currentOrganization?.id) {
      toast({
        title: "WhatsApp API Inactive",
        description: "Enable WhatsApp API integration before resending",
        variant: "destructive",
      });
      return;
    }

    try {
      const totalQty = invoice.total_qty || 0;
      const saleData = {
        sale_id: invoice.id,
        org_slug: currentOrganization?.slug,
        sale_number: invoice.sale_number,
        customer_name: invoice.customer_name,
        customer_phone: invoice.customer_phone,
        sale_date: invoice.sale_date,
        net_amount: invoice.net_amount,
        gross_amount: invoice.gross_amount,
        discount_amount: invoice.discount_amount,
        paid_amount: invoice.paid_amount || 0,
        sale_return_adjust: Number(invoice.sale_return_adjust || 0),
        payment_status: invoice.payment_status,
        items_count: totalQty,
        salesman: invoice.salesman,
        organization_name: currentOrganization?.name,
        organization_id: currentOrganization?.id,
        bill_context: "sale",
        invoice_paper_format: saleSettings?.invoice_paper_format || "",
        sales_bill_format: saleSettings?.sales_bill_format || "",
        pos_bill_format: saleSettings?.pos_bill_format || "",
        invoice_template: saleSettings?.invoice_template || "",
        // The bill / Bills & Offers app link, as on a new bill ("" when Customer page is off).
        customer_page_link: await createCustomerPageLinkForWhatsApp(currentOrganization.id, invoice.id),
      };

      await resendSaleInvoiceWhatsApp({
        phone: invoice.customer_phone,
        saleId: invoice.id,
        saleNumber: invoice.sale_number,
        customerName: invoice.customer_name,
        netAmount: Number(invoice.net_amount || 0),
        saleData,
        waSettings: whatsAppAPISettings,
        organizationId: currentOrganization.id,
        organizationName: currentOrganization.name || "",
        sendMessageAsync,
        capturePdfBase64: () => captureInvoicePdfForWhatsApp(invoice),
        manualResend: true,
      });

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
    } finally {
      setInvoiceToPrint(null);
    }
  };

  const handleCopyLink = async (invoice: any) => {
    copyInvoiceLink(buildSaleInvoiceViewUrl(invoice.id));
  };

  const openPaymentDialog = (invoice: any) => {
    setSelectedInvoiceForPayment(invoice);
    const pendingAmount = Math.round(invoiceOutstandingAmount(invoice));
    setPaidAmount(Math.max(0, pendingAmount).toString());
    setPaymentDate(new Date());
    setPaymentMode("cash");
    setReceivingBankAccountId(null);
    setPaymentNarration("");
    setPaymentChequeNumber("");
    setPaymentChequeDate("");
    setAdvanceBalance(0);
    setAdvanceFromBookings(0);
    setLockedAdvanceReleasable(0);
    setIsRepairingLockedAdvance(false);
    setIsFetchingAdvance(false);
    setAvailableCNBalance(0);
    setIsFetchingCN(false);
    setShowPaymentDialog(true);
  };

  const handlePaymentModeChange = async (mode: string) => {
    setPaymentMode(mode);
    if (!paymentMethodNeedsReceivingBank(mode)) {
      setReceivingBankAccountId(null);
    }
    if (mode === "advance" && selectedInvoiceForPayment?.customer_id) {
      setIsFetchingAdvance(true);
      setLockedAdvanceReleasable(0);
      try {
        const customerId = selectedInvoiceForPayment.customer_id;
        // Fetch advance booking balance
        const bookingBalance = await getAvailableAdvanceBalance(customerId);
        setAdvanceFromBookings(bookingBalance);

        // Only true unused advance bookings (customer_advances where amount > used_amount) are spendable.
        // Customer overpayments / refund liabilities must be returned via Refund or converted into a new
        // Advance booking — they cannot be re-spent here as advance.
        setAdvanceBalance(bookingBalance);
        const pendingAmount = invoiceOutstandingAmount(selectedInvoiceForPayment);
        setPaidAmount(Math.min(bookingBalance, pendingAmount).toString());

        // Party Cr after S/R on advance-paid invoices leaves used_amount locked — detect releasable.
        if (bookingBalance <= 0.5 && currentOrganization?.id) {
          const locked = await diagnoseExcessAdvanceForCustomer(
            currentOrganization.id,
            customerId,
          );
          setLockedAdvanceReleasable(locked.totalReleasable);
        }
      } catch (error) {
        console.error("Failed to fetch advance balance:", error);
        setAdvanceBalance(0);
        setAdvanceFromBookings(0);
        setLockedAdvanceReleasable(0);
      } finally {
        setIsFetchingAdvance(false);
      }
    }

    // Fetch credit note balance when credit_note mode is selected
    if (mode === "credit_note" && selectedInvoiceForPayment?.customer_id) {
      setIsFetchingCN(true);
      try {
        const { total: totalAvailable } = await getAvailableCN(
          supabase,
          selectedInvoiceForPayment.customer_id,
          currentOrganization!.id,
          { includeUnlinkedAdjusted: true },
        );

        setAvailableCNBalance(totalAvailable);
        const pendingAmount = invoiceOutstandingAmount(selectedInvoiceForPayment);
        setPaidAmount(Math.min(totalAvailable, pendingAmount).toString());
      } catch (error) {
        console.error("Failed to fetch CN balance:", error);
        setAvailableCNBalance(0);
      } finally {
        setIsFetchingCN(false);
      }
    }
  };

  const handleRecordPayment = async () => {
    if (!selectedInvoiceForPayment || !paidAmount) return;
    // Ref lock BEFORE any await — React state alone cannot stop double-click races
    // during fresh outstanding assert / advance balance checks (INV/362 class).
    if (recordingPaymentRef.current || isRecordingPayment) return;
    recordingPaymentRef.current = true;
    setIsRecordingPayment(true);

    try {
    const amount = parseFloat(paidAmount);
    if (isNaN(amount) || amount <= 0) {
      toast({
        title: "Invalid Amount",
        description: "Please enter a valid payment amount",
        variant: "destructive",
      });
      return;
    }

    const currentPaid = selectedInvoiceForPayment.paid_amount || 0;
    const currentCNAdjust = selectedInvoiceForPayment.sale_return_adjust || 0;
    const orgIdForChecks = currentOrganization!.id;
    const customerIdForChecks = selectedInvoiceForPayment.customer_id;

    // Local checks first, so a missing bank / customer never waits on the network.
    const bankValidation = validateReceivingBankForSave(
      paymentMode,
      bankAccounts,
      receivingBankAccountId,
    );
    if (!bankValidation.ok) {
      toast({
        title: "Bank Account Required",
        description: "message" in bankValidation ? bankValidation.message : "Select a bank account.",
        variant: "destructive",
      });
      return;
    }
    const resolvedReceivingBankAccountId = bankValidation.bankAccountId;

    if (paymentMode === "credit_note" && !customerIdForChecks) {
      toast({
        title: "Customer Required",
        description: "Credit note payment requires a customer on this invoice.",
        variant: "destructive",
      });
      return;
    }

    // Independent pre-write reads run together (one wait instead of three or four):
    // outstanding cap, live advance / CN balance for the chosen mode, and the GL flag.
    const acctGlPromise = supabase
      .from("settings")
      .select("accounting_engine_enabled")
      .eq("organization_id", orgIdForChecks)
      .maybeSingle()
      .then((res) => res);
    const liveAdvancePromise =
      paymentMode === "advance" && customerIdForChecks
        ? getAvailableAdvanceBalance(customerIdForChecks).then(
            (balance): { balance: number; error: unknown } => ({ balance, error: null }),
            (error: unknown): { balance: number; error: unknown } => ({
              balance: 0,
              error: error ?? new Error("advance check failed"),
            }),
          )
        : null;
    const liveCnPromise =
      paymentMode === "credit_note" && customerIdForChecks
        ? getAvailableCN(supabase, customerIdForChecks, orgIdForChecks, {
            includeUnlinkedAdjusted: true,
          }).then(
            (cn): { cn: Awaited<ReturnType<typeof getAvailableCN>> | null; error: unknown } => ({ cn, error: null }),
            (error: unknown): { cn: Awaited<ReturnType<typeof getAvailableCN>> | null; error: unknown } => ({
              cn: null,
              error: error ?? new Error("CN check failed"),
            }),
          )
        : null;

    await assertCustomerPaymentWithinOutstandingCap(supabase, {
      organizationId: orgIdForChecks,
      saleIds: [selectedInvoiceForPayment.id],
      proposedSettlement: amount,
    });

    // Hard guard: re-verify available advance balance from customer_advances at write time.
    if (liveAdvancePromise) {
      const liveAdvance = await liveAdvancePromise;
      if (liveAdvance.error) {
        console.error("Advance balance check failed:", liveAdvance.error);
        toast({
          title: "Error",
          description: "Could not verify advance balance. Please retry.",
          variant: "destructive",
        });
        return;
      }
      if (amount > liveAdvance.balance + 0.01) {
        toast({
          title: "Insufficient Advance Balance",
          description: `Customer has only ₹${liveAdvance.balance.toFixed(2)} unused advance. Cannot adjust ₹${amount.toFixed(2)}.`,
          variant: "destructive",
        });
        return;
      }
    }

    // Live CN pool, read once: checks the balance here and feeds the FIFO apply below.
    let liveCnReturns: Awaited<ReturnType<typeof getAvailableCN>>["returns"] = [];
    if (liveCnPromise) {
      const liveCn = await liveCnPromise;
      if (liveCn.error || !liveCn.cn) {
        console.error("CN balance check failed:", liveCn.error);
        toast({
          title: "Error",
          description: "Could not verify credit note balance. Please retry.",
          variant: "destructive",
        });
        return;
      }
      if (amount > liveCn.cn.total + 0.01) {
        toast({
          title: "Insufficient CN Balance",
          description: `Customer has only ₹${liveCn.cn.total.toFixed(2)} unused credit note balance. Cannot apply ₹${amount.toFixed(2)}.`,
          variant: "destructive",
        });
        return;
      }
      liveCnReturns = liveCn.cn.returns;
    }

      const saleSnapshot = {
        paid_amount: Number(selectedInvoiceForPayment.paid_amount || 0),
        payment_status: selectedInvoiceForPayment.payment_status,
        payment_method: selectedInvoiceForPayment.payment_method,
        payment_date: (selectedInvoiceForPayment as { payment_date?: string | null }).payment_date ?? null,
        sale_return_adjust: Number(selectedInvoiceForPayment.sale_return_adjust || 0),
      };

      const { data: acctGlRow } = await acctGlPromise;
      const postLedgerSi = isAccountingEngineEnabled(
        acctGlRow as { accounting_engine_enabled?: boolean } | null
      );

      const isCreditNoteMode = paymentMode === "credit_note";
      const bookingDeductionForRollback =
        !isCreditNoteMode && paymentMode === "advance" && selectedInvoiceForPayment.customer_id
          ? amount
          : 0;

      let saleReturnRollbackRows: Array<{
        id: string;
        credit_status: string;
        linked_sale_id: string | null;
        credit_available_balance: number | null;
      }> = [];
      let cnFifoChunks: CnFifoVoucherChunk[] = [];

      let effectivePaidAmount = currentPaid;
      let effectiveCNAdjust = currentCNAdjust;

      if (isCreditNoteMode) {
        const cnPool = liveCnReturns
          .filter((r) => r.available > 0.005)
          .map((r) => ({ ...r }));

        const poolIds = cnPool.map((r) => r.id);
        if (poolIds.length > 0) {
          const { data: srPreRows } = await supabase
            .from("sale_returns")
            .select("id, credit_status, linked_sale_id, credit_available_balance")
            .in("id", poolIds);
          saleReturnRollbackRows = (srPreRows || []).map((sr) => {
            const cab = (sr as { credit_available_balance?: number | null }).credit_available_balance;
            return {
              id: sr.id as string,
              credit_status: String((sr as { credit_status?: string }).credit_status || "pending"),
              linked_sale_id: (sr as { linked_sale_id?: string | null }).linked_sale_id ?? null,
              credit_available_balance:
                cab != null && !Number.isNaN(Number(cab)) ? Number(cab) : null,
            };
          });
        }

        const fifo = await applyCreditNoteFifoToSale(supabase, {
          organizationId: currentOrganization!.id,
          saleId: selectedInvoiceForPayment.id,
          amount,
          cnPool,
          customerNameFallback: selectedInvoiceForPayment.customer_name,
          adjustedBy: user?.id ?? null,
          notes: paymentNarration.trim() || null,
        });
        cnFifoChunks = fifo.chunks;

        const { data: saleAfterCn, error: saleAfterCnErr } = await supabase
          .from("sales")
          .select("paid_amount, sale_return_adjust, payment_status")
          .eq("id", selectedInvoiceForPayment.id)
          .maybeSingle();
        if (saleAfterCnErr) throw saleAfterCnErr;
        effectivePaidAmount = Number(saleAfterCn?.paid_amount || currentPaid);
        effectiveCNAdjust = Number(saleAfterCn?.sale_return_adjust || currentCNAdjust);
      } else {
        // paid_amount / payment_status written after voucher via applyRecomputedSalePaymentState
        effectivePaidAmount = currentPaid;
        effectiveCNAdjust = currentCNAdjust;
      }

      const payYmd = format(paymentDate, "yyyy-MM-dd");
      const baseVoucherDescription =
        paymentMode === "advance"
          ? `Adjusted from advance balance for invoice ${selectedInvoiceForPayment.sale_number}${paymentNarration ? " - " + paymentNarration : ""}`
          : paymentMode === "credit_note"
            ? `Credit note adjusted against invoice ${selectedInvoiceForPayment.sale_number}${paymentNarration ? " - " + paymentNarration : ""}`
            : `Payment received for invoice ${selectedInvoiceForPayment.sale_number}${paymentNarration ? " - " + paymentNarration : ""}${paymentMode === "cheque" ? chequeDescriptionSuffix(paymentChequeNumber, paymentChequeDate) : ""}`;
      const receivingBankAccount = resolvedReceivingBankAccountId
        ? bankAccounts.find((a) => a.id === resolvedReceivingBankAccountId) ?? null
        : null;
      const voucherDescription = receivingBankAccount
        ? appendReceivingBankToDescription(baseVoucherDescription, receivingBankAccount)
        : baseVoucherDescription;

      let voucherRowId: string | undefined;
      let receiptVoucherNumber = "";
      if (paymentMode === "advance" && selectedInvoiceForPayment.customer_id) {
        const { vouchers } = await consumeAdvanceFIFO(supabase, {
          customerId: selectedInvoiceForPayment.customer_id,
          organizationId: currentOrganization!.id,
          saleId: selectedInvoiceForPayment.id,
          requestedAmount: amount,
          voucherDate: payYmd,
          createdBy: user?.id ?? null,
        });
        voucherRowId = vouchers[vouchers.length - 1];
        if (voucherRowId) {
          const { data: vrow } = await supabase
            .from("voucher_entries")
            .select("voucher_number")
            .eq("id", voucherRowId)
            .maybeSingle();
          receiptVoucherNumber = String(vrow?.voucher_number || "");
        }
      } else if (!isCreditNoteMode) {
        const created = await createReceiptVoucher(supabase, {
          organizationId: currentOrganization!.id,
          referenceId: selectedInvoiceForPayment.id,
          amount,
          paymentMethod: paymentMode,
          description: voucherDescription,
          receivingBankAccountId: resolvedReceivingBankAccountId,
          voucherDate: payYmd,
          createdBy: user?.id ?? null,
        });
        voucherRowId = created.id;
        receiptVoucherNumber = created.voucher_number;
      } else if (cnFifoChunks.length > 0) {
        voucherRowId = cnFifoChunks[cnFifoChunks.length - 1].voucherEntryId;
        receiptVoucherNumber = cnFifoChunks
          .map((c) => c.voucherNumber)
          .filter(Boolean)
          .join(", ");
      }

      if (postLedgerSi && (voucherRowId || cnFifoChunks.length > 0)) {
        try {
          if (isCreditNoteMode) {
            for (const chunk of cnFifoChunks) {
              await recordCustomerCreditNoteApplicationJournalEntry(
                chunk.voucherEntryId,
                currentOrganization!.id,
                chunk.amount,
                payYmd,
                voucherDescription,
                supabase,
              );
            }
          } else if (paymentMode === "advance") {
            await recordCustomerAdvanceApplicationJournalEntry(
              voucherRowId,
              currentOrganization!.id,
              amount,
              payYmd,
              voucherDescription,
              supabase
            );
          } else {
            await recordCustomerReceiptJournalEntry(
              voucherRowId,
              currentOrganization!.id,
              amount,
              0,
              paymentMode,
              payYmd,
              voucherDescription,
              supabase
            );
          }
        } catch (glErr) {
          const glRefType =
            isCreditNoteMode
              ? "CustomerCreditNoteApplication"
              : paymentMode === "advance"
                ? "CustomerAdvanceApplication"
                : "CustomerReceipt";
          const voucherIdsToRevert = isCreditNoteMode
            ? cnFifoChunks.map((c) => c.voucherEntryId)
            : voucherRowId
              ? [voucherRowId]
              : [];
          // Clean-up after the ledger post failed. Each step runs even if an earlier one fails;
          // failures are logged to Admin Health (rollback:*) instead of being ignored.
          const rbCtx = { organizationId: currentOrganization!.id, recordId: selectedInvoiceForPayment.id };
          for (const vid of voucherIdsToRevert) {
            await rollbackStep(
              "invoice-payment:delete-journal",
              () => deleteJournalEntryByReference(currentOrganization!.id, glRefType, vid, supabase),
              { ...rbCtx, recordId: vid },
            );
            await rollbackStep(
              "invoice-payment:delete-voucher",
              () => supabase.from("voucher_entries").delete().eq("id", vid),
              { ...rbCtx, recordId: vid },
            );
          }
          if (bookingDeductionForRollback > 0 && selectedInvoiceForPayment.customer_id) {
            const customerId = selectedInvoiceForPayment.customer_id;
            await rollbackStep(
              "invoice-payment:restore-advance",
              () => reverseCustomerAdvanceFifo(supabase, currentOrganization!.id, customerId, bookingDeductionForRollback),
              rbCtx,
            );
          }
          await rollbackStep(
            "invoice-payment:restore-invoice",
            () =>
              supabase
                .from("sales")
                .update({
                  paid_amount: saleSnapshot.paid_amount,
                  payment_status: saleSnapshot.payment_status,
                  payment_method: saleSnapshot.payment_method,
                  payment_date: saleSnapshot.payment_date,
                  sale_return_adjust: saleSnapshot.sale_return_adjust,
                })
                .eq("id", selectedInvoiceForPayment.id),
            rbCtx,
          );
          for (const sr of saleReturnRollbackRows) {
            await rollbackStep(
              "invoice-payment:restore-sale-return",
              () =>
                supabase
                  .from("sale_returns")
                  .update({
                    credit_status: sr.credit_status,
                    linked_sale_id: sr.linked_sale_id,
                    credit_available_balance: sr.credit_available_balance,
                  })
                  .eq("id", sr.id),
              { ...rbCtx, recordId: sr.id },
            );
          }
          throw glErr;
        }
      }

      // Canonical sync: compute_sale_settlement after all vouchers are persisted.
      const payYmdFinal = format(paymentDate, "yyyy-MM-dd");
      const recomputed = await applyRecomputedSalePaymentState(
        selectedInvoiceForPayment.id,
        currentOrganization!.id,
        supabase,
      );

      // Write payment date/method and read back the settled figures in one round trip.
      const refreshedSaleCols = "paid_amount, net_amount, sale_return_adjust, payment_status";
      const { data: updatedSale, error: metaUpdErr } = await supabase
        .from("sales")
        .update({
          payment_date: payYmdFinal,
          payment_method: paymentMode,
        })
        .eq("id", selectedInvoiceForPayment.id)
        .eq("organization_id", currentOrganization!.id)
        .select(refreshedSaleCols)
        .maybeSingle();
      if (metaUpdErr) throw metaUpdErr;
      let refreshedSale = updatedSale;
      if (!refreshedSale) {
        // Update matched no row (should not happen): read it back as before.
        const { data: readBack, error: refreshedSaleError } = await supabase
          .from("sales")
          .select(refreshedSaleCols)
          .eq("id", selectedInvoiceForPayment.id)
          .single();
        if (refreshedSaleError) throw refreshedSaleError;
        refreshedSale = readBack;
      }

      const reconciledPaid = recomputed.skipped
        ? Number(refreshedSale?.paid_amount || 0)
        : recomputed.paidAmount;
      const reconciledStatus = recomputed.skipped
        ? String(refreshedSale?.payment_status || "pending")
        : recomputed.paymentStatus;
      const latestNet = Number(refreshedSale?.net_amount || selectedInvoiceForPayment.net_amount || 0);
      const latestSRAdjust = Number(refreshedSale?.sale_return_adjust || 0);
      const payableCap = Math.max(0, latestNet - latestSRAdjust);

      effectivePaidAmount = reconciledPaid;
      effectiveCNAdjust = latestSRAdjust;

      const orgId = currentOrganization!.id;
      const saleId = selectedInvoiceForPayment.id;
      const paymentOutstanding = Math.max(0, Math.round(payableCap - reconciledPaid));
      patchInvoiceDashboardPaymentFields(queryClient, orgId, saleId, {
        paid_amount: reconciledPaid,
        payment_status: reconciledStatus,
        outstanding: paymentOutstanding,
        sale_return_adjust: latestSRAdjust,
      });
      const prevOutstanding = Math.max(
        0,
        Math.round(latestNet - saleSnapshot.paid_amount - saleSnapshot.sale_return_adjust),
      );
      patchPosDashboardSalePayment(queryClient, orgId, saleId, {
        paid_amount: reconciledPaid,
        payment_status: reconciledStatus,
        payment_method: paymentMode,
        prevPaymentStatus: saleSnapshot.payment_status,
        netAmount: latestNet,
        outstandingCleared: Math.max(0, prevOutstanding - paymentOutstanding),
      });

      toast({
        title: "Payment Recorded",
        description: `Payment of ₹${amount.toFixed(2)} recorded successfully`,
      });

      // Prepare receipt data
      const newReceiptData = {
        voucherNumber: receiptVoucherNumber,
        voucherDate: format(paymentDate, 'yyyy-MM-dd'),
        customerName: selectedInvoiceForPayment.customer_name,
        customerPhone: selectedInvoiceForPayment.customer_phone || '',
        customerAddress: selectedInvoiceForPayment.customer_address || '',
        invoiceNumber: selectedInvoiceForPayment.sale_number,
        invoiceDate: selectedInvoiceForPayment.sale_date,
        invoiceAmount: selectedInvoiceForPayment.net_amount,
        paidAmount: amount,
        previousBalance: Math.max(0, selectedInvoiceForPayment.net_amount - currentPaid - currentCNAdjust),
        currentBalance: Math.max(0, selectedInvoiceForPayment.net_amount - effectivePaidAmount - effectiveCNAdjust),
        paymentMethod: paymentMode,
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
      invalidateAfterCustomerPaymentMutation(
        queryClient,
        orgId,
        selectedInvoiceForPayment.customer_id,
      );
      // Row is already patched in cache, and the invalidation above refreshes the
      // list in the background. No awaited second reload: Save used to sit on
      // "Saving..." until the whole dashboard page had been fetched again.
      void queryClient.invalidateQueries({ queryKey: ["journal-vouchers"] });
    } catch (error: unknown) {
      toast({
        title: "Error",
        description:
          paymentMode === "credit_note"
            ? formatCnApplyError(error)
            : String((error as { message?: string })?.message || error || "Failed to record payment"),
        variant: "destructive",
      });
    } finally {
      recordingPaymentRef.current = false;
      setIsRecordingPayment(false);
      if (paymentMode === "credit_note" && selectedInvoiceForPayment?.customer_id) {
        queryClient.invalidateQueries({ queryKey: ["sale-returns"] });
        queryClient.invalidateQueries({ queryKey: ["sale-returns-summary"] });
        queryClient.invalidateQueries({ queryKey: ["customer-balance"] });
      }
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
    const payMode = String(data.paymentMethod ?? data.paymentMode ?? "").toUpperCase();
    const disc = whatsappPaymentReceiptDiscountLines(
      data.discountAmount,
      data.discountReason,
      (n) => n.toFixed(2)
    );
    return `*PAYMENT RECEIPT*\n\nReceipt No: ${data.voucherNumber}\nDate: ${data.voucherDate ? format(new Date(data.voucherDate), 'dd/MM/yyyy') : '-'}\n\nCustomer: ${data.customerName}\nInvoice: ${data.invoiceNumber}\n\nInvoice Amount: ₹${data.invoiceAmount.toFixed(2)}\nPaid Amount: ₹${data.paidAmount.toFixed(2)}${disc}\nBalance: ₹${data.currentBalance.toFixed(2)}\n\nPayment Mode: ${payMode}${whatsappPaymentReceiptPaymentDetailLines(data)}\n${data.narration ? `\nNotes: ${data.narration}` : ''}\n\nThank you for your payment!`;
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

  const openStatusDialog = async (invoice: any) => {
    setSelectedInvoiceForStatus(invoice);
    setNewDeliveryStatus(invoice.delivery_status || 'undelivered');
    setStatusDate(new Date());
    setStatusNarration("");
    setShowStatusDialog(true);

    // Fetch delivery history
    const { data, error } = await supabase
      .from('delivery_tracking')
      .select('*')
      .eq('sale_id', invoice.id)
      .order('created_at', { ascending: false });

    if (!error && data) {
      setDeliveryHistory(prev => ({ ...prev, [invoice.id]: data }));
    }
  };

  const handleUpdateDeliveryStatus = async () => {
    if (!selectedInvoiceForStatus || !newDeliveryStatus || !currentOrganization?.id) return;

    const saleId = selectedInvoiceForStatus.id;
    const orgId = currentOrganization.id;
    const previousStatus = selectedInvoiceForStatus.delivery_status || "undelivered";

    setIsUpdatingStatus(true);
    if (orgId) {
      patchInvoiceDashboardDeliveryStatus(queryClient, orgId, saleId, newDeliveryStatus);
    }

    try {
      const { error: updateError } = await supabase
        .from("sales")
        .update({ delivery_status: newDeliveryStatus })
        .eq("id", saleId)
        .eq("organization_id", orgId);

      if (updateError) throw updateError;

      const { error: trackingError } = await supabase
        .from("delivery_tracking")
        .insert({
          sale_id: saleId,
          organization_id: orgId,
          status: newDeliveryStatus,
          status_date: format(statusDate, "yyyy-MM-dd"),
          narration: statusNarration || null,
          created_by: user?.id,
        });

      if (trackingError) throw trackingError;

      setDeliveryHistory((prev) => ({
        ...prev,
        [saleId]: [
          {
            status: newDeliveryStatus,
            status_date: format(statusDate, "yyyy-MM-dd"),
            narration: statusNarration || null,
            created_at: new Date().toISOString(),
          },
          ...(prev[saleId] || []),
        ],
      }));

      if (orgId) {
        await refetchInvoiceDashboardQueries(queryClient, orgId);
      }

      toast({
        title: "Status Updated",
        description: `Delivery status updated to ${getDeliveryLabel(newDeliveryStatus)}`,
      });

      setShowStatusDialog(false);
    } catch (error: any) {
      if (orgId) {
        patchInvoiceDashboardDeliveryStatus(queryClient, orgId, saleId, previousStatus);
      }
      toast({
        title: "Error",
        description: error.message || "Failed to update delivery status",
        variant: "destructive",
      });
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const getDeliveryBadgeVariant = (status: string) => {
    switch (status) {
      case 'delivered':
        return 'default';
      case 'in_process':
        return 'secondary';
      case 'order_cancelled':
        return 'destructive';
      case 'undelivered':
      default:
        return 'outline';
    }
  };

  const getDeliveryBadgeClass = (status: string) => {
    switch (status) {
      case 'delivered':
        return 'bg-green-100 text-green-800 border-green-300';
      case 'in_process':
        return 'bg-yellow-100 text-yellow-800 border-yellow-300';
      case 'order_cancelled':
        return 'bg-red-100 text-red-800 border-red-300';
      case 'undelivered':
      default:
        return 'bg-gray-100 text-gray-800 border-gray-300';
    }
  };

  const getDeliveryLabel = (status: string) => {
    switch (status) {
      case 'delivered':
        return 'Delivered';
      case 'in_process':
        return 'In Process';
      case 'order_cancelled':
        return 'Order Cancelled';
      case 'undelivered':
      default:
        return 'Undelivered';
    }
  };

  // E-Invoice validation before generation
  const validateForEInvoice = (invoice: any): string[] => {
    const errors: string[] = [];
    const gstin = invoice.customers?.gst_number;
    const exportBill = exportIrnOn && isExportSupply(pageSupplyTypes.get(String(invoice.id)));
    if (exportBill) {
      // Buyer abroad: no GSTIN (the IRP takes URP).
    } else if (!gstin) errors.push('Customer GSTIN is required for B2B e-Invoice');
    else if (gstin.length !== 15) errors.push('Customer GSTIN must be 15 characters');
    if (!invoice.sale_number) errors.push('Invoice number is missing');
    if (invoice.net_amount <= 0) errors.push('Invoice total must be greater than 0');
    // Check seller GSTIN
    const sellerGstin = (settings as any)?.gst_number;
    if (!sellerGstin) errors.push('Business GSTIN not configured in Settings → Business Details');
    return errors;
  };

  // E-Invoice generation handler
  const handleGenerateEInvoice = async (invoice: any) => {
    // Check if customer has GST number (an export bill's buyer abroad has none)
    const customerGstin = invoice.customers?.gst_number;
    const supplyType = exportIrnOn ? pageSupplyTypes.get(String(invoice.id)) : undefined;
    if (!customerGstin && !isExportSupply(supplyType)) {
      toast({
        title: "GSTIN Required",
        description: "Customer GSTIN is required for e-Invoice generation. This is a B2B invoice requirement.",
        variant: "destructive",
      });
      return;
    }

    // Check if e-invoice already generated
    if (invoice.irn) {
      toast({
        title: "Already Generated",
        description: `E-Invoice already exists. IRN: ${invoice.irn.substring(0, 20)}...`,
      });
      return;
    }

    // Run validation
    const validationErrors = validateForEInvoice(invoice);
    if (validationErrors.length > 0) {
      toast({
        title: "Validation Failed",
        description: validationErrors.join('. '),
        variant: "destructive",
      });
      return;
    }

    setIsGeneratingEInvoice(invoice.id);

    try {
      const testMode = (settings?.sale_settings as any)?.einvoice_settings?.test_mode ?? true;
      
      // Regular bills: generate-einvoice exactly as before. Export / SEZ bills (Industrial mode): einvoice-note.
      const response = await invokeSaleEInvoice({
        saleId: invoice.id,
        organizationId: currentOrganization?.id ?? "",
        testMode,
        industrial: exportIrnOn,
        supplyType: supplyType ?? null,
      });

      if (response.error) {
        throw new Error(response.error.message);
      }

      const result = response.data;
      
      if (!result) {
        throw new Error("No response received from e-Invoice service");
      }
      
      if (result.success) {
        toast({
          title: supplyType ? `E-Invoice Generated · ${saleSupplyShortLabel(supplyType)}` : "E-Invoice Generated",
          description: `IRN: ${result.irn?.substring(0, 30)}...`,
        });
        refreshInvoiceDashboard();
      } else {
        const errorDetail = safeErrorString(result.error || result.message) || "Failed to generate e-Invoice";
        toast({
          title: "E-Invoice Failed",
          description: errorDetail,
          variant: "destructive",
        });
      }
    } catch (error: any) {
      console.error('E-Invoice generation error:', error);
      toast({
        title: "Error",
        description: error.message || "Failed to generate e-Invoice",
        variant: "destructive",
      });
    } finally {
      setIsGeneratingEInvoice(null);
    }
  };

  // Cancel IRN handler
  const handleCancelIRN = async (invoice: any) => {
    if (!invoice.irn) return;
    if (invoice.einvoice_status === 'cancelled') {
      toast({ title: "Already Cancelled", description: "This IRN has already been cancelled." });
      return;
    }

    // Check 24-hour window client-side
    const ackDate = invoice.ack_date ? new Date(invoice.ack_date) : new Date(invoice.created_at);
    const hoursSince = (Date.now() - ackDate.getTime()) / (1000 * 60 * 60);
    if (hoursSince > 24) {
      toast({
        title: "Cannot Cancel",
        description: "IRN can only be cancelled within 24 hours of generation.",
        variant: "destructive",
      });
      return;
    }

    const cancelReasonCode = window.prompt(
      `Cancel IRN for ${invoice.sale_number}\n\nEnter reason:\n1 = Duplicate\n2 = Data Entry Mistake\n3 = Order Cancelled\n4 = Others\n\nType 1, 2, 3 or 4:`
    );
    if (!cancelReasonCode) return;

    const reasonMap: Record<string, string> = {
      '1': 'duplicate', '2': 'data_error', '3': 'cancelled', '4': 'others'
    };
    const reason = reasonMap[cancelReasonCode.trim()] || 'others';
    const remarks = window.prompt('Enter remarks (optional):') || reason;

    setIsCancellingIRN(invoice.id);
    try {
      const testMode = (settings?.sale_settings as any)?.einvoice_settings?.test_mode ?? true;
      const response = await supabase.functions.invoke('cancel-einvoice', {
        body: {
          saleId: invoice.id,
          organizationId: currentOrganization?.id,
          reason,
          remarks: remarks.substring(0, 100),
          testMode,
        },
      });

      if (response.error) throw new Error(response.error.message);
      const result = response.data;
      if (!result) throw new Error("No response from cancel service");
      if (result.success) {
        toast({ title: "IRN Cancelled", description: "The e-Invoice IRN has been cancelled successfully." });
        refreshInvoiceDashboard();
      } else {
        toast({ title: "Cancellation Failed", description: safeErrorString(result.error) || "Cancellation failed", variant: "destructive" });
      }
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Failed to cancel IRN", variant: "destructive" });
    } finally {
      setIsCancellingIRN(null);
    }
  };

  // E-Invoice PDF Download handler
  const handleDownloadEInvoicePDF = async (invoice: any) => {
    if (!invoice.irn) {
      toast({
        title: "E-Invoice Not Generated",
        description: "Please generate e-Invoice first before downloading PDF.",
        variant: "destructive",
      });
      return;
    }

    setIsDownloadingEInvoice(invoice.id);
    // Ensure sale_items are loaded for the print component
    let invoiceWithItems = await ensureSaleItems(invoice);
    // The list select leaves out the long QR text; read it (and ack fields) for this one bill.
    if (!invoiceWithItems.einvoice_qr_code) {
      const { data: einv } = await supabase
        .from('sales')
        .select('irn, ack_no, ack_date, einvoice_qr_code')
        .eq('id', invoice.id)
        .maybeSingle();
      if (einv) invoiceWithItems = { ...invoiceWithItems, ...einv };
    }
    const ewbForPrint = ewbOn ? pageEwb.rows.get(String(invoice.id)) : undefined;
    setEInvoiceToPrint(
      ewbForPrint?.status === "active"
        ? { ...invoiceWithItems, ewb_number: formatEwbNo(ewbForPrint.ewb_no), ewb_date: formatIstDateTime(ewbForPrint.ewb_date) }
        : invoiceWithItems,
    );

    // Wait for the component to render
    setTimeout(async () => {
      try {
        if (!eInvoicePrintRef.current) {
          throw new Error("Print component not ready");
        }

        const html2canvas = await loadHtml2Canvas();
        const jsPDF = await loadJsPdf();
        const canvas = await html2canvas(eInvoicePrintRef.current, {
          scale: 2,
          useCORS: true,
          logging: false,
          backgroundColor: "#ffffff",
        });

        const imgData = canvas.toDataURL("image/png");
        const pdf = new jsPDF({
          orientation: "portrait",
          unit: "mm",
          format: "a4",
        });

        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = pdf.internal.pageSize.getHeight();
        const imgWidth = canvas.width;
        const imgHeight = canvas.height;
        
        const scaledWidth = pdfWidth;
        const scaledHeight = (imgHeight * pdfWidth) / imgWidth;
        
        const singlePageThreshold2 = pdfHeight * 1.05;
        if (scaledHeight <= singlePageThreshold2) {
          pdf.addImage(imgData, "PNG", 0, 0, scaledWidth, Math.min(scaledHeight, pdfHeight), undefined, "FAST");
        } else {
          const pixelsPerPage = (pdfHeight / scaledHeight) * imgHeight;
          const totalPages = Math.ceil(scaledHeight / pdfHeight);
          for (let page = 0; page < totalPages; page++) {
            if (page > 0) pdf.addPage();
            const sourceY = page * pixelsPerPage;
            const sourceH = Math.min(pixelsPerPage, imgHeight - sourceY);
            const sliceScaledHeight = (sourceH * pdfWidth) / imgWidth;
            const pageCanvas = document.createElement('canvas');
            pageCanvas.width = imgWidth;
            pageCanvas.height = Math.ceil(sourceH);
            const ctx = pageCanvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(canvas, 0, sourceY, imgWidth, sourceH, 0, 0, imgWidth, Math.ceil(sourceH));
              const pageImgData = pageCanvas.toDataURL('image/png');
              pdf.addImage(pageImgData, "PNG", 0, 0, pdfWidth, sliceScaledHeight, undefined, "FAST");
            }
          }
        }
        
        pdf.save(`e-Invoice_${invoice.sale_number}.pdf`);

        toast({
          title: "Download Complete",
          description: `e-Invoice PDF saved as e-Invoice_${invoice.sale_number}.pdf`,
        });
      } catch (error: any) {
        console.error("E-Invoice PDF download error:", error);
        toast({
          title: "Download Failed",
          description: error.message || "Failed to download e-Invoice PDF",
          variant: "destructive",
        });
      } finally {
        setIsDownloadingEInvoice(null);
        setEInvoiceToPrint(null);
      }
    }, 100);
  };

  // Check if e-invoice is enabled
  const isEInvoiceEnabled = (settings?.sale_settings as any)?.einvoice_settings?.enabled ?? false;
  // isMobile already declared at top of component

  if (isMobile) {
    const fmt = (n: number) => n >= 100000 ? `₹${(n/100000).toFixed(1)}L` : `₹${Math.round(n).toLocaleString("en-IN")}`;
    return (
      <div className="flex flex-col min-h-screen bg-muted/30 pb-24">
        <MobilePageHeader
          title="Sales Invoices"
          subtitle={`${effectiveStats.totalInvoices} invoices`}
          rightContent={
            <button onClick={() => navigate("/sales-invoice")}
              className="w-9 h-9 bg-primary rounded-xl flex items-center justify-center shadow-sm active:scale-90 touch-manipulation">
              <Plus className="h-5 w-5 text-primary-foreground" />
            </button>
          }
        />

        <div className="px-4 pt-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search invoice no, customer, phone, product, barcode..." value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-10 bg-card border-border/60 rounded-xl text-sm" />
          </div>
          {dashboardPage?.searchMeta?.lineItemCapped && (
            <p className="text-xs text-amber-600 mt-1.5 px-0.5">
              Showing first {dashboardPage.searchMeta.lineItemCount} matches — narrow your search
            </p>
          )}
        </div>


        <MobilePeriodChips
          value={periodFilter}
          onChange={(v) => { setPeriodFilter(v); setCurrentPage(1); }}
          periods={[
            { value: "daily", label: "Today" },
            { value: "weekly", label: "Week" },
            { value: "monthly", label: "Month" },
            { value: "yearly", label: "Year" },
            { value: "all", label: "All" },
          ]}
        />

        <MobileStatStrip stats={[
          { label: "Total", value: fmt(effectiveStats.totalAmount), color: "text-blue-600", bg: "bg-blue-50" },
          { label: "Pending", value: fmt(effectiveStats.pendingAmount), color: "text-amber-600", bg: "bg-amber-50", onClick: () => setPaymentStatusFilter(["pending"]) },
          { label: "Invoices", value: String(effectiveStats.totalInvoices), color: "text-purple-600", bg: "bg-purple-50" },
          { label: "Qty", value: String(effectiveStats.totalQty), color: "text-emerald-600", bg: "bg-emerald-50" },
        ]} />

        <div className="flex gap-2 px-4 py-2 overflow-x-auto no-scrollbar">
          {[{v:"all",l:"All"},{v:"pending",l:"Pending"},{v:"partial",l:"Partial"},{v:"completed",l:"Paid"},{v:"cancelled",l:"Cancelled"}].map((s) => (
            <button key={s.v} onClick={() => { setPaymentStatusFilter(s.v === 'all' ? [] : [s.v]); setCurrentPage(1); }}
              className={cn(
                "flex-shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-all touch-manipulation",
                (s.v === 'all' && paymentStatusFilter.length === 0) || (paymentStatusFilter.length === 1 && paymentStatusFilter[0] === s.v) ? "bg-foreground text-background border-transparent" : "bg-card text-muted-foreground border-border"
              )}>
              {s.l}
            </button>
          ))}
        </div>

        <div className="flex-1 px-4 space-y-2.5 pb-4">
          {isDashboardInitialLoad ? (
            <SkeletonMobileListRows count={6} />
          ) : dashboardInvoicesError ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground gap-3">
              <AlertTriangle className="h-12 w-12 text-destructive/70" />
              <p className="text-sm font-medium text-foreground">Could not load invoices</p>
              <Button variant="outline" size="sm" onClick={() => refreshInvoiceDashboard()}>
                <RefreshCw className="h-4 w-4 mr-2" />
                Retry
              </Button>
            </div>
          ) : paginatedInvoices.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <FileText className="h-12 w-12 mb-3 opacity-30" />
              <p className="text-sm font-medium">No invoices found</p>
            </div>
          ) : paginatedInvoices.map((inv: any) => {
            const pending = invoiceOutstandingAmount(inv);
            const effectiveStatus = getInvoiceDashboardDisplayStatus(inv);
            const sc: Record<string, string> = {
              completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
              partial: "bg-amber-50 text-amber-700 border-amber-200",
              pending: "bg-rose-50 text-rose-700 border-rose-200",
            };
            return (
              <div key={inv.id}
                className="bg-card rounded-2xl border border-border/40 shadow-sm overflow-hidden">
                <div className={cn("p-3.5 active:bg-muted/30 transition-colors touch-manipulation", inv.is_cancelled && "opacity-60")}
                  onClick={() => !inv.is_cancelled && navigate('/sales-invoice', { state: { editInvoiceId: inv.id } })}>
                  <div className="flex items-start justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={cn(
                            "font-mono text-xs font-bold text-primary cursor-pointer hover:underline",
                            inv.is_cancelled && "line-through decoration-red-500/70"
                          )}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedInvoiceForHistory({ id: inv.id });
                            setShowInvoiceHistory(true);
                          }}
                        >
                          {inv.sale_number}
                        </span>
                        {invoiceLikelyMissingLines(inv) && (
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0">
                            <title>Qty 0 but amount on file — open to fix lines</title>
                          </AlertTriangle>
                        )}
                        <span className={cn("text-xs font-semibold px-2 py-0.5 rounded-full border", sc[effectiveStatus] || sc.pending)}>
                          {effectiveStatus === 'completed' ? 'Paid' : effectiveStatus}
                        </span>
                        {inv.is_cancelled && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-50 text-red-600 border border-red-200">Cancelled</span>}
                      </div>
                      <p
                        className={cn("text-sm font-medium text-foreground mt-1 truncate", inv.is_cancelled && "line-through decoration-red-500/50", inv.customer_name && inv.customer_name !== 'Walk-in' && "text-primary underline underline-offset-2 decoration-primary/30")}
                        onClick={(e) => {
                          if (inv.customer_name && inv.customer_name !== 'Walk-in') {
                            e.stopPropagation();
                            openCustomerAccount(inv.customer_id, inv.customer_name);
                          }
                        }}
                      >{inv.customer_name || 'Walk-in'}</p>
                      <p className="text-xs text-muted-foreground">
                        {format(new Date(inv.created_at || inv.sale_date), "d MMM · hh:mm a")}
                        {inv.total_qty ? ` · ${inv.total_qty} pcs` : ""}
                      </p>
                    </div>
                    <div className="text-right shrink-0 ml-3">
                      <p className={cn("text-sm font-bold tabular-nums", inv.is_cancelled && "line-through decoration-red-500/70")}>₹{(inv.net_amount||0).toLocaleString("en-IN")}</p>
                      {pending > 0 && (
                        <p className="text-xs text-amber-600 font-medium">Due ₹{pending.toLocaleString("en-IN")}</p>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center border-t border-border/40 divide-x divide-border/40">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleViewInvoicePreview(inv);
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-primary active:bg-primary/5 transition-colors touch-manipulation"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>View</span>
                  </button>
                  {columnSettings.whatsappActions && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        const invoiceUrl = buildSaleInvoiceViewUrl(inv.id);
                        const message = `Invoice ${inv.sale_number}%0AAmount: ₹${(inv.net_amount || 0).toLocaleString("en-IN")}%0ACustomer: ${inv.customer_name || 'Walk-in'}%0A%0AView: ${invoiceUrl}`;
                        window.open(`https://wa.me/?text=${message}`, '_blank');
                      }}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-emerald-600 active:bg-emerald-50 transition-colors touch-manipulation"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>WhatsApp</span>
                    </button>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDownloadPDF(inv);
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-violet-600 active:bg-violet-50 transition-colors touch-manipulation"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>PDF</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {totalCount > itemsPerPage && (
          <div className="flex items-center justify-between px-4 py-3 bg-card border-t border-border">
            <button onClick={() => setCurrentPage(p => Math.max(1, p-1))} disabled={currentPage === 1}
              className="px-4 py-2 rounded-xl bg-muted text-sm font-medium disabled:opacity-40 touch-manipulation">← Prev</button>
            <span className="text-xs text-muted-foreground">Page {currentPage} of {Math.ceil(totalCount/itemsPerPage)}</span>
            <button onClick={() => setCurrentPage(p => p+1)} disabled={currentPage*itemsPerPage >= totalCount}
              className="px-4 py-2 rounded-xl bg-muted text-sm font-medium disabled:opacity-40 touch-manipulation">Next →</button>
          </div>
        )}

        {/* Dialogs — shared with desktop */}
        {printFormatChoices && (
          <PrintFormatPickerDialog
            open={!!formatPickInvoice}
            onOpenChange={(open) => { if (!open) setFormatPickInvoice(null); }}
            choices={printFormatChoices}
            billNo={formatPickInvoice?.sale_number}
            onChoose={handlePrintFormatChosen}
          />
        )}
        {/* Invoice preview (same as PDF layout) */}
        {invoiceToPrint && (
          <PrintPreviewDialog
            open={showPrintPreview}
            onOpenChange={closeOrOpenPrintPreview}
            defaultFormat={previewDefaultFormat}
            thermalPaper={saleThermalPaper}
            renderInvoice={renderInvoiceForPreview}
          />
        )}

        <InvoiceHistoryDialog
          open={showInvoiceHistory}
          onOpenChange={setShowInvoiceHistory}
          saleId={selectedInvoiceForHistory?.id}
          organizationId={currentOrganization?.id}
        />

        {/* Hidden invoice for mobile PDF / direct print */}
        {invoiceToPrint && (
          <div
            className={`invoice-print-source-screen invoice-print-source${effectiveSaleBillFormat === "thermal" ? " thermal-print-page" : ""}${effectiveSaleBillFormat === "thermal" && saleThermalPaper === "58mm" ? " thermal-paper-58" : ""}`}
            data-print-format={effectiveSaleBillFormat === "thermal" ? "thermal" : undefined}
            style={salePrintSourceStyle}
          >
            <InvoiceWrapper
              customerId={(invoiceToPrint as { customer_id?: string | null }).customer_id ?? null}
              ref={printRef}
              format={saleInvoiceWrapperFormat}
              billNo={invoiceToPrint.sale_number}
              b2bDetails={(invoiceToPrint as { b2b_details?: SaleB2BDetails | null }).b2b_details ?? null}
              date={new Date(invoiceToPrint.sale_date)}
              dueDate={invoiceToPrint.due_date || null}
              customerName={invoiceToPrint.customer_name}
              customerAddress={invoiceToPrint.customer_address || ""}
              shippingAddress={invoiceToPrint.shipping_address || ""}
              customerMobile={invoiceToPrint.customer_phone || ""}
              customerGSTIN={invoiceToPrint.customers?.gst_number || ""}
              template={wappConnectCaptureTemplate ?? activePrintTemplate}
              showMRP={(settings?.sale_settings as any)?.show_mrp_column ?? false}
              showHSN={(settings?.sale_settings as any)?.show_hsn_column ?? true}
              items={(loadedItems[invoiceToPrint.id] || invoiceToPrint.sale_items || []).map((item: any, index: number) => ({
                sr: index + 1,
                particulars: item.product_name,
                productId: item.product_id,
                size: item.size,
                barcode: item.barcode || "",
                hsn: item.hsn_code || "",
                sp: item.mrp,
                mrp: item.mrp,
                qty: item.quantity,
                rate: item.unit_price,
                total: item.line_total,
                color: item.color || item.products?.color || "",
                brand: item.products?.brand || "",
                style: item.products?.style || "",
                gstPercent: item.gst_percent || 0,
                discountPercent: item.discount_percent || 0,
                itemNotes: item.item_notes || "",
              })) || []}
              subTotal={invoiceToPrint.gross_amount}
              discount={(invoiceToPrint.discount_amount || 0) + (invoiceToPrint.flat_discount_amount || 0)}
              saleReturnAdjust={invoiceToPrint.sale_return_adjust || 0}
              grandTotal={invoiceToPrint.net_amount}
              paymentMethod={invoiceToPrint.payment_method}
              cashAmount={invoiceToPrint.cash_amount || 0}
              upiAmount={invoiceToPrint.upi_amount || 0}
              cardAmount={invoiceToPrint.card_amount || 0}
              paidAmount={invoiceToPrint.paid_amount || 0}
              salesman={invoiceToPrint.salesman || ''}
              notes={invoiceToPrint.notes || ''}
              pointsBalance={invoiceToPrint.customer_id ? Number(invoiceToPrint.customers?.points_balance ?? 0) : undefined}
              cnAdjustDate={invoiceToPrint.cn_adjust_date || null}
              otherCharges={invoiceToPrint.other_charges || 0}
              roundOff={Number(invoiceToPrint.round_off ?? 0)}
              taxType={invoiceToPrint.tax_type || undefined}
              financerDetails={invoiceToPrint.financerDetails || null}
            />
          </div>
        )}

      </div>
    );
  }

  return (
    <div
      className={cn(
        "sales-dashboard-workspace sales-invoice-dashboard erp-grid-dashboard relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-100 pl-[18px] pr-[8px] py-[6px]",
        !inTabCache && !sharedShell && "h-[calc(100vh-3.5rem)]",
      )}
    >
      <QuietRefreshBar queryKey={dashboardQueryKey} enabled={dashboardQueryEnabled} />
      <div className="erp-dashboard-readable flex min-h-0 w-full min-w-0 flex-1 flex-col gap-[6px]">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h1 className="text-[20px] font-bold leading-7 tracking-tight text-slate-900">
              Sales Invoices
            </h1>
            <p className="hidden items-center gap-1.5 truncate text-[14px] text-slate-600 md:flex">
              {isDashboardBackgroundRefresh ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Updating…
                </>
              ) : (
                `${totalCount.toLocaleString("en-IN")} invoices`
              )}
              <button
                type="button"
                className="ml-1 inline-flex h-6 items-center gap-0.5 rounded px-1.5 text-xs text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                onClick={toggleKpiStrip}
                aria-expanded={kpiStripExpanded}
                aria-controls="sales-invoice-kpi-strip"
                title={kpiStripExpanded ? "Hide summary" : "Show summary"}
              >
                {kpiStripExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                KPI
              </button>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 justify-end">
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 border-slate-200 text-sm"
              onClick={() => void refetch()}
              disabled={isDashboardBackgroundRefresh}
            >
              {isDashboardBackgroundRefresh ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Refresh
            </Button>
            <Button variant="outline" onClick={handleExportExcel} className="gap-1.5 h-9 text-sm border-slate-300 text-slate-600 hover:bg-slate-100 font-medium px-3">
              <FileSpreadsheet className="h-4 w-4" />
              Export Excel
            </Button>
            <Button onClick={() => navigate("/sales-invoice")} className="h-9 px-4 text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm gap-1.5">
              <Plus className="h-4 w-4" />
              New Invoice
            </Button>
            {selectedInvoices.size > 0 && hasSpecialPermission('cancel_invoice') && (
              <div className="flex gap-2">
                <Button
                  onClick={() => { setBulkCancelReason(''); setShowBulkCancelDialog(true); }}
                  disabled={isBulkCancelling}
                  variant="outline"
                  className="border-orange-500 text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-900/20"
                >
                  <Ban className="h-4 w-4 mr-2" />
                  Cancel Selected ({selectedInvoices.size})
                </Button>
                {hasSpecialPermission('delete_records') && (
                  <Button
                    onClick={() => setShowBulkDeleteDialog(true)}
                    disabled={isDeleting}
                    variant="destructive"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Delete Selected ({selectedInvoices.size})
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Unsaved Draft Card */}
        {hasDraft && draftData && (
          <Card className="border border-amber-400/60 bg-amber-50 rounded-lg shadow-sm shrink-0">
            <CardHeader className="py-1.5 px-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 bg-amber-100 rounded-md flex items-center justify-center flex-shrink-0">
                    <FileText className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-amber-800 leading-tight">
                      Unsaved Sales Invoice Found
                    </h3>
                    <CardDescription className="text-xs text-amber-700 font-medium mt-0 leading-tight">
                      {lastSaved ? `Draft available • Last saved ${formatDistanceToNow(lastSaved, { addSuffix: true })}` : 'Draft available'}
                      {draftFilledItemCount > 0 && ` • ${draftFilledItemCount} item(s)`}
                      {draftData.selectedCustomer?.customer_name && ` • ${draftData.selectedCustomer.customer_name}`}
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
                        description: "The unsaved sales invoice has been removed",
                      });
                    }}
                    className="gap-1.5 h-7 text-xs border-amber-300 text-amber-700 hover:bg-amber-100"
                  >
                    <X className="h-3.5 w-3.5" />
                    Discard
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      navigate("/sales-invoice", { state: { loadDraft: true } });
                    }}
                    className="gap-1.5 h-7 text-xs bg-amber-500 hover:bg-amber-600 text-white font-semibold shadow-sm"
                  >
                    <Edit className="h-3.5 w-3.5" />
                    Resume Draft
                  </Button>
                </div>
              </div>
            </CardHeader>
          </Card>
        )}

        {codEnabled && ((codPending?.count ?? 0) > 0 || codOnly) && (
          <button
            type="button"
            onClick={() => {
              if (codOnly) {
                setCodOnly(false);
                setPaymentStatusFilter([]);
              } else {
                setCodOnly(true);
                setPaymentStatusFilter(["pending", "partial"]);
              }
              setCurrentPage(1);
            }}
            className={cn(
              "flex shrink-0 items-center gap-2 rounded-md border px-3 py-1 text-left text-[13px] font-semibold",
              codOnly
                ? "border-orange-500 bg-orange-500 text-white hover:bg-orange-600"
                : "border-orange-300 bg-orange-50 text-orange-900 hover:bg-orange-100 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-100",
            )}
            title="Cash on Delivery bills still to collect (the list keeps the dates picked above)"
          >
            <Truck className="h-4 w-4" />
            COD to collect: {codPending?.count ?? 0} bill{(codPending?.count ?? 0) === 1 ? "" : "s"} · ₹{(codPending?.amount ?? 0).toLocaleString("en-IN")}
            <span className={cn("ml-1 text-[11.5px] font-medium", codOnly ? "text-white/90" : "text-orange-700 dark:text-orange-300")}>
              (all dates) · {codOnly ? "Showing COD only, click to clear" : "Show"}
            </span>
          </button>
        )}

        {/* Summary Statistics — compact ERP dashboard cards (collapsible; toggle in page subtitle) */}
        {kpiStripExpanded && (
          isDashboardInitialLoad ? (
            <SkeletonKpiCards count={7} columnsClassName="grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7 lg:gap-2" />
          ) : (
          <div
            id="sales-invoice-kpi-strip"
            className="grid shrink-0 grid-cols-2 gap-[6px] sm:grid-cols-4 lg:grid-cols-7"
          >
            {(
              [
                {
                  key: "total",
                  icon: Receipt,
                  tone: "blue" as DashboardStatTone,
                  label: "Total Invoices",
                  value: String(effectiveStats.totalInvoices),
                  onClick: () => setDeliveryFilter("all"),
                  accent: false as boolean,
                  title: undefined as string | undefined,
                },
                {
                  key: "qty",
                  icon: Package,
                  tone: "violet" as DashboardStatTone,
                  label: "Total Qty",
                  value: String(effectiveStats.totalQty),
                  onClick: () => setDeliveryFilter("all"),
                  accent: false,
                  title: undefined,
                },
                {
                  key: "revenue",
                  icon: TrendingUp,
                  tone: "emerald" as DashboardStatTone,
                  label: "Total Revenue",
                  value: `₹${effectiveStats.totalAmount.toFixed(0)}`,
                  onClick: () => setDeliveryFilter("all"),
                  accent: false,
                  title: undefined,
                },
                {
                  key: "discount",
                  icon: Percent,
                  tone: "orange" as DashboardStatTone,
                  label: "Total Discount",
                  value: `₹${effectiveStats.totalDiscount.toFixed(0)}`,
                  onClick: () => setDeliveryFilter("all"),
                  accent: false,
                  title: undefined,
                },
                {
                  key: "pending",
                  icon: Clock,
                  tone: "amber" as DashboardStatTone,
                  label: "Pending Amount",
                  value: `₹${effectiveStats.pendingAmount.toFixed(0)}`,
                  onClick: () => setDeliveryFilter("all"),
                  accent: effectiveStats.pendingAmount > 0,
                  title: filteredCustomer
                    ? "Matches invoice Balance after CN & advance. Unused advance is not included until applied per invoice."
                    : undefined,
                },
                {
                  key: "delivered",
                  icon: Truck,
                  tone: "teal" as DashboardStatTone,
                  label: "Delivered",
                  value: String(effectiveStats.deliveredCount),
                  onClick: () => setDeliveryFilter("delivered"),
                  accent: false,
                  title: undefined,
                },
                {
                  key: "undelivered",
                  icon: AlertTriangle,
                  tone: "rose" as DashboardStatTone,
                  label: "Undelivered",
                  value: String(effectiveStats.undeliveredCount),
                  onClick: () => setDeliveryFilter("undelivered"),
                  accent: false,
                  title: undefined,
                },
              ]
            ).map((card) => (
              <DashboardStatTile
                key={card.key}
                label={card.label}
                value={card.value}
                hint={card.title}
                icon={card.icon}
                tone={card.tone}
                active={card.accent}
                onClick={card.onClick}
              />
            ))}
          </div>
          )
        )}

        {ewbOn ? (
          // E-way bills that lapse soon or have no vehicle (E-Way Bill switch on).
          <EwayBillAlertStrip
            organizationId={currentOrganization?.id}
            enabled={ewbOn}
            dismissible
            onShow={(kind) => navigate(`/eway-bills?view=${kind}`)}
          />
        ) : null}

        <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-200 shadow-sm p-0">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-100 bg-white px-3 py-2.5 overflow-x-auto">
              <div className="relative flex-1 min-w-[160px] max-w-full sm:max-w-sm md:max-w-md">
                <Search className="absolute left-2.5 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search by invoice, customer, barcode..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8 h-9 text-[14px] border-slate-300 bg-white"
                />
                {dashboardPage?.searchMeta?.lineItemCapped && (
                  <p className="absolute left-0 -bottom-5 text-xs text-amber-600 whitespace-nowrap">
                    Showing first {dashboardPage.searchMeta.lineItemCount} matches — narrow your search
                  </p>
                )}
              </div>

              <Select value={periodFilter} onValueChange={setPeriodFilter}>
                <SelectTrigger className="w-[130px] h-9 text-sm border-slate-300 bg-white hover:bg-slate-50">
                  <SelectValue placeholder="Period" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="weekly">Last 7 Days</SelectItem>
                  <SelectItem value="daily">Today</SelectItem>
                  <SelectItem value="monthly">This Month</SelectItem>
                  <SelectItem value="all">All Time</SelectItem>
                  <SelectItem value="yearly">This Year</SelectItem>
                  <SelectItem value="custom">Custom</SelectItem>
                </SelectContent>
              </Select>
              <ResetPersistedFiltersButton
                visible={salesFiltersDirty}
                onReset={resetSalesFilters}
              />
              {periodFilter === 'custom' && (
                <>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="w-[130px] h-9 justify-start text-left font-normal text-sm border-slate-300 bg-white hover:bg-slate-50">
                        <CalendarIcon className="mr-1.5 h-3.5 w-3.5" />
                        {startDate ? format(startDate, 'dd/MM/yyyy') : 'From'}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={startDate}
                        onSelect={setStartDate}
                        initialFocus
                      />
                    </PopoverContent>
                  </Popover>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="w-[130px] h-9 justify-start text-left font-normal text-sm border-slate-300 bg-white hover:bg-slate-50">
                        <CalendarIcon className="mr-1.5 h-3.5 w-3.5" />
                        {endDate ? format(endDate, 'dd/MM/yyyy') : 'To'}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={endDate}
                        onSelect={setEndDate}
                        initialFocus
                      />
                    </PopoverContent>
                  </Popover>
                </>
              )}
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="w-[150px] h-9 text-sm border-slate-300 bg-white hover:bg-slate-50 justify-between">
                    {paymentStatusFilter.length === 0 ? 'All Payments' : paymentStatusFilter.length === 1 ? paymentStatusFilter[0].charAt(0).toUpperCase() + paymentStatusFilter[0].slice(1) : `${paymentStatusFilter.length} Selected`}
                    <ChevronDown className="h-3.5 w-3.5 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[180px] p-2" align="start">
                  <div className="space-y-1">
                    {[{v:"pending",l:"Pending"},{v:"partial",l:"Partial"},{v:"completed",l:"Completed"},{v:"cancelled",l:"Cancelled"}].map((s) => (
                      <label key={s.v} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer text-sm">
                        <Checkbox
                          checked={paymentStatusFilter.includes(s.v)}
                          onCheckedChange={(checked) => {
                            setPaymentStatusFilter(prev =>
                              checked ? [...prev, s.v] : prev.filter(f => f !== s.v)
                            );
                            setCurrentPage(1);
                          }}
                        />
                        {s.l}
                      </label>
                    ))}
                    {paymentStatusFilter.length > 0 && (
                      <Button variant="ghost" size="sm" className="w-full text-sm mt-1" onClick={() => { setPaymentStatusFilter([]); setCurrentPage(1); }}>
                        Clear All
                      </Button>
                    )}
                  </div>
                </PopoverContent>
              </Popover>
              <Select value={deliveryFilter} onValueChange={setDeliveryFilter}>
                <SelectTrigger className="w-[130px] h-9 text-sm border-slate-300 bg-white hover:bg-slate-50">
                  <SelectValue placeholder="Delivery Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Delivery</SelectItem>
                  <SelectItem value="delivered">Delivered</SelectItem>
                  <SelectItem value="in_process">In Process</SelectItem>
                  <SelectItem value="undelivered">Undelivered</SelectItem>
                  <SelectItem value="order_cancelled" className="text-destructive">Order Cancelled</SelectItem>
                </SelectContent>
              </Select>
              <Select value={shopFilter} onValueChange={setShopFilter}>
                <SelectTrigger className="w-[115px] h-9 text-sm border-slate-300 bg-white hover:bg-slate-50">
                  <SelectValue placeholder="Shop" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Shops</SelectItem>
                  {shopNames.map(s => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={userFilter} onValueChange={setUserFilter}>
                <SelectTrigger className="w-[130px] h-9 text-sm border-slate-300 bg-white hover:bg-slate-50">
                  <SelectValue placeholder="Billing User" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Users</SelectItem>
                  {orgUsers.map((user: any) => (
                    <SelectItem key={user.id} value={user.id} title={user.email}>
                      {user.email.split("@")[0]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-9 w-9 shrink-0 border-slate-300 bg-white hover:bg-slate-50"
                    title="Column Settings"
                  >
                    <Settings2 className="h-4 w-4" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-56 bg-popover z-50 max-h-[min(70vh,28rem)] overflow-y-auto" align="end">
                  <div className="space-y-3">
                    <h4 className="font-medium text-sm">Show/Hide Columns</h4>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="inv-col-phone" className="text-sm">Phone</Label>
                        <Checkbox
                          id="inv-col-phone"
                          checked={columnSettings.phone}
                          onCheckedChange={(checked) => updateColumnSetting("phone", !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="inv-col-status" className="text-sm">Status / Balance</Label>
                        <Checkbox
                          id="inv-col-status"
                          checked={columnSettings.status}
                          onCheckedChange={(checked) => updateColumnSetting("status", !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="inv-col-delivery" className="text-sm">Delivery</Label>
                        <Checkbox
                          id="inv-col-delivery"
                          checked={columnSettings.deliveryColumn}
                          onCheckedChange={(checked) => updateColumnSetting("deliveryColumn", !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="inv-col-packed-by" className="text-sm">Packed by</Label>
                        <Checkbox
                          id="inv-col-packed-by"
                          checked={columnSettings.packedBy}
                          onCheckedChange={(checked) => updateColumnSetting("packedBy", !!checked)}
                        />
                      </div>
                    </div>
                    <div className="border-t pt-2 space-y-2">
                      <h4 className="font-medium text-sm">Show/Hide Actions</h4>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="inv-col-whatsapp" className="text-sm">WhatsApp Share / Resend</Label>
                        <Checkbox
                          id="inv-col-whatsapp"
                          checked={columnSettings.whatsappActions}
                          onCheckedChange={(checked) => updateColumnSetting("whatsappActions", !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="inv-col-copy-link" className="text-sm">Copy Link</Label>
                        <Checkbox
                          id="inv-col-copy-link"
                          checked={columnSettings.copyLinkIcon}
                          onCheckedChange={(checked) => updateColumnSetting("copyLinkIcon", !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="inv-col-print" className="text-sm">Print</Label>
                        <Checkbox
                          id="inv-col-print"
                          checked={columnSettings.print}
                          onCheckedChange={(checked) => updateColumnSetting("print", !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="inv-col-download" className="text-sm">Download</Label>
                        <Checkbox
                          id="inv-col-download"
                          checked={columnSettings.download}
                          onCheckedChange={(checked) => updateColumnSetting("download", !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="inv-col-modify" className="text-sm">Edit</Label>
                        <Checkbox
                          id="inv-col-modify"
                          checked={columnSettings.modify}
                          onCheckedChange={(checked) => updateColumnSetting("modify", !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="inv-col-delete" className="text-sm">Delete</Label>
                        <Checkbox
                          id="inv-col-delete"
                          checked={columnSettings.delete}
                          onCheckedChange={(checked) => updateColumnSetting("delete", !!checked)}
                        />
                      </div>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
              <div id="erp-toolbar-portal" className="flex items-center gap-1.5 ml-auto flex-shrink-0" />
            </div>
            <div className="flex-1 min-h-0 flex flex-col">
              {/* The bulk bar sits over the list, outside its scroll area, so it stays on screen
                  however far the list is scrolled (it was out of sight on a PC). */}
              <div className="relative flex min-h-0 flex-1 flex-col">
                <div
                  ref={tableContainerRef}
                  data-tab-scroll
                  onWheel={onWheelScrollContainer}
                  className="sales-dashboard-table-panel relative flex-1 min-h-0 overflow-y-auto overflow-x-auto tab-scroll-stable overscroll-y-contain"
                >
                <Table className="erp-desktop-table w-full table-fixed sales-invoice-grid [&_thead_th]:uppercase [&_tbody_td]:leading-snug">
                  <colgroup>
                    {invoiceTableColWidths.map((width, index) => (
                      <col key={`inv-col-${index}`} style={{ width }} />
                    ))}
                  </colgroup>
                  <TableHeader className="sticky top-0 z-10 text-white">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="px-1">
                        <Checkbox
                          checked={
                            selectableInvoices.length > 0 &&
                            selectedInvoices.size === selectableInvoices.length
                          }
                          onCheckedChange={toggleSelectAll}
                          disabled={selectableInvoices.length === 0}
                        />
                      </TableHead>
                      <TableHead className="px-1 text-white"></TableHead>
                      <TableHead className="text-white">Invoice No</TableHead>
                      <TableHead className="text-white">Customer</TableHead>
                      {columnSettings.phone && <TableHead className="text-white">Phone</TableHead>}
                      <TableHead className="text-white">Date</TableHead>
                      <TableHead className="text-center px-0.5 text-white">Qty</TableHead>
                      <TableHead className="text-right px-1 text-white">DIS</TableHead>
                      <TableHead className="text-right text-white">Amount</TableHead>
                      {columnSettings.status && <TableHead className="px-1 text-white">Status</TableHead>}
                      {columnSettings.status && <TableHead className="text-right px-1 text-white">Balance</TableHead>}
                      {columnSettings.deliveryColumn && <TableHead className="px-1 text-white">Delivery</TableHead>}
                      {columnSettings.packedBy && <TableHead className="px-1 text-white">Packed by</TableHead>}
                      <TableHead className="text-right px-1 text-white">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isDashboardInitialLoad ? (
                      <SkeletonTableRows
                        count={8}
                        columns={SALES_INVOICE_TABLE_SKELETON_COLUMNS}
                      />
                    ) : dashboardInvoicesError ? (
                      <TableRow>
                        <TableCell colSpan={invoiceTableColumnCount} className="text-center py-10">
                          <div className="flex flex-col items-center gap-3 text-muted-foreground">
                            <AlertTriangle className="h-8 w-8 text-destructive/70" />
                            <p className="text-base font-medium text-foreground">
                              Could not load invoices
                            </p>
                            <Button variant="outline" size="sm" onClick={() => refreshInvoiceDashboard()}>
                              <RefreshCw className="h-4 w-4 mr-2" />
                              Retry
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : paginatedInvoices.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={invoiceTableColumnCount} className="text-center py-8 text-muted-foreground text-base">
                          No invoices found
                        </TableCell>
                      </TableRow>
                    ) : (
                      paginatedInvoices.map((invoice: any) => (
                        <>
                          <TableRow 
                            key={invoice.id} 
                            className={cn(
                              "min-h-11 cursor-pointer border-b border-slate-100 active:bg-slate-100/80",
                              expandedRows.has(invoice.id) && "bg-slate-50",
                            )}
                            onContextMenu={(e) => handleRowContextMenu(e, invoice)}
                          >
                            <TableCell onClick={(e) => e.stopPropagation()}>
                              <Checkbox
                                checked={selectedInvoices.has(invoice.id)}
                                onCheckedChange={() => toggleSelectInvoice(invoice.id)}
                                disabled={isSaleInvoiceCancelled(invoice)}
                              />
                            </TableCell>
                            <TableCell onClick={() => toggleExpanded(invoice.id, invoice.sale_number)}>
                              {expandedRows.has(invoice.id) ? (
                                <ChevronUp className="h-4 w-4" />
                              ) : (
                                <ChevronDown className="h-4 w-4" />
                              )}
                            </TableCell>
                            <TableCell
                              className="font-medium align-middle"
                              onClick={() => toggleExpanded(invoice.id, invoice.sale_number)}
                            >
                              <div className="flex flex-col gap-0.5 min-w-0 max-w-full">
                                <div className="flex items-center gap-1 flex-wrap">
                                  <span
                                    className="break-words font-mono text-base font-bold text-blue-700 cursor-pointer hover:underline"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedInvoiceForHistory({ id: invoice.id });
                                      setShowInvoiceHistory(true);
                                    }}
                                  >
                                    {invoice.sale_number}
                                  </span>
                                  {invoiceLikelyMissingLines(invoice) && (
                                    <span title="Bill amount on file but quantity is 0 — line items may be missing or deleted. Open invoice to fix.">
                                      <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600" aria-hidden />
                                    </span>
                                  )}
                                  {invoice.payment_status === 'completed' && (
                                    <span title="Invoice is locked (Fully Paid)">
                                      <Lock className="h-3 w-3 shrink-0 text-green-600" />
                                    </span>
                                  )}
                                </div>
                                {invoice.created_at && (
                                  <span className="text-xs text-slate-500 tabular-nums leading-none">
                                    {format(new Date(invoice.created_at), "hh:mm a")}
                                  </span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell
                              className="cursor-pointer text-blue-700 hover:underline align-top max-w-0 text-base font-semibold leading-snug"
                              title={invoice.customer_name?.toUpperCase()}
                              onClick={(e) => {
                                e.stopPropagation();
                                openCustomerAccount(invoice.customer_id, invoice.customer_name);
                              }}
                            >
                              <span className="line-clamp-2 break-words">{invoice.customer_name?.toUpperCase()}</span>
                            </TableCell>
                            {columnSettings.phone && (
                              <TableCell className="text-base font-medium tabular-nums" onClick={() => toggleExpanded(invoice.id, invoice.sale_number)}>
                                {invoice.customer_phone || '-'}
                              </TableCell>
                            )}
                            <TableCell className="text-base font-medium tabular-nums" onClick={() => toggleExpanded(invoice.id, invoice.sale_number)}>
                              {invoice.sale_date ? format(new Date(invoice.sale_date), 'dd/MM/yyyy') : '-'}
                            </TableCell>
                            <TableCell className="text-center px-0.5 tabular-nums text-base font-medium" onClick={() => toggleExpanded(invoice.id, invoice.sale_number)}>
                              {invoice.total_qty || 0}
                            </TableCell>
                            <TableCell className="text-right px-1" onClick={() => toggleExpanded(invoice.id, invoice.sale_number)}>
                              <div className="flex flex-col items-end gap-0.5">
                                <span className="tabular-nums">
                                  ₹{Math.round((invoice.discount_amount || 0) + (invoice.flat_discount_amount || 0)).toLocaleString("en-IN")}
                                </span>
                                {(invoice.sale_return_adjust || 0) > 0 && (
                                  <span className="text-sm text-amber-600 whitespace-nowrap tabular-nums leading-none">
                                    +S/R: ₹{Math.round(invoice.sale_return_adjust).toLocaleString("en-IN")}
                                    {invoice.cn_adjust_date
                                      ? ` · adj. ${format(new Date(invoice.cn_adjust_date + "T12:00:00"), "dd/MM/yyyy")}`
                                      : ""}
                                  </span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell onClick={() => toggleExpanded(invoice.id, invoice.sale_number)} className={cn("text-base font-bold text-blue-700 tabular-nums text-right", isSaleInvoiceCancelled(invoice) && "line-through text-muted-foreground")}>₹{Math.round(invoice.net_amount).toLocaleString('en-IN')}</TableCell>
                            {columnSettings.status && (
                              <TableCell className="text-center" onClick={() => toggleExpanded(invoice.id, invoice.sale_number)}>
                                {isSaleInvoiceCancelled(invoice) ? (
                                  <Badge className="min-w-0 max-w-full justify-center whitespace-normal text-center border border-red-200 bg-red-50 text-red-700 hover:bg-red-50 text-xs px-1.5 py-0.5 leading-tight">
                                    Cancelled
                                  </Badge>
                                ) : (
                                  (() => {
                                    const displayStatus = getInvoiceDashboardDisplayStatus(invoice);
                                    return (
                                  <>
                                  <Badge
                                    className={`min-w-0 max-w-full justify-center whitespace-normal text-center text-xs px-1.5 py-0.5 leading-tight border ${
                                      displayStatus === 'completed'
                                        ? 'border-green-200 bg-green-50 text-green-700 hover:bg-green-50'
                                        : displayStatus === 'partial'
                                          ? 'border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-50'
                                          : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-50'
                                    }`}
                                  >
                                    {displayStatus === 'completed'
                                      ? 'Paid'
                                      : displayStatus === 'partial'
                                        ? 'Partial'
                                        : 'Not Paid'}
                                  </Badge>
                                  {codSaleMethods.has(String(invoice.id)) && (
                                    <div>
                                      <CodStatusChip
                                        sale={{ is_cod: true, payment_method: codSaleMethods.get(String(invoice.id)) }}
                                        collected={displayStatus === 'completed'}
                                      />
                                    </div>
                                  )}
                                  </>
                                    );
                                  })()
                                )}
                              </TableCell>
                            )}
                            {columnSettings.status && (
                              <TableCell className="text-right text-base font-medium tabular-nums" onClick={() => toggleExpanded(invoice.id, invoice.sale_number)}>
                                 ₹{isSaleInvoiceCancelled(invoice) ? 0 : Math.round(invoiceOutstandingAmount(invoice)).toLocaleString('en-IN')}
                              </TableCell>
                            )}
                            {columnSettings.deliveryColumn && (
                              <TableCell onClick={(e) => e.stopPropagation()}>
                                <Badge 
                                  className={`cursor-pointer text-xs px-1.5 py-0.5 leading-tight ${getDeliveryBadgeClass(invoice.delivery_status || 'undelivered')}`}
                                  onClick={() => openStatusDialog(invoice)}
                                >
                                  {getDeliveryLabel(invoice.delivery_status || 'undelivered')}
                                </Badge>
                              </TableCell>
                            )}
                            {columnSettings.packedBy && (
                              <TableCell className="px-1 text-sm truncate" title={invoice.packed_by || undefined}>
                                {invoice.packed_by || <span className="text-slate-400">—</span>}
                              </TableCell>
                            )}
                            <TableCell className="text-right align-middle whitespace-nowrap py-1 max-w-0 overflow-hidden" onClick={(e) => e.stopPropagation()}>
                              {/* Desktop: compact single-line action icons */}
                              <div className="hidden lg:flex justify-end items-center gap-0.5 flex-nowrap [&_button]:h-7 [&_button]:w-7 [&_button]:shrink-0 min-w-0">
                                {isEInvoiceEnabled && canEInvoice(invoice) && (
                                  <>
                                    <Button variant="ghost" size="icon" onClick={() => handleGenerateEInvoice(invoice)} title={invoice.irn ? `IRN: ${invoice.irn.substring(0, 20)}...` : "Generate E-Invoice"} disabled={isGeneratingEInvoice === invoice.id} className={invoice.irn ? "text-green-600" : "text-orange-600"}>
                                      {isGeneratingEInvoice === invoice.id ? <Loader2 className="h-4 w-4 animate-spin" /> : invoice.irn ? <CheckCircle2 className="h-4 w-4" /> : <Zap className="h-4 w-4" />}
                                    </Button>
                                    {invoice.irn && (
                                      <Button variant="ghost" size="icon" onClick={() => handleDownloadEInvoicePDF(invoice)} title="Download E-Invoice PDF" disabled={isDownloadingEInvoice === invoice.id} className="text-teal-600">
                                        {isDownloadingEInvoice === invoice.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                                      </Button>
                                    )}
                                  </>
                                )}
                                {(() => {
                                  const ewbBtn = ewbButtonFor(invoice);
                                  return ewbBtn ? (
                                    <Button variant="ghost" size="icon" onClick={() => setEwbInvoice(invoice)} title={ewbBtn.title} className={ewbBtn.on ? "text-teal-600" : "text-slate-400 hover:text-teal-600"}>
                                      <Truck className="h-4 w-4" />
                                    </Button>
                                  ) : null;
                                })()}
                                {invoice.payment_status !== 'completed' && (
                                  <Button variant="ghost" size="icon" onClick={() => openPaymentDialog(invoice)} title="Record Payment">
                                    <IndianRupee className="h-4 w-4 text-purple-600" />
                                  </Button>
                                )}
                                {columnSettings.copyLinkIcon && (
                                  <Button variant="ghost" size="icon" onClick={() => handleCopyLink(invoice)} title="Copy Invoice Link">
                                    <Link2 className="h-4 w-4 text-blue-600" />
                                  </Button>
                                )}
                                {columnSettings.whatsappActions && (
                                  <Button variant="ghost" size="icon" onClick={() => handleWhatsAppShare(invoice)} title="Share on WhatsApp" disabled={!invoice.customer_phone}>
                                    <MessageCircle className="h-4 w-4 text-green-600" />
                                  </Button>
                                )}
                                {columnSettings.whatsappActions && whatsAppAPISettings?.is_active && (
                                  <Button variant="ghost" size="icon" onClick={() => handleResendWhatsAppAPI(invoice)} title="Resend via WhatsApp API" disabled={!invoice.customer_phone || isSendingWhatsAppAPI}>
                                    <Send className="h-3.5 w-3.5 text-teal-600" />
                                  </Button>
                                )}
                                {columnSettings.print && (
                                  <Button variant="ghost" size="icon" onClick={() => handlePrintInvoice(invoice)} title="Print Invoice">
                                    <Printer className="h-4 w-4" />
                                  </Button>
                                )}
                                {columnSettings.download && (
                                  <Button variant="ghost" size="icon" onClick={() => handleDownloadPDF(invoice)} title="Download PDF">
                                    <Download className="h-4 w-4 text-blue-600" />
                                  </Button>
                                )}
                                {duplicateInvoiceOn && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    data-testid="duplicate-invoice-button"
                                    onClick={() => navigate('/sales-invoice', { state: { duplicateInvoiceId: invoice.id } })}
                                    title="Duplicate Invoice: new bill with the same customer and products"
                                    aria-label="Duplicate Invoice"
                                  >
                                    <Copy className="h-4 w-4 text-indigo-600" />
                                  </Button>
                                )}
                                {columnSettings.modify && (() => {
                                  const own = canModifyEntry((invoice as any).created_by, invoiceCreatorLabel((invoice as any).created_by));
                                  if (invoice.payment_status === 'completed' && !hasSpecialPermission('edit_paid_invoices')) {
                                    return (
                                      <Button variant="ghost" size="icon" disabled title="Invoice is locked (Fully Paid)">
                                        <Lock className="h-4 w-4 text-muted-foreground" />
                                      </Button>
                                    );
                                  }
                                  return (
                                    <Button variant="ghost" size="icon" disabled={!own.allowed} title={own.allowed ? "Edit" : own.reason} onClick={() => own.allowed && navigate('/sales-invoice', { state: { editInvoiceId: invoice.id } })}>
                                      <Edit className="h-4 w-4" />
                                    </Button>
                                  );
                                })()}
                                {columnSettings.delete && (() => {
                                  const own = canModifyEntry((invoice as any).created_by, invoiceCreatorLabel((invoice as any).created_by));
                                  if (invoice.payment_status === 'completed' && !hasSpecialPermission('edit_paid_invoices')) {
                                    return (
                                      <Button variant="ghost" size="icon" disabled title="Invoice is locked (Fully Paid)">
                                        <Lock className="h-4 w-4 text-muted-foreground" />
                                      </Button>
                                    );
                                  }
                                  return (
                                    <Button variant="ghost" size="icon" disabled={!own.allowed} title={own.allowed ? "Delete" : own.reason} onClick={() => own.allowed && setInvoiceToDelete(invoice)}>
                                      <Trash2 className="h-4 w-4 text-destructive" />
                                    </Button>
                                  );
                                })()}
                              </div>

                              {/* Mobile: primary actions + more menu */}
                              <div className="flex lg:hidden justify-end items-center gap-1">
                                {columnSettings.print && (
                                  <Button variant="ghost" size="icon" className="h-11 w-11 touch-manipulation" onClick={(e) => { e.stopPropagation(); handlePrintInvoice(invoice); }} title="Print">
                                    <Printer className="h-5 w-5" />
                                  </Button>
                                )}
                                {columnSettings.download && (
                                  <Button variant="ghost" size="icon" className="h-11 w-11 touch-manipulation" onClick={(e) => { e.stopPropagation(); handleDownloadPDF(invoice); }} title="Download">
                                    <Download className="h-5 w-5 text-blue-600" />
                                  </Button>
                                )}
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="icon" className="h-11 w-11 touch-manipulation">
                                      <MoreHorizontal className="h-5 w-5" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="bg-popover z-[60] min-w-[200px]">
                                    {invoice.payment_status !== 'completed' && (
                                      <DropdownMenuItem onClick={() => openPaymentDialog(invoice)}>
                                        <IndianRupee className="h-4 w-4 mr-2 text-purple-600" /> Record Payment
                                      </DropdownMenuItem>
                                    )}
                                    {columnSettings.whatsappActions && (
                                      <DropdownMenuItem onClick={() => handleWhatsAppShare(invoice)} disabled={!invoice.customer_phone}>
                                        <MessageCircle className="h-4 w-4 mr-2 text-green-600" /> Share on WhatsApp
                                      </DropdownMenuItem>
                                    )}
                                    {columnSettings.whatsappActions && whatsAppAPISettings?.is_active && (
                                      <DropdownMenuItem onClick={() => handleResendWhatsAppAPI(invoice)} disabled={!invoice.customer_phone || isSendingWhatsAppAPI}>
                                        <Send className="h-4 w-4 mr-2 text-teal-600" /> Resend WhatsApp API
                                      </DropdownMenuItem>
                                    )}
                                    {columnSettings.copyLinkIcon && (
                                      <DropdownMenuItem onClick={() => handleCopyLink(invoice)}>
                                        <Link2 className="h-4 w-4 mr-2 text-blue-600" /> Copy Invoice Link
                                      </DropdownMenuItem>
                                    )}
                                    {duplicateInvoiceOn && (
                                      <DropdownMenuItem
                                        data-testid="duplicate-invoice"
                                        onClick={() => navigate('/sales-invoice', { state: { duplicateInvoiceId: invoice.id } })}
                                      >
                                        <Copy className="h-4 w-4 mr-2 text-indigo-600" /> Duplicate Invoice
                                      </DropdownMenuItem>
                                    )}
                                    <DropdownMenuItem
                                      onClick={() =>
                                        openReviewLinkOnWhatsApp({
                                          saleId: invoice.id,
                                          shopName: currentOrganization?.name || "our shop",
                                          customerName: invoice.customer_name,
                                          customerPhone: invoice.customer_phone,
                                        })
                                      }
                                    >
                                      <Star className="h-4 w-4 mr-2 text-amber-500" /> Send review link (WhatsApp)
                                    </DropdownMenuItem>
                                    {isEInvoiceEnabled && canEInvoice(invoice) && (
                                      <>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem onClick={() => handleGenerateEInvoice(invoice)} disabled={isGeneratingEInvoice === invoice.id}>
                                          <Zap className="h-4 w-4 mr-2" /> {invoice.irn ? "E-Invoice Generated" : "Generate E-Invoice"}
                                        </DropdownMenuItem>
                                        {invoice.irn && (
                                          <DropdownMenuItem onClick={() => handleDownloadEInvoicePDF(invoice)} disabled={isDownloadingEInvoice === invoice.id}>
                                            <FileDown className="h-4 w-4 mr-2 text-teal-600" /> Download E-Invoice
                                          </DropdownMenuItem>
                                        )}
                                      </>
                                    )}
                                    {(() => {
                                      const ewbBtn = ewbButtonFor(invoice, true);
                                      return ewbBtn ? (
                                        <DropdownMenuItem onClick={() => setEwbInvoice(invoice)}>
                                          <Truck className="h-4 w-4 mr-2 text-teal-600" /> {ewbBtn.on ? ewbBtn.title : "Generate E-Way Bill"}
                                        </DropdownMenuItem>
                                      ) : null;
                                    })()}
                                    <DropdownMenuSeparator />
                                    {columnSettings.modify && (() => {
                                      const own = canModifyEntry((invoice as any).created_by, invoiceCreatorLabel((invoice as any).created_by));
                                      if (invoice.payment_status === 'completed' && !hasSpecialPermission('edit_paid_invoices')) {
                                        return (
                                          <DropdownMenuItem disabled>
                                            <Lock className="h-4 w-4 mr-2 text-muted-foreground" /> Edit (Locked)
                                          </DropdownMenuItem>
                                        );
                                      }
                                      return (
                                        <DropdownMenuItem disabled={!own.allowed} onClick={() => navigate('/sales-invoice', { state: { editInvoiceId: invoice.id } })}>
                                          <Edit className="h-4 w-4 mr-2" /> {own.allowed ? "Edit Invoice" : "Edit (Other user's bill)"}
                                        </DropdownMenuItem>
                                      );
                                    })()}
                                    {columnSettings.delete && (() => {
                                      const own = canModifyEntry((invoice as any).created_by, invoiceCreatorLabel((invoice as any).created_by));
                                      if (invoice.payment_status === 'completed' && !hasSpecialPermission('edit_paid_invoices')) {
                                        return (
                                          <DropdownMenuItem disabled>
                                            <Lock className="h-4 w-4 mr-2 text-muted-foreground" /> Delete (Locked)
                                          </DropdownMenuItem>
                                        );
                                      }
                                      return (
                                        <DropdownMenuItem disabled={!own.allowed} onClick={() => setInvoiceToDelete(invoice)} className="text-destructive">
                                          <Trash2 className="h-4 w-4 mr-2" /> {own.allowed ? "Delete Invoice" : "Delete (Other user's bill)"}
                                        </DropdownMenuItem>
                                      );
                                    })()}
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                            </TableCell>
                          </TableRow>
                          {expandedRows.has(invoice.id) && (
                            <TableRow>
                              <TableCell colSpan={invoiceTableColumnCount} className="bg-muted/50 p-4 text-base">
                                <div className="space-y-4">
                                  <div>
                                    <h4 className="font-semibold mb-2 text-base">Items:</h4>
                                    {(() => {
                                      // DC hidden: leave DC lines out of this list only (prints use the full bill).
                                      // DC User: only the DC lines.
                                      const lineRows = (loadedItems[invoice.id] ?? invoice.sale_items ?? []).filter(
                                        (item: any) => saleLineInDcView(item, { hideDc, onlyDc }),
                                      );
                                      const showMissingHint =
                                        lineRows.length === 0 && Number(invoice.net_amount || 0) > 0;
                                      return (
                                    <>
                                    {showMissingHint && (
                                      invoice.is_cancelled ? (
                                        <div className="mb-3 rounded-md border border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-800 px-3 py-2 text-base text-red-900 dark:text-red-100 flex gap-2 items-start">
                                          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                                          <span>
                                            Invoice cancelled{invoice.cancelled_at ? ` on ${format(new Date(invoice.cancelled_at), 'dd/MM/yyyy')}` : ''}. Items and stock have been reversed{invoice.cancelled_reason ? ` — reason: ${invoice.cancelled_reason}` : ''}.
                                          </span>
                                        </div>
                                      ) : (
                                        <div className="mb-3 rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-3 py-2 text-base text-amber-900 dark:text-amber-100 flex gap-2 items-start">
                                          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                                          <span>
                                            No line items loaded for this invoice (inactive or never saved). Open <strong>Sales Invoice</strong> and edit this bill to re-enter products, or restore lines in the database.
                                          </span>
                                        </div>
                                      )
                                    )}
                                    <Table className="[&_thead_th]:!px-2 [&_tbody_td]:!px-2 [&_thead_th]:!py-2 [&_tbody_td]:!py-2 [&_thead_th]:text-sm [&_tbody_td]:text-base">
                                      <TableHeader>
                                        <TableRow>
                                          <TableHead className="font-semibold">Product</TableHead>
                                          {showItemBrand && <TableHead className="font-semibold">Brand</TableHead>}
                                          {showItemColor && <TableHead className="font-semibold">Color</TableHead>}
                                          {showItemStyle && <TableHead className="font-semibold">Style</TableHead>}
                                          <TableHead className="font-semibold">Size</TableHead>
                                          {showItemBarcode && <TableHead className="font-semibold">Barcode</TableHead>}
                                          {showItemHsn && <TableHead className="font-semibold">HSN</TableHead>}
                                          <TableHead className="font-semibold">Qty</TableHead>
                                          {showItemMrp && <TableHead className="font-semibold">MRP</TableHead>}
                                          <TableHead className="font-semibold">Price</TableHead>
                                          <TableHead className="text-right font-semibold">DIS</TableHead>
                                          <TableHead className="text-right font-semibold">Total</TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {lineRows.map((item: any) => {
                                          const itemGrossTotal = item.unit_price * item.quantity;
                                          const itemDiscount = item.discount_percent > 0 ? (itemGrossTotal * item.discount_percent / 100) : 0;
                                          const itemAfterDiscount = itemGrossTotal - itemDiscount;
                                          return (
                                            <TableRow key={item.id}>
                                              <TableCell>{item.product_name}</TableCell>
                                              {showItemBrand && <TableCell>{productsById?.[item.product_id]?.brand || '-'}</TableCell>}
                                              {showItemColor && <TableCell>{item.color || productsById?.[item.product_id]?.color || '-'}</TableCell>}
                                              {showItemStyle && <TableCell>{productsById?.[item.product_id]?.style || '-'}</TableCell>}
                                              <TableCell>{item.size}</TableCell>
                                              {showItemBarcode && <TableCell className="text-base font-mono">{item.barcode || '-'}</TableCell>}
                                              {showItemHsn && <TableCell className="text-base">{item.hsn_code || '-'}</TableCell>}
                                              <TableCell>{item.quantity}</TableCell>
                                              {showItemMrp && <TableCell>₹{item.mrp ? Math.round(item.mrp).toLocaleString('en-IN') : '-'}</TableCell>}
                                              <TableCell>₹{Math.round(itemGrossTotal).toLocaleString('en-IN')}</TableCell>
                                              <TableCell className="text-right text-destructive">
                                                {itemDiscount > 0 ? `₹${Math.round(itemDiscount).toLocaleString('en-IN')}` : '-'}
                                              </TableCell>
                                              <TableCell className="text-right font-medium">₹{Math.round(itemAfterDiscount).toLocaleString('en-IN')}</TableCell>
                                            </TableRow>
                                          );
                                        })}
                                      </TableBody>
                                    </Table>
                                    </>
                                      );
                                    })()}

                                  </div>

                                  {deliveryHistory[invoice.id] && deliveryHistory[invoice.id].length > 0 && (
                                    <div className="border-t pt-3">
                                      <h4 className="font-semibold mb-2 flex items-center gap-2 text-base">
                                        <Package className="h-4 w-4" />
                                        Delivery History:
                                      </h4>
                                      <div className="space-y-1">
                                        {deliveryHistory[invoice.id].map((history: any, idx: number) => (
                                          <div key={idx} className="text-base flex gap-3 p-2 bg-background rounded">
                                            <span className="font-medium text-muted-foreground min-w-[90px]">
                                              {history.status_date ? format(new Date(history.status_date), 'dd/MM/yyyy') : '-'}
                                            </span>
                                            <Badge className={`${getDeliveryBadgeClass(history.status)} text-sm px-2.5 py-0.5`}>
                                              {getDeliveryLabel(history.status)}
                                            </Badge>
                                            {history.narration && (
                                              <span className="text-muted-foreground">- {history.narration}</span>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  
                                  {saleReturns[invoice.id] && saleReturns[invoice.id].length > 0 && (
                                    <div className="border-t pt-3">
                                      <h4 className="font-semibold mb-2 text-orange-600 text-base">Linked Sale Returns:</h4>
                                      <Table className="[&_thead_th]:!px-2 [&_tbody_td]:!px-2 [&_thead_th]:!py-2 [&_tbody_td]:!py-2 [&_thead_th]:text-sm [&_tbody_td]:text-base">
                                        <TableHeader>
                                          <TableRow>
                                            <TableHead className="font-semibold">Return No</TableHead>
                                            <TableHead className="font-semibold">Return Date</TableHead>
                                            <TableHead className="font-semibold">Customer</TableHead>
                                            <TableHead className="text-right font-semibold">Amount</TableHead>
                                            <TableHead className="font-semibold">Notes</TableHead>
                                          </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                          {saleReturns[invoice.id].map((saleReturn: any) => (
                                            <TableRow key={saleReturn.id}>
                                              <TableCell>
                                                <Badge variant="outline" className="text-orange-600 text-base px-2.5 py-0.5">
                                                  {saleReturn.return_number || '-'}
                                                </Badge>
                                              </TableCell>
                                              <TableCell>
                                                {saleReturn.return_date ? format(new Date(saleReturn.return_date), 'dd/MM/yyyy') : '-'}
                                              </TableCell>
                                              <TableCell>{saleReturn.customer_name?.toUpperCase()}</TableCell>
                                              <TableCell className="text-right text-orange-600">
                                                -₹{Math.round(saleReturn.net_amount).toLocaleString('en-IN')}
                                              </TableCell>
                                              <TableCell className="text-muted-foreground">
                                                {saleReturn.notes || '-'}
                                              </TableCell>
                                            </TableRow>
                                          ))}
                                        </TableBody>
                                      </Table>
                                    </div>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </>
                      ))
                    )}
                    {/* Page Totals Row */}
                    {paginatedInvoices.length > 0 && (
                      <TableRow className="bg-muted/70 font-semibold border-t-2 text-base">
                        <TableCell colSpan={invoiceTableColSpanBeforeQty} className="text-right">Page Total:</TableCell>
                        <TableCell className="text-center">{pageTotals.qty}</TableCell>
                        <TableCell className="text-right">₹{Math.round(pageTotals.discount).toLocaleString('en-IN')}</TableCell>
                        <TableCell>₹{Math.round(pageTotals.amount).toLocaleString('en-IN')}</TableCell>
                        {columnSettings.status && <TableCell></TableCell>}
                        {columnSettings.status && <TableCell className="text-right">₹{Math.round(pageTotals.balance).toLocaleString('en-IN')}</TableCell>}
                        {columnSettings.deliveryColumn && <TableCell></TableCell>}
                        {columnSettings.packedBy && <TableCell></TableCell>}
                        <TableCell></TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
                {/* Room under the last bill so the bulk bar does not cover it. */}
                {bulkSelectionSummary.count > 0 && <div className="h-20" aria-hidden />}
                </div>
                <InvoiceDashboardBulkBar
                  selectedCount={bulkSelectionSummary.count}
                  selectedTotal={bulkSelectionSummary.total}
                  busyAction={bulkBusyAction}
                  progressLabel={bulkProgressLabel}
                  onSendReminder={() => void handleBulkSendReminder()}
                  onPrint={() => void handleBulkPrint()}
                  onExport={() => void handleBulkExport()}
                  onMarkPaid={() => setShowBulkMarkPaidDialog(true)}
                  onClear={handleBulkClearSelection}
                />
              </div>
            {totalCount > 0 && (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-white px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="text-base text-slate-500 tabular-nums">
                    Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, totalCount)} of {totalCount} invoices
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
                  <div className="flex items-center gap-1.5 px-1">
                    <span className="text-sm text-slate-600 font-medium tabular-nums">
                      Page {currentPage} of {totalPages}
                    </span>
                  </div>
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

      {/* CANCEL INVOICE DIALOG */}
      <Dialog open={!!invoiceToCancel} onOpenChange={(open) => { if (!open) { setInvoiceToCancel(null); setCancelReason(''); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-orange-600">
              <Ban className="h-5 w-5" />
              Cancel Invoice
            </DialogTitle>
            <DialogDescription>
              Invoice {invoiceToCancel?.sale_number} will be marked as CANCELLED.
              Stock will be automatically restored. The invoice number is preserved in the system — no gap in your series.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Label>Cancellation Reason (optional)</Label>
            <Textarea
              placeholder="e.g. Customer requested cancellation, Wrong items billed..."
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="resize-none"
              rows={3}
            />
            <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>Stock for all items in this invoice will be automatically returned to inventory.</span>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setInvoiceToCancel(null); setCancelReason(''); }}>
              Keep Invoice
            </Button>
            <Button
              variant="default"
              className="bg-orange-600 hover:bg-orange-700"
              onClick={handleCancelInvoice}
              disabled={isCancelling || isSaleInvoiceCancelled(invoiceToCancel)}
            >
              {isCancelling
                ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Cancelling...</>
                : <><Ban className="h-4 w-4 mr-2" /> Cancel Invoice</>
              }
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* PERMANENTLY DELETE DIALOG */}
      <AlertDialog open={!!invoiceToHardDelete} onOpenChange={(open) => { if (!open) setInvoiceToHardDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="h-5 w-5" />
              Permanently Delete Invoice?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>
                  Invoice <strong>{invoiceToHardDelete?.sale_number}</strong> will be
                  <strong> permanently deleted</strong> from the database.
                </p>
                <p>Stock will be restored for all items in this invoice.</p>
                <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive font-medium">
                  ⚠️ This is irreversible. Use only for test or trial data cleanup.
                  For real business cancellations, use "Cancel Invoice" instead.
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isHardDeleting}>Keep Invoice</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleHardDeleteInvoice}
              className="bg-destructive hover:bg-destructive/90"
              disabled={isHardDeleting}
            >
              {isHardDeleting
                ? <><Loader2 className="h-4 w-4 animate-spin mr-2" /> Deleting...</>
                : <><Trash2 className="h-4 w-4 mr-2" /> Yes, Permanently Delete</>
              }
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={showBulkMarkPaidDialog}
        onOpenChange={(open) => {
          if (!isBulkMarkingPaid) setShowBulkMarkPaidDialog(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Mark {bulkMarkPaidSummary.count} invoice(s) as paid?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>
                  This will record a <strong>cash receipt</strong> for each invoice&apos;s
                  outstanding balance (total{" "}
                  <strong>
                    ₹{Math.round(bulkMarkPaidSummary.total).toLocaleString("en-IN")}
                  </strong>
                  ) and update payment status via the normal settlement path.
                </p>
                <p className="text-muted-foreground text-sm">
                  Already paid or zero-balance invoices in your selection will be skipped.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBulkMarkingPaid}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleBulkMarkPaidConfirm();
              }}
              disabled={isBulkMarkingPaid || bulkMarkPaidSummary.count === 0}
            >
              {isBulkMarkingPaid ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  Settling…
                </>
              ) : (
                "Mark as Paid"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showBulkDeleteDialog} onOpenChange={setShowBulkDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {selectedInvoices.size} Invoice(s)</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-1">
                <p>Are you sure you want to delete <strong>{selectedInvoices.size}</strong> selected invoice(s)? Stock quantities will be restored for all items.</p>
                {selectedInvoices.size >= 5 && (
                  <p className="text-destructive font-medium">⚠️ High Impact: Deleting {selectedInvoices.size} invoices will reverse stock for many products.</p>
                )}
                <p className="text-destructive font-medium">This action cannot be undone.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleBulkDelete} 
              className="bg-destructive hover:bg-destructive/90"
              disabled={isDeleting}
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

        {/* BULK CANCEL DIALOG */}
        <Dialog open={showBulkCancelDialog} onOpenChange={(open) => { if (!open) { setShowBulkCancelDialog(false); setBulkCancelReason(''); } }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-orange-600">
                <Ban className="h-5 w-5" />
                Cancel {selectedInvoices.size} Invoice(s)
              </DialogTitle>
              <DialogDescription>
                All selected invoices will be marked as CANCELLED. Stock will be automatically restored for all items.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <Textarea
                placeholder="Cancellation reason (optional)"
                value={bulkCancelReason}
                onChange={(e) => setBulkCancelReason(e.target.value)}
                className="resize-none"
                rows={3}
              />
              <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                <span>Stock for all items in {selectedInvoices.size} invoice(s) will be returned to inventory.</span>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => { setShowBulkCancelDialog(false); setBulkCancelReason(''); }}>
                Keep Invoices
              </Button>
              <Button
                variant="default"
                className="bg-orange-600 hover:bg-orange-700"
                onClick={handleBulkCancel}
                disabled={isBulkCancelling}
              >
                {isBulkCancelling
                  ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Cancelling...</>
                  : <><Ban className="h-4 w-4 mr-2" /> Cancel All</>
                }
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={showStatusDialog} onOpenChange={setShowStatusDialog}>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle>Update Delivery Status</DialogTitle>
              <DialogDescription>
                Update the delivery status for invoice {selectedInvoiceForStatus?.sale_number}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Status</Label>
                <Select value={newDeliveryStatus} onValueChange={setNewDeliveryStatus}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="delivered">Delivered</SelectItem>
                    <SelectItem value="in_process">In Process</SelectItem>
                    <SelectItem value="undelivered">Undelivered</SelectItem>
                    <SelectItem value="order_cancelled" className="text-destructive">Order Cancelled</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              
              <div className="space-y-2">
                <Label>Date</Label>
                <Calendar
                  mode="single"
                  selected={statusDate}
                  onSelect={(date) => date && setStatusDate(date)}
                  className="rounded-md border"
                />
              </div>

              <div className="space-y-2">
                <Label>Narration (Optional)</Label>
                <Textarea
                  placeholder="Add notes about delivery status..."
                  value={statusNarration}
                  onChange={(e) => setStatusNarration(e.target.value)}
                  rows={3}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowStatusDialog(false)} disabled={isUpdatingStatus}>
                Cancel
              </Button>
              <Button onClick={handleUpdateDeliveryStatus} disabled={isUpdatingStatus}>
                {isUpdatingStatus ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    Updating...
                  </>
                ) : (
                  'Update Status'
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Payment Recording Dialog */}
        <Dialog open={showPaymentDialog} onOpenChange={setShowPaymentDialog}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{codSaleMethods.has(String(selectedInvoiceForPayment?.id ?? "")) ? "Collect Cash on Delivery payment" : "Record Payment"}</DialogTitle>
              <DialogDescription>
                Record payment for Invoice {selectedInvoiceForPayment?.sale_number}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 text-sm">
                <span className="text-muted-foreground">Customer:</span>
                <span className="font-medium">{selectedInvoiceForPayment?.customer_name?.toUpperCase()}</span>
                <span className="text-muted-foreground">Invoice Amount:</span>
                <span className="font-medium">₹{Math.round(selectedInvoiceForPayment?.net_amount || 0).toLocaleString('en-IN')}</span>
                <span className="text-muted-foreground">Paid Amount:</span>
                <span className="font-medium">₹{Math.round(selectedInvoiceForPayment?.paid_amount || 0).toLocaleString('en-IN')}</span>
                <span className="text-muted-foreground">This invoice pending:</span>
                <span className="font-semibold text-orange-600">
                  ₹{Math.round(invoiceOutstandingAmount(selectedInvoiceForPayment ?? { id: '', sale_number: '', net_amount: 0 })).toLocaleString('en-IN')}
                </span>
              </div>
              <div>
                <Label>Payment Amount *</Label>
                <Input
                  type="number"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  placeholder="Enter amount"
                  step="0.01"
                />
              </div>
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
                <Select value={paymentMode} onValueChange={handlePaymentModeChange}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                    <SelectItem value="card">Card</SelectItem>
                    <SelectItem value="cheque">Cheque</SelectItem>
                    <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                    {selectedInvoiceForPayment?.customer_id && (
                      <SelectItem value="advance">From Advance</SelectItem>
                    )}
                    {selectedInvoiceForPayment?.customer_id && (
                      <SelectItem value="credit_note">From Credit Note (CN)</SelectItem>
                    )}
                  </SelectContent>
                </Select>
                {paymentMode === "advance" && (
                  <div className="mt-2 space-y-2">
                    {isFetchingAdvance ? (
                      <Badge variant="info" className="gap-1">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Fetching advance balance...
                      </Badge>
                    ) : advanceBalance > 0 ? (
                      <Badge variant="success" className="gap-1">
                        <IndianRupee className="h-3 w-3" />
                        Available Advance: ₹{Math.round(advanceBalance).toLocaleString('en-IN')}
                      </Badge>
                    ) : lockedAdvanceReleasable > 0.5 ? (
                      <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-2 space-y-2">
                        <p className="text-xs text-amber-900 dark:text-amber-100">
                          Unused advance bookings are ₹0, but ₹
                          {Math.round(lockedAdvanceReleasable).toLocaleString("en-IN")} advance is
                          still locked on invoices that were later adjusted by sale return / CN.
                          Ledger credit is not the same as From Advance until this is restored.
                        </p>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 border-amber-400 text-amber-900"
                          disabled={isRepairingLockedAdvance || !currentOrganization?.id || !selectedInvoiceForPayment?.customer_id}
                          onClick={async () => {
                            if (!currentOrganization?.id || !selectedInvoiceForPayment?.customer_id) return;
                            setIsRepairingLockedAdvance(true);
                            try {
                              const result = await releaseExcessAdvanceForCustomer(
                                currentOrganization.id,
                                selectedInvoiceForPayment.customer_id,
                              );
                              const bookingBalance = await getAvailableAdvanceBalance(
                                selectedInvoiceForPayment.customer_id,
                              );
                              setAdvanceFromBookings(bookingBalance);
                              setAdvanceBalance(bookingBalance);
                              setLockedAdvanceReleasable(0);
                              const pendingAmount = invoiceOutstandingAmount(selectedInvoiceForPayment);
                              setPaidAmount(Math.min(bookingBalance, pendingAmount).toString());
                              toast({
                                title: "Advance restored",
                                description: `Released ₹${Math.round(result.released).toLocaleString("en-IN")} from ${result.saleCount} invoice(s). Available: ₹${Math.round(bookingBalance).toLocaleString("en-IN")}.`,
                              });
                            } catch (err: any) {
                              toast({
                                title: "Could not restore advance",
                                description: err?.message || "Try again or contact support.",
                                variant: "destructive",
                              });
                            } finally {
                              setIsRepairingLockedAdvance(false);
                            }
                          }}
                        >
                          {isRepairingLockedAdvance ? (
                            <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5 mr-1" />
                          )}
                          Restore ₹{Math.round(lockedAdvanceReleasable).toLocaleString("en-IN")} to From Advance
                        </Button>
                      </div>
                    ) : (
                      <Badge variant="destructive" className="gap-1 max-w-full whitespace-normal h-auto py-1.5 text-left font-normal">
                        No unused advance bookings. Ledger “Credit / Advance (Cr)” is not spendable here — use Refund, or book a new Advance if cash was overpaid.
                      </Badge>
                    )}
                  </div>
                )}
                {paymentMode === "credit_note" && (
                  <div className="mt-2">
                    {isFetchingCN ? (
                      <Badge variant="info" className="gap-1">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Fetching CN balance...
                      </Badge>
                    ) : availableCNBalance > 0 ? (
                      <Badge variant="success" className="gap-1">
                        <IndianRupee className="h-3 w-3" />
                        Available CN Balance: ₹{Math.round(availableCNBalance).toLocaleString('en-IN')}
                      </Badge>
                    ) : (
                      <Badge variant="destructive" className="gap-1 max-w-full whitespace-normal h-auto py-1.5 text-left font-normal">
                        No usable sale-return CN balance for this customer. Use Sale Returns → Adjust Credit Note, or Accounts → Customer Payment, then try again.
                      </Badge>
                    )}
                  </div>
                )}
              </div>
              {currentOrganization?.id && (
                <ReceivingBankAccountPicker
                  organizationId={currentOrganization.id}
                  paymentMethod={paymentMode}
                  value={receivingBankAccountId}
                  onChange={setReceivingBankAccountId}
                />
              )}
              {paymentMode === "cheque" && (
                <ChequeDetailsInputs
                  chequeNumber={paymentChequeNumber}
                  chequeDate={paymentChequeDate}
                  onChequeNumberChange={setPaymentChequeNumber}
                  onChequeDateChange={setPaymentChequeDate}
                />
              )}
              <div>
                <Label>Narration</Label>
                <Textarea
                  value={paymentNarration}
                  onChange={(e) => setPaymentNarration(e.target.value)}
                  placeholder="Optional notes..."
                  rows={2}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowPaymentDialog(false)}>
                Cancel
              </Button>
              <Button 
                onClick={handleRecordPayment} 
                disabled={isRecordingPayment || (paymentMode === "advance" && advanceBalance <= 0) || (paymentMode === "credit_note" && availableCNBalance <= 0)}
              >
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
        
        {/* Print Preview Dialog */}
        {printFormatChoices && (
          <PrintFormatPickerDialog
            open={!!formatPickInvoice}
            onOpenChange={(open) => { if (!open) setFormatPickInvoice(null); }}
            choices={printFormatChoices}
            billNo={formatPickInvoice?.sale_number}
            onChoose={handlePrintFormatChosen}
          />
        )}
        {invoiceToPrint && (
          <PrintPreviewDialog
            open={showPrintPreview}
            onOpenChange={closeOrOpenPrintPreview}
            defaultFormat={previewDefaultFormat}
            thermalPaper={saleThermalPaper}
            renderInvoice={renderInvoiceForPreview}
          />
        )}

        {/* Bulk Print: copies of every selected bill, printed as one job (filled imperatively) */}
        <div className="invoice-print-source-screen" aria-hidden="true">
          <div ref={bulkPrintRef} className={BULK_INVOICE_PRINT_ROOT_CLASS} />
        </div>

        {/* Hidden invoice for direct print — must not use no-print or opacity:0 */}
        {invoiceToPrint && (
          <div
            className={`invoice-print-source-screen invoice-print-source${effectiveSaleBillFormat === "thermal" ? " thermal-print-page" : ""}${effectiveSaleBillFormat === "thermal" && saleThermalPaper === "58mm" ? " thermal-paper-58" : ""}`}
            data-print-format={effectiveSaleBillFormat === "thermal" ? "thermal" : undefined}
            style={salePrintSourceStyle}
          >
            <InvoiceWrapper
              customerId={(invoiceToPrint as { customer_id?: string | null }).customer_id ?? null}
              ref={printRef}
              format={saleInvoiceWrapperFormat}
              billNo={invoiceToPrint.sale_number}
              b2bDetails={(invoiceToPrint as { b2b_details?: SaleB2BDetails | null }).b2b_details ?? null}
              date={new Date(invoiceToPrint.sale_date)}
              dueDate={invoiceToPrint.due_date || null}
              customerName={invoiceToPrint.customer_name}
              customerAddress={invoiceToPrint.customer_address || ""}
              shippingAddress={invoiceToPrint.shipping_address || ""}
              customerMobile={invoiceToPrint.customer_phone || ""}
              customerGSTIN={invoiceToPrint.customers?.gst_number || ""}
              template={wappConnectCaptureTemplate ?? activePrintTemplate}
              showMRP={(settings?.sale_settings as any)?.show_mrp_column ?? false}
              showHSN={(settings?.sale_settings as any)?.show_hsn_column ?? true}
              items={(loadedItems[invoiceToPrint.id] || invoiceToPrint.sale_items || []).map((item: any, index: number) => ({
                sr: index + 1,
                particulars: item.product_name,
                productId: item.product_id,
                itemNotes: item.item_notes || "",
                size: item.size,
                barcode: item.barcode || "",
                hsn: item.hsn_code || "",
                sp: item.mrp,
                mrp: item.mrp,
                qty: item.quantity,
                rate: item.unit_price,
                total: item.line_total,
                color: item.color || item.products?.color || "",
                brand: item.products?.brand || "",
                style: item.products?.style || "",
                gstPercent: item.gst_percent || 0,
                discountPercent: item.discount_percent || 0,
              })) || []}
              subTotal={invoiceToPrint.gross_amount}
              discount={(invoiceToPrint.discount_amount || 0) + (invoiceToPrint.flat_discount_amount || 0)}
              saleReturnAdjust={invoiceToPrint.sale_return_adjust || 0}
              grandTotal={invoiceToPrint.net_amount}
              paymentMethod={invoiceToPrint.payment_method}
              cashAmount={invoiceToPrint.cash_amount || 0}
              upiAmount={invoiceToPrint.upi_amount || 0}
              cardAmount={invoiceToPrint.card_amount || 0}
              paidAmount={invoiceToPrint.paid_amount || 0}
              salesman={invoiceToPrint.salesman || ''}
              notes={invoiceToPrint.notes || ''}
              pointsBalance={invoiceToPrint.customer_id ? Number(invoiceToPrint.customers?.points_balance ?? 0) : undefined}
              cnAdjustDate={invoiceToPrint.cn_adjust_date || null}
              otherCharges={invoiceToPrint.other_charges || 0}
              roundOff={Number(invoiceToPrint.round_off ?? 0)}
              taxType={invoiceToPrint.tax_type || undefined}
              financerDetails={invoiceToPrint.financerDetails || null}
            />
          </div>
        )}

        {/* Customer History Dialog */}

        <InvoiceHistoryDialog
          open={showInvoiceHistory}
          onOpenChange={setShowInvoiceHistory}
          saleId={selectedInvoiceForHistory?.id}
          organizationId={currentOrganization?.id}
        />

        {ewbOn && currentOrganization?.id ? (
          <SaleEwayBillDialog
            open={!!ewbInvoice}
            onOpenChange={(v) => {
              if (!v) setEwbInvoice(null);
            }}
            organizationId={currentOrganization.id}
            sale={
              ewbInvoice
                ? {
                    id: String(ewbInvoice.id),
                    sale_number: String(ewbInvoice.sale_number ?? ""),
                    sale_date: String(ewbInvoice.sale_date ?? ""),
                    net_amount: Number(ewbInvoice.net_amount ?? 0),
                    customer_name: ewbInvoice.customer_name ?? null,
                    irn: pageEwb.irns.get(String(ewbInvoice.id))?.irn ?? null,
                    einvoice_status: pageEwb.irns.get(String(ewbInvoice.id))?.status ?? null,
                    einvoice_test_mode: pageEwb.irns.get(String(ewbInvoice.id))?.testMode ?? null,
                  }
                : null
            }
            ewayBill={ewbInvoice ? pageEwb.rows.get(String(ewbInvoice.id)) ?? null : null}
            missingSql={pageEwb.missingSql}
            onChanged={() => void pageEwb.refetch()}
          />
        ) : null}

        {/* Hidden E-Invoice Print Component for PDF Generation */}
        {eInvoiceToPrint && (
          <div style={{
            position: 'fixed',
            left: '-9999px',
            top: 0,
            opacity: 0,
            pointerEvents: 'none',
            zIndex: -9999,
          }}>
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

        {/* Desktop Context Menus */}
        {isDesktop && (
          <>
            <DesktopContextMenu
              isOpen={rowContextMenu.isOpen}
              position={rowContextMenu.position}
              items={rowContextMenu.contextData ? getInvoiceContextMenuItems(rowContextMenu.contextData) : []}
              onClose={rowContextMenu.closeMenu}
            />
            <PageContextMenu
              isOpen={pageContextMenu.isOpen}
              position={pageContextMenu.position}
              items={getPageContextMenuItems()}
              onClose={pageContextMenu.closeMenu}
              title="Quick Actions"
            />
          </>
        )}

      </div>
  );
}
