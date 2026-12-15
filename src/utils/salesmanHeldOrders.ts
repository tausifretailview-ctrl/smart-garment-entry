/**
 * Field Sales → New Order: "Hold" an order being booked and start it again later
 * (Jindal Trading, Dec 2026: a salesman booking one shop's order sometimes has to stop,
 * book another order, and come back to the first one).
 *
 * Held orders live on this phone only (localStorage), per shop and login. They are not sent
 * to the shop: the shop's own "On hold" (Accept / Hold / Reject on Sale Orders) is a
 * different thing, for orders already saved.
 */

export interface HeldSalesmanOrder<C = unknown, I = unknown> {
  id: string;
  heldAt: number;
  selectedCustomer: C | null;
  orderItems: I[];
  notes: string;
}

type ItemLike = { quantity?: unknown; line_total?: unknown };

export const HELD_ORDERS_CHANGED_EVENT = "ezzy:fs-held-orders-changed";
/** More than this many held orders on one phone is a sign they are forgotten; the oldest go. */
export const MAX_HELD_ORDERS = 20;

const key = (orgId: string, userId: string) => `fs-held-orders:${orgId}:${userId}`;

export function readHeldOrders<C = unknown, I = unknown>(
  orgId: string | undefined,
  userId: string | undefined,
): HeldSalesmanOrder<C, I>[] {
  if (!orgId || !userId) return [];
  try {
    const raw = localStorage.getItem(key(orgId, userId));
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list.filter(
      (h) => h && typeof h.id === "string" && Array.isArray(h.orderItems) && h.orderItems.length > 0,
    ) as HeldSalesmanOrder<C, I>[];
  } catch {
    return [];
  }
}

function writeHeldOrders(orgId: string, userId: string, list: HeldSalesmanOrder[]): boolean {
  try {
    if (list.length === 0) localStorage.removeItem(key(orgId, userId));
    else localStorage.setItem(key(orgId, userId), JSON.stringify(list));
  } catch {
    return false;
  }
  try {
    window.dispatchEvent(new CustomEvent(HELD_ORDERS_CHANGED_EVENT));
  } catch {
    /* no window (tests) */
  }
  return true;
}

/** Newest first. Returns false when the phone would not store it (full storage). */
export function addHeldOrder<C, I>(
  orgId: string | undefined,
  userId: string | undefined,
  order: Omit<HeldSalesmanOrder<C, I>, "id" | "heldAt">,
  now: number = Date.now(),
): HeldSalesmanOrder<C, I> | null {
  if (!orgId || !userId || !Array.isArray(order.orderItems) || order.orderItems.length === 0) return null;
  const held: HeldSalesmanOrder<C, I> = {
    id: `held-${now}-${Math.random().toString(36).slice(2, 8)}`,
    heldAt: now,
    selectedCustomer: order.selectedCustomer ?? null,
    orderItems: order.orderItems,
    notes: order.notes || "",
  };
  const list = [held, ...readHeldOrders(orgId, userId)].slice(0, MAX_HELD_ORDERS);
  return writeHeldOrders(orgId, userId, list as HeldSalesmanOrder[]) ? held : null;
}

/** Takes one held order off the list (it was started again or deleted) and returns it. */
export function takeHeldOrder<C = unknown, I = unknown>(
  orgId: string | undefined,
  userId: string | undefined,
  id: string,
): HeldSalesmanOrder<C, I> | null {
  if (!orgId || !userId) return null;
  const list = readHeldOrders<C, I>(orgId, userId);
  const found = list.find((h) => h.id === id) ?? null;
  if (found) writeHeldOrders(orgId, userId, list.filter((h) => h.id !== id) as HeldSalesmanOrder[]);
  return found;
}

export function heldOrderSummary(order: Pick<HeldSalesmanOrder<unknown, ItemLike>, "orderItems">): {
  pieces: number;
  amount: number;
} {
  let pieces = 0;
  let amount = 0;
  for (const item of order.orderItems || []) {
    pieces += Number(item?.quantity) || 0;
    amount += Number(item?.line_total) || 0;
  }
  return { pieces, amount: Math.round(amount * 100) / 100 };
}
