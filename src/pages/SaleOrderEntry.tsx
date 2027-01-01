import { sizeGroupPartsById } from "@/lib/sizeGroupParts";
import { NO_BARCODE_SOURCE, isAutoBarcodeMode, readBarcodeMode } from "@/lib/noBarcodeMode";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { reportIfFails } from "@/lib/reportIfFails";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSettings, useProductFieldSettings } from "@/hooks/useSettings";
import { useCustomerSearch } from "@/hooks/useCustomerSearch";
import { supabase } from "@/integrations/supabase/client";
import {
  isMissingSaleOrderNumberRpc,
  isSaleOrderNumberConflict,
} from "@/utils/saleOrderNumber";
import { useOrganization } from "@/contexts/OrganizationContext";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BillQuickTabs } from "@/components/BillQuickTabs";
import { useWindowTabs } from "@/contexts/WindowTabsContext";
import { CalendarIcon, Plus, X, Save, ClipboardList, AlertTriangle, CheckCircle, Printer, ChevronDown, Loader2, ChevronLeft, FileText } from "lucide-react";
import { format } from "date-fns";
import { DEFAULT_UOM, UOMType } from "@/constants/uom";
import { cn, buildProductDisplayName } from "@/lib/utils";
import {
  buildProductTextOrFilter,
  compactProductToken,
  expandProductSearchTerms,
  matchesCompactProductSearch,
} from "@/utils/productSearch";
import { entryPageMainClass, entryPageSectionX, entryPageShellClass } from "@/lib/entryPageLayout";
import { useEntryViewportSync } from "@/hooks/useEntryViewportSync";
import { useEntryBillProductSearch } from "@/hooks/useEntryBillProductSearch";
import { EntryBillProductSearchBar } from "@/components/entry/EntryBillProductSearchBar";
import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";
import { SaleColourSizeMatrixDialog } from "@/components/sales-invoice/SaleColourSizeMatrixDialog";
import { ProductEntryDialogGate } from "@/components/ProductEntryDialogGate";
import { prefetchProductEntryDialog } from "@/lib/productEntryDialogLoad";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useToast } from "@/hooks/use-toast";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { mobileNumberError } from "@/utils/mobileNumberValidation";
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
import { Badge } from "@/components/ui/badge";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { SaleOrderPrint } from "@/components/SaleOrderPrint";
import { INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS } from "@/utils/thermalReceiptPrintDocument";
import { waitForPrintReady } from "@/utils/printReady";
import { isExplicitEntryOpen, useDraftSave, useResumeEntryOnReturn } from "@/hooks/useDraftSave";
import { useIndustrialMode } from "@/hooks/useIndustrialMode";

import { fetchCustomerProductPrice } from "@/hooks/useCustomerProductPrice";
import { pickLastPurchaseScanPrice, resolveSaleScanPriceSource } from "@/utils/saleScanPricePreference";
import { ProductHistoryDialog } from "@/components/ProductHistoryDialog";
import { QuickServiceProductDialog } from "@/components/QuickServiceProductDialog";
import { isSaleOrderAskQtyDialogEnabled, isSaleOrderMrpRowsEnabled, resolveGoodsQtyDialogDefaultPrice, saleGoodsQtyDialogOverride } from "@/utils/posGoodsAskQtyDialog";
import { isDecimalUOM } from "@/constants/uom";
import { mergeSizeColorVariantsForGrid } from "@/utils/mergeSizeColorVariantsForGrid";
import { useSizeGroups } from "@/lib/data/sizeGroups";
import type { SizeGroupDef } from "@/utils/stockSearchGrouping";
import { insertGeneratedProductVariant } from "@/utils/barcodeCollisionGuard";
import {
  isSaleOrderCustomGridVariant,
  planSaleOrderNewVariant,
} from "@/utils/saleOrderSizeGridNewVariant";
import {
  combineSaleOrderReservations,
  fetchOpenSaleOrderReservations,
  formatSaleOrderReservationTooltip,
} from "@/utils/saleOrderReservations";
import {
  type SaleOrderProductSearchGroup,
  variantSizeGroupResolver,
  type SaleOrderVariantSearchResult,
} from "@/utils/saleOrderProductSearch";
import { useActiveStaff } from "@/lib/data/employees";
import { saveDocumentWithLines } from "@/lib/data/replaceDocumentLines";

interface LineItem {
  id: string;
  productId: string;
  variantId: string;
  productName: string;
  size: string;
  barcode: string;
  orderQty: number;
  box: string;
  stockQty: number;
  mrp: number;
  salePrice: number;
  discountPercent: number;
  discountAmount: number;
  gstPercent: number;
  lineTotal: number;
  hsnCode?: string;
  color?: string;
  uom: string;
}

const SALE_ORDER_LINES_ORDER_KEY = "sale_order_lines_order";

const customerSchema = z.object({
  customer_name: z.string().trim().max(100).optional().or(z.literal("")),
  phone: z.string().trim().max(20).optional().or(z.literal("")).superRefine((value, ctx) => {
    const message = mobileNumberError(value, { required: false });
    if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, message });
  }),
  email: z.string().trim().email("Invalid email").max(255).optional().or(z.literal("")),
  address: z.string().trim().max(500).optional(),
  gst_number: z.string().trim().max(15).optional(),
});

export default function SaleOrderEntry() {
  const { toast } = useToast();
  const { currentOrganization } = useOrganization();
  const location = useLocation();
  const { orgNavigate: navigate } = useOrgNavigation();
  // × in the header (like Sale Bill): close this window and go to another open bill window
  // (Sale Bill / Sale Return / Purchase Bill), else the Sale Orders list. Typed order stays in its draft.
  const { activeWindow: orderActiveWindow, closeWindow: closeOrderTabWindow } = useWindowTabs();
  const queryClient = useQueryClient();
  const [orderDate, setOrderDate] = useState<Date>(new Date());
  const [expectedDelivery, setExpectedDelivery] = useState<Date>(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
  const [orderNumber, setOrderNumber] = useState<string>("");
  const [lineItems, setLineItems] = useState<LineItem[]>(
    Array(5).fill(null).map((_, i) => ({
      id: `row-${i}`,
      productId: '',
      variantId: '',
      productName: '',
      size: '',
      barcode: '',
      orderQty: 0,
      box: '',
      stockQty: 0,
      mrp: 0,
      salePrice: 0,
      discountPercent: 0,
      discountAmount: 0,
      gstPercent: 0,
      lineTotal: 0,
      uom: DEFAULT_UOM,
    }))
  );
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
  const [openCustomerDialog, setOpenCustomerDialog] = useState(false);
  const [termsConditions, setTermsConditions] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [shippingAddress, setShippingAddress] = useState<string>("");
  const [isSaving, setIsSaving] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [quotationId, setQuotationId] = useState<string | null>(null);
  // Industrial mode: the buyer's PO, copied onto the bill when the order is converted.
  const industrialMode = useIndustrialMode();
  const [customerPoNo, setCustomerPoNo] = useState("");
  const [customerPoDate, setCustomerPoDate] = useState("");
  /** The edited order came back with the step-6 columns (SQL has been run). */
  const [loadedHasPoColumns, setLoadedHasPoColumns] = useState(false);
  const [taxType, setTaxType] = useState<"exclusive" | "inclusive">("inclusive");
  const [printData, setPrintData] = useState<any>(null);
  const printRef = useRef<HTMLDivElement>(null);
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const tableEndRef = useRef<HTMLDivElement>(null);
  // Line order in the table (sort icon on the search row). Remembered on this computer.
  const [linesNewestFirst, setLinesNewestFirst] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SALE_ORDER_LINES_ORDER_KEY) !== "asc";
    } catch {
      return true;
    }
  });
  const changeLinesNewestFirst = useCallback((value: boolean) => {
    setLinesNewestFirst(value);
    try {
      localStorage.setItem(SALE_ORDER_LINES_ORDER_KEY, value ? "desc" : "asc");
    } catch {
      /* storage blocked: keep for this session only */
    }
  }, []);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const productSearchInputRef = useRef<HTMLInputElement>(null);
  const savingLockRef = useRef(false);
  // Settings → Sale "Ask quantity on Sale Order": product waiting in the Qty window.
  const [askQtyPending, setAskQtyPending] = useState<{ product: any; variant: any } | null>(null);
  const [showNotesSection, setShowNotesSection] = useState(false);
  const [salesman, setSalesman] = useState<string>("");
  const [invoiceFormat, setInvoiceFormat] = useState<"standard" | "wholesale-size-grouping">("standard");
  const [flatDiscountPercent, setFlatDiscountPercent] = useState<number>(0);
  const [flatDiscountAmount, setFlatDiscountAmount] = useState<number>(0);
  const [roundOff, setRoundOff] = useState<number>(0);
  const initialDraftCheckDone = useRef(false);

  // Size groups: the size window shows each colour's sizes split by size group (kids 8X10 /
  // 11X1 and adult 2X5 / 6X11 of one article are separate rows, size 8 kids ≠ size 8 adult).
  const { data: sizeGroupRows } = useSizeGroups();
  const shopSizeGroups = useMemo(() => (sizeGroupRows || []) as SizeGroupDef[], [sizeGroupRows]);
  const sizeGroupNames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const g of shopSizeGroups) if (g.group_name) names[g.id] = String(g.group_name);
    return names;
  }, [shopSizeGroups]);
  // Size groups split into parts (Settings → Product → Size Groups → Split): a table per part.
  const sizeGroupParts = useMemo(() => sizeGroupPartsById(sizeGroupRows as { id: string; parts?: unknown }[] | undefined), [sizeGroupRows]);

  // Size grid entry mode — Sale Order always supports grid/inline toggle (not gated by Sales Invoice setting).
  const [entryMode, setEntryMode] = useState<"grid" | "inline">("grid");
  const [entryModeInitialized, setEntryModeInitialized] = useState(false);
  const [showSizeGrid, setShowSizeGrid] = useState(false);
  const [sizeGridLoading, setSizeGridLoading] = useState(false);
  const [sizeGridProduct, setSizeGridProduct] = useState<any>(null);
  const [sizeGridVariants, setSizeGridVariants] = useState<any[]>([]);
  // Qty of each grid cell already pending on other open Sale Orders (info only).
  const [sizeGridReserved, setSizeGridReserved] = useState<Record<string, { qty: number; tooltip: string }>>({});
  // "+ Add Product": create the product master (0 stock) for items not yet purchased.
  const [showProductDialog, setShowProductDialog] = useState(false);

  const {
    searchInput,
    setSearchInput,
    barcodeInput,
    setBarcodeInput,
    openProductSearch,
    setOpenProductSearch,
    popoverSearchResults,
    productSearchGroups,
    isProductSearching,
    displayLimit,
    setDisplayLimit,
    displaySearchCount,
    resolveSearchSelection,
  } = useEntryBillProductSearch(currentOrganization?.id, entryMode);

  const barcodeScanner = useBarcodeScanner();
  const lastBarcodeInputTime = useRef(0);
  const processingBarcodeRef = useRef(false);
  
  
  // Product history dialog state
  const [historyProduct, setHistoryProduct] = useState<{ id: string; name: string } | null>(null);

  useEntryViewportSync();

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
  } = useDraftSave('sale_order');

  // Load draft data
  const loadDraftData = useCallback((data: any) => {
    if (!data) return;
    setOrderDate(data.orderDate ? new Date(data.orderDate) : new Date());
    setExpectedDelivery(data.expectedDelivery ? new Date(data.expectedDelivery) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
    setLineItems(data.lineItems || Array(5).fill(null).map((_, i) => ({
      id: `row-${i}`, productId: '', variantId: '', productName: '', size: '', barcode: '',
      orderQty: 0, box: '', stockQty: 0, mrp: 0, salePrice: 0, discountPercent: 0, discountAmount: 0, gstPercent: 0, lineTotal: 0, uom: DEFAULT_UOM,
    })));
    setSelectedCustomerId(data.selectedCustomerId || "");
    setSelectedCustomer(data.selectedCustomer || null);
    setTermsConditions(data.termsConditions || "");
    setNotes(data.notes || "");
    setShippingAddress(data.shippingAddress || "");
    setTaxType(data.taxType || "inclusive");
    setSalesman(data.salesman || "");
    setFlatDiscountPercent(data.flatDiscountPercent || 0);
    setFlatDiscountAmount(data.flatDiscountAmount || 0);
    setRoundOff(data.roundOff || 0);
    setCustomerPoNo(typeof data.customerPoNo === "string" ? data.customerPoNo : "");
    setCustomerPoDate(typeof data.customerPoDate === "string" ? data.customerPoDate : "");
    // Silent restore - no toast to avoid disturbing user
  }, [toast]);

  // Back on this page after switching window (Alt+W, tab, menu): the same unsaved bill again.
  useResumeEntryOnReturn(takeResumeCopy, loadDraftData, isExplicitEntryOpen(location.state, location.search));

  // Load draft automatically if navigated from dashboard with loadDraft flag
  useEffect(() => {
    if (location.state?.loadDraft && hasDraft && draftData && !initialDraftCheckDone.current) {
      initialDraftCheckDone.current = true;
      loadDraftData(draftData);
      reportIfFails(deleteDraft(), "clear the draft", { silent: true }); // Clear the draft from database after loading
    }
  }, [location.state?.loadDraft, hasDraft, draftData, loadDraftData, deleteDraft]);


  // Update current data for auto-save whenever form data changes
  useEffect(() => {
    const filledItems = lineItems.filter(item => item.productId !== '');
    if (!editingOrderId && filledItems.length > 0) {
      updateCurrentData({
        orderDate: orderDate.toISOString(),
        expectedDelivery: expectedDelivery.toISOString(),
        lineItems,
        selectedCustomerId,
        selectedCustomer,
        termsConditions,
        notes,
        shippingAddress,
        taxType,
        salesman,
        flatDiscountPercent,
        flatDiscountAmount,
        roundOff,
        customerPoNo,
        customerPoDate,
      });
    } else if (!editingOrderId) {
      // Every line removed: nothing to keep, so leaving the page must not bring an old bill back.
      updateCurrentData(null);
    }
  }, [orderDate, expectedDelivery, lineItems, selectedCustomerId, selectedCustomer, termsConditions, notes, shippingAddress, taxType, salesman, flatDiscountPercent, flatDiscountAmount, roundOff, customerPoNo, customerPoDate, editingOrderId, updateCurrentData]);

  // Start auto-save when not in edit mode.
  // The draft is saved on unmount by useDraftSave from the latest updateCurrentData
  // value. This effect used to depend on every form field and call saveDraft in its
  // cleanup, which wrote to the drafts table on each change while typing and kept
  // restarting the auto-save timer.
  useEffect(() => {
    if (!editingOrderId && !location.state?.editOrderId) {
      startAutoSave();
    }
    return () => {
      stopAutoSave();
    };
  }, [editingOrderId, startAutoSave, stopAutoSave, location.state?.editOrderId]);

  // Fetch settings for print (centralized, cached 5min)
  const { data: settings } = useSettings();
  // Read through a ref: the barcode scan callback can hold an older render's add function.
  const askQtyOnRef = useRef(false);
  askQtyOnRef.current = isSaleOrderAskQtyDialogEnabled(
    settings?.sale_settings as { sale_order_ask_qty_dialog?: boolean } | null | undefined,
  );
  const mrpRowsOn = isSaleOrderMrpRowsEnabled(
    settings?.sale_settings as { sale_order_mrp_rows?: boolean } | null | undefined,
  );
  const productFieldSettings = useProductFieldSettings();
  const showHsnCol = productFieldSettings.hsn_code?.enabled !== false;
  const showColorCol = productFieldSettings.color?.enabled !== false;
  const hsnColLabel = productFieldSettings.hsn_code?.label?.trim() || "HSN";
  const colorColLabel = productFieldSettings.color?.label?.trim() || "Color";

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `SaleOrder_${orderNumber}`,
    pageStyle: `@page { size: A4 portrait; margin: 10mm; }
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}`,
    onBeforePrint: () =>
      new Promise<void>((resolve) => {
        waitForPrintReady(printRef, resolve, { maxWait: 8000 });
      }),
  });

  const customerForm = useForm<z.infer<typeof customerSchema>>({
    resolver: zodResolver(customerSchema),
    defaultValues: { customer_name: "", phone: "", email: "", address: "", gst_number: "" },
  });

  // Preview next SO number (peek does not consume the sequence; save allocates).
  useEffect(() => {
    const generateOrderNumber = async () => {
      if (!currentOrganization?.id || editingOrderId) return;
      // Opening an order for edit: its own number is set from the order. A peek here
      // was a wasted call that could land late and overwrite that number.
      if (location.state?.orderData) return;
      try {
        const { data, error } = await supabase.rpc('peek_sale_order_number', {
          p_organization_id: currentOrganization.id
        });
        if (!error && data) {
          setOrderNumber(data);
          return;
        }
        if (error && !isMissingSaleOrderNumberRpc(error)) throw error;
        const { data: fallback, error: fallbackError } = await supabase.rpc(
          'generate_sale_order_number',
          { p_organization_id: currentOrganization.id },
        );
        if (fallbackError) throw fallbackError;
        setOrderNumber(fallback);
      } catch (error) {
        console.error('Error generating order number:', error);
      }
    };
    reportIfFails(generateOrderNumber(), "get the next order number", { silent: true });
  }, [currentOrganization?.id, editingOrderId, location.state?.orderData]);

  // Server-side customer search (replaces fetch-all loop)
  const [customerSearchInput, setCustomerSearchInput] = useState("");
  const [openCustomerSearch, setOpenCustomerSearch] = useState(false);
  const { filteredCustomers, isLoading: isCustomersLoading } = useCustomerSearch(customerSearchInput, {
    enabled: openCustomerSearch,
  });

  // Stock / colour / UOM for just the variants on an order being loaded (edit or
  // from quotation). Replaces the old whole-catalogue load, which timed out for
  // orgs with large product lists and showed "Taking too long to load".
  const fetchVariantInfoForLines = async (variantIds: string[]) => {
    const ids = [...new Set(variantIds.filter(Boolean))];
    const map = new Map<string, any>();
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
    // Chunks are independent: fetch them together instead of one after another.
    const results = await Promise.all(
      chunks.map((chunk) =>
        supabase
          .from('product_variants')
          .select('id, stock_qty, color, products(color, uom)')
          .in('id', chunk),
      ),
    );
    results.forEach(({ data }) => (data || []).forEach((v: any) => map.set(v.id, v)));
    return map;
  };

  // Initialize entry mode from org settings (default: size grid for multi-size entry).
  useEffect(() => {
    if (settings && !entryModeInitialized) {
      const saleSettings = settings.sale_settings as any;
      setEntryMode(saleSettings?.defaultEntryMode === "inline" ? "inline" : "grid");
      setEntryModeInitialized(true);
    }
  }, [settings, entryModeInitialized]);

  // Fetch employees for Salesman dropdown
  const { data: employeesData } = useActiveStaff();

  // Load from quotation or edit
  useEffect(() => {
    let cancelled = false;
    const state = location.state;
    
    if (state?.fromQuotation && state?.quotationData) {
      const q = state.quotationData;
      setQuotationId(q.id);
      setSelectedCustomerId(q.customer_id || "");
      setTaxType(q.tax_type || "inclusive");
      setTermsConditions(q.terms_conditions || "");
      setNotes(q.notes || "");
      setShippingAddress(q.shipping_address || "");
      
      if (q.customer_id) {
        setSelectedCustomer({
          id: q.customer_id,
          customer_name: q.customer_name,
          phone: q.customer_phone,
          email: q.customer_email,
          address: q.customer_address,
        });
      }
      
      // Load items from quotation
      if (q.quotation_items?.length > 0) {
        void fetchVariantInfoForLines(q.quotation_items.map((item: any) => item.variant_id)).then((variantInfo) => {
        if (cancelled) return;
        const items = q.quotation_items.map((item: any, i: number) => {
          // Find stock qty for this variant
          const variant = variantInfo.get(item.variant_id);
          const product = variant?.products;
          
           return {
             id: `row-${i}`,
             productId: item.product_id,
             variantId: item.variant_id,
             productName: item.product_name,
             size: item.size,
             barcode: item.barcode || '',
             orderQty: item.quantity,
             stockQty: variant?.stock_qty || 0,
             mrp: item.mrp,
             salePrice: item.unit_price,
             discountPercent: item.discount_percent,
             discountAmount: 0,
             gstPercent: item.gst_percent,
             lineTotal: item.line_total,
             hsnCode: item.hsn_code || '',
             color: item.color || variant?.color || product?.color || '',
             uom: item.uom || product?.uom || DEFAULT_UOM,
           };
        });
        while (items.length < 5) {
          items.push({
            id: `row-${items.length}`,
            productId: '', variantId: '', productName: '', size: '', barcode: '',
            orderQty: 0, stockQty: 0, mrp: 0, salePrice: 0, discountPercent: 0, discountAmount: 0, gstPercent: 0, lineTotal: 0, hsnCode: '', uom: DEFAULT_UOM,
          });
        }
        setLineItems(items);
        });
      }
      
      // Update quotation status to confirmed
      supabase.from('quotations').update({ status: 'confirmed' }).eq('id', q.id);
    } else if (state?.orderData) {
      const o = state.orderData;
      setEditingOrderId(o.id);
      setOrderNumber(o.order_number);
      setOrderDate(new Date(o.order_date));
      setExpectedDelivery(o.expected_delivery_date ? new Date(o.expected_delivery_date) : new Date());
      setSelectedCustomerId(o.customer_id || "");
      setQuotationId(o.quotation_id);
      setTaxType(o.tax_type || "inclusive");
      setTermsConditions(o.terms_conditions || "");
      setNotes(o.notes || "");
      setShippingAddress(o.shipping_address || "");
      setSalesman(o.salesman || "");
      setLoadedHasPoColumns("customer_po_no" in o && "customer_po_date" in o);
      setCustomerPoNo(typeof o.customer_po_no === "string" ? o.customer_po_no : "");
      setCustomerPoDate(typeof o.customer_po_date === "string" ? o.customer_po_date.slice(0, 10) : "");
      
      if (o.customer_id) {
        setSelectedCustomer({
          id: o.customer_id,
          customer_name: o.customer_name,
          phone: o.customer_phone,
          email: o.customer_email,
          address: o.customer_address,
        });
      }
      
      if (o.sale_order_items?.length > 0) {
        void fetchVariantInfoForLines(o.sale_order_items.map((item: any) => item.variant_id)).then((variantInfo) => {
        if (cancelled) return;
        const items = o.sale_order_items.map((item: any, i: number) => {
          const variant = variantInfo.get(item.variant_id);
          const product = variant?.products;
          
           return {
             id: `row-${i}`,
             productId: item.product_id,
             variantId: item.variant_id,
             productName: item.product_name,
             size: item.size,
             barcode: item.barcode || '',
             orderQty: item.order_qty,
             stockQty: variant?.stock_qty || 0,
             mrp: item.mrp,
             salePrice: item.unit_price,
             discountPercent: item.discount_percent,
             discountAmount: 0,
             gstPercent: item.gst_percent,
             lineTotal: item.line_total,
             hsnCode: item.hsn_code || '',
             color: item.color || variant?.color || product?.color || '',
             uom: item.uom || product?.uom || DEFAULT_UOM,
           };
        });
        while (items.length < 5) {
          items.push({
            id: `row-${items.length}`,
            productId: '', variantId: '', productName: '', size: '', barcode: '',
            orderQty: 0, stockQty: 0, mrp: 0, salePrice: 0, discountPercent: 0, discountAmount: 0, gstPercent: 0, lineTotal: 0, hsnCode: '', uom: DEFAULT_UOM,
          });
        }
        setLineItems(items);
        });
      }
    }
    return () => {
      cancelled = true;
    };
  }, [location.state]);

  useEffect(() => {
    if (lineItems.length > 0) {
      setLineItems(prev => prev.map(item => calculateLineTotal(item)));
    }
  }, [taxType]);

  // Open size grid — fetch all variants (merged product ids = all MRP rows for same name).
  const openSizeGridForProductGroup = useCallback(async (
    productIds: string[],
    selectedSalePrice?: number,
  ) => {
    if (!currentOrganization?.id || productIds.length === 0) return;

    const primaryProductId = productIds[0];
    setSizeGridProduct({ id: primaryProductId, product_name: "Loading…" });
    setSizeGridVariants([]);
    setSizeGridReserved({});
    setSizeGridLoading(true);
    setShowSizeGrid(true);
    setOpenProductSearch(false);
    setSearchInput("");

    const { data: productRow, error: productError } = await supabase
      .from("products")
      .select("id, product_name, brand, category, style, color, hsn_code, gst_per, uom, size_group_id")
      .eq("id", primaryProductId)
      .eq("organization_id", currentOrganization.id)
      .maybeSingle();

    if (productError || !productRow) {
      setShowSizeGrid(false);
      setSizeGridLoading(false);
      toast({
        title: "Product not found",
        variant: "destructive",
      });
      return;
    }

    // Search groups several products (e.g. "0667109 WOMENS CML" + "... KHK") into one
    // row; load each one's colour so the grid doesn't show them all as the first colour.
    const { data: groupProducts } = productIds.length > 1
      ? await supabase
          .from("products")
          .select("id, product_name, color, size_group_id")
          .in("id", productIds)
          .eq("organization_id", currentOrganization.id)
      : { data: [productRow] };

    const { data, error } = await supabase
      .from("product_variants")
      .select("id, size, color, barcode, sale_price, mrp, pur_price, stock_qty, active, product_id")
      .in("product_id", productIds)
      .eq("organization_id", currentOrganization.id)
      .eq("active", true)
      .is("deleted_at", null);

    if (error || !data?.length) {
      setShowSizeGrid(false);
      setSizeGridLoading(false);
      toast({
        title: "No variants found",
        description: "This product has no active variants.",
        variant: "destructive",
      });
      return;
    }

    const cartQtyByVariant = new Map<string, number>();
    for (const item of lineItems) {
      if (item.variantId) {
        cartQtyByVariant.set(
          item.variantId,
          (cartQtyByVariant.get(item.variantId) || 0) + item.orderQty,
        );
      }
    }

    // Size group of each row: the product's own group, or the shop group a size of another group
    // belongs to (BINGO VELCRO 8X10 also holding 2-5 and 11 → 2X5 / 11X1).
    const ownGroup = new Map<string, string | null>(
      ((groupProducts || [productRow]) as Array<{ id: string; size_group_id?: string | null }>).map((p) => [
        p.id,
        p.size_group_id ?? null,
      ]),
    );
    const sizeGroupOf = variantSizeGroupResolver(data, ownGroup, shopSizeGroups);
    const mergedVariants = mergeSizeColorVariantsForGrid(data, {
      selectedSalePrice,
      cartQtyByVariant,
      defaultColor: productRow.color || "",
      products: groupProducts || [productRow],
      sizeGroupOf: (v) => (v.product_id ? sizeGroupOf({ product_id: v.product_id, size: v.size }) : null),
    });
    setSizeGridProduct(productRow);
    setSizeGridVariants(mergedVariants);
    setSizeGridLoading(false);

    // "Reserved" tag: same variant (size + colour) pending on other open Sale Orders.
    // Loaded after the grid shows so it never slows entry; a failure just hides the tag.
    try {
      const reservations = await fetchOpenSaleOrderReservations(
        currentOrganization.id,
        data.map((v) => v.id),
        editingOrderId,
      );
      const reservedByCell: Record<string, { qty: number; tooltip: string }> = {};
      for (const cell of mergedVariants) {
        const combined = combineSaleOrderReservations(cell.variant_ids, reservations);
        if (combined) {
          reservedByCell[cell.id] = { qty: combined.qty, tooltip: formatSaleOrderReservationTooltip(combined) };
        }
      }
      setSizeGridReserved(reservedByCell);
    } catch (reservationError) {
      console.warn("Sale Order reservations lookup failed:", reservationError);
    }
  }, [currentOrganization?.id, editingOrderId, lineItems, toast, setOpenProductSearch, setSearchInput, shopSizeGroups]);

  const openAddProductDialog = useCallback(() => {
    prefetchProductEntryDialog();
    setOpenProductSearch(false);
    setShowProductDialog(true);
  }, [setOpenProductSearch]);

  // New master created with 0 stock — open its size grid so the ordered qty can be entered.
  const handleProductCreated = useCallback((product: { id: string; product_name: string }) => {
    setShowProductDialog(false);
    toast({
      title: "Product Created",
      description: `${product.product_name} created with 0 stock. Enter order quantities in the size grid.`,
    });
    void openSizeGridForProductGroup([product.id]);
  }, [openSizeGridForProductGroup, toast]);

  // Handle size grid confirmation. A typed size or colour is created as a
  // zero-stock variant first so the order line has a real sku.
  const handleSizeGridConfirm = async (
    items: Array<{ variant: any; qty: number }>,
    newColor?: string,
  ) => {
    const product = sizeGridProduct;
    const orgId = currentOrganization?.id;
    if (!product || !orgId) return;

    const autoBarcode = isAutoBarcodeMode(readBarcodeMode(settings as never));
    const resolved: Array<{ variant: any; qty: number }> = [];

    for (const item of items) {
      if (item.qty <= 0) continue;
      if (!isSaleOrderCustomGridVariant(item.variant)) {
        resolved.push(item);
        continue;
      }

      const plan = planSaleOrderNewVariant({
        size: item.variant.size,
        color: newColor || item.variant.color || product.color || "",
        fallbackProductId: product.id,
        fallbackProductName: product.product_name,
        existingVariants: sizeGridVariants,
        // Rate typed in the size window (or the size group's rate) goes on the new size.
        enteredSalePrice: Number(item.variant.sale_price) || null,
        enteredMrp: Number(item.variant.mrp) || null,
      });
      if (!plan) {
        toast({
          title: "Size required",
          description: "Enter a size name before adding it to the order.",
          variant: "destructive",
        });
        continue;
      }

      try {
        let skuId = "";
        let barcode = "";
        const row = {
          product_id: plan.productId,
          organization_id: orgId,
          size: plan.size,
          color: plan.color,
          pur_price: plan.purPrice,
          sale_price: plan.salePrice,
          mrp: plan.mrp,
          stock_qty: 0,
          active: true,
        };
        if (autoBarcode) {
          const { data: generated, error: barcodeError } = await supabase.rpc("generate_next_barcode", {
            p_organization_id: orgId,
          });
          if (barcodeError) throw barcodeError;
          const created = await insertGeneratedProductVariant<{ id: string }>({
            ...row,
            barcode: String(generated ?? ""),
            barcode_source: "generated",
          });
          skuId = created.data.id;
          barcode = created.barcode;
        } else {
          const { data: created, error: createError } = await supabase
            .from("product_variants")
            // No-barcode (wholesale) shop: mark the row so Purchase keeps using it.
            .insert({
              ...row,
              barcode: "",
              ...(readBarcodeMode(settings as never) === "none" ? { barcode_source: NO_BARCODE_SOURCE } : {}),
            })
            .select("id")
            .single();
          if (createError) throw createError;
          skuId = created.id;
        }

        resolved.push({
          qty: item.qty,
          variant: {
            ...item.variant,
            id: skuId,
            product_id: plan.productId,
            product_name: plan.productName,
            size: plan.size,
            color: plan.color || "",
            barcode,
            sale_price: plan.salePrice,
            mrp: plan.mrp,
            stock_qty: 0,
            isCustomSize: false,
          },
        });
        toast({
          title: newColor || !sizeGridVariants.some((v) => String(v.color || "").toLowerCase() === String(plan.color || "").toLowerCase())
            ? "Colour added"
            : "Size added",
          description: plan.color
            ? `${plan.size} / ${plan.color} added with 0 stock`
            : `${plan.size} added with 0 stock`,
        });
      } catch (error: any) {
        console.error("Sale order size grid variant create failed:", error);
        toast({
          title: "Could not add size",
          description: error?.message || "The new size was not created.",
          variant: "destructive",
        });
      }
    }

    // Build all changes first, then update state once
    let updatedItems = [...lineItems];
    let addedCount = 0;

    for (const { variant, qty } of resolved) {
      const existingIndex = updatedItems.findIndex(item => item.variantId === variant.id && item.productId !== '');
      
      if (existingIndex >= 0) {
        updatedItems[existingIndex].orderQty += qty;
        updatedItems[existingIndex] = calculateLineTotal(updatedItems[existingIndex]);
        addedCount++;
      } else {
        const emptyRowIndex = updatedItems.findIndex(item => item.productId === '');
        const newItem: LineItem = calculateLineTotal({
          id: emptyRowIndex >= 0 ? updatedItems[emptyRowIndex].id : `row-${updatedItems.length}`,
          productId: variant.product_id || product.id,
          variantId: variant.id,
          productName: buildProductDisplayName({ ...product, product_name: variant.product_name || product.product_name }),
          size: variant.size,
          barcode: variant.barcode || '',
          orderQty: qty,
          box: '',
          stockQty: variant.stock_qty || 0,
          mrp: variant.mrp || variant.sale_price || 0,
          salePrice: variant.sale_price || 0,
          discountPercent: 0,
          discountAmount: 0,
          gstPercent: product.gst_per || 0,
          lineTotal: 0,
          hsnCode: product.hsn_code || '',
          color: variant.color || product.color || '',
          uom: product.uom || DEFAULT_UOM,
        });
        
        if (emptyRowIndex >= 0) {
          updatedItems[emptyRowIndex] = newItem;
        } else {
          updatedItems = [...updatedItems, newItem];
        }
        addedCount++;
      }
    }
    
    // Update state once with all changes
    setLineItems(updatedItems);
    
    if (addedCount > 0) {
      toast({ title: "Products Added", description: `${addedCount} line(s) added to order` });
    }
    setSearchInput("");
    setOpenProductSearch(false);
    setTimeout(() => tableEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
  };

  const addProductToOrder = async (
    product: any,
    variant: any,
    overridePrice?: { sale_price: number; mrp: number },
    options?: { skipSizeGrid?: boolean; quantity?: number; skipQtyDialog?: boolean },
  ) => {
    if (entryMode === "grid" && !options?.skipSizeGrid) {
      await openSizeGridForProductGroup([product.id], variant?.sale_price);
      return;
    }

    // Settings → Sale "Ask quantity on Sale Order": Qty window (same as Sale Bill) first.
    if (!overridePrice && !options?.skipQtyDialog && options?.quantity == null && askQtyOnRef.current) {
      setAskQtyPending({ product, variant });
      setOpenProductSearch(false);
      setSearchInput("");
      return;
    }
    const addQty = options?.quantity != null && options.quantity > 0 ? options.quantity : 1;

    const existingIndex = lineItems.findIndex(item => item.variantId === variant.id && item.productId !== '');
    
    if (existingIndex >= 0) {
      const updatedItems = [...lineItems];
      updatedItems[existingIndex].orderQty += addQty;
      if (overridePrice) {
        updatedItems[existingIndex].salePrice = overridePrice.sale_price;
        updatedItems[existingIndex].mrp = overridePrice.mrp;
      }
      updatedItems[existingIndex] = calculateLineTotal(updatedItems[existingIndex]);
      setLineItems(updatedItems);
    } else {
      // Check for price differences before adding (for new items only)
      const masterSalePrice = parseFloat(variant.sale_price || 0);
      const masterMrp = variant.mrp ? parseFloat(variant.mrp) : masterSalePrice;
      const lastPurchaseSalePrice = variant.last_purchase_sale_price ? parseFloat(variant.last_purchase_sale_price) : null;
      const lastPurchaseMrp = variant.last_purchase_mrp ? parseFloat(variant.last_purchase_mrp) : null;
      
      // Check for customer-specific pricing (only if enabled in settings)
      let customerPrice = null;
      const isCustomerPriceMemoryEnabled = (settings?.sale_settings as any)?.enable_customer_price_memory ?? false;
      if (isCustomerPriceMemoryEnabled && selectedCustomerId && currentOrganization?.id) {
        const custPrice = await fetchCustomerProductPrice(
          currentOrganization.id,
          selectedCustomerId,
          variant.id
        );
        if (custPrice && custPrice.lastSalePrice !== masterSalePrice) {
          customerPrice = {
            sale_price: custPrice.lastSalePrice,
            mrp: custPrice.lastMrp,
            date: custPrice.lastSaleDate,
            customerName: selectedCustomer?.customer_name,
          };
        }
      }
      
      // Auto-apply customer price if available (no dialog)
      // Sale Price = customer's last sale price, MRP = actual product MRP
      if (!overridePrice && customerPrice !== null) {
        overridePrice = {
          sale_price: customerPrice.sale_price,  // Use customer's last sale price (e.g., ₹54)
          mrp: masterMrp,                        // MRP = actual product MRP (unchanged)
        };
      }

      if (!overridePrice) {
        const scanPriceSource = resolveSaleScanPriceSource({
          orgSlug: currentOrganization?.slug,
          askPriceOnScan: (settings?.sale_settings as any)?.ask_price_on_scan ?? true,
          autoUseLastPurchasePrice: (settings?.sale_settings as any)?.auto_use_last_purchase_price,
        });
        if (scanPriceSource === "last_purchase") {
          overridePrice =
            pickLastPurchaseScanPrice({
              masterSalePrice,
              masterMrp,
              lastPurchaseSalePrice,
              lastPurchaseMrp,
            }) ?? undefined;
        }
      }
      
      // Use override price or master price
      const salePrice = overridePrice?.sale_price ?? masterSalePrice;
      const mrpToUse = overridePrice?.mrp ?? masterMrp;
      
      const emptyRowIndex = lineItems.findIndex(item => item.productId === '');
      if (emptyRowIndex === -1) {
        const newRow: LineItem = calculateLineTotal({
          id: `row-${lineItems.length}`,
          productId: product.id,
          variantId: variant.id,
           productName: buildProductDisplayName(product),
          size: variant.size,
          barcode: variant.barcode || '',
          orderQty: addQty,
          box: '',
          stockQty: variant.stock_qty || 0,
          mrp: mrpToUse,
          salePrice: salePrice,
          discountPercent: 0,
          discountAmount: 0,
          gstPercent: product.gst_per || 0,
          lineTotal: 0,
          hsnCode: product.hsn_code || '',
          color: variant.color || product.color || '',
          uom: product.uom || DEFAULT_UOM,
        });
        setLineItems(prev => [...prev, newRow]);
      } else {
        const updatedItems = [...lineItems];
        updatedItems[emptyRowIndex] = calculateLineTotal({
          id: updatedItems[emptyRowIndex].id,
          productId: product.id,
          variantId: variant.id,
          productName: buildProductDisplayName(product),
          size: variant.size,
          barcode: variant.barcode || '',
          orderQty: addQty,
          box: '',
          stockQty: variant.stock_qty || 0,
          mrp: mrpToUse,
          salePrice: salePrice,
          discountPercent: 0,
          discountAmount: 0,
          gstPercent: product.gst_per || 0,
          lineTotal: 0,
          hsnCode: product.hsn_code || '',
          color: variant.color || product.color || '',
          uom: product.uom || DEFAULT_UOM,
        });
        setLineItems(updatedItems);
      }
    }
    
    setOpenProductSearch(false);
    setSearchInput("");
    toast({ title: "Product Added", description: `${product.product_name} (${variant.size}) added` });
    setTimeout(() => tableEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
  };


  const calculateLineTotal = (item: LineItem): LineItem => {
    const baseAmount = item.salePrice * item.orderQty;
    const discountAmount = item.discountPercent > 0 
      ? (baseAmount * item.discountPercent) / 100 
      : item.discountAmount;
    const amountAfterDiscount = baseAmount - discountAmount;
    
    let lineTotal: number;
    if (taxType === "inclusive") {
      lineTotal = amountAfterDiscount;
    } else {
      const gstAmount = (amountAfterDiscount * item.gstPercent) / 100;
      lineTotal = amountAfterDiscount + gstAmount;
    }
    
    return { ...item, discountAmount, lineTotal };
  };

  const updateQuantity = (id: string, orderQty: number) => {
    if (orderQty < 1) return;
    setLineItems(prev => prev.map(item => 
      item.id === id ? calculateLineTotal({ ...item, orderQty }) : item
    ));
  };

  const updateDiscountPercent = (id: string, discountPercent: number) => {
    setLineItems(prev => prev.map(item => 
      item.id === id ? calculateLineTotal({ ...item, discountPercent, discountAmount: 0 }) : item
    ));
  };

  const updateMrp = (id: string, mrp: number) => {
    setLineItems(prev => prev.map(item => 
      item.id === id ? { ...item, mrp } : item
    ));
  };

  const updateSalePrice = (id: string, salePrice: number) => {
    setLineItems(prev => prev.map(item => 
      item.id === id ? calculateLineTotal({ ...item, salePrice }) : item
    ));
  };

  const updateGstPercent = (id: string, gstPercent: number) => {
    setLineItems(prev => prev.map(item => 
      item.id === id ? calculateLineTotal({ ...item, gstPercent }) : item
    ));
  };

  const removeItem = (id: string) => {
    setLineItems(prev => prev.map(item => 
      item.id === id ? {
        ...item, productId: '', variantId: '', productName: '', size: '', barcode: '',
        orderQty: 0, stockQty: 0, mrp: 0, salePrice: 0, discountPercent: 0, discountAmount: 0, gstPercent: 0, lineTotal: 0, uom: DEFAULT_UOM,
      } : item
    ));
  };

  const handleCreateCustomer = async (values: z.infer<typeof customerSchema>) => {
    try {
      if (!currentOrganization?.id) throw new Error("No organization selected");
      
      const { createOrGetCustomer } = await import("@/utils/customerUtils");
      
      const result = await createOrGetCustomer({
        customer_name: values.customer_name,
        phone: values.phone,
        email: values.email,
        address: values.address,
        gst_number: values.gst_number,
        organization_id: currentOrganization.id,
      });
      
      setSelectedCustomerId(result.customer.id);
      setSelectedCustomer(result.customer);
      customerForm.reset();
      setOpenCustomerDialog(false);
      
      toast({ title: "Customer Created", description: `${result.customer.customer_name} has been added` });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    }
  };

  // Calculate totals
  const filledItems = lineItems.filter(item => item.productId !== '');
  const grossAmount = filledItems.reduce((sum, item) => sum + (item.salePrice * item.orderQty), 0);
  const totalLineDiscount = filledItems.reduce((sum, item) => sum + item.discountAmount, 0);
  const amountAfterLineDiscount = grossAmount - totalLineDiscount;
  
  // Flat discount calculation
  const calculatedFlatDiscount = flatDiscountPercent > 0 
    ? (amountAfterLineDiscount * flatDiscountPercent) / 100 
    : flatDiscountAmount;
  const amountAfterFlatDiscount = amountAfterLineDiscount - calculatedFlatDiscount;
  
  const totalGST = taxType === "exclusive" 
    ? filledItems.reduce((sum, item) => sum + ((item.salePrice * item.orderQty - item.discountAmount) * item.gstPercent / 100), 0)
    : 0;
  const subtotal = amountAfterFlatDiscount + totalGST;
  const netAmount = subtotal + roundOff;
  const totalDiscount = totalLineDiscount + calculatedFlatDiscount;

  // Items on this order that are also pending on other open Sale Orders (exact
  // variant = same product, size and colour). Info only: booking is never blocked.
  const lineVariantIdsKey = useMemo(
    () =>
      Array.from(new Set(lineItems.filter((item) => item.productId && item.variantId).map((item) => item.variantId)))
        .sort()
        .join(","),
    [lineItems],
  );
  const { data: lineReservations } = useQuery({
    queryKey: ["sale-order-reservations", currentOrganization?.id, lineVariantIdsKey, editingOrderId],
    queryFn: () =>
      fetchOpenSaleOrderReservations(
        currentOrganization!.id,
        lineVariantIdsKey.split(","),
        editingOrderId,
      ),
    enabled: !!currentOrganization?.id && lineVariantIdsKey.length > 0,
    staleTime: 30_000,
  });

  const getStockDifference = (item: LineItem) => {
    if (!item.productId) return null;
    const diff = item.stockQty - item.orderQty;
    if (diff >= 0) return { color: 'text-green-600', icon: CheckCircle, text: `+${diff} available` };
    return { color: 'text-primary', icon: AlertTriangle, text: `${diff} short` };
  };

  const selectProductSearchGroup = (group: SaleOrderProductSearchGroup) => {
    void openSizeGridForProductGroup(
      group.productIds,
      group.representative.sale_price,
    );
  };

  const addProductFromSearchResult = async (
    result: SaleOrderVariantSearchResult,
    options?: { skipSizeGrid?: boolean; quantity?: number; skipQtyDialog?: boolean },
  ) => {
    const fallbackProduct = {
      id: result.product_id,
      product_name: result.product_name,
      brand: result.brand,
      category: result.category,
      style: result.style,
      color: result.color,
      gst_per: result.gst_per,
      hsn_code: result.hsn_code,
      uom: result.uom || DEFAULT_UOM,
      product_variants: [
        {
          id: result.id,
          size: result.size,
          sale_price: result.sale_price,
          mrp: result.mrp,
          barcode: result.barcode,
          stock_qty: result.stock_qty,
          color: result.color,
        },
      ],
    };
    await addProductToOrder(fallbackProduct, fallbackProduct.product_variants[0], undefined, options);
  };

  const selectSearchResult = (result: SaleOrderVariantSearchResult) => {
    resolveSearchSelection(result, searchInput, {
      onOpenSizeGrid: (productIds, salePrice) => {
        void openSizeGridForProductGroup(productIds, salePrice);
      },
      onAddVariant: (r, opts) => {
        void addProductFromSearchResult(r, opts);
      },
    });
  };

  const searchAndAddByBarcode = useCallback(async (searchTerm: string) => {
    const trimmed = searchTerm.trim();
    if (!trimmed || !currentOrganization?.id) return;
    if (processingBarcodeRef.current) return;

    processingBarcodeRef.current = true;
    barcodeScanner.markSubmitted(trimmed);
    barcodeScanner.cancelAutoSubmit();

    try {
      const { data: dbVariant, error: dbError } = await supabase
        .from("product_variants")
        .select(`
          id, barcode, size, color, stock_qty, sale_price, mrp, product_id,
          products!inner(
            id, product_name, brand, category, style, color, hsn_code, gst_per,
            organization_id, status, deleted_at, uom
          )
        `)
        .eq("organization_id", currentOrganization.id)
        .eq("barcode", trimmed)
        .is("deleted_at", null)
        .eq("products.organization_id", currentOrganization.id)
        .eq("products.status", "active")
        .is("products.deleted_at", null)
        .order("active", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (dbError) {
        console.error("Barcode lookup failed:", dbError);
        toast({ title: "Search failed", variant: "destructive" });
        return;
      }

      if (!dbVariant?.products) {
        toast({
          title: "Product not found",
          description: `No product for barcode "${trimmed}"`,
          variant: "destructive",
        });
        return;
      }

      const p = dbVariant.products as any;
      const result: SaleOrderVariantSearchResult = {
        id: dbVariant.id,
        product_id: dbVariant.product_id,
        size: dbVariant.size,
        sale_price: dbVariant.sale_price || 0,
        mrp: dbVariant.mrp || dbVariant.sale_price || 0,
        barcode: dbVariant.barcode || "",
        stock_qty: dbVariant.stock_qty || 0,
        product_name: p.product_name,
        brand: p.brand || "",
        category: p.category || "",
        color: dbVariant.color || p.color || "",
        style: p.style || "",
        gst_per: p.gst_per || 0,
        hsn_code: p.hsn_code || "",
        uom: p.uom || DEFAULT_UOM,
      };

      await addProductFromSearchResult(result, { skipSizeGrid: true });
      setBarcodeInput("");
    } finally {
      setTimeout(() => {
        processingBarcodeRef.current = false;
      }, 150);
    }
  }, [currentOrganization?.id, barcodeScanner, toast, setBarcodeInput]);

  const handleBarcodeValueChange = (value: string) => {
    setBarcodeInput(value);
    const now = Date.now();
    const timeSinceLastKeystroke = now - lastBarcodeInputTime.current;
    barcodeScanner.recordKeystroke();
    lastBarcodeInputTime.current = now;

    const isScannerLike = barcodeScanner.detectScannerInput(value, timeSinceLastKeystroke);
    if (isScannerLike || (value.length >= 4 && timeSinceLastKeystroke < 50)) {
      barcodeScanner.scheduleAutoSubmit(value, (val) => {
        void searchAndAddByBarcode(val);
        setBarcodeInput("");
        barcodeScanner.reset();
      });
    }
  };

  const handleBarcodeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      const rawValue = e.currentTarget.value?.trim();
      if (!rawValue) return;
      e.preventDefault();
      barcodeScanner.cancelAutoSubmit();
      barcodeScanner.markSubmitted(rawValue);
      void searchAndAddByBarcode(rawValue);
      setBarcodeInput("");
      barcodeScanner.reset();
    }
  };

  const handleSaveOrder = async (): Promise<{ success: boolean; orderId?: string }> => {
    if (savingLockRef.current) {
      return { success: false };
    }

    // Capture items at save time to prevent race conditions
    const itemsToSave = lineItems.filter(item => item.productId !== '' && item.orderQty > 0);
    
    if (itemsToSave.length === 0) {
      toast({ title: "Error", description: "Add at least one item with quantity", variant: "destructive" });
      return { success: false };
    }

    savingLockRef.current = true;
    setIsSaving(true);
    try {
      let savedOrderNumber = orderNumber;

      // Regenerate at save time so concurrent tabs/users don't reuse a stale preview number
      if (!editingOrderId && currentOrganization?.id) {
        try {
          const { data: freshNum, error: numError } = await supabase.rpc('generate_sale_order_number', {
            p_organization_id: currentOrganization.id,
          });
          if (numError) throw numError;
          if (freshNum) {
            savedOrderNumber = freshNum;
            setOrderNumber(freshNum);
          }
        } catch (e) {
          console.warn('Failed to regenerate sale order number, using existing:', e);
        }
      }

      const orderData = {
        organization_id: currentOrganization?.id,
        order_number: savedOrderNumber,
        order_date: orderDate.toISOString(),
        expected_delivery_date: format(expectedDelivery, "yyyy-MM-dd"),
        customer_id: selectedCustomerId || null,
        customer_name: selectedCustomer?.customer_name || 'Walk in Customer',
        customer_phone: selectedCustomer?.phone || null,
        customer_email: selectedCustomer?.email || null,
        customer_address: selectedCustomer?.address || null,
        gross_amount: grossAmount,
        discount_amount: totalLineDiscount,
        flat_discount_percent: flatDiscountPercent,
        flat_discount_amount: calculatedFlatDiscount,
        gst_amount: totalGST,
        round_off: roundOff,
        net_amount: netAmount,
        status: 'pending',
        tax_type: taxType,
        quotation_id: quotationId,
        notes,
        terms_conditions: termsConditions,
        shipping_address: shippingAddress,
        salesman: salesman || null,
        invoice_format: invoiceFormat,
      };

      let orderId = editingOrderId;

      if (editingOrderId) {
        // Header and lines are saved together below (saveDocumentWithLines).
      } else {
        let insertError: any = null;
        for (let attempt = 0; attempt < 5; attempt++) {
          if (attempt > 0 && currentOrganization?.id) {
            const { data: freshNum } = await supabase.rpc('generate_sale_order_number', {
              p_organization_id: currentOrganization.id,
            });
            if (freshNum) {
              savedOrderNumber = freshNum;
              orderData.order_number = freshNum;
              setOrderNumber(freshNum);
            }
          }

          const { data, error } = await supabase
            .from('sale_orders')
            .insert([orderData])
            .select()
            .single();

          if (!error) {
            orderId = data.id;
            break;
          }

          insertError = error;
          if (!isSaleOrderNumberConflict(error)) throw error;
        }

        if (!orderId) throw insertError;
      }

      const orderItems = itemsToSave.map(item => ({
        order_id: orderId,
        product_id: item.productId,
        variant_id: item.variantId,
        product_name: item.productName,
        size: item.size,
        barcode: item.barcode,
        color: item.color || null,
        order_qty: item.orderQty,
        fulfilled_qty: 0,
        pending_qty: item.orderQty,
        unit_price: item.salePrice,
        mrp: item.mrp,
        discount_percent: item.discountPercent,
        gst_percent: item.gstPercent,
        line_total: item.lineTotal,
        hsn_code: item.hsnCode || null,
        uom: item.uom || DEFAULT_UOM,
      }));
      
      

      if (editingOrderId) {
        // Header + lines in one transaction (checked steps until the SQL is applied).
        await saveDocumentWithLines({
          kind: 'sale_order',
          organizationId: currentOrganization!.id,
          documentId: editingOrderId,
          header: orderData,
          rows: orderItems,
        });
      } else {
        const { error: itemsError } = await supabase
          .from('sale_order_items')
          .insert(orderItems);
        if (itemsError) throw itemsError;
      }

      // Industrial mode: buyer's PO, written on its own so a shop that has not
      // run the step-6 SQL still saves the order.
      if (industrialMode.enabled && orderId && (!editingOrderId || loadedHasPoColumns)) {
        const poNo = customerPoNo.trim().slice(0, 60);
        const { error: poError } = await supabase
          .from('sale_orders')
          .update({
            customer_po_no: poNo || null,
            customer_po_date: poNo && /^\d{4}-\d{2}-\d{2}$/.test(customerPoDate) ? customerPoDate : null,
          })
          .eq('id', orderId)
          .eq('organization_id', currentOrganization!.id);
        if (poError) {
          toast({
            variant: "destructive",
            title: "Customer PO not saved",
            description: "The order is saved. Run the Industrial mode step 6 SQL to keep the customer PO.",
          });
        }
      }

      // Auto-send WhatsApp sale order notification (does not block saving)
      if (selectedCustomer?.phone && currentOrganization?.id && !editingOrderId) {
        try {
          const { data: whatsappSettings } = await (supabase as any)
            .from('whatsapp_api_settings')
            .select('is_active, auto_send_sale_order, sale_order_template_name')
            .eq('organization_id', currentOrganization.id)
            .maybeSingle();

          if (whatsappSettings?.is_active && whatsappSettings?.auto_send_sale_order) {
            const companyName = (settings as any)?.business_name || currentOrganization.name || 'Our Company';
            const contactNumber = (settings as any)?.mobile_number || 'N/A';

            const formattedDate = new Date(orderDate).toLocaleDateString('en-IN', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
            });
            const formattedDelivery = new Date(expectedDelivery).toLocaleDateString('en-IN', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
            });
            const formattedAmount = `${Number(netAmount).toLocaleString('en-IN')}`;

            const templateParams = [
              selectedCustomer.customer_name || 'Valued Customer',
              savedOrderNumber,
              formattedDate,
              formattedAmount,
              formattedDelivery,
              companyName,
              contactNumber,
            ];

            // Build itemized list with color
            const itemLines = orderItems.map((item: any) => {
              const colorPart = item.color ? ` - ${item.color}` : '';
              return `• ${item.product_name}${colorPart} (${item.size}) x ${item.order_qty} = ₹${Number(item.line_total).toLocaleString('en-IN')}`;
            }).join('\n');

            const messageText = `🛒 *Sales Order Confirmation*\n\nOrder No: ${savedOrderNumber}\nCustomer: ${selectedCustomer.customer_name || 'Valued Customer'}\n\n*Items:*\n${itemLines}\n\n*Total: ₹${formattedAmount}*\n\nThank you for your order!\n${companyName}\n${contactNumber}`;

            await supabase.functions.invoke('send-whatsapp', {
              body: {
                organizationId: currentOrganization.id,
                phone: selectedCustomer.phone,
                message: messageText,
                templateType: 'sale_order',
                templateName: whatsappSettings.sale_order_template_name || null,
                templateParams,
                referenceId: orderId,
                referenceType: 'sale_order',
              },
            });
          }
        } catch (e) {
          console.error('WhatsApp auto-send failed (SaleOrderEntry):', e);
        }
      }

      // Prevent auto-save cleanup from re-creating a draft after successful save
      updateCurrentData(null);
      stopAutoSave();
      await deleteDraft();
      

      toast({ title: "Success", description: `Sale Order ${savedOrderNumber} saved` });
      // The dashboard pane stays mounted (tab cache), so push the refresh —
      // otherwise the new order only appears after a manual Refresh.
      void queryClient.invalidateQueries({ queryKey: ["sale-orders-list"] });
      void queryClient.invalidateQueries({ queryKey: ["sale-orders-stats"] });
      void queryClient.invalidateQueries({ queryKey: ["sale-order-customers"] });
      return { success: true, orderId };
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: isSaleOrderNumberConflict(error) ? "Order number conflict" : "Error",
        description: isSaleOrderNumberConflict(error)
          ? "Another sale order was saved with the same number. Please try again."
          : error.message,
      });
      return { success: false };
    } finally {
      savingLockRef.current = false;
      setIsSaving(false);
    }
  };

  // Direct booking — the size-wise stock pre-check dialog was removed; the
  // order books immediately and the dashboard refreshes via invalidation.
  const handleBookSaleOrder = async () => {
    const result = await handleSaveOrder();
    if (result.success) navigate("/sale-order-dashboard");
  };

  const handleSaveAndPrint = async () => {
    const result = await handleSaveOrder();
    if (result.success) {
      // Prepare print data
      const printItems = filledItems.map((item, index) => ({
        sr: index + 1,
        particulars: item.productName,
        size: item.size,
        barcode: item.barcode,
        hsn: item.hsnCode || '',
        orderQty: item.orderQty,
        fulfilledQty: 0,
        pendingQty: item.orderQty,
        rate: item.salePrice,
        mrp: item.mrp,
        discountPercent: item.discountPercent,
        total: item.lineTotal,
        color: item.color || '',
      }));

      setPrintData({
        items: printItems,
        grossAmount,
        discountAmount: totalDiscount,
        taxableAmount: grossAmount - totalDiscount,
        gstAmount: totalGST,
        roundOff: 0,
        netAmount,
      });

      // Let React commit printData before cloning for react-to-print
      requestAnimationFrame(() => {
        waitForPrintReady(printRef, () => {
          handlePrint();
          navigate('/sale-order-dashboard');
        }, { maxWait: 8000 });
      });
    }
  };

  const filledOrderItems = lineItems.filter((item) => item.productId !== "");
  const totalOrderQty = filledOrderItems.reduce((sum, item) => sum + item.orderQty, 0);
  const showMrpCol = (settings?.sale_settings as any)?.showMRP !== false;
  // Empty/pad rows: Product..Total + delete col — 13 without MRP; +1 MRP; −1 per hidden HSN/Color
  // (BOX and UOM columns removed, Tausif 29 Dec 2026; saved box/uom values stay on the order.)
  const emptyPadExtraCols =
    (showMrpCol ? 14 : 13) - (showHsnCol ? 0 : 1) - (showColorCol ? 0 : 1);

  return (
    <div
      className={cn(
        entryPageShellClass,
        "sale-bill-workspace bg-slate-50 dark:bg-background sale-order-readable sale-order-page min-h-0",
      )}
      data-entry-form
    >
      <BillQuickTabs />
      {/* Own indigo/violet colours, NOT the dark Sale Bill look (Tausif, 23 Dec 2026: staff mix up
          the two screens when they look the same). */}
      <header className="bg-gradient-to-r from-indigo-700 to-violet-700 shrink-0 flex flex-col">
        <div className={cn("entry-page-header-row h-[52px] flex items-center gap-2", entryPageSectionX)}>
          <div className="entry-page-header-leading flex items-center gap-2 sm:gap-3 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("/sale-order-dashboard")}
              className="h-8 shrink-0 text-white hover:text-white hover:bg-white/15 border border-white/30 text-xs gap-1.5 font-bold"
            >
              <ChevronLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Dashboard</span>
            </Button>
            <div className="w-px h-6 bg-white/25 shrink-0" />
            <ClipboardList className="h-5 w-5 text-white shrink-0" />
            <span className="text-white font-bold text-[15px] whitespace-nowrap hidden md:inline">
              {editingOrderId ? "Edit Sale Order" : "Sale Order"}
            </span>
            {quotationId && (
              <Badge variant="outline" className="border-amber-300/60 bg-amber-400/15 text-amber-200 font-bold">
                From Quotation
              </Badge>
            )}
            <span className="bg-white text-indigo-700 font-mono text-[11px] font-bold px-3 py-1 rounded-md shrink-0 shadow-sm">
              {orderNumber || "NEW"}
            </span>
          </div>
          <div className="entry-page-header-actions flex items-center gap-2 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setLineItems(
                  Array(7)
                    .fill(null)
                    .map((_, i) => ({
                      id: `row-${i}`,
                      productId: "",
                      variantId: "",
                      productName: "",
                      size: "",
                      barcode: "",
                      orderQty: 0,
                      box: "",
                      stockQty: 0,
                      mrp: 0,
                      salePrice: 0,
                      discountPercent: 0,
                      discountAmount: 0,
                      gstPercent: 0,
                      lineTotal: 0,
                      uom: DEFAULT_UOM,
                    })),
                );
                setSelectedCustomerId("");
                setSelectedCustomer(null);
                setTermsConditions("");
                setNotes("");
                setFlatDiscountPercent(0);
                setFlatDiscountAmount(0);
                setRoundOff(0);
                setCustomerPoNo("");
                setCustomerPoDate("");
                setSearchInput("");
              }}
              className="h-8 text-white hover:text-white hover:bg-white/15 border border-white/30 text-xs gap-1 px-2.5 font-bold"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">New</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              data-testid="sale-order-close-window"
              onClick={() => closeOrderTabWindow(orderActiveWindow || "sale-order-entry", "sale-order-dashboard")}
              className="h-8 w-8 p-0 text-white hover:text-white hover:bg-red-500/80 border border-white/30"
              title="Close this Sale Order window (Ctrl+W)"
              aria-label="Close Sale Order window"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <main className={entryPageMainClass}>
      <section className={cn("sale-order-details bg-white border-b border-slate-200 py-2 shrink-0 shadow-sm", entryPageSectionX)}>
        <div className="grid grid-cols-2 gap-x-2 gap-y-2 items-end md:grid-cols-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,0.85fr)_minmax(0,0.95fr)_minmax(0,0.95fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_minmax(0,1.15fr)]">
          <div className="col-span-2 min-w-0 md:col-span-2 lg:col-span-1">
            <Label className="text-[14px] font-bold text-black">
              Customer <span className="text-red-600">*</span>
            </Label>
            <div className="flex gap-1 min-w-0">
              <Popover open={openCustomerSearch} onOpenChange={setOpenCustomerSearch}>
                <PopoverTrigger asChild>
                  <Button variant="outline" role="combobox" className="h-10 min-w-0 flex-1 justify-between px-2 font-normal">
                    <span className="truncate">
                      {selectedCustomer ? `${selectedCustomer.customer_name}${selectedCustomer.phone ? ` - ${selectedCustomer.phone}` : ''}` : "Select customer"}
                    </span>
                    <ChevronDown className="ml-1 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[350px] p-0" align="start">
                  <Command shouldFilter={false}>
                    <CommandInput 
                      placeholder="Search by name or phone..." 
                      value={customerSearchInput}
                      onValueChange={setCustomerSearchInput}
                    />
                    <CommandList>
                      <CommandEmpty>{isCustomersLoading ? "Searching..." : "No customer found."}</CommandEmpty>
                      <CommandGroup>
                        {filteredCustomers.map(customer => (
                          <CommandItem
                            key={customer.id}
                            value={customer.id}
                            onSelect={() => {
                              setSelectedCustomerId(customer.id);
                              setSelectedCustomer(customer);
                              setOpenCustomerSearch(false);
                              setCustomerSearchInput("");
                            }}
                          >
                            <span className="font-medium">{customer.customer_name}</span>
                            {customer.phone && <span className="ml-2 text-muted-foreground text-xs">{customer.phone}</span>}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
              <Button variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => setOpenCustomerDialog(true)}>
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="min-w-0">
            <Label className="text-[14px] font-bold text-black mb-1 block">Order No</Label>
            <Input value={orderNumber} readOnly className="h-10 bg-slate-50 font-mono font-bold text-sm border-slate-300 px-2" />
          </div>

          <div className="min-w-0">
            <Label className="text-[14px] font-bold text-black mb-1 block">Order Date</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" className="h-10 w-full justify-start px-2 text-left text-sm font-normal border-slate-300">
                  <CalendarIcon className="mr-1 h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{format(orderDate, "dd/MM/yy")}</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0">
                <Calendar mode="single" selected={orderDate} onSelect={(d) => d && setOrderDate(d)} />
              </PopoverContent>
            </Popover>
          </div>

          <div className="min-w-0">
            <Label className="text-[14px] font-bold text-black mb-1 block">Expected Delivery</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" className="h-10 w-full justify-start px-2 text-left text-sm font-normal border-slate-300">
                  <CalendarIcon className="mr-1 h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{format(expectedDelivery, "dd/MM/yy")}</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0">
                <Calendar mode="single" selected={expectedDelivery} onSelect={(d) => d && setExpectedDelivery(d)} />
              </PopoverContent>
            </Popover>
          </div>

          <div className="min-w-0">
            <Label className="text-[14px] font-bold text-black mb-1 block">Tax Type</Label>
            <Select value={taxType} onValueChange={(v: "exclusive" | "inclusive") => setTaxType(v)}>
              <SelectTrigger className="h-10 text-sm border-slate-300 px-2 [&>span]:truncate">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="exclusive">Exclusive GST</SelectItem>
                <SelectItem value="inclusive">Inclusive GST</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="min-w-0">
            <Label className="text-[14px] font-bold text-black mb-1 block">Salesman</Label>
            <Select value={salesman || "none"} onValueChange={(v) => setSalesman(v === "none" ? "" : v)}>
              <SelectTrigger className="h-10 text-sm border-slate-300 px-2 [&>span]:truncate">
                <SelectValue placeholder="Select Salesman" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                {employeesData?.map((emp) => (
                  <SelectItem key={emp.id} value={emp.employee_name}>
                    {emp.employee_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="col-span-2 min-w-0 md:col-span-1 lg:col-span-1">
            <Label className="text-[14px] font-bold text-black mb-1 block">Invoice Format</Label>
            <Select value={invoiceFormat} onValueChange={(v: "standard" | "wholesale-size-grouping") => setInvoiceFormat(v)}>
              <SelectTrigger className="h-10 text-sm border-slate-300 px-2 [&>span]:truncate">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="standard">Standard</SelectItem>
                <SelectItem value="wholesale-size-grouping">Modern Wholesale Size Grouping</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {industrialMode.enabled && (
          <div className="mt-2 flex flex-wrap items-end gap-2.5 rounded-md border border-sky-200 bg-sky-50/60 px-3 py-2" data-testid="sale-order-customer-po">
            <div className="flex items-center gap-1.5 self-center pr-1 text-[13px] font-bold text-sky-900">
              <FileText className="h-4 w-4 text-sky-700" />
              Customer PO
            </div>
            <div className="w-44">
              <Label htmlFor="so-customer-po-no" className="mb-1 block text-[14px] font-bold text-black">
                PO no
              </Label>
              <Input
                id="so-customer-po-no"
                value={customerPoNo}
                maxLength={60}
                onChange={(e) => setCustomerPoNo(e.target.value)}
                placeholder="PO-7781"
                className="h-10 bg-white text-sm"
              />
            </div>
            <div className="w-40">
              <Label htmlFor="so-customer-po-date" className="mb-1 block text-[14px] font-bold text-black">
                PO date
              </Label>
              <Input
                id="so-customer-po-date"
                type="date"
                value={customerPoDate}
                onChange={(e) => setCustomerPoDate(e.target.value)}
                className="h-10 bg-white text-sm"
              />
            </div>
            <p className="self-center text-xs text-slate-500">Goes on the bill when this order is converted.</p>
          </div>
        )}
      </section>

      <EntryBillProductSearchBar
        entryMode={entryMode}
        onEntryModeChange={setEntryMode}
        openProductSearch={openProductSearch}
        onOpenProductSearchChange={setOpenProductSearch}
        searchInput={searchInput}
        onSearchInputChange={setSearchInput}
        isProductSearching={isProductSearching}
        displaySearchCount={displaySearchCount}
        displayLimit={displayLimit}
        onDisplayLimitIncrease={() => setDisplayLimit((prev) => prev + 100)}
        productSearchGroups={productSearchGroups}
        popoverSearchResults={popoverSearchResults}
        onSelectGroup={selectProductSearchGroup}
        onSelectResult={selectSearchResult}
        barcodeValue={barcodeInput}
        onBarcodeValueChange={handleBarcodeValueChange}
        onBarcodeKeyDown={handleBarcodeKeyDown}
        onBarcodeScanned={(barcode) => {
          void searchAndAddByBarcode(barcode);
          setBarcodeInput("");
        }}
        totalQty={totalOrderQty}
        noStockRestriction
        barcodeInputRef={barcodeInputRef}
        productSearchInputRef={productSearchInputRef}
        barcodeAutoFocus={false}
        onAddNewProduct={openAddProductDialog}
        newestFirst={linesNewestFirst}
        onNewestFirstChange={changeLinesNewestFirst}
        showMrp={showMrpCol}
        hideMrp={!mrpRowsOn}
      />

      <ProductEntryDialogGate
        open={showProductDialog}
        onOpenChange={setShowProductDialog}
        onProductCreated={handleProductCreated}
        masterOnly
        isAutoBarcode={isAutoBarcodeMode(readBarcodeMode(settings as never))}
        noBarcode={readBarcodeMode(settings as never) === "none"}
      />

      <section className={cn("flex-1 min-h-0 pt-2 pb-2 overflow-hidden bg-indigo-50/60 relative w-full min-w-0", entryPageSectionX)}>
        <div
          ref={tableContainerRef}
          className="h-full w-full min-w-0 overflow-x-auto overflow-y-auto isolate rounded-lg border border-indigo-200 shadow-sm bg-white"
        >
          <div className="bg-white min-h-full pb-4 w-full min-w-full">
            {/* Sale Order lines (Dec 2026): same dark header + spreadsheet grid as the Sale Bill.
                Column widths in px so Large text does not push TOTAL off the right edge. */}
            <table className="w-full min-w-[1268px] table-fixed border-separate border-spacing-0 erp-desktop-table erp-entry-lines-table sale-bill-grid sale-order-lines">
              <colgroup>
                {/* Every column has a px width (product too), so on a wide screen the extra space is
                    shared by all columns instead of all going to PRODUCT (Tausif, 23 Dec 2026). */}
                <col style={{ width: 40 }} />
                <col style={{ width: 200 }} />
                <col style={{ width: 140 }} />
                {showHsnCol && <col style={{ width: 86 }} />}
                {showColorCol && <col style={{ width: 80 }} />}
                <col style={{ width: 62 }} />
                <col style={{ width: 92 }} />
                <col style={{ width: 100 }} />
                <col style={{ width: 88 }} />
                {showMrpCol && <col style={{ width: 84 }} />}
                <col style={{ width: 96 }} />
                <col style={{ width: 66 }} />
                <col style={{ width: 62 }} />
                <col style={{ width: 116 }} />
                <col style={{ width: 28 }} />
              </colgroup>
              <thead className="sticky top-0 z-10">
                <tr className="bg-indigo-700">
                  <th className="text-center px-2">#</th>
                  <th className="text-left px-3">Product</th>
                  <th className="text-center px-2">Barcode</th>
                  {showHsnCol && <th className="text-center px-2">{hsnColLabel}</th>}
                  {showColorCol && <th className="text-center px-2">{colorColLabel}</th>}
                  <th className="text-center px-2">Size</th>
                  <th className="text-center px-2">Order Qty</th>
                  <th className="text-center px-2">Stock</th>
                  <th className="text-center px-2">Diff</th>
                  {showMrpCol && <th className="text-right px-3">MRP</th>}
                  <th className="text-right px-3">Price</th>
                  <th className="text-right px-3">Disc%</th>
                  <th className="text-center px-2">GST%</th>
                  <th className="text-right px-3">Total</th>
                  <th className="col-action" aria-hidden="true" />
                </tr>
              </thead>
              <tbody>
                {(() => {
                  if (filledOrderItems.length === 0) {
                    return Array.from({ length: 7 }, (_, i) => (
                      <tr key={`empty-${i}`} className="h-[40px] bg-white">
                        <td className="text-center text-[13px] text-slate-400 px-2">{i + 1}</td>
                        {Array.from({ length: emptyPadExtraCols }).map((_, j) => (
                          <td key={j} className="px-2" />
                        ))}
                      </tr>
                    ));
                  }
                  const displayItems = linesNewestFirst ? filledOrderItems.slice().reverse() : filledOrderItems.slice();
                  const padCount = Math.max(0, 7 - displayItems.length);
                  const itemRows = displayItems.map((item, displayIndex) => {
                    const originalIndex = lineItems.findIndex((li) => li.id === item.id);
                    const stockInfo = getStockDifference(item);
                    return (
                      <tr
                        key={item.id}
                        className={cn(
                          "group transition-colors",
                          displayIndex % 2 === 0 ? "bg-white" : "bg-indigo-50/40",
                        )}
                      >
                        <td className="text-center text-[14px] font-bold text-slate-500 px-2 py-2">{originalIndex + 1}</td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => setHistoryProduct({ id: item.productId, name: item.productName })}
                            className="so-product text-slate-900 hover:text-blue-700 hover:underline text-left font-bold break-words"
                          >
                            {item.productName}
                          </button>
                        </td>
                        <td className="so-barcode text-center font-mono font-semibold text-blue-700 px-1.5 py-2 truncate" title={item.barcode || undefined}>{item.barcode || "—"}</td>
                        {showHsnCol && (
                          <td className="text-center text-[13px] px-2 py-2">{item.hsnCode || "—"}</td>
                        )}
                        {showColorCol && (
                          <td className="text-center text-[13px] font-semibold px-2 py-2">{item.color || "—"}</td>
                        )}
                        <td className="text-center px-1 py-2">
                          {item.size ? (
                            <span className="so-size inline-block min-w-[32px] rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 font-bold text-emerald-800">{item.size}</span>
                          ) : "—"}
                        </td>
                        <td className="text-center px-1 py-1">
                          <Input
                            type="number"
                            min="1"
                            value={item.orderQty || ""}
                            onChange={(e) => updateQuantity(item.id, parseInt(e.target.value) || 1)}
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            className="so-cell-input w-full h-10 text-center font-bold"
                          />
                        </td>
                        <td className="text-center text-[13px] font-bold px-1.5 py-1.5">
                          {item.stockQty}
                          {(() => {
                            const reserved = item.variantId ? lineReservations?.get(item.variantId) : undefined;
                            if (!reserved || reserved.qty <= 0) return null;
                            return (
                              <div
                                title={formatSaleOrderReservationTooltip(reserved)}
                                className="so-reserved mt-0.5 block max-w-full truncate font-semibold leading-tight rounded px-1 py-0.5 bg-amber-100 text-amber-800 border border-amber-300 whitespace-nowrap cursor-help"
                              >
                                Reserved: {reserved.qty}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="text-center px-2 py-2">
                          {stockInfo && (
                            <div className={cn("so-diff flex items-center justify-center gap-1 font-bold leading-tight", stockInfo.color)}>
                              <stockInfo.icon className="h-3.5 w-3.5" />
                              {stockInfo.text}
                            </div>
                          )}
                        </td>
                        {showMrpCol && (
                          <td className="text-right px-1 py-1">
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.mrp || ""}
                              onChange={(e) => updateMrp(item.id, parseFloat(e.target.value) || 0)}
                              onWheel={(e) => (e.target as HTMLInputElement).blur()}
                              className="so-cell-input w-full h-10 text-right font-semibold"
                            />
                          </td>
                        )}
                        <td className="text-right px-1 py-1">
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.salePrice || ""}
                            onChange={(e) => updateSalePrice(item.id, parseFloat(e.target.value) || 0)}
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            className="so-cell-input w-full h-10 text-right font-semibold"
                          />
                        </td>
                        <td className="text-right px-1 py-1">
                          <Input
                            type="number"
                            min="0"
                            max="100"
                            value={item.discountPercent || ""}
                            onChange={(e) => updateDiscountPercent(item.id, parseFloat(e.target.value) || 0)}
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            className="so-cell-input w-full h-10 text-right"
                          />
                        </td>
                        <td className="text-center px-1 py-1">
                          <Input
                            type="number"
                            min="0"
                            max="100"
                            value={item.gstPercent || ""}
                            onChange={(e) => updateGstPercent(item.id, parseFloat(e.target.value) || 0)}
                            onWheel={(e) => (e.target as HTMLInputElement).blur()}
                            className="so-cell-input w-full h-10 text-center"
                          />
                        </td>
                        <td className="text-right px-3 py-2 font-black font-mono tabular-nums text-slate-900">
                          ₹{item.lineTotal.toFixed(2)}
                        </td>
                        <td className="px-0 py-1 text-center">
                          <Button variant="ghost" size="icon" className="h-7 w-7 opacity-0 group-hover:opacity-100" onClick={() => removeItem(item.id)}>
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      </tr>
                    );
                  });
                  const padRows = Array.from({ length: padCount }, (_, i) => (
                    <tr key={`pad-${i}`} className="h-[40px] bg-white">
                      <td className="text-center text-[13px] text-slate-400 px-2">{displayItems.length + i + 1}</td>
                      {Array.from({ length: emptyPadExtraCols }).map((_, j) => (
                        <td key={j} className="px-2" />
                      ))}
                    </tr>
                  ));
                  return [...itemRows, ...padRows];
                })()}
              </tbody>
            </table>
            <div ref={tableEndRef} />
          </div>
        </div>
      </section>

      {showNotesSection && (
        <div className={cn("shrink-0 py-3 bg-white border-t border-black/10 max-h-[30vh] overflow-y-auto", entryPageSectionX)}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <Label className="text-[14px] font-bold text-black">Terms & Conditions</Label>
              <Textarea value={termsConditions} onChange={(e) => setTermsConditions(e.target.value)} rows={3} className="text-[13px] bg-white border-black/20 mt-1" />
            </div>
            <div>
              <Label className="text-[14px] font-bold text-black">Notes</Label>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className="text-[13px] bg-white border-black/20 mt-1" />
            </div>
          </div>
        </div>
      )}

      </main>

      {/* Light footer with indigo accents (not the dark Sale Bill footer). */}
      <footer className="entry-page-footer sale-order-footer shrink-0 relative z-40 shadow-[0_-8px_24px_rgba(67,56,202,0.12)]">
        <div className="bg-white text-slate-900 border-t-2 border-indigo-600 w-full">
          <div className="flex items-center justify-between px-4 py-2.5 gap-4 w-full min-w-0 flex-wrap">
            <div className="flex items-end gap-3 shrink-0 overflow-x-auto flex-wrap">
              <div className="flex flex-col gap-1">
                <span className="text-[12px] font-extrabold uppercase tracking-wide text-slate-500 whitespace-nowrap">Flat Disc %</span>
              <Input
                type="number"
                min="0"
                max="100"
                value={flatDiscountPercent || ""}
                placeholder="0"
                onChange={(e) => {
                  setFlatDiscountPercent(parseFloat(e.target.value) || 0);
                  setFlatDiscountAmount(0);
                }}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                className="w-[84px] h-10 text-[16px] text-right bg-white text-slate-900 font-extrabold font-mono border-2 border-indigo-200 rounded-md focus-visible:border-indigo-500"
              />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[12px] font-extrabold uppercase tracking-wide text-slate-500 whitespace-nowrap">Flat Disc ₹</span>
              <Input
                type="number"
                min="0"
                value={flatDiscountAmount || ""}
                placeholder="0"
                onChange={(e) => {
                  setFlatDiscountAmount(parseFloat(e.target.value) || 0);
                  setFlatDiscountPercent(0);
                }}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                className="w-[112px] h-10 text-[16px] text-right bg-white text-slate-900 font-extrabold font-mono border-2 border-indigo-200 rounded-md focus-visible:border-indigo-500"
              />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[12px] font-extrabold uppercase tracking-wide text-slate-500 whitespace-nowrap">Round</span>
              <Input
                type="number"
                step="0.01"
                value={roundOff || ""}
                placeholder="0"
                onChange={(e) => setRoundOff(parseFloat(e.target.value) || 0)}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                className="w-[100px] h-10 text-[16px] text-right bg-white text-slate-900 font-extrabold font-mono border-2 border-indigo-200 rounded-md focus-visible:border-indigo-500"
              />
              </div>
            </div>
            <div className="flex items-center gap-4 shrink-0 ml-auto">
              <div className="hidden md:flex flex-col gap-0.5 pl-4 border-l border-indigo-100">
                <div className="flex items-center justify-between gap-3 min-w-[120px]">
                  <span className="text-[12px] uppercase tracking-wide font-extrabold text-slate-500">Items</span>
                  <span className="text-[16px] font-extrabold tabular-nums">{filledOrderItems.length}</span>
                </div>
                <div className="flex items-center justify-between gap-3 min-w-[120px]">
                  <span className="text-[12px] uppercase tracking-wide font-extrabold text-slate-500">Total Qty</span>
                  <span className="text-[16px] font-extrabold tabular-nums">{totalOrderQty}</span>
                </div>
              </div>
              <div className="hidden lg:flex flex-col gap-0.5 pl-4 border-l border-indigo-100">
                <div className="flex items-center justify-between gap-3 min-w-[140px]">
                  <span className="text-[12px] uppercase tracking-wide font-extrabold text-slate-500">Gross</span>
                  <span className="text-[16px] font-extrabold tabular-nums">₹{grossAmount.toFixed(0)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 min-w-[140px]">
                  <span className="text-[12px] uppercase tracking-wide font-extrabold text-slate-500">Discount</span>
                  <span className="text-[16px] font-extrabold tabular-nums text-rose-600">-₹{totalDiscount.toFixed(0)}</span>
                </div>
              </div>
              <div className="pl-4 border-l-2 border-indigo-200 flex flex-col items-end shrink-0">
                <span className="text-[13px] font-extrabold uppercase tracking-wide text-violet-600">Net Amount</span>
                <span className="text-[34px] font-black font-mono tabular-nums leading-none text-indigo-700 tracking-tighter">
                  ₹{netAmount.toLocaleString("en-IN")}
                </span>
              </div>
            </div>
          </div>
        </div>
        <div className="bg-indigo-50 border-t border-indigo-100 flex flex-wrap items-center px-4 py-2 gap-x-3 gap-y-1.5">
          <div className="hidden xl:flex items-center gap-2 text-[14px] text-slate-600 font-mono flex-1 min-w-0 overflow-hidden whitespace-nowrap">
            <span>Subtotal <span className="text-slate-900 font-extrabold">₹{grossAmount.toFixed(0)}</span></span>
            <span className="text-slate-400">—</span>
            <span>Disc <span className="text-slate-900 font-extrabold">₹{totalDiscount.toFixed(0)}</span></span>
            <span className="text-slate-400">+</span>
            <span>GST <span className="text-slate-900 font-extrabold">₹{taxType === "exclusive" ? totalGST.toFixed(0) : "0"}</span></span>
            <span className="text-slate-400">=</span>
            <span>Net <span className="text-indigo-700 font-black">₹{netAmount.toLocaleString("en-IN")}</span></span>
          </div>
          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowNotesSection((prev) => !prev)}
              className="h-9 px-3 text-[14px] font-bold text-indigo-800 bg-white hover:bg-indigo-100 gap-1.5 border border-indigo-200"
            >
              <FileText className="h-4 w-4" />
              Notes
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("/sale-order-dashboard")}
              className="h-9 px-3 text-[13px] font-bold text-red-600 bg-white hover:bg-red-50 gap-1.5 border border-red-200"
            >
              <X className="h-4 w-4" />
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => void handleSaveAndPrint()}
              disabled={isSaving}
              className="h-9 px-4 text-[13px] font-extrabold gap-1.5 bg-white text-indigo-700 border-2 border-indigo-600 hover:bg-indigo-50"
            >
              <Printer className="h-4 w-4" />
              Save & Print
            </Button>
            <Button
              size="sm"
              onClick={() => void handleBookSaleOrder()}
              disabled={isSaving}
              className="h-9 px-5 text-[14px] bg-gradient-to-r from-indigo-600 to-violet-600 text-white hover:from-indigo-500 hover:to-violet-500 font-extrabold gap-1.5 shadow-[0_4px_14px_rgba(79,70,229,0.35)]"
            >
              <Save className="h-4 w-4" />
              {isSaving ? "Saving..." : "Book Sale Order"}
            </Button>
          </div>
        </div>
      </footer>

      {/* Off-screen print source — do not use Tailwind hidden (blanks react-to-print) */}
      <div className="invoice-print-source-screen">
        <SaleOrderPrint
          ref={printRef}
          businessName={settings?.business_name || ''}
          address={settings?.address || ''}
          mobile={settings?.mobile_number || ''}
          email={settings?.email_id || ''}
          gstNumber={settings?.gst_number || ''}
          logoUrl=""
          orderNumber={orderNumber}
          orderDate={orderDate}
          expectedDeliveryDate={expectedDelivery}
          status="pending"
          customerName={selectedCustomer?.customer_name || 'Walk in Customer'}
          customerAddress={selectedCustomer?.address}
          customerMobile={selectedCustomer?.phone}
          customerEmail={selectedCustomer?.email}
          customerGSTIN={selectedCustomer?.gst_number}
          items={printData?.items || []}
          grossAmount={printData?.grossAmount || 0}
          discountAmount={printData?.discountAmount || 0}
          taxableAmount={printData?.taxableAmount || 0}
          gstAmount={printData?.gstAmount || 0}
          roundOff={0}
          netAmount={printData?.netAmount || 0}
          termsConditions={termsConditions}
          notes={notes}
          taxType={taxType}
          salesman={salesman}
          showMRP={true}
          showColor={showColorCol}
          showHSN={false}
          invoiceFormat={invoiceFormat}
        />
      </div>

      {/* Create Customer Dialog */}
      <Dialog open={openCustomerDialog} onOpenChange={setOpenCustomerDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Customer</DialogTitle>
          </DialogHeader>
          <Form {...customerForm}>
            <form onSubmit={customerForm.handleSubmit(handleCreateCustomer)} className="space-y-4">
              <FormField control={customerForm.control} name="phone" render={({ field }) => (
                <FormItem>
                  <FormLabel>Mobile Number *</FormLabel>
                  <FormControl><Input {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={customerForm.control} name="customer_name" render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl><Input {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={customerForm.control} name="email" render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl><Input {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={customerForm.control} name="address" render={({ field }) => (
                <FormItem>
                  <FormLabel>Address</FormLabel>
                  <FormControl><Textarea {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <Button type="submit" className="w-full">Create Customer</Button>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Size window: the compact colour × size window of the Sale Bill (Tausif, 29 Dec 2026:
          "sale order size window update as we did in sale bill"), plus + Size / + Colour. */}
      <SaleColourSizeMatrixDialog
        open={showSizeGrid}
        onClose={() => {
          setShowSizeGrid(false);
          setSizeGridLoading(false);
          setOpenProductSearch(false);
        }}
        product={sizeGridProduct}
        variants={sizeGridVariants}
        // MRP wise rows off: no "R N" (pairs on other open orders) either (Tausif, 1 Jan 2027).
        reservedByVariant={mrpRowsOn ? sizeGridReserved : undefined}
        onConfirm={(items) => void handleSizeGridConfirm(items)}
        validateStock={false}
        sizeGroupNames={sizeGroupNames}
        confirmLabel="Add to order"
        allowAddSizeColour
        splitByMrp={mrpRowsOn}
        sizeGroupParts={sizeGroupParts}
        isLoading={sizeGridLoading}
      />


      {/* Qty window (Settings → Sale "Ask quantity on Sale Order") */}
      <QuickServiceProductDialog
        open={!!askQtyPending}
        onOpenChange={(open) => {
          if (!open) {
            setAskQtyPending(null);
            setTimeout(() => barcodeInputRef.current?.focus(), 50);
          }
        }}
        serviceCode={askQtyPending?.variant?.barcode || askQtyPending?.product?.product_name || ""}
        productName={
          askQtyPending
            ? `${askQtyPending.product?.product_name || ""}${askQtyPending.variant?.size ? ` (${askQtyPending.variant.size})` : ""}`
            : undefined
        }
        defaultQuantity={1}
        allowDecimalQty={isDecimalUOM(askQtyPending?.product?.uom)}
        defaultMrp={askQtyPending ? resolveGoodsQtyDialogDefaultPrice(askQtyPending.variant, "sale_price") : undefined}
        onAdd={({ quantity, mrp }) => {
          const pending = askQtyPending;
          if (!pending) return;
          setAskQtyPending(null);
          const defaultPrice = resolveGoodsQtyDialogDefaultPrice(pending.variant, "sale_price");
          const masterMrp = parseFloat(String(pending.variant?.mrp || 0)) || 0;
          void addProductToOrder(
            pending.product,
            pending.variant,
            saleGoodsQtyDialogOverride(mrp, defaultPrice, masterMrp),
            { skipSizeGrid: true, quantity, skipQtyDialog: true },
          );
          setTimeout(() => barcodeInputRef.current?.focus(), 100);
        }}
      />

      {/* Product History Dialog */}
      {historyProduct && currentOrganization && (
        <ProductHistoryDialog
          isOpen={!!historyProduct}
          onClose={() => setHistoryProduct(null)}
          productId={historyProduct.id}
          productName={historyProduct.name}
          organizationId={currentOrganization.id}
        />
      )}
    </div>
  );
}
