import { describe, expect, it } from "vitest";
import {
  computeFabricYield,
  forecastPieces,
  needsShortReason,
  recentPerPiece,
  shortReasonLabel,
  summariseYield,
  yieldReasonKey,
  YIELD_NO_REASON,
  YIELD_WITHIN_LIMIT,
  type YieldRoll,
} from "./mfgFabricYield";

const roll = (issued: number, leftover = 0, action: YieldRoll["leftover_action"] = null, price = 120): YieldRoll => ({
  issued_meters: issued,
  leftover_meters: leftover,
  leftover_action: action,
  pur_price: price,
});

describe("forecastPieces", () => {
  it("30 m at 0.375 m a piece should give 80 pieces", () => {
    expect(forecastPieces(30, 0.375)).toBe(80);
  });
  it("counts whole pieces only and never divides by a missing design card", () => {
    expect(forecastPieces(30, 0.405)).toBe(74);
    expect(forecastPieces(30, 0)).toBe(0);
    expect(forecastPieces(-5, 0.4)).toBe(0);
  });
  it("is not thrown off by decimal noise (2.2 m × 10 pieces)", () => {
    expect(forecastPieces(22, 2.2)).toBe(10);
  });
});

describe("computeFabricYield", () => {
  it("the owner's case: 80 expected, 70 cut, 10 short, and every metre is accounted for", () => {
    const y = computeFabricYield([roll(20), roll(10, 1.5, "wastage")], 0.375, 70);
    expect(y.expected).toBe(80);
    expect(y.short).toBe(10);
    expect(y.shortPct).toBe(12.5);
    expect(y.atStandard).toBe(26.25);
    expect(y.endBits).toBe(1.5);
    expect(y.extraUsed).toBe(2.25);
    expect(y.lost).toBe(3.75);
    expect(y.lossValue).toBe(450);
    expect(y.atStandard + y.extraUsed + y.endBits).toBeCloseTo(y.used, 6);
    expect(y.actualPerPiece).toBe(0.429);
  });

  it("fabric put back in stock is not expected to give pieces", () => {
    const y = computeFabricYield([roll(30, 3, "stock")], 0.375, 70);
    expect(y.used).toBe(27);
    expect(y.backToStock).toBe(3);
    expect(y.expected).toBe(72);
    expect(y.short).toBe(2);
    expect(y.endBits).toBe(0);
  });

  it("more pieces than the forecast: nothing short, fabric saved, no loss value", () => {
    const y = computeFabricYield([roll(30)], 0.375, 82);
    expect(y.short).toBe(0);
    expect(y.extra).toBe(2);
    expect(y.extraUsed).toBe(-0.75);
    expect(y.lossValue).toBe(0);
  });

  it("no design card: no forecast and no shortfall, end bits are still the known loss", () => {
    const y = computeFabricYield([roll(30, 2, "wastage")], 0, 70);
    expect(y.expected).toBe(0);
    expect(y.short).toBe(0);
    expect(y.lost).toBe(2);
    expect(y.atStandard).toBe(28);
    expect(needsShortReason(y, 5)).toBe(false);
  });

  it("values the loss at the average price of the fabric used", () => {
    const y = computeFabricYield([roll(10, 0, null, 100), roll(10, 0, null, 200)], 0.5, 30);
    expect(y.avgPrice).toBe(150);
    expect(y.lost).toBe(5);
    expect(y.lossValue).toBe(750);
  });

  it("a leftover typed above the roll's metres cannot make the fabric negative", () => {
    const y = computeFabricYield([roll(10, 25, "stock")], 0.5, 0);
    expect(y.used).toBe(0);
    expect(y.expected).toBe(0);
  });
});

describe("needsShortReason", () => {
  it("asks only above the allowed %", () => {
    expect(needsShortReason(computeFabricYield([roll(30)], 0.375, 76), 5)).toBe(false); // 5.0%
    expect(needsShortReason(computeFabricYield([roll(30)], 0.375, 75), 5)).toBe(true); // 6.25%
    expect(needsShortReason(computeFabricYield([roll(30)], 0.375, 80), 0)).toBe(false);
    expect(needsShortReason(computeFabricYield([roll(30)], 0.375, 79), 0)).toBe(true);
  });
});

describe("recentPerPiece", () => {
  it("averages the latest lots by metres, not lot by lot", () => {
    expect(recentPerPiece([{ used: 30, cut: 70 }, { used: 45, cut: 118 }, { used: 30, cut: 76 }, { used: 500, cut: 10 }])).toEqual({
      perPiece: 0.398,
      lots: 3,
    });
  });
  it("skips lots with nothing cut and reports none when there is no history", () => {
    expect(recentPerPiece([{ used: 30, cut: 0 }, { used: 0, cut: 20 }])).toEqual({ perPiece: 0, lots: 0 });
  });
});

describe("summariseYield", () => {
  const rows = [
    { cutter: "Imran", reason: "fabric_defect", y: computeFabricYield([roll(30)], 0.375, 70) },
    { cutter: "Salim", reason: null, y: computeFabricYield([roll(45, 0, null, 120)], 0.375, 118) },
    { cutter: "imran ", reason: "bigger_sizes", y: computeFabricYield([roll(60, 0, null, 200)], 0.8, 68) },
    { cutter: "Salim", reason: null, y: computeFabricYield([roll(30)], 0.375, 72) },
    { cutter: "", reason: null, y: computeFabricYield([roll(12)], 0, 20) },
  ];
  const s = summariseYield(rows, 5);

  it("totals leave out lots with no design card and count them apart", () => {
    expect(s.totals.lots).toBe(4);
    expect(s.totals.expected).toBe(355);
    expect(s.totals.cut).toBe(328);
    expect(s.totals.short).toBe(27);
    expect(s.totals.shortPct).toBe(7.61);
    expect(s.totals.used).toBe(165);
    expect(s.noForecast).toBe(1);
  });

  it("groups cutters whatever the letter case, worst first", () => {
    expect(s.byCutter.map((g) => [g.label, g.lots, g.short])).toEqual([
      ["Imran", 2, 17],
      ["Salim", 2, 10],
    ]);
    expect(s.byCutter[0].shortPct).toBe(10.97);
  });

  it("short pieces by reason: the reason given, none given above the limit, or within the limit", () => {
    expect(yieldReasonKey(rows[1], 5)).toBe(YIELD_WITHIN_LIMIT);
    expect(yieldReasonKey(rows[3], 5)).toBe(YIELD_NO_REASON);
    expect(s.byReason.map((g) => [g.label, g.short])).toEqual([
      ["Fabric damage / defect", 10],
      ["No reason given", 8],
      ["Bigger sizes cut", 7],
      ["Within limit", 2],
    ]);
  });
});

describe("shortReasonLabel", () => {
  it("names the saved key and keeps an unknown one readable", () => {
    expect(shortReasonLabel("roll_short")).toBe("Roll shorter than bill");
    expect(shortReasonLabel("something_else")).toBe("something_else");
    expect(shortReasonLabel(null)).toBe("");
  });
});
