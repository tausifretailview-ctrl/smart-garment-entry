import { beforeEach, describe, expect, it } from "vitest";
import { clearShopLoginRefusal, getShopLoginRefusal, setShopLoginRefusal } from "./shopLoginRefusal";

const shop = { name: "P RCHOICE PRCM", slug: "p-rchoice-prcm-1", organization_number: 103 };

describe("shop login refusal", () => {
  beforeEach(() => clearShopLoginRefusal());

  it("keeps the message that names the login's shop when a later check finds none", () => {
    setShopLoginRefusal({ slug: "p-rchoice-prcm", message: "Sign in at its shop", shops: [shop] });
    // The check made after the sign-out reads as a visitor: no shops.
    setShopLoginRefusal({ slug: "p-rchoice-prcm", message: "…or of any shop", shops: [] });
    expect(getShopLoginRefusal()?.message).toBe("Sign in at its shop");
    expect(getShopLoginRefusal()?.shops).toEqual([shop]);
  });

  it("a refusal at another link, or a first one without shops, is shown", () => {
    setShopLoginRefusal({ slug: "a", message: "none", shops: [] });
    expect(getShopLoginRefusal()?.message).toBe("none");
    setShopLoginRefusal({ slug: "a", message: "its shop", shops: [shop] });
    expect(getShopLoginRefusal()?.message).toBe("its shop");
    setShopLoginRefusal({ slug: "b", message: "other link", shops: [] });
    expect(getShopLoginRefusal()?.slug).toBe("b");
    clearShopLoginRefusal();
    expect(getShopLoginRefusal()).toBeNull();
  });
});
