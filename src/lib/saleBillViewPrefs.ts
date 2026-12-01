/**
 * Sale Bill → Columns button (Dec 2026): each user hides the line columns they do not use
 * (Barcode, Size, Stock …) and picks where new products go (top = newest first, as before, or
 * bottom = oldest first). Kept on this computer for this login and shop; only narrows what User
 * Rights already allow (a column switched off there stays off).
 */
export type SaleBillChoosableCol = "stock" | "size" | "color" | "barcode" | "hsn" | "box" | "mrp" | "disc_percent" | "disc_amount" | "gst";

export const SALE_BILL_CHOOSABLE_COLS: ReadonlyArray<{ key: SaleBillChoosableCol; label: string }> = [
  { key: "stock", label: "Stock" },
  { key: "size", label: "Size" },
  { key: "color", label: "Colour" },
  { key: "barcode", label: "Barcode" },
  { key: "hsn", label: "HSN" },
  { key: "box", label: "Box" },
  { key: "mrp", label: "MRP" },
  { key: "disc_percent", label: "Disc %" },
  { key: "disc_amount", label: "Disc ₹" },
  { key: "gst", label: "GST %" },
];

export type SaleBillViewPrefs = {
  hidden: SaleBillChoosableCol[];
  /** true (default): a new product goes on top. false: at the bottom, in the order added. */
  newestFirst: boolean;
};

export const DEFAULT_SALE_BILL_VIEW_PREFS: SaleBillViewPrefs = { hidden: [], newestFirst: true };

const KEYS = new Set<string>(SALE_BILL_CHOOSABLE_COLS.map((c) => c.key));
export const saleBillViewPrefsKey = (orgId: string, userId: string) => `ezzy-sale-bill-view:${orgId}:${userId}`;
export const SALE_BILL_VIEW_PREFS_EVENT = "ezzy:sale-bill-view-prefs";

export function parseSaleBillViewPrefs(raw: string | null | undefined): SaleBillViewPrefs {
  if (!raw) return DEFAULT_SALE_BILL_VIEW_PREFS;
  try {
    const v = JSON.parse(raw) as { hidden?: unknown; newestFirst?: unknown };
    const hidden = Array.isArray(v.hidden) ? (v.hidden.filter((k) => typeof k === "string" && KEYS.has(k)) as SaleBillChoosableCol[]) : [];
    return { hidden: [...new Set(hidden)], newestFirst: v.newestFirst !== false };
  } catch {
    return DEFAULT_SALE_BILL_VIEW_PREFS;
  }
}

export function readSaleBillViewPrefs(orgId: string | undefined, userId: string | undefined): SaleBillViewPrefs {
  if (!orgId || !userId) return DEFAULT_SALE_BILL_VIEW_PREFS;
  try {
    return parseSaleBillViewPrefs(localStorage.getItem(saleBillViewPrefsKey(orgId, userId)));
  } catch {
    return DEFAULT_SALE_BILL_VIEW_PREFS;
  }
}

export function writeSaleBillViewPrefs(orgId: string | undefined, userId: string | undefined, prefs: SaleBillViewPrefs) {
  if (!orgId || !userId) return;
  try {
    localStorage.setItem(saleBillViewPrefsKey(orgId, userId), JSON.stringify(prefs));
  } catch {
    /* storage blocked: the choice lasts until the page closes */
  }
  try {
    // Other open Sale Bill windows of this tab follow at once.
    window.dispatchEvent(new CustomEvent(SALE_BILL_VIEW_PREFS_EVENT, { detail: prefs }));
  } catch {
    /* non-browser */
  }
}

/** The line columns on screen: allowed by User Rights / product settings, and not hidden by this user. */
export function applySaleBillViewPrefs<T extends Record<SaleBillChoosableCol, boolean>>(allowed: T, prefs: SaleBillViewPrefs): T {
  const out = { ...allowed };
  for (const key of prefs.hidden) out[key] = false as T[typeof key];
  return out;
}

/** Bill lines in screen order: newest first (as before) or in the order they were added. */
export function orderSaleBillLines<L>(lines: readonly L[], newestFirst: boolean): L[] {
  return newestFirst ? lines.slice().reverse() : lines.slice();
}
