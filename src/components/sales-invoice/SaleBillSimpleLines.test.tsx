// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { SaleBillSimpleLines } from "./SaleBillSimpleLines";
import type { SaleBillSizeGridActions } from "./SaleBillSizeGrid";
import type { SizeGridLine } from "@/lib/saleBillSizeGrid";
import type { SaleOrderLineQty } from "@/lib/saleOrderInvoiceLink";

const noop = () => {};
const actions: SaleBillSizeGridActions = {
  handleQtyInputChange: noop,
  handleQtyInputBlur: noop,
  updateSalePrice: noop,
  updateDiscountPercent: noop,
  removeItems: noop,
};
const lines: SizeGridLine[] = [
  { id: "a", productId: "p1", variantId: "v6", productName: "SHOES", color: "BLACK", size: "6", quantity: 1, salePrice: 798, mrp: 840, discountPercent: 0, gstPercent: 5, lineTotal: 798, hsnCode: "6403" },
];
const order: SaleOrderLineQty[] = [
  { variant_id: "v6", product_id: "p1", product_name: "SHOES", barcode: null, size: "6", color: "BLACK", order_qty: 2, fulfilled_qty: 0, pending_qty: 2 },
  { variant_id: "v7", product_id: "p1", product_name: "SHOES", barcode: null, size: "7", color: "BLACK", order_qty: 1, fulfilled_qty: 0, pending_qty: 1 },
];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(ui: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  act(() => createRoot(host).render(ui));
  return (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
}

describe("Sale Bill simple view with a sale order", () => {
  it("shows no order notes when no order is picked", () => {
    const q = render(<SaleBillSimpleLines lines={lines} showMrp showDiscPercent showGst actions={actions} />);
    expect(q("sale-simple-order-note")).toBeNull();
    expect(q("sale-simple-row-qty")?.textContent).toBe("1");
  });

  it("shows sizes as 6/1 text and the MRP − Rate difference as % only", () => {
    const q = render(<SaleBillSimpleLines lines={lines} showMrp showDiscPercent showGst actions={actions} />);
    const size = q("sale-simple-size-6");
    expect(size?.textContent).toBe("6/");
    expect((size?.querySelector("input") as HTMLInputElement).value).toBe("1");
    expect(q("sale-simple-row-mrp-diff")?.textContent).toBe("5%");
  });

  it("shades the clicked row", () => {
    const q = render(<SaleBillSimpleLines lines={lines} showMrp showDiscPercent showGst actions={actions} />);
    const row = q("sale-simple-row")!;
    expect(row.getAttribute("data-row-selected")).toBeNull();
    act(() => { row.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(row.getAttribute("data-row-selected")).toBe("true");
  });

  it("shows ordered qty per size, sizes not billed yet, and billed/ordered per row", () => {
    const q = render(<SaleBillSimpleLines lines={lines} showMrp showDiscPercent showGst actions={actions} orderLines={order} />);
    expect(q("sale-simple-order-note")?.textContent).toBe("of 2");
    expect(q("sale-simple-size-6")?.getAttribute("data-order-tone")).toBe("short");
    expect(q("sale-simple-order-only-7")?.textContent).toBe("7/0of 1");
    expect(q("sale-simple-row-qty")?.textContent).toBe("1/3");
    // Nothing under the last line: no colour legend, no "not on the bill yet" list.
    expect(q("sale-simple-lines")?.querySelectorAll("tbody tr").length).toBe(1);
    expect(q("sale-simple-lines")?.textContent).not.toMatch(/As ordered|not on the bill/i);
    expect(q("sale-simple-total")).toBeNull();
  });
});
