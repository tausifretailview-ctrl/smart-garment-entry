/**
 * Mobile POS billing — UI only. All money numbers come from usePosBilling.
 * Do not add billing math here; report Phase 1 gaps instead.
 */
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Search, Camera, Loader2, Minus, Plus, Trash2, X, Share2, CheckCircle2, MessageCircle,
  ChevronRight, Percent, ScanBarcode, SlidersHorizontal, User,
} from "lucide-react";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useBlockBackWhile } from "@/hooks/useBlockBackWhile";
import { MOBILE_SALES_PATH } from "@/lib/mobileShell";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/hooks/useSettings";
import { useCustomerPoints } from "@/hooks/useCustomerPoints";
import { useSaveSale } from "@/hooks/useSaveSale";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { usePosShift } from "@/hooks/usePosShift";
import { usePosBusinessDay } from "@/hooks/usePosBusinessDay";
import { useStockValidation } from "@/hooks/useStockValidation";
import {
  getSettlementLockedCartItems,
  SETTLEMENT_LOCK_TOAST_DURATION_MS,
  useOpenSettlementVariantIds,
} from "@/hooks/useOpenSettlementVariantIds";
import { discountLimitProblem, readPosDiscountLimit } from "@/lib/data/posShifts";
import { dateFromYmd, formatBillDay } from "@/lib/data/posDayClose";
import { PosPendingDayCloseBanner } from "@/components/pos/PosPendingDayCloseBanner";
import { saleDateIsoIstForDay } from "@/lib/localDayBounds";
import { posCartItemsForStockCheck } from "@/lib/posBilling/stockCheckItems";
import { phonePosSaveBlock } from "@/lib/posBilling/phonePosSaveChecks";
import { usePosBilling } from "@/hooks/usePosBilling";
import { useCategoryTierPricingRules } from "@/hooks/useCategoryTierPricingRules";
import {
  isCategoryTierAutoCalculateEnabled,
  isCategoryTierPricingEnabled,
} from "@/lib/posBilling/categoryTierPricing";
import { useMobileScan } from "@/contexts/MobileScanContext";
import {
  GST_TAX_TYPE_OPTIONS,
  normalizeGstTaxType,
  resolvePosDefaultTaxType,
  type GstTaxType,
} from "@/utils/gstRegisterUtils";
import type { PosGrossBasis } from "@/lib/posBilling";
import { resolveBarcodeScanPicker } from "@/utils/barcodeMrpPicker";
import { searchOrgVariantsByNameOrBarcode } from "@/utils/mobileVariantNameSearch";
import { expandBarcodeScanCandidates } from "@/utils/barcodeScanResolve";
import { MrpTierSelectionDialog, toMrpTierSelectionChoices } from "@/components/MrpTierSelectionDialog";
import { STALE_LIVE } from "@/lib/queryStaleTimes";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { MixPaymentDialog } from "@/components/MixPaymentDialog";
import { MobileSalePrintPreviewDialog } from "@/components/mobile/MobileSalePrintPreviewDialog";
import {
  AdaptiveCustomerPicker,
  type CustomerPickerOption,
} from "@/components/mobile/AdaptiveCustomerPicker";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { buildPublicInvoiceViewUrl, type PublicInvoiceSaleSettings } from "@/utils/publicInvoiceLink";
import {
  buildMobilePosWhatsAppMessage,
  formatMobilePosInvoiceDate,
  formatMobilePosPaymentLabel,
  hasMobilePosWhatsAppPhone,
  type MobilePosPaymentMethod,
} from "@/utils/mobilePosWhatsAppMessage";
import { cn } from "@/lib/utils";
import { adjustQtyByStep, minQtyForUom } from "@/utils/qtyInput";
import { posLineDiscountRupees, type PosCartItem } from "@/lib/posBilling";
import { mobileNumberError } from "@/utils/mobileNumberValidation";
import { shouldClearPosSalesmanAfterSave } from "@/utils/posSalesmanRetain";
import { recordPosSalesmanCommission } from "@/utils/posSalesmanCommission";
import { PosSchemeAppliedTag } from "@/components/pos/PosSchemeAppliedTag";
import { useMobileUiTheme } from "@/hooks/useMobileUiTheme";
import { ShellHeader, ShellButton, SearchBar, SectionHead } from "@/components/mobile/premium";
import { PosFastPicks, type FastPick } from "@/components/mobile/premium/PosFastPicks";
import { PosKeypad, type KeypadMode } from "@/components/mobile/premium/PosKeypad";
import { PosPayRow } from "@/components/mobile/premium/PosPayRow";
import { useActiveStaff } from "@/lib/data/employees";
import { PosMobileRequiredDialog } from "@/components/pos/PosMobileRequiredDialog";
import { posBillNeedsMobile } from "@/utils/posRequiredMobile";

/** Display-only — no arithmetic on money. */
function formatInr(amount: number): string {
  const n = Number(amount);
  const safe = Number.isFinite(n) ? n : 0;
  return safe.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function selectOnFocus(e: React.FocusEvent<HTMLInputElement>) {
  e.target.select();
}

const VARIANT_SEARCH_SELECT =
  "id, barcode, size, color, stock_qty, sale_price, mrp, product_id, is_dc_product, products!inner(id, product_name, brand, hsn_code, gst_per, sale_gst_percent, purchase_gst_percent, category, style, color, product_type, organization_id, sale_discount_type, sale_discount_value, status, deleted_at, uom)";

type SearchHit = {
  variant: {
    id: string;
    barcode?: string | null;
    size?: string | null;
    color?: string | null;
    stock_qty?: number | null;
    sale_price?: number | string | null;
    mrp?: number | string | null;
    is_dc_product?: boolean | null;
  };
  product: {
    id: string;
    product_name: string;
    brand?: string | null;
    category?: string | null;
    style?: string | null;
    color?: string | null;
    hsn_code?: string | null;
    product_type?: string | null;
    uom?: string | null;
    gst_per?: number | null;
    sale_gst_percent?: number | null;
    purchase_gst_percent?: number | null;
    sale_discount_type?: string | null;
    sale_discount_value?: number | null;
  };
};

const WALK_IN_CUSTOMER_NAME = "Walk in Customer";

/** Per-device choice: Fast picks (top sellers grid) is hidden unless the cashier turns it on. */
const FAST_PICKS_STORAGE_KEY = "ezzy.mobilePos.showFastPicks";

function readShowFastPicks(): boolean {
  try {
    return window.localStorage.getItem(FAST_PICKS_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeShowFastPicks(on: boolean) {
  try {
    window.localStorage.setItem(FAST_PICKS_STORAGE_KEY, on ? "1" : "0");
  } catch {
    /* storage blocked — the toggle still works for this visit */
  }
}

type SaveSuccess = {
  saleNumber: string;
  saleId: string;
  netAmount: number;
  customerPhone: string | null;
  paymentLabel: string;
  invoiceDateLabel: string;
};

export default function MobilePosBilling() {
  const theme = useMobileUiTheme();
  const { orgNavigate } = useOrgNavigation();
  const { currentOrganization, organizationRole } = useOrganization();
  const { data: settingsData } = useSettings();
  // Same checks as the computer POS just before a bill is saved (phonePosSaveChecks).
  const { permissions: userPermissionsRow } = useUserPermissions();
  const posDiscountLimit = organizationRole === "admin" ? null : readPosDiscountLimit(userPermissionsRow);
  const posShift = usePosShift();
  const posDayClose = usePosBusinessDay();
  const { validateCartStock } = useStockValidation();
  const { lockedVariantIds } = useOpenSettlementVariantIds();
  const { calculateRedemptionValue } = useCustomerPoints();
  const { saveSale, isSaving } = useSaveSale();
  const { sendWhatsApp } = useWhatsAppSend();
  const { openScan, registerBillingScanHandler } = useMobileScan();

  const saleSettings = (settingsData as { sale_settings?: Record<string, unknown> } | null)?.sale_settings || {};
  const purchaseSettings =
    (settingsData as { purchase_settings?: Record<string, unknown> } | null)?.purchase_settings || {};

  // Same call-site derivation as desktop POSSales — do not look up inside the hook.
  const enableMrp = purchaseSettings.show_mrp === true;
  const retainPosSalesman = saleSettings.pos_retain_salesman === true;
  const posBarcodeMode = saleSettings.pos_barcode_price_mode === "mrp" ? "mrp" : "sale_price";
  const grossBasis: PosGrossBasis =
    enableMrp && posBarcodeMode === "mrp" ? "mrp" : "sale_price";

  const garmentGstSettings = {
    garment_gst_rule_enabled: purchaseSettings.garment_gst_rule_enabled === true,
    garment_gst_threshold: purchaseSettings.garment_gst_threshold as number | undefined,
    garment_gst_below_rate: purchaseSettings.garment_gst_below_rate as number | undefined,
  };

  const initialTaxType = resolvePosDefaultTaxType({
    default_tax_type:
      typeof saleSettings.default_tax_type === "string" ? saleSettings.default_tax_type : undefined,
    default_pos_tax_type:
      typeof (saleSettings as { default_pos_tax_type?: string }).default_pos_tax_type === "string"
        ? (saleSettings as { default_pos_tax_type?: string }).default_pos_tax_type
        : undefined,
  });

  const categoryTierPricingEnabled = isCategoryTierPricingEnabled(saleSettings);
  const categoryTierAutoCalculate = isCategoryTierAutoCalculateEnabled(saleSettings);
  const activeDiscountSchemeId =
    typeof saleSettings.active_discount_scheme_id === "string"
      ? saleSettings.active_discount_scheme_id
      : null;
  const { data: categoryTierRules = [] } = useCategoryTierPricingRules(
    currentOrganization?.id,
    activeDiscountSchemeId,
  );

  const billing = usePosBilling({
    grossBasis,
    // Settings loaded and MRP off → sale price is the MRP (old hidden item MRPs ignored).
    ignoreMrp: settingsData != null && !enableMrp,
    garmentGstSettings,
    calculateRedemptionValue,
    initialTaxType,
    categoryTierPricing: {
      enabled: categoryTierPricingEnabled,
      rules: categoryTierRules,
      autoCalculateDiscount: categoryTierAutoCalculate,
    },
  });

  const {
    items,
    taxType,
    setTaxType,
    totals,
    lastError,
    clearLastError,
    addLine,
    updateQty,
    updatePrice,
    updateDiscountPercent,
    updateDiscountAmount,
    removeLine,
    clearCart,
    buildSaleData,
    flatDiscountValue,
    flatDiscountMode,
    setFlatDiscountMode,
    setFlatDiscountValue,
  } = billing;

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [editIndex, setEditIndex] = useState<number | null>(null);
  // Premium theme only — replaces the line-edit Drawer with an inline keypad.
  const [selIndex, setSelIndex] = useState<number | null>(null);
  const [kpMode, setKpMode] = useState<KeypadMode>("qty");
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [mixOpen, setMixOpen] = useState(false);
  /** The payment that is waiting for the customer's mobile (Settings → POS "Mobile number compulsory"). */
  const [mobilePrompt, setMobilePrompt] = useState<{
    method: "cash" | "card" | "upi" | "multiple" | "pay_later";
    breakdown?: { cashAmount: number; cardAmount: number; upiAmount: number; totalPaid: number; refundAmount: number };
  } | null>(null);
  const [success, setSuccess] = useState<SaveSuccess | null>(null);
  const [waPhoneDraft, setWaPhoneDraft] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [uiSaving, setUiSaving] = useState(false);
  const [mrpTierPicker, setMrpTierPicker] = useState<{
    barcode: string;
    choices: SearchHit[];
  } | null>(null);
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [customerSearchTerm, setCustomerSearchTerm] = useState("");
  const [debouncedCustomerSearch, setDebouncedCustomerSearch] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerPickerOption | null>(null);
  // Premium theme only — bill options sheet (bill discount, salesman, notes, GST type, new customer).
  const [showFastPicks, setShowFastPicks] = useState(readShowFastPicks);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [selectedSalesman, setSelectedSalesman] = useState("");
  const [saleNotes, setSaleNotes] = useState("");
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [addingCustomer, setAddingCustomer] = useState(false);
  const saveLockRef = useRef(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 280);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedCustomerSearch(customerSearchTerm.trim()), 280);
    return () => window.clearTimeout(t);
  }, [customerSearchTerm]);

  const { data: searchHits = [], isFetching: searchLoading } = useQuery({
    queryKey: ["mobile-pos-product-search", currentOrganization?.id, debouncedSearch],
    queryFn: async (): Promise<SearchHit[]> => {
      if (!currentOrganization?.id || debouncedSearch.length < 1) return [];
      const rows = await searchOrgVariantsByNameOrBarcode<
        SearchHit["variant"] & { products: SearchHit["product"] }
      >(currentOrganization.id, debouncedSearch, VARIANT_SEARCH_SELECT);
      return rows.map((row) => ({
        variant: row,
        product: row.products,
      }));
    },
    enabled: !!currentOrganization?.id && debouncedSearch.length >= 1,
    staleTime: STALE_LIVE,
  });

  // Premium theme only — fills the fast-picks grid from top sellers when search is empty
  // (same shape the owner dashboard already builds under "owner-top-selling").
  const { data: topPicks = [] } = useQuery({
    queryKey: ["mobile-pos-top-sellers", currentOrganization?.id],
    queryFn: async (): Promise<SearchHit[]> => {
      if (!currentOrganization?.id) return [];
      const { data } = await supabase
        .from("product_variants")
        .select(VARIANT_SEARCH_SELECT)
        .eq("organization_id", currentOrganization.id)
        .eq("products.organization_id", currentOrganization.id)
        .eq("products.status", "active")
        .eq("active", true)
        .is("deleted_at", null)
        .is("products.deleted_at", null)
        .order("stock_qty", { ascending: false })
        .limit(6);
      return ((data || []) as unknown as Array<SearchHit["variant"] & { products: SearchHit["product"] }>)
        .filter((row) => row.products)
        .map((row) => ({ variant: row, product: row.products }));
    },
    enabled: theme === "premium" && showFastPicks && !!currentOrganization?.id && debouncedSearch.length === 0,
    staleTime: 300000,
  });

  // Same list as the desktop POS salesman dropdown — loaded only when the options sheet opens.
  const { data: employees = [] } = useActiveStaff({ enabled: optionsOpen || !!selectedSalesman });

  const { data: customerOptions = [], isFetching: customersLoading } = useQuery({
    queryKey: ["mobile-pos-customers", currentOrganization?.id, debouncedCustomerSearch],
    queryFn: async (): Promise<CustomerPickerOption[]> => {
      if (!currentOrganization?.id) return [];
      const escaped = debouncedCustomerSearch.replace(/[%_,]/g, "");
      let query = supabase
        .from("customers")
        .select("id, customer_name, phone")
        .eq("organization_id", currentOrganization.id)
        .is("deleted_at", null)
        .order("customer_name")
        .limit(50);
      if (escaped.length >= 1) {
        query = query.or(`customer_name.ilike.${pgFilterValue(`%${escaped}%`)},phone.ilike.${pgFilterValue(`%${escaped}%`)}`);
      }
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []).map((row) => ({
        id: row.id,
        customer_name: row.customer_name,
        phone: row.phone,
      }));
    },
    enabled: !!currentOrganization?.id && customerPickerOpen,
    staleTime: STALE_LIVE,
  });

  const addFromHit = useCallback(
    (hit: SearchHit) => {
      const result = addLine({ product: hit.product, variant: hit.variant });
      if (result.error) {
        toast.warning(result.error.message);
      } else {
        // Top of the screen: a bottom toast would cover the total and the payment buttons.
        toast.success(result.merged ? "Quantity updated" : "Added to cart", {
          description: hit.product.product_name,
          position: "top-center",
          duration: 1500,
        });
      }
      setSearchInput("");
      setDebouncedSearch("");
      clearLastError();
    },
    [addLine, clearLastError],
  );

  // Premium theme only — search hits (or top sellers when search is empty) as fast-pick tiles.
  const fastPicks: FastPick[] = (debouncedSearch.length >= 1 ? searchHits : topPicks)
    .slice(0, 6)
    .map((hit) => ({
      id: hit.variant.id,
      name: hit.product.product_name,
      meta: `${hit.variant.size ?? ""} · ${hit.variant.barcode ?? "—"}`,
      price: `₹${formatInr(Number(hit.variant.sale_price) || 0)}`,
      onAdd: () => addFromHit(hit),
    }));

  const addByBarcode = useCallback(
    async (barcode: string) => {
      const code = barcode.trim();
      if (!code || !currentOrganization?.id) return;
      const orgId = currentOrganization.id;
      const rows: Array<SearchHit["variant"] & { products: SearchHit["product"] }> = [];
      const seenVariantIds = new Set<string>();

      for (const candidate of expandBarcodeScanCandidates(code)) {
        const { data, error } = await supabase
          .from("product_variants")
          .select(VARIANT_SEARCH_SELECT)
          .eq("organization_id", orgId)
          .eq("products.organization_id", orgId)
          .eq("products.status", "active")
          .eq("active", true)
          .is("deleted_at", null)
          .is("products.deleted_at", null)
          .eq("barcode", candidate)
          .order("stock_qty", { ascending: false })
          .limit(50);
        if (error) {
          toast.error("Scan failed", { description: error.message });
          return;
        }
        for (const row of (data || []) as unknown as Array<
          SearchHit["variant"] & { products: SearchHit["product"] }
        >) {
          if (!row.products || seenVariantIds.has(row.id)) continue;
          seenVariantIds.add(row.id);
          rows.push(row);
        }
      }

      if (rows.length === 0) {
        toast.error("Not found", { description: `No product for barcode ${code}` });
        return;
      }
      if (rows.length === 1) {
        addFromHit({ variant: rows[0], product: rows[0].products });
        return;
      }
      const hits = rows.map((row) => ({ variant: row, product: row.products }));
      const picker = resolveBarcodeScanPicker(hits, (m) => Number(m.variant.stock_qty) > 0);
      if (picker.showMrpDialog) {
        setMrpTierPicker({ barcode: code, choices: picker.mrpDialogChoices });
        setSearchInput("");
        setDebouncedSearch("");
        return;
      }
      if (picker.showProductPicker) {
        setSearchInput(code);
        setDebouncedSearch(code);
        toast.message("Multiple products share this barcode", {
          description: "Pick the correct product from the list.",
        });
        return;
      }
      if (picker.autoPick) {
        addFromHit(picker.autoPick);
      }
    },
    [addFromHit, currentOrganization?.id],
  );

  // Register Scan nav → camera → add line (context-aware; stock sheet when not registered).
  useEffect(() => {
    registerBillingScanHandler(addByBarcode);
    return () => registerBillingScanHandler(null);
  }, [addByBarcode, registerBillingScanHandler]);

  // Open camera when arriving with ?scan=1 (nav Scan from other hubs).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("scan") === "1") {
      openScan();
      params.delete("scan");
      const next = `${window.location.pathname}${params.toString() ? `?${params}` : ""}`;
      window.history.replaceState({}, "", next);
    }
  }, [openScan]);

  // Back does nothing while the bill saves (Android key and browser Back); no step is left
  // behind afterwards (it used to add one per saved bill).
  useBlockBackWhile(uiSaving);

  const saving = uiSaving || isSaving;

  const runSave = async (
    method: "cash" | "card" | "upi" | "multiple" | "pay_later",
    breakdown?: {
      cashAmount: number;
      cardAmount: number;
      upiAmount: number;
      totalPaid: number;
      refundAmount: number;
    },
    /** Mobile typed into the "Enter mobile number" box for this bill. */
    billMobile?: string,
  ) => {
    if (saveLockRef.current || saving) return;
    if (items.length === 0) {
      toast.error("Cart is empty");
      return;
    }
    // Settings → POS "Mobile number compulsory": ask for it once a payment mode is chosen.
    const billPhone = selectedCustomer?.phone?.trim() || billMobile || null;
    if (posBillNeedsMobile(saleSettings as { pos_require_customer_mobile?: boolean }, billPhone)) {
      setPaymentOpen(false);
      setMixOpen(false);
      setMobilePrompt({ method, breakdown });
      return;
    }
    saveLockRef.current = true;
    setUiSaving(true);
    setSaveError(null);
    setPaymentOpen(false);
    setMixOpen(false);

    try {
      const block = phonePosSaveBlock({
        shortItems: await validateCartStock(posCartItemsForStockCheck(items)),
        lockedItems: getSettlementLockedCartItems(items, lockedVariantIds),
        shiftRequiredButClosed: posShift.blocksBilling,
        discountProblem: discountLimitProblem(items, totals.flatDiscountAmount, posDiscountLimit),
      });
      if (block) {
        toast.error(block.title, { description: block.description, duration: SETTLEMENT_LOCK_TOAST_DURATION_MS });
        return;
      }
      const customerName = selectedCustomer?.customer_name?.trim() || WALK_IN_CUSTOMER_NAME;
      const salesmanName = selectedSalesman.trim();
      const baseSaleData = buildSaleData({
        customerName,
        customerId: selectedCustomer?.id ?? null,
        customerPhone: billPhone,
        salesman: salesmanName || null,
        notes: saleNotes.trim() || null,
        // Settings → POS "Close day": once today is closed, new bills go to the next open day.
        saleDate: posDayClose.billDay ? saleDateIsoIstForDay(dateFromYmd(posDayClose.billDay)) : undefined,
      });
      const saleData = posShift.shift ? { ...baseSaleData, posShiftId: posShift.shift.id } : baseSaleData;
      const result = await saveSale(saleData, method, breakdown, "pos");
      if (!result) {
        setSaveError("Save did not complete. No automatic retry — tap Pay again when ready.");
        return;
      }
      if (
        currentOrganization?.id &&
        // Offline bills get a real id only when they sync — no commission row for them here.
        !String(result.id).startsWith("offline-")
      ) {
        void recordPosSalesmanCommission({ organizationId: currentOrganization.id, saleId: result.id });
      }
      setSaleNotes("");
      if (shouldClearPosSalesmanAfterSave(retainPosSalesman)) setSelectedSalesman("");
      const paymentMethod: MobilePosPaymentMethod = method;
      clearCart();
      setPreviewOpen(false);
      setSuccess({
        saleNumber: result.sale_number || "",
        saleId: result.id,
        netAmount: Number(result.net_amount) || totals.finalAmount,
        customerPhone: billPhone,
        paymentLabel: formatMobilePosPaymentLabel(paymentMethod, breakdown ?? null),
        invoiceDateLabel: formatMobilePosInvoiceDate(
          posDayClose.billDay ? dateFromYmd(posDayClose.billDay) : undefined,
        ),
      });
      setWaPhoneDraft(billPhone || "");
      setSelectedCustomer(null);
      setCustomerSearchTerm("");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Network or server error";
      setSaveError(`${message}. No automatic retry — you decide when to try again.`);
    } finally {
      saveLockRef.current = false;
      setUiSaving(false);
    }
  };

  const toggleFastPicks = () => {
    const next = !showFastPicks;
    setShowFastPicks(next);
    writeShowFastPicks(next);
  };

  // Same create-or-reuse-by-phone path as the desktop POS "Add customer" dialog.
  const handleAddCustomer = async () => {
    if (!currentOrganization?.id || addingCustomer) return;
    const name = newCustomerName.trim();
    const phone = newCustomerPhone.trim();
    if (!name) {
      toast.error("Enter the customer name");
      return;
    }
    const phoneError = mobileNumberError(phone);
    if (phoneError) {
      toast.error(phoneError);
      return;
    }
    setAddingCustomer(true);
    try {
      const { createOrGetCustomer } = await import("@/utils/customerUtils");
      const result = await createOrGetCustomer({
        customer_name: name,
        phone,
        organization_id: currentOrganization.id,
      });
      setSelectedCustomer({
        id: result.customer.id,
        customer_name: result.customer.customer_name,
        phone: result.customer.phone,
      });
      toast.success(result.isExisting ? "Existing customer selected" : "Customer added");
      setNewCustomerName("");
      setNewCustomerPhone("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add customer");
    } finally {
      setAddingCustomer(false);
    }
  };

  const editItem: PosCartItem | null =
    editIndex != null && editIndex >= 0 && editIndex < items.length ? items[editIndex] : null;

  const waPhone = waPhoneDraft.trim() || success?.customerPhone || "";

  const handleSendWhatsApp = () => {
    if (!success) return;
    if (!hasMobilePosWhatsAppPhone(waPhone)) {
      toast.error("Enter the customer's WhatsApp number");
      return;
    }
    const orgSlug = currentOrganization?.slug || "";
    const publicInvoiceUrl = buildPublicInvoiceViewUrl({
      orgSlug,
      saleId: success.saleId,
      billContext: "pos",
      saleSettings: saleSettings as PublicInvoiceSaleSettings,
      baseUrl: window.location.origin,
    });
    const message = buildMobilePosWhatsAppMessage({
      invoiceNo: success.saleNumber,
      invoiceDateLabel: success.invoiceDateLabel,
      netAmount: success.netAmount,
      paymentLabel: success.paymentLabel,
      publicInvoiceUrl: publicInvoiceUrl || null,
    });
    // Mobile POS: open wa.me/<customer-number> in-place so WhatsApp lands on that chat.
    void sendWhatsApp(waPhone, message, false);
  };

  if (success) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-background safe-area-pt">
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 pb-24 text-center">
          <CheckCircle2 className="h-14 w-14 text-emerald-600" />
          <div>
            <p className="text-sm text-muted-foreground">Bill saved</p>
            <p className="text-xl font-bold tabular-nums">{success.saleNumber}</p>
            <p className="mt-2 text-3xl font-black tabular-nums tracking-tight">
              ₹{formatInr(success.netAmount)}
            </p>
          </div>
          <Button
            className="h-12 w-full max-w-sm text-base font-semibold"
            onClick={() => {
              setPreviewOpen(false);
              setSuccess(null);
              setWaPhoneDraft("");
              setSaveError(null);
              setSelectedCustomer(null);
              searchInputRef.current?.focus();
            }}
          >
            New Bill
          </Button>
          <div className="flex w-full max-w-sm flex-col gap-2">
            {!hasMobilePosWhatsAppPhone(success.customerPhone) ? (
              <input
                type="tel"
                inputMode="tel"
                value={waPhoneDraft}
                onChange={(e) => setWaPhoneDraft(e.target.value)}
                placeholder="Customer WhatsApp number"
                aria-label="Customer WhatsApp number"
                className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
              />
            ) : (
              <p className="text-xs text-muted-foreground">WhatsApp {success.customerPhone}</p>
            )}
            <Button
              variant="outline"
              className="h-11 w-full"
              onClick={handleSendWhatsApp}
            >
              <MessageCircle className="mr-2 h-4 w-4" />
              WhatsApp
            </Button>
          </div>
          <Button
            variant="outline"
            className="h-11 w-full max-w-sm"
            onClick={() => setPreviewOpen(true)}
          >
            <Share2 className="mr-2 h-4 w-4" />
            Download / Share Invoice
          </Button>
          <Button variant="ghost" className="h-11 w-full max-w-sm" onClick={() => orgNavigate(MOBILE_SALES_PATH)}>
            Back to sales
          </Button>
        </div>
        <MobileSalePrintPreviewDialog
          saleId={success.saleId}
          saleHint={{ sale_type: "pos", sale_number: success.saleNumber }}
          open={previewOpen}
          onOpenChange={setPreviewOpen}
        />
      </div>
    );
  }

  if (theme === "premium") {
    return (
      <div className="ez flex h-full min-h-0 flex-col bg-[var(--ez-ground)]">
        {saving && (
          <div className="fixed inset-0 z-[80] flex flex-col items-center justify-center gap-3 bg-[var(--ez-ground)]/85 backdrop-blur-sm">
            <Loader2 className="h-10 w-10 animate-spin text-[var(--ez-accent)]" />
            <p className="text-[15px] font-semibold">Saving bill…</p>
            <p className="text-[13px] font-medium text-[var(--ez-muted)]">Please wait — do not go back</p>
          </div>
        )}

        {/* ── HEADER: back, title, options + customer ── */}
        <ShellHeader
          title="New sale"
          kicker={items.length ? `${items.length} line${items.length === 1 ? "" : "s"} · unsaved` : "New bill"}
          onBack={() => orgNavigate(MOBILE_SALES_PATH)}
          action={
            <ShellButton onClick={() => setOptionsOpen(true)}>
              <span className="flex items-center gap-1.5">
                <SlidersHorizontal className="h-4 w-4" aria-hidden />
                Options
              </span>
            </ShellButton>
          }
        >
          <button
            type="button"
            onClick={() => setCustomerPickerOpen(true)}
            className="ez-press flex w-full items-center gap-3 rounded-2xl bg-[var(--ez-shell-fill)] px-3.5 py-2.5 text-left ring-1 ring-inset ring-[var(--ez-shell-line)] active:bg-white/25"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20">
              <User className="h-[18px] w-[18px]" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[11.5px] font-medium leading-none text-[var(--ez-shell-muted)]">Customer</span>
              <span className="mt-1 block truncate text-[14.5px] font-semibold leading-tight">
                {selectedCustomer
                  ? selectedCustomer.phone
                    ? `${selectedCustomer.customer_name} · ${selectedCustomer.phone}`
                    : selectedCustomer.customer_name
                  : WALK_IN_CUSTOMER_NAME}
              </span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-[var(--ez-shell-muted)]" aria-hidden />
          </button>
        </ShellHeader>

        {posDayClose.billDay && (
          <p className="mx-3 mt-2 rounded-xl bg-amber-50 px-3 py-1.5 text-[13px] font-semibold text-amber-900" data-testid="pos-day-closed">
            Day closed · bills dated {formatBillDay(posDayClose.billDay)}
          </p>
        )}
        <PosPendingDayCloseBanner className="mx-3 mt-2" />

        <AdaptiveCustomerPicker
          open={customerPickerOpen}
          onOpenChange={setCustomerPickerOpen}
          selectedId={selectedCustomer?.id ?? null}
          selectedLabel={
            selectedCustomer
              ? selectedCustomer.phone
                ? `${selectedCustomer.customer_name} · ${selectedCustomer.phone}`
                : selectedCustomer.customer_name
              : WALK_IN_CUSTOMER_NAME
          }
          placeholder={WALK_IN_CUSTOMER_NAME}
          searchTerm={customerSearchTerm}
          onSearchTermChange={setCustomerSearchTerm}
          options={customerOptions}
          onSelect={(customer) => {
            setSelectedCustomer(customer);
            setCustomerPickerOpen(false);
            setCustomerSearchTerm("");
          }}
          emptyMessage="No customer found"
          sheetTitle="Customer"
          walkInLabel={WALK_IN_CUSTOMER_NAME}
          onWalkIn={() => setSelectedCustomer(null)}
          triggerClassName="hidden"
          isLoading={customersLoading}
          loadingMessage="Loading customers..."
        />

        <SearchBar
          value={searchInput}
          onChange={setSearchInput}
          onScan={openScan}
          disabled={saving}
          inputRef={searchInputRef}
        />

        {/* ── SCROLL: fast picks + bill lines ── */}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
          {/* Search matches always show; the top-sellers grid only when turned on. */}
          {debouncedSearch.length >= 1 || showFastPicks ? (
            <PosFastPicks items={fastPicks} searchTerm={debouncedSearch} loading={searchLoading} />
          ) : null}

          <div>
            <SectionHead
              title={`Bill lines · ${items.length}`}
              right={
                <div className="flex shrink-0 items-center gap-1">
                  {debouncedSearch.length === 0 ? (
                    <button
                      type="button"
                      onClick={toggleFastPicks}
                      className="ez-press ez-btn-label flex h-8 items-center rounded-full px-2.5 text-[var(--ez-accent-700)] active:bg-[var(--ez-tint)]"
                    >
                      {showFastPicks ? "Hide fast picks" : "Fast picks"}
                    </button>
                  ) : null}
                  {items.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        clearCart();
                        setSelIndex(null);
                      }}
                      className="ez-press ez-btn-label flex h-8 items-center rounded-full px-2.5 text-[var(--ez-debit)] active:bg-red-50"
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
              }
            />
            {items.length === 0 ? (
              <div className="ez-card mx-3 flex flex-col items-center px-5 py-7 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--ez-tint)] text-[var(--ez-accent)]">
                  <ScanBarcode className="h-6 w-6" aria-hidden />
                </span>
                <p className="mt-3 text-[14.5px] font-semibold">No lines yet</p>
                <p className="mt-1 text-[13px] font-medium leading-[1.45] text-[var(--ez-muted)]">
                  Scan a barcode or search a product above. The camera stays ready while this screen is open.
                </p>
              </div>
            ) : (
              <div className="space-y-2 px-3">
                {items.map((item, index) => {
                  const discRs = posLineDiscountRupees(item);
                  const discPct = Number(item.discountPercent) || 0;
                  const hasDisc = discRs > 0.005 || discPct > 0.005;
                  const minQty = minQtyForUom(item);
                  const stepQty = (delta: number) => {
                    const r = updateQty(index, Math.max(minQty, item.quantity + delta));
                    if (r?.error) toast.warning(r.error.message);
                  };
                  return (
                    <div
                      key={`${item.id}-${index}`}
                      className={cn(
                        "ez-card ez-pop overflow-hidden transition-colors duration-150",
                        selIndex === index && "border-[var(--ez-accent)] bg-[var(--ez-tint)] ring-1 ring-[var(--ez-accent)]",
                      )}
                    >
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          setSelIndex(index);
                          setKpMode("qty");
                        }}
                        className="block w-full px-3.5 pb-2 pt-3 text-left"
                      >
                        <div className="flex justify-between gap-3">
                          <p className="flex min-w-0 items-center gap-1 text-[14.5px] font-semibold leading-[1.3]">
                            <span className="truncate">{item.productName}</span>
                            <PosSchemeAppliedTag applied={item.categoryTierApplied} />
                          </p>
                          <p className="num shrink-0 text-[15px] font-bold leading-[1.3]">₹{formatInr(item.netAmount)}</p>
                        </div>
                        <p className="num mt-1 text-[12.5px] font-medium leading-tight text-[var(--ez-muted)]">
                          Qty {item.quantity} × ₹{formatInr(item.unitCost)}
                          {item.size ? ` · ${item.size}` : ""}
                        </p>
                        {hasDisc ? (
                          <p className="num mt-1 text-[12.5px] font-semibold leading-tight text-[var(--ez-credit)]">
                            Disc{discPct > 0.005 ? ` ${Number(discPct.toFixed(2))}%` : ""} −₹{formatInr(discRs)}
                          </p>
                        ) : null}
                      </button>
                      <div className="flex items-center justify-between gap-2 px-3 pb-2.5">
                        <div className="flex items-center rounded-full bg-[var(--ez-ground)] p-0.5">
                          <button
                            type="button"
                            disabled={saving || item.quantity <= minQty}
                            aria-label={`Less ${item.productName}`}
                            onClick={() => stepQty(-1)}
                            className="ez-press flex h-9 w-9 items-center justify-center rounded-full bg-white text-[var(--ez-ink)] shadow-sm disabled:opacity-40"
                          >
                            <Minus className="h-4 w-4" strokeWidth={2.4} />
                          </button>
                          <span className="num min-w-[2.75rem] px-1 text-center text-[15px] font-bold">{item.quantity}</span>
                          <button
                            type="button"
                            disabled={saving}
                            aria-label={`More ${item.productName}`}
                            onClick={() => stepQty(1)}
                            className="ez-press flex h-9 w-9 items-center justify-center rounded-full bg-[var(--ez-accent)] text-white shadow-sm"
                          >
                            <Plus className="h-4 w-4" strokeWidth={2.4} />
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={saving}
                          aria-label={`Discount on ${item.productName}`}
                          onClick={() => {
                            setSelIndex(index);
                            setKpMode("disc");
                          }}
                          className="ez-press ez-btn-label flex h-9 items-center gap-1 rounded-full bg-[var(--ez-tint)] px-3.5 text-[var(--ez-accent-700)]"
                        >
                          <Percent className="h-3.5 w-3.5" aria-hidden />
                          Disc
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div className="h-4" />
        </div>

        {/* ── KEYPAD (replaces the line-edit drawer) ── */}
        {selIndex != null && items[selIndex] ? (
          <PosKeypad
            key={selIndex}
            title={items[selIndex].productName}
            qty={items[selIndex].quantity}
            price={items[selIndex].unitCost}
            discPercent={Number((Number(items[selIndex].discountPercent) || 0).toFixed(2))}
            discAmount={posLineDiscountRupees(items[selIndex])}
            mode={kpMode}
            onModeChange={setKpMode}
            onClose={() => setSelIndex(null)}
            onRemove={() => {
              const i = selIndex;
              setSelIndex(null);
              removeLine(i);
            }}
            formatMoney={(n) => `₹${formatInr(n)}`}
            onCommit={(mode, value) => {
              const i = selIndex;
              const r =
                mode === "qty"
                  ? updateQty(i, Math.max(minQtyForUom(items[i]), value))
                  : mode === "price"
                    ? updatePrice(i, value)
                    : mode === "discAmt"
                      ? updateDiscountAmount(i, value)
                      : updateDiscountPercent(i, value);
              if (r?.error) toast.warning(r.error.message);
            }}
          />
        ) : null}

        {/* ── BILL DISCOUNT / SALESMAN / NOTES summary (tap → options) + save errors ── */}
        {items.length > 0 &&
        (totals.flatDiscountAmount > 0.005 || selectedSalesman || saleNotes.trim() || totals.flatDiscountCapped) ? (
          <button
            type="button"
            onClick={() => setOptionsOpen(true)}
            className="ez shrink-0 border-t border-[var(--ez-rule)] bg-[var(--ez-surface)] px-4 py-2 text-left"
          >
            <p className="num truncate text-[12px] font-semibold leading-[1.4] text-[var(--ez-muted-2)]">
              {[
                totals.flatDiscountAmount > 0.005
                  ? `Bill disc ${flatDiscountMode === "percent" ? `${flatDiscountValue}% ` : ""}−₹${formatInr(totals.flatDiscountAmount)}`
                  : "",
                selectedSalesman ? `Salesman ${selectedSalesman}` : "",
                saleNotes.trim() ? `Note: ${saleNotes.trim()}` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {totals.flatDiscountCapped ? (
              <p className="text-[12px] font-semibold leading-[1.4] text-[var(--ez-debit)]">
                Bill discount was capped at the maximum allowed for this bill.
              </p>
            ) : null}
          </button>
        ) : null}
        {saveError ? (
          <p className="ez shrink-0 border-t border-red-100 !bg-red-50 px-4 py-2 text-[12.5px] font-semibold text-[var(--ez-debit)]">
            {saveError}
          </p>
        ) : null}

        {/* ── TOTAL + ONE-TAP PAYMENT ── */}
        <PosPayRow
          itemsLabel={`${totals.quantity} item${totals.quantity === 1 ? "" : "s"}`}
          gstLabel={`₹${formatInr(totals.totalGst)}`}
          totalLabel={`₹${formatInr(totals.finalAmount)}`}
          savingsLabel={totals.savings > 0 ? `₹${formatInr(totals.savings)}` : undefined}
          disabled={items.length === 0}
          saving={saving}
          onPay={(m) => void runSave(m)}
          onMix={() => setMixOpen(true)}
        />

        <PosMobileRequiredDialog
          open={mobilePrompt != null}
          initialPhone={selectedCustomer?.phone ?? ""}
          onCancel={() => setMobilePrompt(null)}
          onSubmit={(mobile) => {
            const waiting = mobilePrompt;
            setMobilePrompt(null);
            // Save with the payment mode that was already chosen.
            if (waiting) void runSave(waiting.method, waiting.breakdown, mobile);
          }}
        />

        {/* ── BILL OPTIONS SHEET ── */}
        <Drawer open={optionsOpen} onOpenChange={setOptionsOpen}>
          <DrawerContent className="max-h-[90dvh] px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
            <DrawerHeader className="px-0 pb-2">
              <div className="flex items-start justify-between gap-2">
                <DrawerTitle className="text-left text-base">Bill options</DrawerTitle>
                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => setOptionsOpen(false)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </DrawerHeader>
            <div className="space-y-4 overflow-y-auto pb-2">
              <div>
                <Label className="text-xs text-muted-foreground">Bill discount</Label>
                <div className="mt-1 flex items-center gap-2">
                  <div className="flex shrink-0 overflow-hidden rounded-md border border-input">
                    {(
                      [
                        ["percent", "%"],
                        ["amount", "₹"],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => {
                          if (mode === flatDiscountMode) return;
                          setFlatDiscountMode(mode);
                          setFlatDiscountValue(0);
                        }}
                        className={cn(
                          "h-11 w-11 text-base font-semibold",
                          flatDiscountMode === mode ? "bg-primary text-primary-foreground" : "bg-background",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <Input
                    type="text"
                    inputMode="decimal"
                    className="h-11 text-base tabular-nums"
                    defaultValue={flatDiscountValue ? String(flatDiscountValue) : ""}
                    key={`flat-${flatDiscountMode}-${flatDiscountValue}`}
                    placeholder="0"
                    onFocus={selectOnFocus}
                    onBlur={(e) => {
                      const v = Number(e.target.value || 0);
                      if (!Number.isFinite(v) || v < 0) return;
                      setFlatDiscountValue(flatDiscountMode === "percent" ? Math.min(v, 100) : v);
                    }}
                  />
                </div>
                {totals.flatDiscountAmount > 0.005 ? (
                  <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                    −₹{formatInr(totals.flatDiscountAmount)} off this bill
                    {totals.flatDiscountCapped ? " (capped at the maximum allowed)" : ""}
                  </p>
                ) : null}
              </div>

              <div>
                <Label className="text-xs text-muted-foreground">Salesman</Label>
                <Select
                  value={selectedSalesman || "__none__"}
                  onValueChange={(v) => setSelectedSalesman(v === "__none__" ? "" : v)}
                >
                  <SelectTrigger className="mt-1 h-11">
                    <SelectValue placeholder="No salesman" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">No salesman</SelectItem>
                    {employees.map((emp) => (
                      <SelectItem key={emp.id} value={emp.employee_name}>
                        {emp.employee_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs text-muted-foreground">Bill note</Label>
                <Input
                  className="mt-1 h-11 text-base"
                  value={saleNotes}
                  onChange={(e) => setSaleNotes(e.target.value)}
                  placeholder="Optional note on the bill"
                  maxLength={500}
                />
              </div>

              <div>
                <Label className="text-xs text-muted-foreground">GST type</Label>
                <Select
                  value={taxType}
                  onValueChange={(v) => setTaxType(normalizeGstTaxType(v) as GstTaxType)}
                >
                  <SelectTrigger className="mt-1 h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {GST_TAX_TYPE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2 rounded-lg border border-border p-3">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs text-muted-foreground">Customer</Label>
                  <button
                    type="button"
                    className="text-xs font-semibold text-primary"
                    onClick={() => {
                      setOptionsOpen(false);
                      setCustomerPickerOpen(true);
                    }}
                  >
                    Pick existing
                  </button>
                </div>
                <p className="truncate text-sm font-medium">
                  {selectedCustomer
                    ? selectedCustomer.phone
                      ? `${selectedCustomer.customer_name} · ${selectedCustomer.phone}`
                      : selectedCustomer.customer_name
                    : WALK_IN_CUSTOMER_NAME}
                </p>
                <p className="pt-1 text-xs text-muted-foreground">Add new customer</p>
                <Input
                  className="h-11 text-base"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  placeholder="Customer name"
                  autoComplete="off"
                />
                <Input
                  type="tel"
                  inputMode="tel"
                  className="h-11 text-base"
                  value={newCustomerPhone}
                  onChange={(e) => setNewCustomerPhone(e.target.value)}
                  placeholder="Mobile number"
                  autoComplete="off"
                />
                <Button
                  variant="outline"
                  className="h-11 w-full"
                  disabled={addingCustomer}
                  onClick={() => void handleAddCustomer()}
                >
                  {addingCustomer ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add & use this customer"}
                </Button>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">Fast picks</p>
                  <p className="text-xs text-muted-foreground">Top sellers grid above the bill lines</p>
                </div>
                <Button variant={showFastPicks ? "default" : "outline"} className="h-10 shrink-0" onClick={toggleFastPicks}>
                  {showFastPicks ? "On" : "Off"}
                </Button>
              </div>

              <Button className="h-12 w-full" onClick={() => setOptionsOpen(false)}>
                Done
              </Button>
            </div>
          </DrawerContent>
        </Drawer>

        <MixPaymentDialog
          open={mixOpen}
          onOpenChange={setMixOpen}
          billAmount={totals.finalAmount}
          creditApplied={billing.creditApplied}
          onSave={(paymentData) => {
            void runSave("multiple", {
              cashAmount: paymentData.cashAmount,
              cardAmount: paymentData.cardAmount,
              upiAmount: paymentData.upiAmount,
              totalPaid: paymentData.totalPaid,
              refundAmount: paymentData.refundAmount,
            });
          }}
        />

        <MrpTierSelectionDialog
          open={mrpTierPicker != null}
          enableMrp={enableMrp}
          onOpenChange={(open) => {
            if (!open) setMrpTierPicker(null);
          }}
          barcode={mrpTierPicker?.barcode ?? ""}
          choices={toMrpTierSelectionChoices(mrpTierPicker?.choices ?? [])}
          onSelect={(choiceId) => {
            const pick = mrpTierPicker?.choices.find((c) => c.variant.id === choiceId);
            setMrpTierPicker(null);
            if (pick) addFromHit(pick);
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Saving overlay — blocks interaction + swipe-back UX */}
      {saving && (
        <div className="fixed inset-0 z-[80] flex flex-col items-center justify-center gap-3 bg-background/80 backdrop-blur-sm">
          <Loader2 className="h-10 w-10 animate-spin text-primary" />
          <p className="text-sm font-medium">Saving bill…</p>
          <p className="text-xs text-muted-foreground">Please wait — do not go back</p>
        </div>
      )}

      {/* Top — sticky search */}
      <div className="shrink-0 border-b border-border bg-background px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top,0px))]">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onFocus={selectOnFocus}
              placeholder="Search name or barcode"
              className="h-11 pl-9 pr-3 text-base"
              inputMode="search"
              autoComplete="off"
              disabled={saving}
            />
          </div>
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="h-11 w-11 shrink-0"
            onClick={openScan}
            disabled={saving}
            aria-label="Scan barcode"
          >
            <Camera className="h-5 w-5" />
          </Button>
        </div>

        <div className="mt-2">
          <AdaptiveCustomerPicker
            open={customerPickerOpen}
            onOpenChange={setCustomerPickerOpen}
            selectedId={selectedCustomer?.id ?? null}
            selectedLabel={
              selectedCustomer
                ? selectedCustomer.phone
                  ? `${selectedCustomer.customer_name} · ${selectedCustomer.phone}`
                  : selectedCustomer.customer_name
                : WALK_IN_CUSTOMER_NAME
            }
            placeholder={WALK_IN_CUSTOMER_NAME}
            searchTerm={customerSearchTerm}
            onSearchTermChange={setCustomerSearchTerm}
            options={customerOptions}
            onSelect={(customer) => {
              setSelectedCustomer(customer);
              setCustomerPickerOpen(false);
              setCustomerSearchTerm("");
            }}
            emptyMessage="No customer found"
            sheetTitle="Customer"
            walkInLabel={WALK_IN_CUSTOMER_NAME}
            onWalkIn={() => setSelectedCustomer(null)}
            triggerClassName="h-11"
            isLoading={customersLoading}
            loadingMessage="Loading customers..."
          />
        </div>

        {debouncedSearch.length >= 1 && (
          <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-border bg-card">
            {searchLoading && (
              <div className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Searching…
              </div>
            )}
            {!searchLoading && searchHits.length === 0 && (
              <p className="px-3 py-3 text-sm text-muted-foreground">No products found</p>
            )}
            {searchHits.map((hit) => {
              const salePrice = Number(hit.variant.sale_price) || 0;
              const mrp = Number(hit.variant.mrp) || 0;
              const stock = Number(hit.variant.stock_qty) || 0;
              return (
                <button
                  key={hit.variant.id}
                  type="button"
                  className="flex w-full items-center justify-between gap-2 border-b border-border/60 px-3 py-2.5 text-left last:border-0 active:bg-muted/60"
                  onClick={() => addFromHit(hit)}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{hit.product.product_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {hit.variant.barcode || "—"}
                      {hit.variant.size ? ` · ${hit.variant.size}` : ""}
                      {" · "}Stock {stock}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    {mrp > 0 && mrp !== salePrice && (
                      <p className="text-xs text-muted-foreground line-through">MRP: ₹{formatInr(mrp)}</p>
                    )}
                    <p className="text-sm font-semibold tabular-nums">₹{formatInr(salePrice)}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Middle — scroll cart */}
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-2">
        {items.length === 0 ? (
          <div className="flex h-full min-h-[12rem] flex-col items-center justify-center gap-2 text-center text-muted-foreground">
            <p className="text-sm font-medium">Cart is empty</p>
            <p className="text-xs">Search or tap Scan to add products</p>
          </div>
        ) : (
          <ul className="space-y-2 pb-4">
            {items.map((item, index) => (
              <li key={`${item.id}-${index}`}>
                <button
                  type="button"
                  className="w-full rounded-xl border border-border bg-card p-3 text-left active:bg-muted/40"
                  onClick={() => setEditIndex(index)}
                  disabled={saving}
                >
                  <p className="flex items-center gap-1 text-sm font-semibold leading-snug min-w-0">
                    <span className="truncate">{item.productName}</span>
                    <PosSchemeAppliedTag applied={item.categoryTierApplied} />
                  </p>
                  <div className="mt-2 flex items-end justify-between gap-2">
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Qty {item.quantity} · ₹{formatInr(item.unitCost)}
                    </p>
                    <p className="text-base font-bold tabular-nums whitespace-nowrap">
                      ₹{formatInr(item.netAmount)}
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Bottom — sticky footer above OwnerBottomNav + gesture bar */}
      <div
        className={cn(
          "shrink-0 border-t border-border bg-background px-3 pt-2",
          "pb-[calc(4.25rem+env(safe-area-inset-bottom,0px)+0.5rem)]",
        )}
      >
        {(lastError?.code === "DISCOUNT_CAP" || totals.flatDiscountCapped) && (
          <p className="mb-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
            {lastError?.code === "DISCOUNT_CAP"
              ? lastError.message
              : "Bill discount was capped at the maximum allowed for this gross."}
          </p>
        )}
        {saveError && (
          <p className="mb-1.5 text-xs font-medium text-destructive">{saveError}</p>
        )}
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">
              {totals.quantity} item{totals.quantity === 1 ? "" : "s"}
            </p>
            <p className="text-3xl font-black leading-none tabular-nums tracking-tight whitespace-nowrap">
              ₹{formatInr(totals.finalAmount)}
            </p>
          </div>
          <Button
            className="h-12 min-w-[8.5rem] shrink-0 px-5 text-base font-semibold"
            disabled={items.length === 0 || saving}
            onClick={() => {
              setSaveError(null);
              setPaymentOpen(true);
            }}
          >
            {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : "Pay"}
          </Button>
        </div>
      </div>

      {/* Line edit sheet */}
      <Drawer
        open={editItem != null}
        onOpenChange={(open) => {
          if (!open) setEditIndex(null);
        }}
      >
        <DrawerContent className="max-h-[90dvh] px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
          <DrawerHeader className="px-0 pb-2">
            <div className="flex items-start justify-between gap-2">
              <DrawerTitle className="text-left text-base leading-snug">
                {editItem?.productName || "Edit line"}
              </DrawerTitle>
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => setEditIndex(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          </DrawerHeader>
          {editItem != null && editIndex != null && (
            <div className="space-y-4 overflow-y-auto pb-2">
              <div>
                <Label className="text-xs text-muted-foreground">Quantity</Label>
                <div className="mt-1 flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-11 w-11"
                    onClick={() => {
                      const next = adjustQtyByStep(editItem.quantity, -1, editItem);
                      const r = updateQty(editIndex, next);
                      if (r.error) toast.warning(r.error.message);
                    }}
                  >
                    <Minus className="h-4 w-4" />
                  </Button>
                  <Input
                    type="text"
                    inputMode="decimal"
                    className="h-11 text-center text-base tabular-nums"
                    defaultValue={String(editItem.quantity)}
                    key={`qty-${editIndex}-${editItem.quantity}`}
                    onFocus={selectOnFocus}
                    onBlur={(e) => {
                      const v = Number(e.target.value);
                      if (!Number.isFinite(v)) return;
                      const r = updateQty(editIndex, Math.max(minQtyForUom(editItem), v));
                      if (r.error) toast.warning(r.error.message);
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-11 w-11"
                    onClick={() => {
                      const next = adjustQtyByStep(editItem.quantity, 1, editItem);
                      const r = updateQty(editIndex, next);
                      if (r.error) toast.warning(r.error.message);
                    }}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Unit price</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  className="mt-1 h-11 text-base tabular-nums"
                  defaultValue={String(editItem.unitCost)}
                  key={`unit-${editIndex}-${editItem.unitCost}`}
                  onFocus={selectOnFocus}
                  onBlur={(e) => {
                    const v = Number(e.target.value);
                    if (!Number.isFinite(v)) return;
                    const r = updatePrice(editIndex, v);
                    if (r.error) toast.warning(r.error.message);
                  }}
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Line discount %</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  className="mt-1 h-11 text-base tabular-nums"
                  defaultValue={String(editItem.discountPercent || 0)}
                  key={`disc-${editIndex}-${editItem.discountPercent}`}
                  onFocus={selectOnFocus}
                  onBlur={(e) => {
                    const v = Number(e.target.value);
                    if (!Number.isFinite(v)) return;
                    const r = updateDiscountPercent(editIndex, v);
                    if (r.error) toast.warning(r.error.message);
                  }}
                />
              </div>
              {editItem.categoryTierApplied ? (
                <div>
                  <Label className="text-xs text-muted-foreground">Extra Disc ₹</Label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    className="mt-1 h-11 text-base tabular-nums"
                    defaultValue={String(editItem.discountAmount || 0)}
                    key={`disc-amt-${editIndex}-${editItem.discountAmount}`}
                    onFocus={selectOnFocus}
                    onBlur={(e) => {
                      const v = Number(e.target.value);
                      if (!Number.isFinite(v)) return;
                      const r = updateDiscountAmount(editIndex, v);
                      if (r.error) toast.warning(r.error.message);
                    }}
                  />
                </div>
              ) : null}
              <p className="text-sm font-semibold tabular-nums">
                Line total: ₹{formatInr(editItem.netAmount)}
              </p>
              <Button
                variant="destructive"
                className="h-11 w-full"
                onClick={() => {
                  removeLine(editIndex);
                  setEditIndex(null);
                }}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete line
              </Button>
            </div>
          )}
        </DrawerContent>
      </Drawer>

      {/* Payment sheet */}
      <Drawer open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DrawerContent className="max-h-[90dvh] px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
          <DrawerHeader className="px-0">
            <DrawerTitle>Payment</DrawerTitle>
          </DrawerHeader>
          <div className="space-y-4 overflow-y-auto pb-2">
            <div className="text-center">
              <p className="text-xs text-muted-foreground">Net total</p>
              <p className="text-3xl font-black tabular-nums whitespace-nowrap">
                ₹{formatInr(totals.finalAmount)}
              </p>
            </div>

            <div>
              <Label className="text-xs text-muted-foreground">GST type</Label>
              <Select
                value={taxType}
                onValueChange={(v) => setTaxType(normalizeGstTaxType(v) as GstTaxType)}
              >
                <SelectTrigger className="mt-1 h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GST_TAX_TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["cash", "Cash"],
                  ["upi", "UPI"],
                  ["card", "Card"],
                  ["pay_later", "Pay later"],
                ] as const
              ).map(([method, label]) => (
                <Button
                  key={method}
                  className="h-12"
                  disabled={saving || items.length === 0}
                  onClick={() => void runSave(method)}
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : label}
                </Button>
              ))}
            </div>
            <Button
              variant="outline"
              className="h-12 w-full"
              disabled={saving || items.length === 0}
              onClick={() => {
                setPaymentOpen(false);
                setMixOpen(true);
              }}
            >
              Mix (Cash / UPI / Card split)
            </Button>
          </div>
        </DrawerContent>
      </Drawer>

      <MixPaymentDialog
        open={mixOpen}
        onOpenChange={setMixOpen}
        billAmount={totals.finalAmount}
        creditApplied={billing.creditApplied}
        onSave={(paymentData) => {
          void runSave("multiple", {
            cashAmount: paymentData.cashAmount,
            cardAmount: paymentData.cardAmount,
            upiAmount: paymentData.upiAmount,
            totalPaid: paymentData.totalPaid,
            refundAmount: paymentData.refundAmount,
          });
        }}
      />

      <MrpTierSelectionDialog
        open={mrpTierPicker != null}
        enableMrp={enableMrp}
        onOpenChange={(open) => {
          if (!open) setMrpTierPicker(null);
        }}
        barcode={mrpTierPicker?.barcode ?? ""}
        choices={toMrpTierSelectionChoices(mrpTierPicker?.choices ?? [])}
        onSelect={(choiceId) => {
          const pick = mrpTierPicker?.choices.find((c) => c.variant.id === choiceId);
          setMrpTierPicker(null);
          if (pick) addFromHit(pick);
        }}
      />
    </div>
  );
}
