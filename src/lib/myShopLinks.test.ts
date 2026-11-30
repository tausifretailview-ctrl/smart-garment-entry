import { describe, expect, it, vi } from "vitest";
import { fetchMyShops, myShopLine, notMemberOfShopMessage, shopNameToSlug, toMyShops } from "./myShopLinks";

describe("my shop links", () => {
  it("lists this login's shops (no suspended, no repeats) by name", () => {
    const shops = toMyShops([
      { organizations: { name: "PATEL RCHOICE PRCAMEN", slug: "patel-rchoice-prcamen-1", organization_number: 52 } },
      { organizations: { name: "P RCHOICE PRCM", slug: "p-rchoice-prcm", organization_number: 0 } },
      { organizations: { name: "OLD", slug: "old", is_suspended: true } },
      { organizations: { name: "PATEL RCHOICE PRCAMEN", slug: "patel-rchoice-prcamen-1" } },
      { organizations: null },
    ]);
    expect(shops).toEqual([
      { name: "P RCHOICE PRCM", slug: "p-rchoice-prcm", organization_number: null },
      { name: "PATEL RCHOICE PRCAMEN", slug: "patel-rchoice-prcamen-1", organization_number: 52 },
    ]);
    expect(myShopLine(shops[1], "app.inventoryshop.in")).toBe(
      "PATEL RCHOICE PRCAMEN (Shop #52) → app.inventoryshop.in/patel-rchoice-prcamen-1",
    );
  });

  it("tells a refused login where it can sign in", () => {
    const msg = notMemberOfShopMessage(
      [{ name: "PATEL RCHOICE PRCAMEN", slug: "patel-rchoice-prcamen-1", organization_number: 52 }],
      "app.inventoryshop.in",
    );
    expect(msg).toBe(
      "This login is not a member of this shop. Sign in at its shop:\nPATEL RCHOICE PRCAMEN (Shop #52) → app.inventoryshop.in/patel-rchoice-prcamen-1",
    );
    expect(notMemberOfShopMessage([], "x")).toMatch(/not a member of this shop, or of any shop/);
  });

  it("reads the memberships, and gives none when the read fails", async () => {
    const eq = vi.fn().mockResolvedValue({ data: [{ organizations: { name: "A", slug: "a" } }], error: null });
    const db = { from: () => ({ select: () => ({ eq }) }) };
    expect(await fetchMyShops(db, "u1")).toEqual([{ name: "A", slug: "a", organization_number: null }]);
    expect(eq).toHaveBeenCalledWith("user_id", "u1");
    const bad = { from: () => ({ select: () => ({ eq: vi.fn().mockResolvedValue({ data: null, error: { message: "x" } }) }) }) };
    expect(await fetchMyShops(bad, "u1")).toEqual([]);
  });

  it("makes the link from a name the way the database does", () => {
    expect(shopNameToSlug("PATEL RCHOICE PRCAMEN")).toBe("patel-rchoice-prcamen");
    expect(shopNameToSlug("  P. R Choice & Co  ")).toBe("p-r-choice-co");
  });
});
