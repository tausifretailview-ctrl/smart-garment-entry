import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, CreditCard, Loader2, Smartphone, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  pineLabsCancel,
  pineLabsCheck,
  pineLabsSendBill,
  type PineLabsCollectOutcome,
  type PineLabsInvoke,
  type PineLabsMode,
  type PineLabsPaymentInfo,
} from "@/lib/data/pineLabsTerminal";
import { posMethodForPineLabsMode } from "../../../supabase/functions/_shared/pineLabs";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const POLL_MS = 3000;

type Phase = "sending" | "waiting" | "cancelling" | "approved" | "failed";

/**
 * POS → Card / UPI with the Pine Labs machine switched on: sends the amount to the machine, waits
 * while the customer pays there, and tells POS how to go on (approved / paid by hand / not paid).
 * It closes only through its own buttons (Esc or a click outside must not drop a payment).
 */
export function PineLabsCollectDialog({
  organizationId,
  amount,
  mode,
  clientId,
  counterName,
  referencePrefix,
  cashier,
  autoCancelMinutes,
  invoke,
  onDone,
}: {
  organizationId: string;
  amount: number;
  mode: PineLabsMode;
  clientId?: string;
  counterName?: string | null;
  referencePrefix?: string;
  cashier?: string | null;
  autoCancelMinutes: number;
  invoke: PineLabsInvoke;
  onDone: (outcome: PineLabsCollectOutcome) => void;
}) {
  const [phase, setPhase] = useState<Phase>("sending");
  const [txn, setTxn] = useState<{ transactionId: string; ptrn: number } | null>(null);
  const [message, setMessage] = useState("");
  const [payment, setPayment] = useState<PineLabsPaymentInfo | null>(null);
  const alive = useRef(true);
  const done = useRef(false);
  const startedAt = useRef(0);

  // POS redraws every second (its clock) and passes a new onDone each time: keep the latest in a
  // ref so the status timer below is not restarted by every redraw.
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const finish = useCallback((outcome: PineLabsCollectOutcome) => {
    if (done.current) return;
    done.current = true;
    onDoneRef.current(outcome);
  }, []);

  const approve = useCallback(
    (t: { transactionId: string; ptrn: number }, p: PineLabsPaymentInfo | null) => {
      setPayment(p);
      setPhase("approved");
      // A moment to see "Approved", then POS saves the bill.
      window.setTimeout(
        () => finish({ kind: "approved", transactionId: t.transactionId, ptrn: t.ptrn, method: posMethodForPineLabsMode(p?.paymentMode, mode), payment: p }),
        700,
      );
    },
    [finish, mode],
  );

  const send = useCallback(async () => {
    setPhase("sending");
    setMessage("");
    setTxn(null);
    try {
      const sent = await pineLabsSendBill(invoke, { organizationId, amount, mode, clientId, counterName, referencePrefix, cashier });
      if (!alive.current) return;
      startedAt.current = Date.now();
      setTxn({ transactionId: sent.transactionId, ptrn: sent.ptrn });
      setPhase("waiting");
    } catch (e) {
      if (!alive.current) return;
      setMessage(e instanceof Error ? e.message : "Could not send the bill to the machine");
      setPhase("failed");
    }
  }, [invoke, organizationId, amount, mode, clientId, counterName, referencePrefix, cashier]);

  useEffect(() => {
    alive.current = true;
    void send();
    return () => {
      alive.current = false;
    };
    // Sent once when the window opens; "Try again" sends again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ask Pine Labs every few seconds while the machine has the bill.
  useEffect(() => {
    if (phase !== "waiting" || !txn) return;
    let timer = 0;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      try {
        const s = await pineLabsCheck(invoke, organizationId, txn.transactionId);
        if (stopped || !alive.current) return;
        if (s.status === "approved") return approve(txn, s.payment);
        if (s.status === "failed" || s.status === "cancelled") {
          setMessage(s.message || (s.status === "cancelled" ? "The payment was cancelled on the machine" : "The payment failed"));
          return setPhase("failed");
        }
      } catch {
        /* a failed check: ask again */
      }
      if (Date.now() - startedAt.current > (autoCancelMinutes * 60 + 45) * 1000) {
        setMessage(`No payment received in ${autoCancelMinutes} minutes`);
        return setPhase("failed");
      }
      timer = window.setTimeout(() => void tick(), POLL_MS);
    };
    timer = window.setTimeout(() => void tick(), POLL_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [phase, txn, invoke, organizationId, approve, autoCancelMinutes]);

  /** Withdraw the open request; a payment that just went through is kept. */
  const withdraw = async (): Promise<"approved" | "cancelled" | "still-open"> => {
    if (!txn) return "cancelled";
    try {
      const s = await pineLabsCancel(invoke, organizationId, txn.transactionId);
      if (s.status === "approved") {
        approve(txn, s.payment);
        return "approved";
      }
      if (s.status === "cancelled" || s.status === "failed") return "cancelled";
      setMessage(s.message);
      return "still-open";
    } catch {
      return "still-open";
    }
  };

  const cancel = async () => {
    if (phase === "failed" || !txn) return finish({ kind: "cancelled" });
    setPhase("cancelling");
    const r = await withdraw();
    if (!alive.current || r === "approved") return;
    if (r === "cancelled") return finish({ kind: "cancelled" });
    toast.error("The machine has already taken up this bill. Finish or cancel it on the machine.");
    setPhase("waiting");
  };

  const paidByHand = async () => {
    if (!window.confirm(`Was ${money(amount)} paid on the card machine?\n\nThe bill will be saved as paid without the machine's confirmation.`)) return;
    if (txn && phase === "waiting") {
      setPhase("cancelling");
      const r = await withdraw();
      if (!alive.current || r === "approved") return;
    }
    finish({ kind: "manual" });
  };

  const busy = phase === "sending" || phase === "cancelling";
  const ModeIcon = mode === "upi" ? Smartphone : CreditCard;

  return (
    <Dialog open>
      <DialogContent
        className="max-w-md [&>button]:hidden"
        data-testid="pine-labs-collect"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ModeIcon className="h-5 w-5 text-primary" />
            Pay on card machine
          </DialogTitle>
          <DialogDescription>
            {mode === "upi" ? "UPI" : mode === "card" ? "Card" : "Card / UPI"} payment on the Pine Labs machine.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-xl border bg-muted/40 p-4 text-center">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Amount</div>
          <div className="text-3xl font-bold tabular-nums" data-testid="pine-labs-amount">{money(amount)}</div>
          {txn ? (
            <div className="mt-1 text-xs text-muted-foreground">
              Machine reference <span className="font-mono font-semibold text-foreground" data-testid="pine-labs-ptrn">{txn.ptrn}</span>
            </div>
          ) : null}
        </div>

        <div className="min-h-[4.5rem] text-sm" data-testid="pine-labs-status" data-phase={phase}>
          {phase === "sending" ? (
            <p className="flex items-center gap-2 font-medium"><Loader2 className="h-4 w-4 animate-spin" /> Sending the bill to the machine…</p>
          ) : phase === "waiting" || phase === "cancelling" ? (
            <div className="space-y-1">
              <p className="flex items-center gap-2 font-semibold text-amber-700">
                <Loader2 className="h-4 w-4 animate-spin" />
                {phase === "cancelling" ? "Cancelling…" : "Waiting for payment on the machine…"}
              </p>
              <p className="text-xs text-muted-foreground">
                On the machine: Payments → Cloud Based Transaction → Get Open Transaction, check the amount and take the payment.
              </p>
            </div>
          ) : phase === "approved" ? (
            <div className="space-y-0.5">
              <p className="flex items-center gap-2 font-semibold text-emerald-700"><CheckCircle2 className="h-5 w-5" /> Payment approved. Saving the bill…</p>
              {payment?.rrn || payment?.cardNumber ? (
                <p className="text-xs text-muted-foreground">
                  {[payment?.paymentMode, payment?.cardNumber, payment?.rrn ? `RRN ${payment.rrn}` : ""].filter(Boolean).join(" · ")}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="flex items-start gap-2 font-semibold text-red-600">
              <XCircle className="mt-0.5 h-5 w-5 shrink-0" />
              <span>{message || "The payment did not go through"}</span>
            </p>
          )}
        </div>

        {phase !== "approved" ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => void paidByHand()} disabled={busy} data-testid="pine-labs-manual">
              Paid on machine, save bill
            </Button>
            {phase === "failed" ? (
              <Button variant="outline" onClick={() => void send()} data-testid="pine-labs-retry">
                Try again
              </Button>
            ) : null}
            <Button variant={phase === "failed" ? "default" : "outline"} onClick={() => void cancel()} disabled={busy} data-testid="pine-labs-cancel">
              {phase === "failed" ? "Other payment mode" : "Cancel payment"}
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
