import { describe, expect, it, vi } from "vitest";
import { fetchMovedToShopSlug, fetchMyShops, movedToShopSlug, shopsWithoutMovedCopies, myShopLine, notMemberOfShopMessage, shopNameToSlug, toMyShops } from "./myShopLinks";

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

  it("an old shop's link names the shop it moved to", () => {
    expect(movedToShopSlug({ moved_to_slug: "p-rchoice-prcm-1" }, "p-rchoice-prcm")).toBe("p-rchoice-prcm-1");
    expect(movedToShopSlug({ moved_to_slug: " P-Rchoice-PRCM-1 " }, "p-rchoice-prcm")).toBe("p-rchoice-prcm-1");
    // Not moved, moved to itself, or not a link code: stay.
    expect(movedToShopSlug({}, "demo")).toBeNull();
    expect(movedToShopSlug(null, "demo")).toBeNull();
    expect(movedToShopSlug({ moved_to_slug: "demo" }, "Demo")).toBeNull();
    expect(movedToShopSlug({ moved_to_slug: "https://evil.example/x" }, "demo")).toBeNull();
    expect(movedToShopSlug({ moved_to_slug: "auth" }, "demo")).toBeNull();
    expect(movedToShopSlug({ moved_to_slug: 7 }, "demo")).toBeNull();
  });

  it("asks the moved-link function; a database without it falls back to the login info", async () => {
    const calls: string[] = [];
    const withFn = {
      rpc: async (fn: string) => {
        calls.push(fn);
        return { data: "new-shop", error: null };
      },
    };
    expect(await fetchMovedToShopSlug(withFn, "old-shop")).toBe("new-shop");
    expect(calls).toEqual(["get_org_moved_to_slug"]);
    // Not moved: the function answers null, and the login info is not asked.
    expect(await fetchMovedToShopSlug({ rpc: async () => ({ data: null, error: null }) }, "old-shop")).toBeNull();
    // Function not installed: the login info's settings are used.
    const withoutFn = {
      rpc: async (fn: string) =>
        fn === "get_org_moved_to_slug"
          ? { data: null, error: { message: "function not found" } }
          : { data: { settings: { moved_to_slug: "new-shop" } }, error: null },
    };
    expect(await fetchMovedToShopSlug(withoutFn, "old-shop")).toBe("new-shop");
    expect(await fetchMovedToShopSlug({ rpc: async () => { throw new Error("offline"); } }, "old-shop")).toBeNull();
    expect(await fetchMovedToShopSlug({ rpc: async () => ({ data: "old-shop", error: null }) }, "old-shop")).toBeNull();
  });

  it("the shop switcher leaves out a suspended old copy whose present shop is listed", () => {
    const shops = [
      { slug: "p-rchoice-prcm", is_suspended: true, settings: { moved_to_slug: "p-rchoice-prcm-1" } },
      { slug: "p-rchoice-prcm-1", is_suspended: false, settings: {} },
      { slug: "unpaid-shop", is_suspended: true, settings: {} },
      { slug: "old-only", is_suspended: true, settings: { moved_to_slug: "not-mine" } },
    ];
    expect(shopsWithoutMovedCopies(shops).map((s) => s.slug)).toEqual(["p-rchoice-prcm-1", "unpaid-shop", "old-only"]);
  });
});
