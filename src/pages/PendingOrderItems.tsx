import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FileDown,
  FileSpreadsheet,
  Hash,
  IndianRupee,
  ListChecks,
  RefreshCw,
  Search,
  ShoppingCart,
  Truck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useTabCacheLayout } from "@/contexts/TabCacheLayoutContext";
import { useSharedAppShell } from "@/contexts/SharedAppShellContext";
import { DashboardStatTile } from "@/components/dashboard/DashboardStatTile";
import { SaleOrderHistoryDialog } from "@/components/SaleOrderHistoryDialog";
import { MakePurchaseOrderDialog } from "@/components/sales/MakePurchaseOrderDialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { istCalendarYmd } from "@/lib/localDayBounds";
import { downloadTabularExcel, downloadTabularPdf, type TabularColumn } from "@/utils/accountsTabularExport";
import { fetchSaleOrderStaff, saleOrderSalesmanName, type SaleOrderStaff } from "@/utils/saleOrderListQueries";
import {
  EMPTY_PENDING_FILTERS,
  customerKey,
  daysOld,
  fetchPendingOrderLines,
  filterPendingLines,
  groupByCustomer,
  groupByOrder,
  groupByProduct,
  lineShort,
  lineStatus,
  pendingTotals,
  shortItemKeySet,
  supplierKey,
  type PendingFilters,
  type PendingOrderDb,
  type PendingOrderLine,
  type ProductPendingGroup,
} from "@/lib/data/pendingOrderItems";

/**
 * Sales → Pending Order Items (Dec 2026): items in open Sale Orders not billed yet, order wise,
 * customer wise or product wise, with stock in hand, qty already on Purchase Orders and Need to
 * buy. Ticked items become Purchase Orders, one per supplier (last purchase bill of the item).
 */

type View = "order" | "customer" | "product";

const db = supabase as unknown as PendingOrderDb;
/** Rows drawn per view; search and filters narrow the rest. */
const ROW_LIMIT = 500;
/** Sale Orders drawn as bills in Order wise. */
const ORDER_LIMIT = 150;
const ORDER_LAYOUT_KEY = "pending_items_order_layout";
type OrderLayout = "bill" | "lines";
const readOrderLayout = (): OrderLayout => {
  try {
    return localStorage.getItem(ORDER_LAYOUT_KEY) === "lines" ? "lines" : "bill";
  } catch {
    return "bill";
  }
};

const qtyText = (n: number) =>
  Number.isInteger(n) ? n.toLocaleString("en-IN") : n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const ddmmyyyy = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");

const TH = "border-r border-slate-700 px-2.5 py-2.5 text-left text-[13px] font-semibold uppercase tracking-wide text-white whitespace-nowrap last:border-r-0";
const TD = "border-b border-r border-slate-200 px-2.5 py-2 whitespace-nowrap last:border-r-0";
const NUM = "text-right tabular-nums";

function StatusPill({ status }: { status: "pending" | "partial" | "hold" }) {
  const cls =
    status === "partial"
      ? "border-orange-300 bg-orange-50 text-orange-800"
      : status === "hold"
        ? "border-slate-300 bg-slate-100 text-slate-700"
        : "border-yellow-400 bg-yellow-50 text-yellow-800";
  const label = status === "partial" ? "Partial" : status === "hold" ? "On hold" : "Pending";
  return <span className={cn("inline-block rounded-md border px-2.5 py-0.5 text-[13px] font-semibold", cls)}>{label}</span>;
}

function Tick({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "inline-flex h-[18px] w-[18px] items-center justify-center rounded border-[1.5px] align-middle",
        on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-400 bg-white",
      )}
    >
      {on ? <span className="text-[12px] font-bold leading-none">✓</span> : null}
    </button>
  );
}

const PendingOrderItems = () => {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  const { orgNavigate } = useOrgNavigation();
  const { hasMenuAccess, isAdmin } = useUserPermissions();
  const inTabCache = useTabCacheLayout();
  const sharedShell = useSharedAppShell();
  const canMakePo = isAdmin || hasMenuAccess("purchase_order_entry");

  const [view, setView] = useState<View>("order");
  const [orderLayout, setOrderLayoutState] = useState<OrderLayout>(readOrderLayout);
  const setOrderLayout = (v: OrderLayout) => {
    setOrderLayoutState(v);
    try {
      localStorage.setItem(ORDER_LAYOUT_KEY, v);
    } catch {
      /* private mode */
    }
  };
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [filters, setFilters] = useState<PendingFilters>(EMPTY_PENDING_FILTERS);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [historyOrderId, setHistoryOrderId] = useState<string | null>(null);
  const [poOpen, setPoOpen] = useState(false);
  const today = istCalendarYmd();

  const { data: lines, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["pending-order-items", orgId, from, to],
    enabled: !!orgId,
    staleTime: 30_000,
    queryFn: () => fetchPendingOrderLines(db, orgId!, { from, to }),
  });
  const { data: staff } = useQuery({
    queryKey: ["sale-order-staff", orgId],
    enabled: !!orgId,
    staleTime: 5 * 60_000,
    queryFn: () => fetchSaleOrderStaff(orgId!),
  });
  const missingSql = lines === null;
  const all = useMemo(() => lines ?? [], [lines]);
  const staffList: SaleOrderStaff[] = useMemo(() => staff ?? [], [staff]);
  const salesmanOf = useMemo(() => {
    const cache = new Map<string, string>();
    return (l: PendingOrderLine) => {
      const k = `${l.created_by ?? ""}|${l.salesman ?? ""}`;
      let v = cache.get(k);
      if (v === undefined) {
        v = saleOrderSalesmanName(l, staffList);
        cache.set(k, v);
      }
      return v;
    };
  }, [staffList]);

  // Filter choices from the loaded lines.
  const options = useMemo(() => {
    const customers = new Map<string, string>();
    const brands = new Set<string>();
    const salesmen = new Set<string>();
    const suppliers = new Map<string, string>();
    for (const l of all) {
      customers.set(customerKey(l), l.customer_name);
      if (l.brand) brands.add(l.brand.toUpperCase());
      const sm = salesmanOf(l);
      if (sm) salesmen.add(sm);
      suppliers.set(supplierKey(l), l.supplier_name || "No supplier yet");
    }
    const byName = (a: [string, string], b: [string, string]) => a[1].localeCompare(b[1]);
    return {
      customers: [...customers.entries()].sort(byName),
      brands: [...brands].sort(),
      salesmen: [...salesmen].sort(),
      suppliers: [...suppliers.entries()].sort(byName),
    };
  }, [all, salesmanOf]);

  const shortKeys = useMemo(() => shortItemKeySet(all), [all]);
  const filtered = useMemo(
    () => filterPendingLines(all, filters, salesmanOf, shortKeys),
    [all, filters, salesmanOf, shortKeys],
  );
  const totals = useMemo(() => pendingTotals(filtered), [filtered]);
  const customers = useMemo(() => groupByCustomer(filtered, salesmanOf), [filtered, salesmanOf]);
  const orders = useMemo(() => groupByOrder(filtered, salesmanOf), [filtered, salesmanOf]);
  const orderBills = orderLayout === "bill";
  const products = useMemo(() => groupByProduct(filtered), [filtered]);
  const pickedItems = useMemo(() => products.filter((p) => picked.has(p.key)), [products, picked]);
  const pickedNeed = pickedItems.reduce((s, p) => s + (p.needQty > 0 ? p.needQty : p.pendingQty), 0);
  const pickedSuppliers = new Set(pickedItems.map((p) => p.supplierId ?? (p.supplierName || "none")));
  const pickedNoSupplier = pickedItems.filter((p) => !p.supplierId).length;
  const shortProducts = products.filter((p) => p.needQty > 0);
  const allShortPicked = shortProducts.length > 0 && shortProducts.every((p) => picked.has(p.key));

  const setFilter = <K extends keyof PendingFilters>(k: K, v: PendingFilters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  const anyFilter =
    !!(filters.search || filters.customer || filters.brand || filters.salesman || filters.supplier || filters.status || filters.onlyShort || from || to);
  const toggleExpand = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const togglePick = (key: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const toggleAllShort = () =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (allShortPicked) for (const p of shortProducts) next.delete(p.key);
      else for (const p of shortProducts) next.add(p.key);
      return next;
    });

  // ---------------------------------------------------------------------- export
  const exportRows = async (kind: "excel" | "pdf") => {
    const stamp = today;
    const name = currentOrganization?.name ?? "";
    try {
      if (view === "order") {
        // Items of one Sale Order stay together, newest order first (as on screen).
        const orderRows = orders.flatMap((g) => g.lines);
        const cols: TabularColumn<PendingOrderLine>[] = [
          { header: "Order No", value: (l) => l.order_number, width: 1.2 },
          { header: "Date", value: (l) => ddmmyyyy(l.order_date), width: 1 },
          { header: "Customer", value: (l) => l.customer_name, width: 2 },
          { header: "Salesman", value: (l) => salesmanOf(l), width: 1 },
          { header: "Product", value: (l) => l.product_name, width: 2 },
          { header: "Colour", value: (l) => l.color, width: 0.9 },
          { header: "Size", value: (l) => l.size, width: 0.6 },
          { header: "Ordered", value: (l) => l.order_qty, align: "right", width: 0.7 },
          { header: "Billed", value: (l) => l.fulfilled_qty, align: "right", width: 0.7 },
          { header: "Pending", value: (l) => l.pending_qty, align: "right", width: 0.7 },
          { header: "Stock", value: (l) => l.stock_qty, align: "right", width: 0.7 },
          { header: "Short", value: (l) => lineShort(l), align: "right", width: 0.7 },
          { header: "On PO", value: (l) => l.on_po_qty, align: "right", width: 0.7 },
          { header: "Rate", value: (l) => l.unit_price, align: "right", width: 0.8 },
          { header: "Value", value: (l) => Math.round(l.pending_qty * l.unit_price * 100) / 100, align: "right", width: 1 },
        ];
        if (kind === "excel") await downloadTabularExcel({ filename: `pending-order-items-${stamp}.xlsx`, sheetName: "Order wise", columns: cols, rows: orderRows });
        else await downloadTabularPdf({ filename: `pending-order-items-${stamp}.pdf`, title: "Pending Order Items – Order wise", subtitle: name, columns: cols, rows: orderRows });
      } else if (view === "customer") {
        const cols: TabularColumn<(typeof customers)[number]>[] = [
          { header: "Customer", value: (g) => g.customerName, width: 2.4 },
          { header: "Mobile", value: (g) => g.phone ?? "", width: 1.2 },
          { header: "Orders", value: (g) => g.orderIds.length, align: "right", width: 0.7 },
          { header: "Oldest Order", value: (g) => ddmmyyyy(g.oldestDate), width: 1 },
          { header: "Pending Qty", value: (g) => g.pendingQty, align: "right", width: 1 },
          { header: "Short of Stock", value: (g) => g.shortQty, align: "right", width: 1 },
          { header: "Value", value: (g) => g.value, align: "right", width: 1.1 },
          { header: "Salesman", value: (g) => g.salesmen.join(", "), width: 1.4 },
        ];
        if (kind === "excel") await downloadTabularExcel({ filename: `pending-order-customers-${stamp}.xlsx`, sheetName: "Customer wise", columns: cols, rows: customers });
        else await downloadTabularPdf({ filename: `pending-order-customers-${stamp}.pdf`, title: "Pending Order Items – Customer wise", subtitle: name, columns: cols, rows: customers });
      } else {
        const cols: TabularColumn<ProductPendingGroup>[] = [
          { header: "Product", value: (g) => g.productName, width: 2.2 },
          { header: "Brand", value: (g) => g.brand, width: 1 },
          { header: "Colour", value: (g) => g.color, width: 0.9 },
          { header: "Size", value: (g) => g.size, width: 0.6 },
          { header: "Barcode", value: (g) => g.barcode, width: 1.1 },
          { header: "Customers", value: (g) => g.customers.length, align: "right", width: 0.8 },
          { header: "Pending", value: (g) => g.pendingQty, align: "right", width: 0.8 },
          { header: "Stock", value: (g) => g.stockQty, align: "right", width: 0.7 },
          { header: "On PO", value: (g) => g.onPoQty, align: "right", width: 0.7 },
          { header: "Need to Buy", value: (g) => g.needQty, align: "right", width: 0.9 },
          { header: "Last Supplier", value: (g) => g.supplierName, width: 1.8 },
          { header: "Last Pur. Rate", value: (g) => g.lastPurPrice, align: "right", width: 0.9 },
        ];
        if (kind === "excel") await downloadTabularExcel({ filename: `pending-order-products-${stamp}.xlsx`, sheetName: "Product wise", columns: cols, rows: products });
        else await downloadTabularPdf({ filename: `pending-order-products-${stamp}.pdf`, title: "Pending Order Items – Product wise", subtitle: name, columns: cols, rows: products });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    }
  };

  // ---------------------------------------------------------------------- render
  const tabs: { key: View; label: string; count: number }[] = [
    { key: "order", label: "Order wise", count: orderBills ? orders.length : filtered.length },
    { key: "customer", label: "Customer wise", count: customers.length },
    { key: "product", label: "Product wise", count: products.length },
  ];
  const selectCls = "h-9 w-[152px] shrink-0 border-slate-300 bg-white text-[14px]";

  return (
    <div
      className={cn(
        "pending-order-items relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-100 pl-[18px] pr-[8px] py-[6px]",
        !inTabCache && !sharedShell && "h-[calc(100vh-3.5rem)]",
      )}
      data-testid="pending-order-items-page"
    >
      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-[6px]">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h1 className="text-[20px] font-bold leading-7 tracking-tight text-slate-900">Pending Order Items</h1>
            <p className="hidden truncate text-[14px] text-slate-600 md:block">Items in Sale Orders not billed yet</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              className="h-9 gap-1.5 px-3 text-[14px] font-semibold"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              <RefreshCw className={cn("h-4 w-4", isFetching && "animate-spin")} /> Refresh
            </Button>
            <Button variant="outline" className="h-9 gap-1.5 px-3 text-[14px] font-semibold" onClick={() => void exportRows("excel")}>
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> Excel
            </Button>
            <Button variant="outline" className="h-9 gap-1.5 px-3 text-[14px] font-semibold" onClick={() => void exportRows("pdf")}>
              <FileDown className="h-4 w-4 text-rose-600" /> PDF
            </Button>
          </div>
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-[6px] sm:grid-cols-3 lg:grid-cols-6">
          <DashboardStatTile label="Open orders" value={qtyText(totals.orders)} icon={ClipboardList} tone="blue" />
          <DashboardStatTile label="Pending items" value={qtyText(totals.lines)} icon={ListChecks} tone="amber" />
          <DashboardStatTile label="Pending qty" value={qtyText(totals.pendingQty)} icon={Hash} tone="violet" />
          <DashboardStatTile label="Pending value" value={inr(totals.value)} icon={IndianRupee} tone="emerald" />
          <DashboardStatTile
            label="Short of stock"
            hint="Pending beyond stock in hand"
            value={qtyText(totals.shortQty)}
            icon={AlertTriangle}
            tone="red"
            active={filters.onlyShort}
            onClick={() => setFilter("onlyShort", !filters.onlyShort)}
          />
          <DashboardStatTile
            label="Already on PO"
            hint="Short qty already on open Purchase Orders"
            value={qtyText(totals.onPoQty)}
            icon={Truck}
            tone="cyan"
          />
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="flex shrink-0 flex-wrap items-center gap-2 p-2.5">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={filters.search}
                onChange={(e) => setFilter("search", e.target.value)}
                placeholder="Search product, barcode, order no, customer…"
                className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-[14px] outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                data-testid="pending-items-search"
              />
            </div>
            <div className="flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[14px]">
              <input type="date" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-[34px] bg-transparent outline-none" />
              <span className="text-slate-400">–</span>
              <input type="date" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} className="h-[34px] bg-transparent outline-none" />
            </div>
            <Select value={filters.customer || "all"} onValueChange={(v) => setFilter("customer", v === "all" ? "" : v)}>
              <SelectTrigger className={selectCls} aria-label="Customer"><SelectValue placeholder="All Customers" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Customers</SelectItem>
                {options.customers.map(([k, n]) => <SelectItem key={k} value={k}>{n}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filters.brand || "all"} onValueChange={(v) => setFilter("brand", v === "all" ? "" : v)}>
              <SelectTrigger className={selectCls} aria-label="Brand"><SelectValue placeholder="All Brands" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Brands</SelectItem>
                {options.brands.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filters.salesman || "all"} onValueChange={(v) => setFilter("salesman", v === "all" ? "" : v)}>
              <SelectTrigger className={selectCls} aria-label="Salesman"><SelectValue placeholder="All Salesmen" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Salesmen</SelectItem>
                {options.salesmen.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filters.supplier || "all"} onValueChange={(v) => setFilter("supplier", v === "all" ? "" : v)}>
              <SelectTrigger className={selectCls} aria-label="Supplier"><SelectValue placeholder="All Suppliers" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Suppliers</SelectItem>
                {options.suppliers.map(([k, n]) => <SelectItem key={k} value={k}>{n}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filters.status || "all"} onValueChange={(v) => setFilter("status", v === "all" ? "" : (v as PendingFilters["status"]))}>
              <SelectTrigger className={cn(selectCls, "w-[124px]")} aria-label="Status"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All open</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="partial">Partial</SelectItem>
                <SelectItem value="hold">On hold</SelectItem>
              </SelectContent>
            </Select>
            <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap px-1 text-[14px] font-medium text-slate-800">
              <Switch checked={filters.onlyShort} onCheckedChange={(v) => setFilter("onlyShort", v)} />
              Only short of stock
            </label>
            {anyFilter ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-9 gap-1 px-2 text-[13px] text-slate-600"
                onClick={() => {
                  setFilters(EMPTY_PENDING_FILTERS);
                  setFrom("");
                  setTo("");
                }}
              >
                <X className="h-4 w-4" /> Clear
              </Button>
            ) : null}
          </div>

          <div className="flex shrink-0 items-end gap-0 border-b border-slate-200 px-2.5">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setView(t.key)}
                data-testid={`pending-view-${t.key}`}
                className={cn(
                  "-mb-px border-b-[3px] px-5 py-2.5 text-[15px] font-semibold transition-colors",
                  view === t.key ? "border-blue-600 text-blue-700" : "border-transparent text-slate-600 hover:text-slate-900",
                )}
              >
                {t.label}
                <span className={cn("ml-2 rounded-full px-2 py-0.5 text-[12px]", view === t.key ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-600")}>
                  {qtyText(t.count)}
                </span>
              </button>
            ))}
            {view === "order" ? (
              <div className="ml-auto flex items-center gap-0.5 pb-1.5" role="group" aria-label="Order wise layout">
                {([
                  ["bill", "Bill wise"],
                  ["lines", "Item rows"],
                ] as const).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setOrderLayout(k)}
                    aria-pressed={orderLayout === k}
                    data-testid={`pending-order-layout-${k}`}
                    className={cn(
                      "rounded-md border px-3 py-1 text-[13px] font-semibold",
                      orderLayout === k ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
            {view === "product" && canMakePo && shortProducts.length > 0 ? (
              <label className="ml-auto flex cursor-pointer items-center gap-2 pb-2 text-[14px] text-slate-700">
                <Tick on={allShortPicked} onClick={toggleAllShort} label="Select all short items" />
                Select all short items
              </label>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
            {missingSql ? (
              <p className="m-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Run SQL 223 (Pending Order Items) in the database first.
              </p>
            ) : null}
            {error ? <p className="m-3 text-sm text-destructive">{(error as Error).message}</p> : null}
            {isLoading ? <p className="m-3 text-sm text-muted-foreground">Loading pending items…</p> : null}
            {!isLoading && !missingSql && !error && filtered.length === 0 ? (
              <p className="m-6 text-center text-[15px] text-slate-500">
                {all.length === 0 ? "No pending items. Every Sale Order item is billed." : "No items match these filters."}
              </p>
            ) : null}

            {filtered.length > 0 && view === "order" && orderBills ? (
              <div className="flex flex-col gap-2.5 p-2.5" data-testid="pending-order-bills">
                {orders.slice(0, ORDER_LIMIT).map((g) => {
                  const days = daysOld(g.orderDate, today);
                  return (
                    <section
                      key={g.orderId}
                      className="overflow-hidden rounded-lg border border-slate-300 bg-white shadow-sm"
                      data-testid="pending-order-bill"
                    >
                      <header className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-blue-200 bg-blue-50 px-3 py-2 text-[14px] text-slate-700">
                        <button
                          type="button"
                          className="text-[16px] font-bold text-blue-800 hover:underline"
                          onClick={() => setHistoryOrderId(g.orderId)}
                          title="Open order history"
                        >
                          {g.orderNumber}
                        </button>
                        <span>
                          <span className="text-slate-500">Date</span> <b className="text-slate-900">{ddmmyyyy(g.orderDate)}</b>
                          {days != null ? (
                            <span className={cn("ml-1.5", days > 14 ? "font-bold text-red-600" : "text-slate-500")}>({days} days)</span>
                          ) : null}
                        </span>
                        <span className="min-w-0 max-w-[340px] truncate">
                          <span className="text-slate-500">Customer</span>{" "}
                          <button
                            type="button"
                            className="font-bold text-slate-900 hover:text-blue-700 hover:underline"
                            onClick={() => setFilter("customer", g.customerKey)}
                            title="Show only this customer"
                          >
                            {g.customerName}
                          </button>
                          {g.phone ? <span className="ml-1.5 text-slate-500">{g.phone}</span> : null}
                        </span>
                        <span>
                          <span className="text-slate-500">Salesman</span> <b className="text-slate-900">{g.salesman || "—"}</b>
                        </span>
                        <StatusPill status={g.status} />
                        <span className="ml-auto flex items-center gap-4 text-[14px]">
                          <span>
                            <span className="text-slate-500">Items</span> <b className="tabular-nums text-slate-900">{g.lines.length}</b>
                          </span>
                          <span>
                            <span className="text-slate-500">Pending</span>{" "}
                            <b className="tabular-nums text-amber-700">{qtyText(g.pendingQty)} pcs</b>
                          </span>
                          <span className="text-[15px] font-bold tabular-nums text-slate-900">{inr(g.value)}</span>
                        </span>
                      </header>
                      <table className="w-full table-fixed border-collapse text-[14px]">
                        <colgroup>
                          {[3, 24, 10, 6, 7, 7, 7, 7, 7, 7, 7, 8].map((w, i) => (
                            <col key={i} style={{ width: `${w}%` }} />
                          ))}
                        </colgroup>
                        <thead>
                          <tr className="bg-slate-700 text-left text-[12px] font-semibold uppercase tracking-wide [&>th]:text-white">
                            <th className="px-2.5 py-1.5 text-center">#</th>
                            <th className="px-2.5 py-1.5">Product</th>
                            <th className="px-2.5 py-1.5">Colour</th>
                            <th className="px-2.5 py-1.5 text-center">Size</th>
                            <th className="px-2.5 py-1.5 text-right">Ordered</th>
                            <th className="px-2.5 py-1.5 text-right">Billed</th>
                            <th className="px-2.5 py-1.5 text-right">Pending</th>
                            <th className="px-2.5 py-1.5 text-right">Stock</th>
                            <th className="px-2.5 py-1.5 text-right">Short</th>
                            <th className="px-2.5 py-1.5 text-right">On PO</th>
                            <th className="px-2.5 py-1.5 text-right">Rate</th>
                            <th className="px-2.5 py-1.5 text-right">Value</th>
                          </tr>
                        </thead>
                        <tbody>
                          {g.lines.map((l, i) => {
                            const short = lineShort(l);
                            return (
                              <tr key={l.line_id} className="border-b border-slate-200 hover:bg-blue-50/50">
                                <td className="px-2.5 py-1.5 text-center tabular-nums text-slate-500">{i + 1}</td>
                                <td className="max-w-[320px] truncate px-2.5 py-1.5 font-semibold text-slate-900" title={l.barcode || undefined}>{l.product_name}</td>
                                <td className="px-2.5 py-1.5">{l.color || "—"}</td>
                                <td className="px-2.5 py-1.5 text-center">{l.size || "—"}</td>
                                <td className="px-2.5 py-1.5 text-right tabular-nums">{qtyText(l.order_qty)}</td>
                                <td className="px-2.5 py-1.5 text-right tabular-nums">{l.fulfilled_qty > 0 ? qtyText(l.fulfilled_qty) : "–"}</td>
                                <td className="px-2.5 py-1.5 text-right font-bold tabular-nums text-amber-700">{qtyText(l.pending_qty)}</td>
                                <td className="px-2.5 py-1.5 text-right tabular-nums">{qtyText(l.stock_qty)}</td>
                                <td className={cn("px-2.5 py-1.5 text-right tabular-nums", short > 0 && "font-bold text-red-600")}>{short > 0 ? qtyText(short) : "–"}</td>
                                <td className="px-2.5 py-1.5 text-right tabular-nums">{l.on_po_qty > 0 ? qtyText(l.on_po_qty) : "–"}</td>
                                <td className="px-2.5 py-1.5 text-right tabular-nums">{inr(l.unit_price)}</td>
                                <td className="px-2.5 py-1.5 text-right font-bold tabular-nums">{inr(Math.round(l.pending_qty * l.unit_price * 100) / 100)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="bg-amber-50 font-bold text-slate-900">
                            <td className="px-2.5 py-1.5" />
                            <td className="px-2.5 py-1.5" colSpan={3}>Total pending</td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums">{qtyText(g.orderQty)}</td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums">{g.billedQty > 0 ? qtyText(g.billedQty) : "–"}</td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums text-amber-700">{qtyText(g.pendingQty)}</td>
                            <td className="px-2.5 py-1.5" />
                            <td className={cn("px-2.5 py-1.5 text-right tabular-nums", g.shortQty > 0 && "text-red-600")}>{g.shortQty > 0 ? qtyText(g.shortQty) : "–"}</td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums">{g.onPoQty > 0 ? qtyText(g.onPoQty) : "–"}</td>
                            <td className="px-2.5 py-1.5" />
                            <td className="px-2.5 py-1.5 text-right tabular-nums">{inr(g.value)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </section>
                  );
                })}
              </div>
            ) : null}

            {filtered.length > 0 && view === "order" && !orderBills ? (
              <table className="w-full border-collapse text-[15px]" data-testid="pending-order-table">
                <thead className="sticky top-0 z-10 bg-slate-800">
                  <tr>
                    <th className={TH}>Order No</th>
                    <th className={TH}>Date</th>
                    <th className={cn(TH, "text-center")}>Days</th>
                    <th className={TH}>Customer</th>
                    <th className={TH}>Salesman</th>
                    <th className={TH}>Product</th>
                    <th className={TH}>Colour</th>
                    <th className={cn(TH, "text-center")}>Size</th>
                    <th className={cn(TH, "text-right")}>Ordered</th>
                    <th className={cn(TH, "text-right")}>Billed</th>
                    <th className={cn(TH, "text-right")}>Pending</th>
                    <th className={cn(TH, "text-right")}>Stock</th>
                    <th className={cn(TH, "text-right")}>Short</th>
                    <th className={cn(TH, "text-right")}>On PO</th>
                    <th className={cn(TH, "text-right")}>Rate</th>
                    <th className={cn(TH, "text-right")}>Value</th>
                    <th className={cn(TH, "text-center")}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice(0, ROW_LIMIT).map((l) => {
                    const days = daysOld(l.order_date, today);
                    const short = lineShort(l);
                    return (
                      <tr key={l.line_id} className="hover:bg-blue-50/50">
                        <td className={TD}>
                          <button type="button" className="font-semibold text-blue-700 hover:underline" onClick={() => setHistoryOrderId(l.order_id)}>
                            {l.order_number}
                          </button>
                        </td>
                        <td className={TD}>{ddmmyyyy(l.order_date)}</td>
                        <td className={cn(TD, "text-center tabular-nums", days != null && days > 14 && "font-bold text-red-600")}>{days ?? "—"}</td>
                        <td className={cn(TD, "max-w-[230px] truncate")}>
                          <button
                            type="button"
                            className="font-semibold text-blue-700 hover:underline"
                            title={l.customer_phone ?? undefined}
                            onClick={() => setFilter("customer", customerKey(l))}
                          >
                            {l.customer_name}
                          </button>
                        </td>
                        <td className={TD}>{salesmanOf(l) || "—"}</td>
                        <td className={cn(TD, "max-w-[240px] truncate font-semibold text-slate-900")} title={l.barcode || undefined}>{l.product_name}</td>
                        <td className={TD}>{l.color || "—"}</td>
                        <td className={cn(TD, "text-center")}>{l.size || "—"}</td>
                        <td className={cn(TD, NUM)}>{qtyText(l.order_qty)}</td>
                        <td className={cn(TD, NUM)}>{qtyText(l.fulfilled_qty)}</td>
                        <td className={cn(TD, NUM, "font-bold text-amber-700")}>{qtyText(l.pending_qty)}</td>
                        <td className={cn(TD, NUM)}>{qtyText(l.stock_qty)}</td>
                        <td className={cn(TD, NUM, short > 0 && "font-bold text-red-600")}>{short > 0 ? qtyText(short) : "–"}</td>
                        <td className={cn(TD, NUM)}>{l.on_po_qty > 0 ? qtyText(l.on_po_qty) : "–"}</td>
                        <td className={cn(TD, NUM)}>{inr(l.unit_price)}</td>
                        <td className={cn(TD, NUM, "font-bold")}>{inr(Math.round(l.pending_qty * l.unit_price * 100) / 100)}</td>
                        <td className={cn(TD, "text-center")}><StatusPill status={lineStatus(l)} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : null}

            {filtered.length > 0 && view === "customer" ? (
              <table className="w-full border-collapse text-[15px]" data-testid="pending-customer-table">
                <thead className="sticky top-0 z-10 bg-slate-800">
                  <tr>
                    <th className={cn(TH, "w-10")} />
                    <th className={TH}>Customer</th>
                    <th className={cn(TH, "text-center")}>Orders</th>
                    <th className={TH}>Oldest Order</th>
                    <th className={cn(TH, "text-center")}>Days</th>
                    <th className={cn(TH, "text-right")}>Pending Qty</th>
                    <th className={cn(TH, "text-right")}>Short of Stock</th>
                    <th className={cn(TH, "text-right")}>Value</th>
                    <th className={TH}>Salesman</th>
                    <th className={cn(TH, "text-center")}>Items</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.slice(0, ROW_LIMIT).map((g) => {
                    const open = expanded.has(`c|${g.key}`);
                    const days = daysOld(g.oldestDate, today);
                    return (
                      <Fragment key={g.key}>
                        <tr className={cn("cursor-pointer hover:bg-blue-50/50", open && "bg-slate-100")} onClick={() => toggleExpand(`c|${g.key}`)}>
                          <td className={cn(TD, "text-center text-slate-500")}>
                            {open ? <ChevronDown className="mx-auto h-4 w-4" /> : <ChevronRight className="mx-auto h-4 w-4" />}
                          </td>
                          <td className={TD}>
                            <span className="font-semibold text-blue-700">{g.customerName}</span>
                            {g.phone ? <span className="ml-2 text-[13px] text-slate-500">{g.phone}</span> : null}
                          </td>
                          <td className={cn(TD, "text-center tabular-nums")}>{g.orderIds.length}</td>
                          <td className={TD}>{ddmmyyyy(g.oldestDate)}</td>
                          <td className={cn(TD, "text-center tabular-nums", days != null && days > 14 && "font-bold text-red-600")}>{days ?? "—"}</td>
                          <td className={cn(TD, NUM, "font-bold text-amber-700")}>{qtyText(g.pendingQty)}</td>
                          <td className={cn(TD, NUM, g.shortQty > 0 && "font-bold text-red-600")}>{g.shortQty > 0 ? qtyText(g.shortQty) : "–"}</td>
                          <td className={cn(TD, NUM, "font-bold")}>{inr(g.value)}</td>
                          <td className={cn(TD, "max-w-[200px] truncate")}>{g.salesmen.join(", ") || "—"}</td>
                          <td className={cn(TD, "text-center")}>
                            <button
                              type="button"
                              className="text-[13px] font-semibold text-blue-700 hover:underline"
                              onClick={(e) => {
                                e.stopPropagation();
                                setFilter("customer", g.key);
                                setView("order");
                              }}
                            >
                              Order wise →
                            </button>
                          </td>
                        </tr>
                        {open ? (
                          <tr>
                            <td className="border-b border-slate-200 bg-slate-50" />
                            <td colSpan={9} className="border-b border-slate-200 bg-slate-50 p-0">
                              <table className="w-full border-collapse text-[14px]">
                                <thead>
                                  <tr className="bg-slate-600 text-left text-[12px] font-semibold uppercase tracking-wide text-white [&>th]:text-white">
                                    <th className="px-2.5 py-1.5">Order No</th>
                                    <th className="px-2.5 py-1.5">Date</th>
                                    <th className="px-2.5 py-1.5">Product</th>
                                    <th className="px-2.5 py-1.5">Colour</th>
                                    <th className="px-2.5 py-1.5 text-center">Size</th>
                                    <th className="px-2.5 py-1.5 text-right">Pending</th>
                                    <th className="px-2.5 py-1.5 text-right">Stock</th>
                                    <th className="px-2.5 py-1.5 text-right">Short</th>
                                    <th className="px-2.5 py-1.5 text-right">Value</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {g.lines.map((l) => {
                                    const short = lineShort(l);
                                    return (
                                      <tr key={l.line_id} className="border-b border-slate-200 last:border-b-0">
                                        <td className="px-2.5 py-1.5">
                                          <button type="button" className="font-semibold text-blue-700 hover:underline" onClick={() => setHistoryOrderId(l.order_id)}>
                                            {l.order_number}
                                          </button>
                                        </td>
                                        <td className="px-2.5 py-1.5">{ddmmyyyy(l.order_date)}</td>
                                        <td className="px-2.5 py-1.5 font-semibold">{l.product_name}</td>
                                        <td className="px-2.5 py-1.5">{l.color || "—"}</td>
                                        <td className="px-2.5 py-1.5 text-center">{l.size || "—"}</td>
                                        <td className="px-2.5 py-1.5 text-right font-bold tabular-nums text-amber-700">{qtyText(l.pending_qty)}</td>
                                        <td className="px-2.5 py-1.5 text-right tabular-nums">{qtyText(l.stock_qty)}</td>
                                        <td className={cn("px-2.5 py-1.5 text-right tabular-nums", short > 0 && "font-bold text-red-600")}>{short > 0 ? qtyText(short) : "–"}</td>
                                        <td className="px-2.5 py-1.5 text-right font-bold tabular-nums">{inr(Math.round(l.pending_qty * l.unit_price * 100) / 100)}</td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            ) : null}

            {filtered.length > 0 && view === "product" ? (
              <table className="w-full border-collapse text-[15px]" data-testid="pending-product-table">
                <thead className="sticky top-0 z-10 bg-slate-800">
                  <tr>
                    {canMakePo ? (
                      <th className={cn(TH, "w-10 text-center")}>
                        <Tick
                          on={products.length > 0 && products.every((p) => picked.has(p.key))}
                          label="Tick all"
                          onClick={() =>
                            setPicked((prev) =>
                              products.every((p) => prev.has(p.key)) ? new Set() : new Set(products.map((p) => p.key)),
                            )
                          }
                        />
                      </th>
                    ) : null}
                    <th className={TH}>Product</th>
                    <th className={TH}>Brand</th>
                    <th className={TH}>Colour</th>
                    <th className={cn(TH, "text-center")}>Size</th>
                    <th className={cn(TH, "text-center")}>Customers</th>
                    <th className={cn(TH, "text-right")}>Pending</th>
                    <th className={cn(TH, "text-right")}>Stock</th>
                    <th className={cn(TH, "text-right")}>On PO</th>
                    <th className={cn(TH, "text-center")}>Need to Buy</th>
                    <th className={TH}>Last Supplier</th>
                    <th className={cn(TH, "text-right")}>Last Pur. Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {products.slice(0, ROW_LIMIT).map((p) => {
                    const on = picked.has(p.key);
                    const open = expanded.has(`p|${p.key}`);
                    return (
                      <Fragment key={p.key}>
                        <tr className={cn("hover:bg-blue-50/50", on && "bg-blue-50")}>
                          {canMakePo ? (
                            <td className={cn(TD, "text-center")}>
                              <Tick on={on} onClick={() => togglePick(p.key)} label={`Tick ${p.productName} ${p.size}`} />
                            </td>
                          ) : null}
                          <td className={cn(TD, "max-w-[260px] truncate font-semibold text-slate-900")} title={p.barcode || undefined}>{p.productName}</td>
                          <td className={TD}>{p.brand || "—"}</td>
                          <td className={TD}>{p.color || "—"}</td>
                          <td className={cn(TD, "text-center")}>{p.size || "—"}</td>
                          <td className={cn(TD, "text-center")}>
                            <button
                              type="button"
                              className="inline-flex items-center gap-0.5 font-semibold text-blue-700 hover:underline"
                              onClick={() => toggleExpand(`p|${p.key}`)}
                              aria-expanded={open}
                            >
                              {open ? <ChevronDown className="h-3.5 w-3.5" /> : null}
                              {p.customers.length}
                            </button>
                          </td>
                          <td className={cn(TD, NUM, "font-bold text-amber-700")}>{qtyText(p.pendingQty)}</td>
                          <td className={cn(TD, NUM)}>{qtyText(p.stockQty)}</td>
                          <td className={cn(TD, NUM)}>{p.onPoQty > 0 ? qtyText(p.onPoQty) : "–"}</td>
                          <td className={cn(TD, "text-center")}>
                            {p.needQty > 0 ? (
                              <span className="rounded-md bg-red-100 px-2.5 py-0.5 font-bold tabular-nums text-red-800">{qtyText(p.needQty)}</span>
                            ) : (
                              <span className="rounded-md bg-green-100 px-2.5 py-0.5 font-bold text-green-800">0 ✓</span>
                            )}
                          </td>
                          <td className={cn(TD, "max-w-[240px] truncate")}>
                            {p.supplierName ? p.supplierName : <span className="font-semibold text-red-600">No supplier yet</span>}
                          </td>
                          <td className={cn(TD, NUM)}>{p.lastPurPrice ? inr(p.lastPurPrice) : "–"}</td>
                        </tr>
                        {open ? (
                          <tr>
                            <td colSpan={canMakePo ? 12 : 11} className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 pl-10 text-[14px]">
                              <span className="text-slate-500">Wanted by:</span>{" "}
                              {p.customers.map((c, i) => (
                                <span key={c.key}>
                                  {i > 0 ? <span className="mx-2 text-slate-300">|</span> : null}
                                  <span className="font-semibold text-blue-700">{c.name}</span>{" "}
                                  <span className="text-slate-700">{c.orderNumbers.join(", ")} · {qtyText(c.qty)} pcs</span>
                                </span>
                              ))}
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            ) : null}

            {view === "order" && orderBills ? (
              orders.length > ORDER_LIMIT ? (
                <p className="px-3 py-2 text-[13px] text-slate-500">
                  Showing the newest {ORDER_LIMIT} orders. Use search or filters to narrow the list; Excel has every item.
                </p>
              ) : null
            ) : (view === "order" ? filtered.length : view === "customer" ? customers.length : products.length) > ROW_LIMIT ? (
              <p className="px-3 py-2 text-[13px] text-slate-500">
                Showing the first {ROW_LIMIT}. Use search or filters to narrow the list; Excel has every row.
              </p>
            ) : null}
          </div>
        </div>

        {view === "product" && pickedItems.length > 0 ? (
          <div
            className="flex shrink-0 flex-wrap items-center gap-5 rounded-lg bg-blue-900 px-4 py-2.5 text-[15px] text-white shadow-lg"
            data-testid="pending-picked-bar"
          >
            <b>{pickedItems.length} item{pickedItems.length === 1 ? "" : "s"} ticked</b>
            <span>
              Need to buy: <b>{qtyText(pickedNeed)} pcs</b>
            </span>
            <span>{pickedSuppliers.size} supplier{pickedSuppliers.size === 1 ? "" : "s"}</span>
            {pickedNoSupplier > 0 ? (
              <span className="text-amber-200">
                {pickedNoSupplier} item{pickedNoSupplier === 1 ? " has" : "s have"} no supplier yet
              </span>
            ) : null}
            <Button variant="ghost" size="sm" className="ml-auto h-8 text-white hover:bg-blue-800 hover:text-white" onClick={() => setPicked(new Set())}>
              Clear
            </Button>
            <Button
              className="h-9 gap-1.5 bg-emerald-500 px-4 text-[15px] font-semibold text-white hover:bg-emerald-600"
              onClick={() => setPoOpen(true)}
              data-testid="pending-make-po"
            >
              <ShoppingCart className="h-4 w-4" /> Make Purchase Order
            </Button>
          </div>
        ) : null}
      </div>

      <SaleOrderHistoryDialog
        open={!!historyOrderId}
        onOpenChange={(open) => {
          if (!open) setHistoryOrderId(null);
        }}
        orderId={historyOrderId}
        organizationId={orgId}
      />
      {canMakePo ? (
        <MakePurchaseOrderDialog
          open={poOpen}
          onOpenChange={setPoOpen}
          organizationId={orgId}
          items={pickedItems}
          orderDate={today}
          onOpenPurchaseOrder={(orderData) => {
            setPoOpen(false);
            orgNavigate("/purchase-order-entry", { state: { orderData } });
          }}
        />
      ) : null}
    </div>
  );
};

export default PendingOrderItems;
