import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { istCalendarYmd } from "@/lib/localDayBounds";
import { insertVoucherRetryingNumber } from "@/utils/voucherNumberRetry";
import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { getAccountingEngineSettingsRow } from "@/lib/data/orgSettings";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { logError } from "@/lib/errorLogger";
import { bestEffortWrite, rollbackStep } from "@/lib/rollbackStep";
import { useToast } from "@/hooks/use-toast";
import { isPosSrPartyRequired, posSrNeedsParty, type PosSrPartySettings } from "@/utils/posSrRequiresParty";
import { checkOwnShopProof, isOwnShopProofRequired } from "@/utils/saleReturnOwnShopProof";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Trash2, Plus, Minus, Search, Loader2, Scan, FileText, Banknote, CreditCard, RotateCcw, UserPlus } from "lucide-react";
import { QuickAddCustomerDialog } from "@/components/mobile/QuickAddCustomerDialog";
import {
  flattenSaleReturnSearchRows,
  groupSaleReturnVariantsByProduct,
  resolveSaleReturnBarcodeEnterAction,
  shouldSaleReturnShowNameDropdown,
} from "@/utils/saleReturnProductSearch";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  deleteJournalEntryByReference,
  recordCustomerCreditNoteApplicationJournalEntry,
  recordSaleReturnJournalEntry,
} from "@/utils/accounting/journalService";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { ensureCreditNoteForSaleReturn } from "@/utils/ensureCreditNoteForSaleReturn";
import { ensureCreditNoteHeadroom } from "@/utils/saleReturnCnBalance";
import { resolveSaleReturnUnitPrice } from "@/utils/saleReturnPricing";
import { resolveCustomerLastSaleReturnPrice } from "@/utils/saleReturnCustomerPrice";
import { useOrgSettingsRow, useSettings } from "@/hooks/useSettings";
import { MrpTierSelectionDialog } from "@/components/MrpTierSelectionDialog";
import { syncBillPointsAfterReturn } from "@/lib/data/billPointsAfterReturn";
import { usePosBusinessDay } from "@/hooks/usePosBusinessDay";
import { isAtomicBillSaveEnabled } from "@/lib/saveSaleAtomic";
import { ATOMIC_RETURN_ID_PLACEHOLDER, saveReturnWithItemsAtomic } from "@/lib/saveReturnAtomic";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { useDirectPrint } from "@/hooks/useDirectPrint";
import { waitForPrintReady } from "@/utils/printReady";
import { SaleReturnPrint } from "@/components/SaleReturnPrint";
import { SaleReturnThermalPrint } from "@/components/SaleReturnThermalPrint";
import {
  getPosDocumentPrintPageStyle,
  resolvePosBillFormatFromSaleSettings,
  resolvePosDirectPrintPaper,
  resolvePosThermalPaper,
} from "@/utils/invoicePrintFormat";
import { getThermalReceiptPageStyleFragment } from "@/utils/thermalReceiptPrintDocument";
import { StockIssueAlertDialog } from "@/components/StockIssueAlertDialog";
import { validateStockCeiling } from "@/utils/stockCeilingValidation";
import {
  buildStockCeilingValidationIssue,
  presentationFromUnknownStockError,
  type StockIssuePresentation,
} from "@/utils/stockErrorMessages";
import { isSaleInvoiceCancelled } from "@/utils/saleInvoiceStatus";
import {
  lookupSoldVariantForSaleReturn,
  countSoldAndReturnedForSaleReturn,
  soldQtyOnLoadedSaleReturnBill,
  gateSaleReturnAgainstBillSold,
  gateSaleReturnAgainstHistory,
  fetchSaleReturnBarcodeChoices,
  saleReturnChoicesToAsk,
  type SaleReturnBarcodeChoice,
} from "@/utils/saleReturnBarcodeLookup";
import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";
import { posFocusMovedToOtherField } from "@/utils/posBarcodeRefocus";
import { useWhatsAppAPI } from "@/hooks/useWhatsAppAPI";
import { useOrganization } from "@/contexts/OrganizationContext";
import { Checkbox } from "@/components/ui/checkbox";
import {
  buildCreditNoteWhatsAppMessage,
  canSendCreditNoteWhatsApp,
  sendCreditNoteWhatsApp,
} from "@/utils/creditNoteWhatsApp";

import { fetchBillAdjustedReturns, type BillAdjustedReturn } from "@/utils/billAdjustedReturns";

type RefundType = "cash_refund" | "credit_note" | "exchange";

/** Saved to `sale_returns.payment_method` when issuing a direct refund; drives 1000 vs 1010 in GL. */
type DirectRefundPaymentMethod = "cash" | "upi" | "card" | "bank_transfer";

interface ReturnItem {
  productId: string;
  variantId: string;
  productName: string;
  size: string;
  barcode: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

interface Product {
  id: string;
  product_name: string;
  brand: string | null;
  hsn_code: string | null;
  category: string | null;
  style: string | null;
}

interface Variant {
  id: string;
  product_id: string;
  size: string;
  sale_price: number;
  barcode: string | null;
  gst_per: number;
}

interface SaleItemRecord {
  variant_id: string;
  product_id: string;
  product_name: string;
  size: string;
  barcode: string | null;
  quantity: number;
  per_qty_net_amount: number;
  unit_price: number;
  line_total: number;
  net_after_discount?: number;
  discount_percent?: number;
}

interface FloatingSaleReturnProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  customerId?: string;
  customerName?: string;
  /** Mobile typed on the POS bill (walk-in) — counts for Settings → POS "S/R needs customer, mobile or bill no.". */
  customerPhone?: string;
  /** Saved POS / held sale id — CN redeem uses adjust_invoice_balance when set */
  posCurrentSaleId?: string | null;
  /** This bill's exchange returns saved earlier and not linked to the bill yet (held / being edited). */
  adjustedReturnIds?: string[];
  /** S/R already on the POS bill: shown with the returns adjusted on it. */
  billSaleReturnAdjust?: number;
  onReturnSaved: (
    returnAmount: number,
    returnNumber: string,
    refundType: RefundType,
    /** Id of the sale_returns row just saved (not set when redeeming an existing CN). */
    saleReturnId?: string,
  ) => void;
}

export const FloatingSaleReturn = ({
  open,
  onOpenChange,
  organizationId,
  customerId,
  customerName,
  customerPhone,
  posCurrentSaleId,
  adjustedReturnIds,
  billSaleReturnAdjust = 0,
  onReturnSaved,
}: FloatingSaleReturnProps) => {
  const { toast } = useToast();
  const { getOrgPath } = useOrgNavigation();
  const { data: settingsData } = useSettings();
  const printRef = useRef<HTMLDivElement>(null);
  const [returnToPrint, setReturnToPrint] = useState<Record<string, unknown> | null>(null);

  const saleSettings = (settingsData as { sale_settings?: Record<string, unknown> } | null)?.sale_settings;
  const srPartyRequired = isPosSrPartyRequired(saleSettings as PosSrPartySettings);
  const posBillFormat = useMemo(
    () => resolvePosBillFormatFromSaleSettings(saleSettings as Parameters<typeof resolvePosBillFormatFromSaleSettings>[0]),
    [saleSettings],
  );
  const posThermalPaper = resolvePosThermalPaper(
    (settingsData as { bill_barcode_settings?: { direct_print_pos_paper?: string } } | null)
      ?.bill_barcode_settings?.direct_print_pos_paper,
  );

  const isThermalPrint = posBillFormat === "thermal";

  const returnPrintPageStyle = useMemo(
    () =>
      getPosDocumentPrintPageStyle(
        posBillFormat,
        posThermalPaper,
        getThermalReceiptPageStyleFragment(posThermalPaper),
      ),
    [posBillFormat, posThermalPaper],
  );

  const businessDetails = useMemo(
    () => ({
      business_name: (settingsData as { business_name?: string } | null)?.business_name ?? null,
      address: (settingsData as { address?: string } | null)?.address ?? null,
      mobile_number: (settingsData as { mobile_number?: string } | null)?.mobile_number ?? null,
      gst_number: (settingsData as { gst_number?: string } | null)?.gst_number ?? null,
    }),
    [settingsData],
  );

  const { isDirectPrintEnabled, isAutoPrintEnabled, directPrint } = useDirectPrint(
    (settingsData as { bill_barcode_settings?: Parameters<typeof useDirectPrint>[0] } | null)?.bill_barcode_settings,
  );

  const handleBrowserPrint = useReactToPrint({
    contentRef: printRef,
    pageStyle: returnPrintPageStyle,
    expectedMaxPages: 1,
  });

  const triggerReturnPrint = useCallback(
    (printPayload: Record<string, unknown>) => {
      setReturnToPrint(printPayload);
      const paperSize = resolvePosDirectPrintPaper(
        posBillFormat,
        (settingsData as { bill_barcode_settings?: { direct_print_pos_paper?: string } } | null)
          ?.bill_barcode_settings?.direct_print_pos_paper,
      );

      setTimeout(() => {
        waitForPrintReady(printRef, () => {
          const runBrowserPrint = () => handleBrowserPrint();
          if (isDirectPrintEnabled && isAutoPrintEnabled) {
            void directPrint(printRef.current, {
              context: "pos",
              paperSize,
              onFallback: runBrowserPrint,
            });
          } else {
            runBrowserPrint();
          }
        });
      }, 120);
    },
    [
      posBillFormat,
      settingsData,
      isDirectPrintEnabled,
      isAutoPrintEnabled,
      directPrint,
      handleBrowserPrint,
    ],
  );
  const [returnItems, setReturnItems] = useState<ReturnItem[]>([]);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [showStockIssueDialog, setShowStockIssueDialog] = useState(false);
  const [stockIssuePresentation, setStockIssuePresentation] = useState<StockIssuePresentation | null>(null);
  const [loading, setLoading] = useState(false);
  const [nameSearchOpen, setNameSearchOpen] = useState(false);
  const [selectedSearchIndex, setSelectedSearchIndex] = useState(0);
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  // POS "Close day": the day new entries are dated once today is closed (null: today).
  const posBusinessDay = usePosBusinessDay();
  /** A scanned barcode that is on several items: the price window asks which one is returned. */
  const [priceChoice, setPriceChoice] = useState<{ barcode: string; choices: SaleReturnBarcodeChoice[] } | null>(null);
  const [billNumber, setBillNumber] = useState("");
  const [billSaleId, setBillSaleId] = useState<string | null>(null);
  const [billItems, setBillItems] = useState<SaleItemRecord[]>([]);
  const [billLookupLoading, setBillLookupLoading] = useState(false);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const lastInputTimeRef = useRef(0);
  const processingBarcodeRef = useRef(false);
  const barcodeScanner = useBarcodeScanner({
    minBarcodeLength: 4,
    maxKeystrokeInterval: 50,
    autoSubmitDelay: 120,
  });
  const [refundType, setRefundType] = useState<RefundType>("exchange");
  // Credit note: send it to the customer through the shop's WhatsApp (Settings → WhatsApp).
  const { settings: waSettings } = useWhatsAppAPI();
  const { currentOrganization } = useOrganization();
  const canSendCnWhatsApp = canSendCreditNoteWhatsApp(waSettings);
  const [sendCnWhatsApp, setSendCnWhatsApp] = useState(true);
  /** When refund type is direct refund: how the shop paid the customer (Cash → 1000, UPI/Card/Bank → 1010). */
  const [directRefundPaymentMethod, setDirectRefundPaymentMethod] = useState<DirectRefundPaymentMethod>("cash");
  const [useOriginalPrice, setUseOriginalPrice] = useState(false);
  const [billFlatDiscount, setBillFlatDiscount] = useState(0);
  const [billRoundOff, setBillRoundOff] = useState(0);

  // Inline customer picker (used when no customer was passed from POS)
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  const [customerSearchTerm, setCustomerSearchTerm] = useState("");
  const [customerOptions, setCustomerOptions] = useState<Array<{ id: string; customer_name: string; phone: string | null }>>([]);
  const [pickedCustomerId, setPickedCustomerId] = useState<string | null>(null);
  const [pickedCustomerName, setPickedCustomerName] = useState<string | null>(null);
  const [showQuickAddCustomer, setShowQuickAddCustomer] = useState(false);

  // Effective customer (prop wins, otherwise inline-picked)
  const effectiveCustomerId = customerId || pickedCustomerId || undefined;
  const effectiveCustomerName = customerName || pickedCustomerName || undefined;

  const applyCnViaAdjustInvoice = async (
    saleReturnId: string,
    creditNoteId: string | null,
    amount: number,
    targetSaleId: string,
    cnMeta: { returnNumber: string; creditAmount: number },
  ) => {
    const cnId = await ensureCreditNoteForSaleReturn(supabase, {
      organizationId,
      saleReturnId,
      creditNoteIdHint: creditNoteId,
      customerNameFallback: effectiveCustomerName,
      returnNumberFallback: cnMeta.returnNumber,
      creditAmountFallback: cnMeta.creditAmount,
    });
    if (!cnId) throw new Error("Credit note not found for this return");

    await ensureCreditNoteHeadroom(supabase, {
      organizationId,
      creditNoteId: cnId,
      amountNeeded: amount,
      maxPoolFromReturn: cnMeta.creditAmount,
      saleReturnId,
    });

    const { data, error } = await supabase.rpc("adjust_invoice_balance", {
      p_organization_id: organizationId,
      p_invoice_id: targetSaleId,
      p_adjustment_type: "CREDIT_NOTE",
      p_source_document_id: cnId,
      p_amount_applied: amount,
      p_adjusted_by: null,
      p_notes: "POS credit note redeem",
    });
    if (error) throw error;

    const voucherEntryId = String(
      (data as { voucher_entry_id?: string } | null)?.voucher_entry_id ?? "",
    );
    if (!voucherEntryId) {
      throw new Error("Receipt voucher missing after credit-note adjustment.");
    }

    const acctPos = await getAccountingEngineSettingsRow(organizationId, supabase);
    if (isAccountingEngineEnabled(acctPos as { accounting_engine_enabled?: boolean } | null)) {
      const cnVoucherDate = istCalendarYmd();
      const cnDescription = `Credit note ${cnMeta.returnNumber} applied via POS`;
      await recordCustomerCreditNoteApplicationJournalEntry(
        voucherEntryId,
        organizationId,
        amount,
        cnVoucherDate,
        cnDescription,
        supabase,
      );
    }
  };

  // Pending credit notes for current customer (unapplied sale returns with credit_status = 'pending')
  const [pendingCreditNotes, setPendingCreditNotes] = useState<Array<{
    id: string;
    returnNumber: string;
    returnDate: string;
    creditAmount: number;
    creditNoteId: string | null;
  }>>([]);
  const [appliedCreditNoteId, setAppliedCreditNoteId] = useState<string | null>(null);
  const [appliedCreditAmount, setAppliedCreditAmount] = useState(0);
  // Per-CN editable redeem amount (keyed by sale_return id). Defaults to full amount.
  const [cnRedeemInputs, setCnRedeemInputs] = useState<Record<string, number>>({});

  // Returns already adjusted on this POS bill (opened again to edit): listed above the new
  // return items so the cashier sees them before adding more return products.
  const [billAdjustedReturns, setBillAdjustedReturns] = useState<BillAdjustedReturn[]>([]);
  const adjustedReturnIdsKey = (adjustedReturnIds || []).join(",");
  useEffect(() => {
    if (!open || !organizationId || (!posCurrentSaleId && !adjustedReturnIdsKey)) {
      setBillAdjustedReturns([]);
      return;
    }
    let cancelled = false;
    fetchBillAdjustedReturns(supabase, {
      organizationId,
      saleId: posCurrentSaleId,
      returnIds: adjustedReturnIdsKey ? adjustedReturnIdsKey.split(",") : [],
    })
      .then((list) => {
        if (!cancelled) setBillAdjustedReturns(list);
      })
      .catch((err) => {
        console.error("S/R window: could not load returns adjusted on this bill", err);
        if (!cancelled) setBillAdjustedReturns([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, organizationId, posCurrentSaleId, adjustedReturnIdsKey]);
  const billAdjustedTotal = Math.round(billAdjustedReturns.reduce((sum, r) => sum + r.netAmount, 0) * 100) / 100;
  const billSrAlready = Math.max(billAdjustedTotal, Math.max(0, Number(billSaleReturnAdjust) || 0));

  // Fetch sale return price setting
  // Re-read each time the window opens so a Settings change applies without reloading POS.
  const { data: shopSettings, isSuccess: shopSettingsLoaded } = useOrgSettingsRow(organizationId || undefined);
  useEffect(() => {
    if (organizationId && open && shopSettingsLoaded) {
      const saleSettings = (shopSettings as any)?.sale_settings;
      setUseOriginalPrice(!!saleSettings?.sale_return_use_original_price);
    }
  }, [organizationId, open, shopSettingsLoaded, shopSettings]);

  // Inline customer search — only relevant when no customer was passed from POS
  useEffect(() => {
    if (!open || customerId || !organizationId) return;
    const term = customerSearchTerm.trim();
    const handle = setTimeout(async () => {
      let query = supabase
        .from("customers")
        .select("id, customer_name, phone")
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .order("customer_name")
        .limit(30);
      if (term) {
        query = query.or(`customer_name.ilike.${pgFilterValue(`%${term}%`)},phone.ilike.${pgFilterValue(`%${term}%`)}`);
      }
      const { data } = await query;
      setCustomerOptions((data as any) || []);
    }, 200);
    return () => clearTimeout(handle);
  }, [open, organizationId, customerId, customerSearchTerm]);

  const openQuickAddCustomer = useCallback(() => {
    setCustomerSearchOpen(false);
    setShowQuickAddCustomer(true);
  }, []);

  const handleQuickAddCustomerSuccess = useCallback(async (newCustomerId: string) => {
    const { data } = await supabase
      .from("customers")
      .select("id, customer_name, phone")
      .eq("id", newCustomerId)
      .maybeSingle();
    if (data) {
      setPickedCustomerId(data.id);
      setPickedCustomerName(data.customer_name);
      setCustomerOptions((prev) =>
        prev.some((c) => c.id === data.id) ? prev : [data, ...prev],
      );
    } else {
      setPickedCustomerId(newCustomerId);
    }
    setCustomerSearchTerm("");
    setCustomerSearchOpen(false);
  }, []);

  // Historically sold IDs (not net-of-returns). Invalidated on sale save/delete only.
  const { data: soldVariantIdRows } = useQuery({
    queryKey: ["sold-variant-ids", organizationId],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_sold_variant_ids", {
        p_org_id: organizationId,
      });
      if (error) throw error;
      return (data || []) as Array<{ product_id: string | null; variant_id: string | null }>;
    },
    enabled: open && !!organizationId,
    staleTime: 300_000,
  });

  // Load sold products when dialog opens / RPC cache updates
  useEffect(() => {
    if (open && organizationId && soldVariantIdRows) {
      void loadSoldProducts(soldVariantIdRows);
      // The sold-items list can take seconds on a big shop. By then the cashier may be typing
      // in the customer search or the bill no box: pulling the cursor back to the scan box
      // closed the customer list mid-search. Refocus only when they are not in another field.
      setTimeout(() => {
        if (posFocusMovedToOtherField(document.activeElement, barcodeInputRef.current)) return;
        barcodeInputRef.current?.focus();
      }, 200);
    }
    if (!open) {
      setReturnItems([]);
      setBarcodeInput("");
      setNameSearchOpen(false);
      setSelectedSearchIndex(0);
      setBillNumber("");
      setBillSaleId(null);
      setBillItems([]);
      setRefundType("exchange");
      setDirectRefundPaymentMethod("cash");
      setPendingCreditNotes([]);
      setAppliedCreditNoteId(null);
      setAppliedCreditAmount(0);
      setCnRedeemInputs({});
      setPickedCustomerId(null);
      setPickedCustomerName(null);
      setCustomerSearchTerm("");
      setCustomerSearchOpen(false);
      setShowQuickAddCustomer(false);
    }
  }, [open, organizationId, customerId, soldVariantIdRows]);

  // Load pending credit notes whenever the effective customer changes
  // (covers both prop-passed customer and inline-picked customer).
  useEffect(() => {
    if (!open || !organizationId || !effectiveCustomerId) {
      setPendingCreditNotes([]);
      setAppliedCreditNoteId(null);
      setAppliedCreditAmount(0);
      setCnRedeemInputs({});
      return;
    }
    supabase
      .from("sale_returns")
      .select("id, return_number, return_date, net_amount, credit_note_id")
      .eq("customer_id", effectiveCustomerId)
      .eq("organization_id", organizationId)
      .eq("credit_status", "pending")
      .not("credit_status", "in", '("adjusted","adjusted_outstanding")')
      .is("deleted_at", null)
      .order("return_date", { ascending: false })
      .then(({ data }) => {
        const list = (data || []).map((r: any) => ({
          id: r.id,
          returnNumber: r.return_number,
          returnDate: r.return_date,
          creditAmount: Number(r.net_amount) || 0,
          creditNoteId: r.credit_note_id || null,
        }));
        setPendingCreditNotes(list);
        // Reset edited amounts to full when list changes
        const defaults: Record<string, number> = {};
        list.forEach((c) => { defaults[c.id] = c.creditAmount; });
        setCnRedeemInputs(defaults);
        setAppliedCreditNoteId(null);
        setAppliedCreditAmount(0);
      });
  }, [open, organizationId, effectiveCustomerId]);

  const loadSoldProducts = async (
    soldRows: Array<{ product_id: string | null; variant_id: string | null }>,
  ) => {
    setLoading(true);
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
        setLoading(false);
        return;
      }

      const allProducts: Product[] = [];
      for (let i = 0; i < productIdArray.length; i += 500) {
        const batch = productIdArray.slice(i, i + 500);
        const { data } = await supabase
          .from("products")
          .select("id, product_name, brand, hsn_code, category, style")
          .in("id", batch)
          .eq("status", "active")
          .is("deleted_at", null);
        allProducts.push(...(data || []));
      }

      const variantIdArray = Array.from(soldVariantIds);
      const allVariants: Variant[] = [];
      for (let i = 0; i < variantIdArray.length; i += 500) {
        const batch = variantIdArray.slice(i, i + 500);
        const { data } = await supabase
          .from("product_variants")
          .select("id, product_id, size, sale_price, barcode, products(gst_per)")
          .in("id", batch)
          .eq("active", true)
          .is("deleted_at", null);
        allVariants.push(
          ...(data?.map(v => ({
            id: v.id,
            product_id: v.product_id,
            size: v.size,
            sale_price: v.sale_price || 0,
            barcode: v.barcode,
            gst_per: (v.products as any)?.gst_per || 0,
          })) || [])
        );
      }

      setProducts(allProducts);
      setVariants(allVariants);
    } catch (error) {
      console.error("Error loading sold products:", error);
    } finally {
      setLoading(false);
    }
  };

  // Look up sale by bill number
  const lookupBillNumber = async () => {
    if (!billNumber.trim()) {
      setBillSaleId(null);
      setBillItems([]);
      return;
    }
    setBillLookupLoading(true);
    try {
      const { data: sale } = await supabase
        .from("sales")
        .select("id, flat_discount_amount, round_off, is_cancelled, payment_status, sale_number")
        .eq("sale_number", billNumber.trim())
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .maybeSingle();

      if (!sale) {
        toast({ title: "Not Found", description: `No sale found with number "${billNumber.trim()}"`, variant: "destructive" });
        setBillSaleId(null);
        setBillItems([]);
        setBillFlatDiscount(0);
        setBillRoundOff(0);
        setBillLookupLoading(false);
        return;
      }

      if (isSaleInvoiceCancelled(sale)) {
        toast({
          title: "Invoice Cancelled",
          description: `Invoice ${sale.sale_number} is cancelled. Sale return is not allowed against cancelled bills.`,
          variant: "destructive",
        });
        setBillSaleId(null);
        setBillItems([]);
        setBillFlatDiscount(0);
        setBillRoundOff(0);
        setBillLookupLoading(false);
        return;
      }

      setBillSaleId(sale.id);
      setBillFlatDiscount(Number(sale.flat_discount_amount) || 0);
      setBillRoundOff(Number(sale.round_off) || 0);

      const { data: items } = await supabase
        .from("sale_items")
        .select("variant_id, product_id, product_name, size, barcode, quantity, per_qty_net_amount, unit_price, line_total, net_after_discount, discount_percent")
        .eq("sale_id", sale.id)
        .is("deleted_at", null);

      setBillItems((items as SaleItemRecord[]) || []);
      toast({ title: "Bill Found", description: `${(items || []).length} items loaded from ${billNumber.trim()}` });
    } catch (err) {
      console.error("Bill lookup error:", err);
    } finally {
      setBillLookupLoading(false);
      setTimeout(() => barcodeInputRef.current?.focus(), 100);
    }
  };

  const fetchUnitPrice = async (variantId: string, fallbackPrice: number): Promise<number> => {
    const priceOpts = {
      useOriginalPrice,
      billFlatDiscount: billFlatDiscount,
      billRoundOff: billRoundOff,
    };

    if (billSaleId && billItems.length > 0) {
      const billItem = billItems.find(bi => bi.variant_id === variantId);
      if (billItem) {
        const resolved = resolveSaleReturnUnitPrice(billItem, priceOpts);
        if (resolved > 0) return resolved;
      }
    }

    if (!billSaleId && effectiveCustomerId && organizationId) {
      const customerPrice = await resolveCustomerLastSaleReturnPrice(
        supabase,
        { organizationId, customerId: effectiveCustomerId, variantId },
        { useOriginalPrice },
      );
      if (customerPrice != null) return customerPrice;
    }

    let query = supabase
      .from("sale_items")
      .select("unit_price, per_qty_net_amount, line_total, quantity, net_after_discount, discount_percent")
      .eq("variant_id", variantId)
      .is("deleted_at", null);

    if (billSaleId) {
      query = query.eq("sale_id", billSaleId);
    } else {
      query = query.order("created_at", { ascending: false }).limit(1);
    }

    const { data: saleItemData } = await query.maybeSingle();

    if (saleItemData) {
      const resolved = resolveSaleReturnUnitPrice(saleItemData, priceOpts);
      if (resolved > 0) return resolved;
    }
    return fallbackPrice;
  };

  const openStockIssueDialog = (issue: StockIssuePresentation) => {
    setStockIssuePresentation(issue);
    setShowStockIssueDialog(true);
  };

  const getReturnCartQtyForVariant = (variantId: string, items = returnItems) =>
    items.reduce((sum, item) => (item.variantId === variantId ? sum + item.quantity : sum), 0);

  const checkReturnStockCeiling = async (
    variantId: string,
    productName: string,
    size: string,
    proposedTotalCartQty: number,
  ): Promise<boolean> => {
    const result = await validateStockCeiling(supabase, variantId, proposedTotalCartQty, "Sale Return");
    if (!result.valid && result.currentStock !== undefined && result.maxAllowed !== undefined) {
      openStockIssueDialog(
        buildStockCeilingValidationIssue(
          productName,
          size,
          result.currentStock,
          proposedTotalCartQty,
          result.maxAllowed,
        ),
      );
      return false;
    }
    return true;
  };

  /**
   * When a specific bill is loaded (billSaleId set), every item added to the
   * return must have actually been sold on that bill, and the total returned
   * quantity for a variant can never exceed what that bill actually sold.
   * Returns false (and shows the exact reason) when either check fails —
   * this BLOCKS the add, it does not just warn and continue.
   */
  const checkVariantAgainstBill = (
    variantId: string,
    barcode: string | null,
    proposedTotalCartQty: number,
  ): boolean => {
    if (!billSaleId || billItems.length === 0) return true;

    const soldQty = soldQtyOnLoadedSaleReturnBill(billItems, variantId, barcode);
    const gate = gateSaleReturnAgainstBillSold(soldQty, proposedTotalCartQty);

    if (gate === "not-sold") {
      toast({
        title: "Not in this sale",
        description: "This barcode or product is not in the selected sale.",
        variant: "destructive",
      });
      return false;
    }

    if (gate === "over-limit") {
      toast({
        title: "Return limit reached",
        description:
          soldQty === 1
            ? "Only 1 was sold on this bill — it has already been added to the return."
            : `Only ${soldQty} were sold on this bill — you've already added the maximum to the return.`,
        variant: "destructive",
      });
      return false;
    }

    return true;
  };

  /**
   * When NO specific bill is loaded — the common case, scanning a barcode
   * directly without opening a bill first — checkVariantAgainstBill is a
   * no-op. This is the actual gate for that flow: the variant must have been
   * sold at least once (ever, org-wide), and the total added to this return
   * can never exceed sold-minus-already-returned across ALL prior return
   * transactions, not just what's in this session's cart.
   */
  const checkVariantAgainstSoldHistory = async (
    variantId: string,
    barcode: string | null,
    proposedTotalCartQty: number,
  ): Promise<boolean> => {
    if (billSaleId && billItems.length > 0) return true; // bill-scoped check already covers this case

    if (!organizationId) return true;

    try {
      const { sold, maxReturnable } = await countSoldAndReturnedForSaleReturn(
        organizationId,
        variantId,
        barcode || "",
      );

      const gate = gateSaleReturnAgainstHistory(sold, maxReturnable, proposedTotalCartQty);

      if (gate === "not-sold") {
        toast({
          title: "Not in this sale",
          description: "This barcode or product has not been sold — it can't be added to a return.",
          variant: "destructive",
        });
        return false;
      }

      if (gate === "over-limit") {
        toast({
          title: "Return limit reached",
          description:
            maxReturnable <= 0
              ? "All sold units of this item have already been returned."
              : `Only ${maxReturnable} more can be returned — the rest of what was sold has already been returned.`,
          variant: "destructive",
        });
        return false;
      }
    } catch (err) {
      console.error("Sale-return sold-history check failed:", err);
      // Fail open on a network/query error — don't block a legitimate return
      // over a transient failure, matching how checkReturnStockCeiling behaves.
    }

    // Settings → Sale "Company barcode returns need this shop's bill": a universal code (Jockey…)
    // is in every shop, so "this shop sold it once" is no proof. Needs customer / mobile here.
    const ownShopProblem = await checkOwnShopProof({
      saleSettings,
      organizationId,
      variantId,
      barcode,
      proposedTotalCartQty,
      proof: { customerId: effectiveCustomerId, customerName: effectiveCustomerName, customerPhone },
    });
    if (ownShopProblem) {
      toast({ ...ownShopProblem, variant: "destructive" });
      return false;
    }

    return true;
  };

  const addProduct = async (productId: string, variantId: string) => {
    const product = products.find(p => p.id === productId);
    const variant = variants.find(v => v.id === variantId);
    if (!product || !variant) return;

    const existingIndex = returnItems.findIndex(item => item.variantId === variantId);
    const proposedTotalCartQty = existingIndex !== -1
      ? returnItems[existingIndex].quantity + 1
      : getReturnCartQtyForVariant(variantId) + 1;

    if (!checkVariantAgainstBill(variantId, variant.barcode, proposedTotalCartQty)) return;
    if (!(await checkVariantAgainstSoldHistory(variantId, variant.barcode, proposedTotalCartQty))) return;

    const ceilingOk = await checkReturnStockCeiling(
      variantId,
      product.product_name,
      variant.size,
      proposedTotalCartQty,
    );
    if (!ceilingOk) return;

    if (existingIndex !== -1) {
      const updated = [...returnItems];
      updated[existingIndex].quantity += 1;
      updated[existingIndex].lineTotal = updated[existingIndex].quantity * updated[existingIndex].unitPrice;
      setReturnItems(updated);
      setNameSearchOpen(false);
      setBarcodeInput("");
      setTimeout(() => barcodeInputRef.current?.focus(), 100);
      return;
    }

    const unitPrice = await fetchUnitPrice(variantId, variant.sale_price);

    setReturnItems(prev => [...prev, {
      productId: product.id,
      variantId: variant.id,
      productName: product.product_name,
      size: variant.size,
      barcode: variant.barcode,
      quantity: 1,
      unitPrice,
      lineTotal: unitPrice,
    }]);
    setNameSearchOpen(false);
    setBarcodeInput("");
    setTimeout(() => barcodeInputRef.current?.focus(), 100);
  };

  const searchAndAddProduct = async (rawQuery: string, chosen?: SaleReturnBarcodeChoice) => {
    const query = rawQuery.trim();
    if (!query || !organizationId) return;
    if (processingBarcodeRef.current) return;

    processingBarcodeRef.current = true;
    barcodeScanner.markSubmitted(query);
    barcodeScanner.cancelAutoSubmit();

    try {
      // One barcode on several items (the same item at several MRPs): ask which one came back.
      // Taking the first put the stock back on the wrong price and refunded that price.
      let picked = chosen;
      if (!picked) {
        try {
          const all = await fetchSaleReturnBarcodeChoices(organizationId, query);
          const toAsk = saleReturnChoicesToAsk(all, billItems.map((b) => b.variant_id));
          if (toAsk.length > 1) {
            setPriceChoice({ barcode: query, choices: toAsk });
            setBarcodeInput("");
            return;
          }
          // A loaded bill names the item: use it even when the first match would be another.
          if (toAsk.length === 1 && all.length > 1) picked = toAsk[0];
        } catch (err) {
          console.error("Sale return barcode choices failed:", err);
        }
      }
      if (picked) {
        const p = picked;
        if (!products.find((pp) => pp.id === p.product.id)) setProducts((prev) => [...prev, p.product]);
        if (!variants.find((vv) => vv.id === p.variant.id)) setVariants((prev) => [...prev, p.variant]);
      }

      let variant: Variant | undefined = picked ? picked.variant : variants.find((v) => v.barcode === query);
      let product: Product | null | undefined = picked
        ? picked.product
        : variant
          ? products.find((p) => p.id === variant!.product_id)
          : null;

      if (!variant || !product) {
        try {
          const soldMatch = await lookupSoldVariantForSaleReturn(organizationId, query);
          if (soldMatch) {
            product = {
              id: soldMatch.product.id,
              product_name: soldMatch.product.product_name,
              brand: soldMatch.product.brand,
              hsn_code: soldMatch.product.hsn_code,
              category: soldMatch.product.category,
              style: null,
            };
            variant = {
              id: soldMatch.variant.id,
              product_id: soldMatch.variant.product_id,
              size: soldMatch.variant.size,
              sale_price: soldMatch.variant.sale_price,
              barcode: soldMatch.variant.barcode,
              gst_per: soldMatch.variant.gst_per,
            };
            if (!products.find((pp) => pp.id === product.id)) setProducts((prev) => [...prev, product!]);
            if (!variants.find((vv) => vv.id === variant.id)) setVariants((prev) => [...prev, variant!]);
          }
        } catch (err) {
          console.error("DB barcode lookup error:", err);
        }
      }

      if (!variant) {
        // Name terms: only auto-add when a single sold variant matches. Multiple
        // hits (e.g. TRACK in several sizes) must be picked from the dropdown —
        // never the first ILIKE product.
        const nameRows = flattenSaleReturnSearchRows(
          products,
          groupSaleReturnVariantsByProduct(variants),
          query,
        );
        if (nameRows.length === 1) {
          product = nameRows[0].product;
          variant = nameRows[0].variant;
        }
      }

      if (!variant || !product) {
        toast({
          title: "Product not found",
          description:
            `Barcode "${query}" is not on an active product and no sold invoice line matches it.\n\n` +
            "Load the original invoice if this is an old sticker barcode.",
          variant: "destructive",
        });
        setBarcodeInput("");
        return;
      }

      const variantId = variant.id;
      const existingIndex = returnItems.findIndex((item) => item.variantId === variantId);
      const proposedTotalCartQty = existingIndex !== -1
        ? returnItems[existingIndex].quantity + 1
        : getReturnCartQtyForVariant(variantId) + 1;

      if (!checkVariantAgainstBill(variantId, variant.barcode, proposedTotalCartQty)) {
        setBarcodeInput("");
        return;
      }
      if (!(await checkVariantAgainstSoldHistory(variantId, variant.barcode, proposedTotalCartQty))) {
        setBarcodeInput("");
        return;
      }

      if (existingIndex !== -1) {
        setReturnItems((prev) =>
          prev.map((item) =>
            item.variantId === variantId
              ? {
                  ...item,
                  quantity: item.quantity + 1,
                  lineTotal: (item.quantity + 1) * item.unitPrice,
                }
              : item,
          ),
        );
      } else {
        const unitPrice = await fetchUnitPrice(variant.id, variant.sale_price);
        setReturnItems((prev) => [
          ...prev,
          {
            productId: product!.id,
            variantId,
            productName: product!.product_name,
            size: variant!.size,
            barcode: variant!.barcode,
            quantity: 1,
            unitPrice,
            lineTotal: unitPrice,
          },
        ]);
      }

      setBarcodeInput("");
      setNameSearchOpen(false);
      setTimeout(() => barcodeInputRef.current?.focus(), 50);
    } finally {
      setTimeout(() => {
        processingBarcodeRef.current = false;
      }, 150);
    }
  };

  const submitScanBox = (raw: string) => {
    const action = resolveSaleReturnBarcodeEnterAction(
      raw,
      barcodeNameSearchRows.length,
      selectedSearchIndex,
    );
    if (action.kind === "noop") return;
    if (action.kind === "exact-barcode") {
      setNameSearchOpen(false);
      void searchAndAddProduct(action.term);
      return;
    }
    if (action.kind === "pick-row") {
      const row = barcodeNameSearchRows[action.index];
      if (row) {
        setNameSearchOpen(false);
        void addProduct(row.product.id, row.variant.id);
      }
      return;
    }
    toast({
      title: "Product not found",
      description: `No sold product matches "${action.term}". Scan a barcode or pick a name from the list.`,
      variant: "destructive",
    });
  };

  const handleBarcodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    barcodeScanner.cancelAutoSubmit();
    submitScanBox(barcodeInput);
  };

  const updateQuantity = async (index: number, qty: number) => {
    if (qty < 1) return;
    const item = returnItems[index];
    if (!item) return;

    if (qty > item.quantity) {
      const proposedTotalCartQty = returnItems.reduce((sum, row, idx) => {
        if (row.variantId !== item.variantId) return sum;
        return sum + (idx === index ? qty : row.quantity);
      }, 0);

      if (!checkVariantAgainstBill(item.variantId, item.barcode, proposedTotalCartQty)) return;
      if (!(await checkVariantAgainstSoldHistory(item.variantId, item.barcode, proposedTotalCartQty))) return;

      const ceilingOk = await checkReturnStockCeiling(
        item.variantId,
        item.productName,
        item.size,
        proposedTotalCartQty,
      );
      if (!ceilingOk) return;
    }

    const updated = [...returnItems];
    updated[index].quantity = qty;
    updated[index].lineTotal = qty * updated[index].unitPrice;
    setReturnItems(updated);
  };

  const updateUnitPrice = (index: number, unitPrice: number) => {
    if (!Number.isFinite(unitPrice) || unitPrice < 0) return;
    const item = returnItems[index];
    if (!item) return;
    const updated = [...returnItems];
    updated[index].unitPrice = unitPrice;
    updated[index].lineTotal = item.quantity * unitPrice;
    setReturnItems(updated);
  };

  const removeItem = (index: number) => {
    setReturnItems(prev => prev.filter((_, i) => i !== index));
  };

  const totalAmount = returnItems.reduce((sum, item) => sum + item.lineTotal, 0);

  const handleSaveReturn = async () => {
    // PRIMARY GUARD: synchronous ref (React state updates are async — `saving` check is insufficient against rapid double-clicks)
    if (savingRef.current) return;
    if (saving) return;
    savingRef.current = true;
    try {
      await handleSaveReturnInner();
    } finally {
      savingRef.current = false;
    }
  };

  const handleSaveReturnInner = async () => {
    if (returnItems.length === 0 && !appliedCreditNoteId) {
      toast({ title: "Error", description: "Add items to return or select a pending credit note", variant: "destructive" });
      return;
    }

    // Settings → POS "S/R needs customer, mobile or bill no." (default off).
    if (
      returnItems.length > 0 &&
      posSrNeedsParty(saleSettings as PosSrPartySettings, {
        customerId: effectiveCustomerId,
        customerName: effectiveCustomerName,
        customerPhone,
        originalSaleId: billSaleId,
      })
    ) {
      toast({
        title: "Customer or bill no. needed",
        description:
          "Select the customer (name or mobile), or type the original Sale Bill No and press Lookup, then save the return.",
        variant: "destructive",
      });
      return;
    }

    // Company-barcode lines added before the customer was cleared / changed: check them again
    // against what is on the window now (bill loaded, customer or mobile).
    if (returnItems.length > 0 && isOwnShopProofRequired(saleSettings) && !(billSaleId && billItems.length > 0)) {
      const qtyBySku = new Map<string, { barcode: string | null; qty: number }>();
      for (const it of returnItems) {
        const prev = qtyBySku.get(it.variantId);
        qtyBySku.set(it.variantId, { barcode: prev?.barcode ?? it.barcode, qty: (prev?.qty ?? 0) + it.quantity });
      }
      for (const [variantId, { barcode, qty }] of qtyBySku) {
        const problem = await checkOwnShopProof({
          saleSettings,
          organizationId,
          variantId,
          barcode,
          proposedTotalCartQty: qty,
          proof: { customerId: effectiveCustomerId, customerName: effectiveCustomerName, customerPhone },
        });
        if (problem) {
          const name = returnItems.find((it) => it.variantId === variantId)?.productName;
          toast({
            title: problem.title,
            description: name ? `${name}: ${problem.description}` : problem.description,
            variant: "destructive",
          });
          return;
        }
      }
    }

    // Credit Note path REQUIRES a customer (otherwise the credit cannot be tracked/applied later).
    // Cash refund and S/R Exchange do not require a customer (walk-in OK).
    if (refundType === "credit_note" && returnItems.length > 0 && !effectiveCustomerId) {
      toast({
        title: "Customer Required",
        description: "Please select a customer to generate a Credit Note. Cash refund and exchange do not need a customer.",
        variant: "destructive",
      });
      return;
    }

    // If only applying a credit note (no return items), skip the full return flow
    if (returnItems.length === 0 && appliedCreditNoteId) {
      const cn = pendingCreditNotes.find(c => c.id === appliedCreditNoteId);
      if (!cn) return;
      const redeemAmount = Math.max(0, Math.min(appliedCreditAmount || cn.creditAmount, cn.creditAmount));
      if (redeemAmount <= 0) {
        toast({ title: "Invalid", description: "Redeem amount must be greater than 0", variant: "destructive" });
        return;
      }
      const isPartial = redeemAmount < cn.creditAmount;
      setSaving(true);
      try {
        // Reduce / close the return BEFORE spending it. Checked: if this write failed, the
        // credit would be applied while the return still showed the full amount (spendable twice).
        if (isPartial) {
          // Keep SR pending, reduce its net_amount by what's being redeemed now
          const { error: srReduceErr } = await supabase.from("sale_returns").update({
            net_amount: cn.creditAmount - redeemAmount,
          } as any).eq("id", cn.id);
          if (srReduceErr) throw srReduceErr;
        } else {
          const { error: srCloseErr } = await supabase.from("sale_returns").update({
            credit_status: "adjusted",
          }).eq("id", cn.id);
          if (srCloseErr) throw srCloseErr;
        }

        const targetSaleId = billSaleId || posCurrentSaleId || null;
        if (targetSaleId) {
          await applyCnViaAdjustInvoice(
            cn.id,
            cn.creditNoteId,
            redeemAmount,
            targetSaleId,
            { returnNumber: cn.returnNumber, creditAmount: cn.creditAmount },
          );
        }

        toast({
          title: "Credit Note Applied",
          description: `${cn.returnNumber} — ₹${Math.round(redeemAmount).toLocaleString("en-IN")} applied to current bill${isPartial ? ` (₹${Math.round(cn.creditAmount - redeemAmount).toLocaleString("en-IN")} remaining)` : ""}`,
        });
        onReturnSaved(redeemAmount, cn.returnNumber, "credit_note");
        onOpenChange(false);
      } catch (err: any) {
        toast({ title: "Error", description: err.message || "Failed to apply credit note", variant: "destructive" });
      } finally {
        setSaving(false);
      }
      return;
    }

    // Stock ceiling validation — ensure return won't push stock above purchased qty
    const aggregatedReturnQty = new Map<string, { qty: number; label: string }>();
    for (const item of returnItems) {
      const existing = aggregatedReturnQty.get(item.variantId);
      if (existing) {
        existing.qty += item.quantity;
      } else {
        aggregatedReturnQty.set(item.variantId, {
          qty: item.quantity,
          label: `${item.productName} (${item.size})`,
        });
      }
    }

    for (const [variantId, { qty, label }] of aggregatedReturnQty) {
      const result = await validateStockCeiling(supabase, variantId, qty, "Sale Return");
      if (!result.valid) {
        openStockIssueDialog(
          result.currentStock !== undefined && result.maxAllowed !== undefined
            ? buildStockCeilingValidationIssue(label, "", result.currentStock, qty, result.maxAllowed)
            : presentationFromUnknownStockError(result.reason || "Stock ceiling exceeded", label),
        );
        return;
      }
    }

    setSaving(true);
    let createdReturnId: string | null = null;
    let savedCreditNoteNumber: string | null = null;
    let savedCreditNoteId: string | null = null;
    try {
      if (billSaleId || billNumber.trim()) {
        let saleCheckQuery = supabase
          .from("sales")
          .select("id, sale_number, is_cancelled, payment_status")
          .eq("organization_id", organizationId)
          .is("deleted_at", null);
        if (billSaleId) {
          saleCheckQuery = saleCheckQuery.eq("id", billSaleId);
        } else {
          saleCheckQuery = saleCheckQuery.eq("sale_number", billNumber.trim());
        }
        const { data: linkedSale } = await saleCheckQuery.maybeSingle();
        if (linkedSale && isSaleInvoiceCancelled(linkedSale)) {
          toast({
            title: "Invoice Cancelled",
            description: `Invoice ${linkedSale.sale_number} is cancelled. Sale return is not allowed.`,
            variant: "destructive",
          });
          return;
        }
      }


      const grossAmount = totalAmount;
      const gstAmount = returnItems.reduce((sum, item) => {
        const v = variants.find(vv => vv.id === item.variantId);
        const gstPer = v?.gst_per || 0;
        return sum + (item.lineTotal - (item.lineTotal / (1 + gstPer / 100)));
      }, 0);

      // Strict status transitions:
      // - cash_refund => refunded
      // - exchange => adjusted (later linked to final sale at save time)
      // - credit_note => pending (credit is available until consumed)
      const creditStatus =
        refundType === "cash_refund" ? "refunded" :
        refundType === "exchange" ? "adjusted" :
        "pending";

      const paymentMethodForReturn =
        refundType === "cash_refund" ? directRefundPaymentMethod : null;

      const returnHeader: Record<string, unknown> = {
        organization_id: organizationId,
        customer_id: effectiveCustomerId || null,
        customer_name: effectiveCustomerName || "Walk-in Customer",
        // After "Close the day" a return belongs to the next open day, like a new POS bill.
        return_date: posBusinessDay.billDay ?? istCalendarYmd(),
        gross_amount: grossAmount,
        gst_amount: gstAmount,
        net_amount: grossAmount,
        refund_type: refundType,
        payment_method: paymentMethodForReturn,
        credit_status: creditStatus,
        // Do not bind to the original bill id. For exchange flow this is
        // linked later to the newly created sale via consumeSaleReturnAdjustments.
        linked_sale_id: null,
        original_sale_number: billSaleId ? billNumber.trim() : null,
      };
      const buildReturnItems = (returnId: string) => returnItems.map(item => {
        const v = variants.find(vv => vv.id === item.variantId);
        return {
          return_id: returnId,
          product_id: item.productId,
          variant_id: item.variantId,
          product_name: item.productName,
          size: item.size,
          barcode: item.barcode,
          quantity: item.quantity,
          unit_price: item.unitPrice,
          gst_percent: v?.gst_per || 0,
          line_total: item.lineTotal,
        };
      });

      // Plan Phase 2 (returns): number, header and lines in one database transaction, so a
      // return is never left without its lines and two counters never share a number.
      // Falls back to the old steps while the SQL is missing or "One-step bill save" is off.
      let returnNumber = "";
      let savedReturn: (Record<string, unknown> & { id: string }) | null = null;
      if (isAtomicBillSaveEnabled((settingsData as { sale_settings?: Record<string, unknown> } | null)?.sale_settings)) {
        const atomic = await saveReturnWithItemsAtomic(
          supabase,
          "sale_return",
          organizationId,
          returnHeader,
          buildReturnItems(ATOMIC_RETURN_ID_PLACEHOLDER),
        );
        if (atomic) {
          savedReturn = atomic.row;
          returnNumber = atomic.returnNumber;
          createdReturnId = atomic.row.id;
        }
      }
      if (!savedReturn) {
        const { data: rn, error: rnError } = await supabase
          .rpc('generate_sale_return_number', { p_organization_id: organizationId });
        if (rnError) throw rnError;
        returnNumber = String(rn || "");

        const { data: insertedReturn, error: returnError } = await supabase
          .from("sale_returns")
          .insert({ ...returnHeader, return_number: returnNumber } as any)
          .select()
          .single();

        if (returnError) throw returnError;
        createdReturnId = insertedReturn.id;

        const { error: itemsError } = await supabase
          .from("sale_return_items")
          .insert(buildReturnItems(insertedReturn.id));

        if (itemsError) throw itemsError;
        savedReturn = insertedReturn as Record<string, unknown> & { id: string };
      }
      const returnData = savedReturn;

      const returnDateYmd =
        (returnData as { return_date?: string }).return_date || istCalendarYmd();
      const acctSaleReturn = await getAccountingEngineSettingsRow(organizationId, supabase);
      if (isAccountingEngineEnabled(acctSaleReturn as { accounting_engine_enabled?: boolean } | null)) {
        try {
          await recordSaleReturnJournalEntry(
            returnData.id,
            organizationId,
            grossAmount,
            refundType,
            returnDateYmd,
            `Sale return ${returnNumber}`,
            supabase,
            paymentMethodForReturn
          );
          await bestEffortWrite(
            "floating-sale-return:journal-posted",
            () => supabase.from("sale_returns").update({ journal_status: "posted", journal_error: null }).eq("id", returnData.id),
            { organizationId, recordId: returnData.id },
          );
        } catch (glErr) {
          // The outer catch removes the return (journal, lines, header) and shows the error.
          throw glErr;
        }
      }

      // Stock is restored automatically by the database trigger
      // (restore_stock_on_sale_return) — no manual increment needed

      // For cash_refund: create payment voucher so ledger balance updates
      if (refundType === "cash_refund" && effectiveCustomerId) {
        try {
          const refundDateYmd = returnDateYmd;
          const { error: refundVoucherErr } = await insertVoucherRetryingNumber(supabase, {
        type: "cn_refund",
        date: refundDateYmd,
        // A number another cashier took in the meantime is replaced by a fresh one.
        write: (rfNumber) => supabase.from("voucher_entries").insert({
            organization_id: organizationId,
            voucher_number: String(rfNumber || `RF/${refundDateYmd}`),
            voucher_type: "payment",
            voucher_date: refundDateYmd,
            reference_type: "customer",
            reference_id: effectiveCustomerId,
            description: `Refund paid for sale return: ${returnNumber}`,
            total_amount: grossAmount,
            payment_method: directRefundPaymentMethod,
          }),
      });
          if (refundVoucherErr) throw refundVoucherErr;
        } catch (vErr) {
          console.error("Refund voucher failed:", vErr);
          void logError({ operation: "floating-sale-return:refund-voucher", organizationId, additionalContext: { return_id: returnData.id } }, vErr);
          toast({
            title: "Refund not in ledger",
            description: `Return ${returnNumber} was saved, but the cash refund entry could not be recorded. Add it in Accounts → Payments.`,
            variant: "destructive",
          });
        }
      }

      // For credit_note: create a real credit_notes record but keep sale_return
      // in pending status so it can be consumed in future payments/sales.
      if (refundType === "credit_note" && effectiveCustomerId) {
        try {
          const { data: cnNumber } = await supabase
            .rpc('generate_credit_note_number', { p_organization_id: organizationId });
          savedCreditNoteNumber = cnNumber ? String(cnNumber) : null;

          const { data: creditNote } = await supabase
            .from('credit_notes')
            .insert({
              organization_id: organizationId,
              credit_note_number: cnNumber,
              sale_id: billSaleId || null,
              customer_id: effectiveCustomerId,
              customer_name: effectiveCustomerName || 'Walk-in Customer',
              credit_amount: grossAmount,
              used_amount: 0,
              status: 'active',
              notes: `Credit note from sale return ${returnNumber}`,
            } as any)
            .select('id')
            .single();

          if (creditNote) {
            savedCreditNoteId = creditNote.id;
            const { error: linkCnErr } = await supabase
              .from('sale_returns')
              .update({
                credit_status: 'pending',
                credit_note_id: creditNote.id,
                linked_sale_id: null,
              } as any)
              .eq('id', returnData.id);
            if (linkCnErr) throw linkCnErr;
          }

          // Auto-apply this CN against the original bill's outstanding balance
          // so the source sale flips to Paid and the SR settlement is resolved.
          // Any remainder stays on the credit note as customer credit (refund payable).
          if (creditNote && billSaleId) {
            try {
              const { data: saleRow } = await supabase
                .from('sales')
                .select('net_amount, paid_amount, credit_note_amount, sale_return_adjust')
                .eq('id', billSaleId)
                .maybeSingle();
              if (saleRow) {
                const outstanding = Math.max(
                  0,
                  Number((saleRow as any).net_amount || 0)
                    - Number((saleRow as any).paid_amount || 0)
                    - Number((saleRow as any).credit_note_amount || 0)
                    - Number((saleRow as any).sale_return_adjust || 0)
                );
                const applyAmt = Math.min(grossAmount, outstanding);
                if (applyAmt > 0) {
                  const { data: applyRes, error: applyErr } = await supabase.rpc(
                    'apply_credit_note_to_sale',
                    {
                      p_customer_id: effectiveCustomerId,
                      p_sale_id: billSaleId,
                      p_apply_amount: applyAmt,
                      p_organization_id: organizationId,
                    }
                  );
                  if (applyErr) throw applyErr;
                  const appliedNum = Number((applyRes as any)?.applied_amount) || 0;
                  if (appliedNum <= 0.01) {
                    // Do not mark return adjusted when nothing was applied — keeps CN spendable once.
                    console.warn('Auto-apply CN to original sale applied ₹0; leaving return pending');
                  } else {
                  const fullyConsumed = appliedNum >= grossAmount - 0.01;
                  await bestEffortWrite(
                    "floating-sale-return:auto-apply-status",
                    () =>
                      supabase
                        .from('sale_returns')
                        .update({
                          credit_status: fullyConsumed ? 'adjusted' : 'adjusted_outstanding',
                          linked_sale_id: billSaleId,
                        } as any)
                        .eq('id', returnData.id),
                    { organizationId, recordId: returnData.id },
                  );

                  // Defensive: ensure the sale flips to completed when fully settled.
                  // (The RPC sets payment_status, but downstream voucher triggers can
                  // recompute it from receipt sums and leave a stale 'partial' state.)
                  const newPaid = Number((saleRow as any).paid_amount || 0) + appliedNum;
                  const netAmt = Number((saleRow as any).net_amount || 0);
                  const sra = Number((saleRow as any).sale_return_adjust || 0);
                  if (newPaid + sra >= netAmt - 1) {
                    await bestEffortWrite(
                      "floating-sale-return:sale-completed",
                      () => supabase.from('sales').update({ payment_status: 'completed' } as any).eq('id', billSaleId),
                      { organizationId, recordId: billSaleId },
                    );
                  }
                  }
                }
              }
            } catch (autoApplyErr) {
              console.error('Auto-apply CN to original sale failed:', autoApplyErr);
            }
          }
        } catch (cnErr) {
          console.error('Credit note creation failed:', cnErr);
          void logError({ operation: "floating-sale-return:credit-note", organizationId, additionalContext: { return_id: returnData.id } }, cnErr);
          toast({
            title: "Credit note problem",
            description: `Return ${returnNumber} was saved, but its credit note could not be set up fully. Check Sale Returns before using this credit.`,
            variant: "destructive",
          });
        }
      }

      // Apply pending credit note if one was selected alongside this return
      if (appliedCreditNoteId && effectiveCustomerId) {
        try {
          const cn = pendingCreditNotes.find(c => c.id === appliedCreditNoteId);
          if (cn) {
            const redeemAmount = Math.max(0, Math.min(appliedCreditAmount || cn.creditAmount, cn.creditAmount));
            const isPartial = redeemAmount < cn.creditAmount;
            // Checked before spending, as in the apply-only path above.
            if (isPartial) {
              const { error: srReduceErr } = await supabase.from("sale_returns").update({
                net_amount: cn.creditAmount - redeemAmount,
              } as any).eq("id", cn.id);
              if (srReduceErr) throw srReduceErr;
            } else {
              const { error: srCloseErr } = await supabase
                .from("sale_returns")
                .update({
                  credit_status: "adjusted",
                  linked_sale_id: null,
                })
                .eq("id", cn.id);
              if (srCloseErr) throw srCloseErr;
            }

            const targetSaleId = billSaleId || posCurrentSaleId || null;
            if (targetSaleId) {
              await applyCnViaAdjustInvoice(
                cn.id,
                cn.creditNoteId,
                redeemAmount,
                targetSaleId,
                { returnNumber: cn.returnNumber, creditAmount: cn.creditAmount },
              );
            }
          }
        } catch (cnErr) {
          console.error("Credit note apply failed:", cnErr);
          void logError({ operation: "floating-sale-return:apply-credit-note", organizationId, additionalContext: { credit_note_return_id: appliedCreditNoteId } }, cnErr);
          toast({
            title: "Credit note not applied",
            description: "The return was saved, but the selected credit note could not be applied to this bill. Check its balance in Sale Returns before using it again.",
            variant: "destructive",
          });
        }
      }

      const refundLabel =
        refundType === "cash_refund" ? "Direct refund" : refundType === "exchange" ? "Exchange" : "Credit Note";
      // Goods of a loaded bill came back: the points that bill earned follow.
      if (organizationId && billSaleId && billNumber.trim()) {
        void syncBillPointsAfterReturn(supabase as never, {
          organizationId,
          saleNumber: billNumber,
          reason: `goods returned ${returnNumber}`,
          saleSettings: saleSettings ?? null,
        }).catch((e) => console.error("Points after sale return failed (non-blocking):", e));
      }
      toast({ title: "Return Saved", description: `Return ${returnNumber} — ₹${Math.round(grossAmount)} (${refundLabel})` });

      if (
        refundType === "credit_note" &&
        savedCreditNoteId &&
        savedCreditNoteNumber &&
        effectiveCustomerId &&
        sendCnWhatsApp &&
        canSendCnWhatsApp
      ) {
        // In the background: the window closes now, the result arrives as a toast.
        const cnNumberForMsg = savedCreditNoteNumber;
        void sendCreditNoteWhatsApp(supabase, {
          organizationId,
          customerId: effectiveCustomerId,
          creditNoteId: savedCreditNoteId,
          message: buildCreditNoteWhatsAppMessage({
            shopName: currentOrganization?.name || "",
            customerName: effectiveCustomerName || "",
            creditNoteNumber: cnNumberForMsg,
            returnNumber,
            amount: grossAmount,
            returnDate: returnDateYmd,
            originalBillNumber: billSaleId ? billNumber.trim() : null,
            itemCount: returnItems.reduce((sum, item) => sum + item.quantity, 0),
          }),
        }).then((res) => {
          if (res.status === "sent") {
            toast({ title: "WhatsApp sent", description: `Credit note ${cnNumberForMsg} sent to the customer` });
          } else if (res.status === "no_phone") {
            toast({ title: "WhatsApp not sent", description: "The customer has no phone number saved.", variant: "destructive" });
          } else {
            toast({ title: "WhatsApp not sent", description: res.message || "Check Settings → WhatsApp.", variant: "destructive" });
          }
        });
      }
      const effectiveReturnAmount = returnItems.length === 0 ? appliedCreditAmount : grossAmount;
      const effectiveRefundType: RefundType = returnItems.length === 0 ? "credit_note" : refundType;

      if (
        returnItems.length > 0 &&
        (effectiveRefundType === "credit_note" || effectiveRefundType === "cash_refund")
      ) {
        triggerReturnPrint({
          return_number: returnNumber,
          credit_note_number: savedCreditNoteNumber,
          customer_name: effectiveCustomerName || "Walk-in Customer",
          original_sale_number: billSaleId ? billNumber.trim() : null,
          return_date: returnDateYmd,
          gross_amount: grossAmount,
          gst_amount: gstAmount,
          net_amount: grossAmount,
          notes: null,
          refund_type: effectiveRefundType,
          payment_method:
            effectiveRefundType === "cash_refund" ? directRefundPaymentMethod : null,
          items: returnItems.map((item) => {
            const v = variants.find((vv) => vv.id === item.variantId);
            return {
              product_name: item.productName,
              size: item.size,
              color: null,
              barcode: item.barcode,
              quantity: item.quantity,
              unit_price: item.unitPrice,
              gst_percent: v?.gst_per || 0,
              line_total: item.lineTotal,
            };
          }),
        });
      }

      onReturnSaved(effectiveReturnAmount, returnNumber, effectiveRefundType, createdReturnId || undefined);
      onOpenChange(false);
    } catch (error: any) {
      console.error("Error saving return:", error);
      // Clean up orphan parent record if it was created but items failed
      if (createdReturnId) {
        try {
          await deleteJournalEntryByReference(organizationId, "SaleReturn", createdReturnId, supabase);
          const returnId = createdReturnId;
          const ctx = { organizationId, recordId: returnId };
          await rollbackStep("floating-sale-return:lines", () => supabase.from("sale_return_items").delete().eq("return_id", returnId), ctx);
          await rollbackStep("floating-sale-return:header", () => supabase.from("sale_returns").delete().eq("id", returnId), ctx);
        } catch (cleanupErr) {
          console.error("Cleanup failed:", cleanupErr);
        }
      }
      const errMsg = error?.details || error?.hint || error?.message || "Failed to save sale return";
      if (/stock ceiling exceeded/i.test(errMsg)) {
        const variantMatch = errMsg.match(/variant ([a-f0-9-]+)/i);
        const matchingItem = variantMatch?.[1]
          ? returnItems.find((item) => item.variantId === variantMatch[1])
          : undefined;
        const productLabel = matchingItem
          ? `${matchingItem.productName} (${matchingItem.size})`
          : undefined;
        openStockIssueDialog(presentationFromUnknownStockError(errMsg, productLabel));
      } else {
        toast({ title: "Error", description: errMsg, variant: "destructive" });
      }
    } finally {
      setSaving(false);
    }
  };

  const variantsByProduct = useMemo(
    () => groupSaleReturnVariantsByProduct(variants),
    [variants],
  );

  const barcodeNameSearchRows = useMemo(
    () => flattenSaleReturnSearchRows(products, variantsByProduct, barcodeInput),
    [products, variantsByProduct, barcodeInput],
  );

  useEffect(() => {
    if (selectedSearchIndex >= barcodeNameSearchRows.length) {
      setSelectedSearchIndex(Math.max(0, barcodeNameSearchRows.length - 1));
    }
  }, [barcodeNameSearchRows.length, selectedSearchIndex]);

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sale-return-premium max-w-5xl w-[96vw] p-0 gap-0 max-h-[92vh] flex flex-col overflow-hidden"
        data-testid="sale-return-window"
      >
        <DialogHeader className="sr-titlebar space-y-0 text-left">
          <div className="flex items-center justify-between w-full gap-3">
            <DialogTitle className="flex items-center gap-2 min-w-0 text-white">
              <RotateCcwIcon className="h-5 w-5 shrink-0" />
              <span className="shrink-0">Sale Return</span>
              {effectiveCustomerName && <span className="sr-title-party truncate">{effectiveCustomerName}</span>}
            </DialogTitle>
            <a
              href={getOrgPath("/sale-returns")}
              target="_blank"
              rel="noopener noreferrer"
              className="sr-dashboard-link shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              View S/R Dashboard ↗
            </a>
          </div>
        </DialogHeader>

        <div className="sr-body flex-1 min-h-0 overflow-y-auto">
        {/* Top row: customer + original bill, side by side */}
        <div className={cn("sr-card sr-top-row grid gap-3", !customerId && "md:grid-cols-2")}>
        {/* Inline Customer Picker — only when no customer was passed from POS */}
        {!customerId && (
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2 mb-1">
              <Label className="sr-label flex items-center gap-1">
                Customer
                <span className="text-destructive">*</span>
                <span className="sr-hint">(needed for Credit Note)</span>
              </Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs text-primary shrink-0"
                onClick={openQuickAddCustomer}
              >
                <UserPlus className="h-3.5 w-3.5 mr-1" />
                New customer
              </Button>
            </div>
            <Popover open={customerSearchOpen} onOpenChange={setCustomerSearchOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="sr-field w-full justify-between"
                  data-testid="sale-return-customer-picker"
                >
                  <span className={cn("truncate", !pickedCustomerName && "sr-placeholder")}>
                    {pickedCustomerName || "Search customer by name or phone..."}
                  </span>
                  <Search className="h-4 w-4 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[460px] p-0" align="start">
                <Command shouldFilter={false}>
                  <CommandInput
                    placeholder="Type name or phone..."
                    value={customerSearchTerm}
                    onValueChange={setCustomerSearchTerm}
                  />
                  <CommandList>
                    <CommandEmpty>No customers found</CommandEmpty>
                    <CommandGroup>
                      <CommandItem
                        onSelect={openQuickAddCustomer}
                        className="text-primary font-medium"
                      >
                        <UserPlus className="h-4 w-4 mr-2 shrink-0" />
                        Add new customer...
                      </CommandItem>
                      {pickedCustomerId && (
                        <CommandItem
                          onSelect={() => {
                            setPickedCustomerId(null);
                            setPickedCustomerName(null);
                            setCustomerSearchOpen(false);
                          }}
                          className="text-destructive"
                        >
                          ✕ Clear customer (Walk-in)
                        </CommandItem>
                      )}
                      {customerOptions.map((c) => (
                        <CommandItem
                          key={c.id}
                          onSelect={() => {
                            setPickedCustomerId(c.id);
                            setPickedCustomerName(c.customer_name);
                            setCustomerSearchOpen(false);
                            setCustomerSearchTerm("");
                          }}
                          className="flex justify-between"
                        >
                          <span className="truncate">{c.customer_name}</span>
                          {c.phone && (
                            <span className="text-xs text-muted-foreground ml-2">{c.phone}</span>
                          )}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>
        )}

        {/* Bill Number Lookup */}
        <div className="flex gap-2 items-end min-w-0">
          <div className="flex-1 min-w-0">
            <Label className="sr-label block mb-1 truncate">
              Original Sale Bill No
              <span className="sr-hint">
                {srPartyRequired
                  ? "(or select customer / mobile — one is needed)"
                  : "(optional)"}
              </span>
            </Label>
            <div className="relative">
              <FileText className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                type="text"
                placeholder="e.g. POS/25-26/52"
                value={billNumber}
                onChange={(e) => setBillNumber(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); lookupBillNumber(); } }}
                className="sr-field pl-9"
              />
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" className="sr-btn" onClick={lookupBillNumber} disabled={billLookupLoading || !billNumber.trim()}>
            {billLookupLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Lookup"}
          </Button>
          {billSaleId && billItems.length > 0 && (
            <span className="text-xs text-green-600 font-semibold whitespace-nowrap pb-3">✓ {billItems.length} items</span>
          )}
        </div>
        </div>

        {/* Main area: items on the left, refund type + credit notes on the right */}
        <div className="sr-main grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-3 min-w-0">

        {/* Bill Items Quick-Select Panel */}
        {billSaleId && billItems.length > 0 && (
          <div className="sr-card sr-bill-items space-y-1 max-h-44 overflow-y-auto">
            <p className="sr-label px-1 mb-1">Bill items — tap to add for return</p>
            {billItems.map((bi, idx) => {
              const alreadyAdded = returnItems.some(r => r.variantId === bi.variant_id);
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={alreadyAdded}
                  onClick={() => addProduct(bi.product_id, bi.variant_id)}
                  className={cn(
                    "w-full flex items-center justify-between px-3 py-1.5 rounded-md text-sm transition-colors text-left",
                    alreadyAdded
                      ? "bg-green-100 text-green-700 opacity-60 cursor-not-allowed dark:bg-green-900/30 dark:text-green-400"
                      : "bg-background hover:bg-primary/10 border border-border"
                  )}
                >
                  <span className="font-medium truncate">{bi.product_name}</span>
                  <span className="flex items-center gap-3 shrink-0 ml-2">
                    <span className="text-xs px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 font-mono dark:bg-violet-900/30 dark:text-violet-400">{bi.size}</span>
                    <span className="text-xs text-muted-foreground">×{bi.quantity}</span>
                    <span className="text-xs font-semibold">
                      ₹{Math.round(
                        resolveSaleReturnUnitPrice(bi, {
                          useOriginalPrice,
                          billFlatDiscount,
                          billRoundOff,
                        }),
                      )}
                    </span>
                    {alreadyAdded && <span className="text-[10px] text-green-600">✓ Added</span>}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Barcode / product-name search — POS-style dropdown for name terms */}
        <form onSubmit={handleBarcodeSubmit} className="sr-scan-row flex gap-2">
          <Popover
            open={nameSearchOpen}
            onOpenChange={(next) => {
              setNameSearchOpen(next);
              if (next) setSelectedSearchIndex(0);
            }}
          >
            <PopoverAnchor asChild>
              <div className="relative flex-1">
                <Scan className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                <Input
                  ref={barcodeInputRef}
                  type="text"
                  placeholder="Scan barcode or search product name / brand / category..."
                  value={barcodeInput}
                  onChange={(e) => {
                    const newValue = e.target.value;
                    const now = Date.now();
                    const delta = now - lastInputTimeRef.current;
                    lastInputTimeRef.current = now;
                    barcodeScanner.recordKeystroke();
                    setBarcodeInput(newValue);
                    setSelectedSearchIndex(0);

                    const isScannerLike =
                      barcodeScanner.detectScannerInput(newValue, delta) ||
                      (newValue.length >= 4 && delta < 50);

                    if (isScannerLike) {
                      setNameSearchOpen(false);
                      barcodeScanner.scheduleAutoSubmit(newValue, (val) => {
                        void searchAndAddProduct(val);
                      });
                      return;
                    }

                    setNameSearchOpen(shouldSaleReturnShowNameDropdown(newValue));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      if (nameSearchOpen && barcodeNameSearchRows.length > 0) {
                        e.preventDefault();
                        setSelectedSearchIndex((prev) =>
                          Math.min(prev + 1, barcodeNameSearchRows.length - 1),
                        );
                      }
                      return;
                    }
                    if (e.key === "ArrowUp") {
                      if (nameSearchOpen && barcodeNameSearchRows.length > 0) {
                        e.preventDefault();
                        setSelectedSearchIndex((prev) => Math.max(prev - 1, 0));
                      }
                      return;
                    }
                    if (e.key === "Enter") {
                      e.preventDefault();
                      barcodeScanner.cancelAutoSubmit();
                      const value = (e.currentTarget.value || barcodeInput).trim();
                      if (!value) return;
                      submitScanBox(value);
                      return;
                    }
                    if (e.key === "Escape") {
                      barcodeScanner.cancelAutoSubmit();
                      if (nameSearchOpen) {
                        e.preventDefault();
                        e.stopPropagation();
                        setNameSearchOpen(false);
                        return;
                      }
                      setBarcodeInput("");
                      barcodeScanner.reset();
                    }
                  }}
                  className="sr-field sr-scan-input pl-9"
                  autoFocus
                  autoComplete="off"
                />
              </div>
            </PopoverAnchor>
            <PopoverContent
              className="w-[var(--radix-popover-trigger-width)] min-w-[20rem] p-0"
              align="start"
              onOpenAutoFocus={(e) => e.preventDefault()}
              onCloseAutoFocus={(e) => e.preventDefault()}
            >
              <Command shouldFilter={false}>
                <div className="hidden">
                  <CommandInput value={barcodeInput} onValueChange={() => {}} />
                </div>
                <CommandList>
                  <CommandEmpty>
                    {loading ? "Loading sold products..." : "No sold products match. Scan a barcode or try another name."}
                  </CommandEmpty>
                  <CommandGroup>
                    {barcodeNameSearchRows.length > 0 && (
                      <div className="px-3 py-1.5 text-[11px] text-muted-foreground border-b bg-muted/40 sticky top-0">
                        {barcodeNameSearchRows.length} sold item{barcodeNameSearchRows.length !== 1 ? "s" : ""}
                        {" · "}↑↓ to highlight · Enter to add
                      </div>
                    )}
                    {barcodeNameSearchRows.map((row, index) => (
                      <CommandItem
                        key={row.variant.id}
                        value={`${row.product.id}-${row.variant.id}`}
                        onSelect={() => {
                          void addProduct(row.product.id, row.variant.id);
                        }}
                        className={cn(
                          "flex justify-between cursor-pointer",
                          index === selectedSearchIndex && "bg-primary text-primary-foreground",
                        )}
                      >
                        <span className="truncate">
                          {row.product.product_name} — {row.variant.size}
                          {row.variant.barcode ? (
                            <span className={cn(
                              "ml-2 text-[11px] font-mono",
                              index === selectedSearchIndex ? "opacity-80" : "text-muted-foreground",
                            )}>
                              {row.variant.barcode}
                            </span>
                          ) : null}
                        </span>
                        <span className={cn(
                          "text-xs ml-2 tabular-nums font-mono shrink-0",
                          index === selectedSearchIndex ? "opacity-90" : "text-muted-foreground",
                        )}>
                          ₹{row.variant.sale_price}
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
          <Button type="submit" size="sm" className="sr-btn px-5">Add</Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="sr-btn"
            title="Browse sold products by name"
            onClick={() => {
              setNameSearchOpen(true);
              setSelectedSearchIndex(0);
              setTimeout(() => barcodeInputRef.current?.focus(), 0);
            }}
          >
            <Search className="h-4 w-4" />
          </Button>
        </form>

        {/* Returns already adjusted on this bill (edit): read only, new return products add to them */}
        {billSrAlready > 0.005 && (
          <div className="sr-adjusted rounded-lg border border-amber-300 bg-amber-50 overflow-hidden" data-testid="sr-already-adjusted">
            <div className="flex items-center justify-between px-3 py-1.5 text-xs font-semibold text-amber-900 border-b border-amber-200">
              <span>Already adjusted on this bill</span>
              <span>S/R ₹{Math.round(billSrAlready).toLocaleString("en-IN")}</span>
            </div>
            {billAdjustedReturns.length > 0 ? (
              <div className="max-h-40 overflow-y-auto">
                <table className="w-full text-xs">
                  <tbody>
                    {billAdjustedReturns.map((r) => (
                      <React.Fragment key={r.id}>
                        <tr className="bg-amber-100/60 text-amber-900">
                          <td className="px-3 py-1 font-semibold" colSpan={3}>{r.returnNumber || "Sale return"}</td>
                          <td className="px-3 py-1 text-right font-semibold">₹{r.netAmount.toFixed(2)}</td>
                        </tr>
                        {r.lines.map((l, i) => (
                          <tr key={`${r.id}-${i}`} className="text-slate-700">
                            <td className="px-3 py-0.5">{l.productName}</td>
                            <td className="px-2 py-0.5 text-center w-[70px]">{l.size}</td>
                            <td className="px-2 py-0.5 text-center w-[90px]">{l.quantity} × ₹{l.unitPrice.toFixed(2)}</td>
                            <td className="px-3 py-0.5 text-right w-[90px]">₹{l.lineTotal.toFixed(2)}</td>
                          </tr>
                        ))}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-3 py-1.5 text-xs text-amber-900">S/R amount on the bill (no return items found for it).</p>
            )}
            <p className="px-3 py-1 text-[11px] text-amber-800 border-t border-amber-200">
              Scan more return products below. They are added to this bill's S/R.
            </p>
          </div>
        )}

        {/* Return Items Table */}
        {returnItems.length > 0 ? (
          <div className="sr-items rounded-lg border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead className="w-[80px] text-center">Size</TableHead>
                  <TableHead className="w-[120px] text-center">Qty</TableHead>
                  <TableHead className="w-[96px] text-right">Rate</TableHead>
                  <TableHead className="w-[80px] text-right">Total</TableHead>
                  <TableHead className="w-[40px]"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {returnItems.map((item, index) => (
                  <TableRow key={item.variantId}>
                    <TableCell className="font-medium text-sm">{item.productName}</TableCell>
                    <TableCell className="text-center text-sm">{item.size}</TableCell>
                    <TableCell>
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => updateQuantity(index, item.quantity - 1)}
                          disabled={item.quantity <= 1}
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                        <Input
                          type="number"
                          value={item.quantity}
                          onChange={(e) => updateQuantity(index, parseInt(e.target.value) || 1)}
                          className="w-14 h-7 text-center text-sm"
                          min={1}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => updateQuantity(index, item.quantity + 1)}
                        >
                          <Plus className="h-3 w-3" />
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.01"
                        value={item.unitPrice}
                        onChange={(e) => {
                          const parsed = parseFloat(e.target.value);
                          if (Number.isFinite(parsed)) updateUnitPrice(index, parsed);
                        }}
                        onWheel={(e) => (e.target as HTMLInputElement).blur()}
                        className="w-[88px] h-7 text-right text-sm font-mono tabular-nums ml-auto"
                        title="Adjust return rate per unit"
                      />
                    </TableCell>
                    <TableCell className="text-right text-sm font-semibold">₹{item.lineTotal.toFixed(2)}</TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive"
                        onClick={() => removeItem(index)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <div className="sr-empty text-center py-10 text-muted-foreground">
            <Scan className="h-8 w-8 mx-auto mb-2 opacity-50" />
            <p className="text-sm font-medium">Scan barcode or search by product name to add return items</p>
          </div>
        )}
        </div>

        <div className="sr-side space-y-3 min-w-0">
        {/* Refund Type Selection */}
        <div className="sr-card">
          <Label className="sr-label mb-2 block">Refund Type</Label>
          <div className="sr-refund-types grid grid-cols-3 lg:grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => setRefundType("cash_refund")}
              className={cn(
                "flex flex-col items-start gap-0.5 px-3 py-2.5 rounded-lg border-2 text-sm font-medium transition-all text-left",
                refundType === "cash_refund"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-background text-muted-foreground hover:border-primary/40"
              )}
            >
              <span className="flex items-center gap-2">
                <Banknote className="h-4 w-4 shrink-0" />
                Direct refund
              </span>
              <span className="text-[10px] font-normal opacity-80 pl-6 leading-tight">Cash / UPI / Card / Bank</span>
            </button>
            <button
              type="button"
              onClick={() => setRefundType("credit_note")}
              className={cn(
                "flex items-center gap-2 px-3 py-2.5 rounded-lg border-2 text-sm font-medium transition-all",
                refundType === "credit_note"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-background text-muted-foreground hover:border-primary/40"
              )}
            >
              <CreditCard className="h-4 w-4" />
              Credit Note
            </button>
            <button
              type="button"
              onClick={() => setRefundType("exchange")}
              className={cn(
                "flex items-center gap-2 px-3 py-2.5 rounded-lg border-2 text-sm font-medium transition-all",
                refundType === "exchange"
                  ? "border-orange-500 bg-orange-50 text-orange-700 dark:bg-orange-900/20 dark:text-orange-400"
                  : "border-border bg-background text-muted-foreground hover:border-orange-300"
              )}
            >
              <RotateCcw className="h-4 w-4" />
              S/R Exchange
            </button>
          </div>
          {refundType === "cash_refund" && (
            <div className="mt-3 space-y-2">
              <Label className="sr-label block">Refund paid via (GL)</Label>
              <Select
                value={directRefundPaymentMethod}
                onValueChange={(v) => setDirectRefundPaymentMethod(v as DirectRefundPaymentMethod)}
              >
                <SelectTrigger className="sr-field w-full">
                  <SelectValue placeholder="Payment method" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="upi">UPI</SelectItem>
                  <SelectItem value="card">Card</SelectItem>
                  <SelectItem value="bank_transfer">Bank transfer</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                Cash posts to <span className="font-mono">1000</span>; UPI, Card, and Bank transfer post to{" "}
                <span className="font-mono">1010</span>.
              </p>
            </div>
          )}
          {refundType === "credit_note" && canSendCnWhatsApp && (
            <label className="mt-2 flex items-center gap-2 text-xs cursor-pointer w-fit">
              <Checkbox
                checked={sendCnWhatsApp}
                onCheckedChange={(checked) => setSendCnWhatsApp(checked === true)}
                data-testid="send-credit-note-whatsapp"
              />
              Send credit note to customer on WhatsApp
            </label>
          )}
          {refundType === "exchange" && (
            <div className="mt-2 px-3 py-2 bg-orange-50 border border-orange-200 rounded-lg text-xs text-orange-700 dark:bg-orange-900/20 dark:border-orange-800 dark:text-orange-400">
              ✦ Exchange: Return amount (₹{Math.round(totalAmount).toLocaleString('en-IN')}) will be auto-deducted from the new bill in POS as S/R Adjust.
            </div>
          )}
        </div>

        {/* Pending Credit Notes for current customer */}
        {pendingCreditNotes.length > 0 && (
          <div className="sr-pending-cn border border-amber-300 dark:border-amber-700 rounded-lg bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2">
            <p className="text-xs font-semibold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
              <CreditCard className="h-3.5 w-3.5" />
              Pending Credit Notes — Click to apply to current bill
            </p>
            {pendingCreditNotes.map((pcn) => {
              const isApplied = appliedCreditNoteId === pcn.id;
              const editVal = cnRedeemInputs[pcn.id] ?? pcn.creditAmount;
              return (
                <div
                  key={pcn.id}
                  className={cn(
                    "flex flex-col gap-1.5 px-3 py-2 rounded-md border text-sm transition-all",
                    isApplied
                      ? "border-green-500 bg-green-50 dark:bg-green-900/30"
                      : "border-amber-300 bg-white dark:bg-amber-900/20 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <span className="font-mono text-xs bg-amber-100 dark:bg-amber-800/50 px-1.5 py-0.5 rounded mr-2">
                        {pcn.returnNumber}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {pcn.returnDate}
                      </span>
                    </div>
                    <span className="font-bold text-amber-800 dark:text-amber-200 shrink-0">
                      Available: ₹{Math.round(pcn.creditAmount).toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Label className="text-[11px] text-muted-foreground shrink-0">Redeem ₹</Label>
                    <Input
                      type="number"
                      min={1}
                      max={pcn.creditAmount}
                      step="1"
                      value={editVal || ""}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value) || 0;
                        setCnRedeemInputs((prev) => ({ ...prev, [pcn.id]: v }));
                        if (isApplied) {
                          const clamped = Math.max(0, Math.min(v, pcn.creditAmount));
                          setAppliedCreditAmount(clamped);
                        }
                      }}
                      disabled={isApplied}
                      className="h-7 w-28 text-sm no-uppercase"
                    />
                    <span className="text-[11px] text-muted-foreground">of ₹{Math.round(pcn.creditAmount).toLocaleString("en-IN")}</span>
                    <div className="ml-auto">
                      {isApplied ? (
                        <button
                          type="button"
                          onClick={() => {
                            setAppliedCreditNoteId(null);
                            setAppliedCreditAmount(0);
                          }}
                          className="text-xs px-2 py-1 rounded bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-400 border border-red-300 font-medium"
                        >
                          ✕ Remove
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const requested = cnRedeemInputs[pcn.id] ?? pcn.creditAmount;
                            if (!requested || requested <= 0) {
                              toast({ title: "Invalid amount", description: "Enter an amount greater than 0", variant: "destructive" });
                              return;
                            }
                            if (requested > pcn.creditAmount) {
                              toast({ title: "Exceeds available", description: `Max ₹${Math.round(pcn.creditAmount).toLocaleString("en-IN")}`, variant: "destructive" });
                              return;
                            }
                            setAppliedCreditNoteId(pcn.id);
                            setAppliedCreditAmount(requested);
                          }}
                          className="text-xs px-2 py-1 rounded bg-green-600 text-white hover:bg-green-700 font-medium"
                        >
                          Apply ₹{Math.round(cnRedeemInputs[pcn.id] ?? pcn.creditAmount).toLocaleString("en-IN")}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            {appliedCreditNoteId && (
              <p className="text-xs text-green-700 dark:text-green-400 font-medium px-1">
                ✓ ₹{Math.round(appliedCreditAmount).toLocaleString("en-IN")} credit note will be applied
                when you press the save button below.
              </p>
            )}
          </div>
        )}

        </div>
        </div>
        </div>

        {/* Footer */}
        <div className="sr-footer flex flex-wrap items-center justify-between gap-2">
          <div className="sr-total space-y-0.5">
            {appliedCreditNoteId && returnItems.length > 0 && (
              <div className="text-sm font-normal text-muted-foreground">
                Return: ₹{Math.round(totalAmount).toLocaleString("en-IN")}
                {" − "}
                CN: ₹{Math.round(appliedCreditAmount).toLocaleString("en-IN")}
              </div>
            )}
            {appliedCreditNoteId && returnItems.length === 0 ? (() => {
              const cn = pendingCreditNotes.find(c => c.id === appliedCreditNoteId);
              const full = cn?.creditAmount || 0;
              const remaining = Math.max(0, full - appliedCreditAmount);
              return (
                <div>
                  Apply Credit Note:{" "}
                  <span className="text-green-600">
                    ₹{Math.round(appliedCreditAmount).toLocaleString("en-IN")}
                  </span>
                  {remaining > 0 && (
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      (of ₹{Math.round(full).toLocaleString("en-IN")} — ₹{Math.round(remaining).toLocaleString("en-IN")} remains)
                    </span>
                  )}
                </div>
              );
            })() : (
              <div>
                Return Total:{" "}
                <span className="sr-total-amount" data-testid="sale-return-total">
                  ₹{Math.round(totalAmount).toLocaleString("en-IN")}
                </span>
                {billSrAlready > 0.005 && (refundType === "exchange" || refundType === "credit_note") && (
                  <span className="ml-2 text-xs font-normal text-muted-foreground" data-testid="sale-return-bill-sr-after">
                    + already ₹{Math.round(billSrAlready).toLocaleString("en-IN")} = bill S/R ₹
                    {Math.round(billSrAlready + totalAmount).toLocaleString("en-IN")}
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="sr-btn" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel (Esc)
            </Button>
            <Button className="sr-btn sr-save-btn" onClick={handleSaveReturn} disabled={saving || (returnItems.length === 0 && !appliedCreditNoteId)}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              {returnItems.length === 0 && appliedCreditNoteId
                ? `Apply Credit Note — ₹${Math.round(appliedCreditAmount).toLocaleString("en-IN")}`
                : refundType === "cash_refund" ? "Save & refund"
                : refundType === "exchange" ? "Save & Exchange (S/R Adj)"
                : "Save Return (Credit Note)"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>

    <MrpTierSelectionDialog
      open={!!priceChoice}
      onOpenChange={(next) => {
        if (!next) {
          setPriceChoice(null);
          setTimeout(() => barcodeInputRef.current?.focus(), 50);
        }
      }}
      barcode={priceChoice?.barcode ?? ""}
      enableMrp={(settingsData as { purchase_settings?: { show_mrp?: boolean } } | null | undefined)?.purchase_settings?.show_mrp === true}
      choices={(priceChoice?.choices ?? []).map((c) => ({
        id: c.variant.id,
        productName: c.product.product_name,
        brand: c.product.brand,
        style: c.product.style,
        size: c.variant.size,
        color: c.variant.color,
        mrp: c.variant.mrp,
        salePrice: c.variant.sale_price,
        stockQty: c.variant.stock_qty,
      }))}
      onSelect={(variantId) => {
        const pick = priceChoice?.choices.find((c) => c.variant.id === variantId);
        const barcode = priceChoice?.barcode ?? "";
        setPriceChoice(null);
        if (pick && barcode) void searchAndAddProduct(barcode, pick);
      }}
    />

    {!customerId && (
      <QuickAddCustomerDialog
        open={showQuickAddCustomer}
        onOpenChange={setShowQuickAddCustomer}
        onSuccess={handleQuickAddCustomerSuccess}
      />
    )}

    <div
      className="credit-note-print-source"
      style={{ position: 'fixed', top: 0, left: 0, opacity: 0, pointerEvents: 'none', zIndex: -9999 }}
      aria-hidden
    >
      {returnToPrint && (
        isThermalPrint ? (
          <SaleReturnThermalPrint
            ref={printRef}
            saleReturn={returnToPrint as unknown as React.ComponentProps<typeof SaleReturnThermalPrint>["saleReturn"]}
            businessDetails={businessDetails}
            thermalPaper={posThermalPaper}
          />
        ) : (
          <SaleReturnPrint
            ref={printRef}
            saleReturn={returnToPrint as unknown as React.ComponentProps<typeof SaleReturnPrint>["saleReturn"]}
            businessDetails={businessDetails}
            format={posBillFormat}
          />
        )
      )}
    </div>

    <StockIssueAlertDialog
      open={showStockIssueDialog}
      onOpenChange={setShowStockIssueDialog}
      issue={stockIssuePresentation}
      onConfirm={() => barcodeInputRef.current?.focus()}
    />
    </>
  );
};

// Simple rotate icon since we use RotateCcw from lucide
const RotateCcwIcon = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  </svg>
);
