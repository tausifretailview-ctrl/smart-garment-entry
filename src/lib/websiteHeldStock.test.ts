import { describe, expect, it } from "vitest";
import { websiteHeldStock, websiteHeldTotals, websiteHeldWarning, type WebsiteHeldOrder } from "./websiteHeldStock";
import { buildSizeStockGrid, sizeStockHeld } from "@/utils/sizeStockGrid";

const orders: WebsiteHeldOrder[] = [
  {
    id: "o1",
    customer_name: "TAUSIF PATEL",
    status: "new",
    order_lines: [{ variant_id: "lam-s", product_id: "lam", qty: 1, reserved: true }],
  },
  {
    id: "o2",
    customer_name: "Test",
    status: "contacted",
    order_lines: [
      { variant_id: "lam-s", product_id: "lam", qty: 2, reserved: true },
      { variant_id: "kh-m", product_id: "kh", qty: 1, reserved: true },
      // made to order: holds nothing
      { variant_id: "mto", product_id: "x", qty: 1, reserved: false },
    ],
  },
  // Billed / cancelled orders hold nothing.
  { id: "o3", customer_name: "Old", status: "converted", order_lines: [{ variant_id: "kh-m", qty: 5 }] },
  { id: "o4", customer_name: "Gone", status: "closed", order_lines: [{ variant_id: "kh-m", qty: 5 }] },
];

describe("websiteHeldStock", () => {
  it("adds up pieces held by Booked / Payment approved orders, per size, with the shoppers", () => {
    expect(websiteHeldStock(orders)).toEqual({
      "lam-s": { qty: 3, customers: ["TAUSIF PATEL", "Test"] },
      "kh-m": { qty: 1, customers: ["Test"] },
    });
  });

  it("leaves out the order POS is billing now", () => {
    expect(websiteHeldStock(orders, "o2")).toEqual({ "lam-s": { qty: 1, customers: ["TAUSIF PATEL"] } });
  });

  it("copes with no orders and with broken lines", () => {
    expect(websiteHeldStock(null)).toEqual({});
    expect(
      websiteHeldStock([{ id: "x", customer_name: null, status: "new", order_lines: "oops" }]),
    ).toEqual({});
  });

  it("counts pieces and orders for the report note", () => {
    expect(websiteHeldTotals(orders)).toEqual({ pieces: 4, orders: 2 });
    expect(websiteHeldTotals([])).toEqual({ pieces: 0, orders: 0 });
  });
});

describe("websiteHeldWarning", () => {
  const held = { qty: 1, customers: ["TAUSIF PATEL"] };

  it("warns when the counter sale uses a held piece", () => {
    const text = websiteHeldWarning({ productName: "LAM-109", size: "S", available: 1, requested: 1, held });
    expect(text).toContain("LAM-109 (S): 1 of 1 in stock is held for a website order (TAUSIF PATEL)");
    expect(text).toContain("Website → Order Book");
  });

  it("stays quiet while free pieces cover the sale", () => {
    expect(websiteHeldWarning({ productName: "LAM-109", size: "S", available: 3, requested: 2, held })).toBeNull();
    expect(websiteHeldWarning({ productName: "LAM-109", size: "S", available: 3, requested: 3, held })).not.toBeNull();
  });

  it("stays quiet when nothing is held", () => {
    expect(websiteHeldWarning({ productName: "A", available: 1, requested: 1, held: undefined })).toBeNull();
    expect(websiteHeldWarning({ productName: "A", available: 1, requested: 1, held: { qty: 0, customers: [] } })).toBeNull();
  });

  it("names up to two shoppers", () => {
    const text = websiteHeldWarning({
      productName: "A",
      available: 3,
      requested: 1,
      held: { qty: 3, customers: ["P", "Q", "R"] },
    });
    expect(text).toContain("3 of 3 in stock are held for website orders (P, Q +1 more)");
  });
});

describe("sizeStockHeld", () => {
  it("places held pieces on the Size Stock row and size", () => {
    const grid = buildSizeStockGrid([
      { id: "lam-s", size: "S", stock_qty: 1, color: "RED", products: { product_name: "LAM-109", brand: "" } },
      { id: "lam-m", size: "M", stock_qty: 2, color: "RED", products: { product_name: "LAM-109", brand: "" } },
      { id: "kh-m", size: "M", stock_qty: 1, color: "", products: { product_name: "KH-M0880", brand: "" } },
    ]);
    const held = sizeStockHeld(grid, websiteHeldStock(orders));
    const lamKey = grid.rows.find((r) => r.productName === "LAM-109")!.productKey;
    const khKey = grid.rows.find((r) => r.productName === "KH-M0880")!.productKey;
    expect(held.cells[lamKey]).toEqual({ S: 3 });
    expect(held.cells[khKey]).toEqual({ M: 1 });
    expect(held.rowTotals).toEqual({ [lamKey]: 3, [khKey]: 1 });
    expect(held.sizeTotals).toEqual({ S: 3, M: 1 });
    expect(held.total).toBe(4);
  });

  it("shows nothing for a grid saved before sizes carried their id", () => {
    expect(sizeStockHeld({}, websiteHeldStock(orders)).total).toBe(0);
  });
});
