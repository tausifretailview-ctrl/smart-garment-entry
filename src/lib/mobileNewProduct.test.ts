import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import {
  buildGridCells,
  cellKey,
  copyColourQtyToAll,
  NO_SIZE,
  sizesOfGroups,
  validateNewProduct,
  type NewProductForm,
} from "@/lib/mobileNewProduct";

const form = (over: Partial<NewProductForm> = {}): NewProductForm => ({
  productName: "SWEET HEART",
  brand: "JINDAL",
  category: "",
  style: "",
  hsnCode: "",
  gstPercent: 5,
  purPrice: 100,
  salePrice: 150,
  mrp: 199,
  uom: "NOS",
  sizeGroupId: null,
  ...over,
});

describe("sizesOfGroups", () => {
  it("keeps group order and drops repeats across groups", () => {
    expect(sizesOfGroups([{ sizes: ["6", "7", "8"] }, { sizes: "8, 9,10" }])).toEqual(["6", "7", "8", "9", "10"]);
  });
});

describe("buildGridCells", () => {
  it("makes colour × size cells and marks sizes the product has", () => {
    const cells = buildGridCells(["RED", "BLUE"], ["S", "M"], [
      { id: "v1", color: "red", size: "S", barcode: "9001", stock_qty: 4 },
    ]);
    expect(cells).toHaveLength(4);
    expect(cells[0]).toMatchObject({ color: "RED", size: "S", variantId: "v1", existingBarcode: "9001", stock: 4 });
    expect(cells[1].variantId).toBeNull();
  });

  it("keeps typed qty when a colour is added", () => {
    const first = buildGridCells(["RED"], ["S"], []).map((c) => ({ ...c, qty: 6 }));
    const next = buildGridCells(["RED", "BLUE"], ["S"], [], first);
    expect(next.find((c) => c.color === "RED")?.qty).toBe(6);
    expect(next.find((c) => c.color === "BLUE")?.qty).toBe(0);
  });

  it("no colour and no size gives one box of size None", () => {
    const cells = buildGridCells([], [], []);
    expect(cells).toEqual([expect.objectContaining({ color: "", size: NO_SIZE })]);
  });

  it("picks the price lot with most stock when a size has two rows", () => {
    const cells = buildGridCells([""], ["8"], [
      { id: "a", color: null, size: "8", barcode: "1", stock_qty: 1 },
      { id: "b", color: null, size: "8", barcode: "2", stock_qty: 9 },
    ]);
    expect(cells[0].variantId).toBe("b");
  });
});

describe("copyColourQtyToAll", () => {
  it("copies one colour's size qty to the other colours", () => {
    const cells = buildGridCells(["RED", "BLUE"], ["S", "M"], []).map((c) =>
      c.color === "RED" ? { ...c, qty: c.size === "S" ? 2 : 3 } : c,
    );
    const out = copyColourQtyToAll(cells, "RED");
    expect(out.find((c) => cellKey(c.color, c.size) === cellKey("BLUE", "M"))?.qty).toBe(3);
  });
});

describe("validateNewProduct", () => {
  const cells = buildGridCells(["RED"], ["S", "M"], []).map((c, i) => ({ ...c, qty: i === 0 ? 2 : 0 }));

  it("passes a normal auto-barcode product", () => {
    expect(validateNewProduct(form(), cells, "auto")).toBeNull();
  });

  it("needs a name, a sale price and some qty", () => {
    expect(validateNewProduct(form({ productName: " " }), cells, "auto")).toMatch(/name/);
    expect(validateNewProduct(form({ salePrice: 0 }), cells, "auto")).toMatch(/sale price/);
    expect(validateNewProduct(form(), cells.map((c) => ({ ...c, qty: 0 })), "auto")).toMatch(/qty/);
  });

  it("refuses MRP below sale price", () => {
    expect(validateNewProduct(form({ mrp: 100 }), cells, "auto")).toMatch(/MRP/);
  });

  it("scan mode needs a barcode on every new size with qty", () => {
    expect(validateNewProduct(form(), cells, "scan")).toMatch(/Scan the barcode for RED size S/);
    const scanned = cells.map((c) => (c.qty ? { ...c, barcode: "8901234567890" } : c));
    expect(validateNewProduct(form(), scanned, "scan")).toBeNull();
  });

  it("refuses one barcode typed on two sizes", () => {
    const two = cells.map((c) => ({ ...c, qty: 1, barcode: "555" }));
    expect(validateNewProduct(form(), two, "auto")).toMatch(/same barcode/);
  });
});
