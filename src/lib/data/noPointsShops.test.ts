import { describe, expect, it, vi } from "vitest";
import { describeNoPointsShops, fetchShopPointsStates, setShopEarnsNoPoints } from "./noPointsShops";
import { buildCopiedSettings } from "./copyShopSettings";

const shops = [
  { id: "main", name: "Patel R Choice" },
  { id: "w", name: "PRCW" },
  { id: "m", name: "PRCM" },
  { id: "x", name: "Other" },
];

describe("centralised settings: shops that give no points", () => {
  it("reads each shop's points switch and its choice", async () => {
    const read = vi.fn(async (id: string) => {
      if (id === "x") throw new Error("permission denied");
      if (id === "main") return { sale_settings: { enable_points_system: true } };
      if (id === "w") return { sale_settings: { enable_points_system: true, shop_earns_no_points: true } };
      return null;
    });
    const states = await fetchShopPointsStates(read, shops);
    expect(states.map((s) => [s.id, s.pointsOn, s.noPoints, s.unreadable])).toEqual([
      ["main", true, false, false],
      ["w", true, true, false],
      ["m", false, false, false],
      ["x", false, false, true],
    ]);
  });

  it("writes only that shop's own key", async () => {
    const merge = vi.fn(async () => undefined);
    await setShopEarnsNoPoints(merge, "w", true);
    await setShopEarnsNoPoints(merge, "w", false);
    expect(merge.mock.calls).toEqual([
      ["w", { shop_earns_no_points: true }],
      ["w", { shop_earns_no_points: false }],
    ]);
  });

  it("says which shops give no points", () => {
    const st = (id: string, name: string, noPoints: boolean) => ({ id, name, noPoints, pointsOn: true, unreadable: false });
    expect(describeNoPointsShops([st("a", "A", false)])).toBe("Every shop gives points.");
    expect(describeNoPointsShops([st("a", "A", false), st("w", "PRCW", true)])).toBe("PRCW gives no points.");
    expect(describeNoPointsShops([st("w", "PRCW", true), st("m", "PRCM", true), st("l", "PRCL", true)])).toBe(
      "PRCW, PRCM and PRCL give no points.",
    );
  });

  it("copying settings never moves the choice to another shop, but copies the discount option", () => {
    const source = {
      sale_settings: { enable_points_system: true, shop_earns_no_points: true, no_points_on_discount: true, no_points_below_mrp: true },
    };
    const target = { sale_settings: { enable_points_system: false } };
    for (const section of ["sale", "points"] as const) {
      expect(buildCopiedSettings(source, target, [section]).sale_settings).toEqual({
        enable_points_system: true,
        no_points_on_discount: true,
        no_points_below_mrp: true,
      });
    }
    // A shop that gives no points keeps that when the main shop's settings are copied over it.
    expect(
      buildCopiedSettings({ sale_settings: { enable_points_system: true } }, { sale_settings: { shop_earns_no_points: true } }, ["sale"])
        .sale_settings,
    ).toEqual({ enable_points_system: true, shop_earns_no_points: true });
  });
});
