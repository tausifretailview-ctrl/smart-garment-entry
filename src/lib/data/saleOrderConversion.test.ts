import { describe, expect, it } from "vitest";
import {
  billLinksFromClaims,
  claimSaleOrderLines,
  linkBillToOrderLines,
  planSaleOrderConversion,
  releaseSaleOrderLines,
  shareStockAcrossLines,
  type OrderLineClaim,
} from "./saleOrderConversion";

/** A sale_order_items table in memory; update applies only while pending_qty matches. */
function table(rows: Array<{ id: string; pending_qty: number; fulfilled_qty: number }>, failOn?: string) {
  const data = new Map(rows.map((r) => [r.id, { ...r }]));
  const client = {
    from: () => ({
      update: (values: { pending_qty: number; fulfilled_qty: number }) => {
        const where: Record<string, unknown> = {};
        const chain = {
          eq: (k: string, v: unknown) => ((where[k] = v), chain),
          select: async () => {
            const row = data.get(String(where.id));
            if (failOn && where.id === failOn) return { data: null, error: { message: "network" } };
            if (!row || row.pending_qty !== where.pending_qty) return { data: [], error: null };
            Object.assign(row, values);
            return { data: [{ id: row.id }], error: null };
          },
        };
        return chain;
      },
    }),
  };
  return { client: client as never, data };
}

const lines = [
  { id: "l1", order_qty: 10, pending_qty: 6, fulfilled_qty: 4 },
  { id: "l2", order_qty: 5, pending_qty: 5, fulfilled_qty: 0 },
];

describe("Sale Order → Convert to Sale Bill (review B9)", () => {
  it("plans from the order as it is now", () => {
    const plan = planSaleOrderConversion({ status: "partial" }, lines, [{ id: "l1", convert_qty: 6 }]);
    expect(plan).toEqual({
      ok: true,
      newStatus: "partial",
      claims: [{ id: "l1", fromPending: 6, fromFulfilled: 4, pending_qty: 0, fulfilled_qty: 10 }],
    });
    const all = planSaleOrderConversion({ status: "pending" }, lines, [
      { id: "l1", convert_qty: 6 },
      { id: "l2", convert_qty: 5 },
    ]);
    expect(all.ok && all.newStatus).toBe("confirmed");
  });

  it("stops when the order was converted, closed or deleted on another screen", () => {
    for (const order of [{ status: "confirmed" }, { status: "invoiced" }, { status: "pending", deleted_at: "x" }, null]) {
      const plan = planSaleOrderConversion(order, lines, [{ id: "l1", convert_qty: 1 }]);
      expect(plan.ok).toBe(false);
    }
  });

  it("stops when a line has less pending now than the dialog showed", () => {
    const plan = planSaleOrderConversion({ status: "partial" }, lines, [{ id: "l1", convert_qty: 7 }]);
    expect(plan).toMatchObject({ ok: false, message: expect.stringMatching(/changed on another screen/) });
    expect(planSaleOrderConversion({ status: "partial" }, lines, [{ id: "gone", convert_qty: 1 }]).ok).toBe(false);
  });

  it("takes the quantities only while nobody else did, and gives them back on failure", async () => {
    const plan = planSaleOrderConversion({ status: "pending" }, lines, [
      { id: "l1", convert_qty: 2 },
      { id: "l2", convert_qty: 5 },
    ]);
    if (plan.ok === false) throw new Error(plan.message);
    const t = table([
      { id: "l1", pending_qty: 6, fulfilled_qty: 4 },
      { id: "l2", pending_qty: 5, fulfilled_qty: 0 },
    ]);
    await claimSaleOrderLines(t.client, plan.claims);
    expect(t.data.get("l1")).toMatchObject({ pending_qty: 4, fulfilled_qty: 6 });
    expect(t.data.get("l2")).toMatchObject({ pending_qty: 0, fulfilled_qty: 5 });

    // The bill failed: everything goes back exactly as it was.
    await expect(releaseSaleOrderLines(t.client, plan.claims)).resolves.toBe(true);
    expect(t.data.get("l1")).toMatchObject({ pending_qty: 6, fulfilled_qty: 4 });
    expect(t.data.get("l2")).toMatchObject({ pending_qty: 5, fulfilled_qty: 0 });
  });

  it("a second screen converting the same lines is stopped, and its first line is given back", async () => {
    const claims: OrderLineClaim[] = [
      { id: "l1", fromPending: 6, fromFulfilled: 4, pending_qty: 0, fulfilled_qty: 10 },
      { id: "l2", fromPending: 5, fromFulfilled: 0, pending_qty: 0, fulfilled_qty: 5 },
    ];
    // The other screen already took l2.
    const t = table([
      { id: "l1", pending_qty: 6, fulfilled_qty: 4 },
      { id: "l2", pending_qty: 0, fulfilled_qty: 5 },
    ]);
    await expect(claimSaleOrderLines(t.client, claims)).rejects.toThrow(/changed on another screen/);
    expect(t.data.get("l1")).toMatchObject({ pending_qty: 6, fulfilled_qty: 4 });
  });

  it("a network error while taking a line gives back what was taken", async () => {
    const claims: OrderLineClaim[] = [
      { id: "l1", fromPending: 6, fromFulfilled: 4, pending_qty: 0, fulfilled_qty: 10 },
      { id: "l2", fromPending: 5, fromFulfilled: 0, pending_qty: 0, fulfilled_qty: 5 },
    ];
    const t = table(
      [
        { id: "l1", pending_qty: 6, fulfilled_qty: 4 },
        { id: "l2", pending_qty: 5, fulfilled_qty: 0 },
      ],
      "l2",
    );
    await expect(claimSaleOrderLines(t.client, claims)).rejects.toMatchObject({ message: "network" });
    expect(t.data.get("l1")).toMatchObject({ pending_qty: 6, fulfilled_qty: 4 });
  });
});

describe("shareStockAcrossLines with Allow Sale Without Stock", () => {
  it("gives every line its full pending qty, even with no stock", () => {
    const lines = [
      { stockKey: "p|white|10", pending_qty: 2, stock_qty: 0 },
      { stockKey: "p|white|10", pending_qty: 3, stock_qty: 0 },
    ];
    expect(shareStockAcrossLines(lines, true).map((l) => [l.convert_qty, l.selected])).toEqual([
      [2, true],
      [3, true],
    ]);
    expect(shareStockAcrossLines(lines).map((l) => l.convert_qty)).toEqual([0, 0]);
  });
});

describe("claimSaleOrderLines on a big order", () => {
  it("takes 300 lines several at a time, and gives all back when one line changed", async () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ id: `b${i}`, order_qty: 3, pending_qty: 3, fulfilled_qty: 0 }));
    const t = table(rows.map(({ id, pending_qty, fulfilled_qty }) => ({ id, pending_qty, fulfilled_qty })));
    const plan = planSaleOrderConversion({ status: "pending" }, rows, rows.map((r) => ({ id: r.id, convert_qty: 3 })));
    if (!plan.ok) throw new Error("plan");
    await claimSaleOrderLines(t.client, plan.claims);
    expect([...t.data.values()].every((r) => r.pending_qty === 0 && r.fulfilled_qty === 3)).toBe(true);

    const t2 = table(rows.map(({ id, pending_qty, fulfilled_qty }) => ({ id, pending_qty, fulfilled_qty })));
    t2.data.get("b150")!.pending_qty = 1; // another screen billed part of this line
    await expect(claimSaleOrderLines(t2.client, plan.claims)).rejects.toThrow(/changed on another screen/);
    expect([...t2.data.values()].filter((r) => r.id !== "b150").every((r) => r.pending_qty === 3 && r.fulfilled_qty === 0)).toBe(true);
  });
});

describe("bill → order line links (SQL 224)", () => {
  const claims = [
    { id: "a", fromPending: 6, fromFulfilled: 4, pending_qty: 0, fulfilled_qty: 10 },
    { id: "b", fromPending: 10, fromFulfilled: 0, pending_qty: 7.5, fulfilled_qty: 2.5 },
    { id: "c", fromPending: 3, fromFulfilled: 0, pending_qty: 3, fulfilled_qty: 0 },
  ];

  it("links carry the qty each line gave to the bill", () => {
    expect(billLinksFromClaims(claims)).toEqual([
      { sale_order_item_id: "a", qty: 6 },
      { sale_order_item_id: "b", qty: 2.5 },
    ]);
  });

  it("saves through the RPC; SQL not run is not an error", async () => {
    const calls: Array<{ fn: string; args: unknown }> = [];
    const ok = { rpc: async (fn: string, args: unknown) => (calls.push({ fn, args }), { data: 2, error: null }) };
    expect(await linkBillToOrderLines(ok as never, "org", "sale1", claims)).toBe("saved");
    expect(calls[0]).toMatchObject({ fn: "link_sale_to_order_lines", args: { p_org_id: "org", p_sale_id: "sale1" } });
    const missing = { rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.link_sale_to_order_lines" } }) };
    expect(await linkBillToOrderLines(missing as never, "org", "sale1", claims)).toBe("no-sql");
    const broken = { rpc: async () => ({ data: null, error: { code: "42501", message: "Not authorized" } }) };
    expect(await linkBillToOrderLines(broken as never, "org", "sale1", claims)).toBe("failed");
  });
});
