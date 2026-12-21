/**
 * Sale Bill "MRP margin" column (Settings → Sale → Margin column on Sale Bill, Dec 2026):
 * how much below MRP the line sells. MRP × quantity less the line total (with GST, after
 * markdown and line discount; MRP already includes taxes). % is of the MRP value.
 * Null when the item has no MRP.
 */
export type SaleLineMrpMargin = {
  /** MRP × quantity less the line total. */
  amount: number;
  /** Share of the MRP value. */
  percent: number;
};

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

export function saleLineMrpMargin(input: { mrp: number; units: number; lineTotal: number }): SaleLineMrpMargin | null {
  const mrp = n(input.mrp);
  const units = n(input.units);
  if (!(mrp > 0) || !(units > 0)) return null;
  const mrpValue = mrp * units;
  const amount = Math.round((mrpValue - n(input.lineTotal)) * 100) / 100;
  return { amount, percent: Math.round((amount / mrpValue) * 1000) / 10 };
}
