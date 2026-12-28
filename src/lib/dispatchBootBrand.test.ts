// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { DISPATCH_BRAND_KEY, isDispatchBootPath, readDispatchBootBrand, writeDispatchBootBrand } from "./dispatchBootBrand";

afterEach(() => localStorage.clear());

describe("dispatch boot brand", () => {
  it("knows the Dispatch app pages", () => {
    expect(isDispatchBootPath("/demo/dispatch-app")).toBe(true);
    expect(isDispatchBootPath("/demo/dispatch-app-login")).toBe(true);
    expect(isDispatchBootPath("/demo/dispatch")).toBe(false);
    expect(isDispatchBootPath("/demo")).toBe(false);
  });

  it("shows the saved shop, but not on another shop's page", () => {
    writeDispatchBootBrand({ slug: "demo", name: "ADTECH AGENCY", logo: "https://x/logo.png" });
    expect(JSON.parse(localStorage.getItem(DISPATCH_BRAND_KEY)!)).toEqual({ slug: "demo", name: "ADTECH AGENCY", logo: "https://x/logo.png" });
    expect(readDispatchBootBrand("/")?.name).toBe("ADTECH AGENCY");
    expect(readDispatchBootBrand("/Demo/dispatch-app")?.logo).toBe("https://x/logo.png");
    expect(readDispatchBootBrand("/jindal/dispatch-app")).toBeNull();
  });

  it("ignores a broken saved value", () => {
    localStorage.setItem(DISPATCH_BRAND_KEY, "{not json");
    expect(readDispatchBootBrand("/")).toBeNull();
  });
});
