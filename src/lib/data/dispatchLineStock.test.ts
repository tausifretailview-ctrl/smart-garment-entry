import { describe, expect, it, vi } from "vitest";
import { groupDispatchLines, toDispatchLines, type DispatchLine } from "@/lib/dispatchApp";
import { addDispatchLineStock, mergeDispatchLineStock } from "./dispatchLineStock";

// DEEJAY & SONS, stock file of 26 Dec 2026: HASLEY ADV has one product per MRP.
const groups = [
  { id: "g610", group_name: "6X10" },
  { id: "g810", group_name: "8X10" },
  { id: "g611", group_name: "6X11" },
];
const product = (id: string, product_name: string, size_group_id: string | null, brand = "CAMPUS") => ({ id, product_name, brand, size_group_id });
const variant = (id: string, product_id: string, color: string, size: string, stock_qty: number) => ({ id, product_id, color, size, stock_qty });
const line = (id: string, product_id: string, variant_id: string | null, product_name: string, color: string, size: string, order_qty = 1) => ({
  id, product_id, variant_id, product_name, color, size, order_qty,
});
const TEAL = "L.GREY/D.TEAL";
const rowsOf = (lines: DispatchLine[]) =>
  groupDispatchLines(lines).flatMap((g) => g.sections.flatMap((s) => s.rows.map((r) => [s.sizeGroup, r.color, r.size, r.qty, r.stock])));

describe("Dispatch app: stock of a size over every MRP", () => {
  const products = [product("h1399", "HASLEY ADV", "g610"), product("h1499", "HASLEY ADV", "g610"), product("h", "HASLEY", "g610")];
  const variants = [
    variant("a9", "h1399", TEAL, "9", 3),
    variant("b9", "h1499", TEAL, "09", 29),
    variant("b10", "h1499", TEAL, "10", 28),
    variant("other", "h", TEAL, "9", 500),
  ];

  it("adds the MRP that is not on the order", () => {
    const lines = toDispatchLines([line("1", "h1399", "a9", "HASLEY ADV", TEAL, "9"), line("2", "h1499", "b10", "HASLEY ADV", TEAL, "10")]);
    expect(rowsOf(mergeDispatchLineStock(lines, products, variants, groups))).toEqual([
      ["6X10", TEAL, "9", 1, 32],
      ["6X10", TEAL, "10", 1, 28],
    ]);
  });

  it("one row and one total when the order has the size at both MRPs, or twice", () => {
    const lines = toDispatchLines([
      line("1", "h1399", "a9", "HASLEY ADV", TEAL, "9", 2),
      line("2", "h1499", "b9", "HASLEY ADV", TEAL, "9", 3),
      line("3", "h1499", "b9", "HASLEY ADV", TEAL, "9", 1),
    ]);
    expect(rowsOf(mergeDispatchLineStock(lines, products, variants, groups))).toEqual([["6X10", TEAL, "9", 6, 32]]);
  });

  it("keeps the same size of two size groups apart (kids 8, adult 8)", () => {
    const bingo = [product("kids", "BINGO VELCRO", "g810"), product("adult", "BINGO VELCRO", "g611"), product("adult2", "BINGO VELCRO", "g611")];
    const stock = [variant("k8", "kids", "NAVY", "8", 4), variant("d8", "adult", "NAVY", "8", 7), variant("e8", "adult2", "NAVY", "8", 2)];
    const lines = toDispatchLines([line("1", "kids", "k8", "BINGO VELCRO", "NAVY", "8"), line("2", "adult", "d8", "BINGO VELCRO", "NAVY", "8")]);
    expect(rowsOf(mergeDispatchLineStock(lines, bingo, stock, groups))).toEqual([
      ["6X11", "NAVY", "8", 1, 9],
      ["8X10", "NAVY", "8", 1, 4],
    ]);
  });

  it("an MRP lot saved without a size group joins the article's only group with that size", () => {
    const mixed = [product("h1399", "HASLEY ADV", null), product("h1499", "HASLEY ADV", "g610")];
    const lines = toDispatchLines([line("1", "h1399", "a9", "HASLEY ADV", TEAL, "9"), line("2", "h1499", "b9", "HASLEY ADV", TEAL, "9")]);
    expect(rowsOf(mergeDispatchLineStock(lines, mixed, variants, groups))).toEqual([["6X10", TEAL, "9", 2, 32]]);
  });

  /** Answers each read by table; `fail` names a table + filter that errors. */
  const fakeDb = (fail?: "siblings" | "all") => ({
    from: (table: string) => {
      let sibling = false;
      const q = {
        select: () => q,
        in: (col: string, _ids: string[]) => {
          if (col === "product_id") sibling = true;
          return q;
        },
        eq: () => q,
        is: () => q,
        or: () => {
          sibling = true;
          return q;
        },
        order: () => q,
        range: async () => {
          if (fail === "all" || (fail === "siblings" && sibling)) return { data: null, error: { message: "network" } };
          if (table === "products") return { data: sibling ? products : products.slice(0, 1), error: null };
          return { data: sibling ? variants : variants.slice(0, 1), error: null };
        },
      };
      return q;
    },
  });
  const one = toDispatchLines([line("1", "h1399", "a9", "HASLEY ADV", TEAL, "9")]);

  it("reads the article's other MRPs, and still opens when a read fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const read = async () => groups;
    expect((await addDispatchLineStock(fakeDb(), "org", one, read))[0]).toMatchObject({ brand: "CAMPUS", sizeGroup: "6X10", stock: 32 });
    // Other MRPs not read: the item's own stock. Nothing read: the line as it is.
    expect((await addDispatchLineStock(fakeDb("siblings"), "org", one, read))[0]).toMatchObject({ brand: "CAMPUS", stock: 3 });
    expect(await addDispatchLineStock(fakeDb("all"), "org", one, () => Promise.reject(new Error("network")))).toEqual(one);
    warn.mockRestore();
  });
});
