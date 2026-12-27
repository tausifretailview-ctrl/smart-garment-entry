import { format } from "date-fns";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatPayMoney, formatPayRupee } from "@/components/accounts/paymentVoucherUi";
import type { SupplierCnNote, SupplierCnUse } from "@/utils/supplierCnOffsetDetails";

export type CnOffsetBill = { id: string; ref: string; internalNo: string | null; pending: number; offset: number };

const STATUS_TEXT: Record<SupplierCnNote["status"], string> = {
  open: "Not adjusted yet",
  outstanding: "Adjusted in outstanding",
  other: "",
};

const dateText = (d: string | null) => {
  const parsed = d ? new Date(`${d}T12:00:00`) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? format(parsed, "dd/MM/yy") : "—";
};

/** The returns / credit notes behind the CN offset: of one bill (`billId`), or of the whole supplier. */
export function SupplierCnOffsetDialog({
  open,
  onOpenChange,
  supplierName,
  billId,
  onShowAll,
  bills,
  notes,
  uses,
  loading,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  supplierName: string;
  billId: string | null;
  onShowAll: () => void;
  bills: CnOffsetBill[];
  notes: SupplierCnNote[];
  uses: SupplierCnUse[];
  loading: boolean;
}) {
  const bill = billId ? bills.find((b) => b.id === billId) ?? null : null;
  const billById = new Map(bills.map((b) => [b.id, b]));
  const rows = notes
    .map((note) => ({ note, uses: uses.filter((u) => u.noteKey === note.key && (!bill || u.billId === bill.id)) }))
    .filter((r) => !bill || r.uses.length > 0);
  const total = bill ? bill.offset : notes.reduce((s, n) => s + n.available, 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] w-[calc(100vw-1.5rem)] max-w-3xl overflow-y-auto p-4 sm:p-6" data-testid="cn-offset-dialog">
        <DialogHeader>
          <DialogTitle>{bill ? `CN offset on bill ${bill.ref}` : "Supplier credit notes (CN)"}</DialogTitle>
          <DialogDescription>
            {supplierName}
            {bill?.internalNo ? ` · ${bill.internalNo}` : ""}
          </DialogDescription>
        </DialogHeader>

        {bill && (
          <div className="grid grid-cols-3 gap-2 text-center" data-testid="cn-offset-sum">
            {[
              ["Bill pending", formatPayMoney(bill.pending), "text-red-600"],
              ["Less CN offset", `−${formatPayMoney(bill.offset)}`, "text-emerald-700 dark:text-emerald-400"],
              ["Left after CN", formatPayMoney(bill.pending - bill.offset), ""],
            ].map(([label, value, tone]) => (
              <div key={label} className="rounded-lg border bg-slate-50 px-2 py-2 dark:bg-slate-900">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">{label}</div>
                <div className={`text-base font-extrabold tabular-nums sm:text-lg ${tone}`}>{value}</div>
              </div>
            ))}
          </div>
        )}

        {loading ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Loading credit notes…</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-[15px] tabular-nums">
              <thead className="bg-slate-800 text-left text-xs uppercase [&_th]:!text-white">
                <tr>
                  <th className="px-3 py-2">Return / CN no</th>
                  <th className="hidden px-3 py-2 sm:table-cell">Date</th>
                  <th className="hidden px-3 py-2 text-right sm:table-cell">CN amount</th>
                  <th className="px-3 py-2 text-right">{bill ? "On this bill" : "Offset on bills"}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ note, uses: noteUses }) => {
                  const left = note.available - noteUses.reduce((s, u) => s + u.amount, 0);
                  return (
                    <tr key={note.key} className="border-t align-top" data-testid="cn-offset-note">
                      <td className="px-3 py-2">
                        <div className="font-bold">{note.number}</div>
                        {/* Phone: date and amount here, their columns have no room. */}
                        <div className="text-[13px] sm:hidden">
                          {dateText(note.date)} · CN {formatPayMoney(note.noteAmount)}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          {[note.voucherNumber, note.originalBill && `returned from bill ${note.originalBill}`, STATUS_TEXT[note.status]]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-2 sm:table-cell">{dateText(note.date)}</td>
                      <td className="hidden whitespace-nowrap px-3 py-2 text-right font-semibold sm:table-cell">
                        {formatPayMoney(note.noteAmount)}
                        {note.available < note.noteAmount - 0.005 && (
                          <div className="text-xs font-medium text-slate-600 dark:text-slate-300">{formatPayMoney(note.available)} left</div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-bold text-emerald-700 dark:text-emerald-400">
                        {bill
                          ? `−${formatPayMoney(noteUses[0].amount)}`
                          : noteUses.map((u) => (
                              <div key={u.billId}>
                                <span className="mr-2 text-xs font-medium text-slate-600 dark:text-slate-300">{billById.get(u.billId)?.ref}</span>
                                −{formatPayMoney(u.amount)}
                              </div>
                            ))}
                        {!bill && left > 0.005 && (
                          <div className="text-xs font-medium text-slate-600 dark:text-slate-300">{formatPayMoney(left)} not on any bill</div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 bg-slate-50 font-extrabold dark:bg-slate-900">
                  <td className="px-3 py-2">{bill ? "CN offset on this bill" : "Total CN credit"}</td>
                  <td className="hidden sm:table-cell" colSpan={2} />
                  <td className="whitespace-nowrap px-3 py-2 text-right" data-testid="cn-offset-total">{formatPayMoney(total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          The app spreads this credit over the oldest bills, only to show it here. It is not taken off any bill yet. To adjust it,
          select a bill, then tick the credit note under the bills: it comes off Pay now, and saving puts it on that bill.
        </p>
        {bill && notes.length > rows.length && (
          <Button type="button" variant="outline" className="justify-self-start" onClick={onShowAll}>
            Show all credit notes ({notes.length}) · {formatPayRupee(notes.reduce((s, n) => s + n.available, 0))}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
