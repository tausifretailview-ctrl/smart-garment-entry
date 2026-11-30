import { describe, expect, it, vi } from "vitest";
import {
  OrgGroupSqlMissing,
  describeOrgGroupSync,
  fetchOrgGroup,
  isMissingOrgGroupSql,
  newlyOnFeatures,
  saveOrgGroup,
  toOrgGroup,
} from "./orgGroup";

const raw = {
  id: "g1",
  name: "Patel R Choice",
  main_organization_id: "a",
  share_customers: true,
  share_suppliers: false,
  share_points: true,
  shops: [
    { id: "a", name: "PATEL R CHOICE", slug: "prc", is_main: true },
    { id: "b", name: "PRCM", slug: "prcm", is_main: false },
  ],
  sync: { customers_copied: 3, suppliers_copied: 0, points_updated: 1 },
};

describe("orgGroup", () => {
  it("reads the group", () => {
    const g = toOrgGroup(raw)!;
    expect(g.shops.map((s) => [s.name, s.is_main])).toEqual([["PATEL R CHOICE", true], ["PRCM", false]]);
    expect([g.share_customers, g.share_suppliers, g.share_points]).toEqual([true, false, true]);
    expect(toOrgGroup(null)).toBeNull();
    expect(toOrgGroup({ name: "x" })).toBeNull();
  });

  it("knows when SQL 84 is not run", async () => {
    expect(isMissingOrgGroupSql({ code: "PGRST202", message: "" })).toBe(true);
    expect(isMissingOrgGroupSql({ message: "Could not find the function public.get_org_group in the schema cache" })).toBe(true);
    expect(isMissingOrgGroupSql({ code: "42501", message: "You are not admin in: PRCM" })).toBe(false);
    const db = { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST202", message: "" } }) };
    await expect(fetchOrgGroup(db, "a")).rejects.toBeInstanceOf(OrgGroupSqlMissing);
  });

  it("saves with the other shops only and passes errors on", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: raw, error: null });
    const out = await saveOrgGroup({ rpc }, {
      organizationId: "a",
      name: "  Patel R Choice ",
      shopIds: ["a", "b"],
      share_customers: true,
      share_suppliers: false,
      share_points: true,
    });
    expect(rpc).toHaveBeenCalledWith("save_org_group", {
      p_organization_id: "a",
      p_name: "Patel R Choice",
      p_shop_ids: ["b"],
      p_share_customers: true,
      p_share_suppliers: false,
      p_share_points: true,
    });
    expect(out.sync).toEqual({ customers_copied: 3, suppliers_copied: 0, points_updated: 1 });
    const bad = { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "42501", message: "You are not admin in: PRCM" } }) };
    await expect(
      saveOrgGroup(bad, { organizationId: "a", name: "G", shopIds: ["b"], share_customers: true, share_suppliers: false, share_points: false }),
    ).rejects.toThrow("You are not admin in: PRCM");
  });

  it("lists the features newly switched on", () => {
    const on = { share_customers: true, share_suppliers: true, share_points: true };
    expect(newlyOnFeatures(null, on)).toEqual(["share_customers", "share_suppliers", "share_points"]);
    expect(newlyOnFeatures(toOrgGroup(raw), on)).toEqual(["share_suppliers"]);
    expect(newlyOnFeatures(toOrgGroup(raw), { ...on, share_suppliers: false })).toEqual([]);
  });

  it("describes the first sync", () => {
    expect(describeOrgGroupSync({ customers_copied: 1, suppliers_copied: 2, points_updated: 0 })).toBe("1 customer copied, 2 suppliers copied");
    expect(describeOrgGroupSync({ customers_copied: 0, suppliers_copied: 0, points_updated: 0 })).toBe("Nothing to copy");
  });
});
