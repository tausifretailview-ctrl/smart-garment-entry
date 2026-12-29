import { useCallback, useEffect, useRef } from "react";
import { useQueryClient, type Query, type QueryClient } from "@tanstack/react-query";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { announceFieldOrdersChanged } from "@/lib/fieldOrdersLive";

/**
 * Field Sales (phone): the app stays open for days. When it comes back to the front, the screen
 * on show reloads its data (orders, balances, stock), at most once per FIELD_SALES_RESUME_GAP_MS.
 * Payments and bills saved at the shop meanwhile reach the phone through the shop's live updates
 * (OrgMoneyRealtimeInvalidation / LiveStockRefresh, mounted in SalesmanLayout); this covers what
 * those miss while the phone slept (an order the shop confirmed or cancelled, a dropped
 * connection).
 */
export const FIELD_SALES_RESUME_GAP_MS = 20_000;

/** Query key heads of the Field Sales screens. */
export const FIELD_SALES_QUERY_HEADS = [
  "fs-dashboard-orders",
  "fs-my-orders",
  // Order status alerts (FieldOrderStatusAlerts): a status the shop changed while the phone slept.
  "fs-order-status-alerts",
  "fs-customer-ledger",
  "salesman-customer-list",
  "salesman-outstanding",
  "customer-financial-snapshot",
  "size-stock-grid",
  "catalogue-products",
  // Customers given to him (or taken away) in Customer Master, and his tasks for today.
  "field-sales-customer-scope",
  "fs-my-tasks-due",
  // Customer's post-dated cheques (PDC tab on the customer account, SQL 237).
  "pdc-cheques",
] as const;

const HEADS: ReadonlySet<unknown> = new Set(FIELD_SALES_QUERY_HEADS);

export function isFieldSalesQuery(query: Pick<Query, "queryKey">): boolean {
  return HEADS.has(query.queryKey[0]);
}

/** Reload the Field Sales screens on show; the closed ones reload when opened. */
export function refreshFieldSalesScreens(queryClient: QueryClient): Promise<void> {
  // The order screen keeps its order in its own state: it reloads on this event.
  announceFieldOrdersChanged();
  return queryClient.invalidateQueries({ predicate: isFieldSalesQuery, refetchType: "active" });
}

export function useFieldSalesLiveRefresh(enabled: boolean) {
  const queryClient = useQueryClient();
  const lastRef = useRef(0);

  const refresh = useCallback(
    (force = false) => {
      const now = Date.now();
      if (!force && now - lastRef.current < FIELD_SALES_RESUME_GAP_MS) return Promise.resolve();
      lastRef.current = now;
      return refreshFieldSalesScreens(queryClient);
    },
    [queryClient],
  );

  useEffect(() => {
    if (!enabled) return;
    // The first open already loads fresh data.
    lastRef.current = Date.now();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    // The Android WebView does not always send visibilitychange when the app comes back.
    let disposed = false;
    const subs: { remove: () => Promise<void> | void }[] = [];
    if (Capacitor.isNativePlatform()) {
      void App.addListener("resume", () => void refresh()).then((s) => (disposed ? void s.remove() : subs.push(s)));
    }
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisible);
      for (const s of subs) void s.remove();
    };
  }, [enabled, refresh]);

  return refresh;
}
