import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { invalidatePosDashboardQueries } from "@/utils/posDashboardSales";

/**
 * Coalesce write bursts — one POS save touches sales + items + vouchers in
 * quick succession, and bulk deletes fire per-row events. Longer than the
 * money-freshness debounce so deleteLedgerEntries and friends settle first.
 */
const POS_DASHBOARD_REALTIME_DEBOUNCE_MS = 1500;

/**
 * Shortest gap between two refreshes caused by OTHER counters' bills. Each refresh reloads the
 * totals cards (get_pos_dashboard_stats, about 0.5-0.8 s of database time on live, Oct-Dec 2026)
 * and a busy shop saves a bill every few seconds. Bills saved on this computer still refresh at
 * once through their own save path.
 */
export const POS_DASHBOARD_REALTIME_MIN_GAP_MS = 10_000;

/**
 * Live-refresh the POS dashboard when sales change anywhere (another tab,
 * another device, POS billing). Same pattern as
 * useOrgMoneyRealtimeInvalidation, scoped to the dashboard's own query
 * prefix so it never fans out into broad money-view refetches.
 *
 * Manual Refresh + delete-time invalidation stay untouched as fallback for
 * tenants where Realtime is blocked. Never patch cache from raw Realtime
 * payloads — only invalidate and let the (version-gated) queries settle.
 */
export function usePosDashboardRealtimeRefresh(organizationId?: string) {
  const queryClient = useQueryClient();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!organizationId) return;

    let lastRunAt = 0;
    // A browser tab in the background (or a minimised window) reloads nothing; it catches up
    // once when brought to the front. Same rule as useOrgMoneyRealtimeInvalidation.
    let owedWhileHidden = false;
    const isHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

    const run = () => {
      if (isHidden()) {
        owedWhileHidden = true;
        return;
      }
      owedWhileHidden = false;
      lastRunAt = Date.now();
      invalidatePosDashboardQueries(queryClient, organizationId);
    };

    const scheduleRefresh = () => {
      if (isHidden()) {
        owedWhileHidden = true;
        return;
      }
      // One refresh already waiting covers this bill too (a burst of saves never starves it).
      if (timerRef.current) return;
      const wait = Math.max(
        POS_DASHBOARD_REALTIME_DEBOUNCE_MS,
        lastRunAt + POS_DASHBOARD_REALTIME_MIN_GAP_MS - Date.now(),
      );
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        run();
      }, wait);
    };

    const onVisible = () => {
      if (isHidden() || !owedWhileHidden) return;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      run();
    };
    document.addEventListener("visibilitychange", onVisible);

    const channel = supabase
      .channel(`pos-dashboard-${organizationId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "sales",
          filter: `organization_id=eq.${organizationId}`,
        },
        scheduleRefresh,
      );
    // After the live connection drops and comes back (laptop sleep, network blip), bills saved
    // in between sent no event: reload once on every reconnect, not on the first connect.
    let connectedBefore = false;
    void channel.subscribe((status) => {
      if (status !== "SUBSCRIBED") return;
      if (connectedBefore) scheduleRefresh();
      connectedBefore = true;
    });

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      void supabase.removeChannel(channel);
    };
  }, [organizationId, queryClient]);
}
