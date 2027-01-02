import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { istCalendarYmd } from "@/lib/localDayBounds";
import { syncBillPointsAfterReturn } from "@/lib/data/billPointsAfterReturn";
import { saveSaleEditWithLines } from "@/lib/data/saveSaleEdit";
import { useState, useEffect, useRef, useMemo } from "react";
import { getAccountingEngineSettingsRow } from "@/lib/data/orgSettings";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { logError } from "@/lib/errorLogger";
import { bestEffortWrite, rollbackStep } from "@/lib/rollbackStep";
import {
  deleteJournalEntryByReference,
  recordSaleReturnJournalEntry,
} from "@/utils/accounting/journalService";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { useParams } from "react-router-dom";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Calendar } from "@/components/ui/calendar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { Trash2, Search, Plus, Check, ChevronsUpDown, ChevronLeft, RotateCcw, Barcode, Save, X, Loader2, CalendarIcon } from "lucide-react";
import { FormPageSkeleton } from "@/components/skeletons/FormPageSkeleton";
import { format } from "date-fns";
import { CameraScanButton } from "@/components/CameraBarcodeScannerDialog";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  resolveSaleReturnLineTotal,
  resolveSaleReturnUnitPrice,
  type SaleItemPriceFields,
} from "@/utils/saleReturnPricing";
import { isSaleInvoiceCancelled } from "@/utils/saleInvoiceStatus";
import { entryPageMainClass, entryPageSectionX, entryPageShellClass } from "@/lib/entryPageLayout";
import { useEntryViewportSync } from "@/hooks/useEntryViewportSync";
import {
  clearSaleReturnKeepCopy,
  readSaleReturnKeepCopy,
  writeSaleReturnKeepCopy,
} from "@/lib/saleReturnKeepCopy";
import { BillQuickTabs } from "@/components/BillQuickTabs";
import { useWindowTabs } from "@/contexts/WindowTabsContext";
import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";
import { cn } from "@/lib/utils";
import { invalidateStatusBarSummary } from "@/utils/invalidateDashboardQueries";
import { useDocGodown } from "@/hooks/useDocGodown";
import { DocGodownField } from "@/components/godowns/DocGodownBar";
import { fetchDocGodown } from "@/utils/godownDocs";
import {
  canChangeSaleReturnCustomer,
  saleReturnLinesUnchanged,
  saleReturnStockIncreaseByVariant,
  type SaleReturnCreditState,
} from "@/utils/saleReturnEditPlan";
import {
  countSoldAndReturnedForSaleReturn,
  lookupSoldVariantForSaleReturn,
} from "@/utils/saleReturnBarcodeLookup";
import { useSettings } from "@/hooks/useSettings";
import { checkOwnShopProof, isOwnShopProofRequired } from "@/utils/saleReturnOwnShopProof";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useCustomerBrandDiscounts } from "@/hooks/useCustomerBrandDiscounts";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import {
  clampSaleReturnDiscount,
  isMissingSaleReturnExtraColumn,
  saleReturnLinePricing,
  saleReturnPriceAfterDiscount,
  withoutSaleReturnExtraColumns,
} from "@/utils/saleReturnLineDiscount";
import { isAtomicBillSaveEnabled } from "@/lib/saveSaleAtomic";
import { ATOMIC_RETURN_ID_PLACEHOLDER, saveReturnWithItemsAtomic } from "@/lib/saveReturnAtomic";
import {
  type SaleReturnManualLine,
  emptyManualLine,
  isFilledManualLine,
  isMissingSaleReturnManualLinesColumnError,
  manualLineSaleRate,
  manualLineProblem,
  parseManualLines,
  SALE_RETURN_MANUAL_LINES_SQL_MISSING_MESSAGE,
  saleReturnManualLinesForSave,
  saleReturnManualLinesForTotals,
  withManualLineTotal,
} from "@/utils/saleReturnManualLines";
import {
  isManualReturnNumberEnabled,
  isReturnNumberInUse,
  keepTypedReturnNumber,
  returnNumberInUseMessage,
  typedReturnNumberProblem,
  typedReturnNumberToSave,
} from "@/lib/manualReturnNumber";

/** This computer's MRP / Disc % column switches on the Sale Return page. */
const SALE_RETURN_COLUMNS_KEY = "sale-return-columns-v1";
/** Manual line boxes: black bold text so it reads well on the shop screens. */
const MANUAL_INPUT_CLASS = "!text-[15px] font-bold text-black border-black/30 placeholder:text-black/35 placeholder:font-medium";

interface Customer {
  id: string;
  customer_name: string;
  phone: string | null;
}

interface Product {
  id: string;
  product_name: string;
  brand: string | null;
  category: string | null;
  hsn_code: string | null;
}

interface Variant {
  id: string;
  product_id: string;
  size: string;
  color: string | null;
  sale_price: number;
  stock_qty: number;
  barcode: string | null;
  gst_per: number;
}

interface ReturnItem {
  productId: string;
  variantId: string;
  productName: string;
  size: string;
  color?: string;
  barcode: string | null;
  quantity: number;
  unitPrice: number;
  gstPercent: number;
  lineTotal: number;
  hsnCode?: string;
  maxReturnable?: number;
  originalPrice?: number;
  /** Line Disc % (as billed, or the customer's brand-wise discount). */
  discountPercent?: number;
  /** Rate before the line discount; unitPrice is after it. */
  basePrice?: number;
  mrp?: number;
}

export default function SaleReturnEntry() {
  useEntryViewportSync();
  const { orgNavigate } = useOrgNavigation();
  // × in the header (like Sale Bill): close this window and go to another open bill window
  // (Sale Bill / Purchase Bill), else the Sale Returns list. A new return stays in its kept copy.
  const { activeWindow: returnActiveWindow, closeWindow: closeReturnTabWindow } = useWindowTabs();
  const { editId } = useParams<{ editId?: string }>();
  const { toast } = useToast();
  const { currentOrganization } = useOrganization();
  const { data: settingsData } = useSettings();
  // MRP and Disc % columns follow the Sale Bill's (User Rights → columns).
  const { isColumnVisible } = useUserPermissions();
  const showMrpCol = isColumnVisible("sales_invoice", "mrp");
  const queryClient = useQueryClient();

  const isEditMode = !!editId;
  // Settings -> Purchase -> "Allow typing the return number" (new returns only).
  const canTypeReturnNumber =
    !isEditMode && isManualReturnNumberEnabled((settingsData as { purchase_settings?: unknown } | null)?.purchase_settings);

  // Industrial mode, Phase 3 step 3d-3: the godown the returned goods go back into.
  // Hidden, and reads nothing, unless Industrial mode is on and the shop has godowns.
  const returnGodown = useDocGodown({
    refType: "sale_return",
    organizationId: currentOrganization?.id,
    editDocId: editId ?? null,
    toast,
  });

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<string>("");
  // The customer's brand-wise discount (Customer Master), given by default as on the Sale Bill.
  const { ensureBrandDiscountForProduct } = useCustomerBrandDiscounts(selectedCustomer || null);
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  const [customerSearchTerm, setCustomerSearchTerm] = useState("");
  const [returnDate, setReturnDate] = useState<string>(istCalendarYmd());
  const [originalSaleNumber, setOriginalSaleNumber] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [nextReturnNumber, setNextReturnNumber] = useState<string>("");
  // The next SR number as shown on open; a typed number replaces it only when it differs.
  const [shownReturnNumber, setShownReturnNumber] = useState<string>("");
  const [taxType, setTaxType] = useState<"exclusive" | "inclusive">("inclusive");
  
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [returnItems, setReturnItems] = useState<ReturnItem[]>([]);
  // Hand-typed lines that are not stock (scheme, payment discount, old product not on a bill):
  // they count in the credit note but never change stock (sale_returns.manual_lines, SQL211).
  const [manualLines, setManualLines] = useState<SaleReturnManualLine[]>([]);
  const editHadManualLinesRef = useRef(false);
  const [barcodeInput, setBarcodeInput] = useState<string>("");
  
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [editLoading, setEditLoading] = useState(false);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const lastInputTimeRef = useRef(0);
  const processingBarcodeRef = useRef(false);
  const barcodeScanner = useBarcodeScanner({
    minBarcodeLength: 4,
    maxKeystrokeInterval: 50,
    autoSubmitDelay: 120,
  });
  const [originalSaleId, setOriginalSaleId] = useState<string>('');
  const [useOriginalPriceForReturn, setUseOriginalPriceForReturn] = useState(false);

  // Fetch sale return price setting
  useEffect(() => {
    const saleSettings = settingsData?.sale_settings as any;
    if (saleSettings?.sale_return_use_original_price) {
      setUseOriginalPriceForReturn(true);
    }
  }, [settingsData]);

  // Store original item IDs for edit mode (to delete them on resave)
  const [originalItemIds, setOriginalItemIds] = useState<string[]>([]);
  // Saved lines + credit state in edit mode: header-only edits must not touch stock,
  // and a customer can only be set while the return's credit is unused.
  const [originalLines, setOriginalLines] = useState<ReturnItem[]>([]);
  const [originalCredit, setOriginalCredit] = useState<
    (SaleReturnCreditState & { credit_note_id?: string | null }) | null
  >(null);

  // Sale items loading state
  const [saleItems, setSaleItems] = useState<Array<{
    variantId: string;
    productName: string;
    size: string;
    color: string | null;
    barcode: string | null;
    unitPrice: number;
    gstPercent: number;
    hsnCode: string;
    productId: string;
    quantity: number;
    paidLineTotal: number;
    originalUnitPrice?: number;
    discountPercent?: number;
    rawItem: SaleItemPriceFields;
    mrp?: number;
  }>>([]);
  const [linkedSaleFlatDiscount, setLinkedSaleFlatDiscount] = useState(0);
  const [linkedSaleRoundOff, setLinkedSaleRoundOff] = useState(0);
  const [saleLoading, setSaleLoading] = useState(false);
  const [saleLoaded, setSaleLoaded] = useState(false);
  const [selectedSaleItemIds, setSelectedSaleItemIds] = useState<Set<string>>(new Set());

  // A new return being typed is kept in this browser tab while the user is on another window
  // (Sale Bill / Purchase Bill tabs on top) and put back here on return. Runs before the
  // customer list loads, so the kept customer stays in that list.
  const keptCustomerRef = useRef<Customer | null>(null);
  const keepRestoredForOrgRef = useRef<string | null>(null);
  useEffect(() => {
    const orgId = currentOrganization?.id;
    if (!orgId || isEditMode || keepRestoredForOrgRef.current === orgId) return;
    keepRestoredForOrgRef.current = orgId;
    const kept = readSaleReturnKeepCopy(orgId);
    if (!kept) return;
    if (kept.customer) {
      keptCustomerRef.current = kept.customer;
      setCustomers((prev) => (prev.some((c) => c.id === kept.customer!.id) ? prev : [kept.customer!, ...prev]));
      setSelectedCustomer(kept.customer.id);
    }
    if (kept.keptOnDay === istCalendarYmd() && kept.returnDate) setReturnDate(kept.returnDate);
    setOriginalSaleNumber(kept.originalSaleNumber);
    setNotes(kept.notes);
    if (kept.taxType === "exclusive" || kept.taxType === "inclusive") setTaxType(kept.taxType);
    setReturnItems(kept.returnItems as ReturnItem[]);
    setManualLines(parseManualLines(kept.manualLines));
    setOriginalSaleId(kept.originalSaleId || "");
    setLinkedSaleFlatDiscount(Number(kept.linkedSaleFlatDiscount) || 0);
    setLinkedSaleRoundOff(Number(kept.linkedSaleRoundOff) || 0);
    setSaleItems(kept.saleItems as typeof saleItems);
    setSaleLoaded(!!kept.saleLoaded);
    setSelectedSaleItemIds(new Set(kept.selectedSaleItemIds));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentOrganization?.id, isEditMode]);

  const keepCopyDoneRef = useRef(false);
  useEffect(() => {
    const orgId = currentOrganization?.id;
    if (!orgId || isEditMode || keepRestoredForOrgRef.current !== orgId || keepCopyDoneRef.current) return;
    const cust = selectedCustomer
      ? customers.find((c) => c.id === selectedCustomer) ??
        (keptCustomerRef.current?.id === selectedCustomer ? keptCustomerRef.current : null)
      : null;
    writeSaleReturnKeepCopy(orgId, {
      savedAt: Date.now(),
      keptOnDay: istCalendarYmd(),
      customer: cust ? { id: cust.id, customer_name: cust.customer_name, phone: cust.phone ?? null } : null,
      returnDate,
      originalSaleNumber,
      notes,
      taxType,
      returnItems,
      manualLines,
      originalSaleId,
      linkedSaleFlatDiscount,
      linkedSaleRoundOff,
      saleItems,
      saleLoaded,
      selectedSaleItemIds: [...selectedSaleItemIds],
    });
  }, [
    currentOrganization?.id, isEditMode, selectedCustomer, customers, returnDate, originalSaleNumber, notes,
    taxType, returnItems, manualLines, originalSaleId, linkedSaleFlatDiscount, linkedSaleRoundOff, saleItems, saleLoaded,
    selectedSaleItemIds,
  ]);
  /** Saved or cancelled: forget the kept copy (and stop writing it while the page leaves). */
  const dropKeepCopy = () => {
    keepCopyDoneRef.current = true;
    clearSaleReturnKeepCopy(currentOrganization?.id);
  };

  useEffect(() => {
    if (!currentOrganization) return;

    // Fetch initial customers
    supabase
      .from("customers")
      .select("id, customer_name, phone")
      .eq("organization_id", currentOrganization.id)
      .is("deleted_at", null)
      .order("customer_name")
      .limit(50)
      .then(({ data }) => {
        const list = data || [];
        const kept = keptCustomerRef.current;
        setCustomers(kept && !list.some((c) => c.id === kept.id) ? [kept, ...list] : list);
      });

    // Only generate new return number if not editing
    if (!isEditMode) {
      supabase.rpc('generate_sale_return_number', {
        p_organization_id: currentOrganization.id
      }).then(({ data }) => {
        if (data) {
          setNextReturnNumber(data);
          setShownReturnNumber(data);
        }
      });
    }

  }, [currentOrganization, isEditMode]);

  // Historically sold IDs (not net-of-returns). Invalidated on sale save/delete only.
  const { data: soldVariantIdRows } = useQuery({
    queryKey: ["sold-variant-ids", currentOrganization?.id],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_sold_variant_ids", {
        p_org_id: currentOrganization!.id,
      });
      if (error) throw error;
      return (data || []) as Array<{ product_id: string | null; variant_id: string | null }>;
    },
    enabled: !!currentOrganization?.id,
    staleTime: 300_000,
  });

  // Load sold products/variants when RPC cache updates
  useEffect(() => {
    if (!currentOrganization || !soldVariantIdRows) return;
    void fetchAllProducts(soldVariantIdRows);
  }, [currentOrganization, soldVariantIdRows]);

  // Load existing return data when in edit mode
  useEffect(() => {
    if (!editId || !currentOrganization) return;
    loadReturnForEdit(editId);
  }, [editId, currentOrganization]);

  const loadReturnForEdit = async (returnId: string) => {
    setEditLoading(true);
    try {
      const { data: returnData, error: returnError } = await supabase
        .from("sale_returns")
        .select("*")
        .eq("id", returnId)
        .eq("organization_id", currentOrganization?.id)
        .single();

      if (returnError || !returnData) {
        toast({ title: "Error", description: "Sale return not found", variant: "destructive" });
        orgNavigate("/sale-returns");
        return;
      }

      setNextReturnNumber(returnData.return_number || "");
      setSelectedCustomer(returnData.customer_id || "");
      setReturnDate(returnData.return_date?.split("T")[0] || istCalendarYmd());
      setOriginalSaleNumber(returnData.original_sale_number || "");
      setNotes(returnData.notes || "");

      if (returnData.customer_id) {
        const { data: custData } = await supabase
          .from("customers")
          .select("id, customer_name, phone")
          .eq("id", returnData.customer_id)
          .single();
        if (custData) {
          setCustomers(prev => {
            const exists = prev.some(c => c.id === custData.id);
            return exists ? prev : [custData, ...prev];
          });
        }
      }

      const { data: items, error: itemsError } = await supabase
        .from("sale_return_items")
        .select("*")
        .eq("return_id", returnId);

      if (itemsError) throw itemsError;

      setOriginalItemIds((items || []).map(i => i.id));

      const mappedItems: ReturnItem[] = (items || []).map(item => ({
        productId: item.product_id || "",
        variantId: item.variant_id || "",
        productName: item.product_name,
        size: item.size,
        color: (item as any).color || undefined,
        barcode: item.barcode,
        quantity: item.quantity,
        unitPrice: item.unit_price,
        gstPercent: item.gst_percent,
        lineTotal: item.line_total,
        hsnCode: item.hsn_code || "",
        // SQL 170 columns (empty on older returns).
        mrp: Number((item as { mrp?: number | null }).mrp) > 0 ? Number((item as { mrp?: number | null }).mrp) : undefined,
        basePrice:
          Number((item as { price_before_discount?: number | null }).price_before_discount) > 0
            ? Number((item as { price_before_discount?: number | null }).price_before_discount)
            : undefined,
        discountPercent: clampSaleReturnDiscount((item as { discount_percent?: number | null }).discount_percent) || undefined,
      }));

      setReturnItems(mappedItems);
      setOriginalLines(mappedItems);
      const loadedManualLines = parseManualLines((returnData as { manual_lines?: unknown }).manual_lines);
      editHadManualLinesRef.current = loadedManualLines.length > 0;
      setManualLines(loadedManualLines);

      let creditNoteUsed = 0;
      const cnId = (returnData as any).credit_note_id as string | null | undefined;
      if (cnId) {
        const { data: cn } = await supabase
          .from("credit_notes")
          .select("used_amount")
          .eq("id", cnId)
          .maybeSingle();
        creditNoteUsed = Number((cn as any)?.used_amount) || 0;
      }
      setOriginalCredit({
        customer_id: returnData.customer_id || null,
        credit_status: (returnData as any).credit_status ?? null,
        linked_sale_id: (returnData as any).linked_sale_id ?? null,
        refund_type: (returnData as any).refund_type ?? null,
        credit_note_id: cnId || null,
        creditNoteUsed,
      });
    } catch (error) {
      console.error("Error loading sale return:", error);
      toast({ title: "Error", description: "Failed to load sale return", variant: "destructive" });
    } finally {
      setEditLoading(false);
    }
  };

  const fetchAllProducts = async (
    soldRows: Array<{ product_id: string | null; variant_id: string | null }>,
  ) => {
    try {
      const soldVariantIds = new Set<string>();
      const soldProductIds = new Set<string>();
      for (const item of soldRows) {
        if (item.product_id) soldProductIds.add(item.product_id);
        if (item.variant_id) soldVariantIds.add(item.variant_id);
      }

      const productIdArray = Array.from(soldProductIds);
      if (productIdArray.length === 0) {
        setProducts([]);
        setVariants([]);
        return;
      }

      const allProducts: Product[] = [];
      for (let i = 0; i < productIdArray.length; i += 500) {
        const batch = productIdArray.slice(i, i + 500);
        const { data, error } = await supabase
          .from("products")
          .select("id, product_name, brand, category, hsn_code")
          .in("id", batch)
          .eq("status", "active")
          .is("deleted_at", null);
        if (error) throw error;
        allProducts.push(...(data || []));
      }

      const variantIdArray = Array.from(soldVariantIds);
      const allVariants: Variant[] = [];
      for (let i = 0; i < variantIdArray.length; i += 500) {
        const batch = variantIdArray.slice(i, i + 500);
        const { data: variantsData, error: variantsError } = await supabase
          .from("product_variants")
          .select("id, product_id, size, color, sale_price, stock_qty, barcode, products(gst_per)")
          .in("id", batch)
          .eq("active", true)
          .is("deleted_at", null);

        if (variantsError) throw variantsError;

        allVariants.push(
          ...(variantsData?.map((v) => ({
            id: v.id,
            product_id: v.product_id,
            size: v.size,
            color: v.color || null,
            sale_price: v.sale_price || 0,
            stock_qty: v.stock_qty,
            barcode: v.barcode,
            gst_per: (v.products as any)?.gst_per || 0,
          })) || [])
        );
      }

      setProducts(allProducts);
      setVariants(allVariants);
    } catch (error) {
      console.error("Error loading sold products:", error);
      toast({ title: "Error", description: "Failed to load sold products", variant: "destructive" });
    }
  };

  const filteredProducts = products.filter((product) => {
    const search = searchTerm.toLowerCase();
    if (!search) return true;
    const matchingVariants = variants.filter(v => v.product_id === product.id);
    const barcodeMatch = matchingVariants.some(v => v.barcode?.toLowerCase().includes(search));
    
    return (
      product.product_name.toLowerCase().includes(search) ||
      product.brand?.toLowerCase().includes(search) ||
      product.category?.toLowerCase().includes(search) ||
      barcodeMatch
    );
  });
  const saleReturnPriceOpts = () => ({
    useOriginalPrice: useOriginalPriceForReturn,
    billFlatDiscount: linkedSaleFlatDiscount,
    billRoundOff: linkedSaleRoundOff,
  });

  // Get unit price from a specific sale's items for a given variant
  const getPriceFromSale = async (
    variantId: string,
    specificSaleId?: string,
    useOriginalPrice?: boolean,
  ): Promise<{ price: number; originalPrice?: number; discountPercent?: number; mrp?: number } | null> => {
    try {
      // No bill linked but a customer picked: this customer's last bill of the barcode (what he
      // paid, with his brand-wise discount), not the last bill of anyone.
      const byCustomer = !specificSaleId && !!selectedCustomer;
      let query = supabase
        .from('sale_items')
        .select(
          byCustomer
            ? 'unit_price, per_qty_net_amount, line_total, quantity, discount_percent, net_after_discount, mrp, sales!inner(customer_id)'
            : 'unit_price, per_qty_net_amount, line_total, quantity, discount_percent, net_after_discount, mrp',
        )
        .eq('variant_id', variantId)
        .is('deleted_at', null);

      if (specificSaleId) {
        query = query.eq('sale_id', specificSaleId);
      } else {
        if (byCustomer) query = query.eq('sales.customer_id', selectedCustomer);
        query = query.order('created_at', { ascending: false }).limit(1);
      }

      const { data: row } = await query.maybeSingle();
      if (!row) return null;
      const data = row as unknown as SaleItemPriceFields & { unit_price: number; discount_percent: number | null; mrp?: number | null };

      let billFlat = linkedSaleFlatDiscount;
      let billRound = linkedSaleRoundOff;
      if (specificSaleId && billFlat <= 0.01 && Math.abs(billRound) < 0.001) {
        const { data: saleHdr } = await supabase
          .from('sales')
          .select('flat_discount_amount, round_off')
          .eq('id', specificSaleId)
          .maybeSingle();
        if (saleHdr) {
          billFlat = Number(saleHdr.flat_discount_amount) || 0;
          billRound = Number(saleHdr.round_off) || 0;
        }
      }

      const opts = {
        useOriginalPrice: useOriginalPrice ?? useOriginalPriceForReturn,
        billFlatDiscount: billFlat,
        billRoundOff: billRound,
      };
      const price = resolveSaleReturnUnitPrice(data, opts);
      if (price <= 0) return null;

      const origPrice = data.unit_price && data.unit_price > 0 ? data.unit_price : undefined;
      const discPct =
        data.discount_percent && data.discount_percent > 0 ? data.discount_percent : undefined;
      return { price, originalPrice: origPrice, discountPercent: discPct, mrp: Number(data.mrp) > 0 ? Number(data.mrp) : undefined };
    } catch {
      return null;
    }
  };

  /** A new line's price: as billed when found on a bill, else sale price less the brand discount. */
  // The customer's brand list is read fresh (waiting for it if it is still loading), so an item
  // scanned right after picking the customer still gets the brand discount.
  const priceNewLine = async (
    fromSale: { price: number; originalPrice?: number; discountPercent?: number; mrp?: number } | null,
    product: { product_name: string; brand?: string | null },
    variant: { sale_price: number; mrp?: number | null },
  ) =>
    saleReturnLinePricing({
      fromSale,
      salePrice: Number(variant.sale_price) || 0,
      brandDiscountPercent:
        fromSale || useOriginalPriceForReturn
          ? 0
          : (await ensureBrandDiscountForProduct(product.brand || null, product.product_name)) || 0,
      useOriginalPrice: useOriginalPriceForReturn,
      mrp: variant.mrp,
    });

  // Helper: fetch max returnable qty for a variant
  const getMaxReturnable = async (variantId: string, barcode?: string | null): Promise<number> => {
    if (!currentOrganization?.id) return 0;
    const { maxReturnable } = await countSoldAndReturnedForSaleReturn(
      currentOrganization.id,
      variantId,
      (barcode || "").trim(),
    );
    return maxReturnable;
  };

  /**
   * Settings → Sale "Company barcode returns need this shop's bill": a universal code (Jockey…)
   * is in every shop, so it must be on the linked bill or sold to the picked customer here.
   * True when blocked (message shown). Not checked while editing a saved return: its own lines
   * would count as already returned.
   */
  const ownShopProofBlocks = async (
    variantId: string,
    barcode: string | null | undefined,
    proposedTotalCartQty: number,
    productLabel?: string,
  ): Promise<boolean> => {
    if (isEditMode || !currentOrganization?.id) return false;
    const problem = await checkOwnShopProof({
      saleSettings: settingsData?.sale_settings,
      organizationId: currentOrganization.id,
      variantId,
      barcode,
      proposedTotalCartQty,
      proof: {
        saleId: originalSaleId || null,
        customerId: selectedCustomer || null,
        customerName: customers.find((c) => c.id === selectedCustomer)?.customer_name ?? null,
      },
    });
    if (!problem) return false;
    toast({
      title: problem.title,
      description: productLabel ? `${productLabel}: ${problem.description}` : problem.description,
      variant: "destructive",
    });
    return true;
  };

  const addProduct = async (productId: string, variantId: string) => {
    const product = products.find((p) => p.id === productId);
    const variant = variants.find((v) => v.id === variantId);

    if (!product || !variant) return;

    const maxReturnable = await getMaxReturnable(variantId, variant.barcode);
    if (maxReturnable <= 0) {
      toast({ title: "Cannot Return", description: `${product.product_name} (${variant.size}) — all sold units already returned`, variant: "destructive" });
      setSearchOpen(false);
      return;
    }
    const cartQty = returnItems.filter((it) => it.variantId === variantId).reduce((n, it) => n + it.quantity, 0);
    if (await ownShopProofBlocks(variantId, variant.barcode, cartQty + 1, product.product_name)) {
      setSearchOpen(false);
      return;
    }

    const fetchedResult = await getPriceFromSale(variantId, originalSaleId || undefined, useOriginalPriceForReturn);
    const priced = await priceNewLine(fetchedResult, product, variant);

    const newItem: ReturnItem = {
      productId: product.id,
      variantId: variant.id,
      productName: product.product_name,
      size: variant.size,
      barcode: variant.barcode,
      quantity: 1,
      unitPrice: priced.unitPrice,
      gstPercent: variant.gst_per,
      lineTotal: priced.unitPrice,
      hsnCode: product.hsn_code || '',
      maxReturnable,
      originalPrice: fetchedResult?.originalPrice,
      discountPercent: priced.discountPercent,
      basePrice: priced.basePrice,
      mrp: priced.mrp,
    };

    setReturnItems([...returnItems, newItem]);
    setSearchOpen(false);
    setSearchTerm("");
    
    setTimeout(() => barcodeInputRef.current?.focus(), 100);
  };

  /** Sale-bill style: scanner / Enter / camera auto-adds the return line. */
  const searchAndAddProduct = async (rawQuery: string) => {
    const query = rawQuery.trim();
    if (!query || !currentOrganization?.id) return;
    if (processingBarcodeRef.current) return;

    processingBarcodeRef.current = true;
    barcodeScanner.markSubmitted(query);
    barcodeScanner.cancelAutoSubmit();

    try {
      let variant = variants.find((v) => v.barcode === query);
      let product = variant ? products.find((p) => p.id === variant!.product_id) : null;

      if (!variant || !product) {
        try {
          const soldMatch = await lookupSoldVariantForSaleReturn(currentOrganization.id, query);
          if (soldMatch) {
            product = soldMatch.product;
            variant = soldMatch.variant;
            setProducts((prev) =>
              prev.some((p) => p.id === soldMatch.product.id) ? prev : [...prev, soldMatch.product],
            );
            setVariants((prev) =>
              prev.some((v) => v.id === soldMatch.variant.id) ? prev : [...prev, soldMatch.variant],
            );
          }
        } catch (err) {
          console.error("DB barcode lookup error:", err);
        }
      }

      if (!variant) {
        const matchedProduct = products.find((p) =>
          p.product_name.toLowerCase().includes(query.toLowerCase()),
        );
        if (matchedProduct) {
          product = matchedProduct;
          variant = variants.find((v) => v.product_id === matchedProduct.id);
        }
      }

      if (!variant || !product) {
        toast({
          title: "Product not found",
          description:
            `Barcode "${query}" is not on an active product and no sold invoice line matches it.\n\n` +
            "If this box was billed, type the original invoice number (INV/… or POS/…) above and click Load Items.\n\n" +
            "For an old product that is not in the software, press \"Manual line\" and type it by hand (no stock change).",
          variant: "destructive",
        });
        setBarcodeInput("");
        return;
      }

      const maxReturnable = await getMaxReturnable(variant.id, query);
      const variantId = variant.id;
      const productSnap = product;
      const variantSnap = variant;

      const existing = returnItems.find((item) => item.variantId === variantId);
      if (existing) {
        if (existing.quantity >= maxReturnable) {
          toast({
            title: "Cannot Return",
            description: `${productSnap.product_name} (${variantSnap.size}) — max returnable is ${maxReturnable}`,
            variant: "destructive",
          });
          setBarcodeInput("");
          return;
        }
        if (await ownShopProofBlocks(variantId, variantSnap.barcode || query, existing.quantity + 1, productSnap.product_name)) {
          setBarcodeInput("");
          return;
        }
        setReturnItems((prev) =>
          prev.map((item) =>
            item.variantId === variantId
              ? {
                  ...item,
                  quantity: item.quantity + 1,
                  lineTotal: (item.quantity + 1) * item.unitPrice,
                  maxReturnable,
                }
              : item,
          ),
        );
        setBarcodeInput("");
        setTimeout(() => barcodeInputRef.current?.focus(), 50);
        return;
      }

      if (maxReturnable <= 0) {
        toast({
          title: "Cannot Return",
          description: `${productSnap.product_name} (${variantSnap.size}) — all sold units already returned`,
          variant: "destructive",
        });
        setBarcodeInput("");
        return;
      }
      if (await ownShopProofBlocks(variantId, variantSnap.barcode || query, 1, productSnap.product_name)) {
        setBarcodeInput("");
        return;
      }

      const fetchedResult = await getPriceFromSale(
        variantId,
        originalSaleId || undefined,
        useOriginalPriceForReturn,
      );
      const priced = await priceNewLine(fetchedResult, productSnap, variantSnap);

      const newItem: ReturnItem = {
        productId: productSnap.id,
        variantId,
        productName: productSnap.product_name,
        size: variantSnap.size,
        color: variantSnap.color || undefined,
        barcode: variantSnap.barcode,
        quantity: 1,
        unitPrice: priced.unitPrice,
        gstPercent: variantSnap.gst_per,
        lineTotal: priced.unitPrice,
        hsnCode: productSnap.hsn_code || "",
        maxReturnable,
        originalPrice: fetchedResult?.originalPrice,
        discountPercent: priced.discountPercent,
        basePrice: priced.basePrice,
        mrp: priced.mrp,
      };
      setReturnItems((prev) => [...prev, newItem]);
      setBarcodeInput("");
      setTimeout(() => barcodeInputRef.current?.focus(), 50);
    } finally {
      setTimeout(() => {
        processingBarcodeRef.current = false;
      }, 150);
    }
  };

  const handleBarcodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    barcodeScanner.cancelAutoSubmit();
    await searchAndAddProduct(barcodeInput);
  };

  const updateQuantity = (index: number, quantity: number) => {
    if (quantity < 1) return;
    const item = returnItems[index];
    const max = item.maxReturnable;
    if (max && quantity > max) {
      toast({ title: "Limit Exceeded", description: `Max returnable for ${item.productName} (${item.size}) is ${max}`, variant: "destructive" });
      quantity = max;
    }
    const updated = [...returnItems];
    updated[index].quantity = quantity;
    updated[index].lineTotal = quantity * updated[index].unitPrice;
    setReturnItems(updated);
  };

  /** Disc % typed on a line: price after discount = Price × (1 − Disc %). */
  const updateDiscount = (index: number, value: string) => {
    const disc = clampSaleReturnDiscount(value);
    setReturnItems((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        const base = item.basePrice ?? item.unitPrice;
        const unitPrice = saleReturnPriceAfterDiscount(base, disc);
        return { ...item, basePrice: base, discountPercent: disc, unitPrice, lineTotal: item.quantity * unitPrice };
      }),
    );
  };

  const removeItem = (index: number) => {
    setReturnItems(returnItems.filter((_, i) => i !== index));
  };

  // Load sale items by invoice number
  const loadSaleByNumber = async () => {
    if (!originalSaleNumber.trim() || !currentOrganization) return;
    setSaleLoading(true);
    setSaleLoaded(false);
    setSaleItems([]);
    setSelectedSaleItemIds(new Set());
    try {
      const { data: sale, error: saleError } = await supabase
        .from('sales')
        .select(
          'id, customer_id, flat_discount_amount, round_off, is_cancelled, payment_status, sale_number, sale_items(id, product_id, variant_id, product_name, size, color, barcode, unit_price, mrp, gst_percent, hsn_code, quantity, line_total, per_qty_net_amount, net_after_discount, discount_percent)',
        )
        .eq('organization_id', currentOrganization.id)
        .eq('sale_number', originalSaleNumber.trim())
        .is('deleted_at', null)
        .single();

      if (saleError || !sale) {
        toast({ title: 'Not Found', description: `No sale found with number "${originalSaleNumber.trim()}"`, variant: 'destructive' });
        setSaleLoading(false);
        return;
      }

      if (isSaleInvoiceCancelled(sale)) {
        toast({
          title: 'Invoice Cancelled',
          description: `Invoice ${sale.sale_number} is cancelled. Sale return is not allowed against cancelled bills.`,
          variant: 'destructive',
        });
        setSaleLoading(false);
        return;
      }

      if (!selectedCustomer && sale.customer_id) {
        setSelectedCustomer(sale.customer_id);
        const { data: custData } = await supabase
          .from('customers')
          .select('id, customer_name, phone')
          .eq('id', sale.customer_id)
          .single();
        if (custData) {
          setCustomers(prev => {
            const exists = prev.some(c => c.id === custData.id);
            return exists ? prev : [custData, ...prev];
          });
        }
      }

      const billFlat = Number((sale as any).flat_discount_amount) || 0;
      const billRound = Number((sale as any).round_off) || 0;
      setLinkedSaleFlatDiscount(billFlat);
      setLinkedSaleRoundOff(billRound);

      const priceOpts = {
        useOriginalPrice: useOriginalPriceForReturn,
        billFlatDiscount: billFlat,
        billRoundOff: billRound,
      };

      const saleItemsArr = (sale as any).sale_items || [];
      const items = saleItemsArr.map((item: any) => {
        const raw: SaleItemPriceFields = {
          unit_price: item.unit_price,
          per_qty_net_amount: item.per_qty_net_amount,
          net_after_discount: item.net_after_discount,
          line_total: item.line_total,
          quantity: item.quantity,
          discount_percent: item.discount_percent,
        };
        const qty = Number(item.quantity) || 1;
        const unitPrice = resolveSaleReturnUnitPrice(raw, priceOpts);
        const paidLineTotal = resolveSaleReturnLineTotal(raw, qty, priceOpts);
        return {
          variantId: item.variant_id || '',
          productName: item.product_name || '',
          size: item.size || '',
          color: item.color || null,
          barcode: item.barcode || null,
          unitPrice,
          gstPercent: item.gst_percent || 0,
          hsnCode: item.hsn_code || '',
          productId: item.product_id || '',
          quantity: qty,
          paidLineTotal,
          originalUnitPrice:
            item.unit_price && item.unit_price > 0 ? item.unit_price : undefined,
          discountPercent:
            item.discount_percent && item.discount_percent > 0
              ? item.discount_percent
              : undefined,
          rawItem: raw,
          mrp: Number(item.mrp) > 0 ? Number(item.mrp) : undefined,
        };
      });

      setOriginalSaleId(sale.id);
      // A bill sent out of a godown: its returned goods go back there unless the user picks another.
      if (!isEditMode && returnGodown.visible && sale.id) {
        void fetchDocGodown("sale", String(sale.id))
          .then((godownId) => {
            if (godownId && returnGodown.choices.some((g) => g.id === godownId && g.is_active)) {
              returnGodown.setValue(godownId);
            }
          })
          .catch(() => undefined);
      }
      setSaleItems(items);
      setSaleLoaded(true);
      toast({ title: 'Sale Loaded', description: `${items.length} item(s) found — select which to return` });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message || 'Failed to load sale', variant: 'destructive' });
    } finally {
      setSaleLoading(false);
    }
  };

  const toggleSaleItemSelection = (variantId: string) => {
    setSelectedSaleItemIds(prev => {
      const next = new Set(prev);
      if (next.has(variantId)) next.delete(variantId);
      else next.add(variantId);
      return next;
    });
  };

  const addSelectedSaleItems = () => {
    const toAdd = saleItems.filter(item => selectedSaleItemIds.has(item.variantId));
    const priceOpts = saleReturnPriceOpts();
    toAdd.forEach(item => {
      const lineTotal = resolveSaleReturnLineTotal(item.rawItem, item.quantity, priceOpts);
      const unitPrice =
        item.quantity > 0 ? lineTotal / item.quantity : item.unitPrice;
      setReturnItems(prev => {
        const exists = prev.find(p => p.variantId === item.variantId);
        if (exists) return prev;
        return [...prev, {
          productId: item.productId,
          variantId: item.variantId,
          productName: item.productName,
          size: item.size,
          color: item.color || undefined,
          barcode: item.barcode,
          quantity: item.quantity,
          unitPrice,
          gstPercent: item.gstPercent,
          lineTotal,
          hsnCode: item.hsnCode,
          originalPrice: item.originalUnitPrice,
          discountPercent: useOriginalPriceForReturn ? 0 : clampSaleReturnDiscount(item.discountPercent),
          basePrice: useOriginalPriceForReturn ? unitPrice : (item.originalUnitPrice ?? unitPrice),
          mrp: item.mrp,
        }];
      });
    });
    setSaleLoaded(false);
    setSaleItems([]);
    setSelectedSaleItemIds(new Set());
    toast({ title: 'Added', description: `${toAdd.length} item(s) added to return` });
  };

  /** MRP, price before discount and Disc % saved on the line (SQL 170). */
  const saleReturnLineExtras = (item: ReturnItem) => ({
    mrp: item.mrp ?? mrpByVariant.get(item.variantId) ?? null,
    price_before_discount: item.basePrice ?? null,
    discount_percent: item.discountPercent ?? null,
  });

  const calculateTotals = () => {
    // Product lines and the filled manual lines (scheme, discount, old product) together.
    const lines: Array<{ lineTotal: number; gstPercent: number }> = [
      ...returnItems,
      ...saleReturnManualLinesForTotals(manualLines),
    ];
    const grossAmount = lines.reduce((sum, item) => sum + item.lineTotal, 0);
    
    let gstAmount: number;
    if (taxType === "inclusive") {
      gstAmount = lines.reduce((sum, item) => {
        return sum + (item.lineTotal - (item.lineTotal / (1 + item.gstPercent / 100)));
      }, 0);
    } else {
      gstAmount = lines.reduce((sum, item) => {
        return sum + (item.lineTotal * item.gstPercent) / 100;
      }, 0);
    }
    
    const netAmount = taxType === "inclusive" ? grossAmount : grossAmount + gstAmount;
    return { grossAmount, gstAmount, netAmount };
  };

  const handleSave = async () => {
    // PRIMARY GUARD: synchronous ref (React state updates are async — `saving` check is insufficient against rapid double-clicks)
    if (savingRef.current) return;
    if (saving) return;
    savingRef.current = true;
    try {
      await handleSaveInner();
    } finally {
      savingRef.current = false;
    }
  };

  const handleSaveInner = async () => {
    const filledManualLines = manualLines.filter(isFilledManualLine);
    if (returnItems.length === 0 && filledManualLines.length === 0) {
      toast({ title: "Error", description: "Please add at least one item or manual line", variant: "destructive" });
      return;
    }
    for (let i = 0; i < filledManualLines.length; i++) {
      const problem = manualLineProblem(filledManualLines[i], i);
      if (problem) {
        toast({ title: "Manual line", description: problem, variant: "destructive" });
        return;
      }
    }
    // Company-barcode lines: check again with the bill / customer on screen now (qty typed in
    // the grid, or the customer changed after scanning).
    if (!isEditMode && isOwnShopProofRequired(settingsData?.sale_settings)) {
      const qtyBySku = new Map<string, { barcode: string | null; qty: number; name: string }>();
      for (const it of returnItems) {
        const prev = qtyBySku.get(it.variantId);
        qtyBySku.set(it.variantId, {
          barcode: prev?.barcode ?? it.barcode,
          qty: (prev?.qty ?? 0) + (Number(it.quantity) || 0),
          name: prev?.name ?? it.productName,
        });
      }
      for (const [variantId, row] of qtyBySku) {
        if (row.qty <= 0) continue;
        if (await ownShopProofBlocks(variantId, row.barcode, row.qty, row.name)) return;
      }
    }
    // Manual lines are kept in sale_returns.manual_lines (SQL211). Stop before saving if the
    // column is missing, or the credit note would include lines that are not saved.
    const sendManualLines = filledManualLines.length > 0 || (isEditMode && editHadManualLinesRef.current);
    if (filledManualLines.length > 0) {
      const { error: colErr } = await supabase.from("sale_returns").select("manual_lines" as never).limit(1);
      if (colErr) {
        toast({
          title: "Manual line",
          description: isMissingSaleReturnManualLinesColumnError(colErr)
            ? SALE_RETURN_MANUAL_LINES_SQL_MISSING_MESSAGE
            : colErr.message,
          variant: "destructive",
        });
        return;
      }
    }
    const manualLinesPayload = (() => {
      const ml = saleReturnManualLinesForSave(manualLines);
      return ml.length > 0 ? ml : null;
    })();

    // Final validation: check no item exceeds max returnable
    const overItems = returnItems.filter(item => item.maxReturnable && item.quantity > item.maxReturnable);
    if (overItems.length > 0) {
      const msg = overItems.map(i => `${i.productName} (${i.size}): max ${i.maxReturnable}`).join(', ');
      toast({ title: "Quantity Exceeded", description: `Reduce qty: ${msg}`, variant: "destructive" });
      return;
    }

    const typedReturnNumber = isEditMode
      ? null
      : typedReturnNumberToSave(nextReturnNumber, shownReturnNumber, canTypeReturnNumber);
    if (typedReturnNumber) {
      const problem = typedReturnNumberProblem(typedReturnNumber);
      if (problem) {
        toast({ title: "Return No.", description: problem, variant: "destructive" });
        return;
      }
    }


    setSaving(true);

    try {
      if (originalSaleNumber.trim() && currentOrganization?.id) {
        const { data: linkedSale } = await supabase
          .from("sales")
          .select("id, sale_number, is_cancelled, payment_status")
          .eq("organization_id", currentOrganization.id)
          .eq("sale_number", originalSaleNumber.trim())
          .is("deleted_at", null)
          .maybeSingle();
        if (linkedSale && isSaleInvoiceCancelled(linkedSale)) {
          toast({
            title: "Invoice Cancelled",
            description: `Invoice ${linkedSale.sale_number} is cancelled. Sale return is not allowed.`,
            variant: "destructive",
          });
          return;
        }
      }

      const editLinesUnchanged =
        isEditMode && saleReturnLinesUnchanged(originalLines, returnItems);

      const customerChanged =
        isEditMode && (originalCredit?.customer_id || "") !== (selectedCustomer || "");
      if (customerChanged && originalCredit && !canChangeSaleReturnCustomer(originalCredit)) {
        toast({
          title: "Customer cannot be changed",
          description:
            "This return's credit is already adjusted on a bill or refunded. Changing the customer now would show the same credit again in the new customer's balance.",
          variant: "destructive",
        });
        return;
      }

      // Stock ceiling validation — ensure stock won't exceed total purchased.
      // In edit mode the saved return is already in stock, so only the extra qty
      // over the saved lines is checked (none when lines are unchanged).
      const { validateBatchStockCeiling } = await import("@/utils/stockCeilingValidation");
      const labelByVariant = new Map(
        returnItems.map(item => [item.variantId, `${item.productName} (${item.size})`] as const),
      );
      const ceilingItems = isEditMode
        ? Array.from(saleReturnStockIncreaseByVariant(originalLines, returnItems)).map(
            ([variantId, qtyToAdd]) => ({
              variantId,
              qtyToAdd,
              label: labelByVariant.get(variantId) || variantId,
            }),
          )
        : returnItems
            .filter(item => item.variantId)
            .map(item => ({
              variantId: item.variantId,
              qtyToAdd: item.quantity,
              label: `${item.productName} (${item.size})`,
            }));

      if (ceilingItems.length > 0) {
        const ceilingFailures = await validateBatchStockCeiling(supabase, ceilingItems, "Sale Return");
        if (ceilingFailures.length > 0) {
          const msg = ceilingFailures.map(f => f.label).join(", ");
          toast({
            title: "Stock Ceiling Exceeded",
            description: `Cannot process return — stock would exceed total purchased for: ${msg}`,
            variant: "destructive",
          });
          setSaving(false);
          return;
        }
      }

      const customer = customers.find((c) => c.id === selectedCustomer);
      const totals = calculateTotals();

      if (isEditMode && editId) {
        const returnHeader: Record<string, unknown> = {
          customer_id: selectedCustomer || null,
          customer_name: customer?.customer_name || "Walk-in Customer",
          original_sale_number: originalSaleNumber || null,
          return_date: returnDate,
          gross_amount: totals.grossAmount,
          gst_amount: totals.gstAmount,
          net_amount: totals.netAmount,
          notes,
        };
        if (sendManualLines) returnHeader.manual_lines = manualLinesPayload;
        // Header-only edit (customer, date, notes, bill no.): keep the saved lines
        // as they are, so stock is not reversed and re-added.
        if (!editLinesUnchanged) {
          // Lines and header together, all or nothing (save_document_with_lines 'sale_return').
          // The old lines are hard-deleted there too, so the stock trigger reverses them as
          // before. Separate requests could delete the lines and then fail to add the new
          // ones: a return with no items that still gave the customer its full credit.
          const itemsToInsert = returnItems.map((item) => ({
            return_id: editId,
            product_id: item.productId,
            variant_id: item.variantId,
            product_name: item.productName,
            size: item.size,
            barcode: item.barcode,
            color: item.color || null,
            quantity: item.quantity,
            unit_price: item.unitPrice,
            gst_percent: item.gstPercent,
            line_total: item.lineTotal,
            hsn_code: item.hsnCode || null,
            ...saleReturnLineExtras(item),
          }));

          const saveEdit = (rows: typeof itemsToInsert) =>
            saveSaleEditWithLines({
              kind: "sale_return",
              organizationId: currentOrganization!.id,
              documentId: editId,
              header: returnHeader,
              rows,
            });
          try {
            await saveEdit(itemsToInsert);
          } catch (err) {
            // SQL 170 not run yet (old step-by-step save): the lines were put back; save without MRP / Disc %.
            if (!isMissingSaleReturnExtraColumn(err)) throw err;
            await saveEdit(withoutSaleReturnExtraColumns(itemsToInsert));
          }
        } else {
          const { error: updateError } = await supabase
            .from("sale_returns")
            .update(returnHeader)
            .eq("id", editId);

          if (updateError) throw updateError;
        }

        // Keep an unused credit note on the same customer as the return.
        if (customerChanged && originalCredit?.credit_note_id) {
          const { error: cnUpdateError } = await supabase
            .from("credit_notes")
            .update({
              customer_id: selectedCustomer || null,
              customer_name: customer?.customer_name || "Walk-in Customer",
            })
            .eq("id", originalCredit.credit_note_id)
            .eq("organization_id", currentOrganization!.id);
          if (cnUpdateError) throw cnUpdateError;
        }

        const { data: srRefundMeta } = await supabase
          .from("sale_returns")
          .select("refund_type, payment_method")
          .eq("id", editId)
          .maybeSingle();
        const acctEditSr = await getAccountingEngineSettingsRow(currentOrganization!.id, supabase);
        if (isAccountingEngineEnabled(acctEditSr as { accounting_engine_enabled?: boolean } | null)) {
          try {
            await deleteJournalEntryByReference(currentOrganization!.id, "SaleReturn", editId, supabase);
            await bestEffortWrite(
              "sale-return-edit:journal-pending",
              () => supabase.from("sale_returns").update({ journal_status: "pending", journal_error: null }).eq("id", editId),
              { organizationId: currentOrganization!.id, recordId: editId },
            );
            await recordSaleReturnJournalEntry(
              editId,
              currentOrganization!.id,
              totals.netAmount,
              srRefundMeta?.refund_type || "credit_note",
              returnDate,
              `Sale return ${nextReturnNumber}`,
              supabase,
              srRefundMeta?.payment_method ?? null
            );
            await bestEffortWrite(
              "sale-return-edit:journal-posted",
              () => supabase.from("sale_returns").update({ journal_status: "posted", journal_error: null }).eq("id", editId),
              { organizationId: currentOrganization!.id, recordId: editId },
            );
          } catch (glErr) {
            const errMsg = glErr instanceof Error ? glErr.message : String(glErr);
            await bestEffortWrite(
              "sale-return-edit:journal-failed",
              () =>
                supabase
                  .from("sale_returns")
                  .update({ journal_status: "failed", journal_error: errMsg.slice(0, 2000) })
                  .eq("id", editId),
              { organizationId: currentOrganization!.id, recordId: editId },
            );
            console.error("Sale return edit journal:", glErr);
            toast({
              title: "Ledger warning",
              description: "Return was saved but the day book could not be updated.",
              variant: "destructive",
            });
          }
        }

        // Goods of a bill came back: the points that bill earned follow (billPointsAfterReturn.ts).
        if (currentOrganization?.id && originalSaleNumber.trim()) {
          void syncBillPointsAfterReturn(supabase as never, {
            organizationId: currentOrganization.id,
            saleNumber: originalSaleNumber,
            reason: `goods of bill ${originalSaleNumber.trim()} returned`,
          }).catch((e) => console.error("Points after sale return failed (non-blocking):", e));
        }
        toast({ title: "Success", description: `Sale return ${nextReturnNumber} updated successfully` });
        // Never throws: a problem only leaves the goods in Main, and the user is told so.
        await returnGodown.syncAfterSave(editId, true);

      } else {
        let createdReturnId: string | null = null;
        try {
          const returnHeader: Record<string, unknown> = {
            organization_id: currentOrganization?.id,
            customer_id: selectedCustomer || null,
            customer_name: customer?.customer_name || "Walk-in Customer",
            original_sale_number: originalSaleNumber || null,
            return_date: returnDate,
            gross_amount: totals.grossAmount,
            gst_amount: totals.gstAmount,
            net_amount: totals.netAmount,
            notes,
            refund_type: "credit_note",
            payment_method: null,
          };
          if (manualLinesPayload) returnHeader.manual_lines = manualLinesPayload;
          const buildReturnItems = (returnId: string) => returnItems.map((item) => ({
            return_id: returnId,
            product_id: item.productId,
            variant_id: item.variantId,
            product_name: item.productName,
            size: item.size,
            barcode: item.barcode,
            color: item.color || null,
            quantity: item.quantity,
            unit_price: item.unitPrice,
            gst_percent: item.gstPercent,
            line_total: item.lineTotal,
            hsn_code: item.hsnCode || null,
            ...saleReturnLineExtras(item),
          }));

          // Plan Phase 2 (returns): number, header and lines in one database transaction.
          // Falls back to the old steps while the SQL is missing or "One-step bill save" is off.
          if (typedReturnNumber && (await isReturnNumberInUse(supabase, "sale_returns", currentOrganization!.id, typedReturnNumber))) {
            toast({ title: "Return No.", description: returnNumberInUseMessage(typedReturnNumber), variant: "destructive" });
            return;
          }
          let savedReturn: (Record<string, unknown> & { id: string; return_number?: string }) | null = null;
          // The one-transaction save needs at least one stock line; a return of manual lines
          // only goes through the steps below.
          if (
            returnItems.length > 0 &&
            isAtomicBillSaveEnabled((settingsData as { sale_settings?: Record<string, unknown> } | null)?.sale_settings)
          ) {
            const atomic = await saveReturnWithItemsAtomic(
              supabase,
              "sale_return",
              currentOrganization!.id,
              returnHeader,
              buildReturnItems(ATOMIC_RETURN_ID_PLACEHOLDER),
              { manualReturnNumber: typedReturnNumber },
            );
            if (atomic) {
              let savedNumber = atomic.returnNumber;
              if (typedReturnNumber && savedNumber !== typedReturnNumber) {
                // Database without the typed-number update: it took the next series number.
                const kept = await keepTypedReturnNumber(supabase, "sale_returns", atomic.row.id, typedReturnNumber, savedNumber);
                savedNumber = kept.number;
                if (!kept.kept) {
                  toast({
                    title: "Return No.",
                    description: `Saved as ${savedNumber}: the number you typed could not be kept.`,
                    variant: "destructive",
                  });
                }
              }
              savedReturn = { ...atomic.row, return_number: savedNumber };
              createdReturnId = atomic.row.id;
            }
          }
          if (!savedReturn) {
            let returnNumber: string | null = typedReturnNumber;
            if (!returnNumber) {
              const { data: seriesNumber, error: returnNumberError } = await supabase
                .rpc('generate_sale_return_number', { p_organization_id: currentOrganization?.id });
              if (returnNumberError) throw returnNumberError;
              returnNumber = seriesNumber;
            }

            const { data: insertedReturn, error: returnError } = await supabase
              .from("sale_returns")
              .insert({ ...returnHeader, return_number: returnNumber } as never)
              .select()
              .single();

            if (returnError) throw returnError;
            createdReturnId = insertedReturn.id;

            if (returnItems.length > 0) {
              let { error: itemsError } = await supabase
                .from("sale_return_items")
                .insert(buildReturnItems(insertedReturn.id));
              // SQL 170 not run yet: save the lines without MRP / Disc %.
              if (itemsError && isMissingSaleReturnExtraColumn(itemsError)) {
                ({ error: itemsError } = await supabase
                  .from("sale_return_items")
                  .insert(withoutSaleReturnExtraColumns(buildReturnItems(insertedReturn.id))));
              }

              if (itemsError) throw itemsError;
            }
            savedReturn = insertedReturn as Record<string, unknown> & { id: string; return_number?: string };
          }
          const returnData = savedReturn;

          const acctSrPage = await getAccountingEngineSettingsRow(currentOrganization!.id, supabase);
          if (isAccountingEngineEnabled(acctSrPage as { accounting_engine_enabled?: boolean } | null)) {
            try {
              await recordSaleReturnJournalEntry(
                returnData.id,
                currentOrganization!.id,
                totals.netAmount,
                "credit_note",
                returnDate,
                `Sale return ${returnData.return_number}`,
                supabase,
                null
              );
              await bestEffortWrite(
                "sale-return:journal-posted",
                () => supabase.from("sale_returns").update({ journal_status: "posted", journal_error: null }).eq("id", returnData.id),
                { organizationId: currentOrganization!.id, recordId: returnData.id },
              );
            } catch (glErr) {
              await bestEffortWrite(
                "sale-return:journal-failed",
                () =>
                  supabase
                    .from("sale_returns")
                    .update({
                      journal_status: "failed",
                      journal_error: glErr instanceof Error ? glErr.message.slice(0, 2000) : String(glErr).slice(0, 2000),
                    })
                    .eq("id", returnData.id),
                { organizationId: currentOrganization!.id, recordId: returnData.id },
              );
              // The outer catch removes the return (lines + soft delete) and rethrows.
              throw glErr;
            }
          }

          // Goods of a bill came back: the points that bill earned follow (billPointsAfterReturn.ts).
          if (currentOrganization?.id && originalSaleNumber.trim()) {
            void syncBillPointsAfterReturn(supabase as never, {
              organizationId: currentOrganization.id,
              saleNumber: originalSaleNumber,
              reason: `goods of bill ${originalSaleNumber.trim()} returned`,
            }).catch((e) => console.error("Points after sale return failed (non-blocking):", e));
          }
          toast({ title: "Success", description: `Sale return ${returnData.return_number} saved successfully` });
          // Never throws: a problem only leaves the goods in Main, and the user is told so.
          await returnGodown.syncAfterSave(String(returnData.id), false);

        } catch (innerError) {
          // Clean up orphan parent if items failed
          if (createdReturnId) {
            try {
              await deleteJournalEntryByReference(
                currentOrganization!.id,
                "SaleReturn",
                createdReturnId,
                supabase
              );
              const rollbackAt = new Date().toISOString();
              const ctx = { organizationId: currentOrganization!.id, recordId: createdReturnId };
              const returnId = createdReturnId;
              await rollbackStep(
                "sale-return:lines",
                () => supabase.from("sale_return_items").delete().eq("return_id", returnId),
                ctx,
              );
              await rollbackStep(
                "sale-return:header",
                () =>
                  supabase
                    .from("sale_returns")
                    .update({ deleted_at: rollbackAt, notes: "auto-rollback: items insert failed during save" })
                    .eq("id", returnId),
                ctx,
              );
            } catch (cleanupErr) {
              console.error("Cleanup failed:", cleanupErr);
            }
          }
          throw innerError;
        }
      }

      if (currentOrganization?.id) {
        invalidateStatusBarSummary(queryClient, currentOrganization.id);
      }
      if (!isEditMode) dropKeepCopy();
      orgNavigate("/sale-returns");
    } catch (error) {
      logError(
        {
          operation: 'sale_return_save',
          organizationId: currentOrganization?.id,
          additionalContext: {
            itemsCount: returnItems.length,
            saleId: selectedCustomer || null,
            isEditMode,
          },
        },
        error
      );
      console.error("Error saving sale return:", error);
      const errMsg = (error as any)?.details || (error as any)?.hint || (error as any)?.message || "Failed to save sale return";
      toast({ title: "Error", description: errMsg, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const totals = calculateTotals();
  const totalReturnQty = returnItems.reduce((sum, item) => sum + item.quantity, 0);
  const filledManualCount = manualLines.filter(isFilledManualLine).length;
  const hasAnyLine = returnItems.length > 0 || filledManualCount > 0;
  const lineCount = returnItems.length + filledManualCount;

  const addManualLine = () => {
    // GST % as on the product lines (most shops: one rate), else 5%.
    const gst = returnItems.length > 0 ? Number(returnItems[returnItems.length - 1].gstPercent) || 0 : 5;
    setManualLines((prev) => [...prev, emptyManualLine(gst)]);
  };
  const updateManualLine = (id: string, patch: Partial<SaleReturnManualLine>) => {
    setManualLines((prev) => prev.map((l) => (l.id === id ? withManualLineTotal({ ...l, ...patch }) : l)));
  };
  const removeManualLine = (id: string) => {
    setManualLines((prev) => prev.filter((l) => l.id !== id));
  };
  // MRP and Disc % columns: switches on this page (kept on this computer). MRP starts as the
  // Sale Bill's column, Disc % starts on. Disc % stays shown while any line has a discount.
  const [srColumns, setSrColumns] = useState<{ mrp?: boolean; disc?: boolean }>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(SALE_RETURN_COLUMNS_KEY) || "{}");
      return v && typeof v === "object" ? v : {};
    } catch {
      return {};
    }
  });
  const toggleSrColumn = (key: "mrp" | "disc", on: boolean) => {
    setSrColumns((prev) => {
      const next = { ...prev, [key]: on };
      try {
        localStorage.setItem(SALE_RETURN_COLUMNS_KEY, JSON.stringify(next));
      } catch {
        /* private mode: keep for this visit only */
      }
      return next;
    });
  };
  const mrpColumnOn = srColumns.mrp ?? showMrpCol;
  const discColumnOn = srColumns.disc ?? true;
  const showMrpColumn = mrpColumnOn;
  const showDiscColumn =
    discColumnOn ||
    returnItems.some((i) => (i.discountPercent || 0) > 0) ||
    manualLines.some((l) => (Number(l.disc_per) || 0) > 0);

  // MRP of lines that do not carry one (older returns, products added before SQL 170): read from
  // the barcode, a few ids at a time.
  const mrpMissingIds = useMemo(
    () => [...new Set(returnItems.filter((i) => !(i.mrp && i.mrp > 0) && i.variantId).map((i) => i.variantId))].sort(),
    [returnItems],
  );
  const { data: mrpRows } = useQuery({
    queryKey: ["sale-return-line-mrp", currentOrganization?.id, mrpMissingIds],
    enabled: showMrpColumn && !!currentOrganization?.id && mrpMissingIds.length > 0,
    staleTime: 5 * 60_000,
    queryFn: () =>
      fetchInIdBatches<{ id: string; mrp: number | null }>(mrpMissingIds, (batch) =>
        supabase.from("product_variants").select("id, mrp").in("id", batch) as never,
      ),
  });
  const mrpByVariant = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of mrpRows ?? []) if (Number(r.mrp) > 0) m.set(r.id, Number(r.mrp));
    return m;
  }, [mrpRows]);
  const taxableAmount =
    taxType === "inclusive" ? totals.grossAmount - totals.gstAmount : totals.grossAmount;
  const displayNetAmount = totals.netAmount;
  // Rupees given as line Disc % (product and manual lines), shown in the footer.
  const lineDiscountAmount =
    returnItems.reduce((sum, i) => sum + Math.max(0, ((i.basePrice ?? i.unitPrice) - i.unitPrice) * i.quantity), 0) +
    manualLines
      .filter(isFilledManualLine)
      .reduce((sum, l) => sum + Math.max(0, (manualLineSaleRate(l) - l.rate) * (Number(l.qty) || 0)), 0);
  const returnDateAsDate = returnDate ? new Date(`${returnDate}T12:00:00`) : undefined;

  if (editLoading) {
    return (
      <div className={cn(entryPageShellClass, "bg-slate-50 sale-return-page bill-text-premium min-h-0 relative")} data-entry-form>
        <FormPageSkeleton groups={2} fieldsPerGroup={4} className="bg-white" />
      </div>
    );
  }

  return (
    <div className={cn(entryPageShellClass, "bg-slate-50 sale-return-page bill-text-premium min-h-0 relative")} data-entry-form>
      <BillQuickTabs />
      {/* Same dark header bar as Sale Bill / Purchase Bill (Tausif, 22 Dec 2026: switching tabs
          should not jump between a white page with the side menu and a full dark bill page). */}
      <header className="bg-gradient-to-r from-slate-900 to-slate-800 shrink-0 flex flex-col">
        <div className={cn("entry-page-header-row h-[52px] flex items-center gap-2", entryPageSectionX)}>
          <div className="entry-page-header-leading flex items-center gap-2 sm:gap-3 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => orgNavigate("/sale-returns")}
              className="h-8 shrink-0 text-white/70 hover:text-white hover:bg-white/10 border border-white/15 text-xs gap-1.5"
            >
              <ChevronLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Returns List</span>
            </Button>
            <div className="w-px h-6 bg-white/15 shrink-0" />
            <RotateCcw className="h-5 w-5 text-rose-300 shrink-0" />
            <span className="text-white font-bold text-[15px] whitespace-nowrap hidden md:inline">
              {isEditMode ? "Edit Sale Return" : "Sale Return Entry"}
            </span>
            <span className="bg-rose-600 text-white font-mono text-[11px] font-bold px-3 py-1 rounded-md shrink-0">
              {nextReturnNumber || "NEW"}
            </span>
          </div>
          <div className="entry-page-header-actions ml-auto flex items-center gap-0.5 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              data-testid="sale-return-close-window"
              onClick={() => closeReturnTabWindow(returnActiveWindow || "sale-return-entry", "sale-returns")}
              className="h-8 w-8 p-0 text-white hover:text-white hover:bg-red-500/80 border border-white/30"
              title="Close this Sale Return window (Ctrl+W)"
              aria-label="Close Sale Return window"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <main className={entryPageMainClass}>
        <section className={cn("sale-return-details-section bg-white border-b border-slate-100 py-2 shrink-0 shadow-sm", entryPageSectionX)}>
          <div className="entry-vasy-key-fields flex flex-wrap 2xl:flex-nowrap items-start gap-3">
            <div className="entry-key-field entry-key-field--doc-no space-y-1 flex-[0.8] min-w-[150px]">
              <Label htmlFor="return_number" className="entry-key-label text-[13px] font-semibold text-slate-500">Return No.</Label>
              <Input
                id="return_number"
                data-testid="sale-return-number"
                value={nextReturnNumber}
                readOnly={!canTypeReturnNumber}
                onChange={canTypeReturnNumber ? (e) => setNextReturnNumber(e.target.value) : undefined}
                maxLength={40}
                title={canTypeReturnNumber ? "Next number shown. Type your own number to use it instead." : undefined}
                className={cn(
                  "h-10 font-mono font-bold text-sm",
                  canTypeReturnNumber ? "bg-white" : "bg-slate-50",
                )}
              />
            </div>

            <div className="entry-key-field entry-key-field--party space-y-1 flex-[1.6] min-w-[190px]">
              <Label className="entry-key-label text-[13px] font-semibold text-slate-500">Customer (Optional)</Label>
              <Popover open={customerSearchOpen} onOpenChange={setCustomerSearchOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    role="combobox"
                    aria-expanded={customerSearchOpen}
                    className="w-full justify-between font-normal h-10 text-sm"
                  >
                    {selectedCustomer
                      ? customers.find((c) => c.id === selectedCustomer)?.customer_name || "Selected"
                      : "Select customer"}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[350px] p-0" align="start">
                  <Command shouldFilter={false}>
                    <CommandInput
                      placeholder="Search by name or phone..."
                      value={customerSearchTerm}
                      onValueChange={(val) => {
                        setCustomerSearchTerm(val);
                        if (!currentOrganization) return;
                        let query = supabase
                          .from("customers")
                          .select("id, customer_name, phone")
                          .eq("organization_id", currentOrganization.id)
                          .is("deleted_at", null)
                          .order("customer_name")
                          .limit(50);
                        if (val.trim()) {
                          const term = `%${val.trim()}%`;
                          query = query.or(`customer_name.ilike.${pgFilterValue(term)},phone.ilike.${pgFilterValue(term)}`);
                        }
                        query.then(({ data }) => setCustomers(data || []));
                      }}
                    />
                    <CommandList>
                      <CommandEmpty>No customer found.</CommandEmpty>
                      <CommandGroup>
                        {customers.map((customer) => (
                          <CommandItem
                            key={customer.id}
                            value={customer.customer_name + (customer.phone || "")}
                            onSelect={() => {
                              setSelectedCustomer(customer.id);
                              setCustomerSearchOpen(false);
                              setCustomerSearchTerm("");
                            }}
                          >
                            <div className="flex flex-col">
                              <span className="font-medium">{customer.customer_name}</span>
                              {customer.phone && (
                                <span className="text-xs text-muted-foreground">{customer.phone}</span>
                              )}
                            </div>
                            {selectedCustomer === customer.id && (
                              <Check className="ml-auto h-4 w-4 text-black" />
                            )}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>

            <div className="entry-key-field entry-key-field--date space-y-1 flex-1 min-w-[175px]">
              <Label className="entry-key-label text-[13px] font-semibold text-slate-500">Return Date</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      "w-full h-10 justify-start text-left font-normal",
                      !returnDate && "text-muted-foreground",
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {returnDateAsDate ? format(returnDateAsDate, "dd MMM yyyy") : <span>Pick a date</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={returnDateAsDate}
                    onSelect={(date) => date && setReturnDate(format(date, "yyyy-MM-dd"))}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>
            </div>

            <div className="space-y-1 flex-1 min-w-[170px]">
              <Label className="entry-key-label text-[13px] font-semibold text-slate-500">Tax Type</Label>
              <Select value={taxType} onValueChange={(value: "exclusive" | "inclusive") => setTaxType(value)}>
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="exclusive">Exclusive GST</SelectItem>
                  <SelectItem value="inclusive">Inclusive GST</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {returnGodown.visible && (
              <DocGodownField
                label="Return into"
                className="flex-1 min-w-[150px]"
                labelClassName="entry-key-label"
                choices={returnGodown.choices}
                value={returnGodown.value}
                mainId={returnGodown.mainId}
                onChange={returnGodown.setValue}
                loading={returnGodown.loading}
                disabled={saving}
                mainHint="Returned goods go back to the shop stock (Main), as before."
                godownHint={(name) => `When you save, the returned goods go into ${name}.`}
              />
            )}

            <div
              className="entry-key-field space-y-1 flex-[1.9] min-w-[260px]"
              title="Enter the sale number and click Load Items to pick the products being returned."
            >
              <Label className="entry-key-label text-[13px] font-semibold text-slate-500">Original Sale No. (Optional)</Label>
              <div className="flex gap-2">
                <Input
                  placeholder="INV/25-26/123 or POS/25-26/34"
                  value={originalSaleNumber}
                  className="no-uppercase h-10 min-w-0"
                  onChange={(e) => {
                    setOriginalSaleNumber(e.target.value);
                    setOriginalSaleId("");
                    setLinkedSaleFlatDiscount(0);
                    setLinkedSaleRoundOff(0);
                    setSaleLoaded(false);
                    setSaleItems([]);
                    setSelectedSaleItemIds(new Set());
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      loadSaleByNumber();
                    }
                  }}
                />
                <Button
                  type="button"
                  onClick={loadSaleByNumber}
                  disabled={saleLoading || !originalSaleNumber.trim()}
                  className="h-10 px-3 flex items-center gap-1.5 shrink-0 bg-blue-600 text-white hover:bg-blue-700 font-bold"
                >
                  {saleLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading...
                    </>
                  ) : (
                    <>
                      <Search className="h-4 w-4" />
                      Load
                    </>
                  )}
                </Button>
              </div>
              {saleLoaded && (
                <p className="text-[12px] text-emerald-700 font-semibold mt-1 whitespace-nowrap">
                  Items loaded: pick lines below.
                </p>
              )}
            </div>

            <div className="space-y-1 flex-1 min-w-[140px]">
              <Label className="entry-key-label text-[13px] font-semibold text-slate-500">Notes</Label>
              <Input
                placeholder="Reason for return, notes..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="no-uppercase h-10 text-sm"
                data-testid="sale-return-notes"
              />
            </div>
          </div>
        </section>

        {saleLoaded && saleItems.length > 0 && (
          <section className={cn("bg-neutral-50 border-b border-black/10 py-2 shrink-0", entryPageSectionX)}>
            <div className="rounded-lg border border-black/15 bg-white overflow-hidden shadow-sm">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-black/10 bg-neutral-50">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-bold text-[14px] text-black truncate">
                    Sale Items — {originalSaleNumber}
                  </span>
                  <span className="text-[11px] text-black/70 bg-black/5 border border-black/10 px-2 py-0.5 rounded-full font-bold shrink-0">
                    {saleItems.length} items
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    className="text-[12px] text-black font-bold hover:underline"
                    onClick={() => setSelectedSaleItemIds(new Set(saleItems.map((i) => i.variantId)))}
                  >
                    Select All
                  </button>
                  <span className="text-black/25">|</span>
                  <button
                    type="button"
                    className="text-[12px] text-black font-bold hover:underline"
                    onClick={() => setSelectedSaleItemIds(new Set())}
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="divide-y divide-black/5 max-h-[220px] overflow-y-auto">
                {saleItems.map((item, i) => {
                  const isSelected = selectedSaleItemIds.has(item.variantId);
                  return (
                    <div
                      key={item.variantId + i}
                      onClick={() => toggleSaleItemSelection(item.variantId)}
                      className={cn(
                        "flex items-center gap-4 px-4 py-3 cursor-pointer transition-colors",
                        isSelected ? "bg-neutral-100" : "hover:bg-neutral-50",
                      )}
                    >
                      <div
                        className={cn(
                          "w-5 h-5 rounded-md border-2 flex items-center justify-center flex-shrink-0 transition-colors",
                          isSelected ? "bg-black border-black" : "border-black/30 bg-white",
                        )}
                      >
                        {isSelected && (
                          <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                            <path
                              d="M2 6l3 3 5-5"
                              stroke="#fff"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-[15px] text-black truncate">{item.productName}</p>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap text-[13px] text-black/65">
                          <span>
                            Size: <span className="font-semibold text-black">{item.size}</span>
                          </span>
                          {item.color && (
                            <span>
                              Color: <span className="font-semibold text-black">{item.color}</span>
                            </span>
                          )}
                          {item.barcode && (
                            <span className="font-mono">
                              Barcode: <span className="text-black">{item.barcode}</span>
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-[15px] font-extrabold text-black">₹{item.unitPrice.toFixed(2)}</p>
                        {item.originalUnitPrice != null &&
                          Math.abs(item.originalUnitPrice - item.unitPrice) > 0.01 && (
                            <p className="text-[12px] text-black/50 line-through">
                              ₹{item.originalUnitPrice.toFixed(2)}
                            </p>
                          )}
                        <p className="text-[12px] text-black/60">
                          Qty: {item.quantity} | Line: ₹{item.paidLineTotal.toFixed(2)} | GST: {item.gstPercent}%
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="px-4 py-2.5 border-t border-black/10 bg-neutral-50 flex items-center justify-between gap-3 flex-wrap">
                <span className="text-[13px] text-black font-bold">
                  {selectedSaleItemIds.size} of {saleItems.length} selected
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSaleLoaded(false);
                      setSaleItems([]);
                      setSelectedSaleItemIds(new Set());
                    }}
                    className="h-8 text-xs border-black/20 font-bold"
                  >
                    Dismiss
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={selectedSaleItemIds.size === 0}
                    onClick={addSelectedSaleItems}
                    className="h-8 text-xs px-4 bg-black text-white hover:bg-black/90 font-bold"
                  >
                    Add {selectedSaleItemIds.size > 0 ? `${selectedSaleItemIds.size} ` : ""}Selected to Return
                  </Button>
                </div>
              </div>
            </div>
          </section>
        )}

        <section className={cn("sale-bill-toolbar bg-slate-50 border-b border-slate-200 py-2 shrink-0", entryPageSectionX)}>
          <form onSubmit={handleBarcodeSubmit} className="flex items-center gap-3 flex-wrap">
            <div className="relative flex-1 min-w-[280px]">
              <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
              <Input
                ref={barcodeInputRef}
                type="text"
                placeholder="SCAN BARCODE OR SEARCH BY NAME, BRAND, CATEGORY..."
                value={barcodeInput}
                onChange={(e) => {
                  const newValue = e.target.value;
                  const now = Date.now();
                  const delta = now - lastInputTimeRef.current;
                  lastInputTimeRef.current = now;
                  barcodeScanner.recordKeystroke();
                  setBarcodeInput(newValue);

                  const isScannerLike =
                    barcodeScanner.detectScannerInput(newValue, delta) ||
                    (newValue.length >= 4 && delta < 50);

                  if (isScannerLike) {
                    barcodeScanner.scheduleAutoSubmit(newValue, (val) => {
                      void searchAndAddProduct(val);
                    });
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    barcodeScanner.cancelAutoSubmit();
                    const value = (e.currentTarget.value || barcodeInput).trim();
                    if (!value) return;
                    void searchAndAddProduct(value);
                  }
                  if (e.key === "Escape") {
                    barcodeScanner.cancelAutoSubmit();
                    setBarcodeInput("");
                    barcodeScanner.reset();
                  }
                }}
                className="pl-10 h-10 text-sm bg-white uppercase font-semibold"
                autoFocus
                autoComplete="off"
              />
            </div>
            <CameraScanButton
              onBarcodeScanned={(barcode) => {
                void searchAndAddProduct(barcode);
              }}
              className="h-10"
            />
            <Button
              type="submit"
              className="h-10 px-5 bg-slate-900 text-white hover:bg-slate-800 font-bold shrink-0"
            >
              Add
            </Button>
            {/* Pick a product by name (was a button under the lines; moved up to give the lines more room). */}
            {returnItems.length > 0 && (
              <Popover open={searchOpen} onOpenChange={setSearchOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 px-4 font-bold gap-1.5 shrink-0"
                  >
                    <Plus className="h-4 w-4" />
                    Add Product
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[400px] p-0" align="end">
                  <Command>
                    <CommandInput placeholder="Search products..." value={searchTerm} onValueChange={setSearchTerm} />
                    <CommandList>
                      <CommandEmpty>No products found</CommandEmpty>
                      <CommandGroup>
                        {filteredProducts.map((product) => {
                          const productVariants = variants.filter((v) => v.product_id === product.id);
                          return productVariants.map((variant) => (
                            <CommandItem key={variant.id} onSelect={() => addProduct(product.id, variant.id)}>
                              <div className="flex-1">
                                <div className="font-medium">{product.product_name}</div>
                                <div className="text-sm text-muted-foreground">
                                  Size: {variant.size} | Price: ₹{variant.sale_price}
                                  {variant.barcode && ` | ${variant.barcode}`}
                                </div>
                              </div>
                            </CommandItem>
                          ));
                        })}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={addManualLine}
              title="Add a line by hand for a credit note without stock: scheme, payment discount, or an old product not on a bill"
              data-testid="sale-return-add-manual-line"
              className="h-10 px-4 font-bold gap-1.5 shrink-0 border-amber-400 text-amber-900 hover:bg-amber-50"
            >
              <Plus className="h-4 w-4" />
              Manual line
            </Button>
            <div className="flex items-center gap-1 shrink-0" role="group" aria-label="Columns">
              {([
                ["mrp", "MRP", showMrpColumn],
                ["disc", "Disc %", discColumnOn],
              ] as const).map(([key, label, on]) => (
                <Button
                  key={key}
                  type="button"
                  variant="outline"
                  aria-pressed={on}
                  onClick={() => toggleSrColumn(key, !on)}
                  title={on ? `Hide the ${label} column` : `Show the ${label} column`}
                  data-testid={`sale-return-toggle-${key}`}
                  className={cn(
                    "h-10 px-3 font-bold text-[13px] gap-1.5",
                    on ? "bg-slate-900 text-white border-slate-900 hover:bg-slate-800 hover:text-white" : "text-black border-black/30",
                  )}
                >
                  <span
                    className={cn(
                      "inline-block h-3 w-3 rounded-sm border",
                      on ? "bg-emerald-400 border-emerald-300" : "bg-white border-black/40",
                    )}
                  />
                  {label}
                </Button>
              ))}
            </div>
            <div className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg ml-auto shrink-0">
              <span className="text-[12px] font-semibold text-white/80">Total Qty</span>
              <span className="font-black tabular-nums text-[16px]">{totalReturnQty}</span>
            </div>
          </form>
        </section>

        <section className={cn("sale-return-lines-panel flex-1 min-h-0 py-2 overflow-hidden bg-slate-100 relative w-full min-w-0 flex flex-col", entryPageSectionX)}>
          <div className="flex-1 min-h-0 w-full min-w-0 overflow-x-auto overflow-y-auto isolate rounded-lg border border-slate-200 shadow-sm bg-white">
            {returnItems.length > 0 ? (
              <Table className="table-fixed w-full min-w-[1000px] border-separate border-spacing-0 erp-desktop-table erp-entry-lines-table">
                <TableHeader className="sticky top-0 z-10">
                  <TableRow className="sale-return-head-row bg-slate-900 hover:bg-slate-900">
                    <TableHead className="w-[40px] text-center !text-[15px] uppercase font-bold text-white h-11">#</TableHead>
                    <TableHead className="min-w-[160px] text-left !text-[15px] uppercase font-bold text-white h-11">Product</TableHead>
                    <TableHead className="w-[70px] text-center !text-[15px] uppercase font-bold text-white h-11">Size</TableHead>
                    <TableHead className="w-[80px] text-center !text-[15px] uppercase font-bold text-white h-11">Color</TableHead>
                    <TableHead className="w-[110px] text-center !text-[15px] uppercase font-bold text-white h-11">Barcode</TableHead>
                    <TableHead className="w-[80px] text-center text-[13px] uppercase font-bold text-white h-11">Qty</TableHead>
                    {showMrpColumn && (
                      <TableHead className="w-[90px] text-right text-[13px] uppercase font-bold text-white h-11" data-testid="sale-return-col-mrp">MRP</TableHead>
                    )}
                    <TableHead className="w-[104px] text-right text-[13px] uppercase font-bold text-white h-11">Sale Rate</TableHead>
                    {showDiscColumn && (
                      <TableHead className="w-[80px] text-center text-[13px] uppercase font-bold text-white h-11" data-testid="sale-return-col-disc">Disc %</TableHead>
                    )}
                    <TableHead className="w-[64px] text-center text-[13px] uppercase font-bold text-white h-11">GST%</TableHead>
                    <TableHead className="w-[96px] text-right text-[13px] uppercase font-bold text-white h-11 bg-blue-700">Total</TableHead>
                    <TableHead className="w-[40px] h-11 bg-slate-900" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {returnItems.map((item, index) => (
                    <TableRow key={index} className="border-b border-slate-100">
                      <TableCell className="text-center text-black/60 font-mono !text-[15px] py-1.5">{index + 1}</TableCell>
                      <TableCell className="font-bold !text-[17px] text-black py-1.5 leading-snug">{item.productName}</TableCell>
                      <TableCell className="text-center !text-[16px] font-mono font-semibold text-black py-1.5">{item.size}</TableCell>
                      <TableCell className="text-center !text-[16px] font-medium text-black py-1.5">{item.color || "-"}</TableCell>
                      <TableCell className="text-center !text-[15px] font-mono font-semibold text-black py-1.5">{item.barcode || "-"}</TableCell>
                      <TableCell className="py-1">
                        <div className="flex flex-col items-center gap-0.5">
                          <Input
                            type="number"
                            min="1"
                            max={item.maxReturnable || undefined}
                            value={item.quantity}
                            onChange={(e) => updateQuantity(index, parseInt(e.target.value) || 1)}
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            className="w-[56px] h-8 text-center !text-[15px] font-bold text-black border-black/30 font-mono"
                          />
                          {item.maxReturnable && (
                            <span className="text-[11px] font-semibold text-black/70">Max: {item.maxReturnable}</span>
                          )}
                        </div>
                      </TableCell>
                      {showMrpColumn && (
                        <TableCell className="text-right !text-[15px] font-mono font-semibold text-black py-1.5" data-testid="sale-return-line-mrp">
                          {(() => {
                            const mrp = item.mrp ?? mrpByVariant.get(item.variantId);
                            return mrp ? `₹${mrp.toFixed(2)}` : "-";
                          })()}
                        </TableCell>
                      )}
                      <TableCell className="text-right !text-[15px] font-mono font-semibold text-black py-1.5" data-testid="sale-return-line-price">
                        {(() => {
                          const base = item.basePrice ?? item.unitPrice;
                          const afterDisc = saleReturnPriceAfterDiscount(base, item.discountPercent || 0);
                          return (
                            <>
                              ₹{base.toFixed(2)}
                              {Math.abs(afterDisc - item.unitPrice) > 0.01 || (!showDiscColumn && Math.abs(base - item.unitPrice) > 0.01) ? (
                                <span className="block text-[12px] text-black/75 font-semibold">Net ₹{item.unitPrice.toFixed(2)}</span>
                              ) : null}
                            </>
                          );
                        })()}
                      </TableCell>
                      {showDiscColumn && (
                        <TableCell className="py-1 text-center">
                          <Input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            value={item.discountPercent ? String(item.discountPercent) : ""}
                            placeholder="0"
                            onChange={(e) => updateDiscount(index, e.target.value)}
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            aria-label={`Disc % ${item.productName} ${item.size}`}
                            data-testid="sale-return-line-disc"
                            className="w-[64px] h-8 mx-auto text-center !text-[15px] font-bold text-black border-black/30 font-mono"
                          />
                        </TableCell>
                      )}
                      <TableCell className="text-center !text-[15px] font-mono text-black py-1.5">{item.gstPercent}%</TableCell>
                      <TableCell className="text-right font-bold text-[15px] font-mono tabular-nums text-black py-1.5 border-l-2 border-black/10">
                        ₹{item.lineTotal.toFixed(2)}
                      </TableCell>
                      <TableCell className="py-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 hover:bg-red-50"
                          onClick={() => removeItem(index)}
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : manualLines.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-slate-400">
                <Search className="h-10 w-10 mb-3 opacity-40" />
                <p className="text-sm font-semibold">Scan barcode or search products to add return lines</p>
                <p className="text-xs mt-1">Or load items from an original sale invoice above</p>
                <p className="text-xs mt-1">For a scheme, payment discount or an old product, press "Manual line" (no stock change)</p>
                <Popover open={searchOpen} onOpenChange={setSearchOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      size="sm"
                      className="mt-4 h-9 px-4 bg-slate-900 text-white hover:bg-slate-800 font-bold gap-1.5"
                    >
                      <Plus className="h-4 w-4" />
                      Add Product
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[400px] p-0" align="center">
                    <Command>
                      <CommandInput placeholder="Search products..." value={searchTerm} onValueChange={setSearchTerm} />
                      <CommandList>
                        <CommandEmpty>No products found</CommandEmpty>
                        <CommandGroup>
                          {filteredProducts.map((product) => {
                            const productVariants = variants.filter((v) => v.product_id === product.id);
                            return productVariants.map((variant) => (
                              <CommandItem key={variant.id} onSelect={() => addProduct(product.id, variant.id)}>
                                <div className="flex-1">
                                  <div className="font-medium">{product.product_name}</div>
                                  <div className="text-sm text-muted-foreground">
                                    Size: {variant.size} | Price: ₹{variant.sale_price}
                                    {variant.barcode && ` | ${variant.barcode}`}
                                  </div>
                                </div>
                              </CommandItem>
                            ));
                          })}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>
            ) : null}
            {manualLines.length > 0 && (
              <div className="border-t-2 border-slate-300" data-testid="sale-return-manual-lines">
                <div className="flex items-center justify-between px-3 py-2 bg-amber-50 border-b border-amber-200">
                  <span className="text-[13px] font-extrabold uppercase tracking-wide text-amber-900">
                    Manual lines (no stock): scheme, payment discount, old product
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
                <Table className="table-fixed w-full min-w-[900px] border-separate border-spacing-0 erp-desktop-table sale-return-manual-table">
                  <TableHeader>
                    <TableRow className="bg-slate-800 hover:bg-slate-800">
                      <TableHead className="w-[40px] text-center !text-[13px] uppercase font-bold !text-white h-10">#</TableHead>
                      <TableHead className="text-left !text-[13px] uppercase font-bold !text-white h-10">Product / description</TableHead>
                      <TableHead className="w-[120px] text-center !text-[13px] uppercase font-bold !text-white h-10">HSN</TableHead>
                      <TableHead className="w-[76px] text-center !text-[13px] uppercase font-bold !text-white h-10">Qty</TableHead>
                      {showMrpColumn && (
                        <TableHead className="w-[104px] text-right !text-[13px] uppercase font-bold !text-white h-10" data-testid="sale-return-manual-col-mrp">MRP</TableHead>
                      )}
                      <TableHead className="w-[130px] text-right !text-[13px] uppercase font-bold !text-white h-10">
                        {taxType === "inclusive" ? "Sale Rate (incl. GST)" : "Sale Rate"}
                      </TableHead>
                      {showDiscColumn && (
                        <TableHead className="w-[84px] text-center !text-[13px] uppercase font-bold !text-white h-10" data-testid="sale-return-manual-col-disc">Disc %</TableHead>
                      )}
                      <TableHead className="w-[76px] text-center !text-[13px] uppercase font-bold !text-white h-10">GST%</TableHead>
                      <TableHead className="w-[116px] text-right !text-[13px] uppercase font-bold !text-white h-10 !bg-blue-700">Total</TableHead>
                      <TableHead className="w-[44px] h-10" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {manualLines.map((ml, idx) => {
                      const saleRate = manualLineSaleRate(ml);
                      const disc = Number(ml.disc_per) || 0;
                      return (
                      <TableRow key={ml.id} className="hover:bg-amber-50/40">
                        <TableCell className="text-center text-black font-mono font-semibold !text-[14px] py-1">{idx + 1}</TableCell>
                        <TableCell className="py-1">
                          <Input
                            value={ml.description}
                            autoFocus={idx === manualLines.length - 1 && !ml.description}
                            onChange={(e) => updateManualLine(ml.id, { description: e.target.value })}
                            placeholder="e.g. SCHEME DISCOUNT, PAYMENT DISCOUNT, OLD ARTICLE 1234"
                            aria-label={`Manual line ${idx + 1} name`}
                            className={cn("h-9 uppercase", MANUAL_INPUT_CLASS)}
                          />
                        </TableCell>
                        <TableCell className="py-1">
                          <Input
                            value={ml.hsn_code}
                            onChange={(e) => updateManualLine(ml.id, { hsn_code: e.target.value })}
                            placeholder="HSN/SAC"
                            aria-label={`Manual line ${idx + 1} HSN`}
                            className={cn("h-9 text-center font-mono px-1", MANUAL_INPUT_CLASS)}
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
                            aria-label={`Manual line ${idx + 1} qty`}
                            className={cn("h-9 text-center font-mono", MANUAL_INPUT_CLASS)}
                          />
                        </TableCell>
                        {showMrpColumn && (
                          <TableCell className="py-1">
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={ml.mrp || ""}
                              onChange={(e) => updateManualLine(ml.id, { mrp: parseFloat(e.target.value) || undefined })}
                              onWheel={(e) => (e.target as HTMLInputElement).blur()}
                              placeholder="0"
                              aria-label={`Manual line ${idx + 1} MRP`}
                              data-testid="sale-return-manual-mrp"
                              className={cn("h-9 text-right font-mono", MANUAL_INPUT_CLASS)}
                            />
                          </TableCell>
                        )}
                        <TableCell className="py-1">
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={saleRate || ""}
                            onChange={(e) => updateManualLine(ml.id, { sale_rate: parseFloat(e.target.value) || 0 })}
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            placeholder="0"
                            aria-label={`Manual line ${idx + 1} sale rate`}
                            className={cn("h-9 text-right font-mono", MANUAL_INPUT_CLASS)}
                          />
                          {disc > 0 && (
                            <span className="block text-right text-[12px] font-semibold text-black/75 pr-1">Net ₹{ml.rate.toFixed(2)}</span>
                          )}
                        </TableCell>
                        {showDiscColumn && (
                          <TableCell className="py-1">
                            <Input
                              type="number"
                              min="0"
                              max="100"
                              step="0.01"
                              value={disc || ""}
                              onChange={(e) => updateManualLine(ml.id, { disc_per: parseFloat(e.target.value) || 0 })}
                              onWheel={(e) => (e.target as HTMLInputElement).blur()}
                              placeholder="0"
                              aria-label={`Manual line ${idx + 1} Disc %`}
                              data-testid="sale-return-manual-disc"
                              className={cn("h-9 text-center font-mono", MANUAL_INPUT_CLASS)}
                            />
                          </TableCell>
                        )}
                        <TableCell className="py-1">
                          <Input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            value={ml.gst_per}
                            onChange={(e) => updateManualLine(ml.id, { gst_per: parseFloat(e.target.value) || 0 })}
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            aria-label={`Manual line ${idx + 1} GST %`}
                            className={cn("h-9 text-center font-mono", MANUAL_INPUT_CLASS)}
                          />
                        </TableCell>
                        <TableCell className="text-right font-bold font-mono tabular-nums !text-[15px] text-black py-1">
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
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="entry-page-footer shrink-0 relative z-40 shadow-[0_-10px_30px_rgba(0,0,0,0.4)]">
        <div className="bg-gradient-to-r from-slate-800 to-slate-900 text-white border-t-2 border-rose-500 w-full">
          <div className="flex items-center justify-between px-4 py-3 gap-4 w-full min-w-0 flex-wrap">
            <div className="flex items-center gap-3 shrink-0 text-[14px] font-bold text-slate-100">
              {!hasAnyLine ? (
                <span>No items added yet</span>
              ) : (
                <span>
                  {lineCount} item{lineCount !== 1 ? "s" : ""} in return
                  {filledManualCount > 0 ? ` (${filledManualCount} manual, no stock)` : ""}
                </span>
              )}
            </div>
            <div className="flex items-center gap-4 shrink-0 ml-auto">
              <div className="hidden md:flex flex-col gap-0.5 pl-4 border-l border-slate-600">
                <div className="flex items-center justify-between gap-3 min-w-[120px]">
                  <span className="text-[12px] uppercase tracking-wide font-extrabold text-slate-100">Items</span>
                  <span className="text-[16px] font-extrabold tabular-nums">{lineCount}</span>
                </div>
                <div className="flex items-center justify-between gap-3 min-w-[120px]">
                  <span className="text-[12px] uppercase tracking-wide font-extrabold text-slate-100">Total Qty</span>
                  <span className="text-[16px] font-extrabold tabular-nums">{totalReturnQty}</span>
                </div>
              </div>
              <div className="hidden lg:flex flex-col gap-0.5 pl-4 border-l border-slate-600">
                <div className="flex items-center justify-between gap-3 min-w-[140px]">
                  <span className="text-[13px] uppercase tracking-wide font-extrabold text-slate-100">Gross</span>
                  <span className="text-[18px] font-extrabold tabular-nums">₹{totals.grossAmount.toFixed(0)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 min-w-[140px]">
                  <span className="text-[13px] uppercase tracking-wide font-extrabold text-slate-100">GST</span>
                  <span className="text-[18px] font-extrabold tabular-nums">₹{totals.gstAmount.toFixed(0)}</span>
                </div>
              </div>
              <div className="pl-4 border-l-2 border-rose-500/60 flex flex-col items-end shrink-0">
                <span className="text-[13px] font-extrabold uppercase tracking-wide text-yellow-400 underline decoration-yellow-400/40 underline-offset-2">
                  Net Return
                </span>
                <span className="text-[36px] font-black font-mono tabular-nums leading-none text-rose-300 tracking-tighter">
                  ₹{displayNetAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          </div>
        </div>
        <div className="bg-slate-950 flex flex-wrap items-center px-4 py-2 gap-x-3 gap-y-1.5">
          <div className="flex items-center gap-2.5 text-[15px] text-slate-100 font-mono flex-1 min-w-0 overflow-x-auto whitespace-nowrap">
            {lineDiscountAmount > 0.004 && (
              <>
                <span data-testid="sale-return-footer-disc">
                  Disc <span className="text-amber-300 font-extrabold">₹{lineDiscountAmount.toFixed(2)}</span>
                </span>
                <span className="text-slate-500">·</span>
              </>
            )}
            <span>
              Gross <span className="text-white font-extrabold">₹{totals.grossAmount.toFixed(0)}</span>
            </span>
            <span className="text-slate-600">=</span>
            <span>
              Taxable <span className="text-white font-extrabold">₹{taxableAmount.toFixed(2)}</span>
            </span>
            <span className="text-slate-600">+</span>
            <span>
              GST <span className="text-white font-extrabold">₹{totals.gstAmount.toFixed(2)}</span>
            </span>
            <span className="text-slate-600">=</span>
            <span>
              Net <span className="text-emerald-300 font-black">₹{displayNetAmount.toLocaleString("en-IN")}</span>
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (!isEditMode) dropKeepCopy();
                orgNavigate("/sale-returns");
              }}
              className="h-9 px-3 text-[13px] font-bold text-red-300 hover:bg-red-900/40 hover:text-red-200 gap-1.5"
            >
              <X className="h-4 w-4" />
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSave}
              disabled={saving || !hasAnyLine}
              className="h-9 px-5 text-[14px] bg-green-600 text-white hover:bg-green-500 font-extrabold gap-1.5 shadow-[0_0_15px_rgba(34,197,94,0.4)]"
            >
              {saving ? (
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
  );
}
