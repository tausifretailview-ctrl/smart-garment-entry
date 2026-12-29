import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assignSameBillReturnsToCustomer, linkSameBillReturnsToSale } from "./assignSameBillReturnsToCustomer";

function fakeClient() {
  const calls: Array<[string, unknown[]]> = [];
  const chain: Record<string, (...a: unknown[]) => unknown> = {};
  for (const m of ["update", "eq", "in", "is"]) {
    chain[m] = (...a: unknown[]) => {
      calls.push([m, a]);
      return chain;
    };
  }
  (chain as { then?: unknown }).then = (resolve: (v: { error: null }) => void) => resolve({ error: null });
  const client = {
    from: (t: string) => {
      calls.push(["from", [t]]);
      return chain;
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

describe("assignSameBillReturnsToCustomer", () => {
  it("moves this bill's unlinked exchange returns onto the bill customer, whoever they were saved under", async () => {
    const { client, calls } = fakeClient();
    await assignSameBillReturnsToCustomer(client, {
      organizationId: "org",
      customerId: "ziba",
      customerName: "ZIBA",
      returnIds: ["sr25", "sr25"],
    });
    expect(calls).toEqual([
      ["from", ["sale_returns"]],
      ["update", [{ customer_id: "ziba", customer_name: "ZIBA" }]],
      ["eq", ["organization_id", "org"]],
      ["in", ["id", ["sr25"]]],
      ["eq", ["refund_type", "exchange"]],
      ["is", ["linked_sale_id", null]],
      ["is", ["deleted_at", null]],
    ]);
  });

  it("does nothing for a walk-in bill or when no exchange return was saved", async () => {
    const { client, calls } = fakeClient();
    await assignSameBillReturnsToCustomer(client, { organizationId: "org", customerId: null, customerName: null, returnIds: ["sr25"] });
    await assignSameBillReturnsToCustomer(client, { organizationId: "org", customerId: "ziba", customerName: "ZIBA", returnIds: [] });
    expect(calls).toEqual([]);
  });
});

describe("linkSameBillReturnsToSale", () => {
  it("walk-in mobile linked at save: return goes to that customer and is tied to the saved bill", async () => {
    const { client, calls } = fakeClient();
    await linkSameBillReturnsToSale(client, {
      organizationId: "org",
      saleId: "pos141",
      customerId: "mob7798",
      customerName: "Walk-in Customer",
      returnIds: ["sr5"],
    });
    expect(calls.slice(-8)).toEqual([
      ["from", ["sale_returns"]],
      ["update", [{ linked_sale_id: "pos141", credit_available_balance: 0 }]],
      ["eq", ["organization_id", "org"]],
      ["in", ["id", ["sr5"]]],
      ["eq", ["refund_type", "exchange"]],
      ["eq", ["credit_status", "adjusted"]],
      ["is", ["linked_sale_id", null]],
      ["is", ["deleted_at", null]],
    ]);
    expect(calls[1]).toEqual(["update", [{ customer_id: "mob7798", customer_name: "Walk-in Customer" }]]);
  });

  it("plain walk-in (no customer): only ties the return to the bill", async () => {
    const { client, calls } = fakeClient();
    await linkSameBillReturnsToSale(client, { organizationId: "org", saleId: "s1", customerId: null, customerName: null, returnIds: ["sr5"] });
    expect(calls[0]).toEqual(["from", ["sale_returns"]]);
    expect(calls[1]).toEqual(["update", [{ linked_sale_id: "s1", credit_available_balance: 0 }]]);
  });
});
