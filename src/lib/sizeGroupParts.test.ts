import { describe, expect, it } from "vitest";
import { buildSizeGroupParts, guessSizeParts, readSizeGroupParts, sizeGroupPartsById } from "./sizeGroupParts";

describe("size group parts", () => {
  it("guesses S sizes as part 1", () => {
    expect(guessSizeParts(["7S", "8S", "S8", "11", "1"])).toEqual([0, 0, 0, 1, 1]);
    expect(guessSizeParts(["6", "7", "8", "9"])).toEqual([0, 0, 1, 1]);
  });
  it("needs 2 parts with sizes, else no split", () => {
    expect(buildSizeGroupParts(["1", "2"], [0, 0], [])).toEqual([]);
    expect(buildSizeGroupParts(["1", "2", "3"], [0, 2, 2], ["A", "B", "C"])).toEqual([
      { name: "A", sizes: ["1"] },
      { name: "C", sizes: ["2", "3"] },
    ]);
  });
  it("reads saved parts safely", () => {
    expect(readSizeGroupParts(null)).toEqual([]);
    expect(readSizeGroupParts([{ sizes: ["1"] }])).toEqual([]);
    expect(sizeGroupPartsById([{ id: "g", parts: [{ name: "x", sizes: ["1"] }, { sizes: [2] }] }, { id: "h" }])).toEqual({
      g: [{ name: "x", sizes: ["1"] }, { name: "", sizes: ["2"] }],
    });
  });
});
