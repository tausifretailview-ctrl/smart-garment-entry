import { describe, expect, it } from "vitest";
import { streetNavFit } from "./streetNavFit";

const base = { home: 60, more: 60, all: 130, gap: 26 };

describe("Street desktop menu: links that fit beside the logo", () => {
  it("shows every link when they all fit with All products", () => {
    // 60 + (80+160+100+130) + 130 + 26*5 = 790
    expect(streetNavFit({ ...base, room: 800, items: [80, 160, 100, 130] })).toBe(4);
    expect(streetNavFit({ ...base, room: 790, items: [80, 160, 100, 130] })).toBe(4);
  });

  it("moves the last links under More when the row is too narrow", () => {
    // 3 links: 60 + 340 + 60 + 26*4 = 564
    expect(streetNavFit({ ...base, room: 789, items: [80, 160, 100, 130] })).toBe(3);
    expect(streetNavFit({ ...base, room: 564, items: [80, 160, 100, 130] })).toBe(3);
    // 2 links: 60 + 240 + 60 + 26*3 = 438
    expect(streetNavFit({ ...base, room: 563, items: [80, 160, 100, 130] })).toBe(2);
    expect(streetNavFit({ ...base, room: 437, items: [80, 160, 100, 130] })).toBe(1);
  });

  it("keeps only Home and More when nothing else fits", () => {
    expect(streetNavFit({ ...base, room: 150, items: [80, 160] })).toBe(0);
  });

  it("handles a shop with no menu", () => {
    expect(streetNavFit({ ...base, room: 400, items: [] })).toBe(0);
  });
});
