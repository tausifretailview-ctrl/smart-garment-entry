import { beforeEach, describe, expect, it } from "vitest";
import {
  markMenuBadgeSeenAt,
  markMenuBadgeSeenIds,
  menuBadgeForPath,
  pathAfterOrgSlug,
  readMenuBadgeSeen,
  unseenCount,
} from "./menuBadgeSeen";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
});

describe("menu badge seen", () => {
  it("nothing seen at first: every id counts", () => {
    const seen = readMenuBadgeSeen("dispatch", "org", "u1");
    expect(seen).toEqual({ at: null, ids: [], day: null });
    expect(unseenCount(["a", "b"], seen)).toBe(2);
  });

  it("opening the page clears the list; a new id shows again", () => {
    markMenuBadgeSeenIds("dispatch", "org", "u1", ["a", "b"]);
    const seen = readMenuBadgeSeen("dispatch", "org", "u1");
    expect(unseenCount(["a", "b"], seen)).toBe(0);
    expect(unseenCount(["a", "b", "c"], seen)).toBe(1);
    // Another login on the same browser has its own.
    expect(unseenCount(["a"], readMenuBadgeSeen("dispatch", "org", "u2"))).toBe(1);
  });

  it("per-day lists remind again the next day", () => {
    markMenuBadgeSeenIds("planner", "org", "u1", ["p1"], "2026-12-13");
    const seen = readMenuBadgeSeen("planner", "org", "u1");
    expect(unseenCount(["p1"], seen, "2026-12-13")).toBe(0);
    expect(unseenCount(["p1"], seen, "2026-12-14")).toBe(1);
  });

  it("time badges keep the visit time", () => {
    markMenuBadgeSeenAt("website", "org", "u1", new Date("2026-12-13T10:00:00Z"));
    expect(readMenuBadgeSeen("website", "org", "u1").at).toBe("2026-12-13T10:00:00.000Z");
  });

  it("maps pages to badges after the shop slug", () => {
    expect(pathAfterOrgSlug("/prc-1/website", "prc-1")).toBe("/website");
    expect(menuBadgeForPath("/website")).toBe("website");
    expect(menuBadgeForPath("/whatsapp-inbox")).toBe("whatsapp");
    expect(menuBadgeForPath("/delivery-dashboard")).toBe("dispatch");
    expect(menuBadgeForPath("/dispatch")).toBe("dispatch");
    expect(menuBadgeForPath("/account-tally")).toBe("tally");
    expect(menuBadgeForPath("/planner")).toBe("planner");
    expect(menuBadgeForPath("/whatsapp-logs")).toBeNull();
  });
});
