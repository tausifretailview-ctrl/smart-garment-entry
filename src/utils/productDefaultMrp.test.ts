import { describe, expect, it } from "vitest";
import { defaultMrpFromVariants } from "./productDefaultMrp";

describe("defaultMrpFromVariants", () => {
  it("takes the MRP most size lines carry", () => {
    expect(defaultMrpFromVariants([{ mrp: 2945 }, { mrp: 2945 }, { mrp: 2845 }])).toBe(2945);
  });
  it("reads MRP sent as text", () => {
    expect(defaultMrpFromVariants([{ mrp: "2945.00" }])).toBe(2945);
  });
  it("leaves out inactive, deleted and empty lines", () => {
    expect(
      defaultMrpFromVariants([{ mrp: 999, active: false }, { mrp: 888, deleted_at: "2026-12-01" }, { mrp: 0 }, { mrp: null }, { mrp: 500 }]),
    ).toBe(500);
  });
  it("is blank when no line has an MRP", () => {
    expect(defaultMrpFromVariants([{ mrp: null }])).toBeUndefined();
    expect(defaultMrpFromVariants(undefined)).toBeUndefined();
  });
  it("takes the higher MRP on a tie", () => {
    expect(defaultMrpFromVariants([{ mrp: 100 }, { mrp: 200 }])).toBe(200);
  });
});
