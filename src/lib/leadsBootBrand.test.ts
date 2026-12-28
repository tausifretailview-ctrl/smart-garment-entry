// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { LEADS_BRAND_KEY, isLeadsBootPath, readLeadsBootBrand, writeLeadsBootBrand } from "./leadsBootBrand";

afterEach(() => localStorage.clear());

describe("leads boot brand", () => {
  it("knows the Leads app pages, not the office Leads page", () => {
    expect(isLeadsBootPath("/demo/leads-app")).toBe(true);
    expect(isLeadsBootPath("/demo/leads-app-login")).toBe(true);
    expect(isLeadsBootPath("/demo/leads")).toBe(false);
    expect(isLeadsBootPath("/demo")).toBe(false);
  });

  it("shows the saved shop, but not on another shop's page", () => {
    writeLeadsBootBrand({ slug: "demo", name: "ADTECH AGENCY", logo: "https://x/logo.png" });
    expect(JSON.parse(localStorage.getItem(LEADS_BRAND_KEY)!)).toEqual({ slug: "demo", name: "ADTECH AGENCY", logo: "https://x/logo.png" });
    expect(readLeadsBootBrand("/")?.name).toBe("ADTECH AGENCY");
    expect(readLeadsBootBrand("/Demo/leads-app")?.logo).toBe("https://x/logo.png");
    expect(readLeadsBootBrand("/jindal/leads-app")).toBeNull();
  });

  it("ignores a broken saved value", () => {
    localStorage.setItem(LEADS_BRAND_KEY, "{not json");
    expect(readLeadsBootBrand("/")).toBeNull();
  });
});
