import { describe, expect, it } from "vitest";
import { pgFilterValue } from "./postgrestFilterValue";

describe("pgFilterValue", () => {
  it("wraps typed text in double quotes so , ( ) stay part of the search", () => {
    expect(pgFilterValue("%red, blue%")).toBe('"%red, blue%"');
    expect(pgFilterValue("%(new)%")).toBe('"%(new)%"');
    expect(`name.ilike.${pgFilterValue("%a,id.neq.0%")}`).toBe('name.ilike."%a,id.neq.0%"');
  });

  it("drops double quotes and a trailing backslash that would end the value early", () => {
    expect(pgFilterValue('%6" pipe%')).toBe('"%6 pipe%"');
    expect(pgFilterValue("abc\\")).toBe('"abc"');
    // a backslash inside the text (LIKE escape) is kept
    expect(pgFilterValue("%50\\%%")).toBe('"%50\\%%"');
  });
});
