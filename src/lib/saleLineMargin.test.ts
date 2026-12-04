import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = { purchase_items: [], product_variants: [] };
const calls: string[] = [];

vi.mock("@/integrations/supabase/client", () => {
  const query = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    const q = {
      select: () => q,
      in: (col: string, ids: string[]) => {
        calls.push(`${table}.in(${col}, ${ids.length})`);
        filters.push((r) => ids.includes(String(r[col])));
        return q;
      },
      is: () => q,
      eq: () => q,
      order: () => q,
      range: async () => ({ data: tables[table].filter((r) => filters.every((f) => f(r))), error: null }),
    };
    return q;
  };
  return { supabase: { from: (t: string) => query(t) } };
});

import { fetchSaleLinesCost, saleLineMargin } from "./saleLineLandingCost";

const bill = (id: string, date: string) => ({
  software_bill_no: id, supplier_name: "SUP", bill_date: date, created_at: `${date}T10:00:00Z`,
  gross_amount: 1000, discount_amount: 0, other_charges: 0, round_off: 0, is_dc_purchase: false, is_cancelled: false,
});

describe("saleLineMargin (Sale Bill Margin column)", () => {
  it("line total less purchase cost with GST of its quantity, % of the line total", () => {
    const cost = { source: "purchase" as const, billNo: "P1", supplierName: "", billDate: null, purchaseRate: 1000, landingWithoutGst: 1000, landingWithGst: 1180 };
    expect(saleLineMargin({ lineTotal: 2650, units: 1, cost, purchaseGstPercent: 18 })).toEqual({ costEachWithGst: 1180, amount: 1470, percent: 55.5 });
    expect(saleLineMargin({ lineTotal: 2000, units: 2, cost, purchaseGstPercent: 18 })).toEqual({ costEachWithGst: 1180, amount: -360, percent: -18 });
  });

  it("opening stock: product purchase rate plus its purchase GST; unknown cost shows nothing", () => {
    expect(saleLineMargin({ lineTotal: 1500, units: 1, cost: { source: "product", purchaseRate: 1000 }, purchaseGstPercent: 5 })).toEqual({
      costEachWithGst: 1050, amount: 450, percent: 30,
    });
    expect(saleLineMargin({ lineTotal: 1500, units: 1, cost: { source: "none" }, purchaseGstPercent: 5 })).toBeNull();
    expect(saleLineMargin({ lineTotal: 1500, units: 1, cost: undefined, purchaseGstPercent: 5 })).toBeNull();
    expect(saleLineMargin({ lineTotal: 0, units: 1, cost: { source: "product", purchaseRate: 100 }, purchaseGstPercent: 0 })?.percent).toBeNull();
  });
});

describe("fetchSaleLinesCost", () => {
  beforeEach(() => {
    calls.length = 0;
    tables.purchase_items = [
      // v1 bought twice: the later bill wins.
      { id: "a", sku_id: "v1", bill_id: "b1", pur_price: 900, qty: 1, line_total: 900, gst_per: 18, created_at: "2026-10-01T10:00:00Z", purchase_bills: bill("P1", "2026-10-01") },
      { id: "b", sku_id: "v1", bill_id: "b2", pur_price: 1000, qty: 1, line_total: 1000, gst_per: 18, created_at: "2026-11-01T10:00:00Z", purchase_bills: bill("P2", "2026-11-01") },
      // v3 only on a cancelled bill: falls back to the product rate.
      { id: "c", sku_id: "v3", bill_id: "b3", pur_price: 50, qty: 1, line_total: 50, gst_per: 5, created_at: "2026-11-01T10:00:00Z", purchase_bills: { ...bill("P3", "2026-11-01"), is_cancelled: true } },
    ];
    tables.product_variants = [{ id: "v3", pur_price: 400 }];
  });

  it("finds every line's cost in batched reads, same rules as the ▲ pop-up", async () => {
    const out = await fetchSaleLinesCost("org", ["v1", "v1", "v2", "v3"]);
    expect(out.v1).toMatchObject({ source: "purchase", billNo: "P2", purchaseRate: 1000, landingWithGst: 1180 });
    expect(out.v2).toEqual({ source: "none" });
    expect(out.v3).toEqual({ source: "product", purchaseRate: 400 });
    expect(calls).toEqual(["purchase_items.in(sku_id, 3)", "purchase_items.in(bill_id, 1)", "product_variants.in(id, 2)"]);
  });
});
