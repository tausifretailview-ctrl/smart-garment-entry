import { describe, expect, it } from "vitest";
import { isMissingEditOrderFunction, salesmanOrderEditBlock, saveSalesmanOrderEdit } from "./salesmanOrderEdit";

const me = { userId: "u-salesman", isManager: false, hasRight: true };
const pending = { status: "pending", created_by: "u-salesman", acceptance_status: null, customer_accepted: false };

describe("Field Sales: can this order still be edited", () => {
  it("the salesman's own pending order, nothing delivered: yes", () => {
    expect(salesmanOrderEditBlock(pending, [{ fulfilled_qty: 0 }], me)).toBeNull();
    expect(salesmanOrderEditBlock({ ...pending, acceptance_status: "hold" }, [], me)).toBeNull();
  });

  it("accepted, rejected, confirmed / billed, part delivered: no, with the reason", () => {
    expect(salesmanOrderEditBlock({ ...pending, acceptance_status: "accepted" }, [], me)).toMatch(/accepted/);
    expect(salesmanOrderEditBlock({ ...pending, customer_accepted: true }, [], me)).toMatch(/accepted/);
    expect(salesmanOrderEditBlock({ ...pending, acceptance_status: "rejected" }, [], me)).toMatch(/rejected/);
    expect(salesmanOrderEditBlock({ ...pending, status: "invoiced" }, [], me)).toBe("This order is invoiced.");
    expect(salesmanOrderEditBlock({ ...pending, status: "confirmed" }, [], me)).toBe("This order is confirmed.");
    expect(salesmanOrderEditBlock(pending, [{ fulfilled_qty: 2 }], me)).toMatch(/delivered or billed/);
    expect(salesmanOrderEditBlock({ ...pending, deleted_at: "2026-12-01" }, [], me)).toMatch(/deleted/);
  });

  it("another salesman's order, or the right switched off: no; admin / manager: any pending order", () => {
    expect(salesmanOrderEditBlock({ ...pending, created_by: "u-other" }, [], me)).toMatch(/Only the salesman/);
    expect(salesmanOrderEditBlock(pending, [], { ...me, hasRight: false })).toMatch(/switched off/);
    expect(salesmanOrderEditBlock({ ...pending, created_by: "u-other" }, [], { userId: "u-owner", isManager: true, hasRight: false })).toBeNull();
  });
});

describe("Field Sales: saving an edited order", () => {
  const header = { gross_amount: 900, discount_amount: 0, gst_amount: 43, net_amount: 900, notes: "" };
  const line = {
    product_id: "p1", variant_id: "v1", product_name: "SHIRT", size: "M", color: "RED", barcode: null,
    order_qty: 3, unit_price: 300, mrp: 300, discount_percent: 0, gst_percent: 5, line_total: 900,
  };

  it("one call with the order, totals and lines", async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const db = { rpc: async (fn: string, args: Record<string, unknown>) => (calls.push([fn, args]), { data: { success: true }, error: null }) };
    await saveSalesmanOrderEdit(db, "o1", header, [line]);
    expect(calls).toEqual([["salesman_update_sale_order", { p_order_id: "o1", p_header: header, p_lines: [line] }]]);
  });

  it("SQL 110 not run, or the database refuses: a clear message", async () => {
    expect(isMissingEditOrderFunction({ code: "PGRST202" })).toBe(true);
    const missing = { rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }) };
    await expect(saveSalesmanOrderEdit(missing, "o1", header, [line])).rejects.toThrow(/SQL 110/);
    const refused = { rpc: async () => ({ data: null, error: { code: "P0001", message: "The shop has accepted this order: it can no longer be changed." } }) };
    await expect(saveSalesmanOrderEdit(refused, "o1", header, [line])).rejects.toThrow(/accepted/);
  });
});
