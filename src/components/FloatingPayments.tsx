import { everyRow } from "@/lib/data/everyRow";
import { generateVoucherNumber, insertVoucherRetryingNumber } from "@/utils/voucherNumberRetry";
import { useState, useEffect, useRef, useMemo } from "react";
import { getAccountingEngineSettingsRow } from "@/lib/data/orgSettings";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CalendarIcon, Plus, Printer, X, CheckCircle2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import {
  buildSupplierPaymentVoucherRows,
  supplierPaymentVoucherDescription,
} from "@/utils/supplierPaymentVoucherRows";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { rollbackStep } from "@/lib/rollbackStep";
import {
  describeReceiptGuardError,
  newReceiptSubmissionId,
  receiptRequestId,
} from "@/utils/receiptIdempotency";
import {
  deleteJournalEntryByReference,
  isAccountingEngineOnForOrg,
  recordCustomerReceiptJournalEntry,
  recordExpenseVoucherJournalEntry,
  recordSupplierPaymentJournalEntry,
} from "@/utils/accounting/journalService";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { toast } from "sonner";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/hooks/useSettings";
import { useAuth } from "@/contexts/AuthContext";
import { fetchCustomersWithBalanceForPaymentPicker, searchCustomersForPaymentPicker } from "@/utils/customerPaymentPickerList";
import {
  paymentPickerAmountBadgeClass,
  paymentPickerRefClass,
} from "@/components/accounts/accountsHistoryUi";
import { useCustomerBalance } from "@/hooks/useCustomerBalance";
import { fetchCustomerOpeningBalanceRemaining } from "@/utils/customerOpeningBalanceRemaining";
import { fetchCustomerFinancialSnapshot } from "@/utils/customerFinancialSnapshot";
import { DASHBOARD_TAB_RETURN_QUERY_OPTIONS } from "@/lib/dashboardQueryOptions";
import { setCloudUsageRouteOverlay } from "@/lib/cloudUsageDiagnostics";
import { safeMapGet } from "@/lib/coerceToMap";
import { loadSupplierBalanceMapForOrg } from "@/utils/supplierBalanceUtils";
import { fetchAllSuppliers } from "@/utils/fetchAllRows";
import { chequeDescriptionSuffix, whatsappPaymentReceiptDiscountLines, whatsappPaymentReceiptPaymentDetailLines } from "@/utils/paymentReceiptWhatsApp";
import {
  assertCustomerPaymentWithinOutstandingCap,
  formatPaymentExceedsOutstandingMessage,
  INVOICE_OVERPAYMENT_WARN_TOLERANCE_RUPEE,
  paymentExceedsOutstandingCap,
} from "@/utils/invoiceOverpaymentGuard";
import { confirmSupplierOverpaymentIfNeeded } from "@/utils/supplierOverpaymentGuard";
import { invalidateMoneyViewsAfterMutation } from "@/utils/moneyViewFreshnessInvalidation";
import { PaymentReceiptPrint, usePaymentReceiptDialogClassName } from "@/components/PaymentReceiptPrint";
import {
  getPaymentReceiptPrintPageStyle,
  PAYMENT_RECEIPT_DIALOG_BODY_CLASS,
} from "@/utils/paymentReceiptPrintConfig";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { AdaptiveCustomerPicker } from "@/components/mobile/AdaptiveCustomerPicker";
import { AdaptiveSupplierPicker } from "@/components/mobile/AdaptiveSupplierPicker";
import {
  AdaptivePaymentMethodPicker,
} from "@/components/mobile/AdaptivePaymentMethodPicker";
import { DEFAULT_RECEIPT_PAYMENT_METHODS } from "@/components/mobile/MobilePaymentMethodPickerSheet";
import { isSaleExcludedFromCustomerPaymentPicker } from "@/utils/paymentVoucherFilters";
import {
  fetchSaleReceiptSplitsForInvoices,
  reconcileSaleInvoiceWithSplit,
} from "@/utils/customerBalanceUtils";
import { fetchItemsGrossBySaleId } from "@/utils/fetchItemsGrossBySaleId";
import { applyRecomputedSalePaymentState } from "@/utils/recomputeSalePaymentState";
import { invalidateSupplierPaymentViewsAfterMutation } from "@/utils/supplierPaymentViews";

/** Filled in when another screen opens the receipt (Calendar - Planner → Receive payment). */
export type CustomerReceiptPrefill = {
  customerId?: string | null;
  customerName?: string | null;
  amount?: number | null;
  method?: "cash" | "bank_transfer" | "cheque" | "upi";
  chequeNumber?: string | null;
  note?: string | null;
};

interface FloatingPaymentsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opens on Customer Receipt with these filled in. */
  prefill?: CustomerReceiptPrefill | null;
  /** A customer receipt was saved. */
  onCustomerReceiptSaved?: () => void;
}

export const FloatingPayments = ({ open, onOpenChange, prefill, onCustomerReceiptSaved }: FloatingPaymentsProps) => {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const orgId = currentOrganization?.id;

  const [activeTab, setActiveTab] = useState("customer");
  useEffect(() => {
    if (open && prefill) setActiveTab("customer");
  }, [open, prefill]);

  // ─── Receipt Print ───────────────────────────────────────────
  const [showReceipt, setShowReceipt] = useState(false);
  const [receiptData, setReceiptData] = useState<any>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const receiptDialogClassName = usePaymentReceiptDialogClassName();

  const { data: settings } = useSettings();

  const handlePrintReceipt = useReactToPrint({
    contentRef: receiptRef,
    documentTitle: `Receipt_${receiptData?.voucherNumber}`,
    pageStyle: getPaymentReceiptPrintPageStyle(settings ?? undefined),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] p-0 gap-0">
        <DialogHeader className="px-4 pt-4 pb-2">
          <DialogTitle className="text-lg">Quick Payments</DialogTitle>
        </DialogHeader>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1">
          <TabsList className="grid grid-cols-3 mx-4">
            <TabsTrigger value="customer" className="text-xs">Customer Receipt</TabsTrigger>
            <TabsTrigger value="supplier" className="text-xs">Supplier Payment</TabsTrigger>
            <TabsTrigger value="expenses" className="text-xs">Expenses</TabsTrigger>
          </TabsList>

          <ScrollArea className="h-[65vh] px-4 pb-4">
            <TabsContent value="customer" className="mt-3">
              {orgId && (
                <CustomerPaymentForm
                  organizationId={orgId}
                  dialogOpen={open}
                  prefill={prefill ?? null}
                  onSaved={onCustomerReceiptSaved}
                  onShowReceipt={(data) => { setReceiptData(data); setShowReceipt(true); }}
                />
              )}
            </TabsContent>
            <TabsContent value="supplier" className="mt-3">
              {orgId && <SupplierPaymentForm organizationId={orgId} />}
            </TabsContent>
            <TabsContent value="expenses" className="mt-3">
              {orgId && <ExpenseForm organizationId={orgId} />}
            </TabsContent>
          </ScrollArea>
        </Tabs>

        {/* Receipt Print Dialog */}
        {showReceipt && receiptData && (
          <Dialog open={showReceipt} onOpenChange={setShowReceipt}>
            <DialogContent className={receiptDialogClassName}>
              <DialogHeader>
                <DialogTitle>Payment Receipt</DialogTitle>
              </DialogHeader>
              <div className={PAYMENT_RECEIPT_DIALOG_BODY_CLASS}>
                <PaymentReceiptPrint ref={receiptRef} receiptData={receiptData} preview />
              </div>
              <div className="flex shrink-0 justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => {
                  if (!receiptData?.customerPhone) { toast.error("No phone number"); return; }
                  const fmt = (n: number) => Math.round(n).toLocaleString("en-IN");
                  const disc = whatsappPaymentReceiptDiscountLines(receiptData.discountAmount, receiptData.discountReason, fmt);
                  const msg = `*PAYMENT RECEIPT*\nReceipt: ${receiptData.voucherNumber}\nDate: ${receiptData.voucherDate}\nCustomer: ${receiptData.customerName}\nPaid: ₹${fmt(receiptData.paidAmount)}${disc}\nBalance: ₹${fmt(receiptData.currentBalance)}\nMode: ${receiptData.paymentMethod?.toUpperCase()}${whatsappPaymentReceiptPaymentDetailLines(receiptData)}`;
                  const phone = receiptData.customerPhone.replace(/\D/g, '');
                  window.open(`https://wa.me/${phone.startsWith('91') ? phone : '91' + phone}?text=${encodeURIComponent(msg)}`, '_blank');
                }}>
                  WhatsApp
                </Button>
                <Button size="sm" onClick={() => handlePrintReceipt()}>
                  <Printer className="h-4 w-4 mr-1" /> Print
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </DialogContent>
    </Dialog>
  );
};

// ═══════════════════════════════════════════════════════════════
// CUSTOMER PAYMENT FORM (Compact)
// ═══════════════════════════════════════════════════════════════
function CustomerPaymentForm({
  organizationId,
  dialogOpen,
  prefill,
  onSaved,
  onShowReceipt,
}: {
  organizationId: string;
  dialogOpen: boolean;
  prefill?: CustomerReceiptPrefill | null;
  onSaved?: () => void;
  onShowReceipt: (data: any) => void;
}) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!dialogOpen) return;
    setCloudUsageRouteOverlay("pos-sales:quick-payments");
    return () => setCloudUsageRouteOverlay(null);
  }, [dialogOpen]);
  const [voucherDate, setVoucherDate] = useState<Date>(new Date());
  const [referenceId, setReferenceId] = useState("");
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [chequeNumber, setChequeNumber] = useState("");
  const [chequeDate, setChequeDate] = useState("");
  const [transactionId, setTransactionId] = useState("");
  const [description, setDescription] = useState("");
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  const [customerSearchTerm, setCustomerSearchTerm] = useState("");
  const [showSaved, setShowSaved] = useState(false);

  // Opened from another screen with the customer and amount (Calendar - Planner).
  useEffect(() => {
    if (!dialogOpen || !prefill) return;
    setReferenceId(prefill.customerId ?? "");
    setSelectedInvoiceIds([]);
    setAmount(prefill.amount != null && prefill.amount > 0 ? String(prefill.amount) : "");
    setPaymentMethod(prefill.method ?? "cash");
    setChequeNumber(prefill.chequeNumber ?? "");
    setDescription(prefill.note ?? "");
  }, [dialogOpen, prefill]);

  // Shared with Accounts Customer Payment tab — RPC reconcile path, cached across screens.
  const { data: customersWithBalance, isLoading: customersWithBalanceLoading } = useQuery({
    queryKey: ["customers-with-balance", organizationId, "payment-picker-v2"],
    queryFn: () => fetchCustomersWithBalanceForPaymentPicker(organizationId, supabase, queryClient),
    enabled: !!organizationId && dialogOpen,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    staleTime: 2 * 60 * 1000,
    retry: 2,
  });

  const trimmedCustomerSearch = customerSearchTerm.trim();
  const { data: searchedCustomers, isFetching: searchedCustomersLoading } = useQuery({
    queryKey: ["customer-payment-picker-search", organizationId, trimmedCustomerSearch, "floating"],
    queryFn: () => searchCustomersForPaymentPicker(organizationId, trimmedCustomerSearch, supabase),
    enabled: !!organizationId && dialogOpen && trimmedCustomerSearch.length >= 2,
    staleTime: 30_000,
  });

  const customerPickerOptions = useMemo(() => {
    const base = customersWithBalance ?? [];
    if (trimmedCustomerSearch.length < 2) return base;
    const merged = new Map(base.map((c) => [c.id, c]));
    for (const c of searchedCustomers ?? []) merged.set(c.id, c);
    return Array.from(merged.values());
  }, [customersWithBalance, searchedCustomers, trimmedCustomerSearch]);

  // Customer invoices — pending uses same reconcile as Accounts Customer Payment (includes SRA/CN).
  const { data: customerInvoices } = useQuery({
    queryKey: ["customer-invoices", organizationId, referenceId, "with-sra"],
    queryFn: async () => {
      const { data } = await everyRow(supabase
        .from("sales")
        .select(
          "id, sale_number, sale_date, net_amount, paid_amount, sale_return_adjust, payment_status, payment_method, cash_amount, card_amount, upi_amount, customer_id, customer_name, customer_phone, customer_address, is_cancelled",
        )
        .eq("organization_id", organizationId)
        .eq("customer_id", referenceId)
        .in("payment_status", ["pending", "partial"])
        .eq("is_cancelled", false)
        .is("deleted_at", null)
        .order("sale_date", { ascending: false }));
      const salesRows = (data || []).filter((sale) => !isSaleExcludedFromCustomerPaymentPicker(sale));
      if (!organizationId || salesRows.length === 0) return salesRows;

      const splitBySale = await fetchSaleReceiptSplitsForInvoices(
        supabase,
        organizationId,
        salesRows.map((s) => ({
          id: s.id,
          sale_number: s.sale_number,
          customer_id: s.customer_id,
        })),
      );
      const needingGross = salesRows
        .filter((s) => Number(s.sale_return_adjust || 0) > 0.01)
        .map((s) => s.id);
      const itemsGrossBySale =
        needingGross.length > 0
          ? await fetchItemsGrossBySaleId(supabase, needingGross)
          : new Map<string, number>();

      return salesRows
        .map((sale) => {
          const withGross = {
            ...sale,
            items_gross: itemsGrossBySale.get(sale.id) ?? null,
          };
          const rec = reconcileSaleInvoiceWithSplit(
            withGross,
            splitBySale.get(sale.id) ?? null,
          );
          return { ...withGross, _outstanding: rec.outstanding };
        })
        .filter((sale) => Number(sale._outstanding || 0) >= 1);
    },
    enabled: !!organizationId && !!referenceId && dialogOpen,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    staleTime: 60 * 1000,
  });

  const pickerOutstanding = useMemo(
    () => customersWithBalance?.find((c) => c.id === referenceId)?.outstandingBalance,
    [customersWithBalance, referenceId],
  );

  const { balance: customerBalanceFromHook } = useCustomerBalance(
    referenceId || null,
    organizationId,
  );

  // Fallback: snapshot RPC when picker list has not loaded this customer yet.
  const { data: customerBalanceFallback } = useQuery({
    queryKey: ["customer-financial-snapshot", organizationId, referenceId, "pos-picker"],
    queryFn: async () => {
      const snap = await fetchCustomerFinancialSnapshot(
        supabase,
        organizationId,
        referenceId,
      );
      return snap.outstandingDr;
    },
    enabled:
      !!organizationId &&
      !!referenceId &&
      dialogOpen &&
      pickerOutstanding === undefined &&
      customerBalanceFromHook == null,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    staleTime: 60 * 1000,
    retry: 2,
  });

  const customerBalance = useMemo(() => {
    if (!referenceId) return undefined;
    if (customerBalanceFromHook != null && !Number.isNaN(Number(customerBalanceFromHook))) {
      return Number(customerBalanceFromHook);
    }
    return pickerOutstanding ?? customerBalanceFallback;
  }, [referenceId, customerBalanceFromHook, pickerOutstanding, customerBalanceFallback]);

  const { data: openingBalanceRemaining = 0 } = useQuery({
    queryKey: ["customer-opening-balance-remaining", referenceId, organizationId],
    queryFn: () =>
      fetchCustomerOpeningBalanceRemaining(supabase, organizationId, referenceId, queryClient),
    enabled: !!referenceId && !!organizationId && dialogOpen,
    staleTime: 60 * 1000,
  });

  const invoiceOutstandingOf = (inv: {
    net_amount?: number | null;
    paid_amount?: number | null;
    sale_return_adjust?: number | null;
    _outstanding?: number;
  }) =>
    Math.max(
      0,
      Number(
        inv._outstanding ??
          Number(inv.net_amount || 0) -
            Number(inv.paid_amount || 0) -
            Number(inv.sale_return_adjust || 0),
      ),
    );

  const selectedPaymentCap = useMemo(() => {
    if (!referenceId) return 0;
    if (selectedInvoiceIds.length === 0) {
      // No invoices selected → opening-balance receipt only (spec: cap at OB remaining).
      return Math.max(0, Number(openingBalanceRemaining || 0));
    }
    if (!customerInvoices) return 0;
    return customerInvoices
      .filter((inv) => selectedInvoiceIds.includes(inv.id))
      .reduce((sum, inv) => sum + invoiceOutstandingOf(inv), 0);
  }, [referenceId, selectedInvoiceIds, customerInvoices, openingBalanceRemaining]);

  const enteredPaymentAmount = parseFloat(amount) || 0;
  const paymentExceedsCap =
    enteredPaymentAmount > 0 &&
    paymentExceedsOutstandingCap(enteredPaymentAmount, selectedPaymentCap);

  useEffect(() => {
    if (selectedInvoiceIds.length === 0 || !customerInvoices) return;
    const total = customerInvoices
      .filter((inv) => selectedInvoiceIds.includes(inv.id))
      .reduce((sum, inv) => sum + invoiceOutstandingOf(inv), 0);
    const nextAmount = total.toFixed(2);
    setAmount((prev) => (prev === nextAmount ? prev : nextAmount));
  }, [selectedInvoiceIds, customerInvoices]);

  const resetForm = () => {
    setVoucherDate(new Date());
    setReferenceId("");
    setSelectedInvoiceIds([]);
    setAmount("");
    setPaymentMethod("cash");
    setChequeNumber("");
    setChequeDate("");
    setTransactionId("");
    setDescription("");
  };

  const createVoucher = useMutation({
    mutationFn: async () => {
      if (!referenceId) throw new Error("Please select a customer");
      if (!amount || parseFloat(amount) <= 0) throw new Error("Enter a valid amount");
      const acctSettingsGl = await getAccountingEngineSettingsRow(organizationId, supabase);
      const postLedger = isAccountingEngineEnabled(
        acctSettingsGl as { accounting_engine_enabled?: boolean } | null
      );

      const paymentAmount = parseFloat(amount);
      const isOpeningBalancePayment = selectedInvoiceIds.length === 0;

      // Fresh outstanding cap — blocks stale-cache overpayments before any voucher write.
      await assertCustomerPaymentWithinOutstandingCap(supabase, {
        organizationId,
        saleIds: selectedInvoiceIds,
        customerId: referenceId,
        includeOpeningBalance: isOpeningBalancePayment,
        proposedSettlement: paymentAmount,
      });

      let remainingAmount = paymentAmount;
      const processedInvoices: any[] = [];
      const pendingSalesUpdates: Array<{
        invoiceId: string;
        invoice: (typeof customerInvoices)[number];
        newPaidAmount: number;
        newStatus: string;
        prevPaid: number;
        prevStatus: string;
      }> = [];
      const saleRevert: Array<{ id: string; prevPaid: number; prevStatus: string }> = [];

      if (selectedInvoiceIds.length > 0) {
        for (const invoiceId of selectedInvoiceIds) {
          if (remainingAmount <= 0) break;
          const invoice = customerInvoices?.find(inv => inv.id === invoiceId);
          if (!invoice) continue;
          const currentPaid = invoice.paid_amount || 0;
          const prevStatus = (invoice.payment_status || "pending") as string;
          const outstanding = invoiceOutstandingOf(invoice);
          const amountToApply = Math.min(remainingAmount, outstanding);
          if (amountToApply <= 0) continue;
          const newPaidAmount = currentPaid + amountToApply;
          const newStatus = newPaidAmount >= invoice.net_amount ? 'completed' : 'partial';
          pendingSalesUpdates.push({
            invoiceId,
            invoice,
            newPaidAmount,
            newStatus,
            prevPaid: currentPaid,
            prevStatus,
          });
          processedInvoices.push({ invoice, amountApplied: amountToApply, previousBalance: outstanding, currentBalance: outstanding - amountToApply });
          remainingAmount -= amountToApply;
        }
        // Leftover after FIFO would previously be discarded while UX implied full amount paid.
        if (remainingAmount > INVOICE_OVERPAYMENT_WARN_TOLERANCE_RUPEE) {
          throw new Error(formatPaymentExceedsOutstandingMessage(paymentAmount - remainingAmount));
        }
      }

      // Checked (a failed request used to pass an empty number on to the insert). A number another
      // cashier takes before our insert lands is replaced below (insertVoucherRetryingNumber).
      const receiptDateYmd = format(voucherDate, "yyyy-MM-dd");
      let voucherNumber = await generateVoucherNumber(supabase, "receipt", receiptDateYmd);

      let paymentDetails = '';
      if (paymentMethod === 'cheque' && chequeNumber) paymentDetails = chequeDescriptionSuffix(chequeNumber, chequeDate);
      else if ((paymentMethod === 'upi' || paymentMethod === 'bank_transfer') && transactionId) paymentDetails = ` | Transaction ID: ${transactionId}`;

      const createdIds: string[] = [];
      const createdVoucherNumbers: string[] = [];

      const rollbackFloatingReceipts = async () => {
        const rollbackFailures: string[] = [];
        for (let i = createdIds.length - 1; i >= 0; i--) {
          const vid = createdIds[i];
          const vNum = createdVoucherNumbers[i] ?? vid;
          try {
            await deleteJournalEntryByReference(organizationId, "CustomerReceipt", vid, supabase);
            const { error: delErr } = await supabase.from("voucher_entries").delete().eq("id", vid);
            if (delErr) throw delErr;
          } catch (err) {
            const rollbackAt = new Date().toISOString();
            const { error: softErr } = await supabase
              .from("voucher_entries")
              .update({ deleted_at: rollbackAt })
              .eq("id", vid);
            const msg = err instanceof Error ? err.message : String(err);
            if (softErr) {
              rollbackFailures.push(`voucher ${vNum} (${vid}): hard delete failed (${msg}); soft-cancel failed (${softErr.message})`);
            } else {
              rollbackFailures.push(`voucher ${vNum} (${vid}): hard delete failed (${msg}); soft-cancelled`);
            }
          }
        }
        for (const r of saleRevert) {
          try {
            const { error: saleErr } = await supabase
              .from("sales")
              .update({ paid_amount: r.prevPaid, payment_status: r.prevStatus })
              .eq("id", r.id);
            if (saleErr) throw saleErr;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            rollbackFailures.push(`sale ${r.id}: revert failed (${msg})`);
          }
        }
        if (rollbackFailures.length > 0) {
          console.error("[FloatingPayments] Receipt rollback incomplete", {
            voucherNumber,
            voucherNumbers: createdVoucherNumbers,
            voucherIds: createdIds,
            saleIds: saleRevert.map((r) => r.id),
            invoiceIds: pendingSalesUpdates.map((p) => p.invoiceId),
            failures: rollbackFailures,
          });
        }
      };

      const receiptSubmissionId = newReceiptSubmissionId();

      try {
        if (!isOpeningBalancePayment && processedInvoices.length > 0) {
          for (let i = 0; i < processedInvoices.length; i++) {
            const p = processedInvoices[i];
            const numberFor = (base: string) => (processedInvoices.length > 1 ? `${base}-${i + 1}` : base);
            const desc = `Payment for ${p.invoice.sale_number}${paymentDetails}`;
            const { data: vrow, error: vInsErr, voucherNumber: usedNumber } = await insertVoucherRetryingNumber(supabase, {
              type: "receipt",
              date: receiptDateYmd,
              baseNumber: voucherNumber,
              write: (base) => supabase
              .from("voucher_entries")
              .insert({
                organization_id: organizationId,
                voucher_number: numberFor(base),
                voucher_type: "receipt",
                voucher_date: format(voucherDate, "yyyy-MM-dd"),
                reference_type: 'sale',
                reference_id: p.invoice.id,
                description: desc,
                total_amount: p.amountApplied,
                payment_method: paymentMethod,
                client_request_id: receiptRequestId(receiptSubmissionId, p.invoice.id),
              })
              .select("id")
              .single(),
            });
            if (vInsErr) throw vInsErr;
            if (!vrow?.id) throw new Error("Receipt voucher insert failed");
            voucherNumber = usedNumber;
            const vNum = numberFor(usedNumber);
            createdIds.push(vrow.id);
            createdVoucherNumbers.push(vNum);
            if (postLedger) {
              await recordCustomerReceiptJournalEntry(
                vrow.id,
                organizationId,
                p.amountApplied,
                0,
                paymentMethod,
                format(voucherDate, "yyyy-MM-dd"),
                desc,
                supabase
              );
            }
          }
        } else {
          const customerName = customersWithBalance?.find(c => c.id === referenceId)?.customer_name || 'Customer';
          const desc = description || `Opening Balance Payment from ${customerName}${paymentDetails}`;
          const { data: vrow, error: vInsErr, voucherNumber: usedNumber } = await insertVoucherRetryingNumber(supabase, {
            type: "receipt",
            date: receiptDateYmd,
            baseNumber: voucherNumber,
            write: (base) => supabase
            .from("voucher_entries")
            .insert({
              organization_id: organizationId,
              voucher_number: base,
              voucher_type: "receipt",
              voucher_date: format(voucherDate, "yyyy-MM-dd"),
              reference_type: isOpeningBalancePayment ? 'customer' : 'sale',
              reference_id: isOpeningBalancePayment ? referenceId : processedInvoices[0]?.invoice?.id || referenceId,
              description: desc,
              total_amount: paymentAmount,
              payment_method: paymentMethod,
              client_request_id: receiptRequestId(receiptSubmissionId, "single"),
            })
            .select("id")
            .single(),
          });
          if (vInsErr) throw vInsErr;
          if (!vrow?.id) throw new Error("Receipt voucher insert failed");
          voucherNumber = usedNumber;
          createdIds.push(vrow.id);
          createdVoucherNumbers.push(voucherNumber);
          if (postLedger) {
            await recordCustomerReceiptJournalEntry(
              vrow.id,
              organizationId,
              paymentAmount,
              0,
              paymentMethod,
              format(voucherDate, "yyyy-MM-dd"),
              desc,
              supabase
            );
          }
        }

        for (const pending of pendingSalesUpdates) {
          saleRevert.push({
            id: pending.invoiceId,
            prevPaid: pending.prevPaid,
            prevStatus: pending.prevStatus,
          });
          // paid_amount / status come from the receipt vouchers just inserted (DB
          // compute_sale_settlement), never from client math on a possibly stale paid_amount.
          await applyRecomputedSalePaymentState(pending.invoiceId, organizationId);
          const { error: saleUpdErr } = await supabase
            .from("sales")
            .update({ payment_date: format(voucherDate, "yyyy-MM-dd") })
            .eq("id", pending.invoiceId);
          if (saleUpdErr) throw saleUpdErr;
        }
      } catch (e) {
        await rollbackFloatingReceipts();
        throw e;
      }

      return { voucherNumber, processedInvoices, isOpeningBalancePayment, paymentMethod };
    },
    onSuccess: (data) => {
      toast.success("Payment recorded");
      setShowSaved(true);
      setTimeout(() => setShowSaved(false), 3000);
      void queryClient.invalidateQueries({ queryKey: ["voucher-entries"] });
      void queryClient.invalidateQueries({ queryKey: ["customer-invoices"] });
      void queryClient.invalidateQueries({ queryKey: ["customer-balance"] });
      void queryClient.invalidateQueries({ queryKey: ["sales"] });
      void queryClient.invalidateQueries({ queryKey: ["customers-with-balance"] });
      void queryClient.invalidateQueries({ queryKey: ["journal-vouchers"] });
      invalidateMoneyViewsAfterMutation(queryClient, organizationId, referenceId);

      const totalPaid = parseFloat(amount);
      // Cheque no. / date or UTR for the receipt's WhatsApp message.
      const receiptChequeDetails = {
        chequeNumber: paymentMethod === 'cheque' ? chequeNumber : '',
        chequeDate: paymentMethod === 'cheque' ? chequeDate : '',
        transactionId: paymentMethod === 'upi' || paymentMethod === 'bank_transfer' ? transactionId : '',
      };
      if (data.isOpeningBalancePayment) {
        const customer = customersWithBalance?.find(c => c.id === referenceId);
        onShowReceipt({
          voucherNumber: data.voucherNumber, voucherDate: format(voucherDate, 'yyyy-MM-dd'),
          customerName: customer?.customer_name || 'Customer', customerPhone: customer?.phone || '',
          customerAddress: '', invoiceNumber: 'Opening Balance',
          invoiceDate: format(voucherDate, 'yyyy-MM-dd'), invoiceAmount: customerBalance || 0,
          paidAmount: totalPaid, previousBalance: customerBalance || 0,
          currentBalance: (customerBalance || 0) - totalPaid, paymentMethod,
          ...receiptChequeDetails,
        });
      } else if (data.processedInvoices.length > 0) {
        const first = data.processedInvoices[0].invoice;
        onShowReceipt({
          voucherNumber: data.voucherNumber, voucherDate: format(voucherDate, 'yyyy-MM-dd'),
          customerName: first.customer_name, customerPhone: first.customer_phone,
          customerAddress: first.customer_address,
          invoiceNumber: data.processedInvoices.map((p: any) => p.invoice.sale_number).join(', '),
          invoiceDate: first.sale_date,
          invoiceAmount: data.processedInvoices.reduce((sum: number, p: any) => sum + p.invoice.net_amount, 0),
          paidAmount: totalPaid,
          previousBalance: data.processedInvoices.reduce((sum: number, p: any) => sum + p.previousBalance, 0),
          currentBalance: data.processedInvoices.reduce((sum: number, p: any) => sum + p.currentBalance, 0),
          paymentMethod,
          ...receiptChequeDetails,
        });
      }
      onSaved?.();
      resetForm();
    },
    onError: (e: Error) => toast.error(describeReceiptGuardError(e) || e.message),
  });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {/* Date */}
        <div className="space-y-1">
          <Label className="text-xs">Date</Label>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="w-full justify-start text-left text-xs h-9">
                <CalendarIcon className="mr-1 h-3 w-3" />
                {format(voucherDate, "dd/MM/yyyy")}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar mode="single" selected={voucherDate} onSelect={(d) => d && setVoucherDate(d)} initialFocus className="p-3 pointer-events-auto" />
            </PopoverContent>
          </Popover>
        </div>

        <AdaptiveCustomerPicker
          label={<span className="text-xs">Customer</span>}
          open={customerSearchOpen}
          onOpenChange={setCustomerSearchOpen}
          selectedId={referenceId || null}
          selectedLabel={
            customersWithBalance?.find((c) => c.id === referenceId)?.customer_name ||
            (referenceId && referenceId === prefill?.customerId ? prefill?.customerName ?? "" : "")
          }
          placeholder="Select customer..."
          searchTerm={customerSearchTerm}
          onSearchTermChange={setCustomerSearchTerm}
          options={customerPickerOptions.map((c) => ({
            id: c.id,
            customer_name: c.customer_name,
            phone: c.phone,
            outstandingBalance: c.outstandingBalance,
          }))}
          onSelect={(c) => {
            setReferenceId(c.id);
            setSelectedInvoiceIds([]);
            setAmount("");
          }}
          isLoading={
            customersWithBalanceLoading ||
            (trimmedCustomerSearch.length >= 2 && searchedCustomersLoading)
          }
          emptyMessage={
            trimmedCustomerSearch.length >= 2 &&
            !customersWithBalanceLoading &&
            !searchedCustomersLoading &&
            customerPickerOptions.length === 0
              ? "No customer with outstanding balance matches your search"
              : undefined
          }
          showOutstanding
          triggerClassName="h-9 text-xs"
          popoverWidth="w-[350px]"
        />
      </div>

      {/* Outstanding */}
      {referenceId && customerBalance !== undefined && customerBalance > 0 && (
        <div className="p-2 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded text-xs">
          Outstanding: <span className="font-bold text-amber-800 dark:text-amber-200">₹{Math.round(customerBalance).toLocaleString('en-IN')}</span>
        </div>
      )}

      {/* Invoice selection */}
      {referenceId && customerInvoices && customerInvoices.length > 0 && (
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label className="text-xs">Select Invoices</Label>
            {selectedInvoiceIds.length > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => { setSelectedInvoiceIds([]); setAmount(""); }} className="h-6 text-xs px-2">
                <X className="h-3 w-3 mr-1" /> Clear
              </Button>
            )}
          </div>
          <div className="border rounded max-h-[min(420px,44vh)] overflow-y-auto bg-white dark:bg-background">
            {customerInvoices.map(inv => {
              const balance = Math.max(
                0,
                Number((inv as { _outstanding?: number })._outstanding ??
                  Number(inv.net_amount || 0) -
                    Number(inv.paid_amount || 0) -
                    Number((inv as { sale_return_adjust?: number }).sale_return_adjust || 0)),
              );
              const isSelected = selectedInvoiceIds.includes(inv.id);
              return (
                <div key={inv.id} className={cn("flex items-center gap-2 p-2 cursor-pointer border-b last:border-b-0", isSelected && "bg-primary/5")}
                  onClick={() => setSelectedInvoiceIds(prev => prev.includes(inv.id) ? prev.filter(id => id !== inv.id) : [...prev, inv.id])}>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border border-primary",
                      isSelected && "bg-primary text-primary-foreground",
                    )}
                  >
                    {isSelected ? <CheckCircle2 className="h-3 w-3" /> : null}
                  </span>
                  <span className={cn("flex-1 min-w-0 truncate", paymentPickerRefClass)}>{inv.sale_number}</span>
                  <span className="text-sm text-muted-foreground shrink-0">{inv.sale_date ? format(new Date(inv.sale_date), "dd/MM") : "-"}</span>
                  <Badge variant="destructive" className={paymentPickerAmountBadgeClass}>₹{Math.round(balance).toLocaleString('en-IN')}</Badge>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <AdaptivePaymentMethodPicker
          label={<span className="text-xs">Payment Method</span>}
          value={paymentMethod}
          onChange={setPaymentMethod}
          methods={DEFAULT_RECEIPT_PAYMENT_METHODS.filter((m) => m.value !== "other")}
          triggerClassName="h-9 text-xs"
        />

        {/* Amount */}
        <div className="space-y-1">
          <Label className="text-xs">Amount</Label>
          <Input type="number" step="0.01" placeholder="₹ Amount" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-9 text-xs" />
        </div>
      </div>

      {paymentExceedsCap && (
        <p className="text-xs text-destructive">
          {formatPaymentExceedsOutstandingMessage(selectedPaymentCap)}
        </p>
      )}

      {paymentMethod === 'cheque' && (
        <div className="space-y-1">
          <Label className="text-xs">Cheque Number</Label>
          <Input placeholder="Cheque no." value={chequeNumber} onChange={(e) => setChequeNumber(e.target.value)} className="h-9 text-xs" />
          <Label className="text-xs">Cheque Date</Label>
          <Input type="date" aria-label="Cheque date" value={chequeDate} onChange={(e) => setChequeDate(e.target.value)} className="h-9 text-xs" />
        </div>
      )}
      {(paymentMethod === 'upi' || paymentMethod === 'bank_transfer') && (
        <div className="space-y-1">
          <Label className="text-xs">Transaction ID</Label>
          <Input placeholder="UTR / Ref ID" value={transactionId} onChange={(e) => setTransactionId(e.target.value)} className="h-9 text-xs" />
        </div>
      )}

      <div className="space-y-1">
        <Label className="text-xs">Description (optional)</Label>
        <Textarea placeholder="Payment note" value={description} onChange={(e) => setDescription(e.target.value)} className="text-xs min-h-[40px] resize-none" />
      </div>

      <Button
        onClick={() => createVoucher.mutate()}
        disabled={createVoucher.isPending || !referenceId || !amount || paymentExceedsCap}
        className={cn("w-full h-9 text-xs gap-1", showSaved ? "bg-emerald-600 hover:bg-emerald-700" : "")}
      >
        {showSaved ? <><CheckCircle2 className="h-3 w-3" /> Saved</> : <><Plus className="h-3 w-3" /> {createVoucher.isPending ? "Saving..." : "Record Payment"}</>}
      </Button>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// SUPPLIER PAYMENT FORM (Compact)
// ═══════════════════════════════════════════════════════════════
function SupplierPaymentForm({ organizationId }: { organizationId: string }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [voucherDate, setVoucherDate] = useState<Date>(new Date());
  const [referenceId, setReferenceId] = useState("");
  const [selectedBillIds, setSelectedBillIds] = useState<string[]>([]);
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [chequeNumber, setChequeNumber] = useState("");
  const [transactionId, setTransactionId] = useState("");
  const [description, setDescription] = useState("");
  const [supplierSearchOpen, setSupplierSearchOpen] = useState(false);
  const [supplierSearchTerm, setSupplierSearchTerm] = useState("");
  const [showSaved, setShowSaved] = useState(false);

  const { data: suppliersWithBalance } = useQuery({
    queryKey: ["suppliers-with-balance", organizationId],
    queryFn: async () => {
      const allSuppliers = await fetchAllSuppliers(organizationId);
      const { balanceMap } = await loadSupplierBalanceMapForOrg(supabase, organizationId);
      return (
        allSuppliers
          ?.filter((s: any) => (safeMapGet(balanceMap, s.id)?.balance ?? 0) > 0.01)
          .map((s: any) => ({
            ...s,
            outstandingBalance: safeMapGet(balanceMap, s.id)?.balance ?? 0,
          })) || []
      );
    },
    enabled: !!organizationId,
  });

  const { data: supplierBills } = useQuery({
    queryKey: ["supplier-bills", referenceId],
    queryFn: async () => {
      const { data } = await everyRow(supabase.from("purchase_bills").select("id, software_bill_no, supplier_invoice_no, bill_date, net_amount, paid_amount, payment_status").eq("supplier_id", referenceId).is("deleted_at", null).order("bill_date", { ascending: false }));
      return data?.filter(b => (b.net_amount || 0) - (b.paid_amount || 0) > 0) || [];
    },
    enabled: !!referenceId,
  });

  useEffect(() => {
    if (selectedBillIds.length > 0 && supplierBills) {
      const total = supplierBills.filter(b => selectedBillIds.includes(b.id)).reduce((sum, b) => sum + ((b.net_amount || 0) - (b.paid_amount || 0)), 0);
      setAmount(total.toFixed(2));
    }
  }, [selectedBillIds, supplierBills]);

  const resetForm = () => {
    setVoucherDate(new Date());
    setReferenceId("");
    setSelectedBillIds([]);
    setAmount("");
    setPaymentMethod("cash");
    setChequeNumber("");
    setTransactionId("");
    setDescription("");
  };

  const createVoucher = useMutation({
    mutationFn: async () => {
      if (!referenceId) throw new Error("Please select a supplier");
      if (!amount || parseFloat(amount) <= 0) throw new Error("Enter valid amount");
      const paymentAmount = parseFloat(amount);

      const supplierName =
        suppliersWithBalance?.find((s) => s.id === referenceId)?.supplier_name || "Supplier";
      const overpayConfirmed = await confirmSupplierOverpaymentIfNeeded(supabase, {
        organizationId,
        supplierId: referenceId,
        supplierName,
        proposedSettlement: paymentAmount,
        selectedBillIds: selectedBillIds,
      });
      if (!overpayConfirmed) {
        throw new Error("Payment cancelled");
      }

      let remainingAmount = paymentAmount;
      const processedBills: any[] = [];

      if (selectedBillIds.length > 0) {
        for (const billId of selectedBillIds) {
          if (remainingAmount <= 0) break;
          const bill = supplierBills?.find(b => b.id === billId);
          if (!bill) continue;
          const outstanding = (bill.net_amount || 0) - (bill.paid_amount || 0);
          const amountToApply = Math.min(remainingAmount, outstanding);
          if (amountToApply <= 0) continue;
          const newPaid = (bill.paid_amount || 0) + amountToApply;
          const newStatus =
            newPaid >= (bill.net_amount || 0) - 0.01 ? "paid" : newPaid > 0.01 ? "partial" : "unpaid";
          // Bills are updated only after the payment vouchers below are saved.
          processedBills.push({ bill, amountApplied: amountToApply, newPaid, newStatus });
          remainingAmount -= amountToApply;
        }
      }

      // Checked, and replaced below if another cashier takes the number first.
      let voucherNumber = await generateVoucherNumber(supabase, "payment", format(voucherDate, "yyyy-MM-dd"));

      let paymentDetails = '';
      if (paymentMethod === 'cheque' && chequeNumber) paymentDetails = ` | Cheque No: ${chequeNumber}`;
      else if ((paymentMethod === 'upi' || paymentMethod === 'bank_transfer') && transactionId) paymentDetails = ` | Transaction ID: ${transactionId}`;

      // One voucher per bill, linked by reference_id = bill.id, plus a supplier-id row
      // for any true remainder. Previously this wrote a single supplier-id voucher while
      // also bumping each bill's paid_amount, so the reader had to guess from the
      // description whether the two were the same cash — and a custom note made it guess
      // wrong, double-counting the payment. See supplierPaymentVoucherRows.ts.
      const voucherRows = buildSupplierPaymentVoucherRows({
        supplierId: referenceId,
        paymentAmount,
        allocations: processedBills.map((p) => ({ bill: p.bill, amountApplied: p.amountApplied })),
      });

      // A bill is marked paid only after its payment voucher (and its ledger entry) exists;
      // a failed insert removes the vouchers already written so nothing is half-recorded.
      const postLedger = await isAccountingEngineOnForOrg(organizationId, supabase);
      const voucherDateYmd = format(voucherDate, "yyyy-MM-dd");
      const insertedVoucherIds: string[] = [];
      const undoInserted = async () => {
        for (const vid of insertedVoucherIds) {
          await deleteJournalEntryByReference(organizationId, "SupplierPayment", vid, supabase);
          await rollbackStep("floating-payments:voucher", () => supabase.from("voucher_entries").delete().eq("id", vid), { organizationId: organizationId, recordId: vid });
        }
      };
      for (const row of voucherRows) {
        const voucherDescription = supplierPaymentVoucherDescription({
          row,
          userDescription: description,
          supplierName,
          paymentDetails,
        });
        const { data: ins, error: voucherError, voucherNumber: usedNumber } = await insertVoucherRetryingNumber(supabase, {
          type: "payment",
          date: voucherDateYmd,
          baseNumber: voucherNumber,
          write: (base) => supabase.from("voucher_entries").insert({
          organization_id: organizationId,
          voucher_number: `${base}${row.voucherNumberSuffix}`,
          voucher_type: "payment",
          voucher_date: voucherDateYmd,
          reference_type: "supplier",
          reference_id: row.referenceId,
          description: voucherDescription,
          total_amount: row.amount,
          payment_method: paymentMethod,
          created_by: user?.id ?? null,
        }).select("id").single(),
        });
        if (voucherError || !ins?.id) {
          await undoInserted();
          throw voucherError ?? new Error("Supplier payment voucher insert failed");
        }
        voucherNumber = usedNumber;
        insertedVoucherIds.push(ins.id);
        if (postLedger) {
          try {
            await recordSupplierPaymentJournalEntry(
              ins.id,
              organizationId,
              row.amount,
              0,
              paymentMethod,
              voucherDateYmd,
              voucherDescription,
              supabase,
            );
          } catch (glErr) {
            await undoInserted();
            throw glErr;
          }
        }
      }

      for (const p of processedBills) {
        const { error: billError } = await supabase
          .from("purchase_bills")
          .update({ paid_amount: p.newPaid, payment_status: p.newStatus })
          .eq("id", p.bill.id);
        if (billError) throw billError;
      }
    },
    onSuccess: () => {
      toast.success("Supplier payment recorded");
      setShowSaved(true);
      setTimeout(() => setShowSaved(false), 3000);
      // Purchase dashboard, Supplier Payment tab, ledger and dues; pings other tabs.
      invalidateSupplierPaymentViewsAfterMutation(queryClient, organizationId);
      resetForm();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-xs">Date</Label>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="w-full justify-start text-left text-xs h-9">
                <CalendarIcon className="mr-1 h-3 w-3" />
                {format(voucherDate, "dd/MM/yyyy")}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar mode="single" selected={voucherDate} onSelect={(d) => d && setVoucherDate(d)} initialFocus className="p-3 pointer-events-auto" />
            </PopoverContent>
          </Popover>
        </div>

        <AdaptiveSupplierPicker
          label={<span className="text-xs">Supplier</span>}
          open={supplierSearchOpen}
          onOpenChange={setSupplierSearchOpen}
          selectedId={referenceId || null}
          selectedLabel={suppliersWithBalance?.find((s) => s.id === referenceId)?.supplier_name || ""}
          placeholder="Select supplier..."
          searchTerm={supplierSearchTerm}
          onSearchTermChange={setSupplierSearchTerm}
          options={(suppliersWithBalance ?? []).map((s) => ({
            id: s.id,
            supplier_name: s.supplier_name,
            phone: s.phone,
            outstandingBalance: s.outstandingBalance,
          }))}
          onSelect={(s) => {
            setReferenceId(s.id);
            setSelectedBillIds([]);
            setAmount("");
          }}
          triggerClassName="h-9 text-xs"
        />
      </div>

      {/* Bill selection */}
      {referenceId && supplierBills && supplierBills.length > 0 && (
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label className="text-xs">Select Bills (Optional)</Label>
            {selectedBillIds.length > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => { setSelectedBillIds([]); setAmount(""); }} className="h-6 text-xs px-2">
                <X className="h-3 w-3 mr-1" /> Clear
              </Button>
            )}
          </div>
          <div className="border rounded max-h-[min(420px,44vh)] overflow-y-auto bg-white dark:bg-background">
            {supplierBills.map(bill => {
              const outstanding = (bill.net_amount || 0) - (bill.paid_amount || 0);
              const isSelected = selectedBillIds.includes(bill.id);
              return (
                <div key={bill.id} className={cn("flex items-center gap-2 p-2 cursor-pointer border-b last:border-b-0", isSelected && "bg-primary/5")}
                  onClick={() => setSelectedBillIds(prev => prev.includes(bill.id) ? prev.filter(id => id !== bill.id) : [...prev, bill.id])}>
                  <Checkbox checked={isSelected} className="h-3.5 w-3.5" />
                  <span className={cn("flex-1 min-w-0 truncate", paymentPickerRefClass)}>{bill.software_bill_no || bill.supplier_invoice_no || bill.id.slice(0, 8)}</span>
                  <span className="text-sm text-muted-foreground shrink-0">{bill.bill_date ? format(new Date(bill.bill_date), "dd/MM") : "-"}</span>
                  <Badge variant="destructive" className={paymentPickerAmountBadgeClass}>₹{Math.round(outstanding).toLocaleString('en-IN')}</Badge>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <AdaptivePaymentMethodPicker
          label={<span className="text-xs">Payment Method</span>}
          value={paymentMethod}
          onChange={setPaymentMethod}
          methods={DEFAULT_RECEIPT_PAYMENT_METHODS.filter((m) =>
            ["cash", "bank_transfer", "cheque", "upi"].includes(m.value)
          )}
          triggerClassName="h-9 text-xs"
        />
        <div className="space-y-1">
          <Label className="text-xs">Amount</Label>
          <Input type="number" step="0.01" placeholder="₹ Amount" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-9 text-xs" />
        </div>
      </div>

      {paymentMethod === 'cheque' && (
        <div className="space-y-1">
          <Label className="text-xs">Cheque Number</Label>
          <Input placeholder="Cheque no." value={chequeNumber} onChange={(e) => setChequeNumber(e.target.value)} className="h-9 text-xs" />
        </div>
      )}
      {(paymentMethod === 'upi' || paymentMethod === 'bank_transfer') && (
        <div className="space-y-1">
          <Label className="text-xs">Transaction ID</Label>
          <Input placeholder="UTR / Ref ID" value={transactionId} onChange={(e) => setTransactionId(e.target.value)} className="h-9 text-xs" />
        </div>
      )}

      <div className="space-y-1">
        <Label className="text-xs">Description (optional)</Label>
        <Textarea placeholder="Payment note" value={description} onChange={(e) => setDescription(e.target.value)} className="text-xs min-h-[40px] resize-none" />
      </div>

      <Button
        onClick={() => createVoucher.mutate()}
        disabled={createVoucher.isPending || !referenceId || !amount}
        className={cn("w-full h-9 text-xs gap-1", showSaved ? "bg-emerald-600 hover:bg-emerald-700" : "")}
      >
        {showSaved ? <><CheckCircle2 className="h-3 w-3" /> Saved</> : <><Plus className="h-3 w-3" /> {createVoucher.isPending ? "Saving..." : "Record Payment"}</>}
      </Button>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// EXPENSE FORM (Compact)
// ═══════════════════════════════════════════════════════════════
const POS_EXPENSE_PAYMENT_METHODS = DEFAULT_RECEIPT_PAYMENT_METHODS.filter(
  (m) => m.value !== "other" && m.value !== "online",
);

function ExpenseForm({ organizationId }: { organizationId: string }) {
  const queryClient = useQueryClient();
  const [voucherDate, setVoucherDate] = useState<Date>(new Date());
  const [category, setCategory] = useState("");
  const [customCategory, setCustomCategory] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [amount, setAmount] = useState("");
  const [showSaved, setShowSaved] = useState(false);

  const { data: categories } = useQuery({
    queryKey: ["expense-categories", organizationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("expense_categories")
        .select("id, name, ledger_account_id")
        .eq("organization_id", organizationId)
        .eq("is_active", true)
        .order("display_order");
      if (error) throw error;
      return data || [];
    },
    enabled: !!organizationId,
  });

  const addCategory = useMutation({
    mutationFn: async (rawName: string) => {
      const name = rawName.trim();
      if (!name) throw new Error("Enter a category name");
      const { error } = await supabase.from("expense_categories").upsert(
        { organization_id: organizationId, name, is_active: true },
        { onConflict: "organization_id,name" },
      );
      if (error) throw error;
      return name;
    },
    onSuccess: (name) => {
      toast.success(`Category "${name}" added`);
      void queryClient.invalidateQueries({ queryKey: ["expense-categories", organizationId] });
      setCategory(name);
      setCustomCategory("");
    },
    onError: (e: Error) => toast.error(e.message || "Could not add category"),
  });

  const { data: recentExpenses } = useQuery({
    queryKey: ["recent-expenses", organizationId],
    queryFn: async () => {
      const { data } = await supabase.from("voucher_entries").select("id, voucher_number, voucher_date, voucher_type, total_amount, description, category, payment_method").eq("organization_id", organizationId).eq("reference_type", "expense").is("deleted_at", null).order("created_at", { ascending: false }).limit(5);
      return data || [];
    },
    enabled: !!organizationId,
  });

  const selectedCategoryName = category === "__custom__" ? customCategory.trim() : category;

  const createExpense = useMutation({
    mutationFn: async () => {
      if (!selectedCategoryName) throw new Error("Select an expense category");
      if (!amount || parseFloat(amount) <= 0) throw new Error("Enter valid amount");
      const { data: inserted, error: insErr } = await insertVoucherRetryingNumber(supabase, {
        type: "expense",
        date: format(voucherDate, "yyyy-MM-dd"),
        // A number another cashier took in the meantime is replaced by a fresh one.
        write: (voucherNumber) => supabase
        .from("voucher_entries")
        .insert({
          organization_id: organizationId,
          voucher_number: voucherNumber,
          voucher_type: "expense",
          voucher_date: format(voucherDate, "yyyy-MM-dd"),
          reference_type: "expense",
          category: selectedCategoryName,
          description: selectedCategoryName,
          total_amount: parseFloat(amount),
          payment_method: paymentMethod,
        })
        .select("id")
        .single(),
      });
      if (insErr) throw insErr;

      if (category === "__custom__" && customCategory.trim()) {
        const { error: catErr } = await supabase.from("expense_categories").upsert(
          { organization_id: organizationId, name: customCategory.trim(), is_active: true },
          { onConflict: "organization_id,name" },
        );
        if (catErr) {
          toast.error(`Expense saved, but category could not be added: ${catErr.message}`);
        }
      }

      const acctSettings = await getAccountingEngineSettingsRow(organizationId, supabase);
      const postLedger = isAccountingEngineEnabled(
        acctSettings as { accounting_engine_enabled?: boolean } | null
      );
      if (postLedger && inserted?.id) {
        const categoryLedgerId =
          categories?.find((c) => c.name === selectedCategoryName)?.ledger_account_id ?? null;
        try {
          await recordExpenseVoucherJournalEntry(
            inserted.id,
            organizationId,
            parseFloat(amount),
            paymentMethod,
            format(voucherDate, "yyyy-MM-dd"),
            selectedCategoryName,
            supabase,
            categoryLedgerId
          );
        } catch (jErr) {
          await rollbackStep("floating-payments:voucher", () => supabase.from("voucher_entries").delete().eq("id", inserted.id), { organizationId: organizationId, recordId: inserted.id });
          throw jErr;
        }
      }
    },
    onSuccess: () => {
      toast.success("Expense recorded");
      setShowSaved(true);
      setTimeout(() => setShowSaved(false), 3000);
      void queryClient.invalidateQueries({ queryKey: ["voucher-entries"] });
      void queryClient.invalidateQueries({ queryKey: ["recent-expenses"] });
      void queryClient.invalidateQueries({ queryKey: ["journal-vouchers"] });
      void queryClient.invalidateQueries({ queryKey: ["expense-categories"] });
      void queryClient.invalidateQueries({ queryKey: ["expense-vouchers"] });
      void queryClient.invalidateQueries({ queryKey: ["cashier-report-vouchers"] });
      void queryClient.invalidateQueries({ queryKey: ["cashier-report-expenses"] });
      setVoucherDate(new Date());
      setCategory("");
      setCustomCategory("");
      setPaymentMethod("cash");
      setAmount("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-xs">Date</Label>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="w-full justify-start text-left text-xs h-9">
                <CalendarIcon className="mr-1 h-3 w-3" />
                {format(voucherDate, "dd/MM/yyyy")}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar mode="single" selected={voucherDate} onSelect={(d) => d && setVoucherDate(d)} initialFocus className="p-3 pointer-events-auto" />
            </PopoverContent>
          </Popover>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Category</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="h-9 text-xs">
              <SelectValue placeholder="Select category" />
            </SelectTrigger>
            <SelectContent>
              {(categories || []).map((c) => (
                <SelectItem key={c.id} value={c.name} className="text-xs">{c.name}</SelectItem>
              ))}
              <SelectItem value="__custom__" className="text-xs text-primary">+ Add New Category</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {category === "__custom__" && (
        <div className="flex gap-1">
          <Input
            placeholder="New category name"
            value={customCategory}
            onChange={(e) => setCustomCategory(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addCategory.mutate(customCategory);
              }
            }}
            className="h-9 text-xs"
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-9 text-xs shrink-0"
            disabled={addCategory.isPending || !customCategory.trim()}
            onClick={() => addCategory.mutate(customCategory)}
          >
            {addCategory.isPending ? "Adding…" : "Add"}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <AdaptivePaymentMethodPicker
          label={<span className="text-xs">Paid by</span>}
          value={paymentMethod}
          onChange={setPaymentMethod}
          methods={POS_EXPENSE_PAYMENT_METHODS}
          triggerClassName="h-9 text-xs"
          sheetTitle="Expense paid by"
        />
        <div className="space-y-1">
          <Label className="text-xs">Amount</Label>
          <Input type="number" step="0.01" placeholder="₹ Amount" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-9 text-xs" />
        </div>
      </div>

      <Button
        onClick={() => createExpense.mutate()}
        disabled={createExpense.isPending || !selectedCategoryName || !amount}
        className={cn("w-full h-9 text-xs gap-1", showSaved ? "bg-emerald-600 hover:bg-emerald-700" : "")}
      >
        {showSaved ? <><CheckCircle2 className="h-3 w-3" /> Saved</> : <><Plus className="h-3 w-3" /> {createExpense.isPending ? "Saving..." : "Record Expense"}</>}
      </Button>

      {/* Recent Expenses */}
      {recentExpenses && recentExpenses.length > 0 && (
        <div className="mt-3">
          <Label className="text-xs text-muted-foreground mb-1 block">Recent Expenses</Label>
          <div className="border rounded text-xs">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs h-7 px-2">Date</TableHead>
                  <TableHead className="text-xs h-7 px-2">Category</TableHead>
                  <TableHead className="text-xs h-7 px-2">Paid by</TableHead>
                  <TableHead className="text-xs h-7 px-2 text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentExpenses.map(exp => (
                  <TableRow key={exp.id}>
                    <TableCell className="text-xs py-1 px-2">{format(new Date(exp.voucher_date), "dd/MM")}</TableCell>
                    <TableCell className="text-xs py-1 px-2 truncate max-w-[120px]">{exp.category || exp.description}</TableCell>
                    <TableCell className="text-xs py-1 px-2 capitalize">{(exp.payment_method || "cash").replace("_", " ")}</TableCell>
                    <TableCell className="text-xs py-1 px-2 text-right">₹{Number(exp.total_amount).toLocaleString('en-IN')}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}
