import { describe, expect, it, vi } from "vitest";
import {
  describeGroupBarcodeProduct,
  groupProductByBarcode,
  isShortNumericProductCode,
  toGroupBarcodeProduct,
} from "./orgGroupBarcodes";

/** SQL 186: Purchase loads a barcode another shop of the group has (PRC barcode 196). */
describe("groupProductByBarcode", () => {
  const found = {
    status: "found",
    barcode: "196",
    product_name: "BLUE OLIVES SHIRTS",
    shop: "PRCW",
    items: 3,
    sale_prices: [499, "599", 699],
  };

  it("passes shop, barcode and load to the server", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ...found, status: "loaded" }, error: null });
    const r = await groupProductByBarcode({ rpc }, "org-1", " 196 ", true);
    expect(rpc).toHaveBeenCalledWith("org_group_product_by_barcode", {
      p_organization_id: "org-1",
      p_barcode: "196",
      p_load: true,
    });
    expect(r).toEqual({ ...found, status: "loaded", sale_prices: [499, 599, 699] });
  });

  it("is null when the switch is off / no other shop has it", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null });
    expect(await groupProductByBarcode({ rpc }, "org-1", "196", false)).toBeNull();
  });

  it("is null (old behaviour) when SQL 186 is not run", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function public.org_group_product_by_barcode" },
    });
    expect(await groupProductByBarcode({ rpc }, "org-1", "196", false)).toBeNull();
  });

  it("throws other errors", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "42501", message: "Not a member of this shop" } });
    await expect(groupProductByBarcode({ rpc }, "org-1", "196", true)).rejects.toThrow("Not a member");
  });

  it("does not call the server for a blank barcode", async () => {
    const rpc = vi.fn();
    expect(await groupProductByBarcode({ rpc }, "org-1", "  ", false)).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects unknown shapes", () => {
    expect(toGroupBarcodeProduct({ status: "weird", barcode: "1" })).toBeNull();
    expect(toGroupBarcodeProduct({ status: "found", barcode: "" })).toBeNull();
  });

  it("describes the product for the purchase search", () => {
    expect(describeGroupBarcodeProduct(toGroupBarcodeProduct(found)!)).toBe(
      "BLUE OLIVES SHIRTS in PRCW (3 prices: 499, 599, 699)",
    );
    expect(describeGroupBarcodeProduct(toGroupBarcodeProduct({ ...found, items: 1 })!)).toBe(
      "BLUE OLIVES SHIRTS in PRCW",
    );
  });
});

describe("isShortNumericProductCode", () => {
  it("accepts PRC short codes", () => {
    expect(isShortNumericProductCode("126")).toBe(true);
    expect(isShortNumericProductCode("1")).toBe(true);
    expect(isShortNumericProductCode("35553")).toBe(true);
  });
  it("rejects names, leading zero and long codes", () => {
    expect(isShortNumericProductCode("kurti")).toBe(false);
    expect(isShortNumericProductCode("012")).toBe(false);
    expect(isShortNumericProductCode("12345678")).toBe(false);
    expect(isShortNumericProductCode("")).toBe(false);
  });
});
