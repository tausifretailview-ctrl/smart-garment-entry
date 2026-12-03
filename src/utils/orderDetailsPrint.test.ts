import { describe, expect, it } from "vitest";
import { buildOrderDetails, money2, sizeRangeLabel } from "./orderDetailsPrint";

const line = (productName: string, color: string, size: string, qty: number, price = 1199, productId = "p-wikes") => ({
  productId,
  productName,
  color,
  size,
  qty,
  price,
});

describe("sale order Order Details print", () => {
  it("article heading with price and size-group range; one row per colour with sizes as size/qty", () => {
    const details = buildOrderDetails(
      [
        line("WIKES", "NAVY", "8", 2),
        line("WIKES", "NAVY", "6", 1),
        line("WIKES", "NAVY", "7", 1),
        line("WIKES", "NAVY", "9", 1),
        line("WIKES", "NAVY", "10", 1),
        line("WIKES", "BLACK", "7", 2),
        line("RIDER", "TAN", "4", 3, 899, "p-rider"),
      ],
      (id) => (id === "p-wikes" ? ["6", "7", "8", "9", "10"] : null),
    );
    expect(details.articles).toHaveLength(2);
    const [wikes, rider] = details.articles;
    expect(wikes.heading).toBe("WIKES - (1199.00) - (6X10)");
    expect(wikes.colours[0]).toMatchObject({ colour: "NAVY", sizeText: "6/1, 7/1, 8/2, 9/1, 10/1", qty: 6, amount: 7194 });
    expect(wikes.colours[1]).toMatchObject({ colour: "BLACK", sizeText: "7/2", qty: 2, amount: 2398 });
    expect(wikes).toMatchObject({ qty: 8, amount: 9592 });
    // One size ordered and no size group: no range part.
    expect(rider.heading).toBe("RIDER - (899.00)");
    expect(details.totalQty).toBe(11);
    expect(details.totalAmount).toBe(9592 + 2697);
    expect(money2(details.totalAmount)).toBe("12289.00");
  });

  it("per-size products (size and colour in the name) are one article; a different price is its own heading", () => {
    const details = buildOrderDetails([
      line("1990 (2945) 8 BROWN", "BROWN", "8", 1, 2945, "a"),
      line("1990 (2945) 9 BROWN", "BROWN", "9", 2, 2945, "b"),
      line("1990 (2845) 6 TAN", "TAN", "6", 1, 2845, "c"),
      line("1990 (2945) 7 TAN", "TAN", "7", 0, 2945, "d"), // nothing ordered: left out
    ]);
    expect(details.articles.map((a) => a.heading)).toEqual(["1990 - (2945.00) - (8X9)", "1990 - (2845.00)"]);
    expect(details.articles[0].colours).toEqual([
      { colour: "BROWN", sizes: [{ size: "8", qty: 1 }, { size: "9", qty: 2 }], sizeText: "8/1, 9/2", qty: 3, amount: 8835 },
    ]);
  });

  it("size range label", () => {
    expect(sizeRangeLabel(["6", "7", "8", "9", "10"])).toBe("6X10");
    expect(sizeRangeLabel(["S", "M", "L", "XL"])).toBe("SXXL");
    expect(sizeRangeLabel(["None"])).toBe("");
    expect(sizeRangeLabel([])).toBe("");
  });
});
