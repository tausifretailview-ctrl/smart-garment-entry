import { describe, expect, it } from "vitest";
import { mergedIntoNote, planSaleOrderMerge, type MergeOrderRow } from "./saleOrderMergeOrders";

const o = (id: string, date: string, extra: Partial<MergeOrderRow> = {}): MergeOrderRow => ({
  id,
  order_number: `SO/26-27/${id}`,
  order_date: date,
  customer_id: "c1",
  customer_name: "BALAJI FOOTWEAR",
  status: "pending",
  tax_type: "inclusive",
  gross_amount: 100,
  discount_amount: 10,
  gst_amount: 5,
  flat_discount_amount: 0,
  flat_discount_percent: 0,
  round_off: 0.1,
  net_amount: 95.1,
  notes: null,
  ...extra,
});

describe("Merge 2-3 sale orders into one sale order", () => {
  it("keeps the oldest order and adds up the amounts", () => {
    const res = planSaleOrderMerge([o("27", "2026-12-14"), o("23", "2026-12-10", { notes: "urgent" }), o("26", "2026-12-12")]);
    if (!res.ok) throw new Error(res.message);
    expect(res.plan.keep.id).toBe("23");
    expect(res.plan.others.map((x) => x.id)).toEqual(["26", "27"]);
    expect(res.plan.keepUpdate).toMatchObject({
      gross_amount: 300,
      discount_amount: 30,
      gst_amount: 15,
      round_off: 0.3,
      net_amount: 285.3,
      status: "pending",
      notes: "urgent\nMerged from SO/26-27/26, SO/26-27/27",
    });
  });
  it("is part done when one order already had a delivery", () => {
    const res = planSaleOrderMerge([o("1", "2026-12-01"), o("2", "2026-12-02", { status: "partial" })]);
    expect(res.ok && res.plan.keepUpdate.status).toBe("partial");
  });
  it("keeps a flat discount % only when every order had the same", () => {
    const same = planSaleOrderMerge([o("1", "2026-12-01", { flat_discount_percent: 5 }), o("2", "2026-12-02", { flat_discount_percent: 5 })]);
    const diff = planSaleOrderMerge([o("1", "2026-12-01", { flat_discount_percent: 5 }), o("2", "2026-12-02")]);
    expect(same.ok && same.plan.keepUpdate.flat_discount_percent).toBe(5);
    expect(diff.ok && diff.plan.keepUpdate.flat_discount_percent).toBe(0);
  });
  it("refuses other customers or closed orders", () => {
    expect(planSaleOrderMerge([o("1", "2026-12-01"), o("2", "2026-12-02", { customer_id: "c2" })]).ok).toBe(false);
    expect(planSaleOrderMerge([o("1", "2026-12-01"), o("2", "2026-12-02", { status: "invoiced" })]).ok).toBe(false);
  });
  it("notes the merged-away order", () => {
    expect(mergedIntoNote("SO/26-27/23")).toBe("Merged into SO/26-27/23");
  });
});
