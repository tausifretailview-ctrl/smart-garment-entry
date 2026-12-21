// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { SaleBillSizeGrid, type SaleBillSizeGridActions } from "./SaleBillSizeGrid";
import type { SizeGridLine } from "@/lib/saleBillSizeGrid";

const noop = () => {};
const actions: SaleBillSizeGridActions = {
  handleQtyInputChange: noop,
  handleQtyInputBlur: noop,
  updateSalePrice: noop,
  updateDiscountPercent: noop,
  removeItems: noop,
};
const lines: SizeGridLine[] = [
  { id: "a", productId: "p1", productName: "SHOE LACE", color: "RUST", size: "8", quantity: 1, salePrice: 2388.75, mrp: 4145, discountPercent: 0, gstPercent: 0, lineTotal: 2388.75, hsnCode: "640320" },
];
const props = { lines, showMrp: true, showDiscPercent: true, showGst: true, showHsn: true, actions };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(ui: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  act(() => createRoot(host).render(ui));
  return { getByTestId: (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement };
}
const headings = (table: HTMLElement) =>
  Array.from((table.querySelector("thead tr") as HTMLElement).children).map((th) => th.textContent?.trim().toUpperCase());
const firstRow = (table: HTMLElement) =>
  Array.from((table.querySelector('[data-testid="sale-size-grid-row"]') as HTMLElement).children).map((td) => td.textContent?.trim());

describe("Sale Bill size wise view: column order", () => {
  it("app order when nothing is saved", () => {
    const { getByTestId } = render(<SaleBillSizeGrid {...props} />);
    expect(headings(getByTestId("sale-size-grid"))).toEqual(["#", "PRODUCT", "COLOUR", "HSN", "SIZE-WISE QTY", "QTY", "MRP", "RATE", "DISC%", "GST%", "AMOUNT", ""]);
  });

  it("headings, cells and totals follow the user's order; draggable when on", () => {
    const { getByTestId } = render(
      <SaleBillSizeGrid
        {...props}
        colOrder={["sizes", "qty", "rate", "mrp", "amount", "disc", "gst", "hsn"]}
        colDragProps={(k) => ({ draggable: true, "data-col-drag": k })}
      />,
    );
    const t = getByTestId("sale-size-grid");
    expect(headings(t)).toEqual(["#", "PRODUCT", "COLOUR", "SIZE-WISE QTY", "QTY", "RATE", "MRP", "AMOUNT", "DISC%", "GST%", "HSN", ""]);
    const row = firstRow(t);
    expect(row[3]).toBe(""); // size box (an input)
    expect(row[4]).toBe("1");
    expect(row[6]).toBe("4,145");
    expect(row[7]).toBe("₹2,388.75");
    expect(row[10]).toBe("640320");
    expect(t.querySelector('th[data-col-drag="rate"]')?.getAttribute("draggable")).toBe("true");
    const foot = Array.from((getByTestId("sale-size-grid-total") as HTMLElement).children).map((td) => td.textContent?.trim());
    expect(foot[7]).toBe("₹2,388.75");
  });
});
