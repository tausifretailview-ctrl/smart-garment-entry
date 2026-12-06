/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useSettings", () => ({ useSettings: () => ({ data: undefined }) }));

import { ThermalPrint80mm } from "./ThermalPrint80mm";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The receipt shows a loading box until the shop's settings are in, so the barcode's <svg> is
 * not on the page at the first draw. The barcode was drawn only when the bill number changed,
 * so a receipt opened with its final number (Print Preview, reprint) printed an empty space
 * where the bill barcode should be (Dec 2026).
 */
describe("Thermal receipt: bill barcode", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("is drawn when the receipt opens with its final bill number", async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <ThermalPrint80mm
            billNo="POS/26-27/251"
            date={new Date(2026, 11, 6, 10, 0)}
            items={[{ sr: 1, particulars: "JEANS", barcode: "100001", qty: 1, rate: 849, total: 849 }] as never}
            subTotal={849}
            grandTotal={849}
            settingsOverride={{ business_name: "STORE NAME", sale_settings: {}, bill_barcode_settings: {} }}
          />
        </QueryClientProvider>,
      );
    });
    const svg = host.querySelector(".thermal-print-80mm svg");
    expect(svg).not.toBeNull();
    // Bars are drawn (JsBarcode adds <rect>s inside the svg).
    expect(svg!.querySelectorAll("rect").length).toBeGreaterThan(1);
  });
});
