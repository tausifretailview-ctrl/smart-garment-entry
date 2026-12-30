import { supabase } from "@/integrations/supabase/client";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { ofShops } from "@/lib/data/waApp";
import { chatNumber } from "@/lib/waApp";
import { shopInboxItems, nameKey, tenDigits, chatPath, cleanChatName, type InboxItem, type ShopChatRow, type ShopMessage, type ShopReplyRow, type ShopSentRow } from "@/lib/waInbox";
import { getEdgeFunctionErrorMessage } from "@/utils/edgeFunctionError";
import { fetchUnreadCountByConversation, WHATSAPP_INBOUND_REPLY_TYPES } from "@/utils/whatsappInboxUnread";

/**
 * Reads and the one send of the phone app's Inbox (the shop's bill number). A chat row exists for
 * every customer who ever got a bill, so the list starts from the customers' own messages.
 */

export const INBOX_REPLIES = 300;

const orgChats = "id, organization_id, customer_phone, customer_name, last_message_at";

/** The shops' own names for these numbers (Customer Master), by `nameKey`. */
async function fetchNames(shops: readonly string[], phones: readonly string[]): Promise<Map<string, string>> {
  const forms = phones.flatMap((p) => {
    const ten = tenDigits(p);
    return ten.length === 10 ? [ten, `91${ten}`, `+91${ten}`] : [];
  });
  const rows = await fetchInIdBatches<{ id: string; organization_id: string; customer_name: string | null; phone: string | null }>(forms, (batch) =>
    ofShops(supabase.from("customers").select("id, organization_id, customer_name, phone"), shops).is("deleted_at", null).in("phone", batch).order("id"),
  ).catch(() => []);
  const names = new Map<string, string>();
  for (const r of rows) {
    const name = cleanChatName(r.customer_name, r.phone ?? "");
    const key = nameKey(r.organization_id, r.phone);
    if (name && !names.has(key)) names.set(key, name);
  }
  return names;
}

/** Customers who wrote to the number of these shops, from the latest `limit` replies of all together. */
export async function fetchShopInbox(shops: readonly string[], limit = INBOX_REPLIES): Promise<{ items: InboxItem[]; more: boolean }> {
  const [{ data, error }, ...counts] = await Promise.all([
    ofShops(supabase.from("whatsapp_messages").select("conversation_id, message_type, message_text, sent_at"), shops)
      .eq("direction", "inbound")
      .in("message_type", [...WHATSAPP_INBOUND_REPLY_TYPES])
      .order("sent_at", { ascending: false })
      .limit(limit),
    ...shops.map(fetchUnreadCountByConversation),
  ]);
  if (error) throw error;
  const unread: Record<string, number> = Object.assign({}, ...counts);
  const replies = (data ?? []) as ShopReplyRow[];
  const ids = [...new Set(replies.map((r) => r.conversation_id))];
  if (ids.length === 0) return { items: [], more: false };
  const chats = await fetchInIdBatches<ShopChatRow>(ids, (batch) => ofShops(supabase.from("whatsapp_conversations").select(orgChats), shops).in("id", batch).order("id"));

  // The shop's own later message is read only for chats where one was sent.
  const lastReply = new Map<string, string>();
  for (const r of replies) if (!lastReply.has(r.conversation_id)) lastReply.set(r.conversation_id, r.sent_at);
  const answered = chats.filter((c) => Date.parse(c.last_message_at) - Date.parse(lastReply.get(c.id) ?? c.last_message_at) > 1500).map((c) => c.id);
  const since = answered.map((id) => lastReply.get(id)!).sort()[0];
  const [sent, names] = await Promise.all([
    fetchInIdBatches<ShopSentRow>(answered, (batch) =>
      supabase
        .from("whatsapp_messages")
        .select("conversation_id, message_type, message_text, sent_at, status")
        .eq("direction", "outbound")
        .gte("sent_at", since)
        .in("conversation_id", batch)
        .order("id"),
    ),
    fetchNames(shops, chats.map((c) => c.customer_phone)),
  ]);
  return { items: shopInboxItems({ chats, replies, sent, unread, names }), more: replies.length >= limit };
}

/** How many customers wrote and were not read yet. */
export const fetchShopUnread = async (orgId: string) => Object.values(await fetchUnreadCountByConversation(orgId)).filter((n) => n > 0).length;

export type Person = { key: string; name: string | null; phone: string };

/**
 * Customers to write to: Customer Master by name or mobile (the newest without a search), and
 * numbers that got a message but are not in the Customer Master.
 */
export async function findPeople(orgId: string, typed: string, rows = 40): Promise<Person[]> {
  const text = typed.trim().replace(/[%_*\\]/g, "");
  const digits = text.replace(/\D/g, "");
  const isNumber = digits.length >= 3 && /^[\d\s+()-]+$/.test(text);
  const word = isNumber ? tenDigits(digits) : text;
  let q = supabase.from("customers").select("id, customer_name, phone").eq("organization_id", orgId).is("deleted_at", null).not("phone", "is", null).neq("phone", "");
  if (word.length >= 2) q = q.or(`customer_name.ilike.${pgFilterValue(`%${word}%`)},phone.ilike.${pgFilterValue(`%${word}%`)}`);
  const customers = word.length >= 2 ? q.order("customer_name") : q.order("created_at", { ascending: false });
  const chats =
    word.length >= 2
      ? supabase
          .from("whatsapp_conversations")
          .select(orgChats)
          .eq("organization_id", orgId)
          .or(`customer_name.ilike.${pgFilterValue(`%${word}%`)},customer_phone.ilike.${pgFilterValue(`%${word}%`)}`)
          .order("last_message_at", { ascending: false })
          .limit(rows)
      : null;
  const [a, b] = await Promise.all([customers.limit(rows), chats]);
  if (a.error) throw a.error;
  const people = new Map<string, Person>();
  const add = (key: string, name: string | null, phone: string | null) => {
    const n = chatNumber(phone);
    if (n.length < 10 || people.has(n)) return;
    people.set(n, { key, name: cleanChatName(name, n), phone: n });
  };
  for (const c of a.data ?? []) add(c.id, c.customer_name, c.phone);
  for (const c of (b?.data ?? []) as ShopChatRow[]) add(c.id, c.customer_name, c.customer_phone);
  return [...people.values()].slice(0, rows);
}

/** People found by a search as lines of the Inbox, for customers who have not written yet. */
export const peopleItems = (people: readonly Person[], shop: string): InboxItem[] =>
  people.map((p) => ({ key: `person-${p.key}`, shop, source: "shop", to: chatPath(p.phone), phone: p.phone, name: p.name, preview: "", mine: null, at: "", unread: 0, tags: [], silent: true }));

// ── One chat ───────────────────────────────────────────────────────────────────────────────

export const CHAT_PAGE = 60;

export type ShopChat = { ids: string[]; phone: string; name: string | null; messages: ShopMessage[]; more: boolean };

/** Everything the shop's number and this customer wrote, the latest `limit` messages. */
export async function fetchShopChat(orgId: string, phone: string, limit = CHAT_PAGE): Promise<ShopChat> {
  const digits = phone.replace(/\D/g, "");
  const forms = [...new Set([digits, chatNumber(digits), tenDigits(digits)])].filter(Boolean);
  const [{ data: chats, error }, names] = await Promise.all([
    supabase.from("whatsapp_conversations").select(orgChats).eq("organization_id", orgId).in("customer_phone", forms).order("last_message_at", { ascending: false }).limit(5),
    fetchNames([orgId], [digits]),
  ]);
  if (error) throw error;
  const rows = (chats ?? []) as ShopChatRow[];
  const ids = rows.map((c) => c.id);
  const name = names.get(nameKey(orgId, digits)) ?? rows.map((c) => cleanChatName(c.customer_name, digits)).find(Boolean) ?? null;
  if (ids.length === 0) return { ids, phone: chatNumber(digits), name, messages: [], more: false };
  const { data, error: failed } = await supabase
    .from("whatsapp_messages")
    .select("id, conversation_id, wamid, direction, message_type, message_text, status, sent_at, delivered_at, read_at")
    .in("conversation_id", ids)
    .order("sent_at", { ascending: false })
    .limit(limit);
  if (failed) throw failed;
  const messages = (data ?? []) as unknown as ShopMessage[];
  return { ids, phone: chatNumber(digits), name, messages, more: messages.length >= limit };
}

/**
 * Sends one message from the shop's number. The server writes it to the chat and to the message
 * logs, so nothing is saved here. `name` keeps the chat's name (the server saves what it is given).
 */
export async function sendShopMessage(orgId: string, phone: string, text: string, name: string | null): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke("send-whatsapp", {
    body: {
      organizationId: orgId,
      // With "+" the number is complete as it is (also outside India).
      phone: `+${chatNumber(phone)}`,
      message: text,
      messageType: "text",
      inboxReply: true,
      ...(name ? { saleData: { customer_name: name } } : {}),
    },
  });
  if (error) throw new Error(await getEdgeFunctionErrorMessage(error, data, "Not sent"));
  const answer = (data ?? {}) as { success?: boolean; error?: string; messageId?: string };
  if (answer.success === false) throw new Error(answer.error || "Not sent");
  return answer.messageId ?? null;
}
