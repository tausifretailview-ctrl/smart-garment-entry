import { beforeEach, describe, expect, it, vi } from "vitest";

const fromMock = vi.fn();
const insertMock = vi.fn();
const rpcMock = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (...args: unknown[]) => fromMock(...args),
    rpc: (...args: unknown[]) => rpcMock(...args),
  },
}));

import { resolveVariantsForIncomingPriceTiers } from "./purchaseVariantPriceTierFork";
import { resolvePurchaseLineItemsForPriceTiers } from "./syncVariantPriceFromPurchase";

type VariantRow = {
  id: string;
  product_id: string;
  size: string;
  color: string | null;
  barcode: string | null;
  barcode_source?: string | null;
  pur_price: number | null;
  sale_price: number | null;
  mrp: number | null;
  created_at?: string | null;
};

function chainSelect(rows: unknown[]) {
  const c: Record<string, unknown> = {};
  const self = () => c;
  c.select = () => self();
  c.eq = () => self();
  c.in = () => self();
  c.is = () => self();
  c.maybeSingle = () => Promise.resolve({ data: rows[0] ?? null, error: null });
  c.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve({ data: rows, error: null }).then(resolve, reject);
  return c;
}

describe("resolveVariantsForIncomingPriceTiers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertMock.mockReset();
    rpcMock.mockReset();
  });

  it("resolves matching tiers without fork using batched reads", async () => {
    const variants: VariantRow[] = [
      {
        id: "sku-729",
        product_id: "prod-729",
        size: "M",
        color: null,
        barcode: "8901326331101",
        pur_price: 500,
        sale_price: 729,
        mrp: null,
      },
      {
        id: "sku-749",
        product_id: "prod-749",
        size: "M",
        color: null,
        barcode: "8901326331101",
        pur_price: 520,
        sale_price: 749,
        mrp: null,
      },
    ];

    fromMock.mockImplementation((table: string) => {
      if (table === "product_variants") return chainSelect(variants);
      if (table === "products") {
        return chainSelect([
          {
            id: "prod-729",
            product_name: "JOCKEY BRA",
            brand: "JOCKEY",
            category: "INNER",
            color: null,
            style: null,
            default_sale_price: 729,
          },
          {
            id: "prod-749",
            product_name: "JOCKEY BRA",
            brand: "JOCKEY",
            category: "INNER",
            color: null,
            style: null,
            default_sale_price: 749,
          },
        ]);
      }
      throw new Error(`unexpected table ${table}`);
    });

    const lines = Array.from({ length: 25 }, (_, i) => ({
      organizationId: "org-1",
      variantId: i % 2 === 0 ? "sku-729" : "sku-749",
      barcode: "8901326331101",
      incomingPurPrice: 500 + i,
      incomingSalePrice: i % 2 === 0 ? 729 : 749,
    }));

    const results = await resolveVariantsForIncomingPriceTiers(lines);

    expect(results).toHaveLength(25);
    expect(results.every(Boolean)).toBe(true);
    expect(results.filter((r) => r?.variantId === "sku-729")).toHaveLength(13);
    expect(results.filter((r) => r?.variantId === "sku-749")).toHaveLength(12);
    // Constant round-trips (not 25× per line): variants×2 + products×1 when no fork
    expect(fromMock.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it("400-line resolve stays a constant handful of reads (client, mocked I/O)", async () => {
    const variants: VariantRow[] = [
      {
        id: "sku-729",
        product_id: "prod-729",
        size: "M",
        color: null,
        barcode: "8901326331101",
        pur_price: 500,
        sale_price: 729,
        mrp: null,
      },
    ];
    fromMock.mockImplementation((table: string) => {
      if (table === "product_variants") return chainSelect(variants);
      if (table === "products") {
        return chainSelect([
          {
            id: "prod-729",
            product_name: "JOCKEY BRA",
            brand: "JOCKEY",
            category: "INNER",
            color: null,
            style: null,
            default_sale_price: 729,
          },
        ]);
      }
      throw new Error(`unexpected table ${table}`);
    });

    const lines = Array.from({ length: 400 }, () => ({
      organizationId: "org-1",
      variantId: "sku-729",
      barcode: "8901326331101",
      incomingPurPrice: 500,
      incomingSalePrice: 729,
    }));

    const started = performance.now();
    const results = await resolveVariantsForIncomingPriceTiers(lines);
    const elapsedMs = performance.now() - started;

    expect(results).toHaveLength(400);
    expect(results.every((r) => r?.variantId === "sku-729")).toBe(true);
    expect(fromMock.mock.calls.length).toBeLessThanOrEqual(3);
    expect(elapsedMs).toBeLessThan(250);
  });

  it("dedupes fork inserts for identical tier keys on multiple lines", async () => {
    const variants: VariantRow[] = [
      {
        id: "sku-729",
        product_id: "prod-729",
        size: "M",
        color: null,
        barcode: "8901326331101",
        barcode_source: "external",
        pur_price: 500,
        sale_price: 729,
        mrp: null,
      },
    ];

    const products = [
      {
        id: "prod-729",
        product_name: "JOCKEY BRA",
        brand: "JOCKEY",
        category: "INNER",
        color: null,
        style: null,
        hsn_code: "6108",
        gst_per: 5,
        purchase_gst_percent: 5,
        sale_gst_percent: 5,
        uom: "NOS",
        requires_imei: false,
        default_pur_price: 500,
        default_sale_price: 729,
      },
    ];

    fromMock.mockImplementation((table: string) => {
      if (table === "product_variants") {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                is: () => Promise.resolve({ data: variants, error: null }),
              }),
            }),
          }),
          insert: (...args: unknown[]) => {
            insertMock(...args);
            return {
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: {
                      id: "sku-new-749",
                      product_id: "prod-new-749",
                      size: "M",
                      color: null,
                      barcode: "8901326331101",
                      pur_price: 524,
                      sale_price: 749,
                      mrp: null,
                    },
                    error: null,
                  }),
              }),
            };
          },
        };
      }
      if (table === "products") {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                is: () => Promise.resolve({ data: products, error: null }),
              }),
            }),
          }),
          insert: () => ({
            select: () => ({
              single: () =>
                Promise.resolve({ data: { id: "prod-new-749" }, error: null }),
            }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    });

    const lines = Array.from({ length: 5 }, () => ({
      organizationId: "org-1",
      variantId: "sku-729",
      barcode: "8901326331101",
      incomingPurPrice: 524,
      incomingSalePrice: 749,
    }));

    const results = await resolveVariantsForIncomingPriceTiers(lines);

    expect(results.every((r) => r?.variantId === "sku-new-749")).toBe(true);
    expect(insertMock).toHaveBeenCalledTimes(1);
    const inserted = insertMock.mock.calls[0][0] as { barcode: string; barcode_source: string };
    expect(inserted.barcode).toBe("8901326331101");
    expect(inserted.barcode_source).toBe("external");
  });

  it("does not fork when the bill only fills empty MRP at the same sale price", async () => {
    const variants: VariantRow[] = [
      {
        id: "sku-jeans",
        product_id: "prod-jeans",
        size: "28",
        color: null,
        barcode: "450006800",
        barcode_source: "generated",
        pur_price: 750,
        sale_price: 1199,
        mrp: null,
      },
    ];

    fromMock.mockImplementation((table: string) => {
      if (table === "product_variants") return chainSelect(variants);
      if (table === "products") {
        return chainSelect([
          {
            id: "prod-jeans",
            product_name: "JEANS - NARROW - HASTY",
            brand: null,
            category: null,
            color: null,
            style: null,
            default_sale_price: 1199,
          },
        ]);
      }
      throw new Error(`unexpected table ${table}`);
    });

    const results = await resolveVariantsForIncomingPriceTiers([
      {
        organizationId: "org-chirag",
        variantId: "sku-jeans",
        barcode: "450006800",
        incomingPurPrice: 750,
        incomingSalePrice: 1199,
        incomingMrp: 1199,
      },
    ]);

    expect(results).toEqual([
      {
        variantId: "sku-jeans",
        productId: "prod-jeans",
        forked: false,
        barcode: "450006800",
      },
    ]);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("attaches a draft/edit line that already carries an existing generated barcode instead of forking a new product", async () => {
    const variants: VariantRow[] = [
      {
        id: "sku-jeans",
        product_id: "prod-jeans",
        size: "28",
        color: null,
        barcode: "450006800",
        barcode_source: "generated",
        pur_price: 750,
        sale_price: 1199,
        mrp: null,
      },
    ];

    fromMock.mockImplementation((table: string) => {
      if (table === "purchase_items") return chainSelect([{ sku_id: "sku-jeans" }]);
      if (table === "sale_items") return chainSelect([]);
      if (table === "product_variants") return chainSelect(variants);
      if (table === "products") {
        return chainSelect([
          {
            id: "prod-jeans",
            product_name: "JEANS - NARROW - HASTY",
            brand: null,
            category: null,
            color: null,
            style: null,
            default_sale_price: 1199,
          },
        ]);
      }
      throw new Error(`unexpected table ${table}`);
    });

    const results = await resolveVariantsForIncomingPriceTiers([
      {
        organizationId: "org-chirag",
        variantId: "sku-jeans",
        barcode: "450006800",
        incomingPurPrice: 750,
        incomingSalePrice: 1299,
        incomingMrp: 1299,
      },
    ]);

    expect(results[0]).toEqual({
      variantId: "sku-jeans",
      productId: "prod-jeans",
      forked: false,
      barcode: "450006800",
    });
    expect(insertMock).not.toHaveBeenCalled();
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("still forks a generated sibling when the line barcode is empty and the SKU has posted history", async () => {
    const variants: VariantRow[] = [
      {
        id: "sku-jeans",
        product_id: "prod-jeans",
        size: "28",
        color: null,
        barcode: "450006800",
        barcode_source: "generated",
        pur_price: 750,
        sale_price: 1199,
        mrp: null,
      },
    ];

    const products = [
      {
        id: "prod-jeans",
        product_name: "JEANS - NARROW - HASTY",
        brand: null,
        category: null,
        color: null,
        style: null,
        hsn_code: null,
        gst_per: 0,
        purchase_gst_percent: 0,
        sale_gst_percent: 0,
        uom: "NOS",
        requires_imei: false,
        default_pur_price: 750,
        default_sale_price: 1199,
      },
    ];

    rpcMock.mockResolvedValue({ data: "450006801", error: null });

    fromMock.mockImplementation((table: string) => {
      if (table === "purchase_items") return chainSelect([{ sku_id: "sku-jeans" }]);
      if (table === "sale_items") return chainSelect([]);
      if (table === "product_variants") {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                is: () => Promise.resolve({ data: variants, error: null }),
              }),
              eq: () => ({
                is: () => ({
                  limit: () => Promise.resolve({ data: [], error: null }),
                }),
              }),
            }),
          }),
          insert: (...args: unknown[]) => {
            insertMock(...args);
            const payload = args[0] as { barcode: string };
            return {
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: {
                      id: "sku-jeans-new",
                      product_id: "prod-jeans-new",
                      size: "28",
                      color: null,
                      barcode: payload.barcode,
                      barcode_source: "generated",
                      pur_price: 750,
                      sale_price: 1299,
                      mrp: 1299,
                    },
                    error: null,
                  }),
              }),
            };
          },
        };
      }
      if (table === "products") {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                is: () => Promise.resolve({ data: products, error: null }),
              }),
            }),
          }),
          insert: () => ({
            select: () => ({
              single: () =>
                Promise.resolve({ data: { id: "prod-jeans-new" }, error: null }),
            }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    });

    const results = await resolveVariantsForIncomingPriceTiers([
      {
        organizationId: "org-chirag",
        variantId: "sku-jeans",
        barcode: "",
        incomingPurPrice: 750,
        incomingSalePrice: 1299,
        incomingMrp: 1299,
      },
    ]);

    expect(results[0]).toEqual({
      variantId: "sku-jeans-new",
      productId: "prod-jeans-new",
      forked: true,
      barcode: "450006801",
    });
    expect(rpcMock).toHaveBeenCalledWith("generate_next_barcode", {
      p_organization_id: "org-chirag",
    });
    expect(insertMock).toHaveBeenCalledTimes(1);
    const inserted = insertMock.mock.calls[0][0] as {
      barcode: string;
      barcode_source: string;
    };
    expect(inserted.barcode).toBe("450006801");
    expect(inserted.barcode_source).toBe("generated");
    expect(inserted.barcode).not.toBe("450006800");
  });

  it("updates an unused generated SKU in place (CRIMSON PUNCH 420001739 sale 550 → 590)", async () => {
    const variants: VariantRow[] = [
      {
        id: "sku-739",
        product_id: "prod-punch",
        size: "None",
        color: null,
        barcode: "420001739",
        barcode_source: "generated",
        pur_price: 442.5,
        sale_price: 550,
        mrp: 0,
      },
    ];

    fromMock.mockImplementation((table: string) => {
      if (table === "purchase_items" || table === "sale_items") return chainSelect([]);
      if (table === "product_variants") return chainSelect(variants);
      if (table === "products") {
        return chainSelect([
          {
            id: "prod-punch",
            product_name: "07 CRIMSON PUNCH",
            brand: "SWISS BEAUTY",
            category: "COSMETICS",
            color: null,
            style: "LIQ. LIPSTICK",
            default_sale_price: 550,
          },
        ]);
      }
      throw new Error(`unexpected table ${table}`);
    });

    const results = await resolveVariantsForIncomingPriceTiers([
      {
        organizationId: "org-1",
        variantId: "sku-739",
        barcode: "420001739",
        incomingPurPrice: 442.5,
        incomingSalePrice: 590,
      },
    ]);

    expect(results).toEqual([
      {
        variantId: "sku-739",
        productId: "prod-punch",
        forked: false,
        barcode: "420001739",
      },
    ]);
    expect(insertMock).not.toHaveBeenCalled();
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("edit/resave of a draft line carrying an existing barcode stocks the pre-existing item, not a new product", async () => {
    const variants: VariantRow[] = [
      {
        id: "sku-existing",
        product_id: "prod-existing",
        size: "7",
        color: "BK",
        barcode: "0040017398",
        barcode_source: "generated",
        pur_price: 80,
        sale_price: 150,
        mrp: 164.5,
        created_at: "2026-01-15T00:00:00.000Z",
      },
      {
        id: "sku-new",
        product_id: "prod-new",
        size: "7",
        color: "BK",
        barcode: "0040019999",
        barcode_source: "generated",
        pur_price: 100,
        sale_price: 200,
        mrp: 200,
        created_at: "2026-09-10T00:00:00.000Z",
      },
    ];

    fromMock.mockImplementation((table: string) => {
      if (table === "product_variants") return chainSelect(variants);
      if (table === "products") {
        return chainSelect([
          {
            id: "prod-existing",
            product_name: "PUG42",
            brand: "PUG",
            category: "FOOTWEAR",
            color: "BK",
            style: "RLX",
            default_sale_price: 150,
          },
          {
            id: "prod-new",
            product_name: "PUG42",
            brand: "PUG",
            category: "FOOTWEAR",
            color: "BK",
            style: "RLX",
            default_sale_price: 200,
          },
        ]);
      }
      throw new Error(`unexpected table ${table}`);
    });

    const resolved = await resolvePurchaseLineItemsForPriceTiers("org-ks-footwear", [
      {
        sku_id: "sku-new",
        product_id: "prod-new",
        barcode: "0040017398",
        size: "7",
        pur_price: 100,
        sale_price: 200,
        mrp: 200,
      },
    ]);

    expect(resolved).toHaveLength(1);
    expect(resolved[0].sku_id).toBe("sku-existing");
    expect(resolved[0].product_id).toBe("prod-existing");
    expect(resolved[0].barcode).toBe("0040017398");
    expect(insertMock).not.toHaveBeenCalled();
    expect(rpcMock).not.toHaveBeenCalled();
  });
  describe("Mobile ERP: same product, different IMEI, new price on the bill", () => {
    const imeiUnit: VariantRow = {
      id: "sku-imei-2",
      product_id: "prod-phone",
      size: "None",
      color: "BLACK",
      barcode: "356938035643809",
      barcode_source: "external",
      pur_price: 12000,
      sale_price: 14000,
      mrp: 15000,
    };
    const phoneProduct = {
      id: "prod-phone",
      product_name: "REDMI 13 5G",
      brand: "XIAOMI",
      category: "MOBILE",
      color: null,
      style: null,
      hsn_code: "8517",
      gst_per: 18,
      purchase_gst_percent: 18,
      sale_gst_percent: 18,
      uom: "NOS",
      requires_imei: true,
      default_pur_price: 13000,
      default_sale_price: 16000,
    };

    it("keeps the IMEI unit instead of inserting a duplicate on the same product", async () => {
      fromMock.mockImplementation((table: string) => {
        if (table === "product_variants") {
          return {
            ...chainSelect([imeiUnit]),
            insert: (...args: unknown[]) => {
              insertMock(...args);
              throw new Error("must not insert a duplicate product/color/size/barcode row");
            },
          };
        }
        if (table === "products") return chainSelect([phoneProduct]);
        throw new Error(`unexpected table ${table}`);
      });

      const [result] = await resolveVariantsForIncomingPriceTiers([
        {
          organizationId: "org-1",
          variantId: "sku-imei-2",
          barcode: "356938035643809",
          size: "None",
          incomingPurPrice: 13000,
          incomingSalePrice: 16000,
        },
      ]);

      expect(insertMock).not.toHaveBeenCalled();
      expect(result).toEqual({
        variantId: "sku-imei-2",
        productId: "prod-phone",
        forked: false,
        barcode: "356938035643809",
      });
    });

    it("attaches to the live row when the fork insert hits the unique index (23505)", async () => {
      const tierProduct = { ...phoneProduct, id: "prod-phone-16000" };
      const liveOnTierProduct: VariantRow = {
        ...imeiUnit,
        id: "sku-imei-2-tier",
        product_id: "prod-phone-16000",
      };
      let inserted = false;
      fromMock.mockImplementation((table: string) => {
        if (table === "product_variants") {
          return {
            ...chainSelect(inserted ? [liveOnTierProduct] : [imeiUnit]),
            insert: (...args: unknown[]) => {
              insertMock(...args);
              inserted = true;
              return {
                select: () => ({
                  single: () =>
                    Promise.resolve({
                      data: null,
                      error: {
                        code: "23505",
                        message:
                          'duplicate key value violates unique constraint "product_variants_active_product_color_size_barcode_idx"',
                      },
                    }),
                }),
              };
            },
          };
        }
        if (table === "products") {
          return chainSelect([{ ...phoneProduct, default_sale_price: 14000 }, tierProduct]);
        }
        throw new Error(`unexpected table ${table}`);
      });

      const [result] = await resolveVariantsForIncomingPriceTiers([
        {
          organizationId: "org-1",
          variantId: "sku-imei-2",
          size: "None",
          incomingPurPrice: 13000,
          incomingSalePrice: 16000,
        },
      ]);

      expect(insertMock).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        variantId: "sku-imei-2-tier",
        productId: "prod-phone-16000",
        forked: true,
        barcode: "356938035643809",
      });
    });
  });
});

describe("wholesale, no barcode: a new rate stays on the colour's own row (Dec 2026)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertMock.mockReset();
    rpcMock.mockReset();
  });

  const row: VariantRow = {
    id: "red-row",
    product_id: "p-shirt",
    size: "None",
    color: "RED",
    barcode: "",
    barcode_source: "none",
    pur_price: 390,
    sale_price: 520,
    mrp: null,
  };
  const products = [
    { id: "p-shirt", product_name: "SHIRT 101", brand: "ACME", category: null, color: null, style: null, default_sale_price: 520 },
  ];

  it("a row made without a barcode is never split for a new rate", async () => {
    // The row was bought before (posted history): the old code made a new row for the new rate.
    fromMock.mockImplementation((table: string) =>
      chainSelect(table === "products" ? products : table === "purchase_items" ? [{ sku_id: "red-row" }] : table === "sale_items" ? [] : [row]),
    );
    const [result] = await resolveVariantsForIncomingPriceTiers([
      { organizationId: "org-1", variantId: "red-row", incomingPurPrice: 435, incomingSalePrice: 580 },
    ]);
    expect(result).toMatchObject({ variantId: "red-row", productId: "p-shirt", forked: false });
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("keepSameRow on save keeps every line on its row (a generated row too)", async () => {
    const generated = { ...row, barcode: "90001001", barcode_source: "generated" };
    fromMock.mockImplementation((table: string) =>
      chainSelect(table === "products" ? products : table === "purchase_items" ? [{ sku_id: "red-row" }] : table === "sale_items" ? [] : [generated]),
    );
    const lines = [{ sku_id: "red-row", product_id: "p-shirt", barcode: "", pur_price: 435, sale_price: 580 }];
    const out = await resolvePurchaseLineItemsForPriceTiers("org-1", lines, "2026-12-02", { keepSameRow: true });
    expect(out[0].sku_id).toBe("red-row");
    expect(rpcMock).not.toHaveBeenCalled();
  });
});

describe("tier context reads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function recordingChain(table: string, rowsFor: (col: string, ids: string[]) => unknown[], log: string[]) {
    const c: Record<string, unknown> = {};
    let col = "";
    let ids: string[] = [];
    const self = () => c;
    c.select = () => self();
    c.eq = () => self();
    c.is = () => self();
    c.in = (k: string, v: string[]) => {
      col = k;
      ids = v;
      return self();
    };
    c.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
      log.push(`${table}.${col}:${ids.join("|")}`);
      return Promise.resolve({ data: rowsFor(col, ids), error: null }).then(resolve, reject);
    };
    return c;
  }

  const variant = (id: string, productId: string, barcode: string, sale: number) => ({
    id,
    product_id: productId,
    size: "M",
    color: null,
    barcode,
    barcode_source: "manufacturer",
    pur_price: 100,
    sale_price: sale,
    mrp: null,
  });
  const product = (id: string) => ({ id, product_name: `P ${id}`, brand: null, category: null, color: null, style: null });

  it("reads the lines' products with the variants, and only another product afterwards", async () => {
    const log: string[] = [];
    let releaseVariants: () => void = () => {};
    const variantsHeld = new Promise<void>((r) => {
      releaseVariants = r;
    });
    const variants = [variant("v1", "p1", "111", 200), variant("v9", "p9", "999", 200)];
    fromMock.mockImplementation((table: string) => {
      const c = recordingChain(
        table,
        (col, ids) =>
          table === "product_variants"
            ? variants.filter((v) => (col === "id" ? ids.includes(v.id) : ids.includes(v.barcode)))
            : ids.map(product),
        log,
      );
      if (table !== "product_variants") return c;
      // Variant reads answer only when released: the products read must already be on its way.
      const then = c.then as (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise<unknown>;
      c.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
        variantsHeld.then(() => then(res, rej));
      return c;
    });

    const liveBarcodes = new Map<string, string>();
    const pending = resolveVariantsForIncomingPriceTiers(
      [
        { organizationId: "org-1", variantId: "v1", productId: "p1", barcode: "111", incomingPurPrice: 100, incomingSalePrice: 200 },
        // Barcode held by another product's item: its product is read after the variants.
        { organizationId: "org-1", productId: "p1", barcode: "999", incomingPurPrice: 100, incomingSalePrice: 200 },
      ],
      { liveBarcodes },
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(log).toEqual(["products.id:p1"]);
    releaseVariants();
    const results = await pending;

    expect(results.map((r) => r?.variantId)).toEqual(["v1", "v9"]);
    expect(log.filter((l) => l.startsWith("products"))).toEqual(["products.id:p1", "products.id:p9"]);
    expect(Object.fromEntries(liveBarcodes)).toEqual({ v1: "111", v9: "999" });
  });

  it("makes no second products read when every variant is on its line's product", async () => {
    const log: string[] = [];
    const variants = [variant("v1", "p1", "111", 200), variant("v2", "p1", "112", 200)];
    fromMock.mockImplementation((table: string) =>
      recordingChain(
        table,
        (col, ids) =>
          table === "product_variants"
            ? variants.filter((v) => (col === "id" ? ids.includes(v.id) : ids.includes(v.barcode)))
            : ids.map(product),
        log,
      ),
    );

    await resolveVariantsForIncomingPriceTiers([
      { organizationId: "org-1", variantId: "v1", productId: "p1", barcode: "111", incomingPurPrice: 100, incomingSalePrice: 200 },
      { organizationId: "org-1", variantId: "v2", productId: "p1", barcode: "112", incomingPurPrice: 100, incomingSalePrice: 200 },
    ]);

    expect(log.filter((l) => l.startsWith("products"))).toEqual(["products.id:p1"]);
  });
});
