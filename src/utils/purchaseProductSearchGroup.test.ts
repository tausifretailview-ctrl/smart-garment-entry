import { describe, expect, it } from "vitest";
import {
  groupPurchaseSearchByProductMaster,
  purchaseGroupMrpFilter,
  purchaseSearchRateLabels,
  purchaseStyleKey,
} from "./purchaseProductSearchGroup";

const shirt = (over: Partial<Parameters<typeof groupPurchaseSearchByProductMaster>[0][0]> = {}) => ({
  id: "v1",
  product_id: "p1",
  product_name: "SHIRT",
  brand: "RLX",
  style: "PUL",
  color: "BK",
  size: "7",
  barcode: "90001001",
  pur_price: 100,
  sale_price: 200,
  ...over,
});

describe("groupPurchaseSearchByProductMaster", () => {
  it("merges barcode/size rows into one product-master row", () => {
    const grouped = groupPurchaseSearchByProductMaster([
      shirt({ id: "a", size: "7", barcode: "111" }),
      shirt({ id: "b", size: "8", barcode: "222" }),
      shirt({ id: "c", size: "9", barcode: "333" }),
    ]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].barcode).toBe("");
    expect(grouped[0].size).toBe("");
    expect(grouped[0].groupedVariantCount).toBe(3);
    expect(grouped[0].product_name).toBe("SHIRT");
  });

  it("keeps size and barcode on a single-SKU (Free Size) row", () => {
    const grouped = groupPurchaseSearchByProductMaster([
      shirt({ id: "fs1", size: "Free", barcode: "90001999" }),
    ]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].size).toBe("Free");
    expect(grouped[0].barcode).toBe("90001999");
    expect(grouped[0].groupedVariantCount).toBe(1);
  });

  it("merges different colours into one master row", () => {
    const grouped = groupPurchaseSearchByProductMaster([
      shirt({ color: "BK", barcode: "1" }),
      shirt({ id: "v2", color: "WH", barcode: "2" }),
    ]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].groupedVariantCount).toBe(2);
    expect(grouped[0].color).toBe("");
  });

  it("keeps different product names separate", () => {
    const grouped = groupPurchaseSearchByProductMaster([
      shirt({ product_name: "SHIRT", barcode: "1" }),
      shirt({ id: "v2", product_name: "SHIRT-TEST", barcode: "2" }),
      shirt({ id: "v3", product_name: "SHIRT-TEST-2", barcode: "3" }),
    ]);
    expect(grouped).toHaveLength(3);
    expect(grouped.map((g) => g.product_name).sort()).toEqual([
      "SHIRT",
      "SHIRT-TEST",
      "SHIRT-TEST-2",
    ]);
  });

  it("splits KS FOOTWEAR BHG73 into two cards when showMrp and MRP tiers differ", () => {
    const grouped = groupPurchaseSearchByProductMaster(
      [
        shirt({
          id: "open-8",
          product_id: "p-open",
          product_name: "BHG73",
          brand: "BHG",
          style: "RLX",
          color: "BK",
          size: "8",
          mrp: 179.5,
          pur_price: 108.88,
          sale_price: 125.65,
        }),
        shirt({
          id: "relaxo-6",
          product_id: "p-relaxo",
          product_name: "BHG73",
          brand: "BHG",
          style: "RLX",
          color: "BK",
          size: "6",
          mrp: 244.5,
          pur_price: 148.33,
          sale_price: 244.5,
        }),
        shirt({
          id: "relaxo-7",
          product_id: "p-relaxo",
          product_name: "BHG73",
          brand: "BHG",
          style: "RLX",
          color: "BK",
          size: "7",
          mrp: 244.5,
          pur_price: 148.33,
          sale_price: 244.5,
        }),
      ],
      { showMrp: true },
    );
    expect(grouped).toHaveLength(2);
    const mrps = grouped.map((g) => g.mrp).sort((a, b) => (a || 0) - (b || 0));
    expect(mrps).toEqual([179.5, 244.5]);
    expect(grouped.every((g) => g.groupedMrpTierCount === 2)).toBe(true);
    const opening = grouped.find((g) => g.mrp === 179.5);
    const relaxo = grouped.find((g) => g.mrp === 244.5);
    expect(opening?.groupedVariantCount).toBe(1);
    expect(relaxo?.groupedVariantCount).toBe(2);
    expect(purchaseGroupMrpFilter(opening!)).toBe(179.5);
    expect(purchaseGroupMrpFilter(relaxo!)).toBe(244.5);
  });

  it("does not split by MRP when showMrp is false even if MRP values differ", () => {
    const grouped = groupPurchaseSearchByProductMaster(
      [
        shirt({ id: "a", mrp: 100, size: "6" }),
        shirt({ id: "b", mrp: 200, size: "7" }),
      ],
      { showMrp: false },
    );
    expect(grouped).toHaveLength(1);
    expect(grouped[0].groupedVariantCount).toBe(2);
    expect(grouped[0].groupedMrpTierCount).toBe(1);
    expect(purchaseGroupMrpFilter(grouped[0])).toBeUndefined();
  });

  it("does not split by MRP when showMrp is omitted (defaults off)", () => {
    const grouped = groupPurchaseSearchByProductMaster([
      shirt({ id: "a", mrp: 100, size: "6" }),
      shirt({ id: "b", mrp: 200, size: "7" }),
    ]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].groupedMrpTierCount).toBe(1);
  });

  it("still collapses same-MRP sizes into one row when showMrp is on", () => {
    const grouped = groupPurchaseSearchByProductMaster(
      [
        shirt({ id: "s6", size: "6", mrp: 244.5, pur_price: 148.33 }),
        shirt({ id: "s7", size: "7", mrp: 244.5, pur_price: 148.33 }),
        shirt({ id: "s8", size: "8", mrp: 244.5, pur_price: 148.33 }),
        shirt({ id: "s10", size: "10", mrp: 244.5, pur_price: 148.33 }),
      ],
      { showMrp: true },
    );
    expect(grouped).toHaveLength(1);
    expect(grouped[0].groupedVariantCount).toBe(4);
    expect(grouped[0].mrp).toBe(244.5);
    expect(grouped[0].groupedMrpTierCount).toBe(1);
    expect(purchaseGroupMrpFilter(grouped[0])).toBeUndefined();
  });

  it("flags salePricesDiffer when collapsed variants have different sale prices", () => {
    const grouped = groupPurchaseSearchByProductMaster([
      shirt({ id: "a", size: "6", sale_price: 200, color: "BK" }),
      shirt({ id: "b", size: "7", sale_price: 250, color: "WH" }),
    ]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].salePricesDiffer).toBe(true);
  });

  it("gives one row per Buy rate inside one MRP tier (Tausif, 31 Dec 2026)", () => {
    const grouped = groupPurchaseSearchByProductMaster(
      [
        shirt({ id: "a", size: "3", mrp: 279.5, pur_price: 160, sale_price: 185 }),
        shirt({ id: "b", size: "9", mrp: 279.5, pur_price: 169.57, sale_price: 195.65 }),
        shirt({ id: "c", size: "7", mrp: 309.5, pur_price: 187.86, sale_price: 216.65 }),
      ],
      { showMrp: true },
    );
    expect(grouped).toHaveLength(3);
    const tiers = grouped.filter((g) => g.mrp === 279.5);
    expect(tiers).toHaveLength(2);
    expect(tiers.map((t) => purchaseSearchRateLabels(t).buy).sort()).toEqual(["₹160.00", "₹169.57"]);
    expect(tiers.every((t) => t.groupedRateTierCount === 2 && t.rateTier)).toBe(true);
  });

  it("PFG07: same sizes bought at Buy 303 and 333 are two rows, each opening only its sizes", async () => {
    const { filterVariantsToTier, purchaseGroupTierFilter } = await import("./purchaseProductSearchGroup");
    const rows = [
      shirt({ id: "a6", size: "6", pur_price: 303, sale_price: 350, mrp: 499.5, size_group_id: "g" }),
      shirt({ id: "a7", size: "7", pur_price: 303, sale_price: 350, mrp: 499.5, size_group_id: "g" }),
      shirt({ id: "b8", size: "8", pur_price: 333, sale_price: 350, mrp: 499.5, size_group_id: "g" }),
    ];
    const grouped = groupPurchaseSearchByProductMaster(rows, { showMrp: true });
    expect(grouped).toHaveLength(2);
    const r333 = grouped.find((g) => g.pur_price === 333)!;
    expect(filterVariantsToTier(rows, purchaseGroupTierFilter(r333)).map((r) => r.id)).toEqual(["b8"]);
  });

  it("gives single-value labels when all rates match", () => {
    const grouped = groupPurchaseSearchByProductMaster([
      shirt({ id: "a", size: "6", mrp: 300 }),
      shirt({ id: "b", size: "7", mrp: 300 }),
    ]);
    expect(purchaseSearchRateLabels(grouped[0])).toEqual({
      mrp: "₹300.00",
      buy: "₹100.00",
      sale: "₹200.00",
    });
  });

  it("does not flag salePricesDiffer when all sale prices match", () => {
    const grouped = groupPurchaseSearchByProductMaster([
      shirt({ id: "a", size: "6", sale_price: 200 }),
      shirt({ id: "b", size: "7", sale_price: 200 }),
    ]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].salePricesDiffer).toBe(false);
  });

  it("collects groupedProductIds across duplicate masters in one style group", () => {
    const grouped = groupPurchaseSearchByProductMaster([
      shirt({ id: "a", product_id: "p1", size: "6", color: "BK" }),
      shirt({ id: "b", product_id: "p2", size: "7", color: "WH" }),
    ]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].groupedProductIds?.sort()).toEqual(["p1", "p2"]);
  });

  it("purchaseStyleKey ignores color", () => {
    expect(
      purchaseStyleKey({ product_name: "SHIRT", brand: "RLX", style: "PUL" }),
    ).toBe(
      purchaseStyleKey({ product_name: " shirt ", brand: "Rlx", style: "pul" }),
    );
  });
});

describe("same size at several rates (Dec 2026: 09 WINE ROOM loaded Sale 520, the shop wanted 580)", () => {
  const wine = (over: Partial<Parameters<typeof groupPurchaseSearchByProductMaster>[0][0]>) =>
    shirt({ product_name: "09 WINE ROOM", brand: "SWISS BEAUTY", style: "MATTE LIPSTICK", color: "", size: "None", mrp: 0, ...over });

  it("one row per rate, newest rate first, each opening only its own sizes", async () => {
    const { filterVariantsToTier, purchaseGroupTierFilter } = await import("./purchaseProductSearchGroup");
    const rows = [
      wine({ id: "old", barcode: "420001", pur_price: 390, sale_price: 520, created_at: "2026-08-01T10:00:00Z" }),
      wine({ id: "new", barcode: "420002", pur_price: 435, sale_price: 580, created_at: "2026-11-20T10:00:00Z" }),
    ];
    const grouped = groupPurchaseSearchByProductMaster(rows);
    expect(grouped).toHaveLength(2);
    expect(grouped[0]).toMatchObject({ id: "new", pur_price: 435, sale_price: 580, rateTier: { pur: 435, sale: 580 }, groupedRateTierCount: 2, groupedVariantCount: 1 });
    expect(grouped[1]).toMatchObject({ id: "old", sale_price: 520, rateTier: { pur: 390, sale: 520 } });
    expect(purchaseSearchRateLabels(grouped[0])).toMatchObject({ buy: "₹435.00", sale: "₹580.00" });
    // Picking the 580 row opens the 580 size only.
    const filter = purchaseGroupTierFilter(grouped[0]);
    expect(filterVariantsToTier(rows, filter).map((r) => r.id)).toEqual(["new"]);
    // A rate that no size has any more: every size (nothing is hidden).
    expect(filterVariantsToTier(rows, { rate: { pur: 1, sale: 2 } })).toHaveLength(2);
  });

  it("last purchase counts as newer than a later-made size; with no dates the higher sale rate leads", () => {
    const grouped = groupPurchaseSearchByProductMaster([
      wine({ id: "a", pur_price: 390, sale_price: 520, created_at: "2026-01-01", last_purchase_date: "2026-12-01" }),
      wine({ id: "b", pur_price: 435, sale_price: 580, created_at: "2026-11-20" }),
    ]);
    expect(grouped.map((g) => g.id)).toEqual(["a", "b"]);
    const undated = groupPurchaseSearchByProductMaster([
      wine({ id: "a", pur_price: 390, sale_price: 520 }),
      wine({ id: "b", pur_price: 435, sale_price: 580 }),
    ]);
    expect(undated.map((g) => g.id)).toEqual(["b", "a"]);
  });

  it("sizes priced by size alone stay one row", async () => {
    const { purchaseGroupTierFilter } = await import("./purchaseProductSearchGroup");
    const grouped = groupPurchaseSearchByProductMaster([
      shirt({ id: "s", size: "S", sale_price: 500 }),
      shirt({ id: "xl", size: "XL", sale_price: 550 }),
    ]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].rateTier).toBeUndefined();
    expect(purchaseGroupTierFilter(grouped[0])).toBeUndefined();
  });
});

describe("size groups and colours in purchase search (Dec 2026: JINDAL skipper Canvas)", () => {
  const kids = [
    shirt({ id: "k1", product_id: "pk", size: "2", size_group_id: "g25", size_group_name: "KIDS 2-5", color: "BLACK", pur_price: 334 }),
    shirt({ id: "k2", product_id: "pk", size: "5", size_group_id: "g25", size_group_name: "KIDS 2-5", color: "BLACK", pur_price: 334 }),
    shirt({ id: "b1", product_id: "pb", size: "13", size_group_id: "g113", size_group_name: "KIDS 1-13", color: "BLACK", pur_price: 286 }),
    shirt({ id: "b2", product_id: "pb", size: "2", size_group_id: "g113", size_group_name: "KIDS 1-13", color: "BLACK", pur_price: 286 }),
  ];

  it("keeps one row per article and lists its size groups", () => {
    const grouped = groupPurchaseSearchByProductMaster(kids);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].groupedProductIds).toEqual(["pk", "pb"]);
    expect(grouped[0].size_group_names).toEqual(["KIDS 1-13", "KIDS 2-5"]);
    expect(grouped[0].colors).toEqual(["BLACK"]);
  });

  it("the same size in two size groups is not split as two rates", () => {
    const grouped = groupPurchaseSearchByProductMaster(kids);
    expect(grouped[0].groupedRateTierCount).toBeUndefined();
  });

  it("a row with several colours lists every colour", () => {
    const grouped = groupPurchaseSearchByProductMaster([
      shirt({ id: "a", color: "WHITE", size: "7" }),
      shirt({ id: "b", color: "black", size: "8" }),
      shirt({ id: "c", color: "BLACK", size: "9" }),
    ]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].colors).toEqual(["black", "WHITE"]);
  });

  it("size range is smallest to largest size the row has", () => {
    const grouped = groupPurchaseSearchByProductMaster([
      shirt({ id: "a", size: "7", size_range: "7-6" }),
      shirt({ id: "b", size: "10", size_range: "7-6" }),
      shirt({ id: "c", size: "6", size_range: "7-6" }),
    ]);
    expect(grouped[0].size_range).toBe("6-10");
  });
});
