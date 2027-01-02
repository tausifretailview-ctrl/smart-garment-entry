import { describe, expect, it } from "vitest";
import {
  EMPTY_PENDING_FILTERS,
  buildPoDrafts,
  buildPurchaseOrderState,
  daysOld,
  fetchPendingOrderLines,
  filterPendingLines,
  groupByCustomer,
  groupByOrder,
  groupByProduct,
  moveToSupplier,
  needToBuy,
  normalizePendingLine,
  pendingTotals,
  saleOrderNote,
  shortItemKeySet,
  type PendingOrderLine,
} from "./pendingOrderItems";

function line(p: Partial<PendingOrderLine>): PendingOrderLine {
  return normalizePendingLine({
    line_id: Math.random().toString(36).slice(2),
    order_id: "o1",
    order_number: "SO/26-27/1",
    order_date: "2026-12-20T10:00:00+05:30",
    customer_id: "c1",
    customer_name: "RAJ TRADERS",
    order_status: "pending",
    product_id: "p1",
    variant_id: "v8",
    product_name: "CAMPUS NORTH",
    brand: "CAMPUS",
    size: "8",
    color: "BLACK",
    order_qty: 24,
    fulfilled_qty: 0,
    pending_qty: 24,
    unit_price: 899,
    stock_qty: 6,
    on_po_qty: 0,
    supplier_id: "s1",
    supplier_name: "SHREE FOOTWEAR",
    last_pur_price: 560,
    gst_percent: 5,
    hsn_code: "6402",
    ...p,
  } as Record<string, unknown>);
}

describe("pending order items", () => {
  it("need to buy = pending − stock − on PO, never below 0", () => {
    expect(needToBuy(30, 6, 12)).toBe(12);
    expect(needToBuy(8, 10, 0)).toBe(0);
    expect(needToBuy(10, -4, 0)).toBe(10); // negative stock counts as none
  });

  it("product wise sums one size across customers and uses its stock once", () => {
    const rows = [
      line({ order_id: "o1", order_number: "SO/26-27/17", pending_qty: 24, on_po_qty: 12 }),
      line({ order_id: "o2", order_number: "SO/26-27/21", customer_id: "c2", customer_name: "YD SALES", pending_qty: 6, on_po_qty: 12 }),
      line({ variant_id: "v9", size: "9", stock_qty: 0, pending_qty: 24 }),
    ];
    const groups = groupByProduct(rows);
    const s8 = groups.find((g) => g.size === "8")!;
    expect(s8.pendingQty).toBe(30);
    expect(s8.stockQty).toBe(6);
    expect(s8.needQty).toBe(12);
    expect(s8.customers.map((c) => c.name)).toEqual(["RAJ TRADERS", "YD SALES"]);
    const t = pendingTotals(rows);
    expect(t.orders).toBe(2);
    expect(t.pendingQty).toBe(54);
    expect(t.shortQty).toBe(24 + 24); // size 8: 30−6, size 9: 24
    expect(t.onPoQty).toBe(12);
    expect(t.needQty).toBe(12 + 24);
  });

  it("customer wise groups orders and the oldest date", () => {
    const rows = [
      line({ order_id: "o1", order_date: "2026-12-19" }),
      line({ order_id: "o3", order_date: "2026-12-05", variant_id: "v9", size: "9" }),
      line({ customer_id: "c2", customer_name: "SHOE PLAZA", order_id: "o9" }),
    ];
    const g = groupByCustomer(rows);
    const raj = g.find((x) => x.customerName === "RAJ TRADERS")!;
    expect(raj.orderIds).toEqual(["o1", "o3"]);
    expect(raj.oldestDate).toBe("2026-12-05");
    expect(raj.pendingQty).toBe(48);
    expect(raj.value).toBe(48 * 899);
  });

  it("groups pending items per sale order like a bill, newest order first", () => {
    const rows = [
      line({ order_id: "o1", order_number: "SO/26-27/9", order_date: "2026-12-19", pending_qty: 24, fulfilled_qty: 0, order_qty: 24 }),
      line({ order_id: "o3", order_number: "SO/26-27/12", order_date: "2026-12-21", variant_id: "v9", size: "9", order_status: "partial", order_qty: 10, fulfilled_qty: 4, pending_qty: 6, stock_qty: 0 }),
      line({ order_id: "o1", order_number: "SO/26-27/9", order_date: "2026-12-19", variant_id: "v10", size: "10", pending_qty: 2, order_qty: 2, stock_qty: 0, on_po_qty: 1 }),
    ];
    const g = groupByOrder(rows);
    expect(g.map((x) => x.orderNumber)).toEqual(["SO/26-27/12", "SO/26-27/9"]);
    const o1 = g[1];
    expect(o1.lines.map((l) => l.size)).toEqual(["8", "10"]);
    expect(o1.pendingQty).toBe(26);
    expect(o1.shortQty).toBe(18 + 2);
    expect(o1.onPoQty).toBe(1);
    expect(o1.value).toBe(26 * 899);
    expect(g[0].status).toBe("partial");
    expect(g[0].billedQty).toBe(4);
  });

  it("only short uses the item's total pending against stock", () => {
    // Each line alone fits in stock 10, together they do not.
    const rows = [line({ pending_qty: 6, stock_qty: 10 }), line({ pending_qty: 6, stock_qty: 10, order_id: "o2" }), line({ variant_id: "x", pending_qty: 1, stock_qty: 5 })];
    const short = shortItemKeySet(rows);
    const out = filterPendingLines(rows, { ...EMPTY_PENDING_FILTERS, onlyShort: true }, undefined, short);
    expect(out).toHaveLength(2);
  });

  it("search and status filters", () => {
    const rows = [line({ barcode: "8901234" }), line({ order_status: "partial", product_name: "AIR MAX" }), line({ acceptance_status: "hold" })];
    expect(filterPendingLines(rows, { ...EMPTY_PENDING_FILTERS, search: "8901" })).toHaveLength(1);
    expect(filterPendingLines(rows, { ...EMPTY_PENDING_FILTERS, status: "partial" })[0].product_name).toBe("AIR MAX");
    expect(filterPendingLines(rows, { ...EMPTY_PENDING_FILTERS, status: "hold" })).toHaveLength(1);
  });

  it("purchase order drafts: one per supplier, no supplier last, move and merge", () => {
    const groups = groupByProduct([
      line({ pending_qty: 30, on_po_qty: 12 }),
      line({ variant_id: "a8", product_name: "AIR MAX", supplier_id: "s2", supplier_name: "NIKE", stock_qty: 0, pending_qty: 9, last_pur_price: 1480 }),
      line({ variant_id: "o7", product_name: "ORTHO", supplier_id: null, supplier_name: "", stock_qty: 4, pending_qty: 10 }),
    ]);
    let drafts = buildPoDrafts(groups);
    expect(drafts.map((d) => d.supplierName)).toEqual(["NIKE", "SHREE FOOTWEAR", ""]);
    expect(drafts[1].lines[0].qty).toBe(12);
    drafts = moveToSupplier(drafts, "none", null, { id: "s1", name: "SHREE FOOTWEAR" });
    expect(drafts).toHaveLength(2);
    expect(drafts.find((d) => d.supplierId === "s1")!.lines.map((l) => l.productName)).toEqual(["CAMPUS NORTH", "ORTHO"]);
    drafts = moveToSupplier(drafts, "s:s2", "v:a8", { id: "s1", name: "SHREE FOOTWEAR" });
    expect(drafts).toHaveLength(1);
  });

  it("builds the Purchase Order Entry state like the Reorder List", () => {
    const [d] = buildPoDrafts(groupByProduct([line({ pending_qty: 30, order_number: "SO/26-27/17" }), line({ variant_id: "v9", size: "9", stock_qty: 0, order_number: "SO/26-27/21" })]));
    const state = buildPurchaseOrderState(d, { id: "s1", supplier_name: "SHREE FOOTWEAR", phone: "98" }, "2026-12-25");
    expect(state.supplier_id).toBe("s1");
    expect(state.supplier_phone).toBe("98");
    expect(state.notes).toBe("From Sale Orders SO/26-27/17, 21");
    expect(state.purchase_order_items).toHaveLength(2);
    expect(state.purchase_order_items[0]).toMatchObject({ variant_id: "v8", order_qty: 24, unit_price: 560, line_total: 13440, hsn_code: "6402" });
  });

  it("sale order note keeps numbers short", () => {
    expect(saleOrderNote(["SO/26-27/20", "SO/26-27/12", "SO/26-27/12", "SO/26-27/9"])).toBe("From Sale Orders SO/26-27/9, 12, 20");
    expect(saleOrderNote([])).toBe("");
  });

  it("days old and missing SQL", async () => {
    expect(daysOld("2026-12-05", "2026-12-25")).toBe(20);
    expect(daysOld(null, "2026-12-25")).toBeNull();
    const missing = await fetchPendingOrderLines(
      { rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.get_pending_sale_order_items" } }) },
      "org",
    );
    expect(missing).toBeNull();
  });
});
