import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  finishPendingSalesmanOrder,
  pendingOrderToFinish,
  salesmanOrderCartFingerprint,
  type PendingSalesmanOrder,
  type SalesmanOrderItemRow,
} from "./salesmanOrderCreate";

/** B16: a Field Sales order whose lines failed to save is finished, not made twice. */
const line = (over: Partial<SalesmanOrderItemRow> = {}): SalesmanOrderItemRow => ({
  order_id: "o1",
  product_id: "p1",
  variant_id: "v1",
  product_name: "Kurta",
  size: "M",
  color: "Red",
  barcode: "B1",
  order_qty: 2,
  pending_qty: 2,
  fulfilled_qty: 0,
  unit_price: 500,
  mrp: 600,
  discount_percent: 0,
  gst_percent: 5,
  line_total: 1000,
  hsn_code: null,
  ...over,
});

const header = { gross_amount: 1000, discount_amount: 0, gst_amount: 50, net_amount: 1050, notes: "" };

function fakeDb(opts: { count?: number | null; countError?: unknown; insertError?: unknown; rpc?: unknown } = {}) {
  const log: string[] = [];
  const inserted: unknown[] = [];
  const db = {
    from: vi.fn((table: string) => ({
      select: (_c: string, o: unknown) => {
        log.push(`count ${table} ${JSON.stringify(o)}`);
        const q = {
          eq: (c: string, v: string) => (log.push(`eq ${c}=${v}`), q),
          is: (c: string, _v: null) => (log.push(`is ${c}`), Promise.resolve({ count: opts.count ?? 0, error: opts.countError ?? null })),
        };
        return q;
      },
      delete: () => ({
        eq: (c: string, v: string) => (log.push(`delete ${table} ${c}=${v}`), Promise.resolve({ error: null })),
      }),
      insert: (rows: unknown[]) => {
        log.push(`insert ${table} ${rows.length}`);
        inserted.push(...rows);
        return Promise.resolve({ error: opts.insertError ?? null });
      },
    })),
    rpc: vi.fn((fn: string, args: Record<string, unknown>) => {
      log.push(`rpc ${fn} ${String(args.p_order_id)}`);
      return Promise.resolve(opts.rpc ?? { data: { success: true }, error: null });
    }),
  };
  return { db, log, inserted };
}

describe("salesmanOrderCartFingerprint", () => {
  it("is the same for the same cart in another order and changes with qty or total", () => {
    const a = line({ variant_id: "v1" });
    const b = line({ variant_id: "v2", size: "L" });
    expect(salesmanOrderCartFingerprint([a, b], 1050)).toBe(salesmanOrderCartFingerprint([b, a], 1050));
    expect(salesmanOrderCartFingerprint([a], 1050)).not.toBe(salesmanOrderCartFingerprint([line({ order_qty: 3 })], 1050));
    expect(salesmanOrderCartFingerprint([a], 1050)).not.toBe(salesmanOrderCartFingerprint([a], 1051));
  });
});

describe("pendingOrderToFinish", () => {
  const pending: PendingSalesmanOrder = { id: "o1", orderNumber: "SO/1", customerId: "c1", cartFingerprint: "fp" };
  it("finishes the remembered order for the same customer only", () => {
    expect(pendingOrderToFinish(pending, "c1")).toBe(pending);
    expect(pendingOrderToFinish(pending, "c2")).toBeNull();
    expect(pendingOrderToFinish(null, "c1")).toBeNull();
  });
});

describe("finishPendingSalesmanOrder", () => {
  const items = [line(), line({ variant_id: "v2", size: "L" })];
  const fp = salesmanOrderCartFingerprint(items, header.net_amount);
  const pending: PendingSalesmanOrder = { id: "o1", orderNumber: "SO/1", customerId: "c1", cartFingerprint: fp };

  it("writes nothing when the lines already reached the database", async () => {
    const { db, log } = fakeDb({ count: 2 });
    await expect(finishPendingSalesmanOrder(db, pending, fp, header, items)).resolves.toBe("already_saved");
    expect(log.some((l) => l.startsWith("insert") || l.startsWith("delete"))).toBe(false);
    expect(log).toContain("eq order_id=o1");
  });

  it("writes the lines to the same order when none arrived", async () => {
    const { db, log, inserted } = fakeDb({ count: 0 });
    await expect(finishPendingSalesmanOrder(db, pending, fp, header, items)).resolves.toBe("lines_saved");
    expect(log).toContain("insert sale_order_items 2");
    expect(log.some((l) => l.startsWith("delete"))).toBe(false);
    expect(inserted.every((r) => (r as { order_id: string }).order_id === "o1")).toBe(true);
  });

  it("replaces a part that arrived with the whole cart", async () => {
    const { db, log } = fakeDb({ count: 1 });
    await finishPendingSalesmanOrder(db, pending, fp, header, items);
    expect(log.indexOf("delete sale_order_items order_id=o1")).toBeLessThan(log.indexOf("insert sale_order_items 2"));
  });

  it("saves a cart changed after the error through the edit-order function (lines and totals together)", async () => {
    const { db, log } = fakeDb();
    await expect(
      finishPendingSalesmanOrder(db, pending, "changed", header, items),
    ).resolves.toBe("lines_saved");
    expect(log).toEqual(["rpc salesman_update_sale_order o1"]);
    const args = db.rpc.mock.calls[0][1] as { p_lines: Array<Record<string, unknown>> };
    expect(args.p_lines[0]).not.toHaveProperty("order_id");
    expect(args.p_lines[0]).not.toHaveProperty("pending_qty");
  });

  it("throws when the lines fail again, so the next tap can try once more", async () => {
    const { db } = fakeDb({ count: 0, insertError: { message: "Failed to fetch" } });
    await expect(finishPendingSalesmanOrder(db, pending, fp, header, items)).rejects.toEqual({ message: "Failed to fetch" });
  });
});

describe("SalesmanOrderEntry new order save (source)", () => {
  const src = readFileSync("src/pages/salesman/SalesmanOrderEntry.tsx", "utf8");
  it("remembers the order row before writing its lines and forgets it only after they are in", () => {
    const remember = src.indexOf("pendingOrderRef.current = {");
    const lines = src.indexOf(".insert(buildItems(order.id))");
    const forget = src.indexOf("pendingOrderRef.current = null;\n\n      // Clear draft after successful save");
    expect(remember).toBeGreaterThan(0);
    expect(lines).toBeGreaterThan(remember);
    expect(forget).toBeGreaterThan(lines);
    expect(src).toContain("pendingOrderToFinish(pendingOrderRef.current, selectedCustomer.id)");
  });
});
