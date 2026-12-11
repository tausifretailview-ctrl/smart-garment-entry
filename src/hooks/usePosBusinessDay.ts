import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/hooks/useSettings";
import { istCalendarYmd } from "@/lib/localDayBounds";
import {
  fetchClosedDaysFrom,
  fetchPendingCloseDays,
  posBillDayAfterClose,
  posCloseDayEnabled,
  type PosDayCloseSettings,
} from "@/lib/data/posDayClose";

export const POS_BUSINESS_DAY_QUERY_HEAD = "pos-business-day";

/**
 * POS "Close day": the day new POS bills are dated when today is closed in Account Tally
 * (yyyy-MM-dd), or null when bills stay on today. Reads nothing while the setting is off.
 */
export function usePosBusinessDay(): { billDay: string | null; todayClosed: boolean; enabled: boolean } {
  const { currentOrganization } = useOrganization();
  const { data: settings } = useSettings();
  const saleSettings = (settings as { sale_settings?: PosDayCloseSettings } | null)?.sale_settings;
  const enabled = posCloseDayEnabled(saleSettings);
  const orgId = currentOrganization?.id;
  const today = istCalendarYmd();
  const { data: closed } = useQuery({
    queryKey: [POS_BUSINESS_DAY_QUERY_HEAD, orgId, today],
    enabled: enabled && !!orgId,
    staleTime: 60_000,
    // A day closed on another computer reaches this counter within two minutes.
    refetchInterval: 120_000,
    refetchOnWindowFocus: true,
    queryFn: () => fetchClosedDaysFrom(supabase as never, orgId!, today),
  });
  if (!enabled || !closed) return { billDay: null, todayClosed: false, enabled };
  return { billDay: posBillDayAfterClose(saleSettings, today, closed), todayClosed: closed.has(today), enabled };
}

export const POS_PENDING_CLOSE_QUERY_HEAD = "pos-pending-day-close";

/**
 * Settings → POS "Close day": past days of this shop billed on but not closed in Account Tally
 * (oldest first, last 7 days). Empty while the setting is off. Each shop (organization) has its
 * own close, so a manager login sees only its own shop's pending days.
 */
export function usePosPendingDayClose(): string[] {
  const { currentOrganization } = useOrganization();
  const { data: settings } = useSettings();
  const saleSettings = (settings as { sale_settings?: PosDayCloseSettings } | null)?.sale_settings;
  const enabled = posCloseDayEnabled(saleSettings);
  const orgId = currentOrganization?.id;
  const today = istCalendarYmd();
  const { data } = useQuery({
    queryKey: [POS_PENDING_CLOSE_QUERY_HEAD, orgId, today],
    enabled: enabled && !!orgId,
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    refetchOnWindowFocus: true,
    queryFn: () => fetchPendingCloseDays(supabase as never, orgId!, today),
  });
  return enabled ? data ?? [] : [];
}
