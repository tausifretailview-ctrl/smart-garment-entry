/**
 * Sales → Pending Order Items (Dec 2026): every Sale Order line still not billed, seen order wise,
 * customer wise or product wise, and turned into Purchase Orders, one per supplier.
 *
 * Rows come from get_pending_sale_order_items (SQL 223, migration 20280107120000): pending lines of
 * open orders with stock in hand, qty already on open Purchase Orders, and the last supplier and
 * purchase rate of that size. Everything here after the fetch is pure, so it is unit tested.
 */

export type DbError = { code?: string; message?: string } | null;

export type PendingOrderDb = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError }>;
};

export type PendingOrderLine = {
  line_id: string;
  order_id: string;
  order_number: string;
  order_date: string | null;
  expected_delivery_date: string | null;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string | null;
  salesman: string | null;
  created_by: string | null;
  order_status: string;
  acceptance_status: string | null;
  product_id: string | null;
  variant_id: string | null;
  product_name: string;
  brand: string;
  category: string;
  size: string;
  color: string;
  barcode: string;
  order_qty: number;
  fulfilled_qty: number;
  pending_qty: number;
  unit_price: number;
  stock_qty: number;
  on_po_qty: number;
  supplier_id: string | null;
  supplier_name: string;
  last_pur_price: number;
  gst_percent: number;
  hsn_code: string;
};

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string => (v == null ? "" : String(v)).trim();
const round2 = (n: number) => Math.round(n * 100) / 100;

export function normalizePendingLine(raw: Record<string, unknown>): PendingOrderLine {
  return {
    line_id: str(raw.line_id),
    order_id: str(raw.order_id),
    order_number: str(raw.order_number),
    order_date: raw.order_date ? String(raw.order_date) : null,
    expected_delivery_date: raw.expected_delivery_date ? String(raw.expected_delivery_date) : null,
    customer_id: raw.customer_id ? String(raw.customer_id) : null,
    customer_name: str(raw.customer_name) || "Walk-in",
    customer_phone: raw.customer_phone ? String(raw.customer_phone) : null,
    salesman: raw.salesman ? String(raw.salesman) : null,
    created_by: raw.created_by ? String(raw.created_by) : null,
    order_status: str(raw.order_status).toLowerCase() || "pending",
    acceptance_status: raw.acceptance_status ? String(raw.acceptance_status).toLowerCase() : null,
    product_id: raw.product_id ? String(raw.product_id) : null,
    variant_id: raw.variant_id ? String(raw.variant_id) : null,
    product_name: str(raw.product_name) || "Item",
    brand: str(raw.brand),
    category: str(raw.category),
    size: str(raw.size),
    color: str(raw.color),
    barcode: str(raw.barcode),
    order_qty: num(raw.order_qty),
    fulfilled_qty: num(raw.fulfilled_qty),
    pending_qty: num(raw.pending_qty),
    unit_price: num(raw.unit_price),
    stock_qty: num(raw.stock_qty),
    on_po_qty: num(raw.on_po_qty),
    supplier_id: raw.supplier_id ? String(raw.supplier_id) : null,
    supplier_name: str(raw.supplier_name),
    last_pur_price: num(raw.last_pur_price),
    gst_percent: num(raw.gst_percent),
    hsn_code: str(raw.hsn_code),
  };
}

export function isMissingPendingRpc(err: DbError): boolean {
  if (!err) return false;
  const m = String(err.message ?? "");
  return err.code === "PGRST202" || err.code === "42883" || /get_pending_sale_order_items/.test(m) && /not find|does not exist/i.test(m);
}

/** null = SQL 223 not run yet in this database. */
export async function fetchPendingOrderLines(
  db: PendingOrderDb,
  orgId: string,
  range?: { from?: string | null; to?: string | null },
): Promise<PendingOrderLine[] | null> {
  const { data, error } = await db.rpc("get_pending_sale_order_items", {
    p_org_id: orgId,
    p_from: range?.from || null,
    p_to: range?.to || null,
  });
  if (error) {
    if (isMissingPendingRpc(error)) return null;
    throw new Error(error.message || "Could not load pending order items");
  }
  return ((data ?? []) as Record<string, unknown>[]).map(normalizePendingLine);
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

export type PendingFilters = {
  search: string;
  customer: string; // customer key or ""
  brand: string;
  salesman: string; // shown salesman name or ""
  supplier: string; // supplier key or ""
  status: "" | "pending" | "partial" | "hold";
  onlyShort: boolean;
};

export const EMPTY_PENDING_FILTERS: PendingFilters = {
  search: "",
  customer: "",
  brand: "",
  salesman: "",
  supplier: "",
  status: "",
  onlyShort: false,
};

export function customerKey(l: Pick<PendingOrderLine, "customer_id" | "customer_name">): string {
  return l.customer_id ? `c:${l.customer_id}` : `n:${l.customer_name.toUpperCase()}`;
}

export function supplierKey(l: Pick<PendingOrderLine, "supplier_id" | "supplier_name">): string {
  if (l.supplier_id) return `s:${l.supplier_id}`;
  if (l.supplier_name) return `n:${l.supplier_name.toUpperCase()}`;
  return "none";
}

/** One row per size of an item in Product wise. */
export function itemKey(l: Pick<PendingOrderLine, "variant_id" | "product_id" | "product_name" | "size" | "color">): string {
  if (l.variant_id) return `v:${l.variant_id}`;
  return `p:${l.product_id ?? l.product_name.toUpperCase()}|${l.size.toUpperCase()}|${l.color.toUpperCase()}`;
}

/** Shown status: Hold (accepted as on hold), Partial (some billed), else Pending. */
export function lineStatus(l: Pick<PendingOrderLine, "order_status" | "acceptance_status">): "pending" | "partial" | "hold" {
  if (l.acceptance_status === "hold") return "hold";
  if (l.order_status === "partial") return "partial";
  return "pending";
}

/** Stock short for this one line: pending beyond stock in hand (whole stock, not shared between orders). */
export function lineShort(l: Pick<PendingOrderLine, "pending_qty" | "stock_qty">): number {
  return Math.max(0, l.pending_qty - Math.max(0, l.stock_qty));
}

export function filterPendingLines(
  lines: readonly PendingOrderLine[],
  f: PendingFilters,
  salesmanOf: (l: PendingOrderLine) => string = (l) => l.salesman ?? "",
  shortItemKeys?: ReadonlySet<string>,
): PendingOrderLine[] {
  const term = f.search.trim().toLowerCase();
  return lines.filter((l) => {
    if (f.customer && customerKey(l) !== f.customer) return false;
    if (f.brand && l.brand.toUpperCase() !== f.brand.toUpperCase()) return false;
    if (f.salesman && salesmanOf(l) !== f.salesman) return false;
    if (f.supplier && supplierKey(l) !== f.supplier) return false;
    if (f.status && lineStatus(l) !== f.status) return false;
    if (f.onlyShort) {
      const short = shortItemKeys ? shortItemKeys.has(itemKey(l)) : lineShort(l) > 0;
      if (!short) return false;
    }
    if (!term) return true;
    return (
      l.product_name.toLowerCase().includes(term) ||
      l.barcode.toLowerCase().includes(term) ||
      l.order_number.toLowerCase().includes(term) ||
      l.customer_name.toLowerCase().includes(term) ||
      (l.customer_phone ?? "").includes(term) ||
      l.brand.toLowerCase().includes(term) ||
      l.color.toLowerCase().includes(term)
    );
  });
}

// ---------------------------------------------------------------------------
// Customer wise
// ---------------------------------------------------------------------------

export type CustomerPendingGroup = {
  key: string;
  customerName: string;
  phone: string | null;
  orderIds: string[];
  oldestDate: string | null;
  pendingQty: number;
  shortQty: number;
  value: number;
  salesmen: string[];
  lines: PendingOrderLine[];
};

export function groupByCustomer(
  lines: readonly PendingOrderLine[],
  salesmanOf: (l: PendingOrderLine) => string = (l) => l.salesman ?? "",
): CustomerPendingGroup[] {
  const map = new Map<string, CustomerPendingGroup>();
  for (const l of lines) {
    const key = customerKey(l);
    let g = map.get(key);
    if (!g) {
      g = { key, customerName: l.customer_name, phone: l.customer_phone, orderIds: [], oldestDate: null, pendingQty: 0, shortQty: 0, value: 0, salesmen: [], lines: [] };
      map.set(key, g);
    }
    if (!g.orderIds.includes(l.order_id)) g.orderIds.push(l.order_id);
    const day = l.order_date ? l.order_date.slice(0, 10) : null;
    if (day && (!g.oldestDate || day < g.oldestDate)) g.oldestDate = day;
    g.pendingQty += l.pending_qty;
    g.shortQty += lineShort(l);
    g.value += l.pending_qty * l.unit_price;
    const sm = salesmanOf(l);
    if (sm && !g.salesmen.includes(sm)) g.salesmen.push(sm);
    if (!g.phone && l.customer_phone) g.phone = l.customer_phone;
    g.lines.push(l);
  }
  const list = [...map.values()];
  for (const g of list) g.value = round2(g.value);
  return list.sort((a, b) => b.pendingQty - a.pendingQty || a.customerName.localeCompare(b.customerName));
}

// ---------------------------------------------------------------------------
// Product wise
// ---------------------------------------------------------------------------

/** One open Sale Order with its pending items, shown like a bill (Order wise view). */
export type OrderPendingGroup = {
  orderId: string;
  orderNumber: string;
  orderDate: string | null;
  customerKey: string;
  customerName: string;
  phone: string | null;
  salesman: string;
  status: "pending" | "partial" | "hold";
  orderQty: number;
  billedQty: number;
  pendingQty: number;
  shortQty: number;
  onPoQty: number;
  value: number;
  lines: PendingOrderLine[];
};

/** Pending lines grouped per Sale Order, newest order first; items keep their order-line order. */
export function groupByOrder(
  lines: readonly PendingOrderLine[],
  salesmanOf: (l: PendingOrderLine) => string = (l) => l.salesman ?? "",
): OrderPendingGroup[] {
  const map = new Map<string, OrderPendingGroup>();
  for (const l of lines) {
    let g = map.get(l.order_id);
    if (!g) {
      g = {
        orderId: l.order_id,
        orderNumber: l.order_number,
        orderDate: l.order_date,
        customerKey: customerKey(l),
        customerName: l.customer_name,
        phone: l.customer_phone,
        salesman: salesmanOf(l),
        status: lineStatus(l),
        orderQty: 0,
        billedQty: 0,
        pendingQty: 0,
        shortQty: 0,
        onPoQty: 0,
        value: 0,
        lines: [],
      };
      map.set(l.order_id, g);
    }
    g.orderQty += l.order_qty;
    g.billedQty += l.fulfilled_qty;
    g.pendingQty += l.pending_qty;
    g.shortQty += lineShort(l);
    g.onPoQty += l.on_po_qty;
    g.value += l.pending_qty * l.unit_price;
    if (!g.phone && l.customer_phone) g.phone = l.customer_phone;
    g.lines.push(l);
  }
  const list = [...map.values()];
  for (const g of list) g.value = round2(g.value);
  return list.sort(
    (a, b) =>
      (b.orderDate ?? "").localeCompare(a.orderDate ?? "") ||
      b.orderNumber.localeCompare(a.orderNumber, undefined, { numeric: true }),
  );
}

export type ProductPendingGroup = {
  key: string;
  productId: string | null;
  variantId: string | null;
  productName: string;
  brand: string;
  category: string;
  size: string;
  color: string;
  barcode: string;
  pendingQty: number;
  stockQty: number;
  onPoQty: number;
  /** pending − stock − on PO, never below 0. */
  needQty: number;
  supplierId: string | null;
  supplierName: string;
  lastPurPrice: number;
  gstPercent: number;
  hsnCode: string;
  value: number;
  oldestDate: string | null;
  customers: { key: string; name: string; orderNumbers: string[]; qty: number }[];
  lines: PendingOrderLine[];
};

export function needToBuy(pending: number, stock: number, onPo: number): number {
  return Math.max(0, round2(pending - Math.max(0, stock) - Math.max(0, onPo)));
}

export function groupByProduct(lines: readonly PendingOrderLine[]): ProductPendingGroup[] {
  const map = new Map<string, ProductPendingGroup>();
  for (const l of lines) {
    const key = itemKey(l);
    let g = map.get(key);
    if (!g) {
      g = {
        key,
        productId: l.product_id,
        variantId: l.variant_id,
        productName: l.product_name,
        brand: l.brand,
        category: l.category,
        size: l.size,
        color: l.color,
        barcode: l.barcode,
        pendingQty: 0,
        stockQty: l.stock_qty,
        onPoQty: l.on_po_qty,
        needQty: 0,
        supplierId: l.supplier_id,
        supplierName: l.supplier_name,
        lastPurPrice: l.last_pur_price,
        gstPercent: l.gst_percent,
        hsnCode: l.hsn_code,
        value: 0,
        oldestDate: null,
        customers: [],
        lines: [],
      };
      map.set(key, g);
    }
    g.pendingQty += l.pending_qty;
    g.value += l.pending_qty * l.unit_price;
    const day = l.order_date ? l.order_date.slice(0, 10) : null;
    if (day && (!g.oldestDate || day < g.oldestDate)) g.oldestDate = day;
    const ck = customerKey(l);
    const c = g.customers.find((x) => x.key === ck);
    if (c) {
      c.qty += l.pending_qty;
      if (!c.orderNumbers.includes(l.order_number)) c.orderNumbers.push(l.order_number);
    } else {
      g.customers.push({ key: ck, name: l.customer_name, orderNumbers: [l.order_number], qty: l.pending_qty });
    }
    g.lines.push(l);
  }
  const list = [...map.values()];
  for (const g of list) {
    g.pendingQty = round2(g.pendingQty);
    g.value = round2(g.value);
    g.needQty = needToBuy(g.pendingQty, g.stockQty, g.onPoQty);
    g.customers.sort((a, b) => b.qty - a.qty);
  }
  return list.sort(
    (a, b) =>
      Number(b.needQty > 0) - Number(a.needQty > 0) ||
      a.productName.localeCompare(b.productName) ||
      a.color.localeCompare(b.color) ||
      a.size.localeCompare(b.size, undefined, { numeric: true }),
  );
}

export type PendingTotals = {
  orders: number;
  lines: number;
  pendingQty: number;
  value: number;
  shortQty: number;
  onPoQty: number;
  needQty: number;
};

export function pendingTotals(lines: readonly PendingOrderLine[]): PendingTotals {
  const orders = new Set<string>();
  let pendingQty = 0;
  let value = 0;
  for (const l of lines) {
    orders.add(l.order_id);
    pendingQty += l.pending_qty;
    value += l.pending_qty * l.unit_price;
  }
  let shortQty = 0;
  let onPoQty = 0;
  let needQty = 0;
  for (const g of groupByProduct(lines)) {
    shortQty += Math.max(0, g.pendingQty - Math.max(0, g.stockQty));
    onPoQty += Math.min(g.onPoQty, Math.max(0, g.pendingQty - Math.max(0, g.stockQty)));
    needQty += g.needQty;
  }
  return {
    orders: orders.size,
    lines: lines.length,
    pendingQty: round2(pendingQty),
    value: round2(value),
    shortQty: round2(shortQty),
    onPoQty: round2(onPoQty),
    needQty: round2(needQty),
  };
}

/** Items (Product wise keys) whose total pending is more than stock in hand. */
export function shortItemKeySet(lines: readonly PendingOrderLine[]): Set<string> {
  const set = new Set<string>();
  for (const g of groupByProduct(lines)) if (g.pendingQty > Math.max(0, g.stockQty)) set.add(g.key);
  return set;
}

// ---------------------------------------------------------------------------
// Make Purchase Order (one per supplier)
// ---------------------------------------------------------------------------

export type PoDraftLine = {
  itemKey: string;
  productId: string | null;
  variantId: string | null;
  productName: string;
  size: string;
  color: string;
  barcode: string;
  needQty: number;
  qty: number;
  rate: number;
  gstPercent: number;
  hsnCode: string;
  orderNumbers: string[];
};

export type PoDraftSupplier = {
  key: string;
  supplierId: string | null;
  supplierName: string;
  lines: PoDraftLine[];
};

/** Ticked items → one card per last supplier; "No supplier yet" last. Qty starts at Need to buy (else pending). */
export function buildPoDrafts(items: readonly ProductPendingGroup[]): PoDraftSupplier[] {
  const map = new Map<string, PoDraftSupplier>();
  for (const g of items) {
    const key = g.supplierId ? `s:${g.supplierId}` : g.supplierName ? `n:${g.supplierName.toUpperCase()}` : "none";
    let s = map.get(key);
    if (!s) {
      s = { key, supplierId: g.supplierId, supplierName: g.supplierId || g.supplierName ? g.supplierName : "", lines: [] };
      map.set(key, s);
    }
    const qty = g.needQty > 0 ? g.needQty : g.pendingQty;
    s.lines.push({
      itemKey: g.key,
      productId: g.productId,
      variantId: g.variantId,
      productName: g.productName,
      size: g.size,
      color: g.color,
      barcode: g.barcode,
      needQty: g.needQty,
      qty: Math.ceil(qty),
      rate: g.lastPurPrice,
      gstPercent: g.gstPercent,
      hsnCode: g.hsnCode,
      orderNumbers: [...new Set(g.lines.map((l) => l.order_number))],
    });
  }
  return [...map.values()].sort(
    (a, b) => Number(!a.supplierId) - Number(!b.supplierId) || a.supplierName.localeCompare(b.supplierName),
  );
}

/** Move one item line (or a whole card when itemKey is null) to another supplier, merging cards. */
export function moveToSupplier(
  drafts: readonly PoDraftSupplier[],
  fromKey: string,
  itemKey: string | null,
  to: { id: string; name: string },
): PoDraftSupplier[] {
  const toKey = `s:${to.id}`;
  if (fromKey === toKey) return drafts.map((d) => ({ ...d, lines: [...d.lines] }));
  let moving: PoDraftLine[] = [];
  const next: PoDraftSupplier[] = [];
  for (const d of drafts) {
    if (d.key !== fromKey) {
      next.push({ ...d, lines: [...d.lines] });
      continue;
    }
    if (itemKey == null) {
      moving = [...d.lines];
    } else {
      moving = d.lines.filter((l) => l.itemKey === itemKey);
      const left = d.lines.filter((l) => l.itemKey !== itemKey);
      if (left.length) next.push({ ...d, lines: left });
    }
  }
  if (!moving.length) return next;
  const target = next.find((d) => d.key === toKey);
  if (target) {
    for (const m of moving) {
      const same = target.lines.find((l) => l.itemKey === m.itemKey);
      if (same) same.qty += m.qty;
      else target.lines.push(m);
    }
  } else {
    next.push({ key: toKey, supplierId: to.id, supplierName: to.name, lines: moving });
  }
  return next.sort(
    (a, b) => Number(!a.supplierId) - Number(!b.supplierId) || a.supplierName.localeCompare(b.supplierName),
  );
}

export function draftTotals(d: Pick<PoDraftSupplier, "lines">): { items: number; qty: number; amount: number } {
  let qty = 0;
  let amount = 0;
  let items = 0;
  for (const l of d.lines) {
    if (l.qty <= 0) continue;
    items += 1;
    qty += l.qty;
    amount += l.qty * l.rate;
  }
  return { items, qty, amount: round2(amount) };
}

/** Short note for the PO: which Sale Orders the items came from (SO/26-27/12, 14, 17 …). */
export function saleOrderNote(orderNumbers: readonly string[]): string {
  const uniq = [...new Set(orderNumbers.filter(Boolean))];
  if (!uniq.length) return "";
  const parsed = uniq.map((n) => {
    const m = /^(.*?)(\d+)$/.exec(n);
    return m ? { prefix: m[1], no: Number(m[2]), raw: n } : { prefix: n, no: NaN, raw: n };
  });
  parsed.sort((a, b) => a.prefix.localeCompare(b.prefix) || a.no - b.no);
  const parts: string[] = [];
  let lastPrefix: string | null = null;
  for (const p of parsed) {
    if (Number.isFinite(p.no) && p.prefix === lastPrefix) parts.push(String(p.no));
    else parts.push(p.raw);
    lastPrefix = Number.isFinite(p.no) ? p.prefix : null;
  }
  return `From Sale Orders ${parts.join(", ")}`;
}

export type SupplierContact = {
  id: string;
  supplier_name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  gst_number?: string | null;
};

/** state.orderData for Purchase Order Entry (same shape the Reorder List sends). */
export function buildPurchaseOrderState(
  draft: PoDraftSupplier,
  supplier: SupplierContact | null,
  orderDate: string,
) {
  const lines = draft.lines.filter((l) => l.qty > 0);
  return {
    order_date: orderDate,
    supplier_id: draft.supplierId ?? "",
    supplier_name: supplier?.supplier_name ?? draft.supplierName ?? "",
    supplier_phone: supplier?.phone ?? null,
    supplier_email: supplier?.email ?? null,
    supplier_address: supplier?.address ?? null,
    supplier_gst: supplier?.gst_number ?? null,
    notes: saleOrderNote(lines.flatMap((l) => l.orderNumbers)),
    purchase_order_items: lines.map((l) => ({
      product_id: l.productId,
      variant_id: l.variantId,
      product_name: l.productName,
      size: l.size,
      barcode: l.barcode,
      order_qty: l.qty,
      unit_price: l.rate,
      gst_percent: l.gstPercent,
      line_total: round2(l.qty * l.rate),
      hsn_code: l.hsnCode,
      color: l.color,
    })),
  };
}

/** Whole days between an ISO day and today (IST day passed in). */
export function daysOld(isoDay: string | null, todayIso: string): number | null {
  if (!isoDay) return null;
  const a = Date.parse(`${isoDay.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${todayIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}
