import { describe, expect, it } from "vitest";
import { isViewportStuckShort, shouldRescueViewport } from "./nativeViewportRescue";

describe("Android app half screen", () => {
  it("a page at keyboard height with nothing being typed is stuck", () => {
    expect(isViewportStuckShort({ innerHeight: 452, screenHeight: 800, editableFocused: false })).toBe(true);
  });

  it("a full-height page, or one with a box being typed in, is not", () => {
    expect(isViewportStuckShort({ innerHeight: 800, screenHeight: 800, editableFocused: false })).toBe(false);
    expect(isViewportStuckShort({ innerHeight: 740, screenHeight: 800, editableFocused: false })).toBe(false);
    expect(isViewportStuckShort({ innerHeight: 452, screenHeight: 800, editableFocused: true })).toBe(false);
    expect(isViewportStuckShort({ innerHeight: 0, screenHeight: 800, editableFocused: false })).toBe(false);
  });

  it("split screen: a height the rescue left unchanged is not tried again", () => {
    const half = { innerHeight: 400, screenHeight: 800, editableFocused: false };
    expect(shouldRescueViewport(half, null)).toBe(true);
    expect(shouldRescueViewport(half, 400)).toBe(false);
    // A different short height later (keyboard height) is tried.
    expect(shouldRescueViewport({ ...half, innerHeight: 452 }, 400)).toBe(true);
  });
});
