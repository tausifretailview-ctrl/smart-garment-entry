import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { refreshFieldOrderScreens } from "@/lib/fieldOrdersLive";

/** Several changes at once (accept + bill) reload the screens once. */
const LIVE_ORDER_DEBOUNCE_MS = 800;

/**
 * Field Sales: the order status follows the shop live. When the shop accepts, holds, rejects,
 * cancels, bills or dispatches one of this salesman's orders, Supabase realtime (sale_orders in
 * the supabase_realtime publication, SQL 189) tells the phone and the Orders list, Home and the
 * order screen reload straight away, with the status alert (FieldOrderStatusAlerts).
 * Without SQL 189 no event arrives; the alerts poll (every minute while the app is open) and the
 * reload when the app comes back to the front still keep it up to date.
 */
export function useFieldOrdersLive(orgId: string | undefined, userId: string | undefined) {
  const queryClient = useQueryClient();
  const pendingIds = useRef<Set<string>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!orgId || !userId) return;

    const flush = () => {
      timer.current = null;
      const ids = [...pendingIds.current];
      pendingIds.current.clear();
      refreshFieldOrderScreens(queryClient, ids.length ? ids : undefined);
    };
    const schedule = (orderId?: string) => {
      if (orderId) pendingIds.current.add(orderId);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, LIVE_ORDER_DEBOUNCE_MS);
    };

    const channel = supabase
      .channel(`fs-orders-live-${orgId}-${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sale_orders", filter: `created_by=eq.${userId}` },
        (payload) => {
          const row = (payload.new ?? payload.old ?? {}) as { id?: string; organization_id?: string };
          if (row.organization_id && row.organization_id !== orgId) return;
          schedule(row.id);
        },
      );
    // Back after a dropped connection (phone slept, no signal): changes meanwhile sent no event.
    let connectedBefore = false;
    channel.subscribe((status) => {
      if (status !== "SUBSCRIBED") return;
      if (connectedBefore) schedule();
      connectedBefore = true;
    });

    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      pendingIds.current.clear();
      void supabase.removeChannel(channel);
    };
  }, [orgId, userId, queryClient]);
}
