import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import {
  Ban,
  CalendarClock,
  CheckCircle2,
  Landmark,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  XCircle,
} from "lucide-react";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { WorkspacePage } from "@/components/workspace/WorkspacePage";
import { FormPageSkeleton } from "@/components/skeletons/FormPageSkeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { Textarea } from "@/components/ui/textarea";
import { PdcChequeFormDialog } from "@/components/pdc/PdcChequeFormDialog";
import { cn } from "@/lib/utils";
import {
  PDC_CLEAR_PARAM,
  PDC_QUERY_HEAD,
  PDC_STATUS_LABEL,
  SQL237_HINT,
  deletePdcCheque,
  fetchOrgPdcCheques,
  formatPdcDate,
  formatRupee,
  isPdcOpen,
  isPdcTableMissing,
  markPdcBounced,
  markPdcCancelled,
  markPdcDeposited,
  pdcByDate,
  pdcDueBucket,
  pdcDueLabel,
  reopenPdc,
  summarisePdc,
  ymd,
  type PdcCheque,
  type PdcStatus,
} from "@/lib/pdcCheques";

type ViewFilter = "open" | "overdue" | "today" | "week" | PdcStatus | "all";

const VIEW_LABEL: Record<ViewFilter, string> = {
  open: "All pending",
  overdue: "Date passed",
  today: "Due today",
  week: "Next 7 days",
  pending: "Pending",
  deposited: "Deposited",
  cleared: "Cleared",
  bounced: "Bounced",
  cancelled: "Cancelled",
  all: "All",
};

const STATUS_CHIP: Record<PdcStatus, string> = {
  pending: "bg-amber-100 text-amber-800 ring-amber-200",
  deposited: "bg-sky-100 text-sky-800 ring-sky-200",
  cleared: "bg-emerald-100 text-emerald-800 ring-emerald-200",
  bounced: "bg-rose-100 text-rose-800 ring-rose-200",
  cancelled: "bg-slate-100 text-slate-600 ring-slate-200",
};

const th = "sticky top-0 z-10 bg-slate-800 px-2 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-white";
const td = "px-2 py-1.5 align-middle text-sm";

export default function PdcCheques() {
  const { currentOrganization, loading: orgLoading } = useOrganization();
  const { orgNavigate } = useOrgNavigation();
  const queryClient = useQueryClient();
  const orgId = currentOrganization?.id ?? null;

  const [view, setView] = useState<ViewFilter>("open");
  const [day, setDay] = useState<Date | undefined>(undefined);
  const [month, setMonth] = useState<Date>(new Date());
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PdcCheque | null>(null);
  const [bounceFor, setBounceFor] = useState<PdcCheque | null>(null);
  const [bounceReason, setBounceReason] = useState("");
  const [deleteFor, setDeleteFor] = useState<PdcCheque | null>(null);

  const { data: cheques = [], isLoading, error } = useQuery({
    queryKey: [PDC_QUERY_HEAD, "org", orgId],
    queryFn: () => fetchOrgPdcCheques(orgId!),
    enabled: !!orgId,
    staleTime: 30_000,
  });
  const tableMissing = !!error && isPdcTableMissing(error);

  const refresh = () => queryClient.invalidateQueries({ queryKey: [PDC_QUERY_HEAD] });
  const run = async (fn: () => Promise<void>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      void refresh();
    }
  };

  const today = new Date();
  const summary = useMemo(() => summarisePdc(cheques, today), [cheques]); // eslint-disable-line react-hooks/exhaustive-deps
  const byDate = useMemo(() => pdcByDate(cheques), [cheques]);
  const dueDays = useMemo(() => Array.from(byDate.keys()).map((d) => parseISO(d)), [byDate]);
  const overdueDays = useMemo(
    () => cheques.filter((c) => pdcDueBucket(c) === "overdue").map((c) => parseISO(c.cheque_date)),
    [cheques],
  );

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const dayKey = day ? ymd(day) : null;
    return cheques.filter((c) => {
      if (dayKey) {
        if (c.cheque_date !== dayKey) return false;
      } else if (view === "open") {
        if (!isPdcOpen(c.status)) return false;
      } else if (view === "overdue" || view === "today" || view === "week") {
        if (pdcDueBucket(c) !== view) return false;
      } else if (view !== "all" && c.status !== view) {
        return false;
      }
      if (!q) return true;
      return (
        String(c.customers?.customer_name ?? "").toLowerCase().includes(q) ||
        String(c.customers?.phone ?? "").includes(q) ||
        c.cheque_number.toLowerCase().includes(q) ||
        String(c.bank_name ?? "").toLowerCase().includes(q) ||
        String(Math.round(c.amount)).includes(q)
      );
    });
  }, [cheques, view, day, search]);
  const rowsTotal = rows.reduce((s, c) => s + c.amount, 0);

  const clearCheque = (c: PdcCheque) => {
    orgNavigate(`/accounts-payments?tab=customer-payment&${PDC_CLEAR_PARAM}=${c.id}`);
  };

  if (orgLoading || !currentOrganization) {
    return <FormPageSkeleton groups={1} fieldsPerGroup={3} />;
  }

  const kpis: { key: ViewFilter; label: string; count: number; amount: number; tone: string }[] = [
    { key: "overdue", label: "Date passed", ...summary.overdue, tone: "border-rose-300 bg-rose-50 text-rose-800" },
    { key: "today", label: "Due today", ...summary.today, tone: "border-amber-300 bg-amber-50 text-amber-800" },
    { key: "week", label: "Next 7 days", ...summary.week, tone: "border-sky-300 bg-sky-50 text-sky-800" },
    { key: "open", label: "All pending", ...summary.open, tone: "border-teal-300 bg-teal-50 text-teal-800" },
    { key: "bounced", label: "Bounced", ...summary.bounced, tone: "border-slate-300 bg-white text-slate-700" },
  ];

  return (
    <WorkspacePage
      icon={CalendarClock}
      title="PDC Cheques"
      subtitle="Post-dated cheques from customers. They change the ledger only when you press Clear on or after the cheque date."
      back={{ label: "Payments", to: "/accounts-payments" }}
      scrollBody={false}
      bodyClassName="gap-2"
      testId="pdc-cheques-page"
      actions={
        <Button
          className="h-9 gap-1.5 bg-teal-700 hover:bg-teal-800"
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
          data-testid="pdc-add"
        >
          <Plus className="h-4 w-4" />
          Add PDC cheque
        </Button>
      }
    >
      {tableMissing && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">{SQL237_HINT}</div>
      )}

      <div className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-5">
        {kpis.map((k) => (
          <button
            key={k.key}
            type="button"
            onClick={() => {
              setDay(undefined);
              setView(k.key);
            }}
            className={cn(
              "rounded-xl border px-3 py-2 text-left shadow-sm transition",
              k.tone,
              view === k.key && !day && "ring-2 ring-teal-600",
            )}
            data-testid={`pdc-kpi-${k.key}`}
          >
            <div className="text-[11px] font-bold uppercase tracking-wide opacity-80">{k.label}</div>
            <div className="text-lg font-bold tabular-nums">{formatRupee(k.amount)}</div>
            <div className="text-xs">{k.count} cheque{k.count === 1 ? "" : "s"}</div>
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2 lg:flex-row">
        {/* Calendar: days with pending cheques are marked; click a day to see its cheques. */}
        <div className="shrink-0 self-start rounded-xl border border-slate-200 bg-white p-1 shadow-sm lg:w-fit" data-testid="pdc-calendar">
          <Calendar
            mode="single"
            selected={day}
            onSelect={(d) => setDay(d ?? undefined)}
            month={month}
            onMonthChange={setMonth}
            modifiers={{ due: dueDays, late: overdueDays }}
            modifiersClassNames={{
              due: "font-bold text-teal-800 bg-teal-100 rounded-md",
              late: "!bg-rose-100 !text-rose-800",
            }}
          />
          <div className="space-y-1 px-3 pb-2 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span className="inline-block h-3 w-3 rounded bg-teal-100 ring-1 ring-teal-300" /> Cheque due
              <span className="ml-2 inline-block h-3 w-3 rounded bg-rose-100 ring-1 ring-rose-300" /> Date passed, not cleared
            </div>
            {day && (
              <div className="flex items-center justify-between rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-800">
                <span>
                  {format(day, "dd MMM yyyy")}: {byDate.get(ymd(day))?.count ?? 0} pending ·{" "}
                  {formatRupee(byDate.get(ymd(day))?.amount ?? 0)}
                </span>
                <button type="button" className="text-teal-700 underline" onClick={() => setDay(undefined)}>
                  All days
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-100 p-2">
            <div className="flex flex-wrap gap-1">
              {(["open", "pending", "deposited", "cleared", "bounced", "cancelled", "all"] as ViewFilter[]).map((v) => (
                <Button
                  key={v}
                  size="sm"
                  variant={view === v && !day ? "default" : "outline"}
                  className={cn("h-8", view === v && !day && "bg-teal-700 hover:bg-teal-800")}
                  onClick={() => {
                    setDay(undefined);
                    setView(v);
                  }}
                >
                  {VIEW_LABEL[v]}
                </Button>
              ))}
            </div>
            <div className="relative ml-auto w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Customer, cheque no, bank, amount"
                className="no-uppercase h-9 pl-8 text-sm"
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full border-collapse" data-testid="pdc-table">
              <thead>
                <tr>
                  <th className={th}>Cheque date</th>
                  <th className={th}>Customer</th>
                  <th className={th}>Cheque no. / bank</th>
                  <th className={cn(th, "text-right")}>Amount</th>
                  <th className={th}>Status</th>
                  <th className={cn(th, "text-right")}>Action</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-sm text-slate-500">
                      Loading cheques...
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-sm text-slate-500">
                      No cheques here.
                    </td>
                  </tr>
                ) : (
                  rows.map((c) => {
                    const bucket = pdcDueBucket(c);
                    const open = isPdcOpen(c.status);
                    return (
                      <tr
                        key={c.id}
                        className={cn(
                          "border-b border-slate-100 odd:bg-white even:bg-slate-50/60",
                          bucket === "overdue" && "bg-rose-50/70 even:bg-rose-50/70",
                          bucket === "today" && "bg-amber-50/80 even:bg-amber-50/80",
                        )}
                      >
                        <td className={td}>
                          <div className="font-semibold tabular-nums">{formatPdcDate(c.cheque_date)}</div>
                          {open && (
                            <div
                              className={cn(
                                "text-[11px] font-semibold",
                                bucket === "overdue" ? "text-rose-700" : bucket === "today" ? "text-amber-700" : "text-slate-500",
                              )}
                            >
                              {pdcDueLabel(c)}
                            </div>
                          )}
                        </td>
                        <td className={td}>
                          <div className="font-semibold">{c.customers?.customer_name ?? "—"}</div>
                          <div className="text-[11px] text-slate-500">{c.customers?.phone ?? ""}</div>
                        </td>
                        <td className={td}>
                          <div className="font-mono font-semibold">{c.cheque_number}</div>
                          <div className="text-[11px] text-slate-600">{c.bank_name ?? ""}</div>
                          <div className="text-[11px] text-slate-500">
                            Recd {formatPdcDate(c.received_date)} · {c.source === "field_app" ? "Field app" : "Office"}
                            {c.received_by_name ? ` · ${c.received_by_name}` : ""}
                          </div>
                        </td>
                        <td className={cn(td, "text-right font-bold tabular-nums")}>{formatRupee(c.amount)}</td>
                        <td className={td}>
                          <span className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-bold ring-1", STATUS_CHIP[c.status])}>
                            {PDC_STATUS_LABEL[c.status]}
                          </span>
                          {c.status === "cleared" && c.cleared_voucher_number && (
                            <div className="text-[11px] text-slate-500">{c.cleared_voucher_number}</div>
                          )}
                          {c.status === "bounced" && c.bounce_reason && (
                            <div className="text-[11px] text-rose-700">{c.bounce_reason}</div>
                          )}
                          {c.notes && <div className="max-w-[14rem] truncate text-[11px] text-slate-500" title={c.notes}>{c.notes}</div>}
                        </td>
                        <td className={cn(td, "whitespace-nowrap text-right")}>
                          {open && (
                            <Button
                              size="sm"
                              className="mr-1 h-8 gap-1 bg-emerald-700 hover:bg-emerald-800"
                              onClick={() => clearCheque(c)}
                              title="Opens Record Payments filled from this cheque; saving posts it in the ledger"
                              data-testid="pdc-clear"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              Clear
                            </Button>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button size="sm" variant="outline" className="h-8 w-8 p-0" aria-label="More">
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {open && (
                                <DropdownMenuItem
                                  onClick={() => {
                                    setEditing(c);
                                    setFormOpen(true);
                                  }}
                                >
                                  <Pencil className="mr-2 h-4 w-4" /> Edit
                                </DropdownMenuItem>
                              )}
                              {c.status === "pending" && (
                                <DropdownMenuItem onClick={() => void run(() => markPdcDeposited(c.id), "Marked deposited in bank")}>
                                  <Landmark className="mr-2 h-4 w-4" /> Deposited in bank
                                </DropdownMenuItem>
                              )}
                              {(open || c.status === "cleared") && (
                                <DropdownMenuItem
                                  onClick={() => {
                                    setBounceReason("");
                                    setBounceFor(c);
                                  }}
                                >
                                  <XCircle className="mr-2 h-4 w-4" /> Bounced
                                </DropdownMenuItem>
                              )}
                              {open && (
                                <DropdownMenuItem onClick={() => void run(() => markPdcCancelled(c.id), "Cheque cancelled")}>
                                  <Ban className="mr-2 h-4 w-4" /> Cancel (returned to customer)
                                </DropdownMenuItem>
                              )}
                              {(c.status === "bounced" || c.status === "cancelled" || c.status === "deposited") && (
                                <DropdownMenuItem onClick={() => void run(() => reopenPdc(c.id), "Back to pending")}>
                                  <RotateCcw className="mr-2 h-4 w-4" /> Back to pending
                                </DropdownMenuItem>
                              )}
                              {c.status !== "cleared" && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem className="text-rose-700" onClick={() => setDeleteFor(c)}>
                                    <Trash2 className="mr-2 h-4 w-4" /> Delete
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="flex shrink-0 items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">
            <span>
              {day ? format(day, "dd MMM yyyy") : VIEW_LABEL[view]} · {rows.length} cheque{rows.length === 1 ? "" : "s"}
            </span>
            <span className="tabular-nums">Total {formatRupee(rowsTotal)}</span>
          </div>
        </div>
      </div>

      <PdcChequeFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        organizationId={currentOrganization.id}
        editing={editing}
        onSaved={() => void refresh()}
      />

      <AlertDialog open={!!bounceFor} onOpenChange={(o) => !o && setBounceFor(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cheque {bounceFor?.cheque_number} bounced?</AlertDialogTitle>
            <AlertDialogDescription>
              {bounceFor?.status === "cleared"
                ? `This cheque was already posted as receipt ${bounceFor?.cleared_voucher_number ?? ""}. Delete that receipt in Customer Receipts to put the amount back on the customer's balance.`
                : "The customer's balance does not change, because this cheque was never posted in the ledger."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea
            rows={2}
            value={bounceReason}
            onChange={(e) => setBounceReason(e.target.value)}
            placeholder="Reason (e.g. insufficient funds)"
            className="no-uppercase"
          />
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-700 hover:bg-rose-800"
              onClick={() => {
                const c = bounceFor;
                if (c) void run(() => markPdcBounced(c.id, bounceReason), "Marked bounced");
                setBounceFor(null);
              }}
            >
              Mark bounced
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteFor} onOpenChange={(o) => !o && setDeleteFor(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete cheque {deleteFor?.cheque_number}?</AlertDialogTitle>
            <AlertDialogDescription>It is removed from the PDC list. The ledger does not change.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-700 hover:bg-rose-800"
              onClick={() => {
                const c = deleteFor;
                if (c) void run(() => deletePdcCheque(c.id), "Cheque deleted");
                setDeleteFor(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </WorkspacePage>
  );
}
