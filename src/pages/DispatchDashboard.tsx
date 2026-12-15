import { Fragment, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { CheckCircle2, ChevronDown, ChevronUp, FileDown, Loader2, Package, Play, Search, Truck, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/hooks/useSettings";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { WorkspacePage } from "@/components/workspace/WorkspacePage";
import {
  INSIGHTS_BODY_CELL,
  INSIGHTS_BODY_CELL_NUM,
  INSIGHTS_BODY_ROW,
  INSIGHTS_NEUTRAL_TH,
  InsightsPanel,
} from "@/components/business-insights/insightsLayout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { PrintSaleOrderDialog } from "@/components/sale-order/PrintSaleOrderDialog";
import { fetchSaleOrderLineItems, fetchSaleOrderWithItems } from "@/utils/saleOrderListQueries";
import { fetchInvoicedSaleNumbers } from "@/lib/saleOrderInvoiceLink";
import {
  DISPATCH_TABS,
  dispatchStatusLabel,
  fetchDispatchCounts,
  fetchDispatchOrders,
  markDelivered,
  matchEmployee,
  startDispatch,
  undoDispatchStep,
  type DispatchDb,
  type DispatchOrderRow,
  type DispatchStatus,
} from "@/lib/data/saleOrderDispatch";
import {
  countDispatchRows,
  dispatchSaleBillsFrom,
  fetchDispatchSaleBills,
  fetchSaleBillLines,
  markBillDelivered,
  mergeDispatchRows,
  startBillDispatch,
  undoBillDispatchStep,
} from "@/lib/data/saleBillDispatch";
import {
  EMPTY_DISPATCH_FORM,
  dispatchDetailsToForm,
  loadDispatchTarget,
  parseDispatchForm,
  saveDispatchDetails,
  type DispatchDetailsForm,
  type DispatchTarget,
} from "@/lib/data/saleDispatchDetails";

/**
 * Sales → Dispatch (Nov 2026): accepted sale orders waiting to go out. Check the items,
 * download / print them, Start (staff who dispatches), then Delivered.
 * With Settings → Sale → "Dispatch Sale Bills too", Sale Bills made with no sale order are
 * listed as well, from the day the option was switched on (saleBillDispatch.ts).
 */
const db = supabase as unknown as DispatchDb;
const money = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const dmy = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : format(d, "dd/MM/yyyy");
};
const dmyHm = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : format(d, "dd/MM/yyyy hh:mm a");
};

const STATUS_CLASS: Record<DispatchStatus, string> = {
  pending: "bg-amber-100 text-amber-800 border-amber-300",
  in_process: "bg-blue-100 text-blue-800 border-blue-300",
  delivered: "bg-green-100 text-green-800 border-green-300",
};

type Employee = { id: string; employee_name: string; designation: string | null };

const DispatchDashboard = () => {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const { orgNavigate } = useOrgNavigation();
  const billsFrom = dispatchSaleBillsFrom((settings as { sale_settings?: unknown } | undefined)?.sale_settings);
  const [tab, setTab] = useState<DispatchStatus | "all">("pending");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [startFor, setStartFor] = useState<DispatchOrderRow | null>(null);
  const [staffName, setStaffName] = useState("");
  const [printOrder, setPrintOrder] = useState<Record<string, unknown> | null>(null);
  // Dispatch details (cartons, rolls, transport, vehicle, LR) printed on the wholesale invoice.
  const [detailsFor, setDetailsFor] = useState<{ row: DispatchOrderRow; target: DispatchTarget } | null>(null);
  const [detailsForm, setDetailsForm] = useState<DispatchDetailsForm>(EMPTY_DISPATCH_FORM);
  const [detailsSaving, setDetailsSaving] = useState(false);

  const { data: orderRows, isLoading: ordersLoading, error } = useQuery({
    queryKey: ["dispatch-orders", orgId, tab],
    enabled: !!orgId,
    queryFn: () => fetchDispatchOrders(db, orgId!, tab),
  });
  const { data: orderCounts } = useQuery({
    queryKey: ["dispatch-counts", orgId],
    enabled: !!orgId,
    queryFn: () => fetchDispatchCounts(db, orgId!),
  });
  // Sale Bills made with no sale order (every step; the tab filters below).
  const { data: billData, isLoading: billsLoading, error: billsError } = useQuery({
    queryKey: ["dispatch-sale-bills", orgId, billsFrom],
    enabled: !!orgId && !!billsFrom,
    queryFn: () => fetchDispatchSaleBills(supabase, orgId!, billsFrom!),
  });
  const missingSql = orderRows === null || orderCounts === null;
  const billRows = useMemo(
    () => (billData?.rows ?? []).filter((r) => tab === "all" || r.dispatch_status === tab),
    [billData, tab],
  );
  const rows = useMemo(
    () => (orderRows === null ? null : mergeDispatchRows(orderRows ?? [], billRows)),
    [orderRows, billRows],
  );
  const counts = useMemo(() => {
    if (orderCounts === null) return null;
    const billCounts = countDispatchRows(billData?.rows ?? []);
    const o = orderCounts ?? { pending: 0, in_process: 0, delivered: 0 };
    return {
      pending: o.pending + billCounts.pending,
      in_process: o.in_process + billCounts.in_process,
      delivered: o.delivered + billCounts.delivered,
    };
  }, [orderCounts, billData]);
  const isLoading = ordersLoading || (!!billsFrom && billsLoading);
  const kindOf = (id: string | null) => (id && (billData?.rows ?? []).some((r) => r.id === id) ? "bill" : "order");

  const orderIds = useMemo(() => (rows ?? []).filter((r) => r.kind !== "bill").map((r) => r.id), [rows]);
  const { data: billNos = {} } = useQuery({
    queryKey: ["dispatch-bill-numbers", orgId, orderIds.join(",")],
    enabled: orderIds.length > 0,
    staleTime: 60_000,
    queryFn: () => fetchInvoicedSaleNumbers(supabase, orderIds),
  });

  const { data: employees = [] } = useQuery({
    queryKey: ["dispatch-employees", orgId],
    enabled: !!orgId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Employee[]> => {
      const { data } = await supabase
        .from("employees")
        .select("id, employee_name, designation, status")
        .eq("organization_id", orgId!)
        .is("deleted_at", null)
        .order("employee_name");
      return ((data ?? []) as Array<Employee & { status: string | null }>).filter((e) => e.status !== "inactive");
    },
  });

  const expandedKind = kindOf(expanded);
  const { data: lines = [], isFetching: linesLoading } = useQuery({
    queryKey: ["dispatch-order-lines", expanded, expandedKind],
    enabled: !!expanded,
    queryFn: () =>
      expandedKind === "bill" ? fetchSaleBillLines(supabase, expanded!) : fetchSaleOrderLineItems(expanded!),
  });

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows ?? [];
    return (rows ?? []).filter(
      (r) =>
        r.order_number.toLowerCase().includes(q) ||
        r.customer_name.toLowerCase().includes(q) ||
        (r.customer_phone ?? "").includes(q) ||
        (r.dispatch_staff ?? "").toLowerCase().includes(q) ||
        (billNos[r.id] ?? "").toLowerCase().includes(q),
    );
  }, [rows, search, billNos]);

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ["dispatch-orders", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["dispatch-counts", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["dispatch-sale-bills", orgId] });
    if (billsFrom) {
      // A bill's delivery status also shows on the Sale Bill and Delivery dashboards.
      void queryClient.invalidateQueries({ queryKey: ["invoice-dashboard-unified", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["filtered-invoices", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["delivery-summary", orgId] });
    }
    void queryClient.invalidateQueries({ queryKey: ["sale-orders-list", orgId] });
  };

  const run = async (orderId: string, work: () => Promise<void>, done: string) => {
    setBusy(orderId);
    try {
      await work();
      toast.success(done);
      reload();
    } catch (e) {
      toast.error("Not saved", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  const openPrint = async (r: DispatchOrderRow) => {
    if (r.kind === "bill") {
      // The bill's own invoice PDF (Sale Bill dashboard downloads it and clears the link).
      orgNavigate(`/sales-invoice-dashboard?downloadPdf=${encodeURIComponent(r.id)}`);
      return;
    }
    setBusy(r.id);
    try {
      const full = await fetchSaleOrderWithItems(r.id);
      if (!full) throw new Error("Order not found");
      setPrintOrder(full as Record<string, unknown>);
    } catch (e) {
      toast.error("Could not open the order", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  const openDetails = async (r: DispatchOrderRow) => {
    setBusy(r.id);
    try {
      const target = await loadDispatchTarget(supabase, r);
      setDetailsForm(dispatchDetailsToForm(target.current));
      setDetailsFor({ row: r, target });
    } catch (e) {
      toast.error("Could not open dispatch details", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  const saveDetails = async () => {
    if (!detailsFor || !orgId) return;
    let details;
    try {
      details = parseDispatchForm(detailsForm);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Check the details");
      return;
    }
    setDetailsSaving(true);
    try {
      await saveDispatchDetails(supabase, orgId, detailsFor.target, details);
      toast.success(`${detailsFor.row.order_number}: dispatch details saved`);
      void queryClient.invalidateQueries({ queryKey: ["invoice-order-extras", orgId] });
      setDetailsFor(null);
    } catch (e) {
      toast.error("Not saved", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setDetailsSaving(false);
    }
  };

  const confirmStart = async () => {
    if (!startFor || !orgId) return;
    const emp = matchEmployee(employees, staffName);
    const order = startFor;
    setStartFor(null);
    await run(
      order.id,
      () => {
        const staff = { name: emp?.employee_name ?? staffName, employeeId: emp?.id ?? null };
        return order.kind === "bill"
          ? startBillDispatch(supabase, orgId, order.id, staff)
          : startDispatch(db, orgId, order.id, staff);
      },
      `${order.order_number}: dispatch started by ${emp?.employee_name ?? staffName.trim()}`,
    );
  };

  return (
    <WorkspacePage
      icon={Truck}
      title="Dispatch"
      subtitle={
        billsFrom
          ? "Accepted sale orders and Sale Bills made without an order. Check the items, download or print them, press Start with the staff who dispatches, then Delivered."
          : "Accepted sale orders. Check the items, download or print them, press Start with the staff who dispatches, then Delivered."
      }
      back={{ label: "Sale Orders", to: "/sale-order-dashboard" }}
      scrollBody={false}
      actions={
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Order no, customer, staff, bill no"
            className="h-9 w-64 border-slate-200 bg-white pl-8 text-sm"
            aria-label="Search dispatch"
          />
        </div>
      }
    >
      <div className="flex shrink-0 flex-wrap gap-2" role="tablist">
        {DISPATCH_TABS.map((t) => {
          const n = t.value === "all" ? null : counts?.[t.value];
          const active = tab === t.value;
          return (
            <Button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={active}
              variant="outline"
              size="sm"
              onClick={() => setTab(t.value)}
              data-testid={`dispatch-tab-${t.value}`}
              className={cn(
                "h-9 px-4 text-sm font-semibold",
                active
                  ? "border-slate-700 bg-slate-700 text-white hover:bg-slate-700 hover:text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
              )}
            >
              {t.label}
              {n != null ? (
                <span
                  className={cn(
                    "ml-1.5 rounded-full px-1.5 text-xs font-bold tabular-nums",
                    active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700",
                  )}
                >
                  {n}
                </span>
              ) : null}
            </Button>
          );
        })}
      </div>

      {missingSql ? (
        <p className="shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Run SQL 76 (dispatch) in the database first.
        </p>
      ) : null}
      {error ? <p className="shrink-0 text-sm text-destructive">{(error as Error).message}</p> : null}
      {billsError ? (
        <p className="shrink-0 text-sm text-destructive">Sale Bills: {(billsError as Error).message}</p>
      ) : null}
      {billData && !billData.staffSaved ? (
        <p className="shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Sale Bills: run SQL 134 in the database to keep the dispatch staff and times. Until then only the status is saved.
        </p>
      ) : null}
      {isLoading ? <p className="shrink-0 text-sm text-muted-foreground">Loading…</p> : null}
      {!isLoading && !missingSql && shown.length === 0 ? (
        <Card className="shrink-0 rounded-lg border-slate-200 p-4 text-sm text-muted-foreground shadow-sm">
          {tab === "pending"
            ? billsFrom
              ? "No orders or Sale Bills waiting for dispatch."
              : "No accepted orders waiting for dispatch."
            : "No orders here."}
        </Card>
      ) : null}

      {shown.length > 0 ? (
        <InsightsPanel className="min-h-0 flex-1">
          <table className="w-full min-w-[960px] text-left">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-800">
                <th className={cn(INSIGHTS_NEUTRAL_TH, "w-10 px-2")} />
                <th className={INSIGHTS_NEUTRAL_TH}>Order</th>
                <th className={INSIGHTS_NEUTRAL_TH}>Customer</th>
                <th className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Qty</th>
                <th className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Amount</th>
                <th className={INSIGHTS_NEUTRAL_TH}>Bill no</th>
                <th className={INSIGHTS_NEUTRAL_TH}>Dispatch staff</th>
                <th className={INSIGHTS_NEUTRAL_TH}>Status</th>
                <th className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const open = expanded === r.id;
                return (
                  <Fragment key={r.id}>
                    <tr className={cn(INSIGHTS_BODY_ROW, open && "bg-sky-50/70")} data-testid="dispatch-row">
                      <td className="px-2 py-2.5 align-middle">
                        <button
                          type="button"
                          aria-label={open ? `Hide items ${r.order_number}` : `Show items ${r.order_number}`}
                          onClick={() => setExpanded(open ? null : r.id)}
                          className="rounded p-1 hover:bg-muted"
                        >
                          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </button>
                      </td>
                      <td className={INSIGHTS_BODY_CELL}>
                        {r.kind === "bill" ? (
                          <span
                            data-testid="dispatch-direct-bill"
                            className="inline-block whitespace-nowrap rounded border border-violet-300 bg-violet-50 px-1.5 py-0.5 text-xs font-bold text-violet-800"
                          >
                            Sale Bill (no order)
                          </span>
                        ) : (
                          <div className="whitespace-nowrap font-semibold text-blue-700">{r.order_number}</div>
                        )}
                        <div className="text-xs text-muted-foreground">{dmy(r.order_date)}</div>
                      </td>
                      <td className={INSIGHTS_BODY_CELL}>
                        <div className="font-medium">{r.customer_name}</div>
                        <div className="text-xs text-muted-foreground">
                          {r.customer_phone || ""}
                          {r.salesman ? ` · ${r.salesman}` : ""}
                        </div>
                      </td>
                      <td className={INSIGHTS_BODY_CELL_NUM}>{r.total_qty}</td>
                      <td className={cn(INSIGHTS_BODY_CELL_NUM, "font-semibold")}>{money(r.net_amount)}</td>
                      <td className={cn(INSIGHTS_BODY_CELL, "whitespace-nowrap")} data-testid="dispatch-bill-no">
                        {r.kind === "bill" ? (
                          <span className="font-semibold text-green-700">{r.order_number}</span>
                        ) : billNos[r.id] ? (
                          <span className="font-semibold text-green-700">{billNos[r.id]}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className={INSIGHTS_BODY_CELL} data-testid="dispatch-staff">
                        {r.dispatch_staff ? (
                          <>
                            <div className="font-medium">{r.dispatch_staff}</div>
                            <div className="text-xs text-muted-foreground">{dmyHm(r.dispatch_started_at)}</div>
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className={INSIGHTS_BODY_CELL}>
                        <span
                          data-testid="dispatch-status"
                          className={cn("inline-block rounded-full border px-2 py-0.5 text-xs font-bold", STATUS_CLASS[r.dispatch_status])}
                        >
                          {dispatchStatusLabel(r.dispatch_status)}
                        </span>
                        {r.delivered_at ? <div className="mt-0.5 text-xs text-muted-foreground">{dmyHm(r.delivered_at)}</div> : null}
                      </td>
                      <td className={INSIGHTS_BODY_CELL}>
                        <div className="flex flex-wrap justify-end gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy === r.id}
                            onClick={() => void openPrint(r)}
                            aria-label={`Download ${r.order_number}`}
                          >
                            <FileDown className="h-4 w-4 mr-1" /> Download
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy === r.id}
                            onClick={() => void openDetails(r)}
                            title="Cartons, rolls, transport and vehicle (printed on the invoice)"
                            aria-label={`Dispatch details ${r.order_number}`}
                            data-testid="dispatch-details-btn"
                          >
                            <Package className="h-4 w-4 mr-1" /> Details
                          </Button>
                          {r.dispatch_status === "pending" ? (
                            <Button
                              type="button"
                              size="sm"
                              disabled={busy === r.id}
                              onClick={() => {
                                setStaffName("");
                                setStartFor(r);
                              }}
                              aria-label={`Start dispatch ${r.order_number}`}
                            >
                              <Play className="h-4 w-4 mr-1" /> Start
                            </Button>
                          ) : null}
                          {r.dispatch_status === "in_process" ? (
                            <Button
                              type="button"
                              size="sm"
                              className="bg-green-600 hover:bg-green-700 text-white"
                              disabled={busy === r.id}
                              onClick={() =>
                                void run(
                                  r.id,
                                  () =>
                                    r.kind === "bill"
                                      ? markBillDelivered(supabase, orgId!, r.id)
                                      : markDelivered(db, orgId!, r.id),
                                  `${r.order_number}: delivered`,
                                )
                              }
                              aria-label={`Mark delivered ${r.order_number}`}
                            >
                              <CheckCircle2 className="h-4 w-4 mr-1" /> Delivered
                            </Button>
                          ) : null}
                          {r.dispatch_status !== "pending" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={busy === r.id}
                              title={r.dispatch_status === "delivered" ? "Back to Dispatching" : "Back to Pending"}
                              onClick={() =>
                                void run(
                                  r.id,
                                  () =>
                                    r.kind === "bill"
                                      ? undoBillDispatchStep(supabase, orgId!, r.id, r.dispatch_status)
                                      : undoDispatchStep(db, orgId!, r.id, r.dispatch_status),
                                  `${r.order_number}: moved back to ${r.dispatch_status === "delivered" ? "Dispatching" : "Pending"}`,
                                )
                              }
                              aria-label={`Undo ${r.order_number}`}
                            >
                              {busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />}
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                    {open ? (
                      <tr className="border-b border-slate-200 bg-slate-50">
                        <td />
                        <td colSpan={8} className="px-3 py-2">
                          {linesLoading && lines.length === 0 ? (
                            <p className="text-xs text-muted-foreground">Loading items…</p>
                          ) : (
                            <table className="w-full overflow-hidden rounded-md border border-slate-200 bg-white text-sm" data-testid="dispatch-items">
                              <thead className="bg-slate-100 text-xs font-bold uppercase tracking-wide text-slate-600">
                                <tr className="text-left">
                                  <th className="px-3 py-1.5">Item</th>
                                  <th className="px-3 py-1.5">Colour</th>
                                  <th className="px-3 py-1.5">Size</th>
                                  <th className="px-3 py-1.5">Barcode</th>
                                  <th className="px-3 py-1.5 text-right">Qty</th>
                                </tr>
                              </thead>
                              <tbody>
                                {(lines as Array<Record<string, unknown>>).map((l) => (
                                  <tr key={String(l.id)} className="border-t border-slate-100 even:bg-slate-50/80">
                                    <td className="px-3 py-1.5 font-medium">{String(l.product_name ?? "")}</td>
                                    <td className="px-3 py-1.5">{String(l.color ?? "")}</td>
                                    <td className="px-3 py-1.5">{String(l.size ?? "")}</td>
                                    <td className="px-3 py-1.5 font-mono">{String(l.barcode ?? "")}</td>
                                    <td className="px-3 py-1.5 text-right tabular-nums">{Number(l.order_qty) || 0}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </InsightsPanel>
      ) : null}

      <Dialog open={!!startFor} onOpenChange={(o) => (!o ? setStartFor(null) : null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start dispatch</DialogTitle>
            <DialogDescription>
              {startFor ? `${startFor.order_number} · ${startFor.customer_name}` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="dispatch-staff">Dispatch staff</Label>
            <Input
              id="dispatch-staff"
              list="dispatch-staff-list"
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder={employees.length > 0 ? "Pick or type the staff name" : "Type the staff name"}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter" && staffName.trim()) void confirmStart();
              }}
            />
            <datalist id="dispatch-staff-list">
              {employees.map((e) => (
                <option key={e.id} value={e.employee_name}>
                  {e.designation ?? ""}
                </option>
              ))}
            </datalist>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setStartFor(null)}>
              Cancel
            </Button>
            <Button type="button" disabled={!staffName.trim()} onClick={() => void confirmStart()}>
              <Play className="h-4 w-4 mr-1" /> Start
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!detailsFor} onOpenChange={(o) => (!o ? setDetailsFor(null) : null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Dispatch details</DialogTitle>
            <DialogDescription>
              {detailsFor
                ? `${detailsFor.row.order_number} · ${detailsFor.row.customer_name} · saved on ${detailsFor.target.label}. Printed on the wholesale invoice.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ["cartons", "No. of cartons", "numeric", "e.g. 3"],
                ["rolls", "No. of rolls", "numeric", "e.g. 2"],
                ["transporter_name", "Transport", "text", "Transport name"],
                ["vehicle_no", "Vehicle no", "text", "MH12AB1234"],
                ["lr_no", "L.R. no", "text", "LR / docket no"],
                ["lr_date", "L.R. date", "date", ""],
              ] as const
            ).map(([key, text, mode, ph]) => (
              <div key={key} className="space-y-1">
                <Label htmlFor={`dispatch-${key}`}>{text}</Label>
                <Input
                  id={`dispatch-${key}`}
                  type={mode === "date" ? "date" : "text"}
                  inputMode={mode === "numeric" ? "numeric" : undefined}
                  value={detailsForm[key]}
                  placeholder={ph}
                  onChange={(e) => setDetailsForm((f) => ({ ...f, [key]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void saveDetails();
                  }}
                  autoFocus={key === "cartons"}
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDetailsFor(null)}>
              Cancel
            </Button>
            <Button type="button" disabled={detailsSaving} onClick={() => void saveDetails()}>
              {detailsSaving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Package className="h-4 w-4 mr-1" />} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {printOrder ? (
        <PrintSaleOrderDialog order={printOrder} settings={settings} onClose={() => setPrintOrder(null)} />
      ) : null}
    </WorkspacePage>
  );
};

export default DispatchDashboard;
