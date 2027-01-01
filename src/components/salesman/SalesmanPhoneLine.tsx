import { useState } from "react";
import { Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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

export type SalesmanDeviceRow = {
  user_id: string;
  device_label: string | null;
  bound_at: string | null;
  last_seen_at: string | null;
  last_refused_at: string | null;
  last_refused_label: string | null;
  /** SQL 188: what the phone last said about sharing (on, denied, gps-off, …). */
  tracking_status?: string | null;
  tracking_status_at?: string | null;
  /** SQL 243: names of the extra devices using this login (iPad, second mobile), comma separated. */
  extra_device_labels?: string | null;
};

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" });
const shortDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

/**
 * Salesman Locations: the one phone that may use this salesman's Field Sales login (SQL 116), a
 * warning when another phone tried, and Reset phone for a new phone.
 */
export function SalesmanPhoneLine({
  employeeName,
  device,
  onReset,
}: {
  employeeName: string;
  device: SalesmanDeviceRow | null;
  onReset: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const reset = async () => {
    setBusy(true);
    try {
      await onReset();
      toast.success(`${employeeName}'s phone was reset. The next phone that opens the Field Sales app becomes his phone.`);
      setConfirming(false);
    } catch (e) {
      toast.error((e as Error)?.message || "Could not reset the phone");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-1.5 text-xs" data-testid="salesman-phone">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-600">
        <Smartphone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        {device ? (
          <span className="min-w-0 flex-1" data-testid="salesman-phone-label">
            Phone: <span className="font-medium text-slate-800">{device.device_label || "Phone"}</span>
            {device.bound_at ? ` · since ${shortDate(device.bound_at)}` : ""}
            {device.extra_device_labels ? (
              <span data-testid="salesman-phone-extra">
                {" "}
                · also on <span className="font-medium text-slate-800">{device.extra_device_labels}</span> (no location)
              </span>
            ) : null}
          </span>
        ) : (
          <span className="min-w-0 flex-1" data-testid="salesman-phone-label">No phone yet: the first phone that opens the Field Sales app becomes his phone.</span>
        )}
        {device && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            onClick={() => setConfirming(true)}
            data-testid="salesman-phone-reset"
          >
            Reset phone
          </Button>
        )}
      </div>
      {device?.last_refused_at && (
        <p className="mt-1 rounded bg-amber-50 px-2 py-1 font-medium text-amber-800" data-testid="salesman-phone-refused">
          Another phone{device.last_refused_label ? ` (${device.last_refused_label})` : ""} tried this login on{" "}
          {shortDateTime(device.last_refused_at)} and was stopped.
        </p>
      )}
      <AlertDialog open={confirming} onOpenChange={(o) => !busy && setConfirming(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset {employeeName}'s phone?</AlertDialogTitle>
            <AlertDialogDescription>
              Do this when he has a new phone or reinstalled the app. The next phone that opens the Field Sales app with his
              login becomes his phone, and only that phone's location is kept. Extra devices (iPad, second mobile) are
              freed too and must open the app again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void reset();
              }}
              data-testid="salesman-phone-reset-confirm"
            >
              {busy ? "Resetting…" : "Reset phone"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
