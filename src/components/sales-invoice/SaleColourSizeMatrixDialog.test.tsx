/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { buildMatrixLayout, cellKey } from "@/components/purchase/PurchaseColourSizeMatrixDialog";
import { SaleColourSizeMatrixDialog, buildSaleMatrixItems, saleMatrixGroupMrps, saleMatrixGroupRate, saleMatrixLineRate, saleMatrixLines, saleMatrixMrpRate, saleMatrixMrpRateKey } from "./SaleColourSizeMatrixDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

const v = (id: string, size: string, color: string, g: string, price: number, stock: number) => ({
  id, size, color, size_group_id: g, sale_price: price, stock_qty: stock, product_id: g === "g48" ? "p1" : "p2",
});
// SHOES: BLACK 4-8 at 798 and 6-10 at 1620; WHITE only 4-8.
const variants = [
  v("b4", "4", "BLACK", "g48", 798, 22),
  v("b6", "6", "BLACK", "g48", 798, 10),
  v("b6b", "6", "BLACK", "g610", 1620, 1),
  v("w4", "4", "WHITE", "g48", 798, 9),
];

describe("Sale Bill wholesale qty window", () => {
  it("rate per size group and items at the typed rate", () => {
    expect(saleMatrixGroupRate(variants, "g48")).toBe(798);
    expect(saleMatrixGroupRate(variants, "g610")).toBe(1620);
    const { rows, colors } = buildMatrixLayout(variants);
    const row610 = rows.find((r) => r.groupId === "g610")!;
    const row48 = rows.find((r) => r.groupId === "g48" && r.size === "4")!;
    const items = buildSaleMatrixItems({
      variants,
      rows,
      colors,
      qty: { [cellKey(row610.key, "BLACK")]: "1", [cellKey(row48.key, "WHITE")]: "2", [cellKey(row610.key, "WHITE")]: "5" },
      groupRates: { g610: "1500" },
    });
    expect(items.map((i) => [i.variant.id, i.qty, i.variant.sale_price])).toEqual([
      ["b6b", 1, 1500],
      ["w4", 2, 798],
    ]);
  });

  it("shows size group rows, a box only where the size exists, and stock beside it", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(
      <SaleColourSizeMatrixDialog
        open
        onClose={() => {}}
        product={{ product_name: "SHOES", gst_per: 5 }}
        variants={variants}
        onConfirm={() => {}}
        sizeGroupNames={{ g48: "4-8", g610: "6-10" }}
      />,
    ));
    const groups = Array.from(document.querySelectorAll('[data-testid="sale-matrix-group"]')).map((n) => n.textContent);
    expect(groups[0]).toContain("Size group 4-8");
    expect(groups[1]).toContain("Size group 6-10");
    // BLACK 4, BLACK 6 (4-8), WHITE 4, BLACK 6 (6-10): four boxes.
    expect(document.querySelectorAll('input[data-matrix-qty="1"]').length).toBe(4);
    expect(document.body.textContent).toContain("Stk 22");
    act(() => root.unmount());
  });

  it("shows the MRP of each size group, and per box when a group has more than one", () => {
    const withMrp = [
      { ...variants[0], mrp: 2845 },
      { ...variants[1], mrp: 2945 },
      { ...variants[2], mrp: 3200 },
      { ...variants[3], mrp: 2845 },
    ];
    expect(saleMatrixGroupMrps(withMrp, "g48")).toEqual([2845, 2945]);
    expect(saleMatrixGroupMrps(withMrp, "g610")).toEqual([3200]);
    expect(saleMatrixGroupMrps(variants, "g48")).toEqual([]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(
      <SaleColourSizeMatrixDialog
        open
        onClose={() => {}}
        product={{ product_name: "SHOES", gst_per: 5 }}
        variants={withMrp}
        onConfirm={() => {}}
        sizeGroupNames={{ g48: "4-8", g610: "6-10" }}
      />,
    ));
    const chips = Array.from(document.querySelectorAll('[data-testid="sale-matrix-mrp"]')).map((n) => n.textContent);
    expect(chips).toEqual(["MRP ₹2,845, 2,945", "MRP ₹3,200"]);
    // Only the 4-8 group has two MRPs: block 2,845 (BLACK, WHITE), then block 2,945 (BLACK).
    const blocks = Array.from(document.querySelectorAll('[data-testid="sale-matrix-block-mrp"]')).map((n) => n.textContent);
    expect(blocks).toEqual(["MRP ₹2,845", "MRP ₹2,945"]);
    const lineColours = Array.from(
      document.querySelectorAll('[data-testid="sale-matrix-group"]')[0].querySelectorAll('[data-testid="sale-matrix-color"]'),
    ).map((n) => n.textContent);
    expect(lineColours).toEqual(["BLACK", "WHITE", "BLACK"]);
    // A rate box per MRP block; the 4-8 group has no group rate box, 6-10 (one MRP) keeps its own.
    expect(document.querySelectorAll('[data-testid="sale-matrix-mrp-rate"]').length).toBe(2);
    expect(document.querySelectorAll('[data-testid="sale-matrix-rate"]').length).toBe(1);
    expect(document.querySelectorAll('[data-testid="sale-matrix-line"]').length).toBe(4);
    act(() => root.unmount());
  });

  it("MRP wise rows off (Sale Order): one table, no rate box, no MRP in the window", () => {
    const withMrp = [
      { ...variants[0], mrp: 2845 },
      { ...variants[1], mrp: 2945 },
      { ...variants[2], mrp: 3200 },
      { ...variants[3], mrp: 2845 },
    ];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(
      <SaleColourSizeMatrixDialog
        open
        onClose={() => {}}
        product={{ product_name: "SHOES", gst_per: 5 }}
        variants={withMrp}
        onConfirm={() => {}}
        sizeGroupNames={{ g48: "4-8", g610: "6-10" }}
        splitByMrp={false}
      />,
    ));
    expect(document.querySelectorAll('[data-testid="sale-matrix-mrp"]').length).toBe(0);
    expect(document.querySelectorAll('[data-testid="sale-matrix-block-mrp"]').length).toBe(0);
    // One table for both size groups, one row per colour, no rate box.
    expect(document.querySelectorAll('[data-testid="sale-matrix-group"]').length).toBe(1);
    expect(document.querySelectorAll('[data-testid="sale-matrix-rate"]').length).toBe(0);
    expect(document.querySelectorAll('input[data-matrix-qty="1"]').length).toBe(4);
    expect(document.querySelector('[data-testid="sale-matrix-dialog"]')?.textContent).not.toContain("MRP");
    act(() => root.unmount());
  });

  it("MRP rows off (Sale Order setting): one row per colour, one rate per size group", () => {
    const merged = [
      { id: "blk9", size: "9", color: "BLACK", size_group_id: "g", sale_price: 900, mrp: 999, stock_qty: 5 },
      { id: "brn9", size: "9", color: "BROWN", size_group_id: "g", sale_price: 1000, mrp: 1099, stock_qty: 3 },
    ];
    expect(saleMatrixLines(merged, "g", ["BLACK", "BROWN"]).map((l) => l.mrp)).toEqual([999, 1099]);
    const lines = saleMatrixLines(merged, "g", ["BLACK", "BROWN"], false);
    expect(lines.map((l) => [l.key, l.mrp])).toEqual([["BLACK", null], ["BROWN", null]]);
    const { rows, colors } = buildMatrixLayout(merged);
    const items = buildSaleMatrixItems({
      variants: merged,
      rows,
      colors,
      qty: { [cellKey(rows[0].key, "BLACK")]: "2", [cellKey(rows[0].key, "BROWN")]: "1" },
      groupRates: { g: "950" },
      splitByMrp: false,
    });
    expect(items.map((i) => [i.variant.id, i.qty, i.variant.sale_price])).toEqual([
      ["blk9", 2, 950],
      ["brn9", 1, 950],
    ]);
  });

  it("one row per colour + MRP: same size at two MRPs is two boxes, billed on its own MRP line", () => {
    const lots = [
      { id: "b9a", size: "9", color: "BLACK", size_group_id: "g", sale_price: 1610, mrp: 2845, stock_qty: 4 },
      { id: "b9b", size: "9", color: "BLACK", size_group_id: "g", sale_price: 1697.2, mrp: 2945, stock_qty: 11 },
      { id: "b10", size: "10", color: "BLACK", size_group_id: "g", sale_price: 1697.2, mrp: 2945, stock_qty: 17 },
    ];
    const lines = saleMatrixLines(lots, "g", ["BLACK"]);
    expect(lines.map((l) => [l.color, l.mrp])).toEqual([["BLACK", 2845], ["BLACK", 2945]]);
    expect(saleMatrixLineRate(lots, "g", lines[0])).toBe(1610);
    const { rows, colors } = buildMatrixLayout(lots);
    const r9 = rows.find((r) => r.size === "9")!;
    const items = buildSaleMatrixItems({
      variants: lots,
      rows,
      colors,
      qty: { [cellKey(r9.key, lines[0].key)]: "2", [cellKey(r9.key, lines[1].key)]: "3" },
      groupRates: {},
    });
    expect(items.map((i) => [i.variant.id, i.qty, i.variant.sale_price])).toEqual([
      ["b9a", 2, 1610],
      ["b9b", 3, 1697.2],
    ]);
    // A rate typed for the 2,945 block changes only that block's boxes.
    const typed = buildSaleMatrixItems({
      variants: lots,
      rows,
      colors,
      qty: { [cellKey(r9.key, lines[0].key)]: "2", [cellKey(r9.key, lines[1].key)]: "3" },
      groupRates: { [saleMatrixMrpRateKey("g", 2945)]: "1650" },
    });
    expect(typed.map((i) => i.variant.sale_price)).toEqual([1610, 1650]);
    expect(saleMatrixMrpRate(lots, "g", 2945)).toBe(1697.2);

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(
      <SaleColourSizeMatrixDialog open onClose={() => {}} product={{ product_name: "1946" }} variants={lots} onConfirm={() => {}} />,
    ));
    // Row @2,845 has only size 9; row @2,945 has 9 and 10.
    expect(document.querySelectorAll('input[data-matrix-qty="1"]').length).toBe(3);
    expect(document.body.textContent).toContain("Stk 4");
    expect(document.body.textContent).toContain("Stk 11");
    act(() => root.unmount());
  });
});

describe("split size group (Settings → Product → Size Groups → Split)", () => {
  // KS FOOTWEAR kids group: small "S" sizes, then 11-13, then 1-2.
  const kids = ["8S", "9S", "10S", "11", "12", "1", "2"].map((s, i) => v(`k${i}`, s, "BK", "gk", 300, 5));
  const parts = { gk: [
    { name: "Small", sizes: ["8S", "9S", "10S"] },
    { name: "", sizes: ["11", "12"] },
    { name: "", sizes: ["1"] },
  ] };
  const render = (splitByMrp: boolean) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(
      <SaleColourSizeMatrixDialog
        open
        onClose={() => {}}
        product={{ product_name: "PSB01", gst_per: 5 }}
        variants={kids}
        onConfirm={() => {}}
        sizeGroupNames={{ gk: "7S-5S" }}
        sizeGroupParts={parts}
        splitByMrp={splitByMrp}
      />,
    ));
    const groups = Array.from(document.querySelectorAll('[data-testid="sale-matrix-group"]'));
    return { root, groups };
  };

  it("one table per part, then Other sizes for sizes no part has (MRP rows on and off)", () => {
    for (const mode of [true, false]) {
      const { root, groups } = render(mode);
      expect(groups.length).toBe(4);
      expect(groups[0].textContent).toContain("7S-5S · Small");
      expect(groups[1].textContent).toContain("11–12");
      expect(groups[2].textContent).toContain("7S-5S · 1");
      expect(groups[3].textContent).toContain("Other sizes");
      expect(groups[0].querySelectorAll('input[data-matrix-qty="1"]').length).toBe(3);
      expect(groups[3].querySelectorAll('input[data-matrix-qty="1"]').length).toBe(1);
      act(() => root.unmount());
    }
  });

  it("a rate typed on one part applies only to that part", () => {
    const { rows, colors } = buildMatrixLayout(kids);
    const r = (s: string) => rows.find((x) => x.size === s)!;
    const items = buildSaleMatrixItems({
      variants: kids,
      rows,
      colors,
      qty: { [cellKey(r("9S").key, "BK")]: "2", [cellKey(r("12").key, "BK")]: "3" },
      groupRates: { "gk|p:0": "250" },
      sizeGroupParts: parts,
    });
    expect(items.map((i) => [i.variant.size, i.qty, i.variant.sale_price])).toEqual([
      ["9S", 2, 250],
      ["12", 3, 300],
    ]);
  });
});
