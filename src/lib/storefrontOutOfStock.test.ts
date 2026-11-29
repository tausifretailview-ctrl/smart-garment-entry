import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  isStorefrontProductSoldOut,
  parseStorefrontHideOutOfStock,
  storefrontVisibleProducts,
} from "./storefrontOutOfStock";

const p = (id: string, stock_status: "in_stock" | "low_stock" | "out_of_stock", stock_left: number | null, variants?: Array<[string, number | null]>) => ({
  id,
  stock_status,
  stock_left,
  variants: variants?.map(([s, left]) => ({ stock_status: s as "in_stock" | "low_stock" | "out_of_stock", stock_left: left })),
});

describe("Website: remove out-of-stock products", () => {
  it("is off unless Website → Theme turns it on", () => {
    expect(parseStorefrontHideOutOfStock(null)).toBe(false);
    expect(parseStorefrontHideOutOfStock({})).toBe(false);
    expect(parseStorefrontHideOutOfStock({ storefront_hide_out_of_stock: { enabled: false } })).toBe(false);
    expect(parseStorefrontHideOutOfStock({ storefront_hide_out_of_stock: { enabled: true } })).toBe(true);
    expect(parseStorefrontHideOutOfStock({ storefront_hide_out_of_stock: true })).toBe(false);
  });

  it("a product is sold out only when no size has stock", () => {
    expect(isStorefrontProductSoldOut(p("a", "out_of_stock", 0))).toBe(true);
    expect(isStorefrontProductSoldOut(p("b", "in_stock", null))).toBe(false); // qty hidden above the threshold
    expect(isStorefrontProductSoldOut(p("c", "in_stock", 3, [["out_of_stock", 0], ["in_stock", 3]]))).toBe(false);
    expect(isStorefrontProductSoldOut(p("d", "low_stock", 0, [["out_of_stock", 0], ["in_stock", 0]]))).toBe(true);
  });

  it("on: the store leaves sold-out products out; off: shows everything", () => {
    const list = [p("a", "in_stock", 5), p("b", "out_of_stock", 0), p("c", "low_stock", 1, [["low_stock", 1], ["out_of_stock", 0]])];
    expect(storefrontVisibleProducts(list, true).map((x) => x.id)).toEqual(["a", "c"]);
    expect(storefrontVisibleProducts(list, false).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("the store applies it before building sections, and Website → Theme has the switch", () => {
    const client = readFileSync(join(process.cwd(), "src/storefront/storefrontClient.ts"), "utf8");
    expect(client).toMatch(/storefrontVisibleProducts\(\s*payload\.products/);
    expect(client.indexOf("storefrontVisibleProducts(")).toBeLessThan(client.indexOf("attachSectionsToPublicPayload(payload"));
    const panel = readFileSync(join(process.cwd(), "src/components/website/WebsiteThemePanel.tsx"), "utf8");
    expect(panel).toContain("<StoreOutOfStockSettings");
  });
});
