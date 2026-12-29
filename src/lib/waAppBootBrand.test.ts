// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { WA_APP_BRAND_KEY, isWaAppBootPath, readWaAppBootBrand, writeWaAppBootBrand } from "./waAppBootBrand";

afterEach(() => localStorage.clear());

describe("WhatsApp phone app boot brand", () => {
  it("knows the app's pages, not the office WhatsApp pages", () => {
    expect(isWaAppBootPath("/demo/whatsapp-app")).toBe(true);
    expect(isWaAppBootPath("/demo/whatsapp-app/messages")).toBe(true);
    expect(isWaAppBootPath("/demo/whatsapp-app-login")).toBe(true);
    expect(isWaAppBootPath("/demo/whatsapp-logs")).toBe(false);
    expect(isWaAppBootPath("/demo/bulk-whatsapp")).toBe(false);
  });

  it("shows the saved shop, but not on another shop's page", () => {
    writeWaAppBootBrand({ slug: "demo", name: "ADTECH AGENCY", logo: "https://x/logo.png" });
    expect(JSON.parse(localStorage.getItem(WA_APP_BRAND_KEY)!)).toEqual({ slug: "demo", name: "ADTECH AGENCY", logo: "https://x/logo.png" });
    expect(readWaAppBootBrand("/")?.name).toBe("ADTECH AGENCY");
    expect(readWaAppBootBrand("/Demo/whatsapp-app")?.logo).toBe("https://x/logo.png");
    expect(readWaAppBootBrand("/jindal/whatsapp-app")).toBeNull();
  });

  it("ignores a broken saved value", () => {
    localStorage.setItem(WA_APP_BRAND_KEY, "{not json");
    expect(readWaAppBootBrand("/")).toBeNull();
  });
});
