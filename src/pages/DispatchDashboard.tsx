import { Fragment, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Camera, CheckCircle2, ChevronDown, ChevronUp, FileDown, Loader2, Package, Play, Printer, Search, Truck, Undo2, X } from "lucide-react";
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
  dispatchStepOf,
  fetchDispatchCounts,
  fetchDispatchOrders,
  markDelivered,
  matchEmployee,
  startDispatch,
  undoDispatchStep,
  type DispatchDb,
  type DispatchOrderRow,
  type DispatchStep,
} from "@/lib/data/saleOrderDispatch";
import {
  clearPacked,
  packingHasCount,
  packingOf,
  packingPhotoPath,
  parseBoxes,
  savePacking,
} from "@/lib/data/dispatchPacking";
import { prepareProductPhoto } from "@/lib/data/productColorImages";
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
  type DispatchDetailsForm,
  type DispatchTarget,
} from "@/lib/data/saleDispatchDetails";

/**
 * Sales → Dispatch (Nov 2026): accepted sale orders waiting to go out. Check the items,
 * download / print them, Start (staff who dispatches), then Delivered.
 * Dec 2026: only orders already billed (Sale Bill made from them) are listed, and a Packing step
 * comes first: Pending → Pack (cartons, bundles, transport, photo) → Packing →
 * Next: Dispatch (staff) → Dispatching → Delivered (dispatchPacking.ts).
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

const STATUS_CLASS: Record<DispatchStep, string> = {
  pending: "bg-amber-100 text-amber-800 border-amber-300",
  packing: "bg-violet-100 text-violet-800 border-violet-300",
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
  const [tab, setTab] = useState<DispatchStep | "all">("pending");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [startFor, setStartFor] = useState<DispatchOrderRow | null>(null);
  const [staffName, setStaffName] = useState("");
  const [printOrder, setPrintOrder] = useState<Record<string, unknown> | null>(null);
  // Packing: cartons / bundles (kept in the `rolls` key), transport, vehicle, LR (printed on the wholesale invoice),
  // a note and photos. Saving from Pending moves the row to Packing.
  const [detailsFor, setDetailsFor] = useState<{ row: DispatchOrderRow; target: DispatchTarget } | null>(null);
  const [detailsForm, setDetailsForm] = useState<DispatchDetailsForm>(EMPTY_DISPATCH_FORM);
  const [packForm, setPackForm] = useState({ boxes: "", note: "", packedBy: "", photos: [] as string[], packedAt: "" });
  const [detailsSaving, setDetailsSaving] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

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
    () => (billData?.rows ?? []).filter((r) => tab === "all" || dispatchStepOf(r) === tab),
    [billData, tab],
  );
  const rows = useMemo(
    () => (orderRows === null ? null : mergeDispatchRows(orderRows ?? [], billRows)),
    [orderRows, billRows],
  );
  const counts = useMemo(() => {
    if (orderCounts === null) return null;
    const billCounts = countDispatchRows(billData?.rows ?? []);
    const o = orderCounts ?? { pending: 0, packing: 0, in_process: 0, delivered: 0 };
    return {
      pending: o.pending + billCounts.pending,
      packing: o.packing + billCounts.packing,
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

  // Packing tab: print the Sale Bill in A4 landscape (size-wise) with the cartons, bundles and
  // transport typed in Pack — the bill's Print Preview opens on the Sale Bill dashboard.
  const printPackedInvoice = async (r: DispatchOrderRow) => {
    setBusy(r.id);
    try {
      const target = await loadDispatchTarget(supabase, r);
      if (target.table !== "sales") throw new Error("This order has no Sale Bill yet");
      orgNavigate(
        `/sales-invoice-dashboard?printInvoice=${encodeURIComponent(target.id)}&printTemplate=wholesale-size-a4-landscape`,
      );
    } catch (e) {
      toast.error("Could not open the invoice", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  const openDetails = async (r: DispatchOrderRow) => {
    setBusy(r.id);
    try {
      const target = await loadDispatchTarget(supabase, r);
      setDetailsForm(dispatchDetailsToForm(target.current));
      const p = packingOf(target.current);
      setPackForm({
        boxes: p.boxes != null ? String(p.boxes) : "",
        note: p.packing_note ?? "",
        packedBy: p.packed_by ?? "",
        photos: p.packing_photos ?? [],
        packedAt: p.packed_at ?? "",
      });
      setDetailsFor({ row: r, target });
    } catch (e) {
      toast.error("Could not open packing", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  const addPackingPhotos = async (files: File[]) => {
    if (!detailsFor || !orgId || files.length === 0) return;
    setPhotoUploading(true);
    try {
      const urls: string[] = [];
      for (const file of files) {
        const blob = await prepareProductPhoto(file);
        const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
        const path = packingPhotoPath(orgId, detailsFor.row.id, ext);
        const { error: upErr } = await supabase.storage
          .from("product-images")
          .upload(path, blob, { contentType: blob.type || "image/jpeg", cacheControl: "31536000", upsert: false });
        if (upErr) throw new Error(/fetch|network/i.test(upErr.message) ? "No internet: the photo was not uploaded. Try again." : upErr.message);
        urls.push(supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl);
      }
      setPackForm((f) => ({ ...f, photos: [...f.photos, ...urls] }));
    } catch (e) {
      toast.error("Photo not added", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setPhotoUploading(false);
    }
  };

  const saveDetails = async (thenPrint = false) => {
    if (!detailsFor || !orgId) return;
    let details;
    let boxes: number | undefined;
    try {
      details = parseDispatchForm(detailsForm);
      boxes = parseBoxes(packForm.boxes);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Check the details");
      return;
    }
    const packing = {
      boxes,
      packing_note: packForm.note.trim().slice(0, 300) || undefined,
      packing_photos: packForm.photos,
      packed_by: packForm.packedBy.trim().slice(0, 80) || undefined,
      packed_at: packForm.packedAt || new Date().toISOString(),
    };
    const firstPack = !packForm.packedAt && detailsFor.row.dispatch_status === "pending";
    if (firstPack && !packingHasCount(details, packing)) {
      toast.error("Enter the number of cartons or bundles");
      return;
    }
    setDetailsSaving(true);
    try {
      await savePacking(supabase, orgId, detailsFor.row, detailsFor.target, details, packing);
      toast.success(
        firstPack ? `${detailsFor.row.order_number}: packed. Next: Dispatch from the Packing tab.` : `${detailsFor.row.order_number}: packing saved`,
      );
      void queryClient.invalidateQueries({ queryKey: ["invoice-order-extras", orgId] });
      reload();
      const saved = detailsFor;
      setDetailsFor(null);
      if (thenPrint && saved.target.table === "sales") {
        orgNavigate(
          `/sales-invoice-dashboard?printInvoice=${encodeURIComponent(saved.target.id)}&printTemplate=wholesale-size-a4-landscape`,
        );
      }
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
          ? "Billed sale orders and Sale Bills made without an order. Pack (cartons, bundles, photo), then Next: Dispatch with the staff who takes it, then Delivered."
          : "Sale orders after their Sale Bill is made. Pack (cartons, bundles, photo), then Next: Dispatch with the staff who takes it, then Delivered."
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
              ? "No billed orders or Sale Bills waiting to be packed."
              : "No billed orders waiting to be packed. An order shows here once its Sale Bill is made."
            : tab === "packing"
              ? "Nothing packed and waiting for dispatch."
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
                          className={cn("inline-block rounded-full border px-2 py-0.5 text-xs font-bold", STATUS_CLASS[dispatchStepOf(r)])}
                        >
                          {dispatchStatusLabel(dispatchStepOf(r))}
                        </span>
                        {dispatchStepOf(r) === "packing" && r.packed_at ? (
                          <div className="mt-0.5 text-xs text-muted-foreground">Packed {dmyHm(r.packed_at)}</div>
                        ) : null}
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
                            variant={dispatchStepOf(r) === "pending" ? "default" : "outline"}
                            className={dispatchStepOf(r) === "pending" ? "bg-violet-600 hover:bg-violet-700 text-white" : undefined}
                            disabled={busy === r.id}
                            onClick={() => void openDetails(r)}
                            title="Cartons, bundles, transport, vehicle and packing photo (they print on the invoice)"
                            aria-label={`${dispatchStepOf(r) === "pending" ? "Pack" : "Packing details"} ${r.order_number}`}
                            data-testid="dispatch-details-btn"
                          >
                            <Package className="h-4 w-4 mr-1" /> {dispatchStepOf(r) === "pending" ? "Pack" : "Packing"}
                          </Button>
                          {dispatchStepOf(r) !== "pending" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="border-emerald-600 text-emerald-700 hover:bg-emerald-50"
                              disabled={busy === r.id}
                              onClick={() => void printPackedInvoice(r)}
                              title="Print the Sale Bill (A4 landscape) with cartons, bundles and transport"
                              aria-label={`Print invoice ${r.order_number}`}
                              data-testid="dispatch-print-invoice-btn"
                            >
                              <Printer className="h-4 w-4 mr-1" /> Print Invoice
                            </Button>
                          ) : null}
                          {dispatchStepOf(r) === "packing" ? (
                            <Button
                              type="button"
                              size="sm"
                              disabled={busy === r.id}
                              onClick={() => {
                                setStaffName("");
                                setStartFor(r);
                              }}
                              aria-label={`Start dispatch ${r.order_number}`}
                              data-testid="dispatch-next-btn"
                            >
                              <Play className="h-4 w-4 mr-1" /> Next: Dispatch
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
                          {dispatchStepOf(r) !== "pending" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={busy === r.id}
                              title={
                                r.dispatch_status === "delivered"
                                  ? "Back to Dispatching"
                                  : r.dispatch_status === "in_process"
                                    ? r.packed_at
                                      ? "Back to Packing"
                                      : "Back to Pending"
                                    : "Back to Pending (not packed)"
                              }
                              onClick={() =>
                                void run(
                                  r.id,
                                  () =>
                                    r.dispatch_status === "pending"
                                      ? clearPacked(supabase, orgId!, r)
                                      : r.kind === "bill"
                                        ? undoBillDispatchStep(supabase, orgId!, r.id, r.dispatch_status)
                                        : undoDispatchStep(db, orgId!, r.id, r.dispatch_status),
                                  `${r.order_number}: moved back to ${
                                    r.dispatch_status === "delivered"
                                      ? "Dispatching"
                                      : r.dispatch_status === "in_process" && r.packed_at
                                        ? "Packing"
                                        : "Pending"
                                  }`,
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
        <DialogContent className="max-h-[92vh] overflow-y-auto overflow-x-hidden sm:max-w-xl [&>*]:min-w-0">
          <DialogHeader>
            <DialogTitle>{detailsFor && !packForm.packedAt ? "Pack" : "Packing details"}</DialogTitle>
            <DialogDescription>
              {detailsFor
                ? `${detailsFor.row.order_number} · ${detailsFor.row.customer_name} · saved on ${detailsFor.target.label}. Cartons, bundles and transport print on the wholesale invoice.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {/* Dec 2026: only cartons and bundles (boxes and packed-by removed; old values are kept). */}
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ["cartons", "No. of cartons", "e.g. 3"],
                ["rolls", "No. of bundles", "e.g. 2"],
              ] as const
            ).map(([key, text, ph], i) => (
              <div key={key} className="space-y-1">
                <Label htmlFor={`dispatch-${key}`}>{text}</Label>
                <Input
                  id={`dispatch-${key}`}
                  inputMode="numeric"
                  value={detailsForm[key]}
                  placeholder={ph}
                  onChange={(e) => setDetailsForm((f) => ({ ...f, [key]: e.target.value }))}
                  autoFocus={i === 0}
                />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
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
                  value={detailsForm[key]}
                  placeholder={ph}
                  onChange={(e) => setDetailsForm((f) => ({ ...f, [key]: e.target.value }))}
                />
              </div>
            ))}
            <div className="space-y-1">
              <Label htmlFor="dispatch-pack-note">Note</Label>
              <Input
                id="dispatch-pack-note"
                value={packForm.note}
                placeholder="e.g. fragile, 1 loose bundle"
                onChange={(e) => setPackForm((f) => ({ ...f, note: e.target.value }))}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Packing photo (if needed)</Label>
            <div className="flex flex-wrap items-center gap-2" data-testid="dispatch-pack-photos">
              {packForm.photos.map((url) => (
                <div key={url} className="relative h-16 w-16 overflow-hidden rounded-md border border-slate-200">
                  <a href={url} target="_blank" rel="noreferrer">
                    <img src={url} alt="Packing" className="h-full w-full object-cover" loading="lazy" />
                  </a>
                  <button
                    type="button"
                    aria-label="Remove photo"
                    className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-0.5 text-white"
                    onClick={() => setPackForm((f) => ({ ...f, photos: f.photos.filter((u) => u !== url) }))}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-16"
                disabled={photoUploading}
                onClick={() => photoInputRef.current?.click()}
              >
                {photoUploading ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Camera className="h-4 w-4 mr-1" />} Add photo
              </Button>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  void addPackingPhotos(files);
                }}
              />
            </div>
          </div>
          {/* Wraps instead of widening the window when the three buttons don't fit on one line. */}
          <DialogFooter className="flex-wrap gap-2 sm:flex-wrap sm:gap-2 sm:space-x-0">
            <Button type="button" variant="outline" onClick={() => setDetailsFor(null)}>
              Cancel
            </Button>
            {detailsFor?.target.table === "sales" ? (
              <Button
                type="button"
                variant="outline"
                className="border-emerald-600 text-emerald-700 hover:bg-emerald-50"
                disabled={detailsSaving || photoUploading}
                onClick={() => void saveDetails(true)}
                title="Save, then print the Sale Bill (A4 landscape) with these cartons, bundles and transport"
                data-testid="dispatch-pack-save-print"
              >
                <Printer className="h-4 w-4 mr-1" /> Save & Print Invoice
              </Button>
            ) : null}
            <Button type="button" disabled={detailsSaving || photoUploading} onClick={() => void saveDetails()} data-testid="dispatch-pack-save">
              {detailsSaving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Package className="h-4 w-4 mr-1" />}
              {detailsFor && !packForm.packedAt && detailsFor.row.dispatch_status === "pending" ? "Save & move to Packing" : "Save"}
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
