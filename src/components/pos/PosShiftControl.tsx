import { memo, useEffect, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { Loader2, Lock, LockOpen, MonitorSmartphone } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { CloseShiftDialog } from "@/components/pos-shifts/CloseShiftDialog";
import { POS_SHIFT_OPEN_REQUEST, usePosShift } from "@/hooks/usePosShift";
import {
  fetchOpenShiftOnCounter,
  openPosShift,
  readDeviceCounter,
  saveDeviceCounter,
} from "@/lib/data/posShifts";

/**
 * POS bottom bar (next to Last Bill): this computer's counter and the cashier's shift
 * (Settings → POS → Counter shifts). Opens the "Open shift" window by itself when a shift must be open to bill. Own
 * state only, so typing and scanning on the POS never redraw it.
 */
export const PosShiftControl = memo(function PosShiftControl() {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const orgId = currentOrganization?.id ?? "";
  const { cfg, shift, missingSql, blocksBilling, refresh } = usePosShift();
  const [opening, setOpening] = useState(false);
  const [closing, setClosing] = useState(false);
  const askedRef = useRef(false);

  // A shift must be open to bill: ask once when the POS opens (and again after a close).
  useEffect(() => {
    if (blocksBilling && !askedRef.current) {
      askedRef.current = true;
      setOpening(true);
    }
    if (!blocksBilling) askedRef.current = false;
  }, [blocksBilling]);

  useEffect(() => {
    const onRequest = () => setOpening(true);
    window.addEventListener(POS_SHIFT_OPEN_REQUEST, onRequest);
    return () => window.removeEventListener(POS_SHIFT_OPEN_REQUEST, onRequest);
  }, []);

  if (!cfg.enabled || !orgId) return null;

  const cashierName =
    (user?.user_metadata?.full_name as string | undefined)?.trim() || user?.email?.split("@")[0] || null;

  return (
    <>
      {missingSql ? (
        <span className="shrink-0 rounded-md border border-amber-400/60 bg-amber-500/15 px-2 py-1 text-xs font-semibold text-amber-300">
          Run SQL 82 for counter shifts
        </span>
      ) : shift ? (
        <div className="flex shrink-0 items-center gap-1.5" data-testid="pos-shift-chip">
          <span className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-emerald-400/50 bg-emerald-500/15 px-2.5 text-xs font-semibold text-emerald-300">
            <LockOpen className="h-3.5 w-3.5" />
            {shift.counter_name} · since {format(parseISO(shift.opened_at), "h:mm a")}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-8 border-slate-500 bg-transparent px-2.5 text-xs text-white hover:bg-slate-700 hover:text-white"
            onClick={() => setClosing(true)}
            data-testid="pos-shift-close"
          >
            Close shift
          </Button>
        </div>
      ) : (
        <Button
          size="sm"
          variant={cfg.requireShift ? "destructive" : "outline"}
          className="h-8 shrink-0 px-2.5 text-xs"
          onClick={() => setOpening(true)}
          data-testid="pos-shift-open"
        >
          <Lock className="mr-1 h-3.5 w-3.5" /> Open shift
        </Button>
      )}

      {opening && !shift ? (
        <OpenShiftDialog
          orgId={orgId}
          counters={cfg.counters}
          required={cfg.requireShift}
          cashierName={cashierName}
          onCancel={() => setOpening(false)}
          onOpened={() => {
            setOpening(false);
            refresh();
          }}
        />
      ) : null}

      {closing && shift ? (
        <CloseShiftDialog
          orgId={orgId}
          shift={shift}
          onClose={() => setClosing(false)}
          onClosed={() => {
            setClosing(false);
            refresh();
          }}
        />
      ) : null}
    </>
  );
});

function OpenShiftDialog({
  orgId,
  counters,
  required,
  cashierName,
  onCancel,
  onOpened,
}: {
  orgId: string;
  counters: string[];
  required: boolean;
  cashierName: string | null;
  onCancel: () => void;
  onOpened: () => void;
}) {
  const [counter, setCounter] = useState(() => readDeviceCounter(orgId, counters) ?? counters[0] ?? "");
  const [cash, setCash] = useState("");
  const [saving, setSaving] = useState(false);

  const open = async () => {
    setSaving(true);
    try {
      await openPosShift(orgId, { counter, openingCash: cash === "" ? 0 : Number(cash), cashierName });
      saveDeviceCounter(orgId, counter);
      toast.success(`Shift opened on ${counter}`);
      onOpened();
    } catch (e) {
      let message = e instanceof Error ? e.message : "Shift not opened";
      if (/already has an open shift/.test(message)) {
        const busy = await fetchOpenShiftOnCounter(orgId, counter);
        if (busy?.cashier_name) message = `${counter} is open for ${busy.cashier_name}. Close it there, or pick another counter.`;
      }
      toast.error("Shift not opened", { description: message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onCancel()}>
      <DialogContent className="max-w-md" data-testid="open-shift-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MonitorSmartphone className="h-5 w-5 text-primary" /> Open shift
          </DialogTitle>
          <DialogDescription>
            {required ? "Bills are made on an open shift. " : ""}Pick this computer's counter and enter the cash in the drawer now.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Counter</Label>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Counter">
              {counters.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={counter === c}
                  onClick={() => setCounter(c)}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-sm font-semibold",
                    counter === c ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                  )}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="open-shift-cash">Opening cash in drawer (₹)</Label>
            <Input
              id="open-shift-cash"
              type="number"
              inputMode="decimal"
              min={0}
              autoFocus
              value={cash}
              placeholder="0"
              onChange={(e) => setCash(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !saving) void open();
              }}
            />
          </div>
          {cashierName ? <p className="text-xs text-muted-foreground">Cashier: {cashierName}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={saving}>
            {required ? "Later" : "Cancel"}
          </Button>
          <Button onClick={() => void open()} disabled={saving || !counter} data-testid="open-shift-save">
            {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            Open shift
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
