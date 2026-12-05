/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SaleOrderPrint } from "./SaleOrderPrint";

/**
 * Available Stock Pick List (Sale Order dashboard → Print → Available stock), Dec 2026.
 * A size cell was "22/1" in small type and staff could not tell the stock from the order.
 * It is now two labelled bold figures: STOCK 22 over ORDER 1.
 */
const base = {
  businessName: "ADTECH AGENCY",
  orderNumber: "SO/26-27/15",
  orderDate: new Date(2026, 10, 23),
  customerName: "AAMANA",
  grossAmount: 0,
  discountAmount: 0,
  taxableAmount: 0,
  gstAmount: 0,
  roundOff: 0,
  netAmount: 0,
  status: "pending",
  documentMode: "available-stock" as const,
  printedAt: new Date(2026, 11, 1, 9, 24),
  format: "a4" as const,
};

function line(particulars: string, size: string, orderQty: number, stockQty: number, sizes: Array<[string, number]>) {
  return {
    sr: 1, particulars, size, barcode: "", hsn: "", orderQty, fulfilledQty: 0, pendingQty: orderQty, stockQty,
    sizeStock: sizes.map(([s, qty]) => ({ size: s, qty })),
    rate: 0, mrp: 0, discountPercent: 0, total: 0, color: "BLACK", brand: "",
  };
}

function render(items: ReturnType<typeof line>[]) {
  const html = renderToStaticMarkup(<SaleOrderPrint {...(base as any)} items={items as any} />);
  const doc = new DOMParser().parseFromString(html, "text/html");
  return { html, doc };
}

const shoeSizes: Array<[string, number]> = [["5", 22], ["6", 9], ["7", 0]];
const shoes = [line("SHOES", "5", 1, 22, shoeSizes), line("SHOES", "6", 12, 9, shoeSizes)];

describe("Available Stock Pick List: which figure is stock and which is the order", () => {
  it("prints STOCK and ORDER beside the two figures, not 22/1", () => {
    const { doc, html } = render(shoes);
    const cells = [...doc.querySelectorAll("tbody tr")][0].querySelectorAll("[data-pick-cell]");
    // Size 5, size 6, then the row total.
    expect(cells.length).toBe(3);
    expect(cells[0].textContent).toBe("STOCK22ORDER1");
    expect(cells[0].querySelector("[data-pick-stock]")?.textContent).toBe("22");
    expect(cells[0].querySelector("[data-pick-order]")?.textContent).toBe("1");
    expect(cells[2].textContent).toBe("STOCK31ORDER13");
    expect(html).not.toContain("Avl / Ord");
    expect(doc.body.textContent).not.toContain("22/1");
  });

  it("the figures are big and bold; stock is red only when it is less than the order", () => {
    const { doc } = render(shoes);
    const stock = [...doc.querySelectorAll<HTMLElement>("[data-pick-stock]")];
    const order = [...doc.querySelectorAll<HTMLElement>("[data-pick-order]")];
    expect(stock[0].style.fontSize).toBe("14pt");
    expect(stock[0].style.fontWeight).toBe("900");
    expect(order[0].style.fontSize).toBe("14pt");
    expect(order[0].style.fontWeight).toBe("900");
    // Size 5: 22 in stock for 1 ordered. Size 6: 9 in stock for 12 ordered.
    expect(stock[0].style.color).not.toBe(stock[1].style.color);
    expect(stock[1].style.color).toBe("rgb(185, 28, 28)");
    // Stock in blue, the order in black (KS Footwear, Dec 2026), so the two never look alike.
    expect(stock[0].style.color).toBe("rgb(29, 78, 216)");
    expect(order[0].style.color).toBe("rgb(0, 0, 0)");
    expect(order[1].style.color).toBe("rgb(0, 0, 0)");
  });

  it("a line above the table says what the two words mean, on every page", () => {
    const { doc } = render(shoes);
    const legend = doc.querySelector("[data-pick-legend]")!;
    expect(legend.textContent).toContain("STOCK = pieces in stock now");
    expect(legend.textContent).toContain("ORDER = pieces ordered");
    expect(legend.textContent).toContain("Red stock = less than the order");

    const many = Array.from({ length: 30 }, (_, i) => line(`ART${i}`, "5", 2, 10, [["5", 10]]));
    const pages = render(many).doc.querySelectorAll(".sale-order-page");
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) expect(page.querySelectorAll("[data-pick-legend]").length).toBe(1);
  });

  it("many sizes: short labels explained in the legend, and nothing is dropped", () => {
    const sizes: Array<[string, number]> = Array.from({ length: 18 }, (_, i) => [String(i + 1), 100 + i]);
    const items = sizes.map(([s, qty]) => line("SHOES", s, 105, qty, sizes));
    const { doc } = render(items);
    const first = doc.querySelector("[data-pick-cell]")!;
    expect(first.textContent).toBe("S100O105");
    expect(doc.querySelector("[data-pick-legend]")!.textContent).toContain("S = pieces in stock now");
    expect(doc.querySelector("[data-pick-legend]")!.textContent).toContain("O = pieces ordered");
    // 18 sizes + the row total, then the totals row.
    expect([...doc.querySelectorAll("tbody tr")][0].querySelectorAll("[data-pick-cell]").length).toBe(19);
  });

  it("a size that is not on the order stays a dash", () => {
    const { doc } = render([line("SHOES", "5", 1, 22, shoeSizes)]);
    const row = [...doc.querySelectorAll("tbody tr")][0];
    expect(row.querySelectorAll("[data-pick-cell]").length).toBe(2);
    expect(doc.querySelectorAll("thead th").length).toBe(4);
  });
});
