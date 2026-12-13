import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { useSettings } from "@/hooks/useSettings";
import { countNewWebsiteEnquiries, countUnreadWhatsAppSince, fetchDispatchPendingIds } from "@/lib/data/menuAlertCounts";
import { dispatchSaleBillsFrom } from "@/lib/data/saleBillDispatch";
import {
  isMenuBadgeSeenKey,
  markMenuBadgeSeenAt,
  markMenuBadgeSeenIds,
  MENU_BADGE_SEEN_EVENT,
  menuBadgeForPath,
  pathAfterOrgSlug,
  readMenuBadgeSeen,
  unseenCount,
  type MenuBadgeKind,
  type MenuBadgeSeen,
} from "@/lib/menuBadgeSeen";

/*
 * Side menu red badges. React Query does not poll a hidden browser tab, and the keys below sit
 * under the ones the live alerts refresh (StorefrontEnquiryNotifier, WhatsAppMessageNotifier),
 * so a new enquiry or reply shows at once. Opening the page clears the badge for this user.
 */

const EMPTY_SEEN: MenuBadgeSeen = { at: null, ids: [], day: null };

/** What this user has seen for one badge, and whether its page is open now. */
export function useMenuBadgeSeen(kind: MenuBadgeKind) {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const orgId = currentOrganization?.id;
  const userId = user?.id;
  const location = useLocation();
  const onPage = menuBadgeForPath(pathAfterOrgSlug(location.pathname, currentOrganization?.slug)) === kind;
  const [seen, setSeen] = useState<MenuBadgeSeen>(EMPTY_SEEN);

  useEffect(() => {
    if (!orgId || !userId) return;
    const load = () => setSeen(readMenuBadgeSeen(kind, orgId, userId));
    load();
    const onSeen = (e: Event) => {
      const d = (e as CustomEvent<{ kind: string; orgId: string; userId: string }>).detail;
      if (d?.kind === kind && d.orgId === orgId && d.userId === userId) load();
    };
    const onStorage = (e: StorageEvent) => {
      if (isMenuBadgeSeenKey(e.key)) load();
    };
    window.addEventListener(MENU_BADGE_SEEN_EVENT, onSeen);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(MENU_BADGE_SEEN_EVENT, onSeen);
      window.removeEventListener("storage", onStorage);
    };
  }, [kind, orgId, userId]);

  return { seen, onPage, orgId, userId };
}

/** Time badge: count after the last visit; while the page is open, what comes in is seen. */
function useTimeBadge(kind: MenuBadgeKind, enabled: boolean, keyHead: unknown[], count: (orgId: string, since: string | null) => Promise<number>, pollMs: number): number {
  const { seen, onPage, orgId, userId } = useMenuBadgeSeen(kind);
  const { data } = useQuery({
    queryKey: [...keyHead, orgId, "menu-badge", seen.at],
    enabled: enabled && !!orgId,
    queryFn: () => count(orgId!, seen.at),
    refetchInterval: pollMs,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    retry: false,
  });
  const n = enabled ? data ?? 0 : 0;
  useEffect(() => {
    if (onPage && n > 0 && orgId && userId) markMenuBadgeSeenAt(kind, orgId, userId);
  }, [kind, onPage, n, orgId, userId]);
  return onPage ? 0 : n;
}

/** List badge: ids not seen yet; while the page is open, the whole list is seen. */
export function useListBadge(kind: MenuBadgeKind, ids: readonly string[] | undefined, day: string | null = null): number {
  const { seen, onPage, orgId, userId } = useMenuBadgeSeen(kind);
  const n = unseenCount(ids, seen, day);
  useEffect(() => {
    if (onPage && n > 0 && ids && orgId && userId) markMenuBadgeSeenIds(kind, orgId, userId, ids, day);
  }, [kind, onPage, n, ids, day, orgId, userId]);
  return onPage ? 0 : n;
}

/** Website → Enquiries still "new" that came after this user last opened Website. */
export function useWebsiteNewEnquiries(enabled: boolean): number {
  return useTimeBadge(
    "website",
    enabled,
    ["website_enquiries"],
    (orgId, since) => countNewWebsiteEnquiries(supabase as never, orgId, since),
    3 * 60_000,
  );
}

/** Unread customer replies that came after this user last opened WhatsApp Inbox. */
export function useWhatsAppUnread(enabled: boolean): number {
  return useTimeBadge(
    "whatsapp",
    enabled,
    ["whatsapp-unread-count"],
    (orgId, since) => countUnreadWhatsAppSince(supabase as never, orgId, since),
    3 * 60_000,
  );
}

/** Dispatch "Pending" orders and bills this user has not seen on Dispatch / Delivery Status. */
export function useDispatchPending(enabled: boolean): number {
  const orgId = useOrganization().currentOrganization?.id;
  const { data: settings } = useSettings();
  const billsFrom = dispatchSaleBillsFrom((settings as { sale_settings?: unknown } | null)?.sale_settings);
  const { data } = useQuery({
    queryKey: ["dispatch-pending-menu-ids", orgId, billsFrom],
    enabled: enabled && !!orgId,
    queryFn: () => fetchDispatchPendingIds(supabase as never, orgId!, billsFrom),
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
    staleTime: 2 * 60_000,
    retry: false,
  });
  const n = useListBadge("dispatch", enabled ? data : undefined);
  return enabled ? n : 0;
}
