import { describe, expect, it } from "vitest";
import { pickLogoColor } from "./logoColor";

type Rgba = [number, number, number, number];

/** `parts` = [colour, how many pixels] pairs, written out as canvas bytes. */
function pixels(parts: Array<[Rgba, number]>): Uint8ClampedArray {
  const total = parts.reduce((sum, [, n]) => sum + n, 0);
  const out = new Uint8ClampedArray(total * 4);
  let at = 0;
  for (const [rgba, n] of parts) {
    for (let i = 0; i < n; i += 1) {
      out.set(rgba, at);
      at += 4;
    }
  }
  return out;
}

const WHITE: Rgba = [255, 255, 255, 255];
const BLACK: Rgba = [10, 10, 10, 255];
const CLEAR: Rgba = [0, 0, 0, 0];
const PINK: Rgba = [214, 36, 110, 255];
const PALE_PINK: Rgba = [252, 228, 236, 255];
const GOLD: Rgba = [201, 162, 39, 255];
const BLUE: Rgba = [30, 80, 200, 255];

describe("pickLogoColor", () => {
  it("returns the logo's ink colour, not its white background", () => {
    expect(pickLogoColor(pixels([[WHITE, 900], [PINK, 100]]))).toBe("#d6246e");
  });

  it("ignores a see-through background", () => {
    expect(pickLogoColor(pixels([[CLEAR, 900], [BLUE, 100]]))).toBe("#1e50c8");
  });

  it("is not washed out by a large pale background of the same hue", () => {
    const picked = pickLogoColor(pixels([[PALE_PINK, 900], [PINK, 100]]));
    expect(picked).toBe("#d6246e");
  });

  it("picks the colour with the most vivid area when there are two", () => {
    expect(pickLogoColor(pixels([[WHITE, 500], [PINK, 300], [GOLD, 120]]))).toBe("#d6246e");
    expect(pickLogoColor(pixels([[WHITE, 500], [PINK, 60], [GOLD, 400]]))).toBe("#c9a227");
  });

  it("gives nothing for a black, white or grey logo", () => {
    expect(pickLogoColor(pixels([[WHITE, 600], [BLACK, 400]]))).toBeNull();
    expect(pickLogoColor(pixels([[[128, 128, 128, 255], 500]]))).toBeNull();
  });

  it("gives nothing when the colour is only a stray dot", () => {
    expect(pickLogoColor(pixels([[WHITE, 600], [BLACK, 395], [PINK, 5]]))).toBeNull();
  });

  it("gives nothing for no pixels", () => {
    expect(pickLogoColor(null)).toBeNull();
    expect(pickLogoColor(new Uint8ClampedArray(0))).toBeNull();
    expect(pickLogoColor(pixels([[CLEAR, 100]]))).toBeNull();
  });
});
