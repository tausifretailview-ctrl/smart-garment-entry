import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { parseManualLines, saleReturnManualLinesAsItems } from "@/utils/saleReturnManualLines";
import { istCalendarYmd } from "@/lib/localDayBounds";
import { insertVoucherRetryingNumber } from "@/utils/voucherNumberRetry";
import { useState, useEffect, useRef, useMemo } from "react";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { supabase } from "@/integrations/supabase/client";
import { postCustomerRefundVoucherJournal } from "@/utils/accounting/journalService";
import { deleteLedgerEntries } from "@/lib/customerLedger";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { fetchDcReturnSplit, fetchReturnsTiedToDcBills } from "@/utils/dcSaleReturnShare";
import {
  dcViewKeyParts,
  filterSaleLinesForDcView,
  filterSaleReturnsToDcLines,
  saleReturnsSelectForDcView,
} from "@/utils/dcView";
import { useToast } from "@/hooks/use-toast";
import { useWhatsAppAPI } from "@/hooks/useWhatsAppAPI";
import {
  buildCreditNoteWhatsAppMessage,
  canSendCreditNoteWhatsApp,
  sendCreditNoteWhatsApp,
} from "@/utils/creditNoteWhatsApp";
import { STALE_LIVE } from "@/lib/queryStaleTimes";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardDescription } from "@/components/ui/card";
import { DashboardStatTile, dashboardStatGridClass } from "@/components/dashboard/DashboardStatTile";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronDown, ChevronUp, Printer, Trash2, Plus, Search, Receipt, TrendingDown, IndianRupee, CreditCard, Banknote, ArrowLeftRight, Pencil, FileSpreadsheet, Package, Settings2, MessageCircle, Loader2, Download } from "lucide-react";
import { useContextMenu, useIsDesktop } from "@/hooks/useContextMenu";
import { DesktopContextMenu, ContextMenuItem } from "@/components/DesktopContextMenu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { useDashboardColumnSettings } from "@/hooks/useDashboardColumnSettings";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { SaleReturnPrint } from "@/components/SaleReturnPrint";
import { SaleReturnThermalPrint } from "@/components/SaleReturnThermalPrint";
import { saleReturnRefundModeLabel } from "@/utils/cashierSaleReturnRefunds";
import { fetchSaleReturnRefundPayout } from "@/utils/saleReturnRefundPayout";
import {
  getPosDocumentPrintPageStyle,
  getSaleReturnInvoicePrintPageStyle,
  isPosSaleDocument,
  resolvePosInvoiceTemplate,
  resolvePosThermalPaper,
  resolveSaleInvoiceTemplate,
  resolveSaleReturnPrintFormatFromSettings,
  toInvoiceWrapperFormat,
  type SaleSettingsBillFormatSlice,
} from "@/utils/invoicePrintFormat";
import {
  appendInvoicePrintVisibilityCss,
  getThermalReceiptPageStyleFragment,
} from "@/utils/thermalReceiptPrintDocument";
import { InvoiceWrapper } from "@/components/InvoiceWrapper";
import { waitForPrintReady, isInvoiceDomLoading } from "@/utils/printReady";
import { captureElementToPdfBlob } from "@/utils/invoiceElementToPdf";
import { deliverPdfBlob, shouldUseMobileDocumentDelivery } from "@/utils/mobileDocumentDelivery";
import { useIsNativeApp } from "@/hooks/useNativeApp";
import { useSoftDelete } from "@/hooks/useSoftDelete";
import { AdjustCustomerCreditNoteDialog } from "@/components/AdjustCustomerCreditNoteDialog";
import { useOpenCustomerAccount } from "@/hooks/useOpenCustomerAccount";
import { CreditNoteHistoryDialog } from "@/components/CreditNoteHistoryDialog";
import { isSaleReturnConsumedAtBilling } from "@/utils/saleReturnCnBalance";
import { fetchCreditNoteSrRegisterSource } from "@/utils/creditNoteSrRegisterData";
import {
  buildCreditNoteSrRegisterRows,
  formatRegisterDate,
  saleBillKindLabel,
  type CreditNoteSrRedeemedBill,
} from "@/utils/creditNoteSrRegister";
import { saleReturnRedeemFromRegister } from "@/utils/saleReturnRedeemDisplay";
import { format } from "date-fns";
import type * as XLSXType from "xlsx";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

import { useIsMobile } from "@/hooks/use-mobile";
import { useGodownsEnabled, useIndustrialMode } from "@/hooks/useIndustrialMode";
import { fetchDocGodownNames } from "@/utils/godownDocs";
import { useSaleReturnIrn } from "@/hooks/useSaleReturnIrn";
import { SaleReturnIrnCell } from "@/components/einvoice/SaleReturnIrnCell";
import { MobilePageHeader } from "@/components/mobile/MobilePageHeader";
import { MobileStatStrip } from "@/components/mobile/MobileStatStrip";
import { MobileListCard, MobileListCardSkeleton } from "@/components/mobile/MobileListCard";
import { cn } from "@/lib/utils";
import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import { isDashboardFilterRestoring, restoreDashboardFilters } from "@/lib/dashboardFilterPersistence";
import { ResetPersistedFiltersButton } from "@/components/ResetPersistedFiltersButton";
import { formatReturnTime } from "@/utils/returnTimeDisplay";
import {
  SALE_RETURN_INVOICE_TITLE,
  buildSaleReturnCreditPrintInfo,
  buildSaleReturnInvoicePrint,
  saleReturnPrintDate,
  saleReturnUsesInvoiceFormat,
  shouldShowSaleReturnLogo,
} from "@/utils/saleReturnPrintMeta";

interface SaleReturn {
  id: string;
  return_number: string | null;
  customer_name: string;
  customer_id: string | null;
  original_sale_number: string | null;
  return_date: string;
  /** When the return was actually saved (return_date is only a calendar day). */
  created_at?: string | null;
  gross_amount: number;
  gst_amount: number;
  net_amount: number;
  /** Remaining rupees on CN when partially applied (null = use net_amount). */
  credit_available_balance?: number | null;
  notes: string | null;
  items?: SaleReturnItem[];
  credit_note_id?: string;
  credit_status?: string;
  linked_sale_id?: string;
  refund_type?: string;
  /** Mode picked for a direct refund (cash / upi / card / bank_transfer). */
  payment_method?: string | null;
  credit_note_number?: string;
  customer_phone?: string | null;
  /** Print only (invoice format): customer's address and GSTIN from Customer Master. */
  customer_address?: string | null;
  customer_gstin?: string | null;
  total_qty?: number;
  adjusted_sale_number?: string | null;
  adjusted_sale_type?: string | null;
  /** Date the credit was redeemed (voucher date, else the POS / Sale bill date). */
  adjusted_sale_date?: string | null;
  /** POS and Sale bills this return was redeemed on, with amount and date. */
  redeemed_bills?: CreditNoteSrRedeemedBill[];
  /** Amount redeemed. Not the return net when nothing has been applied. */
  actual_adjusted_amt?: number;
  /** Balance still available after redeem. */
  remaining_cn_amt?: number;
  /** Live remaining on linked credit_notes row (credit_amount - used_amount). */
  cn_live_remaining?: number | null;
}

interface SaleReturnItem {
  id: string;
  product_name: string;
  size: string;
  color: string | null;
  barcode: string | null;
  quantity: number;
  unit_price: number;
  gst_percent: number;
  line_total: number;
  hsn_code?: string | null;
  mrp?: number | null;
  discount_percent?: number | null;
  product_id?: string | null;
}

interface BusinessDetails {
  business_name: string | null;
  address: string | null;
  mobile_number: string | null;
  gst_number: string | null;
  bill_barcode_settings?: { logo_url?: string | null } | null;
}

const getCreditStatusBadgeClass = (ret: SaleReturn): string => {
  const status = (ret.credit_status || "").toLowerCase();
  if (status === "refunded") return "bg-slate-500 hover:bg-slate-600 text-white";
  if (status === "adjusted" && ret.linked_sale_id) return "bg-green-500 hover:bg-green-600 text-white";
  if (status === "partially_adjusted") return "bg-orange-400 hover:bg-orange-500 text-white";
  if (status === "adjusted" && ret.refund_type === "exchange" && !ret.credit_note_id)
    return "bg-amber-500 hover:bg-amber-600 text-white";
  if (status === "adjusted") return "bg-teal-500 hover:bg-teal-600 text-white";
  if (status === "adjusted_outstanding") return "bg-violet-500 hover:bg-violet-600 text-white";
  return "bg-red-500 hover:bg-red-600 text-white";
};

const formatCreditStatusLabel = (ret: SaleReturn) => {
  if (ret.credit_status === "refunded") return "Refunded to Customer";
  if (ret.credit_status === "adjusted_outstanding") return "Adjusted to Customer Outstanding";
  if (ret.credit_status === "partially_adjusted") return "CN Partially Applied to Invoice(s)";
  if (ret.credit_status === "adjusted" && ret.linked_sale_id) {
    const remaining = ret.remaining_cn_amt ?? 0;
    if (remaining > 0)
      return `S/R Partial — ₹${remaining.toLocaleString("en-IN")} CN Remaining`;
    return "S/R Adjusted in Invoice";
  }
  // Exchange saved from POS but the new bill was never saved: credit is still
  // available (POS S/R Adj offers it), so don't claim a credit note was generated.
  if (
    ret.credit_status === "adjusted" &&
    ret.refund_type === "exchange" &&
    !ret.credit_note_id
  ) {
    return "Exchange Credit Pending";
  }
  if (ret.credit_status === "adjusted") return "Credit Note Generated";
  if (ret.credit_status === "pending") return "Credit Note Pending";
  return "Pending";
};

/**
 * Authoritative available CN amount for a sale return.
 * 1. If a credit_notes row exists, use its live remaining (credit_amount - used_amount).
 * 2. Otherwise, if the return is linked to a sale, use remaining_cn_amt.
 * 3. Otherwise (pending, no CN yet), fall back to net_amount.
 */
/** Hidden by default — enable via Columns filter. Redeemed bill stays on by default. */
const DEFAULT_SALE_RETURN_COLUMNS = {
  phone: false,
  originalSale: false,
  gross: false,
  gst: false,
  adjInvoice: true,
};

const getAvailableCN = (ret: SaleReturn): number => {
  // Billing-absorbed returns must not appear spendable (CN header may still show remainder).
  if (isSaleReturnConsumedAtBilling(ret)) return 0;
  if (ret.credit_status === "refunded") return 0;
  if (ret.credit_note_id && ret.cn_live_remaining != null) {
    return Number(ret.cn_live_remaining);
  }
  if (ret.linked_sale_id) {
    return Number(ret.remaining_cn_amt ?? 0);
  }
  return Number(ret.net_amount || 0);
};

function RedeemBillLines({ bills }: { bills: CreditNoteSrRedeemedBill[] }) {
  if (bills.length === 0) return null;
  return (
    <div className="mt-0.5 space-y-1 text-left">
      {bills.map((bill) => {
        const meta = [
          bill.billKind,
          formatRegisterDate(bill.saleDate),
          bills.length > 1 ? `₹${Math.round(bill.amount).toLocaleString("en-IN")}` : "",
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <div key={`${bill.saleId}-${bill.saleNumber}`}>
            <div className="font-medium text-foreground">{bill.saleNumber}</div>
            {meta ? <div className="text-[11px] text-muted-foreground leading-tight">{meta}</div> : null}
          </div>
        );
      })}
    </div>
  );
}

function fallbackRedeemBills(ret: SaleReturn): CreditNoteSrRedeemedBill[] {
  if (ret.redeemed_bills && ret.redeemed_bills.length > 0) return ret.redeemed_bills;
  if (!ret.adjusted_sale_number) return [];
  return [
    {
      saleId: ret.linked_sale_id || ret.adjusted_sale_number,
      saleNumber: ret.adjusted_sale_number,
      billKind: saleBillKindLabel(ret.adjusted_sale_type),
      saleDate: ret.adjusted_sale_date || "",
      amount: Number(ret.actual_adjusted_amt || 0),
    },
  ];
}

export default function SaleReturnDashboard() {
  const isMobile = useIsMobile();
  const isNativeApp = useIsNativeApp();
  const { orgNavigate: navigate } = useOrgNavigation();
  const { toast } = useToast();
  const { currentOrganization } = useOrganization();
  const { hideDc, onlyDc } = useDcVisibility();

  const isDesktop = useIsDesktop();
  const rowContextMenu = useContextMenu<SaleReturn>();

  // Send a credit note with credit left to the customer through the shop's WhatsApp
  // (Settings → WhatsApp: Ezzy WhatsApp built-in or WappConnect).
  const { settings: waSettings } = useWhatsAppAPI();
  const waCnReady = canSendCreditNoteWhatsApp(waSettings);
  const [sendingCnWhatsAppId, setSendingCnWhatsAppId] = useState<string | null>(null);
  const canWhatsAppCn = (ret: SaleReturn) =>
    waCnReady &&
    !!ret.customer_id &&
    (ret.credit_status || "").toLowerCase() !== "refunded" &&
    !isSaleReturnConsumedAtBilling(ret) &&
    getAvailableCN(ret) > 0;
  const handleSendCnWhatsApp = async (ret: SaleReturn) => {
    if (!currentOrganization?.id || !ret.customer_id || sendingCnWhatsAppId) return;
    setSendingCnWhatsAppId(ret.id);
    try {
      const res = await sendCreditNoteWhatsApp(supabase, {
        organizationId: currentOrganization.id,
        customerId: ret.customer_id,
        creditNoteId: ret.credit_note_id || null,
        message: buildCreditNoteWhatsAppMessage({
          shopName: currentOrganization.name || "",
          customerName: ret.customer_name || "",
          creditNoteNumber: ret.credit_note_number || null,
          returnNumber: ret.return_number || "",
          amount: Number(ret.net_amount || 0),
          balanceAmount: getAvailableCN(ret),
          returnDate: ret.return_date,
          originalBillNumber: ret.original_sale_number,
          itemCount: Number(ret.total_qty || 0),
        }),
      });
      const label = ret.credit_note_number || ret.return_number || "Credit note";
      if (res.status === "sent") {
        toast({ title: "WhatsApp sent", description: `${label} sent to ${ret.customer_name || "the customer"}` });
      } else if (res.status === "no_phone") {
        toast({ title: "WhatsApp not sent", description: "The customer has no phone number saved.", variant: "destructive" });
      } else {
        toast({ title: "WhatsApp not sent", description: res.message || "Check Settings → WhatsApp.", variant: "destructive" });
      }
    } finally {
      setSendingCnWhatsAppId(null);
    }
  };

  const getReturnContextMenuItems = (ret: SaleReturn): ContextMenuItem[] => {
    const status = (ret.credit_status || "").toLowerCase();
    const canAdjust =
      status !== "refunded" &&
      !!ret.customer_id &&
      !isSaleReturnConsumedAtBilling(ret) &&
      getAvailableCN(ret) > 0;
    const refundableAmt = getAvailableCN(ret);
    const canRefund =
      status !== "refunded" &&
      status !== "adjusted" &&
      (status === "pending" ||
        status === "partially_adjusted" ||
        status === "credit note pending") &&
      refundableAmt > 0 &&
      !!ret.customer_id;

    return [
      {
        label: "Edit Return",
        icon: Pencil,
        onClick: () => openReturnEdit(ret),
      },
      {
        label: "Adjust Credit Note",
        icon: CreditCard,
        onClick: () => {
          setSelectedReturnForAdjust(ret);
          setShowAdjustDialog(true);
        },
        hidden: !canAdjust,
      },
      {
        label: `Refund ₹${refundableAmt.toLocaleString("en-IN")}`,
        icon: Banknote,
        onClick: () => {
          setSelectedReturnForRefund(ret);
          setRefundAmount(refundableAmt.toFixed(2));
          setRefundNote("");
          setRefundMode("cash");
          setShowRefundDialog(true);
        },
        hidden: !canRefund,
      },
      {
        label: "Send CN on WhatsApp",
        icon: MessageCircle,
        onClick: () => {
          void handleSendCnWhatsApp(ret);
        },
        hidden: !canWhatsAppCn(ret),
      },
      {
        label: "Print",
        icon: Printer,
        onClick: () => {
          void handlePrintClick(ret);
        },
      },
      {
        label: "Download PDF",
        icon: Download,
        onClick: () => {
          void handleDownloadPdf(ret);
        },
      },
      { label: "", separator: true, onClick: () => {} },
      {
        label: "Delete",
        icon: Trash2,
        onClick: () => {
          setReturnToDelete(ret.id);
          setDeleteDialogOpen(true);
        },
        destructive: true,
      },
    ];
  };

  const handleRowContextMenu = (e: React.MouseEvent, ret: SaleReturn) => {
    if (!isDesktop) return;
    rowContextMenu.openMenu(e, ret);
  };

  const { columnSettings, updateColumnSetting } = useDashboardColumnSettings(
    "sale_return_dashboard",
    DEFAULT_SALE_RETURN_COLUMNS,
  );

  const optionalColumnCount =
    (columnSettings.phone ? 1 : 0) +
    (columnSettings.originalSale ? 1 : 0) +
    (columnSettings.gross ? 1 : 0) +
    (columnSettings.gst ? 1 : 0) +
    (columnSettings.adjInvoice ? 1 : 0);
  // expand, return no / date, customer, qty, net, status / settlement, credit note, redeemed, actions
  const tableColSpan = 9 + optionalColumnCount;

  const [loading, setLoading] = useState(true);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [returnToDelete, setReturnToDelete] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 50;

  // Date filters
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  // Status filter
  const [statusFilter, setStatusFilter] = useState("all");

  const saleReturnFilterSnapshot = useMemo(
    () => ({
      searchTerm,
      fromDate,
      toDate,
      statusFilter,
      currentPage,
    }),
    [searchTerm, fromDate, toDate, statusFilter, currentPage],
  );

  const { clearPersistedFilters } = useDashboardFilterPersistence(
    "sale-returns",
    currentOrganization?.id,
    saleReturnFilterSnapshot,
    (saved) => {
      restoreDashboardFilters(saved, {
        strings: [
          ["searchTerm", setSearchTerm],
          ["fromDate", setFromDate],
          ["toDate", setToDate],
          ["statusFilter", setStatusFilter],
        ],
        numbers: [["currentPage", setCurrentPage]],
      });
    },
  );

  const saleReturnFiltersDirty =
    searchTerm !== "" ||
    fromDate !== "" ||
    toDate !== "" ||
    statusFilter !== "all" ||
    currentPage !== 1;

  const resetSaleReturnFilters = () => {
    setSearchTerm("");
    setFromDate("");
    setToDate("");
    setStatusFilter("all");
    setCurrentPage(1);
    clearPersistedFilters();
  };

  const [returnToPrint, setReturnToPrint] = useState<SaleReturn | null>(null);
  const [businessDetails, setBusinessDetails] = useState<BusinessDetails | null>(null);
  const [saleSettings, setSaleSettings] = useState<SaleSettingsBillFormatSlice | null>(null);
  const [returnThermalPaper, setReturnThermalPaper] = useState<'58mm' | '80mm'>('80mm');
  const printRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  // Credit note adjustment dialog states
  const [showAdjustDialog, setShowAdjustDialog] = useState(false);
  const [selectedReturnForAdjust, setSelectedReturnForAdjust] = useState<SaleReturn | null>(null);

  const [showRefundDialog, setShowRefundDialog] = useState(false);
  const [selectedReturnForRefund, setSelectedReturnForRefund] = useState<SaleReturn | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundMode, setRefundMode] = useState<"cash" | "upi" | "card" | "bank_transfer">("cash");
  const [refundNote, setRefundNote] = useState("");
  const [isProcessingRefund, setIsProcessingRefund] = useState(false);
  const openCustomerAccount = useOpenCustomerAccount();
  const [showCnHistory, setShowCnHistory] = useState(false);
  const [selectedCnForHistory, setSelectedCnForHistory] = useState<{
    creditNoteId: string | null;
    saleReturnId: string;
  } | null>(null);

  const openCnHistory = (ret: SaleReturn) => {
    setSelectedCnForHistory({
      creditNoteId: ret.credit_note_id || null,
      saleReturnId: ret.id,
    });
    setShowCnHistory(true);
  };
  const queryClient = useQueryClient();

  const activePrintFormat = resolveSaleReturnPrintFormatFromSettings(
    saleSettings,
    returnToPrint?.original_sale_number,
  );
  const isThermal = activePrintFormat === 'thermal';
  const activePrintFormatRef = useRef<string>(activePrintFormat);
  activePrintFormatRef.current = activePrintFormat;
  // Returns always print in the shop's Sale Invoice format with the same GST summary as a
  // Sale Bill (Tausif, 25 Dec 2026 BABJII; always on, no switch, 30 Dec 2026).
  const printInInvoiceFormat = saleReturnUsesInvoiceFormat(
    saleSettings as { sale_return_invoice_format?: boolean | null } | null,
    activePrintFormat,
  );
  const returnInvoiceTemplate =
    !returnToPrint?.original_sale_number ||
    isPosSaleDocument({ sale_number: returnToPrint.original_sale_number })
      ? resolvePosInvoiceTemplate(saleSettings)
      : resolveSaleInvoiceTemplate(saleSettings);
  const returnLogoUrl = shouldShowSaleReturnLogo({
    logoUrl: businessDetails?.bill_barcode_settings?.logo_url,
    originalSaleNumber: returnToPrint?.original_sale_number,
    saleSettings: saleSettings as Parameters<typeof shouldShowSaleReturnLogo>[0]["saleSettings"],
  })
    ? businessDetails?.bill_barcode_settings?.logo_url
    : null;

  const returnPrintPageStyle = useMemo(
    () =>
      printInInvoiceFormat
        ? appendInvoicePrintVisibilityCss(
            getSaleReturnInvoicePrintPageStyle(returnInvoiceTemplate, activePrintFormat),
          )
        : getPosDocumentPrintPageStyle(
            activePrintFormat,
            returnThermalPaper,
            getThermalReceiptPageStyleFragment(returnThermalPaper),
          ),
    [printInInvoiceFormat, returnInvoiceTemplate, activePrintFormat, returnThermalPaper],
  );

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    pageStyle: returnPrintPageStyle,
    // Invoice formats can run to more than one page for a long return.
    expectedMaxPages: printInInvoiceFormat ? undefined : 1,
    // InvoiceWrapper reads shop settings / QR / product details before it is ready to print.
    onBeforePrint: printInInvoiceFormat
      ? () =>
          new Promise<void>((resolve) => {
            waitForPrintReady(printRef, resolve, { maxWait: 8000 });
          })
      : undefined,
  });
  // Print only after the screen has re-drawn for the chosen return: its paper (A4 / A5 /
  // thermal) comes from its original bill. Calling the print from the click used the page
  // style of the render before, i.e. the POS paper (80mm), so an A4 credit note came out
  // squeezed to receipt width (BABJI ENTERPRISES, Nov 2026).
  const handlePrintRef = useRef(handlePrint);
  handlePrintRef.current = handlePrint;
  const [printRequest, setPrintRequest] = useState(0);
  useEffect(() => {
    if (!printRequest) return;
    const t = window.setTimeout(() => handlePrintRef.current(), 100);
    return () => window.clearTimeout(t);
  }, [printRequest]);

  const handlePrintTable = useReactToPrint({
    contentRef: tableRef,
  });

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      if (!isDashboardFilterRestoring()) setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Reset page on filter change
  useEffect(() => {
    if (isDashboardFilterRestoring()) return;
    setCurrentPage(1);
  }, [fromDate, toDate, statusFilter]);

  // Server-side paginated query
  const { data: returnsData, isLoading: returnsLoading, refetch: refetchReturns } = useQuery({
    queryKey: [
      "sale-returns", currentOrganization?.id, debouncedSearch, currentPage, pageSize, fromDate, toDate, statusFilter,
      ...dcViewKeyParts({ hideDc, onlyDc }),
    ],
    queryFn: async () => {
      if (!currentOrganization?.id) return { returns: [], totalCount: 0 };

      const startIndex = (currentPage - 1) * pageSize;
      const endIndex = startIndex + pageSize - 1;

      const rowSelect = saleReturnsSelectForDcView(
        "id, return_number, customer_name, customer_id, original_sale_number, return_date, created_at, gross_amount, gst_amount, net_amount, credit_available_balance, notes, credit_note_id, credit_status, linked_sale_id, refund_type, payment_method",
        { onlyDc },
      );

      // DC (No GST) hidden: returns of only DC lines left out; a mixed return keeps its full row.
      // So are returns from a DC bill or redeemed on one (like the DC bill on the POS Dashboard).
      // Their ids are dropped in the browser below: a "not in" filter put every id in the URL,
      // which the server rejects once a shop has a few hundred DC returns.
      let hiddenDc: Set<string> | null = null;
      if (hideDc) {
        const [{ allDc }, tiedToDcBill] = await Promise.all([
          fetchDcReturnSplit(supabase, currentOrganization.id, fromDate, toDate),
          fetchReturnsTiedToDcBills(supabase, currentOrganization.id, fromDate, toDate),
        ]);
        const hide = new Set([...allDc, ...tiedToDcBill]);
        if (hide.size > 0) hiddenDc = hide;
      }

      let searchOrClause: string | null = null;
      if (debouncedSearch) {
        const searchStr = debouncedSearch.trim();
        const esc = searchStr.replace(/[%_,]/g, "");

        // Search sale_return_items for barcode or product name match
        const { data: matchingItems } = await supabase
          .from('sale_return_items')
          .select('return_id')
          .or(`barcode.ilike.${pgFilterValue(`%${esc}%`)},product_name.ilike.${pgFilterValue(`%${esc}%`)}`)
          .limit(200);

        const matchingReturnIdSet = new Set(
          (matchingItems || []).map((i: { return_id: string }) => i.return_id).filter(Boolean),
        );

        const { data: matchingProducts } = await supabase
          .from("products")
          .select("id")
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .or(`product_name.ilike.${pgFilterValue(`%${esc}%`)},brand.ilike.${pgFilterValue(`%${esc}%`)},style.ilike.${pgFilterValue(`%${esc}%`)},category.ilike.${pgFilterValue(`%${esc}%`)}`)
          .limit(200);
        const styleProductIds = (matchingProducts || []).map((p: { id: string }) => p.id);
        if (styleProductIds.length > 0) {
          const { data: itemsByProduct } = await supabase
            .from("sale_return_items")
            .select("return_id")
            .in("product_id", styleProductIds)
            .limit(200);
          (itemsByProduct || []).forEach((row: { return_id: string }) => {
            if (row.return_id) matchingReturnIdSet.add(row.return_id);
          });
        }
        const { data: matchingCustomers } = await supabase
          .from("customers")
          .select("id")
          .eq("organization_id", currentOrganization.id)
          .or(`customer_name.ilike.${pgFilterValue(`%${searchStr}%`)},phone.ilike.${pgFilterValue(`%${searchStr}%`)}`)
          .limit(200);
        const matchingCustomerIds = [...new Set((matchingCustomers || []).map((c: any) => c.id).filter(Boolean))];
        const clauses = [
          `return_number.ilike.${pgFilterValue(`%${searchStr}%`)}`,
          `customer_name.ilike.${pgFilterValue(`%${searchStr}%`)}`,
          `original_sale_number.ilike.${pgFilterValue(`%${searchStr}%`)}`,
        ];
        if (matchingReturnIdSet.size > 0) clauses.push(`id.in.(${[...matchingReturnIdSet].join(",")})`);
        if (matchingCustomerIds.length > 0) clauses.push(`customer_id.in.(${matchingCustomerIds.join(",")})`);

        searchOrClause = clauses.join(",");
      }

      const applyListFilters = (base: any) => {
        // DC User: only returns with a DC line.
        let q = filterSaleReturnsToDcLines(base, { onlyDc })
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null);
        if (fromDate) q = q.gte("return_date", fromDate);
        if (toDate) q = q.lte("return_date", toDate);
        if (statusFilter && statusFilter !== "all") q = q.eq("credit_status", statusFilter);
        if (searchOrClause) q = q.or(searchOrClause);
        return q.order("return_date", { ascending: false }).order("created_at", { ascending: false });
      };

      let data: unknown[] | null;
      let count: number | null;
      if (hiddenDc) {
        // Page in the browser: ids in list order minus the all-DC returns, then this page's rows.
        const ids: string[] = [];
        const ID_PAGE = 1000;
        for (let offset = 0; ; offset += ID_PAGE) {
          const { data: idRows, error: idError } = await applyListFilters(
            supabase.from("sale_returns").select(saleReturnsSelectForDcView("id", { onlyDc })),
          ).range(offset, offset + ID_PAGE - 1);
          if (idError) throw idError;
          for (const r of (idRows || []) as Array<{ id: string }>) if (r.id && !hiddenDc.has(r.id)) ids.push(r.id);
          if (!idRows || idRows.length < ID_PAGE) break;
        }
        count = ids.length;
        const pageIds = ids.slice(startIndex, endIndex + 1);
        if (pageIds.length === 0) {
          data = [];
        } else {
          const { data: rows, error } = await applyListFilters(supabase.from("sale_returns").select(rowSelect)).in("id", pageIds);
          if (error) throw error;
          data = rows;
        }
      } else {
        const { data: rows, error, count: total } = await applyListFilters(
          supabase.from("sale_returns").select(rowSelect, { count: "exact" }),
        ).range(startIndex, endIndex);
        if (error) throw error;
        data = rows;
        count = total;
      }

      const returnsList = (data || []) as SaleReturn[];

      // Fetch customer phones for all customer_ids
      const customerIds = [...new Set(returnsList.map(r => r.customer_id).filter(Boolean))] as string[];
      let customerPhoneMap: Record<string, string> = {};
      if (customerIds.length > 0) {
        const { data: customers } = await supabase
          .from("customers")
          .select("id, phone")
          .in("id", customerIds);
        if (customers) {
          customers.forEach((c: any) => {
            if (c.phone) customerPhoneMap[c.id] = c.phone;
          });
        }
      }

      // Fetch total qty per return from sale_return_items
      const returnIds = returnsList.map(r => r.id);
      let qtyMap: Record<string, number> = {};
      if (returnIds.length > 0) {
        const items = await fetchInIdBatches<{ return_id: string; quantity: number | null }>(returnIds, (ids) =>
          supabase.from("sale_return_items").select("return_id, quantity").in("return_id", ids).order("id"),
        ).catch(() => []);
        items.forEach((item) => {
          qtyMap[item.return_id] = (qtyMap[item.return_id] || 0) + (item.quantity || 0);
        });
      }

      // Enrich returns
      const linkedSaleIds = [...new Set(returnsList.map(r => r.linked_sale_id).filter(Boolean))] as string[];
      const linkedSaleMap: Record<
        string,
        {
          sale_number: string;
          sale_type: string | null;
          sale_date: string | null;
          sale_return_adjust: number;
        }
      > = {};
      if (linkedSaleIds.length > 0 && currentOrganization?.id) {
        const { data: linkedSales } = await supabase
          .from("sales")
          .select("id, sale_number, sale_type, sale_date, sale_return_adjust")
          .eq("organization_id", currentOrganization.id)
          .in("id", linkedSaleIds);
        (linkedSales || []).forEach((s: any) => {
          linkedSaleMap[s.id] = {
            sale_number: s.sale_number,
            sale_type: s.sale_type || null,
            sale_date: s.sale_date ? String(s.sale_date).slice(0, 10) : null,
            sale_return_adjust: Number(s.sale_return_adjust || 0),
          };
        });
      }

      // Fetch live CN remaining for any return that has a credit_note_id
      const creditNoteIds = [...new Set(returnsList.map(r => r.credit_note_id).filter(Boolean))] as string[];
      const cnLiveMap: Record<string, number> = {};
      const cnNumberMap: Record<string, string> = {};
      if (creditNoteIds.length > 0 && currentOrganization?.id) {
        const { data: cnRows } = await supabase
          .from("credit_notes")
          .select("id, credit_amount, used_amount, credit_note_number")
          .eq("organization_id", currentOrganization.id)
          .in("id", creditNoteIds);
        (cnRows || []).forEach((c: any) => {
          const remaining = Math.max(0, Number(c.credit_amount || 0) - Number(c.used_amount || 0));
          cnLiveMap[c.id] = remaining;
          if (c.credit_note_number) cnNumberMap[c.id] = c.credit_note_number;
        });
      }

      const enriched = returnsList.map((r) => {
        const linked = r.linked_sale_id ? linkedSaleMap[r.linked_sale_id] : undefined;
        const net = Number(r.net_amount || 0);
        const sra = linked ? linked.sale_return_adjust : 0;
        const actual_adjusted_amt = linked ? Math.min(net, sra) : 0;
        // Refunded returns have paid the credit out, so nothing is left to redeem.
        const remaining_cn_amt =
          r.credit_status === "refunded" ? 0 : Math.max(0, net - actual_adjusted_amt);
        const cn_live_remaining =
          r.credit_note_id && cnLiveMap[r.credit_note_id] != null
            ? cnLiveMap[r.credit_note_id]
            : null;
        return {
          ...r,
          customer_phone: r.customer_id ? customerPhoneMap[r.customer_id] || null : null,
          total_qty: qtyMap[r.id] || 0,
          adjusted_sale_number: r.linked_sale_id ? linked?.sale_number || null : null,
          adjusted_sale_type: r.linked_sale_id ? linked?.sale_type || null : null,
          adjusted_sale_date: r.linked_sale_id ? linked?.sale_date || null : null,
          actual_adjusted_amt,
          remaining_cn_amt,
          cn_live_remaining,
          credit_note_number: r.credit_note_id
            ? cnNumberMap[r.credit_note_id] || undefined
            : undefined,
        };
      });

      // Self-heal stale credit_available_balance on sale_returns (fire-and-forget)
      if (currentOrganization?.id) {
        enriched.forEach((r) => {
          if (
            r.credit_note_id &&
            r.cn_live_remaining != null &&
            Math.abs(Number(r.credit_available_balance ?? -1) - r.cn_live_remaining) > 0.01
          ) {
            supabase
              .from("sale_returns")
              .update({ credit_available_balance: r.cn_live_remaining })
              .eq("id", r.id)
              .eq("organization_id", currentOrganization.id)
              .then(() => {});
          }
        });
      }

      return { returns: enriched, totalCount: count || 0 };
    },
    enabled: !!currentOrganization?.id,
    staleTime: STALE_LIVE,
    refetchOnWindowFocus: false,
  });

  const registerSource = useQuery({
    queryKey: ["cn-sr-adjustment-register", currentOrganization?.id],
    enabled: !!currentOrganization?.id,
    queryFn: () => fetchCreditNoteSrRegisterSource(currentOrganization!.id),
    staleTime: 30_000,
  });

  const registerById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof buildCreditNoteSrRegisterRows>[number]>();
    if (!registerSource.data) return map;
    for (const row of buildCreditNoteSrRegisterRows(registerSource.data)) {
      map.set(row.id, row);
    }
    return map;
  }, [registerSource.data]);

  const pageReturns = returnsData?.returns;
  const returns = useMemo(
    () => (pageReturns || []).map((ret) => saleReturnRedeemFromRegister(ret, registerById.get(ret.id))),
    [pageReturns, registerById],
  );

  // Industrial mode, Phase 2 step 2b: credit note IRN. Off (no column, no query) for every other shop.
  const industrialMode = useIndustrialMode();
  const einvoiceSettingsForIrn = (saleSettings as unknown as { einvoice_settings?: Record<string, unknown> } | null)?.einvoice_settings;
  const irnColumn = industrialMode.enabled && einvoiceSettingsForIrn?.enabled === true;
  const irnReturnIds = useMemo(() => (irnColumn ? returns.map((r) => r.id) : []), [irnColumn, returns]);
  const saleReturnIrn = useSaleReturnIrn(currentOrganization?.id, irnReturnIds, irnColumn);

  // Industrial mode, Phase 3 step 3d-3: the godown each return's goods went into ("Return into").
  const godownsOn = useGodownsEnabled();
  const returnPlaceKey = useMemo(
    () => (godownsOn ? returns.map((r) => String(r.id)).sort().join(",") : ""),
    [godownsOn, returns],
  );
  const { data: returnPlaces } = useQuery({
    queryKey: ["sale-return-godown-places", currentOrganization?.id ?? "", returnPlaceKey],
    queryFn: () => fetchDocGodownNames("sale_return", returnPlaceKey.split(",")),
    enabled: godownsOn && !!currentOrganization?.id && returnPlaceKey.length > 0,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const returnPlaceName = (id: unknown): string => (returnPlaces && returnPlaces[String(id)]) || "";
  const irnSeller = useMemo(
    () => ({
      gstin: String(einvoiceSettingsForIrn?.seller_gstin || businessDetails?.gst_number || ""),
      name: businessDetails?.business_name || currentOrganization?.name || "",
      address: businessDetails?.address || "",
      phone: businessDetails?.mobile_number,
    }),
    [einvoiceSettingsForIrn?.seller_gstin, businessDetails, currentOrganization?.name],
  );
  const irnLockedToast = (number: string | null | undefined, what: string) =>
    toast({
      variant: "destructive",
      title: "IRN generated",
      description: `${number || "This return"} is reported to the GST portal as a credit note, so it can't be ${what}. Cancel its IRN first (within 24 hours).`,
    });
  const openReturnEdit = (ret: SaleReturn) => {
    if (saleReturnIrn.isLocked(ret.id)) {
      irnLockedToast(ret.return_number, "changed");
      return;
    }
    navigate(`/sale-return-entry/${ret.id}`);
  };

  const { data: summaryData } = useQuery({
    queryKey: [
      "sale-returns-summary", currentOrganization?.id, debouncedSearch, fromDate, toDate, statusFilter,
      ...dcViewKeyParts({ hideDc, onlyDc }),
    ],
    queryFn: async () => {
      if (!currentOrganization?.id) return { totalReturns: 0, totalValue: 0, totalQty: 0 };

      // DC (No GST) hidden: all-DC returns left out, DC share of mixed returns taken off the tiles.
      // DC User: only returns with a DC line, only their DC share on the tiles.
      const [dcSplit, tiedToDcBill] = await Promise.all([
        hideDc || onlyDc
          ? fetchDcReturnSplit(supabase, currentOrganization.id, fromDate, toDate)
          : Promise.resolve(null),
        // Hidden DC: returns from a DC bill or redeemed on one are left out too.
        hideDc
          ? fetchReturnsTiedToDcBills(supabase, currentOrganization.id, fromDate, toDate)
          : Promise.resolve(new Set<string>()),
      ]);
      // All-DC returns are dropped from the rows read below, not with a "not in" filter: that put
      // every id in the URL, which the server rejects once a shop has a few hundred DC returns.
      const hiddenDc = (id: string) => hideDc && (!!dcSplit?.allDc.has(id) || tiedToDcBill.has(id));
      const keepShare = (id: string) => {
        if (onlyDc) return dcSplit?.allDc.has(id) ? 1 : dcSplit?.dcShare.get(id) ?? 0;
        return 1 - (dcSplit?.dcShare.get(id) ?? 0);
      };

      const applySummaryFilters = (base: any) => {
        let q = filterSaleReturnsToDcLines(base, { onlyDc })
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null);
        if (fromDate) q = q.gte("return_date", fromDate);
        if (toDate) q = q.lte("return_date", toDate);
        if (statusFilter && statusFilter !== "all") q = q.eq("credit_status", statusFilter);
        return q;
      };

      let searchOrClause: string | null = null;
      if (debouncedSearch) {
        const searchStr = debouncedSearch.trim();
        const returnIdsInScope: string[] = [];
        const PAGE = 1000;
        let offset = 0;
        while (true) {
          const { data, error } = await applySummaryFilters(
            supabase.from("sale_returns").select(saleReturnsSelectForDcView("id", { onlyDc })),
          ).range(offset, offset + PAGE - 1);
          if (error) throw error;
          if (!data?.length) break;
          returnIdsInScope.push(...data.map((r) => r.id).filter((id) => id && !hiddenDc(id)));
          if (data.length < PAGE) break;
          offset += PAGE;
        }

        const matchedReturnIds = new Set<string>();
        const esc = searchStr.replace(/[%_,]/g, "");
        for (let i = 0; i < returnIdsInScope.length; i += 200) {
          const batch = returnIdsInScope.slice(i, i + 200);
          if (batch.length === 0) continue;
          const { data: matchingItems } = await supabase
            .from("sale_return_items")
            .select("return_id")
            .in("return_id", batch)
            .or(`barcode.ilike.${pgFilterValue(`%${esc}%`)},product_name.ilike.${pgFilterValue(`%${esc}%`)}`)
            .limit(200);
          (matchingItems || []).forEach((row) => {
            if (row.return_id) matchedReturnIds.add(row.return_id);
          });
        }

        const { data: matchingProducts } = await supabase
          .from("products")
          .select("id")
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .or(`product_name.ilike.${pgFilterValue(`%${esc}%`)},brand.ilike.${pgFilterValue(`%${esc}%`)},style.ilike.${pgFilterValue(`%${esc}%`)},category.ilike.${pgFilterValue(`%${esc}%`)}`)
          .limit(200);
        const styleProductIds = (matchingProducts || []).map((p: { id: string }) => p.id);
        if (styleProductIds.length > 0) {
          for (let i = 0; i < returnIdsInScope.length; i += 200) {
            const batch = returnIdsInScope.slice(i, i + 200);
            if (batch.length === 0) continue;
            const { data: itemsByProduct } = await supabase
              .from("sale_return_items")
              .select("return_id")
              .in("return_id", batch)
              .in("product_id", styleProductIds)
              .limit(200);
            (itemsByProduct || []).forEach((row) => {
              if (row.return_id) matchedReturnIds.add(row.return_id);
            });
          }
        }

        const { data: matchingCustomers } = await supabase
          .from("customers")
          .select("id")
          .eq("organization_id", currentOrganization.id)
          .or(`customer_name.ilike.${pgFilterValue(`%${searchStr}%`)},phone.ilike.${pgFilterValue(`%${searchStr}%`)}`)
          .limit(200);
        const matchingCustomerIds = [...new Set((matchingCustomers || []).map((c: any) => c.id).filter(Boolean))];

        const clauses = [
          `return_number.ilike.${pgFilterValue(`%${searchStr}%`)}`,
          `customer_name.ilike.${pgFilterValue(`%${searchStr}%`)}`,
          `original_sale_number.ilike.${pgFilterValue(`%${searchStr}%`)}`,
        ];
        if (matchedReturnIds.size > 0) clauses.push(`id.in.(${[...matchedReturnIds].join(",")})`);
        if (matchingCustomerIds.length > 0) clauses.push(`customer_id.in.(${matchingCustomerIds.join(",")})`);
        searchOrClause = clauses.join(",");
      }

      const withSearch = (base: any) => {
        let q = applySummaryFilters(base);
        if (searchOrClause) q = q.or(searchOrClause);
        return q;
      };

      let count = 0;
      let totalValue = 0;
      let totalGross = 0;
      let totalGst = 0;
      const allReturnIds: string[] = [];
      const PAGE = 1000;
      let offset = 0;
      while (true) {
        const { data: pageRows, error: pageError } = await withSearch(
          supabase
            .from("sale_returns")
            .select(saleReturnsSelectForDcView("id, net_amount, gross_amount, gst_amount", { onlyDc })),
        ).range(offset, offset + PAGE - 1);
        if (pageError) throw pageError;
        if (!pageRows?.length) break;
        for (const row of pageRows) {
          if (hiddenDc(row.id)) continue;
          count += 1;
          const keep = keepShare(row.id);
          totalValue += Number(row.net_amount || 0) * keep;
          totalGross += Number(row.gross_amount || 0) * keep;
          totalGst += Number(row.gst_amount || 0) * keep;
          if (row.id) allReturnIds.push(row.id);
        }
        if (pageRows.length < PAGE) break;
        offset += PAGE;
      }

      let totalQty = 0;
      for (let i = 0; i < allReturnIds.length; i += 200) {
        const batch = allReturnIds.slice(i, i + 200);
        // 200 returns can hold more than the 1,000 lines one request returns.
        const items: { quantity: number | null }[] = await fetchInIdBatches<{ quantity: number | null }>(batch, (ids) =>
          filterSaleLinesForDcView(
            supabase.from("sale_return_items").select("quantity").in("return_id", ids),
            { hideDc, onlyDc },
          ).order("id"),
        ).catch(() => []);
        totalQty += items.reduce<number>(
          (sum, item) => sum + Number(item.quantity || 0),
          0,
        );
      }

      return { totalReturns: count, totalValue, totalQty, totalGross, totalGst };
    },
    enabled: !!currentOrganization?.id,
    staleTime: STALE_LIVE,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (returnsData) setLoading(false);
  }, [returnsData]);

  useEffect(() => {
    if (returnsLoading && returns.length === 0) setLoading(true);
  }, [returnsLoading]);

  useEffect(() => {
    if (currentOrganization) {
      fetchBusinessDetails();
    }
  }, [currentOrganization]);

  const fetchReturns = () => { refetchReturns(); };

  const fetchBusinessDetails = async () => {
    const { data, error } = await supabase
      .from("settings")
      .select("business_name, address, mobile_number, gst_number, sale_settings, bill_barcode_settings")
      .eq("organization_id", currentOrganization?.id)
      .single();

    if (error) {
      console.error("Error fetching business details:", error);
      return;
    }

    setBusinessDetails(data as unknown as BusinessDetails);
    const nextSaleSettings = data?.sale_settings as SaleSettingsBillFormatSlice | undefined;
    setSaleSettings(nextSaleSettings ?? null);
    const barcodeSettings = data?.bill_barcode_settings as { direct_print_pos_paper?: string } | null;
    setReturnThermalPaper(resolvePosThermalPaper(barcodeSettings?.direct_print_pos_paper));
  };

  // Cache for loaded items
  const [loadedItems, setLoadedItems] = useState<Record<string, SaleReturnItem[]>>({});

  const fetchReturnItems = async (returnId: string) => {
    if (loadedItems[returnId]) return loadedItems[returnId];
    // Product lines, and the hand-typed lines kept on the return (SQL211).
    const [{ data, error }, manualRes] = await Promise.all([
      supabase
        .from("sale_return_items")
        .select("*")
        .eq("return_id", returnId),
      supabase
        .from("sale_returns")
        .select("manual_lines" as never)
        .eq("id", returnId)
        .maybeSingle(),
    ]);

    if (error) {
      toast({ title: "Error", description: "Failed to load return items", variant: "destructive" });
      return [];
    }

    // Before SQL211 the column is missing: no manual lines, nothing else changes.
    const manualItems = manualRes.error
      ? []
      : (saleReturnManualLinesAsItems(
          parseManualLines((manualRes.data as { manual_lines?: unknown } | null)?.manual_lines),
        ) as SaleReturnItem[]);
    const items = [...((data || []) as SaleReturnItem[]), ...manualItems];
    setLoadedItems(prev => ({ ...prev, [returnId]: items }));
    return items;
  };

  const toggleRow = async (returnId: string) => {
    const newExpanded = new Set(expandedRows);
    
    if (newExpanded.has(returnId)) {
      newExpanded.delete(returnId);
    } else {
      newExpanded.add(returnId);
      if (!loadedItems[returnId]) {
        await fetchReturnItems(returnId);
      }
    }
    
    setExpandedRows(newExpanded);
  };

  const { softDelete } = useSoftDelete();

  const handleDelete = async () => {
    if (!returnToDelete) return;
    if (saleReturnIrn.isLocked(returnToDelete)) {
      const locked = returns.find((r) => r.id === returnToDelete);
      irnLockedToast(locked?.return_number, "deleted");
      setDeleteDialogOpen(false);
      setReturnToDelete(null);
      return;
    }

    const ret: any = (returns as any[])?.find?.((r: any) => r.id === returnToDelete);
    const success = await softDelete("sale_returns", returnToDelete);
    if (success) {
      if (ret?.return_number && currentOrganization?.id) {
        await deleteLedgerEntries({ organizationId: currentOrganization.id, voucherNo: ret.return_number, voucherTypes: ['SALE_RETURN'] });
      }
      toast({ title: "Success", description: "Return moved to recycle bin" });
      refetchReturns();
    }
    setDeleteDialogOpen(false);
    setReturnToDelete(null);
  };

  const buildReturnPrintData = async (returnRecord: SaleReturn) => {
    let printData: any = { ...returnRecord };
    if (!returnRecord.items) {
      const items = await fetchReturnItems(returnRecord.id);
      printData = { ...printData, items };
    }
    if (returnRecord.credit_note_id) {
      const { data: cn } = await supabase
        .from("credit_notes")
        .select("credit_note_number")
        .eq("id", returnRecord.credit_note_id)
        .maybeSingle();
      if (cn) {
        printData.credit_note_number = cn.credit_note_number;
      }
    }
    // A credit note later paid out ("Mark as Refund") must not reprint as usable credit.
    if (
      returnRecord.credit_status === "refunded" &&
      returnRecord.refund_type !== "cash_refund" &&
      returnRecord.customer_id &&
      returnRecord.return_number &&
      currentOrganization?.id
    ) {
      const refund = await fetchSaleReturnRefundPayout(supabase, {
        organizationId: currentOrganization.id,
        customerId: returnRecord.customer_id,
        returnNumber: returnRecord.return_number,
      });
      printData = {
        ...printData,
        refunded_amount: refund.amount > 0.005 ? refund.amount : Number(returnRecord.net_amount || 0),
        refunded_on: refund.date,
        refunded_mode: refund.mode,
      };
    }
    // Invoice format prints the customer's address and GSTIN (GSTIN also decides IGST vs CGST/SGST).
    if (returnRecord.customer_id) {
      const { data: cust } = await supabase
        .from("customers")
        .select("address, gst_number")
        .eq("id", returnRecord.customer_id)
        .maybeSingle();
      if (cust) {
        printData.customer_address = cust.address ?? null;
        printData.customer_gstin = cust.gst_number ?? null;
      }
    }
    printData.credit_info = buildSaleReturnCreditPrintInfo({
      net_amount: Number(returnRecord.net_amount || 0),
      refund_type: returnRecord.refund_type,
      credit_status: returnRecord.credit_status,
      availableAmount: getAvailableCN(returnRecord),
      actual_adjusted_amt: returnRecord.actual_adjusted_amt,
      redeemedBills: fallbackRedeemBills(returnRecord).map((b) => ({
        saleNumber: b.saleNumber,
        amount: Number(b.amount || 0),
      })),
    });
    return printData;
  };

  const handlePrintClick = async (returnRecord: SaleReturn) => {
    const printData = await buildReturnPrintData(returnRecord);
    setReturnToPrint(printData);
    setPrintRequest((n) => n + 1);
  };

  // PDF of the return in the same Sale Invoice format as the print (Tausif, 30 Dec 2026).
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);
  const handleDownloadPdf = async (returnRecord: SaleReturn) => {
    if (downloadingPdfId) return;
    setDownloadingPdfId(returnRecord.id);
    try {
      const printData = await buildReturnPrintData(returnRecord);
      setReturnToPrint(printData);
      await new Promise((r) => setTimeout(r, 200));
      await new Promise<void>((resolve) => waitForPrintReady(printRef, resolve, { maxWait: 10000 }));
      const el = printRef.current;
      if (!el || isInvoiceDomLoading(el)) throw new Error("Credit note did not render");
      const pageFormat =
        activePrintFormatRef.current === "thermal"
          ? "thermal"
          : activePrintFormatRef.current === "a5" || activePrintFormatRef.current === "a5-horizontal"
            ? "a5"
            : "a4";
      const blob = await captureElementToPdfBlob(el, {
        pageFormat,
        thermalPaper: returnThermalPaper,
        mobileOptimized: isNativeApp || shouldUseMobileDocumentDelivery(),
      });
      const no = String(returnRecord.return_number || "SaleReturn").replace(/[^A-Za-z0-9_-]+/g, "_");
      const fileName = `CreditNote_${no}.pdf`;
      const result = await deliverPdfBlob(blob, fileName);
      toast({
        title: "PDF ready",
        description:
          result === "shared"
            ? "Credit note shared — choose Save to Files or a printer app"
            : result === "opened"
              ? "Credit note PDF opened — use Save or Print from the viewer"
              : "PDF downloaded",
      });
    } catch (error) {
      console.error("Sale return PDF failed:", error);
      toast({ title: "Error", description: "Failed to make the PDF", variant: "destructive" });
    } finally {
      setDownloadingPdfId(null);
    }
  };

  // Export to Excel
  const handleExportExcel = async () => {
    if (returns.length === 0) {
      toast({ title: "No data", description: "No returns to export", variant: "destructive" });
      return;
    }

    const exportData = returns.map((ret) => ({
      "Return No": ret.return_number || "-",
      "Date": format(new Date(ret.return_date), "dd/MM/yyyy"),
      "Time": formatReturnTime(ret.created_at) || "-",
      "Customer": ret.customer_name,
      "Mobile": ret.customer_phone || "-",
      "Original Sale No": ret.original_sale_number || "-",
      "Qty": ret.total_qty || 0,
      "Gross": Math.round(ret.gross_amount),
      "GST": Math.round(ret.gst_amount * 100) / 100,
      "Net Amount": Math.round(ret.net_amount),
      "Credit Status": ret.credit_status || "-",
      "Redeemed": Math.round(ret.actual_adjusted_amt ?? 0),
      "Balance": Math.round(ret.remaining_cn_amt ?? 0),
      "Redeemed On": (ret.redeemed_bills || [])
        .map((bill) => bill.saleNumber)
        .filter(Boolean)
        .join(", ") || ret.adjusted_sale_number || "-",
      "Bill Type": (ret.redeemed_bills || [])
        .map((bill) => bill.billKind)
        .filter(Boolean)
        .join(", ") || saleBillKindLabel(ret.adjusted_sale_type) || "-",
      "Invoice Date": (ret.redeemed_bills || [])
        .map((bill) => formatRegisterDate(bill.saleDate))
        .filter(Boolean)
        .join(", ") || formatRegisterDate(ret.adjusted_sale_date) || "-",
      "Refund Type": ret.refund_type === 'cash_refund' ? `Refund (${saleReturnRefundModeLabel(ret)})` : ret.refund_type === 'exchange' ? 'Exchange' : 'Credit Note',
    }));

    const XLSX = await loadXlsx();
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Sale Returns");
    XLSX.writeFile(wb, `Sale_Returns_${format(new Date(), "yyyy-MM-dd")}.xlsx`);
    toast({ title: "Exported", description: `${returns.length} records exported to Excel` });
  };

  const totalReturns = summaryData?.totalReturns ?? returnsData?.totalCount ?? returns.length;
  const totalValue = summaryData?.totalValue ?? returns.reduce((sum, ret) => sum + ret.net_amount, 0);
  const totalQty = summaryData?.totalQty ?? returns.reduce((sum, ret) => sum + (ret.total_qty || 0), 0);
  const totalGross = summaryData?.totalGross ?? returns.reduce((sum, ret) => sum + (ret.gross_amount || 0), 0);
  const totalGst = summaryData?.totalGst ?? returns.reduce((sum, ret) => sum + (ret.gst_amount || 0), 0);
  const averageValue = totalReturns > 0 ? totalValue / totalReturns : 0;
  const totalPages = Math.ceil(totalReturns / pageSize);

  const canAdjustCn = (ret: SaleReturn) => {
    const status = ret.credit_status || "";
    if (status === "refunded" || !ret.customer_id) return false;
    if (status === "adjusted" && ret.linked_sale_id) {
      const remaining = ret.remaining_cn_amt ?? 0;
      if (remaining <= 0) return false;
    }
    return getAvailableCN(ret) > 0;
  };

  const canRefundCn = (ret: SaleReturn) => {
    const status = (ret.credit_status || "").toLowerCase();
    if (status === "refunded" || status === "adjusted") return false;
    if (
      status !== "pending" &&
      status !== "partially_adjusted" &&
      status !== "Credit Note Pending".toLowerCase()
    ) {
      return false;
    }
    const refundableAmt = getAvailableCN(ret);
    return refundableAmt > 0 && !!ret.customer_id;
  };

  const saleReturnDialogs = (
    <>
        <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Sale Return?</AlertDialogTitle>
              <AlertDialogDescription>
                This will move the return to Recycle Bin. Stock will be automatically reversed.
                You can permanently delete it later from the Recycle Bin.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={handleDelete}>Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {selectedReturnForAdjust && (
          <AdjustCustomerCreditNoteDialog
            open={showAdjustDialog}
            onOpenChange={setShowAdjustDialog}
            saleReturnId={selectedReturnForAdjust.id}
            creditNoteId={selectedReturnForAdjust.credit_note_id || ""}
            returnNumber={selectedReturnForAdjust.return_number || "N/A"}
            creditAmount={(() => {
              const r = selectedReturnForAdjust;
              const live = getAvailableCN(r);
              return live > 0 ? live : Number(r.net_amount);
            })()}
            customerId={selectedReturnForAdjust.customer_id || ""}
            customerName={selectedReturnForAdjust.customer_name}
            onSuccess={() => refetchReturns()}
          />
        )}

        {/* Off screen (not opacity 0) so the PDF capture draws it; print clones printRef only. */}
        <div className="credit-note-print-source" style={{ position: 'fixed', top: 0, left: -10000, pointerEvents: 'none', zIndex: -9999 }}>
          {returnToPrint && businessDetails && (
            printInInvoiceFormat ? (
              (() => {
                const inv = buildSaleReturnInvoicePrint(returnToPrint);
                return (
                  <InvoiceWrapper
                    ref={printRef}
                    documentType="credit-note"
                    documentTitle={SALE_RETURN_INVOICE_TITLE}
                    template={returnInvoiceTemplate}
                    format={toInvoiceWrapperFormat(activePrintFormat)}
                    billNo={returnToPrint.return_number || returnToPrint.credit_note_number || ""}
                    date={saleReturnPrintDate(returnToPrint.return_date, returnToPrint.created_at)}
                    customerId={returnToPrint.customer_id ?? null}
                    customerName={returnToPrint.customer_name}
                    customerAddress={returnToPrint.customer_address || ""}
                    customerMobile={returnToPrint.customer_phone || ""}
                    customerGSTIN={returnToPrint.customer_gstin || ""}
                    items={inv.items}
                    subTotal={inv.subTotal}
                    discount={inv.discount}
                    grandTotal={inv.grandTotal}
                    billNetAmount={inv.grandTotal}
                    roundOff={inv.roundOff}
                    taxType={inv.taxType}
                    notes={inv.notes}
                    creditNoteReference={inv.reference}
                    paidAmount={0}
                    showReceivedAmount={false}
                    showBalanceAmount={false}
                    showPartyBalance={false}
                    showGSTBreakdown
                    showTaxDetails
                  />
                );
              })()
            ) : isThermal ? (
              <SaleReturnThermalPrint
                ref={printRef}
                saleReturn={returnToPrint}
                businessDetails={businessDetails}
                thermalPaper={returnThermalPaper}
                logoUrl={returnLogoUrl}
              />
            ) : (
              <SaleReturnPrint
                ref={printRef}
                saleReturn={returnToPrint}
                businessDetails={businessDetails}
                format={activePrintFormat}
                logoUrl={returnLogoUrl}
              />
            )
          )}
        </div>

        <CreditNoteHistoryDialog
          open={showCnHistory}
          onOpenChange={setShowCnHistory}
          creditNoteId={selectedCnForHistory?.creditNoteId}
          saleReturnId={selectedCnForHistory?.saleReturnId}
          organizationId={currentOrganization?.id}
        />

        <Dialog open={showRefundDialog} onOpenChange={setShowRefundDialog}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Refund Credit Note to Customer</DialogTitle>
              <DialogDescription>
                Refund available credit for {selectedReturnForRefund?.return_number || "this return"}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="text-sm text-muted-foreground">
                Max refundable: ₹
                {(selectedReturnForRefund ? getAvailableCN(selectedReturnForRefund) : 0).toLocaleString("en-IN")}
              </div>
              <div className="space-y-2">
                <Label>Refund amount</Label>
                <Input
                  type="number"
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  min={0}
                  max={selectedReturnForRefund ? getAvailableCN(selectedReturnForRefund) : 0}
                />
              </div>
              <div className="space-y-2">
                <Label>Payment mode</Label>
                <Select value={refundMode} onValueChange={(v: "cash" | "upi" | "card" | "bank_transfer") => setRefundMode(v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                    <SelectItem value="card">Card</SelectItem>
                    <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Note (optional)</Label>
                <Textarea
                  value={refundNote}
                  onChange={(e) => setRefundNote(e.target.value)}
                  placeholder="Reason for refund..."
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowRefundDialog(false)}>
                Cancel
              </Button>
              <Button
                disabled={isProcessingRefund || !refundAmount || parseFloat(refundAmount) <= 0}
                onClick={async () => {
                  if (!selectedReturnForRefund || !currentOrganization?.id) return;
                  const amount = parseFloat(refundAmount);
                  if (!amount || amount <= 0) return;
                  const maxRef = getAvailableCN(selectedReturnForRefund);
                  if (amount > maxRef + 0.01) {
                    toast({
                      title: "Invalid amount",
                      description: `Refund cannot exceed ₹${maxRef.toLocaleString("en-IN")}.`,
                      variant: "destructive",
                    });
                    return;
                  }
                  if (!selectedReturnForRefund.customer_id) {
                    toast({
                      title: "Refund failed",
                      description: "This return has no linked customer.",
                      variant: "destructive",
                    });
                    return;
                  }
                  setIsProcessingRefund(true);
                  try {
                    const {
                      data: { user },
                    } = await supabase.auth.getUser();
                    const refundDate = istCalendarYmd();
                    const noteSuffix = refundNote.trim() ? ` — ${refundNote.trim()}` : "";
                    const returnNo = selectedReturnForRefund.return_number || "sale return";
                    const refundDescription = `Credit note refund for ${returnNo} to ${selectedReturnForRefund.customer_name}${noteSuffix}`;
                    const { data: refundVoucher, error: voucherError } = await insertVoucherRetryingNumber(supabase, {
        type: "cn_refund",
        date: refundDate,
        // A number another cashier took in the meantime is replaced by a fresh one.
        write: (rfNumber) => supabase
                      .from("voucher_entries")
                      .insert({
                        organization_id: currentOrganization.id,
                        voucher_type: "payment",
                        voucher_number: String(rfNumber || `RF/${refundDate}`),
                        voucher_date: refundDate,
                        reference_type: "customer",
                        reference_id: selectedReturnForRefund.customer_id,
                        total_amount: amount,
                        payment_method: refundMode,
                        description: refundDescription,
                        created_by: user?.id || null,
                      })
                      .select("id")
                      .single(),
      });
                    if (voucherError) throw voucherError;
                    // Ledger: the credit note sits in Debtors; paying it out is Dr Debtors, Cr Cash/Bank.
                    await postCustomerRefundVoucherJournal({
                      organizationId: currentOrganization.id,
                      voucherId: refundVoucher?.id ?? "",
                      amount,
                      paymentMethod: refundMode,
                      date: refundDate,
                      description: refundDescription,
                      client: supabase,
                    });

                    const remaining = Math.max(0, maxRef - amount);
                    const { error: srError } = await supabase
                      .from("sale_returns")
                      .update({
                        credit_status: remaining <= 0.01 ? "refunded" : selectedReturnForRefund.credit_status,
                        credit_available_balance: remaining <= 0.01 ? 0 : remaining,
                      })
                      .eq("id", selectedReturnForRefund.id);
                    if (srError) throw srError;

                    toast({
                      title: "Refund recorded",
                      description: `₹${amount.toLocaleString("en-IN")} refunded to ${selectedReturnForRefund.customer_name}`,
                    });
                    setShowRefundDialog(false);
                    queryClient.invalidateQueries({ queryKey: ["sale-returns"] });
                    queryClient.invalidateQueries({ queryKey: ["sale-returns-summary"] });
                    queryClient.invalidateQueries({ queryKey: ["voucher-entries"] });
                    queryClient.invalidateQueries({ queryKey: ["customer-transactions"] });
                    queryClient.invalidateQueries({ queryKey: ["customer-balance"] });
                    queryClient.invalidateQueries({ queryKey: ["customer-ledger-cn-refunds"] });
                  } catch (err: unknown) {
                    const message = err instanceof Error ? err.message : String(err);
                    toast({ title: "Refund failed", description: message, variant: "destructive" });
                  } finally {
                    setIsProcessingRefund(false);
                  }
                }}
              >
                {isProcessingRefund ? "Processing..." : "Record Refund"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
    </>
  );

  if (isMobile) {
    return (
      <>
        <div className="flex flex-col min-h-screen bg-muted/30 pb-8">
          <MobilePageHeader
            title="Sale Returns"
            subtitle={`${totalReturns} returns`}
            rightContent={
              <button
                type="button"
                onClick={() => navigate("/sale-return-entry")}
                className="w-9 h-9 bg-primary rounded-xl flex items-center justify-center shadow-sm active:scale-90 touch-manipulation"
              >
                <Plus className="h-5 w-5 text-primary-foreground" />
              </button>
            }
          />

          <div className="px-4 pt-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search return, customer, sale..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 h-10 bg-card border-border/60 rounded-xl text-sm"
              />
            </div>
          </div>

          <MobileStatStrip
            stats={[
              { label: "Returns", value: String(totalReturns), color: "text-blue-600", bg: "bg-blue-50" },
              { label: "Value", value: `₹${Math.round(totalValue).toLocaleString("en-IN")}`, color: "text-orange-600", bg: "bg-orange-50" },
              { label: "Qty", value: String(totalQty), color: "text-violet-600", bg: "bg-violet-50" },
              { label: "Avg", value: `₹${Math.round(averageValue).toLocaleString("en-IN")}`, color: "text-rose-600", bg: "bg-rose-50" },
            ]}
          />

          <div className="flex gap-2 px-4 py-2 overflow-x-auto no-scrollbar">
            {[
              { v: "all", l: "All" },
              { v: "pending", l: "Pending" },
              { v: "partially_adjusted", l: "Partial" },
              { v: "adjusted", l: "Adjusted" },
              { v: "refunded", l: "Refunded" },
            ].map((s) => (
              <button
                key={s.v}
                type="button"
                onClick={() => { setStatusFilter(s.v); setCurrentPage(1); }}
                className={cn(
                  "flex-shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-all touch-manipulation",
                  statusFilter === s.v ? "bg-foreground text-background border-transparent" : "bg-card text-muted-foreground border-border"
                )}
              >
                {s.l}
              </button>
            ))}
          </div>

          <div className="flex-1 px-4 space-y-2.5 pb-4">
            {returnsLoading ? (
              Array.from({ length: 5 }).map((_, i) => <MobileListCardSkeleton key={i} />)
            ) : returns.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                <Receipt className="h-12 w-12 mb-3 opacity-30" />
                <p className="text-sm font-medium">No returns found</p>
              </div>
            ) : (
              returns.map((ret) => (
                <MobileListCard
                  key={ret.id}
                  title={ret.return_number || "Return"}
                  subtitle={
                    <>
                      <button
                        type="button"
                        className="text-primary font-medium"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCustomerAccount(ret.customer_id, ret.customer_name);
                        }}
                      >
                        {ret.customer_name}
                      </button>
                      {ret.customer_phone ? ` · ${ret.customer_phone}` : null}
                      {ret.original_sale_number ? ` · ${ret.original_sale_number}` : null}
                    </>
                  }
                  badge={
                    <Badge variant="outline" className="text-[10px]">
                      {formatCreditStatusLabel(ret)}
                    </Badge>
                  }
                  amount={
                    <div className="text-sm font-bold tabular-nums">
                      ₹{ret.net_amount.toLocaleString("en-IN")}
                    </div>
                  }
                  meta={
                    <>
                      <span>
                        {format(new Date(ret.return_date), "dd MMM yyyy")}
                        {formatReturnTime(ret.created_at) ? ` · ${formatReturnTime(ret.created_at)}` : ""}
                      </span>
                      {ret.credit_note_number ? (
                        <button
                          type="button"
                          className="text-primary font-medium block text-left"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCnHistory(ret);
                          }}
                        >
                          CN: {ret.credit_note_number}
                        </button>
                      ) : (ret.refund_type === "credit_note" || !ret.refund_type) ? (
                        <button
                          type="button"
                          className="text-muted-foreground underline text-left text-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCnHistory(ret);
                          }}
                        >
                          View CN history
                        </button>
                      ) : null}
                      <span className="block">
                        Redeemed ₹{Math.round(ret.actual_adjusted_amt ?? 0).toLocaleString("en-IN")}
                        {" · "}
                        Balance ₹{Math.round(ret.remaining_cn_amt ?? 0).toLocaleString("en-IN")}
                      </span>
                      {fallbackRedeemBills(ret).map((bill) => (
                        <span key={`${bill.saleId}-${bill.saleNumber}`} className="block text-foreground">
                          {[bill.saleNumber, bill.billKind, formatRegisterDate(bill.saleDate)]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      ))}
                    </>
                  }
                  footer={
                    <>
                      <button
                        type="button"
                        onClick={() => openReturnEdit(ret)}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-blue-600 active:bg-blue-50 touch-manipulation"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      {canAdjustCn(ret) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedReturnForAdjust(ret);
                            setShowAdjustDialog(true);
                          }}
                          className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-purple-600 active:bg-purple-50 touch-manipulation"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          Adjust
                        </button>
                      )}
                      {canRefundCn(ret) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedReturnForRefund(ret);
                            setRefundAmount(getAvailableCN(ret).toFixed(2));
                            setRefundNote("");
                            setRefundMode("cash");
                            setShowRefundDialog(true);
                          }}
                          className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-emerald-600 active:bg-emerald-50 touch-manipulation"
                        >
                          <Banknote className="h-3.5 w-3.5" />
                          Refund
                        </button>
                      )}
                      {canWhatsAppCn(ret) && (
                        <button
                          type="button"
                          onClick={() => void handleSendCnWhatsApp(ret)}
                          disabled={sendingCnWhatsAppId === ret.id}
                          className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-green-600 active:bg-green-50 touch-manipulation disabled:opacity-50"
                        >
                          {sendingCnWhatsAppId === ret.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <MessageCircle className="h-3.5 w-3.5" />
                          )}
                          WhatsApp
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handlePrintClick(ret)}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-muted-foreground active:bg-muted/50 touch-manipulation"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Print
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadPdf(ret)}
                        disabled={downloadingPdfId === ret.id}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-muted-foreground active:bg-muted/50 touch-manipulation"
                      >
                        {downloadingPdfId === ret.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        PDF
                      </button>
                    </>
                  }
                />
              ))
            )}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 bg-card border-t border-border mx-4 rounded-xl mb-4">
              <Button variant="outline" size="sm" onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1}>
                Prev
              </Button>
              <span className="text-xs text-muted-foreground">Page {currentPage} of {totalPages}</span>
              <Button variant="outline" size="sm" onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages}>
                Next
              </Button>
            </div>
          )}
        </div>
        {saleReturnDialogs}
      </>
    );
  }

  return (
    <div className="erp-grid-dashboard erp-scroll-workspace bg-slate-100 pl-[18px] pr-[8px] py-[6px] pb-24 lg:pb-[6px]">
      <div className="erp-dashboard-readable w-full min-w-0 max-w-none space-y-[6px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h1 className="text-[20px] font-bold leading-7 tracking-tight text-slate-900">
              Sale Returns
            </h1>
            <p className="hidden truncate text-[14px] text-slate-600 md:block">{totalReturns.toLocaleString("en-IN")} returns · customer returns and credit notes</p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={handleExportExcel}
              className="h-9 gap-1.5 px-3 text-[14px] border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Export Excel
            </Button>
            <Button
              onClick={() => navigate("/sale-return-entry")}
              className="h-9 px-3.5 text-[14px] font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm"
            >
              <Plus className="h-4 w-4 mr-2" />
              New Return
            </Button>
          </div>
        </div>

        <div className={dashboardStatGridClass(4)}>
          <DashboardStatTile label="Total Returns" hint="All return records" value={totalReturns} icon={Receipt} tone="blue" />
          <DashboardStatTile label="Total Return Value" hint="Net refund value" value={`₹${Math.round(totalValue).toLocaleString("en-IN")}`} icon={TrendingDown} tone="orange" />
          <DashboardStatTile label="Total Qty" hint="Items returned" value={totalQty} icon={Package} tone="violet" />
          <DashboardStatTile label="Average Return Value" hint="Per return" value={`₹${Math.round(averageValue).toLocaleString("en-IN")}`} icon={IndianRupee} tone="rose" />
        </div>

        <Card className="rounded-lg border border-slate-300 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06)] overflow-hidden p-0">
          <div className="space-y-0">
            <div className="flex flex-wrap items-center gap-2 px-[8px] py-[6px] border-b border-slate-200 bg-white overflow-x-auto">
              <div className="relative flex-1 min-w-[180px] max-w-full sm:max-w-md md:max-w-lg lg:max-w-xl">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search return no, customer, product, barcode..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-9 h-9 text-[14px] border-slate-300 bg-white"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-sm text-slate-500 whitespace-nowrap">From</label>
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-[150px] h-9 text-[14px] border-slate-300 bg-white"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-sm text-slate-500 whitespace-nowrap">To</label>
                <Input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-[150px] h-9 text-[14px] border-slate-300 bg-white"
                />
              </div>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-[165px] h-9 text-[14px] border-slate-300 bg-white hover:bg-slate-50">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="adjusted">Adjusted</SelectItem>
                  <SelectItem value="refunded">Refunded</SelectItem>
                  <SelectItem value="adjusted_outstanding">Adj. Outstanding</SelectItem>
                  <SelectItem value="partially_adjusted">Partially Adjusted</SelectItem>
                </SelectContent>
              </Select>
              <ResetPersistedFiltersButton
                visible={saleReturnFiltersDirty}
                onReset={resetSaleReturnFilters}
              />
              <Button
                variant="outline"
                onClick={() => handlePrintTable()}
                className="h-9 text-[14px] border-slate-300 bg-white hover:bg-slate-50 gap-2"
              >
                <Printer className="h-4 w-4" />
                Print
              </Button>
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
                <PopoverContent className="w-56 bg-popover z-50" align="end">
                  <div className="space-y-3">
                    <h4 className="font-medium text-sm">Show/Hide Columns</h4>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="sr-col-phone" className="text-sm">Phone</Label>
                        <Checkbox
                          id="sr-col-phone"
                          checked={columnSettings.phone}
                          onCheckedChange={(checked) => updateColumnSetting("phone", !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="sr-col-original-sale" className="text-sm">Original Sale</Label>
                        <Checkbox
                          id="sr-col-original-sale"
                          checked={columnSettings.originalSale}
                          onCheckedChange={(checked) => updateColumnSetting("originalSale", !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="sr-col-gross" className="text-sm">Gross</Label>
                        <Checkbox
                          id="sr-col-gross"
                          checked={columnSettings.gross}
                          onCheckedChange={(checked) => updateColumnSetting("gross", !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="sr-col-gst" className="text-sm">GST</Label>
                        <Checkbox
                          id="sr-col-gst"
                          checked={columnSettings.gst}
                          onCheckedChange={(checked) => updateColumnSetting("gst", !!checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="sr-col-adj-invoice" className="text-sm">Redeemed bill</Label>
                        <Checkbox
                          id="sr-col-adj-invoice"
                          checked={columnSettings.adjInvoice}
                          onCheckedChange={(checked) => updateColumnSetting("adjInvoice", !!checked)}
                        />
                      </div>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
            </div>

            <div className="w-full min-w-0 overflow-x-auto overscroll-x-contain">
              <div ref={tableRef}>
                {loading || returnsLoading ? (
                  <div className="py-6">
                    <TableSkeleton rows={8} columns={12} />
                  </div>
                ) : returns.length === 0 ? (
                  <div className="text-center py-12 text-muted-foreground text-base">No returns found</div>
                ) : (
                  <Table className="erp-desktop-table w-full min-w-0 table-fixed [&_thead_th]:!px-1.5 [&_tbody_td]:!px-1.5 [&_thead_th]:leading-tight [&_tbody_td]:leading-snug">
                    {/* Default columns add up to ~52rem (~990px at the app's 19px rem) so the whole row,
                        Actions included, fits one screen without sideways scroll; wider screens share out
                        the extra space. Date sits under the return no and Settlement under Status. */}
                    <colgroup>
                      <col className="w-[1.75rem] print:hidden" />
                      <col className="w-[6.25rem]" />
                      <col className="w-[6.5rem]" />
                      {columnSettings.phone && <col className="w-[5.5rem]" />}
                      {columnSettings.originalSale && <col className="w-[6.25rem]" />}
                      <col className="w-[2.5rem]" />
                      {columnSettings.gross && <col className="w-[4.25rem]" />}
                      {columnSettings.gst && <col className="w-[3.75rem]" />}
                      <col className="w-[4.5rem]" />
                      <col className="w-[6.25rem]" />
                      <col className="w-[4.75rem]" />
                      {columnSettings.adjInvoice && <col className="w-[7rem]" />}
                      <col className="w-[6rem]" />
                      {irnColumn && <col className="w-[8rem]" />}
                      <col className="w-[6.25rem] print:hidden" />
                    </colgroup>
                    <TableHeader className="!static">
                      <TableRow>
                        <TableHead className="px-0.5 print:hidden" />
                        <TableHead className="font-semibold text-left">Return No / Date</TableHead>
                        <TableHead className="font-semibold text-left">Customer</TableHead>
                        {columnSettings.phone && (
                          <TableHead className="font-semibold text-left whitespace-nowrap">Phone</TableHead>
                        )}
                        {columnSettings.originalSale && (
                          <TableHead className="font-semibold text-left">Original Sale</TableHead>
                        )}
                        <TableHead className="text-center font-semibold px-1">Qty</TableHead>
                        {columnSettings.gross && (
                          <TableHead className="text-right font-semibold whitespace-nowrap">Gross</TableHead>
                        )}
                        {columnSettings.gst && (
                          <TableHead className="text-right font-semibold whitespace-nowrap">GST</TableHead>
                        )}
                        <TableHead className="text-right font-semibold">Net Amt</TableHead>
                        <TableHead className="font-semibold text-left">Status / Settlement</TableHead>
                        <TableHead className="font-semibold text-left">Credit Note</TableHead>
                        {columnSettings.adjInvoice && (
                          <TableHead className="font-semibold text-left">Redeemed bill</TableHead>
                        )}
                        <TableHead className="text-right font-semibold whitespace-nowrap">Redeemed</TableHead>
                        {irnColumn && (
                          <TableHead className="font-semibold text-left whitespace-nowrap print:hidden">E-invoice</TableHead>
                        )}
                        <TableHead className="text-right font-semibold print:hidden">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {returns.map((ret) => (
                        <>
                          <TableRow
                            key={ret.id}
                            className="cursor-pointer"
                            onContextMenu={(e) => handleRowContextMenu(e, ret)}
                          >
                            <TableCell className="print:hidden !px-0.5">
                              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => toggleRow(ret.id)}>
                                {expandedRows.has(ret.id) ? (
                                  <ChevronUp className="h-4 w-4" />
                                ) : (
                                  <ChevronDown className="h-4 w-4" />
                                )}
                              </Button>
                            </TableCell>
                            <TableCell className="font-medium align-middle whitespace-nowrap">
                              <span
                                className="text-primary cursor-pointer hover:underline"
                                onClick={() => toggleRow(ret.id)}
                              >
                                {ret.return_number || "-"}
                              </span>
                              <span className="block text-xs leading-tight text-foreground/80 tabular-nums">
                                {format(new Date(ret.return_date), "dd/MM/yyyy")}
                              </span>
                              {formatReturnTime(ret.created_at) && (
                                <span className="block text-[11px] leading-tight text-muted-foreground tabular-nums">
                                  {formatReturnTime(ret.created_at)}
                                </span>
                              )}
                              {returnPlaceName(ret.id) && (
                                <span
                                  className="mt-0.5 inline-block whitespace-normal rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200"
                                  title={`Returned goods went into ${returnPlaceName(ret.id)}`}
                                >
                                  Into {returnPlaceName(ret.id)}
                                </span>
                              )}
                            </TableCell>
                            <TableCell
                              className="cursor-pointer text-blue-600 hover:underline align-middle"
                              title={`${ret.customer_name?.toUpperCase() || ""}${ret.customer_phone ? ` · ${ret.customer_phone}` : ""}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openCustomerAccount(ret.customer_id, ret.customer_name);
                              }}
                            >
                              <div className="line-clamp-2 leading-tight">{ret.customer_name?.toUpperCase()}</div>
                              {ret.customer_phone ? (
                                <div className="text-xs text-muted-foreground font-normal">{ret.customer_phone}</div>
                              ) : null}
                            </TableCell>
                            {columnSettings.phone && (
                              <TableCell onClick={() => toggleRow(ret.id)}>{ret.customer_phone || "-"}</TableCell>
                            )}
                            {columnSettings.originalSale && (
                              <TableCell onClick={() => toggleRow(ret.id)}>
                                {ret.original_sale_number ? (
                                  <span className="text-sm text-foreground/80">{ret.original_sale_number}</span>
                                ) : (
                                  "-"
                                )}
                              </TableCell>
                            )}
                            <TableCell className="text-center" onClick={() => toggleRow(ret.id)}>
                              {ret.total_qty || 0}
                            </TableCell>
                            {columnSettings.gross && (
                              <TableCell className="text-right" onClick={() => toggleRow(ret.id)}>
                                ₹{Math.round(ret.gross_amount).toLocaleString("en-IN")}
                              </TableCell>
                            )}
                            {columnSettings.gst && (
                              <TableCell className="text-right" onClick={() => toggleRow(ret.id)}>
                                ₹{Math.round(ret.gst_amount).toLocaleString("en-IN")}
                              </TableCell>
                            )}
                            <TableCell className="text-right font-medium" onClick={() => toggleRow(ret.id)}>
                              ₹{Math.round(ret.net_amount).toLocaleString("en-IN")}
                            </TableCell>
                            <TableCell className="text-center" onClick={() => toggleRow(ret.id)}>
                              <Badge
                                className={cn(
                                  "min-w-0 max-w-full justify-center whitespace-normal text-center text-xs px-2 py-0.5 leading-tight",
                                  getCreditStatusBadgeClass(ret)
                                )}
                              >
                                {formatCreditStatusLabel(ret)}
                              </Badge>
                              <div className="mt-1 flex justify-center">
                                {ret.refund_type === 'cash_refund' && (
                                  <Badge variant="outline" className="whitespace-normal px-1.5 text-[11px] leading-tight bg-red-50 text-red-700 border-red-300 dark:bg-red-900/30 dark:text-red-300 dark:border-red-700">
                                    <Banknote className="h-3 w-3 mr-1" />
                                    Refund · {saleReturnRefundModeLabel(ret)}
                                  </Badge>
                                )}
                                {ret.refund_type === 'exchange' && (
                                  <Badge variant="outline" className="whitespace-normal px-1.5 text-[11px] leading-tight bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-700">
                                    <ArrowLeftRight className="h-3 w-3 mr-1" />
                                    Exchange
                                  </Badge>
                                )}
                                {(ret.refund_type === 'credit_note' || !ret.refund_type) && (
                                  <Badge variant="outline" className="whitespace-normal px-1.5 text-[11px] leading-tight bg-purple-50 text-purple-700 border-purple-300 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-700">
                                    <CreditCard className="h-3 w-3 mr-1" />
                                    Credit Note
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                        <TableCell>
                          {ret.credit_note_number ? (
                            <button
                              type="button"
                              className="text-primary hover:underline cursor-pointer bg-transparent border-none p-0 font-inherit text-left font-medium"
                              onClick={(e) => {
                                e.stopPropagation();
                                openCnHistory(ret);
                              }}
                            >
                              {ret.credit_note_number}
                            </button>
                          ) : (ret.refund_type === "credit_note" || !ret.refund_type) ? (
                            <button
                              type="button"
                              className="text-muted-foreground hover:underline text-xs"
                              onClick={(e) => {
                                e.stopPropagation();
                                openCnHistory(ret);
                              }}
                            >
                              Pending
                            </button>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                            {columnSettings.adjInvoice && (
                              <TableCell onClick={() => toggleRow(ret.id)}>
                                <RedeemBillLines bills={fallbackRedeemBills(ret)} />
                                {fallbackRedeemBills(ret).length === 0 ? (
                                  <span className="text-muted-foreground">-</span>
                                ) : null}
                              </TableCell>
                            )}
                            <TableCell className="text-right font-medium align-top" onClick={() => toggleRow(ret.id)}>
                              <div className="tabular-nums">
                                ₹{Math.round(ret.actual_adjusted_amt ?? 0).toLocaleString("en-IN")}
                              </div>
                              <span className="block text-xs text-amber-700 font-normal leading-tight">
                                Balance ₹{Math.round(ret.remaining_cn_amt ?? 0).toLocaleString("en-IN")}
                              </span>
                              {columnSettings.adjInvoice ? null : (
                                <RedeemBillLines bills={fallbackRedeemBills(ret)} />
                              )}
                            </TableCell>
                        {irnColumn && currentOrganization?.id && (
                          <TableCell className="print:hidden" onClick={(e) => e.stopPropagation()}>
                            <SaleReturnIrnCell
                              ret={ret}
                              state={saleReturnIrn.rows?.get(ret.id)}
                              missingSql={saleReturnIrn.missingSql}
                              organizationId={currentOrganization.id}
                              testMode={einvoiceSettingsForIrn?.test_mode !== false}
                              seller={irnSeller}
                              onChanged={saleReturnIrn.refresh}
                            />
                          </TableCell>
                        )}
                        <TableCell className="text-right print:hidden">
                          {/* Up to six 28px icons: they wrap to a second line instead of widening the table. */}
                          <div className="flex flex-wrap justify-end gap-0.5 [&_button]:h-7 [&_button]:w-7">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => openReturnEdit(ret)}
                              title="Edit Return"
                            >
                              <Pencil className="h-4 w-4 text-blue-600" />
                            </Button>
                            {(() => {
                              const status = ret.credit_status || "";
                              if (status === "refunded") return false;
                              if (!ret.customer_id) return false;
                              // Never offer Adjust after billing absorption — even if CN used_amount drifted.
                              if (isSaleReturnConsumedAtBilling(ret)) return false;
                              return getAvailableCN(ret) > 0;
                            })() && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => {
                                  setSelectedReturnForAdjust(ret);
                                  setShowAdjustDialog(true);
                                }}
                                title="Adjust credit note (creates official CN on first apply if needed)"
                              >
                                <CreditCard className="h-4 w-4 text-purple-600" />
                              </Button>
                            )}
                            {(() => {
                              const status = (ret.credit_status || "").toLowerCase();
                              if (status === "refunded" || status === "adjusted") return null;
                              if (
                                status !== "pending" &&
                                status !== "partially_adjusted" &&
                                status !== "Credit Note Pending".toLowerCase()
                              )
                                return null;
                              const refundableAmt = getAvailableCN(ret);
                              if (refundableAmt <= 0 || !ret.customer_id) return null;
                              return (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => {
                                    setSelectedReturnForRefund(ret);
                                    setRefundAmount(refundableAmt.toFixed(2));
                                    setRefundNote("");
                                    setRefundMode("cash");
                                    setShowRefundDialog(true);
                                  }}
                                  title={`Refund ₹${refundableAmt.toLocaleString("en-IN")} to customer`}
                                >
                                  <Banknote className="h-4 w-4 text-green-600" />
                                </Button>
                              );
                            })()}
                            {canWhatsAppCn(ret) && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => void handleSendCnWhatsApp(ret)}
                                disabled={sendingCnWhatsAppId === ret.id}
                                title="Send credit note on WhatsApp"
                                data-testid="sr-send-cn-whatsapp"
                              >
                                {sendingCnWhatsAppId === ret.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <MessageCircle className="h-4 w-4 text-green-600" />
                                )}
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handlePrintClick(ret)}
                              title="Print"
                            >
                              <Printer className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleDownloadPdf(ret)}
                              title="Download PDF"
                              disabled={downloadingPdfId === ret.id}
                              data-testid="sr-download-pdf"
                            >
                              {downloadingPdfId === ret.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Download className="h-4 w-4 text-blue-600" />
                              )}
                            </Button>
                            {expandedRows.has(ret.id) && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => {
                                  setReturnToDelete(ret.id);
                                  setDeleteDialogOpen(true);
                                }}
                                title="Delete Return"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                      {expandedRows.has(ret.id) && loadedItems[ret.id] && (
                        <TableRow>
                          <TableCell colSpan={tableColSpan + (irnColumn ? 1 : 0)} className="bg-muted/50">
                            <div className="p-4">
                              <h4 className="font-medium mb-2">Return Items:</h4>
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>Product</TableHead>
                                    <TableHead>Size</TableHead>
                                    <TableHead>Barcode</TableHead>
                                    <TableHead className="text-right">Qty</TableHead>
                                    <TableHead className="text-right">Price</TableHead>
                                    <TableHead className="text-right">GST%</TableHead>
                                    <TableHead className="text-right">Total</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {loadedItems[ret.id].map((item) => (
                                    <TableRow key={item.id}>
                                      <TableCell>{item.product_name}</TableCell>
                                      <TableCell>{item.size}</TableCell>
                                      <TableCell>{item.barcode || "-"}</TableCell>
                                      <TableCell className="text-right">{item.quantity}</TableCell>
                                      <TableCell className="text-right">₹{item.unit_price.toFixed(2)}</TableCell>
                                      <TableCell className="text-right">{item.gst_percent}%</TableCell>
                                      <TableCell className="text-right">₹{item.line_total.toFixed(2)}</TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                              {ret.notes && (
                                <div className="mt-4">
                                  <span className="font-medium">Notes: </span>
                                  <span className="text-muted-foreground">{ret.notes}</span>
                                </div>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </>
                  ))}
                </TableBody>
                {returns.length > 0 && (
                  <TableFooter className="border-t-2 border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 [&>tr]:border-0 [&>tr]:hover:bg-transparent">
                    <TableRow>
                      <TableCell className="print:hidden" />
                      <TableCell
                        colSpan={2 + (columnSettings.phone ? 1 : 0) + (columnSettings.originalSale ? 1 : 0)}
                        className="font-bold text-primary py-2.5"
                      >
                        GRAND TOTAL
                      </TableCell>
                      <TableCell className="text-center font-bold tabular-nums py-2.5">
                        {totalQty.toLocaleString("en-IN")}
                      </TableCell>
                      {columnSettings.gross && (
                        <TableCell className="text-right font-bold tabular-nums py-2.5">
                          ₹{Math.round(totalGross).toLocaleString("en-IN")}
                        </TableCell>
                      )}
                      {columnSettings.gst && (
                        <TableCell className="text-right font-bold tabular-nums py-2.5">
                          ₹{Math.round(totalGst).toLocaleString("en-IN")}
                        </TableCell>
                      )}
                      <TableCell className="text-right font-bold tabular-nums py-2.5">
                        ₹{Math.round(totalValue).toLocaleString("en-IN")}
                      </TableCell>
                      <TableCell
                        colSpan={4 + (columnSettings.adjInvoice ? 1 : 0) + (irnColumn ? 1 : 0)}
                        className="print:[display:none]"
                      />
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
                )}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between px-0 py-3 border-t border-slate-100 mt-2">
                  <div className="text-sm text-slate-500">
                    Showing {(currentPage - 1) * pageSize + 1} to{" "}
                    {Math.min(currentPage * pageSize, totalReturns)} of {totalReturns} returns
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="h-9 text-sm px-3 border-slate-200"
                    >
                      Previous
                    </Button>
                    <span className="text-sm text-slate-600 font-medium flex items-center px-2">
                      Page {currentPage} of {totalPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className="h-9 text-sm px-3 border-slate-200"
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Card>

        {saleReturnDialogs}

        {isDesktop && (
          <DesktopContextMenu
            isOpen={rowContextMenu.isOpen}
            position={rowContextMenu.position}
            items={rowContextMenu.contextData ? getReturnContextMenuItems(rowContextMenu.contextData) : []}
            onClose={rowContextMenu.closeMenu}
          />
        )}
      </div>
    </div>
  );
}
