import { describe, expect, it } from "vitest";
import { canSetRightsOf, membersWhoseRightsCanBeSet } from "./userRightsScope";

const members = [
  { user_id: "owner", role: "admin" },
  { user_id: "mgr", role: "manager" },
  { user_id: "mgr2", role: "manager" },
  { user_id: "cashier", role: "user" },
];

describe("whose rights a login may set", () => {
  it("an admin sets everyone's", () => {
    expect(membersWhoseRightsCanBeSet("admin", "owner", members)).toHaveLength(4);
  });
  it("a manager sets staff only: not their own, another manager's or the admin's", () => {
    expect(membersWhoseRightsCanBeSet("manager", "mgr", members).map((m) => m.user_id)).toEqual(["cashier"]);
    expect(canSetRightsOf("manager", "mgr", { user_id: "mgr", role: "manager" })).toBe(false);
    expect(canSetRightsOf("manager", "mgr", { user_id: "owner", role: "admin" })).toBe(false);
  });
  it("staff and unknown roles set nobody's", () => {
    expect(membersWhoseRightsCanBeSet("user", "cashier", members)).toEqual([]);
    expect(membersWhoseRightsCanBeSet(null, null, members)).toEqual([]);
  });
});
