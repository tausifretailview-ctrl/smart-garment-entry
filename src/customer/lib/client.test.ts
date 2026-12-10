// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveSubdomain } from "./client";

function at(url: string) {
  vi.spyOn(window, "location", "get").mockReturnValue(new URL(url) as unknown as Location);
}

describe("resolveSubdomain", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("takes the shop from ?shop= on the shared host and remembers it", () => {
    at("https://demo.inventoryshop.in/t/abc?shop=PRCW#points");
    expect(resolveSubdomain()).toBe("prcw");
    at("https://demo.inventoryshop.in/account");
    expect(resolveSubdomain()).toBe("prcw");
  });

  it("is the demo shop on the shared host with no remembered shop", () => {
    at("https://demo.inventoryshop.in/");
    expect(resolveSubdomain()).toBe("demo");
  });

  it("still reads a shop's own host", () => {
    localStorage.setItem("ezzy_cust_shop", "prcw");
    at("https://ella-noor.inventoryshop.in/t/abc");
    expect(resolveSubdomain()).toBe("ella-noor");
  });

  it("ignores a bad ?shop= value", () => {
    at("https://demo.inventoryshop.in/t/abc?shop=a/b");
    expect(resolveSubdomain()).toBe("demo");
  });
});
