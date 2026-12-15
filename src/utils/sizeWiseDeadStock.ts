import { format } from "date-fns";
import type { SlowMovingStockRow } from "@/hooks/useBusinessInsights";
import { compareSizes } from "@/utils/sizeSort";

export const NO_SIZE = "No size";

export type SizeDeadStockSummaryRow = {
  size: string;
  items: number;
  stock: number;
  value: number;
};

export const sizeOf = (r: Pick<SlowMovingStockRow, "size">) => (r.size || "").trim() || NO_SIZE;

/** Group dead stock rows by size (size order: S, M, L … / 28, 30, 32 …). */
export function groupDeadStockBySize(rows: Pick<SlowMovingStockRow, "size" | "current_stock" | "stock_value">[]) {
  const map = new Map<string, SizeDeadStockSummaryRow>();
  for (const r of rows) {
    const size = sizeOf(r);
    const cur = map.get(size) ?? { size, items: 0, stock: 0, value: 0 };
    cur.items += 1;
    cur.stock += Number(r.current_stock) || 0;
    cur.value += Number(r.stock_value) || 0;
    map.set(size, cur);
  }
  return [...map.values()].sort((a, b) => {
    if (a.size === NO_SIZE) return 1;
    if (b.size === NO_SIZE) return -1;
    return compareSizes(a.size, b.size);
  });
}

/** True when the row's last purchase date is inside the from/to range (either end optional). */
export function inPurchaseRange(lastPurchase: string | null, from: Date | null, to: Date | null) {
  if (!from && !to) return true;
  if (!lastPurchase) return false;
  const d = lastPurchase.slice(0, 10);
  if (from && d < format(from, "yyyy-MM-dd")) return false;
  if (to && d > format(to, "yyyy-MM-dd")) return false;
  return true;
}
