import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ChevronLeft, ChevronRight, MessageCircle, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useUserRoles } from "@/hooks/useUserRoles";
import { AccountsExportButtons } from "@/components/accounts/AccountsExportButtons";
import { AccountsHistoryPanel } from "@/components/accounts/AccountsHistoryPanel";
import { AccountsHistoryWindow } from "@/components/accounts/AccountsHistoryWindow";
import { useSupplierPaymentDelete } from "@/components/accounts/SupplierPaymentDeleteActions";
import { fetchSuppliersByIds } from "@/utils/supplierSearch";
import { parseReceiptPaymentDetails } from "@/utils/paymentReceiptWhatsApp";
import {
  buildSupplierPaymentWhatsAppMessage,
  supplierPaymentWhatsAppUrl,
} from "@/utils/supplierPaymentWhatsApp";
import {
  ACCOUNTS_HISTORY_PERIOD_OPTIONS,
  type AccountsHistoryPeriod,
  filterVouchersForPaymentTab,
  getAccountsHistoryPeriodBounds,
  sortVouchersNewestFirst,
  voucherDateInPeriod,
  type PaymentVoucherRow,
} from "@/utils/paymentVoucherFilters";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  vouchers: PaymentVoucherRow[] | undefined;
  onEditPayment?: (voucher: any) => void;
};

type BillRow = {
  id: string;
  supplier_id: string | null;
  supplier_name: string | null;
  supplier_invoice_no: string | null;
  software_bill_no: string | null;
};

type HistoryRow = {
  voucher: PaymentVoucherRow;
  supplierName: string;
  supplierPhone: string;
  billNo: string;
  amount: number;
  discount: number;
  method: string;
  refText: string;
};

const ROWS_PER_PAGE = 50;

const inr = (n: number) =>
  `₹${(Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function methodPillClass(method: string): string {
  if (method === "cash") return "bg-emerald-50 text-emerald-700";
  if (method === "upi") return "bg-blue-50 text-blue-700";
  if (method === "cheque") return "bg-amber-50 text-amber-700";
  if (method === "bank_transfer") return "bg-indigo-50 text-indigo-700";
  if (method === "card") return "bg-violet-50 text-violet-700";
  return "bg-slate-100 text-slate-700";
}

const entryDateTime = (value: string | null | undefined) => {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "-" : format(d, "dd/MM/yyyy, hh:mm a");
};

const paymentDate = (value: string | null | undefined) => {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ""));
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : "-";
};

/**
 * Payments → Supplier Payment: floating window with the whole supplier payment history in the
 * Sale Order Dashboard grid (slate header, column and row lines), with search, period,
 * Excel / PDF, WhatsApp payment advice to the supplier, edit and delete. Same shell and grid
 * as the Customer Receipts window (AccountsHistoryWindow + AccountsHistoryPanel `fill`).
 */
export function SupplierPaymentHistoryWindow({ open, onOpenChange, organizationId, vouchers, onEditPayment }: Props) {
  const { currentOrganization } = useOrganization();
  const { isAdmin } = useUserRoles();
  const paymentDelete = useSupplierPaymentDelete(organizationId, vouchers);
  const canDelete = isAdmin && paymentDelete.canDelete;
  const canEdit = isAdmin && !!onEditPayment;

  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<AccountsHistoryPeriod>("all");
  const [page, setPage] = useState(1);

  const payments = useMemo(
    () => sortVouchersNewestFirst(filterVouchersForPaymentTab("supplier-payment", vouchers)),
    [vouchers],
  );

  // A payment points at a purchase bill (bill payment) or at the supplier (advance / on account).
  const referenceIds = useMemo(
    () => [...new Set(payments.map((v) => String(v.reference_id || "")).filter(Boolean))].sort(),
    [payments],
  );

  const { data: lookup, isLoading: lookupLoading } = useQuery({
    queryKey: ["supplier-payment-history-lookup", organizationId, referenceIds],
    queryFn: async () => {
      const bills = await fetchInIdBatches<BillRow>(referenceIds, (slice) =>
        (supabase as any)
          .from("purchase_bills")
          .select("id, supplier_id, supplier_name, supplier_invoice_no, software_bill_no")
          .eq("organization_id", organizationId)
          .in("id", slice)
          .order("id"),
      );
      const billById = new Map(bills.map((b) => [b.id, b]));
      const supplierIds = new Set<string>();
      for (const id of referenceIds) {
        const bill = billById.get(id);
        if (bill?.supplier_id) supplierIds.add(bill.supplier_id);
        else if (!bill) supplierIds.add(id);
      }
      const suppliers = await fetchSuppliersByIds(organizationId, [...supplierIds]);
      return { billById, supplierById: new Map(suppliers.map((s) => [s.id, s])) };
    },
    enabled: open && !!organizationId && referenceIds.length > 0,
    staleTime: 2 * 60 * 1000,
  });

  const rows = useMemo<HistoryRow[]>(() => {
    return payments.map((voucher) => {
      const refId = String(voucher.reference_id || "");
      const bill = lookup?.billById.get(refId);
      const supplier = lookup?.supplierById.get(bill?.supplier_id || refId);
      const fromNote = (voucher.description || "").match(/Supplier:\s*([^|]+?)\s*(?:\||$)/i)?.[1]?.trim();
      const details = parseReceiptPaymentDetails(voucher.description);
      const refText = details.chequeNumber
        ? `Chq ${details.chequeNumber}${details.chequeDate ? ` · ${details.chequeDate}` : ""}`
        : details.transactionId || "";
      return {
        voucher,
        supplierName: supplier?.supplier_name || bill?.supplier_name || fromNote || "—",
        supplierPhone: supplier?.phone || "",
        billNo: bill ? bill.supplier_invoice_no || bill.software_bill_no || "" : "",
        amount: Number(voucher.total_amount) || 0,
        discount: Number(voucher.discount_amount) || 0,
        method: String(voucher.payment_method || "").toLowerCase(),
        refText,
      };
    });
  }, [payments, lookup]);

  const filtered = useMemo(() => {
    const bounds = getAccountsHistoryPeriodBounds(period);
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (!voucherDateInPeriod(r.voucher.voucher_date, bounds)) return false;
      if (!q) return true;
      return (
        (r.voucher.voucher_number || "").toLowerCase().includes(q) ||
        r.supplierName.toLowerCase().includes(q) ||
        r.billNo.toLowerCase().includes(q) ||
        r.method.replace(/_/g, " ").includes(q) ||
        (r.voucher.description || "").toLowerCase().includes(q)
      );
    });
  }, [rows, period, search]);

  const totals = useMemo(() => {
    let amount = 0;
    let discount = 0;
    for (const r of filtered) {
      amount += r.amount;
      discount += r.discount;
    }
    return { amount, discount, count: filtered.length };
  }, [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ROWS_PER_PAGE));
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);
  const startIdx = (page - 1) * ROWS_PER_PAGE;
  const pageRows = filtered.slice(startIdx, startIdx + ROWS_PER_PAGE);

  const sendOnWhatsApp = (r: HistoryRow) => {
    const data = {
      voucherNumber: String(r.voucher.voucher_number || ""),
      voucherDate: r.voucher.voucher_date,
      supplierName: r.supplierName,
      supplierPhone: r.supplierPhone,
      billNumber: r.billNo,
      paidAmount: r.amount,
      discountAmount: r.discount,
      paymentMethod: r.voucher.payment_method,
      description: r.voucher.description,
      shopName: currentOrganization?.name,
    };
    const url = supplierPaymentWhatsAppUrl(data);
    if (!url) {
      toast.error(
        r.supplierPhone
          ? "Supplier phone number not valid for WhatsApp"
          : "No mobile number saved for this supplier",
      );
      return;
    }
    navigator.clipboard?.writeText(buildSupplierPaymentWhatsAppMessage(data)).catch(() => {});
    window.open(url, "_blank");
  };

  const showActions = true;
  const colCount = 10 + (showActions ? 1 : 0);

  return (
    <>
      <AccountsHistoryWindow
        open={open}
        onOpenChange={onOpenChange}
        title="Supplier Payments"
        description="Every payment made to suppliers. Send on WhatsApp, edit or delete from the row."
      >
        <AccountsHistoryPanel
          className="erp-grid-dashboard rounded-none border-0 shadow-none"
          fill
          title="Payment History"
          searchPlaceholder="Search by supplier name, payment no, bill no, or description..."
          searchValue={search}
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          filters={
            <Select
              value={period}
              onValueChange={(v) => {
                setPeriod(v as AccountsHistoryPeriod);
                setPage(1);
              }}
            >
              <SelectTrigger className="h-9 w-full min-w-[132px] shrink-0 border-slate-200 bg-slate-50 text-sm sm:w-[148px]">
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
              <Badge variant="secondary" className="h-9 shrink-0 px-2.5 text-xs font-normal tabular-nums">
                {totals.count.toLocaleString("en-IN")} payment{totals.count === 1 ? "" : "s"}
              </Badge>
              <Badge variant="secondary" className="h-9 shrink-0 gap-1.5 px-2.5 text-xs font-normal tabular-nums">
                Total paid <span className="text-sm font-bold text-teal-700">{inr(totals.amount)}</span>
              </Badge>
              {totals.discount > 0.009 && (
                <Badge variant="secondary" className="h-9 shrink-0 gap-1.5 px-2.5 text-xs font-normal tabular-nums">
                  Discount <span className="text-sm font-bold text-amber-700">{inr(totals.discount)}</span>
                </Badge>
              )}
            </>
          }
          actions={
            <AccountsExportButtons
              rows={filtered}
              fileBase="Supplier_Payments"
              sheetName="Supplier Payments"
              title="Supplier Payments"
              columns={[
                { header: "Payment No", width: 1.1, value: (r) => r.voucher.voucher_number || "" },
                { header: "Date", width: 0.8, value: (r) => paymentDate(r.voucher.voucher_date) },
                { header: "Entry Date & Time", width: 1.2, value: (r) => entryDateTime(r.voucher.created_at) },
                { header: "Supplier", width: 1.4, value: (r) => r.supplierName },
                { header: "Bill No", width: 0.9, value: (r) => r.billNo || "Advance / On account" },
                { header: "Paid", width: 0.8, align: "right", value: (r) => r.amount.toFixed(2) },
                { header: "Discount", width: 0.7, align: "right", value: (r) => r.discount.toFixed(2) },
                { header: "Method", width: 0.8, value: (r) => r.voucher.payment_method || "" },
                { header: "Cheque / Txn", width: 1, value: (r) => r.refText },
                { header: "Description", width: 1.8, value: (r) => r.voucher.description || "" },
              ]}
            />
          }
          footer={
            <>
              <p className="text-muted-foreground">
                {filtered.length === 0
                  ? "0 payments"
                  : `Showing ${startIdx + 1}–${Math.min(startIdx + ROWS_PER_PAGE, filtered.length)} of ${filtered.length.toLocaleString("en-IN")} payments`}
              </p>
              {totalPages > 1 ? (
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>
                    <ChevronLeft className="mr-1 h-4 w-4" /> Previous
                  </Button>
                  <span className="px-2 font-medium">
                    Page {page} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                  >
                    Next <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              ) : null}
            </>
          }
        >
            <Table className="erp-desktop-table w-full min-w-[1440px] table-fixed">
              <colgroup>
                <col style={{ width: 52 }} />
                <col style={{ width: 168 }} />
                <col style={{ width: 112 }} />
                <col style={{ width: 178 }} />
                <col style={{ width: 230 }} />
                <col style={{ width: 132 }} />
                <col style={{ width: 128 }} />
                <col style={{ width: 104 }} />
                <col style={{ width: 142 }} />
                <col />
                {showActions && <col style={{ width: 124 }} />}
              </colgroup>
              <TableHeader className="sticky top-0 z-10">
                <TableRow className="border-none hover:bg-transparent">
                  <TableHead className="text-center">#</TableHead>
                  <TableHead className="whitespace-nowrap">Payment No</TableHead>
                  <TableHead className="whitespace-nowrap">Date</TableHead>
                  <TableHead className="whitespace-nowrap">Entry Date &amp; Time</TableHead>
                  <TableHead className="whitespace-nowrap">Supplier</TableHead>
                  <TableHead className="whitespace-nowrap">Bill No</TableHead>
                  <TableHead className="whitespace-nowrap text-right">Paid</TableHead>
                  <TableHead className="whitespace-nowrap text-right">Discount</TableHead>
                  <TableHead className="whitespace-nowrap">Method</TableHead>
                  <TableHead className="whitespace-nowrap">Description</TableHead>
                  {showActions && <TableHead className="erp-sticky-actions whitespace-nowrap text-center">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={colCount}>
                      <div className="py-14 text-center text-muted-foreground">
                        {vouchers === undefined
                          ? "Loading payments…"
                          : period === "all" && !search.trim()
                            ? "No supplier payments yet"
                            : "No payments match. Try All Time or clear the search."}
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  pageRows.map((r, i) => (
                    <TableRow key={r.voucher.id}>
                      <TableCell className="text-center tabular-nums text-slate-500">{startIdx + i + 1}</TableCell>
                      <TableCell className="truncate whitespace-nowrap font-semibold text-slate-800" title={r.voucher.voucher_number || undefined}>
                        {r.voucher.voucher_number}
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">{paymentDate(r.voucher.voucher_date)}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums text-slate-600">
                        {entryDateTime(r.voucher.created_at)}
                      </TableCell>
                      <TableCell className="truncate font-medium" title={r.supplierName}>
                        {lookupLoading && r.supplierName === "—" ? "…" : r.supplierName}
                      </TableCell>
                      <TableCell className="truncate whitespace-nowrap" title={r.billNo || undefined}>
                        {r.billNo ? (
                          <span className="font-medium text-slate-800">{r.billNo}</span>
                        ) : lookupLoading ? (
                          "…"
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[12px] font-semibold leading-5 text-emerald-700">
                            Advance
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">{inr(r.amount)}</TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums text-amber-700">
                        {r.discount > 0 ? inr(r.discount) : "-"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full px-2 py-0.5 text-[12px] font-semibold uppercase leading-5",
                            methodPillClass(r.method),
                          )}
                        >
                          {(r.voucher.payment_method || "-").replace(/_/g, " ")}
                        </span>
                      </TableCell>
                      <TableCell className="truncate text-slate-600" title={r.voucher.description || undefined}>
                        {r.voucher.description}
                      </TableCell>
                      {showActions && (
                        <TableCell className="erp-sticky-actions !py-0">
                          <div className="flex items-center justify-center gap-0.5">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700"
                              title="Send payment details to supplier on WhatsApp"
                              onClick={() => sendOnWhatsApp(r)}
                            >
                              <MessageCircle className="h-4 w-4" />
                            </Button>
                            {canEdit && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-blue-600"
                                title="Edit payment"
                                onClick={() => onEditPayment?.(r.voucher)}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                            )}
                            {canDelete && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-destructive"
                                title="Delete payment"
                                onClick={() => paymentDelete.requestDelete(r.voucher)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))
                )}
              </TableBody>
              {totals.count > 0 && (
                <TableFooter className="[&_td]:h-10 [&_td]:px-[10px] [&_td]:py-1 [&_td]:align-middle [&_td]:text-[15px]">
                  <TableRow className="border-t-2 border-t-slate-300 bg-slate-100 hover:bg-slate-100">
                    <TableCell colSpan={6} className="text-right font-semibold text-foreground">
                      Grand total
                      <span className="ml-1.5 font-normal text-muted-foreground">
                        ({totals.count.toLocaleString("en-IN")} {totals.count === 1 ? "payment" : "payments"}
                        {totalPages > 1 ? ", all pages" : ""})
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-bold tabular-nums text-foreground">
                      {inr(totals.amount)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                      {totals.discount > 0.009 ? inr(totals.discount) : "—"}
                    </TableCell>
                    <TableCell colSpan={2} />
                    {showActions && <TableCell className="erp-sticky-actions bg-slate-100" />}
                  </TableRow>
                </TableFooter>
              )}
            </Table>
        </AccountsHistoryPanel>
      </AccountsHistoryWindow>
      {paymentDelete.dialog}
    </>
  );
}
