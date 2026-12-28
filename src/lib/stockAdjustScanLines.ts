/**
 * Scan entry on Stock Adjustment (PATEL R CHOICE, Dec 2026): scan a barcode or pick an item,
 * say Add or Less and the qty, like the old software's Stock Adjustment voucher.
 *
 * Scanning the same item again with the same Add/Less adds 1 to its line instead of a new line.
 */
export type ScanAdjustItem = {
  id: string;
  barcode: string | null;
  size: string | null;
  color: string | null;
  stock_qty: number | null;
  sale_price: number | null;
  mrp: number | null;
  products: { product_name: string; brand: string | null } | null;
};

export type ScanAdjustDirection = "add" | "less";

export type ScanAdjustLine = {
  key: string;
  item: ScanAdjustItem;
  direction: ScanAdjustDirection;
  qty: number;
  reason: string;
};

let seq = 0;

export function addScannedItem(
  lines: ScanAdjustLine[],
  item: ScanAdjustItem,
  direction: ScanAdjustDirection,
  reason: string,
): ScanAdjustLine[] {
  const idx = lines.findIndex((l) => l.item.id === item.id && l.direction === direction);
  if (idx >= 0) {
    const next = lines.slice();
    next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
    // Newest scan on top so the cashier sees the line that just changed.
    next.unshift(next.splice(idx, 1)[0]);
    return next;
  }
  seq += 1;
  return [{ key: `${item.id}-${direction}-${seq}`, item, direction, qty: 1, reason }, ...lines];
}

/** Signed change in stock for one line (Less = minus). */
export function lineDelta(line: ScanAdjustLine): number {
  const q = Number.isFinite(line.qty) ? Math.max(0, line.qty) : 0;
  return line.direction === "less" ? -q : q;
}

export function stockAfter(line: ScanAdjustLine): number {
  return (Number(line.item.stock_qty) || 0) + lineDelta(line);
}

/** Lines that would change stock, summed per item (an item may be on an Add and a Less line). */
export function deltasByItem(lines: ScanAdjustLine[]): Array<{ itemId: string; delta: number; reasons: string[] }> {
  const map = new Map<string, { itemId: string; delta: number; reasons: string[] }>();
  for (const l of lines) {
    const d = lineDelta(l);
    if (d === 0) continue;
    const cur = map.get(l.item.id) ?? { itemId: l.item.id, delta: 0, reasons: [] };
    cur.delta += d;
    const r = l.reason.trim();
    if (r && !cur.reasons.includes(r)) cur.reasons.push(r);
    map.set(l.item.id, cur);
  }
  return [...map.values()].filter((x) => x.delta !== 0);
}

export function scanItemLabel(it: ScanAdjustItem): string {
  const parts = [it.products?.product_name ?? "Item"];
  if (it.size && it.size !== "None") parts.push(it.size);
  if (it.color && it.color !== "None") parts.push(it.color);
  return parts.join(" · ");
}
