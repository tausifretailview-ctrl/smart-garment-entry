import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { saveSaleHeaderAndLines } from "./saveSaleHeaderAndLines";
import { ATOMIC_SALE_ID_PLACEHOLDER } from "@/lib/saveSaleAtomic";

type Call = { op: string; table?: string; arg?: unknown };

function db(opts: { rpcError?: unknown; itemsError?: unknown; cancelError?: unknown }) {
  const calls: Call[] = [];
  const client = {
    rpc: async (name: string, args: { p_items: unknown[] }) => {
      calls.push({ op: `rpc:${name}`, arg: args });
      if (opts.rpcError) return { data: null, error: opts.rpcError };
      return { data: { sale: { id: "s1", sale_number: "DC/1" }, items_inserted: args.p_items.length }, error: null };
    },
    from: (table: string) => ({
      insert: (rows: unknown) => {
        calls.push({ op: "insert", table, arg: rows });
        if (table === "sales") {
          return { select: () => ({ single: async () => ({ data: { id: "s2", sale_number: "DC/2" }, error: null }) }) };
        }
        return Promise.resolve({ error: opts.itemsError ?? null });
      },
      delete: () => ({ eq: async () => (calls.push({ op: "delete", table }), { error: null }) }),
      update: (patch: unknown) => ({
        eq: async () => (calls.push({ op: "update", table, arg: patch }), { error: opts.cancelError ?? null }),
      }),
    }),
  };
  return { client: client as never, calls };
}

const args = (oneStep: boolean) => ({
  organizationId: "org1",
  userId: "u1",
  header: { sale_number: "DC/1", sale_type: "delivery_challan", net_amount: 100, payment_status: "completed" },
  lines: (saleId: string) => [{ sale_id: saleId, product_name: "TENIS", quantity: 1 }],
  oneStep,
});

/** Review B9 / B10: a new bill is never left without its items. */
describe("saveSaleHeaderAndLines", () => {
  it("saves the bill and its lines in one database step", async () => {
    const { client, calls } = db({});
    await expect(saveSaleHeaderAndLines(client, args(true))).resolves.toMatchObject({ id: "s1" });
    expect(calls.map((c) => c.op)).toEqual(["rpc:save_sale_with_items_atomic"]);
    expect((calls[0].arg as { p_items: Array<{ sale_id: string }> }).p_items[0].sale_id).toBe(ATOMIC_SALE_ID_PLACEHOLDER);
  });

  it("a refused one-step save leaves nothing behind (the error is shown)", async () => {
    const { client, calls } = db({ rpcError: { code: "P0001", message: "Insufficient stock" } });
    await expect(saveSaleHeaderAndLines(client, args(true))).rejects.toMatchObject({ message: "Insufficient stock" });
    expect(calls.map((c) => c.op)).toEqual(["rpc:save_sale_with_items_atomic"]);
  });

  it("old steps (function missing): a bill whose lines failed is cancelled again", async () => {
    const { client, calls } = db({ rpcError: { code: "PGRST202", message: "Could not find the function" }, itemsError: { message: "Insufficient stock" } });
    await expect(saveSaleHeaderAndLines(client, args(true))).rejects.toMatchObject({ message: "Insufficient stock" });
    expect(calls.map((c) => `${c.op}${c.table ? `:${c.table}` : ""}`)).toEqual([
      "rpc:save_sale_with_items_atomic",
      "insert:sales",
      "insert:sale_items",
      "delete:sale_items",
      "update:sales",
    ]);
    expect(calls.at(-1)?.arg).toMatchObject({ is_cancelled: true, payment_status: "cancelled" });
  });

  it("one-step save turned off: two steps, lines get the new bill's id", async () => {
    const { client, calls } = db({});
    await expect(saveSaleHeaderAndLines(client, args(false))).resolves.toMatchObject({ id: "s2" });
    expect(calls.map((c) => c.op)).toEqual(["insert", "insert"]);
    expect(calls[1].arg).toEqual([{ sale_id: "s2", product_name: "TENIS", quantity: 1 }]);
  });

  it("says so when the empty bill could not be cancelled", async () => {
    const { client } = db({ rpcError: { code: "PGRST202", message: "missing" }, itemsError: { message: "x" }, cancelError: { message: "denied" } });
    await expect(saveSaleHeaderAndLines(client, args(true))).rejects.toThrow(/DC\/2 was saved without its items/);
  });

  it("POS Delivery Challan and Sale Order convert use it", () => {
    expect(readFileSync("src/hooks/usePosDeliveryChallan.ts", "utf8")).toContain("await saveSaleHeaderAndLines(supabase, {");
    const so = readFileSync("src/pages/SaleOrderDashboard.tsx", "utf8");
    expect(so).toContain("await saveSaleHeaderAndLines(supabase, {");
    // Quantities are taken on the order before the bill, and given back if the bill fails.
    expect(so.indexOf("await claimSaleOrderLines(supabase, plan.claims);")).toBeLessThan(so.indexOf("await saveSaleHeaderAndLines(supabase, {"));
    expect(so).toContain("releaseSaleOrderLines(supabase, claims)");
  });
});
