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

/**
 * Patel R Choice PUR/26-27/11: ST KURTIS, new item 35560 (generated, nothing sold yet), bought at
 * four sale prices on one bill. Each price must be its own row on barcode 35560; updating the
 * unused row in place put all four lines on one row with the last price.
 */
const variant = {
  id: "sku-35560",
  product_id: "prod-kurti",
  size: "None",
  color: null,
  barcode: "35560",
  barcode_source: "generated",
  pur_price: 250,
  sale_price: 499,
  mrp: null,
  created_at: "2026-12-14T09:00:00.000Z",
};
const product = {
  id: "prod-kurti",
  product_name: "ST KURTIS",
  brand: null,
  category: "CLOTHS/GARMENTS",
  color: null,
  style: null,
  hsn_code: null,
  gst_per: 5,
  purchase_gst_percent: 5,
  sale_gst_percent: 5,
  uom: "NOS",
  requires_imei: false,
  default_pur_price: 250,
  default_sale_price: 499,
};

function list(rows: unknown[]) {
  const c: Record<string, unknown> = {};
  const self = () => c;
  for (const k of ["select", "eq", "in", "is", "limit", "order", "range", "neq", "not"]) c[k] = self;
  c.maybeSingle = () => Promise.resolve({ data: rows[0] ?? null, error: null });
  c.single = () => Promise.resolve({ data: rows[0] ?? null, error: null });
  c.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve({ data: rows, error: null }).then(resolve, reject);
  return c;
}

describe("one bill, one new item at several sale prices", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    let n = 0;
    rpcMock.mockResolvedValue({ data: "35999", error: null });
    fromMock.mockImplementation((table: string) => {
      if (table === "purchase_items" || table === "sale_items") return list([]);
      if (table === "product_variants") {
        const c = list([variant]);
        c.insert = (...args: unknown[]) => {
          insertMock(...args);
          const payload = (Array.isArray(args[0]) ? args[0][0] : args[0]) as Record<string, unknown>;
          n += 1;
          return list([{ ...variant, ...payload, id: `sku-fork-${n}`, product_id: `prod-fork-${n}` }]);
        };
        return c;
      }
      if (table === "products") {
        const c = list([product]);
        c.insert = () => list([{ ...product, id: `prod-fork-${n + 1}` }]);
        return c;
      }
      throw new Error(`unexpected table ${table}`);
    });
  });

  it("keeps the item's own price on the item and forks the other prices", async () => {
    const line = (sale: number) => ({
      organizationId: "org-prc",
      variantId: "sku-35560",
      productId: "prod-kurti",
      barcode: "35560",
      incomingPurPrice: 250,
      incomingSalePrice: sale,
      sameBarcodeSeries: true,
    });
    const results = await resolveVariantsForIncomingPriceTiers([line(499), line(1499), line(1299), line(1399)]);

    expect(results[0]?.variantId).toBe("sku-35560");
    const others = results.slice(1);
    expect(others.every((r) => r && r.variantId !== "sku-35560" && r.forked)).toBe(true);
    expect(new Set(others.map((r) => r?.variantId)).size).toBe(3);
    expect(insertMock).toHaveBeenCalledTimes(3);
  });

  it("one new price alone still updates the unused item in place", async () => {
    const results = await resolveVariantsForIncomingPriceTiers([
      {
        organizationId: "org-prc",
        variantId: "sku-35560",
        productId: "prod-kurti",
        barcode: "35560",
        incomingPurPrice: 250,
        incomingSalePrice: 599,
        sameBarcodeSeries: true,
      },
    ]);
    expect(results[0]).toMatchObject({ variantId: "sku-35560", forked: false });
    expect(insertMock).not.toHaveBeenCalled();
  });
});
