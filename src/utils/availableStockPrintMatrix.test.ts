import { describe, expect, it } from "vitest";
import { sizeMatrixKey } from "./sizeSort";
import {
  buildAvailableStockMatrix,
  estimatePickListRowHeightMm,
  pickListCellLayout,
  pickListColumnWidthsMm,
  pickListMaxDigits,
  pickListPageBudget,
  pickListSizeColPercent,
  PICK_LIST_CELL_HEIGHT_MM,
  paginateByHeight,
  pickListArticleText,
  PICK_LIST_PAGE_BUDGET_MM,
} from "./availableStockPrintMatrix";

describe("sizeMatrixKey", () => {
  it("collapses leading zeros so 06 and 6 share a column", () => {
    expect(sizeMatrixKey("06")).toBe("6");
    expect(sizeMatrixKey("6")).toBe("6");
    expect(sizeMatrixKey(" 37 ")).toBe("37");
  });

  it("maps XXXL to 3XL", () => {
    expect(sizeMatrixKey("xxxl")).toBe("3XL");
  });
});

describe("buildAvailableStockMatrix", () => {
  it("shows Size-wise on-hand against ordered per size", () => {
    const matrix = buildAvailableStockMatrix([
      {
        particulars: "JT18-IN",
        color: "BLACK",
        size: "6",
        orderQty: 10,
        pendingQty: 10,
        sizeStock: [
          { size: "6", qty: 10 },
          { size: "7", qty: 12 },
          { size: "35", qty: 4 },
        ],
      },
      {
        particulars: "RR57-IN",
        color: "TAN",
        size: "07",
        orderQty: 9,
        pendingQty: 9,
        sizeStock: [
          { size: "7", qty: 9 },
          { size: "8", qty: 20 },
        ],
      },
      {
        particulars: "PUG165",
        color: "NAVY",
        size: "37",
        orderQty: 9,
        pendingQty: 9,
        sizeStock: [{ size: "37", qty: 7 }],
      },
      {
        particulars: "PUG165",
        color: "NAVY",
        size: "38",
        orderQty: 9,
        pendingQty: 9,
        sizeStock: [{ size: "37", qty: 7 }, { size: "38", qty: 9 }],
      },
      {
        particulars: "JT20",
        color: "RED",
        size: "37",
        orderQty: 8,
        pendingQty: 8,
        sizeStock: [{ size: "37", qty: 1 }],
      },
      {
        particulars: "JT21",
        color: "BLUE",
        size: "8",
        orderQty: 8,
        pendingQty: 8,
        sizeStock: [{ size: "8", qty: 11 }],
      },
    ]);

    expect(matrix.grandOrdered).toBe(53);
    // Columns are only sizes that appear on the order — not extra warehouse sizes (35).
    expect(matrix.sizes).toEqual(["6", "7", "8", "37", "38"]);
    // Available is on-hand only on sizes this article ordered (53 pcs order qty).
    expect(matrix.grandAvailable).toBe(47);

    const jt18 = matrix.rows.find((r) => r.productName === "JT18-IN")!;
    expect(jt18.cells.get("6")?.available).toBe(10);
    expect(jt18.cells.get("6")?.ordered).toBe(10);
    expect(jt18.cells.get("7")?.ordered ?? 0).toBe(0);
    expect(jt18.totalAvailable).toBe(10);
    expect(jt18.totalOrdered).toBe(10);

    const rr57 = matrix.rows.find((r) => r.productName === "RR57-IN")!;
    expect(rr57.cells.get("7")?.ordered).toBe(9);
    expect(rr57.cells.get("7")?.available).toBe(9);
    expect(rr57.totalAvailable).toBe(9);
    expect(rr57.totalOrdered).toBe(9);

    const pug = matrix.rows.find((r) => r.productName === "PUG165")!;
    expect(pug.totalOrdered).toBe(18);
    expect(pug.totalAvailable).toBe(16);
    expect(pug.cells.get("37")?.available).toBe(7);
    expect(pug.cells.get("37")?.ordered).toBe(9);

    const short = matrix.rows.find((r) => r.productName === "JT20")!;
    expect(short.cells.get("37")?.available).toBe(1);
    expect(short.cells.get("37")?.ordered).toBe(8);
  });

  it("omits warehouse-only sizes from columns and uses line on-hand as fallback", () => {
    const matrix = buildAvailableStockMatrix([
      {
        particulars: "PUL225",
        color: "BK",
        size: "6",
        orderQty: 4,
        pendingQty: 4,
        sizeStock: [
          { size: "5", qty: 99 },
          { size: "6", qty: 10 },
        ],
      },
      {
        particulars: "PUL82",
        color: "TAN",
        size: "7",
        orderQty: 1,
        pendingQty: 1,
        onHandQty: 7,
      },
    ]);

    expect(matrix.sizes).toEqual(["6", "7"]);
    expect(matrix.rows.find((r) => r.productName === "PUL225")!.totalAvailable).toBe(10);
    expect(matrix.rows.find((r) => r.productName === "PUL225")!.totalOrdered).toBe(4);
    expect(matrix.rows.find((r) => r.productName === "PUL82")!.cells.get("7")?.available).toBe(7);
    expect(matrix.grandOrdered).toBe(5);
    expect(matrix.grandAvailable).toBe(17);
  });

  it("does not print or total available on sizes with zero order qty on that article", () => {
    const matrix = buildAvailableStockMatrix([
      {
        particulars: "PUL64",
        color: "BK",
        size: "5",
        orderQty: 1,
        pendingQty: 1,
        sizeStock: [
          { size: "4", qty: 12 },
          { size: "5", qty: 17 },
          { size: "8", qty: 9 },
        ],
      },
      {
        particulars: "PUL64",
        color: "BK",
        size: "8",
        orderQty: 2,
        pendingQty: 2,
        sizeStock: [
          { size: "4", qty: 12 },
          { size: "5", qty: 17 },
          { size: "8", qty: 9 },
        ],
      },
    ]);

    expect(matrix.sizes).toEqual(["5", "8"]);
    const row = matrix.rows.find((r) => r.productName === "PUL64")!;
    expect(row.cells.get("4")).toBeUndefined();
    expect(row.cells.get("5")?.available).toBe(17);
    expect(row.cells.get("5")?.ordered).toBe(1);
    expect(row.cells.get("8")?.available).toBe(9);
    expect(row.cells.get("8")?.ordered).toBe(2);
    expect(row.totalOrdered).toBe(3);
    expect(row.totalAvailable).toBe(26);
    expect(matrix.grandOrdered).toBe(3);
    expect(matrix.grandAvailable).toBe(26);
  });
});

describe("pick-list pages sized by row height (KS FOOTWEAR SO/26-27/2017)", () => {
  it("a row is as tall as its two-figure cells, and taller when the article name wraps further", () => {
    // STOCK over ORDER at 14pt is 14 mm: a one- or two-line name does not make the row taller.
    expect(estimatePickListRowHeightMm("AT75 – TAN")).toBe(PICK_LIST_CELL_HEIGHT_MM);
    expect(estimatePickListRowHeightMm("MR50 – BK (A WALK - IN,BLUE)")).toBe(PICK_LIST_CELL_HEIGHT_MM);
    expect(estimatePickListRowHeightMm("AT75 – TAN (A WALK - IN,BLUE MEN SPORTS)")).toBeCloseTo(14.8, 1);
    // Smaller cells (many sizes): the wrapped name decides sooner.
    expect(estimatePickListRowHeightMm("AT75 – TAN", 9.9)).toBe(9.9);
    expect(estimatePickListRowHeightMm("MR50 – BK (A WALK - IN,BLUE)", 9.9)).toBeCloseTo(10.8, 1);
    // 18+ sizes squeeze the Article column too: the same name takes more lines.
    expect(estimatePickListRowHeightMm("SHOES – BLACK (BATA)", 11.7, 8)).toBe(11.7);
    expect(estimatePickListRowHeightMm("FORMAL LEATHER SHOE WITH LONG NAME – BROWN (RED CHIEF)", 11.7, 8)).toBeCloseTo(14.8, 1);
    // No Total column (Dec 2026): 18 sizes leave the Article column about as wide as 8 sizes did.
    expect(estimatePickListRowHeightMm("FORMAL LEATHER SHOE WITH LONG NAME – BROWN (RED CHIEF)", 11.7, 18)).toBeCloseTo(14.8, 1);
    expect(estimatePickListRowHeightMm("FORMAL LEATHER SHOE WITH LONG NAME – BROWN (RED CHIEF)", 11.7, 30)).toBeCloseTo(22.8, 1);
    expect(pickListArticleText({ productName: "MR50", color: "BK", brand: "A WALK - IN,BLUE" })).toBe("MR50 – BK (A WALK - IN,BLUE)");
  });

  it("18 two-line rows no longer go 14 to a page (that overflowed the sheet)", () => {
    const rows = Array.from({ length: 18 }, (_, i) => i);
    const pages = paginateByHeight(rows, () => 10.8);
    expect(pages[0].length).toBeLessThan(14);
    expect(pages.flat()).toEqual(rows);
    for (const [i, p] of pages.entries()) {
      const budget = i === 0 ? PICK_LIST_PAGE_BUDGET_MM.first : PICK_LIST_PAGE_BUDGET_MM.next;
      expect(p.reduce((s) => s + 10.8, 0)).toBeLessThanOrEqual(budget);
    }
  });

  it("keeps room for the note on the last page", () => {
    // Nearly fills the first page: the note would not fit, so the last row moves on.
    const h = 15;
    const n = Math.floor(PICK_LIST_PAGE_BUDGET_MM.first / h);
    const pages = paginateByHeight(Array.from({ length: n }, (_, i) => i), () => h);
    expect(pages.length).toBe(2);
    const last = pages[pages.length - 1];
    expect(last.length * h).toBeLessThanOrEqual(PICK_LIST_PAGE_BUDGET_MM.next - PICK_LIST_PAGE_BUDGET_MM.lastExtra);
    expect(paginateByHeight([], () => h)).toEqual([[]]);
    expect(paginateByHeight([1, 2, 3], () => h)).toEqual([[1, 2, 3]]);
  });

  it("the page room allows for the legend line and the note (no totals row)", () => {
    // 6.5 mm for the "STOCK = ... ORDER = ..." line on every page.
    expect(PICK_LIST_PAGE_BUDGET_MM.first).toBeCloseTo(108.5, 1);
    expect(PICK_LIST_PAGE_BUDGET_MM.next).toBeCloseTo(156.5, 1);
    expect(pickListPageBudget(14).lastExtra).toBe(8);
    expect(pickListPageBudget(9.9).lastExtra).toBe(8);
    expect(pickListPageBudget(9.9).first).toBe(PICK_LIST_PAGE_BUDGET_MM.first);
    // 34 one-line articles at full size: 7 on the first page, 11 on the next ones (measured in Chrome, no page overflows).
    const pages = paginateByHeight(Array.from({ length: 34 }, (_, i) => i), () => 14, pickListPageBudget(14));
    expect(pages.map((p) => p.length)).toEqual([7, 11, 11, 5]);
  });

  it("a 6-article order at full size stays on one page (KS FOOTWEAR SO/26-27/2360, Jan 2027)", () => {
    // 10 sizes, two-line article names: each row is the 14.06 mm cell. 6 rows used to split 5 + 1.
    const h = 14.06;
    expect(paginateByHeight(Array.from({ length: 6 }, (_, i) => i), () => h, pickListPageBudget(h)).map((p) => p.length)).toEqual([6]);
    expect(paginateByHeight(Array.from({ length: 7 }, (_, i) => i), () => 14, pickListPageBudget(14)).map((p) => p.length)).toEqual([7]);
  });
});

describe("pick-list size cell: STOCK over ORDER, as big as the column allows (Dec 2026)", () => {
  it("full words and 14pt figures for the usual 8 sizes", () => {
    const l = pickListCellLayout({ sizeCount: 8, maxDigits: 3, isA4: true });
    expect(l.labels).toEqual(["STOCK", "ORDER"]);
    expect(l.numPt).toBe(14);
    expect(l.oneLetter).toBe(false);
    expect(l.cellHeightMm).toBeCloseTo(14.1, 1);
    // Even 4-digit totals still fit at full size.
    expect(pickListCellLayout({ sizeCount: 8, maxDigits: 4, isA4: true }).numPt).toBe(14);
  });

  it("shorter labels, then smaller figures, as sizes or digits grow", () => {
    expect(pickListCellLayout({ sizeCount: 13, maxDigits: 2, isA4: true })).toMatchObject({ labels: ["STK", "ORD"], numPt: 12.5 });
    expect(pickListCellLayout({ sizeCount: 13, maxDigits: 3, isA4: true })).toMatchObject({ labels: ["STK", "ORD"], numPt: 12.5 });
    expect(pickListCellLayout({ sizeCount: 18, maxDigits: 2, isA4: true })).toMatchObject({ labels: ["S", "O"], numPt: 11, oneLetter: true });
    expect(pickListCellLayout({ sizeCount: 18, maxDigits: 3, isA4: true })).toMatchObject({ labels: ["S", "O"], numPt: 11 });
    expect(pickListCellLayout({ sizeCount: 30, maxDigits: 3, isA4: true }).numPt).toBeLessThan(11);
    // Past what fits: the smallest setting, never an empty result.
    expect(pickListCellLayout({ sizeCount: 40, maxDigits: 4, isA4: true })).toMatchObject({ labels: ["S", "O"], numPt: 8 });
    // A one-letter label is printed bigger than a word label.
    expect(pickListCellLayout({ sizeCount: 18, maxDigits: 2, isA4: true }).labelPt).toBeGreaterThan(
      pickListCellLayout({ sizeCount: 8, maxDigits: 2, isA4: true }).labelPt,
    );
  });

  it("the A5 setting uses its own smaller figures", () => {
    expect(pickListCellLayout({ sizeCount: 8, maxDigits: 2, isA4: false })).toMatchObject({ labels: ["STOCK", "ORDER"], numPt: 11 });
    expect(pickListCellLayout({ sizeCount: 16, maxDigits: 3, isA4: false })).toMatchObject({ labels: ["STK", "ORD"], numPt: 10 });
  });

  it("never picks a cell wider than its column", () => {
    for (const isA4 of [true, false]) {
      for (let sizeCount = 1; sizeCount <= 19; sizeCount++) {
        for (const maxDigits of [1, 2, 3]) {
          const l = pickListCellLayout({ sizeCount, maxDigits, isA4 });
          const widest = l.labels[1].length === 5 ? 3.85 : l.labels[1].length === 3 ? 2.36 : 0.84;
          const needMm = ((widest * l.labelPt + maxDigits * 0.556 * l.numPt) * 25.4) / 72 + l.gapMm + (isA4 ? 2.4 : 1.9);
          expect(needMm, `${sizeCount} sizes, ${maxDigits} digits, a4=${isA4}`).toBeLessThanOrEqual(pickListColumnWidthsMm(sizeCount).sizeMm);
        }
      }
    }
  });

  it("column widths as the browser lays them out (no Total column, Dec 2026)", () => {
    expect(pickListSizeColPercent(8)).toBe(10);
    expect(pickListSizeColPercent(30)).toBe(4.5);
    expect(pickListColumnWidthsMm(8).sizeMm).toBeCloseTo(28.5, 1);
    expect(pickListColumnWidthsMm(13).sizeMm).toBeCloseTo(17.45, 1);
    expect(pickListColumnWidthsMm(18).sizeMm).toBeCloseTo(12.7, 1);
    expect(pickListColumnWidthsMm(8).articleMm).toBeCloseTo(45.6, 1);
    expect(pickListColumnWidthsMm(18).articleMm).toBeCloseTo(45.15, 1);
  });

  it("counts the digits of the longest figure", () => {
    expect(pickListMaxDigits([])).toBe(1);
    expect(pickListMaxDigits([5, 22, 1])).toBe(2);
    expect(pickListMaxDigits([5, 1704])).toBe(4);
    expect(pickListMaxDigits([-12, 3])).toBe(3);
  });
});
