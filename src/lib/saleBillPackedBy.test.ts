import { describe, expect, it } from "vitest";
import { packedByOf, withPackedBy } from "./saleBillPackedBy";

describe("sale bill packed by", () => {
  it("reads the name", () => {
    expect(packedByOf({ packed_by: " Ramesh " })).toBe("Ramesh");
    expect(packedByOf(null)).toBe("");
    expect(packedByOf({ cartons: 2 })).toBe("");
  });
  it("keeps other dispatch keys", () => {
    expect(withPackedBy({ cartons: 2, packed_by: "A" }, "Suresh")).toEqual({ cartons: 2, packed_by: "Suresh" });
    expect(withPackedBy({ cartons: 2, packed_by: "A" }, "")).toEqual({ cartons: 2 });
    expect(withPackedBy(null, "")).toBeNull();
    expect(withPackedBy({ packed_by: "A" }, " ")).toBeNull();
    expect(withPackedBy(undefined, "Amit")).toEqual({ packed_by: "Amit" });
  });
});
