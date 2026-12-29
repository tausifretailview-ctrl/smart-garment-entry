import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useInboxChats } from "@/components/bulk-whatsapp/bulkWhatsAppApi";
import { fetchShopInbox, fetchShopUnread, INBOX_REPLIES, type ShopChat } from "@/lib/data/waInbox";
import { messageLine } from "@/lib/waInbox";
import { isCustomerReplyMessage } from "@/utils/whatsappInboxUnread";
import { useWaApp } from "./WaAppContext";

export const shopInboxKey = (orgId: string) => ["wa-app", "inbox", orgId] as const;
export const shopUnreadKey = (orgId: string) => ["wa-app", "inbox-unread", orgId] as const;
export const shopChatKey = (orgId: string) => ["wa-app", "chat", orgId] as const;

/** Chats of the shop's number. New replies come live (useInboxLive); the minute is only a safety net. */
export function useShopInbox(limit = INBOX_REPLIES) {
  const { orgId, access } = useWaApp();
  return useQuery({
    queryKey: [...shopInboxKey(orgId), limit],
    queryFn: () => fetchShopInbox(orgId, limit),
    enabled: access.inbox,
    staleTime: 10_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    placeholderData: (old) => old,
  });
}

/** Customers who wrote and nobody read it yet, on the shop's number and on this login's bulk number. */
export function useInboxUnread(): number {
  const { orgId, userId, access } = useWaApp();
  const shop = useQuery({ queryKey: shopUnreadKey(orgId), queryFn: () => fetchShopUnread(orgId), enabled: access.inbox, staleTime: 10_000, refetchInterval: 60_000, refetchOnWindowFocus: true });
  const bulk = useInboxChats(orgId, false, access.bulk).data ?? [];
  return (shop.data ?? 0) + bulk.filter((c) => c.unread_count > 0 && c.user_id === userId).length;
}

/** A customer writes: the list, the numbers and the open chat follow at once, as in WhatsApp. */
export function useInboxLive() {
  const { orgId, access, path, say } = useWaApp();
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  // Through a ref, so the live line is not cut and made again on every screen.
  const onList = useRef(false);
  onList.current = pathname.replace(/\/+$/, "") === path("inbox");
  useEffect(() => {
    if (!access.inbox) return;
    let chatTimer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`wa-app-inbox-${orgId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "whatsapp_messages", filter: `organization_id=eq.${orgId}` }, (payload) => {
        const row = payload.new as { conversation_id?: string; direction?: string; message_type?: string | null; message_text?: string | null };
        // Every bill of the shop passes here too: only the chat on the screen is read again.
        const inOpenChat = queryClient.getQueriesData<ShopChat>({ queryKey: shopChatKey(orgId), type: "active" }).some(([, chat]) => chat?.ids.includes(row.conversation_id ?? ""));
        if (payload.eventType === "INSERT" && isCustomerReplyMessage(row.direction, row.message_type)) {
          void queryClient.invalidateQueries({ queryKey: shopInboxKey(orgId) });
          void queryClient.invalidateQueries({ queryKey: shopUnreadKey(orgId) });
          if (!inOpenChat && !onList.current) say(`New reply: ${messageLine(row.message_type ?? null, row.message_text ?? null).slice(0, 70)}`);
        }
        if (!inOpenChat) return;
        if (chatTimer) clearTimeout(chatTimer);
        chatTimer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: shopChatKey(orgId) }), 250);
      })
      .subscribe();
    return () => {
      if (chatTimer) clearTimeout(chatTimer);
      void supabase.removeChannel(channel);
    };
  }, [access.inbox, orgId, queryClient, say]);
}
