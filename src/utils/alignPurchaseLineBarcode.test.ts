import { beforeEach, describe, expect, it, vi } from "vitest";

const inCalls: string[][] = [];
const rows = new Map<string, string>([
  ["a", "111"],
  ["b", "222"],
  ["c", "333"],
]);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      let ids: string[] = [];
      const c: Record<string, unknown> = {};
      const self = () => c;
      c.select = () => self();
      c.eq = () => self();
      c.is = () => self();
      c.in = (_k: string, v: string[]) => {
        ids = v;
        inCalls.push(v);
        return self();
      };
      c.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve({ data: ids.filter((id) => rows.has(id)).map((id) => ({ id, barcode: rows.get(id) })), error: null }).then(
          resolve,
        );
      return c;
    },
  },
}));

import { alignPurchaseBillLinesToStockedBarcodes } from "./alignPurchaseLineBarcode";

describe("alignPurchaseBillLinesToStockedBarcodes with barcodes already read", () => {
  beforeEach(() => {
    inCalls.length = 0;
  });

  const lines = [
    { sku_id: "a", barcode: "111", product_name: "A" },
    { sku_id: "b", barcode: "999", product_name: "B" },
    { sku_id: "c", barcode: "333", product_name: "C" },
  ];

  it("reads only the SKUs it was not given", async () => {
    const plan = await alignPurchaseBillLinesToStockedBarcodes("org-1", lines, new Map([["a", "111"], ["b", "222"]]));
    expect(inCalls).toEqual([["c"]]);
    expect(plan.lines.map((l) => l.barcode)).toEqual(["111", "222", "333"]);
  });

  it("makes no read when every SKU is known", async () => {
    await alignPurchaseBillLinesToStockedBarcodes("org-1", lines, new Map([["a", "111"], ["b", "222"], ["c", "333"]]));
    expect(inCalls).toEqual([]);
  });

  it("reads them all when nothing is given, as before", async () => {
    await alignPurchaseBillLinesToStockedBarcodes("org-1", lines);
    expect(inCalls).toEqual([["a", "b", "c"]]);
  });
});
