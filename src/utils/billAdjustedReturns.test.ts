import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addSameBillReturnToSr, fetchBillAdjustedReturns } from "./billAdjustedReturns";

function fakeClient(tables: Record<string, unknown[]>) {
  const calls: Array<[string, string, unknown[]]> = [];
  const client = {
    from: (t: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "or", "order", "in", "range"]) {
        chain[m] = (...a: unknown[]) => {
          calls.push([t, m, a]);
          return chain;
        };
      }
      chain.then = (resolve: (v: { data: unknown[]; error: null }) => void) =>
        resolve({ data: tables[t] || [], error: null });
      return chain;
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

describe("fetchBillAdjustedReturns", () => {
  it("lists returns linked to the bill and this bill's unlinked exchange returns, with their items", async () => {
    const { client, calls } = fakeClient({
      sale_returns: [
        { id: "sr1", return_number: "SR/26-27/466", return_date: "2026-12-25", net_amount: 500, refund_type: "exchange" },
        { id: "sr2", return_number: "SR/26-27/470", return_date: "2026-12-26", net_amount: "299.5", refund_type: "exchange" },
      ],
      sale_return_items: [
        { id: "i1", return_id: "sr1", product_name: "SHIRT", size: "L", barcode: "100", quantity: 1, unit_price: 500, line_total: 500 },
        { id: "i2", return_id: "sr2", product_name: "TOP", size: "M", barcode: null, quantity: 1, unit_price: 299.5, line_total: 299.5 },
      ],
    });
    const list = await fetchBillAdjustedReturns(client, { organizationId: "org", saleId: "sale1", returnIds: ["sr2", "sr2"] });
    expect(calls).toContainEqual(["sale_returns", "or", ["linked_sale_id.eq.sale1,id.in.(sr2)"]]);
    expect(calls).toContainEqual(["sale_returns", "is", ["deleted_at", null]]);
    expect(list).toEqual([
      {
        id: "sr1",
        returnNumber: "SR/26-27/466",
        returnDate: "2026-12-25",
        netAmount: 500,
        refundType: "exchange",
        lines: [{ productName: "SHIRT", size: "L", barcode: "100", quantity: 1, unitPrice: 500, lineTotal: 500 }],
      },
      {
        id: "sr2",
        returnNumber: "SR/26-27/470",
        returnDate: "2026-12-26",
        netAmount: 299.5,
        refundType: "exchange",
        lines: [{ productName: "TOP", size: "M", barcode: null, quantity: 1, unitPrice: 299.5, lineTotal: 299.5 }],
      },
    ]);
  });

  it("reads nothing for a new bill with no returns", async () => {
    const { client, calls } = fakeClient({});
    expect(await fetchBillAdjustedReturns(client, { organizationId: "org", saleId: null, returnIds: [] })).toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe("addSameBillReturnToSr", () => {
  it("adds a new return to the S/R loaded with the bill (edit)", () => {
    expect(
      addSameBillReturnToSr({ currentSaleReturnAdjust: 500, currentSameBillReturnGross: 0, newReturnAmount: 299.5 }),
    ).toEqual({ saleReturnAdjust: 799.5, sameBillReturnGross: 799.5 });
  });

  it("a second exchange on the same bill keeps the first", () => {
    expect(
      addSameBillReturnToSr({ currentSaleReturnAdjust: 1000, currentSameBillReturnGross: 1000, newReturnAmount: 400 }),
    ).toEqual({ saleReturnAdjust: 1400, sameBillReturnGross: 1400 });
  });

  it("first return on a bill with no S/R is just that return", () => {
    expect(
      addSameBillReturnToSr({ currentSaleReturnAdjust: 0, currentSameBillReturnGross: 0, newReturnAmount: 1565 }),
    ).toEqual({ saleReturnAdjust: 1565, sameBillReturnGross: 1565 });
  });
});
