import { generateVoucherNumber, insertVoucherRetryingNumber } from "@/utils/voucherNumberRetry";
import { useState, useEffect, useRef, useMemo } from "react";
import { getAccountingEngineSettingsRow } from "@/lib/data/orgSettings";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarIcon, Plus, Printer, Check, ChevronsUpDown, ChevronDown, X, AlertCircle, Pencil, Trash2, ChevronLeft, ChevronRight, History, Link2, TrendingDown } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { coerceToMap, safeMapGet } from "@/lib/coerceToMap";
import { differenceInDays, format } from "date-fns";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { rollbackStep } from "@/lib/rollbackStep";
import { toast } from "sonner";
import {
  deleteJournalEntryByReference,
  recordSupplierPaymentJournalEntry,
} from "@/utils/accounting/journalService";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { prependVouchersToCache, type SupplierVoucherCacheRow } from "@/utils/supplierPaymentViews";
import {
  invalidateSupplierPaymentQueries,
  useSupplierPaymentDelete,
} from "@/components/accounts/SupplierPaymentDeleteActions";
import { paymentSubmitFooterClass, resolvePaymentPickerGridHeight, resolvePaymentTabLayout } from "@/utils/paymentTabLayout";
import { AccountsExportButtons } from "@/components/accounts/AccountsExportButtons";
import { AccountsHistoryPanel } from "@/components/accounts/AccountsHistoryPanel";
import {
  accountsHistoryTableClass,
  accountsHistoryThClass,
  paymentPickerAmountClass,
  paymentPickerDaysClass,
  paymentPickerRefClass,
} from "@/components/accounts/accountsHistoryUi";
import {
  fetchSupplierBalanceSnapshot,
  loadSupplierBalanceMapForOrg,
  type SupplierBalanceMapForOrg,
  type SupplierBalanceSnapshot,
} from "@/utils/supplierBalanceUtils";
import {
  SUPPLIER_MIN_PENDING_RUPEE,
  allocateSupplierCreditToBills,
  getSupplierBillRawOutstanding,
  isSupplierBillOpenOnDashboard,
  sumSupplierBillNetPayable,
  type SupplierBillOutstandingBreakdown,
} from "@/utils/supplierBillOutstanding";
import { ChequePrintDialog } from "@/components/ChequePrintDialog";
import { SupplierPaymentHistoryWindow } from "@/components/accounts/SupplierPaymentHistoryWindow";
import { useUserRoles } from "@/hooks/useUserRoles";
import { useAuth } from "@/contexts/AuthContext";
import {
  resolvePaymentBreakdown,
  roundToRupee,
  SETTLEMENT_TOLERANCE_RUPEE,
  voucherSettlementCredit,
} from "@/utils/paymentSettlementBreakdown";
import {
  syncPurchaseBillPaymentsFromVouchersBatch,
} from "@/utils/purchaseBillSettlement";
import { confirmSupplierOverpaymentIfNeeded } from "@/utils/supplierOverpaymentGuard";
import {
  advancePlanTotalsByBill,
  applySupplierAdvanceToBills,
  fetchSupplierAdvances,
  planAdvanceAllocation,
} from "@/utils/supplierAdvance";
import {
  fetchPurchaseBillsForSupplierPayment,
  fetchSuppliersByIds,
  fetchSuppliersWithUnpaidBills,
  searchSuppliers,
  searchSuppliersByBillName,
} from "@/utils/supplierSearch";

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

const EMPTY_SUPPLIER_SNAPSHOT = (supplierId: string): SupplierBalanceSnapshot => ({
  supplierId,
  openingBalance: 0,
  totalPurchases: 0,
  totalPaid: 0,
  totalCreditNotesGross: 0,
  creditNotesAppliedToBills: 0,
  creditNotesAppliedToOutstanding: 0,
  creditNotesRefunded: 0,
  totalCreditNotesNet: 0,
  unappliedCreditNotes: 0,
  unreflectedReturns: 0,
  refundsReceived: 0,
  balance: 0,
});

/** Columns the Accounts voucher list caches (see Accounts / useAccountsVoucherData). */
const SAVED_VOUCHER_COLUMNS =
  "id, voucher_number, voucher_date, voucher_type, total_amount, description, reference_type, reference_id, payment_method, discount_amount, discount_reason, created_at, created_by, category, paid_by, receipt_number";

interface SupplierPaymentTabProps {
  organizationId: string;
  vouchers: any[] | undefined;
  /** @deprecated Prefer search + by-ids; kept optional for call-site compat. */
  suppliers?: any[] | undefined;
  onEditPayment?: (voucher: any) => void;
  embedded?: boolean;
  fullPage?: boolean;
  visitedTabs?: ReadonlySet<string>;
  /** Shared org balance map from Accounts.tsx — omit in floating/embedded dialogs. */
  supplierBalanceMap?: SupplierBalanceMapForOrg;
}

export function SupplierPaymentTab({
  organizationId,
  vouchers,
  suppliers: suppliersProp,
  onEditPayment,
  embedded = false,
  fullPage = false,
  visitedTabs,
  supplierBalanceMap: supplierBalanceMapFromParent,
}: SupplierPaymentTabProps) {
  const { shell, compact } = resolvePaymentTabLayout({ embedded, fullPage });
  const tabActive = shell || (visitedTabs?.has("supplier-payment") ?? true);
  const usesParentBalanceMap = visitedTabs !== undefined;
  const queryClient = useQueryClient();
  const { isAdmin } = useUserRoles();
  const { user } = useAuth();
  const paymentDelete = useSupplierPaymentDelete(organizationId, vouchers);

  // Form states
  const [voucherDate, setVoucherDate] = useState<Date>(new Date());
  const [referenceId, setReferenceId] = useState("");
  const [selectedSupplierBillIds, setSelectedSupplierBillIds] = useState<string[]>([]);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [discountPercent, setDiscountPercent] = useState("");
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [showDiscountOptions, setShowDiscountOptions] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [chequeNumber, setChequeNumber] = useState("");
  const [chequeDate, setChequeDate] = useState<Date | undefined>(undefined);
  const [transactionId, setTransactionId] = useState("");
  /** Payment with no bill picked is an advance (money before the purchase bill). */
  const [isAdvancePayment, setIsAdvancePayment] = useState(false);
  /** Advance payments ticked to adjust against the selected bills. */
  const [selectedAdvanceIds, setSelectedAdvanceIds] = useState<string[]>([]);
  const savingRef = useRef(false);

  // Search
  const [supplierSearchOpen, setSupplierSearchOpen] = useState(false);
  const [supplierSearchTerm, setSupplierSearchTerm] = useState("");

  // Cheque print
  const [showChequePrintDialog, setShowChequePrintDialog] = useState(false);
  /** Floating window with the whole supplier payment history. */
  const [historyWindowOpen, setHistoryWindowOpen] = useState(false);

  // Pagination & selection for recent payments
  const PAYMENTS_PER_PAGE = 10;
  const [paymentsPage, setPaymentsPage] = useState(1);
  const [selectedPaymentIds, setSelectedPaymentIds] = useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [paymentSearchTerm, setPaymentSearchTerm] = useState("");

  const { data: supplierBalanceMapLocal } = useQuery({
    queryKey: ["supplier-balance-map", organizationId],
    queryFn: () => loadSupplierBalanceMapForOrg(supabase, organizationId),
    enabled: !!organizationId && !usesParentBalanceMap && (shell || tabActive),
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const supplierBalanceMap = usesParentBalanceMap
    ? supplierBalanceMapFromParent
    : supplierBalanceMapLocal;

  // Debounce picker search — server-side limit, not a full-table walk.
  const [debouncedSupplierSearch, setDebouncedSupplierSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSupplierSearch(supplierSearchTerm), 300);
    return () => clearTimeout(t);
  }, [supplierSearchTerm]);

  const owedSupplierIds = useMemo(() => {
    if (!supplierBalanceMap) return [] as string[];
    const ids: string[] = [];
    supplierBalanceMap.balanceMap.forEach((snap, id) => {
      if ((snap?.balance ?? 0) > 0.01) ids.push(id);
    });
    return ids.sort();
  }, [supplierBalanceMap]);

  /** Safety net: suppliers with bills where net_amount > paid_amount, straight from purchase_bills. */
  const { data: suppliersWithUnpaidBills = [] } = useQuery({
    queryKey: ["suppliers-unpaid-bills", organizationId],
    queryFn: () => fetchSuppliersWithUnpaidBills(organizationId),
    enabled: !!organizationId && tabActive,
    staleTime: 2 * 60 * 1000,
  });

  /** Suppliers with payable balance — balance map + any supplier holding unpaid bills. */
  const { data: suppliersWithBalance } = useQuery({
    queryKey: ["suppliers-with-balance", organizationId, owedSupplierIds, suppliersWithUnpaidBills.length],
    queryFn: async () => {
      const balanceMap = supplierBalanceMap!.balanceMap;
      const rows = await fetchSuppliersByIds(organizationId, owedSupplierIds);
      const byId = new Map<string, { id: string; supplier_name: string; phone: string | null; email: string | null; outstandingBalance: number }>();
      for (const s of rows) {
        byId.set(s.id, {
          ...s,
          outstandingBalance: safeMapGet<SupplierBalanceSnapshot>(balanceMap, s.id)?.balance ?? 0,
        });
      }
      for (const s of suppliersWithUnpaidBills) {
        if (byId.has(s.id)) continue;
        byId.set(s.id, {
          id: s.id,
          supplier_name: s.supplier_name,
          phone: s.phone,
          email: s.email,
          outstandingBalance: s.unpaidAmount,
        });
      }
      return [...byId.values()].sort((a, b) => a.supplier_name.localeCompare(b.supplier_name));
    },
    enabled: !!organizationId && tabActive && !!supplierBalanceMap,
    staleTime: 2 * 60 * 1000,
  });

  const { data: searchedSuppliers = [] } = useQuery({
    queryKey: ["suppliers-search", organizationId, debouncedSupplierSearch],
    queryFn: () => searchSuppliers(organizationId, debouncedSupplierSearch),
    enabled: !!organizationId && tabActive && (supplierSearchOpen || !!debouncedSupplierSearch),
    staleTime: 30 * 1000,
  });

  /** Spelling drift: find suppliers by the name printed on their purchase bills. */
  const { data: billNameMatches = [] } = useQuery({
    queryKey: ["suppliers-search-bill-name", organizationId, debouncedSupplierSearch],
    queryFn: () => searchSuppliersByBillName(organizationId, debouncedSupplierSearch),
    enabled: !!organizationId && tabActive && debouncedSupplierSearch.trim().length >= 2,
    staleTime: 60 * 1000,
  });

  const voucherSupplierIds = useMemo(() => {
    if (!vouchers?.length) return [] as string[];
    return [
      ...new Set(
        vouchers
          .filter((v) => v.voucher_type === "payment" && v.reference_id)
          .map((v) => String(v.reference_id)),
      ),
    ];
  }, [vouchers]);

  const nameResolveIds = useMemo(() => {
    const ids = [...voucherSupplierIds];
    if (referenceId) ids.push(referenceId);
    return [...new Set(ids)];
  }, [voucherSupplierIds, referenceId]);

  const { data: voucherSupplierRows = [] } = useQuery({
    queryKey: ["suppliers-by-ids", organizationId, nameResolveIds],
    queryFn: () => fetchSuppliersByIds(organizationId, nameResolveIds),
    enabled: !!organizationId && tabActive && nameResolveIds.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  const supplierNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of voucherSupplierRows) map.set(s.id, s.supplier_name);
    for (const s of suppliersWithBalance || []) map.set(s.id, s.supplier_name);
    for (const s of searchedSuppliers) map.set(s.id, s.supplier_name);
    for (const s of suppliersProp || []) {
      if (s?.id && s?.supplier_name) map.set(s.id, s.supplier_name);
    }
    return map;
  }, [voucherSupplierRows, suppliersWithBalance, searchedSuppliers, suppliersProp]);

  const balanceSnapshotDegraded = supplierBalanceMap?.degraded ?? false;

  // Supplier balance snapshot (same source as Supplier Ledger)
  const { data: supplierSnapshot } = useQuery({
    queryKey: ["supplier-balance-snapshot", organizationId, referenceId],
    queryFn: async () => {
      try {
        return await fetchSupplierBalanceSnapshot(supabase, organizationId, referenceId);
      } catch (e) {
        console.error("SupplierPaymentTab: supplier balance snapshot failed", e);
        return EMPTY_SUPPLIER_SNAPSHOT(referenceId);
      }
    },
    enabled: !!referenceId && !!organizationId && tabActive,
  });

  const lifetimePayable = supplierSnapshot?.balance ?? 0;

  const selectedSupplierName = supplierNameById.get(referenceId) || "";

  // Supplier bills
  const { data: supplierBillsData } = useQuery({
    queryKey: ["supplier-bills", organizationId, referenceId, selectedSupplierName],
    queryFn: async () => {
      const bills = await fetchPurchaseBillsForSupplierPayment(
        organizationId,
        referenceId,
        selectedSupplierName,
      );
      const billIds = bills.map((b) => b.id).filter(Boolean);
      const voucherPaidByBill = new Map<string, number>();

      if (billIds.length > 0) {
        const CHUNK = 200;
        for (let i = 0; i < billIds.length; i += CHUNK) {
          const slice = billIds.slice(i, i + CHUNK);
          const { data: paymentRows, error: paymentError } = await supabase
            .from("voucher_entries")
            .select("reference_id, total_amount, discount_amount")
            .eq("organization_id", organizationId)
            .eq("reference_type", "supplier")
            .eq("voucher_type", "payment")
            .is("deleted_at", null)
            .in("reference_id", slice);
          if (paymentError) throw paymentError;

          for (const row of paymentRows || []) {
            if (!row?.reference_id) continue;
            try {
              voucherPaidByBill.set(
                row.reference_id,
                (voucherPaidByBill.get(row.reference_id) || 0) + voucherSettlementCredit(row),
              );
            } catch (rowErr) {
              console.warn("SupplierPaymentTab: skip voucher payment row", rowErr);
            }
          }
        }
      }

      return {
        bills: bills.filter((bill) => isSupplierBillOpenOnDashboard(bill, voucherPaidByBill)),
        voucherPaidByBill,
      };
    },
    enabled: !!referenceId && !!organizationId && tabActive,
  });

  const supplierBills = supplierBillsData?.bills;
  const voucherPaidByBill = useMemo(
    () => coerceToMap<string, number>(supplierBillsData?.voucherPaidByBill),
    [supplierBillsData?.voucherPaidByBill],
  );

  const { data: adjustedOutstandingCreditTotal = 0 } = useQuery({
    queryKey: ["supplier-adjusted-outstanding-credit", organizationId, referenceId],
    queryFn: async () => {
      if (!organizationId || !referenceId) return 0;
      const { data, error } = await supabase
        .from("purchase_returns" as any)
        .select("net_amount")
        .eq("organization_id", organizationId)
        .eq("supplier_id", referenceId)
        .eq("credit_status", "adjusted_outstanding")
        .is("deleted_at", null);
      if (error) throw error;
      return (data || []).reduce((sum: number, row: any) => sum + Number(row.net_amount || 0), 0);
    },
    enabled: !!organizationId && !!referenceId && tabActive,
  });

  // Credit available to FIFO-allocate against bills = genuinely unapplied CN vouchers
  // PLUS returns adjusted to outstanding. We use `unappliedCreditNotes` (which excludes
  // CN vouchers already adjusted to outstanding) so a voucher-backed adjusted-outstanding
  // return is counted ONCE via `adjustedOutstandingCreditTotal`, not double-counted.
  const cnCreditPool = useMemo(
    () =>
      roundMoney(
        (supplierSnapshot?.unappliedCreditNotes ?? 0) + Number(adjustedOutstandingCreditTotal || 0),
      ),
    [supplierSnapshot?.unappliedCreditNotes, adjustedOutstandingCreditTotal],
  );

  const billOutstandingMap = useMemo(() => {
    try {
      const map = allocateSupplierCreditToBills(
        supplierBills ?? [],
        cnCreditPool,
        voucherPaidByBill,
      );
      return coerceToMap<string, SupplierBillOutstandingBreakdown>(map);
    } catch (e) {
      console.error("SupplierPaymentTab: bill outstanding allocation failed", e);
      return new Map<string, SupplierBillOutstandingBreakdown>();
    }
  }, [supplierBills, cnCreditPool, voucherPaidByBill]);

  const listedBillPendingTotal = useMemo(
    () => sumSupplierBillNetPayable(billOutstandingMap),
    [billOutstandingMap],
  );

  const payableBills = useMemo(
    () =>
      (supplierBills ?? []).filter((bill) =>
        isSupplierBillOpenOnDashboard(bill, voucherPaidByBill),
      ),
    [supplierBills, voucherPaidByBill],
  );

  const { data: advanceSummary } = useQuery({
    queryKey: ["supplier-advances", organizationId, referenceId],
    queryFn: () => fetchSupplierAdvances(supabase, organizationId, referenceId),
    enabled: !!referenceId && !!organizationId && tabActive,
    staleTime: 30 * 1000,
  });
  const advanceEntries = advanceSummary?.entries ?? [];
  const advanceTotalAvailable = advanceSummary?.totalAvailable ?? 0;

  /** Ticked advances spread over ticked bills: oldest advance first, oldest bill first. */
  const advancePlan = useMemo(() => {
    if (selectedAdvanceIds.length === 0 || selectedSupplierBillIds.length === 0) return [];
    const advances = advanceEntries.filter((a) => selectedAdvanceIds.includes(a.voucherId));
    const bills = (supplierBills ?? [])
      .filter((b) => selectedSupplierBillIds.includes(b.id))
      .sort((a, b) => String(a.bill_date || "").localeCompare(String(b.bill_date || "")))
      .map((b) => ({
        billId: b.id,
        billRef: b.supplier_invoice_no || b.software_bill_no || b.id.slice(0, 8),
        pending:
          safeMapGet<SupplierBillOutstandingBreakdown>(billOutstandingMap, b.id)?.rawOutstanding ??
          getSupplierBillRawOutstanding(b, voucherPaidByBill),
      }));
    return planAdvanceAllocation(advances, bills);
  }, [selectedAdvanceIds, selectedSupplierBillIds, advanceEntries, supplierBills, billOutstandingMap, voucherPaidByBill]);
  const advanceByBill = useMemo(() => advancePlanTotalsByBill(advancePlan), [advancePlan]);
  const advanceAppliedTotal = useMemo(
    () => roundMoney(advancePlan.reduce((s, p) => s + p.amount, 0)),
    [advancePlan],
  );

  // Ticked advances that are no longer listed (supplier changed, advance used) drop out.
  useEffect(() => {
    setSelectedAdvanceIds((prev) => {
      const next = prev.filter((id) => advanceEntries.some((a) => a.voucherId === id));
      return next.length === prev.length ? prev : next;
    });
  }, [advanceEntries]);

  const getSelectedPayableTotal = () =>
    (supplierBills ?? [])
      .filter((bill) => selectedSupplierBillIds.includes(bill.id))
      .reduce(
        (sum, bill) =>
          sum +
          (safeMapGet<SupplierBillOutstandingBreakdown>(billOutstandingMap, bill.id)?.rawOutstanding ??
            getSupplierBillRawOutstanding(bill, voucherPaidByBill)),
        0,
      );

  const getSelectedRawSubtotal = () =>
    (supplierBills ?? [])
      .filter((bill) => selectedSupplierBillIds.includes(bill.id))
      .reduce(
        (sum, bill) => sum + (safeMapGet<SupplierBillOutstandingBreakdown>(billOutstandingMap, bill.id)?.rawOutstanding ?? 0),
        0,
      );

  const getSelectedCreditApplied = () =>
    (supplierBills ?? [])
      .filter((bill) => selectedSupplierBillIds.includes(bill.id))
      .reduce(
        (sum, bill) => sum + (safeMapGet<SupplierBillOutstandingBreakdown>(billOutstandingMap, bill.id)?.creditAllocated ?? 0),
        0,
      );

  // Auto-fill settlement amount when bills are selected
  useEffect(() => {
    if (selectedSupplierBillIds.length > 0 && supplierBills) {
      setAmount(Math.max(0, getSelectedPayableTotal() - advanceAppliedTotal).toFixed(2));
    }
  }, [selectedSupplierBillIds, supplierBills, billOutstandingMap, advanceAppliedTotal]);

  useEffect(() => {
    const pct = Number(discountPercent);
    if (!Number.isFinite(pct) || pct <= 0 || !amount) return;
    const settlement = roundToRupee(amount);
    if (settlement <= 0) return;
    setDiscountAmount(roundToRupee((settlement * Math.min(100, pct)) / 100).toFixed(2));
  }, [amount, discountPercent]);

  const resetForm = () => {
    setVoucherDate(new Date());
    setReferenceId("");
    setSelectedSupplierBillIds([]);
    setDescription("");
    setAmount("");
    setDiscountPercent("");
    setDiscountAmount("");
    setDiscountReason("");
    setShowDiscountOptions(false);
    setPaymentMethod("cash");
    setChequeNumber("");
    setChequeDate(undefined);
    setTransactionId("");
    setIsAdvancePayment(false);
    setSelectedAdvanceIds([]);
  };

  const createVoucher = useMutation({
    mutationFn: async () => {
      if (savingRef.current) {
        throw new Error("Save already in progress");
      }
      savingRef.current = true;
      try {
      const acctSettingsGl = await getAccountingEngineSettingsRow(organizationId, supabase);
      const postLedger = isAccountingEngineEnabled(
        acctSettingsGl as { accounting_engine_enabled?: boolean } | null
      );

      if (!referenceId) throw new Error("Please select a supplier to record payment");
      const breakdown = resolvePaymentBreakdown(amount, discountPercent, discountAmount);
      const usingAdvance = selectedSupplierBillIds.length > 0 && advancePlan.length > 0;
      const supplierNameForNotes =
        suppliersWithBalance?.find((s: { id: string }) => s.id === referenceId)?.supplier_name ||
        supplierNameById.get(referenceId) ||
        "";

      const plannedAdvance = usingAdvance ? advanceAppliedTotal : 0;
      const cashPartWanted = breakdown.settlement > 0;
      const advanceOnly = isAdvancePayment && selectedSupplierBillIds.length === 0;

      // Checks for the cash part come before anything is saved.
      if (!usingAdvance && breakdown.settlement <= 0) throw new Error("Please enter a valid settlement amount");
      if (cashPartWanted) {
        if (breakdown.discount > 0 && !discountReason.trim()) {
          throw new Error("Please enter a discount reason");
        }
        if (
          !advanceOnly &&
          lifetimePayable <= SUPPLIER_MIN_PENDING_RUPEE &&
          listedBillPendingTotal < SUPPLIER_MIN_PENDING_RUPEE &&
          selectedSupplierBillIds.length === 0
        ) {
          throw new Error("Supplier has credit / overpayment balance — no payment required");
        }
        if (selectedSupplierBillIds.length > 0) {
          const selectedPayable = roundMoney(getSelectedPayableTotal() - plannedAdvance);
          if (selectedPayable <= SUPPLIER_MIN_PENDING_RUPEE) {
            throw new Error(
              usingAdvance
                ? "Selected bills are fully covered by the advance — set Amount to 0"
                : "Selected bills are fully covered by credit notes — no cash payment needed",
            );
          }
          if (breakdown.settlement > roundToRupee(selectedPayable) + SETTLEMENT_TOLERANCE_RUPEE) {
            throw new Error(`Settlement cannot exceed selected pending total of ₹${selectedPayable.toFixed(2)}`);
          }
        }
        if (breakdown.cash <= 0 && breakdown.discount <= 0) {
          throw new Error("Cash payment or discount must be greater than zero");
        }
        const overpayConfirmed = advanceOnly || usingAdvance || await confirmSupplierOverpaymentIfNeeded(supabase, {
          organizationId,
          supplierId: referenceId,
          supplierName:
            suppliersWithBalance?.find((s: { id: string }) => s.id === referenceId)?.supplier_name,
          proposedSettlement: breakdown.settlement,
          selectedBillIds: selectedSupplierBillIds,
        });
        if (!overpayConfirmed) {
          throw new Error("Payment cancelled");
        }
      }

      // 1) Advance first: move the ticked advance onto the ticked bills (no new money paid).
      let advanceAdjusted = 0;
      if (usingAdvance) {
        const billRefById = new Map<string, string>();
        for (const b of supplierBills ?? []) {
          billRefById.set(b.id, b.supplier_invoice_no || b.software_bill_no || b.id.slice(0, 8));
        }
        const res = await applySupplierAdvanceToBills(supabase, {
          organizationId,
          supplierId: referenceId,
          supplierName: supplierNameForNotes,
          pieces: advancePlan,
          billRefById,
          postLedger,
          userId: user?.id ?? null,
        });
        advanceAdjusted = res.adjusted;
      }
      if (!cashPartWanted) {
        return { savedVoucherRows: [] as SupplierVoucherCacheRow[], advanceAdjusted };
      }

      // 2) Cash / bank part for what the advance did not cover.
      const paymentAmount = breakdown.cash;
      const discountValue = breakdown.discount;

      let remainingCash = paymentAmount;
      let remainingDiscount = discountValue;
      const takeFromPool = (target: number) => {
        const t = roundToRupee(target);
        if (t <= 0) return { cash: 0, discount: 0 };
        let c = Math.min(remainingCash, t);
        let d = roundToRupee(t - c);
        if (d > remainingDiscount) d = remainingDiscount;
        c = roundToRupee(t - d);
        remainingCash = roundToRupee(remainingCash - c);
        remainingDiscount = roundToRupee(remainingDiscount - d);
        return { cash: c, discount: d };
      };

      const processedBills: Array<{
        bill: any;
        cashApplied: number;
        discountApplied: number;
      }> = [];

      if (selectedSupplierBillIds.length > 0) {
        for (const billId of selectedSupplierBillIds) {
          if (remainingCash + remainingDiscount <= 0) break;
          const bill = supplierBills?.find((b) => b.id === billId);
          if (!bill) continue;
          const netDue = roundMoney(
            (safeMapGet<SupplierBillOutstandingBreakdown>(billOutstandingMap, billId)?.rawOutstanding ??
              getSupplierBillRawOutstanding(bill, voucherPaidByBill)) -
              (usingAdvance ? advanceByBill.get(billId) || 0 : 0),
          );
          const pool = remainingCash + remainingDiscount;
          if (pool <= 0 || netDue <= 0) continue;
          const amountToApply = Math.min(pool, netDue);
          const { cash: cashApplied, discount: discountApplied } = takeFromPool(amountToApply);
          const settledOnBill = roundToRupee(cashApplied + discountApplied);
          if (settledOnBill <= 0) continue;
          processedBills.push({ bill, cashApplied, discountApplied });
        }
      }

      // Replaced below if another cashier takes the number first (insertVoucherRetryingNumber).
      const paymentDateYmd = format(voucherDate, "yyyy-MM-dd");
      let voucherNumber = await generateVoucherNumber(supabase, "payment", paymentDateYmd);

      const billNumbers = processedBills.map(p => p.bill.supplier_invoice_no || p.bill.software_bill_no || p.bill.id.slice(0, 8)).join(', ');
      let paymentDetails = '';
      if (paymentMethod === 'cheque' && chequeNumber) {
        paymentDetails = ` | Cheque No: ${chequeNumber}`;
        if (chequeDate) paymentDetails += `, Date: ${format(chequeDate, 'dd/MM/yyyy')}`;
      } else if ((paymentMethod === 'other' || paymentMethod === 'bank_transfer' || paymentMethod === 'upi') && transactionId) {
        paymentDetails = ` | Transaction ID: ${transactionId}`;
      }

      const discountSuffix =
        discountValue > 0
          ? ` | Discount: ₹${discountValue.toFixed(2)}${discountReason ? ` (${discountReason})` : ""}`
          : "";

      const isOpeningBalancePayment = selectedSupplierBillIds.length === 0;
      let finalDescription: string;
      if (isOpeningBalancePayment) {
        const supplierName = suppliersWithBalance?.find((s) => s.id === referenceId)?.supplier_name || "Supplier";
        finalDescription = description
          ? `${description}${paymentDetails}`
          : advanceOnly
            ? `Advance Payment to ${supplierName}${paymentDetails}`
            : `Opening Balance Payment to ${supplierName}${paymentDetails}`;
      } else {
        finalDescription = description
          ? `${description}${paymentDetails}`
          : `Payment for Bills: ${billNumbers}${paymentDetails}`;
      }

      const createdSupplierVoucherIds: string[] = [];
      // Saved rows go straight into the payment list cache so the payment shows at once.
      const savedVoucherRows: SupplierVoucherCacheRow[] = [];

      if (processedBills.length > 0) {
        // Bill paid/partial is synced from vouchers only after every voucher (and its ledger
        // post) succeeded. Syncing per voucher bumped paid_amount before the ledger post, and a
        // rollback could not lower it again (effective paid keeps the stored amount).
        const billIds = processedBills.map((p) => p.bill.id);
        try {
          for (let i = 0; i < processedBills.length; i++) {
            const processed = processedBills[i];
            const numberFor = (base: string) => (processedBills.length > 1 ? `${base}-${i + 1}` : base);
            const billRef =
              processed.bill.supplier_invoice_no ||
              processed.bill.software_bill_no ||
              processed.bill.id.slice(0, 8);
            const billDiscountSuffix =
              processed.discountApplied > 0
                ? ` | Discount: ₹${processed.discountApplied.toFixed(2)}${discountReason ? ` (${discountReason})` : ""}`
                : "";
            const baseDescription = `Payment for Bill: ${billRef} | Supplier: ${processed.bill.supplier_name || suppliersWithBalance?.find((s: any) => s.id === referenceId)?.supplier_name || ""}${paymentDetails}`;
            const voucherDescription = description
              ? `${description} | ${baseDescription}${billDiscountSuffix}`
              : `${baseDescription}${billDiscountSuffix}`;
            const { data: ins, error: voucherError, voucherNumber: usedNumber } = await insertVoucherRetryingNumber(supabase, {
              type: "payment",
              date: paymentDateYmd,
              baseNumber: voucherNumber,
              write: (base) => supabase
              .from("voucher_entries")
              .insert({
                organization_id: organizationId,
                voucher_number: numberFor(base),
                voucher_type: "payment",
                voucher_date: format(voucherDate, "yyyy-MM-dd"),
                reference_type: "supplier",
                reference_id: processed.bill.id,
                description: voucherDescription,
                total_amount: processed.cashApplied,
                discount_amount: processed.discountApplied,
                discount_reason: processed.discountApplied > 0 ? discountReason.trim() || null : null,
                payment_method: paymentMethod,
                created_by: user?.id ?? null,
              })
              .select(SAVED_VOUCHER_COLUMNS)
              .single(),
            });
            if (voucherError) throw voucherError;
            if (!ins?.id) throw new Error("Supplier payment voucher insert failed");
            voucherNumber = usedNumber;
            createdSupplierVoucherIds.push(ins.id);
            savedVoucherRows.push(ins as SupplierVoucherCacheRow);
            if (postLedger) {
              try {
                await recordSupplierPaymentJournalEntry(
                  ins.id,
                  organizationId,
                  processed.cashApplied,
                  processed.discountApplied,
                  paymentMethod,
                  format(voucherDate, "yyyy-MM-dd"),
                  voucherDescription,
                  supabase
                );
              } catch (glErr) {
                for (const vid of createdSupplierVoucherIds) {
                  await deleteJournalEntryByReference(organizationId, "SupplierPayment", vid, supabase);
                  await rollbackStep("supplier-payment:voucher", () => supabase.from("voucher_entries").delete().eq("id", vid), { organizationId: organizationId, recordId: vid });
                }
                createdSupplierVoucherIds.length = 0;
                throw glErr;
              }
            }
          }
        } catch (loopErr) {
          // Vouchers that were saved before a later insert failed stay; keep their bills in step.
          if (createdSupplierVoucherIds.length > 0) {
            await syncPurchaseBillPaymentsFromVouchersBatch(billIds, organizationId, supabase);
          }
          throw loopErr;
        }
        await syncPurchaseBillPaymentsFromVouchersBatch(billIds, organizationId, supabase);
      } else {
        const obDescription = finalDescription + discountSuffix;
        const { data: ins, error } = await insertVoucherRetryingNumber(supabase, {
          type: "payment",
          date: paymentDateYmd,
          baseNumber: voucherNumber,
          write: (base) => supabase
          .from("voucher_entries")
          .insert({
            organization_id: organizationId,
            voucher_number: base,
            voucher_type: "payment",
            voucher_date: format(voucherDate, "yyyy-MM-dd"),
            reference_type: "supplier",
            reference_id: referenceId,
            description: obDescription,
            total_amount: paymentAmount,
            discount_amount: discountValue,
            discount_reason: discountValue > 0 ? discountReason.trim() || null : null,
            payment_method: paymentMethod,
            created_by: user?.id ?? null,
          })
          .select(SAVED_VOUCHER_COLUMNS)
          .single(),
        });
        if (error) throw error;
        if (ins?.id) savedVoucherRows.push(ins as SupplierVoucherCacheRow);
        if (postLedger && ins?.id) {
          try {
            await recordSupplierPaymentJournalEntry(
              ins.id,
              organizationId,
              paymentAmount,
              discountValue,
              paymentMethod,
              format(voucherDate, "yyyy-MM-dd"),
              obDescription,
              supabase
            );
          } catch (glErr) {
            await deleteJournalEntryByReference(organizationId, "SupplierPayment", ins.id, supabase);
            await rollbackStep("supplier-payment:voucher", () => supabase.from("voucher_entries").delete().eq("id", ins.id), { organizationId: organizationId, recordId: ins.id });
            throw glErr;
          }
        }
      }
      return { savedVoucherRows, advanceAdjusted };
      } finally {
        savingRef.current = false;
      }
    },
    onSuccess: ({ savedVoucherRows, advanceAdjusted }) => {
      if (advanceAdjusted > 0 && (savedVoucherRows?.length ?? 0) === 0) {
        toast.success(`Advance ₹${advanceAdjusted.toFixed(2)} adjusted against the selected bills`);
      } else if (advanceAdjusted > 0) {
        toast.success(`Advance ₹${advanceAdjusted.toFixed(2)} adjusted and payment recorded`);
      } else {
        toast.success("Payment recorded successfully");
      }
      if (organizationId) prependVouchersToCache(queryClient, organizationId, savedVoucherRows ?? []);
      void queryClient.invalidateQueries({ queryKey: ["supplier-advances", organizationId] });
      // Purchase dashboard (open or closed), supplier dues, ledger, payment list; pings other tabs.
      invalidateSupplierPaymentQueries(queryClient, organizationId);
      resetForm();
    },
    onError: (error: any) => {
      toast.error(`Failed to record payment: ${error.message}`);
      // An advance part may already be saved before a later step failed.
      invalidateSupplierPaymentQueries(queryClient, organizationId);
      void queryClient.invalidateQueries({ queryKey: ["supplier-advances", organizationId] });
    },
  });

  const handleBulkDeletePayments = async () => {
    if (bulkDeleting || !paymentDelete.canDelete) return;
    const selected = supplierPayments.filter((v) => selectedPaymentIds.includes(v.id));
    if (selected.length === 0) return;

    setBulkDeleting(true);
    const succeededIds: string[] = [];
    const failures: string[] = [];
    try {
      for (const voucher of selected) {
        try {
          await paymentDelete.deleteOne(voucher);
          succeededIds.push(voucher.id);
        } catch {
          failures.push(String(voucher.voucher_number || voucher.id));
        }
      }
      setSelectedPaymentIds((prev) => prev.filter((id) => !succeededIds.includes(id)));
      if (failures.length === 0) {
        toast.success(`Deleted ${succeededIds.length} payment(s).`);
        setBulkDeleteOpen(false);
      } else if (succeededIds.length === 0) {
        toast.error(`Failed to delete all ${failures.length} payment(s).`);
      } else {
        toast.error(
          `Deleted ${succeededIds.length} of ${selected.length}. Failed: ${failures.join(", ")}`,
        );
        setBulkDeleteOpen(false);
      }
    } finally {
      invalidateSupplierPaymentQueries(queryClient, organizationId);
      setBulkDeleting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createVoucher.mutate();
  };

  // Computed supplier payments for the table
  const allSupplierPayments = vouchers?.filter((v) => v.reference_type === "supplier" && (v.voucher_type === "payment" || v.voucher_type === "PAYMENT")) || [];
  const supplierPayments = paymentSearchTerm
    ? allSupplierPayments.filter((v) => {
        const supplierName = supplierNameById.get(String(v.reference_id)) || "";
        return supplierName.toLowerCase().includes(paymentSearchTerm.toLowerCase()) ||
          (v.voucher_number || "").toLowerCase().includes(paymentSearchTerm.toLowerCase()) ||
          (v.description || "").toLowerCase().includes(paymentSearchTerm.toLowerCase());
      })
    : allSupplierPayments;
  const formatEntryDateTime = (value: string | null | undefined) => {
    if (!value) return "-";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : format(date, "dd/MM/yyyy, hh:mm a");
  };
  const totalPaymentPages = Math.ceil(supplierPayments.length / PAYMENTS_PER_PAGE);
  const startIdx = (paymentsPage - 1) * PAYMENTS_PER_PAGE;
  const endIdx = startIdx + PAYMENTS_PER_PAGE;
  const paginatedPayments = supplierPayments.slice(startIdx, endIdx);

  const supplierPaymentsGrandTotals = useMemo(() => {
    let cash = 0;
    let discount = 0;
    for (const v of supplierPayments) {
      cash += Number(v.total_amount || 0);
      discount += Number((v as { discount_amount?: number }).discount_amount || 0);
    }
    return { cash, discount, count: supplierPayments.length };
  }, [supplierPayments]);

  const paymentBreakdown = resolvePaymentBreakdown(amount, discountPercent, discountAmount);

  const billGridMaxHeight = useMemo(
    () =>
      resolvePaymentPickerGridHeight({
        rowCount: payableBills.length,
        compact,
        fullPage,
      }),
    [payableBills.length, compact, fullPage],
  );
  const billGridMinHeight = fullPage ? 320 : 200;

  useEffect(() => {
    if (discountPercent || discountAmount || discountReason || paymentBreakdown.discount > 0) {
      setShowDiscountOptions(true);
    }
  }, [discountPercent, discountAmount, discountReason, paymentBreakdown.discount]);

  return (
    <div className={cn(shell ? "space-y-0" : "space-y-6")}>
      <Card className={cn(shell && "border-0 shadow-none bg-transparent")}>
        <CardHeader className={cn(shell ? "px-0 pt-0 pb-2" : undefined)}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className={cn(shell && (compact ? "text-base" : "text-lg font-bold"))}>Supplier Payment (PAY)</CardTitle>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 gap-2 border-teal-200 bg-teal-50 font-semibold text-teal-800 hover:bg-teal-100 hover:text-teal-900"
              onClick={() => setHistoryWindowOpen(true)}
              title="Open the supplier payment history window"
            >
              <History className="h-4 w-4" />
              Supplier Payments
              <span className="rounded-full bg-teal-700 px-2 py-0.5 text-[12px] font-bold leading-4 text-white tabular-nums">
                {allSupplierPayments.length.toLocaleString("en-IN")}
              </span>
            </Button>
          </div>
          {!shell && (
            <CardDescription>Record payment made to suppliers - select bills or pay against opening balance</CardDescription>
          )}
        </CardHeader>
        <CardContent className={cn(shell && "px-0 pb-0")}>
          {balanceSnapshotDegraded && (
            <div className="mb-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>
                Supplier balances could not be fully computed from bills and vouchers. The list still loads; payable amounts may show as zero until data is corrected.
              </span>
            </div>
          )}
          <form onSubmit={handleSubmit} className={cn(compact ? "space-y-2.5" : "space-y-4")}>
            <div className={cn("grid grid-cols-1 md:grid-cols-2", compact ? "gap-2" : "gap-4")}>
              {/* Date */}
              <div className="space-y-2">
                <Label>Date</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className={cn("w-full justify-start text-left font-normal", !voucherDate && "text-muted-foreground")}>
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {voucherDate ? format(voucherDate, "dd MMM yyyy") : <span>Pick a date</span>}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0">
                    <Calendar mode="single" selected={voucherDate} onSelect={(date) => date && setVoucherDate(date)} initialFocus />
                  </PopoverContent>
                </Popover>
              </div>

              {/* Supplier Search */}
              <div className="space-y-2">
                <Label>Supplier</Label>
                <Popover open={supplierSearchOpen} onOpenChange={setSupplierSearchOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" aria-expanded={supplierSearchOpen} className="w-full justify-between font-normal">
                      <span className="flex min-w-0 flex-1 items-center gap-2 truncate text-left">
                      {referenceId ? (() => {
                        const withBal = suppliersWithBalance?.find((s) => s.id === referenceId);
                        const name = withBal?.supplier_name || supplierNameById.get(referenceId);
                        return name ? (
                          <>
                            <span className="truncate">{name}</span>
                            {withBal?.outstandingBalance !== undefined && (
                              <Badge variant="destructive" className="shrink-0 tabular-nums">₹{(withBal.outstandingBalance || 0).toFixed(2)}</Badge>
                            )}
                          </>
                        ) : "Select supplier";
                      })() : "Select supplier..."}
                      </span>
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    className="z-[200] w-[var(--radix-popover-trigger-width)] min-w-[var(--radix-popover-trigger-width)] max-w-[min(calc(100vw-2rem),42rem)] p-0"
                    align="start"
                    sideOffset={4}
                  >
                    <Command shouldFilter={false}>
                      <CommandInput placeholder="Search suppliers (master or bill name)..." value={supplierSearchTerm} onValueChange={setSupplierSearchTerm} />
                      <CommandList className="max-h-[min(50vh,360px)]">
                        <CommandEmpty>No supplier found.</CommandEmpty>
                        <CommandGroup heading="Suppliers with Balance">
                          {suppliersWithBalance
                            ?.filter((s) =>
                              s.supplier_name
                                .toLowerCase()
                                .includes(supplierSearchTerm.trim().toLowerCase()),
                            )
                            .map((supplier) => (
                            <CommandItem
                              key={supplier.id}
                              value={`bal-${supplier.id}`}
                              className="flex items-center gap-2 py-2"
                              onSelect={() => {
                              setReferenceId(supplier.id); setIsAdvancePayment(false); setSelectedAdvanceIds([]);
                              setSelectedSupplierBillIds([]);
                              setAmount("");
                              setSupplierSearchOpen(false);
                              setSupplierSearchTerm("");
                            }}>
                              <Check className={cn("h-4 w-4 shrink-0", referenceId === supplier.id ? "opacity-100" : "opacity-0")} />
                              <span className="min-w-0 flex-1 text-left leading-snug">{supplier.supplier_name}</span>
                              <Badge variant="destructive" className="shrink-0 tabular-nums whitespace-nowrap">₹{(supplier.outstandingBalance || 0).toFixed(2)}</Badge>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                        {billNameMatches.filter(
                          (m) =>
                            !suppliersWithBalance?.some((sw) => sw.id === m.id) &&
                            !searchedSuppliers.some((s) => s.id === m.id),
                        ).length > 0 && (
                          <CommandGroup heading="Matched from bill name">
                            {billNameMatches
                              .filter(
                                (m) =>
                                  !suppliersWithBalance?.some((sw) => sw.id === m.id) &&
                                  !searchedSuppliers.some((s) => s.id === m.id),
                              )
                              .map((supplier) => (
                                <CommandItem
                                  key={`alias-${supplier.id}`}
                                  value={`alias-${supplier.id}`}
                                  className="flex items-center gap-2 py-2"
                                  onSelect={() => {
                                    setReferenceId(supplier.id); setIsAdvancePayment(false); setSelectedAdvanceIds([]);
                                    setSelectedSupplierBillIds([]);
                                    setAmount("");
                                    setSupplierSearchOpen(false);
                                    setSupplierSearchTerm("");
                                  }}
                                >
                                  <Check className={cn("h-4 w-4 shrink-0", referenceId === supplier.id ? "opacity-100" : "opacity-0")} />
                                  <span className="min-w-0 flex-1 text-left leading-snug">
                                    {supplier.supplier_name}
                                    {supplier.billedAs && supplier.billedAs !== supplier.supplier_name && (
                                      <span className="block text-[11px] text-muted-foreground">
                                        billed as {supplier.billedAs}
                                      </span>
                                    )}
                                  </span>
                                </CommandItem>
                              ))}
                          </CommandGroup>
                        )}
                        <CommandGroup heading="All Suppliers">
                          {searchedSuppliers
                            .filter((s) => !suppliersWithBalance?.some((sw) => sw.id === s.id))
                            .map((supplier) => (
                            <CommandItem
                              key={supplier.id}
                              value={`all-${supplier.id}`}
                              className="flex items-center gap-2 py-2"
                              onSelect={() => {
                              setReferenceId(supplier.id); setIsAdvancePayment(false); setSelectedAdvanceIds([]);
                              setSelectedSupplierBillIds([]);
                              setAmount("");
                              setSupplierSearchOpen(false);
                              setSupplierSearchTerm("");
                            }}>
                              <Check className={cn("h-4 w-4 shrink-0", referenceId === supplier.id ? "opacity-100" : "opacity-0")} />
                              <span className="min-w-0 flex-1 text-left leading-snug">{supplier.supplier_name}</span>
                            </CommandItem>
                          ))}
                        </CommandGroup>

                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>
            </div>

            {/* Bill Selection */}
            {referenceId && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <Label className={cn(compact ? "text-xs font-medium" : "text-sm font-semibold")}>
                      Select Bills (Optional)
                    </Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Same open bills as Purchase Dashboard (Not Paid / Partial), including older bills.
                    </p>
                  </div>
                  {selectedSupplierBillIds.length > 0 && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => { setSelectedSupplierBillIds([]); setAmount(""); }}>
                      <X className="h-4 w-4 mr-1" /> Clear Selection
                    </Button>
                  )}
                </div>
                {payableBills.length > 0 ? (
                  <div
                    className="border rounded-lg overflow-y-auto overflow-x-auto bg-white dark:bg-background"
                    style={
                      billGridMaxHeight
                        ? { maxHeight: billGridMaxHeight, minHeight: billGridMinHeight }
                        : { minHeight: billGridMinHeight }
                    }
                  >
                    <Table className={cn(shell && (compact ? "text-sm [&_td]:py-1.5" : "text-sm [&_td]:py-2"))}>
                      <TableHeader className="sticky top-0 z-10">
                        <TableRow className="bg-slate-800 hover:bg-slate-800 border-none [&_th]:text-[11px] [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-white">
                          <TableHead className="w-[50px]">Select</TableHead>
                          <TableHead>Bill No</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead className="text-center w-[4.5rem]">Days</TableHead>
                          <TableHead className="text-right">Bill Amt</TableHead>
                          <TableHead className="text-right">Paid</TableHead>
                          {cnCreditPool > 0 && <TableHead className="text-right">CN Offset</TableHead>}
                          <TableHead className="text-right">Payable</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {payableBills.map((bill) => {
                          const netAmount = Number(bill.net_amount || 0);
                          const paidAmount = Math.max(
                            Number(bill.paid_amount || 0),
                            Number(safeMapGet<number>(voucherPaidByBill, bill.id) || 0),
                          );
                          const breakdown = safeMapGet<SupplierBillOutstandingBreakdown>(billOutstandingMap, bill.id);
                          const cnOffset = breakdown?.creditAllocated ?? 0;
                          const netPayable = breakdown?.rawOutstanding ?? getSupplierBillRawOutstanding(bill, voucherPaidByBill);
                          const isSelected = selectedSupplierBillIds.includes(bill.id);
                          const billDate = bill.bill_date ? new Date(bill.bill_date) : null;
                          const billDateText = billDate && !Number.isNaN(billDate.getTime()) ? format(billDate, "dd/MM/yyyy") : "-";
                          const pendingDays = billDate && !Number.isNaN(billDate.getTime())
                            ? Math.max(0, differenceInDays(voucherDate, billDate))
                            : null;
                          return (
                            <TableRow key={bill.id} className={cn("cursor-pointer transition-colors", isSelected && "bg-primary/5")}
                              onClick={() => {
                                if (isSelected) setSelectedSupplierBillIds(prev => prev.filter(id => id !== bill.id));
                                else setSelectedSupplierBillIds(prev => [...prev, bill.id]);
                              }}>
                              <TableCell>
                                <div onClick={(e) => e.stopPropagation()}>
                                  <Checkbox checked={isSelected} onCheckedChange={(checked) => {
                                    if (checked === true) setSelectedSupplierBillIds(prev => [...prev, bill.id]);
                                    else setSelectedSupplierBillIds(prev => prev.filter(id => id !== bill.id));
                                  }} />
                                </div>
                              </TableCell>
                              <TableCell className={paymentPickerRefClass}>{bill.supplier_invoice_no || bill.software_bill_no || bill.id.slice(0, 8)}</TableCell>
                              <TableCell>{billDateText}</TableCell>
                              <TableCell
                                className={cn(
                                  paymentPickerDaysClass,
                                  pendingDays === null
                                    ? "text-muted-foreground"
                                    : pendingDays > 30
                                      ? "text-destructive"
                                      : pendingDays > 7
                                        ? "text-amber-600 dark:text-amber-400"
                                        : "text-muted-foreground",
                                )}
                              >
                                {pendingDays !== null ? `${pendingDays}d` : "—"}
                              </TableCell>
                              <TableCell className={cn("text-right", paymentPickerAmountClass)}>₹{netAmount.toFixed(2)}</TableCell>
                              <TableCell className="text-right text-muted-foreground">₹{paidAmount.toFixed(2)}</TableCell>
                              {cnCreditPool > 0 && (
                                <TableCell className="text-right text-emerald-600 dark:text-emerald-400">
                                  {cnOffset > 0 ? `-₹${cnOffset.toFixed(2)}` : "—"}
                                </TableCell>
                              )}
                              <TableCell className={cn("text-right text-rose-600 dark:text-rose-400", paymentPickerAmountClass)}>₹{netPayable.toFixed(2)}</TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                ) : supplierBills && supplierBills.length > 0 ? (
                  <div className="border rounded-lg p-4 text-center text-muted-foreground bg-muted/30">
                    {lifetimePayable < -SUPPLIER_MIN_PENDING_RUPEE
                      ? "All bills are covered by credit / overpayment — no cash payment needed"
                      : "Pending bill amounts are fully offset by supplier credit notes"}
                  </div>
                ) : (
                  <div className="border rounded-lg p-4 text-center text-muted-foreground bg-muted/30">No outstanding bills found for this supplier</div>
                )}
                {advanceEntries.length > 0 && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                        Advance balance: ₹{advanceTotalAvailable.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {selectedSupplierBillIds.length > 0
                          ? "Tick an advance to adjust it against the selected bills (oldest bill first)."
                          : "Select bills above, then tick an advance to adjust it."}
                      </div>
                    </div>
                    <Table className="text-sm [&_td]:py-1.5">
                      <TableHeader>
                        <TableRow className="[&_th]:h-8 [&_th]:text-[11px] [&_th]:uppercase">
                          <TableHead className="w-[50px]">Use</TableHead>
                          <TableHead>Advance No</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead>Mode</TableHead>
                          <TableHead className="text-right">Paid</TableHead>
                          <TableHead className="text-right">Available</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {advanceEntries.map((adv) => {
                          const checked = selectedAdvanceIds.includes(adv.voucherId);
                          const toggle = (on: boolean) =>
                            setSelectedAdvanceIds((prev) =>
                              on ? [...prev, adv.voucherId] : prev.filter((id) => id !== adv.voucherId),
                            );
                          const usedHere = roundMoney(
                            advancePlan.filter((p) => p.voucherId === adv.voucherId).reduce((s, p) => s + p.amount, 0),
                          );
                          return (
                            <TableRow
                              key={adv.voucherId}
                              className={cn("cursor-pointer", checked && "bg-emerald-100/60 dark:bg-emerald-900/30")}
                              onClick={() => toggle(!checked)}
                            >
                              <TableCell>
                                <div onClick={(e) => e.stopPropagation()}>
                                  <Checkbox checked={checked} onCheckedChange={(c) => toggle(c === true)} />
                                </div>
                              </TableCell>
                              <TableCell className={paymentPickerRefClass}>{adv.voucherNumber}</TableCell>
                              <TableCell>
                                {adv.voucherDate ? format(new Date(`${adv.voucherDate}T12:00:00`), "dd/MM/yyyy") : "-"}
                              </TableCell>
                              <TableCell className="capitalize text-muted-foreground">
                                {(adv.paymentMethod || "cash").replace(/_/g, " ")}
                              </TableCell>
                              <TableCell className="text-right text-muted-foreground">₹{adv.amount.toFixed(2)}</TableCell>
                              <TableCell className="text-right font-semibold text-emerald-700 dark:text-emerald-400">
                                ₹{adv.available.toFixed(2)}
                                {usedHere > 0 && (
                                  <span className="block text-[11px] font-normal text-muted-foreground">
                                    using ₹{usedHere.toFixed(2)}
                                  </span>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
                {selectedSupplierBillIds.length === 0 && (
                  <label className="flex items-start gap-2 rounded-lg border border-dashed p-3 text-sm cursor-pointer">
                    <Checkbox
                      checked={isAdvancePayment}
                      onCheckedChange={(c) => setIsAdvancePayment(c === true)}
                      className="mt-0.5"
                    />
                    <span>
                      <span className="font-medium">Advance payment (bill not received yet)</span>
                      <span className="block text-xs text-muted-foreground">
                        Saved as advance to this supplier. When the purchase bill comes, select the bill here and tick
                        this advance to adjust it.
                      </span>
                    </span>
                  </label>
                )}
                <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                  <div className="text-sm">
                    {selectedSupplierBillIds.length > 0 ? (
                      <div className="space-y-0.5">
                        <div className="font-medium">
                          {selectedSupplierBillIds.length} bill(s) selected • Subtotal: <span className="text-primary font-bold">
                            ₹{getSelectedRawSubtotal().toFixed(2)}
                          </span>
                        </div>
                        {advanceAppliedTotal > 0 && (
                          <div className="text-emerald-700 dark:text-emerald-400 font-medium">
                            Advance adjusted: −₹{advanceAppliedTotal.toFixed(2)}
                          </div>
                        )}
                        {getSelectedCreditApplied() > 0 && (
                          <div className="text-emerald-700 dark:text-emerald-400">
                            Unused supplier credit (not deducted from this payment): ₹{getSelectedCreditApplied().toFixed(2)}
                          </div>
                        )}
                        <div className="font-semibold text-foreground">
                          {advanceAppliedTotal > 0 ? "Balance to pay" : "Grand Total"}: ₹
                          {Math.max(0, getSelectedPayableTotal() - advanceAppliedTotal).toFixed(2)}
                        </div>
                      </div>
                    ) : (
                      <span className="text-muted-foreground flex items-center gap-1"><AlertCircle className="h-4 w-4" /> {isAdvancePayment ? "No bills selected = Advance payment to supplier" : "No bills selected = Opening Balance payment (only when payable balance > 0)"}</span>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Payment Method</Label>
                  <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                    <SelectTrigger><SelectValue placeholder="Select method" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cash">Cash</SelectItem>
                      <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                      <SelectItem value="cheque">Cheque</SelectItem>
                      <SelectItem value="upi">UPI</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>
                    {selectedSupplierBillIds.length > 0 ? "Settlement Amount" : "Amount"}
                    {selectedSupplierBillIds.length > 0 && (
                      <span className="text-xs text-muted-foreground"> (Auto-filled)</span>
                    )}
                  </Label>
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
                        selectedSupplierBillIds.length > 0
                          ? roundToRupee(Math.max(0, getSelectedPayableTotal() - advanceAppliedTotal))
                          : Infinity;
                      setAmount(Math.min(entered, maxAllowed).toFixed(2));
                    }}
                    required={advanceAppliedTotal <= 0}
                    className="no-uppercase"
                  />
                  {advanceAppliedTotal > 0 && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">
                      ₹{advanceAppliedTotal.toFixed(2)} comes from advance. Enter only the extra cash/bank paid now, or 0.
                    </p>
                  )}
                  {selectedSupplierBillIds.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Total against selected bill(s). Use &quot;Discount&quot; below if applying settlement discount.
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 dark:bg-slate-900/50 dark:border-slate-700 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowDiscountOptions((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-slate-100/80 dark:hover:bg-slate-800/50 transition-colors"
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
                <div className="px-3 pb-3 pt-1 space-y-4 border-t border-slate-200 dark:border-slate-700">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                  <div className="space-y-2">
                    <Label>Discount %</Label>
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
                        const pct = Math.min(100, Math.max(0, Number(raw) || 0));
                        setDiscountPercent(String(pct));
                      }}
                      className="no-uppercase"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Discount Amount (₹)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="Auto from %"
                      value={discountAmount}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setDiscountPercent("");
                        if (raw === "") {
                          setDiscountAmount("");
                          return;
                        }
                        setDiscountAmount(roundToRupee(raw).toFixed(2));
                      }}
                      className="no-uppercase"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>
                      Discount Reason
                      {paymentBreakdown.discount > 0 && <span className="text-red-500"> *</span>}
                    </Label>
                    <Input
                      placeholder="e.g., Early payment"
                      value={discountReason}
                      onChange={(e) => setDiscountReason(e.target.value)}
                      className="no-uppercase"
                    />
                  </div>
                </div>
                {paymentBreakdown.settlement > 0 && (
                  <div className="p-3 bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-md space-y-1.5">
                    <div className="flex justify-between items-center text-sm">
                      <span>Settlement (bill total):</span>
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
                    <Separator className="my-2" />
                    <div className="flex justify-between items-center text-base font-bold text-green-700 dark:text-green-400">
                      <span>Cash to pay:</span>
                      <span>
                        ₹{paymentBreakdown.cash.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>
                )}
                </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {paymentMethod === "cheque" && (
                <>
                  <div className="space-y-2">
                    <Label>Cheque Number</Label>
                    <Input placeholder="Enter cheque number" value={chequeNumber} onChange={(e) => setChequeNumber(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>Cheque Date</Label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className={cn("w-full justify-start text-left font-normal", !chequeDate && "text-muted-foreground")}>
                          <CalendarIcon className="mr-2 h-4 w-4" />
                          {chequeDate ? format(chequeDate, "dd MMM yyyy") : <span>Pick date</span>}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0">
                        <Calendar mode="single" selected={chequeDate} onSelect={setChequeDate} initialFocus />
                      </PopoverContent>
                    </Popover>
                  </div>
                </>
              )}

              {(paymentMethod === "bank_transfer" || paymentMethod === "upi") && (
                <div className="space-y-2">
                  <Label>Transaction Number</Label>
                  <Input placeholder="Enter UTR / Reference ID" value={transactionId} onChange={(e) => setTransactionId(e.target.value)} />
                </div>
              )}

              <div className="space-y-2 md:col-span-2">
                <Label>Description</Label>
                <Textarea placeholder="Payment description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
            </div>

            <div className={cn("flex gap-2", paymentSubmitFooterClass(fullPage))}>
              <Button
                type="submit"
                className="w-full md:w-auto"
                disabled={
                  createVoucher.isPending ||
                  savingRef.current ||
                  (referenceId &&
                    lifetimePayable <= SUPPLIER_MIN_PENDING_RUPEE &&
                    listedBillPendingTotal < SUPPLIER_MIN_PENDING_RUPEE &&
                    selectedSupplierBillIds.length === 0 &&
                    !isAdvancePayment)
                }
              >
                <Plus className="mr-2 h-4 w-4" />
                {createVoucher.isPending
                  ? "Recording..."
                  : advanceAppliedTotal > 0 && paymentBreakdown.settlement <= 0
                    ? "Adjust Advance"
                    : advanceAppliedTotal > 0
                      ? "Adjust Advance + Record Payment"
                      : isAdvancePayment && selectedSupplierBillIds.length === 0
                        ? "Record Advance"
                        : "Record Payment"}
              </Button>
              {paymentMethod === "cheque" && paymentBreakdown.cash > 0 && referenceId && (
                <Button type="button" variant="outline" onClick={() => setShowChequePrintDialog(true)}>
                  <Printer className="mr-2 h-4 w-4" /> Print Cheque
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      {!shell && (
      <AccountsHistoryPanel
        title="Recent Supplier Payments"
        searchPlaceholder="Search by supplier name, voucher no, or description..."
        searchValue={paymentSearchTerm}
        onSearchChange={(v) => { setPaymentSearchTerm(v); setPaymentsPage(1); }}
        toolbar={
          isAdmin && paymentDelete.canDelete && selectedPaymentIds.length > 0 ? (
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
                  <AlertDialogTitle>Delete Selected Payments?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will move {selectedPaymentIds.length} payment(s) to the Recycle Bin, put their bills back to
                    pending, raise the supplier balance and remove their day book entries.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={bulkDeleting}>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    disabled={bulkDeleting}
                    onClick={(e) => {
                      e.preventDefault();
                      void handleBulkDeletePayments();
                    }}
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  >
                    {bulkDeleting ? "Deleting…" : "Delete All"}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : undefined
        }
        actions={
          <AccountsExportButtons
            rows={supplierPayments}
            fileBase="Supplier_Payments"
            sheetName="Supplier Payments"
            title="Supplier Payments"
            columns={[
              { header: "Voucher No", width: 1.1, value: (v) => v.voucher_number || "" },
              {
                header: "Date",
                width: 0.9,
                value: (v) => (v.voucher_date ? format(new Date(v.voucher_date), "dd/MM/yyyy") : ""),
              },
              { header: "Entry Date & Time", width: 1.3, value: (v) => formatEntryDateTime(v.created_at) },
              {
                header: "Supplier",
                width: 1.4,
                value: (v) =>
                  supplierNameById.get(String(v.reference_id)) ||
                  v.description?.match(/Supplier:\s*([^|]+)/i)?.[1]?.trim() ||
                  "",
              },
              { header: "Cash Paid", width: 0.9, align: "right", value: (v) => Number(v.total_amount || 0).toFixed(2) },
              {
                header: "Discount",
                width: 0.8,
                align: "right",
                value: (v) => Number((v as { discount_amount?: number }).discount_amount || 0).toFixed(2),
              },
              { header: "Method", width: 0.8, value: (v) => v.payment_method || "" },
              { header: "Description", width: 1.8, value: (v) => v.description || "" },
            ]}
          />
        }
        footer={
          totalPaymentPages > 1 ? (
            <>
              <p className="text-muted-foreground">Showing {startIdx + 1}-{Math.min(endIdx, supplierPayments.length)} of {supplierPayments.length} payments</p>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setPaymentsPage(p => Math.max(1, p - 1))} disabled={paymentsPage === 1}>
                  <ChevronLeft className="h-4 w-4 mr-1" /> Previous
                </Button>
                <span className="font-medium px-2">Page {paymentsPage} of {totalPaymentPages}</span>
                <Button variant="outline" size="sm" onClick={() => setPaymentsPage(p => Math.min(totalPaymentPages, p + 1))} disabled={paymentsPage === totalPaymentPages}>
                  Next <ChevronRight className="h-4 w-4 ml-1" />
                </Button>
              </div>
            </>
          ) : undefined
        }
      >
          <Table className={accountsHistoryTableClass}>
            <TableHeader className="!static">
              <TableRow>
                {isAdmin && <TableHead className={cn(accountsHistoryThClass, "w-10")}></TableHead>}
                <TableHead className={accountsHistoryThClass}>Voucher No</TableHead>
                <TableHead className={accountsHistoryThClass}>Date</TableHead>
                <TableHead className={accountsHistoryThClass}>Entry Date &amp; Time</TableHead>
                <TableHead className={accountsHistoryThClass}>Supplier</TableHead>
                <TableHead className={cn(accountsHistoryThClass, "text-right")}>Cash Paid</TableHead>
                <TableHead className={cn(accountsHistoryThClass, "text-right")}>Discount</TableHead>
                <TableHead className={accountsHistoryThClass}>Method</TableHead>
                <TableHead className={accountsHistoryThClass}>Description</TableHead>
                {isAdmin && <TableHead className={cn(accountsHistoryThClass, "text-right")}>Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedPayments.map((voucher) => {
                const supplierName =
                  supplierNameById.get(String(voucher.reference_id)) ||
                  voucher.description?.match(/Supplier:\s*([^|]+)/i)?.[1]?.trim() ||
                  "-";
                const isSelected = selectedPaymentIds.includes(voucher.id);
                return (
                  <TableRow key={voucher.id} className={cn("hover:bg-accent/50", isSelected && "bg-primary/10")}>
                    {isAdmin && (
                      <TableCell>
                        <Checkbox checked={isSelected} onCheckedChange={(checked) => {
                          if (checked) setSelectedPaymentIds([...selectedPaymentIds, voucher.id]);
                          else setSelectedPaymentIds(selectedPaymentIds.filter((id) => id !== voucher.id));
                        }} />
                      </TableCell>
                    )}
                    <TableCell className="font-medium">{voucher.voucher_number}</TableCell>
                    <TableCell>{format(new Date(voucher.voucher_date), "dd/MM/yyyy")}</TableCell>
                    <TableCell>{formatEntryDateTime(voucher.created_at)}</TableCell>
                    <TableCell>{supplierName}</TableCell>
                    <TableCell className="tabular-nums text-right">
                      ₹{Number(voucher.total_amount || 0).toFixed(2)}
                    </TableCell>
                    <TableCell className="tabular-nums text-right text-amber-700 dark:text-amber-400">
                      {Number((voucher as { discount_amount?: number }).discount_amount || 0) > 0
                        ? `₹${Number((voucher as { discount_amount?: number }).discount_amount).toFixed(2)}`
                        : "—"}
                    </TableCell>
                    <TableCell className="uppercase text-xs">{voucher.payment_method || "-"}</TableCell>
                    <TableCell className="max-w-xs truncate">{voucher.description}</TableCell>
                    {isAdmin && (
                      <TableCell>
                        <div className="flex items-center gap-1">
                          {voucher.description?.includes("Bill") && (
                            <Button variant="ghost" size="icon" title="Linked to Bill" className="text-primary">
                              <Link2 className="h-4 w-4" />
                            </Button>
                          )}
                          <Button variant="ghost" size="icon" title="Edit Payment" onClick={() => onEditPayment?.(voucher)}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" title="Print" onClick={() => window.print()}>
                            <Printer className="h-4 w-4" />
                          </Button>
                          {paymentDelete.canDelete && (
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Delete Payment"
                              className="text-destructive hover:text-destructive"
                              onClick={() => paymentDelete.requestDelete(voucher)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
      </AccountsHistoryPanel>
      )}

      {paymentDelete.dialog}

      {historyWindowOpen && (
        <SupplierPaymentHistoryWindow
          open={historyWindowOpen}
          onOpenChange={setHistoryWindowOpen}
          organizationId={organizationId}
          vouchers={vouchers}
          onEditPayment={onEditPayment}
        />
      )}

      <ChequePrintDialog
        open={showChequePrintDialog}
        onOpenChange={setShowChequePrintDialog}
        payeeName={supplierNameById.get(referenceId) || ""}
        amount={paymentBreakdown.cash || 0}
        chequeDate={chequeDate || new Date()}
        chequeNumber={chequeNumber}
      />
    </div>
  );
}
