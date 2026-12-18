/** Key of a colour + size in the stock map (case and spaces ignored). */
export const stockKey = (color: string | null | undefined, size: string | null | undefined) =>
  `${String(color || "").trim().toUpperCase()}|${String(size || "").trim().toUpperCase()}`;

/** Live stock by colour + size, summed over every rate / barcode of that colour + size. */
export function buildStockByColorSize(
  rows: Array<{ color?: string | null; size?: string | null; stock_qty?: number | null; products?: { color?: string | null } | null }>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = stockKey(r.color || r.products?.color || "", r.size);
    out[k] = (out[k] || 0) + (Number(r.stock_qty) || 0);
  }
  return out;
}
