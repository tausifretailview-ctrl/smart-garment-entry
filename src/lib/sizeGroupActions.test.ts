import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/data/sizeGroups", () => ({ insertSizeGroup: vi.fn() }));

import {
  findDuplicateSizeGroup,
  friendlySizeGroupError,
  sizesForNewGroup,
  sizesMissingFromTarget,
  sizesOutsideGroup,
} from "@/lib/sizeGroupActions";

const groups = [
  { id: "a", group_name: "1-3" },
  { id: "b", group_name: "S-XXL" },
];

describe("findDuplicateSizeGroup", () => {
  it("matches names ignoring case and extra spaces", () => {
    expect(findDuplicateSizeGroup(groups, "  s-xxl ")?.id).toBe("b");
  });

  it("ignores the group being renamed", () => {
    expect(findDuplicateSizeGroup(groups, "S-XXL", "b")).toBeUndefined();
  });

  it("returns nothing for a new name", () => {
    expect(findDuplicateSizeGroup(groups, "1-5")).toBeUndefined();
  });
});

describe("sizesMissingFromTarget", () => {
  it("lists sizes the target group lacks", () => {
    expect(sizesMissingFromTarget(["11", "12", "13"], ["11", "12"])).toEqual(["13"]);
    expect(sizesMissingFromTarget(["s", "M"], ["S", "m", "L"])).toEqual([]);
  });
});

describe("friendlySizeGroupError", () => {
  it("explains a foreign key block on delete", () => {
    const msg = friendlySizeGroupError(
      {
        code: "23503",
        message:
          'update or delete on table "size_groups" violates foreign key constraint "products_size_group_id_fkey" on table "products"',
      },
      "x",
    );
    expect(msg).toMatch(/still used by products/);
  });

  it("explains a duplicate name", () => {
    expect(friendlySizeGroupError({ code: "23505", message: "duplicate key" }, "x")).toMatch(
      /already exists/,
    );
  });

  it("falls back to the raw message, then the fallback", () => {
    expect(friendlySizeGroupError({ message: "boom" }, "x")).toBe("boom");
    expect(friendlySizeGroupError(null, "x")).toBe("x");
  });
});

describe("Product Master → Change size group", () => {
  const sizes = new Map([
    ["kd7-kids", ["5", "6", "7", "11", "10"]],
    ["kd7-kids-2", ["8", "9", "5"]],
  ]);

  it("a new group from the selected products takes each size once, in size order", () => {
    expect(sizesForNewGroup(sizes)).toEqual(["5", "6", "7", "8", "9", "10", "11"]);
  });

  it("lists the products with sizes the group does not have", () => {
    const out = sizesOutsideGroup(sizes, ["5", "6", "7", "8", "9", "10"]);
    expect([...out.entries()]).toEqual([["kd7-kids", ["11"]]]);
  });
});
