import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { generateVoucherNumber, insertVoucherRetryingNumber } from "@/utils/voucherNumberRetry";
import { useCallback, useState, useEffect, useRef, useMemo } from "react";
import { getAccountingEngineSettingsRow } from "@/lib/data/orgSettings";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarIcon, Printer, Check, ChevronsUpDown, ChevronDown, AlertCircle, Pencil, Trash2, ChevronLeft, ChevronRight, History, Link2, TrendingDown, Search, Zap, ArrowUpDown, Banknote, Building2, FileText, Smartphone } from "lucide-react";
import {
  PAY_TONE,
  PayAgeChip,
  PayAgeLegend,
  PayKpi,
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
import type { PaymentMethodOption } from "@/components/mobile/MobilePaymentMethodPickerSheet";

/** Modes a supplier payment can be made in (same four as before the redesign). */
const SUPPLIER_PAYMENT_METHODS: PaymentMethodOption[] = [
  { value: "cash", label: "Cash", icon: Banknote, accentClass: "" },
  { value: "upi", label: "UPI", icon: Smartphone, accentClass: "" },
  { value: "cheque", label: "Cheque", icon: FileText, accentClass: "" },
  { value: "bank_transfer", label: "Bank Transfer", icon: Building2, accentClass: "" },
];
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
import { resolvePaymentPickerGridHeight, resolvePaymentTabLayout } from "@/utils/paymentTabLayout";
import { AccountsExportButtons } from "@/components/accounts/AccountsExportButtons";
import { AccountsHistoryPanel } from "@/components/accounts/AccountsHistoryPanel";
import {
  accountsHistoryTableClass,
  accountsHistoryThClass,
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
import { SupplierCnOffsetDialog } from "@/components/accounts/SupplierCnOffsetDialog";
import { explainSupplierCnOffset, fetchSupplierCnNotes } from "@/utils/supplierCnOffsetDetails";
import { applySupplierCnsToBills, planSupplierCnAllocation } from "@/utils/supplierCnAdjust";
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

/** Screens that show purchase returns / CN credit, refreshed after a CN is adjusted here. */
const SUPPLIER_CN_QUERY_KEYS = [
  "supplier-adjusted-outstanding-credit",
  "purchase-returns",
  "purchase-return-linked-bills",
  "purchase-return-bill-adjusts",
  "unpaid-supplier-bills",
  "floating-supplier-ledger",
];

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
  const [billSearch, setBillSearch] = useState("");
  const [billSortNewest, setBillSortNewest] = useState(false);
  const [autoFillAmount, setAutoFillAmount] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  usePaySaveShortcut(formRef);
  useEffect(() => {
    setBillSearch("");
    setAutoFillAmount("");
  }, [referenceId]);
  /** Amount from "Auto-fill oldest first": used once instead of the full total of the ticked bills. */
  const autoFillTargetRef = useRef<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [chequeNumber, setChequeNumber] = useState("");
  const [chequeDate, setChequeDate] = useState<Date | undefined>(undefined);
  const [transactionId, setTransactionId] = useState("");
  /** Payment with no bill picked is an advance (money before the purchase bill). */
  const [isAdvancePayment, setIsAdvancePayment] = useState(false);
  /** Advance payments ticked to adjust against the selected bills. */
  const [selectedAdvanceIds, setSelectedAdvanceIds] = useState<string[]>([]);
  /** Purchase return credit notes ticked to adjust against the selected bills. */
  const [selectedCnKeys, setSelectedCnKeys] = useState<string[]>([]);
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
          const paymentRows = await fetchInIdBatches<{ reference_id: string | null; total_amount: number | null; discount_amount: number | null }>(slice, (ids) =>
            supabase
              .from("voucher_entries")
              .select("reference_id, total_amount, discount_amount")
              .eq("organization_id", organizationId)
              .eq("reference_type", "supplier")
              .eq("voucher_type", "payment")
              .is("deleted_at", null)
              .in("reference_id", ids)
              .order("id"),
          );

          for (const row of paymentRows) {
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

  // Which returns / credit notes make up the CN offset (details window only). The key starts
  // with "supplier-adjusted-outstanding-credit" so adjusting a CN refreshes it as well.
  const { data: cnNotes = [], isLoading: cnNotesLoading } = useQuery({
    queryKey: ["supplier-adjusted-outstanding-credit", organizationId, referenceId, "notes", cnCreditPool],
    queryFn: () => fetchSupplierCnNotes(supabase, organizationId, referenceId),
    enabled: !!organizationId && !!referenceId && tabActive && cnCreditPool > 0,
  });
  /** null = closed, "" = all credit notes of the supplier, else the bill id. */
  const [cnDetailsFor, setCnDetailsFor] = useState<string | null>(null);
  const cnDetails = useMemo(() => {
    const bills = (supplierBills ?? [])
      .map((b) => {
        const breakdown = safeMapGet<SupplierBillOutstandingBreakdown>(billOutstandingMap, b.id);
        return {
          id: b.id as string,
          ref: b.supplier_invoice_no || b.software_bill_no || b.id.slice(0, 8),
          internalNo: b.supplier_invoice_no ? b.software_bill_no ?? null : null,
          pending: breakdown?.rawOutstanding ?? 0,
          offset: breakdown?.creditAllocated ?? 0,
          time: b.bill_date ? new Date(b.bill_date).getTime() : 0,
        };
      })
      .filter((b) => b.offset > 0)
      .sort((a, b) => a.time - b.time);
    const { notes, uses } = explainSupplierCnOffset(cnNotes, cnCreditPool, bills);
    const countByBill = new Map<string, number>();
    for (const u of uses) countByBill.set(u.billId, (countByBill.get(u.billId) || 0) + 1);
    return { bills, notes, uses, countByBill };
  }, [supplierBills, billOutstandingMap, cnNotes, cnCreditPool]);

  /** Pending on the listed bills after the open credit notes (what is left to pay in cash). */
  const listedBillPendingTotal = useMemo(
    () => sumSupplierBillNetPayable(billOutstandingMap),
    [billOutstandingMap],
  );
  /** Pending on the listed bills before credit notes: the same total as the Pending column. */
  const listedBillPendingBeforeCn = useMemo(() => {
    let sum = 0;
    billOutstandingMap.forEach((b) => {
      sum += b.rawOutstanding;
    });
    return roundMoney(sum);
  }, [billOutstandingMap]);
  /** Ledger balance minus what the listed bills leave after CN (opening balance, advances, older bills). */
  const balanceOutsideBills = roundMoney(lifetimePayable - listedBillPendingTotal);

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

  /** Ticked bills, oldest first: where ticked credit notes and advances go. */
  const creditTargetBills = useMemo(
    () =>
      (supplierBills ?? [])
        .filter((b) => selectedSupplierBillIds.includes(b.id))
        .sort((a, b) => String(a.bill_date || "").localeCompare(String(b.bill_date || "")))
        .map((b) => ({
          billId: b.id as string,
          billRef: (b.supplier_invoice_no || b.software_bill_no || b.id.slice(0, 8)) as string,
          pending:
            safeMapGet<SupplierBillOutstandingBreakdown>(billOutstandingMap, b.id)?.rawOutstanding ??
            getSupplierBillRawOutstanding(b, voucherPaidByBill),
        })),
    [supplierBills, selectedSupplierBillIds, billOutstandingMap, voucherPaidByBill],
  );

  /** Ticked credit notes on ticked bills (one note = one bill). Placed before the advances. */
  const cnPlan = useMemo(
    () => planSupplierCnAllocation(cnDetails.notes.filter((n) => selectedCnKeys.includes(n.key)), creditTargetBills),
    [cnDetails.notes, selectedCnKeys, creditTargetBills],
  );
  const cnByBill = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of cnPlan) m.set(p.billId, roundMoney((m.get(p.billId) || 0) + p.amount));
    return m;
  }, [cnPlan]);
  const cnAppliedTotal = useMemo(() => roundMoney(cnPlan.reduce((s, p) => s + p.amount, 0)), [cnPlan]);

  /** Ticked advances spread over what the credit notes leave: oldest advance first, oldest bill first. */
  const advancePlan = useMemo(() => {
    if (selectedAdvanceIds.length === 0 || creditTargetBills.length === 0) return [];
    const advances = advanceEntries.filter((a) => selectedAdvanceIds.includes(a.voucherId));
    return planAdvanceAllocation(
      advances,
      creditTargetBills.map((b) => ({ ...b, pending: roundMoney(b.pending - (cnByBill.get(b.billId) || 0)) })),
    );
  }, [selectedAdvanceIds, advanceEntries, creditTargetBills, cnByBill]);
  const advanceByBill = useMemo(() => advancePlanTotalsByBill(advancePlan), [advancePlan]);
  const advanceAppliedTotal = useMemo(
    () => roundMoney(advancePlan.reduce((s, p) => s + p.amount, 0)),
    [advancePlan],
  );
  /** Credit notes + advances that come off Pay now (no money is paid for these). */
  const creditAppliedTotal = roundMoney(cnAppliedTotal + advanceAppliedTotal);
  const creditOnBill = useCallback(
    (billId: string) => roundMoney((cnByBill.get(billId) || 0) + (advanceByBill.get(billId) || 0)),
    [cnByBill, advanceByBill],
  );

  // Ticked credit notes that are no longer listed (supplier changed, CN used) drop out.
  useEffect(() => {
    setSelectedCnKeys((prev) => {
      const next = prev.filter((key) => cnDetails.notes.some((n) => n.key === key && n.returnId));
      return next.length === prev.length ? prev : next;
    });
  }, [cnDetails.notes]);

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

  // Auto-fill settlement amount when bills are selected
  useEffect(() => {
    if (selectedSupplierBillIds.length > 0 && supplierBills) {
      const full = Math.max(0, getSelectedPayableTotal() - creditAppliedTotal);
      const target = autoFillTargetRef.current;
      autoFillTargetRef.current = null;
      setAmount((target != null ? Math.min(full, target) : full).toFixed(2));
    }
  }, [selectedSupplierBillIds, supplierBills, billOutstandingMap, creditAppliedTotal]);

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
    setSelectedCnKeys([]);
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

      const usingCn = cnPlan.length > 0;
      const plannedCredit = creditAppliedTotal;
      const cashPartWanted = breakdown.settlement > 0;
      const advanceOnly = isAdvancePayment && selectedSupplierBillIds.length === 0;

      // Checks for the cash part come before anything is saved.
      if (selectedCnKeys.length > cnPlan.length) {
        throw new Error(
          usingCn
            ? "A ticked CN has no bill left to go on. Tick another bill or untick the CN"
            : "Tick the bill to adjust the CN on, or untick the CN",
        );
      }
      if (!usingAdvance && !usingCn && breakdown.settlement <= 0) throw new Error("Please enter a valid settlement amount");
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
          const selectedPayable = roundMoney(getSelectedPayableTotal() - plannedCredit);
          if (selectedPayable <= SUPPLIER_MIN_PENDING_RUPEE) {
            throw new Error(
              plannedCredit > 0
                ? `Selected bills are fully covered by the ${usingCn ? (usingAdvance ? "CN and advance" : "CN") : "advance"} — set Amount to 0`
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

      const billRefById = new Map(creditTargetBills.map((b) => [b.billId, b.billRef]));
      /** Last step, after the payment is saved: put the ticked credit notes on their bills. */
      const adjustTickedCns = () => applySupplierCnsToBills(supabase, organizationId, cnPlan, billRefById);

      // 1) Advance first: move the ticked advance onto the ticked bills (no new money paid).
      let advanceAdjusted = 0;
      if (usingAdvance) {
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
        const cn = await adjustTickedCns();
        if (cn.error && cn.adjusted <= 0 && advanceAdjusted <= 0) throw cn.error;
        return { savedVoucherRows: [] as SupplierVoucherCacheRow[], advanceAdjusted, cn };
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
              creditOnBill(billId),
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
      return { savedVoucherRows, advanceAdjusted, cn: await adjustTickedCns() };
      } finally {
        savingRef.current = false;
      }
    },
    onSuccess: ({ savedVoucherRows, advanceAdjusted, cn }) => {
      const adjustedText = [
        cn.adjusted > 0 && `CN ₹${cn.adjusted.toFixed(2)}`,
        advanceAdjusted > 0 && `Advance ₹${advanceAdjusted.toFixed(2)}`,
      ].filter(Boolean).join(" and ");
      if (adjustedText && (savedVoucherRows?.length ?? 0) === 0) {
        toast.success(`${adjustedText} adjusted against the selected bills`);
      } else if (adjustedText) {
        toast.success(`${adjustedText} adjusted and payment recorded`);
      } else {
        toast.success("Payment recorded successfully");
      }
      if (cn.error) {
        toast.error(`A credit note could not be adjusted and is still pending: ${cn.error.message}`, { duration: 15000 });
      }
      if (organizationId) prependVouchersToCache(queryClient, organizationId, savedVoucherRows ?? []);
      void queryClient.invalidateQueries({ queryKey: ["supplier-advances", organizationId] });
      // Purchase dashboard (open or closed), supplier dues, ledger, payment list; pings other tabs.
      invalidateSupplierPaymentQueries(queryClient, organizationId);
      if (cn.adjusted > 0) {
        for (const key of SUPPLIER_CN_QUERY_KEYS) void queryClient.invalidateQueries({ queryKey: [key] });
      }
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
        // Credit note and advance rows (with their heading rows) are part of the same grid.
        rowCount:
          payableBills.length +
          (cnDetails.notes.length > 0 ? cnDetails.notes.length + 3 : 0) +
          (advanceEntries.length > 0 ? advanceEntries.length + 1 : 0),
        compact,
        fullPage,
      }),
    [payableBills.length, cnDetails.notes.length, advanceEntries.length, compact, fullPage],
  );
  const billGridMinHeight = fullPage ? 320 : 200;

  /** Bill grid rows: oldest first by default, filtered by the search box. */
  const allBillRows = useMemo(() => {
    const rows = payableBills.map((bill: any) => {
      const netAmount = Number(bill.net_amount || 0);
      const paidAmount = Math.max(
        Number(bill.paid_amount || 0),
        Number(safeMapGet<number>(voucherPaidByBill, bill.id) || 0),
      );
      const breakdown = safeMapGet<SupplierBillOutstandingBreakdown>(billOutstandingMap, bill.id);
      const billDate = bill.bill_date ? new Date(bill.bill_date) : null;
      const validDate = billDate && !Number.isNaN(billDate.getTime()) ? billDate : null;
      return {
        bill,
        netAmount,
        paidAmount,
        netPayable: breakdown?.rawOutstanding ?? getSupplierBillRawOutstanding(bill, voucherPaidByBill),
        time: validDate ? validDate.getTime() : 0,
        dateText: validDate ? format(validDate, "dd/MM/yy") : "-",
        pendingDays: validDate ? Math.max(0, differenceInDays(voucherDate, validDate)) : null,
      };
    });
    return rows.sort((a, b) => (billSortNewest ? b.time - a.time : a.time - b.time));
  }, [payableBills, voucherPaidByBill, billOutstandingMap, voucherDate, billSortNewest]);

  const billGridRows = useMemo(() => {
    const q = billSearch.trim().toLowerCase();
    if (!q) return allBillRows;
    return allBillRows.filter(
      (r) =>
        String(r.bill.supplier_invoice_no || "").toLowerCase().includes(q) ||
        String(r.bill.software_bill_no || "").toLowerCase().includes(q) ||
        String(Math.round(r.netPayable)).includes(q) ||
        String(Math.round(r.netAmount)).includes(q),
    );
  }, [allBillRows, billSearch]);

  const allBillsSelected =
    billGridRows.length > 0 && billGridRows.every((r) => selectedSupplierBillIds.includes(r.bill.id));

  const toggleSelectAllBills = () => {
    if (allBillsSelected) {
      const shown = new Set(billGridRows.map((r) => r.bill.id));
      setSelectedSupplierBillIds((prev) => prev.filter((id) => !shown.has(id)));
      return;
    }
    setSelectedSupplierBillIds((prev) => [
      ...prev,
      ...billGridRows.filter((r) => r.netPayable > 0 && !prev.includes(r.bill.id)).map((r) => r.bill.id),
    ]);
  };

  /** Tick bills oldest first for the typed amount; the amount box gets that amount, the last bill part paid. */
  const autoFillOldestFirst = () => {
    const total = roundToRupee(autoFillAmount);
    if (total <= 0) return;
    const ordered = [...allBillRows].sort((a, b) => a.time - b.time);
    const plan = allocateOldestFirst(
      ordered.map((r) => ({ id: r.bill.id as string, pending: roundToRupee(r.netPayable) })),
      total,
    );
    const ids = ordered.map((r) => r.bill.id as string).filter((id) => plan[id] > 0);
    if (ids.length === 0) return;
    const placed = ids.reduce((sum, id) => sum + plan[id], 0);
    setIsAdvancePayment(false);
    setSelectedAdvanceIds([]);
    setSelectedCnKeys([]);
    autoFillTargetRef.current = placed;
    setSelectedSupplierBillIds(ids);
    if (placed < total) toast.info(`Only ${formatPayRupee(placed)} is pending on these bills`);
  };

  /** What the amount (cash + discount) pays into each ticked bill, in tick order — same as the save. */
  const payNowByBill = useMemo(() => {
    const out = new Map<string, number>();
    let pool = roundToRupee(paymentBreakdown.settlement);
    for (const billId of selectedSupplierBillIds) {
      const row = allBillRows.find((r) => r.bill.id === billId);
      const bill = row?.bill ?? supplierBills?.find((b) => b.id === billId);
      if (!bill) continue;
      const due = roundMoney(
        (row?.netPayable ??
          safeMapGet<SupplierBillOutstandingBreakdown>(billOutstandingMap, billId)?.rawOutstanding ??
          getSupplierBillRawOutstanding(bill, voucherPaidByBill)) - creditOnBill(billId),
      );
      const take = Math.max(0, Math.min(pool, due));
      out.set(billId, take);
      pool = roundToRupee(pool - take);
    }
    return out;
  }, [selectedSupplierBillIds, allBillRows, supplierBills, billOutstandingMap, voucherPaidByBill, creditOnBill, paymentBreakdown.settlement]);

  /** Bill / paid / CN / pending totals of the ticked bills (grid footer). */
  const selectedBillTotals = useMemo(() => {
    const t = { bill: 0, paid: 0, pending: 0 };
    for (const r of allBillRows) {
      if (!selectedSupplierBillIds.includes(r.bill.id)) continue;
      t.bill += r.netAmount;
      t.paid += r.paidAmount;
      t.pending += r.netPayable;
    }
    return t;
  }, [allBillRows, selectedSupplierBillIds]);

  useEffect(() => {
    if (discountPercent || discountAmount || discountReason || paymentBreakdown.discount > 0) {
      setShowDiscountOptions(true);
    }
  }, [discountPercent, discountAmount, discountReason, paymentBreakdown.discount]);

  const creditLabel = [cnAppliedTotal > 0 && "CN", advanceAppliedTotal > 0 && "Advance"].filter(Boolean).join(" & ");

  /** Save button: voucher card on a wide page, bottom bar in one column. */
  const saveButton = (
              <div className="space-y-2">
                <Button
                  type="submit"
                  className={cn("h-11 w-full gap-2 text-[15px] font-extrabold text-white disabled:opacity-50", PAY_TONE.indigo.save)}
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
                  <Check className="h-4 w-4" />
                  {createVoucher.isPending
                    ? "Recording..."
                    : creditAppliedTotal > 0 && paymentBreakdown.settlement <= 0
                      ? `Adjust ${creditLabel}`
                      : creditAppliedTotal > 0
                        ? `Adjust ${creditLabel} + Pay`
                        : isAdvancePayment && selectedSupplierBillIds.length === 0
                          ? "Record Advance"
                          : "Record Payment"}
                </Button>
                {paymentMethod === "cheque" && paymentBreakdown.cash > 0 && referenceId && (
                  <Button type="button" variant="outline" className="w-full" onClick={() => setShowChequePrintDialog(true)}>
                    <Printer className="mr-2 h-4 w-4" /> Print Cheque
                  </Button>
                )}
              </div>
  );

  return (
    <div className={cn(shell ? "space-y-0" : "space-y-6")}>
      <Card className={cn(shell && "border-0 shadow-none bg-transparent")}>
        <CardHeader className={cn(shell ? "px-0 pt-0 pb-2" : undefined)}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className={cn(shell && (compact ? "text-base" : "text-lg font-bold"))}>Supplier Payment (PAY)</CardTitle>
            <Button
              type="button"
              size="sm"
              className="h-9 gap-1.5 bg-teal-600 px-3 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
              onClick={() => setHistoryWindowOpen(true)}
              title="Open the supplier payment history window"
            >
              <History className="h-4 w-4" />
              Payment Receipt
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
          <div className={cn("pay-layout", !shell && "pay-layout--accounts")}>
          <form
            ref={formRef}
            onSubmit={handleSubmit}
            className="pay-form"
          >
            {/* Left: supplier + pending bills */}
            <section className="min-w-0 rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950">
              <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-3 dark:border-slate-800">
                <div className="min-w-[14rem] flex-1 space-y-1">
                  <div className={payLabelClass}>Supplier</div>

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
                {referenceId && (
                  <div className="flex flex-wrap gap-2">
                    {/* Bills pending = the Pending column total (before CN). Credit notes are taken off only in "To pay after CN". */}
                    <PayKpi
                      label="Bills pending"
                      value={formatPayRupee(listedBillPendingBeforeCn)}
                      tone="red"
                      testId="sp-kpi-bills"
                      title="Total of the Pending column, before credit notes"
                    />
                    {cnCreditPool > 0 && (
                      <PayKpi
                        label="Credit notes"
                        value={`− ${formatPayRupee(cnCreditPool)}`}
                        tone="green"
                        testId="sp-kpi-cn"
                        title="Open credit notes / returns of this supplier. Tick them under the bills to adjust."
                        onClick={() => setCnDetailsFor("")}
                      />
                    )}
                    {cnCreditPool > 0 && (
                      <PayKpi
                        label="To pay after CN"
                        value={formatPayRupee(listedBillPendingTotal)}
                        tone="indigo"
                        testId="sp-kpi-after-cn"
                        title="Bills pending minus credit notes"
                      />
                    )}
                    {advanceTotalAvailable > 0 && <PayKpi label="Advance" value={formatPayRupee(advanceTotalAvailable)} tone="green" />}
                    <PayKpi
                      label="Net balance"
                      value={`₹${Math.abs(Math.round(lifetimePayable)).toLocaleString("en-IN")} ${lifetimePayable >= 0 ? "Cr" : "Dr"}`}
                      testId="sp-kpi-net"
                      title="Supplier ledger balance: opening balance + all bills − payments − credit notes − advances"
                      sub={
                        Math.abs(balanceOutsideBills) >= 1
                          ? `${balanceOutsideBills > 0 ? "+" : "−"} ₹${Math.abs(Math.round(balanceOutsideBills)).toLocaleString("en-IN")} not in these bills`
                          : undefined
                      }
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2 p-3">
                {!referenceId ? (
                  <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-muted-foreground">
                    Select a supplier to see pending purchase bills
                  </div>
                ) : (
                  <>
                    {payableBills.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative w-full sm:w-56">
                          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                          <Input
                            value={billSearch}
                            onChange={(e) => setBillSearch(e.target.value)}
                            onKeyDown={(e) => {
                            if (e.key === "Enter") e.preventDefault(); // Enter here must not save the voucher
                          }}
                          placeholder="Search bill no / amount"
                            className="no-uppercase h-8 pl-8 text-sm"
                          />
                        </div>
                        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" onClick={toggleSelectAllBills}>
                          <Check className="h-3.5 w-3.5" />
                          {allBillsSelected ? "Unselect all" : `Select all (${billGridRows.length})`}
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
                            placeholder="₹ to pay"
                            aria-label="Amount to spread over bills"
                            className="no-uppercase h-8 w-28 text-sm"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className={cn("h-8 gap-1.5 font-semibold", PAY_TONE.indigo.chip)}
                            disabled={roundToRupee(autoFillAmount) <= 0}
                            onClick={autoFillOldestFirst}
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
                          onClick={() => setBillSortNewest((v) => !v)}
                          title="Change bill order"
                        >
                          <ArrowUpDown className="h-3.5 w-3.5" />
                          {billSortNewest ? "Newest first" : "Oldest first"}
                        </Button>
                        {selectedSupplierBillIds.length > 0 && (
                        <Button type="button" variant="ghost" size="sm" className="h-8" onClick={() => { setSelectedSupplierBillIds([]); setSelectedAdvanceIds([]); setSelectedCnKeys([]); setAmount(""); }}>
                          Clear
                        </Button>
                      )}
                      <PayAgeLegend />
                      </div>
                    )}
                    {payableBills.length > 0 || advanceEntries.length > 0 ? (
                      <div
                        className="overflow-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-background"
                        style={
                          billGridMaxHeight
                            ? { maxHeight: billGridMaxHeight + 60, minHeight: billGridMinHeight }
                            : { minHeight: billGridMinHeight }
                        }
                      >
                        <Table className={payGridTableClass}>
                          <TableHeader className="sticky top-0 z-10">
                            <TableRow className={payGridHeadRowClass}>
                              <TableHead className="w-10 text-center">✓</TableHead>
                              <TableHead className="pay-col-no w-8 text-center">#</TableHead>
                              <TableHead>Bill no</TableHead>
                              <TableHead className="pay-col-date">Date</TableHead>
                              <TableHead className="text-center">Days</TableHead>
                              <TableHead className="pay-col-bill text-right">Bill amt</TableHead>
                              <TableHead className="pay-col-paid text-right">Paid</TableHead>
                              <TableHead className="text-right">Pending</TableHead>
                              <TableHead className="w-[5.75rem] text-right">Pay now</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {billGridRows.map((row, rowIndex) => {
                              const { bill, netAmount, paidAmount, netPayable, dateText, pendingDays } = row;
                              const isSelected = selectedSupplierBillIds.includes(bill.id);
                              const payNow = payNowByBill.get(bill.id) ?? 0;
                              const fromAdvance = Number(advanceByBill.get(bill.id) || 0);
                              const fromCn = Number(cnByBill.get(bill.id) || 0);
                              const isPart = isSelected && payNow + fromAdvance + fromCn > 0 && payNow + fromAdvance + fromCn < roundToRupee(netPayable);
                              return (
                                <TableRow
                                  key={bill.id}
                                  data-testid="sp-bill-row"
                                  className={cn("cursor-pointer transition-colors", isSelected ? PAY_TONE.indigo.rowSel : "hover:bg-muted/60")}
                                  onClick={() => {
                                    if (isSelected) setSelectedSupplierBillIds((prev) => prev.filter((id) => id !== bill.id));
                                    else setSelectedSupplierBillIds((prev) => [...prev, bill.id]);
                                  }}
                                >
                                  <TableCell className="text-center"><PayRowCheck on={isSelected} tone="indigo" label={`Select ${bill.supplier_invoice_no || bill.software_bill_no || "bill"}`} /></TableCell>
                                  <TableCell className="pay-col-no text-center text-slate-500">{rowIndex + 1}</TableCell>
                                  <TableCell className="whitespace-nowrap">
                                    <div className="font-extrabold">{bill.supplier_invoice_no || bill.software_bill_no || bill.id.slice(0, 8)}</div>
                                    {bill.supplier_invoice_no && bill.software_bill_no ? (
                                      <div className="pay-sub text-slate-500 dark:text-slate-400">{bill.software_bill_no}</div>
                                    ) : null}
                                  </TableCell>
                                  <TableCell className={cn("pay-col-date text-slate-600 dark:text-slate-300 whitespace-nowrap", payMoneyClass)}>{dateText}</TableCell>
                                  <TableCell className="text-center"><PayAgeChip days={pendingDays} /></TableCell>
                                  <TableCell className={cn("pay-col-bill text-right whitespace-nowrap", payMoneyClass)}>{formatPayMoney(netAmount)}<PayPaidSub amount={paidAmount} /></TableCell>
                                  <TableCell className={cn("pay-col-paid text-right text-slate-600 dark:text-slate-300 whitespace-nowrap", payMoneyClass)}>{formatPayMoney(paidAmount)}</TableCell>
                                  <TableCell className={cn("text-right font-extrabold text-red-600 whitespace-nowrap", payMoneyClass)}>{formatPayMoney(netPayable)}</TableCell>
                                  <TableCell className={cn("text-right font-extrabold whitespace-nowrap", payMoneyClass)}>
                                    {isSelected ? (
                                      <>
                                        <span className={cn("inline-block min-w-[4.25rem] rounded-md border-[1.5px] px-1.5 py-1", isPart ? "border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950/30" : "border-indigo-600 text-indigo-800 dark:text-indigo-300")}>
                                          {Math.round(payNow).toLocaleString("en-IN")}
                                        </span>
                                        {fromCn > 0 && (
                                          <div className="pay-note mt-0.5 font-semibold text-emerald-700 dark:text-emerald-400">+ CN ₹{Math.round(fromCn).toLocaleString("en-IN")}</div>
                                        )}
                                        {fromAdvance > 0 && (
                                          <div className="pay-note mt-0.5 font-semibold text-emerald-700 dark:text-emerald-400">+ adv ₹{Math.round(fromAdvance).toLocaleString("en-IN")}</div>
                                        )}
                                        {isPart && (
                                          <div className="pay-note mt-0.5 whitespace-normal font-semibold leading-tight text-amber-700 dark:text-amber-400">
                                            part · {formatPayRupee(roundToRupee(netPayable) - payNow - fromAdvance - fromCn)} left
                                          </div>
                                        )}
                                      </>
                                    ) : (
                                      <span className="text-slate-300">—</span>
                                    )}
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                            {billGridRows.length === 0 && payableBills.length > 0 && (
                              <TableRow className="hover:bg-transparent">
                                <TableCell colSpan={9} className="py-6 text-center text-sm text-muted-foreground">
                                  No bill matches “{billSearch}”
                                </TableCell>
                              </TableRow>
                            )}
                            {cnDetails.notes.length > 0 && (
                              <TableRow className="!bg-emerald-50 dark:!bg-emerald-950/30">
                                <TableCell colSpan={9} className="pay-band py-1.5 font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                                  Credit notes of this supplier ₹{cnCreditPool.toLocaleString("en-IN", { minimumFractionDigits: 2 })} —{" "}
                                  {selectedSupplierBillIds.length > 0
                                    ? "tick to take it off the selected bills"
                                    : "select bills above, then tick a CN to adjust it"}
                                </TableCell>
                              </TableRow>
                            )}
                            {cnDetails.notes.map((note) => {
                              const checked = selectedCnKeys.includes(note.key);
                              const piece = cnPlan.find((p) => p.noteKey === note.key);
                              const toggle = () => {
                                if (!note.returnId) return;
                                setSelectedCnKeys((prev) =>
                                  prev.includes(note.key) ? prev.filter((k) => k !== note.key) : [...prev, note.key],
                                );
                              };
                              return (
                                <TableRow
                                  key={note.key}
                                  data-testid="sp-cn-row"
                                  aria-disabled={!note.returnId}
                                  className={cn(
                                    "transition-colors",
                                    note.returnId && "cursor-pointer",
                                    checked ? "!bg-emerald-50 dark:!bg-emerald-900/30 shadow-[inset_3px_0_0_theme(colors.emerald.600)]" : "hover:bg-muted/60",
                                  )}
                                  onClick={toggle}
                                >
                                  <TableCell className="text-center">
                                    {note.returnId && <PayRowCheck on={checked} tone="indigo" green label={`Adjust ${note.number}`} />}
                                  </TableCell>
                                  <TableCell className="pay-col-no" />
                                  <TableCell>
                                    <div className="font-extrabold text-emerald-800 dark:text-emerald-300">{note.number}</div>
                                    <div className={cn("pay-sub", note.blockedReason ? "!overflow-visible !whitespace-normal leading-tight text-amber-700 dark:text-amber-400" : "text-slate-500 dark:text-slate-400")}>
                                      {note.blockedReason ??
                                        (note.status === "outstanding"
                                          ? "Off balance, not on a bill yet · tick it"
                                          : note.originalBill
                                            ? `Return of ${note.originalBill}`
                                            : "Purchase return")}
                                    </div>
                                  </TableCell>
                                  <TableCell className={cn("pay-col-date text-slate-600 dark:text-slate-300 whitespace-nowrap", payMoneyClass)}>
                                    {note.date ? format(new Date(`${note.date}T12:00:00`), "dd/MM/yy") : "-"}
                                  </TableCell>
                                  <TableCell className="text-center"><PayAgeChip days={null} label="CN" /></TableCell>
                                  <TableCell className={cn("pay-col-bill text-right whitespace-nowrap", payMoneyClass)}>{formatPayMoney(note.noteAmount)}</TableCell>
                                  <TableCell className="pay-col-paid" />
                                  <TableCell className={cn("text-right font-extrabold text-emerald-700 dark:text-emerald-400 whitespace-nowrap", payMoneyClass)}>
                                    −{formatPayMoney(note.available)}
                                  </TableCell>
                                  <TableCell className={cn("text-right font-bold text-emerald-700 dark:text-emerald-400", payMoneyClass)}>
                                    {piece ? (
                                      <>
                                        <div className="whitespace-nowrap">−{Math.round(piece.amount).toLocaleString("en-IN")}</div>
                                        <div className="pay-note font-semibold">on {creditTargetBills.find((b) => b.billId === piece.billId)?.billRef}</div>
                                      </>
                                    ) : checked ? "pick bill" : ""}
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                            {advanceEntries.length > 0 && (
                              <TableRow className="!bg-emerald-50 dark:!bg-emerald-950/30">
                                <TableCell colSpan={9} className="pay-band py-1.5 font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                                  Advance paid to supplier ₹{advanceTotalAvailable.toLocaleString("en-IN", { minimumFractionDigits: 2 })} —{" "}
                                  {selectedSupplierBillIds.length > 0
                                    ? "tick to adjust against the selected bills (oldest bill first)"
                                    : "select bills above, then tick an advance to adjust it"}
                                </TableCell>
                              </TableRow>
                            )}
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
                                  data-testid="sp-advance-row"
                                  className={cn(
                                    "cursor-pointer transition-colors",
                                    checked ? "!bg-emerald-50 dark:!bg-emerald-900/30 shadow-[inset_3px_0_0_theme(colors.emerald.600)]" : "hover:bg-muted/60",
                                  )}
                                  onClick={() => toggle(!checked)}
                                >
                                  <TableCell className="text-center"><PayRowCheck on={checked} tone="indigo" green label={`Adjust ${adv.voucherNumber}`} /></TableCell>
                                  <TableCell className="pay-col-no" />
                                  <TableCell className="whitespace-nowrap">
                                    <div className="font-extrabold text-emerald-800 dark:text-emerald-300">{adv.voucherNumber}</div>
                                    <div className="pay-sub capitalize text-slate-500 dark:text-slate-400">Advance · {(adv.paymentMethod || "cash").replace(/_/g, " ")}</div>
                                  </TableCell>
                                  <TableCell className={cn("pay-col-date text-slate-600 dark:text-slate-300 whitespace-nowrap", payMoneyClass)}>
                                    {adv.voucherDate ? format(new Date(`${adv.voucherDate}T12:00:00`), "dd/MM/yy") : "-"}
                                  </TableCell>
                                  <TableCell className="text-center"><PayAgeChip days={null} label="ADV" /></TableCell>
                                  <TableCell className={cn("pay-col-bill text-right whitespace-nowrap", payMoneyClass)}>{formatPayMoney(adv.amount)}</TableCell>
                                  <TableCell className="pay-col-paid" />
                                  <TableCell className={cn("text-right font-extrabold text-emerald-700 dark:text-emerald-400 whitespace-nowrap", payMoneyClass)}>
                                    −{formatPayMoney(adv.available)}
                                  </TableCell>
                                  <TableCell className={cn("text-right font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap", payMoneyClass)}>
                                    {usedHere > 0 ? `−${Math.round(usedHere).toLocaleString("en-IN")}` : checked ? "pick bill" : ""}
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                          {selectedSupplierBillIds.length > 0 && (
                            <TableFooter className="sticky bottom-0 z-10">
                              <TableRow className="bg-slate-50 hover:bg-slate-50 border-t-2 border-slate-300 dark:bg-slate-900 [&_td]:py-2 [&_td]:font-extrabold">
                                <TableCell className={cn("text-center", PAY_TONE.indigo.text)}>
                                  {selectedSupplierBillIds.length}/{payableBills.length}
                                </TableCell>
                                <TableCell className="pay-col-no" />
                                <TableCell className="whitespace-nowrap">Selected total</TableCell>
                                <TableCell className="pay-col-date" />
                                <TableCell />
                                <TableCell className={cn("pay-col-bill text-right", payMoneyClass)}>{formatPayMoney(selectedBillTotals.bill)}</TableCell>
                                <TableCell className={cn("pay-col-paid text-right text-slate-600 dark:text-slate-300", payMoneyClass)}>{formatPayMoney(selectedBillTotals.paid)}</TableCell>
                                <TableCell className={cn("text-right text-red-600", payMoneyClass)}>{formatPayMoney(selectedBillTotals.pending)}</TableCell>
                                <TableCell className={cn("text-right", payMoneyClass, PAY_TONE.indigo.text)}>
                                  {formatPayRupee(paymentBreakdown.settlement)}
                                </TableCell>
                              </TableRow>
                            </TableFooter>
                          )}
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
                    {selectedSupplierBillIds.length > 0 && cnCreditPool > 0.005 && cnAppliedTotal <= 0 && (
                      <p className="text-xs text-emerald-700 dark:text-emerald-400">
                        Unused supplier credit (not deducted from this payment): ₹{cnCreditPool.toFixed(2)}
                        {cnDetails.notes.some((n) => n.returnId) && ". Tick a credit note under the bills to take it off Pay now."}
                      </p>
                    )}
                    {selectedSupplierBillIds.length > 0 &&
                      cnCreditPool > 0.005 &&
                      cnAppliedTotal <= 0 &&
                      paymentBreakdown.settlement > Math.max(0, lifetimePayable) + 1 && (
                        <p data-testid="sp-overpay-cn" className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                          Net balance is only ₹{Math.max(0, Math.round(lifetimePayable)).toLocaleString("en-IN")}, but Pay now is{" "}
                          {formatPayRupee(paymentBreakdown.settlement)}. The supplier's credit note is not on this bill yet: tick it
                          under the bills first, or you will pay too much.
                        </p>
                      )}
                    {cnPlan.filter((p) => p.leftOver > 0.005).map((p) => (
                      <p key={p.noteKey} data-testid="sp-cn-leftover" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                        {p.noteNumber}: only ₹{p.amount.toFixed(2)} fits on bill {creditTargetBills.find((b) => b.billId === p.billId)?.billRef}. The other ₹{p.leftOver.toFixed(2)} stays as supplier
                        credit but cannot be ticked again, because one CN goes on one bill. To use all of it, tick a bill with
                        ₹{(p.amount + p.leftOver).toFixed(2)} or more pending.
                      </p>
                    ))}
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
                    {selectedSupplierBillIds.length === 0 && (
                      <p className="flex items-center gap-1 text-xs text-muted-foreground">
                        <AlertCircle className="h-3.5 w-3.5" />
                        {isAdvancePayment ? "No bills selected = Advance payment to supplier" : "No bills selected = Opening Balance payment (only when payable balance > 0)"}
                      </p>
                    )}
                  </>
                )}
              </div>
            </section>

            {/* Right: voucher card */}
            <PayVoucherCard
              tone="indigo"
              title="Supplier Payment"
              footer={
                <>
              <PaySummaryBox
                lines={[
                  { label: `Bills ticked (${selectedSupplierBillIds.length})`, value: formatPayRupee(getSelectedPayableTotal()) },
                  ...(cnAppliedTotal > 0 ? [{ label: "CN adjusted", value: `− ${formatPayRupee(cnAppliedTotal)}`, tone: "green" as const }] : []),
                  ...(advanceAppliedTotal > 0 ? [{ label: "Advance adjusted", value: `− ${formatPayRupee(advanceAppliedTotal)}`, tone: "green" as const }] : []),
                  ...(paymentBreakdown.discount > 0 ? [{ label: "Discount", value: `− ${formatPayRupee(paymentBreakdown.discount)}`, tone: "amber" as const }] : []),
                ]}
                totalLabel={isAdvancePayment && selectedSupplierBillIds.length === 0 ? "Advance now" : "Pay now"}
                totalValue={formatPayRupee(paymentBreakdown.cash)}
                footLabel={referenceId ? "Balance after this" : undefined}
                footValue={
                  referenceId
                    ? (() => {
                        const after = Math.round(lifetimePayable - paymentBreakdown.cash - paymentBreakdown.discount);
                        return `₹${Math.abs(after).toLocaleString("en-IN")} ${after >= 0 ? "Cr" : "Dr"}`;
                      })()
                    : undefined
                }
              />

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
                <div className={payLabelClass}>{selectedSupplierBillIds.length > 0 ? "Settlement amount" : "Amount paid"}</div>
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
                        selectedSupplierBillIds.length > 0
                          ? roundToRupee(Math.max(0, getSelectedPayableTotal() - creditAppliedTotal))
                          : Infinity;
                      setAmount(Math.min(entered, maxAllowed).toFixed(2));
                    }}
                    required={creditAppliedTotal <= 0}
                    className={cn("no-uppercase h-11 border-2 pl-8 text-xl font-black tabular-nums", PAY_TONE.indigo.ring)}
                  />
                </div>
                {creditAppliedTotal > 0 && (
                  <p className="text-[10.5px] text-emerald-700 dark:text-emerald-400">
                    ₹{creditAppliedTotal.toFixed(2)} comes from {creditLabel.replace("Advance", "advance")}. Enter only the extra cash/bank paid now, or 0.
                  </p>
                )}
              </div>

              <PaymentMethodButtons
                tone="indigo"
                methods={SUPPLIER_PAYMENT_METHODS}
                value={paymentMethod}
                onChange={setPaymentMethod}
              />

              {paymentMethod === "cheque" && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <div className={payLabelClass}>Cheque number</div>
                    <Input placeholder="Cheque no." value={chequeNumber} onChange={(e) => setChequeNumber(e.target.value)} className="h-10 text-sm" />
                  </div>
                  <div className="space-y-1">
                    <div className={payLabelClass}>Cheque date</div>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className={cn("h-10 w-full justify-start px-2.5 text-left text-sm font-normal", !chequeDate && "text-muted-foreground")}>
                          <CalendarIcon className="mr-1.5 h-4 w-4" />
                          {chequeDate ? format(chequeDate, "dd MMM yyyy") : <span>Pick date</span>}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0">
                        <Calendar mode="single" selected={chequeDate} onSelect={setChequeDate} initialFocus />
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>
              )}

              {(paymentMethod === "bank_transfer" || paymentMethod === "upi") && (
                <div className="space-y-1">
                  <div className={payLabelClass}>Transaction number</div>
                  <Input placeholder="Enter UTR / Reference ID" value={transactionId} onChange={(e) => setTransactionId(e.target.value)} className="h-10 text-sm" />
                </div>
              )}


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
                <div className="grid grid-cols-2 gap-2.5 pt-2">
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
                  <div className="col-span-2 space-y-2">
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

      <SupplierCnOffsetDialog
        open={cnDetailsFor !== null}
        onOpenChange={(o) => !o && setCnDetailsFor(null)}
        supplierName={selectedSupplierName}
        billId={cnDetailsFor || null}
        onShowAll={() => setCnDetailsFor("")}
        bills={cnDetails.bills}
        notes={cnDetails.notes}
        uses={cnDetails.uses}
        loading={cnNotesLoading}
      />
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
