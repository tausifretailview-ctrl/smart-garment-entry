import { useEffect, useRef } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { fetchInboxChats, type InboxChat } from "@/components/bulk-whatsapp/bulkWhatsAppApi";
import { fetchShopInbox, fetchShopUnread, INBOX_REPLIES, type ShopChat } from "@/lib/data/waInbox";
import { fetchOwnerInbox } from "@/lib/data/waOwner";
import { messageLine } from "@/lib/waInbox";
import { isCustomerReplyMessage } from "@/utils/whatsappInboxUnread";
import { readShops, scopeKey } from "@/lib/waAppScope";
import { useWaApp } from "./WaAppContext";

export const INBOX_KEY = ["wa-app", "inbox"] as const;
export const shopUnreadKey = (orgId: string) => ["wa-app", "inbox-unread", orgId] as const;
export const shopChatKey = (orgId: string) => ["wa-app", "chat", orgId] as const;

/** Chats of the number of the shop, or of all shops. New replies come live (useInboxLive); the minute is only a safety net. */
export function useShopInbox(limit = INBOX_REPLIES) {
  const { scope } = useWaApp();
  const ids = readShops(scope, "inbox");
  return useQuery({
    queryKey: [...INBOX_KEY, scope.every ? "owner" : "mine", scopeKey(ids), limit],
    queryFn: () => (scope.every ? fetchOwnerInbox(ids?.[0] ?? null, limit) : fetchShopInbox(ids ?? [], limit)),
    enabled: scope.inbox.length > 0,
    staleTime: 10_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    // "Show older" keeps the list; another shop does not show the last one's chats.
    placeholderData: (old, q) => (q?.queryKey[3] === scopeKey(ids) ? old : undefined),
  });
}

/** Chats of the bulk number of the shop, or of all shops that have bulk messages. */
export function useBulkInbox(open: boolean) {
  const { scope } = useWaApp();
  return useQueries({
    // Same key as useInboxChats: the chat that opens from here is there at once.
    queries: scope.bulk.map((s) => ({ queryKey: ["bulk-whatsapp-inbox", s.id], queryFn: () => fetchInboxChats(s.id), refetchInterval: open ? (scope.all ? 20_000 : 8000) : 60_000 })),
    combine: (all) => ({
      chats: all.flatMap((q, i) => (q.data ?? []).map((chat): { shop: string; chat: InboxChat } => ({ shop: scope.bulk[i].id, chat }))),
      pending: all.some((q) => q.isPending),
      failed: all.some((q) => q.isError && !q.data),
      again: () => all.forEach((q) => void q.refetch()),
    }),
  });
}

/** Customers who wrote and nobody read it yet, on the shops' numbers and on this login's bulk number. */
export function useInboxUnread(): number {
  const { scope, userId } = useWaApp();
  // The software owner only looks on: what waits there waits for the shops.
  const shops = scope.every ? [] : scope.inbox;
  const shop = useQueries({
    queries: shops.map((s) => ({ queryKey: shopUnreadKey(s.id), queryFn: () => fetchShopUnread(s.id), staleTime: 10_000, refetchInterval: 60_000, refetchOnWindowFocus: true })),
    combine: (all) => all.reduce((n, q) => n + (q.data ?? 0), 0),
  });
  const bulk = useBulkInbox(false).chats;
  return shop + bulk.filter(({ chat }) => chat.unread_count > 0 && chat.user_id === userId).length;
}

/** A customer writes: the list, the numbers and the open chat follow at once, as in WhatsApp. */
export function useInboxLive() {
  const { scope, path, say } = useWaApp();
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  // Through a ref, so the live line is not cut and made again on every screen.
  const onList = useRef(false);
  onList.current = pathname.replace(/\/+$/, "") === path("inbox");
  // The software owner's list reads itself again every minute instead: every bill of every shop
  // would pass here.
  const shops = scope.every ? "" : scopeKey(scope.inbox.map((s) => s.id));
  const names = useRef(new Map<string, string>());
  names.current = new Map(scope.all ? scope.inbox.map((s) => [s.id, s.name]) : []);
  useEffect(() => {
    if (!shops) return;
    let chatTimer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`wa-app-inbox-${shops.length > 60 ? `all-${shops.slice(0, 36)}` : shops}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "whatsapp_messages", filter: shops.includes(",") ? `organization_id=in.(${shops})` : `organization_id=eq.${shops}` }, (payload) => {
        const row = payload.new as { organization_id?: string; conversation_id?: string; direction?: string; message_type?: string | null; message_text?: string | null };
        const shop = row.organization_id ?? "";
        // Every bill of the shop passes here too: only the chat on the screen is read again.
        const inOpenChat = queryClient.getQueriesData<ShopChat>({ queryKey: shopChatKey(shop), type: "active" }).some(([, chat]) => chat?.ids.includes(row.conversation_id ?? ""));
        if (payload.eventType === "INSERT" && isCustomerReplyMessage(row.direction, row.message_type)) {
          void queryClient.invalidateQueries({ queryKey: INBOX_KEY });
          void queryClient.invalidateQueries({ queryKey: shopUnreadKey(shop) });
          const from = names.current.get(shop);
          if (!inOpenChat && !onList.current) say(`${from ? `${from}, new reply` : "New reply"}: ${messageLine(row.message_type ?? null, row.message_text ?? null).slice(0, 70)}`);
        }
        if (!inOpenChat) return;
        if (chatTimer) clearTimeout(chatTimer);
        chatTimer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: shopChatKey(shop) }), 250);
      })
      .subscribe();
    return () => {
      if (chatTimer) clearTimeout(chatTimer);
      void supabase.removeChannel(channel);
    };
  }, [shops, queryClient, say]);
}
