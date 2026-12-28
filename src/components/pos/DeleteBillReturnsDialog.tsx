import { AlertTriangle, Loader2 } from "lucide-react";
import { format } from "date-fns";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { BillAdjustedReturn } from "@/utils/billAdjustedReturns";

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/**
 * Step 1 of deleting a POS bill that has a sale return adjusted on it: the sale return is
 * deleted first, then the usual bill delete window opens (Tausif, 28 Dec 2026).
 */
export function DeleteBillReturnsDialog({
  saleNumber,
  returns,
  otherBills,
  deleting,
  onDeleteReturns,
  onClose,
}: {
  saleNumber: string | null;
  returns: BillAdjustedReturn[];
  /** Other bills using the same return's credit. */
  otherBills: string[];
  deleting: boolean;
  onDeleteReturns: () => void;
  onClose: () => void;
}) {
  return (
    <AlertDialog
      open={!!saleNumber && returns.length > 0}
      onOpenChange={(open) => {
        if (!open && !deleting) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            Sale return adjusted in this invoice
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>
                <strong>{saleNumber}</strong> has a sale return adjusted on it. Delete the sale return first, then you
                can delete the invoice.
              </p>
              <div className="max-h-60 space-y-2 overflow-y-auto">
                {returns.map((r) => (
                  <div key={r.id} className="rounded-md border border-amber-200 bg-amber-50 p-2 text-sm text-amber-950">
                    <div className="flex justify-between gap-2 font-semibold">
                      <span>
                        {r.returnNumber || "Sale return"}
                        {r.returnDate ? ` · ${format(new Date(r.returnDate), "dd/MM/yyyy")}` : ""}
                      </span>
                      <span>{rupees(r.netAmount)}</span>
                    </div>
                    {r.lines.map((l, i) => (
                      <div key={i} className="flex justify-between gap-2 text-xs">
                        <span>
                          {l.productName}
                          {l.size ? ` (${l.size})` : ""} × {l.quantity}
                        </span>
                        <span>{rupees(l.lineTotal)}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
              <p>The returned items will be taken out of stock again.</p>
              {otherBills.length > 0 && (
                <p className="font-medium text-destructive">
                  This return's credit is also used on {otherBills.join(", ")}. Check that bill after deleting.
                </p>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={deleting} onClick={onDeleteReturns}>
            {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Delete sale return
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
