/**
 * Fabric forecast and yield of a manufacturing lot (pure, no DB): how many pieces the fabric
 * should give by the design card, how many were cut, and where the rest of the fabric went.
 * Screens: Lot → Cutting (forecast, reason, analysis) and Manufacturing → Fabric yield.
 */

export interface YieldRoll {
  issued_meters: number;
  leftover_meters: number;
  leftover_action: "wastage" | "stock" | null;
  pur_price: number;
}

export interface FabricYield {
  /** Design card metres per piece the lot is judged by (0 = no design card, no forecast). */
  stdPerPiece: number;
  issued: number;
  backToStock: number;
  /** Fabric the lot kept: issued less what went back to stock. */
  used: number;
  /** Leftover counted as wastage. */
  endBits: number;
  /** Pieces the fabric used should give by the design card. */
  expected: number;
  cut: number;
  short: number;
  /** Pieces cut above the forecast. */
  extra: number;
  shortPct: number;
  /** Metres the cut pieces need by the design card. */
  atStandard: number;
  /** Metres cutting took above the design card (negative = saved). End bits are not in it. */
  extraUsed: number;
  /** Fabric that did not become pieces at the design card rate: end bits + extra used. */
  lost: number;
  actualPerPiece: number;
  avgPrice: number;
  /** Value of the fabric lost (0 when fabric was saved). */
  lossValue: number;
}

const n0 = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const pos = (v: unknown) => Math.max(n0(v), 0);
const round2 = (v: number) => Math.round(v * 100) / 100;
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Pieces the metres should give at the design card rate (0 when the card has no fabric). */
export function forecastPieces(meters: number, perPiece: number): number {
  const per = pos(perPiece);
  if (per === 0) return 0;
  return Math.floor((pos(meters) + 1e-9) / per);
}

/**
 * Expected pieces against pieces cut, and where every metre went:
 * used = pieces at the design card rate + extra used in cutting + end bits.
 */
export function computeFabricYield(rolls: YieldRoll[], stdPerPiece: number, cutTotal: number): FabricYield {
  let issued = 0, backToStock = 0, endBits = 0, value = 0;
  for (const r of rolls) {
    const m = pos(r.issued_meters);
    const left = Math.min(pos(r.leftover_meters), m);
    const back = r.leftover_action === "stock" ? left : 0;
    issued += m;
    backToStock += back;
    if (r.leftover_action === "wastage") endBits += left;
    value += (m - back) * pos(r.pur_price);
  }
  const used = Math.max(issued - backToStock, 0);
  const std = pos(stdPerPiece);
  const cut = pos(cutTotal);
  const expected = forecastPieces(used, std);
  const short = std > 0 ? Math.max(expected - cut, 0) : 0;
  const extra = std > 0 ? Math.max(cut - expected, 0) : 0;
  const atStandard = std > 0 ? cut * std : Math.max(used - endBits, 0);
  const extraUsed = std > 0 ? used - endBits - atStandard : 0;
  const lost = extraUsed + endBits;
  const avgPrice = used > 0 ? value / used : 0;
  return {
    stdPerPiece: round3(std),
    issued: round3(issued),
    backToStock: round3(backToStock),
    used: round3(used),
    endBits: round3(endBits),
    expected,
    cut: round3(cut),
    short: round3(short),
    extra: round3(extra),
    shortPct: expected > 0 ? round2((short / expected) * 100) : 0,
    atStandard: round3(atStandard),
    extraUsed: round3(extraUsed),
    lost: round3(lost),
    actualPerPiece: cut > 0 ? round3(used / cut) : 0,
    avgPrice: round2(avgPrice),
    lossValue: round2(Math.max(lost, 0) * avgPrice),
  };
}

/** Short by more than the allowed % (Settings → Manufacturer ERP): the cutter must say why. */
export function needsShortReason(y: Pick<FabricYield, "stdPerPiece" | "short" | "shortPct">, allowedPct: number): boolean {
  return y.stdPerPiece > 0 && y.short >= 1 && y.shortPct > pos(allowedPct) + 1e-9;
}

export const MFG_SHORT_REASONS = [
  { key: "fabric_defect", label: "Fabric damage / defect" },
  { key: "roll_short", label: "Roll shorter than bill" },
  { key: "width_less", label: "Width less" },
  { key: "shrinkage", label: "Shrinkage" },
  { key: "bigger_sizes", label: "Bigger sizes cut" },
  { key: "cutting_mistake", label: "Cutting mistake" },
  { key: "other", label: "Other" },
] as const;

export type MfgShortReasonKey = (typeof MFG_SHORT_REASONS)[number]["key"];

export function shortReasonLabel(key: string | null | undefined): string {
  if (!key) return "";
  return MFG_SHORT_REASONS.find((r) => r.key === key)?.label ?? key;
}

/** A reason is complete when one is picked, and "Other" has its note. */
export const shortReasonComplete = (reason: string, note: string): boolean =>
  !!reason && (reason !== "other" || note.trim().length > 0);

/**
 * Metres per piece the latest lots of the same design really took (most recent first in
 * `history`). 0 lots when none was cut yet.
 */
export function recentPerPiece(history: Array<{ used: number; cut: number }>, take = 3): { perPiece: number; lots: number } {
  let used = 0, cut = 0, lots = 0;
  for (const h of history) {
    if (lots >= take) break;
    if (pos(h.used) <= 0 || pos(h.cut) <= 0) continue;
    used += pos(h.used);
    cut += pos(h.cut);
    lots += 1;
  }
  return { perPiece: cut > 0 ? round3(used / cut) : 0, lots };
}

// ───────────────────────── Fabric yield report (all lots) ─────────────────────────

export interface YieldReportInput {
  cutter: string;
  reason: string | null;
  y: FabricYield;
}

export interface YieldGroup {
  key: string;
  label: string;
  lots: number;
  expected: number;
  cut: number;
  short: number;
  shortPct: number;
  lossValue: number;
}

export interface YieldSummary {
  /** Lots with a design card (forecast known). Lots without one are only counted in `noForecast`. */
  totals: YieldGroup & { used: number };
  noForecast: number;
  byCutter: YieldGroup[];
  byReason: YieldGroup[];
}

export const YIELD_WITHIN_LIMIT = "within_limit";
export const YIELD_NO_REASON = "no_reason";

/** Which reason line a short lot falls under in the report. */
export function yieldReasonKey(row: YieldReportInput, allowedPct: number): string {
  if (row.reason) return row.reason;
  return needsShortReason(row.y, allowedPct) ? YIELD_NO_REASON : YIELD_WITHIN_LIMIT;
}

export function yieldReasonLabel(key: string): string {
  if (key === YIELD_WITHIN_LIMIT) return "Within limit";
  if (key === YIELD_NO_REASON) return "No reason given";
  return shortReasonLabel(key);
}

function addTo(groups: Map<string, YieldGroup>, key: string, label: string, y: FabricYield) {
  const g = groups.get(key) ?? { key, label, lots: 0, expected: 0, cut: 0, short: 0, shortPct: 0, lossValue: 0 };
  g.lots += 1;
  g.expected += y.expected;
  g.cut += y.cut;
  g.short += y.short;
  g.lossValue = round2(g.lossValue + y.lossValue);
  g.shortPct = g.expected > 0 ? round2((g.short / g.expected) * 100) : 0;
  groups.set(key, g);
}

/** Totals of the report, short pieces by cutter and by reason (worst first). */
export function summariseYield(rows: YieldReportInput[], allowedPct: number): YieldSummary {
  const totals = new Map<string, YieldGroup>();
  const cutters = new Map<string, YieldGroup>();
  const reasons = new Map<string, YieldGroup>();
  let used = 0;
  let noForecast = 0;
  for (const row of rows) {
    if (row.y.stdPerPiece <= 0) {
      noForecast += 1;
      continue;
    }
    used += row.y.used;
    addTo(totals, "all", "All lots", row.y);
    const cutter = row.cutter.trim() || "Not recorded";
    addTo(cutters, cutter.toLowerCase(), cutter, row.y);
    if (row.y.short > 0) {
      const key = yieldReasonKey(row, allowedPct);
      addTo(reasons, key, yieldReasonLabel(key), row.y);
    }
  }
  const worstFirst = (a: YieldGroup, b: YieldGroup) => b.short - a.short || b.lossValue - a.lossValue || a.label.localeCompare(b.label);
  return {
    totals: {
      ...(totals.get("all") ?? { key: "all", label: "All lots", lots: 0, expected: 0, cut: 0, short: 0, shortPct: 0, lossValue: 0 }),
      used: round3(used),
    },
    noForecast,
    byCutter: [...cutters.values()].sort(worstFirst),
    byReason: [...reasons.values()].sort(worstFirst),
  };
}
