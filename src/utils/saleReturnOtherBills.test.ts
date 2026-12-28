import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchOtherBillsUsingReturns } from "./saleReturnOtherBills";

function client(tables: Record<string, unknown[]>, asked: Record<string, unknown[]> = {}) {
  return {
    from: (table: string) => {
      const q: any = {
        select: () => q,
        eq: () => q,
        is: () => q,
        in: (_c: string, ids: unknown[]) => ((asked[table] = ids), q),
        order: () => q,
        range: () => q,
        then: (ok: (v: unknown) => unknown) => ok({ data: tables[table] ?? [], error: null }),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}
const params = { organizationId: "org", saleId: "bill-1", returnIds: ["r1"] };

describe("fetchOtherBillsUsingReturns", () => {
  it("names other bills holding the same return's credit, not the bill being deleted", async () => {
    const asked: Record<string, unknown[]> = {};
    const c = client(
      {
        sale_returns: [{ credit_note_id: "cn1" }],
        voucher_entries: [{ reference_id: "bill-1" }, { reference_id: "bill-2" }],
        sales: [{ sale_number: "POS/26-27/9" }],
      },
      asked,
    );
    await expect(fetchOtherBillsUsingReturns(c, params)).resolves.toEqual(["POS/26-27/9"]);
    expect(asked.sales).toEqual(["bill-2"]);
  });

  it("is empty when only this bill uses the credit, or the return has no credit note", async () => {
    await expect(
      fetchOtherBillsUsingReturns(
        client({ sale_returns: [{ credit_note_id: "cn1" }], voucher_entries: [{ reference_id: "bill-1" }] }),
        params,
      ),
    ).resolves.toEqual([]);
    await expect(
      fetchOtherBillsUsingReturns(client({ sale_returns: [{ credit_note_id: null }] }), params),
    ).resolves.toEqual([]);
  });
});
