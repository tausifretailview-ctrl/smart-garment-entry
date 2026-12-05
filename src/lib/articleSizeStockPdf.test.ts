import { describe, expect, it } from "vitest";
import { jsPDF } from "jspdf";
import { buildArticleSizeStock } from "@/utils/articleSizeStock";
import { buildArticleSizeStockPdf } from "./articleSizeStockPdf";

const row = (product_name: string, color: string, size: string, mrp: number, stock_qty: number) => ({
  product_name, brand: "RLX", color, size, mrp, stock_qty,
});

describe("Article sizes stock PDF", () => {
  it("draws each article, its colours and size chips, with the totals", () => {
    const data = buildArticleSizeStock(
      [
        row("DM63", "BK", "35", 399, 3), row("DM63", "BK", "36", 399, 5), row("DM63", "BR", "35", 399, 3),
        row("DM63", "BK", "40", 409, 4), row("PUL82", "TAN", "7", 549, 6),
      ],
      { hideZero: true },
    );
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    buildArticleSizeStockPdf(doc, { ...data, shopName: "KS FOOTWEAR", filterText: "Brand: RLX", now: new Date(2026, 11, 5, 11, 3) });
    const raw = doc.output();
    for (const text of ["KS FOOTWEAR", "Article-wise Stock", "DM63", "PUL82", "Rs. 399", "Rs. 409", "TAN", "15 pcs", "Total 21 pcs", "Page 1 of 1"]) {
      expect(raw).toContain(text);
    }
    expect(doc.getNumberOfPages()).toBe(1);
  });

  it("runs onto more pages for a long list, numbering every page", () => {
    const rows = Array.from({ length: 60 }, (_, i) =>
      ["BK", "BR", "WHITE"].flatMap((c) => ["36", "37", "38", "39", "40", "41"].map((s) => row(`ART${i}`, c, s, 400 + i, 2))),
    ).flat();
    const data = buildArticleSizeStock(rows, { hideZero: true });
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    buildArticleSizeStockPdf(doc, data);
    const pages = doc.getNumberOfPages();
    expect(pages).toBeGreaterThan(2);
    expect(doc.output()).toContain(`Page ${pages} of ${pages}`);
    expect(doc.output()).toContain("ART59");
  });
});
