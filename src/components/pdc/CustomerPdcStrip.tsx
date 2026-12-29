import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, ChevronDown, ChevronUp, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { PdcChequeFormDialog } from "@/components/pdc/PdcChequeFormDialog";
import { cn } from "@/lib/utils";
import {
  PDC_CLEAR_PARAM,
  PDC_QUERY_HEAD,
  PDC_STATUS_LABEL,
  fetchCustomerPdcCheques,
  formatPdcDate,
  formatRupee,
  isPdcOpen,
  isPdcTableMissing,
  pdcDueBucket,
  pdcDueLabel,
} from "@/lib/pdcCheques";

/**
 * Customer Ledger: the customer's post-dated cheques (SQL 237). Pending ones are listed apart
 * from the ledger rows and do not change the balance; Clear posts the receipt.
 */
export function CustomerPdcStrip({
  organizationId,
  customerId,
  customerName,
}: {
  organizationId: string;
  customerId: string;
  customerName: string;
}) {
  const queryClient = useQueryClient();
  const { orgNavigate } = useOrgNavigation();
  const [open, setOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const { data: cheques = [], error } = useQuery({
    queryKey: [PDC_QUERY_HEAD, "customer", organizationId, customerId],
    queryFn: () => fetchCustomerPdcCheques(organizationId, customerId),
    enabled: !!organizationId && !!customerId,
    staleTime: 30_000,
    retry: (n, err) => !isPdcTableMissing(err) && n < 2,
  });
  if (error && isPdcTableMissing(error)) return null;

  const pending = cheques.filter((c) => isPdcOpen(c.status));
  const pendingTotal = pending.reduce((s, c) => s + c.amount, 0);
  const next = pending[0];
  const shown = open ? cheques : pending;

  return (
    <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50/60 text-sm" data-testid="ledger-pdc-strip">
      <div className="flex flex-wrap items-center gap-2 px-3 py-1.5">
        <CalendarClock className="h-4 w-4 text-amber-700" />
        <span className="font-semibold text-amber-900">
          PDC cheques pending: {pending.length} · {formatRupee(pendingTotal)}
        </span>
        {next && (
          <span className="text-amber-800">
            next {formatPdcDate(next.cheque_date)} ({pdcDueLabel(next)})
          </span>
        )}
        <span className="text-xs text-amber-700">Not in the balance until cleared</span>
        <div className="ml-auto flex gap-1">
          <Button size="sm" variant="outline" className="h-7 gap-1 border-amber-300 bg-white text-xs" onClick={() => setFormOpen(true)}>
            <Plus className="h-3.5 w-3.5" /> Add PDC
          </Button>
          {cheques.length > 0 && (
            <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={() => setOpen((v) => !v)}>
              {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              {open ? "Pending only" : `All cheques (${cheques.length})`}
            </Button>
          )}
        </div>
      </div>
      {shown.length > 0 && (
        <div className="overflow-x-auto border-t border-amber-200">
          <table className="w-full text-xs">
            <thead className="bg-amber-100/70 text-amber-900">
              <tr>
                <th className="px-2 py-1 text-left">Cheque date</th>
                <th className="px-2 py-1 text-left">Cheque no.</th>
                <th className="px-2 py-1 text-left">Bank</th>
                <th className="px-2 py-1 text-right">Amount</th>
                <th className="px-2 py-1 text-left">Status</th>
                <th className="px-2 py-1" />
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => {
                const bucket = pdcDueBucket(c);
                return (
                  <tr key={c.id} className="border-t border-amber-100 bg-white/70">
                    <td className="px-2 py-1 tabular-nums">
                      {formatPdcDate(c.cheque_date)}
                      {isPdcOpen(c.status) && (
                        <span className={cn("ml-1", bucket === "overdue" ? "text-rose-700" : bucket === "today" ? "text-amber-700" : "text-slate-500")}>
                          {pdcDueLabel(c)}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1 font-mono">{c.cheque_number}</td>
                    <td className="px-2 py-1">{c.bank_name ?? ""}</td>
                    <td className="px-2 py-1 text-right font-semibold tabular-nums">{formatRupee(c.amount)}</td>
                    <td className="px-2 py-1">
                      {PDC_STATUS_LABEL[c.status]}
                      {c.cleared_voucher_number ? ` (${c.cleared_voucher_number})` : ""}
                    </td>
                    <td className="px-2 py-1 text-right">
                      {isPdcOpen(c.status) && (
                        <Button
                          size="sm"
                          className="h-6 bg-emerald-700 px-2 text-[11px] hover:bg-emerald-800"
                          onClick={() => orgNavigate(`/accounts-payments?tab=customer-payment&${PDC_CLEAR_PARAM}=${c.id}`)}
                        >
                          Clear
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <PdcChequeFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        organizationId={organizationId}
        fixedCustomer={{ id: customerId, name: customerName }}
        onSaved={() => void queryClient.invalidateQueries({ queryKey: [PDC_QUERY_HEAD] })}
      />
    </div>
  );
}
