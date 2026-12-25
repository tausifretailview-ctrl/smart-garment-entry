import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  recycleUnsavedPurchaseProducts,
  resetRecycleUnsavedPurchaseProductsProbe,
  uniqueProductIds,
} from "./recycleUnsavedPurchaseProducts";

describe("recycleUnsavedPurchaseProducts", () => {
  beforeEach(() => resetRecycleUnsavedPurchaseProductsProbe());

  it("sends unique ids once and returns the recycled count", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 2, error: null });
    const n = await recycleUnsavedPurchaseProducts({ rpc }, "org1", ["p1", "p1", "", null, " p2 "]);
    expect(n).toBe(2);
    expect(rpc).toHaveBeenCalledWith("recycle_unsaved_purchase_products", {
      p_organization_id: "org1",
      p_product_ids: ["p1", "p2"],
    });
  });

  it("does nothing without a shop or ids", async () => {
    const rpc = vi.fn();
    expect(await recycleUnsavedPurchaseProducts({ rpc }, "", ["p1"])).toBe(0);
    expect(await recycleUnsavedPurchaseProducts({ rpc }, "org1", [])).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("stops calling once the SQL is reported missing", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function" },
    });
    expect(await recycleUnsavedPurchaseProducts({ rpc }, "org1", ["p1"])).toBe(0);
    expect(await recycleUnsavedPurchaseProducts({ rpc }, "org1", ["p1"])).toBe(0);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("never throws on a network error", async () => {
    const rpc = vi.fn().mockRejectedValue(new Error("Failed to fetch"));
    expect(await recycleUnsavedPurchaseProducts({ rpc }, "org1", ["p1"])).toBe(0);
  });

  it("uniqueProductIds trims and drops blanks", () => {
    expect(uniqueProductIds([" a ", "a", undefined, "b"])).toEqual(["a", "b"]);
  });
});
