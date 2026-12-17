import type { QueryClient } from "@tanstack/react-query";

/**
 * Field Sales: an order of this salesman changed at the shop (Accepted, On hold, Rejected,
 * Cancelled, billed, packed, dispatched). Screens that keep the order in their own state (the
 * order screen) listen for this window event; list screens reload through React Query.
 */
export const FIELD_ORDERS_CHANGED_EVENT = "fs-orders-changed";

/** React Query heads that show the salesman's orders or their status. */
export const FIELD_ORDER_QUERY_HEADS = ["fs-my-orders", "fs-dashboard-orders", "fs-order-status-alerts"] as const;

/** Reload every Field Sales screen that shows an order's status. */
export function refreshFieldOrderScreens(queryClient: QueryClient, orderIds?: string[]): void {
  for (const head of FIELD_ORDER_QUERY_HEADS) void queryClient.invalidateQueries({ queryKey: [head] });
  announceFieldOrdersChanged(orderIds);
}

export function announceFieldOrdersChanged(orderIds?: string[]): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(FIELD_ORDERS_CHANGED_EVENT, { detail: { orderIds: orderIds ?? null } }));
}

/** True when the event is about this order (or about all orders). */
export function fieldOrdersEventCovers(event: Event, orderId: string | undefined): boolean {
  if (!orderId) return false;
  const ids = (event as CustomEvent<{ orderIds?: string[] | null }>).detail?.orderIds;
  return !ids || ids.includes(orderId);
}
