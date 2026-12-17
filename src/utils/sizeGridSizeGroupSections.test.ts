import { describe, expect, it } from "vitest";
import { mergeSizeColorVariantsForGrid } from "./mergeSizeColorVariantsForGrid";
import { splitVariantsBySizeGroup } from "./sizeGridSizeGroupSections";
import { variantSizeGroupResolver } from "./saleOrderProductSearch";
import { vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));

const groups = [
  { id: "g8x10", group_name: "8X10", sizes: ["8", "9", "10"] },
  { id: "g11x1", group_name: "11X1", sizes: ["11", "12", "13", "1"] },
  { id: "g2x5", group_name: "2X5", sizes: ["2", "3", "4", "5"] },
  { id: "g6x11", group_name: "6X11", sizes: ["6", "7", "8", "9", "10", "11"] },
];
const names = Object.fromEntries(groups.map((g) => [g.id, g.group_name]));

describe("Sale Order size window by size group", () => {
  // BINGO VELCRO at DEEJAY: kids product (8X10, also holds 2-5 and 11), adult product (6X11).
  const rows = [
    ...["2", "3", "4", "5", "8", "9", "10", "11"].map((size) => ({ id: `k${size}`, product_id: "kids", size, color: "BLACK", stock_qty: 5 })),
    { id: "k8b", product_id: "kids", size: "8", color: "BLACK", stock_qty: 1 },
    ...["6", "7", "8", "9", "10", "11"].map((size) => ({ id: `a${size}`, product_id: "adult", size, color: "BLACK", stock_qty: 10 })),
  ];
  const own = new Map<string, string | null>([
    ["kids", "g8x10"],
    ["adult", "g6x11"],
  ]);
  const groupOf = variantSizeGroupResolver(rows, own, groups);
  const cells = mergeSizeColorVariantsForGrid(rows, {
    sizeGroupOf: (v) => groupOf({ product_id: v.product_id!, size: v.size }),
  });

  it("kids 8 and adult 8 are two boxes; two barcodes of kids 8 are one", () => {
    const eights = cells.filter((c) => c.size === "8");
    expect(eights.map((c) => [c.size_group_id, c.stock_qty]).sort()).toEqual([
      ["g6x11", 10],
      ["g8x10", 6],
    ]);
  });

  it("rows per size group with labels", () => {
    const sections = splitVariantsBySizeGroup(cells, names);
    expect(sections.map((s) => s.label)).toEqual(["2X5", "6X11", "8X10", "11X1"]);
    expect(sections.find((s) => s.label === "11X1")!.variants.map((v) => v.id)).toEqual(["k11"]);
    expect(sections.find((s) => s.label === "6X11")!.variants).toHaveLength(6);
  });

  it("one group or no names: one unlabelled row as before", () => {
    expect(splitVariantsBySizeGroup(cells)).toEqual([{ key: "all", label: null, variants: cells }]);
    const one = cells.filter((c) => c.size_group_id === "g6x11");
    expect(splitVariantsBySizeGroup(one, names)).toHaveLength(1);
    expect(splitVariantsBySizeGroup(one, names)[0].label).toBeNull();
  });
});
