import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { getAccountingEngineSettingsRow } from "@/lib/data/orgSettings";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useSearchParams, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { logError } from "@/lib/errorLogger";
import { bestEffortWrite, rollbackStep } from "@/lib/rollbackStep";
import { allocateSupplierVoucherNumber } from "@/utils/supplierVoucherNumber";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { useSettings } from "@/hooks/useSettings";
import { isAtomicBillSaveEnabled } from "@/lib/saveSaleAtomic";
import {
  isManualReturnNumberEnabled,
  isReturnNumberInUse,
  keepTypedReturnNumber,
  returnNumberInUseMessage,
  typedReturnNumberProblem,
  typedReturnNumberToSave,
} from "@/lib/manualReturnNumber";
import { ATOMIC_RETURN_ID_PLACEHOLDER, saveReturnWithItemsAtomic } from "@/lib/saveReturnAtomic";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Loader2, CalendarIcon, Trash2, Search, Barcode, ChevronLeft, Save, X, RotateCcw, Plus } from "lucide-react";
import { FormPageSkeleton } from "@/components/skeletons/FormPageSkeleton";
import { format } from "date-fns";
import { cn, sortSearchResults } from "@/lib/utils";
import { getUOMLabel, isDecimalUOM } from "@/constants/uom";
import { entryPageMainClass, entryPageSectionX, entryPageShellClass } from "@/lib/entryPageLayout";
import { useEntryViewportSync } from "@/hooks/useEntryViewportSync";
import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";
import { CameraScanButton } from "@/components/CameraBarcodeScannerDialog";
import { isExplicitEntryOpen, useDraftSave, useResumeEntryOnReturn } from "@/hooks/useDraftSave";
import {
  buildPurchaseReturnItemPayload,
  derivePurchaseReturnLineDiscount,
  inferPurchaseReturnTaxType,
  calculatePurchaseReturnTotals,
  purchaseReturnAutoRoundOff,
  withoutRoundOffIfMissing,
} from "@/utils/purchaseReturnDc";
import { inferPurchaseLineDiscount } from "@/utils/inferPurchaseLineDiscount";
import {
  deleteJournalEntryByReference,
  recordPurchaseReturnJournalEntry,
} from "@/utils/accounting/journalService";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { fetchAllSuppliers } from "@/utils/fetchAllRows";
import { coerceToMap } from "@/lib/coerceToMap";
import { invalidateStatusBarSummary } from "@/utils/invalidateDashboardQueries";
import { useDocGodown } from "@/hooks/useDocGodown";
import { DocGodownField } from "@/components/godowns/DocGodownBar";
import { godownDocCheckLines } from "@/utils/godownDocs";
import { fetchPurchaseBillGodown } from "@/utils/purchaseGodown";
import { expandBarcodeScanCandidates, isDoubledNumericBarcode } from "@/utils/barcodeScanResolve";
import { normalizeProductSearchTerm } from "@/utils/productDashboardBarcodeSearch";
import { resolveBarcodeScanPicker } from "@/utils/barcodeMrpPicker";
import { MrpTierSelectionDialog } from "@/components/MrpTierSelectionDialog";
import { syncEditedReturnCreditNote } from "@/utils/purchaseReturnCnSync";
import { isShortNumericProductCode } from "@/lib/data/orgGroupBarcodes";
import { PRODUCT_SEARCH_LIMIT } from "@/lib/data/purchaseVariantLookups";
import {
  lookupVariantRowsByScan,
  pickBestVariantScanRow,
} from "@/utils/lookupVariantByScan";
import {
  type PurchaseReturnManualLine,
  emptyManualLine,
  isFilledManualLine,
  isMissingManualLinesColumnError,
  manualLineProblem,
  manualLinesForSave,
  MANUAL_LINES_SQL_MISSING_MESSAGE,
  parseManualLines,
  withManualLineTotal,
} from "@/utils/purchaseReturnManualLines";

/** Rupees to the paisa. */
const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

function parseReturnQty(uom: string | undefined, raw: string): number {
  if (isDecimalUOM(uom)) {
    const n = parseFloat(raw);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : 0.001;
  }
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function nextReturnQty(current: number, uom: string | undefined): number {
  const step = isDecimalUOM(uom) ? 0.001 : 1;
  const next = current + step;
  return isDecimalUOM(uom) ? Math.round(next * 1000) / 1000 : next;
}

function defaultReturnQty(_uom: string | undefined): number {
  return 1;
}

function formatReturnStockQty(n: number): string {
  if (!Number.isFinite(n)) return "0";
  return Number.isInteger(n) ? String(n) : String(n);
}

function purchaseReturnLineLabel(productName: string, size: string): string {
  const name = (productName || "Item").trim() || "Item";
  const sz = (size || "").trim();
  return sz ? `${name} — ${sz}` : name;
}

function formatPurchaseReturnProductDescription(item: {
  product_name: string;
  brand?: string;
  color?: string;
  size?: string;
}) {
  const parts = [item.product_name];
  if (item.color && item.color.trim() && item.color.trim() !== "-") parts.push(item.color);
  if (item.brand && item.brand.trim() && item.brand.trim() !== "-") parts.push(item.brand);
  if (item.size && item.size.trim() && item.size.trim() !== "-") parts.push(item.size);
  return parts.join(" - ");
}

interface ProductVariant {
  id: string;
  product_id: string;
  product_name: string;
  brand: string;
  category?: string;
  style?: string;
  color?: string;
  size: string;
  barcode: string;
  pur_price: number;
  /** Sale price of this row — PRC keeps one row per sale price under the same barcode. */
  sale_price?: number;
  gst_per: number;
  hsn_code: string;
  stock_qty: number;
  mrp?: number;
  uom?: string;
}

interface LineItem {
  temp_id: string;
  product_id: string;
  sku_id: string;
  product_name: string;
  size: string;
  color?: string;
  uom?: string;
  qty: number;
  pur_price: number;
  gst_per: number;
  hsn_code: string;
  barcode: string;
  line_total: number;
  brand?: string;
  style?: string;
  discount_percent: number;
  discount_amount: number;
  mrp?: number;
}

/** AP = reduce supplier payable; immediate = cash/bank received from supplier (GL 1000/1010 vs 2000). */
type PurchaseReturnRefundSettlement = "ap_adjustment" | "immediate_refund";
type PurchaseReturnRefundPm = "cash" | "upi" | "card" | "bank_transfer";

type PurchaseReturnRouteState = {
  editReturnId?: string;
  loadDraft?: boolean;
  returnPreview?: {
    id?: string;
    return_number?: string;
    return_date?: string;
    supplier_id?: string;
    supplier_name?: string;
    original_bill_number?: string;
    notes?: string;
    gross_amount?: number;
    gst_amount?: number;
    net_amount?: number;
    discount_percent?: number;
    discount_amount?: number;
    round_off?: number | null;
    linked_bill_id?: string | null;
    is_dc?: boolean | null;
    payment_method?: string | null;
  };
};

type PurchaseReturnProductLookup = {
  id: string;
  product_name?: string | null;
  brand?: string | null;
  style?: string | null;
  hsn_code?: string | null;
  uom?: string | null;
};

async function fetchPurchaseReturnProductsByIds(
  organizationId: string,
  productIds: string[],
  selectFields = "id, product_name, brand, uom",
): Promise<PurchaseReturnProductLookup[]> {
  if (!organizationId || productIds.length === 0) return [];

  const allRows: PurchaseReturnProductLookup[] = [];
  const batchSize = 200; // UUIDs in the URL: 500 (~20 KB) is over the gateway limit
  for (let i = 0; i < productIds.length; i += batchSize) {
    const batchIds = productIds.slice(i, i + batchSize);
    const { data, error } = await supabase
      .from("products")
      .select(selectFields)
      .eq("organization_id", organizationId)
      .in("id", batchIds);
    if (error) throw error;
    if (data) allRows.push(...(data as unknown as PurchaseReturnProductLookup[]));
  }
  return allRows;
}

const PurchaseReturnEntry = () => {
  useEntryViewportSync();
  const { toast } = useToast();
  const { user } = useAuth();
  const { orgNavigate: navigate } = useOrgNavigation();
  const { currentOrganization, loading: orgLoading } = useOrganization();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const routeState = location.state as PurchaseReturnRouteState | null;
  const editId =
    (typeof searchParams?.get === "function" ? searchParams.get("edit") : null) ||
    routeState?.editReturnId ||
    null;
  const returnPreview = routeState?.returnPreview;
  const isEditMode = !!editId;

  // Industrial mode, Phase 3 step 3d-4: the godown the returned goods go out of.
  // Hidden, and reads nothing, unless Industrial mode is on and the shop has godowns.
  const returnGodown = useDocGodown({
    refType: "purchase_return",
    organizationId: currentOrganization?.id,
    editDocId: editId,
    toast,
  });
  
  const [loading, setLoading] = useState(false);
  const savingRef = useRef(false);
  const [loadingReturn, setLoadingReturn] = useState(() => !!editId);
  const [returnLoadError, setReturnLoadError] = useState<string | null>(null);
  const [returnLoadRetryKey, setReturnLoadRetryKey] = useState(0);
  const loadReturnGenRef = useRef(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ProductVariant[]>([]);
  const [showSearch, setShowSearch] = useState(false);
  const [lineItems, setLineItems] = useState<LineItem[]>([]);
  // Hand-typed non-stock lines (scheme, discount, CM given against the supplier).
  const [manualLines, setManualLines] = useState<PurchaseReturnManualLine[]>([]);
  const editHadManualLinesRef = useRef(false);
  const [returnDate, setReturnDate] = useState<Date>(new Date());
  const [grossAmount, setGrossAmount] = useState(0);
  const [gstAmount, setGstAmount] = useState(0);
  const [netAmount, setNetAmount] = useState(0);
  const [returnNumber, setReturnNumber] = useState("");
  // The next PR number as shown on open; a typed number replaces it only when it differs.
  const [shownReturnNumber, setShownReturnNumber] = useState("");
  // taxType: GST handling mode.
  // 'dc' means Delivery Challan (no GST) — force GST to 0 and hide GST fields in UI.
  const [taxType, setTaxType] = useState<"exclusive" | "inclusive" | "dc">("exclusive");
  const [discountPercent, setDiscountPercent] = useState(0);
  const [discountAmount, setDiscountAmount] = useState(0);
  /** Round off to the nearest rupee: worked out by itself until the user types one. */
  const [roundOff, setRoundOff] = useState(0);
  const [roundOffManual, setRoundOffManual] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lineItemsRef = useRef<LineItem[]>([]);
  /** Per-sku qty already on this return (edit mode) — credit back into available stock checks. */
  const editBaselineQtyBySkuRef = useRef<Map<string, number>>(new Map());
  const initialDraftCheckDone = useRef(false);
  const [stockAlertOpen, setStockAlertOpen] = useState(false);
  const [stockAlertMessage, setStockAlertMessage] = useState("");
  const [loadingBill, setLoadingBill] = useState(false);
  const [billLoaded, setBillLoaded] = useState(false);
  const [originalBillId, setOriginalBillId] = useState('');
  /** Price window for a barcode that has several sale prices (same as POS / Purchase Bill). */
  const [pricePicker, setPricePicker] = useState<{ barcode: string; choices: ProductVariant[] } | null>(null);

  const { data: settings } = useSettings();
  const showMrp = (settings?.purchase_settings as any)?.show_mrp || false;
  const autoFocusSearch = (settings?.purchase_settings as any)?.auto_focus_search || false;
  const defaultTaxRate = (settings?.purchase_settings as any)?.default_tax_rate;
  const canTypeReturnNumber = isManualReturnNumberEnabled(settings?.purchase_settings) && !isEditMode;
  const isDC = taxType === "dc";

  // Auto-focus search input on mount when setting is enabled
  useEffect(() => {
    if (!autoFocusSearch) return;
    const t = setTimeout(() => searchInputRef.current?.focus(), 150);
    return () => clearTimeout(t);
  }, [autoFocusSearch]);

  const [returnData, setReturnData] = useState({
    supplier_id: "",
    supplier_name: "",
    original_bill_number: "",
    notes: "",
  });

  const [refundSettlement, setRefundSettlement] = useState<PurchaseReturnRefundSettlement>("ap_adjustment");
  const [refundPaymentMethod, setRefundPaymentMethod] = useState<PurchaseReturnRefundPm>("cash");

  const hydrateReturnHeader = useCallback((typedReturn: PurchaseReturnRouteState["returnPreview"]) => {
    if (!typedReturn) return;

    setReturnNumber(typedReturn.return_number || "");
    setReturnDate(typedReturn.return_date ? new Date(typedReturn.return_date) : new Date());

    const inferredDcMode =
      typedReturn.is_dc === true ||
      (typedReturn.is_dc == null && Number(typedReturn.gst_amount || 0) === 0);
    setTaxType(inferredDcMode ? "dc" : "exclusive");

    setDiscountPercent(Number(typedReturn.discount_percent || 0));
    setDiscountAmount(Number(typedReturn.discount_amount || 0));
    if (typedReturn.round_off != null) {
      setRoundOff(Number(typedReturn.round_off) || 0);
      setRoundOffManual(true);
    }
    setGrossAmount(Number(typedReturn.gross_amount || 0));
    setGstAmount(Number(typedReturn.gst_amount || 0));
    setNetAmount(Number(typedReturn.net_amount || 0));
    setOriginalBillId(typedReturn.linked_bill_id || "");

    setReturnData({
      supplier_id: typedReturn.supplier_id || "",
      supplier_name: typedReturn.supplier_name || "",
      original_bill_number: typedReturn.original_bill_number || "",
      notes: typedReturn.notes || "",
    });

    const pm = typedReturn.payment_method;
    if (pm === "cash" || pm === "upi" || pm === "card" || pm === "bank_transfer") {
      setRefundSettlement("immediate_refund");
      setRefundPaymentMethod(pm);
    } else {
      setRefundSettlement("ap_adjustment");
      setRefundPaymentMethod("cash");
    }
  }, []);

  // Draft save hook
  const {
    hasDraft,
    draftData,
    saveDraft,
    deleteDraft,
    updateCurrentData,
    startAutoSave,
    stopAutoSave,
    takeResumeCopy,
  } = useDraftSave('purchase_return');

  // Load draft data callback
  const loadDraftData = useCallback((data: any) => {
    if (!data) return;
    setReturnData(data.returnData || { supplier_id: "", supplier_name: "", original_bill_number: "", notes: "" });
    setReturnNumber(data.returnNumber || "");
    setReturnDate(data.returnDate ? new Date(data.returnDate) : new Date());
    setLineItems(data.lineItems || []);
    setManualLines(parseManualLines(data.manualLines));
    setTaxType(data.taxType || "exclusive");
    setDiscountPercent(data.discountPercent || 0);
    setDiscountAmount(data.discountAmount || 0);
    setRoundOff(Number(data.roundOff) || 0);
    setRoundOffManual(!!data.roundOffManual);
  }, []);

  // Back on this page after switching window (Alt+W, tab, menu): the same unsaved bill again.
  useResumeEntryOnReturn(takeResumeCopy, loadDraftData, isExplicitEntryOpen(location.state, location.search));

  // Resume draft only when opened from dashboard (like Purchase Entry — no popup on direct open)
  useEffect(() => {
    if (location.state?.loadDraft && hasDraft && draftData && !initialDraftCheckDone.current) {
      initialDraftCheckDone.current = true;
      loadDraftData(draftData);
      const count = Array.isArray(draftData?.lineItems) ? draftData.lineItems.length : 0;
      toast({
        title: "Unsaved draft restored",
        description: count > 0 ? `${count} line item(s) loaded from your draft.` : "Draft loaded.",
      });
      void deleteDraft();
    }
  }, [location.state?.loadDraft, hasDraft, draftData, loadDraftData, deleteDraft, toast]);

  // Update current data for auto-save whenever form data changes
  useEffect(() => {
    if (lineItems.length > 0 || manualLines.length > 0) {
      updateCurrentData({
        returnData,
        returnNumber,
        returnDate: returnDate.toISOString(),
        lineItems,
        manualLines,
        taxType,
        discountPercent,
        discountAmount,
        roundOff,
        roundOffManual,
        isEditMode,
        editId,
      });
    } else {
      updateCurrentData(null);
    }
  }, [returnData, returnNumber, returnDate, lineItems, manualLines, taxType, discountPercent, discountAmount, roundOff, roundOffManual, isEditMode, editId, updateCurrentData]);

  // Start auto-save
  useEffect(() => {
    startAutoSave();
    return () => stopAutoSave();
  }, [startAutoSave, stopAutoSave]);

  // Generate return number on mount (only for new returns)
  useEffect(() => {
    const generateReturnNumber = async () => {
      if (!currentOrganization?.id || isEditMode) return;
      try {
        const { data, error } = await supabase.rpc("generate_purchase_return_number", {
          p_organization_id: currentOrganization.id,
        });
        if (error) throw error;
        setReturnNumber(data || "");
        setShownReturnNumber(data || "");
      } catch (error) {
        console.error("Error generating return number:", error);
      }
    };
    generateReturnNumber();
  }, [currentOrganization?.id, isEditMode]);

  // Load existing return data in edit mode
  useEffect(() => {
    if (!editId) {
      editBaselineQtyBySkuRef.current = new Map();
      setLoadingReturn(false);
      setReturnLoadError(null);
      return;
    }

    if (orgLoading) {
      setLoadingReturn(true);
      setReturnLoadError(null);
      return;
    }

    if (!currentOrganization?.id) {
      setLoadingReturn(false);
      setReturnLoadError("Organization not loaded. Please refresh and try again.");
      toast({
        title: "Error",
        description: "Organization not loaded. Please refresh and try again.",
        variant: "destructive",
      });
      return;
    }

    const orgId = currentOrganization.id;
    const loadGen = ++loadReturnGenRef.current;
    let cancelled = false;

    if (returnPreview?.id === editId) {
      hydrateReturnHeader(returnPreview);
    }

    const loadReturnData = async () => {
      setLoadingReturn(true);
      setReturnLoadError(null);
      const loadTimeoutMs = 30_000;

      try {
        const fetchVariantColorsByIds = async (skuIds: string[]) => {
          if (skuIds.length === 0) return new Map<string, { color?: string; mrp?: number }>();
          const map = new Map<string, { color?: string; mrp?: number }>();
          const batchSize = 200;
          for (let i = 0; i < skuIds.length; i += batchSize) {
            const batch = skuIds.slice(i, i + batchSize);
            const { data, error } = await supabase
              .from("product_variants")
              .select("id, color, mrp")
              .eq("organization_id", orgId)
              .in("id", batch);
            if (error) throw error;
            (data || []).forEach((v: { id: string; color?: string | null; mrp?: number | null }) => {
              map.set(v.id, { color: v.color || "", mrp: Number(v.mrp ?? 0) });
            });
          }
          return map;
        };

        const loadWork = async () => {
          const { data: returnRecord, error: returnError } = await supabase
            .from("purchase_returns" as any)
            .select("*")
            .eq("id", editId)
            .eq("organization_id", orgId)
            .is("deleted_at", null)
            .single();

          if (returnError) throw returnError;
          if (!returnRecord) throw new Error("Return not found");

          const typedReturn = returnRecord as any;
          hydrateReturnHeader(typedReturn);
          const loadedManualLines = parseManualLines(typedReturn.manual_lines);

          const { data: items, error: itemsError } = await supabase
            .from("purchase_return_items" as any)
            .select("*")
            .eq("return_id", editId)
            .is("deleted_at", null);

          if (itemsError) throw itemsError;

          const productIds = [
            ...new Set((items || []).map((item: any) => item.product_id).filter(Boolean)),
          ] as string[];
          const skuIds = [
            ...new Set((items || []).map((item: any) => item.sku_id).filter(Boolean)),
          ] as string[];

          const [productsData, variantMapRaw] = await Promise.all([
            fetchPurchaseReturnProductsByIds(orgId, productIds, "id, product_name, brand, style, hsn_code, uom"),
            fetchVariantColorsByIds(skuIds),
          ]);

          const productRows = Array.isArray(productsData) ? productsData : [];
          const productMap = new Map(productRows.map((p) => [p.id, p]));
          const variantMap = coerceToMap<string, { color?: string; mrp?: number }>(variantMapRaw);

          const loadedItems: LineItem[] = (items || []).map((item: any) => {
            const product = productMap.get(item.product_id);
            const variant = variantMap.get(item.sku_id);
            return {
              temp_id: item.id,
              product_id: item.product_id,
              sku_id: item.sku_id,
              product_name: product?.product_name || "Unknown",
              size: item.size,
              color: item.color || variant?.color || "",
              uom: product?.uom || "NOS",
              qty: Number(item.qty) || 0,
              pur_price: item.pur_price,
              gst_per: item.gst_per,
              hsn_code: item.hsn_code || product?.hsn_code || "",
              barcode: item.barcode || "",
              line_total: item.line_total,
              brand: product?.brand || "",
              style: product?.style || "",
              ...derivePurchaseReturnLineDiscount(item),
              mrp: variant?.mrp ?? 0,
            };
          });

          if (cancelled || loadGen !== loadReturnGenRef.current) return;
          const baseline = new Map<string, number>();
          for (const item of loadedItems) {
            if (!item.sku_id) continue;
            baseline.set(
              item.sku_id,
              (baseline.get(item.sku_id) || 0) + (Number(item.qty) || 0),
            );
          }
          editBaselineQtyBySkuRef.current = baseline;
          // A GST Inclusive return reopens as Inclusive (it used to reopen as Exclusive and
          // add the GST again).
          setTaxType(
            inferPurchaseReturnTaxType({
              isDc: typedReturn.is_dc === true || (typedReturn.is_dc == null && Number(typedReturn.gst_amount || 0) === 0),
              grossAmount: Number(typedReturn.gross_amount || 0),
              gstAmount: Number(typedReturn.gst_amount || 0),
              lineTotal:
                loadedItems.reduce((sum, it) => sum + (Number(it.line_total) || 0), 0) +
                loadedManualLines.reduce((sum, it) => sum + (Number(it.line_total) || 0), 0),
            }),
          );
          setLineItems(loadedItems);
          editHadManualLinesRef.current = loadedManualLines.length > 0;
          setManualLines(loadedManualLines);
        };

        await Promise.race([
          loadWork(),
          new Promise<never>((_, reject) => {
            setTimeout(
              () => reject(new Error("Loading timed out. Check your connection and try again.")),
              loadTimeoutMs
            );
          }),
        ]);
      } catch (error) {
        if (cancelled || loadGen !== loadReturnGenRef.current) return;
        console.error("Error loading return:", error);
        const message =
          error instanceof Error ? error.message : "Failed to load purchase return";
        setReturnLoadError(message);
        toast({
          title: "Error",
          description: message,
          variant: "destructive",
        });
      } finally {
        if (!cancelled && loadGen === loadReturnGenRef.current) {
          setLoadingReturn(false);
        }
      }
    };

    loadReturnData();

    return () => {
      cancelled = true;
    };
  }, [
    editId,
    currentOrganization?.id,
    orgLoading,
    returnPreview,
    returnLoadRetryKey,
    hydrateReturnHeader,
    toast,
  ]);

  // Fetch suppliers
  const { data: suppliers = [] } = useQuery({
    queryKey: ["suppliers", currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return [];
      return fetchAllSuppliers(currentOrganization.id);
    },
    enabled: !!currentOrganization?.id,
  });

  // Keep lineItemsRef in sync
  useEffect(() => {
    lineItemsRef.current = lineItems;
  }, [lineItems]);

  const lastInputTimeRef = useRef(0);
  const processingBarcodeRef = useRef(false);

  const barcodeScanner = useBarcodeScanner({
    minBarcodeLength: 4,
    maxKeystrokeInterval: 50,
    autoSubmitDelay: 120,
  });

  useEffect(() => {
    const totals = calculatePurchaseReturnTotals(
      [...lineItems, ...manualLines.filter(isFilledManualLine)],
      taxType,
      discountAmount,
    );
    setGrossAmount(totals.grossAmount);
    setGstAmount(totals.gstAmount);
    setNetAmount(totals.netAmount);
  }, [lineItems, manualLines, taxType, discountAmount]);

  const hasAnyLine = lineItems.length > 0 || manualLines.some(isFilledManualLine);

  // Net before round off (DC: no GST), and the final net the return is saved at.
  const netBeforeRoundOff = taxType === "dc" ? round2(grossAmount - discountAmount) : netAmount;
  const finalNetAmount = round2(netBeforeRoundOff + roundOff);

  useEffect(() => {
    if (roundOffManual) return;
    setRoundOff(hasAnyLine ? purchaseReturnAutoRoundOff(netBeforeRoundOff) : 0);
  }, [netBeforeRoundOff, roundOffManual, hasAnyLine]);

  // If DC mode is enabled, force per-line GST% to 0 so save/print are consistent.
  useEffect(() => {
    if (!isDC) return;
    setLineItems((prev) => {
      const needsUpdate = prev.some((it) => (it.gst_per || 0) !== 0);
      if (!needsUpdate) return prev;
      return prev.map((it) => ({ ...it, gst_per: 0 }));
    });
  }, [isDC, lineItems]);

  const linesGrossForDiscount = () =>
    lineItems.reduce((sum, r) => sum + r.line_total, 0) +
    manualLines.filter(isFilledManualLine).reduce((sum, r) => sum + r.line_total, 0);

  const addManualLine = () => {
    setManualLines((prev) => [...prev, emptyManualLine(isDC ? 0 : 18)]);
  };
  const updateManualLine = (id: string, patch: Partial<PurchaseReturnManualLine>) => {
    setManualLines((prev) => prev.map((l) => (l.id === id ? withManualLineTotal({ ...l, ...patch }) : l)));
  };
  const removeManualLine = (id: string) => {
    setManualLines((prev) => prev.filter((l) => l.id !== id));
  };

  // Sync discount percent and amount
  const handleDiscountPercentChange = (percent: number) => {
    setDiscountPercent(percent);
    const gross = linesGrossForDiscount();
    setDiscountAmount(round2(gross * percent / 100));
  };

  const handleDiscountAmountChange = (amount: number) => {
    setDiscountAmount(amount);
    const gross = linesGrossForDiscount();
    setDiscountPercent(gross > 0 ? round2((amount / gross) * 100) : 0);
  };

  // Get price from a specific purchase bill's items for a given variant
  const getPriceFromBill = async (skuId: string, specificBillId?: string): Promise<number | null> => {
    try {
      let query = supabase
        .from('purchase_items')
        .select('pur_price, line_total, qty')
        .eq('sku_id', skuId)
        .is('deleted_at', null);

      if (specificBillId) {
        query = query.eq('bill_id', specificBillId);
      } else {
        query = query.order('created_at', { ascending: false }).limit(1);
      }

      const { data } = await query.maybeSingle();
      if (!data) return null;
      if (data.pur_price && data.pur_price > 0) return data.pur_price;
      if (data.line_total && data.qty) return data.line_total / data.qty;
      return null;
    } catch {
      return null;
    }
  };

  const VARIANT_SELECT = `
    id,
    size,
    color,
    pur_price,
    sale_price,
    mrp,
    barcode,
    stock_qty,
    active,
    deleted_at,
    product_id,
    products (
      id,
      product_name,
      brand,
      style,
      hsn_code,
      gst_per,
      purchase_gst_percent,
      uom,
      organization_id,
      deleted_at
    )
  `;

  const mapVariantFromDbRow = useCallback((v: Record<string, unknown>): ProductVariant | null => {
    const products = v.products as Record<string, unknown> | null;
    if (!products || products.deleted_at) return null;
    if (products.organization_id !== currentOrganization?.id) return null;
    return {
      id: String(v.id),
      product_id: String(products.id || ""),
      size: String(v.size || ""),
      color: String(v.color || ""),
      pur_price: Number(v.pur_price || 0),
      sale_price: Number(v.sale_price || 0),
      barcode: String(v.barcode || ""),
      product_name: String(products.product_name || ""),
      brand: String(products.brand || ""),
      style: String(products.style || ""),
      gst_per: Number(products.purchase_gst_percent ?? products.gst_per ?? 0),
      hsn_code: String(products.hsn_code || ""),
      stock_qty: Number(v.stock_qty || 0),
      mrp: Number(v.mrp ?? 0),
      uom: String(products.uom || "NOS"),
    };
  }, [currentOrganization?.id]);

  /** Every active row with this barcode (PRC: one code, many sale prices — one row per price). */
  const lookupVariantsByBarcode = useCallback(
    async (raw: string): Promise<{ variants: ProductVariant[]; barcode: string }> => {
      if (!currentOrganization?.id) return { variants: [], barcode: raw };

      const lookup = await lookupVariantRowsByScan(
        currentOrganization.id,
        raw,
        VARIANT_SELECT,
        supabase,
      );
      const variants = lookup.rows
        .map((row) => mapVariantFromDbRow(row))
        .filter(Boolean) as ProductVariant[];
      if (lookup.resolvedVia === "variant-fuzzy" && variants.length > 1) {
        // "Barcode contains" hits: only keep the exact code when it is there.
        const exact = pickBestVariantScanRow(lookup.rows, lookup.scanCandidates);
        const exactCode = String(exact?.barcode ?? "").trim().toLowerCase();
        const sameCode = variants.filter((v) => v.barcode.trim().toLowerCase() === exactCode);
        return { variants: sameCode.length > 0 ? sameCode : variants.slice(0, 1), barcode: lookup.matchedCandidate };
      }
      return { variants, barcode: lookup.matchedCandidate };
    },
    [currentOrganization?.id, mapVariantFromDbRow],
  );

  const fetchSearchVariants = useCallback(
    async (query: string): Promise<ProductVariant[]> => {
      if (!query || !currentOrganization?.id) return [];
      const orgId = currentOrganization.id;

      const esc = query.replace(/[%_,]/g, "");
      // Bounded: a common word (SHIRT) in a shop with thousands of old imported items put every
      // product id into the next request's URL, which then failed and the search showed nothing.
      const { data: matchingProducts } = await supabase
        .from("products")
        .select("id")
        .eq("organization_id", orgId)
        .is("deleted_at", null)
        .or(`product_name.ilike.${pgFilterValue(`%${esc}%`)},brand.ilike.${pgFilterValue(`%${esc}%`)},style.ilike.${pgFilterValue(`%${esc}%`)},category.ilike.${pgFilterValue(`%${esc}%`)}`)
        .limit(PRODUCT_SEARCH_LIMIT);

      const productIds = matchingProducts?.map((p) => p.id) || [];

      let variantsQuery = supabase
        .from("product_variants")
        .select(VARIANT_SELECT)
        .eq("organization_id", orgId)
        .eq("active", true)
        .is("deleted_at", null);

      if (productIds.length > 0) {
        variantsQuery = variantsQuery.or(`barcode.ilike.${pgFilterValue(`%${esc}%`)},product_id.in.(${productIds.join(",")})`);
      } else {
        variantsQuery = variantsQuery.ilike("barcode", `%${esc}%`);
      }

      const { data, error } = await variantsQuery.limit(300);
      if (error) throw error;

      let rows = (data || []) as Record<string, unknown>[];

      // Short product code (PRC 95, 111): "barcode contains" fills the list with 950, 1950, 1111…
      // so the item whose barcode IS that code was left out. Read it exactly and list it first.
      let exactCodeIds = new Set<string>();
      const shortCode = normalizeProductSearchTerm(query);
      if (isShortNumericProductCode(shortCode)) {
        const { data: exactRows } = await supabase
          .from("product_variants")
          .select(VARIANT_SELECT)
          .eq("organization_id", orgId)
          .eq("barcode", shortCode)
          .eq("active", true)
          .is("deleted_at", null)
          .limit(100);
        if (exactRows && exactRows.length > 0) {
          exactCodeIds = new Set(exactRows.map((r) => String((r as { id: string }).id)));
          rows = [
            ...(exactRows as Record<string, unknown>[]),
            ...rows.filter((r) => !exactCodeIds.has(String(r.id))),
          ];
        }
      }

      const results = rows
        .map((v) => mapVariantFromDbRow(v))
        .filter(Boolean) as ProductVariant[];

      const sorted = sortSearchResults(results, query, {
        barcode: "barcode",
        productName: "product_name",
      });
      if (exactCodeIds.size === 0) return sorted;
      return [
        ...sorted.filter((r) => exactCodeIds.has(r.id)),
        ...sorted.filter((r) => !exactCodeIds.has(r.id)),
      ];
    },
    [currentOrganization?.id, mapVariantFromDbRow],
  );

  const searchProducts = useCallback(
    async (query: string) => {
      if (!query || query.length < 1 || !currentOrganization?.id) {
        setSearchResults([]);
        return;
      }

      setIsSearching(true);
      try {
        const sortedResults = await fetchSearchVariants(query);
        setSearchResults(sortedResults);
        setShowSearch(sortedResults.length > 0);
      } catch (error: unknown) {
        console.error(error);
        toast({
          title: "Error",
          description: "Failed to search products",
          variant: "destructive",
        });
      } finally {
        setIsSearching(false);
      }
    },
    [currentOrganization?.id, fetchSearchVariants, toast],
  );

  const openStockAlert = useCallback((message: string) => {
    setStockAlertMessage(message);
    setStockAlertOpen(true);
  }, []);

  /** Stock that can go back to the supplier (on edit, this return's own qty counts as free). */
  const availableReturnQty = useCallback(
    (variant: { id?: string; stock_qty?: number | string | null }) => {
      const baselineCredit = isEditMode
        ? editBaselineQtyBySkuRef.current.get(String(variant.id ?? "")) || 0
        : 0;
      return Math.max(0, (Number(variant.stock_qty) || 0) + baselineCredit);
    },
    [isEditMode],
  );

  const addVariantToReturn = useCallback(
    async (variant: ProductVariant) => {
      const currentItems = lineItemsRef.current;
      const existingItem = currentItems.find((item) => item.sku_id === variant.id);
      // On edit, stock_qty already excludes this return — credit baseline qty back (same as RPC).
      const baselineCredit = isEditMode
        ? editBaselineQtyBySkuRef.current.get(variant.id) || 0
        : 0;
      const available = Math.max(0, (Number(variant.stock_qty) || 0) + baselineCredit);
      const label = purchaseReturnLineLabel(variant.product_name, variant.size);

      if (existingItem) {
        const lineUom = existingItem.uom || variant.uom || "NOS";
        const nextQty = nextReturnQty(existingItem.qty, lineUom);
        if (nextQty > available) {
          openStockAlert(
            `${label}\nRequested ${formatReturnStockQty(nextQty)}, available ${formatReturnStockQty(available)}.`,
          );
          return;
        }
        setLineItems((prev) =>
          prev.map((item) => {
            if (item.temp_id !== existingItem.temp_id) return item;
            const updated = { ...item, qty: nextQty };
            const baseAmount = updated.qty * updated.pur_price;
            updated.discount_amount = round2(baseAmount * (updated.discount_percent / 100));
            updated.line_total = round2(baseAmount - updated.discount_amount);
            return updated;
          }),
        );
        toast({
          title: "Quantity Updated",
          description: `${variant.product_name} - ${variant.size} (Qty: ${nextQty})`,
        });
        return;
      }

      if (available <= 0) {
        openStockAlert(`${label}\nAvailable: 0. This item cannot be returned.`);
        return;
      }

      const fetchedPrice = await getPriceFromBill(variant.id, originalBillId || undefined);
      const unitPrice = fetchedPrice ?? variant.pur_price;
      const lineUom = variant.uom || "NOS";
      const initialQty = defaultReturnQty(lineUom);
      const newItem: LineItem = {
        temp_id: `${Date.now()}-${Math.random()}`,
        product_id: variant.product_id,
        sku_id: variant.id,
        product_name: variant.product_name,
        size: variant.size,
        color: variant.color,
        uom: lineUom,
        qty: initialQty,
        pur_price: unitPrice,
        gst_per: variant.gst_per || (typeof defaultTaxRate === "number" ? defaultTaxRate : Number(defaultTaxRate) || 0),
        hsn_code: variant.hsn_code,
        barcode: variant.barcode,
        line_total: round2(unitPrice * initialQty),
        brand: variant.brand,
        style: variant.style || "",
        discount_percent: 0,
        discount_amount: 0,
        mrp: variant.mrp ?? 0,
      };
      setLineItems((prev) => [...prev, newItem]);
      toast({
        title: "Item Added",
        description: `${variant.product_name} - ${variant.size}`,
      });
    },
    [toast, originalBillId, defaultTaxRate, openStockAlert, isEditMode],
  );

  /** POS-style: scan / Enter adds line directly; dropdown only for slow manual typing. */
  const searchAndAddProduct = useCallback(
    async (searchTerm: string, options?: { fromScan?: boolean }) => {
      const trimmed = normalizeProductSearchTerm(searchTerm);
      if (!trimmed || !currentOrganization?.id) return;
      if (processingBarcodeRef.current) return;

      processingBarcodeRef.current = true;
      barcodeScanner.markSubmitted(trimmed);
      barcodeScanner.cancelAutoSubmit();

      try {
        const wasDoubledScan = isDoubledNumericBarcode(trimmed);
        let { variants: matches, barcode: matchedCode } = await lookupVariantsByBarcode(trimmed);

        if (matches.length === 0) {
          const candidates = expandBarcodeScanCandidates(trimmed);
          for (const candidate of candidates) {
            const results = await fetchSearchVariants(candidate);
            if (results.length === 0) continue;
            const exact = results.filter(
              (r) => r.barcode.trim().toLowerCase() === candidate.toLowerCase(),
            );
            matches = exact.length > 0 ? exact : [results[0]];
            matchedCode = candidate;
            break;
          }
        }

        // One barcode, several sale prices (PRC, Jockey old/new stock): pick the price like POS.
        let variant: ProductVariant | null = matches[0] ?? null;
        if (matches.length > 1) {
          const picker = resolveBarcodeScanPicker(
            matches.map((m) => ({
              product: { product_name: m.product_name },
              variant: { ...m, mrp: m.mrp ?? 0, sale_price: m.sale_price ?? 0 },
            })),
            (m) => availableReturnQty(m.variant) > 0,
          );
          if (picker.showMrpDialog) {
            setSearchQuery("");
            setShowSearch(false);
            setSearchResults([]);
            barcodeScanner.reset();
            setPricePicker({
              barcode: matchedCode || trimmed,
              choices: picker.mrpDialogChoices.map((c) => c.variant as ProductVariant),
            });
            return;
          }
          if (picker.showProductPicker) {
            setSearchQuery(trimmed);
            setSearchResults(picker.productPickerChoices.map((c) => c.variant as ProductVariant));
            setShowSearch(true);
            return;
          }
          variant = (picker.autoPick?.variant as ProductVariant | undefined) ?? matches[0];
        }

        if (!variant) {
          toast({
            title: "Product not found",
            description: wasDoubledScan
              ? `No product for doubled scan "${trimmed}". Try scanning once slowly, or check scanner suffix settings.`
              : `No product for barcode "${trimmed}"`,
            variant: "destructive",
          });
          setSearchQuery("");
          barcodeScanner.reset();
          return;
        }

        await addVariantToReturn(variant);
        if (wasDoubledScan) {
          toast({
            title: "Scanner sent barcode twice",
            description: `Matched ${variant.barcode} (${variant.product_name}). Field cleared — scan once per item.`,
          });
        }
        setSearchQuery("");
        setShowSearch(false);
        setSearchResults([]);
        setTimeout(() => searchInputRef.current?.focus(), 50);
      } finally {
        setTimeout(() => {
          processingBarcodeRef.current = false;
        }, 150);
      }
    },
    [
      currentOrganization?.id,
      lookupVariantsByBarcode,
      fetchSearchVariants,
      addVariantToReturn,
      availableReturnQty,
      toast,
      barcodeScanner,
    ],
  );

  useEffect(() => {
    if (!searchQuery || searchQuery.length < 1) {
      // Keep the same empty list: this effect also runs when barcodeScanner / searchProducts
      // change (every render), and a new [] each time redrew the screen without end (Dec 2026,
      // the PC fully busy while Purchase Return was open).
      setSearchResults((prev) => (prev.length === 0 ? prev : []));
      setShowSearch(false);
      return;
    }
    if (processingBarcodeRef.current) return;

    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    const now = Date.now();
    const delta = now - lastInputTimeRef.current;
    if (
      barcodeScanner.detectScannerInput(searchQuery, delta) ||
      barcodeScanner.isScannerInput
    ) {
      return;
    }

    searchTimeoutRef.current = setTimeout(() => {
      void searchProducts(searchQuery);
    }, 300);

    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, [searchQuery, barcodeScanner, searchProducts]);

  // Load items from a specific purchase bill (matches Purchase Entry "Supplier Invoice No" first, then software bill no)
  const loadBillByNumber = async () => {
    if (!returnData.original_bill_number.trim() || !currentOrganization) return;
    setLoadingBill(true);
    setBillLoaded(false);
    setOriginalBillId('');
    try {
      const searchTerm = returnData.original_bill_number.trim();
      const billSelect = `id, supplier_id, supplier_name, is_dc_purchase, bill_date, supplier_invoice_no, software_bill_no, purchase_items(id, sku_id, product_id, product_name, size, color, qty, pur_price, gst_per, hsn_code, barcode, line_total, brand, style, mrp)`;

      const baseQuery = () =>
        supabase
          .from("purchase_bills")
          .select(billSelect)
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null);

      const withSupplier = (q: ReturnType<typeof baseQuery>) =>
        returnData.supplier_id ? q.eq("supplier_id", returnData.supplier_id) : q;

      type PickOutcome =
        | { status: "ok"; bill: Record<string, unknown> }
        | { status: "ambiguous" }
        | { status: "empty" };

      const pickOne = async (q: ReturnType<typeof baseQuery>, ambiguousMsg: string): Promise<PickOutcome> => {
        const scoped = withSupplier(q);
        const { data: rows, error } = await scoped.order("bill_date", { ascending: false }).limit(2);
        if (error) throw error;
        if (!rows?.length) return { status: "empty" };
        if (rows.length > 1 && !returnData.supplier_id) {
          toast({ title: "Select supplier", description: ambiguousMsg, variant: "destructive" });
          return { status: "ambiguous" };
        }
        return { status: "ok", bill: rows[0] as Record<string, unknown> };
      };

      let invPick = await pickOne(
        baseQuery().eq("supplier_invoice_no", searchTerm),
        `Several bills use supplier invoice "${searchTerm}". Choose the supplier, then Load Items again.`
      );
      if (invPick.status === "ambiguous") return;

      let bill: Record<string, unknown> | null =
        invPick.status === "ok" ? invPick.bill : null;

      if (!bill) {
        const softPick = await pickOne(
          baseQuery().eq("software_bill_no", searchTerm),
          `Several bills match software bill no "${searchTerm}". Choose the supplier, then Load Items again.`
        );
        if (softPick.status === "ambiguous") return;
        bill = softPick.status === "ok" ? softPick.bill : null;
      }

      if (!bill) {
        toast({
          title: "Not Found",
          description: returnData.supplier_id
            ? `No purchase bill for this supplier with supplier invoice or software bill "${searchTerm}".`
            : `No purchase bill with supplier invoice no. or software bill no. "${searchTerm}".`,
          variant: "destructive",
        });
        return;
      }

      // Auto-fill supplier if not already set
      if (!returnData.supplier_id && bill.supplier_id) {
        setReturnData((prev) => ({
          ...prev,
          supplier_id: bill.supplier_id as string,
          supplier_name: (bill.supplier_name as string) || prev.supplier_name,
        }));
      }

      // Auto-detect DC bill: delivery challan (no GST)
      const isBillDC = !!(bill as any).is_dc_purchase;
      if (isBillDC) {
        setTaxType('dc');
        toast({ title: 'DC bill detected — return will be saved as Delivery Challan (no GST).' });
      }

      const rawItems: any[] = (bill as any).purchase_items || [];
      const skuIds = [...new Set(rawItems.map((i) => i.sku_id).filter(Boolean))] as string[];
      const productIds = [...new Set(rawItems.map((i) => i.product_id).filter(Boolean))] as string[];
      const uomByProductId = new Map<string, string>();
      const productById = new Map<string, PurchaseReturnProductLookup>();
      if (productIds.length > 0) {
        const productsData = await fetchPurchaseReturnProductsByIds(
          currentOrganization.id,
          productIds,
          "id, uom, style, hsn_code",
        );
        productsData.forEach((p) => {
          uomByProductId.set(p.id, p.uom || "NOS");
          productById.set(p.id, p);
        });
      }
      const stockBySku = new Map<string, number>();
      if (skuIds.length > 0) {
        const { data: variantsData, error: varErr } = await supabase
          .from("product_variants")
          .select("id, stock_qty, products(organization_id)")
          .in("id", skuIds);
        if (varErr) throw varErr;
        for (const v of variantsData || []) {
          const row = v as { id: string; stock_qty?: number; products?: { organization_id?: string } | null };
          if (row.products?.organization_id === currentOrganization.id) {
            stockBySku.set(row.id, Math.max(0, Number(row.stock_qty) || 0));
          }
        }
      }

      const skippedNames: string[] = [];
      const items: LineItem[] = [];
      let rowIdx = 0;
      for (const item of rawItems) {
        const purchasedQty = Math.max(0, Number(item.qty) || 0);
        const stockQty = item.sku_id ? (stockBySku.get(item.sku_id) ?? 0) : 0;
        const returnQty = Math.min(purchasedQty, stockQty);
        if (returnQty <= 0) {
          if (purchasedQty > 0) {
            skippedNames.push((item.product_name || "Item").trim() || "Item");
          }
          continue;
        }

        const pur_price = Number(item.pur_price) || 0;
        const { discount_percent, discount_amount, line_total } = inferPurchaseLineDiscount({
          purchasedQty,
          returnQty,
          purPrice: pur_price,
          storedLineTotal: Number(item.line_total) || 0,
        });

        items.push({
          temp_id: `${Date.now()}-${rowIdx}-${Math.random().toString(36).slice(2, 9)}`,
          product_id: item.product_id,
          sku_id: item.sku_id,
          product_name: item.product_name || '',
          size: item.size || '',
          color: item.color || '',
          uom: uomByProductId.get(item.product_id) || "NOS",
          qty: returnQty,
          pur_price,
          gst_per: isBillDC ? 0 : (Number(item.gst_per) || 0),
          hsn_code: item.hsn_code || productById.get(item.product_id)?.hsn_code || '',
          barcode: item.barcode || '',
          line_total,
          brand: item.brand || '',
          style: item.style || productById.get(item.product_id)?.style || '',
          discount_percent,
          discount_amount,
          mrp: Number(item.mrp ?? 0),
        });
        rowIdx += 1;
      }

      if (items.length === 0) {
        toast({
          title: "Nothing to return",
          description:
            skippedNames.length > 0
              ? `No current stock for loaded lines (${skippedNames.slice(0, 5).join(", ")}${skippedNames.length > 5 ? "…" : ""}). Purchase qty is capped by stock.`
              : "This bill has no line items, or stock is zero for every line.",
          variant: "destructive",
        });
        return;
      }

      setOriginalBillId(bill.id as string);
      // A bill received into a godown (step 3c): its goods go back out of there unless the user picks another.
      if (!isEditMode && returnGodown.visible && bill.id) {
        void fetchPurchaseBillGodown(String(bill.id))
          .then((godownId) => {
            if (godownId && returnGodown.choices.some((g) => g.id === godownId && g.is_active)) {
              returnGodown.setValue(godownId);
            }
          })
          .catch(() => undefined);
      }
      setLineItems(items);
      setBillLoaded(true);
      const skipNote =
        skippedNames.length > 0
          ? ` ${skippedNames.length} line(s) skipped (no stock).`
          : "";
      toast({
        title: "Bill Loaded",
        description: `${items.length} item(s) loaded — qty = min(purchase qty, current stock).${skipNote}`,
      });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message || 'Failed to load bill', variant: 'destructive' });
    } finally {
      setLoadingBill(false);
    }
  };

  const handleProductSelect = async (variant: ProductVariant) => {
    await addVariantToReturn(variant);
    setSearchQuery("");
    setShowSearch(false);
    setSearchResults([]);
    setTimeout(() => searchInputRef.current?.focus(), 100);
  };

  const updateLineItem = (temp_id: string, field: keyof LineItem, value: any) => {
    setLineItems((prev) =>
      prev.map((item) => {
        if (item.temp_id === temp_id) {
          const updated = { ...item, [field]: value };
          // Calculate base amount
          const baseAmount = updated.qty * updated.pur_price;
          
          // Handle discount changes
          // Money to the paisa, the discount % to 2 places, like the purchase bill.
          if (field === "discount_percent") {
            updated.discount_amount = round2(baseAmount * (updated.discount_percent / 100));
          } else if (field === "discount_amount") {
            updated.discount_percent = baseAmount > 0 ? round2((updated.discount_amount / baseAmount) * 100) : 0;
          } else if (field === "qty" || field === "pur_price") {
            // Recalculate discount amount when qty or price changes
            updated.discount_amount = round2(baseAmount * (updated.discount_percent / 100));
          }

          // Calculate line total after discount
          updated.line_total = round2(baseAmount - updated.discount_amount);
          return updated;
        }
        return item;
      })
    );
  };

  const removeLineItem = (temp_id: string) => {
    setLineItems((prev) => prev.filter((item) => item.temp_id !== temp_id));
  };

  const handleSupplierChange = (supplierId: string) => {
    const supplier = suppliers.find(s => s.id === supplierId);
    if (supplier) {
      setReturnData({
        ...returnData,
        supplier_id: supplier.id,
        supplier_name: supplier.supplier_name,
      });
    }
  };

  const handleSave = async () => {
    // PRIMARY GUARD: synchronous ref (React state updates are async — `loading` check is insufficient against rapid double-clicks)
    if (savingRef.current) return;
    if (loading) return;
    savingRef.current = true;
    try {
      await handleSaveInner();
    } finally {
      savingRef.current = false;
    }
  };

  const handleSaveInner = async () => {
    const isMissingDcColumnError = (err: any) => {
      const msg = (err?.message || String(err || "")).toLowerCase();
      return msg.includes("is_dc") && (msg.includes("column") || msg.includes("schema cache"));
    };

    const stripIsDcFromItems = (items: Array<Record<string, any>>) =>
      items.map(({ is_dc, ...rest }) => rest);

    if (!returnData.supplier_id) {
      toast({
        title: "Error",
        description: "Please select a supplier",
        variant: "destructive",
      });
      return;
    }

    const filledManualLines = manualLines.filter(isFilledManualLine);
    if (lineItems.length === 0 && filledManualLines.length === 0) {
      toast({
        title: "Error",
        description: "Please add at least one item or manual line",
        variant: "destructive",
      });
      return;
    }
    for (let i = 0; i < filledManualLines.length; i++) {
      const problem = manualLineProblem(filledManualLines[i], i);
      if (problem) {
        toast({ title: "Manual line", description: problem, variant: "destructive" });
        return;
      }
    }
    // Manual lines are kept in purchase_returns.manual_lines (SQL207). Stop before saving if the
    // column is missing, or the totals would include lines that are not saved.
    const sendManualLines = filledManualLines.length > 0 || (isEditMode && editHadManualLinesRef.current);
    if (filledManualLines.length > 0) {
      const { error: colErr } = await supabase.from("purchase_returns" as any).select("manual_lines").limit(1);
      if (colErr) {
        toast({
          title: "Manual lines",
          description: isMissingManualLinesColumnError(colErr) ? MANUAL_LINES_SQL_MISSING_MESSAGE : colErr.message,
          variant: "destructive",
        });
        return;
      }
    }

    // Settings -> Purchase -> "Allow typing the return number": a changed number is kept.
    const typedReturnNumber = isEditMode
      ? null
      : typedReturnNumberToSave(returnNumber, shownReturnNumber, canTypeReturnNumber);
    if (typedReturnNumber) {
      const problem = typedReturnNumberProblem(typedReturnNumber);
      if (problem) {
        toast({ title: "Return No.", description: problem, variant: "destructive" });
        return;
      }
    }

    setLoading(true);
    try {
      // Client UX pre-check (DB trigger remains the authority against concurrent stock moves)
      const skuIds = [
        ...new Set(lineItems.map((item) => item.sku_id).filter(Boolean)),
      ] as string[];
      if (skuIds.length > 0 && currentOrganization?.id) {
        const { data: variantsData, error: stockErr } = await supabase
          .from("product_variants")
          .select("id, stock_qty, products(organization_id)")
          .in("id", skuIds);
        if (stockErr) throw stockErr;

        const stockBySku = new Map<string, number>();
        for (const v of variantsData || []) {
          const row = v as {
            id: string;
            stock_qty?: number;
            products?: { organization_id?: string } | null;
          };
          if (row.products?.organization_id === currentOrganization.id) {
            // Edit: credit qty already deducted by this return (matches update_purchase_return_items RPC).
            const baseline = isEditMode
              ? editBaselineQtyBySkuRef.current.get(row.id) || 0
              : 0;
            stockBySku.set(row.id, Math.max(0, (Number(row.stock_qty) || 0) + baseline));
          }
        }

        const failingLines = lineItems
          .filter((item) => item.sku_id)
          .map((item) => {
            const available = stockBySku.has(item.sku_id)
              ? (stockBySku.get(item.sku_id) as number)
              : isEditMode
                ? editBaselineQtyBySkuRef.current.get(item.sku_id) || 0
                : 0;
            return { item, available };
          })
          .filter(({ item, available }) => item.qty > available);

        if (failingLines.length > 0) {
          const message = failingLines
            .map(
              ({ item, available }) =>
                `${purchaseReturnLineLabel(item.product_name, item.size)}\nRequested ${formatReturnStockQty(item.qty)}, available ${formatReturnStockQty(available)}.`,
            )
            .join("\n\n");
          openStockAlert(message);
          return;
        }
      }

      // Industrial mode: the godown picked in "Return from" must have the goods (says why if not).
      const godownOk = await returnGodown.checkBeforeSave(
        godownDocCheckLines(lineItems.map((item) => ({ variantId: item.sku_id, quantity: item.qty }))),
      );
      if (!godownOk) return;

      const paymentMethodForReturnRow: string | null =
        refundSettlement === "immediate_refund" ? refundPaymentMethod : null;

      const isDC = taxType === "dc";

      if (isEditMode && editId) {
        // Update existing return
        const updatePayload: any = {
          supplier_id: returnData.supplier_id,
          supplier_name: returnData.supplier_name,
          original_bill_number: returnData.original_bill_number || null,
          return_date: format(returnDate, "yyyy-MM-dd"),
          gross_amount: grossAmount,
          is_dc: isDC,
          gst_amount: isDC ? 0 : gstAmount,
          net_amount: finalNetAmount,
          round_off: roundOff,
          notes: returnData.notes || null,
          payment_method: paymentMethodForReturnRow,
        };
        const fallbackUpdatePayload = (() => {
          const { is_dc: _ignore, ...rest } = updatePayload;
          return rest;
        })();
        updatePayload.discount_amount = discountAmount;
        updatePayload.discount_percent = discountPercent;
        if (sendManualLines) {
          const ml = manualLinesForSave(manualLines, isDC);
          updatePayload.manual_lines = ml.length > 0 ? ml : null;
          fallbackUpdatePayload.manual_lines = updatePayload.manual_lines;
        }
        const itemsPayload = lineItems.map((item) => buildPurchaseReturnItemPayload(item, isDC));

        // Run the two independent operations in parallel for faster save.
        // Note: missing column errors can be thrown (not only returned in `{ error }`), so we retry in catch.
        const updateReturnPromise = (async () => {
          try {
            const { error } = await withoutRoundOffIfMissing(updatePayload, (p) =>
              supabase.from("purchase_returns" as any).update(p).eq("id", editId),
            );

            if (!error) return { error: null as any };
            if (!isMissingDcColumnError(error)) return { error };

            const { error: fallbackError } = await withoutRoundOffIfMissing(fallbackUpdatePayload, (p) =>
              supabase.from("purchase_returns" as any).update(p).eq("id", editId),
            );
            return { error: fallbackError };
          } catch (err: any) {
            if (!isMissingDcColumnError(err)) throw err;

            const { error: fallbackError } = await withoutRoundOffIfMissing(fallbackUpdatePayload, (p) =>
              supabase.from("purchase_returns" as any).update(p).eq("id", editId),
            );
            return { error: fallbackError };
          }
        })();

        const [updateReturnRes, rpcRes] = await Promise.all([
          updateReturnPromise,
          supabase.rpc(
            'update_purchase_return_items' as any,
            { p_return_id: editId, p_items: itemsPayload as any }
          ),
        ]);

        if (updateReturnRes?.error) throw updateReturnRes.error;
        if (rpcRes?.error) throw rpcRes.error;
        if (rpcRes?.data && !(rpcRes.data as any).success) {
          throw new Error((rpcRes.data as any).error || 'Update failed');
        }

        // The supplier balance counts the CN voucher: keep it at the new return amount.
        if (!isDC && currentOrganization?.id) {
          const cnSync = await syncEditedReturnCreditNote(supabase, currentOrganization.id, editId, finalNetAmount);
          if (cnSync.plan === "warn") {
            toast({
              title: "Credit note not changed",
              description: cnSync.error
                ? `Return saved, but its credit note could not be updated: ${cnSync.error}`
                : `Return saved. Its credit note (₹${(cnSync.oldAmount ?? 0).toFixed(2)}) is already on a bill or refunded, so it was not changed to ₹${finalNetAmount.toFixed(2)}.`,
              variant: "destructive",
            });
          }
        }

        const acctEditPr = await getAccountingEngineSettingsRow(currentOrganization!.id, supabase);
        if (!isDC && isAccountingEngineEnabled(acctEditPr as { accounting_engine_enabled?: boolean } | null)) {
          try {
            await deleteJournalEntryByReference(currentOrganization!.id, "PurchaseReturn", editId, supabase);
            await bestEffortWrite(
              "purchase-return:journal-pending",
              () => (supabase as any).from("purchase_returns").update({ journal_status: "pending", journal_error: null }).eq("id", editId),
              { organizationId: currentOrganization?.id, recordId: editId },
            );
            await recordPurchaseReturnJournalEntry(
              editId,
              currentOrganization!.id,
              finalNetAmount,
              format(returnDate, "yyyy-MM-dd"),
              `Purchase return ${returnNumber}`,
              supabase,
              paymentMethodForReturnRow
            );
            await bestEffortWrite(
              "purchase-return:journal-posted",
              () => (supabase as any).from("purchase_returns").update({ journal_status: "posted", journal_error: null }).eq("id", editId),
              { organizationId: currentOrganization?.id, recordId: editId },
            );
          } catch (glErr) {
            const errMsg = glErr instanceof Error ? glErr.message : String(glErr);
            await bestEffortWrite(
              "purchase-return:journal-failed",
              () => (supabase as any).from("purchase_returns").update({ journal_status: "failed", journal_error: errMsg.slice(0, 2000) }).eq("id", editId),
              { organizationId: currentOrganization?.id, recordId: editId },
            );
            console.error("Purchase return edit journal:", glErr);
            toast({
              title: "Ledger warning",
              description: "Purchase return was saved but the day book could not be updated.",
              variant: "destructive",
            });
          }
        } else if (isDC) {
          await bestEffortWrite(
            "purchase-return:journal-not_applicable",
            () => (supabase as any).from("purchase_returns").update({ journal_status: "not_applicable", journal_error: null }).eq("id", editId),
            { organizationId: currentOrganization?.id, recordId: editId },
          );
        }

        toast({
          title: "Success",
          description: "Purchase return updated successfully",
        });
        // Never throws: a problem only leaves the goods going out of Main, and the user is told so.
        await returnGodown.syncAfterSave(editId, true);
      } else {
        if (typedReturnNumber && (await isReturnNumberInUse(supabase, "purchase_returns", currentOrganization!.id, typedReturnNumber))) {
          toast({ title: "Return No.", description: returnNumberInUseMessage(typedReturnNumber), variant: "destructive" });
          return;
        }
        // Generate fresh return number at save time to prevent duplicate key errors
        // (a number the user typed is kept as it is).
        let freshReturnNumber = typedReturnNumber || returnNumber;
        if (!typedReturnNumber) {
          try {
            const { data: freshNum } = await supabase.rpc("generate_purchase_return_number", {
              p_organization_id: currentOrganization?.id,
            });
            if (freshNum) freshReturnNumber = freshNum;
          } catch (e) {
            console.warn("Failed to regenerate return number, using existing:", e);
          }
        }

        // Insert new purchase return
        const headerPayload: any = {
          organization_id: currentOrganization?.id,
          supplier_id: returnData.supplier_id,
          supplier_name: returnData.supplier_name,
          original_bill_number: returnData.original_bill_number || null,
          return_date: format(returnDate, "yyyy-MM-dd"),
          gross_amount: grossAmount,
          is_dc: isDC,
          gst_amount: isDC ? 0 : gstAmount,
          net_amount: finalNetAmount,
          round_off: roundOff,
          notes: returnData.notes || null,
          return_number: freshReturnNumber,
          credit_status: "pending",
          payment_method: paymentMethodForReturnRow,
          discount_amount: discountAmount,
          discount_percent: discountPercent,
        };
        if (filledManualLines.length > 0) {
          headerPayload.manual_lines = manualLinesForSave(manualLines, isDC);
        }

        // Plan Phase 2 (returns): number, header and lines in one database transaction, so a
        // return is never left without its lines. Unknown columns (is_dc before its SQL) are
        // dropped by the database. Old steps below while the SQL is missing or the switch is off.
        let returnRecord: any = null;
        // The one-transaction save needs at least one stock line; a return of manual lines only
        // goes through the steps below.
        if (lineItems.length > 0 && isAtomicBillSaveEnabled((settings as { sale_settings?: Record<string, unknown> } | null)?.sale_settings)) {
          const atomic = await saveReturnWithItemsAtomic(
            supabase,
            "purchase_return",
            currentOrganization!.id,
            headerPayload,
            lineItems.map((item) => ({
              return_id: ATOMIC_RETURN_ID_PLACEHOLDER,
              ...buildPurchaseReturnItemPayload(item, isDC),
            })) as Record<string, unknown>[],
            { manualReturnNumber: typedReturnNumber },
          );
          if (atomic) {
            returnRecord = atomic.row;
            freshReturnNumber = atomic.returnNumber;
            if (typedReturnNumber && freshReturnNumber !== typedReturnNumber) {
              // Database without the typed-number update: it took the next series number.
              const kept = await keepTypedReturnNumber(supabase, "purchase_returns", atomic.row.id, typedReturnNumber, freshReturnNumber);
              freshReturnNumber = kept.number;
              if (!kept.kept) {
                toast({
                  title: "Return No.",
                  description: `Saved as ${freshReturnNumber}: the number you typed could not be kept.`,
                  variant: "destructive",
                });
              }
            }
          }
        }
        if (!returnRecord) {
          const { is_dc: _ignoreIsDc, ...fallbackHeaderPayload } = headerPayload;
          try {
            const insertResult = await withoutRoundOffIfMissing(headerPayload, (p) =>
              supabase.from("purchase_returns" as any).insert(p).select().single(),
            );

            if (insertResult.error) {
              if (!isMissingDcColumnError(insertResult.error)) throw insertResult.error;
              const fallbackInsertResult = await withoutRoundOffIfMissing(fallbackHeaderPayload, (p) =>
                supabase.from("purchase_returns" as any).insert(p).select().single(),
              );
              if (fallbackInsertResult.error) throw fallbackInsertResult.error;
              returnRecord = fallbackInsertResult.data;
            } else {
              returnRecord = insertResult.data;
            }
          } catch (insertErr: any) {
            if (!isMissingDcColumnError(insertErr)) throw insertErr;
            const fallbackInsertResult = await withoutRoundOffIfMissing(fallbackHeaderPayload, (p) =>
              supabase.from("purchase_returns" as any).insert(p).select().single(),
            );
            if (fallbackInsertResult.error) throw fallbackInsertResult.error;
            returnRecord = fallbackInsertResult.data;
          }

          // Insert return items
          const itemsToInsertWithDc = lineItems.map((item) => ({
            return_id: (returnRecord as any).id,
            ...buildPurchaseReturnItemPayload(item, isDC),
          }));

          const itemsToInsertWithoutDc = stripIsDcFromItems(itemsToInsertWithDc as any[]);
          if (itemsToInsertWithDc.length > 0) try {
            const itemsInsertRes = await supabase
              .from("purchase_return_items" as any)
              .insert(itemsToInsertWithDc);

            if (itemsInsertRes.error) {
              if (!isMissingDcColumnError(itemsInsertRes.error)) throw itemsInsertRes.error;
              const fallbackItemsInsert = await supabase
                .from("purchase_return_items" as any)
                .insert(itemsToInsertWithoutDc as any);
              if (fallbackItemsInsert.error) throw fallbackItemsInsert.error;
            }
          } catch (itemsErr: any) {
            if (!isMissingDcColumnError(itemsErr)) throw itemsErr;
            const fallbackItemsInsert = await supabase
              .from("purchase_return_items" as any)
              .insert(itemsToInsertWithoutDc as any);
            if (fallbackItemsInsert.error) throw fallbackItemsInsert.error;
          }
        }

        const prId = (returnRecord as unknown as { id: string }).id;
        const acctPr = await getAccountingEngineSettingsRow(currentOrganization!.id, supabase);
        if (!isDC && isAccountingEngineEnabled(acctPr as { accounting_engine_enabled?: boolean } | null)) {
          try {
            await recordPurchaseReturnJournalEntry(
              prId,
              currentOrganization!.id,
              finalNetAmount,
              format(returnDate, "yyyy-MM-dd"),
              `Purchase return ${freshReturnNumber}`,
              supabase,
              paymentMethodForReturnRow
            );
            await bestEffortWrite(
              "purchase-return:journal-posted",
              () => (supabase as any).from("purchase_returns").update({ journal_status: "posted", journal_error: null }).eq("id", prId),
              { organizationId: currentOrganization?.id, recordId: prId },
            );
          } catch (glErr) {
            await bestEffortWrite(
              "purchase-return:journal-failed",
              () => (supabase as any).from("purchase_returns").update({ journal_status: "failed", journal_error: glErr instanceof Error ? glErr.message.slice(0, 2000) : String(glErr).slice(0, 2000), }).eq("id", prId),
              { organizationId: currentOrganization?.id, recordId: prId },
            );
            const rollbackAt = new Date().toISOString();
            const ctx = { organizationId: currentOrganization?.id, recordId: prId };
            await rollbackStep("purchase-return:lines", () => (supabase as any).from("purchase_return_items").delete().eq("return_id", prId), ctx);
            await rollbackStep(
              "purchase-return:header",
              () =>
                (supabase as any)
                  .from("purchase_returns")
                  .update({ deleted_at: rollbackAt, notes: "auto-rollback: items insert failed during save" })
                  .eq("id", prId),
              ctx,
            );
            throw glErr;
          }
        } else if (isDC) {
          await bestEffortWrite(
            "purchase-return:journal-not_applicable",
            () => (supabase as any).from("purchase_returns").update({ journal_status: "not_applicable", journal_error: null }).eq("id", prId),
            { organizationId: currentOrganization?.id, recordId: prId },
          );
        }

        // Auto-create credit note voucher for proper accounting
        let creditNoteFailed = false;
        try {
          // Global series: per-shop SCN-00001 numbers collided with other shops (unique index).
          const creditNoteNumber = await allocateSupplierVoucherNumber(
            supabase,
            "credit_note",
            format(returnDate, "yyyy-MM-dd"),
          );

          // Create credit note voucher
          const { data: creditNote, error: creditNoteError } = await supabase
            .from("voucher_entries")
            .insert({
              organization_id: currentOrganization?.id,
              voucher_number: creditNoteNumber,
              voucher_type: "credit_note",
              voucher_date: format(returnDate, "yyyy-MM-dd"),
              reference_type: "supplier",
              reference_id: returnData.supplier_id,
              description: `Supplier Credit Note for Purchase Return: ${freshReturnNumber}`,
              total_amount: finalNetAmount,
              created_by: user?.id ?? null,
            })
            .select()
            .single();

          if (creditNoteError) throw creditNoteError;

          // Link credit note to purchase return
          const { error: linkCnError } = await supabase
            .from("purchase_returns" as any)
            .update({ credit_note_id: creditNote?.id })
            .eq("id", (returnRecord as any).id);
          if (linkCnError) throw linkCnError;

        } catch (creditError) {
          console.error("Error creating credit note voucher:", creditError);
          // Don't fail the whole save (the return and its stock are saved), but say so.
          creditNoteFailed = true;
          void logError({ operation: "purchase-return:credit-note", organizationId: currentOrganization?.id, additionalContext: { return_id: prId } }, creditError);
        }

        toast(
          creditNoteFailed
            ? {
                title: "Saved without credit note",
                description: "The purchase return is saved, but its supplier credit note could not be created. Add it in Accounts before settling this supplier.",
                variant: "destructive",
              }
            : { title: "Success", description: "Purchase return saved successfully with credit note" },
        );
        // Never throws: a problem only leaves the goods going out of Main, and the user is told so.
        await returnGodown.syncAfterSave(prId, false);
      }

      if (currentOrganization?.id) {
        invalidateStatusBarSummary(queryClient, currentOrganization.id);
      }
      // Clear draft on successful save
      await deleteDraft();
      navigate("/purchase-returns");
    } catch (error: any) {
      console.error("Error saving purchase return:", error);
      const msg = error?.message || String(error);
      if (msg.includes("No Stock available For Return")) {
        openStockAlert(
          msg.replace("No Stock available For Return.", "Cannot save return — insufficient stock."),
        );
      } else {
        toast({
          title: "Error saving return",
          description: msg,
          variant: "destructive",
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const displayNetAmount = finalNetAmount;
  const taxableAmount = isDC ? grossAmount - discountAmount : Math.max(0, netBeforeRoundOff - gstAmount);
  const totalReturnQty = lineItems.reduce((sum, item) => sum + item.qty, 0);
  const isReturnHydrating = isEditMode && loadingReturn;
  const isReturnEditBlocked = isReturnHydrating || !!returnLoadError;

  return (
    <>
    <div
      className={cn(entryPageShellClass, "bg-slate-50 purchase-entry-page purchase-bill-readable min-h-0 relative")}
      data-entry-form
      aria-busy={isReturnHydrating}
    >
      {(isReturnHydrating || returnLoadError) && (
        <div className="absolute inset-0 z-30 flex items-start justify-center bg-white/80 px-4 pt-16 backdrop-blur-[1px]">
          <Card className="w-full max-w-md border-black/20 shadow-lg">
            <CardContent className="flex flex-col items-center gap-3 p-5 text-center">
              {returnLoadError ? (
                <>
                  <p className="text-sm font-bold text-destructive">Could not load purchase return</p>
                  <p className="text-xs text-black/60">{returnLoadError}</p>
                  <div className="flex gap-2 pt-1">
                    <Button size="sm" onClick={() => setReturnLoadRetryKey((key) => key + 1)}>
                      Retry
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => navigate("/purchase-returns")}>
                      Back to Returns
                    </Button>
                  </div>
                </>
              ) : (
                <FormPageSkeleton groups={2} fieldsPerGroup={3} className="p-0 text-left w-full" />
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <header className="bg-white border-b-2 border-black shrink-0 flex flex-col">
        <div className={cn("entry-page-header-row h-[52px] flex items-center gap-2", entryPageSectionX)}>
          <div className="entry-page-header-leading flex items-center gap-2 sm:gap-3 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("/purchase-returns")}
              className="h-8 shrink-0 text-black hover:text-black hover:bg-black/5 border border-black/20 text-xs gap-1.5 font-bold"
            >
              <ChevronLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Dashboard</span>
            </Button>
            <div className="w-px h-6 bg-black/15 shrink-0" />
            <RotateCcw className="h-5 w-5 text-black shrink-0" />
            <span className="text-black font-bold text-[15px] whitespace-nowrap hidden md:inline">
              {isEditMode ? "Edit Purchase Return" : "Purchase Return Entry"}
            </span>
            <span className="border-2 border-black text-black font-mono text-[11px] font-bold px-3 py-1 rounded-md shrink-0">
              {returnNumber || "NEW"}
            </span>
          </div>
        </div>
      </header>

      <main className={cn(entryPageMainClass, isReturnEditBlocked && "pointer-events-none opacity-60")}>
        <section className={cn("purchase-bill-details-section bg-white border-b border-slate-200 py-2 shrink-0 shadow-sm", entryPageSectionX)}>
          <div className="purchase-entry-meta-grid flex flex-wrap lg:flex-nowrap items-end gap-3">
            <div className="space-y-1 flex-1 min-w-[120px]">
              <Label htmlFor="return_number" className="text-[14px] font-bold text-black">Return No.</Label>
              <Input
                id="return_number"
                data-testid="purchase-return-number"
                value={returnNumber}
                readOnly={!canTypeReturnNumber}
                onChange={canTypeReturnNumber ? (e) => setReturnNumber(e.target.value) : undefined}
                maxLength={40}
                title={canTypeReturnNumber ? "Next number shown. Type your own number to use it instead." : undefined}
                className={cn(
                  "h-11 font-mono font-bold text-[15px] border-slate-300",
                  canTypeReturnNumber ? "bg-white" : "bg-neutral-50",
                )}
              />
            </div>

            <div className="space-y-1 flex-[1.5] min-w-[160px]">
              <Label className="text-[14px] font-bold text-black">
                Supplier <span className="text-red-600">*</span>
              </Label>
              <Select value={returnData.supplier_id} onValueChange={handleSupplierChange}>
                <SelectTrigger className="h-11 border-slate-300 text-[15px]">
                  <SelectValue placeholder="Select supplier" />
                </SelectTrigger>
                <SelectContent>
                  {suppliers.map((supplier) => (
                    <SelectItem key={supplier.id} value={supplier.id}>
                      {supplier.supplier_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1 flex-1 min-w-[140px]">
              <Label className="text-[14px] font-bold text-black">Return Date</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      "w-full h-11 justify-start text-left font-normal border-slate-300 text-[15px]",
                      !returnDate && "text-muted-foreground",
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {returnDate ? format(returnDate, "dd MMM yyyy") : <span>Pick a date</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={returnDate}
                    onSelect={(date) => date && setReturnDate(date)}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>
            </div>

            <div className="space-y-1 flex-1 min-w-[140px]">
              <Label className="text-[14px] font-bold text-black">GST Type</Label>
              <Select value={taxType} onValueChange={(value: "exclusive" | "inclusive" | "dc") => setTaxType(value)}>
                <SelectTrigger className="h-11 border-slate-300 text-[15px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="exclusive">GST Exclusive</SelectItem>
                  <SelectItem value="inclusive">GST Inclusive</SelectItem>
                  <SelectItem value="dc">DC (No GST)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {returnGodown.visible && (
              <DocGodownField
                label="Return from"
                className="flex-1 min-w-[150px]"
                labelClassName="text-[14px] font-bold text-black"
                triggerClassName="h-11 border-slate-300 text-[15px]"
                choices={returnGodown.choices}
                value={returnGodown.value}
                mainId={returnGodown.mainId}
                onChange={returnGodown.setValue}
                loading={returnGodown.loading}
                disabled={loading}
                mainHint="Goods go back to the supplier out of the shop stock (Main), as before."
                godownHint={(name) => `When you save, the returned goods go out of ${name}.`}
              />
            )}
          </div>

          <div className="mt-3 flex flex-wrap lg:flex-nowrap items-end gap-3">
            <div className="space-y-1 flex-[2] min-w-[220px]">
              <Label className="text-[14px] font-bold text-black">Supplier Invoice No. (original purchase)</Label>
              <p className="text-[12px] text-slate-600 leading-snug">
                Load Items: each line qty = min(qty on purchase, current stock). Lines with no stock are omitted.
              </p>
              <div className="flex gap-2">
                <Input
                  placeholder="Supplier invoice no. or software bill no."
                  value={returnData.original_bill_number}
                  className="no-uppercase h-11 border-slate-300 text-[15px]"
                  onChange={(e) => {
                    setReturnData({ ...returnData, original_bill_number: e.target.value });
                    setBillLoaded(false);
                    setOriginalBillId("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      loadBillByNumber();
                    }
                  }}
                />
                <Button
                  type="button"
                  onClick={loadBillByNumber}
                  disabled={loadingBill || !returnData.original_bill_number.trim()}
                  className="h-11 px-4 flex items-center gap-2 shrink-0 bg-slate-900 text-white hover:bg-slate-800 font-bold text-[14px]"
                >
                  {loadingBill ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading...
                    </>
                  ) : (
                    <>
                      <Search className="h-4 w-4" />
                      Load Items
                    </>
                  )}
                </Button>
              </div>
              {billLoaded && (
                <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                  Items loaded — qty reflects current stock. Adjust before saving.
                </p>
              )}
            </div>

            <div className="space-y-1 flex-1 min-w-[160px]">
              <Label className="text-[14px] font-bold text-black">Refund Settlement (GL)</Label>
              <Select
                value={refundSettlement}
                onValueChange={(v) => setRefundSettlement(v as PurchaseReturnRefundSettlement)}
              >
                <SelectTrigger className="h-11 border-slate-300 text-[15px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ap_adjustment">Reduce supplier balance (AP)</SelectItem>
                  <SelectItem value="immediate_refund">Refund received (cash/bank)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {refundSettlement === "immediate_refund" && (
              <div className="space-y-1 flex-1 min-w-[120px]">
                <Label className="text-[14px] font-bold text-black">Received via</Label>
                <Select
                  value={refundPaymentMethod}
                  onValueChange={(v) => setRefundPaymentMethod(v as PurchaseReturnRefundPm)}
                >
                  <SelectTrigger className="h-11 border-slate-300 text-[15px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                    <SelectItem value="card">Card</SelectItem>
                    <SelectItem value="bank_transfer">Bank transfer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-1 flex-[1.5] min-w-[180px]">
              <Label className="text-[14px] font-bold text-black">Notes</Label>
              <Textarea
                placeholder="Enter notes or reason for return"
                value={returnData.notes}
                onChange={(e) => setReturnData({ ...returnData, notes: e.target.value })}
                rows={2}
                className="min-h-[44px] max-h-[88px] overflow-y-auto resize-none border-slate-300 text-[15px]"
              />
            </div>
          </div>

          {isDC && (
            <div className="mt-2 flex items-center gap-2 px-3 py-2 bg-orange-50 border border-orange-200 rounded-md">
              <span className="text-xs font-bold text-orange-700">DC Return — GST set to 0% for all items</span>
            </div>
          )}
        </section>

        <section className={cn("purchase-bill-toolbar bg-slate-50 border-b border-slate-200 py-3 shrink-0", entryPageSectionX)}>
          <div className="flex items-center gap-3 flex-wrap">
            <div className="relative flex-1 min-w-[280px]">
              <div className="relative">
                {isSearching ? (
                  <Loader2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-black/40 animate-spin pointer-events-none" />
                ) : (
                  <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-black/40 pointer-events-none" />
                )}
                <Input
                  ref={searchInputRef}
                  placeholder="SCAN BARCODE OR SEARCH BY NAME, BRAND, CATEGORY, STYLE..."
                  value={searchQuery}
                  onChange={(e) => {
                    const newValue = e.target.value;
                    const now = Date.now();
                    const delta = now - lastInputTimeRef.current;
                    lastInputTimeRef.current = now;
                    barcodeScanner.recordKeystroke();
                    setSearchQuery(newValue);

                    if (searchTimeoutRef.current) {
                      clearTimeout(searchTimeoutRef.current);
                      searchTimeoutRef.current = null;
                    }

                    const isScannerLike =
                      barcodeScanner.detectScannerInput(newValue, delta) ||
                      (newValue.length >= 4 && delta < 50);

                    if (isScannerLike) {
                      setShowSearch(false);
                      setSearchResults([]);
                      barcodeScanner.scheduleAutoSubmit(newValue, (val) => {
                        void searchAndAddProduct(val, { fromScan: true });
                      });
                      return;
                    }
                  }}
                  onFocus={() => {
                    if (searchResults.length > 0) setShowSearch(true);
                  }}
                  onBlur={() => {
                    setTimeout(() => {
                      setShowSearch(false);
                      setSearchResults([]);
                      barcodeScanner.reset();
                    }, 400);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      barcodeScanner.cancelAutoSubmit();
                      const value = (e.currentTarget.value || searchQuery).trim();
                      if (!value) return;
                      void searchAndAddProduct(value, { fromScan: true });
                    }
                    if (e.key === "Escape") {
                      barcodeScanner.cancelAutoSubmit();
                      setShowSearch(false);
                      setSearchResults([]);
                      setSearchQuery("");
                      barcodeScanner.reset();
                    }
                  }}
                  className="pl-10 h-11 text-[15px] bg-white border-slate-300 uppercase font-semibold"
                  autoComplete="off"
                />
                {showSearch && searchResults.length > 0 && (
                  <div className="absolute top-full mt-1 w-full bg-white border border-black/15 rounded-md shadow-lg z-[100] max-h-60 overflow-auto">
                    {searchResults.map((variant, idx) => (
                      <div
                        key={variant.id}
                        className={cn(
                          "p-3 hover:bg-neutral-100 cursor-pointer border-b border-black/5 last:border-b-0",
                          idx === 0 && "bg-neutral-50",
                        )}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleProductSelect(variant)}
                      >
                        <div className="flex items-center justify-between">
                          <div className="font-semibold text-sm text-black">{variant.product_name}</div>
                          <div className="text-xs text-black/50 font-mono">{variant.barcode}</div>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 text-sm text-black/60">
                          {variant.brand ? <span>{variant.brand}</span> : null}
                          {variant.size ? <span>Size: {variant.size}</span> : null}
                          <span>Pur ₹{variant.pur_price}</span>
                          {Number(variant.sale_price) > 0 ? (
                            <span className="font-semibold text-black">Sale ₹{variant.sale_price}</span>
                          ) : null}
                          {showMrp && Number(variant.mrp) > 0 ? <span>MRP ₹{variant.mrp}</span> : null}
                          <span
                            className={cn(
                              "ml-auto rounded px-1.5 text-xs font-semibold tabular-nums",
                              availableReturnQty(variant) > 0
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-red-50 text-red-700",
                            )}
                          >
                            {availableReturnQty(variant) > 0
                              ? `Stock ${availableReturnQty(variant)}`
                              : "No stock"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <CameraScanButton
              onBarcodeScanned={(barcode) => {
                void searchAndAddProduct(barcode, { fromScan: true });
              }}
              className="h-11 border-slate-300"
            />
            <Button
              type="button"
              variant="outline"
              onClick={addManualLine}
              title="Add a line by hand that is not stock: scheme, discount, CM given to a customer, etc."
              data-testid="add-manual-line"
              className="h-11 border-slate-300 font-bold gap-1.5"
            >
              <Plus className="h-4 w-4" />
              Manual line
            </Button>
            <div className="flex items-center gap-2 bg-slate-900 text-white px-4 py-2.5 rounded-lg ml-auto shrink-0">
              <span className="text-[13px] font-bold opacity-80">Total Qty</span>
              <span className="font-black tabular-nums text-[18px]">{totalReturnQty}</span>
            </div>
          </div>
        </section>

        <section className={cn("flex-1 min-h-0 pb-2 overflow-hidden bg-slate-100 relative w-full min-w-0", entryPageSectionX)}>
          <div className="purchase-bill-lines-scroll h-full w-full min-w-0 overflow-x-auto overflow-y-auto isolate rounded-lg border border-slate-200 shadow-sm bg-white">
            {lineItems.length > 0 ? (
              <Table className="purchase-return-lines table-fixed w-full min-w-[1180px] border-separate border-spacing-0 erp-desktop-table erp-entry-lines-table">
                <TableHeader className="sticky top-0 z-10 erp-invoice-table-header">
                  <TableRow className="bg-slate-800 border-b-2 border-slate-900 hover:bg-slate-800">
                    <TableHead className="w-[40px] text-center uppercase font-bold text-white h-11">#</TableHead>
                    <TableHead className="col-product w-[10rem] max-w-[10rem] text-left uppercase font-bold text-white h-11">Item Name</TableHead>
                    <TableHead className="w-[72px] text-center uppercase font-bold text-white h-11">Brand</TableHead>
                    <TableHead className="w-[72px] text-center uppercase font-bold text-white h-11">Style</TableHead>
                    <TableHead className="w-[64px] text-center uppercase font-bold text-white h-11">Color</TableHead>
                    <TableHead className="pur-col-size w-[60px] text-center uppercase font-bold text-white h-11">Size</TableHead>
                    <TableHead className="pur-col-barcode w-[100px] text-center uppercase font-bold text-white h-11">Barcode</TableHead>
                    {!isDC && (
                      <TableHead className="w-[84px] text-center uppercase font-bold text-white h-11">HSN</TableHead>
                    )}
                    <TableHead className="w-[72px] text-center uppercase font-bold text-white h-11 pur-qty-col">Qty</TableHead>
                    {showMrp && (
                      <TableHead className="w-[80px] text-right uppercase font-bold text-white h-11">MRP</TableHead>
                    )}
                    <TableHead className="pur-col-num w-[108px] text-right uppercase font-bold text-white h-11">Pur. Rate</TableHead>
                    <TableHead className="w-[80px] text-center uppercase font-bold text-white h-11">Disc%</TableHead>
                    <TableHead className="w-[100px] text-right uppercase font-bold text-white h-11">Disc ₹</TableHead>
                    {!isDC && (
                      <TableHead className="w-[72px] text-center uppercase font-bold text-white h-11">GST%</TableHead>
                    )}
                    <TableHead className="pur-col-num w-[100px] text-right uppercase font-bold text-white h-11 border-l-2 border-slate-600">Total</TableHead>
                    <TableHead className="w-[44px] h-11" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lineItems.map((item, index) => (
                    <TableRow
                      key={item.temp_id}
                      className={cn(
                        "purchase-bill-line-row border-b border-slate-100",
                        index % 2 === 0 ? "bg-white" : "bg-slate-50/60",
                      )}
                    >
                      <TableCell className="text-center text-slate-500 font-mono py-1.5">{index + 1}</TableCell>
                      <TableCell
                        className="col-product w-[10rem] max-w-[10rem] py-1.5 align-top"
                        title={formatPurchaseReturnProductDescription(item)}
                      >
                        <div className="entry-line-product-desc">
                          {formatPurchaseReturnProductDescription(item)}
                        </div>
                      </TableCell>
                      <TableCell className="text-center font-medium text-slate-900 py-1.5 truncate" title={item.brand || ""}>{item.brand}</TableCell>
                      <TableCell className="text-center font-medium text-slate-900 py-1.5 truncate" title={item.style || ""}>{item.style || "-"}</TableCell>
                      <TableCell className="text-center font-medium text-slate-900 py-1.5 truncate" title={item.color || ""}>{item.color || "-"}</TableCell>
                      <TableCell className="pur-col-size text-center font-mono font-semibold text-slate-900 py-1.5">{item.size}</TableCell>
                      <TableCell className="pur-col-barcode text-center font-mono font-medium text-slate-700 py-1.5">{item.barcode}</TableCell>
                      {!isDC && (
                        <TableCell className="py-1">
                          <Input
                            value={item.hsn_code || ""}
                            onChange={(e) => updateLineItem(item.temp_id, "hsn_code", e.target.value.trim())}
                            placeholder="HSN"
                            title={item.hsn_code ? undefined : "HSN missing — needed on the GST debit note"}
                            className={cn(
                              "w-[78px] text-center border-slate-300 font-mono mx-auto",
                              !item.hsn_code && "border-amber-400 bg-amber-50",
                            )}
                          />
                        </TableCell>
                      )}
                      <TableCell className="py-1">
                        <div className="flex items-center gap-1 justify-center">
                          <Input
                            type="number"
                            min={isDecimalUOM(item.uom) ? "0.001" : "1"}
                            step={isDecimalUOM(item.uom) ? "0.001" : "1"}
                            value={item.qty}
                            onChange={(e) =>
                              updateLineItem(item.temp_id, "qty", parseReturnQty(item.uom, e.target.value))
                            }
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            className="w-[60px] text-center border-slate-300 font-mono"
                          />
                          {item.uom && item.uom !== "NOS" && item.uom !== "PCS" && (
                            <span className="text-[11px] text-slate-500 whitespace-nowrap">{getUOMLabel(item.uom)}</span>
                          )}
                        </div>
                      </TableCell>
                      {showMrp && (
                        <TableCell className="py-1">
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.mrp ?? 0}
                            onChange={(e) =>
                              updateLineItem(item.temp_id, "mrp", parseFloat(e.target.value) || 0)
                            }
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            className="w-[76px] text-right border-slate-300 font-mono ml-auto"
                          />
                        </TableCell>
                      )}
                      <TableCell className="py-1">
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.pur_price}
                          onChange={(e) =>
                            updateLineItem(item.temp_id, "pur_price", parseFloat(e.target.value) || 0)
                          }
                          onWheel={(e) => (e.target as HTMLInputElement).blur()}
                          className="w-[100px] px-2 text-right border-slate-300 font-mono ml-auto bg-slate-50 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                          data-testid="return-line-rate"
                        />
                      </TableCell>
                      <TableCell className="py-1">
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          value={item.discount_percent}
                          aria-label="Line discount %"
                          onChange={(e) =>
                            updateLineItem(item.temp_id, "discount_percent", parseFloat(e.target.value) || 0)
                          }
                          onWheel={(e) => (e.target as HTMLInputElement).blur()}
                          className="w-[72px] px-1 text-center border-slate-300 font-mono mx-auto [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        />
                      </TableCell>
                      <TableCell className="py-1">
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.discount_amount}
                          aria-label="Line discount ₹"
                          onChange={(e) =>
                            updateLineItem(item.temp_id, "discount_amount", parseFloat(e.target.value) || 0)
                          }
                          onWheel={(e) => (e.target as HTMLInputElement).blur()}
                          className="w-[92px] px-2 text-right border-slate-300 font-mono ml-auto [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        />
                      </TableCell>
                      {!isDC && (
                        <TableCell className="py-1">
                          <Input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            value={item.gst_per}
                            aria-label="GST %"
                            onChange={(e) =>
                              updateLineItem(item.temp_id, "gst_per", parseFloat(e.target.value) || 0)
                            }
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            className="w-[64px] px-1 text-center border-slate-300 font-mono mx-auto [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                          />
                        </TableCell>
                      )}
                      <TableCell className="text-right font-bold font-mono tabular-nums text-slate-900 py-1.5 border-l-2 border-slate-200">
                        ₹{item.line_total.toFixed(2)}
                      </TableCell>
                      <TableCell className="py-1 px-0 text-center">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 hover:bg-red-50"
                          aria-label="Remove line"
                          onClick={() => removeLineItem(item.temp_id)}
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : manualLines.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-black/45">
                <Search className="h-10 w-10 mb-3 opacity-40" />
                <p className="text-sm font-semibold">Scan barcode or search products to add return lines</p>
                <p className="text-xs mt-1">Or load items from an original supplier invoice above</p>
                <p className="text-xs mt-1">For a scheme, discount or CM, press "Manual line"</p>
              </div>
            ) : null}
            {manualLines.length > 0 && (
              <div className="border-t-2 border-slate-300" data-testid="manual-lines">
                <div className="flex items-center justify-between px-3 py-2 bg-amber-50 border-b border-amber-200">
                  <span className="text-[13px] font-extrabold uppercase tracking-wide text-amber-900">
                    Manual lines (no stock): scheme, discount, CM
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={addManualLine}
                    className="h-8 px-2 text-[12px] font-bold gap-1 text-amber-900"
                  >
                    <Plus className="h-4 w-4" />
                    Add
                  </Button>
                </div>
                <Table className="table-fixed w-full min-w-[820px] border-separate border-spacing-0 erp-desktop-table">
                  <TableHeader>
                    <TableRow className="bg-slate-100 hover:bg-slate-100">
                      <TableHead className="w-[40px] text-center uppercase font-bold text-slate-700 h-9">#</TableHead>
                      <TableHead className="text-left uppercase font-bold text-slate-700 h-9">Product / description</TableHead>
                      <TableHead className="w-[110px] text-center uppercase font-bold text-slate-700 h-9">HSN</TableHead>
                      <TableHead className="w-[80px] text-center uppercase font-bold text-slate-700 h-9">Qty</TableHead>
                      <TableHead className="w-[120px] text-right uppercase font-bold text-slate-700 h-9">
                        {taxType === "inclusive" ? "Rate (incl. GST)" : "Rate"}
                      </TableHead>
                      <TableHead className="w-[80px] text-center uppercase font-bold text-slate-700 h-9">GST%</TableHead>
                      <TableHead className="w-[110px] text-right uppercase font-bold text-slate-700 h-9">Total</TableHead>
                      <TableHead className="w-[44px] h-9" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {manualLines.map((ml, idx) => (
                      <TableRow key={ml.id} className="hover:bg-amber-50/40">
                        <TableCell className="text-center text-slate-500 font-mono py-1">{idx + 1}</TableCell>
                        <TableCell className="py-1">
                          <Input
                            value={ml.description}
                            autoFocus={idx === manualLines.length - 1 && !ml.description}
                            onChange={(e) => updateManualLine(ml.id, { description: e.target.value })}
                            placeholder="e.g. SCHEME DISCOUNT, CM AGAINST BILL 123"
                            className="h-9 uppercase font-semibold"
                          />
                        </TableCell>
                        <TableCell className="py-1">
                          <Input
                            value={ml.hsn_code}
                            onChange={(e) => updateManualLine(ml.id, { hsn_code: e.target.value })}
                            placeholder="HSN/SAC"
                            className="h-9 text-center font-mono"
                          />
                        </TableCell>
                        <TableCell className="py-1">
                          <Input
                            type="number"
                            min="0"
                            step="any"
                            value={ml.qty || ""}
                            onChange={(e) => updateManualLine(ml.id, { qty: parseFloat(e.target.value) || 0 })}
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            className="h-9 text-center font-mono"
                          />
                        </TableCell>
                        <TableCell className="py-1">
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={ml.rate || ""}
                            onChange={(e) => updateManualLine(ml.id, { rate: parseFloat(e.target.value) || 0 })}
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            placeholder="0"
                            className="h-9 text-right font-mono"
                          />
                        </TableCell>
                        <TableCell className="py-1">
                          <Input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            value={isDC ? 0 : ml.gst_per}
                            disabled={isDC}
                            onChange={(e) => updateManualLine(ml.id, { gst_per: parseFloat(e.target.value) || 0 })}
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            className="h-9 text-center font-mono"
                          />
                        </TableCell>
                        <TableCell className="text-right font-bold font-mono tabular-nums text-slate-900 py-1">
                          ₹{ml.line_total.toFixed(2)}
                        </TableCell>
                        <TableCell className="py-1 px-0 text-center">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0 hover:bg-red-50"
                            aria-label="Remove manual line"
                            onClick={() => removeManualLine(ml.id)}
                          >
                            <Trash2 className="h-4 w-4 text-red-600" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="entry-page-footer shrink-0 relative z-40">
        <div className="bg-white text-slate-900 border-t-2 border-slate-800 w-full">
          <div className="flex items-center justify-between px-4 py-3 gap-4 w-full min-w-0 flex-wrap">
            <div className="flex items-center gap-0 shrink-0 overflow-x-auto flex-wrap">
              <span className="text-[14px] font-extrabold uppercase tracking-wide text-black mr-2 whitespace-nowrap">Bill Disc %</span>
              <Input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={discountPercent || ""}
                onChange={(e) => handleDiscountPercentChange(parseFloat(e.target.value) || 0)}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                placeholder="0"
                className="w-[80px] h-11 text-[16px] text-right bg-white text-slate-900 font-extrabold font-mono border-2 border-slate-300 rounded-sm"
              />
              <div className="w-px h-8 bg-black/15 mx-3 shrink-0" />
              <span className="text-[14px] font-extrabold uppercase tracking-wide text-black mr-2 whitespace-nowrap">Bill Disc ₹</span>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={discountAmount || ""}
                onChange={(e) => handleDiscountAmountChange(parseFloat(e.target.value) || 0)}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                placeholder="0"
                className="w-[90px] h-11 text-[16px] text-right bg-white text-slate-900 font-extrabold font-mono border-2 border-slate-300 rounded-sm"
              />
              <div className="w-px h-8 bg-black/15 mx-3 shrink-0" />
              <span className="text-[14px] font-extrabold uppercase tracking-wide text-black mr-2 whitespace-nowrap">Round Off</span>
              <Input
                type="number"
                step="0.01"
                value={roundOff || ""}
                onChange={(e) => {
                  setRoundOffManual(true);
                  setRoundOff(round2(parseFloat(e.target.value) || 0));
                }}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                placeholder="0"
                title="Worked out to the nearest rupee. Type to change it."
                data-testid="return-round-off"
                className="w-[90px] h-11 text-[16px] text-right bg-white text-slate-900 font-extrabold font-mono border-2 border-slate-300 rounded-sm"
              />
              {roundOffManual && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setRoundOffManual(false)}
                  title="Round to the nearest rupee again"
                  className="ml-1 h-9 px-2 text-[12px] font-bold text-slate-700 border border-slate-300"
                >
                  Auto
                </Button>
              )}
            </div>
            <div className="flex items-center gap-4 shrink-0">
              <div className="hidden md:flex flex-col gap-0.5 pl-4 border-l border-black/15">
                <div className="flex items-center justify-between gap-3 min-w-[120px]">
                  <span className="text-[12px] uppercase tracking-wide font-extrabold text-black/70">Items</span>
                  <span className="text-[16px] font-extrabold tabular-nums">{lineItems.length + manualLines.filter(isFilledManualLine).length}</span>
                </div>
                <div className="flex items-center justify-between gap-3 min-w-[120px]">
                  <span className="text-[12px] uppercase tracking-wide font-extrabold text-black/70">Total Qty</span>
                  <span className="text-[16px] font-extrabold tabular-nums">{totalReturnQty}</span>
                </div>
              </div>
              <div className="hidden lg:flex flex-col gap-0.5 pl-4 border-l border-black/15">
                <div className="flex items-center justify-between gap-3 min-w-[140px]">
                  <span className="text-[13px] uppercase tracking-wide font-extrabold text-black/70">Gross</span>
                  <span className="text-[18px] font-extrabold tabular-nums">₹{grossAmount.toFixed(2)}</span>
                </div>
                {!isDC && (
                  <div className="flex items-center justify-between gap-3 min-w-[140px]">
                    <span className="text-[13px] uppercase tracking-wide font-extrabold text-black/70">GST</span>
                    <span className="text-[18px] font-extrabold tabular-nums">₹{gstAmount.toFixed(2)}</span>
                  </div>
                )}
              </div>
              <div className="pl-4 border-l-2 border-black flex flex-col items-end shrink-0">
                <span className="text-[13px] font-extrabold uppercase tracking-wide text-black underline underline-offset-2">Net Return</span>
                <span className="text-[36px] font-black font-mono tabular-nums leading-none text-black tracking-tighter">
                  ₹{displayNetAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          </div>
        </div>
        <div className="bg-neutral-100 border-t border-black/10 flex flex-wrap items-center px-4 py-2.5 gap-x-3 gap-y-1.5">
          <div className="flex items-center gap-2.5 !text-[17px] text-black font-mono flex-1 min-w-0 overflow-x-auto whitespace-nowrap">
            <span>Gross <span className="font-extrabold">₹{grossAmount.toFixed(2)}</span></span>
            <span className="text-black/30">—</span>
            <span>Disc <span className="font-extrabold">₹{discountAmount.toFixed(2)}</span></span>
            <span className="text-black/30">=</span>
            <span>Taxable <span className="font-extrabold">₹{taxableAmount.toFixed(2)}</span></span>
            {!isDC && (
              <>
                <span className="text-black/30">+</span>
                <span>GST <span className="font-extrabold">₹{gstAmount.toFixed(2)}</span></span>
              </>
            )}
            {roundOff !== 0 && (
              <>
                <span className="text-black/30">{roundOff > 0 ? "+" : "−"}</span>
                <span>R/O <span className="font-extrabold">₹{Math.abs(roundOff).toFixed(2)}</span></span>
              </>
            )}
            <span className="text-black/30">=</span>
            <span data-testid="return-net-line">Net <span className="font-black">₹{displayNetAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></span>
          </div>
          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("/purchase-returns")}
              className="h-9 px-3 text-[13px] font-bold text-red-700 hover:bg-red-50 gap-1.5 border border-red-200"
            >
              <X className="h-4 w-4" />
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSave}
              disabled={loading || isReturnEditBlocked || !hasAnyLine}
              className="h-9 px-5 text-[14px] bg-black text-white hover:bg-black/90 font-extrabold gap-1.5"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  {isEditMode ? "Update Return" : "Save Return"}
                </>
              )}
            </Button>
          </div>
        </div>
      </footer>
    </div>

      <MrpTierSelectionDialog
        open={pricePicker != null}
        enableMrp={showMrp}
        onOpenChange={(open) => {
          if (!open) {
            setPricePicker(null);
            setTimeout(() => searchInputRef.current?.focus(), 50);
          }
        }}
        barcode={pricePicker?.barcode ?? ""}
        choices={(pricePicker?.choices ?? []).map((v) => ({
          id: v.id,
          productName: v.product_name,
          brand: v.brand,
          style: v.style,
          size: v.size,
          color: v.color,
          mrp: Number(v.mrp) || 0,
          salePrice: Number(v.sale_price) || 0,
          stockQty: availableReturnQty(v),
        }))}
        onSelect={(choiceId) => {
          const pick = pricePicker?.choices.find((c) => c.id === choiceId);
          setPricePicker(null);
          if (pick) void addVariantToReturn(pick);
          setTimeout(() => searchInputRef.current?.focus(), 80);
        }}
      />

      {/* Stock Not Available Alert */}
      <AlertDialog open={stockAlertOpen} onOpenChange={setStockAlertOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Stock Not Available</AlertDialogTitle>
            <AlertDialogDescription className="whitespace-pre-line">
              {stockAlertMessage}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => {
              setStockAlertOpen(false);
              setTimeout(() => searchInputRef.current?.focus(), 50);
            }}>
              OK
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default PurchaseReturnEntry;
