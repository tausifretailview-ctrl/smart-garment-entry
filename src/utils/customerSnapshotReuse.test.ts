import { describe, expect, it } from "vitest";
import { reusePickerSnapshots } from "./customerSnapshotReuse";

const snap = (n: number) => ({
  outstandingDr: n,
  advanceAvailable: 0,
  cnAvailableTotal: 0,
  cnPendingCount: 0,
  grossOutstandingDr: n,
  netPosition: n,
});

describe("reusePickerSnapshots", () => {
  const now = 1_000_000;
  it("reuses balances from fresh earlier searches and asks only for the rest", () => {
    const out = reusePickerSnapshots(["a", "b", "c"], [
      { data: { a: snap(1), b: snap(2) }, updatedAt: now - 10_000, invalidated: false },
    ], now);
    expect(out.reused).toEqual({ a: snap(1), b: snap(2) });
    expect(out.missing).toEqual(["c"]);
  });

  it("skips searches older than a minute or invalidated by a bill or payment, prefers the newest", () => {
    const out = reusePickerSnapshots(["a", "b"], [
      { data: { a: snap(1) }, updatedAt: now - 61_000, invalidated: false },
      { data: { b: snap(2) }, updatedAt: now - 1_000, invalidated: true },
      { data: { a: snap(3) }, updatedAt: now - 5_000, invalidated: false },
      { data: { a: snap(4) }, updatedAt: now - 2_000, invalidated: false },
    ], now);
    expect(out.reused).toEqual({ a: snap(4) });
    expect(out.missing).toEqual(["b"]);
  });
});
