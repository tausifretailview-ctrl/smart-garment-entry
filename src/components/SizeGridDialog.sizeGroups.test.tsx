/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { SizeGridDialog } from "./SizeGridDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

const cell = (id: string, size: string, color: string, group: string, stock: number) => ({
  id,
  size,
  color,
  stock_qty: stock,
  sale_price: 300,
  size_group_id: group,
});

describe("Sale Order size window: size group rows", () => {
  it("shows each colour's sizes under their size group, kids 8 and adult 8 apart", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(
      <SizeGridDialog
        open
        onClose={() => {}}
        product={{ id: "p", product_name: "BINGO VELCRO" }}
        variants={[
          cell("k8", "8", "BLACK", "g8x10", 42),
          cell("k9", "9", "BLACK", "g8x10", 76),
          cell("a8", "8", "BLACK", "g6x11", 132),
          cell("a9", "9", "BLACK", "g6x11", 117),
          cell("w8", "8", "WHITE", "g6x11", 38),
        ]}
        onConfirm={() => {}}
        showStock
        allowMultiColor
        showSizePrices={false}
        title="Enter Color & Size-wise Qty"
        sizeGroupNames={{ g8x10: "8X10", g6x11: "6X11" }}
      />,
    ));
    const text = document.body.textContent || "";
    const count = (t: string) => text.split(t).length - 1;
    // BLACK has two groups → two labels; WHITE has one group → no label.
    expect(count("Size group 6X11")).toBe(1);
    expect(count("Size group 8X10")).toBe(1);
    expect(text).toContain("Stock: 42");
    expect(text).toContain("Stock: 132");
    act(() => root.unmount());
  });

  it("Sale Bill wholesale search: each size group heading shows its price", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(
      <SizeGridDialog
        open
        onClose={() => {}}
        product={{ id: "p", product_name: "skipper Matrix" }}
        variants={[
          { ...cell("a13", "13", "OLIVE", "g113", 4), sale_price: 418.15 },
          { ...cell("b5", "5", "OLIVE", "g25", 1), sale_price: 405.65 },
          { ...cell("c4", "4", "carbon", "g113", 16), sale_price: 436.9 },
        ]}
        onConfirm={() => {}}
        showStock
        allowMultiColor
        sizeGroupNames={{ g113: "1-13", g25: "2-5" }}
        showGroupPrice
      />,
    ));
    const prices = Array.from(document.querySelectorAll('[data-testid="size-group-price"]')).map((n) => n.textContent);
    expect(prices).toEqual(["₹418.15", "₹405.65"]);
    act(() => root.unmount());
  });
});
