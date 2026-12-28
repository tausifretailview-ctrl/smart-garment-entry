// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { DeleteBillReturnsDialog } from "./DeleteBillReturnsDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { React?: typeof React }).React = React; // test JSX uses the classic runtime
let root: Root | null = null;
function render(node: React.ReactNode) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root!.render(node));
}
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});
const ret = {
  id: "r1",
  returnNumber: "SR/26-27/49",
  returnDate: "2026-12-28",
  netAmount: 1900,
  refundType: "exchange",
  lines: [{ productName: "SAREE", size: "", barcode: null, quantity: 1, unitPrice: 1900, lineTotal: 1900 }],
};
const base = { saleNumber: "POS/1", returns: [ret], otherBills: [], deleting: false, onDeleteReturns: vi.fn(), onClose: vi.fn() };

describe("DeleteBillReturnsDialog", () => {
  it("names the bill and the return, and deletes the return on click", () => {
    const onDeleteReturns = vi.fn();
    render(<DeleteBillReturnsDialog {...base} onDeleteReturns={onDeleteReturns} />);
    expect(document.body.textContent).toContain("POS/1");
    expect(document.body.textContent).toContain("SR/26-27/49");
    const button = [...document.querySelectorAll("button")].find((b) => b.textContent === "Delete sale return")!;
    act(() => button.click());
    expect(onDeleteReturns).toHaveBeenCalledTimes(1);
  });

  it("warns about other bills using the credit", () => {
    render(<DeleteBillReturnsDialog {...base} otherBills={["POS/9"]} />);
    expect(document.body.textContent).toContain("also used on POS/9");
  });

  it("stays closed for a bill without returns", () => {
    render(<DeleteBillReturnsDialog {...base} returns={[]} />);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });
});

describe("POS Dashboard wiring", () => {
  const src = readFileSync("src/pages/POSDashboard.tsx", "utf8");
  it("checks for adjusted returns before the bill delete window opens", () => {
    const body = src.slice(src.indexOf("const handleInitiateDelete"), src.indexOf("const openBillDeleteDialog"));
    expect(body.indexOf("setReturnsBeforeDelete(")).toBeGreaterThan(-1);
    expect(body.indexOf("setReturnsBeforeDelete(")).toBeLessThan(body.indexOf("openBillDeleteDialog(sale)"));
  });
  it("opens the bill window only after every return is deleted", () => {
    const body = src.slice(src.indexOf("const handleDeleteReturnsBeforeBill"), src.indexOf("const saleDeleteFigures"));
    expect(body.indexOf('softDelete("sale_returns"')).toBeLessThan(body.indexOf("openBillDeleteDialog(sale)"));
    expect(body).toMatch(/if \(!\(await softDelete\("sale_returns", ret\.id\)\)\) return;/);
  });
});
