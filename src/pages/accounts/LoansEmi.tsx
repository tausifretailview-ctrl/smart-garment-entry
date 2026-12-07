import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addMonths, format, parseISO } from "date-fns";
import { AlertTriangle, ArrowLeft, CalendarClock, HandCoins, Landmark, Plus, Trash2, Undo2 } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { SeededAccount } from "@/utils/accounting/seedDefaultAccounts";
import { filterCashBankAccounts, loadOrgChartAccountsForThirdParty } from "@/utils/accounting/thirdPartyAccounts";
import {
  LOAN_INTEREST_LEDGER,
  LOAN_LEDGER_GROUP,
  buildLoanSchedule,
  computeEmi,
  loanTotals,
  splitLoanPayment,
  summarizeLoan,
  type InterestMethod,
  type LoanPaymentKind,
  type ScheduleRow,
} from "@/utils/accounting/loans";
import {
  createLoan,
  deleteLoan,
  ensureLoanInterestLedger,
  isLoanTablesMissing,
  loadLoanPayments,
  loadLoans,
  loanTerms,
  markLoanClosed,
  recordLoanPayment,
  undoLoanPayment,
  type LoanPaymentRow,
  type LoanRow,
} from "@/utils/accounting/loanService";

const fmt = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(n || 0);
const fmt0 = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n || 0);
const dmy = (ymd: string | null | undefined) => (ymd ? format(parseISO(ymd), "dd MMM yyyy") : "—");

function parseAmount(s: string): number {
  const v = Number(String(s).replace(/,/g, "").trim());
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
}

const todayYmd = () => format(new Date(), "yyyy-MM-dd");

const STATUS_STYLE: Record<ScheduleRow["status"], string> = {
  paid: "bg-emerald-100 text-emerald-800 border-emerald-200",
  overdue: "bg-red-100 text-red-800 border-red-200",
  next: "bg-amber-100 text-amber-900 border-amber-200",
  upcoming: "bg-slate-100 text-slate-600 border-slate-200",
};
const STATUS_LABEL: Record<ScheduleRow["status"], string> = { paid: "Paid", overdue: "Overdue", next: "Due next", upcoming: "Upcoming" };
const KIND_LABEL: Record<LoanPaymentKind, string> = { emi: "EMI", part_payment: "Part payment", closure: "Loan closed" };

type PayDraft = { kind: LoanPaymentKind; row: ScheduleRow | null };

/**
 * Accounts → Loans & EMI: a business loan from a bank / lender and its monthly EMIs.
 * Loan received: Dr Bank, Cr Loan. Each EMI: Dr Loan (principal) + Dr Interest on Loan, Cr Bank.
 * Every entry is a voucher, so the bank ledger, Day Book, cash tally and Balance Sheet show it.
 * Maths: src/utils/accounting/loans.ts; saving: loanService.ts.
 */
export default function LoansEmi() {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  const { getOrgPath, orgNavigate } = useOrgNavigation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const today = todayYmd();

  const [selectedId, setSelectedId] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [pay, setPay] = useState<PayDraft | null>(null);
  const [undoTarget, setUndoTarget] = useState<LoanPaymentRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LoanRow | null>(null);
  const [showClosed, setShowClosed] = useState(false);

  const goBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) navigate(-1);
    else orgNavigate("/accounts");
  };

  const accountsQuery = useQuery({
    queryKey: ["third-party-accounts", orgId],
    enabled: !!orgId,
    queryFn: () => loadOrgChartAccountsForThirdParty(orgId!, supabase),
  });
  const accounts = useMemo(() => accountsQuery.data || [], [accountsQuery.data]);
  const cashBankAccounts = useMemo(() => filterCashBankAccounts(accounts), [accounts]);

  const loansQuery = useQuery({
    queryKey: ["loans", orgId],
    enabled: !!orgId,
    retry: (count, err) => !isLoanTablesMissing(err) && count < 2,
    queryFn: () => loadLoans(orgId!, supabase),
  });
  const paymentsQuery = useQuery({
    queryKey: ["loan-payments", orgId],
    enabled: !!orgId && !loansQuery.error,
    retry: (count, err) => !isLoanTablesMissing(err) && count < 2,
    queryFn: () => loadLoanPayments(orgId!, supabase),
  });
  const tablesMissing = isLoanTablesMissing(loansQuery.error) || isLoanTablesMissing(paymentsQuery.error);

  const loans = useMemo(() => loansQuery.data || [], [loansQuery.data]);
  const paymentsByLoan = useMemo(() => {
    const m = new Map<string, LoanPaymentRow[]>();
    for (const p of paymentsQuery.data || []) {
      const list = m.get(p.loan_id) || [];
      list.push(p);
      m.set(p.loan_id, list);
    }
    return m;
  }, [paymentsQuery.data]);

  const loanInfo = useMemo(
    () =>
      loans.map((loan) => {
        const payments = paymentsByLoan.get(loan.id) || [];
        return { loan, payments, summary: summarizeLoan(loanTerms(loan), payments, today) };
      }),
    [loans, paymentsByLoan, today],
  );
  const visible = loanInfo.filter((x) => showClosed || x.loan.status === "active");
  const selected = loanInfo.find((x) => x.loan.id === selectedId) || visible[0] || null;

  const totals = useMemo(() => {
    const active = loanInfo.filter((x) => x.loan.status === "active");
    const nextDue = active
      .map((x) => (x.summary.next ? { ...x.summary.next, loan: x.loan } : null))
      .filter(Boolean)
      .sort((a, b) => a!.due_date.localeCompare(b!.due_date))[0];
    return {
      outstanding: active.reduce((s, x) => s + x.summary.outstanding, 0),
      overdueCount: active.reduce((s, x) => s + x.summary.overdue.length, 0),
      overdueAmount: active.reduce((s, x) => s + x.summary.overdueAmount, 0),
      interestPaid: loanInfo.reduce((s, x) => s + x.summary.interestPaid, 0),
      nextDue: nextDue || null,
      activeCount: active.length,
    };
  }, [loanInfo]);

  const invalidate = () => {
    for (const key of [
      ["loans", orgId],
      ["loan-payments", orgId],
      ["third-party-vouchers", orgId],
      ["third-party-accounts", orgId],
      ["third-party-balances", orgId],
      ["chart-of-accounts", orgId],
      ["journal-vouchers"],
      ["voucher-entries"],
      ["accounting-reports"],
      ["daily-tally-vouchers"],
      ["cashier-report-third-party"],
      ["cashier-report-receipts"],
    ]) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
  };

  const undoMutation = useMutation({
    mutationFn: async (p: LoanPaymentRow) => {
      const loan = loans.find((l) => l.id === p.loan_id);
      if (!loan) throw new Error("Loan not found");
      await undoLoanPayment(p, loan, supabase);
    },
    onSuccess: () => {
      toast.success("Payment undone — its bank and ledger entries are removed");
      setUndoTarget(null);
      invalidate();
    },
    onError: (err: Error) => toast.error(err?.message || "Could not undo the payment"),
  });

  const deleteMutation = useMutation({
    mutationFn: async (loan: LoanRow) => deleteLoan(loan, (paymentsByLoan.get(loan.id) || []).length, supabase),
    onSuccess: (_v, loan) => {
      toast.success(`Deleted ${loan.loan_name}`);
      setDeleteTarget(null);
      setSelectedId("");
      invalidate();
    },
    onError: (err: Error) => toast.error(err?.message || "Could not delete the loan"),
  });

  const closeMutation = useMutation({
    mutationFn: async (loan: LoanRow) => markLoanClosed(loan, today, supabase),
    onSuccess: () => {
      toast.success("Loan marked closed");
      invalidate();
    },
    onError: (err: Error) => toast.error(err?.message || "Could not close the loan"),
  });

  const loading = accountsQuery.isLoading || loansQuery.isLoading;

  return (
    <div className="loans-emi-workspace flex flex-col gap-3 bg-slate-50 px-2 sm:px-3 py-2 min-h-0 w-full" data-testid="loans-emi">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Button variant="outline" size="sm" className="h-9 px-3 text-sm shrink-0" onClick={goBack}>
            <ArrowLeft className="h-4 w-4 mr-1" />
            Back
          </Button>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-indigo-700 tracking-tight leading-none flex items-center gap-2">
              <Landmark className="h-5 w-5 shrink-0" />
              Loans &amp; EMI
            </h1>
            <p className="text-sm text-muted-foreground mt-1 truncate">
              Business loans, EMI schedule and payments — posted to the bank and loan ledgers
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" className="h-9 text-sm" asChild>
            <Link to={getOrgPath("/journal-vouchers")}>Day book</Link>
          </Button>
          <Button size="sm" className="h-9 text-sm" onClick={() => setNewOpen(true)} disabled={tablesMissing || !orgId} data-testid="loan-new">
            <Plus className="h-4 w-4 mr-1" />
            New loan
          </Button>
        </div>
      </div>

      {tablesMissing ? (
        <Card className="p-3 border-amber-300 bg-amber-50 text-amber-900 text-sm flex items-start gap-2" data-testid="loans-sql-missing">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <div>
            Loans &amp; EMI needs a one-time database update (SQL 142: <code>loans</code> and <code>loan_payments</code> tables). Ask
            support to run it, then reload this page.
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="loans-summary">
        <Card className="p-3 border-indigo-200 bg-gradient-to-b from-indigo-50 to-white">
          <div className="text-[11px] font-bold uppercase tracking-wide text-indigo-700">Loan outstanding</div>
          <div className="text-xl sm:text-2xl font-extrabold tabular-nums text-slate-900" data-testid="loans-total-outstanding">
            {fmt0(totals.outstanding)}
          </div>
          <div className="text-[11px] text-muted-foreground">{totals.activeCount} active loan{totals.activeCount === 1 ? "" : "s"}</div>
        </Card>
        <Card className="p-3 border-amber-200 bg-gradient-to-b from-amber-50 to-white">
          <div className="text-[11px] font-bold uppercase tracking-wide text-amber-700">Next EMI</div>
          <div className="text-xl sm:text-2xl font-extrabold tabular-nums text-slate-900" data-testid="loans-next-emi">
            {totals.nextDue ? fmt0(totals.nextDue.emi) : "—"}
          </div>
          <div className="text-[11px] text-muted-foreground truncate">
            {totals.nextDue ? `${dmy(totals.nextDue.due_date)} · ${totals.nextDue.loan.loan_name}` : "No EMI due"}
          </div>
        </Card>
        <Card className={cn("p-3 bg-gradient-to-b to-white", totals.overdueCount ? "border-red-300 from-red-50" : "border-emerald-200 from-emerald-50")}>
          <div className={cn("text-[11px] font-bold uppercase tracking-wide", totals.overdueCount ? "text-red-700" : "text-emerald-700")}>
            Overdue EMIs
          </div>
          <div className="text-xl sm:text-2xl font-extrabold tabular-nums text-slate-900" data-testid="loans-overdue">
            {totals.overdueCount ? fmt0(totals.overdueAmount) : "None"}
          </div>
          <div className="text-[11px] text-muted-foreground">{totals.overdueCount ? `${totals.overdueCount} EMI not paid yet` : "All EMIs on time"}</div>
        </Card>
        <Card className="p-3 border-slate-200 bg-gradient-to-b from-slate-50 to-white">
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">Interest paid</div>
          <div className="text-xl sm:text-2xl font-extrabold tabular-nums text-slate-900" data-testid="loans-interest-paid">
            {fmt0(totals.interestPaid)}
          </div>
          <div className="text-[11px] text-muted-foreground">Booked to "{LOAN_INTEREST_LEDGER.name}"</div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[320px_minmax(0,1fr)]">
        <Card className="p-2 space-y-2 h-fit" data-testid="loans-list">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-bold text-slate-900">Loans</h2>
            <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
              <Checkbox checked={showClosed} onCheckedChange={(v) => setShowClosed(v === true)} />
              Show closed
            </label>
          </div>
          {loading ? (
            <div className="p-4 text-sm text-muted-foreground">Loading…</div>
          ) : visible.length === 0 ? (
            <div className="p-4 text-sm text-muted-foreground text-center space-y-2">
              <div>No loans yet.</div>
              {!tablesMissing ? (
                <Button size="sm" variant="outline" onClick={() => setNewOpen(true)}>
                  <Plus className="h-4 w-4 mr-1" /> Add your first loan
                </Button>
              ) : null}
            </div>
          ) : (
            visible.map(({ loan, summary }) => {
              const pct = loan.principal > 0 ? Math.min(100, Math.round(((loan.principal - summary.outstanding) / loan.principal) * 100)) : 0;
              const active = selected?.loan.id === loan.id;
              return (
                <button
                  key={loan.id}
                  type="button"
                  onClick={() => setSelectedId(loan.id)}
                  data-testid="loan-card"
                  className={cn(
                    "w-full text-left rounded-lg border p-2.5 transition-colors",
                    active ? "border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-200" : "border-slate-200 bg-white hover:bg-slate-50",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 truncate">{loan.loan_name}</div>
                      <div className="text-xs text-muted-foreground truncate">{loan.lender_name}</div>
                    </div>
                    {loan.status === "closed" ? (
                      <span className="text-[10px] font-bold uppercase rounded border px-1.5 py-0.5 bg-slate-100 text-slate-600">Closed</span>
                    ) : summary.overdue.length ? (
                      <span className="text-[10px] font-bold uppercase rounded border px-1.5 py-0.5 bg-red-100 text-red-700 border-red-200">
                        {summary.overdue.length} overdue
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between text-xs">
                    <span className="text-slate-500">Outstanding</span>
                    <span className="font-bold tabular-nums text-slate-900">{fmt0(summary.outstanding)}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                    <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {summary.emisPaid}/{summary.emisTotal} EMIs · {fmt0(loan.emi_amount)}/month
                  </div>
                </button>
              );
            })
          )}
        </Card>

        {selected ? (
          <LoanDetail
            loan={selected.loan}
            payments={selected.payments}
            today={today}
            onPay={(kind, row) => setPay({ kind, row })}
            onUndo={setUndoTarget}
            onDelete={() => setDeleteTarget(selected.loan)}
            onMarkClosed={() => closeMutation.mutate(selected.loan)}
            closing={closeMutation.isPending}
            accounts={accounts}
          />
        ) : (
          <Card className="p-6 text-sm text-muted-foreground flex items-center justify-center">
            {tablesMissing ? "Run SQL 142 to start." : "Add a loan to see its EMI schedule."}
          </Card>
        )}
      </div>

      {newOpen && orgId ? (
        <NewLoanDialog
          orgId={orgId}
          accounts={accounts}
          cashBankAccounts={cashBankAccounts}
          usedLedgerIds={new Set(loans.filter((l) => l.status === "active").map((l) => l.loan_account_id))}
          onClose={() => setNewOpen(false)}
          onSaved={(loan) => {
            setNewOpen(false);
            setSelectedId(loan.id);
            invalidate();
          }}
        />
      ) : null}

      {pay && selected ? (
        <PayDialog
          loan={selected.loan}
          payments={selected.payments}
          draft={pay}
          today={today}
          cashBankAccounts={cashBankAccounts}
          accounts={accounts}
          onClose={() => setPay(null)}
          onSaved={() => {
            setPay(null);
            invalidate();
          }}
        />
      ) : null}

      <AlertDialog open={!!undoTarget} onOpenChange={(open) => !open && setUndoTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Undo this payment?</AlertDialogTitle>
            <AlertDialogDescription>
              {undoTarget
                ? `${KIND_LABEL[undoTarget.kind]}${undoTarget.installment_no ? ` ${undoTarget.installment_no}` : ""} of ${fmt(undoTarget.amount)} paid on ${dmy(undoTarget.paid_on)}. Its bank, loan and interest entries are removed (the voucher goes to the recycle bin).`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              disabled={undoMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (undoTarget) undoMutation.mutate(undoTarget);
              }}
            >
              Undo payment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteTarget?.loan_name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Use this only for a loan entered by mistake. Its "loan received" entry is removed from the bank and loan ledgers. The loan ledger
              itself stays in the chart of accounts.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              disabled={deleteMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (deleteTarget) deleteMutation.mutate(deleteTarget);
              }}
            >
              Delete loan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function LoanDetail({
  loan,
  payments,
  today,
  onPay,
  onUndo,
  onDelete,
  onMarkClosed,
  closing,
  accounts,
}: {
  loan: LoanRow;
  payments: LoanPaymentRow[];
  today: string;
  onPay: (kind: LoanPaymentKind, row: ScheduleRow | null) => void;
  onUndo: (p: LoanPaymentRow) => void;
  onDelete: () => void;
  onMarkClosed: () => void;
  closing: boolean;
  accounts: SeededAccount[];
}) {
  const terms = useMemo(() => loanTerms(loan), [loan]);
  const schedule = useMemo(() => buildLoanSchedule(terms, payments, today), [terms, payments, today]);
  const summary = useMemo(() => summarizeLoan(terms, payments, today), [terms, payments, today]);
  const firstUnpaid = schedule.find((r) => r.status !== "paid") || null;
  const active = loan.status === "active";
  const pct = loan.principal > 0 ? Math.min(100, Math.round(((loan.principal - summary.outstanding) / loan.principal) * 100)) : 0;
  const nameById = useMemo(() => new Map(accounts.map((a) => [a.id, a.account_name])), [accounts]);
  const history = [...payments].sort((a, b) => b.paid_on.localeCompare(a.paid_on) || b.created_at.localeCompare(a.created_at));

  return (
    <div className="space-y-3 min-w-0" data-testid="loan-detail">
      <Card className="p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 leading-tight">{loan.loan_name}</h2>
            <div className="text-sm text-muted-foreground">
              {loan.lender_name}
              {loan.account_number ? ` · A/c ${loan.account_number}` : ""} · Ledger: {nameById.get(loan.loan_account_id) || "—"}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {active && firstUnpaid ? (
              <Button size="sm" className="h-9" onClick={() => onPay("emi", firstUnpaid)} data-testid="loan-pay-emi">
                <HandCoins className="h-4 w-4 mr-1" />
                Pay EMI {firstUnpaid.installment_no}
              </Button>
            ) : null}
            {active && summary.outstanding > 0 ? (
              <>
                <Button size="sm" variant="outline" className="h-9" onClick={() => onPay("part_payment", null)} data-testid="loan-part-payment">
                  Part payment
                </Button>
                <Button size="sm" variant="outline" className="h-9" onClick={() => onPay("closure", null)} data-testid="loan-foreclose">
                  Close loan
                </Button>
              </>
            ) : null}
            {active && summary.outstanding <= 0 ? (
              <Button size="sm" variant="outline" className="h-9" onClick={onMarkClosed} disabled={closing}>
                Mark closed
              </Button>
            ) : null}
            {payments.length === 0 ? (
              <Button size="sm" variant="outline" className="h-9 text-red-700 border-red-200 hover:bg-red-50" onClick={onDelete} title="Delete loan">
                <Trash2 className="h-4 w-4" />
              </Button>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-sm">
          <Info label={loan.opening_loan ? "Balance when added" : "Loan amount"} value={fmt0(loan.principal)} />
          <Info label="Interest" value={`${loan.interest_rate}% ${loan.interest_method === "flat" ? "flat" : "reducing"}`} />
          <Info label="EMI" value={`${fmt0(loan.emi_amount)} × ${loan.tenure_months}`} />
          <Info label={loan.opening_loan ? "Added on" : "Received on"} value={dmy(loan.disbursed_on)} />
          <Info label="Outstanding" value={fmt(summary.outstanding)} strong testId="loan-outstanding" />
          <Info label="Principal paid" value={fmt0(summary.principalPaid)} />
          <Info label="Interest paid" value={fmt0(summary.interestPaid)} />
          <Info label={loan.status === "closed" ? "Closed on" : "Last EMI"} value={dmy(loan.status === "closed" ? loan.closed_on : summary.endsOn)} />
        </div>
        <div>
          <div className="flex justify-between text-xs text-slate-600 mb-1">
            <span>
              {summary.emisPaid} of {summary.emisTotal} EMIs paid
            </span>
            <span>{pct}% repaid</span>
          </div>
          <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-emerald-500 to-emerald-600" style={{ width: `${pct}%` }} />
          </div>
        </div>
        {summary.overdue.length && active ? (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 flex items-center gap-2">
            <CalendarClock className="h-4 w-4 shrink-0" />
            {summary.overdue.length} EMI overdue ({fmt(summary.overdueAmount)}) — oldest due {dmy(summary.overdue[0].due_date)}
          </div>
        ) : null}
      </Card>

      <Card className="p-0 overflow-hidden">
        <div className="px-3 py-2 border-b bg-slate-50 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">EMI schedule</h3>
          <span className="text-xs text-muted-foreground">Interest left: {fmt0(summary.interestLeft)}</span>
        </div>
        <div className="max-h-[420px] overflow-auto">
          <Table data-testid="loan-schedule">
            <TableHeader className="sticky top-0 bg-white z-10">
              <TableRow>
                <TableHead className="w-12">#</TableHead>
                <TableHead>Due date</TableHead>
                <TableHead className="text-right">EMI</TableHead>
                <TableHead className="text-right">Principal</TableHead>
                <TableHead className="text-right">Interest</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {schedule.map((r) => (
                <TableRow key={r.installment_no} data-testid="loan-schedule-row" data-status={r.status} className={r.status === "overdue" ? "bg-red-50/50" : undefined}>
                  <TableCell className="font-mono text-xs">{r.installment_no}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap">
                    {dmy(r.due_date)}
                    {r.payment && r.payment.paid_on !== r.due_date ? (
                      <div className="text-[11px] text-muted-foreground">paid {dmy(r.payment.paid_on)}</div>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-semibold">{fmt(r.emi)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmt(r.principal)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmt(r.interest)}</TableCell>
                  <TableCell className="text-right tabular-nums text-slate-600">{fmt(r.balance)}</TableCell>
                  <TableCell>
                    <span className={cn("text-[11px] font-bold rounded border px-1.5 py-0.5 whitespace-nowrap", STATUS_STYLE[r.status])}>
                      {STATUS_LABEL[r.status]}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    {active && firstUnpaid?.installment_no === r.installment_no ? (
                      <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onPay("emi", r)}>
                        Pay
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      <Card className="p-0 overflow-hidden">
        <div className="px-3 py-2 border-b bg-slate-50">
          <h3 className="text-sm font-bold text-slate-900">Payments</h3>
        </div>
        {history.length === 0 ? (
          <div className="p-4 text-sm text-muted-foreground">No payments yet.</div>
        ) : (
          <div className="overflow-auto">
            <Table data-testid="loan-payments">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Principal</TableHead>
                  <TableHead className="text-right">Interest</TableHead>
                  <TableHead>Paid from</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="text-sm whitespace-nowrap">{dmy(p.paid_on)}</TableCell>
                    <TableCell className="text-sm">
                      {KIND_LABEL[p.kind]}
                      {p.installment_no ? ` ${p.installment_no}` : ""}
                      {p.notes ? <div className="text-[11px] text-muted-foreground truncate max-w-[180px]">{p.notes}</div> : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{fmt(p.amount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(p.principal_amount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(p.interest_amount)}</TableCell>
                    <TableCell className="text-sm">{nameById.get(p.cash_bank_account_id || "") || "—"}</TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-red-700" onClick={() => onUndo(p)} title="Undo payment">
                        <Undo2 className="h-3.5 w-3.5 mr-1" />
                        Undo
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}

function Info({ label, value, strong, testId }: { label: string; value: string; strong?: boolean; testId?: string }) {
  return (
    <div className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 min-w-0">
      <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</div>
      <div className={cn("tabular-nums truncate", strong ? "text-base font-extrabold text-indigo-700" : "font-semibold text-slate-900")} data-testid={testId}>
        {value}
      </div>
    </div>
  );
}

function JournalPreview({ lines }: { lines: Array<{ side: "Dr" | "Cr"; name: string; amount: number }> }) {
  if (!lines.length) return null;
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-2 text-xs space-y-0.5" data-testid="loan-journal-preview">
      <div className="font-bold text-slate-700 mb-1">Ledger entry</div>
      {lines.map((l, i) => (
        <div key={i} className={cn("flex justify-between gap-2", l.side === "Cr" && "pl-4")}>
          <span>
            <span className={cn("font-bold", l.side === "Dr" ? "text-emerald-700" : "text-amber-700")}>{l.side}</span> {l.name}
          </span>
          <span className="tabular-nums font-semibold">{fmt(l.amount)}</span>
        </div>
      ))}
    </div>
  );
}

function defaultBankId(cashBankAccounts: SeededAccount[], preferred?: string | null) {
  if (preferred && cashBankAccounts.some((a) => a.id === preferred)) return preferred;
  const bank = cashBankAccounts.find((a) => a.account_code === "1010") || cashBankAccounts.find((a) => /bank/i.test(a.account_name));
  return (bank || cashBankAccounts[0])?.id || "";
}

function NewLoanDialog({
  orgId,
  accounts,
  cashBankAccounts,
  usedLedgerIds,
  onClose,
  onSaved,
}: {
  orgId: string;
  accounts: SeededAccount[];
  cashBankAccounts: SeededAccount[];
  usedLedgerIds: Set<string>;
  onClose: () => void;
  onSaved: (loan: LoanRow) => void;
}) {
  const [lender, setLender] = useState("");
  const [name, setName] = useState("");
  const [accountNo, setAccountNo] = useState("");
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState("");
  const [method, setMethod] = useState<InterestMethod>("reducing");
  const [months, setMonths] = useState("");
  const [emi, setEmi] = useState("");
  const [emiTouched, setEmiTouched] = useState(false);
  const [receivedOn, setReceivedOn] = useState(todayYmd());
  const [firstEmi, setFirstEmi] = useState(format(addMonths(new Date(), 1), "yyyy-MM-dd"));
  const [firstEmiTouched, setFirstEmiTouched] = useState(false);
  const [fee, setFee] = useState("");
  const [bankId, setBankId] = useState(defaultBankId(cashBankAccounts));
  const [opening, setOpening] = useState(false);
  const [ledgerId, setLedgerId] = useState("new");
  const [notes, setNotes] = useState("");

  const principal = parseAmount(amount);
  const rateNum = Math.max(0, Number(rate) || 0);
  const monthsNum = Math.max(0, Math.floor(Number(months) || 0));
  const autoEmi = principal > 0 && monthsNum > 0 ? computeEmi(principal, rateNum, monthsNum, method) : 0;
  const emiNum = emiTouched ? parseAmount(emi) : autoEmi;
  const feeNum = opening ? 0 : parseAmount(fee);
  const bank = cashBankAccounts.find((a) => a.id === bankId);

  useEffect(() => {
    if (!firstEmiTouched && receivedOn) setFirstEmi(format(addMonths(parseISO(receivedOn), 1), "yyyy-MM-dd"));
  }, [receivedOn, firstEmiTouched]);

  const existingLedgers = useMemo(
    () => accounts.filter((a) => a.account_type === "Liability" && a.account_group === LOAN_LEDGER_GROUP && !usedLedgerIds.has(a.id)),
    [accounts, usedLedgerIds],
  );
  const totals =
    principal > 0 && monthsNum > 0 && emiNum > 0
      ? loanTotals({ principal, annual_rate: rateNum, tenure_months: monthsNum, interest_method: method, emi_amount: emiNum, first_emi_date: firstEmi })
      : null;
  const ledgerName = ledgerId === "new" ? name.trim() || "New loan ledger" : accounts.find((a) => a.id === ledgerId)?.account_name || "";
  const preview =
    !opening && bank && principal > 0
      ? [
          { side: "Dr" as const, name: bank.account_name, amount: principal - feeNum },
          ...(feeNum > 0 ? [{ side: "Dr" as const, name: `${LOAN_INTEREST_LEDGER.name} (processing fee)`, amount: feeNum }] : []),
          { side: "Cr" as const, name: ledgerName, amount: principal },
        ]
      : [];

  const save = useMutation({
    mutationFn: async () => {
      const interest = await ensureLoanInterestLedger(orgId, accounts, supabase);
      return createLoan(
        {
          orgId,
          lenderName: lender,
          loanName: name,
          loanAccountId: ledgerId === "new" ? null : ledgerId,
          interestAccountId: interest.id,
          cashBank: opening ? null : bank || null,
          principal,
          interestRate: rateNum,
          interestMethod: method,
          tenureMonths: monthsNum,
          emiAmount: emiNum,
          disbursedOn: receivedOn,
          firstEmiDate: firstEmi,
          processingFee: feeNum,
          accountNumber: accountNo,
          openingLoan: opening,
          notes,
        },
        supabase,
      );
    },
    onSuccess: ({ loan, voucherNumber }) => {
      toast.success(`Loan saved${voucherNumber ? ` · ${voucherNumber}` : ""}`);
      onSaved(loan);
    },
    onError: (err: Error) => toast.error(err?.message || "Could not save the loan"),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto" data-testid="loan-new-dialog">
        <DialogHeader>
          <DialogTitle>New loan</DialogTitle>
          <DialogDescription>Enter the loan as per the bank's sanction letter. The EMI is worked out for you; change it to match the bank's.</DialogDescription>
        </DialogHeader>

        <label className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 p-2 text-sm cursor-pointer">
          <Checkbox checked={opening} onCheckedChange={(v) => setOpening(v === true)} className="mt-0.5" data-testid="loan-opening" />
          <span>
            <span className="font-semibold">Loan taken before using EzzyERP</span>
            <span className="block text-xs text-muted-foreground">
              No "loan received" entry is made: the balance still owed is put in the loan ledger as its opening balance. Enter that balance, the EMIs left and the next EMI date.
            </span>
          </span>
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Bank / lender">
            <Input value={lender} onChange={(e) => setLender(e.target.value)} placeholder="HDFC Bank" data-testid="loan-lender" />
          </Field>
          <Field label="Loan name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="HDFC Business Loan" data-testid="loan-name" />
          </Field>
          <Field label={opening ? "Balance owed today (₹)" : "Loan amount (₹)"}>
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="loan-amount" />
          </Field>
          <Field label="Interest rate (% per year)">
            <div className="flex gap-1.5">
              <Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} data-testid="loan-rate" />
              <Select value={method} onValueChange={(v) => setMethod(v as InterestMethod)}>
                <SelectTrigger className="w-[130px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="reducing">Reducing</SelectItem>
                  <SelectItem value="flat">Flat</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </Field>
          <Field label={opening ? "EMIs left (months)" : "Tenure (months)"}>
            <Input inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} data-testid="loan-months" />
          </Field>
          <Field label="EMI (₹ per month)">
            <Input
              inputMode="decimal"
              value={emiTouched ? emi : autoEmi ? String(autoEmi) : ""}
              onChange={(e) => {
                setEmiTouched(true);
                setEmi(e.target.value);
              }}
              data-testid="loan-emi"
            />
            {emiTouched && autoEmi && emiNum !== autoEmi ? (
              <button type="button" className="text-[11px] text-indigo-700 underline" onClick={() => setEmiTouched(false)}>
                Use worked-out EMI {fmt0(autoEmi)}
              </button>
            ) : null}
          </Field>
          <Field label={opening ? "Added on" : "Loan received on"}>
            <Input type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
          </Field>
          <Field label={opening ? "Next EMI date" : "First EMI date"}>
            <Input
              type="date"
              value={firstEmi}
              onChange={(e) => {
                setFirstEmiTouched(true);
                setFirstEmi(e.target.value);
              }}
              data-testid="loan-first-emi"
            />
          </Field>
          {!opening ? (
            <>
              <Field label="Received in (bank / cash)">
                <Select value={bankId} onValueChange={setBankId}>
                  <SelectTrigger data-testid="loan-bank">
                    <SelectValue placeholder="Select account" />
                  </SelectTrigger>
                  <SelectContent>
                    {cashBankAccounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.account_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Processing fee deducted (₹)">
                <Input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="0" />
              </Field>
            </>
          ) : null}
          <Field label="Loan account no. (optional)">
            <Input value={accountNo} onChange={(e) => setAccountNo(e.target.value)} />
          </Field>
          <Field label="Loan ledger">
            <Select value={ledgerId} onValueChange={setLedgerId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="new">New ledger: {name.trim() || "loan name"}</SelectItem>
                {existingLedgers.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.account_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <Field label="Notes (optional)">
          <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>

        {totals ? (
          <div className="grid grid-cols-3 gap-2 text-center" data-testid="loan-new-totals">
            <MiniStat label="EMI" value={fmt0(emiNum)} />
            <MiniStat label="Total interest" value={fmt0(totals.totalInterest)} />
            <MiniStat label={`Total in ${totals.months} months`} value={fmt0(totals.totalPayable)} />
          </div>
        ) : null}
        <JournalPreview lines={preview} />

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending} data-testid="loan-save">
            {save.isPending ? "Saving…" : "Save loan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PayDialog({
  loan,
  payments,
  draft,
  today,
  cashBankAccounts,
  accounts,
  onClose,
  onSaved,
}: {
  loan: LoanRow;
  payments: LoanPaymentRow[];
  draft: PayDraft;
  today: string;
  cashBankAccounts: SeededAccount[];
  accounts: SeededAccount[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const summary = summarizeLoan(loanTerms(loan), payments, today);
  const row = draft.row;
  const isEmi = draft.kind === "emi";
  const isClosure = draft.kind === "closure";
  const [paidOn, setPaidOn] = useState(today);
  const [amount, setAmount] = useState(isEmi && row ? String(row.emi) : isClosure ? String(summary.outstanding) : "");
  const [interest, setInterest] = useState(isEmi && row ? String(row.interest) : "");
  const [bankId, setBankId] = useState(defaultBankId(cashBankAccounts, loan.cash_bank_account_id));
  const [notes, setNotes] = useState("");
  const bank = cashBankAccounts.find((a) => a.id === bankId);
  const interestName = accounts.find((a) => a.id === loan.interest_account_id)?.account_name || LOAN_INTEREST_LEDGER.name;
  const loanName = accounts.find((a) => a.id === loan.loan_account_id)?.account_name || loan.loan_name;

  const amountNum = parseAmount(amount);
  const interestNum = parseAmount(interest);
  // EMI: interest first, the rest principal. Part payment: the amount is principal (+ charges).
  // Closure: the outstanding principal + interest / charges.
  const split = isEmi
    ? splitLoanPayment(amountNum, interestNum)
    : isClosure
      ? { principal: summary.outstanding, interest: interestNum }
      : { principal: amountNum, interest: interestNum };
  const total = Math.round((split.principal + split.interest) * 100) / 100;
  const overPrincipal = split.principal > summary.outstanding + 0.5;

  const preview =
    bank && total > 0
      ? [
          ...(split.principal > 0 ? [{ side: "Dr" as const, name: loanName, amount: split.principal }] : []),
          ...(split.interest > 0 ? [{ side: "Dr" as const, name: interestName, amount: split.interest }] : []),
          { side: "Cr" as const, name: bank.account_name, amount: total },
        ]
      : [];

  const save = useMutation({
    mutationFn: async () => {
      if (!bank) throw new Error("Select the bank / cash account the money was paid from");
      if (overPrincipal) throw new Error(`Principal is more than the outstanding ${fmt(summary.outstanding)}`);
      const res = await recordLoanPayment(
        {
          loan,
          kind: draft.kind,
          installmentNo: isEmi ? row?.installment_no ?? null : null,
          dueDate: isEmi ? row?.due_date ?? null : null,
          paidOn,
          principal: split.principal,
          interest: split.interest,
          cashBank: bank,
          notes,
        },
        supabase,
      );
      // Last EMI paid: the loan is done.
      if (!isClosure && summary.outstanding - split.principal <= 0.5) await markLoanClosed(loan, paidOn, supabase);
      return res;
    },
    onSuccess: ({ voucherNumber }) => {
      toast.success(`${KIND_LABEL[draft.kind]} saved${voucherNumber ? ` · ${voucherNumber}` : ""}`);
      onSaved();
    },
    onError: (err: Error) => toast.error(err?.message || "Could not save the payment"),
  });

  const title = isEmi ? `Pay EMI ${row?.installment_no ?? ""} of ${loan.tenure_months}` : isClosure ? "Close loan (pay off the balance)" : "Part payment";

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto" data-testid="loan-pay-dialog">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {loan.loan_name} · outstanding {fmt(summary.outstanding)}
            {isEmi && row ? ` · due ${dmy(row.due_date)}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Paid on">
            <Input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </Field>
          <Field label="Paid from (bank / cash)">
            <Select value={bankId} onValueChange={setBankId}>
              <SelectTrigger data-testid="loan-pay-bank">
                <SelectValue placeholder="Select account" />
              </SelectTrigger>
              <SelectContent>
                {cashBankAccounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.account_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {isClosure ? (
            <Field label="Principal paid off (₹)">
              <Input value={String(summary.outstanding)} readOnly className="bg-slate-50" />
            </Field>
          ) : (
            <Field label={isEmi ? "EMI amount paid (₹)" : "Amount paid towards principal (₹)"}>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="loan-pay-amount" />
            </Field>
          )}
          <Field label={isEmi ? "Of which interest (₹)" : isClosure ? "Interest / foreclosure charges (₹)" : "Charges / interest (₹, optional)"}>
            <Input inputMode="decimal" value={interest} onChange={(e) => setInterest(e.target.value)} placeholder="0" data-testid="loan-pay-interest" />
          </Field>
        </div>
        {isEmi ? (
          <p className="text-xs text-muted-foreground">
            Interest is taken from the schedule; change it to match the bank statement. The rest ({fmt(split.principal)}) reduces the loan.
          </p>
        ) : null}
        <Field label="Notes (optional)">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="UTR / cheque no." />
        </Field>

        <div className="grid grid-cols-3 gap-2 text-center">
          <MiniStat label="Principal" value={fmt(split.principal)} />
          <MiniStat label="Interest" value={fmt(split.interest)} />
          <MiniStat label="Total paid" value={fmt(total)} />
        </div>
        {overPrincipal ? <div className="text-sm text-red-700">Principal is more than the outstanding {fmt(summary.outstanding)}.</div> : null}
        <JournalPreview lines={preview} />

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending || total <= 0 || overPrincipal} data-testid="loan-pay-save">
            {save.isPending ? "Saving…" : "Save payment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    // A wrapping <label> names the input inside it (and lets a click on the text focus it).
    <label className="block space-y-1.5 min-w-0">
      <span className="text-sm font-semibold leading-none">{label}</span>
      {children}
    </label>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-slate-200 bg-white px-2 py-1.5">
      <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="text-sm font-bold tabular-nums text-slate-900">{value}</div>
    </div>
  );
}
