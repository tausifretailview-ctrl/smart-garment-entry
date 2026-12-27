import { everyRow } from "@/lib/data/everyRow";
import { useState, useMemo, useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { BackToDashboard } from "@/components/BackToDashboard";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, XCircle, Download, Search, Wrench, RefreshCw, Loader2 } from "lucide-react";
import { format } from "date-fns";
import type * as XLSXType from "xlsx";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

import { toast } from "sonner";
import { useCustomerSearch } from "@/hooks/useCustomerSearch";
import {
  computeCustomerOutstanding,
  type SaleReturnLedgerRow,
  type VoucherLedgerRow,
} from "@/utils/customerBalanceUtils";

type RepairPreviewRow = {
  action: string;
  reference_type: string | null;
  reference_id: string | null;
  reference_label: string | null;
  amount: number;
  voucher_id: string | null;
};

interface RawBalance {
  customer_id: string;
  customer_name: string;
  phone: string | null;
  total_invoices: number;
  total_cash_payments: number;
  total_advances: number;
  total_advance_used: number;
  total_sale_returns: number;
  total_refunds_paid: number;
  calculated_balance: number;
  advance_available: number;
  notes: string;
}

interface LedgerBalance {
  customerId: string;
  balance: number;
  unusedAdvanceTotal: number;
}

interface AuditTransactionRow {
  type: string;
  reference: string;
  date: string;
  debit: number;
  credit: number;
}

export default function CustomerReconciliation() {
  const { currentOrganization } = useOrganization();
  const { navigate } = useOrgNavigation();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [mismatchOnly, setMismatchOnly] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [selectedCustomerName, setSelectedCustomerName] = useState<string>("");
  const [isCalculatingTrueBalance, setIsCalculatingTrueBalance] = useState(false);
  const [repairPreview, setRepairPreview] = useState<RepairPreviewRow[] | null>(null);
  const [repairApplying, setRepairApplying] = useState(false);
  const [auditTransactions, setAuditTransactions] = useState<AuditTransactionRow[]>([]);
  const [totalSales, setTotalSales] = useState(0);
  const [totalPayments, setTotalPayments] = useState(0);
  const [totalReturns, setTotalReturns] = useState(0);
  const [calculatedBalance, setCalculatedBalance] = useState(0);
  const [calculatedBalanceType, setCalculatedBalanceType] = useState<"Dr (Outstanding)" | "Cr (Advance)">("Dr (Outstanding)");
  const [systemLedgerBalance, setSystemLedgerBalance] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);

  // Server-side customer search — works even when the reconciliation table is empty
  // (RPC slow / RLS / no activity). Lets the user pick ANY customer to audit.
  const { filteredCustomers: pickerCustomers, isLoading: pickerLoading } =
    useCustomerSearch(search);

  // Source 1: Raw transaction math via RPC
  const { data: rawBalances, isLoading: rawLoading, refetch, dataUpdatedAt } = useQuery({
    queryKey: ["reconcile-balances", currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return [];
      // Every row, page by page (the function's answer is capped at 1,000 rows like any read:
      // shops with more customers lost the rest from this page).
      const orgId = currentOrganization.id;
      return fetchAllRows<RawBalance>(() =>
        (supabase.rpc("reconcile_customer_balances", { p_organization_id: orgId }) as any).order("customer_id"),
      );
    },
    enabled: !!currentOrganization?.id,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  // Source 2: Ledger-style balance for each customer (mirrors useCustomerBalance logic)
  const { data: ledgerBalances, isLoading: ledgerLoading } = useQuery({
    queryKey: ["reconcile-ledger-balances", currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return new Map<string, LedgerBalance>();
      const orgId = currentOrganization.id;

      // Every row of each shop-wide table, page by page: the server answers at most 1,000 rows,
      // so almost every shop's sales (and many shops' vouchers / returns) were cut off and these
      // balances were computed from part of the data. Reads run together.
      const [customers, sales, allVouchers, advances, saleReturns, refundVouchers, adjustments] = await Promise.all([
        fetchAllRows<any>(() =>
          supabase.from("customers").select("id, opening_balance").eq("organization_id", orgId).is("deleted_at", null).order("id"),
        ),
        fetchAllRows<any>(() =>
          supabase
            .from("sales")
            .select(
              "id, customer_id, net_amount, paid_amount, cash_amount, card_amount, upi_amount, sale_return_adjust, payment_status",
            )
            .eq("organization_id", orgId)
            .is("deleted_at", null)
            .neq("payment_status", "cancelled")
            .neq("payment_status", "hold")
            .order("id"),
        ),
        fetchAllRows<any>(() =>
          supabase
            .from("voucher_entries")
            .select(
              "id, reference_id, reference_type, total_amount, discount_amount, voucher_type, payment_method, description",
            )
            .eq("organization_id", orgId)
            .eq("voucher_type", "receipt")
            .is("deleted_at", null)
            .order("id"),
        ),
        fetchAllRows<any>(() =>
          supabase
            .from("customer_advances")
            .select("id, customer_id, amount, used_amount, status")
            .eq("organization_id", orgId)
            .in("status", ["active", "partially_used"])
            .order("id"),
        ),
        fetchAllRows<any>(() =>
          supabase
            .from("sale_returns")
            .select("id, customer_id, net_amount, credit_status, linked_sale_id")
            .eq("organization_id", orgId)
            .is("deleted_at", null)
            .order("id"),
        ),
        fetchAllRows<any>(() =>
          supabase
            .from("voucher_entries")
            .select("id, reference_id, total_amount")
            .eq("organization_id", orgId)
            .eq("voucher_type", "payment")
            .eq("reference_type", "customer")
            .is("deleted_at", null)
            .order("id"),
        ),
        // Unmaterialized adjustments only (materialized floaters are receipt vouchers)
        fetchAllRows<any>(() =>
          supabase
            .from("customer_balance_adjustments")
            .select("id, customer_id, outstanding_difference")
            .eq("organization_id", orgId)
            .is("materialized_at", null)
            .order("id"),
        ),
      ]);

      if (!customers.length) return new Map<string, LedgerBalance>();

      // Advance refunds, advance ids in batches of 200 (all advances in one request was too long).
      const advRefundMap = new Map<string, number>();
      const advRefunds = await fetchInIdBatches<any>(
        advances.map((a: any) => a.id),
        (ids) =>
          supabase.from("advance_refunds").select("id, advance_id, refund_amount").eq("organization_id", orgId).in("advance_id", ids).order("id"),
      );
      advRefunds.forEach((r: any) => {
        advRefundMap.set(r.advance_id, (advRefundMap.get(r.advance_id) || 0) + (r.refund_amount || 0));
      });

      // Grouped once by customer: filtering every list per customer was customers x rows
      // (50,000 bills x 5,000 customers froze the page).
      const groupBy = (rows: any[], key: string) => {
        const m = new Map<string, any[]>();
        for (const r of rows) {
          const k = r[key];
          if (!k) continue;
          const list = m.get(k);
          if (list) list.push(r);
          else m.set(k, [r]);
        }
        return m;
      };
      const salesByCustomer = groupBy(sales, "customer_id");
      const adjustmentsByCustomer = groupBy(adjustments, "customer_id");
      const advancesByCustomer = groupBy(advances, "customer_id");
      const refundsByCustomer = groupBy(refundVouchers, "reference_id");

      const result = new Map<string, LedgerBalance>();

      const saleToCustomerMap = new Map<string, string>();
      sales?.forEach((s) => {
        if (s.customer_id) saleToCustomerMap.set(s.id, s.customer_id);
      });

      const vouchersByCustomer = new Map<string, VoucherLedgerRow[]>();
      customers.forEach((c) => vouchersByCustomer.set(c.id, []));

      allVouchers?.forEach((v: any) => {
        if (!v.reference_id) return;
        const row: VoucherLedgerRow = {
          reference_id: v.reference_id,
          reference_type: v.reference_type,
          total_amount: v.total_amount,
          discount_amount: v.discount_amount,
          payment_method: v.payment_method,
          description: v.description,
        };
        const saleCustId = saleToCustomerMap.get(v.reference_id);
        if (saleCustId) {
          vouchersByCustomer.get(saleCustId)?.push(row);
        } else if (vouchersByCustomer.has(v.reference_id)) {
          vouchersByCustomer.get(v.reference_id)!.push(row);
        }
      });

      const saleReturnsByCustomer = new Map<string, SaleReturnLedgerRow[]>();
      saleReturns?.forEach((sr: any) => {
        if (!sr.customer_id) return;
        const row: SaleReturnLedgerRow = {
          net_amount: sr.net_amount,
          credit_status: sr.credit_status,
          linked_sale_id: sr.linked_sale_id,
        };
        const list = saleReturnsByCustomer.get(sr.customer_id) || [];
        list.push(row);
        saleReturnsByCustomer.set(sr.customer_id, list);
      });

      customers.forEach((cust) => {
        const custId = cust.id;
        const openingBalance = cust.opening_balance || 0;
        const custSales = salesByCustomer.get(custId) || [];
        const adjustmentTotal = (adjustmentsByCustomer.get(custId) || []).reduce(
          (s: number, a: any) => s + (a.outstanding_difference || 0),
          0,
        );
        const custAdvances = advancesByCustomer.get(custId) || [];
        const advanceRefundTotal = custAdvances.reduce((s: number, a: any) => s + (advRefundMap.get(a.id) || 0), 0);
        const refundsPaidTotal = (refundsByCustomer.get(custId) || []).reduce(
          (s: number, v: any) => s + (v.total_amount || 0),
          0,
        );

        const outstanding = computeCustomerOutstanding({
          openingBalance,
          customerId: custId,
          sales: custSales.map((s: any) => ({
            id: s.id,
            net_amount: s.net_amount,
            paid_amount: s.paid_amount,
            cash_amount: s.cash_amount,
            card_amount: s.card_amount,
            upi_amount: s.upi_amount,
            sale_return_adjust: s.sale_return_adjust,
          })),
          vouchers: vouchersByCustomer.get(custId) || [],
          adjustmentTotal,
          advances: custAdvances.map((a: any) => ({
            id: a.id,
            amount: a.amount,
            used_amount: a.used_amount,
          })),
          advanceRefundTotal,
          saleReturns: saleReturnsByCustomer.get(custId) || [],
          refundsPaidTotal,
        });

        result.set(custId, {
          customerId: custId,
          balance: outstanding.balance,
          unusedAdvanceTotal: outstanding.unusedAdvanceTotal,
        });
      });

      return result;
    },
    enabled: !!currentOrganization?.id,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const isLoading = rawLoading || ledgerLoading;

  const rows = useMemo(() => {
    if (!rawBalances) return [];
    return rawBalances.map((raw) => {
      const ledger = ledgerBalances instanceof Map ? ledgerBalances.get(raw.customer_id) : undefined;
      const ledgerBal = ledger?.balance ?? 0;
      const ledgerAdv = ledger?.unusedAdvanceTotal ?? 0;
      const diff = Math.round(raw.calculated_balance - ledgerBal);
      const advDiff = Math.round(raw.advance_available - ledgerAdv);
      return { ...raw, ledgerBalance: ledgerBal, ledgerAdvance: ledgerAdv, difference: diff, advanceDiff: advDiff, matched: Math.abs(diff) <= 1 };
    });
  }, [rawBalances, ledgerBalances]);

  const filtered = useMemo(() => {
    let list = rows;
    if (mismatchOnly) list = list.filter((r) => !r.matched);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((r) => r.customer_name?.toLowerCase().includes(q) || r.phone?.includes(q));
    }
    return list;
  }, [rows, mismatchOnly, search]);

  const matchedCount = rows.filter((r) => r.matched).length;
  const mismatchCount = rows.filter((r) => !r.matched).length;
  const totalDrift = rows.reduce((s, r) => s + Math.abs(r.difference), 0);

  const fmt = (n: number) => `₹${Math.abs(n).toLocaleString("en-IN")}${n < 0 ? " Cr" : n > 0 ? " Dr" : ""}`;

  const previewRepairMutation = useMutation({
    mutationFn: async () => {
      if (!currentOrganization?.id || !selectedCustomerId) {
        throw new Error("Select a customer first");
      }
      const { data, error } = await supabase.rpc(
        "repair_customer_floating_adjustments" as any,
        {
          p_organization_id: currentOrganization.id,
          p_customer_id: selectedCustomerId,
          p_dry_run: true,
        },
      );
      if (error) throw error;
      return ((data as unknown) || []) as RepairPreviewRow[];
    },
    onSuccess: (data) => setRepairPreview(data),
    onError: (e: Error) => toast.error(e.message || "Preview failed"),
  });

  const applyRepairMutation = useMutation({
    mutationFn: async () => {
      if (!currentOrganization?.id || !selectedCustomerId) {
        throw new Error("Select a customer first");
      }
      setRepairApplying(true);
      const { error } = await supabase.rpc(
        "repair_customer_floating_adjustments" as any,
        {
          p_organization_id: currentOrganization.id,
          p_customer_id: selectedCustomerId,
          p_dry_run: false,
        },
      );
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Floating adjustments materialized");
      setRepairPreview(null);
      void queryClient.invalidateQueries({ queryKey: ["reconcile-balances"] });
      void refetch();
    },
    onError: (e: Error) => toast.error(e.message || "Repair failed"),
    onSettled: () => setRepairApplying(false),
  });

  const handleCalculateTrueBalance = useCallback(async () => {
    if (!currentOrganization?.id || !selectedCustomerId) return;
    setIsCalculatingTrueBalance(true);
    try {
      // Fetch all source records in parallel for fast reconciliation.
      const [{ data: customer }, { data: sales }, { data: returns }] = await Promise.all([
        supabase
          .from("customers")
          .select("opening_balance, opening_balance_type")
          .eq("organization_id", currentOrganization.id)
          .eq("id", selectedCustomerId)
          .maybeSingle(),
        everyRow(supabase
          .from("sales")
          .select("id, net_amount, sale_number, created_at, payment_status")
          .eq("organization_id", currentOrganization.id)
          .eq("customer_id", selectedCustomerId)
          .is("deleted_at", null)
          .not("payment_status", "in", '("cancelled","hold","draft")')),
        everyRow(supabase
          .from("sale_returns")
          .select("id, net_amount, return_number, created_at")
          .eq("organization_id", currentOrganization.id)
          .eq("customer_id", selectedCustomerId)
          .is("deleted_at", null)),
      ]);

      const saleIds = (sales || []).map((s: any) => s.id).filter(Boolean);
      // The customer's own vouchers and those of his bills, 200 ids per request (every bill id in
      // one request was too long for a big customer, and his payments came back empty).
      const vouchersOf = (referenceType: "customer" | "sale", ids: string[]) =>
        fetchInIdBatches<any>(ids, (batch) =>
          supabase
            .from("voucher_entries")
            .select("id, total_amount, voucher_number, voucher_type, created_at, description, reference_id, reference_type")
            .eq("organization_id", currentOrganization.id)
            .is("deleted_at", null)
            .in("voucher_type", ["receipt", "payment", "credit_note", "advance", "RECEIPT", "PAYMENT", "CREDIT_NOTE", "ADVANCE"])
            .eq("reference_type", referenceType)
            .in("reference_id", batch)
            .order("id"),
        );
      const vouchers = (
        await Promise.all([vouchersOf("customer", [selectedCustomerId]), vouchersOf("sale", saleIds)])
      ).flat();

      const txns: AuditTransactionRow[] = [];

      const opening = Number((customer as any)?.opening_balance || 0);
      const openingTypeRaw = String((customer as any)?.opening_balance_type || "").toLowerCase();
      const isOpeningDr = openingTypeRaw === "dr" || (openingTypeRaw !== "cr" && opening >= 0);
      if (opening !== 0) {
        txns.push({
          type: "Opening Balance",
          reference: "OB",
          date: new Date(0).toISOString(),
          debit: isOpeningDr ? Math.abs(opening) : 0,
          credit: !isOpeningDr ? Math.abs(opening) : 0,
        });
      }

      const salesTotal = (sales || []).reduce((sum: number, sale: any) => sum + Number(sale.net_amount || 0), 0);
      (sales || []).forEach((sale: any) => {
        txns.push({
          type: "Sale",
          reference: sale.sale_number || "-",
          date: sale.created_at || new Date().toISOString(),
          debit: Number(sale.net_amount || 0),
          credit: 0,
        });
      });

      const returnTotalFromSalesReturns = (returns || []).reduce((sum: number, ret: any) => sum + Number(ret.net_amount || 0), 0);
      (returns || []).forEach((ret: any) => {
        txns.push({
          type: "Return",
          reference: ret.return_number || "-",
          date: ret.created_at || new Date().toISOString(),
          debit: 0,
          credit: Number(ret.net_amount || 0),
        });
      });

      const paymentVoucherTypes = new Set(["receipt", "payment", "advance", "RECEIPT", "PAYMENT", "ADVANCE"]);
      const creditNoteVoucherTypes = new Set(["credit_note", "CREDIT_NOTE"]);
      const returnIds = new Set((returns || []).map((r: any) => r.id).filter(Boolean));
      const returnRefs = new Set((returns || []).map((r: any) => String(r.return_number || "").toLowerCase()).filter(Boolean));

      let paymentTotal = 0;
      let explicitCreditNoteTotal = 0;
      vouchers.forEach((v: any) => {
        const voucherType = String(v.voucher_type || "");
        const amount = Number(v.total_amount || 0);
        if (paymentVoucherTypes.has(voucherType)) {
          paymentTotal += amount;
        }
        if (creditNoteVoucherTypes.has(voucherType)) {
          const refId = String(v.reference_id || "");
          const desc = String(v.description || "").toLowerCase();
          const linksKnownReturn =
            (v.reference_type === "sale_return" && !!refId) ||
            returnIds.has(refId) ||
            Array.from(returnRefs).some((ref) => ref && desc.includes(ref));
          if (!linksKnownReturn) {
            explicitCreditNoteTotal += amount;
          }
        }

        txns.push({
          type: paymentVoucherTypes.has(voucherType) ? "Receipt" : "Return",
          reference: v.voucher_number || "-",
          date: v.created_at || new Date().toISOString(),
          debit: 0,
          credit: amount,
        });
      });

      txns.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

      const totalReturnsAndCreditNotes = returnTotalFromSalesReturns + explicitCreditNoteTotal;
      const calcRawBalance = salesTotal - (paymentTotal + totalReturnsAndCreditNotes);
      const calcBal = Math.abs(calcRawBalance);
      const balType: "Dr (Outstanding)" | "Cr (Advance)" =
        calcRawBalance >= 0 ? "Dr (Outstanding)" : "Cr (Advance)";

      setAuditTransactions(txns);
      setTotalSales(Math.round(salesTotal * 100) / 100);
      setTotalPayments(Math.round(paymentTotal * 100) / 100);
      setTotalReturns(Math.round(totalReturnsAndCreditNotes * 100) / 100);
      setCalculatedBalance(Math.round(calcBal * 100) / 100);
      setCalculatedBalanceType(balType);

      const selectedRow = rows.find((r) => r.customer_id === selectedCustomerId);
      setSystemLedgerBalance(Number(selectedRow?.ledgerBalance || 0));
    } finally {
      setIsCalculatingTrueBalance(false);
    }
  }, [currentOrganization?.id, selectedCustomerId, rows]);

  const exportToExcel = async () => {
    const XLSX = await loadXlsx();
    const ws = XLSX.utils.json_to_sheet(
      filtered.map((r) => ({
        Customer: r.customer_name,
        Phone: r.phone || "",
        Invoices: r.total_invoices,
        Payments: r.total_cash_payments,
        Advances: r.total_advances,
        "Sale Returns": r.total_sale_returns,
        "Calculated Balance": r.calculated_balance,
        "Ledger Balance": r.ledgerBalance,
        "Advance Available": r.advance_available,
        "Ledger Advance": r.ledgerAdvance,
        Difference: r.difference,
        Status: r.matched ? "Match" : "Mismatch",
      }))
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Reconciliation");
    XLSX.writeFile(wb, `Customer_Reconciliation_${format(new Date(), "dd-MM-yyyy")}.xlsx`);
  };

  return (
    <div className="p-4 md:p-6 space-y-4 w-full">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <div className="flex items-center gap-2">
            <BackToDashboard />
            <h1 className="text-xl font-bold">Customer Balance Reconciliation</h1>
          </div>
          <p className="text-sm text-muted-foreground ml-9">Cross-verify balances from raw transactions vs ledger</p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {dataUpdatedAt ? `Last checked: ${format(new Date(dataUpdatedAt), "dd/MM/yyyy hh:mm a")}` : ""}
          <Button size="sm" variant="outline" onClick={() => refetch()}>
            <RefreshCw className="h-3.5 w-3.5 mr-1" /> Refresh
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-4 text-center">
            <div className="text-2xl font-bold">{rows.length}</div>
            <div className="text-xs text-muted-foreground">Customers Checked</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <div className="text-2xl font-bold text-green-600">{matchedCount}</div>
            <div className="text-xs text-muted-foreground flex items-center justify-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" /> Matched
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <div className="text-2xl font-bold text-red-600">{mismatchCount}</div>
            <div className="text-xs text-muted-foreground flex items-center justify-center gap-1">
              <XCircle className="h-3.5 w-3.5" /> Mismatched
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <div className="text-2xl font-bold text-orange-600">₹{totalDrift.toLocaleString("en-IN")}</div>
            <div className="text-xs text-muted-foreground">Total Drift</div>
          </CardContent>
        </Card>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search customer name or phone..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPickerOpen(true);
            }}
            onFocus={() => setPickerOpen(true)}
            onBlur={() => setTimeout(() => setPickerOpen(false), 150)}
            className="pl-8 h-9"
          />
          {pickerOpen && search.trim().length > 0 && (
            <div className="absolute z-50 mt-1 w-full max-h-72 overflow-auto rounded-md border bg-popover shadow-lg">
              {pickerLoading ? (
                <div className="px-3 py-2 text-xs text-muted-foreground">Searching...</div>
              ) : pickerCustomers.length === 0 ? (
                <div className="px-3 py-2 text-xs text-muted-foreground">No customer matches "{search}"</div>
              ) : (
                pickerCustomers.slice(0, 50).map((c: any) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`w-full text-left px-3 py-1.5 text-xs hover:bg-muted/60 ${selectedCustomerId === c.id ? "bg-blue-50 dark:bg-blue-950/20" : ""}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setSelectedCustomerId(c.id);
                      setSelectedCustomerName(c.customer_name);
                      setPickerOpen(false);
                    }}
                  >
                    <div className="font-medium">{c.customer_name}</div>
                    {c.phone && <div className="text-[10px] text-muted-foreground">{c.phone}</div>}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Switch id="mismatch" checked={mismatchOnly} onCheckedChange={setMismatchOnly} />
          <Label htmlFor="mismatch" className="text-sm cursor-pointer">Show Mismatches Only</Label>
        </div>
        <Button size="sm" variant="outline" onClick={exportToExcel} disabled={!filtered.length}>
          <Download className="h-3.5 w-3.5 mr-1" /> Export Report
        </Button>
        <Button
          size="sm"
          onClick={handleCalculateTrueBalance}
          disabled={!selectedCustomerId || isCalculatingTrueBalance}
        >
          {isCalculatingTrueBalance ? "Calculating..." : "Calculate True Balance"}
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <Button
                size="sm"
                variant="outline"
                disabled={!selectedCustomerId || previewRepairMutation.isPending}
                onClick={() => previewRepairMutation.mutate()}
              >
                {previewRepairMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                ) : (
                  <Wrench className="h-3.5 w-3.5 mr-1" />
                )}
                Repair floating adjustments
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent>
            {selectedCustomerId
              ? "Dry-run FIFO materialize of floating balance adjustments for the selected customer"
              : "Select a customer first"}
          </TooltipContent>
        </Tooltip>
      </div>

      <Dialog
        open={!!repairPreview}
        onOpenChange={(o) => {
          if (!o) setRepairPreview(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Repair floating adjustments — {selectedCustomerName}</DialogTitle>
          </DialogHeader>
          <div className="rounded border max-h-[40vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Action</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(repairPreview || []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="py-4 text-center text-muted-foreground">
                      Nothing to allocate for this customer.
                    </TableCell>
                  </TableRow>
                ) : (
                  (repairPreview || []).map((row, i) => (
                    <TableRow key={i}>
                      <TableCell>
                        {row.action === "residual_unallocated" ? (
                          <Badge variant="destructive">Residual</Badge>
                        ) : (
                          <Badge variant="secondary">Allocate</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">{row.reference_label}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        ₹{Number(row.amount || 0).toLocaleString("en-IN")}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">
            Apply is blocked if any residual remains. Closing balance must stay within ₹1 after materialize.
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRepairPreview(null)}>
              Cancel
            </Button>
            <Button
              disabled={
                repairApplying ||
                !repairPreview?.length ||
                repairPreview.some((r) => r.action === "residual_unallocated") ||
                !repairPreview.some((r) => r.action === "allocate")
              }
              onClick={() => applyRepairMutation.mutate()}
            >
              {repairApplying ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Apply repair
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Table */}
      <div className="border rounded-md overflow-auto">
        <Table>
          <TableHeader>
            <TableRow className="text-xs">
              <TableHead className="min-w-[160px]">CUSTOMER</TableHead>
              <TableHead className="min-w-[90px]">PHONE</TableHead>
              <TableHead className="text-right min-w-[90px]">INVOICES</TableHead>
              <TableHead className="text-right min-w-[90px]">PAYMENTS</TableHead>
              <TableHead className="text-right min-w-[90px]">ADVANCES</TableHead>
              <TableHead className="text-right min-w-[90px]">RETURNS</TableHead>
              <TableHead className="text-right min-w-[100px]">CALC BAL</TableHead>
              <TableHead className="text-right min-w-[100px]">LEDGER BAL</TableHead>
              <TableHead className="text-right min-w-[80px]">ADV AVAIL</TableHead>
              <TableHead className="text-right min-w-[80px]">LDGR ADV</TableHead>
              <TableHead className="text-right min-w-[80px]">DIFF</TableHead>
              <TableHead className="text-center min-w-[70px]">STATUS</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={12} className="text-center py-8 text-muted-foreground">Loading reconciliation data...</TableCell>
              </TableRow>
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={12} className="text-center py-8 text-muted-foreground">
                  {mismatchOnly ? "No mismatches found — all balances match! 🎉" : "No customers with transactions found."}
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((row) => (
                <TableRow
                  key={row.customer_id}
                  className={`cursor-pointer text-xs ${selectedCustomerId === row.customer_id ? "bg-blue-50 dark:bg-blue-950/20" : ""} ${!row.matched ? "border-l-4 border-l-red-500" : "hover:bg-muted/50"}`}
                  onClick={() => {
                    setSelectedCustomerId(row.customer_id);
                    setSelectedCustomerName(row.customer_name);
                  }}
                  onDoubleClick={() => navigate(`/customer-ledger/${row.customer_id}`)}
                >
                  <TableCell className="font-medium">{row.customer_name}</TableCell>
                  <TableCell>{row.phone || "—"}</TableCell>
                  <TableCell className="text-right font-mono">₹{row.total_invoices.toLocaleString("en-IN")}</TableCell>
                  <TableCell className="text-right font-mono">₹{row.total_cash_payments.toLocaleString("en-IN")}</TableCell>
                  <TableCell className="text-right font-mono">₹{row.total_advances.toLocaleString("en-IN")}</TableCell>
                  <TableCell className="text-right font-mono">₹{row.total_sale_returns.toLocaleString("en-IN")}</TableCell>
                  <TableCell className="text-right font-mono">{fmt(row.calculated_balance)}</TableCell>
                  <TableCell className="text-right font-mono">{fmt(row.ledgerBalance)}</TableCell>
                  <TableCell className="text-right font-mono">₹{row.advance_available.toLocaleString("en-IN")}</TableCell>
                  <TableCell className="text-right font-mono">₹{row.ledgerAdvance.toLocaleString("en-IN")}</TableCell>
                  <TableCell className={`text-right font-mono font-semibold ${row.difference !== 0 ? "text-red-600" : "text-green-600"}`}>
                    {row.difference === 0 ? "₹0" : fmt(row.difference)}
                  </TableCell>
                  <TableCell className="text-center">
                    {row.matched ? <CheckCircle2 className="h-4 w-4 text-green-600 mx-auto" /> : <XCircle className="h-4 w-4 text-red-600 mx-auto" />}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Audit Log / Discrepancy Details */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Card>
            <CardContent className="p-3">
              <div className="text-xs text-muted-foreground">Total Billed (Sales)</div>
              <div className="text-lg font-bold">₹{Math.round(totalSales).toLocaleString("en-IN")}</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3">
              <div className="text-xs text-muted-foreground">Total Received (Payments)</div>
              <div className="text-lg font-bold text-green-700">₹{Math.round(totalPayments).toLocaleString("en-IN")}</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3">
              <div className="text-xs text-muted-foreground">Total Adjusted (Returns/CN)</div>
              <div className="text-lg font-bold text-orange-700">₹{Math.round(totalReturns).toLocaleString("en-IN")}</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3">
              <div className="text-xs text-muted-foreground">Calculated True Balance</div>
              <div className="text-lg font-bold text-blue-700">₹{Math.round(calculatedBalance).toLocaleString("en-IN")} {calculatedBalanceType.startsWith("Dr") ? "Dr" : "Cr"}</div>
            </CardContent>
          </Card>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span><b>Selected Customer:</b> {selectedCustomerName || "—"}</span>
          <span><b>Calculated Balance:</b> ₹{calculatedBalance.toLocaleString("en-IN")} {calculatedBalanceType}</span>
          <span><b>Ledger Balance:</b> {fmt(systemLedgerBalance)}</span>
          <span><b>Discrepancy:</b> {fmt(Math.round((calculatedBalance - Math.abs(systemLedgerBalance)) * 100) / 100)}</span>
        </div>
        <div className="border rounded-md overflow-auto">
          <Table>
            <TableHeader>
              <TableRow className="text-xs">
                <TableHead>TYPE</TableHead>
                <TableHead>REFERENCE</TableHead>
                <TableHead>DATE</TableHead>
                <TableHead className="text-right">DEBIT</TableHead>
                <TableHead className="text-right">CREDIT</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {auditTransactions.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-6 text-muted-foreground">
                    Select customer and click Calculate True Balance.
                  </TableCell>
                </TableRow>
              ) : (
                auditTransactions.map((tx, idx) => (
                  <TableRow key={`${tx.reference}-${idx}`} className="text-xs">
                    <TableCell>{tx.type}</TableCell>
                    <TableCell>{tx.reference}</TableCell>
                    <TableCell>{format(new Date(tx.date), "dd/MM/yyyy HH:mm")}</TableCell>
                    <TableCell className="text-right font-mono">{tx.debit > 0 ? `₹${tx.debit.toLocaleString("en-IN")}` : "—"}</TableCell>
                    <TableCell className="text-right font-mono">{tx.credit > 0 ? `₹${tx.credit.toLocaleString("en-IN")}` : "—"}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
