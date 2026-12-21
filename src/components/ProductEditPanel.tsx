import { confirmProductRename } from "@/utils/productRenameGuard";
import { useState, useEffect, useCallback, useRef } from "react";
import { warnTransferredPriceGaps } from "@/utils/transferredPriceWarning";
import { reportIfFails } from "@/lib/reportIfFails";
import {
  findProductNameMatch,
  isProductNameTakenError,
  PRODUCT_NAME_TAKEN_MESSAGE,
} from "@/utils/productNameDedupe";
import { cleanProductName } from "@/utils/productNameMerge";
import { useQueryClient } from "@tanstack/react-query";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { LoadingButton } from "@/components/ui/loading-button";
import { supabase } from "@/integrations/supabase/client";
import { syncPurchaseItemBarcodesForSku } from "@/utils/alignPurchaseLineBarcode";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useToast } from "@/hooks/use-toast";
import { useProductFieldSettings, useSettings, type ProductFieldKey } from "@/hooks/useSettings";
import { UOM_OPTIONS } from "@/constants/uom";
import {
  ChevronLeft, ChevronRight, ChevronDown, ChevronUp, X, RotateCcw,
  Pencil, Save, Check, AlertTriangle, Clock
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getUniversalCodeScanWarning } from "@/utils/imeiValidation";
import { checkBarcodeExists } from "@/utils/barcodeValidation";
import { validateIMEI } from "@/utils/imeiValidation";
import { getNetSoldQtyForVariant } from "@/utils/variantNetSoldQty";
import { invalidateProductDashboardQueries } from "@/utils/invalidateDashboardQueries";
import { resolveVariantColor } from "@/utils/resolveVariantColor";
import {
  applyPurchaseMarkupPricing,
  calcSaleFromMrp,
  normalizePricingSaleDiscPercent,
  pricingSaleDiscPercentInputValue,
} from "@/utils/productPricingCalc";
import {
  isMissingPricingSaleDiscPercentColumn,
  omitPricingSaleDiscPercentField,
} from "@/utils/pricingSaleDiscPercentColumn";
import {
  buildPurchaseLinePatchFromProductEdit,
  type PurchaseProductEditMatch,
} from "@/utils/purchaseLineProductEdit";

interface LineItem {
  temp_id: string;
  product_id: string;
  sku_id: string;
  product_name: string;
  size: string;
  qty: number;
  pur_price: number;
  sale_price: number;
  mrp?: number;
  gst_per: number;
  hsn_code: string;
  barcode: string;
  discount_percent: number;
  line_total: number;
  brand?: string;
  category?: string;
  color?: string;
  style?: string;
  uom?: string;
}

interface ProductEditPanelProps {
  open: boolean;
  onClose: () => void;
  lineItems: LineItem[];
  currentIndex: number;
  onIndexChange: (index: number) => void;
  onProductUpdated: (tempId: string, updates: Partial<LineItem>, match?: PurchaseProductEditMatch) => void;
  focusField?: string;
  mobileErpMode?: {
    enabled?: boolean;
    allow_imei_edit_after_save?: boolean;
    imei_min_length?: number;
    imei_max_length?: number;
  };
}

interface ProductData {
  product_name: string;
  brand: string;
  category: string;
  style: string;
  color: string;
  hsn_code: string;
  gst_per: number;
  uom: string;
  default_pur_price: number;
  default_sale_price: number;
  default_mrp: number;
  purchase_gst_percent: number | null;
  sale_gst_percent: number | null;
  status: string;
}

const MARGIN_CHIPS = [10, 15, 20, 25, 30, 50];
const GST_RATES = [0, 3, 5, 12, 18, 28, 40];

const ProductEditPanel = ({
  open, onClose, lineItems, currentIndex, onIndexChange, onProductUpdated, focusField, mobileErpMode,
}: ProductEditPanelProps) => {
  const { currentOrganization } = useOrganization();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const productFieldSettings = useProductFieldSettings();
  const isFieldEnabled = (key: ProductFieldKey) => productFieldSettings[key]?.enabled !== false;
  const fieldLabel = (key: ProductFieldKey, fallback: string) =>
    productFieldSettings[key]?.label?.trim() || fallback;
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [original, setOriginal] = useState<ProductData | null>(null);
  const [form, setForm] = useState<ProductData | null>(null);
  const [loading, setLoading] = useState(false);
  const [modifiedFields, setModifiedFields] = useState<Set<string>>(new Set());
  const [showCriticalConfirm, setShowCriticalConfirm] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [showUnsavedPrompt, setShowUnsavedPrompt] = useState(false);
  const [pendingNavIndex, setPendingNavIndex] = useState<number | null>(null);
  const focusRef = useRef<HTMLInputElement>(null);
  const [currentVariant, setCurrentVariant] = useState<{
    id: string; size: string; barcode: string;
    pur_price: number; sale_price: number; mrp: number | null; active: boolean;
  } | null>(null);
  const [variantSize, setVariantSize] = useState("");
  const [sizeModified, setSizeModified] = useState(false);
  const [variantBarcode, setVariantBarcode] = useState("");
  const [barcodeModified, setBarcodeModified] = useState(false);
  const [barcodeSaving, setBarcodeSaving] = useState(false);
  /** Net sold qty for the current variant — identity freeze when > 0. */
  const [soldUnits, setSoldUnits] = useState(0);
  /** Gate for Purchase→Markup→MRP→Sale chain (purchase_settings.show_mrp). */
  const [showMrp, setShowMrp] = useState(false);
  const { data: shopSettings, isSuccess: shopSettingsLoaded } = useSettings();
  /** Ephemeral Sale Disc % for MRP→Sale pricing only — never persisted to sale_discount_*. */
  const [pricingDiscPercent, setPricingDiscPercent] = useState("");
  /** Last margin chip % so Purchase Price edits can recompute when showMrp. */
  const [lastMarkupPct, setLastMarkupPct] = useState<number | null>(null);

  const allowImeiEdit =
    !!mobileErpMode?.enabled &&
    (mobileErpMode.allow_imei_edit_after_save ?? true);
  const imeiMin = mobileErpMode?.imei_min_length ?? 4;
  const imeiMax = mobileErpMode?.imei_max_length ?? 25;

  // Section open states
  const [sections, setSections] = useState({
    basic: true, classification: true, pricing: true,
    tax: false, stock: false, additional: false
  });

  const item = lineItems[currentIndex];

  // Load product + selected variant when the line (or size/barcode) changes
  useEffect(() => {
    if (!item || !open) return;
    loadProductData(item.product_id, item.sku_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when line sku changes
  }, [item?.product_id, item?.sku_id, open]);

  // Focus field on open
  useEffect(() => {
    if (focusField && focusRef.current) {
      setTimeout(() => focusRef.current?.focus(), 300);
    }
  }, [focusField, currentIndex]);

  // Load purchase_settings.show_mrp for pricing chain (same || false convention as Product Entry)
  useEffect(() => {
    if (!open || !shopSettingsLoaded) return;
    const purchaseSettings = shopSettings?.purchase_settings;
    const ps = (purchaseSettings && typeof purchaseSettings === "object")
      ? (purchaseSettings as { show_mrp?: boolean })
      : null;
    setShowMrp(ps?.show_mrp || false);
  }, [open, shopSettingsLoaded, shopSettings]);

  const loadProductData = async (productId: string, skuId?: string) => {
    setLoading(true);
    try {
      const { data } = await supabase
        .from("products")
        .select("*")
        .eq("id", productId)
        .single();

      let variantColor: string | null = null;
      let variantData: {
        id: string;
        size: string;
        barcode: string;
        pur_price: number;
        sale_price: number;
        mrp: number | null;
        active: boolean;
        color?: string | null;
      } | null = null;

      if (skuId) {
        const { data: v } = await supabase
          .from("product_variants")
          .select("id, size, barcode, pur_price, sale_price, mrp, active, color")
          .eq("id", skuId)
          .maybeSingle();
        if (v) {
          variantData = v as typeof variantData;
          variantColor = (v as { color?: string | null }).color ?? null;
        }
      }

      if (data) {
        const pd: ProductData = {
          product_name: data.product_name || "",
          brand: data.brand || "",
          category: data.category || "",
          style: data.style || "",
          // Variant colour preferred; product.color is legacy fallback for NULL variants.
          color: resolveVariantColor(variantColor, data.color),
          hsn_code: data.hsn_code || "",
          gst_per: data.gst_per || 0,
          uom: data.uom || "NOS",
          default_pur_price: item?.pur_price || data.default_pur_price || 0,
          default_sale_price: item?.sale_price || data.default_sale_price || 0,
          default_mrp: item?.mrp || 0,
          purchase_gst_percent: data.purchase_gst_percent,
          sale_gst_percent: data.sale_gst_percent,
          status: data.status || "active",
        };
        setOriginal({ ...pd });
        setForm({ ...pd });
        setModifiedFields(new Set());
        setHasUnsavedChanges(false);
        setSaved(false);
        setPricingDiscPercent(
          pricingSaleDiscPercentInputValue((data as { pricing_sale_disc_percent?: number | null }).pricing_sale_disc_percent),
        );
        setLastMarkupPct(null);
      }

      if (variantData) {
        setCurrentVariant(variantData as any);
        setVariantSize(variantData.size || "");
        setSizeModified(false);
        setVariantBarcode(variantData.barcode || "");
        setBarcodeModified(false);
      } else {
        setCurrentVariant(null);
        setVariantSize("");
        setSizeModified(false);
        setVariantBarcode("");
        setBarcodeModified(false);
      }

      if (skuId) {
        try {
          setSoldUnits(await getNetSoldQtyForVariant(skuId));
        } catch (e) {
          console.warn("[ProductEditPanel] sold qty lookup failed", e);
          setSoldUnits(0);
        }
      } else {
        setSoldUnits(0);
      }
    } catch (err) {
      console.error("Failed to load product", err);
    } finally {
      setLoading(false);
    }
  };

  const updateField = (field: keyof ProductData, value: any) => {
    if (!form || !original) return;
    setForm(prev => prev ? { ...prev, [field]: value } : null);
    const changed = new Set(modifiedFields);
    if (value !== (original as any)[field]) {
      changed.add(field);
    } else {
      changed.delete(field);
    }
    setModifiedFields(changed);
    setHasUnsavedChanges(changed.size > 0);
  };

  const margin = form ? ((form.default_sale_price - form.default_pur_price) / (form.default_pur_price || 1)) * 100 : 0;
  const marginAmount = form ? form.default_sale_price - form.default_pur_price : 0;

  const marginColor = margin >= 10 ? "text-green-600" : margin >= 0 ? "text-amber-600" : "text-red-600";
  const marginBg = margin >= 10 ? "bg-green-50" : margin >= 0 ? "bg-amber-50" : "bg-red-50";

  const handleMarginChip = (pct: number) => {
    if (!form) return;
    setLastMarkupPct(pct);
    const disc = parseFloat(pricingDiscPercent);
    const priced = applyPurchaseMarkupPricing({
      showMrp,
      purchasePrice: form.default_pur_price,
      markupPercent: pct,
      saleDiscPercent: !isNaN(disc) ? disc : 0,
    });
    if (showMrp && priced.mrp != null) {
      // Batch MRP + Sale so both land in one state update
      setForm(prev => {
        if (!prev || !original) return prev;
        const next = { ...prev, default_mrp: priced.mrp!, default_sale_price: priced.salePrice };
        const changed = new Set(modifiedFields);
        for (const f of ["default_mrp", "default_sale_price"] as const) {
          if (next[f] !== (original as any)[f]) changed.add(f);
          else changed.delete(f);
        }
        setModifiedFields(changed);
        setHasUnsavedChanges(changed.size > 0);
        return next;
      });
    } else {
      updateField("default_sale_price", priced.salePrice);
    }
  };

  const applySaleFromMrpDisc = (mrp: number, discRaw: string) => {
    const disc = parseFloat(discRaw);
    return calcSaleFromMrp(mrp, !isNaN(disc) ? disc : 0);
  };

  const criticalFields = ["hsn_code", "gst_per", "uom"];
  const hasCriticalChanges = criticalFields.some(f => modifiedFields.has(f));
  // The confirm boxes sit at the end of the scrolling body: bring them into view when they open
  // (Save is also at the top of the panel now).
  const confirmBoxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (showCriticalConfirm || showUnsavedPrompt) confirmBoxRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [showCriticalConfirm, showUnsavedPrompt]);

  const handleSave = async (options?: { keepOpen?: boolean }) => {
    if (!form || !item) return;
    if (hasCriticalChanges && !showCriticalConfirm) {
      setShowCriticalConfirm(true);
      return;
    }

    if (!currentOrganization?.id) {
      toast({
        title: "Error",
        description: "Select an organization",
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {

      // One product per name: renaming to a name another product already has
      // (capitals, spaces and - _ . / ignored) would split its stock — use Merge instead.
      if (modifiedFields.has("product_name") && form.product_name) {
        const nameMatch = await findProductNameMatch(
          currentOrganization.id,
          form.product_name,
          item.product_id,
        );
        if (nameMatch) {
          toast({
            title: `"${nameMatch.product_name}" already exists`,
            description: "Another product already has this name. Use Merge products to combine them.",
            variant: "destructive",
          });
          setSaving(false);
          return;
        }
        // A rename changes every barcode of this product in POS: make sure it is meant.
        const renameOk = await confirmProductRename(
          currentOrganization.id,
          item.product_id,
          original?.product_name || item.product_name || "",
          cleanProductName(form.product_name).toUpperCase(),
        );
        if (!renameOk) {
          setSaving(false);
          return;
        }
      }

      // Update product master (product-wide fields only — NOT colour)
      // Color is variant-level: see product_variants update below.
      const productPatch = {
          // Only a name the user edited is rewritten: cleaning an untouched name could turn it
          // into a look-alike twin's exact name and fail the whole Save on the unique name index.
          product_name:
            form.product_name == null || !modifiedFields.has("product_name")
              ? undefined
              : cleanProductName(form.product_name).toUpperCase(),
          brand: form.brand || null,
          category: form.category || null,
          style: form.style || null,
          hsn_code: form.hsn_code || null,
          gst_per: form.gst_per,
          uom: form.uom,
          default_pur_price: form.default_pur_price,
          default_sale_price: form.default_sale_price,
          purchase_gst_percent: form.purchase_gst_percent,
          sale_gst_percent: form.sale_gst_percent,
          pricing_sale_disc_percent: normalizePricingSaleDiscPercent(pricingDiscPercent),
          updated_at: new Date().toISOString(),
      };
      const orgId = currentOrganization.id;
      let { error } = await supabase
        .from("products")
        .update(productPatch)
        .eq("id", item.product_id)
        .eq("organization_id", orgId);

      if (error && isMissingPricingSaleDiscPercentColumn(error)) {
        const retry = await supabase
          .from("products")
          .update(omitPricingSaleDiscPercentField(productPatch))
          .eq("id", item.product_id)
          .eq("organization_id", orgId);
        error = retry.error;
      }

      if (error) throw error;

      // Pricing / colour apply ONLY to the currently selected variant (barcode/size).
      const variantPatch: TablesUpdate<"product_variants"> = {};
      if (
        modifiedFields.has("default_mrp") ||
        modifiedFields.has("default_pur_price") ||
        modifiedFields.has("default_sale_price")
      ) {
        if (soldUnits > 0) {
          toast({
            title: "Price update note",
            description: `${soldUnits} units already sold at the old price — this change affects future stock only; past sales are unaffected.`,
          });
        }
        variantPatch.pur_price = form.default_pur_price;
        variantPatch.sale_price = form.default_sale_price;
        variantPatch.mrp = form.default_mrp || null;
      }
      // Only write colour when the user changed it — never NULL other sizes via products.color.
      if (modifiedFields.has("color") && item.sku_id) {
        const trimmed = form.color?.trim() || "";
        variantPatch.color = trimmed || null;
      }
      if (Object.keys(variantPatch).length > 0 && item.sku_id) {
        const { error: varErr } = await supabase
          .from("product_variants")
          .update(variantPatch)
          .eq("id", item.sku_id)
          .eq("organization_id", orgId);
        if (varErr) throw varErr;
        // A shop that already received this item by Stock Transfer keeps its old price: say so.
        if ("sale_price" in variantPatch) void warnTransferredPriceGaps(orgId, [item.sku_id]);
      }

      // This barcode's bill line only — other sizes of the same product stay as entered.
      const lineUpdates = buildPurchaseLinePatchFromProductEdit({
        form,
        line: item,
        modifiedFields,
      });
      if (Object.keys(lineUpdates).length > 0) {
        onProductUpdated(item.temp_id, lineUpdates, {
          barcode: item.barcode || currentVariant?.barcode || variantBarcode,
          skuId: item.sku_id,
        });
      }

      setOriginal({ ...form });
      setModifiedFields(new Set());
      setHasUnsavedChanges(false);
      setShowCriticalConfirm(false);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);

      // Product Dashboard too (colour chips, name, brand); includes stock reports.
      void invalidateProductDashboardQueries(queryClient, currentOrganization?.id);

      toast({
        title: "Product Updated",
        description: modifiedFields.has("product_name")
          ? `${form.product_name} saved. All barcodes of this product now show this name.`
          : `${form.product_name} saved. This barcode's line on the bill was updated.`,
      });
      if (!options?.keepOpen) onClose();
    } catch (err: any) {
      toast({
        title: isProductNameTakenError(err) ? "Product name already used" : "Error",
        description: isProductNameTakenError(err)
          ? PRODUCT_NAME_TAKEN_MESSAGE
          : err.message || "Failed to update product",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (original) {
      setForm({ ...original });
      setModifiedFields(new Set());
      setHasUnsavedChanges(false);
      setShowCriticalConfirm(false);
    }
  };

  const navigateTo = (idx: number) => {
    if (hasUnsavedChanges) {
      setPendingNavIndex(idx);
      setShowUnsavedPrompt(true);
      return;
    }
    onIndexChange(idx);
  };

  const confirmNav = (save: boolean) => {
    if (save) {
      handleSave({ keepOpen: true }).then(() => {
        if (pendingNavIndex !== null) onIndexChange(pendingNavIndex);
        setShowUnsavedPrompt(false);
        setPendingNavIndex(null);
      });
    } else {
      handleReset();
      if (pendingNavIndex !== null) onIndexChange(pendingNavIndex);
      setShowUnsavedPrompt(false);
      setPendingNavIndex(null);
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") { onClose(); e.preventDefault(); }
      if (e.ctrlKey && e.key === "s") { reportIfFails(handleSave(), "save the product"); e.preventDefault(); }
      if (e.ctrlKey && e.key === "ArrowLeft" && currentIndex > 0) { navigateTo(currentIndex - 1); e.preventDefault(); }
      if (e.ctrlKey && e.key === "ArrowRight" && currentIndex < lineItems.length - 1) { navigateTo(currentIndex + 1); e.preventDefault(); }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, currentIndex, hasUnsavedChanges]);

  const renderField = (
    label: string, field: keyof ProductData, type: string = "text",
    opts?: { ref?: any; fullWidth?: boolean; readOnly?: boolean }
  ) => {
    if (!form) return null;
    const isModified = modifiedFields.has(field);
    const origVal = original ? (original as any)[field] : "";

    return (
      <div className={cn("space-y-1", opts?.fullWidth ? "col-span-2" : "")}>
        <Label className="text-xs">{label}</Label>
        <Input
          ref={opts?.ref}
          type={type}
          value={(form as any)[field] ?? ""}
          readOnly={opts?.readOnly}
          onChange={(e) => {
            const val = type === "number" ? parseFloat(e.target.value) || 0 : e.target.value;
            updateField(field, val);
          }}
          className={cn(
            "h-9 text-sm",
            type === "number" && "no-uppercase",
            isModified && "border-l-4 border-l-amber-500",
            opts?.readOnly && "bg-muted cursor-not-allowed"
          )}
        />
        {isModified && (
          <p className="text-[11px] text-muted-foreground italic">
            was: {String(origVal || "—")}
          </p>
        )}
      </div>
    );
  };

  const toggleSection = (key: keyof typeof sections) => {
    setSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  if (!item || !form) return null;

  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="right" className="w-full sm:max-w-lg p-0 flex flex-col h-[100dvh] max-h-[100dvh] z-[60]">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-card border-b px-4 py-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <SheetTitle className="text-base font-bold flex items-center gap-2">
              <Pencil className="h-4 w-4 text-primary" />
              Edit Product
            </SheetTitle>
            {/* Save at the top too: on a short screen (Windows 7 shop PC, KS Footwear) the footer
                Save sat below the taskbar. Same action as the footer button. */}
            <LoadingButton
              size="sm"
              loading={saving}
              loadingText="Saving..."
              disabled={modifiedFields.size === 0}
              onClick={() => { void handleSave(); }}
              className={cn("h-7 text-xs gap-1 shrink-0", saved && "bg-green-600 hover:bg-green-700")}
              data-testid="product-edit-save-top"
            >
              {saved ? <><Check className="h-3 w-3" /> Saved!</> : <><Save className="h-3 w-3" /> Save</>}
            </LoadingButton>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="font-mono text-xs">{item.sku_id?.slice(0, 8)}</Badge>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-medium truncate">{item.product_name}</span>
              {item.size && (
                <span className="shrink-0 text-xs px-2 py-0.5 rounded bg-violet-100 text-violet-700 font-mono font-bold dark:bg-violet-900/30 dark:text-violet-300">
                  {item.size}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center justify-between">
            <Button variant="outline" size="sm" disabled={currentIndex === 0}
              onClick={() => navigateTo(currentIndex - 1)} className="h-7 text-xs gap-1">
              <ChevronLeft className="h-3 w-3" /> Prev
            </Button>
            <span className="text-xs text-muted-foreground font-medium">
              {currentIndex + 1} of {lineItems.length}
            </span>
            <Button variant="outline" size="sm" disabled={currentIndex === lineItems.length - 1}
              onClick={() => navigateTo(currentIndex + 1)} className="h-7 text-xs gap-1">
              Next <ChevronRight className="h-3 w-3" />
            </Button>
          </div>
          {modifiedFields.size > 0 && (
            <div className="flex items-center gap-1.5 text-xs text-amber-700 bg-amber-50 dark:bg-amber-950/30 rounded px-2 py-1">
              <AlertTriangle className="h-3 w-3" />
              {modifiedFields.size} field{modifiedFields.size > 1 ? "s" : ""} modified
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-2 space-y-2">
          {loading ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground">Loading...</div>
          ) : (
            <>
              {/* SECTION A: Basic Info */}
              <SectionBlock title="Basic Info" color="border-l-primary" open={sections.basic} onToggle={() => toggleSection("basic")}>
                <div className="grid grid-cols-2 gap-3">
                  {renderField("Product Name", "product_name", "text", { ref: focusField === "product_name" ? focusRef : undefined })}
                  {isFieldEnabled("hsn_code") && renderField(fieldLabel("hsn_code", "HSN Code"), "hsn_code", "text", { ref: focusField === "hsn_code" ? focusRef : undefined })}
                </div>
              </SectionBlock>

              {/* SECTION B: Classification */}
              <SectionBlock title="Classification" color="border-l-blue-500" open={sections.classification} onToggle={() => toggleSection("classification")}>
                <div className="grid grid-cols-2 gap-3">
                  {isFieldEnabled("brand") &&
                    renderField(fieldLabel("brand", "Brand"), "brand", "text", {
                      ref: focusField === "brand" ? focusRef : undefined,
                    })}
                  {isFieldEnabled("category") &&
                    renderField(fieldLabel("category", "Category"), "category")}
                  {isFieldEnabled("style") &&
                    renderField(fieldLabel("style", "Style / Model"), "style")}
                  {/* Colour stays editable when this barcode already has one, even if the
                      Color field is switched off in Product settings. */}
                  {(isFieldEnabled("color") || !!original?.color?.trim() || !!item?.color?.trim()) && (
                    <div className="space-y-1">
                      {renderField(fieldLabel("color", "Color"), "color")}
                      <p className="text-[10px] text-muted-foreground leading-snug">
                        Applies to this size/barcode only — other sizes keep their own colour.
                      </p>
                      {soldUnits > 0 && (
                        <p className="text-[10px] text-amber-600 leading-snug">
                          {soldUnits} unit{soldUnits === 1 ? "" : "s"} already sold: those bills keep the old colour.
                        </p>
                      )}
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label className="text-xs">Unit (UOM)</Label>
                    <Select value={form.uom} onValueChange={(v) => updateField("uom", v)}>
                      <SelectTrigger className={cn("h-9 text-sm", modifiedFields.has("uom") && "border-l-4 border-l-amber-500")}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-background z-[9999]">
                        {UOM_OPTIONS.map(o => (
                          <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {modifiedFields.has("uom") && (
                      <p className="text-[11px] text-muted-foreground italic">was: {original?.uom || "—"}</p>
                    )}
                  </div>
                </div>
              </SectionBlock>

              {/* SECTION C: Pricing */}
              <SectionBlock title="Pricing" color="border-l-green-500" open={sections.pricing} onToggle={() => toggleSection("pricing")}>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Purchase Price</Label>
                    <Input
                      ref={focusField === "pur_price" ? focusRef : undefined}
                      type="number"
                      value={form.default_pur_price ?? ""}
                      onChange={(e) => {
                        const pur = parseFloat(e.target.value) || 0;
                        if (showMrp && lastMarkupPct != null) {
                          const disc = parseFloat(pricingDiscPercent);
                          const priced = applyPurchaseMarkupPricing({
                            showMrp: true,
                            purchasePrice: pur,
                            markupPercent: lastMarkupPct,
                            saleDiscPercent: !isNaN(disc) ? disc : 0,
                          });
                          setForm(prev => {
                            if (!prev || !original) return prev;
                            const next = {
                              ...prev,
                              default_pur_price: pur,
                              default_mrp: priced.mrp ?? prev.default_mrp,
                              default_sale_price: priced.salePrice,
                            };
                            const changed = new Set(modifiedFields);
                            for (const f of ["default_pur_price", "default_mrp", "default_sale_price"] as const) {
                              if (next[f] !== (original as any)[f]) changed.add(f);
                              else changed.delete(f);
                            }
                            setModifiedFields(changed);
                            setHasUnsavedChanges(changed.size > 0);
                            return next;
                          });
                        } else if (!showMrp && lastMarkupPct != null) {
                          const priced = applyPurchaseMarkupPricing({
                            showMrp: false,
                            purchasePrice: pur,
                            markupPercent: lastMarkupPct,
                          });
                          setForm(prev => {
                            if (!prev || !original) return prev;
                            const next = { ...prev, default_pur_price: pur, default_sale_price: priced.salePrice };
                            const changed = new Set(modifiedFields);
                            for (const f of ["default_pur_price", "default_sale_price"] as const) {
                              if (next[f] !== (original as any)[f]) changed.add(f);
                              else changed.delete(f);
                            }
                            setModifiedFields(changed);
                            setHasUnsavedChanges(changed.size > 0);
                            return next;
                          });
                        } else {
                          updateField("default_pur_price", pur);
                        }
                      }}
                      className={cn("h-9 text-sm no-uppercase", modifiedFields.has("default_pur_price") && "border-l-4 border-l-amber-500")}
                    />
                  </div>
                  {renderField("Sale Price", "default_sale_price", "number", { ref: focusField === "sale_price" ? focusRef : undefined })}
                  {/* MRP box only when Settings > Purchase MRP is on */}
                  {showMrp && (
                  <div className="space-y-1">
                    <Label className="text-xs">MRP</Label>
                    <Input
                      ref={focusField === "mrp" ? focusRef : undefined}
                      type="number"
                      value={form.default_mrp ?? ""}
                      onChange={(e) => {
                        const mrp = parseFloat(e.target.value) || 0;
                        if (showMrp && mrp > 0) {
                          const sale = applySaleFromMrpDisc(mrp, pricingDiscPercent);
                          setForm(prev => {
                            if (!prev || !original) return prev;
                            const next = { ...prev, default_mrp: mrp, default_sale_price: sale };
                            const changed = new Set(modifiedFields);
                            for (const f of ["default_mrp", "default_sale_price"] as const) {
                              if (next[f] !== (original as any)[f]) changed.add(f);
                              else changed.delete(f);
                            }
                            setModifiedFields(changed);
                            setHasUnsavedChanges(changed.size > 0);
                            return next;
                          });
                        } else {
                          updateField("default_mrp", mrp);
                        }
                      }}
                      className={cn("h-9 text-sm no-uppercase", modifiedFields.has("default_mrp") && "border-l-4 border-l-amber-500")}
                    />
                  </div>
                  )}

                  {showMrp && (
                    <div className="space-y-1">
                      <Label className="text-xs">Sale Disc %</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={pricingDiscPercent}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPricingDiscPercent(val);
                          const mrp = form.default_mrp ?? 0;
                          if (mrp > 0) {
                            const sale = applySaleFromMrpDisc(mrp, val);
                            updateField("default_sale_price", sale);
                          }
                        }}
                        placeholder="e.g. 20"
                        className="h-9 text-sm no-uppercase"
                      />
                      <p className="text-[10px] text-muted-foreground leading-snug">
                        Sets Sale from MRP on this form only — not a live POS discount.
                      </p>
                    </div>
                  )}
                  
                  {/* Margin Display */}
                  <div className="space-y-1">
                    <Label className="text-xs">Margin</Label>
                    <div className={cn("h-9 rounded-md border px-3 flex items-center gap-2 text-sm font-bold", marginBg, marginColor)}>
                      <span>{margin.toFixed(1)}%</span>
                      <span className="text-xs font-normal">( ₹{marginAmount.toFixed(0)} )</span>
                    </div>
                  </div>
                </div>

                {/* Quick margin chips */}
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {MARGIN_CHIPS.map(pct => {
                    const chipBase = showMrp && form.default_mrp > 0 && form.default_pur_price > 0
                      ? ((form.default_mrp - form.default_pur_price) / form.default_pur_price) * 100
                      : margin;
                    const isActive = Math.abs(chipBase - pct) < 0.5;
                    return (
                      <button key={pct} onClick={() => handleMarginChip(pct)}
                        className={cn(
                          "px-2.5 py-1 rounded-full text-xs font-medium border transition-colors",
                          isActive
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-card border-input text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                        )}>
                        +{pct}%
                      </button>
                    );
                  })}
                </div>

                {/* MRP Validation */}
                {showMrp && form.default_mrp > 0 && form.default_sale_price > form.default_mrp && (
                  <p className="text-xs text-destructive flex items-center gap-1 mt-1">
                    <AlertTriangle className="h-3 w-3" /> Sale Price exceeds MRP
                  </p>
                )}
              </SectionBlock>

{/* SECTION D: Tax / GST */}
              <SectionBlock title="Tax / GST" color="border-l-amber-500" open={sections.tax} onToggle={() => toggleSection("tax")}>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">GST Rate (Combined)</Label>
                    <Select value={String(form.gst_per)} onValueChange={(v) => {
                      const rate = Number(v);
                      updateField("gst_per", rate);
                      if (!form.purchase_gst_percent) updateField("purchase_gst_percent", rate);
                      if (!form.sale_gst_percent) updateField("sale_gst_percent", rate);
                    }}>
                      <SelectTrigger className={cn("h-9 text-sm", modifiedFields.has("gst_per") && "border-l-4 border-l-amber-500")}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-background z-[9999]">
                        {GST_RATES.map(r => (
                          <SelectItem key={r} value={String(r)}>{r}%</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {modifiedFields.has("gst_per") && (
                      <p className="text-[11px] text-muted-foreground italic">was: {original?.gst_per}%</p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-medium text-amber-700 dark:text-amber-400">Purchase GST %</Label>
                    <Select
                      value={String(form.purchase_gst_percent ?? form.gst_per)}
                      onValueChange={(v) => updateField("purchase_gst_percent", Number(v))}
                    >
                      <SelectTrigger className={cn("h-9 text-sm", modifiedFields.has("purchase_gst_percent") && "border-l-4 border-l-amber-500")}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-background z-[9999]">
                        {GST_RATES.map(r => (
                          <SelectItem key={r} value={String(r)}>{r}%</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {modifiedFields.has("purchase_gst_percent") && (
                      <p className="text-[11px] text-muted-foreground italic">was: {original?.purchase_gst_percent ?? original?.gst_per}%</p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-medium text-green-700 dark:text-green-400">Sale GST %</Label>
                    <Select
                      value={String(form.sale_gst_percent ?? form.gst_per)}
                      onValueChange={(v) => updateField("sale_gst_percent", Number(v))}
                    >
                      <SelectTrigger className={cn("h-9 text-sm", modifiedFields.has("sale_gst_percent") && "border-l-4 border-l-amber-500")}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-background z-[9999]">
                        {GST_RATES.map(r => (
                          <SelectItem key={r} value={String(r)}>{r}%</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {modifiedFields.has("sale_gst_percent") && (
                      <p className="text-[11px] text-muted-foreground italic">was: {original?.sale_gst_percent ?? original?.gst_per}%</p>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground mt-2">
                  GST changes apply to future transactions only. Purchase GST affects purchase bills; Sale GST affects sales invoices.
                </p>
              </SectionBlock>

              {/* SECTION E: Stock & Inventory — Size and barcode edit */}
              <SectionBlock title="Stock & Inventory" color="border-l-violet-500" open={sections.stock} onToggle={() => toggleSection("stock")}>
                {currentVariant ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs font-medium">
                          Size
                          {sizeModified && <span className="ml-1 text-[10px] text-amber-600 font-semibold">(modified)</span>}
                        </Label>
                        <Input
                          value={variantSize}
                          onChange={(e) => {
                            setVariantSize(e.target.value.toUpperCase());
                            setSizeModified(e.target.value.toUpperCase() !== (currentVariant?.size || ""));
                          }}
                          className={cn("h-9 text-sm font-mono", sizeModified && "border-l-4 border-l-amber-500")}
                          placeholder="e.g. S, M, L, XL, 36"
                        />
                        {sizeModified && (
                          <p className="text-[11px] text-amber-600 italic">was: {currentVariant.size}</p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-medium">
                          {allowImeiEdit ? "IMEI Number" : "Barcode"}
                          {barcodeModified && <span className="ml-1 text-[10px] text-amber-600 font-semibold">(modified)</span>}
                        </Label>
                        {allowImeiEdit ? (
                          <Input
                            value={variantBarcode}
                            onChange={(e) => {
                              const next = e.target.value.replace(/\s/g, "").toUpperCase();
                              setVariantBarcode(next);
                              setBarcodeModified(next !== (currentVariant?.barcode || ""));
                            }}
                            className={cn(
                              "h-9 text-sm font-mono tracking-wider",
                              barcodeModified && "border-l-4 border-l-amber-500",
                            )}
                            placeholder="Scan or type IMEI..."
                          />
                        ) : (
                          <div className="h-9 flex items-center px-3 bg-muted/50 rounded-md border text-sm font-mono text-muted-foreground">
                            {currentVariant.barcode || "—"}
                          </div>
                        )}
                        {barcodeModified && (
                          <p className="text-[11px] text-amber-600 italic">was: {currentVariant.barcode || "—"}</p>
                        )}
                        {allowImeiEdit && variantBarcode && getUniversalCodeScanWarning(variantBarcode) && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-400">
                            ⚠️ {getUniversalCodeScanWarning(variantBarcode)}
                          </p>
                        )}
                      </div>
                    </div>
                    {(sizeModified || barcodeModified) && (
                      <div className="flex flex-col gap-2 pt-1">
                        {sizeModified && (
                        <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          className="h-7 text-xs gap-1 bg-amber-600 hover:bg-amber-700 text-white"
                          onClick={async () => {
                            if (!currentVariant?.id || !variantSize.trim() || !currentOrganization?.id) return;
                            const orgId = currentOrganization.id;
                            if (soldUnits > 0) {
                              toast({
                                title: "Cannot change size",
                                description: `${soldUnits} units already sold — size is locked because past sales reference this identity.`,
                                variant: "destructive",
                              });
                              return;
                            }
                            try {
                              const { error } = await supabase
                                .from("product_variants")
                                .update({ size: variantSize.trim() })
                                .eq("id", currentVariant.id)
                                .eq("organization_id", orgId);
                              if (error) throw error;
                              setCurrentVariant(prev => prev ? { ...prev, size: variantSize.trim() } : prev);
                              setSizeModified(false);
                              onProductUpdated(item.temp_id, { size: variantSize.trim() }, {
                                barcode: item.barcode || currentVariant.barcode,
                                skuId: item.sku_id,
                              });
                              toast({ title: "Size Updated", description: `Size changed to ${variantSize.trim()}` });
                            } catch (err: any) {
                              toast({ title: "Error", description: err.message, variant: "destructive" });
                            }
                          }}
                        >
                          <Save className="h-3 w-3" /> Save Size Change
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 text-xs"
                          onClick={() => { setVariantSize(currentVariant?.size || ""); setSizeModified(false); }}>
                          Cancel
                        </Button>
                        </div>
                        )}
                        {barcodeModified && allowImeiEdit && (
                        <div className="flex items-center gap-2 flex-wrap">
                        <Button
                          size="sm"
                          className="h-7 text-xs gap-1 bg-violet-600 hover:bg-violet-700 text-white"
                          disabled={barcodeSaving}
                          onClick={async () => {
                            if (!currentVariant?.id || !variantBarcode.trim() || !currentOrganization?.id) return;
                            if (soldUnits > 0) {
                              toast({
                                title: "Cannot change barcode",
                                description: `${soldUnits} units already sold — barcode is locked because past sales reference this identity.`,
                                variant: "destructive",
                              });
                              return;
                            }
                            const cleaned = variantBarcode.trim();
                            if (!validateIMEI(cleaned, imeiMin, imeiMax)) {
                              toast({
                                title: "Invalid IMEI",
                                description: `IMEI must be ${imeiMin}-${imeiMax} characters.`,
                                variant: "destructive",
                              });
                              return;
                            }
                            setBarcodeSaving(true);
                            try {
                              const conflict = await checkBarcodeExists(
                                cleaned,
                                currentOrganization.id,
                                currentVariant.id,
                              );
                              if (conflict.exists) {
                                throw new Error(`IMEI already used on ${conflict.productName}`);
                              }
                              const { error } = await supabase
                                .from("product_variants")
                                .update({ barcode: cleaned })
                                .eq("id", currentVariant.id)
                                .eq("organization_id", currentOrganization.id);
                              if (error) throw error;
                              await syncPurchaseItemBarcodesForSku(
                                currentOrganization.id,
                                currentVariant.id,
                                cleaned,
                              );
                              setCurrentVariant(prev => prev ? { ...prev, barcode: cleaned } : prev);
                              setBarcodeModified(false);
                              onProductUpdated(item.temp_id, { barcode: cleaned }, {
                                barcode: item.barcode || currentVariant.barcode,
                                skuId: item.sku_id,
                              });
                              toast({
                                title: "IMEI Updated",
                                description: `IMEI changed to ${cleaned}. Purchase lines for this item use the same barcode.`,
                              });
                            } catch (err: any) {
                              toast({ title: "Error", description: err.message, variant: "destructive" });
                            } finally {
                              setBarcodeSaving(false);
                            }
                          }}
                        >
                          <Save className="h-3 w-3" /> Save IMEI Change
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 text-xs"
                          onClick={() => {
                            setVariantBarcode(currentVariant?.barcode || "");
                            setBarcodeModified(false);
                          }}>
                          Cancel
                        </Button>
                        <p className="text-[11px] text-amber-600 w-full">Updates this unit&apos;s IMEI and the purchase lines that stock it, so a scan finds the same barcode the bill shows.</p>
                        </div>
                        )}
                        {sizeModified && (
                        <p className="text-[11px] text-amber-600">⚠️ Updates product master. Existing records unchanged.</p>
                        )}
                      </div>
                    )}
                    <div className={cn("grid gap-2 pt-1 border-t border-border/50", showMrp ? "grid-cols-3" : "grid-cols-2")}>
                      <div className="text-center">
                        <p className="text-[10px] text-muted-foreground">Pur Price</p>
                        <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">₹{currentVariant.pur_price || 0}</p>
                      </div>
                      <div className="text-center">
                        <p className="text-[10px] text-muted-foreground">Sale Price</p>
                        <p className="text-sm font-semibold text-green-700 dark:text-green-400">₹{currentVariant.sale_price || 0}</p>
                      </div>
                      {showMrp && (
                      <div className="text-center">
                        <p className="text-[10px] text-muted-foreground">MRP</p>
                        <p className="text-sm font-semibold">₹{currentVariant.mrp || "—"}</p>
                      </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Loading variant details...</p>
                )}
              </SectionBlock>
            </>
          )}

          {/* Critical changes confirmation */}
          {showCriticalConfirm && (
            <div ref={confirmBoxRef} className="border border-amber-300 bg-amber-50 dark:bg-amber-950/30 rounded-lg p-3 space-y-2">
              <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
                ⚠️ Critical Changes Detected
              </p>
              <ul className="text-xs space-y-1 text-amber-700 dark:text-amber-400">
                {criticalFields.filter(f => modifiedFields.has(f)).map(f => (
                  <li key={f}>
                    <strong>{f.toUpperCase()}</strong>: {String((original as any)[f] || "—")} → {String((form as any)[f])}
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-amber-600">These changes affect existing stock and transaction records</p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setShowCriticalConfirm(false)} className="h-7 text-xs">Cancel</Button>
                <Button size="sm" onClick={() => { void handleSave(); }} className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white">Confirm & Save</Button>
              </div>
            </div>
          )}

          {/* Unsaved changes prompt */}
          {showUnsavedPrompt && (
            <div ref={showCriticalConfirm ? undefined : confirmBoxRef} className="border border-primary/30 bg-primary/5 rounded-lg p-3 space-y-2">
              <p className="text-sm font-medium">You have unsaved changes</p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => { setShowUnsavedPrompt(false); setPendingNavIndex(null); }} className="h-7 text-xs">Cancel</Button>
                <Button size="sm" variant="secondary" onClick={() => confirmNav(false)} className="h-7 text-xs">Discard & Move</Button>
                <Button size="sm" onClick={() => confirmNav(true)} className="h-7 text-xs">Save & Move</Button>
              </div>
            </div>
          )}
        </div>

        {/* Footer — panel actions (bill Save hidden while this sheet is open) */}
        <div
          className="shrink-0 bg-card border-t px-4 py-3 flex items-center justify-between gap-2"
          style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom, 12px))" }}
        >
          <Button variant="ghost" size="sm" onClick={handleReset} disabled={modifiedFields.size === 0} className="text-xs gap-1">
            <RotateCcw className="h-3 w-3" /> Reset
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onClose} className="text-xs">Cancel</Button>
            <LoadingButton
              size="sm"
              loading={saving}
              loadingText="Saving..."
              disabled={modifiedFields.size === 0}
              onClick={() => { void handleSave(); }}
              className={cn("text-xs gap-1", saved && "bg-green-600 hover:bg-green-700")}
            >
              {saved ? <><Check className="h-3 w-3" /> Saved!</> : <><Save className="h-3 w-3" /> Save & Update Master</>}
            </LoadingButton>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
};

// Collapsible section wrapper
const SectionBlock = ({
  title, color, open, onToggle, children
}: {
  title: string; color: string; open: boolean;
  onToggle: () => void; children: React.ReactNode;
}) => (
  <div className={cn("border rounded-lg overflow-hidden", color, "border-l-4")}>
    <button onClick={onToggle}
      className="w-full flex items-center justify-between px-3 py-2 bg-card hover:bg-accent/50 transition-colors">
      <span className="text-sm font-semibold">{title}</span>
      {open ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
    </button>
    {open && <div className="px-3 pb-3 pt-1">{children}</div>}
  </div>
);

export default ProductEditPanel;
