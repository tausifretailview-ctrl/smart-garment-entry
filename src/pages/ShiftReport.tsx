import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { endOfDay, format, parseISO, startOfDay } from "date-fns";
import { Loader2, MonitorSmartphone } from "lucide-react";
import { useOrganization } from "@/contexts/OrganizationContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { CloseShiftDialog } from "@/components/pos-shifts/CloseShiftDialog";
import { WorkspacePage } from "@/components/workspace/WorkspacePage";
import { POS_SHIFT_QUERY_HEAD } from "@/hooks/usePosShift";
import {
  expectedShiftCash,
  fetchSalesOfShifts,
  fetchShiftsForReport,
  groupShiftTotals,
  summarizeShiftSales,
  type PosShift,
  type ShiftGroupTotal,
  type ShiftSummary,
} from "@/lib/data/posShifts";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ymd = (d: Date) => format(d, "yyyy-MM-dd");
const when = (iso: string | null) => (iso ? format(parseISO(iso), "d MMM, h:mm a") : "—");

/** "Short ₹120.00" / "Excess ₹20.00" / "Matches". */
function DifferenceCell({ value }: { value: number | null }) {
  if (value == null) return <span className="text-muted-foreground">—</span>;
  if (Math.abs(value) < 0.01) return <span className="font-semibold text-emerald-700">Matches</span>;
  return (
    <span className={cn("font-semibold tabular-nums", value < 0 ? "text-red-600" : "text-amber-700")}>
      {value < 0 ? "Short " : "Excess "}
      {money(Math.abs(value))}
    </span>
  );
}

/**
 * Reports → Shift Report (supermarket phase 2, step 4; SQL 82): each counter shift with its
 * bills, cash / UPI / card / credit, the cash expected and counted, and short / excess; totals
 * per cashier and per counter. Figures are read from the bills, so a bill sent late (offline)
 * still counts. Owners and managers can close a shift left open.
 */
export default function ShiftReport() {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id ?? "";
  const queryClient = useQueryClient();
  const [from, setFrom] = useState(() => ymd(new Date()));
  const [to, setTo] = useState(() => ymd(new Date()));
  const [counter, setCounter] = useState("all");
  const [cashier, setCashier] = useState("all");
  const [closing, setClosing] = useState<PosShift | null>(null);

  const fromIso = startOfDay(parseISO(from)).toISOString();
  const toIso = endOfDay(parseISO(to < from ? from : to)).toISOString();

  const { data: shifts, isLoading } = useQuery({
    queryKey: ["pos-shift-report", orgId, fromIso, toIso],
    enabled: !!orgId,
    queryFn: () => fetchShiftsForReport(orgId, fromIso, toIso),
    staleTime: 30 * 1000,
  });
  const shiftIds = useMemo(() => (shifts ?? []).map((s) => s.id), [shifts]);
  const { data: salesByShift, isLoading: salesLoading } = useQuery({
    queryKey: ["pos-shift-report-sales", orgId, shiftIds],
    enabled: !!orgId && shiftIds.length > 0,
    queryFn: () => fetchSalesOfShifts(orgId, shiftIds),
    staleTime: 30 * 1000,
  });

  const rows = useMemo(
    () =>
      (shifts ?? []).map((shift) => ({
        shift,
        summary: summarizeShiftSales(salesByShift?.get(shift.id) ?? []) as ShiftSummary,
      })),
    [shifts, salesByShift],
  );
  const counters = useMemo(() => [...new Set(rows.map((r) => r.shift.counter_name))].sort(), [rows]);
  const cashiers = useMemo(() => [...new Set(rows.map((r) => r.shift.cashier_name || "Cashier"))].sort(), [rows]);
  const shown = rows.filter(
    (r) => (counter === "all" || r.shift.counter_name === counter) && (cashier === "all" || (r.shift.cashier_name || "Cashier") === cashier),
  );
  const byCashier = useMemo(() => groupShiftTotals(shown, "cashier"), [shown]);
  const byCounter = useMemo(() => groupShiftTotals(shown, "counter"), [shown]);
  const total = shown.reduce(
    (t, r) => ({
      bills: t.bills + r.summary.bills,
      sales: t.sales + r.summary.sales,
      cash: t.cash + r.summary.cash,
      difference: t.difference + (r.shift.status === "closed" ? r.shift.difference ?? 0 : 0),
    }),
    { bills: 0, sales: 0, cash: 0, difference: 0 },
  );

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ["pos-shift-report", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["pos-shift-report-sales", orgId] });
    void queryClient.invalidateQueries({ queryKey: [POS_SHIFT_QUERY_HEAD, orgId] });
  };

  return (
    <WorkspacePage
      testId="shift-report"
      icon={MonitorSmartphone}
      title="Shift Report"
      subtitle="Counter shifts: cash counted against cash expected, per cashier and counter"
      back={{ label: "Reports", to: "/reports" }}
      bodyClassName="gap-3"
    >

      {shifts === null ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Run SQL 82 (Counter shifts) in the database, then switch it on in Settings → POS → Counter shifts.
        </div>
      ) : null}

      <div className="flex shrink-0 flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="shift-from" className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">From</Label>
          <Input id="shift-from" type="date" className="h-9 w-[150px] border-slate-200 bg-white text-sm" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="shift-to" className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">To</Label>
          <Input id="shift-to" type="date" className="h-9 w-[150px] border-slate-200 bg-white text-sm" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setFrom(ymd(new Date()));
            setTo(ymd(new Date()));
          }}
        >
          Today
        </Button>
        <Select value={counter} onValueChange={setCounter}>
          <SelectTrigger className="h-9 w-[160px] border-slate-200 bg-white text-sm" aria-label="Counter">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All counters</SelectItem>
            {counters.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={cashier} onValueChange={setCashier}>
          <SelectTrigger className="h-9 w-[160px] border-slate-200 bg-white text-sm" aria-label="Cashier">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All cashiers</SelectItem>
            {cashiers.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid shrink-0 grid-cols-2 gap-2 lg:grid-cols-4" data-testid="shift-report-cards">
        {[
          ["Shifts", String(shown.length), "border-l-slate-300"],
          ["Bills", String(total.bills), "border-l-blue-500"],
          ["Sales", money(total.sales), "border-l-emerald-500"],
          ["Cash", money(total.cash), "border-l-amber-500"],
        ].map(([label, value, edge]) => (
          <div key={label} className={cn("min-w-0 rounded-lg border border-l-[3px] border-slate-200 bg-white px-3 py-2 shadow-sm", edge)}>
            <div className="text-xs font-semibold uppercase leading-none tracking-wide text-slate-500">{label}</div>
            <div className="mt-1 truncate text-lg font-black leading-tight tabular-nums text-slate-900">{value}</div>
          </div>
        ))}
      </div>

      <div className="shrink-0 overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[1100px] text-[15px]">
          <thead className="bg-slate-800 text-left text-xs font-bold uppercase tracking-wide text-white">
            <tr>
              <th className="h-10 whitespace-nowrap px-3 py-2.5">Counter</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5">Cashier</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5">Opened</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5">Closed</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">Bills</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">Sales</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">Cash</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">UPI</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">Card</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">Credit</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">Expected cash</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">Counted</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5">Short / excess</th>
            </tr>
          </thead>
          <tbody>
            {isLoading || (shiftIds.length > 0 && salesLoading) ? (
              <tr>
                <td colSpan={13} className="p-6 text-center">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                </td>
              </tr>
            ) : shown.length === 0 ? (
              <tr>
                <td colSpan={13} className="p-6 text-center text-muted-foreground">
                  No shifts in these dates.
                </td>
              </tr>
            ) : (
              shown.map(({ shift, summary }) => {
                const expected = shift.status === "closed" && shift.expected_cash != null ? shift.expected_cash : expectedShiftCash(shift.opening_cash, summary);
                return (
                  <tr key={shift.id} className="h-11 border-b border-slate-100 even:bg-slate-50/80 hover:bg-sky-50/70" data-testid="shift-row">
                    <td className="px-3 py-2.5 font-semibold">{shift.counter_name}</td>
                    <td className="px-3 py-2.5">{shift.cashier_name || "Cashier"}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">{when(shift.opened_at)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {shift.status === "open" ? (
                        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setClosing(shift)} aria-label={`Close shift ${shift.counter_name}`}>
                          Open · Close it
                        </Button>
                      ) : (
                        when(shift.closed_at)
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{summary.bills}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{money(summary.sales)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{money(summary.cash)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{money(summary.upi)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{money(summary.card)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{money(summary.credit)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{money(expected)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{shift.closing_cash != null ? money(shift.closing_cash) : "—"}</td>
                    <td className="px-3 py-2.5" data-testid="shift-difference">
                      <DifferenceCell value={shift.status === "closed" ? shift.difference : null} />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {shown.length > 0 ? (
        <div className="grid shrink-0 gap-3 lg:grid-cols-2">
          <GroupTable title="By cashier" rows={byCashier} testId="shift-by-cashier" />
          <GroupTable title="By counter" rows={byCounter} testId="shift-by-counter" />
        </div>
      ) : null}

      {closing ? (
        <CloseShiftDialog
          orgId={orgId}
          shift={closing}
          onClose={() => setClosing(null)}
          onClosed={() => {
            setClosing(null);
            reload();
          }}
        />
      ) : null}
    </WorkspacePage>
  );
}

function GroupTable({ title, rows, testId }: { title: string; rows: ShiftGroupTotal[]; testId: string }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm" data-testid={testId}>
      <div className="border-b border-slate-100 px-3 py-2 text-sm font-bold text-slate-800">{title}</div>
      <table className="w-full min-w-[520px] text-[15px]">
        <thead className="bg-slate-800 text-left text-xs font-bold uppercase tracking-wide text-white">
          <tr>
            <th className="h-10 whitespace-nowrap px-3 py-2.5">{title === "By cashier" ? "Cashier" : "Counter"}</th>
            <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">Shifts</th>
            <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">Bills</th>
            <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">Sales</th>
            <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">Cash</th>
            <th className="h-10 whitespace-nowrap px-3 py-2.5">Short / excess</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((g) => (
            <tr key={g.key} className="h-11 border-b border-slate-100 even:bg-slate-50/80 hover:bg-sky-50/70">
              <td className="px-3 py-2.5 font-semibold">{g.key}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{g.shifts}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{g.bills}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{money(g.sales)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{money(g.cash)}</td>
              <td className="px-3 py-2.5">
                <DifferenceCell value={g.difference} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
