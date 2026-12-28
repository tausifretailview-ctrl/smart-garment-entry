import { describe, expect, it } from "vitest";
import {
  OrgGroupProductsSqlMissing,
  describeStockSync,
  isMissingOrgGroupStockSql,
  setOrgGroupProducts,
  shopsMissingItems,
  toOrgGroupStock,
} from "./orgGroupStock";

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
    expect(info.share_products).toBe(false);
    expect(toOrgGroupStock({ ...raw, share_products: true })!.share_products).toBe(true);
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

  it("switches Common product master", async () => {
    const calls: unknown[] = [];
    const db = {
      rpc: (fn: string, args?: Record<string, unknown>) => {
        calls.push([fn, args]);
        return Promise.resolve({ data: { ...raw, share_stock: false, share_products: true }, error: null });
      },
    };
    const info = await setOrgGroupProducts(db, "m", true);
    expect(calls).toEqual([["set_org_group_products", { p_organization_id: "m", p_share: true }]]);
    expect(info?.share_products).toBe(true);
    const missing = { rpc: () => Promise.resolve({ data: null, error: { code: "PGRST202" } }) };
    await expect(setOrgGroupProducts(missing, "m", true)).rejects.toBeInstanceOf(OrgGroupProductsSqlMissing);
  });
});
