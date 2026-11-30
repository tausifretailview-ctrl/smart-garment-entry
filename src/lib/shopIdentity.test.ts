import { describe, expect, it } from "vitest";
import { shopIdentityLabel } from "./shopIdentity";

describe("shopIdentityLabel", () => {
  it("shows the shop number and its login link", () => {
    expect(shopIdentityLabel({ organization_number: 12, slug: "patel-rchoice-prcamen" })).toBe("Shop #12 · /patel-rchoice-prcamen");
  });
  it("leaves out what is not known (cached shop before the list loads)", () => {
    expect(shopIdentityLabel({ organization_number: 0, slug: "prcm" })).toBe("/prcm");
    expect(shopIdentityLabel({ organization_number: 7, slug: "" })).toBe("Shop #7");
    expect(shopIdentityLabel(null)).toBe("");
  });
});
