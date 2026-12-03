import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useSettings } from "@/hooks/useSettings";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useCashTallySlipPrint } from "@/hooks/useCashTallySlipPrint";
import { CashTallyThermalSlip } from "@/components/CashTallyThermalSlip";
import { resolveBranchCode, shiftSlipAdjustments, type CashTallySlipData } from "@/utils/cashTallySlip";
import { fetchShiftSlipNo } from "@/lib/data/cashTallySlipNo";
import {
  DENOMINATIONS,
  closePosShift,
  denominationTotal,
  expectedShiftCash,
  fetchShiftSales,
  summarizeShiftSales,
  type DenominationCount,
  type PosShift,
} from "@/lib/data/posShifts";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Close a counter shift: the shift's figures, the cash expected in the drawer, a note count
 * and the difference (short / excess). Used at POS (own shift) and on the Shift Report
 * (owner / manager closing a shift left open).
 */
export function CloseShiftDialog({
  orgId,
  shift,
  onClose,
  onClosed,
}: {
  orgId: string;
  shift: PosShift;
  onClose: () => void;
  onClosed: (closed: PosShift) => void;
}) {
  const [notes, setNotes] = useState<DenominationCount>({});
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const { data: sales, isLoading, error } = useQuery({
    queryKey: ["pos-shift-sales", orgId, shift.id],
    queryFn: () => fetchShiftSales(orgId, shift.id),
    staleTime: 0,
  });
  const summary = useMemo(() => summarizeShiftSales(sales ?? []), [sales]);
  const expected = expectedShiftCash(shift.opening_cash, summary);
  const counted = denominationTotal(notes);
  const difference = Math.round((counted - expected) * 100) / 100;
  const touched = Object.values(notes).some((v) => Number(v) > 0);

  // Thermal acknowledgement slip of what is counted now (print, then close the shift).
  const { data: settings } = useSettings();
  const { currentOrganization } = useOrganization();
  const slip = useCashTallySlipPrint();
  const { data: slipNo } = useQuery({
    queryKey: ["cash-tally-shift-slip-no", orgId, shift.id],
    queryFn: () => fetchShiftSlipNo(supabase as never, orgId, shift.closed_at),
    staleTime: 60_000,
  });
  const slipData = useMemo((): CashTallySlipData => {
    const s = settings as { business_name?: string; sale_settings?: { branch_code?: string } } | null | undefined;
    const noteCounts: Record<number, number> = {};
    for (const v of DENOMINATIONS) noteCounts[v] = Math.max(0, Math.floor(Number(notes[v]) || 0));
    return {
      businessName: s?.business_name || currentOrganization?.name || "",
      receiptNo: slipNo ?? null,
      branch: resolveBranchCode(s?.sale_settings, currentOrganization?.name),
      date: format(parseISO(shift.opened_at), "yyyy-MM-dd"),
      user: shift.cashier_name || "",
      machine: shift.counter_name,
      cashier: shift.cashier_name || "",
      narration: remarks,
      depositedAt: new Date().toISOString(),
      notes: noteCounts,
      coins: Math.max(0, Number(notes.coins) || 0),
      cash: counted,
      card: summary.card,
      upi: summary.upi,
      ...shiftSlipAdjustments(sales),
      received: { cash: summary.cash, card: summary.card, upi: summary.upi, bank: 0, credit: summary.credit },
      openingCash: Number(shift.opening_cash) || 0,
      difference,
    };
  }, [settings, currentOrganization?.name, slipNo, shift, remarks, notes, counted, summary, sales, difference]);

  const save = async () => {
    if (!touched && !window.confirm("No cash counted (₹0). Close the shift with ₹0 in the drawer?")) return;
    setSaving(true);
    try {
      const closed = await closePosShift(orgId, shift, { denominations: notes, closingCash: counted, summary, notes: remarks });
      const d = closed.difference ?? difference;
      toast.success("Shift closed", {
        description: Math.abs(d) < 0.01 ? "Cash matches." : d < 0 ? `Short by ${money(-d)}` : `Excess ${money(d)}`,
      });
      onClosed(closed);
    } catch (e) {
      toast.error("Shift not closed", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setSaving(false);
    }
  };

  const row = (label: string, value: string, strong = false) => (
    <div className={cn("flex items-center justify-between py-1 text-sm", strong && "font-bold")}>
      <span className={strong ? "" : "text-muted-foreground"}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto" data-testid="close-shift-dialog">
        <DialogHeader>
          <DialogTitle>
            Close shift · {shift.counter_name}
          </DialogTitle>
          <DialogDescription>
            {shift.cashier_name || "Cashier"} · opened {format(parseISO(shift.opened_at), "d MMM, h:mm a")}. Count the cash in the drawer.
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <div className="flex h-32 items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700">
            Could not read the shift's bills. Check the internet and try again.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border p-3" data-testid="close-shift-summary">
              <div className="mb-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">This shift</div>
              {row("Bills", String(summary.bills))}
              {row("Sales", money(summary.sales))}
              {row("Cash", money(summary.cash))}
              {row("UPI", money(summary.upi))}
              {row("Card", money(summary.card))}
              {row("Credit (pay later)", money(summary.credit))}
              <div className="my-1 border-t" />
              {row("Opening cash", money(shift.opening_cash))}
              {row("Cash from bills", money(summary.cashIn))}
              {row("Expected in drawer", money(expected), true)}
            </div>
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Cash counted</div>
              <div className="grid grid-cols-2 gap-2">
                {DENOMINATIONS.map((v) => (
                  <label key={v} className="flex items-center gap-2 text-sm">
                    <span className="w-12 shrink-0 text-right font-semibold">₹{v} ×</span>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      className="h-8"
                      aria-label={`₹${v} notes`}
                      value={notes[v] ?? ""}
                      onChange={(e) => setNotes((n) => ({ ...n, [v]: e.target.value === "" ? undefined : Math.max(0, Math.floor(Number(e.target.value) || 0)) }))}
                    />
                  </label>
                ))}
                <label className="col-span-2 flex items-center gap-2 text-sm">
                  <span className="w-12 shrink-0 text-right font-semibold">Coins ₹</span>
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    className="h-8"
                    aria-label="Coins"
                    value={notes.coins ?? ""}
                    onChange={(e) => setNotes((n) => ({ ...n, coins: e.target.value === "" ? undefined : Math.max(0, Number(e.target.value) || 0) }))}
                  />
                </label>
              </div>
              <div className="rounded-xl border bg-muted/40 p-3">
                {row("Counted", money(counted), true)}
                <div
                  data-testid="close-shift-difference"
                  className={cn(
                    "flex items-center justify-between py-1 text-sm font-bold",
                    Math.abs(difference) < 0.01 ? "text-emerald-700" : difference < 0 ? "text-red-600" : "text-amber-700",
                  )}
                >
                  <span>{Math.abs(difference) < 0.01 ? "Matches" : difference < 0 ? "Short" : "Excess"}</span>
                  <span className="tabular-nums">{money(Math.abs(difference))}</span>
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="close-shift-notes">Note (optional)</Label>
                <Textarea id="close-shift-notes" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
              </div>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            variant="outline"
            onClick={() => slip.print()}
            disabled={saving || isLoading || !!error}
            data-testid="cash-tally-slip-print"
            className="gap-1.5"
          >
            <Printer className="h-4 w-4" /> Print slip
          </Button>
          <Button onClick={() => void save()} disabled={saving || isLoading || !!error} data-testid="close-shift-save">
            {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            Close shift
          </Button>
        </DialogFooter>
        <div className="hidden">
          <CashTallyThermalSlip ref={slip.slipRef} data={slipData} paper={slip.paper} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
