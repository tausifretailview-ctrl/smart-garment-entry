import { describe, expect, it, vi, beforeEach } from "vitest";

const updateMock = vi.fn();
const eqCalls: unknown[][] = [];

const resolveMock = vi.fn();
const resolveManyMock = vi.fn();
const inCalls: unknown[][] = [];
const fromCalls: string[] = [];
let failUpdateFor: ((ids: string[]) => boolean) | null = null;

vi.mock("@/utils/purchaseVariantPriceTierFork", () => ({
  resolveVariantForIncomingPriceTier: (...args: unknown[]) => resolveMock(...args),
  resolveVariantsForIncomingPriceTiers: (...args: unknown[]) => resolveManyMock(...args),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn((table: string) => {
      fromCalls.push(table);
      let ids: string[] = [];
      const chain: Record<string, unknown> = {};
      const self = () => chain;
      chain.update = (...args: unknown[]) => {
        updateMock(...args);
        return self();
      };
      chain.eq = (...args: unknown[]) => {
        eqCalls.push(args);
        return self();
      };
      chain.in = (...args: unknown[]) => {
        inCalls.push(args);
        ids = args[1] as string[];
        return self();
      };
      chain.is = () => self();
      chain.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve({
          error: failUpdateFor && ids.length && failUpdateFor(ids) ? { message: "boom" } : null,
        }).then(resolve);
      return chain;
    }),
  },
}));

import {
  LAST_PURCHASE_UPDATE_ID_CHUNK,
  groupLastPurchaseUpdates,
  resolvePurchaseLineItemsForPriceTiers,
  syncLastPurchaseFromBillLines,
  syncVariantPriceFromPurchase,
} from "./syncVariantPriceFromPurchase";

describe("syncVariantPriceFromPurchase", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    eqCalls.length = 0;
    resolveMock.mockReset();
  });

  it("updates master and last_purchase sale/pur prices on the resolved variant", async () => {
    resolveMock.mockResolvedValue({
      variantId: "sku-1",
      productId: "prod-1",
      forked: false,
    });

    const result = await syncVariantPriceFromPurchase({
      barcode: "8901326331101",
      purPrice: 510,
      salePrice: 729,
      organizationId: "org-1",
      variantId: "sku-1",
      purchaseDate: "2026-08-27",
    });

    expect(result).toEqual({
      variantId: "sku-1",
      productId: "prod-1",
      forked: false,
      barcode: undefined,
    });
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        pur_price: 510,
        sale_price: 729,
        last_purchase_pur_price: 510,
        last_purchase_sale_price: 729,
      }),
    );
    expect(eqCalls.some((args) => args[0] === "id" && args[1] === "sku-1")).toBe(true);
  });

  it("forks to a new variant id when sale tier differs (729 → 749)", async () => {
    resolveMock.mockResolvedValue({
      variantId: "sku-749",
      productId: "prod-749",
      forked: true,
    });

    const result = await syncVariantPriceFromPurchase({
      barcode: "8901326331101",
      purPrice: 524,
      salePrice: 749,
      organizationId: "org-1",
      variantId: "sku-729",
      purchaseDate: "2026-08-27",
    });

    expect(result?.forked).toBe(true);
    expect(result?.variantId).toBe("sku-749");
    expect(eqCalls.some((args) => args[0] === "id" && args[1] === "sku-749")).toBe(true);
    expect(eqCalls.some((args) => args[0] === "id" && args[1] === "sku-729")).toBe(false);
  });

  it("skips when sale price is not positive", async () => {
    await syncVariantPriceFromPurchase({
      barcode: "8901326331101",
      purPrice: 510,
      salePrice: 0,
      organizationId: "org-1",
      variantId: "sku-1",
    });
    expect(resolveMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });
});

describe("syncLastPurchaseFromBillLines (grouped updates)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    eqCalls.length = 0;
    inCalls.length = 0;
    fromCalls.length = 0;
    failUpdateFor = null;
    resolveManyMock.mockReset();
  });

  const line = (sku: string, pur: number, sale: number, mrp?: number, purchaseItemId?: string) => ({
    sku_id: sku,
    product_id: "prod-1",
    barcode: `bc-${sku}`,
    pur_price: pur,
    sale_price: sale,
    mrp,
    purchaseItemId: purchaseItemId ?? `pi-${sku}`,
  });
  const same = (params: Array<{ variantId?: string }>) =>
    params.map((p) => ({ variantId: p.variantId, productId: "prod-1", forked: false }));

  it("sends one update for a whole size grid at the same prices", async () => {
    resolveManyMock.mockImplementation(async (p) => same(p));
    const items = ["s1", "s2", "s3", "s4", "s5", "s6"].map((s) => line(s, 300, 599, 799));

    const n = await syncLastPurchaseFromBillLines({ organizationId: "org-1", purchaseDate: "2026-12-04", items });

    expect(n).toBe(6);
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        pur_price: 300,
        sale_price: 599,
        last_purchase_pur_price: 300,
        last_purchase_sale_price: 599,
        mrp: 799,
        last_purchase_mrp: 799,
      }),
    );
    expect(inCalls).toEqual([["id", ["s1", "s2", "s3", "s4", "s5", "s6"]]]);
    expect(eqCalls).toContainEqual(["organization_id", "org-1"]);
    expect(fromCalls).not.toContain("purchase_items");
  });

  it("sends one update per distinct price set", async () => {
    resolveManyMock.mockImplementation(async (p) => same(p));
    const items = [line("a", 300, 599), line("b", 300, 599), line("c", 320, 649), line("d", 300, 599, 899)];

    await syncLastPurchaseFromBillLines({ organizationId: "org-1", items });

    expect(updateMock).toHaveBeenCalledTimes(3);
    const ids = inCalls.map((c) => c[1]);
    expect(ids).toContainEqual(["a", "b"]);
    expect(ids).toContainEqual(["c"]);
    expect(ids).toContainEqual(["d"]);
  });

  it("splits a large group into id chunks", async () => {
    resolveManyMock.mockImplementation(async (p) => same(p));
    const items = Array.from({ length: LAST_PURCHASE_UPDATE_ID_CHUNK + 5 }, (_, i) => line(`v${i}`, 100, 200));

    await syncLastPurchaseFromBillLines({ organizationId: "org-1", items });

    expect(inCalls.map((c) => (c[1] as string[]).length)).toEqual([LAST_PURCHASE_UPDATE_ID_CHUNK, 5]);
  });

  it("repoints purchase_items for forked lines only after their update succeeded", async () => {
    resolveManyMock.mockImplementation(async (p: Array<{ variantId?: string }>) =>
      p.map((x) =>
        x.variantId === "old-1"
          ? { variantId: "new-1", productId: "prod-2", forked: true }
          : x.variantId === "old-2"
            ? { variantId: "new-2", productId: "prod-1", forked: true }
            : { variantId: x.variantId, productId: "prod-1", forked: false },
      ),
    );
    failUpdateFor = (ids) => ids.includes("new-2");
    const items = [line("old-1", 300, 749), line("keep", 300, 599), line("old-2", 310, 799)];

    await syncLastPurchaseFromBillLines({ organizationId: "org-1", items });

    const repointEqs = eqCalls.filter((c) => c[0] === "id");
    expect(repointEqs).toEqual([["id", "pi-old-1"]]);
    expect(updateMock).toHaveBeenCalledWith({ sku_id: "new-1", product_id: "prod-2" });
  });

  it("a new bill resolved before the save is updated directly, without resolving again", async () => {
    const items = [line("s1", 300, 599), line("s2", 300, 599), line("skipped", 300, 599)];

    await syncLastPurchaseFromBillLines({
      organizationId: "org-1",
      items,
      resolvedSkuIds: new Set(["s1", "s2"]),
    });

    expect(resolveManyMock).not.toHaveBeenCalled();
    expect(inCalls).toEqual([["id", ["s1", "s2"]]]);
    expect(fromCalls).not.toContain("purchase_items");
  });

  it("skips lines with no resolved variant", async () => {
    resolveManyMock.mockImplementation(async (p: Array<{ variantId?: string }>) =>
      p.map((x) => (x.variantId === "gone" ? null : { variantId: x.variantId, productId: "prod-1", forked: false })),
    );
    await syncLastPurchaseFromBillLines({ organizationId: "org-1", items: [line("gone", 1, 2), line("ok", 1, 2)] });
    expect(inCalls).toEqual([["id", ["ok"]]]);
  });
});

describe("groupLastPurchaseUpdates", () => {
  it("writes the later line's prices when two lines land on one variant, and keeps both for repoint", () => {
    const a = { sku_id: "x", pur_price: 100, sale_price: 200, purchaseItemId: "p1" };
    const b = { sku_id: "y", pur_price: 110, sale_price: 220, purchaseItemId: "p2" };
    const r = { variantId: "v", productId: "prod", forked: true };
    const groups = groupLastPurchaseUpdates([a, b], [r, r], "2026-12-04T12:00:00.000Z");
    expect(groups).toHaveLength(1);
    expect(groups[0].updates).toMatchObject({ pur_price: 110, sale_price: 220 });
    expect(groups[0].entries[0].lines).toEqual([a, b]);
  });
});

describe("resolvePurchaseLineItemsForPriceTiers", () => {
  beforeEach(() => {
    resolveManyMock.mockReset();
  });

  it("sends each line's product, and reports the variants the lines end on", async () => {
    resolveManyMock.mockImplementation(async (params: Array<{ variantId?: string }>, opts?: { liveBarcodes?: Map<string, string> }) => {
      opts?.liveBarcodes?.set("a", "111");
      return params.map((p) =>
        p.variantId === "a"
          ? { variantId: "a", productId: "prod-1", forked: false }
          : p.variantId === "b"
            ? { variantId: "b2", productId: "prod-1", forked: true, barcode: "222" }
            : null,
      );
    });
    const liveBarcodes = new Map<string, string>();
    const resolvedSkuIds = new Set<string>();
    const lines = [
      { sku_id: "a", product_id: "prod-1", barcode: "111", pur_price: 1, sale_price: 2 },
      { sku_id: "b", product_id: "prod-1", barcode: "", pur_price: 1, sale_price: 3 },
      { sku_id: "gone", product_id: "prod-1", barcode: "333", pur_price: 1, sale_price: 2 },
    ];

    const out = await resolvePurchaseLineItemsForPriceTiers("org-1", lines, "2026-12-05", { liveBarcodes, resolvedSkuIds });

    expect(resolveManyMock.mock.calls[0][0].map((p: { productId?: string }) => p.productId)).toEqual([
      "prod-1",
      "prod-1",
      "prod-1",
    ]);
    expect(out.map((l) => l.sku_id)).toEqual(["a", "b2", "gone"]);
    expect([...resolvedSkuIds].sort()).toEqual(["a", "b2"]);
    expect(liveBarcodes.get("a")).toBe("111");
  });
});
