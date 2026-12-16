/**
 * Drag & drop column order on the bill line tables (Dec 2026): Sale Bill (barcode wise and size
 * wise views, each its own order), Purchase Bill and the Excel-style purchase item sheet. Off until the shop turns it on (Settings → Sale / Purchase
 * "Drag to reorder bill columns"). Item name always stays first; the columns after it can be
 * dragged into the order a user types in (e.g. Qty → MRP → Rate → GST → Gross → Disc → Net).
 *
 * Saved for this login and shop on this computer, like the Columns button. The saved list holds
 * every column of the screen, shown or not, so a column hidden and shown again goes back to its
 * place. A column added to the app later (not in a saved list) keeps its default place.
 */

export type BillColumnScreen = "sale" | "sale-size" | "purchase" | "purchase-sheet";

/**
 * The screen's columns in the user's order. `defaults` is the app's own order; `saved` the
 * user's (may be stale: unknown keys are dropped, new keys go in after their default neighbour).
 */
export function applyBillColumnOrder<K extends string>(defaults: readonly K[], saved: readonly string[] | null | undefined): K[] {
  if (!saved || saved.length === 0) return defaults.slice();
  const known = new Set<string>(defaults);
  const out: K[] = [];
  const seen = new Set<string>();
  for (const k of saved) {
    if (known.has(k) && !seen.has(k)) {
      out.push(k as K);
      seen.add(k);
    }
  }
  // Keys not in the saved list: after the column that comes before them in the app's order.
  defaults.forEach((k, i) => {
    if (seen.has(k)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const idx = out.indexOf(defaults[j]);
      if (idx >= 0) {
        at = idx + 1;
        break;
      }
    }
    out.splice(at, 0, k);
    seen.add(k);
  });
  return out;
}

/**
 * Drop column `from` on column `to`: it takes `to`'s place (dragging right puts it after `to`,
 * dragging left before it), as the user sees it among the columns on screen.
 */
export function moveBillColumn<K extends string>(order: readonly K[], from: K, to: K): K[] {
  if (from === to) return order.slice();
  const fromIdx = order.indexOf(from);
  const toIdx = order.indexOf(to);
  if (fromIdx < 0 || toIdx < 0) return order.slice();
  const next = order.slice();
  next.splice(fromIdx, 1);
  const target = next.indexOf(to);
  next.splice(fromIdx < toIdx ? target + 1 : target, 0, from);
  return next;
}

/** Is this order the app's own (nothing to reset)? */
export function isDefaultBillColumnOrder(defaults: readonly string[], order: readonly string[]): boolean {
  return defaults.length === order.length && defaults.every((k, i) => order[i] === k);
}

export const billColumnOrderKey = (screen: BillColumnScreen, orgId: string, userId: string) =>
  `ezzy-bill-col-order:${screen}:${orgId}:${userId}`;
export const BILL_COLUMN_ORDER_EVENT = "ezzy:bill-col-order";

export function parseBillColumnOrder(raw: string | null | undefined): string[] | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return null;
    const keys = v.filter((k): k is string => typeof k === "string");
    return keys.length ? keys : null;
  } catch {
    return null;
  }
}

export function readBillColumnOrder(screen: BillColumnScreen, orgId: string | undefined, userId: string | undefined): string[] | null {
  if (!orgId || !userId) return null;
  try {
    return parseBillColumnOrder(localStorage.getItem(billColumnOrderKey(screen, orgId, userId)));
  } catch {
    return null;
  }
}

export function writeBillColumnOrder(
  screen: BillColumnScreen,
  orgId: string | undefined,
  userId: string | undefined,
  order: readonly string[] | null,
) {
  if (!orgId || !userId) return;
  const key = billColumnOrderKey(screen, orgId, userId);
  try {
    if (order && order.length) localStorage.setItem(key, JSON.stringify(order));
    else localStorage.removeItem(key);
  } catch {
    /* storage blocked: the order lasts until the page closes */
  }
  try {
    window.dispatchEvent(new CustomEvent(BILL_COLUMN_ORDER_EVENT, { detail: { key } }));
  } catch {
    /* non-browser */
  }
}

/** Settings switch: sale_settings / purchase_settings `column_drag_reorder` (default off). */
export function isBillColumnDragOn(moduleSettings: unknown): boolean {
  return !!moduleSettings && typeof moduleSettings === "object" && (moduleSettings as { column_drag_reorder?: unknown }).column_drag_reorder === true;
}
