import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Plus } from "lucide-react";
import { useFieldSalesAccess } from "@/hooks/useFieldSalesAccess";
import { PdcChequeFormDialog } from "@/components/pdc/PdcChequeFormDialog";
import { cn } from "@/lib/utils";
import {
  PDC_QUERY_HEAD,
  PDC_STATUS_LABEL,
  SQL237_HINT,
  fetchCustomerPdcCheques,
  formatPdcDate,
  formatRupee,
  isPdcOpen,
  isPdcTableMissing,
  pdcDueBucket,
  pdcDueLabel,
  type PdcStatus,
} from "@/lib/pdcCheques";

const STATUS_TONE: Record<PdcStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  deposited: "bg-sky-100 text-sky-800",
  cleared: "bg-emerald-100 text-emerald-800",
  bounced: "bg-rose-100 text-rose-800",
  cancelled: "bg-slate-100 text-slate-600",
};

/** Field Sales → customer account → PDC tab: the customer's post-dated cheques, add a new one. */
export function FieldPdcCheques({
  organizationId,
  customerId,
  customerName,
}: {
  organizationId: string;
  customerId: string;
  customerName: string;
}) {
  const queryClient = useQueryClient();
  const { employeeName } = useFieldSalesAccess();
  const [formOpen, setFormOpen] = useState(false);
  const { data: cheques = [], isLoading, error } = useQuery({
    queryKey: [PDC_QUERY_HEAD, "customer", organizationId, customerId],
    queryFn: () => fetchCustomerPdcCheques(organizationId, customerId),
    enabled: !!organizationId && !!customerId,
    staleTime: 30_000,
    retry: (n, err) => !isPdcTableMissing(err) && n < 2,
  });

  const pending = cheques.filter((c) => isPdcOpen(c.status));
  const pendingTotal = pending.reduce((s, c) => s + c.amount, 0);

  return (
    <div className="space-y-3" data-testid="fs-pdc">
      <div className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2.5">
        <CalendarClock className="h-5 w-5 shrink-0 text-amber-700" />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium uppercase tracking-wider text-amber-800">PDC pending</p>
          <p className="text-lg font-bold tabular-nums text-amber-900">
            {formatRupee(pendingTotal)} <span className="text-xs font-semibold">· {pending.length} cheque{pending.length === 1 ? "" : "s"}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setFormOpen(true)}
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-orange-700 px-3.5 text-sm font-bold text-white shadow-sm active:bg-orange-800"
          data-testid="fs-pdc-add"
        >
          <Plus className="h-4 w-4" />
          Add PDC
        </button>
      </div>
      <p className="px-1 text-xs text-slate-500">Outstanding goes down only when the shop clears the cheque on its date.</p>

      {error && isPdcTableMissing(error) ? (
        <p className="py-6 text-center text-sm text-slate-500">{SQL237_HINT}</p>
      ) : isLoading ? (
        <p className="py-6 text-center text-sm text-slate-500">Loading cheques...</p>
      ) : cheques.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">No PDC cheques for this customer</p>
      ) : (
        cheques.map((c) => {
          const bucket = pdcDueBucket(c);
          return (
            <div key={c.id} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold">Cheque {c.cheque_number}</p>
                  <p className="text-xs text-slate-500">
                    {[c.bank_name, `received ${formatPdcDate(c.received_date)}`, c.received_by_name].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <p className="shrink-0 text-base font-bold tabular-nums">{formatRupee(c.amount)}</p>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold tabular-nums text-slate-700">
                  Date {formatPdcDate(c.cheque_date)}
                  {isPdcOpen(c.status) && (
                    <span className={cn("ml-1.5", bucket === "overdue" ? "text-rose-700" : bucket === "today" ? "text-amber-700" : "text-slate-500")}>
                      {pdcDueLabel(c)}
                    </span>
                  )}
                </span>
                <span className={cn("rounded-full px-2 py-0.5 font-bold", STATUS_TONE[c.status])}>
                  {PDC_STATUS_LABEL[c.status]}
                </span>
              </div>
              {c.status === "bounced" && c.bounce_reason && <p className="mt-1 text-xs text-rose-700">{c.bounce_reason}</p>}
              {c.notes && <p className="mt-1 text-xs text-slate-500">{c.notes}</p>}
            </div>
          );
        })
      )}

      <PdcChequeFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        organizationId={organizationId}
        fixedCustomer={{ id: customerId, name: customerName }}
        source="field_app"
        receivedByName={employeeName ?? null}
        onSaved={() => void queryClient.invalidateQueries({ queryKey: [PDC_QUERY_HEAD] })}
      />
    </div>
  );
}
