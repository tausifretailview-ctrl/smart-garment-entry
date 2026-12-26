/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { buildMatrixLayout, cellKey } from "@/components/purchase/PurchaseColourSizeMatrixDialog";
import { SaleColourSizeMatrixDialog, buildSaleMatrixItems, saleMatrixGroupMrps, saleMatrixGroupRate } from "./SaleColourSizeMatrixDialog";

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
    // Only the 4-8 group has two MRPs, so only its three boxes show their own.
    expect(document.querySelectorAll('[data-testid="sale-matrix-cell-mrp"]').length).toBe(3);
    act(() => root.unmount());
  });
});
