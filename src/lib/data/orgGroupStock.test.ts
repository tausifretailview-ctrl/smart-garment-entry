import { describe, expect, it } from "vitest";
import { describeStockSync, isMissingOrgGroupStockSql, shopsMissingItems, toOrgGroupStock } from "./orgGroupStock";

const raw = {
  share_stock: true,
  group_id: "g",
  main_organization_id: "m",
  main_name: "YESHA CREATION",
  can_switch: true,
  shops: [
    { id: "m", name: "YESHA", items: "120", linked: 120 },
    { id: "a", name: "CO A", items: 120, linked: 120 },
    { id: "b", name: "CO B", items: 3, linked: 0 },
  ],
  sync: { copied: 117, linked: 3 },
};

describe("orgGroupStock", () => {
  it("reads the settings view", () => {
    const info = toOrgGroupStock(raw)!;
    expect(info.share_stock).toBe(true);
    expect(info.shops[0]).toEqual({ id: "m", name: "YESHA", items: 120, linked: 120 });
    expect(info.sync).toEqual({ copied: 117, linked: 3 });
    expect(toOrgGroupStock(null)).toBeNull();
    expect(toOrgGroupStock({ share_stock: true })).toBeNull();
  });

  it("lists shops still missing items", () => {
    expect(shopsMissingItems(toOrgGroupStock(raw)!).map((s) => s.id)).toEqual(["b"]);
  });

  it("describes a sync", () => {
    expect(describeStockSync({ copied: 1204, linked: 36 })).toBe("Copied 1,204 items, linked 36 the shops already had.");
    expect(describeStockSync({ copied: 0, linked: 0 })).toBe("Every shop already had all the items.");
  });

  it("spots the missing SQL", () => {
    expect(isMissingOrgGroupStockSql({ code: "PGRST202" })).toBe(true);
    expect(isMissingOrgGroupStockSql({ message: "Could not find the function public.get_org_group_stock in the schema cache" })).toBe(true);
    expect(isMissingOrgGroupStockSql({ message: "Not a member" })).toBe(false);
  });
});
