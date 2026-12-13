import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/hooks/useSettings";
import { countDispatchPending, countNewWebsiteEnquiries } from "@/lib/data/menuAlertCounts";
import { dispatchSaleBillsFrom } from "@/lib/data/saleBillDispatch";
import { fetchActualUnreadMessageCount } from "@/utils/whatsappInboxUnread";

/*
 * Side menu red badges. React Query does not poll a hidden browser tab, and every key below is
 * shared with the page that shows the same list, so opening the page or a live alert
 * (StorefrontEnquiryNotifier, WhatsAppMessageNotifier) refreshes the badge at once.
 */

/** Website → Enquiries still "new". Key under ["website_enquiries", orgId] so status changes clear it. */
export function useWebsiteNewEnquiries(enabled: boolean): number {
  const orgId = useOrganization().currentOrganization?.id;
  const { data } = useQuery({
    queryKey: ["website_enquiries", orgId, "menu-new-count"],
    enabled: enabled && !!orgId,
    queryFn: () => countNewWebsiteEnquiries(supabase as never, orgId!),
    refetchInterval: 3 * 60_000,
    refetchOnWindowFocus: true,
    staleTime: 60_000,
    retry: false,
  });
  return enabled ? data ?? 0 : 0;
}

/** Unread customer replies in WhatsApp Inbox (same count as the green inbox button). */
export function useWhatsAppUnread(enabled: boolean): number {
  const orgId = useOrganization().currentOrganization?.id;
  const { data } = useQuery({
    queryKey: ["whatsapp-unread-count", orgId],
    enabled: enabled && !!orgId,
    queryFn: () => fetchActualUnreadMessageCount(orgId!),
    refetchInterval: 3 * 60_000,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    retry: false,
  });
  return enabled ? data ?? 0 : 0;
}

/** Sales → Dispatch "Pending" total (sale orders + Sale Bills when that option is on). */
export function useDispatchPending(enabled: boolean): number {
  const orgId = useOrganization().currentOrganization?.id;
  const { data: settings } = useSettings();
  const billsFrom = dispatchSaleBillsFrom((settings as { sale_settings?: unknown } | null)?.sale_settings);
  const { data } = useQuery({
    queryKey: ["dispatch-pending-menu-count", orgId, billsFrom],
    enabled: enabled && !!orgId,
    queryFn: () => countDispatchPending(supabase as never, orgId!, billsFrom),
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
    staleTime: 2 * 60_000,
    retry: false,
  });
  return enabled ? data ?? 0 : 0;
}
