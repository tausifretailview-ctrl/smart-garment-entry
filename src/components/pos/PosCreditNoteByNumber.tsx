import { memo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { creditNoteByNumberMessage, type CreditNoteByNumberPlan } from "@/utils/creditNoteByNumber";

export type PosCreditNoteByNumberProps = {
  /** Bill's customer name (for "Move … to <name>"). */
  customerName: string;
  /** Stable: look the number up and say what it leads to on this bill (null: lookup failed, already told). */
  onFind: (number: string) => Promise<CreditNoteByNumberPlan | null>;
  /** Stable: move (when needed) and put the credit in S/R Adj; true when done. */
  onUse: (plan: Extract<CreditNoteByNumberPlan, { kind: "use" }>) => Promise<boolean>;
};

const money = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/**
 * POS S/R Adj → "CN No.": type or scan a sale return / credit-note number (SR/26-27/1) to use it
 * on this bill — also one saved without a customer (it moves to the bill's customer first).
 */
export const PosCreditNoteByNumber = memo(function PosCreditNoteByNumber({
  customerName,
  onFind,
  onUse,
}: PosCreditNoteByNumberProps) {
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<CreditNoteByNumberPlan | null>(null);

  const reset = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setNumber("");
      setPlan(null);
      setBusy(false);
    }
  };

  const find = async () => {
    if (!number.trim() || busy) return;
    setBusy(true);
    setPlan(null);
    try {
      setPlan(await onFind(number));
    } finally {
      setBusy(false);
    }
  };

  const use = async () => {
    if (!plan || plan.kind !== "use" || busy) return;
    setBusy(true);
    try {
      if (await onUse(plan)) reset(false);
    } finally {
      setBusy(false);
    }
  };

  const message = plan ? creditNoteByNumberMessage(plan, number) : null;

  return (
    <Popover open={open} onOpenChange={reset}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="h-9 px-1.5 ml-1 text-[11px] font-semibold text-white hover:bg-white/20"
          title="Use a credit note by its number (type or scan SR/26-27/1)"
          data-testid="pos-cn-by-number"
        >
          CN No.
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-3 space-y-2" align="center" side="top">
        <div className="text-xs font-semibold text-muted-foreground">Use credit note by number</div>
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void find();
          }}
        >
          <Input
            autoFocus
            value={number}
            onChange={(e) => {
              setNumber(e.target.value);
              setPlan(null);
            }}
            placeholder="SR/26-27/1"
            className="h-9"
            data-testid="pos-cn-number-input"
          />
          <Button type="submit" size="sm" className="h-9" disabled={busy || !number.trim()}>
            Find
          </Button>
        </form>
        {message && (
          <div className="text-xs text-destructive leading-snug" data-testid="pos-cn-number-message">
            {message}
          </div>
        )}
        {plan?.kind === "use" && (
          <div className="space-y-2" data-testid="pos-cn-number-found">
            <div className="text-sm leading-snug">
              {plan.moveToCustomer ? (
                <>
                  <b>{plan.found.returnNumber}</b> ({plan.found.customerName}, {money(plan.amount)}) has no customer.
                  Move it to <b>{customerName || "this customer"}</b> and use it on this bill?
                </>
              ) : (
                <>
                  <b>{plan.found.returnNumber}</b> — {money(plan.amount)} credit. Use it on this bill?
                </>
              )}
            </div>
            <Button type="button" size="sm" className="w-full" disabled={busy} onClick={() => void use()} data-testid="pos-cn-number-use">
              {plan.moveToCustomer ? "Move & use" : "Use"}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
});
