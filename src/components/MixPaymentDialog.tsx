import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Banknote, CreditCard, Smartphone, Building2, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { clampMixPaymentModeAmount, mixPaymentCreditDue } from "@/utils/mixPaymentAllocation";

export type MixPaymentInitialBreakdown = {
  cashAmount?: number;
  cardAmount?: number;
  upiAmount?: number;
  bankAmount?: number;
  financeAmount?: number;
};

export type MixExchangeBreakdown = {
  returnTotal: number;
  applied: number;
  refundDue: number;
};

interface MixPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  billAmount: number;
  creditApplied?: number;
  /** Existing advance to consume after save; billAmount is already net of this. */
  advanceApplied?: number;
  /** Same-bill exchange: Return / Applied / Refund due (shown in refund mode). */
  exchangeBreakdown?: MixExchangeBreakdown | null;
  /** When re-opening Mix Pay on an edited POS invoice, prefill tender rows from DB / saved snapshot. */
  initialBreakdown?: MixPaymentInitialBreakdown | null;
  /**
   * Settings → Sale "Cash on Delivery option": shows "Balance as COD" so the unpaid rest is
   * saved as Cash on Delivery (sales.is_cod) instead of plain credit. New bills only.
   */
  codEnabled?: boolean;
  onSave: (paymentData: {
    cashAmount: number;
    cardAmount: number;
    upiAmount: number;
    bankAmount: number;
    financeAmount: number;
    creditAmount: number;
    totalPaid: number;
    refundAmount: number;
    issueCreditNote?: boolean;
    refundMode?: 'cash' | 'upi' | 'bank_transfer';
    /** The balance (creditAmount) is Cash on Delivery. */
    codBalance?: boolean;
  }) => void;
}

export function MixPaymentDialog({
  open,
  onOpenChange,
  billAmount,
  creditApplied = 0,
  advanceApplied = 0,
  exchangeBreakdown = null,
  initialBreakdown = null,
  codEnabled = false,
  onSave,
}: MixPaymentDialogProps) {
  const [codBalance, setCodBalance] = useState(false);
  const [cashAmount, setCashAmount] = useState(0);
  const [cardAmount, setCardAmount] = useState(0);
  const [upiAmount, setUpiAmount] = useState(0);
  const [bankAmount, setBankAmount] = useState(0);
  const [financeAmount, setFinanceAmount] = useState(0);
  const [refundAmount, setRefundAmount] = useState(0);
  const [refundMode, setRefundMode] = useState<'cash' | 'upi' | 'bank_transfer'>('cash');

  // Refund when bill is negative OR same-bill exchange passed an explicit refund due
  // (covers net≈0 edge cases where excess was tracked only on exchangeBreakdown).
  const breakdownRefund = Math.max(0, Number(exchangeBreakdown?.refundDue) || 0);
  const isRefundMode = billAmount < -0.005 || breakdownRefund > 0.005;
  const refundRequired = Math.max(
    billAmount < -0.005 ? Math.abs(billAmount) : 0,
    breakdownRefund,
  );
  const payableBill = Math.max(0, billAmount);
  const totalPaid = cashAmount + cardAmount + upiAmount + bankAmount + financeAmount;
  const creditBalance = isRefundMode ? 0 : mixPaymentCreditDue(payableBill, totalPaid);
  const balanceAmount = creditBalance;
  const exceedsBill = !isRefundMode && totalPaid > payableBill + 0.001;
  // COD only means something while part of the bill is unpaid.
  const codOn = codEnabled && codBalance && !isRefundMode && creditBalance > 0.005;
  // A COD balance may be the whole bill (paid now ₹0).
  const cannotSave = exceedsBill || (totalPaid <= 0 && !codOn);

  // On close: clear. On open (normal mode): restore saved mix tender from initialBreakdown (edit POS / revisit).
  useEffect(() => {
    if (!open) {
      setCashAmount(0);
      setCardAmount(0);
      setUpiAmount(0);
      setBankAmount(0);
      setFinanceAmount(0);
      setRefundAmount(0);
      setRefundMode("cash");
      setCodBalance(false);
      return;
    }
    if (isRefundMode) {
      setRefundAmount(refundRequired);
      return;
    }
    const init = initialBreakdown;
    let cash = Math.max(0, Number(init?.cashAmount) || 0);
    let card = Math.max(0, Number(init?.cardAmount) || 0);
    let upi = Math.max(0, Number(init?.upiAmount) || 0);
    let bank = Math.max(0, Number(init?.bankAmount) || 0);
    let finance = Math.max(0, Number(init?.financeAmount) || 0);
    // Cap restored values so legacy over-tender rows cannot re-enter excess.
    cash = clampMixPaymentModeAmount(cash, 0, payableBill);
    card = clampMixPaymentModeAmount(card, cash, payableBill);
    upi = clampMixPaymentModeAmount(upi, cash + card, payableBill);
    bank = clampMixPaymentModeAmount(bank, cash + card + upi, payableBill);
    finance = clampMixPaymentModeAmount(finance, cash + card + upi + bank, payableBill);
    setCashAmount(cash);
    setCardAmount(card);
    setUpiAmount(upi);
    setBankAmount(bank);
    setFinanceAmount(finance);
  }, [open, isRefundMode, refundRequired, initialBreakdown, payableBill]);

  const setClampedCash = (raw: number) => {
    setCashAmount(
      clampMixPaymentModeAmount(raw, cardAmount + upiAmount + bankAmount + financeAmount, payableBill),
    );
  };
  const setClampedCard = (raw: number) => {
    setCardAmount(
      clampMixPaymentModeAmount(raw, cashAmount + upiAmount + bankAmount + financeAmount, payableBill),
    );
  };
  const setClampedUpi = (raw: number) => {
    setUpiAmount(
      clampMixPaymentModeAmount(raw, cashAmount + cardAmount + bankAmount + financeAmount, payableBill),
    );
  };
  const setClampedFinance = (raw: number) => {
    setFinanceAmount(
      clampMixPaymentModeAmount(raw, cashAmount + cardAmount + upiAmount + bankAmount, payableBill),
    );
  };

  const handleSave = (issueCreditNote: boolean = false) => {
    if (isRefundMode) {
      if (refundAmount <= 0) {
        return;
      }
      onSave({
        cashAmount: 0,
        cardAmount: 0,
        upiAmount: 0,
        bankAmount: 0,
        financeAmount: 0,
        creditAmount: 0,
        totalPaid: 0,
        refundAmount,
        issueCreditNote,
        refundMode,
      });
    } else {
      if (cannotSave) {
        return;
      }
      onSave({
        cashAmount,
        cardAmount,
        upiAmount,
        bankAmount,
        financeAmount,
        creditAmount: creditBalance,
        totalPaid,
        refundAmount: 0,
        issueCreditNote: false,
        ...(codOn ? { codBalance: true } : {}),
      });
    }

    onOpenChange(false);
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(amount);
  };

  const billShown = isRefundMode ? refundRequired : billAmount + creditApplied + advanceApplied;

  // Tender boxes left to right. Enter moves to the next box; Enter on the last saves.
  const tenderFields: Array<{
    id: string;
    label: string;
    icon: typeof Banknote;
    value: number;
    others: number;
    set: (n: number) => void;
    tone: string;
  }> = [
    { id: "cash", label: "Cash", icon: Banknote, value: cashAmount, others: totalPaid - cashAmount, set: setClampedCash, tone: "text-emerald-600" },
    { id: "card", label: "Card", icon: CreditCard, value: cardAmount, others: totalPaid - cardAmount, set: setClampedCard, tone: "text-sky-600" },
    { id: "upi", label: "UPI", icon: Smartphone, value: upiAmount, others: totalPaid - upiAmount, set: setClampedUpi, tone: "text-violet-600" },
    { id: "finance", label: "Finance", icon: Building2, value: financeAmount, others: totalPaid - financeAmount, set: setClampedFinance, tone: "text-slate-600" },
  ];

  const focusTender = (index: number) => {
    const next = tenderFields[index];
    if (!next) return;
    const el = document.getElementById(`mix-${next.id}`) as HTMLInputElement | null;
    el?.focus();
    el?.select();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 pt-4 pb-3 border-b bg-muted/40">
          <DialogTitle className={cn("text-lg font-bold", isRefundMode && "text-orange-600")}>
            {isRefundMode ? "Refund Mode - Customer Refund Required" : "Mix Payment"}
          </DialogTitle>
        </DialogHeader>

        <div className="px-5 py-4 space-y-4">
          {/* Summary strip: one row of totals */}
          <div className={cn("grid gap-3", isRefundMode ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-3")}>
            <div className={cn("rounded-lg border px-3 py-2", isRefundMode ? "bg-orange-50 border-orange-200 dark:bg-orange-950/40" : "bg-muted/60")}>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {isRefundMode ? "Refund Due" : "Bill Amount"}
              </div>
              <div className={cn("text-xl font-extrabold tabular-nums", isRefundMode && "text-orange-600")}>
                {formatCurrency(billShown)}
              </div>
            </div>
            {isRefundMode ? (
              <div className="rounded-lg border border-red-200 bg-red-50 dark:bg-red-950/40 px-3 py-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-red-700 dark:text-red-300">Refund to Customer</div>
                <div className="text-xl font-extrabold tabular-nums text-red-700 dark:text-red-300">{formatCurrency(refundRequired)}</div>
              </div>
            ) : (
              <>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Total Paid</div>
                  <div className="text-xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">{formatCurrency(totalPaid)}</div>
                </div>
                <div
                  className={cn(
                    "rounded-lg border px-3 py-2",
                    codOn
                      ? "border-orange-400 bg-orange-50 dark:bg-orange-950/40"
                      : creditBalance > 0
                        ? "border-amber-300 bg-amber-50 dark:bg-amber-950/40"
                        : "border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className={cn("text-[11px] font-semibold uppercase tracking-wide", codOn ? "text-orange-700 dark:text-orange-300" : creditBalance > 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300")}>
                      {codOn ? "Balance as COD" : creditBalance > 0 ? "Credit (Pay Later)" : "Balance"}
                    </div>
                    {codEnabled && creditBalance > 0.005 && (
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => setCodBalance((v) => !v)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2 py-px text-[11px] font-bold",
                          codOn
                            ? "border-orange-500 bg-orange-500 text-white"
                            : "border-orange-300 bg-white text-orange-700 hover:bg-orange-100 dark:bg-transparent dark:text-orange-300",
                        )}
                        title="Save the unpaid balance as Cash on Delivery (collect later from the dashboard)"
                      >
                        <Truck className="h-3 w-3" />
                        COD
                      </button>
                    )}
                  </div>
                  <div className={cn("text-xl font-extrabold tabular-nums", codOn ? "text-orange-700 dark:text-orange-300" : creditBalance > 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300")}>
                    {formatCurrency(balanceAmount)}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Credit / advance taken off the bill */}
          {!isRefundMode && (creditApplied > 0 || advanceApplied > 0) && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {creditApplied > 0 && (
                <span className="rounded-md border border-purple-300 bg-purple-50 dark:bg-purple-950/40 px-2 py-1 font-semibold text-purple-700 dark:text-purple-300">
                  Credit Applied −{formatCurrency(creditApplied)}
                </span>
              )}
              {advanceApplied > 0 && (
                <span className="rounded-md border border-orange-300 bg-orange-50 dark:bg-orange-950/40 px-2 py-1 font-semibold text-orange-700 dark:text-orange-300">
                  Advance Applied −{formatCurrency(advanceApplied)}
                </span>
              )}
              <span className="rounded-md border border-green-300 bg-green-50 dark:bg-green-950/40 px-2 py-1 font-bold text-green-700 dark:text-green-300">
                Net Payable {formatCurrency(billAmount)}
              </span>
            </div>
          )}

          {isRefundMode ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {exchangeBreakdown && exchangeBreakdown.returnTotal > 0.01 ? (
                <div className="space-y-1 p-3 rounded-lg border border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-950/40 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Return</span>
                    <span className="font-semibold tabular-nums">{formatCurrency(exchangeBreakdown.returnTotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Applied to bill</span>
                    <span className="font-semibold tabular-nums">{formatCurrency(exchangeBreakdown.applied)}</span>
                  </div>
                  <div className="flex justify-between text-orange-700 dark:text-orange-300">
                    <span className="font-medium">Refund due</span>
                    <span className="font-bold tabular-nums">{formatCurrency(exchangeBreakdown.refundDue)}</span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <Label>Refund Mode</Label>
                  <RefundModeButtons refundMode={refundMode} setRefundMode={setRefundMode} />
                </div>
              )}
              <div className="space-y-2">
                {exchangeBreakdown && exchangeBreakdown.returnTotal > 0.01 && (
                  <>
                    <Label>Refund Mode</Label>
                    <RefundModeButtons refundMode={refundMode} setRefundMode={setRefundMode} />
                  </>
                )}
                <Label htmlFor="refund" className="flex items-center gap-2">
                  <Banknote className="h-4 w-4" />
                  Refund Amount ({refundMode === 'bank_transfer' ? 'Bank Transfer' : refundMode.toUpperCase()})
                </Label>
                <Input
                  id="refund"
                  type="number"
                  min="0"
                  step="0.01"
                  value={refundAmount || ""}
                  onChange={(e) => setRefundAmount(Math.abs(Number(e.target.value) || 0))}
                  placeholder="₹ 0.00"
                  className="text-right h-11 text-lg font-bold tabular-nums"
                />
              </div>
            </div>
          ) : (
            /* Tender boxes in one row */
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {tenderFields.map((f, index) => {
                const Icon = f.icon;
                const rest = Math.max(0, Math.round((payableBill - f.others) * 100) / 100);
                const canFillRest = rest > 0.005 && Math.abs(rest - f.value) > 0.005;
                return (
                  <div
                    key={f.id}
                    className={cn(
                      "rounded-lg border p-2.5 space-y-1.5 transition-colors",
                      f.value > 0 ? "border-primary/50 bg-primary/5" : "bg-background",
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <Label htmlFor={`mix-${f.id}`} className="flex items-center gap-1.5 text-sm font-semibold">
                        <Icon className={cn("h-4 w-4", f.tone)} />
                        {f.label}
                      </Label>
                      {canFillRest && (
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => f.set(rest)}
                          className="text-[11px] font-semibold text-primary hover:underline"
                          title={`Put the remaining ${formatCurrency(rest)} in ${f.label}`}
                        >
                          Rest {formatCurrency(rest)}
                        </button>
                      )}
                    </div>
                    <Input
                      id={`mix-${f.id}`}
                      type="number"
                      min="0"
                      max={payableBill}
                      step="0.01"
                      autoFocus={index === 0}
                      value={f.value || ""}
                      onChange={(e) => f.set(Number(e.target.value) || 0)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        if (index < tenderFields.length - 1) focusTender(index + 1);
                        else handleSave(false);
                      }}
                      placeholder={f.id === "finance" ? "Financer" : "₹ 0"}
                      className="text-right h-11 text-lg font-bold tabular-nums"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter className="px-5 py-3 border-t bg-muted/40 flex-col sm:flex-row sm:items-center gap-2">
          {!isRefundMode && (
            <p className="text-xs text-muted-foreground sm:mr-auto">
              Enter = next box. Total cannot be more than {formatCurrency(payableBill)}; the rest stays as {codOn ? "Cash on Delivery" : "credit"}.
            </p>
          )}
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          {isRefundMode ? (
            <>
              <Button
                onClick={() => handleSave(false)}
                disabled={refundAmount <= 0}
                className="bg-orange-600 hover:bg-orange-700"
              >
                Process Refund
              </Button>
              <Button
                onClick={() => handleSave(true)}
                disabled={refundAmount <= 0}
                className="bg-purple-600 hover:bg-purple-700"
              >
                Issue C/Note
              </Button>
            </>
          ) : (
            <Button
              onClick={() => handleSave(false)}
              disabled={cannotSave}
              className="min-w-[130px]"
            >
              Save & Print
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RefundModeButtons({
  refundMode,
  setRefundMode,
}: {
  refundMode: 'cash' | 'upi' | 'bank_transfer';
  setRefundMode: (m: 'cash' | 'upi' | 'bank_transfer') => void;
}) {
  return (
    <div className="flex gap-2">
      {(['cash', 'upi', 'bank_transfer'] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          onClick={() => setRefundMode(mode)}
          className={cn(
            "flex-1 py-2 rounded-lg border-2 text-sm font-medium capitalize transition-all",
            refundMode === mode
              ? "border-primary bg-primary/10 text-primary"
              : "border-border text-muted-foreground hover:border-primary/40"
          )}
        >
          {mode === 'bank_transfer' ? 'Bank' : mode.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
