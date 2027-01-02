import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { subDays } from "date-fns";
import { showAutoClosingToast } from "@/lib/autoClosingToast";
import { useNavigate } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { phoneRemindersSupported } from "@/lib/fieldTaskReminders";
import { useFieldOrdersLive } from "@/hooks/useFieldOrdersLive";
import { announceFieldOrdersChanged } from "@/lib/fieldOrdersLive";
import {
  diffOrderStages,
  loadStageSnapshot,
  orderAlertNotificationId,
  orderStatusAlertBody,
  orderStatusAlertTitle,
  saveStageSnapshot,
  type FieldOrderStatusChange,
  type FieldOrderStatusRow,
} from "@/lib/fieldOrderStatusAlerts";

/**
 * How often the app looks for a status the shop changed while it is open (also when the app comes
 * to the front). Live updates (useFieldOrdersLive) usually tell it within a second; this is the
 * back-up when they are not on (SQL 189 not run, connection dropped).
 */
const POLL_MS = 60 * 1000;
/** Orders older than this no longer ring. */
const LOOKBACK_DAYS = 45;
const MAX_ROWS = 300;
const ORDER_CHANNEL_ID = "field_orders";

const FULL_COLS = "id, order_number, customer_name, status, acceptance_status, customer_accepted, dispatch_status";
/** With the packing details (SQL 183), for "Packing done". */
const PACKED_COLS = `${FULL_COLS}, dispatch_details`;
const OLD_COLS = "id, order_number, customer_name, status, customer_accepted";

async function fetchMyOrderStages(orgId: string, userId: string): Promise<FieldOrderStatusRow[]> {
  const since = subDays(new Date(), LOOKBACK_DAYS).toISOString();
  const run = (cols: string) =>
    supabase
      .from("sale_orders")
      .select(cols)
      .eq("organization_id", orgId)
      .eq("created_by", userId)
      .is("deleted_at", null)
      .gte("order_date", since)
      .order("order_date", { ascending: false })
      .limit(MAX_ROWS);
  const isMissingColumn = (e: { code?: string; message?: string } | null) =>
    !!e && (e.code === "42703" || e.code === "PGRST204" || /column/i.test(e.message || ""));
  let { data, error } = await run(PACKED_COLS);
  if (isMissingColumn(error)) ({ data, error } = await run(FULL_COLS));
  // Before the Hold / Reject or dispatch SQL: the old columns only.
  if (error && (error.code === "42703" || error.code === "PGRST204" || /column/i.test(error.message || ""))) {
    ({ data, error } = await run(OLD_COLS));
  }
  if (error) throw error;
  return (data ?? []) as unknown as FieldOrderStatusRow[];
}

let channelReady = false;

async function ringOnPhone(changes: FieldOrderStatusChange[], orderPath: (id: string) => string): Promise<boolean> {
  if (!phoneRemindersSupported()) return false;
  try {
    const perm = (await LocalNotifications.checkPermissions()).display;
    if (perm !== "granted") return false;
    if (!channelReady) {
      try {
        await LocalNotifications.createChannel({
          id: ORDER_CHANNEL_ID,
          name: "Order status",
          description: "When the shop accepts, holds, rejects, cancels or bills your order",
          importance: 4,
          visibility: 1,
          vibration: true,
        });
      } catch {
        /* older Android: no channels */
      }
      channelReady = true;
    }
    await LocalNotifications.schedule({
      notifications: changes.slice(0, 10).map((c) => ({
        id: orderAlertNotificationId(c.row.id, c.to),
        title: orderStatusAlertTitle(c),
        body: orderStatusAlertBody(c),
        channelId: ORDER_CHANNEL_ID,
        schedule: { at: new Date(Date.now() + 500), allowWhileIdle: true },
        extra: { kind: "fs-order", path: orderPath(c.row.id) },
      })),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Field Sales: tells the salesman when the shop changes one of his orders (Accepted, On hold,
 * Rejected, Cancelled, Billed, Delivered). Mounted once in the Field Sales layout; draws only toasts
 * and, in the Android app, a phone notification. See src/lib/fieldOrderStatusAlerts.ts.
 */
export function FieldOrderStatusAlerts() {
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  const { getOrgPath } = useOrgNavigation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const orgId = currentOrganization?.id;
  const userId = user?.id;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const pathRef = useRef(getOrgPath);
  pathRef.current = getOrgPath;

  // The shop's change reaches the phone live: lists, Home, order screen and this alert reload.
  useFieldOrdersLive(orgId, userId);

  const stages = useQuery({
    queryKey: ["fs-order-status-alerts", orgId, userId],
    enabled: !!orgId && !!userId,
    queryFn: () => fetchMyOrderStages(orgId!, userId!),
    staleTime: 20 * 1000,
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  // Android app: ask once for notifications, so an order alert can show while the app is in the back.
  const hasOrders = (stages.data?.length ?? 0) > 0;
  useEffect(() => {
    if (!hasOrders || !phoneRemindersSupported()) return;
    void LocalNotifications.checkPermissions()
      .then((p) => (p.display === "prompt" || p.display === "prompt-with-rationale" ? LocalNotifications.requestPermissions() : null))
      .catch(() => {});
  }, [hasOrders]);

  // Tapping the phone notification opens that order.
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !phoneRemindersSupported()) return;
    let remove: (() => void) | undefined;
    let cancelled = false;
    void LocalNotifications.addListener("localNotificationActionPerformed", (ev) => {
      const extra = (ev.notification?.extra ?? {}) as { kind?: string; path?: string };
      if (extra.kind === "fs-order" && extra.path) navigateRef.current(extra.path);
    }).then((listener) => {
      if (cancelled) void listener.remove();
      else remove = () => void listener.remove();
    });
    return () => {
      cancelled = true;
      remove?.();
    };
  }, []);

  useEffect(() => {
    const rows = stages.data;
    if (!rows || !orgId || !userId) return;
    const previous = loadStageSnapshot(orgId, userId);
    const { changes, next } = diffOrderStages(previous, rows);
    // Keep stages of orders that fell out of the window, so they don't ring again if seen later.
    saveStageSnapshot(orgId, userId, { ...(previous ?? {}), ...next });
    if (changes.length === 0) return;

    // The Orders list, Home and the order screen show the new status straight away.
    void queryClient.invalidateQueries({ queryKey: ["fs-my-orders"] });
    void queryClient.invalidateQueries({ queryKey: ["fs-dashboard-orders"] });
    announceFieldOrdersChanged(changes.map((c) => c.row.id));

    const orderPath = (id: string) => pathRef.current(`/salesman/order/${id}`);
    try {
      navigator.vibrate?.([200, 100, 200]);
    } catch {
      /* no vibration */
    }
    for (const c of changes.slice(0, 3)) {
      showAutoClosingToast(
        orderStatusAlertTitle(c),
        {
          description: orderStatusAlertBody(c),
          position: "top-center",
          closeButton: true,
          action: { label: "Open", onClick: () => navigateRef.current(orderPath(c.row.id)) },
        },
        15_000,
      );
    }
    if (changes.length > 3) showAutoClosingToast(`+${changes.length - 3} more orders changed`, { position: "top-center" }, 8_000);

    const hidden = typeof document !== "undefined" && document.hidden;
    if (!hidden) return;
    void ringOnPhone(changes, orderPath).then((rang) => {
      if (rang || typeof Notification === "undefined" || Notification.permission !== "granted") return;
      for (const c of changes.slice(0, 3)) {
        try {
          const n = new Notification(orderStatusAlertTitle(c), { body: orderStatusAlertBody(c), tag: `fs-order-${c.row.id}` });
          n.onclick = () => {
            window.focus();
            navigateRef.current(orderPath(c.row.id));
          };
        } catch {
          /* Android Chrome needs a service worker; the toast still shows */
        }
      }
    });
  }, [stages.data, orgId, userId, queryClient]);

  return null;
}
