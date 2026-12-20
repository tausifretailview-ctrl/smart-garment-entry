import { describe, expect, it } from "vitest";
import { storefrontCacheUrls, STOREFRONT_CACHE_ORIGIN } from "./storefrontClient";

describe("storefrontCacheUrls", () => {
  const q = "/api/storefront?slug=ella-noor";
  it("bare inventoryshop.in store links ask the ERP host (no /api there)", () => {
    expect(storefrontCacheUrls("Ella-Noor ", "inventoryshop.in")).toEqual([`${STOREFRONT_CACHE_ORIGIN}${q}`]);
    expect(storefrontCacheUrls("ella-noor", "www.inventoryshop.in")).toEqual([`${STOREFRONT_CACHE_ORIGIN}${q}`]);
  });
  it("the ERP host and local dev use their own /api only", () => {
    expect(storefrontCacheUrls("ella-noor", "app.inventoryshop.in")).toEqual([q]);
    expect(storefrontCacheUrls("ella-noor", "localhost")).toEqual([q]);
  });
  it("a shop's own domain tries its own /api, then the ERP host", () => {
    expect(storefrontCacheUrls("ella-noor", "ellanoor.in")).toEqual([q, `${STOREFRONT_CACHE_ORIGIN}${q}`]);
  });
});
