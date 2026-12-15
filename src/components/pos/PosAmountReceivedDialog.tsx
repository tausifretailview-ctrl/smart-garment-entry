import { useEffect, useRef, useState } from "react";
import { Banknote, CreditCard, Smartphone } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  checkPosAmountReceived,
  parsePosAmountReceived,
  posQuickCashAmounts,
  type PosAmountReceivedMethod,
} from "./posAmountReceived";

type Props = {
  /** Payment key pressed (F1 Cash, F2 UPI, F3 Card); null keeps the window shut. */
  method: PosAmountReceivedMethod | null;
  /** What the customer has to pay on this bill (after advance / sale return). */
  due: number;
  onCancel: () => void;
  /** Amount received and change given back; the bill then saves and prints. */
  onConfirm: (received: number, returnAmount: number) => void;
};

const LABEL: Record<PosAmountReceivedMethod, string> = { cash: "Cash", upi: "UPI", card: "Card" };
const KEY: Record<PosAmountReceivedMethod, string> = { cash: "F1", upi: "F2", card: "F3" };

const inr = (n: number) =>
  `₹${(Math.round(n * 100) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Settings → POS "Ask amount received": after F1 / F2 / F3 the cashier types what the customer
 * gave. Cash shows the return amount (bill 4300, given 4500 → return 200). Enter saves and prints.
 */
export function PosAmountReceivedDialog({ method, due, onCancel, onConfirm }: Props) {
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const open = method != null;

  useEffect(() => {
    if (!open) return;
    // Cash starts empty (Enter = exact amount); UPI / Card start at the bill amount.
    setText(method === "cash" ? "" : String(Math.round(due * 100) / 100));
    const t = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 50);
    return () => window.clearTimeout(t);
  }, [open, method, due]);

  if (!method) return null;

  const received = parsePosAmountReceived(text, due);
  const check = checkPosAmountReceived(method, due, received);
  const Icon = method === "cash" ? Banknote : method === "upi" ? Smartphone : CreditCard;

  const submit = () => {
    if (check.ok) onConfirm(received, check.returnAmount);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="max-w-sm" data-testid="pos-amount-received-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Icon className="h-5 w-5 text-primary" />
            {LABEL[method]} payment ({KEY[method]})
          </DialogTitle>
          <DialogDescription>
            Bill amount <span className="font-semibold text-foreground">{inr(due)}</span>
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="space-y-3"
        >
          <label className="text-sm font-medium" htmlFor="pos-amount-received">
            {method === "cash" ? "Cash received" : `${LABEL[method]} amount`}
          </label>
          <Input
            id="pos-amount-received"
            ref={inputRef}
            inputMode="decimal"
            autoComplete="off"
            placeholder={method === "cash" ? `${Math.round(due * 100) / 100} (exact)` : ""}
            value={text}
            onChange={(e) => setText(e.target.value.replace(/[^\d.]/g, ""))}
            className="h-14 text-center !text-2xl font-bold tabular-nums"
            aria-invalid={!check.ok}
          />
          {method === "cash" && (
            <div className="flex flex-wrap gap-2">
              {posQuickCashAmounts(due).map((amt) => (
                <Button
                  key={amt}
                  type="button"
                  variant="outline"
                  size="sm"
                  tabIndex={-1}
                  onClick={() => {
                    setText(String(amt));
                    inputRef.current?.focus();
                  }}
                >
                  ₹{amt.toLocaleString("en-IN")}
                </Button>
              ))}
            </div>
          )}
          {check.ok ? (
            method === "cash" ? (
              <div className="rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 flex items-center justify-between">
                <span className="text-sm font-medium text-emerald-800">Return amount</span>
                <span className="text-2xl font-extrabold text-emerald-700 tabular-nums" data-testid="pos-return-amount">
                  {inr(check.returnAmount)}
                </span>
              </div>
            ) : null
          ) : "short" in check ? (
            <p className="text-sm text-destructive">
              Short by {inr(check.short)}. For part payment use Mix Pay (F6) or Credit (F4).
            </p>
          ) : (
            <p className="text-sm text-destructive">
              {LABEL[method]} cannot be more than the bill ({inr("extra" in check ? check.extra : 0)} extra). Use Mix Pay (F6) to split.
            </p>
          )}
          <DialogFooter className="pt-1">
            <Button type="button" variant="outline" onClick={onCancel}>Cancel (Esc)</Button>
            <Button type="submit" disabled={!check.ok}>OK, Save &amp; Print (Enter)</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
