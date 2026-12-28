import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { reportIfFails } from "@/lib/reportIfFails";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSettings } from "@/hooks/useSettings";
import { useOrganization } from "@/contexts/OrganizationContext";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CalendarIcon, Check, ChevronLeft, ClipboardList, Loader2, Plus, Printer, Search, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { SizeGridDialog } from "@/components/SizeGridDialog";
import { PurchaseColourSizeMatrixDialog } from "@/components/purchase/PurchaseColourSizeMatrixDialog";
import { PurchaseToolbarSearchDropdown } from "@/components/purchase/PurchaseSearchResults";
import { readWholesalePurchaseOptions } from "@/utils/wholesalePurchaseOptions";
import { filterVariantsToTier, purchaseGroupTierFilter } from "@/utils/purchaseProductSearchGroup";
import { buildStockByColorSize } from "@/utils/stockByColorSize";
import { getSizeGroupsByIds } from "@/lib/data/sizeGroups";
import { fetchPurchaseVariantsForProducts, type PurchaseVariantRow } from "@/lib/data/purchaseVariantLookups";
import {
  purchaseOrderRowFromVariant,
  searchPurchaseOrderProducts,
  type PurchaseOrderSearchResult,
  type PurchaseOrderSearchRow,
} from "@/lib/data/purchaseOrderSearch";
import { useToast } from "@/hooks/use-toast";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocation } from "react-router-dom";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import { useDraftSave } from "@/hooks/useDraftSave";
import { DraftResumeDialog } from "@/components/DraftResumeDialog";
import { saveDocumentWithLines } from "@/lib/data/replaceDocumentLines";
import { entryPageMainClass, entryPageSectionX, entryPageShellClass } from "@/lib/entryPageLayout";
import { purchaseOrderLineTotal, purchaseOrderTotals } from "@/lib/purchaseOrderTotals";
import {
  PrintPurchaseOrderDialog,
  type PurchaseOrderForPrint,
} from "@/components/purchase-order/PrintPurchaseOrderDialog";

interface LineItem {
  id: string;
  productId: string;
  variantId: string;
  productName: string;
  size: string;
  barcode: string;
  orderQty: number;
  purPrice: number;
  discountPercent?: number;
  gstPercent: number;
  lineTotal: number;
  hsnCode?: string;
  color?: string;
}

type SearchResult = {
  variantId: string;
  productId: string;
  productName: string;
  brand: string;
  style: string;
  size: string;
  barcode: string;
  purPrice: number;
  gstPercent: number;
  hsnCode: string;
  color: string;
};

const supplierSchema = z.object({
  supplier_name: z.string().trim().min(1, "Supplier name is required").max(100),
  phone: z.string().trim().max(20).optional().or(z.literal("")),
  email: z.string().trim().email("Invalid email").max(255).optional().or(z.literal("")),
  address: z.string().trim().max(500).optional(),
  gst_number: z.string().trim().max(15).optional(),
});

let lineSeq = 0;
const newLineId = () => `po-line-${Date.now().toString(36)}-${(lineSeq++).toString(36)}`;
const inr2 = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const GST_RATES = [0, 3, 5, 12, 18, 28];

/** Lines saved before the Dec 2026 redesign kept 5 blank rows; only real lines are kept now. */
const realLines = (rows: LineItem[] | undefined | null) => (rows || []).filter((r) => r && r.productId);

/**
 * Column widths in px (Dec 2026, Tausif: "column width as per contain"): every column has a width
 * so no single column takes all the spare space; on wider screens the extra is shared out.
 */
const COLS: { key: string; label: string; w: number; cls?: string }[] = [
  { key: "sr", label: "#", w: 46, cls: "text-center" },
  { key: "item", label: "Item Name", w: 300 },
  { key: "color", label: "Colour", w: 96 },
  { key: "size", label: "Size", w: 70, cls: "text-center" },
  { key: "barcode", label: "Barcode", w: 128 },
  { key: "hsn", label: "HSN", w: 84 },
  { key: "qty", label: "Qty", w: 92, cls: "text-right po-col-qty" },
  { key: "rate", label: "Pur. Rate", w: 110, cls: "text-right po-col-rate" },
  { key: "disc", label: "Disc %", w: 78, cls: "text-right" },
  { key: "gst", label: "GST %", w: 84, cls: "text-center" },
  { key: "amount", label: "Amount", w: 124, cls: "text-right" },
  { key: "del", label: "", w: 44 },
];
const TABLE_MIN_W = COLS.reduce((s, c) => s + c.w, 0);

export default function PurchaseOrderEntry() {
  const { toast } = useToast();
  const { currentOrganization } = useOrganization();
  const location = useLocation();
  const { orgNavigate: navigate } = useOrgNavigation();
  const [orderDate, setOrderDate] = useState<Date>(new Date());
  const [expectedDelivery, setExpectedDelivery] = useState<Date>(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
  const [orderNumber, setOrderNumber] = useState<string>("");
  const [numberSeq, setNumberSeq] = useState(0);
  const [lineItems, setLineItems] = useState<LineItem[]>([]);
  const [searchInput, setSearchInput] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [searching, setSearching] = useState(false);
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>("");
  const [selectedSupplier, setSelectedSupplier] = useState<any>(null);
  const [openSupplierDialog, setOpenSupplierDialog] = useState(false);
  const [termsConditions, setTermsConditions] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [billDiscount, setBillDiscount] = useState(0);
  const [otherCharges, setOtherCharges] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [taxType, setTaxType] = useState<"exclusive" | "inclusive">("exclusive");
  const [printOrder, setPrintOrder] = useState<PurchaseOrderForPrint | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const skipDraftSaveOnUnmountRef = useRef(false);

  // Size grid entry mode (Grid / Inline switch, like the Purchase Bill)
  const [entryMode, setEntryMode] = useState<"grid" | "inline">("inline");
  const [entryModeInitialized, setEntryModeInitialized] = useState(false);
  const [showSizeGrid, setShowSizeGrid] = useState(false);
  const [sizeGridProduct, setSizeGridProduct] = useState<any>(null);
  const [sizeGridVariants, setSizeGridVariants] = useState<any[]>([]);
  const [sizeGridLoading, setSizeGridLoading] = useState(false);
  const [sizeGridStock, setSizeGridStock] = useState<Record<string, number> | undefined>(undefined);
  const [sizeGridGroupNames, setSizeGridGroupNames] = useState<Record<string, string>>({});
  const [showDraftDialog, setShowDraftDialog] = useState(false);

  // Draft save hook
  const {
    hasDraft,
    draftData,
    saveDraft,
    deleteDraft,
    updateCurrentData,
    startAutoSave,
    stopAutoSave,
  } = useDraftSave('purchase_order');

  // Load draft data
  const loadDraftData = useCallback((data: any) => {
    if (!data) return;
    setOrderDate(data.orderDate ? new Date(data.orderDate) : new Date());
    setExpectedDelivery(data.expectedDelivery ? new Date(data.expectedDelivery) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
    setLineItems(realLines(data.lineItems));
    setSelectedSupplierId(data.selectedSupplierId || "");
    setSelectedSupplier(data.selectedSupplier || null);
    setTermsConditions(data.termsConditions || "");
    setNotes(data.notes || "");
    setTaxType(data.taxType || "exclusive");
    setBillDiscount(Number(data.billDiscount) || 0);
    setOtherCharges(Number(data.otherCharges) || 0);
    // Silent restore - no toast to avoid disturbing user
  }, []);

  // Offer the saved draft once, on opening. Not after lines are typed: the page's own auto-save
  // makes a draft then, and the Resume window would pop up mid-entry and take the scanner's Enter.
  const draftOfferDoneRef = useRef(false);
  useEffect(() => {
    if (draftOfferDoneRef.current) return;
    if (location.state?.editOrderId || location.state?.orderData || lineItems.length > 0) {
      draftOfferDoneRef.current = true;
      return;
    }
    if (hasDraft && draftData) {
      draftOfferDoneRef.current = true;
      setShowDraftDialog(true);
    }
  }, [hasDraft, draftData, location.state?.editOrderId, location.state?.orderData, lineItems.length]);

  const draftPayload = useMemo(
    () => ({
      orderDate: orderDate.toISOString(),
      expectedDelivery: expectedDelivery.toISOString(),
      lineItems,
      selectedSupplierId,
      selectedSupplier,
      termsConditions,
      notes,
      taxType,
      billDiscount,
      otherCharges,
    }),
    [orderDate, expectedDelivery, lineItems, selectedSupplierId, selectedSupplier, termsConditions, notes, taxType, billDiscount, otherCharges],
  );

  // Update current data for auto-save
  useEffect(() => {
    if (!editingOrderId && lineItems.length > 0) {
      updateCurrentData(draftPayload);
    }
  }, [draftPayload, editingOrderId, lineItems.length, updateCurrentData]);

  // Start auto-save when not in edit mode
  useEffect(() => {
    if (!editingOrderId && !location.state?.editOrderId) {
      startAutoSave();
    }
    return () => {
      if (!skipDraftSaveOnUnmountRef.current && !editingOrderId && draftPayload.lineItems.length > 0) {
        void saveDraft(draftPayload, false);
      }
      stopAutoSave();
    };
  }, [editingOrderId, startAutoSave, stopAutoSave, location.state?.editOrderId, draftPayload, saveDraft]);

  // Fetch settings (centralized, cached 5min)
  const { data: settings } = useSettings();

  const supplierForm = useForm<z.infer<typeof supplierSchema>>({
    resolver: zodResolver(supplierSchema),
    defaultValues: { supplier_name: "", phone: "", email: "", address: "", gst_number: "" },
  });

  // Generate order number
  useEffect(() => {
    const generateOrderNumber = async () => {
      if (!currentOrganization?.id || editingOrderId) return;
      try {
        const { data, error } = await supabase.rpc('generate_purchase_order_number', {
          p_organization_id: currentOrganization.id
        });
        if (error) throw error;
        setOrderNumber(data);
      } catch (error) {
        console.error('Error generating order number:', error);
      }
    };
    reportIfFails(generateOrderNumber(), "get the next order number", { silent: true });
  }, [currentOrganization?.id, editingOrderId, numberSeq]);

  // Fetch suppliers
  const { data: suppliersData } = useQuery({
    queryKey: ['suppliers', currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return [];
      const allSuppliers: any[] = [];
      const PAGE_SIZE = 1000;
      let offset = 0;
      let hasMore = true;

      while (hasMore) {
        const { data, error } = await supabase
          .from('suppliers')
          .select('id, supplier_name, phone, email, gst_number, address')
          .eq('organization_id', currentOrganization.id)
          .is('deleted_at', null)
          .order('supplier_name')
          .range(offset, offset + PAGE_SIZE - 1);
        if (error) throw error;
        if (data && data.length > 0) {
          allSuppliers.push(...data);
          offset += PAGE_SIZE;
          hasMore = data.length === PAGE_SIZE;
        } else {
          hasMore = false;
        }
      }
      return allSuppliers;
    },
    enabled: !!currentOrganization?.id,
    staleTime: 300000,
    refetchOnWindowFocus: false,
  });

  // Initialize entry mode from settings (Settings → Purchase default entry mode, same as the bill)
  useEffect(() => {
    if (settings && !entryModeInitialized) {
      const purchaseSettings = settings.purchase_settings as any;
      if (purchaseSettings?.defaultEntryMode) {
        setEntryMode(purchaseSettings.defaultEntryMode);
      }
      setEntryModeInitialized(true);
    }
  }, [settings, entryModeInitialized]);

  // Load order for editing (or a new order filled from Reorder / Pending Sale Order Items)
  useEffect(() => {
    const state = location.state;

    if (state?.orderData) {
      const o = state.orderData;
      setEditingOrderId(o.id || null);
      if (o.order_number) setOrderNumber(o.order_number);
      if (o.order_date) setOrderDate(new Date(o.order_date));
      setExpectedDelivery(o.expected_delivery_date ? new Date(o.expected_delivery_date) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
      setSelectedSupplierId(o.supplier_id || "");
      setTaxType(o.tax_type || "exclusive");
      setTermsConditions(o.terms_conditions || "");
      setNotes(o.notes || "");
      setOtherCharges(Number(o.other_charges) || 0);

      if (o.supplier_id) {
        setSelectedSupplier({
          id: o.supplier_id,
          supplier_name: o.supplier_name,
          phone: o.supplier_phone,
          email: o.supplier_email,
          address: o.supplier_address,
          gst_number: o.supplier_gst,
        });
      }

      const items: LineItem[] = (o.purchase_order_items || [])
        .filter((item: any) => !item.deleted_at)
        .map((item: any) => ({
          id: newLineId(),
          productId: item.product_id,
          variantId: item.variant_id,
          productName: item.product_name,
          size: item.size,
          barcode: item.barcode || '',
          orderQty: Number(item.order_qty) || 0,
          purPrice: Number(item.unit_price) || 0,
          discountPercent: Number(item.discount_percent) || 0,
          gstPercent: Number(item.gst_percent) || 0,
          lineTotal: Number(item.line_total) || 0,
          hsnCode: item.hsn_code || '',
          color: item.color || '',
        }));
      setLineItems(items);
      // discount_amount holds line + bill discount; the bill part is what is left after the lines.
      const lineDisc = items.reduce((s, l) => s + l.orderQty * l.purPrice * ((l.discountPercent || 0) / 100), 0);
      setBillDiscount(Math.max(0, Math.round(((Number(o.discount_amount) || 0) - lineDisc) * 100) / 100));
    }
  }, [location.state]);

  // Supplier selection
  const handleSupplierChange = (supplierId: string) => {
    setSelectedSupplierId(supplierId);
    const supplier = suppliersData?.find((s: any) => s.id === supplierId);
    if (supplier) {
      setSelectedSupplier(supplier);
    }
  };

  // Product search: same search as the Purchase Bill, with the shop's Settings → Purchase options
  // (Dec 2026, Tausif: "Purchase orders search similar to purchase search as per organisation setting").
  const queryClient = useQueryClient();
  const wholesaleOpts = useMemo(() => readWholesalePurchaseOptions(settings?.purchase_settings), [settings?.purchase_settings]);
  const purchaseShowMrp = (settings?.purchase_settings as any)?.show_mrp === true;
  const [searchResults, setSearchResults] = useState<PurchaseOrderSearchRow[]>([]);
  const [searchRows, setSearchRows] = useState<PurchaseOrderSearchRow[]>([]);
  const searchAbortControllerRef = useRef<AbortController | null>(null);

  const searchProducts = async (query: string): Promise<PurchaseOrderSearchResult> => {
    const empty: PurchaseOrderSearchResult = { rows: [], grouped: [] };
    if (searchAbortControllerRef.current) {
      searchAbortControllerRef.current.abort();
    }
    searchAbortControllerRef.current = new AbortController();
    const currentController = searchAbortControllerRef.current;

    if (!query || query.length < 1 || !currentOrganization?.id) {
      setSearchResults([]);
      setSearchRows([]);
      return empty;
    }

    setSearching(true);
    try {
      const res = await searchPurchaseOrderProducts(queryClient, currentOrganization.id, query, {
        searchNameOnly: wholesaleOpts.searchNameOnly,
        showMrp: purchaseShowMrp,
        isAborted: () => currentController.signal.aborted,
      });
      if (!res || currentController.signal.aborted) return empty;
      setSearchRows(res.rows);
      setSearchResults(res.grouped);
      setHighlight(0);
      return res;
    } catch (error) {
      console.error("Product search error:", error);
      return empty;
    } finally {
      if (!currentController.signal.aborted) setSearching(false);
    }
  };

  /** Line name: product - brand - style, or the name only when the shop hides brand/style on purchase. */
  const lineSourceFromRow = useCallback(
    (r: PurchaseOrderSearchRow): SearchResult => ({
      variantId: r.id,
      productId: r.product_id,
      productName: r.product_name,
      brand: wholesaleOpts.hideCategoryStyleBrand ? "" : r.brand,
      style: wholesaleOpts.hideCategoryStyleBrand ? "" : r.style,
      size: r.size,
      barcode: r.barcode,
      purPrice: r.pur_price,
      gstPercent: r.gst_per,
      hsnCode: r.hsn_code,
      color: r.color,
    }),
    [wholesaleOpts.hideCategoryStyleBrand],
  );

  const displayName = (r: { productName: string; brand?: string; style?: string }) =>
    `${r.productName}${r.brand ? ` - ${r.brand}` : ''}${r.style ? ` - ${r.style}` : ''}`;

  /** Add one size; the same size again adds 1 to its qty (like scanning on the Purchase Bill). */
  const addVariantLine = useCallback((result: SearchResult, qty = 1) => {
    setLineItems((prev) => {
      const i = prev.findIndex((l) => l.variantId && l.variantId === result.variantId);
      if (i >= 0) {
        const next = [...prev];
        const l = { ...next[i], orderQty: next[i].orderQty + qty };
        l.lineTotal = purchaseOrderLineTotal({ qty: l.orderQty, rate: l.purPrice, discountPercent: l.discountPercent, gstPercent: l.gstPercent }, taxType);
        next[i] = l;
        return next;
      }
      const line: LineItem = {
        id: newLineId(),
        productId: result.productId,
        variantId: result.variantId,
        productName: displayName(result),
        size: result.size,
        barcode: result.barcode || '',
        orderQty: qty,
        purPrice: Number(result.purPrice) || 0,
        discountPercent: 0,
        gstPercent: Number(result.gstPercent) || 0,
        lineTotal: 0,
        hsnCode: result.hsnCode,
        color: result.color,
      };
      line.lineTotal = purchaseOrderLineTotal({ qty, rate: line.purPrice, gstPercent: line.gstPercent }, taxType);
      return [...prev, line];
    });
    requestAnimationFrame(() => {
      const el = tableScrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, [taxType]);

  /** Every size of the picked row: all its products (size groups), only the row's MRP / rate tier. */
  const loadRowSizes = async (row: PurchaseOrderSearchRow) => {
    if (!currentOrganization?.id) return [];
    const ids = row.groupedProductIds?.length ? row.groupedProductIds : [row.product_id];
    const data = await fetchPurchaseVariantsForProducts(currentOrganization.id, ids);
    return filterVariantsToTier(data, purchaseGroupTierFilter(row)) as PurchaseVariantRow[];
  };

  const sizeGridRowsRef = useRef<Map<string, PurchaseVariantRow>>(new Map());

  const openSizeGrid = async (row: PurchaseOrderSearchRow) => {
    setSizeGridLoading(true);
    setSizeGridProduct({
      id: row.product_id,
      product_name: wholesaleOpts.hideCategoryStyleBrand ? row.product_name : displayName({ productName: row.product_name, brand: row.brand, style: row.style }),
      gst_per: row.gst_per,
      hsn_code: row.hsn_code,
      default_pur_price: row.pur_price,
    });
    setSizeGridVariants([]);
    setSizeGridStock(undefined);
    setSizeGridGroupNames({});
    setShowSizeGrid(true);
    try {
      const data = await loadRowSizes(row);
      if (data.length === 0) throw new Error("No sizes found for this product");
      sizeGridRowsRef.current = new Map(data.map((v) => [String(v.id), v]));
      const groupIds = [...new Set(data.map((v) => v.products?.size_group_id).filter(Boolean) as string[])];
      if (groupIds.length > 0 && currentOrganization?.id) {
        const groups = await getSizeGroupsByIds(queryClient, currentOrganization.id, groupIds);
        setSizeGridGroupNames(Object.fromEntries(groupIds.map((gid) => [gid, String((groups.get(gid) as any)?.group_name || "—")])));
      }
      setSizeGridStock(buildStockByColorSize(data));
      setSizeGridVariants(
        data.map((v) => ({
          id: v.id,
          size: v.size,
          color: v.color || v.products?.color || "",
          barcode: v.barcode,
          pur_price: v.pur_price,
          sale_price: v.sale_price,
          mrp: v.mrp,
          stock_qty: v.stock_qty,
          product_id: v.product_id,
          size_group_id: v.products?.size_group_id || null,
        })),
      );
    } catch (e: any) {
      toast({ title: "Error", description: e?.message || "Could not load sizes", variant: "destructive" });
      setShowSizeGrid(false);
    } finally {
      setSizeGridLoading(false);
    }
  };

  const handleSizeGridConfirm = (items: Array<{ variant: any; qty: number }>) => {
    for (const { variant, qty } of items) {
      if (!qty || qty <= 0 || variant.isCustomSize) continue;
      const full = sizeGridRowsRef.current.get(String(variant.id));
      if (!full) continue;
      addVariantLine(lineSourceFromRow(purchaseOrderRowFromVariant(full)), qty);
    }
    setShowSizeGrid(false);
    searchInputRef.current?.focus();
  };

  /** "+ All variants": every size of the row, qty 1 each (as on the Purchase Bill). */
  const addAllVariants = async (row: PurchaseOrderSearchRow) => {
    setSearchInput("");
    setSearchResults([]);
    setSearchOpen(false);
    try {
      const data = await loadRowSizes(row);
      for (const v of data) addVariantLine(lineSourceFromRow(purchaseOrderRowFromVariant(v)), 1);
    } catch (e: any) {
      toast({ title: "Error", description: e?.message || "Could not load sizes", variant: "destructive" });
    }
    searchInputRef.current?.focus();
  };

  const handleProductSelect = (row: PurchaseOrderSearchRow) => {
    setSearchInput("");
    setSearchResults([]);
    setSearchOpen(false);
    // Grid on, or the row holds several sizes: the size window (as on the Purchase Bill).
    if (entryMode === "grid" || (row.groupedVariantCount ?? 1) > 1) {
      void openSizeGrid(row);
      return;
    }
    addVariantLine(lineSourceFromRow(row));
    searchInputRef.current?.focus();
  };

  const handleSearchKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSearchOpen(true);
      setHighlight((h) => Math.min(h + 1, Math.max(0, searchResults.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === "Escape") {
      setSearchOpen(false);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const q = e.currentTarget.value.trim();
      if (!q) return;
      // A scanned barcode adds at once (always one size, even in Grid mode).
      const exact = (r: PurchaseOrderSearchRow[]) => r.find((x) => x.barcode && x.barcode.toLowerCase() === q.toLowerCase());
      // A scanner types and presses Enter before the search for the typed text has answered.
      let hit = exact(searchRows);
      let grouped = searchResults;
      if (!hit) {
        const res = await searchProducts(q);
        hit = exact(res.rows);
        grouped = res.grouped;
      }
      if (hit) {
        addVariantLine(lineSourceFromRow(hit));
        setSearchInput("");
        setSearchResults([]);
        setSearchRows([]);
        setSearchOpen(false);
        return;
      }
      const pick = grouped[Math.min(highlight, grouped.length - 1)];
      if (pick) handleProductSelect(pick);
    }
  };

  // Update line item
  const updateLineItem = (index: number, field: keyof LineItem, value: any) => {
    setLineItems((prev) => {
      const next = [...prev];
      const l = { ...next[index], [field]: value } as LineItem;
      l.lineTotal = purchaseOrderLineTotal({ qty: l.orderQty, rate: l.purPrice, discountPercent: l.discountPercent, gstPercent: l.gstPercent }, taxType);
      next[index] = l;
      return next;
    });
  };

  // Tax type changes every line amount
  useEffect(() => {
    setLineItems((prev) =>
      prev.map((l) => ({
        ...l,
        lineTotal: purchaseOrderLineTotal({ qty: l.orderQty, rate: l.purPrice, discountPercent: l.discountPercent, gstPercent: l.gstPercent }, taxType),
      })),
    );
  }, [taxType]);

  const removeLineItem = (index: number) => {
    setLineItems((prev) => prev.filter((_, i) => i !== index));
  };

  // Totals
  const filledItems = lineItems;
  const totals = useMemo(
    () =>
      purchaseOrderTotals(
        filledItems.map((l) => ({ qty: l.orderQty, rate: l.purPrice, discountPercent: l.discountPercent, gstPercent: l.gstPercent })),
        taxType,
        billDiscount,
        otherCharges,
      ),
    [filledItems, taxType, billDiscount, otherCharges],
  );

  // Create supplier
  const handleCreateSupplier = async (values: z.infer<typeof supplierSchema>) => {
    try {
      const { data, error } = await supabase
        .from('suppliers')
        .insert([{
          organization_id: currentOrganization?.id,
          supplier_name: values.supplier_name,
          phone: values.phone,
          email: values.email,
          address: values.address,
          gst_number: values.gst_number,
        }])
        .select()
        .single();

      if (error) throw error;

      setSelectedSupplierId(data.id);
      setSelectedSupplier(data);
      setOpenSupplierDialog(false);
      supplierForm.reset();
      toast({ title: "Success", description: "Supplier created successfully" });
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    }
  };

  const resetForm = () => {
    setEditingOrderId(null);
    setLineItems([]);
    setSelectedSupplierId("");
    setSelectedSupplier(null);
    setNotes("");
    setTermsConditions("");
    setBillDiscount(0);
    setOtherCharges(0);
    setOrderDate(new Date());
    setExpectedDelivery(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
    setNumberSeq((n) => n + 1);
    if (location.state) navigate('/purchase-order-entry', { replace: true, state: null });
    searchInputRef.current?.focus();
  };

  // Save order
  const handleSave = async (andPrint = false) => {
    if (isSaving) return;
    const valid = filledItems.filter((l) => l.orderQty > 0);
    if (valid.length === 0) {
      toast({ title: "Error", description: "Please add at least one item with qty", variant: "destructive" });
      return;
    }

    setIsSaving(true);
    try {
      const orderData = {
        organization_id: currentOrganization?.id,
        order_number: orderNumber,
        order_date: orderDate.toISOString(),
        expected_delivery_date: format(expectedDelivery, "yyyy-MM-dd"),
        supplier_id: selectedSupplierId || null,
        supplier_name: selectedSupplier?.supplier_name || 'Walk in Supplier',
        supplier_phone: selectedSupplier?.phone || null,
        supplier_email: selectedSupplier?.email || null,
        supplier_address: selectedSupplier?.address || null,
        supplier_gst: selectedSupplier?.gst_number || null,
        gross_amount: totals.grossAmount,
        discount_amount: totals.discountAmount,
        gst_amount: totals.gstAmount,
        other_charges: totals.otherCharges,
        round_off: totals.roundOff,
        net_amount: totals.netAmount,
        status: 'pending',
        tax_type: taxType,
        terms_conditions: termsConditions,
        notes: notes,
      };

      let orderId: string;

      if (editingOrderId) {
        // Header and lines are saved together below (saveDocumentWithLines).
        orderId = editingOrderId;
      } else {
        const { data, error } = await supabase
          .from('purchase_orders')
          .insert([orderData])
          .select()
          .single();
        if (error) throw error;
        orderId = data.id;
      }

      // Insert items
      const itemsToInsert = valid.map(item => ({
        order_id: orderId,
        product_id: item.productId,
        variant_id: item.variantId,
        product_name: item.productName,
        size: item.size,
        barcode: item.barcode,
        color: item.color,
        hsn_code: item.hsnCode,
        order_qty: item.orderQty,
        pending_qty: item.orderQty,
        unit_price: item.purPrice,
        discount_percent: item.discountPercent || 0,
        gst_percent: item.gstPercent,
        line_total: item.lineTotal,
      }));

      if (editingOrderId) {
        // Header + lines in one transaction (checked steps until the SQL is applied).
        await saveDocumentWithLines({
          kind: 'purchase_order',
          organizationId: currentOrganization!.id,
          documentId: editingOrderId,
          header: orderData,
          rows: itemsToInsert,
        });
      } else {
        const { error: itemsError } = await supabase.from('purchase_order_items').insert(itemsToInsert);
        if (itemsError) throw itemsError;
      }

      skipDraftSaveOnUnmountRef.current = true;
      reportIfFails(deleteDraft(), "clear the draft", { silent: true });

      toast({ title: "Success", description: `Purchase Order ${orderNumber} saved successfully` });
      if (andPrint) {
        setPrintOrder({ ...orderData, id: orderId, purchase_order_items: itemsToInsert } as PurchaseOrderForPrint);
      } else {
        navigate('/purchase-orders');
      }
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  // Ctrl+S saves (same key as the Purchase Bill)
  const saveRef = useRef(handleSave);
  saveRef.current = handleSave;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        void saveRef.current(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const fieldLabel = "po-label block text-[12px] font-extrabold uppercase tracking-wider text-teal-800 mb-1 whitespace-nowrap";
  const fieldBox = "h-11 text-[16px] font-bold border-slate-300 bg-white";
  const cellInput =
    "h-9 w-full rounded-md border px-2 text-right text-[16px] font-bold tabular-nums outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-60";
  const footLabel = "text-[13px] font-extrabold uppercase tracking-wider text-teal-100 mr-2 whitespace-nowrap";
  const footBox = "h-10 w-[72px] text-[15px] text-right bg-white text-slate-800 font-bold font-mono border-0 rounded-sm";
  const footSep = <div className="w-px h-8 bg-teal-700 mx-2 shrink-0" />;

  return (
    <div className={cn(entryPageShellClass, "purchase-order-page bg-slate-50")} data-entry-form>
      <DraftResumeDialog
        open={showDraftDialog}
        onOpenChange={setShowDraftDialog}
        onResume={() => {
          loadDraftData(draftData);
          setShowDraftDialog(false);
        }}
        onStartFresh={() => {
          reportIfFails(deleteDraft(), "clear the draft", { silent: true });
          setShowDraftDialog(false);
        }}
        draftType="purchase_order"
      />

      {/* Own teal colours (Dec 2026): laid out like the Purchase Bill but not its slate/green, so
          staff do not mix up an order with a bill (same lesson as Sale Order, 23 Dec 2026). */}
      <header className="bg-gradient-to-r from-teal-900 via-teal-800 to-cyan-800 shrink-0 shadow-[0_2px_12px_rgba(0,0,0,.25)] relative z-30 border-b-2 border-amber-400/70">
        <div className={cn("entry-page-header-row h-[48px] flex items-center gap-2", entryPageSectionX)}>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/purchase-orders')}
            className="h-8 shrink-0 text-white/80 hover:text-white hover:bg-white/10 border border-white/20 text-xs gap-1.5"
          >
            <ChevronLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Dashboard</span>
          </Button>
          <div className="w-px h-6 bg-white/20 shrink-0" />
          <ClipboardList className="h-5 w-5 text-amber-300 shrink-0" />
          <span className="text-white font-bold text-[16px] whitespace-nowrap">
            {editingOrderId ? 'Edit Purchase Order' : 'Purchase Order'}
          </span>
          <span
            className={cn(
              "font-mono text-[12px] font-bold px-3 py-1 rounded-md whitespace-nowrap shrink-0 shadow-sm",
              editingOrderId ? "bg-amber-500 text-slate-900" : "bg-white text-teal-800",
            )}
            data-testid="po-number-badge"
          >
            {editingOrderId ? `EDITING ${orderNumber}` : orderNumber || 'NEW'}
          </span>
          {selectedSupplier && (
            <span className="hidden lg:inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-[12px] text-teal-50 min-w-0 max-w-[40%]">
              <span className="truncate font-semibold">{selectedSupplier.supplier_name}</span>
              {selectedSupplier.phone && <span className="text-teal-200 font-mono">· {selectedSupplier.phone}</span>}
              {selectedSupplier.gst_number && <span className="text-amber-200 font-mono">· {selectedSupplier.gst_number}</span>}
            </span>
          )}
          <div className="ml-auto flex items-center gap-1 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={resetForm}
              className="h-8 text-white hover:text-white hover:bg-white/15 border border-white/30 text-xs gap-1 px-2.5"
              title="New Purchase Order"
            >
              <Plus className="h-3.5 w-3.5" /> New
            </Button>
          </div>
        </div>
      </header>

      <main className={entryPageMainClass}>
        {/* Order details */}
        <section className={cn("po-details bg-white border-b border-slate-200 py-2 shrink-0", entryPageSectionX)}>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 items-end md:grid-cols-3 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.7fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,0.8fr)]">
            <div className="min-w-0">
              <Label className={fieldLabel}>PO No.</Label>
              <div className="h-11 flex items-center rounded-md border border-teal-200 bg-teal-50 px-3 font-mono text-[16px] font-bold text-teal-900 truncate">
                {orderNumber || "—"}
              </div>
            </div>
            <div className="min-w-0 col-span-2 md:col-span-1">
              <Label className={fieldLabel}>
                Supplier <span className="text-red-500">*</span>
              </Label>
              <div className="flex gap-1.5 min-w-0">
                <Select value={selectedSupplierId} onValueChange={handleSupplierChange}>
                  <SelectTrigger className={cn(fieldBox, "flex-1 min-w-0")}>
                    <SelectValue placeholder="Select supplier" />
                  </SelectTrigger>
                  <SelectContent>
                    {suppliersData?.map((supplier: any) => (
                      <SelectItem key={supplier.id} value={supplier.id}>
                        {supplier.supplier_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  className="h-11 w-11 p-0 shrink-0 border-teal-300 text-teal-800 hover:bg-teal-50"
                  onClick={() => setOpenSupplierDialog(true)}
                  title="Add New Supplier"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="min-w-0">
              <Label className={fieldLabel}>Order Date</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className={cn(fieldBox, "w-full justify-start text-left px-3")}>
                    <CalendarIcon className="mr-2 h-4 w-4 text-teal-700" />
                    {format(orderDate, "dd-MM-yyyy")}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0">
                  <Calendar mode="single" selected={orderDate} onSelect={(date) => date && setOrderDate(date)} />
                </PopoverContent>
              </Popover>
            </div>
            <div className="min-w-0">
              <Label className={fieldLabel}>Expected Delivery</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className={cn(fieldBox, "w-full justify-start text-left px-3")}>
                    <CalendarIcon className="mr-2 h-4 w-4 text-teal-700" />
                    {format(expectedDelivery, "dd-MM-yyyy")}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0">
                  <Calendar mode="single" selected={expectedDelivery} onSelect={(date) => date && setExpectedDelivery(date)} />
                </PopoverContent>
              </Popover>
            </div>
            <div className="min-w-0">
              <Label className={fieldLabel}>Tax Type</Label>
              <Select value={taxType} onValueChange={(v) => setTaxType(v as "exclusive" | "inclusive")}>
                <SelectTrigger className={fieldBox}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="exclusive">GST Exclusive</SelectItem>
                  <SelectItem value="inclusive">GST Inclusive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </section>

        {/* Search row */}
        <section className={cn("flex items-center gap-2 py-2 shrink-0", entryPageSectionX)}>
          <div className="flex items-center gap-2 shrink-0" title="Grid: pick a product, then type qty for each size and colour">
            <span className={cn("text-[14px] font-semibold", entryMode === "grid" ? "text-teal-800" : "text-slate-500")}>Grid</span>
            <Switch
              checked={entryMode === "inline"}
              onCheckedChange={(v) => setEntryMode(v ? "inline" : "grid")}
              aria-label="Inline entry"
              className="data-[state=checked]:bg-teal-600"
            />
            <span className={cn("text-[14px] font-semibold", entryMode === "inline" ? "text-teal-800" : "text-slate-500")}>Inline</span>
          </div>
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-teal-700" />
            <Input
              ref={searchInputRef}
              placeholder={entryMode === "grid" ? "Search product, then enter size-wise qty… or scan barcode" : "Search by name, brand, style or scan barcode…"}
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                void searchProducts(e.target.value);
                setSearchOpen(true);
              }}
              onKeyDown={handleSearchKeyDown}
              onFocus={() => searchResults.length > 0 && setSearchOpen(true)}
              onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
              className="h-11 pl-10 text-[16px] font-semibold border-teal-300 bg-white focus-visible:ring-teal-500"
              data-testid="po-search"
              autoComplete="off"
            />
            {searching && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-teal-600" />}
            {searchOpen && searchInput.trim() !== "" && (
              <div data-testid="po-search-results">
                {searchResults.length === 0 ? (
                  <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 rounded-md border border-teal-200 bg-white px-4 py-3 text-[14px] text-slate-500 shadow-xl">
                    {searching ? "Searching…" : "No products found"}
                  </div>
                ) : (
                  <PurchaseToolbarSearchDropdown
                    results={searchResults}
                    selectedIndex={highlight}
                    onHoverIndex={setHighlight}
                    onSelect={handleProductSelect}
                    onAddAllVariants={(r) => void addAllVariants(r)}
                    nameOnly={wholesaleOpts.searchNameOnly}
                    hideCategoryStyleBrand={wholesaleOpts.hideCategoryStyleBrand}
                  />
                )}
              </div>
            )}
          </div>
          <div className="shrink-0 h-11 flex items-center gap-2 rounded-md bg-teal-700 px-3 text-white shadow-sm" data-testid="po-total-qty">
            <span className="text-[12px] font-bold uppercase tracking-wide text-teal-100">Total Qty</span>
            <span className="text-[20px] font-black tabular-nums">{totals.totalQty}</span>
            <span className="text-[12px] text-teal-100">/ {filledItems.length} items</span>
          </div>
        </section>

        {/* Lines */}
        <section className={cn("flex-1 min-h-0 pb-2", entryPageSectionX)}>
          <div className="h-full flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <div ref={tableScrollRef} className="flex-1 min-h-0 overflow-auto">
              <table className="po-lines-table table-fixed border-collapse" style={{ width: "100%", minWidth: TABLE_MIN_W }}>
                <colgroup>
                  {COLS.map((c) => (
                    <col key={c.key} style={{ width: c.w }} />
                  ))}
                </colgroup>
                <thead className="sticky top-0 z-10">
                  <tr className="bg-teal-900 text-white">
                    {COLS.map((c) => (
                      <th
                        key={c.key}
                        className={cn(
                          "h-10 px-2 text-left text-[12.5px] font-extrabold uppercase tracking-wider border-r border-teal-700/60 last:border-r-0 whitespace-nowrap",
                          c.key === "qty" && "bg-amber-600 text-white",
                          c.key === "rate" && "bg-cyan-700 text-white",
                          c.cls,
                        )}
                      >
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filledItems.length === 0 && (
                    <tr>
                      <td colSpan={COLS.length} className="px-4 py-10 text-center text-[15px] text-slate-500">
                        Search above or scan a barcode to add items.
                        {entryMode === "grid" && " Grid is on: after picking a product, type qty for each size."}
                      </td>
                    </tr>
                  )}
                  {filledItems.map((item, index) => (
                    <tr key={item.id} className="po-line-row border-b border-slate-200 odd:bg-white even:bg-teal-50/40 hover:bg-amber-50/60">
                      <td className="po-cell text-center text-[15px] font-bold text-slate-600">{index + 1}</td>
                      <td className="po-cell">
                        <span className="block truncate text-[16px] font-bold text-slate-900 uppercase" title={item.productName}>
                          {item.productName}
                        </span>
                      </td>
                      <td className="po-cell text-[15px] font-semibold text-slate-700 truncate">{item.color || "—"}</td>
                      <td className="po-cell text-center text-[16px] font-extrabold text-slate-900">{item.size}</td>
                      <td className="po-cell font-mono text-[13.5px] text-slate-700 truncate">{item.barcode}</td>
                      <td className="po-cell text-[14px] text-slate-600 truncate">{item.hsnCode || ""}</td>
                      <td className="po-cell">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Qty ${item.productName} ${item.size}`}
                          value={item.orderQty || ''}
                          onChange={(e) => updateLineItem(index, 'orderQty', Math.max(0, parseInt(e.target.value) || 0))}
                          onWheel={(e) => (e.target as HTMLInputElement).blur()}
                          className={cn(cellInput, "border-amber-300 bg-amber-50 text-slate-900")}
                        />
                      </td>
                      <td className="po-cell">
                        <input
                          type="number"
                          min={0}
                          step={0.01}
                          aria-label={`Rate ${item.productName} ${item.size}`}
                          value={item.purPrice || ''}
                          onChange={(e) => updateLineItem(index, 'purPrice', parseFloat(e.target.value) || 0)}
                          onWheel={(e) => (e.target as HTMLInputElement).blur()}
                          className={cn(cellInput, "border-cyan-300 bg-cyan-50 text-cyan-900")}
                        />
                      </td>
                      <td className="po-cell">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={0.01}
                          aria-label={`Disc % ${item.productName} ${item.size}`}
                          value={item.discountPercent || ''}
                          placeholder="0"
                          onChange={(e) => updateLineItem(index, 'discountPercent', Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)))}
                          onWheel={(e) => (e.target as HTMLInputElement).blur()}
                          className={cn(cellInput, "border-slate-300 bg-white text-slate-800")}
                        />
                      </td>
                      <td className="po-cell">
                        <select
                          aria-label={`GST % ${item.productName} ${item.size}`}
                          value={String(item.gstPercent)}
                          onChange={(e) => updateLineItem(index, 'gstPercent', Number(e.target.value) || 0)}
                          className="h-9 w-full rounded-md border border-slate-300 bg-white px-1 text-center text-[15px] font-bold outline-none focus:ring-2 focus:ring-teal-500"
                        >
                          {[...new Set([...GST_RATES, Number(item.gstPercent) || 0])].sort((a, b) => a - b).map((g) => (
                            <option key={g} value={g}>{g}%</option>
                          ))}
                        </select>
                      </td>
                      <td className="po-cell text-right text-[16px] font-extrabold tabular-nums text-slate-900">
                        {inr2(item.lineTotal)}
                      </td>
                      <td className="po-cell text-center">
                        <button
                          type="button"
                          onClick={() => removeLineItem(index)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-red-500 hover:bg-red-50 hover:text-red-700"
                          title="Remove line"
                          aria-label={`Remove ${item.productName} ${item.size}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filledItems.length > 0 && (
                    <tr className="bg-slate-100 border-t-2 border-teal-700">
                      <td colSpan={6} className="po-cell text-right text-[15px] font-extrabold uppercase tracking-wide text-slate-700">Total</td>
                      <td className="po-cell text-right text-[17px] font-black tabular-nums text-amber-700 pr-3">{totals.totalQty}</td>
                      <td colSpan={3} className="po-cell" />
                      <td className="po-cell text-right text-[16px] font-black tabular-nums text-slate-900">
                        {inr2(filledItems.reduce((s, l) => s + l.lineTotal, 0))}
                      </td>
                      <td className="po-cell" />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {/* Notes for the shop and terms printed for the supplier */}
            <div className="shrink-0 grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-slate-200 bg-slate-50 px-3 py-2">
              <div className="flex items-start gap-2 min-w-0">
                <Label className="mt-2 w-[64px] shrink-0 text-[12px] font-extrabold uppercase tracking-wider text-teal-800">Notes</Label>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Notes (printed on the order)"
                  rows={1}
                  className="min-h-[40px] text-[14px] bg-white"
                />
              </div>
              <div className="flex items-start gap-2 min-w-0">
                <Label className="mt-2 w-[64px] shrink-0 text-[12px] font-extrabold uppercase tracking-wider text-teal-800">Terms</Label>
                <Textarea
                  value={termsConditions}
                  onChange={(e) => setTermsConditions(e.target.value)}
                  placeholder="Terms & conditions for the supplier"
                  rows={1}
                  className="min-h-[40px] text-[14px] bg-white"
                />
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* One-row footer like the Purchase Bill, in the order's teal colours */}
      <footer className="entry-page-footer shrink-0 relative z-20 shadow-[0_-8px_24px_rgba(0,0,0,0.25)]">
        <div className="bg-gradient-to-r from-teal-900 to-slate-900 text-white overflow-x-auto border-t-2 border-amber-400">
          <div className="flex items-center px-4 py-1.5 min-w-max">
            <span className={footLabel}>Gross</span>
            <span className="bg-white/10 rounded-sm px-2.5 h-10 flex items-center text-[15px] font-bold font-mono tabular-nums min-w-[80px] justify-end">
              {Math.round(totals.grossAmount).toLocaleString("en-IN")}
            </span>
            {footSep}
            <span className={footLabel}>Bill Disc ₹</span>
            <Input
              type="number"
              step="0.01"
              value={billDiscount || ""}
              onChange={(e) => setBillDiscount(Math.max(0, parseFloat(e.target.value) || 0))}
              onWheel={(e) => (e.target as HTMLInputElement).blur()}
              placeholder="0"
              aria-label="Bill discount"
              className={footBox}
            />
            {footSep}
            <span className={footLabel}>Charges</span>
            <Input
              type="number"
              step="0.01"
              value={otherCharges || ""}
              onChange={(e) => setOtherCharges(parseFloat(e.target.value) || 0)}
              onWheel={(e) => (e.target as HTMLInputElement).blur()}
              placeholder="0"
              aria-label="Other charges"
              className={footBox}
            />
            {footSep}
            <div className="flex flex-col justify-center gap-0.5 font-mono text-[15px] font-bold leading-[1.15] text-teal-100 whitespace-nowrap" data-testid="po-footer-breakdown">
              <div>
                Taxable <span className="text-white">₹{inr2(totals.taxableAmount)}</span>
                <span className="text-teal-400"> · </span>
                GST{taxType === "inclusive" ? " incl." : ""} <span className="text-white">₹{inr2(totals.gstAmount)}</span>
              </div>
              <div>
                Disc <span className="text-red-300">₹{inr2(totals.discountAmount)}</span>
                <span className="text-teal-400"> · </span>
                R/O <span className="text-white">{totals.roundOff >= 0 ? "+" : "−"}{Math.abs(totals.roundOff).toFixed(2)}</span>
              </div>
            </div>
            <div className="ml-auto pl-4 flex items-center gap-3 shrink-0">
              <div className="pl-4 border-l-2 border-amber-400/60 flex flex-col items-end">
                <span className="text-[12px] font-extrabold uppercase tracking-wider text-amber-300 leading-none">Net Amount</span>
                <span className="text-[30px] font-black font-mono tabular-nums leading-none mt-1 text-white" data-testid="po-net-amount">
                  ₹{totals.netAmount.toLocaleString("en-IN")}
                </span>
              </div>
              <Button
                type="button"
                onClick={() => handleSave(true)}
                disabled={isSaving || filledItems.length === 0}
                className="h-10 px-4 text-[14px] font-bold gap-1.5 bg-white/10 text-white border border-white/40 hover:bg-white/20"
              >
                <Printer className="h-4 w-4" /> Save &amp; Print
              </Button>
              <Button
                type="button"
                onClick={() => handleSave(false)}
                disabled={isSaving || filledItems.length === 0}
                aria-busy={isSaving}
                className="h-10 px-5 text-[14px] font-extrabold gap-1.5 bg-amber-400 text-slate-900 hover:bg-amber-300 shadow-[0_0_14px_rgba(251,191,36,0.45)]"
              >
                {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                <span className="kbd-hint">{isSaving ? "Saving..." : <>Save Order <kbd>Ctrl+S</kbd></>}</span>
              </Button>
            </div>
          </div>
        </div>
      </footer>

      {wholesaleOpts.matrixQtyWindow ? (
        <PurchaseColourSizeMatrixDialog
          open={showSizeGrid}
          onClose={() => { setShowSizeGrid(false); setSizeGridLoading(false); }}
          product={sizeGridProduct}
          variants={sizeGridVariants}
          onConfirm={(items) => handleSizeGridConfirm(items)}
          stockByKey={sizeGridStock}
          sizeGroupNames={sizeGridGroupNames}
          allowAddColor={false}
          showMrp={purchaseShowMrp}
          isLoading={sizeGridLoading}
        />
      ) : (
        <SizeGridDialog
          open={showSizeGrid}
          onClose={() => { setShowSizeGrid(false); setSizeGridLoading(false); }}
          product={sizeGridProduct}
          variants={sizeGridVariants}
          onConfirm={handleSizeGridConfirm}
          showStock
          validateStock={false}
          title="Order Size-wise Qty"
          allowCustomSizes={false}
          allowAddColor={false}
          allowMultiColor
          isLoading={sizeGridLoading}
          sizeGroupNames={sizeGridGroupNames}
        />
      )}

      {printOrder && (
        <PrintPurchaseOrderDialog
          order={printOrder}
          onClose={() => {
            setPrintOrder(null);
            navigate('/purchase-orders');
          }}
        />
      )}

      {/* Create Supplier Dialog */}
      <Dialog open={openSupplierDialog} onOpenChange={setOpenSupplierDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Supplier</DialogTitle>
          </DialogHeader>
          <Form {...supplierForm}>
            <form onSubmit={supplierForm.handleSubmit(handleCreateSupplier)} className="space-y-4">
              <FormField
                control={supplierForm.control}
                name="supplier_name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Supplier Name *</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={supplierForm.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Phone</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={supplierForm.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <Input type="email" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={supplierForm.control}
                name="gst_number"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>GST Number</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={supplierForm.control}
                name="address"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Address</FormLabel>
                    <FormControl>
                      <Textarea {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setOpenSupplierDialog(false)}>
                  Cancel
                </Button>
                <Button type="submit">Save Supplier</Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
