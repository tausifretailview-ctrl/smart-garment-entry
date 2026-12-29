import { everyRow } from "@/lib/data/everyRow";
import { useState, useRef, useMemo, useCallback, useEffect } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useTabCachePanePath } from "@/contexts/TabCacheLayoutContext";
import { parseISO } from "date-fns";
import {
  PDC_CLEAR_PARAM,
  PDC_QUERY_HEAD,
  fetchPdcCheque,
  formatPdcDate,
  formatRupee,
  isPdcOpen,
  markPdcCleared,
  pdcReceiptDescription,
} from "@/lib/pdcCheques";
import { getAccountingEngineSettingsRow } from "@/lib/data/orgSettings";
import { useCustomerBalance } from "@/hooks/useCustomerBalance";
import { deleteLedgerEntries } from "@/lib/customerLedger";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarIcon, History, MessageCircle, TrendingDown, Printer, Check, ChevronsUpDown, Pencil, Trash2, ChevronLeft, ChevronRight, Coins, Send, Link2, Zap, Wallet, RefreshCw, ChevronDown } from "lucide-react";
import { Filter, Layers, Search, ArrowUpDown } from "lucide-react";
import {
  PAY_TONE,
  PayAgeChip,
  PayAgeLegend,
  PayRowCheck,
  PaySaveBar,
  PaySummaryBox,
  PayVoucherCard,
  PaymentMethodButtons,
  allocateOldestFirst,
  usePaySaveShortcut,
  formatPayMoney,
  formatPayRupee,
  payGridHeadRowClass,
  payGridTableClass,
  payLabelClass,
  payMoneyClass,
  PayPaidSub,
} from "@/components/accounts/paymentVoucherUi";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AccountsHistoryWindow } from "@/components/accounts/AccountsHistoryWindow";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { coerceToMap, safeMapGet } from "@/lib/coerceToMap";
import { differenceInDays, format } from "date-fns";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { applyRecomputedSalePaymentState } from "@/utils/recomputeSalePaymentState";
import { newReceiptSubmissionId, receiptRequestId } from "@/utils/receiptIdempotency";
import { toast } from "sonner";
import { buildPaymentReceiptWhatsAppMessage, paymentReceiptWhatsAppUrl } from "@/utils/paymentReceiptWhatsApp";
import {
  deleteJournalEntryByReference,
  recordCustomerAdvanceApplicationJournalEntry,
  recordCustomerReceiptJournalEntry,
} from "@/utils/accounting/journalService";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { fetchCustomerReceiptVouchers } from "@/utils/fetchAllRows";
import {
  ACCOUNTS_HISTORY_PERIOD_OPTIONS,
  type AccountsHistoryPeriod,
  filterVouchersForPaymentTab,
  getAccountsHistoryPeriodBounds,
  resolveVoucherPartyName,
  sortCustomerReceiptVouchersByEntryNewestFirst,
  voucherDateInPeriod,
  isSaleExcludedFromCustomerPaymentPicker,
} from "@/utils/paymentVoucherFilters";
import {
  fetchCustomersWithBalanceForPaymentPicker,
  searchCustomersForPaymentPicker,
} from "@/utils/customerPaymentPickerList";
import { useUserRoles } from "@/hooks/useUserRoles";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobileListCard } from "@/components/mobile/MobileListCard";
import { AdaptiveCustomerPicker } from "@/components/mobile/AdaptiveCustomerPicker";
import { AdaptivePaymentMethodPicker } from "@/components/mobile/AdaptivePaymentMethodPicker";
import { DEFAULT_RECEIPT_PAYMENT_METHODS } from "@/components/mobile/MobilePaymentMethodPickerSheet";
import { MixReceiptInputs } from "@/components/MixReceiptInputs";
import {
  EMPTY_MIX_RECEIPT_AMOUNTS,
  MIX_RECEIPT_METHOD,
  allocateMixLegsToLines,
  applyMixAmountEdit,
  formatMixReceiptLabel,
  mixBankProbeMethod,
  mixVoucherSuffix,
  validateMixReceipt,
  type MixReceiptAmounts,
  type MixReceiptLeg,
  type MixReceiptMethod,
} from "@/utils/mixReceiptSplit";
import { ReceivingBankAccountPicker } from "@/components/accounts/ReceivingBankAccountPicker";
import { useOrganizationBankAccounts } from "@/hooks/useOrganizationBankAccounts";
import {
  appendReceivingBankToDescription,
  formatBankAccountLabel,
  paymentMethodNeedsReceivingBank,
  validateReceivingBankForSave,
} from "@/utils/organizationBankAccounts";
import { ReassignPaymentDialog } from "./ReassignPaymentDialog";
import { AccountsExportButtons } from "@/components/accounts/AccountsExportButtons";
import { AccountsHistoryPanel } from "@/components/accounts/AccountsHistoryPanel";

import { invalidateCustomerFinancialSnapshot } from "@/utils/customerFinancialSnapshot";
import { invalidateAfterCustomerPaymentMutation } from "@/utils/invalidateDashboardQueries";
import {
  assertCustomerPaymentWithinOutstandingCap,
  formatPaymentExceedsOutstandingMessage,
  INVOICE_OVERPAYMENT_WARN_TOLERANCE_RUPEE,
  paymentExceedsOutstandingCap,
} from "@/utils/invoiceOverpaymentGuard";
import { CustomerPayKpis } from "@/components/accounts/CustomerPayKpis";
import {
  fetchCustomerOpeningBalanceRemaining,
  readCustomerOpeningBalanceFromOrgLedgerCache,
} from "@/utils/customerOpeningBalanceRemaining";
import { STALE_FREQUENT } from "@/lib/queryStaleTimes";
import { resolvePaymentPickerGridHeight, resolvePaymentTabLayout } from "@/utils/paymentTabLayout";
import {
  consumeAdvanceFIFO,
  createReceiptVoucher,
  derivePaidAndStatus,
  warnSettlementPathMismatch,
} from "@/utils/saleSettlement";
import {
  fetchSaleReceiptSplitsForInvoices,
  reconcileSaleInvoiceWithSplit,
  maxSupportedPaid,
  shouldPersistReconciledPaid,
  resolveReceiptReprintBalances,
  splitSaleLinkedReceiptRows,
  syncSalePaymentsFromVouchersBatch,
  type SaleReceiptVoucherSplit,
} from "@/utils/customerBalanceUtils";
import { customerReceiptReversedAmount } from "@/utils/customerReceiptDeletePlan";
import { fetchItemsGrossBySaleId } from "@/utils/fetchItemsGrossBySaleId";
import { deleteCustomerReceipt } from "@/utils/deleteCustomerReceipt";
import { rollbackStep } from "@/lib/rollbackStep";
import {
  fetchCustomerPendingCreditNotes,
  planCreditNoteAllocations,
  type CustomerPendingCreditNote,
} from "@/utils/customerPendingCreditNotes";
import {
  applySaleReturnCnToInvoices,
  prepareSaleReturnCnForApply,
} from "@/utils/applySaleReturnCnToInvoices";
import { formatCnApplyError } from "@/utils/saleReturnCnBalance";
// Sentinel ID used to represent the customer's remaining Opening Balance
// as a selectable row inside the invoice picker.
const OPENING_BALANCE_ID = "__opening_balance__";
const EMPTY_INVOICE_VOUCHER_SPLITS = new Map<string, SaleReceiptVoucherSplit>();
const EMPTY_PENDING_CNS: CustomerPendingCreditNote[] = [];

/** Stable primitive for memo deps — avoids Map / persisted plain-object identity churn. */
function voucherSplitsDepKey(value: unknown): string {
  const map = coerceToMap<string, SaleReceiptVoucherSplit>(
    value ?? EMPTY_INVOICE_VOUCHER_SPLITS,
  );
  if (map.size === 0) return "";
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, s]) => `${id}:${s.cash},${s.cn},${s.adv},${s.discount}`)
    .join("|");
}

function customerInvoicesDepKey(invoices: any[] | undefined): string {
  if (!invoices?.length) return "";
  return invoices
    .map(
      (inv) =>
        `${inv.id}:${inv.paid_amount ?? 0}:${inv.payment_status ?? ""}:${inv.net_amount ?? 0}:${inv.sale_return_adjust ?? 0}`,
    )
    .join("|");
}

/** Per-invoice due — same rules as Sales Invoice Dashboard (includes sale_return_adjust / CN). */
const getInvoiceOutstanding = (invoice: any, split?: SaleReceiptVoucherSplit | null) =>
  reconcileSaleInvoiceWithSplit(invoice, split).outstanding;
const toNumberOrZero = (value: any) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const MIN_PENDING_RUPEE = 1;
const SETTLEMENT_TOLERANCE_RUPEE = 0.99;
const roundToRupee = (value: any) => Math.max(0, Math.round(toNumberOrZero(value)));

function allocatedAmountForInvoice(
  allocatedAmounts: Record<string, string>,
  invoiceId: string,
  fallbackOutstanding: number,
): number {
  const raw = allocatedAmounts[invoiceId];
  if (raw === undefined || raw === "") return roundToRupee(fallbackOutstanding);
  return roundToRupee(raw);
}

/** Sum of per-invoice Pay allocations + optional opening balance row (pure — no setState). */
function computeSelectedPayableTotal(params: {
  selectedInvoiceIds: string[];
  allocatedAmounts: Record<string, string>;
  customerInvoices: any[] | undefined;
  invoiceVoucherSplits: Map<string, SaleReceiptVoucherSplit>;
  openingBalanceRemaining: number;
}): number {
  const {
    selectedInvoiceIds,
    allocatedAmounts,
    customerInvoices,
    invoiceVoucherSplits,
    openingBalanceRemaining,
  } = params;
  const invoicePart =
    customerInvoices
      ?.filter((inv) => selectedInvoiceIds.includes(inv.id))
      .reduce((sum, inv) => {
        const outstanding = getInvoiceOutstanding(inv, safeMapGet(invoiceVoucherSplits, inv.id));
        const allocated = Math.min(
          outstanding,
          allocatedAmountForInvoice(allocatedAmounts, inv.id, outstanding),
        );
        return sum + allocated;
      }, 0) ?? 0;
  const obPart = selectedInvoiceIds.includes(OPENING_BALANCE_ID)
    ? Number(openingBalanceRemaining || 0)
    : 0;
  return invoicePart + obPart;
}

/** Settlement (invoice total), optional % discount → cash received + discount rupees. */
function resolvePaymentBreakdown(
  settlementRaw: string,
  discountPercentRaw: string,
  discountAmountRaw: string,
) {
  const settlement = roundToRupee(settlementRaw);
  const pct = Math.min(100, Math.max(0, toNumberOrZero(discountPercentRaw)));
  let discount = 0;
  if (pct > 0 && settlement > 0) {
    discount = roundToRupee((settlement * pct) / 100);
  } else {
    discount = roundToRupee(discountAmountRaw);
    if (discount > settlement && settlement > 0) discount = settlement;
  }
  const cash = roundToRupee(Math.max(0, settlement - discount));
  return { settlement, discount, cash, discountPercent: pct };
}

/** Receipt modes for this tab: the usual list plus Mix (split across Cash / UPI / Card / Bank). */
const RECEIPT_METHODS_WITH_MIX = [
  ...DEFAULT_RECEIPT_PAYMENT_METHODS,
  { value: MIX_RECEIPT_METHOD, label: "Mix (Cash + UPI …)", icon: Layers, accentClass: "bg-rose-600 hover:bg-rose-700 text-white" },
];

async function rollbackCustomerReceiptVouchers(
  organizationId: string,
  created: Array<{ id: string }>,
  client: typeof supabase
) {
  for (const v of [...created].reverse()) {
    await rollbackStep("customer-receipt:delete-journal", () => deleteJournalEntryByReference(organizationId, "CustomerReceipt", v.id, client), {
      organizationId,
      recordId: v.id,
    });
    await rollbackStep("customer-receipt:delete-voucher", () => client.from("voucher_entries").delete().eq("id", v.id), {
      organizationId,
      recordId: v.id,
    });
  }
}

interface CustomerPaymentTabProps {
  organizationId: string;
  vouchers: any[] | undefined;
  sales: any[] | undefined;
  customers: any[] | undefined;
  settings: any;
  onShowReceipt: (receiptData: any) => void;
  onShowAdvanceDialog: () => void;
  onEditPayment: (voucher: any) => void;
  /** Hide recent-payments list (floating / full-page window shows shared history panel). */
  embedded?: boolean;
  /** Full viewport workspace — Vasy ERP scale; implies shell layout. */
  fullPage?: boolean;
  visitedTabs?: ReadonlySet<string>;
  /**
   * Told when the Customer Receipts window opens or closes. The full Payments page loads
   * customers and the bills summary (names, reprint balances) only while it is open.
   */
  onReceiptHistoryOpenChange?: (open: boolean) => void;
}

export function CustomerPaymentTab({
  organizationId,
  vouchers,
  sales,
  customers,
  settings,
  onShowReceipt,
  onShowAdvanceDialog,
  onEditPayment,
  embedded = false,
  fullPage = false,
  visitedTabs,
  onReceiptHistoryOpenChange,
}: CustomerPaymentTabProps) {
  const { shell, compact } = resolvePaymentTabLayout({ embedded, fullPage });
  const tabActive = shell || (visitedTabs?.has("customer-payment") ?? true);
  const queryClient = useQueryClient();
  const { isAdmin } = useUserRoles();
  const isMobile = useIsMobile();
  const { accounts: bankAccounts } = useOrganizationBankAccounts(organizationId);
  const bankAccountById = useMemo(
    () => new Map((bankAccounts ?? []).map((a) => [a.id, a])),
    [bankAccounts],
  );

  // Form states
  const [voucherDate, setVoucherDate] = useState<Date>(new Date());
  const [referenceId, setReferenceId] = useState("");
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [allocatedAmounts, setAllocatedAmounts] = useState<Record<string, string>>({});
  /** Sale return ids of pending credit notes ticked to adjust against the picked invoices. */
  const [selectedCnIds, setSelectedCnIds] = useState<string[]>([]);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [mixAmounts, setMixAmounts] = useState<MixReceiptAmounts>(EMPTY_MIX_RECEIPT_AMOUNTS);
  const [mixTouched, setMixTouched] = useState<Set<MixReceiptMethod>>(new Set());
  const [selectedBankAccountId, setSelectedBankAccountId] = useState<string | null>(null);
  const [chequeNumber, setChequeNumber] = useState("");
  const [chequeDate, setChequeDate] = useState<Date | undefined>(undefined);
  const [transactionId, setTransactionId] = useState("");
  const [upiPaymentDate, setUpiPaymentDate] = useState<Date | undefined>(undefined);
  const [upiCalendarOpen, setUpiCalendarOpen] = useState(false);
  const [discountPercent, setDiscountPercent] = useState("");
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [showDiscountOptions, setShowDiscountOptions] = useState(false);
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [invoiceSortNewest, setInvoiceSortNewest] = useState(false);
  const [autoFillAmount, setAutoFillAmount] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  usePaySaveShortcut(formRef);
  useEffect(() => {
    setInvoiceSearch("");
    setAutoFillAmount("");
  }, [referenceId]);
  const savingRef = useRef(false);

  // Customer search
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  const [customerSearchTerm, setCustomerSearchTerm] = useState("");

  // Selection and pagination
  const [selectedPaymentIds, setSelectedPaymentIds] = useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [receiptToDelete, setReceiptToDelete] = useState<any>(null);
  const bulkDeleteSilentRef = useRef(false);
  const receiptRowsRef = useRef<any[]>([]);
  const [customerPaymentsPage, setCustomerPaymentsPage] = useState(1);
  const [paymentSearchTerm, setPaymentSearchTerm] = useState("");
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string[]>([]);
  const [historyPeriodFilter, setHistoryPeriodFilter] = useState<AccountsHistoryPeriod>("all");
  /** Floating "Customer Receipts" window (full history, more rows per page). */
  const [receiptHistoryOpen, setReceiptHistoryOpen] = useState(false);
  useEffect(() => {
    onReceiptHistoryOpenChange?.(receiptHistoryOpen);
  }, [receiptHistoryOpen, onReceiptHistoryOpenChange]);
  const CUSTOMER_PAYMENTS_PER_PAGE = receiptHistoryOpen ? 50 : 10;

  const {
    data: customerReceiptHistory,
    isLoading: customerReceiptHistoryLoading,
    isError: customerReceiptHistoryError,
  } = useQuery({
    queryKey: ["customer-receipt-vouchers", organizationId],
    queryFn: () => fetchCustomerReceiptVouchers(organizationId),
    enabled: !!organizationId && tabActive && (!shell || receiptHistoryOpen),
    staleTime: 60 * 1000,
    gcTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  // Reassign dialog state
  const [reassignPayment, setReassignPayment] = useState<any>(null);
  const [reassignCustomerId, setReassignCustomerId] = useState("");
  const [reassignCustomerName, setReassignCustomerName] = useState("");

  // Fetch next receipt number
  const { data: previewReceiptNumber } = useQuery({
    queryKey: ["next-receipt-number", organizationId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("generate_voucher_number", {
        p_type: "receipt",
        p_date: format(new Date(), "yyyy-MM-dd"),
      });
      if (error) throw error;
      return data;
    },
    enabled: !!organizationId && tabActive,
    staleTime: 5000,
  });

  // Customers with an outstanding balance for the receipt picker.
  // Uses set-based get_customer_party_balances (same fast RPC as Customer Balances page).
  const {
    data: customersWithBalance,
    isLoading: customersWithBalanceLoading,
    isError: customersWithBalanceError,
    refetch: refetchCustomersWithBalance,
  } = useQuery({
    queryKey: ["customers-with-balance", organizationId, "payment-picker-v2"],
    queryFn: () => fetchCustomersWithBalanceForPaymentPicker(organizationId, supabase, queryClient),
    enabled: !!organizationId && tabActive,
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 2,
  });

  const trimmedCustomerSearch = customerSearchTerm.trim();
  const {
    data: searchedCustomers,
    isFetching: searchedCustomersLoading,
  } = useQuery({
    queryKey: ["customer-payment-picker-search", organizationId, trimmedCustomerSearch],
    queryFn: () => searchCustomersForPaymentPicker(organizationId, trimmedCustomerSearch, supabase),
    enabled: !!organizationId && tabActive && trimmedCustomerSearch.length >= 2,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const customerPickerOptions = useMemo(() => {
    const base = customersWithBalance ?? [];
    if (trimmedCustomerSearch.length < 2) return base;
    const merged = new Map(base.map((c) => [c.id, c]));
    for (const c of searchedCustomers ?? []) merged.set(c.id, c);
    return Array.from(merged.values());
  }, [customersWithBalance, searchedCustomers, trimmedCustomerSearch]);

  // Customer invoices
  const { data: customerInvoices } = useQuery({
    queryKey: ["customer-invoices", referenceId],
    queryFn: async () => {
      const { data, error } = await everyRow(supabase
        .from("sales")
        .select("*")
        .eq("customer_id", referenceId)
        .eq("organization_id", organizationId)
        .not("payment_status", "in", '("cancelled","hold")')
        .eq("is_cancelled", false)
        .is("deleted_at", null)
        .order("sale_date", { ascending: false }));
      if (error) throw error;
      const salesRows = (data || []).filter(
        (sale: { payment_status?: string | null; sale_number?: string | null; is_cancelled?: boolean | null }) =>
          !isSaleExcludedFromCustomerPaymentPicker(sale),
      );
      const saleIds = salesRows.map((s: any) => s.id).filter(Boolean);
      if (saleIds.length === 0) return salesRows;

      let splitBySale = new Map<string, SaleReceiptVoucherSplit>();
      try {
        splitBySale = coerceToMap<string, SaleReceiptVoucherSplit>(
          await fetchSaleReceiptSplitsForInvoices(
            supabase,
            organizationId,
            salesRows.map((sale: any) => ({
              id: sale.id,
              sale_number: sale.sale_number,
              customer_id: sale.customer_id,
            })),
          ),
        );
      } catch (e) {
        console.error("CustomerPaymentTab: invoice receipt splits failed", e);
      }

      // Same pre/post-return gate as Sales dashboard — without this, CN/SRA is ignored in Pending.
      let itemsGrossBySale = new Map<string, number>();
      try {
        const needingGross = salesRows
          .filter((s: any) => Number(s.sale_return_adjust || 0) > 0.01)
          .map((s: any) => s.id)
          .filter(Boolean);
        if (needingGross.length > 0) {
          itemsGrossBySale = await fetchItemsGrossBySaleId(supabase, needingGross);
        }
      } catch (e) {
        console.error("CustomerPaymentTab: items_gross fetch failed", e);
      }
      for (const sale of salesRows as any[]) {
        const g = itemsGrossBySale.get(sale.id);
        if (g != null) sale.items_gross = g;
      }

      // Sync paid_amount / payment_status from receipt vouchers (ledger-consistent).
      const updates = salesRows
        .map((sale: any) => {
          const split = safeMapGet<SaleReceiptVoucherSplit>(splitBySale, sale.id) ?? {
            cash: 0,
            cn: 0,
            adv: 0,
            discount: 0,
          };
          const rec = reconcileSaleInvoiceWithSplit(sale, split);
          const { paymentStatus: effectiveStatus } = derivePaidAndStatus({
            netAmount: Number(sale.net_amount || 0),
            saleReturnAdjust: Number(sale.sale_return_adjust || 0),
            cashReceived: split.cash,
            advanceApplied: split.adv,
            cnApplied: split.cn,
            discountGiven: split.discount,
            paymentMethod: sale.payment_method,
          });
          warnSettlementPathMismatch(
            "CustomerPaymentTab.normalizeSync",
            rec.payment_status,
            effectiveStatus,
          );
          return {
            sale,
            normalizedPaid: rec.paid_amount,
            normalizedStatus: rec.payment_status,
            supportedPaid: maxSupportedPaid(sale, split),
          };
        })
        .filter(({ sale, normalizedPaid, normalizedStatus, supportedPaid }) =>
          (Math.abs(Number(sale.paid_amount || 0) - normalizedPaid) > 0.009 ||
            (sale.payment_status || "pending") !== normalizedStatus) &&
          // Never persist a higher paid amount that no receipt or counter tender supports.
          shouldPersistReconciledPaid(Number(sale.paid_amount || 0), normalizedPaid, supportedPaid)
        );

      // A bill that looks off is settled by the database's own rule (compute_sale_settlement),
      // not by the figure above: that one added the counter payment AND the receipt the app makes
      // from it ("Counter payment received for sale …"), so opening this tab wrote 4,700 on a bill
      // paid 2,350 at the counter + 2,000 advance (VASTRAKALA POS/26-27/803, Nov 2026).
      if (updates.length > 0) {
        const recomputed = await Promise.all(
          updates.map(({ sale }) =>
            applyRecomputedSalePaymentState(sale.id, organizationId, supabase).catch(() => null),
          ),
        );
        updates.forEach(({ sale }, i) => {
          const r = recomputed[i];
          if (!r || r.skipped) return;
          sale.paid_amount = r.paidAmount;
          sale.payment_status = r.paymentStatus;
        });
      }

      return salesRows.filter((sale: any) => {
        const split = safeMapGet<SaleReceiptVoucherSplit>(splitBySale, sale.id) ?? {
          cash: 0,
          cn: 0,
          adv: 0,
          discount: 0,
        };
        const rec = reconcileSaleInvoiceWithSplit(sale, split);
        return rec.outstanding >= MIN_PENDING_RUPEE;
      });
    },
    enabled: !!referenceId && tabActive,
  });

  const { data: customerInvoiceVoucherSplitsRaw, isFetched: invoiceSplitsFetched } = useQuery({
    queryKey: ["customer-invoice-voucher-splits", organizationId, referenceId, customerInvoices?.length || 0],
    queryFn: async () => {
      const rows = customerInvoices || [];
      if (!organizationId || rows.length === 0) return EMPTY_INVOICE_VOUCHER_SPLITS;
      try {
        const splits = await fetchSaleReceiptSplitsForInvoices(
          supabase,
          organizationId,
          rows.map((s: any) => ({
            id: s.id,
            sale_number: s.sale_number,
            customer_id: s.customer_id,
          })),
        );
        return coerceToMap<string, SaleReceiptVoucherSplit>(splits);
      } catch (e) {
        console.error("CustomerPaymentTab: customerInvoiceVoucherSplits query failed", e);
        return EMPTY_INVOICE_VOUCHER_SPLITS;
      }
    },
    enabled: !!organizationId && !!referenceId && !!customerInvoices && customerInvoices.length > 0 && tabActive,
  });

  const invoiceVoucherSplitsKey = voucherSplitsDepKey(customerInvoiceVoucherSplitsRaw);
  const invoiceVoucherSplits = useMemo(
    () =>
      coerceToMap<string, SaleReceiptVoucherSplit>(
        customerInvoiceVoucherSplitsRaw ?? EMPTY_INVOICE_VOUCHER_SPLITS,
      ),
    [invoiceVoucherSplitsKey, customerInvoiceVoucherSplitsRaw],
  );

  const customerInvoicesKey = customerInvoicesDepKey(customerInvoices);

  // Remaining Opening Balance — OB from org-ledger cache; vouchers only on the wire.
  const openingBalanceSeed = useMemo(
    () =>
      referenceId && organizationId
        ? readCustomerOpeningBalanceFromOrgLedgerCache(queryClient, organizationId, referenceId)
        : undefined,
    [referenceId, organizationId, queryClient, customersWithBalance],
  );

  const { data: openingBalanceRemaining = 0, isFetched: openingBalanceFetched } = useQuery({
    queryKey: ["customer-opening-balance-remaining", referenceId, organizationId, openingBalanceSeed],
    queryFn: () =>
      fetchCustomerOpeningBalanceRemaining(supabase, organizationId!, referenceId!, queryClient),
    enabled: !!referenceId && !!organizationId && tabActive,
    staleTime: STALE_FREQUENT,
    refetchOnWindowFocus: false,
  });

  const {
    balance: customerBalance,
    unusedAdvanceTotal: advanceBalance,
    cnAvailableTotal: adjustedOutstandingCreditTotal,
    isLoading: customerBalanceLoading,
  } = useCustomerBalance(referenceId || null, organizationId);

  // Pending (unadjusted) credit notes — listed under the invoices so they can be adjusted here.
  const { data: pendingCreditNotes = EMPTY_PENDING_CNS } = useQuery({
    queryKey: ["customer-pending-credit-notes", organizationId, referenceId],
    queryFn: () => fetchCustomerPendingCreditNotes(supabase, organizationId, referenceId),
    enabled: !!organizationId && !!referenceId && tabActive,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  /** CN amount each picked invoice gets from the ticked credit notes (oldest bill / oldest CN first). */
  const planCnFor = useCallback(
    (invoiceIds: string[], allocations: Record<string, string>, cnIds: string[]) => {
      const cns = pendingCreditNotes.filter((c) => cnIds.includes(c.saleReturnId));
      const invoices = (customerInvoices || [])
        .filter((inv: any) => invoiceIds.includes(inv.id))
        .slice()
        .sort(
          (a: any, b: any) =>
            String(a.sale_date || "").localeCompare(String(b.sale_date || "")) ||
            String(a.created_at || "").localeCompare(String(b.created_at || "")),
        )
        .map((inv: any) => {
          const outstanding = getInvoiceOutstanding(inv, safeMapGet(invoiceVoucherSplits, inv.id));
          return {
            id: inv.id as string,
            sale_number: inv.sale_number as string | null,
            due: Math.min(roundToRupee(outstanding), allocatedAmountForInvoice(allocations, inv.id, outstanding)),
          };
        });
      return planCreditNoteAllocations(invoices, cns);
    },
    [pendingCreditNotes, customerInvoices, invoiceVoucherSplits],
  );

  /** Lifetime Dr — SQL snapshot (same as POS picker / Customer Balances list). */
  const lifetimeOutstanding = useMemo(() => {
    if (!referenceId) return undefined;
    if (customerBalance != null && !Number.isNaN(Number(customerBalance))) {
      return Number(customerBalance);
    }
    return customersWithBalance?.find((c) => c.id === referenceId)?.outstandingBalance;
  }, [referenceId, customerBalance, customersWithBalance]);

  const balanceBannerLoading = !!referenceId && customerBalanceLoading;

  /** Sum of opening + per-invoice pending (matches Select Invoices list; includes sale_return_adjust). */
  const listedInvoicePendingTotal = useMemo(() => {
    if (!referenceId) return 0;
    return (
      (customerInvoices || []).reduce(
        (s, inv) => s + getInvoiceOutstanding(inv, safeMapGet(invoiceVoucherSplits, inv.id)),
        0
      ) + (openingBalanceRemaining || 0)
    );
  }, [referenceId, customerInvoicesKey, invoiceVoucherSplitsKey, openingBalanceRemaining, customerInvoices, invoiceVoucherSplits]);


  const selectedInvoiceIdsKey = selectedInvoiceIds.join("|");
  const allocatedAmountsKey = JSON.stringify(allocatedAmounts);

  /** Amount the Apply Advance button would allocate (OB + selected invoices, capped by unused advance). */
  const selectedAdvanceApplyAmount = useMemo(() => {
    if (!referenceId || selectedInvoiceIds.length === 0) return 0;
    const obPart =
      selectedInvoiceIds.includes(OPENING_BALANCE_ID) &&
      Number(openingBalanceRemaining || 0) >= MIN_PENDING_RUPEE
        ? Number(openingBalanceRemaining || 0)
        : 0;
    const invPart = (customerInvoices || [])
      .filter((inv) => selectedInvoiceIds.includes(inv.id))
      .reduce(
        (sum, inv) => sum + getInvoiceOutstanding(inv, safeMapGet(invoiceVoucherSplits, inv.id)),
        0,
      );
    return Math.min(advanceBalance, obPart + invPart);
  }, [
    referenceId,
    selectedInvoiceIdsKey,
    openingBalanceRemaining,
    customerInvoicesKey,
    invoiceVoucherSplitsKey,
    advanceBalance,
    customerInvoices,
    invoiceVoucherSplits,
    selectedInvoiceIds,
  ]);

  const selectedPayableTotal = useMemo(
    () =>
      computeSelectedPayableTotal({
        selectedInvoiceIds,
        allocatedAmounts,
        customerInvoices,
        invoiceVoucherSplits,
        openingBalanceRemaining,
      }),
    [
      selectedInvoiceIdsKey,
      allocatedAmountsKey,
      customerInvoicesKey,
      invoiceVoucherSplitsKey,
      openingBalanceRemaining,
      customerInvoices,
      invoiceVoucherSplits,
    ],
  );

  const discountAmountDisplay = useMemo(() => {
    const pct = toNumberOrZero(discountPercent);
    if (pct <= 0) return discountAmount;
    const settlement = roundToRupee(amount);
    if (settlement <= 0) return "";
    return roundToRupee((settlement * pct) / 100).toFixed(2);
  }, [amount, discountPercent, discountAmount]);

  const applyAmountFromSelection = useCallback(
    (invoiceIds: string[], allocations: Record<string, string>, cnIds: string[] = selectedCnIds) => {
      if (invoiceIds.length === 0 || !customerInvoices) {
        setAmount("");
        return;
      }
      const total = computeSelectedPayableTotal({
        selectedInvoiceIds: invoiceIds,
        allocatedAmounts: allocations,
        customerInvoices,
        invoiceVoucherSplits,
        openingBalanceRemaining,
      });
      const cnTotal = cnIds.length > 0 ? planCnFor(invoiceIds, allocations, cnIds).total : 0;
      const nextAmount = roundToRupee(total - cnTotal).toFixed(2);
      setAmount((prev) => (prev === nextAmount ? prev : nextAmount));
    },
    [customerInvoicesKey, invoiceVoucherSplitsKey, openingBalanceRemaining, customerInvoices, invoiceVoucherSplits, selectedCnIds, planCnFor],
  );

  const cnPlan = useMemo(
    () => planCnFor(selectedInvoiceIds, allocatedAmounts, selectedCnIds),
    [planCnFor, selectedInvoiceIdsKey, allocatedAmountsKey, selectedCnIds, selectedInvoiceIds, allocatedAmounts],
  );
  /** What is left to collect in cash / bank after the ticked credit notes. */
  const payableAfterCn = Math.max(0, roundToRupee(selectedPayableTotal) - cnPlan.total);

  const toggleCreditNoteSelection = (saleReturnId: string) => {
    const nextCn = selectedCnIds.includes(saleReturnId)
      ? selectedCnIds.filter((id) => id !== saleReturnId)
      : [...selectedCnIds, saleReturnId];
    setSelectedCnIds(nextCn);
    applyAmountFromSelection(selectedInvoiceIds, allocatedAmounts, nextCn);
  };

  const toggleInvoiceSelection = (invoiceId: string, roundedBalance: number) => {
    const isSelected = selectedInvoiceIds.includes(invoiceId);
    if (isSelected) {
      const nextIds = selectedInvoiceIds.filter((id) => id !== invoiceId);
      const nextAlloc = { ...allocatedAmounts };
      delete nextAlloc[invoiceId];
      setSelectedInvoiceIds(nextIds);
      setAllocatedAmounts(nextAlloc);
      applyAmountFromSelection(nextIds, nextAlloc);
      return;
    }
    const nextIds = [...selectedInvoiceIds, invoiceId];
    const nextAlloc = { ...allocatedAmounts, [invoiceId]: roundedBalance.toFixed(2) };
    setSelectedInvoiceIds(nextIds);
    setAllocatedAmounts(nextAlloc);
    applyAmountFromSelection(nextIds, nextAlloc);
  };

  const toggleOpeningBalanceSelection = () => {
    const nextIds = selectedInvoiceIds.includes(OPENING_BALANCE_ID)
      ? selectedInvoiceIds.filter((id) => id !== OPENING_BALANCE_ID)
      : [...selectedInvoiceIds, OPENING_BALANCE_ID];
    setSelectedInvoiceIds(nextIds);
    applyAmountFromSelection(nextIds, allocatedAmounts);
  };

  const resetForm = () => {
    setVoucherDate(new Date());
    setReferenceId("");
    setSelectedInvoiceIds([]);
    setAllocatedAmounts({});
    setSelectedCnIds([]);
    setDescription("");
    setAmount("");
    setPaymentMethod("cash");
    setMixAmounts(EMPTY_MIX_RECEIPT_AMOUNTS);
    setMixTouched(new Set());
    setSelectedBankAccountId(null);
    setChequeNumber("");
    setChequeDate(undefined);
    setTransactionId("");
    setUpiPaymentDate(undefined);
    setDiscountPercent("");
    setDiscountAmount("");
    setDiscountReason("");
    setShowDiscountOptions(false);
    queryClient.invalidateQueries({ queryKey: ["next-receipt-number"] });
  };

  // Apply advance to selected invoices and/or opening balance (OB first, then invoices by date).
  const applyAdvanceMutation = useMutation({
    mutationFn: async () => {
      if (savingRef.current) {
        throw new Error('Save already in progress');
      }
      savingRef.current = true;
      try {
      if (!referenceId || selectedInvoiceIds.length === 0) throw new Error("Select customer and invoices");
      const includesOpeningBalance =
        selectedInvoiceIds.includes(OPENING_BALANCE_ID) &&
        Number(openingBalanceRemaining || 0) >= MIN_PENDING_RUPEE;
      const invoicesToProcess = (customerInvoices || [])
        .filter((inv) => selectedInvoiceIds.includes(inv.id))
        .slice()
        .sort((a: any, b: any) => {
          const da = String(a.sale_date || "");
          const db = String(b.sale_date || "");
          if (da !== db) return da < db ? -1 : 1;
          return String(a.created_at || "").localeCompare(String(b.created_at || ""));
        });
      if (!includesOpeningBalance && invoicesToProcess.length === 0) {
        throw new Error("No invoices or opening balance selected");
      }
      const invoiceOutstanding = invoicesToProcess.reduce(
        (sum, inv) => sum + getInvoiceOutstanding(inv, safeMapGet(invoiceVoucherSplits, inv.id)),
        0,
      );
      const obOutstanding = includesOpeningBalance ? Number(openingBalanceRemaining || 0) : 0;
      const totalOutstanding = invoiceOutstanding + obOutstanding;
      const amountToApply = Math.min(advanceBalance, totalOutstanding);
      if (amountToApply <= 0) throw new Error("No advance balance to apply");
      
      const acctAdv = await getAccountingEngineSettingsRow(organizationId, supabase);
      const postLedgerAdv = isAccountingEngineEnabled(
        acctAdv as { accounting_engine_enabled?: boolean } | null
      );

      const advYmd = format(new Date(), "yyyy-MM-dd");
      let remaining = amountToApply;

      const saleRevertAdv: Array<{ id: string; prevPaid: number; prevStatus: string }> = [];
      const createdAdvanceVoucherIds: string[] = [];
      const advanceSyncedInvoiceIds: string[] = [];

      try {
        // FIFO: opening balance first (predates every invoice), then invoices by sale_date ASC.
        if (includesOpeningBalance && remaining > 0) {
          const applyAmt = Math.min(remaining, obOutstanding);
          if (applyAmt >= MIN_PENDING_RUPEE) {
            const advDesc = "Adjusted from advance balance for Opening Balance";
            const { vouchers } = await consumeAdvanceFIFO(supabase, {
              customerId: referenceId,
              organizationId,
              targetOpeningBalance: true,
              requestedAmount: applyAmt,
              voucherDate: advYmd,
            });
            createdAdvanceVoucherIds.push(...vouchers);
            const lastVoucherId = vouchers?.length ? vouchers[vouchers.length - 1] : null;
            if (postLedgerAdv && lastVoucherId) {
              await recordCustomerAdvanceApplicationJournalEntry(
                lastVoucherId,
                organizationId,
                applyAmt,
                advYmd,
                advDesc,
                supabase,
              );
            }
            remaining -= applyAmt;
          }
        }

        for (const invoice of invoicesToProcess) {
          if (remaining <= 0) break;
          const outstanding = getInvoiceOutstanding(invoice, safeMapGet(invoiceVoucherSplits, invoice.id));
          const applyAmt = Math.min(remaining, outstanding);
          if (applyAmt <= 0) continue;
          saleRevertAdv.push({
            id: invoice.id,
            prevPaid: Number(invoice.paid_amount || 0),
            prevStatus: String(invoice.payment_status || "pending"),
          });

          const advDesc = `Adjusted from advance balance for ${invoice.sale_number}`;
          const { vouchers } = await consumeAdvanceFIFO(supabase, {
            customerId: referenceId,
            organizationId,
            saleId: invoice.id,
            requestedAmount: applyAmt,
            voucherDate: advYmd,
          });
          createdAdvanceVoucherIds.push(...vouchers);
          const lastVoucherId = vouchers?.length ? vouchers[vouchers.length - 1] : null;
          if (postLedgerAdv && lastVoucherId) {
            await recordCustomerAdvanceApplicationJournalEntry(
              lastVoucherId,
              organizationId,
              applyAmt,
              advYmd,
              advDesc,
              supabase,
            );
          }
          advanceSyncedInvoiceIds.push(invoice.id);
          remaining -= applyAmt;
        }

        if (advanceSyncedInvoiceIds.length > 0) {
          await syncSalePaymentsFromVouchersBatch(
            advanceSyncedInvoiceIds,
            organizationId,
            advYmd,
            supabase,
          );
        }
      } catch (advErr) {
        for (const vid of [...createdAdvanceVoucherIds].reverse()) {
          await rollbackStep("advance-apply:delete-journal", () => deleteJournalEntryByReference(organizationId, "CustomerAdvanceApplication", vid, supabase), {
            organizationId,
            recordId: vid,
          });
          await rollbackStep("advance-apply:delete-voucher", () => supabase.from("voucher_entries").delete().eq("id", vid), {
            organizationId,
            recordId: vid,
          });
        }
        for (const s of saleRevertAdv) {
          await rollbackStep(
            "advance-apply:restore-invoice",
            () => supabase.from("sales").update({ paid_amount: s.prevPaid, payment_status: s.prevStatus }).eq("id", s.id),
            { organizationId, recordId: s.id },
          );
        }
        throw advErr;
      }
      return { applied: amountToApply - remaining };
      } finally {
        savingRef.current = false;
      }
    },
    onSuccess: (data) => {
      toast.success(`₹${Math.round(data.applied).toLocaleString('en-IN')} advance applied`);
      queryClient.invalidateQueries({ queryKey: ["voucher-entries"] });
      queryClient.invalidateQueries({ queryKey: ["customer-receipt-vouchers", organizationId] });
      queryClient.invalidateQueries({ queryKey: ["customer-invoices"] });
      queryClient.invalidateQueries({ queryKey: ["customer-balance"] });
      queryClient.invalidateQueries({ queryKey: ["customer-advance-balance"] });
      queryClient.invalidateQueries({ queryKey: ["customer-advances"] });
      queryClient.invalidateQueries({ queryKey: ["customer-opening-balance-remaining"] });
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      invalidateAfterCustomerPaymentMutation(queryClient, organizationId);
      queryClient.invalidateQueries({ queryKey: ["customers-with-balance"] });
      queryClient.invalidateQueries({ queryKey: ["journal-vouchers"] });
      invalidateCustomerFinancialSnapshot(queryClient, organizationId, referenceId);
      setSelectedInvoiceIds([]);
      setAllocatedAmounts({});
      setSelectedCnIds([]);
    },
    onError: (error: Error) => toast.error(`Failed to apply advance: ${error.message}`),
  });

  // Create voucher mutation
  const createVoucher = useMutation({
    mutationFn: async () => {
      if (savingRef.current) {
        throw new Error('Save already in progress');
      }
      savingRef.current = true;
      try {
      const acctSettingsGl = await getAccountingEngineSettingsRow(organizationId, supabase);
      const postLedger = isAccountingEngineEnabled(
        acctSettingsGl as { accounting_engine_enabled?: boolean } | null
      );

      const includesOpeningBalance = selectedInvoiceIds.includes(OPENING_BALANCE_ID);
      const invoicesToProcess = selectedInvoiceIds.filter(id => id !== OPENING_BALANCE_ID);
      if (!referenceId) throw new Error("Please select a customer to record payment");
      const isMix = paymentMethod === MIX_RECEIPT_METHOD;
      const bankValidation = validateReceivingBankForSave(
        isMix ? mixBankProbeMethod(mixAmounts) : paymentMethod,
        bankAccounts,
        selectedBankAccountId,
      );
      if (!bankValidation.ok) {
        throw new Error("message" in bankValidation ? bankValidation.message : "Invalid receiving bank");
      }
      const receivingBankAccountId = bankValidation.bankAccountId;
      const receivingBankAccount = receivingBankAccountId
        ? bankAccountById.get(receivingBankAccountId) ?? null
        : null;
      const applyBankToDescription = (desc: string) =>
        receivingBankAccount
          ? appendReceivingBankToDescription(desc, receivingBankAccount)
          : desc;
      const { cash: paymentAmount, discount: discountValue } = resolvePaymentBreakdown(
        amount,
        discountPercent,
        discountAmount,
      );
      const settlementTotal = roundToRupee(paymentAmount + discountValue);
      let mixLegs: MixReceiptLeg[] = [];
      if (isMix && settlementTotal > 0) {
        const mixCheck = validateMixReceipt(mixAmounts, paymentAmount);
        if (!mixCheck.ok) throw new Error("message" in mixCheck ? mixCheck.message : "Invalid mix split");
        mixLegs = mixCheck.legs;
      }

      // Ticked credit notes: plan per invoice, then re-check each one live before anything is
      // written (a CN used meanwhile on another screen is refused here, never applied twice).
      const plan = planCnFor(invoicesToProcess, allocatedAmounts, selectedCnIds);
      const cnBySale = plan.bySale;
      const cnTotal = plan.total;
      const preparedCns: Array<{ cn: CustomerPendingCreditNote; creditNoteId: string; available: number }> = [];
      for (const cn of pendingCreditNotes) {
        const use = plan.byCreditNote.get(cn.saleReturnId);
        if (!use || use.length === 0) continue;
        const need = use.reduce((s, u) => s + u.amount, 0);
        const prepared = await prepareSaleReturnCnForApply(supabase, {
          organizationId,
          saleReturnId: cn.saleReturnId,
          creditNoteIdHint: cn.creditNoteId,
          returnNumber: cn.label,
          customerName: customersWithBalance?.find((c) => c.id === referenceId)?.customer_name,
          creditAmountFallback: cn.available,
        });
        if (need > prepared.available + 0.01) {
          throw new Error(
            `${cn.label} now has only ₹${prepared.available} left (₹${need} picked). Refresh and try again.`,
          );
        }
        preparedCns.push({ cn, ...prepared });
      }
      if (settlementTotal <= 0 && cnTotal <= 0) throw new Error("Please enter a valid amount");

      // Fresh outstanding cap — blocks stale-cache overpayments before any voucher write.
      await assertCustomerPaymentWithinOutstandingCap(supabase, {
        organizationId,
        saleIds: invoicesToProcess,
        customerId: referenceId,
        includeOpeningBalance: includesOpeningBalance,
        proposedSettlement: settlementTotal + cnTotal,
        queryClient,
      });

      const receiptSubmissionId = newReceiptSubmissionId();

      let remainingCash = paymentAmount;
      let remainingDiscount = discountValue;
      /** Apply settlement to invoices/OB: use cash first, then discount (matches “received + waived” mentally). */
      const takeFromPool = (totalNeedRaw: number) => {
        const t = roundToRupee(totalNeedRaw);
        if (t <= 0) return { cash: 0, discount: 0 };
        let c = Math.min(remainingCash, t);
        let d = t - c;
        if (d > remainingDiscount) {
          d = remainingDiscount;
          c = t - d;
        }
        remainingCash = roundToRupee(remainingCash - c);
        remainingDiscount = roundToRupee(remainingDiscount - d);
        return { cash: c, discount: d };
      };

      const processedInvoices: any[] = [];
      // Treat as opening-balance-only when nothing real is selected and either OB row is selected,
      // or no invoices exist at all (legacy behaviour).
      const isOpeningBalancePayment = invoicesToProcess.length === 0;
      let openingBalanceApplied = 0;
      let openingBalanceCash = 0;
      let openingBalanceDiscount = 0;

      // If user selected the Opening Balance row alongside invoices, settle OB FIRST
      // up to its remaining amount, then apply the rest to invoices.
      if (includesOpeningBalance && invoicesToProcess.length > 0) {
        const obRemaining = roundToRupee(openingBalanceRemaining);
        const pool = remainingCash + remainingDiscount;
        openingBalanceApplied = Math.min(pool, obRemaining);
        const split = takeFromPool(openingBalanceApplied);
        openingBalanceCash = split.cash;
        openingBalanceDiscount = split.discount;
      }

      if (invoicesToProcess.length > 0) {
        for (const invoiceId of invoicesToProcess) {
          const pool = remainingCash + remainingDiscount;
          if (pool <= 0) break;
          const invoice = customerInvoices?.find(inv => inv.id === invoiceId);
          if (!invoice) continue;
          const currentPaid = invoice.paid_amount || 0;
          const outstandingBeforeCn = getInvoiceOutstanding(invoice, safeMapGet(invoiceVoucherSplits, invoiceId));
          const cnForInvoice = cnBySale.get(invoiceId) || 0;
          // Cash covers only what the credit notes leave on this bill.
          const outstanding = Math.max(0, outstandingBeforeCn - cnForInvoice);
          const allocatedForInvoice = Math.max(
            0,
            allocatedAmountForInvoice(allocatedAmounts, invoiceId, outstandingBeforeCn) - cnForInvoice,
          );
          const amountToApply = Math.min(pool, outstanding, allocatedForInvoice);
          if (amountToApply <= 0) continue;
          const { cash: cashApplied, discount: discountApplied } = takeFromPool(amountToApply);
          const projectedPaidAmount = currentPaid + amountToApply;
          processedInvoices.push({
            invoice,
            amountApplied: amountToApply,
            cashApplied,
            discountApplied,
            newPaidAmount: projectedPaidAmount,
            previousBalance: outstanding,
            currentBalance: outstanding - amountToApply,
          });
        }
      }

      // Invoice (+ mixed OB) path allocates via Math.min; leftover would be discarded while the
      // voucher used to record only applied legs — reject unallocated remainder explicitly.
      // OB-only writes the full settlement against the customer; fresh assert already capped it.
      if (!isOpeningBalancePayment) {
        const leftoverPool = roundToRupee(remainingCash + remainingDiscount);
        if (leftoverPool > INVOICE_OVERPAYMENT_WARN_TOLERANCE_RUPEE) {
          throw new Error(formatPaymentExceedsOutstandingMessage(settlementTotal - leftoverPool));
        }
      }

      // Credit note only (nothing left to collect): no cash receipt, just the CN adjustment.
      const hasCashPart = settlementTotal > 0;
      let voucherNumber: string | null = null;
      if (hasCashPart) {
        const { data: vn, error: numberError } = await supabase.rpc("generate_voucher_number", { p_type: "receipt", p_date: format(voucherDate, "yyyy-MM-dd") });
        if (numberError) throw numberError;
        voucherNumber = vn as string;
      }

      const invoiceNumbers = processedInvoices.map(p => p.invoice.sale_number).join(', ');
      let paymentDetails = '';
      if (paymentMethod === 'cheque' && chequeNumber) {
        paymentDetails = ` | Cheque No: ${chequeNumber}`;
        if (chequeDate) paymentDetails += `, Date: ${format(chequeDate, 'dd/MM/yyyy')}`;
      } else if (
        (paymentMethod === 'other' ||
          paymentMethod === 'bank_transfer' ||
          paymentMethod === 'upi' ||
          paymentMethod === 'card' ||
          paymentMethod === 'online' ||
          paymentMethod === MIX_RECEIPT_METHOD) &&
        transactionId
      ) {
        paymentDetails = ` | Transaction ID: ${transactionId}`;
        if (paymentMethod === 'upi' && upiPaymentDate) paymentDetails += `, UPI Date: ${format(upiPaymentDate, 'dd/MM/yyyy')}`;
      }

      let finalDescription: string;
      if (isOpeningBalancePayment) {
        const customerName = customersWithBalance?.find(c => c.id === referenceId)?.customer_name || 'Customer';
        finalDescription = description ? `${description}${paymentDetails}` : `Opening Balance Payment from ${customerName}${paymentDetails}`;
      } else {
        finalDescription = description ? `${description}${paymentDetails}` : `Payment for: ${invoiceNumbers}${paymentDetails}`;
      }

      const discountSuffix = discountValue > 0 ? ` | Discount: ₹${discountValue.toFixed(2)}${discountReason ? ` (${discountReason})` : ''}` : '';

      const createdVouchers: any[] = [];
      const voucherDateYmd = format(voucherDate, "yyyy-MM-dd");

      type ReceiptLine = {
        referenceId: string;
        referenceType?: "sale" | "customer";
        clientPart: string;
        voucherNumber: string;
        cash: number;
        discount: number;
        discountReason: string | null;
        /** Saved on the voucher (with receiving bank). */
        description: string;
        /** Journal narration (legacy: without the bank line on the single path). */
        journalDescription: string;
      };

      /**
       * One settlement line (OB / invoice / single) → one voucher, or one voucher
       * per mode for Mix (RCP/…/5-1, RCP/…/5-1B …). Discount sits on the first.
       */
      const writeReceiptLine = async (
        line: ReceiptLine,
        legs: { method: string; amount: number }[],
      ) => {
        for (let k = 0; k < legs.length; k++) {
          const leg = legs[k];
          if (k > 0 && leg.amount <= 0) continue;
          const legDiscount = k === 0 ? line.discount : 0;
          const legNumber =
            k === 0
              ? line.voucherNumber
              : `${line.voucherNumber}${line.voucherNumber === voucherNumber ? "-" : ""}${mixVoucherSuffix(k)}`;
          const created = await createReceiptVoucher(supabase, {
            organizationId,
            referenceId: line.referenceId,
            referenceType: line.referenceType,
            clientRequestId: receiptRequestId(
              receiptSubmissionId,
              isMix ? `${line.clientPart}:${leg.method}` : line.clientPart,
            ),
            voucherNumber: legNumber,
            voucherDate: voucherDateYmd,
            amount: leg.amount,
            discountAmount: legDiscount,
            discountReason: legDiscount > 0 ? line.discountReason : null,
            paymentMethod: leg.method,
            receivingBankAccountId: paymentMethodNeedsReceivingBank(leg.method)
              ? receivingBankAccountId
              : null,
            description: line.description,
          });
          const voucher = {
            id: created.id,
            voucher_number: created.voucher_number,
            total_amount: leg.amount,
            discount_amount: legDiscount,
            voucher_date: voucherDateYmd,
            description: line.journalDescription,
          };
          createdVouchers.push(voucher);
          if (
            postLedger &&
            voucher?.id &&
            (leg.method || "").toLowerCase() !== "advance_adjustment"
          ) {
            try {
              await recordCustomerReceiptJournalEntry(
                voucher.id,
                organizationId,
                Number(voucher.total_amount || 0) + Number(voucher.discount_amount || 0),
                Number(voucher.discount_amount || 0),
                leg.method,
                voucher.voucher_date as string,
                String(voucher.description || finalDescription),
                supabase
              );
            } catch (glErr) {
              await rollbackCustomerReceiptVouchers(organizationId, createdVouchers, supabase);
              throw glErr;
            }
          }
        }
      };

      const lines: ReceiptLine[] = [];
      if (!isOpeningBalancePayment && processedInvoices.length > 0) {
        // Optional Opening Balance leg, when mixed with invoices
        if (includesOpeningBalance && openingBalanceApplied > 0) {
          const obDiscSuffix =
            openingBalanceDiscount > 0
              ? ` | Discount: ₹${openingBalanceDiscount.toFixed(2)}${discountReason ? ` (${discountReason})` : ""}`
              : "";
          const obDesc = applyBankToDescription(`Opening Balance Payment${paymentDetails}${obDiscSuffix}`);
          lines.push({
            referenceId: referenceId!,
            referenceType: "customer",
            clientPart: "ob",
            voucherNumber: `${voucherNumber}-OB`,
            cash: openingBalanceCash,
            discount: openingBalanceDiscount,
            discountReason: discountReason || null,
            description: obDesc,
            journalDescription: obDesc,
          });
        }
        for (let i = 0; i < processedInvoices.length; i++) {
          const processed = processedInvoices[i];
          const invoiceDescription = `Payment for ${processed.invoice.sale_number}${paymentDetails}`;
          const invoiceDiscountSuffix =
            processed.discountApplied > 0
              ? ` | Discount: ₹${processed.discountApplied.toFixed(2)}${discountReason ? ` (${discountReason})` : ""}`
              : "";
          const invDesc = applyBankToDescription(invoiceDescription + invoiceDiscountSuffix);
          lines.push({
            referenceId: processed.invoice.id,
            clientPart: processed.invoice.id,
            voucherNumber: processedInvoices.length > 1 ? `${voucherNumber}-${i + 1}` : (voucherNumber as string),
            cash: processed.cashApplied,
            discount: processed.discountApplied,
            discountReason: discountReason || null,
            description: invDesc,
            journalDescription: invDesc,
          });
        }
      } else {
        // total_amount = cash/collected only; discount_amount = CD/waiver. Settlement = sum (matches multi-invoice rows).
        lines.push({
          referenceId: isOpeningBalancePayment
            ? referenceId!
            : processedInvoices[0]?.invoice.id || referenceId!,
          referenceType: isOpeningBalancePayment ? "customer" : "sale",
          clientPart: "single",
          voucherNumber: voucherNumber as string,
          cash: paymentAmount,
          discount: discountValue,
          discountReason: discountReason || null,
          description: applyBankToDescription(finalDescription + discountSuffix),
          journalDescription: finalDescription + discountSuffix,
        });
      }

      // Mix: spread the Cash / UPI / Card / Bank amounts over the lines in order.
      const lineLegs = isMix
        ? allocateMixLegsToLines(mixLegs, lines.map((l) => l.cash))
        : lines.map((l) => [{ method: paymentMethod, amount: l.cash }]);
      if (hasCashPart) {
        for (let li = 0; li < lines.length; li++) {
          await writeReceiptLine(lines[li], lineLegs[li]);
        }
      }

      // Sync paid_amount from vouchers only — do not add allocatedAmount on top (double-counts cash/UPI).
      if (processedInvoices.length > 0) {
        const invoicesToSync = processedInvoices.filter(
          (processed) => Number(processed.amountApplied || 0) > 0,
        );
        if (invoicesToSync.length > 0) {
          const existingSalesById = new Map(
            invoicesToSync.map((processed) => [processed.invoice.id, processed.invoice]),
          );
          const syncResults = await syncSalePaymentsFromVouchersBatch(
            invoicesToSync.map((processed) => processed.invoice.id),
            organizationId,
            voucherDateYmd,
            supabase,
            { existingSalesById },
          );
          for (const processed of invoicesToSync) {
            const rec = syncResults.get(processed.invoice.id);
            if (rec) {
              processed.currentBalance = rec.outstanding;
            }
          }
        }
      }

      // Credit notes go on after the cash receipt is safely saved. If one fails the cash
      // receipt stays (correct on its own) and the CN stays pending to adjust again.
      let cnApplied = 0;
      let cnError: string | null = null;
      const cnLabels: string[] = [];
      for (const { cn, creditNoteId, available } of preparedCns) {
        try {
          const res = await applySaleReturnCnToInvoices(supabase, {
            organizationId,
            saleReturnId: cn.saleReturnId,
            creditNoteId,
            maxCredit: available,
            returnNumber: cn.label,
            allocations: plan.byCreditNote.get(cn.saleReturnId) || [],
          });
          cnApplied += res.appliedTotal;
          cnLabels.push(cn.label);
        } catch (err) {
          cnError = `${cn.label}: ${formatCnApplyError(err)}`;
          break;
        }
      }
      if (!cnError && cnApplied > 0) {
        // Receipt "balance after" — the sync above ran before the CN went on.
        for (const p of processedInvoices) {
          const cnOnBill = cnBySale.get(p.invoice.id) || 0;
          if (cnOnBill > 0) p.currentBalance = Math.max(0, Number(p.currentBalance || 0) - cnOnBill);
        }
      }

      return {
        voucherNumber,
        processedInvoices,
        cnApplied,
        cnError,
        cnLabels,
        isOpeningBalancePayment,
        paymentMethod: isMix ? formatMixReceiptLabel(mixLegs) : paymentMethod,
        paidAmount: paymentAmount,
        discountAmount: discountValue,
        discountReason,
      };
      } finally {
        savingRef.current = false;
      }
    },
    onSuccess: (data) => {
      const cnText =
        data.cnApplied > 0
          ? `Credit note ₹${Math.round(data.cnApplied).toLocaleString("en-IN")} adjusted (${data.cnLabels.join(", ")})`
          : "";
      if (data.voucherNumber) {
        toast.success(cnText ? `Payment recorded. ${cnText}` : "Payment recorded successfully");
      } else if (cnText) {
        toast.success(cnText);
      }
      if (data.cnError) {
        toast.error(
          `${data.voucherNumber ? "Payment was saved, but a" : "A"} credit note was not adjusted — ${data.cnError}. It is still pending; adjust it again.`,
          { duration: 12000 },
        );
      }
      if (pdcActive && data.voucherNumber) {
        const cheque = pdcActive;
        void markPdcCleared(cheque.id, data.voucherNumber)
          .then(() => toast.success(`PDC cheque ${cheque.cheque_number} marked cleared (${data.voucherNumber})`))
          .catch((err: Error) =>
            toast.error(`Receipt saved, but the PDC cheque was not marked cleared: ${err.message}. Mark it on PDC Cheques.`),
          )
          .finally(() => queryClient.invalidateQueries({ queryKey: [PDC_QUERY_HEAD] }));
        stopClearingPdc();
      }
      queryClient.invalidateQueries({ queryKey: ["customer-pending-credit-notes"] });
      queryClient.invalidateQueries({ queryKey: ["sale-returns"] });
      queryClient.invalidateQueries({ queryKey: ["sale-returns-summary"] });
      queryClient.invalidateQueries({ queryKey: ["voucher-entries"] });
      queryClient.invalidateQueries({ queryKey: ["customer-receipt-vouchers", organizationId] });
      queryClient.invalidateQueries({ queryKey: ["customer-invoices"] });
      queryClient.invalidateQueries({ queryKey: ["customer-balance"] });
      queryClient.invalidateQueries({ queryKey: ["next-receipt-number"] });
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      invalidateAfterCustomerPaymentMutation(queryClient, organizationId);
      queryClient.invalidateQueries({ queryKey: ["customers-with-balance"] });
      queryClient.invalidateQueries({ queryKey: ["customer-ledger-statement"] });
      queryClient.invalidateQueries({ queryKey: ["journal-vouchers"] });
      invalidateCustomerFinancialSnapshot(queryClient, organizationId, referenceId);

      const totalPaid = data.paidAmount ?? roundToRupee(amount);
      const discountValue = data.discountAmount || 0;
      queryClient.invalidateQueries({ queryKey: ["customer-opening-balance-remaining"] });

      // Cheque no. / date or UTR for the receipt's WhatsApp message (KS Footwear, Dec 2026).
      const receiptChequeDetails = {
        chequeNumber: paymentMethod === 'cheque' ? chequeNumber : '',
        chequeDate: paymentMethod === 'cheque' && chequeDate ? format(chequeDate, 'dd/MM/yyyy') : '',
        transactionId: paymentMethod !== 'cheque' && paymentMethod !== 'cash' ? transactionId : '',
      };
      if (data.isOpeningBalancePayment) {
        const customer = customersWithBalance?.find(c => c.id === referenceId);
        const totalSettled = totalPaid + discountValue;
        onShowReceipt({
          voucherNumber: data.voucherNumber, voucherDate: format(voucherDate, 'yyyy-MM-dd'),
          customerName: customer?.customer_name || 'Customer', customerPhone: customer?.phone || '',
          customerAddress: (customer as { address?: string } | undefined)?.address || '', invoiceNumber: 'Opening Balance',
          invoiceDate: format(voucherDate, 'yyyy-MM-dd'), invoiceAmount: customerBalance || 0,
          paidAmount: totalPaid, discountAmount: discountValue, discountReason: data.discountReason || '',
          previousBalance: customerBalance || 0, currentBalance: (customerBalance || 0) - totalSettled,
          paymentMethod: data.paymentMethod, multipleInvoices: [],
          ...receiptChequeDetails,
        });
      } else if (data.processedInvoices.length > 0) {
        const first = data.processedInvoices[0].invoice;
        const previousBalance = data.processedInvoices.reduce(
          (sum: number, p: any) => sum + p.previousBalance,
          0,
        );
        const totalSettledReceipt = totalPaid + discountValue;
        const syncedCurrentBalance = data.processedInvoices.reduce(
          (sum: number, p: any) => sum + Number(p.currentBalance ?? 0),
          0,
        );
        onShowReceipt({
          voucherNumber: data.voucherNumber, voucherDate: format(voucherDate, 'yyyy-MM-dd'),
          customerName: first.customer_name, customerPhone: first.customer_phone,
          customerAddress: first.customer_address,
          invoiceNumber: data.processedInvoices.map((p: any) => p.invoice.sale_number).join(', '),
          invoiceDate: first.sale_date,
          invoiceAmount: data.processedInvoices.reduce((sum: number, p: any) => sum + p.invoice.net_amount, 0),
          paidAmount: totalPaid, discountAmount: discountValue, discountReason: data.discountReason || '',
          previousBalance,
          currentBalance:
            syncedCurrentBalance > 0
              ? syncedCurrentBalance
              : Math.max(0, previousBalance - totalSettledReceipt),
          paymentMethod: data.paymentMethod, multipleInvoices: data.processedInvoices,
          ...receiptChequeDetails,
        });
      }
      resetForm();
    },
    onError: (error: any) => {
      toast.error(`Failed to record payment: ${error.message}`);
    },
  });

  // Delete receipt mutation
  const deleteReceipt = useMutation({
    mutationFn: (payment: any) => deleteCustomerReceipt(organizationId, payment),
    onSuccess: (data) => {
      if (data.voucherNumber && organizationId) {
        deleteLedgerEntries({ organizationId, voucherNo: data.voucherNumber, voucherTypes: ['RECEIPT'] });
      }
      setSelectedPaymentIds((prev) => prev.filter((id) => id !== data.voucherId));
      setReceiptToDelete((current) => (current?.id === data.voucherId ? null : current));
      if (!bulkDeleteSilentRef.current) {
        toast.success(`Receipt deleted. ₹${Math.round(data.paymentAmount).toLocaleString('en-IN')} reversed.`);
      }
    },
    onError: (error: Error) => {
      if (!bulkDeleteSilentRef.current) {
        toast.error(`Failed to delete receipt: ${error.message}`);
      }
    },
    onSettled: (data) => {
      const customerId = data?.customerId ?? null;
      queryClient.invalidateQueries({ queryKey: ["voucher-entries"] });
      queryClient.invalidateQueries({ queryKey: ["customer-receipt-vouchers", organizationId] });
      queryClient.invalidateQueries({ queryKey: ["payment-reconciliation"] });
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      void queryClient.invalidateQueries({ queryKey: ["customer-invoices"] });
      void queryClient.invalidateQueries({ queryKey: ["customer-invoice-voucher-splits"] });
      void queryClient.invalidateQueries({ queryKey: ["customers-with-balance"] });
      invalidateAfterCustomerPaymentMutation(queryClient, organizationId, customerId);
      queryClient.invalidateQueries({ queryKey: ["customer-balance"] });
      queryClient.invalidateQueries({ queryKey: ["journal-vouchers"] });
      queryClient.invalidateQueries({ queryKey: ["customer-advance-balance"] });
      queryClient.invalidateQueries({ queryKey: ["customer-advances"] });
      invalidateCustomerFinancialSnapshot(queryClient, organizationId, customerId);
    },
  });

  const handleBulkDeleteReceipts = async () => {
    if (bulkDeleting) return;
    const source = receiptRowsRef.current.length > 0 ? receiptRowsRef.current : vouchers;
    const selected = source?.filter((v) => selectedPaymentIds.includes(v.id)) || [];
    if (selected.length === 0) return;

    setBulkDeleting(true);
    bulkDeleteSilentRef.current = true;
    const succeededIds: string[] = [];
    const failures: string[] = [];
    try {
      for (const voucher of selected) {
        try {
          await deleteReceipt.mutateAsync(voucher);
          succeededIds.push(voucher.id);
        } catch {
          failures.push(String(voucher.voucher_number || voucher.id));
        }
      }
      setSelectedPaymentIds((prev) => prev.filter((id) => !succeededIds.includes(id)));
      if (failures.length === 0) {
        toast.success(
          `Deleted ${succeededIds.length} receipt(s) and reversed amounts.`,
        );
        setBulkDeleteOpen(false);
      } else if (succeededIds.length === 0) {
        toast.error(`Failed to delete all ${failures.length} receipt(s).`);
      } else {
        toast.error(
          `Reversed ${succeededIds.length} of ${selected.length}. Failed: ${failures.join(", ")}`,
        );
        setBulkDeleteOpen(false);
      }
    } finally {
      bulkDeleteSilentRef.current = false;
      setBulkDeleting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const breakdown = resolvePaymentBreakdown(amount, discountPercent, discountAmount);
    const cnOnly = cnPlan.total > 0 && selectedInvoiceIds.length > 0;
    if (breakdown.cash <= 0 && breakdown.settlement <= 0 && !cnOnly) {
      toast.error("Please enter a valid amount");
      return;
    }
    if (!referenceId) { toast.error("Please select a customer"); return; }
    if (selectedCnIds.length > 0 && cnPlan.total <= 0) {
      toast.error("Select invoice(s) to adjust the ticked credit note against");
      return;
    }
    if (selectedInvoiceIds.length > 0) {
      // Ticked credit notes already cover part of the picked bills.
      const selectedPayable = payableAfterCn;
      const { settlement, discount, cash } = breakdown;
      if (settlement > roundToRupee(selectedPayable)) {
        toast.error(`Settlement amount cannot exceed pending total of ₹${selectedPayable.toFixed(2)}`);
        setAmount(roundToRupee(selectedPayable).toFixed(2));
        return;
      }
      if (cash + discount > roundToRupee(selectedPayable) + SETTLEMENT_TOLERANCE_RUPEE) {
        toast.error(`Cash + discount cannot exceed selected pending total of ₹${selectedPayable.toFixed(2)}`);
        return;
      }
    }
    // Align with listed invoice rows (includes sale_return_adjust). Hook balance can lag or
    // historically missed per-invoice CN adjust until useCustomerBalance subtracts sale_return_adjust.
    const selectedPayableForZeroGuard =
      selectedInvoiceIds.length > 0 ? selectedPayableTotal : 0;
    const lifetimeDrForGuard = lifetimeOutstanding ?? customerBalance;
    if (
      lifetimeDrForGuard !== undefined &&
      lifetimeDrForGuard <= 0 &&
      selectedPayableForZeroGuard < MIN_PENDING_RUPEE &&
      listedInvoicePendingTotal < MIN_PENDING_RUPEE
    ) {
      toast.error("Cannot create payment receipt - customer balance is zero");
      return;
    }
    const hasSelectableRows = (customerInvoices && customerInvoices.length > 0) || openingBalanceRemaining > 0;
    if (hasSelectableRows && selectedInvoiceIds.length === 0) { toast.error("Please select at least one invoice or Opening Balance"); return; }
    if (breakdown.discount > 0 && !discountReason.trim()) {
      toast.error("Please enter a discount reason");
      return;
    }
    createVoucher.mutate();
  };

  const historyVoucherSource = shell && !receiptHistoryOpen
    ? vouchers
    : customerReceiptHistory ?? [];
  receiptRowsRef.current = historyVoucherSource ?? [];
  const historyPeriodBounds = useMemo(
    () => getAccountsHistoryPeriodBounds(historyPeriodFilter),
    [historyPeriodFilter],
  );
  const allCustomerPayments = sortCustomerReceiptVouchersByEntryNewestFirst(
    filterVouchersForPaymentTab("customer-payment", historyVoucherSource),
  );
  const formatEntryDateTime = (value: string | null | undefined) => {
    if (!value) return "-";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : format(date, "dd/MM/yyyy, hh:mm a");
  };

  const partyNameCtx = { tab: "customer-payment" as const, sales, customers };

  /** Receipt (dialog / WhatsApp) for a saved receipt voucher, with balances as they were then. */
  const buildVoucherReceipt = async (voucher: any, customerName: string) => {
    const invoice = sales?.find((s) => s.id === voucher.reference_id);
    const customer = voucher.reference_type === "customer"
      ? customers?.find((c) => c.id === voucher.reference_id)
      : (invoice?.customer_id ? customers?.find((c) => c.id === invoice.customer_id) : null);
    const paid = Number(voucher.total_amount) || 0;
    const discAmt = Number(voucher.discount_amount) || 0;
    const discReason = String(voucher.discount_reason || "");
    const reprint = await resolveReceiptReprintBalances(
      supabase,
      organizationId,
      voucher,
      sales,
    ).catch(() => null);
    const resolvedInvoice = reprint?.invoice ?? invoice;
    const invNet = resolvedInvoice?.net_amount != null ? Number(resolvedInvoice.net_amount) : paid + discAmt;
    return {
      voucherNumber: voucher.voucher_number, voucherDate: voucher.voucher_date,
      customerName, customerPhone: customer?.phone || "", customerAddress: customer?.address || "",
      invoiceNumber: voucher.description?.includes("Against Invoice") ? voucher.description.replace("Against Invoice: ", "") : voucher.description || "-",
      invoiceDate: invoice?.sale_date || voucher.voucher_date,
      invoiceAmount: invNet,
      paidAmount: paid, discountAmount: discAmt, discountReason: discReason,
      paymentMethod: voucher.payment_method || "cash",
      paymentDescription: voucher.description || "",
      previousBalance: reprint?.previousBalance ?? 0, currentBalance: reprint?.currentBalance ?? 0,
    };
  };

  /** Row WhatsApp button: open the customer's chat with the receipt text (same text as the receipt dialog). */
  const sendVoucherReceiptOnWhatsApp = async (voucher: any, customerName: string) => {
    // Open the tab now, while the click still counts, so the browser does not block it.
    const win = window.open("", "_blank");
    const receipt = await buildVoucherReceipt(voucher, customerName);
    const url = paymentReceiptWhatsAppUrl(receipt);
    if (!url) {
      win?.close();
      toast.error(receipt.customerPhone ? "Customer phone number not valid for WhatsApp" : "No mobile number saved for this customer");
      return;
    }
    navigator.clipboard?.writeText(buildPaymentReceiptWhatsAppMessage(receipt)).catch(() => {});
    if (win) win.location.href = url;
    else window.open(url, "_blank");
  };

  const customerPayments = allCustomerPayments.filter((v) => {
    if (!voucherDateInPeriod(v.voucher_date, historyPeriodBounds)) return false;
    if (paymentMethodFilter.length > 0) {
      const method = (v.payment_method || "").toLowerCase().replace(/-/g, "_");
      const filters = paymentMethodFilter.map((m) => m.toLowerCase().replace(/-/g, "_"));
      if (!filters.includes(method)) return false;
    }
    if (paymentSearchTerm) {
      const q = paymentSearchTerm.toLowerCase();
      const party = resolveVoucherPartyName(v, partyNameCtx).toLowerCase();
      if (
        !party.includes(q) &&
        !(v.voucher_number || "").toLowerCase().includes(q) &&
        !(v.description || "").toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });
  
  const totalPages = Math.ceil(customerPayments.length / CUSTOMER_PAYMENTS_PER_PAGE);
  const startIndex = (customerPaymentsPage - 1) * CUSTOMER_PAYMENTS_PER_PAGE;
  const endIndex = startIndex + CUSTOMER_PAYMENTS_PER_PAGE;
  const paginatedPayments = customerPayments.slice(startIndex, endIndex);

  const customerPaymentsGrandTotals = useMemo(() => {
    let amount = 0;
    let discount = 0;
    for (const v of customerPayments) {
      amount += Number(v.total_amount || 0);
      discount += Number((v as { discount_amount?: number }).discount_amount || 0);
    }
    return { amount, discount, count: customerPayments.length };
  }, [customerPayments]);

  const paymentBreakdown = useMemo(
    () => resolvePaymentBreakdown(amount, discountPercent, discountAmount),
    [amount, discountPercent, discountAmount],
  );

  // Until the user splits it, a Mix receipt follows the amount (all in Cash).
  useEffect(() => {
    if (paymentMethod !== MIX_RECEIPT_METHOD || mixTouched.size > 0) return;
    const cash = paymentBreakdown.cash > 0 ? String(paymentBreakdown.cash) : "";
    setMixAmounts((prev) =>
      prev.cash === cash ? prev : { ...EMPTY_MIX_RECEIPT_AMOUNTS, cash },
    );
  }, [paymentMethod, mixTouched, paymentBreakdown.cash]);

  const invoiceGridMaxHeight = useMemo(
    () =>
      resolvePaymentPickerGridHeight({
        rowCount: (customerInvoices?.length ?? 0) + (openingBalanceRemaining > 0 ? 1 : 0),
        compact,
        fullPage,
      }),
    [customerInvoices?.length, openingBalanceRemaining, compact, fullPage],
  );
  const invoiceGridMinHeight = fullPage ? 320 : 200;

  /** Invoice grid rows: oldest first by default, filtered by the search box. */
  const allInvoiceRows = useMemo(() => {
    const rows = (customerInvoices || []).map((invoice: any) => {
      const balance = getInvoiceOutstanding(invoice, safeMapGet(invoiceVoucherSplits, invoice.id));
      const roundedBalance = roundToRupee(balance);
      const billAmount = Number(invoice.net_amount || 0);
      const invoiceDate = invoice.sale_date ? new Date(invoice.sale_date) : null;
      const validDate = invoiceDate && !Number.isNaN(invoiceDate.getTime()) ? invoiceDate : null;
      return {
        invoice,
        roundedBalance,
        billAmount,
        paidOrAdjusted: Math.max(0, billAmount - roundedBalance),
        time: validDate ? validDate.getTime() : 0,
        dateText: validDate ? format(validDate, "dd/MM/yy") : "-",
        pendingDays: validDate ? Math.max(0, differenceInDays(voucherDate, validDate)) : null,
      };
    });
    return rows.sort((a, b) => (invoiceSortNewest ? b.time - a.time : a.time - b.time));
  }, [customerInvoicesKey, invoiceVoucherSplitsKey, customerInvoices, invoiceVoucherSplits, voucherDate, invoiceSortNewest]);

  const invoiceGridRows = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    if (!q) return allInvoiceRows;
    return allInvoiceRows.filter(
      (r) =>
        String(r.invoice.sale_number || "").toLowerCase().includes(q) ||
        String(r.roundedBalance).includes(q) ||
        String(Math.round(r.billAmount)).includes(q),
    );
  }, [allInvoiceRows, invoiceSearch]);

  const allInvoicesSelected =
    invoiceGridRows.length > 0 && invoiceGridRows.every((r) => selectedInvoiceIds.includes(r.invoice.id));

  const toggleSelectAllInvoices = () => {
    if (allInvoicesSelected) {
      const shown = new Set(invoiceGridRows.map((r) => r.invoice.id));
      const nextIds = selectedInvoiceIds.filter((id) => !shown.has(id));
      const nextAlloc = { ...allocatedAmounts };
      shown.forEach((id) => delete nextAlloc[id]);
      setSelectedInvoiceIds(nextIds);
      setAllocatedAmounts(nextAlloc);
      applyAmountFromSelection(nextIds, nextAlloc);
      return;
    }
    const nextIds = [...selectedInvoiceIds];
    const nextAlloc = { ...allocatedAmounts };
    for (const r of invoiceGridRows) {
      if (r.roundedBalance <= 0 || nextIds.includes(r.invoice.id)) continue;
      nextIds.push(r.invoice.id);
      nextAlloc[r.invoice.id] = r.roundedBalance.toFixed(2);
    }
    setSelectedInvoiceIds(nextIds);
    setAllocatedAmounts(nextAlloc);
    applyAmountFromSelection(nextIds, nextAlloc);
  };

  /** Spread the typed received amount over bills, Opening Balance first, then oldest bill first. */
  const autoFillOldestFirst = (amountOverride?: number) => {
    const total = roundToRupee(amountOverride ?? autoFillAmount);
    if (total <= 0) return;
    const bills = [
      ...(openingBalanceRemaining > 0 ? [{ id: OPENING_BALANCE_ID, pending: roundToRupee(openingBalanceRemaining) }] : []),
      ...[...allInvoiceRows]
        .sort((a, b) => a.time - b.time)
        .map((r) => ({ id: r.invoice.id as string, pending: r.roundedBalance })),
    ];
    const plan = allocateOldestFirst(bills, total);
    const nextIds = Object.keys(plan);
    const nextAlloc: Record<string, string> = {};
    for (const id of nextIds) if (id !== OPENING_BALANCE_ID) nextAlloc[id] = plan[id].toFixed(2);
    setSelectedCnIds([]);
    setSelectedInvoiceIds(nextIds);
    setAllocatedAmounts(nextAlloc);
    // Not the ticked total: Opening Balance has no amount box, so it may be ticked but part paid.
    const placed = Object.values(plan).reduce((sum, v) => sum + v, 0);
    setAmount(placed.toFixed(2));
    if (placed < total) {
      toast.info(`Only ${formatPayRupee(placed)} is pending on these bills`);
    }
  };

  // ── Clear a post-dated cheque (Accounts → PDC Cheques → Clear, SQL 237) ─────────────────────
  // The page opens with ?pdc=<id>: the form is filled from the cheque (customer, cheque no. /
  // date, receipt dated the cheque date, bills ticked oldest first for the amount). Saving the
  // receipt posts it in the ledger and marks the cheque cleared with the receipt number.
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const panePath = useTabCachePanePath();
  // A hidden window tab (e.g. Accounts) sees the same URL: only the page on show takes the cheque.
  const paneOnShow = panePath == null || location.pathname.replace(/\/+$/, "").endsWith(`/${panePath}`);
  const pdcIdParam = paneOnShow ? searchParams.get(PDC_CLEAR_PARAM) : null;
  const { data: pdcToClear } = useQuery({
    queryKey: [PDC_QUERY_HEAD, "one", pdcIdParam],
    queryFn: () => fetchPdcCheque(pdcIdParam!),
    enabled: !!pdcIdParam && tabActive,
    staleTime: 0,
  });
  const pdcActive =
    pdcIdParam && pdcToClear?.id === pdcIdParam && isPdcOpen(pdcToClear.status) && pdcToClear.organization_id === organizationId
      ? pdcToClear
      : null;
  const pdcAppliedRef = useRef<string | null>(null);
  const pdcAllocatedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pdcActive || pdcAppliedRef.current === pdcActive.id) return;
    pdcAppliedRef.current = pdcActive.id;
    pdcAllocatedRef.current = null;
    const chequeDay = parseISO(pdcActive.cheque_date);
    const today = new Date();
    setReferenceId(pdcActive.customer_id);
    setSelectedInvoiceIds([]);
    setAllocatedAmounts({});
    setSelectedCnIds([]);
    setPaymentMethod("cheque");
    setChequeNumber(pdcActive.cheque_number);
    setChequeDate(chequeDay);
    // Receipt on the cheque date; never a future date (a cheque cleared early is dated today).
    setVoucherDate(chequeDay > today ? today : chequeDay);
    setDescription(pdcReceiptDescription(pdcActive));
    setAmount("");
  }, [pdcActive]);
  useEffect(() => {
    if (!pdcActive || pdcAppliedRef.current !== pdcActive.id || pdcAllocatedRef.current === pdcActive.id) return;
    if (referenceId !== pdcActive.customer_id || !customerInvoices || !openingBalanceFetched) return;
    if (customerInvoices.length > 0 && !invoiceSplitsFetched) return;
    pdcAllocatedRef.current = pdcActive.id;
    const hasPending = openingBalanceRemaining > 0 || allInvoiceRows.some((r) => r.roundedBalance > 0);
    if (hasPending) {
      setAutoFillAmount(String(pdcActive.amount));
      autoFillOldestFirst(pdcActive.amount);
    } else {
      // Nothing pending: saved on the customer's account (like an opening balance payment).
      setAmount(roundToRupee(pdcActive.amount).toFixed(2));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdcActive, referenceId, customerInvoices, invoiceSplitsFetched, openingBalanceFetched, allInvoiceRows]);
  const stopClearingPdc = useCallback(() => {
    pdcAppliedRef.current = null;
    pdcAllocatedRef.current = null;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete(PDC_CLEAR_PARAM);
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  /** Bill / paid / pending totals of the ticked invoice rows (grid footer). */
  const selectedGridTotals = useMemo(() => {
    let bill = 0;
    let paid = 0;
    let pending = 0;
    for (const r of allInvoiceRows) {
      if (!selectedInvoiceIds.includes(r.invoice.id)) continue;
      bill += r.billAmount;
      paid += r.paidOrAdjusted;
      pending += r.roundedBalance;
    }
    if (selectedInvoiceIds.includes(OPENING_BALANCE_ID) && openingBalanceRemaining > 0) {
      bill += openingBalanceRemaining;
      pending += openingBalanceRemaining;
    }
    return { bill, paid, pending };
  }, [allInvoiceRows, selectedInvoiceIdsKey, selectedInvoiceIds, openingBalanceRemaining]);

  const handlePaymentMethodChange = (value: string) => {
    setPaymentMethod(value);
    if (value === MIX_RECEIPT_METHOD) {
      setMixAmounts({
        ...EMPTY_MIX_RECEIPT_AMOUNTS,
        cash: paymentBreakdown.cash > 0 ? String(paymentBreakdown.cash) : "",
      });
      setMixTouched(new Set());
    } else if (!paymentMethodNeedsReceivingBank(value)) {
      setSelectedBankAccountId(null);
    }
    setChequeNumber("");
    setChequeDate(undefined);
    setTransactionId("");
    setUpiPaymentDate(undefined);
  };

  useEffect(() => {
    if (discountPercent || discountAmount || discountReason || paymentBreakdown.discount > 0) {
      setShowDiscountOptions(true);
    }
  }, [discountPercent, discountAmount, discountReason, paymentBreakdown.discount]);

  /** Receipt history list: under the form (Accounts page) or inside the Customer Receipts window. */
  const renderReceiptHistory = (inWindow: boolean) => (
      <AccountsHistoryPanel
        className={cn("erp-grid-dashboard", inWindow && "rounded-none border-0 shadow-none")}
        fill={inWindow}
        title={inWindow ? "Receipt History" : "Recent Customer Payments"}
        searchPlaceholder="Search by customer name, voucher no, or description..."
        searchValue={paymentSearchTerm}
        onSearchChange={(v) => { setPaymentSearchTerm(v); setCustomerPaymentsPage(1); }}
        disableTableScroll={isMobile}
        filters={
          <Select
            value={historyPeriodFilter}
            onValueChange={(v) => {
              setHistoryPeriodFilter(v as AccountsHistoryPeriod);
              setCustomerPaymentsPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-full min-w-[132px] sm:w-[148px] text-sm border-slate-200 bg-slate-50 shrink-0">
              <SelectValue placeholder="Period" />
            </SelectTrigger>
            <SelectContent>
              {ACCOUNTS_HISTORY_PERIOD_OPTIONS.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
        toolbar={
          <>
            <Badge variant="secondary" className="h-9 px-2.5 text-xs font-normal tabular-nums shrink-0">
              {customerReceiptHistoryLoading
                ? "Loading…"
                : `${customerPayments.length} receipt${customerPayments.length === 1 ? "" : "s"}`}
            </Badge>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-9 text-sm border-slate-200 bg-slate-50 hover:bg-white shrink-0">
                  <Filter className="mr-2 h-4 w-4" />
                  Payment Mode{paymentMethodFilter.length > 0 ? ` (${paymentMethodFilter.length})` : ""}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuLabel>Filter by Method</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {["cash", "cheque", "upi", "card", "bank_transfer", "online", "advance_adjustment", "credit_note_adjustment", "other"].map((m) => (
                  <DropdownMenuCheckboxItem
                    key={m}
                    checked={paymentMethodFilter.includes(m)}
                    onCheckedChange={(checked) => {
                      setCustomerPaymentsPage(1);
                      setPaymentMethodFilter((prev) =>
                        checked ? [...prev, m] : prev.filter((x) => x !== m)
                      );
                    }}
                    className="text-xs"
                  >
                    {m.replace("_", " ")}
                  </DropdownMenuCheckboxItem>
                ))}
                {paymentMethodFilter.length > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => { setPaymentMethodFilter([]); setCustomerPaymentsPage(1); }}>
                      Clear filters
                    </Button>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            {isAdmin && selectedPaymentIds.length > 0 && (
              <AlertDialog
                open={bulkDeleteOpen}
                onOpenChange={(open) => {
                  if (bulkDeleting && !open) return;
                  setBulkDeleteOpen(open);
                }}
              >
                <AlertDialogTrigger asChild>
                  <Button variant="destructive" size="sm" className="h-9" disabled={bulkDeleting}>
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete Selected ({selectedPaymentIds.length})
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete Selected Receipts?</AlertDialogTitle>
                    <AlertDialogDescription>This will delete {selectedPaymentIds.length} receipt(s) and reverse the amounts.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={bulkDeleting}>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      disabled={bulkDeleting}
                      onClick={(e) => {
                        e.preventDefault();
                        void handleBulkDeleteReceipts();
                      }}
                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    >
                      {bulkDeleting ? "Deleting…" : "Delete & Reverse All"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </>
        }
        actions={
          <AccountsExportButtons
            rows={customerPayments}
            fileBase="Customer_Payments"
            sheetName="Customer Payments"
            title="Customer Payments"
            columns={[
              { header: "Voucher No", width: 1.1, value: (v) => v.voucher_number || "" },
              {
                header: "Payment Date",
                width: 0.9,
                value: (v) => (v.voucher_date ? format(new Date(v.voucher_date), "dd/MM/yyyy") : ""),
              },
              { header: "Entry Date & Time", width: 1.3, value: (v) => formatEntryDateTime(v.created_at) },
              { header: "Customer", width: 1.4, value: (v) => resolveVoucherPartyName(v, partyNameCtx) },
              { header: "Amount", width: 0.8, align: "right", value: (v) => Number(v.total_amount || 0).toFixed(2) },
              { header: "Method", width: 0.8, value: (v) => v.payment_method || "" },
              {
                header: "Cheque/Txn Date",
                width: 1,
                value: (v) => {
                  const match = String(v.description || "").match(/(?:UPI Date|Date):\s*(\d{2}\/\d{2}\/\d{4})/);
                  return match?.[1] || "";
                },
              },
              {
                header: "Discount",
                width: 0.8,
                align: "right",
                value: (v) => Number((v as { discount_amount?: number }).discount_amount || 0).toFixed(2),
              },
              { header: "Description", width: 1.8, value: (v) => v.description || "" },
            ]}
          />
        }
        footer={
          customerPayments.length > 0 || customerReceiptHistoryLoading ? (
            <>
              <p className="text-muted-foreground">
                {customerReceiptHistoryLoading
                  ? "Loading payment history…"
                  : customerReceiptHistoryError
                    ? "Could not load full history. Pull to refresh or reload the page."
                    : `Showing ${startIndex + 1}–${Math.min(endIndex, customerPayments.length)} of ${customerPayments.length} receipts`}
              </p>
              {totalPages > 1 ? (
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => setCustomerPaymentsPage(p => Math.max(1, p - 1))} disabled={customerPaymentsPage === 1}>
                    <ChevronLeft className="h-4 w-4 mr-1" /> Previous
                  </Button>
                  <span className="font-medium px-2">Page {customerPaymentsPage} of {totalPages}</span>
                  <Button variant="outline" size="sm" onClick={() => setCustomerPaymentsPage(p => Math.min(totalPages, p + 1))} disabled={customerPaymentsPage === totalPages}>
                    Next <ChevronRight className="h-4 w-4 ml-1" />
                  </Button>
                </div>
              ) : null}
            </>
          ) : undefined
        }
      >
          {isMobile ? (
            <div className="space-y-2.5">
              {customerReceiptHistoryLoading ? (
                <div className="text-center py-10 text-muted-foreground text-sm">Loading receipts…</div>
              ) : paginatedPayments.length === 0 ? (
                <div className="text-center py-10 text-muted-foreground text-sm">
                  {customerReceiptHistoryError
                    ? "Failed to load receipts"
                    : historyPeriodFilter === "all"
                      ? "No receipts found"
                      : "No receipts in this period. Try All Time."}
                </div>
              ) : (
                paginatedPayments.map((voucher) => {
                  const invoice = sales?.find((s) => s.id === voucher.reference_id);
                  const customerName = resolveVoucherPartyName(voucher, partyNameCtx);
                  const desc = voucher.description || "";
                  const dateMatch = desc.match(/(?:UPI Date|Date):\s*(\d{2}\/\d{2}\/\d{4})/);
                  const extractedDate = dateMatch ? dateMatch[1] : null;
                  const disc = Number((voucher as any).discount_amount) || 0;
                  const isSelected = selectedPaymentIds.includes(voucher.id);

                  return (
                    <MobileListCard
                      key={voucher.id}
                      className={isSelected ? "ring-2 ring-primary/40" : undefined}
                      title={voucher.voucher_number}
                      subtitle={customerName}
                      badge={
                        <Badge variant="outline" className="text-[10px] uppercase">
                          {voucher.payment_method || "—"}
                        </Badge>
                      }
                      amount={
                        <div className="text-sm font-bold tabular-nums">
                          ₹{voucher.total_amount.toLocaleString("en-IN")}
                        </div>
                      }
                      meta={
                        <>
                          <span>Payment {format(new Date(voucher.voucher_date), "dd/MM/yyyy")}</span>
                          <span>Entry {formatEntryDateTime(voucher.created_at)}</span>
                          {extractedDate ? <span>Instrument date {extractedDate}</span> : null}
                          {disc > 0 ? <span>Discount ₹{disc.toFixed(2)}</span> : null}
                          {desc ? <span className="line-clamp-2">{desc}</span> : null}
                        </>
                      }
                      footer={
                        <>
                          {isAdmin && (
                            <div className="flex items-center justify-center px-2 border-r border-border/40">
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={(checked) => {
                                  if (checked) setSelectedPaymentIds([...selectedPaymentIds, voucher.id]);
                                  else setSelectedPaymentIds(selectedPaymentIds.filter((id) => id !== voucher.id));
                                }}
                              />
                            </div>
                          )}
                          {isAdmin && voucher.reference_type === "customer" && (
                            <button
                              type="button"
                              onClick={() => {
                                const cust = customers?.find((c) => c.id === voucher.reference_id);
                                setReassignPayment(voucher);
                                setReassignCustomerId(voucher.reference_id);
                                setReassignCustomerName(cust?.customer_name || "Customer");
                              }}
                              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-primary active:bg-primary/5 touch-manipulation"
                            >
                              <Link2 className="h-3.5 w-3.5" />
                              Link
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => onEditPayment(voucher)}
                              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-blue-600 active:bg-blue-50 touch-manipulation"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              onShowReceipt(await buildVoucherReceipt(voucher, customerName));
                            }}
                            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-muted-foreground active:bg-muted/50 touch-manipulation"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            Print
                          </button>
                          <button
                            type="button"
                            onClick={() => void sendVoucherReceiptOnWhatsApp(voucher, customerName)}
                            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-emerald-700 active:bg-emerald-50 touch-manipulation"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            WhatsApp
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              title="Delete Receipt"
                              onClick={() => setReceiptToDelete(voucher)}
                              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-destructive active:bg-destructive/5 touch-manipulation"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete
                            </button>
                          )}
                        </>
                      }
                    />
                  );
                })
              )}
              {customerPaymentsGrandTotals.count > 0 && (
                <div className="rounded-2xl border border-border/40 bg-muted/40 p-3.5 flex items-center justify-between text-sm">
                  <span className="font-semibold">
                    Grand total ({customerPaymentsGrandTotals.count} receipt
                    {customerPaymentsGrandTotals.count === 1 ? "" : "s"}
                    {totalPages > 1 ? ", all pages" : ""})
                  </span>
                  <span className="font-bold tabular-nums">
                    ₹{customerPaymentsGrandTotals.amount.toFixed(2)}
                    {customerPaymentsGrandTotals.discount > 0.009
                      ? ` · disc ₹${customerPaymentsGrandTotals.discount.toFixed(2)}`
                      : ""}
                  </span>
                </div>
              )}
            </div>
          ) : (
          <Table className="w-full min-w-[1740px] table-fixed erp-desktop-table customer-receipt-grid">
            <colgroup>
              {isAdmin && <col style={{ width: 40 }} />}
              <col style={{ width: 142 }} />
              <col style={{ width: 124 }} />
              <col style={{ width: 190 }} />
              <col style={{ width: 245 }} />
              <col style={{ width: 124 }} />
              <col style={{ width: 200 }} />
              <col style={{ width: 146 }} />
              <col style={{ width: 104 }} />
              <col />
              {isAdmin && <col style={{ width: 190 }} />}
            </colgroup>
            <TableHeader className={inWindow ? "sticky top-0 z-10" : "!static"}>
              <TableRow className="border-none hover:bg-transparent">
                {isAdmin && <TableHead className="text-center"></TableHead>}
                <TableHead className="whitespace-nowrap">Voucher No</TableHead>
                <TableHead className="whitespace-nowrap">Payment Date</TableHead>
                <TableHead className="whitespace-nowrap">Entry Date &amp; Time</TableHead>
                <TableHead className="whitespace-nowrap">Customer</TableHead>
                <TableHead className="whitespace-nowrap text-right">Amount</TableHead>
                <TableHead className="whitespace-nowrap">Method</TableHead>
                <TableHead className="whitespace-nowrap">Cheque/Txn Date</TableHead>
                <TableHead className="whitespace-nowrap text-right">Discount</TableHead>
                <TableHead className="whitespace-nowrap">Description</TableHead>
                {isAdmin && <TableHead className="erp-sticky-actions whitespace-nowrap text-center">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {customerReceiptHistoryLoading ? (
                <TableRow>
                  <TableCell colSpan={isAdmin ? 11 : 10}>
                    <div className="py-10 text-center text-muted-foreground">Loading receipts…</div>
                  </TableCell>
                </TableRow>
              ) : paginatedPayments.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={isAdmin ? 11 : 10}>
                    <div className="py-10 text-center text-muted-foreground">
                      {customerReceiptHistoryError
                        ? "Failed to load receipts"
                        : historyPeriodFilter === "all"
                          ? "No receipts found"
                          : "No receipts in this period. Try All Time."}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
              paginatedPayments.map((voucher) => {
                const invoice = sales?.find((s) => s.id === voucher.reference_id);
                const customerName = resolveVoucherPartyName(voucher, partyNameCtx);
                const isSelected = selectedPaymentIds.includes(voucher.id);
                // Extract cheque/UPI date from description (format: ", Date: dd/MM/yyyy" or ", UPI Date: dd/MM/yyyy")
                const desc = voucher.description || "";
                const dateMatch = desc.match(/(?:UPI Date|Date):\s*(\d{2}\/\d{2}\/\d{4})/);
                const extractedDate = dateMatch ? dateMatch[1] : "-";
                const discountAmount = Number((voucher as any).discount_amount) || 0;
                const bankId = (voucher as { receiving_bank_account_id?: string | null }).receiving_bank_account_id;
                const bank = bankId ? bankAccountById.get(bankId) : null;
                const bankLabel = bank ? formatBankAccountLabel(bank) : "";
                const method = (voucher.payment_method || "").toLowerCase();
                return (
                  <TableRow key={voucher.id} className={cn(isSelected && "!bg-primary/10")}>
                    {isAdmin && (
                      <TableCell className="text-center">
                        <Checkbox checked={isSelected} onCheckedChange={(checked) => {
                          if (checked) setSelectedPaymentIds([...selectedPaymentIds, voucher.id]);
                          else setSelectedPaymentIds(selectedPaymentIds.filter((id) => id !== voucher.id));
                        }} />
                      </TableCell>
                    )}
                    <TableCell className="font-semibold text-slate-800 whitespace-nowrap truncate">{voucher.voucher_number}</TableCell>
                    <TableCell className="tabular-nums whitespace-nowrap">{format(new Date(voucher.voucher_date), "dd/MM/yyyy")}</TableCell>
                    <TableCell className="tabular-nums whitespace-nowrap text-slate-600">{formatEntryDateTime(voucher.created_at)}</TableCell>
                    <TableCell className="font-medium truncate" title={customerName}>{customerName}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums whitespace-nowrap">
                      ₹{Number(voucher.total_amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </TableCell>
                    <TableCell className="whitespace-nowrap" title={bankLabel || undefined}>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[12px] font-semibold uppercase leading-5",
                            method === "cash"
                              ? "bg-emerald-50 text-emerald-700"
                              : method === "upi"
                                ? "bg-blue-50 text-blue-700"
                                : method === "card"
                                  ? "bg-violet-50 text-violet-700"
                                  : method === "cheque"
                                    ? "bg-amber-50 text-amber-700"
                                    : "bg-slate-100 text-slate-700",
                          )}
                        >
                          {voucher.payment_method || "-"}
                        </span>
                        {bankLabel ? (
                          <span className="truncate text-[12px] text-muted-foreground">{bankLabel}</span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="tabular-nums whitespace-nowrap">{extractedDate}</TableCell>
                    <TableCell className="text-right tabular-nums whitespace-nowrap">
                      {discountAmount > 0
                        ? `₹${discountAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : "-"}
                    </TableCell>
                    <TableCell className="truncate text-slate-600" title={voucher.description || undefined}>{voucher.description}</TableCell>
                    {isAdmin && (
                      <TableCell className="erp-sticky-actions !py-0">
                        <div className="flex items-center justify-center gap-0.5">
                          {voucher.reference_type === 'customer' && (
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Link to Invoice"
                              className="h-8 w-8 text-primary"
                              onClick={() => {
                                const cust = customers?.find((c) => c.id === voucher.reference_id);
                                setReassignPayment(voucher);
                                setReassignCustomerId(voucher.reference_id);
                                setReassignCustomerName(cust?.customer_name || "Customer");
                              }}
                            >
                              <Link2 className="h-4 w-4" />
                            </Button>
                          )}
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-blue-600" title="Edit Payment" onClick={() => onEditPayment(voucher)}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-600" title="Print Receipt" onClick={async () => {
                            onShowReceipt(await buildVoucherReceipt(voucher, customerName));
                          }}>
                            <Printer className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                            title="Send receipt on WhatsApp"
                            onClick={() => void sendVoucherReceiptOnWhatsApp(voucher, customerName)}
                          >
                            <MessageCircle className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Delete Receipt"
                            className="h-8 w-8 text-destructive"
                            onClick={() => setReceiptToDelete(voucher)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })
              )}
            </TableBody>
            {customerPaymentsGrandTotals.count > 0 ? (
              <TableFooter className="[&_td]:h-10 [&_td]:px-[10px] [&_td]:py-1 [&_td]:text-[15px] [&_td]:align-middle">
                <TableRow className="bg-slate-100 hover:bg-slate-100 border-t-2 border-t-slate-300">
                  {isAdmin ? <TableCell /> : null}
                  <TableCell colSpan={4} className="text-right font-semibold text-foreground">
                    Grand total
                    <span className="ml-1.5 font-normal text-muted-foreground">
                      ({customerPaymentsGrandTotals.count}{" "}
                      {customerPaymentsGrandTotals.count === 1 ? "receipt" : "receipts"}
                      {totalPages > 1 ? ", all pages" : ""})
                    </span>
                  </TableCell>
                  <TableCell className="text-right font-bold tabular-nums text-foreground whitespace-nowrap">
                    ₹{customerPaymentsGrandTotals.amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </TableCell>
                  <TableCell />
                  <TableCell />
                  <TableCell className="text-right tabular-nums font-semibold whitespace-nowrap">
                    {customerPaymentsGrandTotals.discount > 0.009
                      ? `₹${customerPaymentsGrandTotals.discount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : "—"}
                  </TableCell>
                  <TableCell />
                  {isAdmin ? <TableCell className="erp-sticky-actions bg-slate-100" /> : null}
                </TableRow>
              </TableFooter>
            ) : null}
          </Table>
          )}
      </AccountsHistoryPanel>
  );

  /** Save button (with its checks): voucher card on a wide page, bottom bar in one column. */
  const saveButton = (() => {
                const { cash: paymentAmount, discount: discountValue } = resolvePaymentBreakdown(
                  amount,
                  discountPercent,
                  discountAmount,
                );
                const totalSettled = paymentAmount + discountValue;
                // Cap against selected invoices (+ OB row), not lifetime party balance.
                // Ticked credit notes take their share first; cash is capped at what is left.
                const outstandingCap = payableAfterCn;
                const isExcessPayment =
                  totalSettled > 0 && paymentExceedsOutstandingCap(totalSettled, outstandingCap);
                const isZeroBalance = selectedPayableTotal <= 0;
                const cnOnlySave = cnPlan.total > 0 && totalSettled <= 0;
                const isDisabled = isZeroBalance || isExcessPayment;
                return (
                  <div className="space-y-2">
                    {isExcessPayment && (
                      <p className="text-sm text-red-600 dark:text-red-400">
                        {formatPaymentExceedsOutstandingMessage(outstandingCap)}
                      </p>
                    )}
                    <Button
                      type="submit"
                      className={cn("h-11 w-full gap-2 text-[15px] font-extrabold text-white disabled:opacity-50", PAY_TONE.teal.save)}
                      disabled={isDisabled || createVoucher.isPending || savingRef.current}
                    >
                      <Check className="h-4 w-4" />
                      {createVoucher.isPending
                        ? "Recording..."
                        : cnOnlySave
                          ? `Adjust credit note ₹${cnPlan.total.toLocaleString("en-IN")}`
                          : "Record Payment"}
                    </Button>
                  </div>
                );
              })();

  return (
    <div className={cn(shell ? "space-y-0" : "space-y-6")}>
      <Card className={cn(shell && "border-0 shadow-none bg-transparent")}>
        <CardHeader className={cn(shell ? "px-0 pt-0 pb-2" : undefined)}>
          <CardTitle className={cn("flex items-center justify-between gap-2", shell && (compact ? "text-base" : "text-lg font-bold"))}>
            <span>Customer Payment Receipt (RCP)</span>
            <Button
              type="button"
              size="sm"
              className="h-9 gap-1.5 bg-teal-600 px-3 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
              onClick={() => {
                setCustomerPaymentsPage(1);
                setReceiptHistoryOpen(true);
              }}
            >
              <History className="h-4 w-4" />
              Customer Receipts
            </Button>
          </CardTitle>
          {!shell && (
            <CardDescription>Record payment received from customers</CardDescription>
          )}
        </CardHeader>
        <CardContent className={cn(shell && "px-0 pb-0")}>
          {pdcActive && (
            <div
              className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
              data-testid="pdc-clear-banner"
            >
              <span className="font-bold">Clearing PDC cheque {pdcActive.cheque_number}</span>
              <span>
                {formatRupee(pdcActive.amount)} · dated {formatPdcDate(pdcActive.cheque_date)}
                {pdcActive.bank_name ? ` · ${pdcActive.bank_name}` : ""}
                {pdcActive.customers?.customer_name ? ` · ${pdcActive.customers.customer_name}` : ""}
              </span>
              <span className="text-amber-800">Check the bills ticked and press Save: the receipt goes in the ledger and the cheque is marked cleared.</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="ml-auto h-8 border-amber-300 bg-white"
                onClick={() => {
                  stopClearingPdc();
                  resetForm();
                }}
              >
                Cancel
              </Button>
            </div>
          )}
          <div className={cn("pay-layout", !shell && "pay-layout--accounts")}>
          <form
            ref={formRef}
            onSubmit={handleSubmit}
            className="pay-form"
            noValidate
          >
            {/* Left: customer + pending invoices */}
            <section className="min-w-0 rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950">
              <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-3 dark:border-slate-800">
                <div className="min-w-[14rem] flex-1 space-y-1 [&_label]:text-[10.5px] [&_label]:font-bold [&_label]:uppercase [&_label]:tracking-wider [&_label]:text-slate-500">

              <AdaptiveCustomerPicker
                label="Customer"
                open={customerSearchOpen}
                onOpenChange={setCustomerSearchOpen}
                selectedId={referenceId || null}
                selectedLabel={
                  customersWithBalance?.find((c) => c.id === referenceId)?.customer_name ||
                  customers?.find((c) => c.id === referenceId)?.customer_name ||
                  (pdcActive?.customer_id === referenceId ? pdcActive.customers?.customer_name : "") ||
                  ""
                }
                searchTerm={customerSearchTerm}
                onSearchTermChange={setCustomerSearchTerm}
                options={customerPickerOptions.map((c) => ({
                  id: c.id,
                  customer_name: c.customer_name,
                  phone: c.phone,
                  outstandingBalance: c.outstandingBalance,
                }))}
                onSelect={(customer) => {
                  setReferenceId(customer.id);
                  setSelectedInvoiceIds([]);
                  setAllocatedAmounts({});
                  setSelectedCnIds([]);
                  setAmount("");
                }}
                isLoading={
                  trimmedCustomerSearch.length >= 2
                    ? searchedCustomersLoading && customerPickerOptions.length === 0
                    : customersWithBalanceLoading
                }
                loadingMessage={
                  trimmedCustomerSearch.length >= 2
                    ? "Searching customers..."
                    : "Loading customers with balance..."
                }
                emptyMessage={
                  trimmedCustomerSearch.length >= 2
                    ? searchedCustomersLoading
                      ? "Searching customers..."
                      : "No customer with outstanding balance matches your search"
                    : customersWithBalanceError
                      ? "Could not load customers — close and reopen, or retry"
                      : customersWithBalanceLoading
                        ? "Loading customers with balance..."
                        : customerPickerOptions.length === 0
                          ? "No customers with outstanding balance"
                          : "No customer found"
                }
                showOutstanding
              />
              {customersWithBalanceError && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 mt-1"
                  onClick={() => refetchCustomersWithBalance()}
                >
                  <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                  Retry loading customers
                </Button>
              )}
                </div>
                <div className="min-w-0">

                {referenceId && organizationId && (
                  <div className="space-y-2">
                    <CustomerPayKpis customerId={referenceId} organizationId={organizationId} />
                    {(() => {
                      if (balanceBannerLoading || lifetimeOutstanding === undefined) return null;
                      const lifetimeDr = lifetimeOutstanding;
                      const showAsNoOutstanding =
                        lifetimeDr <= 0 && listedInvoicePendingTotal < MIN_PENDING_RUPEE;
                      if (!showAsNoOutstanding) return null;
                      return (
                        <div className="border rounded-md py-2 px-3 bg-gradient-to-r from-red-50 to-red-100 dark:from-red-950 dark:to-red-900 border-red-200 dark:border-red-800">
                          <p className={cn("font-medium text-red-900 dark:text-red-100", compact ? "text-xs" : "text-sm")}>
                            ⚠️ No outstanding balance - Payment receipt not allowed
                          </p>
                        </div>
                      );
                    })()}
                    {advanceBalance > 0 &&
                      selectedInvoiceIds.length > 0 &&
                      ((lifetimeOutstanding ?? customerBalance ?? 0) >= MIN_PENDING_RUPEE ||
                        listedInvoicePendingTotal >= MIN_PENDING_RUPEE) && (
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            className="bg-emerald-600 hover:bg-emerald-700 text-white"
                            disabled={
                              applyAdvanceMutation.isPending ||
                              selectedAdvanceApplyAmount < MIN_PENDING_RUPEE
                            }
                            onClick={() => applyAdvanceMutation.mutate()}
                          >
                            <Wallet className="h-3.5 w-3.5 mr-1.5" />
                            {applyAdvanceMutation.isPending
                              ? "Applying..."
                              : `Apply advance ₹${Math.round(selectedAdvanceApplyAmount).toLocaleString("en-IN")}`}
                          </Button>
                        </div>
                      )}
                    {advanceBalance > 0 && selectedInvoiceIds.length === 0 && (
                      <p className="text-xs text-muted-foreground">
                        Select invoice(s) or Opening Balance below to apply advance
                      </p>
                    )}
                  </div>
                )}
                </div>
              </div>

              {/* Invoice grid */}
              <div className="space-y-2 p-3">
                {!referenceId ? (
                  <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-muted-foreground">
                    Select a customer to see pending invoices
                  </div>
                ) : (customerInvoices?.length === 0 && openingBalanceRemaining <= 0) ? (
                  <div className="p-3 bg-muted/30 border rounded-md">
                    <p className="text-xs text-muted-foreground">No pending invoices - Payment will be applied to Opening Balance</p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative w-full sm:w-56">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                        <Input
                          value={invoiceSearch}
                          onChange={(e) => setInvoiceSearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.preventDefault(); // Enter here must not save the voucher
                          }}
                          placeholder="Search bill no / amount"
                          className="no-uppercase h-8 pl-8 text-sm"
                        />
                      </div>
                      <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" onClick={toggleSelectAllInvoices}>
                        <Check className="h-3.5 w-3.5" />
                        {allInvoicesSelected ? "Unselect all" : `Select all (${invoiceGridRows.length})`}
                      </Button>
                      <div className="flex items-center gap-1">
                        <Input
                          type="number"
                          step="1"
                          value={autoFillAmount}
                          onChange={(e) => setAutoFillAmount(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              autoFillOldestFirst();
                            }
                          }}
                          placeholder="₹ received"
                          aria-label="Amount to spread over bills"
                          className="no-uppercase h-8 w-28 text-sm"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className={cn("h-8 gap-1.5 font-semibold", PAY_TONE.teal.chip)}
                          disabled={roundToRupee(autoFillAmount) <= 0}
                          onClick={() => autoFillOldestFirst()}
                          title="Ticks bills oldest first for this amount; the last bill may be part paid"
                        >
                          <Zap className="h-3.5 w-3.5" />
                          Auto-fill oldest first
                        </Button>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1"
                        onClick={() => setInvoiceSortNewest((v) => !v)}
                        title="Change bill order"
                      >
                        <ArrowUpDown className="h-3.5 w-3.5" />
                        {invoiceSortNewest ? "Newest first" : "Oldest first"}
                      </Button>
                      {selectedInvoiceIds.length > 0 && (
                        <Button type="button" variant="ghost" size="sm" className="h-8" onClick={() => { setSelectedInvoiceIds([]); setAllocatedAmounts({}); setSelectedCnIds([]); setAmount(""); }}>
                          Clear
                        </Button>
                      )}
                      <PayAgeLegend />
                    </div>
                    <div
                      className="overflow-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-background"
                      style={
                        invoiceGridMaxHeight
                          ? { maxHeight: invoiceGridMaxHeight + 60, minHeight: invoiceGridMinHeight }
                          : { minHeight: invoiceGridMinHeight }
                      }
                    >
                      <Table className={payGridTableClass}>
                        <TableHeader className="sticky top-0 z-10">
                          <TableRow className={payGridHeadRowClass}>
                            <TableHead className="w-10 text-center">✓</TableHead>
                            <TableHead className="pay-col-no w-8 text-center">#</TableHead>
                            <TableHead>Invoice</TableHead>
                            <TableHead className="pay-col-date">Date</TableHead>
                            <TableHead className="text-center">Days</TableHead>
                            <TableHead className="pay-col-bill text-right">Bill amt</TableHead>
                            <TableHead className="pay-col-paid text-right">Paid / adj</TableHead>
                            <TableHead className="text-right">Pending</TableHead>
                            <TableHead className="w-[6.75rem] text-right">Receive now</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {openingBalanceRemaining > 0 && (() => {
                            const isSelected = selectedInvoiceIds.includes(OPENING_BALANCE_ID);
                            return (
                              <TableRow
                                key={OPENING_BALANCE_ID}
                                className={cn("cursor-pointer transition-colors", isSelected ? "!bg-amber-50 dark:!bg-amber-900/20 shadow-[inset_3px_0_0_theme(colors.amber.500)]" : "hover:bg-muted/60")}
                                onClick={toggleOpeningBalanceSelection}
                              >
                                <TableCell className="text-center"><PayRowCheck on={isSelected} tone="teal" label="Opening Balance" /></TableCell>
                                <TableCell className="pay-col-no text-center text-slate-500">—</TableCell>
                                <TableCell className="font-extrabold text-amber-700 dark:text-amber-400">Opening Balance</TableCell>
                                <TableCell className="pay-col-date text-slate-600 dark:text-slate-300">—</TableCell>
                                <TableCell className="text-center text-muted-foreground">—</TableCell>
                                <TableCell className={cn("pay-col-bill text-right", payMoneyClass)}>{formatPayMoney(openingBalanceRemaining)}</TableCell>
                                <TableCell className={cn("pay-col-paid text-right text-slate-600 dark:text-slate-300", payMoneyClass)}>—</TableCell>
                                <TableCell className={cn("text-right font-extrabold text-red-600", payMoneyClass)}>{formatPayMoney(openingBalanceRemaining)}</TableCell>
                                <TableCell className={cn("text-right font-bold", payMoneyClass, isSelected ? PAY_TONE.teal.text : "text-slate-300")}>
                                  {isSelected ? Math.round(openingBalanceRemaining).toLocaleString("en-IN") : "—"}
                                </TableCell>
                              </TableRow>
                            );
                          })()}
                          {invoiceGridRows.map((row, rowIndex) => {
                            const { invoice, roundedBalance, billAmount, paidOrAdjusted, dateText: invoiceDateText, pendingDays } = row;
                            const isSelected = selectedInvoiceIds.includes(invoice.id);
                            const allocated = isSelected ? allocatedAmountForInvoice(allocatedAmounts, invoice.id, roundedBalance) : 0;
                            const isPart = isSelected && allocated > 0 && allocated < roundedBalance;
                            return (
                              <TableRow
                                key={invoice.id}
                                data-testid="cp-invoice-row"
                                className={cn("cursor-pointer transition-colors", isSelected ? PAY_TONE.teal.rowSel : "hover:bg-muted/60")}
                                onClick={() => toggleInvoiceSelection(invoice.id, roundedBalance)}
                              >
                                <TableCell className="text-center"><PayRowCheck on={isSelected} tone="teal" label={`Select ${invoice.sale_number}`} /></TableCell>
                                <TableCell className="pay-col-no text-center text-slate-500">{rowIndex + 1}</TableCell>
                                <TableCell className="font-extrabold whitespace-nowrap">{invoice.sale_number}</TableCell>
                                <TableCell className={cn("pay-col-date text-slate-600 dark:text-slate-300 whitespace-nowrap", payMoneyClass)}>{invoiceDateText}</TableCell>
                                <TableCell className="text-center"><PayAgeChip days={pendingDays} /></TableCell>
                                <TableCell className={cn("pay-col-bill text-right whitespace-nowrap", payMoneyClass)}>{formatPayMoney(billAmount)}<PayPaidSub amount={paidOrAdjusted} /></TableCell>
                                <TableCell className={cn("pay-col-paid text-right text-slate-600 dark:text-slate-300 whitespace-nowrap", payMoneyClass)}>{formatPayMoney(paidOrAdjusted)}</TableCell>
                                <TableCell className={cn("text-right font-extrabold whitespace-nowrap", payMoneyClass, roundedBalance > 0 ? "text-red-600" : "text-muted-foreground")}>
                                  {formatPayMoney(roundedBalance)}
                                </TableCell>
                                <TableCell className="text-right">
                                  {isSelected ? (
                                    <Input
                                      type="number"
                                      step="1"
                                      className={cn(
                                        "pay-amount-input no-uppercase ml-auto h-8 w-full min-w-0 max-w-[7.5rem] border-[1.5px] text-right font-extrabold",
                                        isPart ? "border-amber-500 bg-amber-50 dark:bg-amber-950/30" : PAY_TONE.teal.payInput,
                                      )}
                                      value={(allocatedAmounts[invoice.id] ?? String(roundedBalance)).replace(/\.00$/, "")}
                                      aria-label={`Receive now for ${invoice.sale_number}`}
                                      onClick={(e) => e.stopPropagation()}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        let nextAlloc: Record<string, string>;
                                        if (raw === "") {
                                          nextAlloc = { ...allocatedAmounts, [invoice.id]: "" };
                                          setAllocatedAmounts(nextAlloc);
                                        } else {
                                          const next = Math.min(roundedBalance, roundToRupee(raw));
                                          nextAlloc = { ...allocatedAmounts, [invoice.id]: next.toFixed(2) };
                                          setAllocatedAmounts(nextAlloc);
                                        }
                                        applyAmountFromSelection(selectedInvoiceIds, nextAlloc);
                                      }}
                                    />
                                  ) : (
                                    <span className="text-slate-300">—</span>
                                  )}
                                  {isPart && (
                                    <div className="pay-note mt-0.5 whitespace-normal font-semibold leading-tight text-amber-700 dark:text-amber-400">
                                      part · {formatPayRupee(roundedBalance - allocated)} left
                                    </div>
                                  )}
                                  {isSelected && (cnPlan.bySale.get(invoice.id) || 0) > 0 && (
                                    <div className="pay-note mt-0.5 leading-tight text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                      CN −₹{cnPlan.bySale.get(invoice.id)} · cash ₹
                                      {Math.max(0, Math.min(roundedBalance, allocated) - (cnPlan.bySale.get(invoice.id) || 0))}
                                    </div>
                                  )}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                          {invoiceGridRows.length === 0 && (customerInvoices?.length ?? 0) > 0 && (
                            <TableRow className="hover:bg-transparent">
                              <TableCell colSpan={9} className="py-6 text-center text-sm text-muted-foreground">
                                No bill matches “{invoiceSearch}”
                              </TableCell>
                            </TableRow>
                          )}
                          {pendingCreditNotes.length > 0 && (
                            <TableRow className="!bg-emerald-50 dark:!bg-emerald-950/30">
                              <TableCell colSpan={9} className="pay-band py-1.5 font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                                Pending credit notes — tick to adjust against the selected invoice(s)
                              </TableCell>
                            </TableRow>
                          )}
                          {pendingCreditNotes.map((note) => {
                            const isSelected = selectedCnIds.includes(note.saleReturnId);
                            const used = (cnPlan.byCreditNote.get(note.saleReturnId) || []).reduce((sum, u) => sum + u.amount, 0);
                            const cnDate = note.returnDate ? new Date(note.returnDate) : null;
                            const cnDateText = cnDate && !Number.isNaN(cnDate.getTime()) ? format(cnDate, "dd/MM/yy") : "-";
                            return (
                              <TableRow
                                key={`cn-${note.saleReturnId}`}
                                data-testid="cp-pending-cn-row"
                                className={cn(
                                  "cursor-pointer transition-colors",
                                  isSelected ? "!bg-emerald-50 dark:!bg-emerald-900/30 shadow-[inset_3px_0_0_theme(colors.emerald.600)]" : "hover:bg-muted/60",
                                )}
                                onClick={() => toggleCreditNoteSelection(note.saleReturnId)}
                              >
                                <TableCell className="text-center"><PayRowCheck on={isSelected} tone="teal" green label={`Adjust ${note.label}`} /></TableCell>
                                <TableCell className="pay-col-no" />
                                <TableCell className="font-extrabold text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
                                  {note.label}
                                  {note.label !== note.returnNumber && (
                                    <span className="pay-sub ml-1.5 text-muted-foreground">({note.returnNumber})</span>
                                  )}
                                </TableCell>
                                <TableCell className={cn("pay-col-date text-slate-600 dark:text-slate-300", payMoneyClass)}>{cnDateText}</TableCell>
                                <TableCell className="text-center"><PayAgeChip days={null} label="CN" /></TableCell>
                                <TableCell className="pay-col-bill" />
                                <TableCell className="pay-col-paid" />
                                <TableCell className={cn("text-right font-extrabold text-emerald-700 dark:text-emerald-400 whitespace-nowrap", payMoneyClass)}>
                                  −{formatPayMoney(note.available)}
                                </TableCell>
                                <TableCell className="text-right font-bold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                  {isSelected
                                    ? used > 0
                                      ? `−₹${used}${used < note.available ? ` (₹${note.available - used} left)` : ""}`
                                      : "pick invoice"
                                    : ""}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                        {selectedInvoiceIds.length > 0 && (
                          <TableFooter className="sticky bottom-0 z-10">
                            <TableRow className="bg-slate-50 hover:bg-slate-50 border-t-2 border-slate-300 dark:bg-slate-900 [&_td]:py-2 [&_td]:font-extrabold">
                              <TableCell className={cn("text-center", PAY_TONE.teal.text)}>
                                {selectedInvoiceIds.length}/{(customerInvoices?.length ?? 0) + (openingBalanceRemaining > 0 ? 1 : 0)}
                              </TableCell>
                              <TableCell className="pay-col-no" />
                              <TableCell className="whitespace-nowrap">Selected total</TableCell>
                              <TableCell className="pay-col-date" />
                              <TableCell />
                              <TableCell className={cn("pay-col-bill text-right", payMoneyClass)}>{formatPayMoney(selectedGridTotals.bill)}</TableCell>
                              <TableCell className={cn("pay-col-paid text-right text-slate-600 dark:text-slate-300", payMoneyClass)}>{formatPayMoney(selectedGridTotals.paid)}</TableCell>
                              <TableCell className={cn("text-right text-red-600", payMoneyClass)}>{formatPayMoney(selectedGridTotals.pending)}</TableCell>
                              <TableCell className={cn("text-right", payMoneyClass, PAY_TONE.teal.text)} data-testid="cp-grid-pay-total">
                                {formatPayRupee(selectedPayableTotal)}
                              </TableCell>
                            </TableRow>
                          </TableFooter>
                        )}
                      </Table>
                    </div>
                    {selectedInvoiceIds.length === 0 && referenceId && (
                      <p className="text-xs text-red-600 dark:text-red-400">⚠️ Please select at least one invoice to proceed</p>
                    )}
                    {selectedCnIds.length > 0 && cnPlan.total <= 0 && selectedInvoiceIds.length > 0 && (
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        Ticked credit note is not used — pick an invoice (not only Opening Balance).
                      </p>
                    )}
                    {pendingCreditNotes.length === 0 && adjustedOutstandingCreditTotal > 0 && (
                      <p className="text-xs text-emerald-700 dark:text-emerald-400">
                        Credit notes available (apply separately): ₹{Number(adjustedOutstandingCreditTotal).toLocaleString("en-IN")}
                      </p>
                    )}
                  </>
                )}
              </div>
            </section>

            {/* Right: voucher card */}
            <PayVoucherCard
              tone="teal"
              title="Receipt"
              number={previewReceiptNumber}
              footer={
                <>
              <PaySummaryBox
                lines={[
                  { label: `Invoices ticked (${selectedInvoiceIds.length})`, value: formatPayRupee(selectedPayableTotal) },
                  ...(cnPlan.total > 0 ? [{ label: "Credit note adjusted", value: `− ${formatPayRupee(cnPlan.total)}`, tone: "green" as const }] : []),
                  ...(paymentBreakdown.discount > 0 ? [{ label: "Discount", value: `− ${formatPayRupee(paymentBreakdown.discount)}`, tone: "amber" as const }] : []),
                ]}
                totalLabel="Collect now"
                totalValue={formatPayRupee(paymentBreakdown.cash)}
                footLabel={lifetimeOutstanding !== undefined ? "Balance after this" : undefined}
                footValue={
                  lifetimeOutstanding !== undefined
                    ? (() => {
                        // Net balance already has pending credit notes taken off: adjusting one changes nothing.
                        const after = Math.round(Number(lifetimeOutstanding) - paymentBreakdown.cash - paymentBreakdown.discount);
                        return `₹${Math.abs(after).toLocaleString("en-IN")} ${after >= 0 ? "Dr" : "Cr"}`;
                      })()
                    : undefined
                }
              />
              <span className="sr-only" data-testid="cp-total-after-cn">Total to collect: ₹{payableAfterCn.toFixed(2)}</span>

                </>
              }
              save={saveButton}
            >
              <div className="flex items-center gap-3">
                <div className={payLabelClass}>Date</div>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className={cn("h-9 flex-1 justify-start px-2.5 text-left text-sm font-semibold", !voucherDate && "text-muted-foreground")}>
                        <CalendarIcon className="mr-1.5 h-4 w-4" />
                        {voucherDate ? format(voucherDate, "dd MMM yyyy") : <span>Pick a date</span>}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                      <Calendar mode="single" selected={voucherDate} onSelect={(date) => date && setVoucherDate(date)} initialFocus />
                    </PopoverContent>
                  </Popover>
              </div>

              <div className="space-y-1">
                <div className={payLabelClass}>{selectedInvoiceIds.length > 0 ? "Settlement amount" : "Amount received"}</div>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lg font-bold text-slate-400">₹</span>
                  <Input
                    type="number"
                    step="0.01"
                    placeholder="Enter amount"
                    value={amount}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === "") {
                        setAmount("");
                        return;
                      }
                      const entered = roundToRupee(raw);
                      const maxAllowed =
                        selectedInvoiceIds.length > 0
                          ? payableAfterCn
                          : Infinity;
                      setAmount(Math.min(entered, maxAllowed).toFixed(2));
                    }}
                    required
                    className={cn("no-uppercase h-11 border-2 pl-8 text-xl font-black tabular-nums", PAY_TONE.teal.ring)}
                  />
                </div>
              </div>

              <PaymentMethodButtons
                tone="teal"
                methods={RECEIPT_METHODS_WITH_MIX}
                value={paymentMethod}
                onChange={handlePaymentMethodChange}
              />


              {paymentMethod === MIX_RECEIPT_METHOD && (
                <MixReceiptInputs
                  amounts={mixAmounts}
                  target={paymentBreakdown.cash}
                  inputClassName={compact ? "h-8" : "h-9"}
                  onEdit={(method, raw) => {
                    setMixAmounts((prev) =>
                      applyMixAmountEdit(prev, mixTouched, method, raw, paymentBreakdown.cash),
                    );
                    setMixTouched((prev) => new Set(prev).add(method));
                  }}
                />
              )}
              <ReceivingBankAccountPicker
                organizationId={organizationId}
                paymentMethod={paymentMethod === MIX_RECEIPT_METHOD ? mixBankProbeMethod(mixAmounts) : paymentMethod}
                value={selectedBankAccountId}
                onChange={setSelectedBankAccountId}
              />

              {paymentMethod === 'cheque' && (
                <div className={cn("grid grid-cols-2", compact ? "gap-2" : "gap-4")}>
                  <div className="space-y-1">
                    <Label className={compact ? "text-xs" : "text-sm font-medium"}>Cheque Number</Label>
                    <Input placeholder="Enter cheque number" value={chequeNumber} onChange={(e) => setChequeNumber(e.target.value)} className={(compact || fullPage) ? (compact ? "h-9 text-sm" : "h-10 text-sm") : undefined} />
                  </div>
                  <div className="space-y-1">
                    <Label className={compact ? "text-xs" : "text-sm font-medium"}>Cheque Date</Label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className={cn("w-full justify-start text-left font-normal", (compact || fullPage) && (compact ? "h-9 text-sm" : "h-10 text-sm"))}>
                          <CalendarIcon className="mr-2 h-4 w-4" />
                          {chequeDate ? format(chequeDate, "dd/MM/yyyy") : "Select date"}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar mode="single" selected={chequeDate} onSelect={setChequeDate} initialFocus />
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>
              )}

              {(paymentMethod === 'upi' ||
                paymentMethod === MIX_RECEIPT_METHOD ||
                paymentMethod === 'other' ||
                paymentMethod === 'bank_transfer' ||
                paymentMethod === 'card' ||
                paymentMethod === 'online') && (
                <div className={cn("grid grid-cols-2", compact ? "gap-2" : "gap-4")}>
                  <div className="space-y-1">
                    <Label className={compact ? "text-xs" : "text-sm font-medium"}>Transaction ID</Label>
                    <Input placeholder="Enter transaction ID" value={transactionId} onChange={(e) => setTransactionId(e.target.value)} className={(compact || fullPage) ? (compact ? "h-9 text-sm" : "h-10 text-sm") : undefined} />
                  </div>
                  {paymentMethod === 'upi' && (
                    <div className="space-y-1">
                      <Label className={compact ? "text-xs" : "text-sm font-medium"}>UPI Payment Date</Label>
                      <Popover open={upiCalendarOpen} onOpenChange={setUpiCalendarOpen}>
                        <PopoverTrigger asChild>
                          <Button variant="outline" className={cn("w-full justify-start text-left font-normal", (compact || fullPage) && (compact ? "h-9 text-sm" : "h-10 text-sm"))}>
                            <CalendarIcon className="mr-2 h-4 w-4" />
                            {upiPaymentDate ? format(upiPaymentDate, "dd/MM/yyyy") : "Select date"}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar mode="single" selected={upiPaymentDate} onSelect={(date) => { setUpiPaymentDate(date); setUpiCalendarOpen(false); }} initialFocus className="pointer-events-auto" />
                        </PopoverContent>
                      </Popover>
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-lg border border-slate-200 bg-slate-50 dark:bg-slate-900/50 dark:border-slate-700 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowDiscountOptions((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-100/80 dark:hover:bg-slate-800/50 transition-colors"
                  aria-expanded={showDiscountOptions}
                >
                  <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <TrendingDown className="h-4 w-4 shrink-0" />
                    Discount (optional)
                    {paymentBreakdown.discount > 0 && (
                      <Badge variant="secondary" className="text-xs font-normal tabular-nums">
                        −₹{paymentBreakdown.discount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </Badge>
                    )}
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                      showDiscountOptions && "rotate-180",
                    )}
                  />
                </button>
                {showDiscountOptions && (
                <div className="px-3 pb-3 pt-1 space-y-3 border-t border-slate-200 dark:border-slate-700">
                  <div className="grid grid-cols-2 gap-2.5 pt-2">
                    <div className="space-y-1">
                      <Label className={compact ? "text-xs" : "text-sm font-medium"}>Discount %</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min={0}
                        max={100}
                        placeholder="e.g. 20"
                        value={discountPercent}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === "") {
                            setDiscountPercent("");
                            return;
                          }
                          const pct = Math.min(100, Math.max(0, toNumberOrZero(raw)));
                          setDiscountPercent(String(pct));
                        }}
                        className={cn("no-uppercase", (compact || fullPage) && (compact ? "h-9 text-sm" : "h-10 text-sm"))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className={compact ? "text-xs" : "text-sm font-medium"}>Discount Amount (₹)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="Auto from %"
                        value={discountAmountDisplay}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setDiscountPercent("");
                          if (raw === "") {
                            setDiscountAmount("");
                            return;
                          }
                          setDiscountAmount(roundToRupee(raw).toFixed(2));
                        }}
                        className={cn("no-uppercase", (compact || fullPage) && (compact ? "h-9 text-sm" : "h-10 text-sm"))}
                      />
                    </div>
                    <div className="col-span-2 space-y-1">
                      <Label className={compact ? "text-xs" : "text-sm font-medium"}>
                        Discount Reason
                        {paymentBreakdown.discount > 0 && <span className="text-red-500"> *</span>}
                      </Label>
                      <Input
                        placeholder="e.g., Early payment"
                        value={discountReason}
                        onChange={(e) => setDiscountReason(e.target.value)}
                        className={cn("no-uppercase", (compact || fullPage) && (compact ? "h-9 text-sm" : "h-10 text-sm"))}
                      />
                    </div>
                  </div>

                  {paymentBreakdown.settlement > 0 && (
                    <div className="p-2.5 bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-md space-y-1">
                      <div className="flex justify-between items-center text-sm">
                        <span>Settlement (invoice total):</span>
                        <span className="font-medium">
                          ₹{paymentBreakdown.settlement.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      {paymentBreakdown.discount > 0 && (
                        <div className="flex justify-between items-center text-sm text-muted-foreground">
                          <span>
                            − Discount
                            {paymentBreakdown.discountPercent > 0
                              ? ` (${paymentBreakdown.discountPercent}%)`
                              : ""}
                            :
                          </span>
                          <span className="font-medium text-amber-700 dark:text-amber-400">
                            ₹{paymentBreakdown.discount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                      )}
                      <Separator className="my-1.5" />
                      <div className="flex justify-between items-center text-sm font-bold text-green-700 dark:text-green-400">
                        <span>Amount Received (Cash):</span>
                        <span>
                          ₹{paymentBreakdown.cash.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      {selectedInvoiceIds.length > 0 &&
                        roundToRupee(selectedPayableTotal) > 0 &&
                        paymentBreakdown.settlement >= payableAfterCn - SETTLEMENT_TOLERANCE_RUPEE && (
                          <p className="text-xs text-green-600 dark:text-green-400">
                            ✓ Selected invoice(s) will be fully settled
                          </p>
                        )}
                    </div>
                  )}
                </div>
                )}
              </div>

              <div className="space-y-1">
                <div className={payLabelClass}>Narration (optional)</div>
                <Input placeholder="e.g. Payment against Nov bills" value={description} onChange={(e) => setDescription(e.target.value)} className="no-uppercase h-10 text-sm" />
              </div>

            </PayVoucherCard>
            <PaySaveBar>{saveButton}</PaySaveBar>
          </form>
          </div>
        </CardContent>
      </Card>

      {!shell && !receiptHistoryOpen && renderReceiptHistory(false)}

      <AccountsHistoryWindow
        open={receiptHistoryOpen}
        onOpenChange={setReceiptHistoryOpen}
        title="Customer Receipts"
        description="Every payment received from customers. Print, send on WhatsApp, edit or delete from the row."
      >
        {renderReceiptHistory(true)}
      </AccountsHistoryWindow>

      <AlertDialog
        open={!!receiptToDelete}
        onOpenChange={(open) => {
          if (deleteReceipt.isPending && !open) return;
          if (!open) setReceiptToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this receipt?</AlertDialogTitle>
            <AlertDialogDescription>
              {receiptToDelete
                ? `Delete ${receiptToDelete.voucher_number || "this receipt"}? ₹${Math.round(customerReceiptReversedAmount(receiptToDelete)).toLocaleString("en-IN")} will be reversed on the linked invoice and the customer balance will update.`
                : "This receipt will be reversed and the customer balance will update."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteReceipt.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteReceipt.isPending || !receiptToDelete}
              onClick={(e) => {
                e.preventDefault();
                if (!receiptToDelete || deleteReceipt.isPending) return;
                void deleteReceipt.mutateAsync(receiptToDelete);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteReceipt.isPending ? "Deleting…" : "Delete & Reverse"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Reassign Payment Dialog */}
      {reassignPayment && (
        <ReassignPaymentDialog
          open={!!reassignPayment}
          onOpenChange={(open) => { if (!open) setReassignPayment(null); }}
          payment={reassignPayment}
          customerId={reassignCustomerId}
          customerName={reassignCustomerName}
          organizationId={organizationId}
        />
      )}
    </div>
  );
}
