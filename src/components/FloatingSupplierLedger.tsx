import { everyRow } from "@/lib/data/everyRow";
import { useState, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { Printer, MessageCircle, Calendar, FileText, IndianRupee, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { fetchSupplierBalanceSnapshot } from "@/utils/supplierBalanceUtils";
import {
  supplierCreditNoteLedgerDebit,
  supplierCreditNoteLedgerDescriptionFromCn,
} from "@/utils/purchaseSupplierLedgerCn";
import { buildAppliedReturnAdjustByBillIdMap } from "@/utils/purchaseBillReturnAdjust";
import { linkedBillDisplayNo } from "@/utils/purchaseReturnCnDisplay";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { textNamesBillNumber } from "@/utils/billNumberText";

interface FloatingSupplierLedgerProps {
  isOpen: boolean;
  onClose: () => void;
  supplierId: string;
  supplierName: string;
  supplierPhone?: string | null;
  organizationId: string;
}

interface Transaction {
  id: string;
  date: string;
  type: "bill" | "payment" | "credit_note" | "purchase_return";
  reference: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
}

export const FloatingSupplierLedger = ({
  isOpen,
  onClose,
  supplierId,
  supplierName,
  supplierPhone,
  organizationId,
}: FloatingSupplierLedgerProps) => {
  const printRef = useRef<HTMLDivElement>(null);
  const { sendWhatsApp } = useWhatsAppSend();

  // Fetch supplier details
  const { data: supplier } = useQuery({
    queryKey: ["floating-supplier-detail", supplierId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("suppliers")
        .select("*")
        .eq("id", supplierId)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: isOpen && !!supplierId,
  });

  // Fetch all data needed for ledger
  const { data: ledgerData, isLoading } = useQuery({
    queryKey: ["floating-supplier-ledger", supplierId, organizationId],
    queryFn: async () => {
      // Purchase bills
      const { data: bills, error: billsError } = await everyRow(supabase
        .from("purchase_bills")
        .select("*")
        .eq("supplier_id", supplierId)
        .is("deleted_at", null)
        .or("is_cancelled.is.null,is_cancelled.eq.false")
        .order("bill_date", { ascending: true }));
      if (billsError) throw billsError;

      const billIds = bills?.map((b) => b.id) || [];

      const { data: purchaseReturnsData } = await everyRow(supabase
        .from("purchase_returns" as any)
        .select(
          "id, return_number, return_date, net_amount, credit_status, credit_note_id, linked_bill_id, credit_available_balance, created_at"
        )
        .eq("supplier_id", supplierId)
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .order("return_date", { ascending: true }));

      // Voucher payments (bill-linked)
      let vouchersData: any[] = [];
      if (billIds.length > 0) {
        // In batches of 200 bill ids (one request with every id failed for big suppliers).
        vouchersData = (
          await fetchInIdBatches<any>(billIds, (ids) =>
            supabase
              .from("voucher_entries")
              .select("*")
              .eq("organization_id", organizationId)
              .eq("reference_type", "supplier")
              .eq("voucher_type", "payment")
              .is("deleted_at", null)
              .in("reference_id", ids)
              .order("id"),
          )
        ).sort((a: any, b: any) => String(a.voucher_date || "").localeCompare(String(b.voucher_date || "")));
      }

      // Opening balance payments (reference_id = supplier_id)
      const { data: openingPayments, error: openingError } = await everyRow(supabase
        .from("voucher_entries")
        .select("*")
        .eq("reference_type", "supplier")
        .eq("reference_id", supplierId)
        .eq("voucher_type", "payment")
        .is("deleted_at", null)
        .order("voucher_date", { ascending: true }));
      if (openingError) throw openingError;

      // Credit notes
      const { data: creditNotes, error: cnError } = await everyRow(supabase
        .from("voucher_entries")
        .select("*")
        .eq("reference_type", "supplier")
        .eq("reference_id", supplierId)
        .eq("voucher_type", "credit_note")
        .is("deleted_at", null)
        .order("voucher_date", { ascending: true }));
      if (cnError) throw cnError;

      // Fetch refunds received from supplier (when CN is marked 'refunded')
      const { data: supplierRefunds } = await everyRow(supabase
        .from('voucher_entries').select('*')
        .eq('reference_type', 'supplier').eq('reference_id', supplierId)
        .eq('voucher_type', 'receipt').is('deleted_at', null)
        .order('voucher_date', { ascending: true }));

      return {
        bills: bills || [],
        vouchersData,
        openingPayments: openingPayments || [],
        creditNotes: creditNotes || [],
        supplierRefunds: supplierRefunds || [],
        billIds,
        purchaseReturnsData: purchaseReturnsData || [],
      };
    },
    enabled: isOpen && !!supplierId && !!organizationId,
  });

  const { data: balanceSnapshot } = useQuery({
    queryKey: ["floating-supplier-balance-snap", organizationId, supplierId],
    queryFn: () => fetchSupplierBalanceSnapshot(supabase, organizationId, supplierId),
    enabled: isOpen && !!supplierId && !!organizationId,
  });

  // Build transactions (same logic as SupplierLedger)
  const transactions = useMemo<Transaction[]>(() => {
    if (!ledgerData || !supplier) return [];

    const { bills, vouchersData, openingPayments, creditNotes, supplierRefunds, billIds, purchaseReturnsData } =
      ledgerData;
    const openingBalance = supplier.opening_balance || 0;

    const creditNoteVoucherIds = new Set((creditNotes || []).map((cn: any) => cn.id));
    const unreflectedReturns = (purchaseReturnsData || []).filter(
      (pr: any) =>
        (!pr.credit_note_id || !creditNoteVoucherIds.has(pr.credit_note_id)) &&
        ["adjusted", "adjusted_outstanding", "refunded"].includes(pr.credit_status)
    );
    const pendingReturns = (purchaseReturnsData || []).filter(
      (pr: any) =>
        (!pr.credit_note_id || !creditNoteVoucherIds.has(pr.credit_note_id)) &&
        (pr.credit_status === "pending" || !pr.credit_status)
    );

    const voucherPaymentsByBillId: Record<string, number> = {};
    vouchersData.forEach((v: any) => {
      if (v.reference_id) {
        voucherPaymentsByBillId[v.reference_id] = (voucherPaymentsByBillId[v.reference_id] || 0) + (v.total_amount || 0);
      }
    });

    // Return credit already folded into bill.paid_amount but rendered as its own
    // CN / purchase-return row — exclude it from "Payment at purchase".
    const returnAdjustByBillId = buildAppliedReturnAdjustByBillIdMap(
      (purchaseReturnsData || []) as unknown as Parameters<typeof buildAppliedReturnAdjustByBillIdMap>[0],
    );

    const billById = new Map(
      (bills || []).map((b: any) => [
        b.id,
        { software_bill_no: b.software_bill_no, supplier_invoice_no: b.supplier_invoice_no },
      ])
    );

    const billRefs = (bills || [])
      .map((b: any) => b.software_bill_no || b.supplier_invoice_no)
      .filter(Boolean);
    const trueOpeningPayments = (openingPayments || []).filter(
      (v: any) => !billRefs.some((r: string) => textNamesBillNumber(v.description, r))
    );
    const allVouchers = [...vouchersData, ...trueOpeningPayments];

    const allTransactions: Transaction[] = [];
    let runningBalance = openingBalance;

    if (openingBalance !== 0) {
      allTransactions.push({
        id: "opening-balance",
        date: "1900-01-01",
        type: "bill",
        reference: "Opening",
        description: "Opening Balance (Carried Forward)",
        debit: 0,
        credit: openingBalance,
        balance: runningBalance,
      });
    }

    const combined = [
      ...bills.map((bill: any) => ({ date: bill.bill_date, type: "bill" as const, data: bill })),
      ...allVouchers.map((v: any) => ({ date: v.voucher_date, type: "payment" as const, data: v })),
      ...(creditNotes || []).map((cn: any) => ({ date: cn.voucher_date, type: "credit_note" as const, data: cn })),
      ...(supplierRefunds || []).map((r: any) => ({ date: r.voucher_date, type: "refund_received" as const, data: r })),
      ...(unreflectedReturns || []).map((pr: any) => ({
        date: pr.return_date,
        type: "purchase_return" as const,
        data: pr,
      })),
      ...(pendingReturns || []).map((pr: any) => ({
        date: pr.return_date,
        type: "purchase_return_pending" as const,
        data: pr,
      })),
    ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    combined.forEach((item) => {
      if (item.type === "bill") {
        const bill = item.data as any;
        runningBalance += bill.net_amount;
        allTransactions.push({
          id: bill.id,
          date: bill.bill_date,
          type: "bill",
          reference: bill.supplier_invoice_no || bill.software_bill_no || "N/A",
          description: `Purchase Bill - ${bill.payment_status || "pending"}`,
          debit: 0,
          credit: bill.net_amount,
          balance: runningBalance,
        });

        const totalPaidOnBill = bill.paid_amount || 0;
        const voucherPmts = voucherPaymentsByBillId[bill.id] || 0;
        const billRef = bill.software_bill_no || bill.supplier_invoice_no || "";
        const legacyVoucherPayments = billRef
          ? (openingPayments || [])
              .filter((v: any) => textNamesBillNumber(v.description, billRef))
              .reduce((s: number, v: any) => s + (Number(v.total_amount) || 0), 0)
          : 0;
        const paidAtPurchase = Math.max(0, totalPaidOnBill - voucherPmts - legacyVoucherPayments);
        const returnAdjustOnBill = returnAdjustByBillId.get(bill.id) || 0;
        const cashAtPurchase = Math.max(0, paidAtPurchase - returnAdjustOnBill);
        if (cashAtPurchase > 0) {
          runningBalance -= cashAtPurchase;
          allTransactions.push({
            id: `${bill.id}-payment-at-purchase`,
            date: bill.bill_date,
            type: "payment",
            reference: bill.supplier_invoice_no || bill.software_bill_no || "N/A",
            description: "Payment at purchase",
            debit: cashAtPurchase,
            credit: 0,
            balance: runningBalance,
          });
        }
      } else if (item.type === "credit_note") {
        const cn = item.data as any;
        const prLinked = (purchaseReturnsData || []).filter(
          (pr: any) => pr.credit_note_id === cn.id
        );
        const cnEffect = supplierCreditNoteLedgerDebit(
          Number(cn.total_amount) || 0,
          prLinked as unknown as Parameters<typeof supplierCreditNoteLedgerDebit>[1]
        );
        runningBalance -= cnEffect;
        allTransactions.push({
          id: cn.id,
          date: cn.voucher_date,
          type: "credit_note",
          reference: cn.voucher_number,
          description: supplierCreditNoteLedgerDescriptionFromCn(cn, prLinked as unknown as Parameters<typeof supplierCreditNoteLedgerDescriptionFromCn>[1], billById),
          debit: cnEffect,
          credit: 0,
          balance: runningBalance,
        });
      } else if (item.type === "refund_received") {
        // Money back from the supplier raises the payable again (the CN already lowered it).
        const r = item.data as any;
        const refundAmt = Number(r.total_amount) || 0;
        runningBalance += refundAmt;
        allTransactions.push({
          id: r.id,
          date: r.voucher_date,
          type: "payment",
          reference: r.voucher_number,
          description: r.description || "Refund Received from Supplier",
          debit: 0,
          credit: refundAmt,
          balance: runningBalance,
        });
      } else if (item.type === "purchase_return") {
        const pr = item.data as any;
        const amount = Number(pr.net_amount) || 0;
        runningBalance -= amount;
        let description = `Purchase Return - ${pr.return_number}`;
        if (pr.credit_status === "adjusted_outstanding") description += ` (Adj. Outstanding)`;
        else if (pr.credit_status === "adjusted") description += ` (Adj. Against Bill)`;
        else if (pr.credit_status === "refunded") description += ` (Refunded)`;
        else description += ` (Pending)`;
        allTransactions.push({
          id: `pr-${pr.id}`,
          date: pr.return_date,
          type: "credit_note",
          reference: pr.return_number,
          description,
          debit: amount,
          credit: 0,
          balance: runningBalance,
        });
      } else if (item.type === "purchase_return_pending") {
        const pr = item.data as any;
        allTransactions.push({
          id: `pr-pending-${pr.id}`,
          date: pr.return_date,
          type: "purchase_return",
          reference: pr.return_number,
          description: `Purchase Return - ${pr.return_number} (Pending — not adjusted)`,
          debit: 0,
          credit: 0,
          balance: runningBalance,
        });
      } else {
        const voucher = item.data as any;
        runningBalance -= voucher.total_amount;
        const isOpeningBalancePayment = !billIds.includes(voucher.reference_id);
        const relatedBill = !isOpeningBalancePayment ? bills?.find((b: any) => b.id === voucher.reference_id) : null;
        const billRef = relatedBill ? ` - for ${relatedBill.supplier_invoice_no || relatedBill.software_bill_no}` : "";
        allTransactions.push({
          id: voucher.id,
          date: voucher.voucher_date,
          type: "payment",
          reference: voucher.voucher_number,
          description: isOpeningBalancePayment
            ? voucher.description || "Opening balance payment"
            : (voucher.description || "Payment made") + billRef,
          debit: voucher.total_amount,
          credit: 0,
          balance: runningBalance,
        });
      }
    });

    return allTransactions;
  }, [ledgerData, supplier]);

  // Summary calculations
  const summary = useMemo(() => {
    const totalDebit = Math.round(transactions.reduce((sum, t) => sum + t.debit, 0));
    const totalCredit = Math.round(transactions.reduce((sum, t) => sum + t.credit, 0));
    const totalCreditNoteAdjust = Math.round(transactions.filter((t) => t.type === "credit_note").reduce((sum, t) => sum + t.debit, 0));
    const timelineBalance = transactions[transactions.length - 1]?.balance ?? 0;
    const finalBalance = balanceSnapshot?.balance ?? timelineBalance;
    return { totalDebit, totalCredit, totalCreditNoteAdjust, finalBalance };
  }, [transactions, balanceSnapshot?.balance]);

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `${supplierName}_Ledger_${format(new Date(), "dd-MM-yyyy")}`,
  });

  const handleWhatsApp = () => {
    if (!supplierPhone) return;
    const balance = summary.finalBalance;
    const message = `Dear ${supplierName},\n\nYour current ledger balance is ₹${Math.abs(balance).toLocaleString("en-IN")} ${balance > 0 ? "(Payable)" : balance < 0 ? "(Advance)" : "(Settled)"}.\n\nTotal Purchases: ₹${summary.totalCredit.toLocaleString("en-IN")}\nTotal Paid: ₹${summary.totalDebit.toLocaleString("en-IN")}\n\nThank you.`;
    const cleanPhone = supplierPhone.replace(/\D/g, "");
    const phone = cleanPhone.startsWith("91") ? cleanPhone : `91${cleanPhone}`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, "_blank");
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-xl">{supplierName}</DialogTitle>
              <DialogDescription className="flex items-center gap-2">
                Supplier Ledger
                {supplierPhone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="h-3 w-3" /> {supplierPhone}
                  </span>
                )}
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2 mr-6">
              <Button variant="outline" size="sm" onClick={() => handlePrint()}>
                <Printer className="h-4 w-4 mr-1" /> Print
              </Button>
              {supplierPhone && (
                <Button variant="outline" size="sm" onClick={handleWhatsApp} className="text-green-600 border-green-300 hover:bg-green-50">
                  <MessageCircle className="h-4 w-4 mr-1" /> WhatsApp
                </Button>
              )}
            </div>
          </div>
        </DialogHeader>

        {/* Summary Cards */}
        <div className="grid grid-cols-4 gap-3 mb-2">
          <Card className="border-l-4 border-l-blue-500">
            <CardContent className="p-3">
              <span className="text-xs text-muted-foreground">Total Purchases</span>
              <p className="text-lg font-bold">₹{summary.totalCredit.toLocaleString("en-IN")}</p>
            </CardContent>
          </Card>
          <Card className="border-l-4 border-l-green-500">
            <CardContent className="p-3">
              <span className="text-xs text-muted-foreground">Total Paid</span>
              <p className="text-lg font-bold text-green-600">₹{summary.totalDebit.toLocaleString("en-IN")}</p>
            </CardContent>
          </Card>
          <Card className="border-l-4 border-l-purple-500">
            <CardContent className="p-3">
              <span className="text-xs text-muted-foreground">Payment Rate</span>
              <p className="text-lg font-bold">
                {summary.totalCredit > 0 ? ((summary.totalDebit / summary.totalCredit) * 100).toFixed(1) : "0.0"}%
              </p>
            </CardContent>
          </Card>
          <Card className={`border-l-4 ${summary.finalBalance > 0 ? "border-l-red-500" : "border-l-green-500"}`}>
            <CardContent className="p-3">
              <span className="text-xs text-muted-foreground">Balance</span>
              <p className={cn("text-lg font-bold", summary.finalBalance > 0 ? "text-red-600" : "text-green-600")}>
                ₹{Math.abs(summary.finalBalance).toLocaleString("en-IN")}
                {summary.finalBalance > 0 ? " Payable" : summary.finalBalance < 0 ? " Advance" : ""}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Ledger Table with scrollbar */}
        <ScrollArea className="flex-1 max-h-[55vh]" showScrollbar>
          <div ref={printRef}>
            {/* Print-only styles */}
            <style dangerouslySetInnerHTML={{ __html: `
              @media print {
                .print-ledger-header { display: block !important; margin-bottom: 16px; }
                table { font-size: 12px !important; border-collapse: collapse; width: 100%; }
                th { background: #1e293b !important; color: white !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; padding: 8px !important; font-weight: 700 !important; font-size: 12px !important; }
                td { padding: 6px 8px !important; border-bottom: 1px solid #e2e8f0 !important; font-size: 12px !important; font-weight: 500 !important; color: #0f172a !important; }
                .text-green-600, .text-green-400, .dark\\:text-green-400 { color: #16a34a !important; }
                .text-red-600, .text-red-400, .dark\\:text-red-400 { color: #dc2626 !important; }
                .text-purple-600, .text-purple-400, .dark\\:text-purple-400 { color: #9333ea !important; }
                .grand-total-row { background: #f1f5f9 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; border-top: 2px solid #334155 !important; }
                .grand-total-row td { font-weight: 800 !important; font-size: 13px !important; padding: 10px 8px !important; }
              }
            ` }} />
            
            {/* Print Header (hidden on screen) */}
            <div className="hidden print-ledger-header" style={{ display: 'none' }}>
              <h2 style={{ fontSize: '20px', fontWeight: 800, color: '#0f172a', marginBottom: '4px' }}>{supplierName} - Supplier Ledger</h2>
              <p style={{ fontSize: '13px', color: '#64748b' }}>Generated on {format(new Date(), "dd MMM yyyy")}</p>
              {supplierPhone && <p style={{ fontSize: '13px', color: '#64748b' }}>Phone: {supplierPhone}</p>}
            </div>

            {isLoading ? (
              <div className="space-y-2">
                {[1, 2, 3, 4, 5].map((i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead className="font-bold text-foreground">Date</TableHead>
                    <TableHead className="font-bold text-foreground">Type</TableHead>
                    <TableHead className="font-bold text-foreground">Reference</TableHead>
                    <TableHead className="font-bold text-foreground">Description</TableHead>
                    <TableHead className="text-right font-bold text-foreground">Debit (Paid)</TableHead>
                    <TableHead className="text-right font-bold text-foreground">Credit (Bill)</TableHead>
                    <TableHead className="text-right font-bold text-foreground">Balance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {transactions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                        No transactions found
                      </TableCell>
                    </TableRow>
                  ) : (
                    transactions.map((t) => (
                      <TableRow key={t.id} className={t.id === "opening-balance" ? "bg-muted/50" : ""}>
                        <TableCell className="font-medium text-foreground">
                          <div className="flex items-center gap-1">
                            <Calendar className="h-3 w-3 text-muted-foreground" />
                            {t.id === "opening-balance" ? (
                              <span className="font-bold">Opening</span>
                            ) : (
                              format(new Date(t.date), "dd MMM yy")
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          {t.id === "opening-balance" ? (
                            <Badge variant="outline" className="bg-orange-50 dark:bg-orange-900/20 text-orange-700 dark:text-orange-400 text-xs">B/F</Badge>
                          ) : t.type === "credit_note" ? (
                            <Badge variant="outline" className="bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-400 text-xs">
                              <FileText className="h-3 w-3 mr-1" /> Credit Note
                            </Badge>
                          ) : (
                            <Badge variant={t.type === "bill" ? "default" : "secondary"} className="text-xs">
                              {t.type === "bill" ? (
                                <><FileText className="h-3 w-3 mr-1" /> Bill</>
                              ) : (
                                <><IndianRupee className="h-3 w-3 mr-1" /> Payment</>
                              )}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs font-semibold text-foreground">{t.reference}</TableCell>
                        <TableCell className="text-foreground text-xs max-w-[200px] truncate font-medium">{t.description}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {t.debit > 0 && (
                            <span className="text-green-600 dark:text-green-400 font-bold">
                              ₹{t.debit.toLocaleString("en-IN")}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {t.credit > 0 && (
                            <span className="text-red-600 dark:text-red-400 font-bold">
                              ₹{t.credit.toLocaleString("en-IN")}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className={cn(
                          "text-right font-bold tabular-nums",
                          t.balance > 0 ? "text-red-600 dark:text-red-400" :
                          t.balance < 0 ? "text-green-600 dark:text-green-400" :
                          "text-foreground"
                        )}>
                          ₹{Math.abs(t.balance).toLocaleString("en-IN")}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                  {/* Grand Total */}
                  {transactions.length > 0 && (
                    <TableRow className="grand-total-row bg-muted border-t-2 border-primary/30 sticky bottom-0">
                      <TableCell colSpan={4} className="text-right text-sm font-extrabold text-foreground">Grand Total</TableCell>
                      <TableCell className="text-right text-sm tabular-nums">
                        <span className="text-green-600 dark:text-green-400 font-extrabold">
                          ₹{summary.totalDebit.toLocaleString("en-IN")}
                        </span>
                        {summary.totalCreditNoteAdjust > 0 && (
                          <div className="text-xs text-purple-600 dark:text-purple-400 font-semibold">
                            (CN Adj: ₹{summary.totalCreditNoteAdjust.toLocaleString("en-IN")})
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-sm tabular-nums">
                        <span className="text-red-600 dark:text-red-400 font-extrabold">
                          ₹{summary.totalCredit.toLocaleString("en-IN")}
                        </span>
                      </TableCell>
                      <TableCell className={cn(
                        "text-right text-sm font-extrabold tabular-nums",
                        summary.finalBalance > 0 ? "text-red-600 dark:text-red-400" :
                        summary.finalBalance < 0 ? "text-green-600 dark:text-green-400" :
                        "text-foreground"
                      )}>
                        ₹{Math.abs(summary.finalBalance).toLocaleString("en-IN")}
                        {summary.finalBalance > 0 ? " Payable" : summary.finalBalance < 0 ? " Advance" : ""}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
};
