import { describe, expect, it } from "vitest";
import { AUTO_RELOAD_GAP_MS, claimStuckAutoReload } from "./stuckAutoReload";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("bill screen stuck loading: reload itself once", () => {
  it("once per screen, again only after the gap", () => {
    const s = memory();
    expect(claimStuckAutoReload(s, "sales-invoice", 1_000)).toBe(true);
    expect(claimStuckAutoReload(s, "/sales-invoice", 2_000)).toBe(false);
    expect(claimStuckAutoReload(s, "sale-return-entry", 2_000)).toBe(true);
    expect(claimStuckAutoReload(s, "sales-invoice", 1_000 + AUTO_RELOAD_GAP_MS)).toBe(true);
  });

  it("no storage: never (no reload loop)", () => {
    expect(claimStuckAutoReload(null, "sales-invoice", 1)).toBe(false);
  });
});
