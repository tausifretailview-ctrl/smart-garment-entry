import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import { insertVoucherRetryingNumber } from "@/utils/voucherNumberRetry";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import {
  deleteJournalEntryByReference,
  isAccountingEngineOnForOrg,
  recordSupplierPaymentJournalEntry,
} from "@/utils/accounting/journalService";
import { useToast } from "@/hooks/use-toast";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Loader2, Receipt, Search, ChevronDown, ChevronRight, Printer, Plus, Home, Edit, Trash2, Database, ArrowUpDown, Wallet, Settings2, CheckCircle2, Clock, ShoppingCart, FileText, X, RefreshCw, Barcode, Eye, CreditCard, Camera, Lock, LockOpen, ZoomIn, FileSpreadsheet, Ban, Building2, FileDown, IndianRupee, AlertTriangle } from "lucide-react";
import { PrintPurchaseBillDialog } from "@/components/PrintPurchaseBillDialog";
import { SupplierAdvanceAdjustBox } from "@/components/purchase/SupplierAdvanceAdjustBox";
import { fetchSupplierAdvanceTotals } from "@/utils/supplierAdvance";
import { readShopShortName } from "@/lib/shopShortName";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { format, formatDistanceToNow } from "date-fns";
import { formatPurchaseBillEntryAt, getPurchaseBillEntryAt } from "@/lib/purchaseBillEntryAt";
import { ColumnDef } from "@tanstack/react-table";

import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { useOrgQuery } from "@/hooks/useOrgQuery";
import {
  dispatchPurchaseDraftDiscarded,
  readPurchaseEntryDraftMeta,
  countPurchaseDraftQty,
  readPurchaseEntrySnapshot,
  summarizePurchaseDraft,
  isPurchaseEditSnapshotUnchanged,
  subscribePurchaseDashboardDraftSync,
  type PurchaseEntryDraftMeta,
} from "@/lib/purchaseEntryPersistence";
import { getOrgSettingsRow, useBusinessInfo, useSettings } from "@/hooks/useSettings";
import { DASHBOARD_TAB_RETURN_QUERY_OPTIONS } from "@/lib/dashboardQueryOptions";
import { QuietRefreshBar, useQuietRefreshActiveKeys } from "@/components/QuietRefreshBar";
import { invalidatePurchaseDashboardQueries } from "@/utils/invalidateDashboardQueries";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SupplierHistoryDialog } from "@/components/SupplierHistoryDialog";
import { PurchaseBillHistoryDialog } from "@/components/PurchaseBillHistoryDialog";
import { useSoftDelete, StockDependency } from "@/hooks/useSoftDelete";
import { useDraftSave } from "@/hooks/useDraftSave";
import { useContextMenu, useIsDesktop } from "@/hooks/useContextMenu";
import { DesktopContextMenu, PageContextMenu, ContextMenuItem } from "@/components/DesktopContextMenu";
import { ERPTable } from "@/components/erp-table";
import { cn } from "@/lib/utils";
import { useTabCacheLayout } from "@/contexts/TabCacheLayoutContext";
import { prefetchTabPage } from "@/lib/tabPageRegistry";
import { useSharedAppShell } from "@/contexts/SharedAppShellContext";
import { onWheelScrollContainer } from "@/lib/scrollWheel";
import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import {
  isDashboardFilterRestoring,
  pickPersistedNumber,
  pickPersistedString,
  readPurchaseBillDashboardFilters,
  restoreDashboardFilters,
} from "@/lib/dashboardFilterPersistence";
import { ResetPersistedFiltersButton } from "@/components/ResetPersistedFiltersButton";
import {
  derivePurchaseBillDisplayStatus,
  getEffectivePaidAmountForPurchaseBill,
  getPurchaseBillPendingAmount,
} from "@/utils/purchaseBillSettlement";
import { CANCEL_INVOICE_DASHBOARD_RIGHT } from "@/lib/cancelInvoiceRight";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useEntryOwnership } from "@/hooks/useEntryOwnership";
import { useNavPerfPage, useNavPerfQueryWatch } from "@/hooks/useNavigationPerf";
import { fetchPurchaseBillsDashboardPage } from "@/utils/purchaseBillDashboardPage";
import { purchaseBillDisplaySupplierName } from "@/utils/purchaseBillDashboardSearch";
import { buildPurchaseReturnAdjustByBillId, type PurchaseReturnLinkedRow } from "@/utils/purchaseBillReturnAdjust";
import { fetchPurchaseDashboardSummary } from "@/utils/purchaseDashboardSummary";
import {
  resolvePurchaseDashboardInitialPeriod,
  type PurchaseDashboardPeriodFilter,
  resolvePurchaseDashboardQueryDates,
} from "@/utils/purchaseDashboardDates";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobilePageHeader } from "@/components/mobile/MobilePageHeader";
import { MobileStatStrip } from "@/components/mobile/MobileStatStrip";
import { Skeleton } from "@/components/ui/skeleton";
import { SkeletonKpiCards } from "@/components/skeletons/SkeletonKpiCards";
import { SkeletonMobileListRows } from "@/components/skeletons/SkeletonTableRows";
import { PURCHASE_BILL_TABLE_SKELETON_COLUMNS } from "@/components/skeletons/dashboardSkeletonPresets";
import { fetchProductsByIds, fetchPurchaseItemsByBillId } from "@/utils/fetchAllRows";
import { barcodePrintingPathWithBill } from "@/utils/barcodePurchaseBillItems";
import { normalizePurchaseBillDate } from "@/utils/purchaseCodeEncoder";
import { stashPurchaseBarcodePrintPayload } from "@/utils/barcodePurchaseBillContext";
import { invalidateAndRefetchWithQueryFn } from "@/utils/refetchQueriesWithFn";
import {
  invalidateSupplierPaymentViewsAfterMutation,
  refetchOnMountIfInvalidated,
} from "@/utils/supplierPaymentViews";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { useShopScope } from "@/hooks/useShopScope";
import { ShopScopePicker } from "@/components/ShopScopePicker";
import { byTimeThenId, fetchMergedShopPage, fetchShopsHideDc, sumShopFigures } from "@/lib/data/shopScope";
import { rollbackStep } from "@/lib/rollbackStep";

/** Purchase bills table — hidden by default; enable via Columns menu. */
const PURCHASE_BILLS_DEFAULT_COLUMN_VISIBILITY: Record<string, boolean> = {
  discount_amount: false,
  gst_amount: false,
  bill_image: false,
};

interface PurchaseItem {
  id: string;
  product_id: string;
  product_name?: string;
  brand?: string;
  category?: string;
  color?: string;
  style?: string;
  product_style?: string;
  size: string;
  qty: number;
  pur_price: number;
  sale_price: number;
  mrp?: number;
  gst_per: number;
  hsn_code: string;
  barcode: string;
  line_total: number;
  deleted_at?: string | null;
}

const hasDisplayValue = (value?: string | null): value is string => {
  return Boolean(value && value.trim() && value.trim() !== '-');
};

const getDisplayStyle = (item: { style?: string | null; product_style?: string | null }) => {
  if (hasDisplayValue(item.style)) return item.style.trim();
  if (hasDisplayValue(item.product_style)) return item.product_style.trim();
  return '';
};

// Helper function to format product description (matches PurchaseEntry format)
const formatProductDescription = (item: {
  product_name?: string;
  brand?: string;
  category?: string;
  style?: string;
  color?: string;
  size: string;
}) => {
  const nameParts: string[] = [];
  if (hasDisplayValue(item.product_name)) nameParts.push(item.product_name.trim());
  if (hasDisplayValue(item.category)) nameParts.push(item.category.trim());
  if (hasDisplayValue(item.style)) nameParts.push(item.style.trim());
  if (hasDisplayValue(item.color)) nameParts.push(item.color.trim());
  if (hasDisplayValue(item.brand)) nameParts.push(item.brand.trim());
  const desc = nameParts.join('-');
  return `${desc} | ${item.size}`;
};

interface PurchaseBill {
  id: string;
  /** Set on "All shops" lists: the shop the bill belongs to. */
  organization_id?: string;
  supplier_id?: string;
  /** Master name when resolved from list fetch; else snapshot. */
  supplier_name: string;
  suppliers?: { supplier_name?: string | null } | null;
  supplier_invoice_no: string;
  software_bill_no: string;
  bill_date: string;
  bill_entry_at?: string | null;
  gross_amount: number;
  discount_amount: number;
  gst_amount: number;
  net_amount: number;
  notes: string;
  created_at: string;
  payment_status?: string;
  paid_amount?: number;
  /** Return/CN credit applied to this bill via Adjust CN → bill. */
  purchase_return_adjust?: number;
  pr_adjust_date?: string | null;
  total_qty?: number;
  total_items?: number;
  is_dc_purchase?: boolean;
  bill_image_url?: string | null;
  is_locked?: boolean;
  is_cancelled?: boolean;
  cancelled_at?: string | null;
  cancelled_reason?: string | null;
  created_by?: string | null;
  items?: PurchaseItem[];
}

// Summary strip: flat white tiles like the Sale Order Dashboard; a tick on a tile filters the list.
function PurchaseKpiCard({
  title,
  subtitle,
  value,
  icon: Icon,
  chipClass,
  activeClass,
  active,
  onClick,
}: {
  title: string;
  subtitle?: string;
  value: string;
  icon: typeof Receipt;
  chipClass: string;
  activeClass?: string;
  active?: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className={cn("flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-md", chipClass)}>
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[13px] font-semibold leading-4 text-slate-600">
          {title}
          {subtitle ? <span className="ml-1.5 font-medium text-slate-500">· {subtitle}</span> : null}
        </span>
        <span className="block truncate text-[22px] font-bold leading-7 text-slate-900 tabular-nums">{value}</span>
      </span>
    </>
  );
  const base =
    "flex min-w-0 items-center gap-[9px] rounded-lg border bg-white px-[9px] py-[6px] shadow-[0_1px_2px_rgba(15,23,42,0.06)]";
  if (!onClick) return <div className={cn(base, "border-slate-200")}>{body}</div>;
  return (
    <button
      type="button"
      aria-pressed={!!active}
      onClick={onClick}
      className={cn(base, "cursor-pointer transition-colors hover:border-slate-400", active ? activeClass : "border-slate-200")}
    >
      {body}
    </button>
  );
}

const formatKpiRupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

const PERF_PATH = "purchase-bills";

const PurchaseBillDashboard = () => {
  useNavPerfPage(PERF_PATH);
  const inTabCache = useTabCacheLayout();
  const sharedShell = useSharedAppShell();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { orgNavigate: navigate } = useOrgNavigation();
  const location = useLocation();
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const savedPurchaseFilters = readPurchaseBillDashboardFilters(
    currentOrganization?.id,
    user?.id,
  );
  const initialPurchasePeriod = resolvePurchaseDashboardInitialPeriod(savedPurchaseFilters);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState(
    () => pickPersistedString(savedPurchaseFilters?.searchQuery) ?? "",
  );
  const [periodFilter, setPeriodFilter] = useState(() => initialPurchasePeriod.periodFilter);
  const [startDate, setStartDate] = useState(() => initialPurchasePeriod.startDate);
  const [endDate, setEndDate] = useState(() => initialPurchasePeriod.endDate);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [billItems, setBillItems] = useState<Record<string, PurchaseItem[]>>({});
  const [printingBill, setPrintingBill] = useState<string | null>(null);
  const [pdfBill, setPdfBill] = useState<PurchaseBill | null>(null);
  const [pdfItems, setPdfItems] = useState<PurchaseItem[]>([]);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [deletingBill, setDeletingBill] = useState<string | null>(null);
  const [billToDelete, setBillToDelete] = useState<PurchaseBill | null>(null);
  // Cancel bill state
  const [billToCancel, setBillToCancel] = useState<PurchaseBill | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);

  // Selection and pagination states
  const [selectedBills, setSelectedBills] = useState<Set<string>>(new Set());
  const [currentPage, setCurrentPage] = useState(
    () => pickPersistedNumber(savedPurchaseFilters?.currentPage) ?? 1,
  );
  const [itemsPerPage, setItemsPerPage] = useState(
    () => pickPersistedNumber(savedPurchaseFilters?.itemsPerPage) ?? 100,
  );
  const [isDeleting, setIsDeleting] = useState(false);
  const [showBulkDeleteDialog, setShowBulkDeleteDialog] = useState(false);
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">(() => {
    const saved = pickPersistedString(savedPurchaseFilters?.sortOrder);
    return saved === "asc" || saved === "desc" ? saved : "desc";
  });
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<string>(
    () => pickPersistedString(savedPurchaseFilters?.paymentStatusFilter) ?? "all",
  );
  const [dcFilter, setDcFilter] = useState<string>(
    () => pickPersistedString(savedPurchaseFilters?.dcFilter) ?? "all",
  );
  // DC hidden (Settings > Purchase "Hide DC", or Ctrl+Shift+H): list GST bills only.
  const { hideDc, onlyDc } = useDcVisibility();
  // DC User: DC bills only. DC hidden: GST bills only. Either way the Bill Type filter is hidden.
  const effectiveDcFilter = onlyDc ? "dc" : hideDc ? "gst" : dcFilter;
  // Owner of several shops: this shop, all shops, or one other shop (Patel R Choice, Dec 2026).
  const shopScope = useShopScope("purchase-bills");
  const routerNavigate = useNavigate();
  /** A bill of another shop on an "All shops" list: shown, never changed, from here. */
  const isOtherShopBill = useCallback(
    (bill: { organization_id?: string | null }) =>
      shopScope.isCrossShop && !!bill.organization_id && bill.organization_id !== currentOrganization?.id,
    [shopScope.isCrossShop, currentOrganization?.id],
  );
  const openInShop = useCallback(
    (orgId: string | null | undefined) => {
      const slug = shopScope.shops.find((s) => s.id === orgId)?.slug;
      if (slug) routerNavigate(`/${slug}/purchase-bills`);
    },
    [shopScope.shops, routerNavigate],
  );

  const queryDateRange = useMemo(
    () => resolvePurchaseDashboardQueryDates(periodFilter, startDate, endDate),
    [periodFilter, startDate, endDate],
  );

  const purchaseFilterSnapshot = useMemo(
    () => ({
      searchQuery,
      periodFilter,
      startDate: periodFilter === "custom" ? startDate : "",
      endDate: periodFilter === "custom" ? endDate : "",
      sortOrder,
      paymentStatusFilter,
      dcFilter,
      currentPage,
      itemsPerPage,
    }),
    [
      searchQuery,
      periodFilter,
      startDate,
      endDate,
      sortOrder,
      paymentStatusFilter,
      dcFilter,
      currentPage,
      itemsPerPage,
    ],
  );

  const { clearPersistedFilters } = useDashboardFilterPersistence(
    "purchase-bills",
    currentOrganization?.id,
    purchaseFilterSnapshot,
    (saved) => {
      restoreDashboardFilters(saved, {
        strings: [
          ["searchQuery", setSearchQuery],
          ["periodFilter", setPeriodFilter],
          ["startDate", setStartDate],
          ["endDate", setEndDate],
          ["sortOrder", setSortOrder],
          ["paymentStatusFilter", setPaymentStatusFilter],
          ["dcFilter", setDcFilter],
        ],
        numbers: [
          ["currentPage", setCurrentPage],
          ["itemsPerPage", setItemsPerPage],
        ],
      });
    },
  );

  const purchaseFiltersDirty =
    searchQuery !== "" ||
    periodFilter !== "monthly" ||
    startDate !== "" ||
    endDate !== "" ||
    sortOrder !== "desc" ||
    paymentStatusFilter !== "all" ||
    dcFilter !== "all";

  const resetPurchaseFilters = () => {
    setSearchQuery("");
    setPeriodFilter("monthly");
    setStartDate("");
    setEndDate("");
    setSortOrder("desc");
    setPaymentStatusFilter("all");
    setDcFilter("all");
    setCurrentPage(1);
    clearPersistedFilters();
  };

  const purchaseQueriesEnabled = !!currentOrganization?.id;

  // Image upload and lock states
  const [uploadingImageForBill, setUploadingImageForBill] = useState<string | null>(null);
  const [viewImageUrl, setViewImageUrl] = useState<string | null>(null);
  const [showImageViewer, setShowImageViewer] = useState(false);
  const [togglingLock, setTogglingLock] = useState<string | null>(null);
  
  // Payment recording states
  const [showPaymentDialog, setShowPaymentDialog] = useState(false);
  const [selectedBillForPayment, setSelectedBillForPayment] = useState<PurchaseBill | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [isRecordingPayment, setIsRecordingPayment] = useState(false);

  // Supplier history dialog states
  const [showSupplierHistory, setShowSupplierHistory] = useState(false);
  const [selectedSupplierForHistory, setSelectedSupplierForHistory] = useState<{id: string; name: string} | null>(null);
  const [showBillHistory, setShowBillHistory] = useState(false);
  const [selectedBillForHistory, setSelectedBillForHistory] = useState<{ id: string } | null>(null);
  
  // Stock dependency warning states
  const [showDependencyWarning, setShowDependencyWarning] = useState(false);
  const [stockDependencies, setStockDependencies] = useState<StockDependency[]>([]);
  const [isCheckingDependencies, setIsCheckingDependencies] = useState(false);
  
  // Draft save hook
  const { hasDraft, draftData, deleteDraft, lastSaved, checkDraft } = useDraftSave('purchase');
  const [draftBannerDismissed, setDraftBannerDismissed] = useState(false);
  const [browserDraftMeta, setBrowserDraftMeta] = useState<PurchaseEntryDraftMeta | null>(null);

  const refreshBrowserDraftMeta = useCallback(() => {
    if (!currentOrganization?.id || !user?.id) {
      setBrowserDraftMeta(null);
      return;
    }
    const meta = readPurchaseEntryDraftMeta(currentOrganization.id, user.id);
    if (meta) {
      setBrowserDraftMeta(meta);
      return;
    }
    const inline = readPurchaseEntrySnapshot(currentOrganization.id, user.id);
    if (inline?.lineItems?.length && !isPurchaseEditSnapshotUnchanged(inline)) {
      setBrowserDraftMeta({
        lineCount: inline.lineItems.length,
        totalQty: countPurchaseDraftQty(inline.lineItems),
        savedAt: inline.savedAt ?? Date.now(),
        billData: inline.billData,
        softwareBillNo: inline.softwareBillNo,
        billDate: inline.billDate,
        isEditMode: inline.isEditMode,
        editingBillId: inline.editingBillId,
        fullDataInIdb: false,
      });
      return;
    }
    setBrowserDraftMeta(null);
  }, [currentOrganization?.id, user?.id]);

  useEffect(() => {
    refreshBrowserDraftMeta();
  }, [refreshBrowserDraftMeta, hasDraft, draftData, lastSaved]);

  const draftSummary = useMemo(() => {
    const fromDb = draftData ? summarizePurchaseDraft(draftData) : null;
    if (fromDb) return fromDb;
    if (browserDraftMeta) {
      return {
        lineCount: browserDraftMeta.lineCount,
        totalQty: browserDraftMeta.totalQty,
        isEdit: Boolean(browserDraftMeta.isEditMode && browserDraftMeta.editingBillId),
        savedAt: browserDraftMeta.savedAt,
      };
    }
    return null;
  }, [draftData, browserDraftMeta]);

  const showDraftBanner = Boolean(draftSummary) && !draftBannerDismissed;

  useEffect(() => {
    if (draftSummary) setDraftBannerDismissed(false);
  }, [draftSummary?.lineCount, draftSummary?.savedAt]);

  // Virtual scrolling ref
  const tableContainerRef = useRef<HTMLDivElement>(null);

  // Context menu for desktop right-click
  const isDesktop = useIsDesktop();
  const rowContextMenu = useContextMenu<PurchaseBill>();
  const pageContextMenu = useContextMenu<void>();

  // Get context menu items for purchase bill row
  const buildPurchaseBillPaymentLabel = (bill: PurchaseBill) => {
    const displayStatus = derivePurchaseBillDisplayStatus(bill);
    const paid = getEffectivePaidAmountForPurchaseBill(bill);
    const pending = getPurchaseBillPendingAmount(bill);
    const status =
      displayStatus === "paid" ? "PAID" : displayStatus === "partial" ? "PARTIAL" : "UNPAID";
    return `${status} — Paid ₹${paid.toLocaleString("en-IN", { minimumFractionDigits: 2 })} — Balance ₹${pending.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
  };

  const handleOpenPurchaseBillPdf = useCallback(
    async (bill: PurchaseBill, e?: React.MouseEvent) => {
      e?.stopPropagation();
      setPdfBill(bill);
      setPdfItems(billItems[bill.id] || []);
      setPdfLoading(true);
      try {
        let items = billItems[bill.id];
        if (!items?.length) {
          items = (await fetchPurchaseItemsByBillId(
            bill.id,
            "id, product_id, product_name, brand, category, color, style, size, qty, pur_price, sale_price, mrp, gst_per, hsn_code, barcode, line_total",
            { includeDeleted: bill.is_cancelled },
          )) as PurchaseItem[];
        }
        if (!items?.length) {
          toast({
            title: "No items",
            description: "This bill has no line items for PDF.",
            variant: "destructive",
          });
          setPdfBill(null);
          setPdfItems([]);
          return;
        }
        setPdfItems(items);
      } catch {
        toast({
          title: "Error",
          description: "Could not load bill items for PDF.",
          variant: "destructive",
        });
        setPdfBill(null);
        setPdfItems([]);
      } finally {
        setPdfLoading(false);
      }
    },
    [billItems, toast],
  );

  const getBillContextMenuItems = (bill: PurchaseBill): ContextMenuItem[] => {
    return [
      {
        label: "View Details",
        icon: Eye,
        onClick: () => handleToggleExpand(bill.id),
      },
      {
        label: "Purchase details (PDF)",
        icon: FileDown,
        onClick: () => void handleOpenPurchaseBillPdf(bill),
      },
      {
        label: "Bill History",
        icon: Clock,
        onClick: () => {
          setSelectedBillForHistory({ id: bill.id });
          setShowBillHistory(true);
        },
      },
      {
        label: "Edit Bill",
        icon: Edit,
        onClick: () => {
          if (bill.is_cancelled) {
            toast({ title: "Bill Cancelled", description: "Cancelled bills cannot be edited.", variant: "destructive" });
            return;
          }
          const own = canModifyEntry((bill as any).created_by);
          if (!own.allowed) {
            toast({ title: "Not allowed", description: own.reason || "Only the creator or an admin can edit this bill.", variant: "destructive" });
            return;
          }
          navigate("/purchase-entry", { state: { editBillId: bill.id } });
        },
        disabled: bill.is_cancelled || !canModifyEntry((bill as any).created_by).allowed,
      },
      { label: "", separator: true, onClick: () => {} },
      {
        label: "Record Payment",
        icon: CreditCard,
        onClick: () => {
          setSelectedBillForPayment(bill);
          const remainingAmount = getPurchaseBillPendingAmount(bill);
          setPaymentAmount(remainingAmount.toFixed(2));
          setPaymentDate(format(new Date(), "yyyy-MM-dd"));
          setPaymentMethod("cash");
          setPaymentNotes("");
          setShowPaymentDialog(true);
        },
        disabled: bill.payment_status === 'completed' || bill.is_cancelled,
      },
      {
        label: "Print Barcodes",
        icon: Barcode,
        onClick: async () => {
          try {
            // Fetch items fresh from database instead of relying on expand cache
            const { data: items, error } = await supabase
              .from("purchase_items")
              .select("id, sku_id, product_id, product_name, brand, category, color, style, size, sale_price, mrp, pur_price, barcode, qty")
              .eq("bill_id", bill.id);
            if (error) throw error;

            // Fallback: fetch style from products master for items missing style
            const fetchedItems = items || [];
            const missingStyleIds = Array.from(new Set(
              fetchedItems.filter(i => !hasDisplayValue(i.style) && i.product_id).map(i => i.product_id)
            ));
            let styleMap = new Map<string, string>();
            if (missingStyleIds.length > 0) {
              const { data: prods } = await supabase.from("products").select("id, style").in("id", missingStyleIds);
              if (prods) styleMap = new Map(prods.filter(p => hasDisplayValue(p.style)).map(p => [p.id, p.style!.trim()]));
            }

            let supplierCode = "";
            if (bill.supplier_id) {
              const { data: supplierData } = await supabase
                .from("suppliers")
                .select("supplier_code")
                .eq("id", bill.supplier_id)
                .single();
              supplierCode = supplierData?.supplier_code || "";
            }

            const barcodeItems = fetchedItems.map(item => ({
              sku_id: item.sku_id || item.id,
              product_name: item.product_name || "",
              brand: item.brand || "",
              category: item.category || "",
              color: item.color || "",
              style: hasDisplayValue(item.style) ? item.style.trim() : (styleMap.get(item.product_id) || ""),
              size: item.size,
              sale_price: item.sale_price,
              mrp: item.mrp,
              pur_price: item.pur_price,
              barcode: item.barcode,
              qty: item.qty,
              bill_number: bill.software_bill_no || bill.supplier_invoice_no,
              bill_date: normalizePurchaseBillDate(bill.bill_date),
              supplier_code: supplierCode,
            }));
            stashPurchaseBarcodePrintPayload(bill.id, barcodeItems);
            navigate(barcodePrintingPathWithBill(bill.id), { state: { purchaseItems: barcodeItems, billId: bill.id } });
          } catch (err) {
            toast({ title: "Error loading items for barcode print", variant: "destructive" });
          }
        },
      },
      ...(canCancel
        ? [
            { label: "", separator: true, onClick: () => {} },
            {
              label: "Cancel Bill",
              icon: Ban,
              onClick: () => {
                setCancelReason('');
                setBillToCancel(bill);
              },
              disabled: bill.is_cancelled,
              destructive: true,
            },
          ]
        : []),
    ];
  };

  // Get page-level context menu items
  const getPageContextMenuItems = (): ContextMenuItem[] => [
    {
      label: "POS Billing",
      icon: ShoppingCart,
      onClick: () => navigate("/pos-sales"),
    },
    {
      label: "Stock Report",
      icon: Database,
      onClick: () => navigate("/stock-report"),
    },
    {
      label: "Size-wise Stock",
      icon: Wallet,
      onClick: () => navigate("/item-wise-stock-report"),
    },
    { label: "", separator: true, onClick: () => {} },
    {
      label: "New Purchase",
      icon: Plus,
      onClick: () => navigate("/purchase-entry", { state: { newBill: true } }),
    },
    {
      label: "Add Supplier",
      icon: Home,
      onClick: () => navigate("/suppliers"),
    },
    {
      label: "Refresh List",
      icon: RefreshCw,
      onClick: () => fetchBills(),
    },
  ];

  // Handle row right-click
  const handleRowContextMenu = (e: React.MouseEvent, bill: PurchaseBill) => {
    if (!isDesktop) return;
    if (isOtherShopBill(bill)) return;
    rowContextMenu.openMenu(e, bill);
  };

  // Handle page right-click (empty area)
  const handlePageContextMenu = (e: React.MouseEvent) => {
    if (!isDesktop) return;
    const target = e.target as HTMLElement;
    if (target.closest('tr') || target.closest('button') || target.closest('a')) return;
    pageContextMenu.openMenu(e, undefined);
  };

  const { data: purchaseSettings } = useSettings();
  const businessInfo = useBusinessInfo();
  const showMrp = (purchaseSettings?.purchase_settings as any)?.show_mrp || false;

  // Debounced search for server-side filtering
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      if (!isDashboardFilterRestoring()) setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (isDashboardFilterRestoring()) return;
    setCurrentPage(1);
  }, [periodFilter, startDate, endDate, itemsPerPage, paymentStatusFilter, dcFilter]);

  const purchaseBillsQueryKey = [
    "purchase-bills",
    currentOrganization?.id,
    debouncedSearch,
    periodFilter,
    queryDateRange.startDate,
    queryDateRange.endDate,
    sortOrder,
    currentPage,
    itemsPerPage,
    paymentStatusFilter,
    effectiveDcFilter,
    ...(shopScope.scopeKey ? (["shops", shopScope.scopeKey] as const) : []),
  ] as const;

  const patchPurchaseBillsCache = useCallback(
    (patch: (bill: PurchaseBill) => PurchaseBill) => {
      queryClient.setQueryData<{ bills: PurchaseBill[]; totalCount: number } | undefined>(
        purchaseBillsQueryKey,
        (prev) => {
          if (!prev) return prev;
          return { ...prev, bills: prev.bills.map(patch) };
        },
      );
    },
    [queryClient, purchaseBillsQueryKey],
  );

  // Server-side paginated query for purchase bills
  const {
    data: billsQueryData,
    isLoading: billsQueryLoading,
    isFetching: billsQueryFetching,
    isError: billsQueryError,
    error: billsQueryErrorDetail,
    refetch: refetchBills,
  } = useQuery({
    queryKey: purchaseBillsQueryKey,
    queryFn: async ({ signal }) => {
      if (!currentOrganization?.id) {
        return {
          bills: [] as PurchaseBill[],
          totalCount: 0,
          summary: {
            total_count: 0,
            total_amount: 0,
            paid_amount: 0,
            unpaid_amount: 0,
            partial_amount: 0,
          },
        };
      }

      if (shopScope.isCrossShop) {
        // Each shop's first pages, merged by entry time. DC bills follow each shop's own setting.
        const currentId = currentOrganization.id;
        const hideDcByShop = await fetchShopsHideDc((id) => getOrgSettingsRow(queryClient, id), shopScope.shopIds, currentId, hideDc);
        const merged = await fetchMergedShopPage(
          shopScope.shopIds,
          currentPage,
          itemsPerPage,
          async (orgId, limit) => {
            const p = await fetchPurchaseBillsDashboardPage({
              organizationId: orgId,
              startDate: queryDateRange.startDate,
              endDate: queryDateRange.endDate,
              paymentStatusFilter,
              dcFilter: orgId === currentId ? effectiveDcFilter : hideDcByShop.get(orgId) ? "gst" : dcFilter,
              debouncedSearch,
              sortOrder,
              page: 1,
              pageSize: limit,
              signal,
            });
            return { rows: p.bills, totalCount: p.totalCount, summary: p.summary };
          },
          byTimeThenId((b) => getPurchaseBillEntryAt(b as never), sortOrder === "asc"),
        );
        return {
          bills: merged.rows,
          totalCount: merged.totalCount,
          summary: sumShopFigures(merged.summaries) ?? {
            total_count: 0,
            total_amount: 0,
            paid_amount: 0,
            unpaid_amount: 0,
            partial_amount: 0,
          },
        };
      }

      return fetchPurchaseBillsDashboardPage({
        organizationId: currentOrganization.id,
        startDate: queryDateRange.startDate,
        endDate: queryDateRange.endDate,
        paymentStatusFilter,
        dcFilter: effectiveDcFilter,
        debouncedSearch,
        sortOrder,
        page: currentPage,
        pageSize: itemsPerPage,
        signal,
      });
    },
    enabled: purchaseQueriesEnabled,
    // Keep tab-return cache; Entry save already invalidates purchase-bills (stale → refetch).
    // Forcing refetchOnMount:true re-fetched on every visit and starved the UI with Syncing…
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    // …but a payment / save made elsewhere invalidates it: then refetch on open.
    refetchOnMount: refetchOnMountIfInvalidated,
  });

  const bills = billsQueryData?.bills ?? [];

  // KPI summary — separate from list so a client full-scan never blocks the table.
  // When the page RPC returns a real summary, this query is skipped (enabled=false).
  const pageSummary = billsQueryData?.summary ?? null;
  const pageSummaryLooksValid =
    pageSummary != null &&
    (pageSummary.total_count > 0 || (billsQueryData?.totalCount ?? 0) === 0);

  const purchaseSummaryQueryKey = [
    "purchase-bills-summary",
    currentOrganization?.id,
    debouncedSearch,
    periodFilter,
    queryDateRange.startDate,
    queryDateRange.endDate,
    paymentStatusFilter,
    effectiveDcFilter,
    ...(shopScope.scopeKey ? (["shops", shopScope.scopeKey] as const) : []),
  ] as const;

  const {
    data: deferredSummaryData,
    isLoading: deferredSummaryLoading,
    isFetching: deferredSummaryFetching,
  } = useQuery({
    queryKey: purchaseSummaryQueryKey,
    queryFn: async ({ signal }) => {
      if (!currentOrganization?.id) {
        return {
          total_count: 0,
          total_amount: 0,
          paid_amount: 0,
          unpaid_amount: 0,
          partial_amount: 0,
        };
      }
      // Abort if the list query's signal aborted (tab change / remount).
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      if (shopScope.isCrossShop) {
        const currentId = currentOrganization.id;
        const hideDcByShop = await fetchShopsHideDc((id) => getOrgSettingsRow(queryClient, id), shopScope.shopIds, currentId, hideDc);
        const perShop = await Promise.all(
          shopScope.shopIds.map((orgId) =>
            fetchPurchaseDashboardSummary({
              organizationId: orgId,
              startDate: queryDateRange.startDate,
              endDate: queryDateRange.endDate,
              paymentStatusFilter,
              dcFilter: orgId === currentId ? effectiveDcFilter : hideDcByShop.get(orgId) ? "gst" : dcFilter,
              debouncedSearch,
            }),
          ),
        );
        return sumShopFigures(perShop)!;
      }
      return fetchPurchaseDashboardSummary({
        organizationId: currentOrganization.id,
        startDate: queryDateRange.startDate,
        endDate: queryDateRange.endDate,
        paymentStatusFilter,
        dcFilter: effectiveDcFilter,
        debouncedSearch,
      });
    },
    enabled: purchaseQueriesEnabled && !!billsQueryData && !pageSummaryLooksValid,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    refetchOnMount: refetchOnMountIfInvalidated,
  });

  const { data: purchaseReturnAdjustByBill = {} } = useOrgQuery<
    Record<string, { purchase_return_adjust: number; pr_adjust_date: string | null }>
  >({
    queryKey: ["purchase-return-bill-adjusts"],
    queryFn: async (orgId) => {
      // Page by page: with more than 1,000 adjusted returns the bills past that showed the
      // wrong paid / outstanding amount.
      const rows = await fetchAllRows<any>(() =>
        supabase
          .from("purchase_returns" as any)
          .select("id, linked_bill_id, net_amount, credit_available_balance, credit_status, return_date")
          .eq("organization_id", orgId)
          .is("deleted_at", null)
          .not("linked_bill_id", "is", null)
          .in("credit_status", ["adjusted", "partially_adjusted"])
          .order("id") as never,
      );
      return buildPurchaseReturnAdjustByBillId(rows);
    },
    options: { staleTime: 2 * 60 * 1000 },
  });

  // The other shops' adjusted returns on an "All shops" list (a few shops, not a growing list).
  const otherShops = useMemo(
    () => shopScope.shopIds.filter((id) => id !== currentOrganization?.id),
    [shopScope.shopIds, currentOrganization?.id],
  );
  const { data: otherShopsReturnAdjust } = useQuery({
    queryKey: ["purchase-return-bill-adjusts", "shops", otherShops.join(",")],
    enabled: otherShops.length > 0,
    staleTime: 2 * 60 * 1000,
    queryFn: async () => {
      const rows = await fetchAllRows<PurchaseReturnLinkedRow>(() =>
        supabase
          .from("purchase_returns" as never)
          .select("id, linked_bill_id, net_amount, credit_available_balance, credit_status, return_date")
          .in("organization_id", otherShops)
          .is("deleted_at", null)
          .not("linked_bill_id", "is", null)
          .in("credit_status", ["adjusted", "partially_adjusted"])
          .order("id") as never,
      );
      return buildPurchaseReturnAdjustByBillId(rows);
    },
  });
  const returnAdjustByBill = useMemo(
    () =>
      otherShops.length > 0 && otherShopsReturnAdjust
        ? { ...purchaseReturnAdjustByBill, ...otherShopsReturnAdjust }
        : purchaseReturnAdjustByBill,
    [otherShops.length, otherShopsReturnAdjust, purchaseReturnAdjustByBill],
  );

  const fetchBills = () => {
    refetchBills();
    if (currentOrganization?.id) {
      void queryClient.invalidateQueries({
        queryKey: ["purchase-bills-summary", currentOrganization.id],
      });
    }
  };

  const syncAfterPurchaseDraftCommitted = useCallback(() => {
    setBrowserDraftMeta(null);
    refreshBrowserDraftMeta();
    void checkDraft();
    setDraftBannerDismissed(true);
    if (currentOrganization?.id) {
      invalidatePurchaseDashboardQueries(queryClient, currentOrganization.id);
    } else {
      invalidateAndRefetchWithQueryFn(queryClient, ["purchase-bills"]);
    }
    void refetchBills();
  }, [checkDraft, currentOrganization?.id, queryClient, refetchBills, refreshBrowserDraftMeta]);

  // Entry tab save/discards clear sessionStorage — refresh banner + bill list (Windows tab cache).
  useEffect(() => {
    return subscribePurchaseDashboardDraftSync(
      currentOrganization?.id,
      user?.id,
      syncAfterPurchaseDraftCommitted,
    );
  }, [currentOrganization?.id, user?.id, syncAfterPurchaseDraftCommitted]);

  // When user switches to this dashboard tab, re-read browser draft meta only.
  // Do NOT force-refetch the bill list — that kept Syncing… busy across many open tabs.
  // Stale data after Entry save is handled by invalidatePurchaseDashboardQueries.
  useEffect(() => {
    if (!location.pathname.includes("purchase-bill")) return;
    refreshBrowserDraftMeta();
    void checkDraft();
  }, [location.pathname, refreshBrowserDraftMeta, checkDraft]);

  const fetchBillItems = async (billId: string, isCancelled?: boolean): Promise<PurchaseItem[]> => {
    if (billItems[billId]) {
      return billItems[billId]; // Already fetched
    }

    try {
      const fetchedItems = (await fetchPurchaseItemsByBillId(
        billId,
        "id, product_id, product_name, brand, category, color, style, size, qty, pur_price, sale_price, mrp, gst_per, hsn_code, barcode, line_total",
        { includeDeleted: isCancelled },
      )) as PurchaseItem[];
      const missingStyleProductIds = Array.from(
        new Set(
          fetchedItems
            .filter((item) => !hasDisplayValue(item.style) && item.product_id)
            .map((item) => item.product_id)
        )
      );

      let itemsWithStyleFallback = fetchedItems;

      if (missingStyleProductIds.length > 0) {
        const products = await fetchProductsByIds(missingStyleProductIds, "id, style") as Array<{ id: string; style?: string | null }>;
        if (products.length > 0) {
          const styleByProductId = new Map(
            products
              .filter((product) => hasDisplayValue(product.style))
              .map((product) => [product.id, product.style!.trim()] as [string, string])
          );

          itemsWithStyleFallback = fetchedItems.map((item) => {
            if (hasDisplayValue(item.style)) return item;
            const fallbackStyle = styleByProductId.get(item.product_id);
            return fallbackStyle ? { ...item, product_style: fallbackStyle } : item;
          });
        }
      }

      setBillItems((prev) => ({
        ...prev,
        [billId]: itemsWithStyleFallback,
      }));
      return itemsWithStyleFallback;
    } catch (error: any) {
      toast({
        title: "Error",
        description: "Failed to load bill items",
        variant: "destructive",
      });
      return [];
    }
  };

  const handleToggleExpand = useCallback(async (billId: string) => {
    setExpandedRows(prev => {
      const next = new Set(prev);
      if (next.has(billId)) {
        next.delete(billId);
      } else {
        next.add(billId);
        const targetBill = bills.find((bill) => bill.id === billId);
        fetchBillItems(billId, !!targetBill?.is_cancelled);
      }
      return next;
    });
  }, [billItems, bills]);

  const { softDelete, bulkSoftDelete, checkPurchaseStockDependencies } = useSoftDelete();
  const {
    hasSpecialPermission,
    hasMenuAccess,
    permissions,
    loading: permissionsLoading,
  } = useUserPermissions();
  const canDelete = hasSpecialPermission('delete_records');
  // Hidden unless User Rights → Cancel Invoice is on (off by default, owners too; Jan 2027).
  const canCancel = hasSpecialPermission(CANCEL_INVOICE_DASHBOARD_RIGHT);
  const canViewSupplierBalance =
    !permissionsLoading && (permissions === null || hasMenuAccess("supplier_party_balances"));
  const { canModify: canModifyEntry } = useEntryOwnership();

  const handleDeleteClick = async (bill: PurchaseBill, event: React.MouseEvent) => {
    event.stopPropagation();
    if (!canDelete) {
      toast({
        title: "Permission Denied",
        description: "You don't have permission to delete purchase bills. Ask admin to enable 'Delete Records' in User Rights.",
        variant: "destructive",
      });
      return;
    }
    const own = canModifyEntry((bill as any).created_by);
    if (!own.allowed) {
      toast({
        title: "Not allowed",
        description: own.reason || "Only the creator or an admin can delete this bill.",
        variant: "destructive",
      });
      return;
    }
    setBillToDelete(bill);
    
    // Check for stock dependencies
    setIsCheckingDependencies(true);
    const dependencies = await checkPurchaseStockDependencies(bill.id);
    setIsCheckingDependencies(false);
    
    if (dependencies.length > 0) {
      setStockDependencies(dependencies);
      setShowDependencyWarning(true);
    }

    // Large bills (many line items) can exceed the 60-second DB statement
    // timeout during stock reversal. Warn the user up front so a timeout
    // isn't read as "delete not allowed".
    const lineCount = bill.total_items ?? 0;
    if (lineCount > 1500) {
      toast({
        title: "Large bill",
        description: `This bill has ${lineCount.toLocaleString("en-IN")} line items. Deletion may take up to a minute and can occasionally time out — if it fails, please retry or contact support.`,
      });
    }
  };

  const handleDeleteConfirm = async () => {
    if (!billToDelete) return;
    if (!canDelete) return;

    setDeletingBill(billToDelete.id);
    try {
      let zeroStockProductCount = 0;
      let newProductsDeleted = 0;
      const success = await softDelete("purchase_bills", billToDelete.id, {
        onPurchaseBillZeroStock: (count) => {
          zeroStockProductCount = count;
        },
        onPurchaseBillNewProductsDeleted: (count) => {
          newProductsDeleted = count;
        },
      });
      if (!success) throw new Error("Failed to delete purchase bill");

      toast({
        title: "Success",
        description: "Purchase bill moved to recycle bin",
      });

      if (newProductsDeleted > 0) {
        toast({
          title: "New product master removed",
          description: `${newProductsDeleted} product(s) created only on this bill (no other history) were moved to Recycle Bin with the bill.`,
        });
      }

      if (zeroStockProductCount > 0) {
        toast({
          title: "Existing products kept",
          description: `${zeroStockProductCount} existing product(s) from this bill are now at 0 stock. Product master is kept because it has previous history. Review Inventory → Orphaned Products if you still want to clean up.`,
        });
      }

      setBillToDelete(null);
      setShowDependencyWarning(false);
      setStockDependencies([]);
      await fetchBills();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to delete purchase bill",
        variant: "destructive",
      });
    } finally {
      setDeletingBill(null);
    }
  };

  const handleCancelDelete = () => {
    setBillToDelete(null);
    setShowDependencyWarning(false);
    setStockDependencies([]);
  };

  const handleCancelBill = async () => {
    if (!billToCancel) return;
    if (!canCancel) {
      toast({
        title: "Permission Denied",
        description: "You don't have permission to cancel purchase bills. Ask admin to enable 'Cancel Invoice' in User Rights.",
        variant: "destructive",
      });
      return;
    }
    setIsCancelling(true);
    try {
      const { data, error } = await supabase.rpc('cancel_purchase_bill', {
        p_bill_id: billToCancel.id,
        p_reason: cancelReason.trim() || null,
      });
      if (error) throw error;
      const result = data as { success: boolean; error?: string; message?: string; bill_no?: string };
      if (!result?.success) {
        throw new Error(result?.error || 'Failed to cancel purchase bill');
      }
      toast({
        title: "Bill Cancelled",
        description: result.message || `Purchase bill ${billToCancel.software_bill_no || billToCancel.supplier_invoice_no} cancelled. Stock reversed.`,
      });
      setBillToCancel(null);
      setCancelReason('');
      await fetchBills();
    } catch (err: any) {
      toast({
        title: "Error",
        description: err.message || "Failed to cancel purchase bill",
        variant: "destructive",
      });
    } finally {
      setIsCancelling(false);
    }
  };

  const [bulkDependencies, setBulkDependencies] = useState<{billId: string; billNo: string; deps: StockDependency[]}[]>([]);
  const [showBulkDependencyWarning, setShowBulkDependencyWarning] = useState(false);

  // Bulk cancel state
  const [showBulkCancelDialog, setShowBulkCancelDialog] = useState(false);
  const [bulkCancelReason, setBulkCancelReason] = useState('');
  const [isBulkCancelling, setIsBulkCancelling] = useState(false);

  const handleBulkCancel = async () => {
    if (!canCancel) {
      toast({
        title: "Permission Denied",
        description: "You don't have permission to cancel purchase bills. Ask admin to enable 'Cancel Invoice' in User Rights.",
        variant: "destructive",
      });
      return;
    }
    setIsBulkCancelling(true);
    let success = 0;
    let failed = 0;
    const failureReasons: string[] = [];
    try {
      const ids = Array.from(selectedBills);
      for (const id of ids) {
        const bill = bills.find(b => b.id === id);
        if (bill?.is_cancelled) continue;
        const { data, error } = await supabase.rpc('cancel_purchase_bill', {
          p_bill_id: id,
          p_reason: bulkCancelReason.trim() || null,
        });
        const result = data as { success: boolean; error?: string };
        if (error || !result?.success) {
          failed++;
          const billLabel = bill?.software_bill_no || bill?.supplier_invoice_no || id.slice(0, 8);
          const reason = error?.message || result?.error || 'Unknown error';
          failureReasons.push(`${billLabel}: ${reason}`);
        } else {
          success++;
        }
      }
      toast({
        title: "Bulk Cancel Complete",
        description:
          `${success} bill(s) cancelled${failed > 0 ? `, ${failed} failed` : ''}.` +
          (failureReasons.length > 0 ? ` Reason: ${failureReasons.join(' | ')}` : ' Stock reversed.'),
        variant: failed > 0 ? "destructive" : "default",
      });
      setSelectedBills(new Set());
      setShowBulkCancelDialog(false);
      setBulkCancelReason('');
      await fetchBills();
    } catch (err: any) {
      toast({
        title: "Error",
        description: err.message || "Failed to cancel bills",
        variant: "destructive",
      });
    } finally {
      setIsBulkCancelling(false);
    }
  };

  const handleBulkDeleteClick = async () => {
    if (!canDelete) {
      toast({
        title: "Permission Denied",
        description: "You don't have permission to delete purchase bills. Ask admin to enable 'Delete Records' in User Rights.",
        variant: "destructive",
      });
      return;
    }
    const billsToCheck = Array.from(selectedBills);
    setIsDeleting(true);
    
    const allDeps: {billId: string; billNo: string; deps: StockDependency[]}[] = [];
    for (const billId of billsToCheck) {
      const deps = await checkPurchaseStockDependencies(billId);
      if (deps.length > 0) {
        const bill = bills.find(b => b.id === billId);
        allDeps.push({
          billId,
          billNo: bill?.software_bill_no || bill?.supplier_invoice_no || billId,
          deps
        });
      }
    }
    setIsDeleting(false);
    
    if (allDeps.length > 0) {
      setBulkDependencies(allDeps);
      setShowBulkDependencyWarning(true);
    } else {
      setShowBulkDeleteDialog(true);
    }
  };

  const handleBulkDelete = async () => {
    if (!canDelete) return;
    setIsDeleting(true);
    try {
      const billsToDelete = Array.from(selectedBills);
      let zeroStockProductCount = 0;
      let newProductsDeleted = 0;
      const count = await bulkSoftDelete("purchase_bills", billsToDelete, {
        onPurchaseBillZeroStock: (n) => {
          zeroStockProductCount = n;
        },
        onPurchaseBillNewProductsDeleted: (n) => {
          newProductsDeleted = n;
        },
      });

      toast({
        title: "Success",
        description: `${count} purchase bill(s) moved to recycle bin`,
      });

      if (newProductsDeleted > 0) {
        toast({
          title: "New product master removed",
          description: `${newProductsDeleted} product(s) created only on these bills (no other history) were moved to Recycle Bin with the bills.`,
        });
      }

      if (zeroStockProductCount > 0) {
        toast({
          title: "Existing products kept",
          description: `${zeroStockProductCount} existing product(s) across deleted bills are now at 0 stock. Product master is kept because it has previous history.`,
        });
      }

      setSelectedBills(new Set());
      setShowBulkDeleteDialog(false);
      setShowBulkDependencyWarning(false);
      setBulkDependencies([]);
      await fetchBills();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to delete purchase bills",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handlePageSizeChange = useCallback((value: string) => {
    setItemsPerPage(Number(value));
    setCurrentPage(1);
  }, []);

  const handleOpenPaymentDialog = (bill: PurchaseBill, event: React.MouseEvent) => {
    event.stopPropagation();
    setSelectedBillForPayment(bill);
    const remainingAmount = getPurchaseBillPendingAmount(bill);
    setPaymentAmount(remainingAmount.toFixed(2));
    setPaymentDate(format(new Date(), "yyyy-MM-dd"));
    setPaymentMethod("cash");
    setPaymentNotes("");
    setShowPaymentDialog(true);
  };

  const handleUploadBillImage = async (billId: string, file: File) => {
    if (!file) return;
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'];
    if (!validTypes.includes(file.type)) {
      toast({ title: "Invalid file", description: "Please upload JPG, PNG, WEBP, or PDF", variant: "destructive" });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast({ title: "File too large", description: "Maximum file size is 10MB", variant: "destructive" });
      return;
    }
    setUploadingImageForBill(billId);
    try {
      const fileExt = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const filePath = `${currentOrganization?.id}/${billId}-${Date.now()}.${fileExt}`;
      const { error: uploadError } = await supabase.storage
        .from('supplier-bill-images')
        .upload(filePath, file, { contentType: file.type, upsert: true });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from('supplier-bill-images').getPublicUrl(filePath);
      const imageUrl = data.publicUrl;
      const { error: updateError } = await supabase
        .from('purchase_bills')
        .update({ bill_image_url: imageUrl })
        .eq('id', billId);
      if (updateError) throw updateError;
      patchPurchaseBillsCache((b) =>
        b.id === billId ? { ...b, bill_image_url: imageUrl } : b,
      );
      toast({ title: "Invoice image saved", description: "Supplier bill image uploaded successfully" });
    } catch (err: any) {
      toast({ title: "Upload failed", description: err.message, variant: "destructive" });
    } finally {
      setUploadingImageForBill(null);
    }
  };

  const handleToggleLock = async (bill: PurchaseBill, e: React.MouseEvent) => {
    e.stopPropagation();
    setTogglingLock(bill.id);
    try {
      const newLocked = !bill.is_locked;
      const { error } = await supabase
        .from('purchase_bills')
        .update({ is_locked: newLocked })
        .eq('id', bill.id);
      if (error) throw error;
      patchPurchaseBillsCache((b) =>
        b.id === bill.id ? { ...b, is_locked: newLocked } : b,
      );
      toast({
        title: newLocked ? "Bill Locked" : "Bill Unlocked",
        description: newLocked
          ? `${bill.software_bill_no} is now locked. Editing is disabled.`
          : `${bill.software_bill_no} is now unlocked for editing.`,
      });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setTogglingLock(null);
    }
  };

  const handleRecordPayment = async () => {
    if (!selectedBillForPayment || !currentOrganization) return;

    const amount = parseFloat(paymentAmount);
    if (isNaN(amount) || amount <= 0) {
      toast({
        title: "Invalid Amount",
        description: "Please enter a valid payment amount",
        variant: "destructive",
      });
      return;
    }

    setIsRecordingPayment(true);
    // Re-fetch bill from DB to avoid stale state-driven overpayment
    const { data: freshBill, error: freshErr } = await supabase
      .from("purchase_bills")
      .select("id, net_amount, paid_amount, is_cancelled, deleted_at")
      .eq("id", selectedBillForPayment.id)
      .maybeSingle();
    if (freshErr) {
      toast({ title: "Error", description: freshErr.message, variant: "destructive" });
      setIsRecordingPayment(false);
      return;
    }
    if (!freshBill || freshBill.deleted_at) {
      toast({ title: "Bill unavailable", variant: "destructive" });
      setIsRecordingPayment(false);
      return;
    }
    const currentPaid = Number(freshBill.paid_amount) || 0;
    const billNet = Number(freshBill.net_amount) || 0;
    const newTotalPaid = currentPaid + amount;
    if (newTotalPaid > billNet + 1) {
      toast({
        title: "Overpayment Blocked",
        description: `Already paid ₹${currentPaid} of ₹${billNet}. Refresh and retry.`,
        variant: "destructive",
      });
      await fetchBills();
      setIsRecordingPayment(false);
      return;
    }
    try {
      let newStatus = 'unpaid';
      if (Math.abs(newTotalPaid - billNet) < 1) {
        newStatus = 'paid';
      } else if (newTotalPaid > 0) {
        newStatus = 'partial';
      }

      const paymentDescription = `Payment for Bill: ${selectedBillForPayment.software_bill_no || selectedBillForPayment.supplier_invoice_no} | Supplier: ${selectedBillForPayment.supplier_name}${paymentNotes ? ` | ${paymentNotes}` : ''}`;
      
      const { data: voucherRow, error: voucherError } = await insertVoucherRetryingNumber(supabase, {
        type: "payment",
        date: paymentDate,
        // A number another cashier took in the meantime is replaced by a fresh one.
        write: (voucherNumber) => supabase
        .from("voucher_entries")
        .insert({
          organization_id: currentOrganization.id,
          voucher_number: voucherNumber,
          voucher_type: "payment",
          voucher_date: paymentDate,
          reference_type: "supplier",
          reference_id: selectedBillForPayment.id,
          description: paymentDescription,
          total_amount: amount,
          payment_method: paymentMethod,
          created_by: user?.id ?? null,
        })
        .select("id")
        .single(),
      });

      if (voucherError) throw voucherError;

      // Ledger: Dr Creditors, Cr Cash/Bank (same as Accounts > Supplier Payment).
      if (voucherRow?.id && (await isAccountingEngineOnForOrg(currentOrganization.id, supabase))) {
        try {
          await recordSupplierPaymentJournalEntry(
            voucherRow.id,
            currentOrganization.id,
            amount,
            0,
            paymentMethod,
            paymentDate,
            paymentDescription,
            supabase,
          );
        } catch (glErr) {
          await rollbackStep("supplier-payment:delete-journal", () => deleteJournalEntryByReference(currentOrganization.id, "SupplierPayment", voucherRow.id, supabase), {
            organizationId: currentOrganization.id,
            recordId: voucherRow.id,
          });
          await rollbackStep("supplier-payment:delete-voucher", () => supabase.from("voucher_entries").delete().eq("id", voucherRow.id), {
            organizationId: currentOrganization.id,
            recordId: voucherRow.id,
          });
          throw glErr;
        }
      }

      // The bill is marked paid only after the payment voucher exists; if that update
      // fails the voucher is removed so the bill and its payments stay in step.
      const { error: updateError } = await supabase
        .from("purchase_bills")
        .update({
          paid_amount: newTotalPaid,
          payment_status: newStatus,
        })
        .eq("id", selectedBillForPayment.id);

      if (updateError) {
        if (voucherRow?.id) {
          const voucherId = voucherRow.id;
          await rollbackStep("supplier-payment:delete-journal", () => deleteJournalEntryByReference(currentOrganization.id, "SupplierPayment", voucherId, supabase), {
            organizationId: currentOrganization.id,
            recordId: voucherId,
          });
          await rollbackStep("supplier-payment:delete-voucher", () => supabase.from("voucher_entries").delete().eq("id", voucherId), {
            organizationId: currentOrganization.id,
            recordId: voucherId,
          });
        }
        throw updateError;
      }

      toast({
        title: "Payment Recorded",
        description: `₹${amount.toFixed(2)} payment recorded successfully`,
      });

      // Show the new paid amount / status on the row at once; the list and tiles refetch after.
      const paidBillId = selectedBillForPayment.id;
      patchPurchaseBillsCache((b) =>
        b.id === paidBillId ? { ...b, paid_amount: newTotalPaid, payment_status: newStatus } : b,
      );
      setShowPaymentDialog(false);
      setSelectedBillForPayment(null);
      // Supplier Payment tab, Supplier Ledger, dues and summary tiles; pings other tabs.
      invalidateSupplierPaymentViewsAfterMutation(queryClient, currentOrganization.id);
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to record payment",
        variant: "destructive",
      });
    } finally {
      setIsRecordingPayment(false);
    }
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

  const handlePrintBarcodes = async (billId: string, event: React.MouseEvent) => {
    event.stopPropagation();
    setPrintingBill(billId);

    try {
      let billQuery = supabase
        .from("purchase_bills")
        .select("id, software_bill_no, supplier_id, bill_date")
        .eq("id", billId);
      if (currentOrganization?.id) {
        billQuery = billQuery.eq("organization_id", currentOrganization.id);
      }
      const { data: billData, error: billError } = await billQuery.single();

      if (billError) throw billError;

      let supplierCode = "";
      if (billData?.supplier_id) {
        let supplierQuery = supabase
          .from("suppliers")
          .select("supplier_code")
          .eq("id", billData.supplier_id);
        if (currentOrganization?.id) {
          supplierQuery = supplierQuery.eq("organization_id", currentOrganization.id);
        }
        const { data: supplierData } = await supplierQuery.single();
        
        supplierCode = supplierData?.supplier_code || "";
      }

      const items = await fetchPurchaseItemsByBillId(billId);

      if (!items || items.length === 0) {
        toast({
          title: "No Items",
          description: "This bill has no items to print barcodes for",
          variant: "destructive",
        });
        return;
      }

      // Fallback: fetch style from products master for items missing style
      const missingStyleIds = Array.from(new Set(
        items.filter((i: any) => !hasDisplayValue(i.style) && i.product_id).map((i: any) => i.product_id)
      )) as string[];
      let styleMap = new Map<string, string>();
      if (missingStyleIds.length > 0) {
        const { data: prods } = await supabase.from("products").select("id, style").in("id", missingStyleIds);
        if (prods) styleMap = new Map(prods.filter(p => hasDisplayValue(p.style)).map(p => [p.id, p.style!.trim()]));
      }

      const barcodeItems = items.map((item: any) => ({
        sku_id: item.sku_id || item.id,
        product_name: item.product_name || "",
        brand: item.brand || "",
        category: item.category || "",
        color: item.color || "",
        style: hasDisplayValue(item.style) ? item.style.trim() : (styleMap.get(item.product_id) || ""),
        size: item.size,
        sale_price: item.sale_price,
        mrp: item.mrp,
        pur_price: item.pur_price,
        barcode: item.barcode,
        qty: item.qty,
        bill_number: billData?.software_bill_no || item.bill_number || "",
        bill_date: normalizePurchaseBillDate(billData?.bill_date),
        supplier_code: supplierCode,
      }));

      stashPurchaseBarcodePrintPayload(billId, barcodeItems);
      navigate(barcodePrintingPathWithBill(billId), { 
        state: { purchaseItems: barcodeItems, billId: billId } 
      });
      
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to load items",
        variant: "destructive",
      });
    } finally {
      setPrintingBill(null);
    }
  };

  // Bills are already filtered server-side, no client-side filtering needed
  const filteredBills = useMemo(() => {
    return bills
      .map((bill) => {
        const adj = returnAdjustByBill[bill.id];
        if (!adj) return bill;
        return {
          ...bill,
          purchase_return_adjust: adj.purchase_return_adjust,
          pr_adjust_date: adj.pr_adjust_date,
        };
      })
      .sort((a, b) => {
        // Sort by bill entry date & time (when saved in EzzyERP), not supplier bill_date
        const dateA = new Date(getPurchaseBillEntryAt(a) || 0).getTime();
        const dateB = new Date(getPurchaseBillEntryAt(b) || 0).getTime();
        if (dateA !== dateB) {
          return sortOrder === "desc" ? dateB - dateA : dateA - dateB;
        }
        // Stable tie-break
        return String(a.id).localeCompare(String(b.id));
      });
  }, [bills, sortOrder, returnAdjustByBill]);

  // Summary: prefer RPC-bundled page summary; else deferred KPI query (client fallback path).
  const purchaseSummaryData = pageSummaryLooksValid
    ? pageSummary
    : (deferredSummaryData ?? pageSummary);
  const purchaseSummaryLoading =
    billsQueryLoading || (!pageSummaryLooksValid && deferredSummaryLoading);
  const purchaseSummaryFetching =
    billsQueryFetching || (!pageSummaryLooksValid && deferredSummaryFetching);

  // Table skeleton only waits on the LIST — never on KPI summary (Chirag hang fix).
  const isDashboardInitialLoad =
    purchaseQueriesEnabled && billsQueryLoading && bills.length === 0;
  // useIsFetching-based — app notifyOnChangeProps silences useQuery isFetching flips
  const isDashboardBackgroundRefresh = useQuietRefreshActiveKeys(
    [purchaseBillsQueryKey, purchaseSummaryQueryKey],
    purchaseQueriesEnabled,
  );
  const loading = isDashboardInitialLoad && !billsQueryError;

  useNavPerfQueryWatch("purchase-bills-list", PERF_PATH, {
    isLoading: billsQueryLoading,
    isFetching: billsQueryFetching,
    rowCount: bills.length,
    blockedUi: loading,
  });
  useNavPerfQueryWatch("purchase-summary", PERF_PATH, {
    isLoading: purchaseSummaryLoading,
    isFetching: purchaseSummaryFetching,
  });

  const billTotalCount = billsQueryData?.totalCount ?? 0;
  const summaryLooksValid =
    purchaseSummaryData != null &&
    (purchaseSummaryData.total_count > 0 || billTotalCount === 0);

  const summaryStats = useMemo(() => {
    const base = summaryLooksValid
      ? purchaseSummaryData!
      : {
          total_count: billTotalCount,
          total_amount: 0,
          paid_amount: 0,
          unpaid_amount: 0,
          partial_amount: 0,
        };
    return {
      totalBills: base.total_count,
      totalAmount: base.total_amount,
      totalQty: summaryLooksValid
        ? filteredBills.reduce((sum, bill) => sum + (bill.total_qty || 0), 0)
        : 0,
      paidAmount: base.paid_amount,
      unpaidAmount: base.unpaid_amount,
      partialAmount: base.partial_amount,
    };
  }, [summaryLooksValid, purchaseSummaryData, billTotalCount, filteredBills]);

  // Server-side pagination — bills already represent current page
  const totalPages = useMemo(() => Math.ceil((billsQueryData?.totalCount || filteredBills.length) / itemsPerPage), [billsQueryData, filteredBills.length, itemsPerPage]);
  const paginatedBills = filteredBills;

  /** Suppliers on this page with a pending bill: their unadjusted advance, for the Balance chip. */
  const pendingSupplierIdsOnPage = useMemo(() => {
    const ids = new Set<string>();
    for (const b of paginatedBills) {
      if (!b.supplier_id || b.is_cancelled) continue;
      if (getPurchaseBillPendingAmount(b) > 0.01) ids.add(b.supplier_id);
    }
    return [...ids].sort();
  }, [paginatedBills]);
  const { data: advanceBySupplier } = useQuery({
    queryKey: ["supplier-advances", currentOrganization?.id, "page", pendingSupplierIdsOnPage],
    queryFn: async () => {
      const m = await fetchSupplierAdvanceTotals(supabase, currentOrganization!.id, pendingSupplierIdsOnPage);
      const out: Record<string, number> = {};
      m.forEach((v, k) => {
        if (v.totalAvailable > 0.009) out[k] = v.totalAvailable;
      });
      return out;
    },
    enabled: !!currentOrganization?.id && pendingSupplierIdsOnPage.length > 0,
    staleTime: 60 * 1000,
  });

  // Memoized event handlers (defined after filteredBills/paginatedBills)
  // Bills of other shops ("All shops") are never selected: bulk actions change this shop only.
  const selectableBills = useMemo(
    () => paginatedBills.filter((b) => !isOtherShopBill(b)),
    [paginatedBills, isOtherShopBill],
  );
  const toggleSelectAll = useCallback(() => {
    if (selectedBills.size === selectableBills.length) {
      setSelectedBills(new Set());
    } else {
      setSelectedBills(new Set(selectableBills.map(b => b.id)));
    }
  }, [selectedBills.size, selectableBills]);

  const toggleSelectBill = useCallback((billId: string) => {
    setSelectedBills(prev => {
      const newSelected = new Set(prev);
      if (newSelected.has(billId)) {
        newSelected.delete(billId);
      } else {
        newSelected.add(billId);
      }
      return newSelected;
    });
  }, []);

  const getPaymentStatusBadge = (bill: PurchaseBill) => {
    if (bill.is_cancelled) {
      return (
        <Badge
          className="min-w-[76px] justify-center rounded-md border px-2 py-0.5 text-[13px] font-semibold border-slate-300 bg-slate-200 text-slate-700 hover:bg-slate-200"
          title={bill.cancelled_reason ? `Cancelled: ${bill.cancelled_reason}` : 'Cancelled'}
        >
          Cancelled
        </Badge>
      );
    }
    const displayStatus = derivePurchaseBillDisplayStatus(bill);
    const paidAmount = getEffectivePaidAmountForPurchaseBill(bill);
    const pending = getPurchaseBillPendingAmount(bill);
    const prAdjust = Number(bill.purchase_return_adjust || 0);
    const prNote =
      prAdjust > 0
        ? ` (incl. P/R adj. ₹${prAdjust.toLocaleString("en-IN")}${bill.pr_adjust_date ? ` on ${bill.pr_adjust_date}` : ""})`
        : "";
    const title =
      displayStatus === "paid"
        ? `Paid ₹${paidAmount.toLocaleString("en-IN")} of ₹${(bill.net_amount || 0).toLocaleString("en-IN")}${prNote}`
        : displayStatus === "partial"
          ? `Paid ₹${paidAmount.toLocaleString("en-IN")}, pending ₹${pending.toLocaleString("en-IN")}${prNote || " (incl. CN on bill)"}`
          : `Pending ₹${pending.toLocaleString("en-IN")}${prNote}`;

    if (displayStatus === "paid") {
      return (
        <Badge className="min-w-[76px] justify-center rounded-md border px-2 py-0.5 text-[13px] font-semibold border-emerald-300 bg-emerald-100 text-emerald-800 hover:bg-emerald-100" title={title}>
          Paid
        </Badge>
      );
    }
    if (displayStatus === "partial") {
      return (
        <Badge className="min-w-[76px] justify-center rounded-md border px-2 py-0.5 text-[13px] font-semibold border-orange-300 bg-orange-100 text-orange-800 hover:bg-orange-100" title={title}>
          Partial
        </Badge>
      );
    }
    return (
      <Badge className="min-w-[76px] justify-center rounded-md border px-2 py-0.5 text-[13px] font-semibold border-red-300 bg-red-100 text-red-700 hover:bg-red-100" title={title}>
        Not Paid
      </Badge>
    );
  };

  // ERPTable column definitions
  const columns = useMemo<ColumnDef<PurchaseBill, any>[]>(() => [
    {
      id: "select",
      header: () => (
        <Checkbox
          checked={selectedBills.size === selectableBills.length && selectableBills.length > 0}
          onCheckedChange={toggleSelectAll}
        />
      ),
      cell: ({ row }) =>
        isOtherShopBill(row.original) ? null : (
          <div onClick={(e) => e.stopPropagation()}>
            <Checkbox
              checked={selectedBills.has(row.original.id)}
              onCheckedChange={() => toggleSelectBill(row.original.id)}
            />
          </div>
        ),
      size: 44,
      minSize: 40,
    },
    {
      id: "srNo",
      header: "Sr.",
      cell: ({ row }) => {
        const globalIndex = paginatedBills.indexOf(row.original);
        return <span className="block text-center text-[15px] font-medium tabular-nums text-slate-500">{(currentPage - 1) * itemsPerPage + globalIndex + 1}</span>;
      },
      size: 46,
      minSize: 44,
    },
    ...(shopScope.isCrossShop
      ? [
          {
            id: "shop",
            header: "Shop",
            cell: ({ row }: { row: { original: PurchaseBill } }) => (
              <span className="text-sm font-semibold text-violet-700" data-testid="purchase-bill-shop">
                {shopScope.shopName(row.original.organization_id)}
              </span>
            ),
            size: 120,
            minSize: 80,
          } as ColumnDef<PurchaseBill>,
        ]
      : []),
    {
      accessorKey: "software_bill_no",
      header: "Bill No.",
      cell: ({ row }) => {
        const bill = row.original;
        return (
          <div className={cn("flex items-center gap-1.5 whitespace-nowrap", bill.is_cancelled && "opacity-60")}>
            <span
              className={cn(
                "whitespace-nowrap text-[15px] font-semibold tabular-nums text-blue-700 hover:text-blue-900 leading-tight cursor-pointer hover:underline",
                bill.is_cancelled && "line-through",
              )}
              title={isOtherShopBill(bill) ? undefined : "View bill history"}
              onClick={(e) => {
                e.stopPropagation();
                if (isOtherShopBill(bill)) return;
                setSelectedBillForHistory({ id: bill.id });
                setShowBillHistory(true);
              }}
            >
              {bill.software_bill_no || "N/A"}
            </span>
            {bill.is_dc_purchase && (
              <span className="text-xs font-bold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-400 border border-orange-300 dark:border-orange-700">DC</span>
            )}
            {bill.is_cancelled && (
              <span
                title={bill.cancelled_reason || 'Cancelled — stock reversed'}
                className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-destructive/15 text-destructive border border-destructive/30 uppercase tracking-wide"
              >
                Cancelled
              </span>
            )}
            <button
              onClick={(e) => handleToggleLock(bill, e)}
              disabled={togglingLock === bill.id}
              title={bill.is_locked ? "Click to unlock" : "Click to lock"}
              className="shrink-0"
            >
              {togglingLock === bill.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
              ) : bill.is_locked ? (
                <Lock className="h-3.5 w-3.5 text-amber-500" />
              ) : (
                <LockOpen className="h-3.5 w-3.5 text-muted-foreground/40 hover:text-muted-foreground transition-colors" />
              )}
            </button>
          </div>
        );
      },
      size: 170,
      minSize: 120,
    },
    {
      accessorKey: "bill_date",
      header: "Date",
      cell: ({ row }) => (
        <span
          className="block whitespace-nowrap text-[15px] tabular-nums text-slate-800"
          title={`Saved in EzzyERP: ${formatPurchaseBillEntryAt(row.original, "dd MMM yyyy, hh:mm a")}`}
        >
          {format(new Date(row.original.bill_date), "dd MMM yy")}
        </span>
      ),
      size: 100,
      minSize: 90,
    },
    {
      accessorKey: "supplier_invoice_no",
      header: "Inv. No.",
      cell: ({ row }) => (
        <span className="block truncate whitespace-nowrap text-[15px] tabular-nums text-slate-800">{row.original.supplier_invoice_no}</span>
      ),
      size: 96,
      minSize: 72,
    },
    {
      accessorKey: "supplier_name",
      header: "Supplier",
      cell: ({ row }) => {
        const bill = row.original;
        return (
          // w-0 min-w-full: a long name wraps to two lines and never pushes Items under Actions.
          <div className="flex w-0 min-w-full items-center gap-2" title={bill.supplier_name}>
            <span 
              className={cn("line-clamp-2 text-[15px] leading-tight", bill.supplier_id ? "cursor-pointer text-slate-900 hover:text-blue-700 hover:underline font-semibold" : "font-semibold text-slate-900")}
              onClick={(e) => {
                if (bill.supplier_id) {
                  e.stopPropagation();
                  setSelectedSupplierForHistory({ id: bill.supplier_id, name: bill.supplier_name });
                  setShowSupplierHistory(true);
                }
              }}
            >
              {bill.supplier_name}
            </span>
            <Badge className="ml-auto text-[12px] px-1.5 py-0 shrink-0 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-0 font-semibold tabular-nums" title="Total qty">
              {bill.total_qty || 0}
            </Badge>
          </div>
        );
      },
      size: 210,
      minSize: 140,
    },
    {
      accessorKey: "gross_amount",
      header: "Gross",
      cell: ({ row }) => (
        <span className="text-right block whitespace-nowrap tabular-nums text-[15px] text-slate-600 dark:text-slate-400">₹{row.original.gross_amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
      ),
      size: 112,
      minSize: 85,
    },
    {
      accessorKey: "discount_amount",
      header: "Discount",
      cell: ({ row }) => {
        const disc = row.original.discount_amount || 0;
        return disc > 0 ? (
          <span className="text-right block tabular-nums text-[15px] text-destructive">-₹{disc.toFixed(2)}</span>
        ) : (
          <span className="text-right block tabular-nums text-[15px] text-muted-foreground/50">₹0.00</span>
        );
      },
      size: 90,
      minSize: 70,
    },
    {
      accessorKey: "gst_amount",
      header: "GST",
      cell: ({ row }) => (
        <span className="text-right block tabular-nums text-[15px] text-blue-600 dark:text-blue-400">₹{row.original.gst_amount.toFixed(2)}</span>
      ),
      size: 85,
      minSize: 70,
    },
    {
      accessorKey: "net_amount",
      header: "Net",
      cell: ({ row }) => {
        const bill = row.original;
        const prAdjust = Number(bill.purchase_return_adjust || 0);
        return (
          <div className="flex flex-col items-end gap-0.5">
            <span className="text-right whitespace-nowrap text-[15px] font-bold text-slate-900 tabular-nums">
              ₹{bill.net_amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            {prAdjust > 0 && (
              <span className="text-xs text-amber-600 whitespace-nowrap tabular-nums leading-none">
                +P/R: ₹{Math.round(prAdjust).toLocaleString("en-IN")}
                {bill.pr_adjust_date
                  ? ` · adj. ${format(new Date(bill.pr_adjust_date + "T12:00:00"), "dd/MM/yyyy")}`
                  : ""}
              </span>
            )}
          </div>
        );
      },
      size: 112,
      minSize: 85,
    },
    {
      id: "paid_amount_display",
      header: "Paid",
      cell: ({ row }) => {
        const bill = row.original;
        if (bill.is_cancelled) {
          return <span className="text-right block text-[15px] text-muted-foreground">—</span>;
        }
        const paid = getEffectivePaidAmountForPurchaseBill(bill);
        const prAdjust = Number(bill.purchase_return_adjust || 0);
        return (
          <div className="flex flex-col items-end gap-0.5">
            <span className="text-right block whitespace-nowrap text-[15px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              ₹{paid.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            {prAdjust > 0 && (
              <span className="text-[10px] text-amber-600 whitespace-nowrap tabular-nums leading-none">
                incl. P/R ₹{Math.round(prAdjust).toLocaleString("en-IN")}
              </span>
            )}
          </div>
        );
      },
      size: 112,
      minSize: 85,
    },
    {
      id: "balance_due",
      header: "Balance",
      cell: ({ row }) => {
        const bill = row.original;
        if (bill.is_cancelled) {
          return <span className="text-right block text-[15px] text-muted-foreground">—</span>;
        }
        const pending = getPurchaseBillPendingAmount(bill);
        const settled = pending <= 0.01;
        const supplierAdvance =
          !settled && bill.supplier_id && !isOtherShopBill(bill) ? advanceBySupplier?.[bill.supplier_id] ?? 0 : 0;
        return (
          <span className="block text-right">
            <span
              className={cn(
                "block whitespace-nowrap text-[15px] font-bold tabular-nums",
                settled ? "text-slate-400" : "text-red-600 dark:text-red-400",
              )}
              title={settled ? "Fully paid" : `Pending ₹${pending.toLocaleString("en-IN")}`}
            >
              ₹{pending.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            {supplierAdvance > 0 && (
              <button
                type="button"
                className="mt-0.5 inline-block whitespace-nowrap rounded border border-emerald-300 bg-emerald-50 px-1.5 text-[11px] font-semibold tabular-nums text-emerald-700 hover:bg-emerald-100"
                title="Supplier has advance paid that is not adjusted to any bill. Click to adjust."
                onClick={(e) => handleOpenPaymentDialog(bill, e)}
              >
                Adv ₹{supplierAdvance.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
              </button>
            )}
          </span>
        );
      },
      size: 112,
      minSize: 85,
    },
    {
      id: "payment_status",
      header: "Status",
      cell: ({ row }) => getPaymentStatusBadge(row.original),
      size: 100,
      minSize: 88,
    },
    {
      id: "items_count",
      header: "Items",
      cell: ({ row }) => {
        const bill = row.original;
        const countFromExpand = billItems[bill.id]?.length;
        const displayCount = countFromExpand ?? bill.total_items ?? 0;
        return <span className="text-center block text-[15px] font-medium tabular-nums">{displayCount}</span>;
      },
      size: 62,
      minSize: 48,
    },
    {
      id: "bill_image",
      header: "Invoice",
      cell: ({ row }) => {
        const bill = row.original;
        return (
          <div className="flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
            {bill.bill_image_url ? (
              <button
                type="button"
                onClick={() => { setViewImageUrl(bill.bill_image_url!); setShowImageViewer(true); }}
                className="relative group"
                title="View invoice image"
              >
                {bill.bill_image_url.endsWith('.pdf') ? (
                  <div className="w-10 h-10 rounded border border-border bg-red-50 flex items-center justify-center hover:bg-red-100 transition-colors">
                    <FileText className="h-5 w-5 text-red-500" />
                  </div>
                ) : (
                  <div className="relative w-10 h-10 rounded border border-border overflow-hidden hover:border-primary transition-colors">
                    <img
                      src={bill.bill_image_url}
                      alt="Bill"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                      <ZoomIn className="h-4 w-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                  </div>
                )}
              </button>
            ) : (
              <label
                className="w-10 h-10 rounded border-2 border-dashed border-muted-foreground/30 flex items-center justify-center cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors"
                title="Upload supplier invoice image"
              >
                {uploadingImageForBill === bill.id ? (
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                ) : (
                  <Camera className="h-4 w-4 text-muted-foreground/50" />
                )}
                <input
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleUploadBillImage(bill.id, file);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
        );
      },
      size: 60,
      minSize: 55,
    },
    {
      id: "actions",
      header: "Actions",
      meta: { stickyRight: true },
      cell: ({ row }) => {
        const bill = row.original;
        if (isOtherShopBill(bill)) {
          return (
            <div className="flex items-center" onClick={(e) => e.stopPropagation()}>
              <Button
                size="sm"
                variant="outline"
                className="h-8 border-violet-200 px-2 text-xs text-violet-700 hover:bg-violet-50"
                onClick={() => openInShop(bill.organization_id)}
                title="This bill belongs to another shop: open that shop to change, pay or print it"
                data-testid="purchase-bill-open-in-shop"
              >
                Open in shop
              </Button>
            </div>
          );
        }
        const ownership = canModifyEntry((bill as any).created_by);
        return (
          <div className="flex items-center gap-0" onClick={(e) => e.stopPropagation()}>
            <Button size="icon" variant="ghost" className="h-8 w-8 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-950" onClick={(e) => handleOpenPaymentDialog(bill, e)} title="Record Payment">
              <Wallet className="h-4 w-4" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className={`h-8 w-8 ${(bill.is_cancelled || bill.is_locked || !ownership.allowed) ? 'opacity-40 cursor-not-allowed' : 'hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950'}`}
              onClick={(e) => {
                e.stopPropagation();
                if (bill.is_cancelled) {
                  toast({
                    title: "Bill Cancelled",
                    description: "Cancelled bills cannot be edited. Create a new bill.",
                    variant: "destructive",
                  });
                  return;
                }
                if (bill.is_locked) {
                  toast({ title: "Bill is locked", description: "Unlock the bill first to edit it.", variant: "destructive" });
                  return;
                }
                if (!ownership.allowed) {
                  toast({ title: "Not allowed", description: ownership.reason || "Only the creator or an admin can edit this bill.", variant: "destructive" });
                  return;
                }
                navigate("/purchase-entry", { state: { editBillId: bill.id } });
              }}
              title={bill.is_cancelled ? "Bill is cancelled" : bill.is_locked ? "Unlock bill to edit" : !ownership.allowed ? (ownership.reason || "Other user's bill") : "Edit bill"}
            >
              <Edit className="h-4 w-4" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 hover:bg-teal-50 hover:text-teal-700 dark:hover:bg-teal-950"
              onClick={(e) => void handleOpenPurchaseBillPdf(bill, e)}
              disabled={pdfLoading && pdfBill?.id === bill.id}
              title="Bill PDF (print / download)"
            >
              {pdfLoading && pdfBill?.id === bill.id ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileDown className="h-4 w-4" />
              )}
            </Button>
            <Button size="icon" variant="ghost" className="h-8 w-8 hover:bg-violet-50 hover:text-violet-600 dark:hover:bg-violet-950" onClick={(e) => handlePrintBarcodes(bill.id, e)} disabled={printingBill === bill.id} title="Print Barcodes">
              {printingBill === bill.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
            </Button>
          </div>
        );
      },
      size: 172,
      minSize: 112,
    },
  ], [selectedBills, paginatedBills, selectableBills, toggleSelectAll, toggleSelectBill, billItems, currentPage, itemsPerPage, printingBill, pdfLoading, pdfBill, handleOpenPurchaseBillPdf, deletingBill, uploadingImageForBill, togglingLock, shopScope.isCrossShop, shopScope.shopName, isOtherShopBill, openInShop, advanceBySupplier]);

  // Render sub-row content for expanded bills
  const renderSubRow = useCallback((bill: PurchaseBill) => {
    const items = billItems[bill.id];
    if (!items || items.length === 0) return null;
    
    return (
      <div className="p-4">
        <div className="flex items-center justify-between mb-3">
          <h4 className="font-semibold text-sm text-primary flex items-center gap-1.5">
            <ShoppingCart className="h-3.5 w-3.5" />
            Purchase Items
          </h4>
          {bill.notes && (
            <p className="text-sm text-muted-foreground">
              <span className="font-medium">Notes:</span> {bill.notes}
            </p>
          )}
        </div>
        <div className="border rounded-lg overflow-hidden">
          <Table>
            <TableHeader className="bg-slate-800 text-white [&_tr]:border-slate-700">
              <TableRow className="bg-slate-800 hover:bg-slate-800 border-none">
                <TableHead className="text-xs font-bold uppercase tracking-wide text-white">
                  Product
                </TableHead>
                <TableHead className="text-xs font-bold uppercase tracking-wide text-white">
                  SKU / Barcode
                </TableHead>
                <TableHead className="text-xs font-bold uppercase tracking-wide text-white">
                  Size / Color
                </TableHead>
                <TableHead className="text-right text-xs font-bold uppercase tracking-wide text-white">
                  Qty
                </TableHead>
                <TableHead className="text-right text-xs font-bold uppercase tracking-wide text-white">
                  Rate
                </TableHead>
                <TableHead className="text-right text-xs font-bold uppercase tracking-wide text-white">
                  GST %
                </TableHead>
                <TableHead className="text-right text-xs font-bold uppercase tracking-wide text-white">
                  Amount
                </TableHead>
                <TableHead className="text-xs font-bold uppercase tracking-wide text-white">
                  Status
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id} className={item.deleted_at ? "bg-red-50/60 dark:bg-red-950/20" : ""}>
                  <TableCell className="font-medium whitespace-nowrap">
                    {item.product_name || "Unknown"}
                  </TableCell>
                  <TableCell>
                    {item.barcode ? (
                      <Badge variant="outline" className="font-mono text-xs">
                        {item.barcode}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>{`${item.size || "—"} / ${item.color || "—"}`}</TableCell>
                  <TableCell className="text-right">{item.qty}</TableCell>
                  <TableCell className="text-right">₹{item.pur_price.toFixed(2)}</TableCell>
                  <TableCell className="text-right">{item.gst_per}%</TableCell>
                  <TableCell className="text-right font-bold text-primary tabular-nums">
                    ₹{item.line_total.toFixed(2)}
                  </TableCell>
                  <TableCell>
                    {item.deleted_at ? (
                      <Badge className="bg-red-100 text-red-700 border-red-200 dark:bg-red-900 dark:text-red-300 text-xs">
                        Cancelled
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-xs">Active</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    );
  }, [billItems, showMrp]);

  // Excel export handler
  const handleExportExcel = useCallback(async () => {
    if (!currentOrganization?.id) return;
    try {
      // Fetch ALL filtered bills (no pagination) for export. "All shops": every shop in the
      // picker (DC bills follow each shop's own setting), with a Shop column.
      const currentId = currentOrganization.id;
      const exportShopIds = shopScope.isCrossShop ? shopScope.shopIds : [currentId];
      const hideDcByShop = shopScope.isCrossShop
        ? await fetchShopsHideDc((id) => getOrgSettingsRow(queryClient, id), exportShopIds, currentId, hideDc)
        : new Map<string, boolean>();
      const fetchShopBills = async (orgId: string) => {
        const shopDcFilter = orgId === currentId ? effectiveDcFilter : hideDcByShop.get(orgId) ? "gst" : dcFilter;
        let query = supabase
          .from("purchase_bills")
          .select("organization_id, supplier_name, supplier_invoice_no, software_bill_no, bill_date, bill_entry_at, created_at, gross_amount, discount_amount, gst_amount, net_amount, payment_status, paid_amount, total_qty, is_dc_purchase, suppliers(supplier_name)")
          .eq("organization_id", orgId)
          .is("deleted_at", null);

        if (queryDateRange.startDate) query = query.gte("bill_date", queryDateRange.startDate);
        if (queryDateRange.endDate) query = query.lte("bill_date", queryDateRange.endDate);
        if (paymentStatusFilter && paymentStatusFilter !== "all") {
          if (paymentStatusFilter === "not_paid") {
            query = query.or("payment_status.is.null,payment_status.eq.unpaid,payment_status.eq.pending");
          } else {
            query = query.eq("payment_status", paymentStatusFilter);
          }
        }
        if (shopDcFilter === "dc") query = query.eq("is_dc_purchase", true);
        else if (shopDcFilter === "gst") query = query.or("is_dc_purchase.is.null,is_dc_purchase.eq.false");

        query = query
          .order("bill_entry_at", { ascending: false, nullsFirst: false })
          .order("created_at", { ascending: false, nullsFirst: false });

        const shopBills: Array<Record<string, unknown>> = [];
        let from = 0;
        let hasMore = true;
        while (hasMore) {
          const { data } = await query.range(from, from + 999);
          if (data && data.length > 0) { shopBills.push(...(data as Array<Record<string, unknown>>)); from += 1000; hasMore = data.length === 1000; }
          else hasMore = false;
        }
        return shopBills;
      };
      const allBills: any[] = (await Promise.all(exportShopIds.map(fetchShopBills))).flat();

      allBills.sort((a, b) => {
        const dateA = new Date(getPurchaseBillEntryAt(a) || 0).getTime();
        const dateB = new Date(getPurchaseBillEntryAt(b) || 0).getTime();
        return dateB - dateA;
      });

      const rows = allBills.map((b, i) => ({
        "Sr No": i + 1,
        ...(shopScope.isCrossShop ? { Shop: shopScope.shopName(b.organization_id) } : {}),
        "Bill No": b.software_bill_no || "",
        "Supplier Bill Date": b.bill_date ? format(new Date(b.bill_date), "dd-MM-yyyy") : "",
        "Entry Date & Time": formatPurchaseBillEntryAt(b, "dd-MM-yyyy HH:mm"),
        "Supplier Inv No": b.supplier_invoice_no || "",
        "Supplier": purchaseBillDisplaySupplierName(b) || "",
        "Gross Amount": Math.round(b.gross_amount || 0),
        "Discount": Math.round(b.discount_amount || 0),
        "GST": Math.round(b.gst_amount || 0),
        "Net Amount": Math.round(b.net_amount || 0),
        "Paid": Math.round(b.paid_amount || 0),
        "Status": b.payment_status || "pending",
        "Items": b.total_qty || 0,
        "Type": b.is_dc_purchase ? "DC" : "GST",
      }));

      // Lazy-load sheetjs so a missing/stale xlsx-vendor chunk cannot blank the dashboard.
      const XLSX = await import("xlsx");
      const ws = XLSX.utils.json_to_sheet(rows);
      ws["!cols"] = [
        { wch: 6 }, ...(shopScope.isCrossShop ? [{ wch: 18 }] : []), { wch: 14 }, { wch: 12 }, { wch: 16 }, { wch: 24 },
        { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 12 },
        { wch: 10 }, { wch: 8 }, { wch: 6 },
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Purchase Bills");
      const dateStr = format(new Date(), "yyyy-MM-dd");
      XLSX.writeFile(wb, `Purchase_Bills_${dateStr}.xlsx`);

      toast({ title: "Exported", description: `${rows.length} bills exported to Excel` });
    } catch (err: any) {
      toast({ title: "Export failed", description: err.message, variant: "destructive" });
    }
  }, [currentOrganization?.id, periodFilter, queryDateRange.startDate, queryDateRange.endDate, paymentStatusFilter, effectiveDcFilter, toast, shopScope, hideDc, dcFilter, queryClient]);

  // No full-page blocker — layout renders immediately, ERPTable shows skeletons via isLoading
  const isMobile = useIsMobile();

  if (isMobile) {
    const fmt = (n: number) => n >= 100000 ? `₹${(n/100000).toFixed(1)}L` : `₹${Math.round(n).toLocaleString("en-IN")}`;
    return (
      <div
        className={cn(
          "flex flex-col bg-slate-50 pb-24",
          inTabCache ? "h-full min-h-0 w-full overflow-hidden" : "min-h-screen",
        )}
      >
        <MobilePageHeader
          title="Purchase Bills"
          subtitle={`${summaryStats.totalBills} bills`}
          rightContent={
            <button onClick={() => navigate("/purchase-entry", { state: { newBill: true } })}
              className="w-9 h-9 bg-primary rounded-xl flex items-center justify-center shadow-sm active:scale-90 touch-manipulation">
              <Plus className="h-5 w-5 text-primary-foreground" />
            </button>
          }
        />

        <div className="px-4 pt-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search by supplier, bill no, barcode, product, brand..." value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-10 bg-card border-border/60 rounded-xl text-sm" />
          </div>
        </div>

        <MobileStatStrip stats={[
          { label: "Total", value: fmt(summaryStats.totalAmount), color: "text-blue-600", bg: "bg-blue-50" },
          { label: "Paid", value: fmt(summaryStats.paidAmount), color: "text-emerald-600", bg: "bg-emerald-50" },
          { label: "Unpaid", value: fmt(summaryStats.unpaidAmount), color: "text-rose-600", bg: "bg-rose-50" },
          { label: "Bills", value: String(summaryStats.totalBills), color: "text-purple-600", bg: "bg-purple-50" },
        ]} />

        <div className="flex-1 min-h-0 overflow-auto px-4 space-y-2.5 pb-4">
          {isDashboardInitialLoad ? (
            <SkeletonMobileListRows count={6} />
          ) : paginatedBills.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <Receipt className="h-12 w-12 mb-3 opacity-30" />
              <p className="text-sm font-medium">No bills found</p>
            </div>
          ) : paginatedBills.map((bill) => {
            const displayStatus = derivePurchaseBillDisplayStatus(bill);
            const isPaid = displayStatus === "paid";
            const isPartial = displayStatus === "partial";
            const pending = getPurchaseBillPendingAmount(bill);
            const statusCls = isPaid ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : isPartial ? "bg-amber-50 text-amber-700 border-amber-200"
              : "bg-rose-50 text-rose-700 border-rose-200";
            const statusLabel = isPaid ? "Paid" : isPartial ? "Partial" : "Unpaid";
            return (
              <div key={bill.id} onClick={() => !bill.is_cancelled && !isOtherShopBill(bill) && navigate("/purchase-entry", { state: { editBillId: bill.id } })}
                className={cn("bg-card rounded-2xl p-3.5 border border-border/40 shadow-sm active:scale-[0.99] transition-all touch-manipulation", bill.is_cancelled && "opacity-60")}>
                <div className="flex items-start justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={cn(
                          "font-mono text-xs font-bold text-primary cursor-pointer hover:underline",
                          bill.is_cancelled && "line-through",
                        )}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isOtherShopBill(bill)) return;
                          setSelectedBillForHistory({ id: bill.id });
                          setShowBillHistory(true);
                        }}
                      >
                        {bill.software_bill_no}
                      </span>
                      {shopScope.isCrossShop && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200">
                          {shopScope.shopName(bill.organization_id)}
                        </span>
                      )}
                      {bill.is_dc_purchase && (
                        <span className="text-xs font-bold px-1 py-0.5 rounded bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-400 border border-orange-300 dark:border-orange-700">DC</span>
                      )}
                      {bill.is_cancelled && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-destructive/15 text-destructive border border-destructive/30 uppercase tracking-wide">Cancelled</span>
                      )}
                      <span className={cn("text-xs font-semibold px-2 py-0.5 rounded-full border", statusCls)}>
                        {statusLabel}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-foreground mt-1 truncate">{bill.supplier_name}</p>
                    <p className="text-xs text-muted-foreground">
                      Inv. {format(new Date(bill.bill_date), "d MMM yyyy")}
                      {bill.supplier_invoice_no ? ` · ${bill.supplier_invoice_no}` : ""}
                      {` · ${bill.total_qty || 0} pcs`}
                    </p>
                    <p className="text-[10px] text-muted-foreground/80 tabular-nums">
                      Entry {formatPurchaseBillEntryAt(bill, "d MMM yyyy, hh:mm a")}
                    </p>
                  </div>
                  <div className="text-right shrink-0 ml-3">
                    <p className="text-sm font-bold tabular-nums">₹{bill.net_amount.toLocaleString("en-IN")}</p>
                    {!bill.is_cancelled && (
                      <p className="text-xs text-emerald-700 font-medium tabular-nums">
                        Paid ₹{getEffectivePaidAmountForPurchaseBill(bill).toLocaleString("en-IN")}
                      </p>
                    )}
                    {(bill.purchase_return_adjust || 0) > 0 && (
                      <p className="text-[10px] text-amber-600 tabular-nums">
                        +P/R ₹{Math.round(bill.purchase_return_adjust || 0).toLocaleString("en-IN")}
                        {bill.pr_adjust_date
                          ? ` · ${format(new Date(bill.pr_adjust_date + "T12:00:00"), "dd/MM/yy")}`
                          : ""}
                      </p>
                    )}
                    {pending > 0 && <p className="text-xs text-amber-600 font-medium">Due ₹{pending.toLocaleString("en-IN")}</p>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 bg-card border-t border-border">
            <button onClick={() => setCurrentPage(p => Math.max(1,p-1))} disabled={currentPage===1}
              className="px-4 py-2 rounded-xl bg-muted text-sm font-medium disabled:opacity-40 touch-manipulation">← Prev</button>
            <span className="text-xs text-muted-foreground">Page {currentPage}</span>
            <button onClick={() => setCurrentPage(p => p+1)} disabled={currentPage>=totalPages}
              className="px-4 py-2 rounded-xl bg-muted text-sm font-medium disabled:opacity-40 touch-manipulation">Next →</button>
          </div>
        )}

        {/* Dialogs — payment dialog shared */}
        <Dialog open={showPaymentDialog} onOpenChange={setShowPaymentDialog}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Record Payment</DialogTitle>
              <DialogDescription>
                {selectedBillForPayment && (() => {
                  const pending = getPurchaseBillPendingAmount(selectedBillForPayment);
                  return `Record payment for ${selectedBillForPayment.software_bill_no} — ₹${pending.toFixed(2)} pending`;
                })()}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              {selectedBillForPayment && currentOrganization && !isOtherShopBill(selectedBillForPayment) && (
                <SupplierAdvanceAdjustBox
                  organizationId={currentOrganization.id}
                  supplierId={selectedBillForPayment.supplier_id}
                  supplierName={selectedBillForPayment.supplier_name}
                  billId={selectedBillForPayment.id}
                  billRef={selectedBillForPayment.supplier_invoice_no || selectedBillForPayment.software_bill_no || selectedBillForPayment.id.slice(0, 8)}
                  pending={getPurchaseBillPendingAmount(selectedBillForPayment)}
                  onAdjusted={() => {
                    setShowPaymentDialog(false);
                    setSelectedBillForPayment(null);
                  }}
                />
              )}
              <div className="space-y-2">
                <Label>Payment Amount</Label>
                <Input type="number" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Payment Method</Label>
                <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                    <SelectItem value="cheque">Cheque</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowPaymentDialog(false)} disabled={isRecordingPayment}>
                Cancel
              </Button>
              <Button onClick={handleRecordPayment} disabled={isRecordingPayment}>
                {isRecordingPayment ? "Recording..." : "Record Payment"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {selectedSupplierForHistory && currentOrganization && (
          <SupplierHistoryDialog
            isOpen={showSupplierHistory}
            onClose={() => setShowSupplierHistory(false)}
            supplierId={selectedSupplierForHistory.id}
            supplierName={selectedSupplierForHistory.name}
            organizationId={currentOrganization.id}
          />
        )}

      </div>
    );
  }

  return (
    <div
      className={cn(
        "purchase-dashboard-workspace purchase-bill-dashboard relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-100 pl-[18px] pr-[8px] py-[6px]",
        !inTabCache && !sharedShell && "h-[calc(100vh-3.5rem)]",
      )}
    >
      <QuietRefreshBar
        queryKeys={[purchaseBillsQueryKey, purchaseSummaryQueryKey]}
        enabled={purchaseQueriesEnabled}
      />
      <div className="erp-dashboard-readable flex min-h-0 w-full min-w-0 flex-1 flex-col gap-[6px]">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h1 className="text-[20px] font-bold leading-7 tracking-tight text-slate-900">
              Purchase Bills
            </h1>
            <p className="flex items-center gap-1.5 truncate text-[14px] text-slate-600" data-testid="purchase-bills-count">
              {isDashboardBackgroundRefresh ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Updating…
                </>
              ) : (
                `${summaryStats.totalBills.toLocaleString("en-IN")} bills`
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 justify-end">
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 border-slate-300 bg-white px-3 text-[14px] font-medium text-slate-700 hover:bg-slate-50"
              onClick={() => void refetchBills()}
              disabled={isDashboardBackgroundRefresh}
            >
              {isDashboardBackgroundRefresh ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Refresh
            </Button>
            <Button
              onClick={handleExportExcel}
              variant="outline"
              className="gap-1.5 h-9 text-[14px] border-slate-300 bg-white text-slate-700 hover:bg-slate-50 font-medium px-3"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Export Excel
            </Button>
            {canViewSupplierBalance && (
              <Button
                onClick={() => navigate("/supplier-party-balances")}
                variant="outline"
                className="gap-1.5 h-9 text-[14px] border-slate-300 bg-white text-slate-700 hover:bg-slate-50 font-medium px-3"
                title="Open Supplier Balance"
              >
                <Building2 className="h-4 w-4" />
                Supplier Balance
              </Button>
            )}
            <Button
              onPointerEnter={() => void prefetchTabPage("purchase-entry")}
              onFocus={() => void prefetchTabPage("purchase-entry")}
              onClick={() => navigate("/purchase-entry", { state: { newBill: true } })}
              className="h-9 px-3.5 text-[14px] font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm gap-1.5"
            >
              <Plus className="h-4 w-4" />
              New Purchase
            </Button>
            {selectedBills.size > 0 && (
              <>
                {canDelete && (
                  <Button
                    variant="destructive"
                    className="h-9 text-sm"
                    onClick={handleBulkDeleteClick}
                    disabled={isDeleting}
                  >
                    {isDeleting ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Trash2 className="h-4 w-4 mr-1.5" />}
                    Delete Selected ({selectedBills.size})
                  </Button>
                )}
                {canCancel && (
                  <Button
                    variant="outline"
                    className="h-9 text-sm border-orange-500 text-orange-600 hover:bg-orange-50"
                    onClick={() => setShowBulkCancelDialog(true)}
                    disabled={isBulkCancelling}
                  >
                    {isBulkCancelling ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Ban className="h-4 w-4 mr-1.5" />}
                    Cancel Selected ({selectedBills.size})
                  </Button>
                )}
              </>
            )}
          </div>
        </div>

        {showDraftBanner && draftSummary && (
          <Card className="border border-amber-400/60 bg-amber-50 rounded-lg shadow-sm shrink-0">
            <CardHeader className="py-1.5 px-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 bg-amber-100 rounded-md flex items-center justify-center flex-shrink-0">
                    <FileText className="h-3.5 w-3.5 text-amber-600" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-amber-800 leading-tight">
                      {draftSummary.isEdit
                        ? "Unsaved Purchase Edit"
                        : "Unsaved Purchase Draft"}
                    </h3>
                    <CardDescription className="text-xs text-amber-700 font-medium mt-0 leading-tight">
                      {`${draftSummary.lineCount} lines · ${Math.round(draftSummary.totalQty)} qty`}
                      {lastSaved
                        ? ` • Saved ${formatDistanceToNow(lastSaved, { addSuffix: true })}`
                        : draftSummary.savedAt
                          ? ` • Saved ${formatDistanceToNow(new Date(draftSummary.savedAt), { addSuffix: true })}`
                          : " • Saved recently"}
                    </CardDescription>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      if (!currentOrganization?.id || !user?.id) return;
                      setDraftBannerDismissed(true);
                      dispatchPurchaseDraftDiscarded(currentOrganization.id, user.id);
                      const removed = await deleteDraft();
                      refreshBrowserDraftMeta();
                      await checkDraft();
                      if (!removed) {
                        setDraftBannerDismissed(false);
                        toast({
                          title: "Could not discard draft",
                          description: "Please try again or open Purchase Entry and save or clear the bill.",
                          variant: "destructive",
                        });
                        return;
                      }
                      toast({
                        title: "Draft Discarded",
                        description: "The unsaved purchase bill has been removed",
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
                      navigate("/purchase-entry", { state: { loadDraft: true } });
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

        {loading ? (
          <SkeletonKpiCards count={5} columnsClassName="grid-cols-2 gap-[6px] sm:grid-cols-3 lg:grid-cols-5" />
        ) : (
        <div className="grid shrink-0 grid-cols-2 gap-[6px] sm:grid-cols-3 lg:grid-cols-5" data-testid="purchase-kpi-tiles">
          {([
            { key: "all", title: "Total Bills", subtitle: `${summaryStats.totalQty.toLocaleString("en-IN")} qty`, value: summaryStats.totalBills.toLocaleString("en-IN"), icon: Receipt, chip: "bg-blue-100 text-blue-700", active: "border-blue-600 bg-blue-50 ring-1 ring-blue-600" },
            { key: "paid", title: "Paid", value: formatKpiRupees(summaryStats.paidAmount), icon: CheckCircle2, chip: "bg-emerald-100 text-emerald-700", active: "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600" },
            { key: "partial", title: "Partial", value: formatKpiRupees(summaryStats.partialAmount), icon: Clock, chip: "bg-orange-100 text-orange-700", active: "border-orange-500 bg-orange-50 ring-1 ring-orange-500" },
            { key: "not_paid", title: "Unpaid", value: formatKpiRupees(summaryStats.unpaidAmount), icon: AlertTriangle, chip: "bg-rose-100 text-rose-700", active: "border-rose-500 bg-rose-50 ring-1 ring-rose-500" },
          ] as const).map((t) => (
            <PurchaseKpiCard
              key={t.key}
              title={t.title}
              subtitle={"subtitle" in t ? t.subtitle : undefined}
              value={t.value}
              icon={t.icon}
              chipClass={t.chip}
              activeClass={t.active}
              active={paymentStatusFilter === t.key}
              onClick={() => setPaymentStatusFilter(paymentStatusFilter === t.key && t.key !== "all" ? "all" : t.key)}
            />
          ))}
          <PurchaseKpiCard
            title="Total Amount"
            value={formatKpiRupees(summaryStats.totalAmount)}
            icon={IndianRupee}
            chipClass="bg-violet-100 text-violet-700"
          />
        </div>
        )}

        <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-300 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06)] p-0">
          <div className="flex flex-col flex-1 min-h-0">
            {/* One row: search, period, filters, then Columns (scrolls sideways on a narrow window). */}
            <div className="flex shrink-0 flex-nowrap items-center gap-2 border-b border-slate-200 bg-white px-[8px] py-[6px] overflow-x-auto" data-testid="purchase-dashboard-filter-row">
              <div className="relative flex-1 min-w-[160px] max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search list..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-[14px] border-slate-300 bg-white no-uppercase"
                />
              </div>
              <Select value={periodFilter} onValueChange={(v) => setPeriodFilter(v as PurchaseDashboardPeriodFilter)}>
                <SelectTrigger className="w-[130px] shrink-0 h-9 text-[14px] border-slate-300 bg-white hover:bg-slate-50">
                  <SelectValue placeholder="Period" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="monthly">This Month</SelectItem>
                  <SelectItem value="all">All Time</SelectItem>
                  <SelectItem value="yearly">This Year</SelectItem>
                  <SelectItem value="custom">Custom</SelectItem>
                </SelectContent>
              </Select>
              <ResetPersistedFiltersButton
                visible={purchaseFiltersDirty}
                onReset={resetPurchaseFilters}
                className="shrink-0"
              />
              {periodFilter === "custom" && (
                <>
                  <Input
                    type="date"
                    aria-label="Start date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-[130px] shrink-0 h-9 text-[14px] border-slate-300 bg-white hover:bg-slate-50"
                  />
                  <Input
                    type="date"
                    aria-label="End date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-[130px] shrink-0 h-9 text-[14px] border-slate-300 bg-white hover:bg-slate-50"
                  />
                </>
              )}
              <Select value={sortOrder} onValueChange={(value: "asc" | "desc") => setSortOrder(value)}>
                <SelectTrigger className="w-[150px] shrink-0 h-9 text-[14px] gap-1.5 border-slate-300 bg-white hover:bg-slate-50">
                  <ArrowUpDown className="h-4 w-4" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="desc">Newest Entry First</SelectItem>
                  <SelectItem value="asc">Oldest Entry First</SelectItem>
                </SelectContent>
              </Select>
              <ShopScopePicker state={shopScope} />
              <Select value={paymentStatusFilter} onValueChange={setPaymentStatusFilter}>
                <SelectTrigger className="w-[130px] shrink-0 h-9 text-[14px] gap-1.5 border-slate-300 bg-white hover:bg-slate-50">
                  <Wallet className="h-4 w-4" />
                  <SelectValue placeholder="Payment" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All (Active)</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="partial">Partial</SelectItem>
                  <SelectItem value="not_paid">Not Paid</SelectItem>
                  <SelectItem value="cancelled">Cancelled Only</SelectItem>
                  <SelectItem value="all_including_cancelled">All (Including Cancelled)</SelectItem>
                </SelectContent>
              </Select>
              {!hideDc && !onlyDc && <Select value={dcFilter} onValueChange={setDcFilter}>
                <SelectTrigger className="w-[115px] shrink-0 h-9 text-[14px] gap-1.5 border-slate-300 bg-white hover:bg-slate-50">
                  <FileText className="h-4 w-4" />
                  <SelectValue placeholder="Bill Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Bills</SelectItem>
                  <SelectItem value="dc">DC Only</SelectItem>
                  <SelectItem value="gst">GST Only</SelectItem>
                </SelectContent>
              </Select>}
              <div id="erp-toolbar-portal-purchase" className="flex items-center gap-1.5 ml-auto flex-shrink-0" />
            </div>

            <div
              ref={tableContainerRef}
              data-tab-scroll
              onWheel={onWheelScrollContainer}
              className="purchase-dashboard-table-panel flex-1 min-h-0 overflow-y-auto overflow-x-auto tab-scroll-stable overscroll-y-contain"
            >
            {billsQueryError ? (
              <div className="text-center py-16 bg-white border border-destructive/20 rounded-lg mx-2">
                <Receipt className="h-14 w-14 mx-auto mb-4 text-destructive/60" />
                <p className="text-lg font-medium text-foreground">Could not load purchase bills</p>
                <p className="text-sm text-muted-foreground mt-1 mb-4 max-w-md mx-auto">
                  {(billsQueryErrorDetail as Error)?.message?.includes("Failed to fetch")
                    ? "Connection problem — check your internet and try again."
                    : "Please check your connection and try again."}
                </p>
                <Button variant="outline" onClick={() => refetchBills()} className="gap-2">
                  <RefreshCw className="h-4 w-4" />
                  Retry
                </Button>
              </div>
            ) : filteredBills.length === 0 && !isDashboardInitialLoad ? (
              <div className="text-center py-12 text-muted-foreground bg-white">
                <Receipt className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p className="text-lg">No purchase bills found</p>
                <p className="text-sm">Create your first purchase bill to get started</p>
              </div>
            ) : (
              <ERPTable
                tableId="purchase_bills"
                columns={columns as any}
                data={paginatedBills}
                defaultColumnVisibility={PURCHASE_BILLS_DEFAULT_COLUMN_VISIBILITY}
                defaultDensity="comfortable"
                showDensityToggle={false}
                resetInColumnsMenu
                stickyFirstColumn={false}
                isLoading={loading}
                skeletonColumns={PURCHASE_BILL_TABLE_SKELETON_COLUMNS}
                skeletonRowCount={8}
                emptyMessage="No purchase bills found"
                className="purchase-dashboard-table"
                renderSubRow={renderSubRow}
                expandedRows={expandedRows}
                onToggleExpand={handleToggleExpand}
                getRowId={(bill) => bill.id}
                onRowContextMenu={handleRowContextMenu}
                showToolbar={false}
                renderToolbar={(toolbar) => {
                  const el = document.getElementById("erp-toolbar-portal-purchase");
                  return el ? createPortal(toolbar, el) : toolbar;
                }}
              />
            )}

            </div>

            {filteredBills.length > 0 && (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-[8px] py-[6px]">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="text-sm text-slate-500 tabular-nums">
                    Showing {(currentPage - 1) * itemsPerPage + 1} to{" "}
                    {Math.min(currentPage * itemsPerPage, filteredBills.length)} of {filteredBills.length} bills
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-slate-500">Show:</span>
                    <Select value={itemsPerPage.toString()} onValueChange={handlePageSizeChange}>
                      <SelectTrigger className="w-20 h-9 text-sm border-slate-200">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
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

      {/* Cancel Bill Dialog - reverses stock & marks bill cancelled */}
      <AlertDialog open={!!billToCancel} onOpenChange={(open) => { if (!open && !isCancelling) { setBillToCancel(null); setCancelReason(''); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel Purchase Bill</AlertDialogTitle>
            <AlertDialogDescription>
              This will reverse stock quantities for{" "}
              <span className="font-semibold">
                {billToCancel?.software_bill_no || billToCancel?.supplier_invoice_no}
              </span>
              {" "}and mark the bill as cancelled. The bill will remain visible in the dashboard with a CANCELLED tag.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="cancel-reason">Reason (optional)</Label>
            <Input
              id="cancel-reason"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g. Wrong supplier, Duplicate entry, Goods returned..."
              disabled={isCancelling}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isCancelling}>Keep Bill</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleCancelBill(); }}
              disabled={isCancelling}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isCancelling ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Cancelling...</> : 'Cancel Bill & Reverse Stock'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Cancel Bills Dialog */}
      <AlertDialog open={showBulkCancelDialog} onOpenChange={(open) => { if (!open && !isBulkCancelling) { setShowBulkCancelDialog(false); setBulkCancelReason(''); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel Selected Bills</AlertDialogTitle>
            <AlertDialogDescription>
              This will reverse stock quantities for{" "}
              <span className="font-semibold">{selectedBills.size}</span>{" "}
              selected purchase bill(s) and mark them as cancelled. Bills will remain visible with a CANCELLED tag. Already-cancelled bills will be skipped.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="bulk-cancel-reason">Reason (optional)</Label>
            <Input
              id="bulk-cancel-reason"
              value={bulkCancelReason}
              onChange={(e) => setBulkCancelReason(e.target.value)}
              placeholder="e.g. Wrong entries, Duplicates, Returned..."
              disabled={isBulkCancelling}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBulkCancelling}>Keep Bills</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleBulkCancel(); }}
              disabled={isBulkCancelling}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isBulkCancelling ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Cancelling...</> : `Cancel ${selectedBills.size} Bill(s) & Reverse Stock`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Confirmation Dialog - Only shown when no dependencies */}
      <AlertDialog open={!!billToDelete && !showDependencyWarning && !isCheckingDependencies} onOpenChange={handleCancelDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Purchase Bill</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete purchase bill{" "}
              <span className="font-semibold">
                {billToDelete?.software_bill_no || billToDelete?.supplier_invoice_no}
              </span>
              ? This will also delete all associated items and reverse stock. This action can be restored from recycle bin.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Stock Dependency Warning Dialog */}
      <AlertDialog open={showDependencyWarning} onOpenChange={handleCancelDelete}>
        <AlertDialogContent className="max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <span className="text-2xl">⚠️</span>
              Warning: Stock Dependencies Found
            </AlertDialogTitle>
            <AlertDialogDescription className="text-left">
              <p className="mb-4">
                Deleting purchase bill{" "}
                <span className="font-semibold">
                  {billToDelete?.software_bill_no || billToDelete?.supplier_invoice_no}
                </span>
                {" "}will cause <strong className="text-destructive">negative stock</strong> because the following active sales have already consumed items from this purchase:
              </p>
              
              <div className="max-h-60 overflow-y-auto border rounded-md">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Sale #</TableHead>
                      <TableHead>Product</TableHead>
                      <TableHead>Size</TableHead>
                      <TableHead className="text-right">Sold Qty</TableHead>
                      <TableHead className="text-right">Current Stock</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stockDependencies.map((dep, index) => (
                      <TableRow key={`${dep.sale_id}-${index}`}>
                        <TableCell className="font-medium">{dep.sale_number}</TableCell>
                        <TableCell>{dep.product_name}</TableCell>
                        <TableCell>{dep.size}</TableCell>
                        <TableCell className="text-right">{dep.quantity}</TableCell>
                        <TableCell className="text-right text-destructive font-medium">
                          {dep.current_stock} → {dep.current_stock - dep.purchased_qty}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              
              <p className="mt-4 text-sm">
                <strong>Delete is blocked because it would create negative stock.</strong> Delete or cancel the sales listed above first, or use Purchase Return to reverse the stock properly.
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel className="w-full sm:w-auto">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              disabled={stockDependencies.some(d => d.would_go_negative)}
              className="w-full sm:w-auto bg-destructive text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {deletingBill ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Deleting...
                </>
              ) : stockDependencies.some(d => d.would_go_negative) ? (
                "Delete blocked — resolve sales first"
              ) : (
                "Delete"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showBulkDeleteDialog} onOpenChange={setShowBulkDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Selected Bills</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete {selectedBills.size} purchase bill(s)? This will restore the stock quantities and cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDelete}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Deleting...
                </>
              ) : (
                "Delete"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Delete Stock Dependency Warning Dialog */}
      <AlertDialog open={showBulkDependencyWarning} onOpenChange={(open) => {
        if (!open) {
          setShowBulkDependencyWarning(false);
          setBulkDependencies([]);
        }
      }}>
        <AlertDialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <span className="text-2xl">⚠️</span>
              Warning: Stock Dependencies Found for {bulkDependencies.length} Bill(s)
            </AlertDialogTitle>
            <AlertDialogDescription className="text-left">
              <p className="mb-4">
                The following purchase bills have active sales consuming their stock. Deleting them will cause <strong className="text-destructive">negative stock</strong>:
              </p>
              
              {bulkDependencies.map((billDep) => (
                <div key={billDep.billId} className="mb-4 border rounded-md p-3">
                  <h4 className="font-semibold mb-2">Bill: {billDep.billNo}</h4>
                  <div className="max-h-32 overflow-y-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="text-xs">Sale #</TableHead>
                          <TableHead className="text-xs">Product</TableHead>
                          <TableHead className="text-xs">Size</TableHead>
                          <TableHead className="text-right text-xs">Qty</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {billDep.deps.slice(0, 5).map((dep, index) => (
                          <TableRow key={`${dep.sale_id}-${index}`}>
                            <TableCell className="text-xs">{dep.sale_number}</TableCell>
                            <TableCell className="text-xs">{dep.product_name}</TableCell>
                            <TableCell className="text-xs">{dep.size}</TableCell>
                            <TableCell className="text-right text-xs">{dep.quantity}</TableCell>
                          </TableRow>
                        ))}
                        {billDep.deps.length > 5 && (
                          <TableRow>
                            <TableCell colSpan={4} className="text-xs text-muted-foreground">
                              ...and {billDep.deps.length - 5} more items
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              ))}
              
              <p className="text-sm">
                <strong>Recommendation:</strong> Delete the dependent sales first if they were trial entries.
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel className="w-full sm:w-auto">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDelete}
              disabled={isDeleting}
              className="w-full sm:w-auto bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Deleting...
                </>
              ) : (
                `Delete All ${selectedBills.size} Bills (Negative Stock)`
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Payment Recording Dialog */}
      <Dialog open={showPaymentDialog} onOpenChange={setShowPaymentDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record Payment</DialogTitle>
            <DialogDescription>
              Record a payment for purchase bill {selectedBillForPayment?.software_bill_no}
            </DialogDescription>
          </DialogHeader>
          
          {selectedBillForPayment && (
            <div className="space-y-4 py-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-muted-foreground">Supplier:</span>
                  <p className="font-medium">{selectedBillForPayment.supplier_name}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Supplier bill date:</span>
                  <p className="font-medium">{format(new Date(selectedBillForPayment.bill_date), "dd MMM yyyy")}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Entry date &amp; time:</span>
                  <p className="font-medium tabular-nums">{formatPurchaseBillEntryAt(selectedBillForPayment)}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Bill Amount:</span>
                  <p className="font-medium">₹{selectedBillForPayment.net_amount.toFixed(2)}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Paid Amount:</span>
                  <p className="font-medium">
                    ₹{getEffectivePaidAmountForPurchaseBill(selectedBillForPayment).toFixed(2)}
                  </p>
                  {(selectedBillForPayment.purchase_return_adjust || 0) > 0 && (
                    <p className="text-xs text-amber-600 tabular-nums">
                      incl. P/R adj. ₹{Math.round(selectedBillForPayment.purchase_return_adjust || 0).toLocaleString("en-IN")}
                      {selectedBillForPayment.pr_adjust_date
                        ? ` · ${format(new Date(selectedBillForPayment.pr_adjust_date + "T12:00:00"), "dd/MM/yyyy")}`
                        : ""}
                    </p>
                  )}
                </div>
                <div className="col-span-2">
                  <span className="text-muted-foreground">Remaining Amount:</span>
                  <p className="font-semibold text-lg text-primary">
                    ₹{getPurchaseBillPendingAmount(selectedBillForPayment).toFixed(2)}
                  </p>
                </div>
              </div>

              {selectedBillForPayment && currentOrganization && !isOtherShopBill(selectedBillForPayment) && (
                <SupplierAdvanceAdjustBox
                  organizationId={currentOrganization.id}
                  supplierId={selectedBillForPayment.supplier_id}
                  supplierName={selectedBillForPayment.supplier_name}
                  billId={selectedBillForPayment.id}
                  billRef={selectedBillForPayment.supplier_invoice_no || selectedBillForPayment.software_bill_no || selectedBillForPayment.id.slice(0, 8)}
                  pending={getPurchaseBillPendingAmount(selectedBillForPayment)}
                  onAdjusted={() => {
                    setShowPaymentDialog(false);
                    setSelectedBillForPayment(null);
                  }}
                />
              )}
              <div className="space-y-2">
                <Label htmlFor="payment-amount">Payment Amount</Label>
                <Input
                  id="payment-amount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  placeholder="Enter payment amount"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="payment-date">Payment Date</Label>
                <Input
                  id="payment-date"
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="payment-method">Payment Method</Label>
                <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                  <SelectTrigger id="payment-method">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                    <SelectItem value="cheque">Cheque</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                    <SelectItem value="card">Card</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="payment-notes">Notes (Optional)</Label>
                <Input
                  id="payment-notes"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="Payment reference or notes"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowPaymentDialog(false)} disabled={isRecordingPayment}>
              Cancel
            </Button>
            <Button onClick={handleRecordPayment} disabled={isRecordingPayment}>
              {isRecordingPayment ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Recording...
                </>
              ) : (
                "Record Payment"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Supplier History Dialog */}
      {selectedSupplierForHistory && currentOrganization && (
        <SupplierHistoryDialog
          isOpen={showSupplierHistory}
          onClose={() => setShowSupplierHistory(false)}
          supplierId={selectedSupplierForHistory.id}
          supplierName={selectedSupplierForHistory.name}
          organizationId={currentOrganization.id}
        />
      )}

      <PurchaseBillHistoryDialog
        open={showBillHistory}
        onOpenChange={setShowBillHistory}
        billId={selectedBillForHistory?.id}
        organizationId={currentOrganization?.id}
      />

      <PrintPurchaseBillDialog
        bill={
          pdfBill
            ? {
                software_bill_no: pdfBill.software_bill_no,
                supplier_invoice_no: pdfBill.supplier_invoice_no,
                supplier_name: purchaseBillDisplaySupplierName(pdfBill),
                bill_date: pdfBill.bill_date,
                gross_amount: pdfBill.gross_amount,
                discount_amount: pdfBill.discount_amount,
                gst_amount: pdfBill.gst_amount,
                net_amount: pdfBill.net_amount,
                total_qty: pdfBill.total_qty,
                is_dc_purchase: pdfBill.is_dc_purchase,
                paymentLabel: buildPurchaseBillPaymentLabel(pdfBill),
                notes: pdfBill.notes,
              }
            : null
        }
        items={pdfItems}
        loading={pdfLoading}
        settings={purchaseSettings ?? undefined}
        shopShortName={readShopShortName(currentOrganization?.settings)}
        organizationId={currentOrganization?.id}
        onClose={() => {
          setPdfBill(null);
          setPdfItems([]);
        }}
      />

      {/* Desktop Context Menus */}
      {isDesktop && (
        <>
          <DesktopContextMenu
            isOpen={rowContextMenu.isOpen}
            position={rowContextMenu.position}
            items={rowContextMenu.contextData ? getBillContextMenuItems(rowContextMenu.contextData) : []}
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
      {/* Bill Image Viewer */}
      <Dialog open={showImageViewer} onOpenChange={setShowImageViewer}>
        <DialogContent className="max-w-4xl max-h-[90vh] p-2 flex flex-col">
          <DialogHeader className="px-2 py-1">
            <DialogTitle className="text-sm">Supplier Invoice Image</DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-auto flex items-center justify-center bg-muted/30 rounded-md min-h-[400px]">
            {viewImageUrl && (
              viewImageUrl.endsWith('.pdf') ? (
                <iframe
                  src={viewImageUrl}
                  className="w-full h-[70vh]"
                  title="Supplier Invoice PDF"
                />
              ) : (
                <img
                  src={viewImageUrl}
                  alt="Supplier invoice"
                  className="max-w-full max-h-[75vh] object-contain rounded"
                />
              )
            )}
          </div>
          <div className="flex justify-between items-center px-2 py-1">
            <a
              href={viewImageUrl || '#'}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-primary hover:underline"
            >
              Open in new tab ↗
            </a>
            <Button size="sm" variant="outline" onClick={() => setShowImageViewer(false)}>Close</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default PurchaseBillDashboard;
