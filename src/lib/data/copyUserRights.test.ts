import { describe, expect, it } from "vitest";
import { copyRightsToShops, type CopyRightsDb } from "./copyUserRights";

function fakeDb(members: Record<string, Array<{ user_id: string; role: string }>>, refuse: string[] = []) {
  const written: Array<Record<string, unknown>> = [];
  const db: CopyRightsDb = {
    from: (table) => ({
      select: () => ({
        eq: (_c, org) => ({
          eq: async (_c2, role) => ({ data: table === "organization_members" ? (members[org] || []).filter((m) => m.role === role) : [], error: null }),
        }),
      }),
      upsert: async (rows) => {
        if (refuse.includes(String(rows[0]?.organization_id))) return { error: { message: 'new row violates row-level security policy for table "user_permissions"' } };
        written.push(...rows);
        return { error: null };
      },
    }),
  };
  return { db, written };
}

describe("copy a login's rights to the same role in other shops", () => {
  const rights = { menu: { pos_sales: true }, mainMenu: { sales: true }, special: {}, limits: { pos_discount_percent: 5 } };

  it("writes every manager of each chosen shop, and nobody of another role", async () => {
    const { db, written } = fakeDb({
      s1: [{ user_id: "m1", role: "manager" }, { user_id: "a1", role: "admin" }],
      s2: [{ user_id: "m2", role: "manager" }, { user_id: "m3", role: "manager" }, { user_id: "u2", role: "user" }],
    });
    const out = await copyRightsToShops(db, { permissions: rights, role: "manager", targetOrganizationIds: ["s1", "s2"] });
    expect(out).toEqual([{ organizationId: "s1", ok: true, logins: 1 }, { organizationId: "s2", ok: true, logins: 2 }]);
    expect(written.map((r) => `${r.organization_id}:${r.user_id}`)).toEqual(["s1:m1", "s2:m2", "s2:m3"]);
    expect(written.every((r) => r.permissions === rights)).toBe(true);
  });

  it("a shop with no such login is skipped; a refused shop is reported and the rest go on", async () => {
    const { db, written } = fakeDb({ s1: [], s2: [{ user_id: "m2", role: "manager" }], s3: [{ user_id: "m3", role: "manager" }] }, ["s2"]);
    const out = await copyRightsToShops(db, { permissions: rights, role: "manager", targetOrganizationIds: ["s1", "s2", "s3"] });
    expect(out[0]).toEqual({ organizationId: "s1", ok: true, logins: 0 });
    expect(out[1]).toMatchObject({ organizationId: "s2", ok: false, error: "Only that shop's admin can set these rights" });
    expect(out[2]).toEqual({ organizationId: "s3", ok: true, logins: 1 });
    expect(written).toHaveLength(1);
  });
});
