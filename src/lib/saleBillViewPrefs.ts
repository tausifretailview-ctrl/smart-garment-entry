/**
 * Sale Bill → Columns button (Dec 2026): each user hides the line columns they do not use
 * (Barcode, Size, Stock …) and picks where new products go (top = newest first, as before, or
 * bottom = oldest first). Kept on this computer for this login and shop; only narrows what User
 * Rights already allow (a column switched off there stays off).
 */
export type SaleBillChoosableCol = "stock" | "size" | "color" | "barcode" | "hsn" | "box" | "mrp" | "disc_percent" | "disc_amount" | "gst" | "margin";

/**
 * Columns that stay off until the user ticks them (Dec 2026: Margin after Total, from the
 * purchase cost with GST; only for users who may see purchase cost).
 */
export type SaleBillOptInCol = "margin";
export const SALE_BILL_OPT_IN_COLS: ReadonlySet<SaleBillChoosableCol> = new Set<SaleBillChoosableCol>(["margin"]);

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
  { key: "margin", label: "Margin" },
];

export type SaleBillViewPrefs = {
  hidden: SaleBillChoosableCol[];
  /** Off-by-default columns the user switched on (SALE_BILL_OPT_IN_COLS). */
  shown: SaleBillOptInCol[];
  /** true (default): a new product goes on top. false: at the bottom, in the order added. */
  newestFirst: boolean;
};

export const DEFAULT_SALE_BILL_VIEW_PREFS: SaleBillViewPrefs = { hidden: [], shown: [], newestFirst: true };

const KEYS = new Set<string>(SALE_BILL_CHOOSABLE_COLS.filter((c) => !SALE_BILL_OPT_IN_COLS.has(c.key)).map((c) => c.key));
const OPT_IN_KEYS = new Set<string>(SALE_BILL_OPT_IN_COLS);

/** Is this column on: an ordinary column unless hidden, an opt-in column only when switched on. */
export function isSaleBillColOn(prefs: SaleBillViewPrefs, key: SaleBillChoosableCol): boolean {
  return SALE_BILL_OPT_IN_COLS.has(key) ? prefs.shown.includes(key as SaleBillOptInCol) : !prefs.hidden.includes(key);
}

/** Switch a column on or off in the user's choices. */
export function setSaleBillColOn(prefs: SaleBillViewPrefs, key: SaleBillChoosableCol, on: boolean): SaleBillViewPrefs {
  if (SALE_BILL_OPT_IN_COLS.has(key)) {
    const k = key as SaleBillOptInCol;
    return { ...prefs, shown: on ? [...new Set([...prefs.shown, k])] : prefs.shown.filter((x) => x !== k) };
  }
  return { ...prefs, hidden: on ? prefs.hidden.filter((x) => x !== key) : [...new Set([...prefs.hidden, key])] };
}
export const saleBillViewPrefsKey = (orgId: string, userId: string) => `ezzy-sale-bill-view:${orgId}:${userId}`;
export const SALE_BILL_VIEW_PREFS_EVENT = "ezzy:sale-bill-view-prefs";

export function parseSaleBillViewPrefs(raw: string | null | undefined): SaleBillViewPrefs {
  if (!raw) return DEFAULT_SALE_BILL_VIEW_PREFS;
  try {
    const v = JSON.parse(raw) as { hidden?: unknown; shown?: unknown; newestFirst?: unknown };
    const hidden = Array.isArray(v.hidden) ? (v.hidden.filter((k) => typeof k === "string" && KEYS.has(k)) as SaleBillChoosableCol[]) : [];
    const shown = Array.isArray(v.shown) ? (v.shown.filter((k) => typeof k === "string" && OPT_IN_KEYS.has(k)) as SaleBillOptInCol[]) : [];
    return { hidden: [...new Set(hidden)], shown: [...new Set(shown)], newestFirst: v.newestFirst !== false };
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
  for (const key of SALE_BILL_OPT_IN_COLS) {
    if (!prefs.shown.includes(key as SaleBillOptInCol)) out[key] = false as T[typeof key];
  }
  return out;
}

/** Bill lines in screen order: newest first (as before) or in the order they were added. */
export function orderSaleBillLines<L>(lines: readonly L[], newestFirst: boolean): L[] {
  return newestFirst ? lines.slice().reverse() : lines.slice();
}

/**
 * Sale Bill line columns after PRODUCT, in the app's own order. With Settings → Sale "Drag to
 * reorder bill columns" on, a user drags the headings into another order (billColumnOrder.ts);
 * the rows, the total row and the Enter / Tab order follow it.
 */
export type SaleBillMovableCol =
  | "stock"
  | "size"
  | "color"
  | "barcode"
  | "hsn"
  | "qty"
  | "order_qty"
  | "box"
  | "mrp"
  | "price"
  | "markdown"
  | "disc_percent"
  | "disc_amount"
  | "gst"
  | "total"
  | "margin";

export const SALE_BILL_MOVABLE_COLS: readonly SaleBillMovableCol[] = [
  "stock",
  "size",
  "color",
  "barcode",
  "hsn",
  "qty",
  "order_qty",
  "box",
  "mrp",
  "price",
  "markdown",
  "disc_percent",
  "disc_amount",
  "gst",
  "total",
  "margin",
];
