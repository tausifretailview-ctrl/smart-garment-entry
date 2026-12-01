import { describe, expect, it } from "vitest";
import { normaliseShopShortName, readShopShortName, shopDisplayName, withShopShortName } from "./shopShortName";

describe("shop short name", () => {
  it("shows the short name when set, the full name otherwise", () => {
    expect(shopDisplayName({ name: "PATEL RCHOICE PRCAMEN", settings: { short_name: "PRCM" } })).toBe("PRCM");
    expect(shopDisplayName({ name: "PATEL RCHOICE PRCAMEN", settings: { short_name: "  " } })).toBe("PATEL RCHOICE PRCAMEN");
    expect(shopDisplayName({ name: "PATEL R CHOICE", settings: null })).toBe("PATEL R CHOICE");
    expect(shopDisplayName(null, "EzzyERP")).toBe("EzzyERP");
    expect(readShopShortName({ short_name: 42 })).toBe("");
  });

  it("is trimmed, single-spaced and at most 20 characters", () => {
    expect(normaliseShopShortName("  PRCM   AMEN ")).toBe("PRCM AMEN");
    expect(normaliseShopShortName("A".repeat(30))).toHaveLength(20);
  });

  it("saving keeps the shop's other settings; blank removes the short name", () => {
    const settings = { optional_menus: { school: false }, storefront_hide_out_of_stock: { enabled: true } };
    const next = withShopShortName(settings, " PRCM ");
    expect(next).toEqual({ ...settings, short_name: "PRCM" });
    expect(settings).not.toHaveProperty("short_name");
    expect(withShopShortName(next, "")).toEqual(settings);
    expect(withShopShortName(null, "PRCL")).toEqual({ short_name: "PRCL" });
  });
});
