import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import { rpcClient } from "@/lib/data/supabaseRpcClient";
import type { ShopChat } from "@/lib/data/waInbox";
import { chatNumber } from "@/lib/waApp";
import { chatPath, cleanChatName, messageLine, type InboxItem, type ShopMessage } from "@/lib/waInbox";

/**
 * The software owner's view of the phone app (platform admin login): every shop's messages and
 * customers' replies in one place, to read only. Message logs and day totals are open to that
 * login by the tables' own rules; replies come through two functions (SQL 240) that check the
 * role in the database.
 */

/** Is this login the software owner's? Throws when it could not be checked. */
export async function isSoftwareOwner(userId: string): Promise<boolean> {
  // The all-shops role: not in the generated types.
  const db = supabase as unknown as {
    from: (table: string) => { select: (columns: string) => { eq: (c: string, v: string) => { eq: (c: string, v: string) => { limit: (n: number) => PromiseLike<{ data: unknown[] | null; error: Error | null }> } } } };
  };
  const { data, error } = await db.from("user_roles").select("role").eq("user_id", userId).eq("role", "platform_admin").limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

export async function fetchEveryShop(): Promise<{ id: string; name: string; slug: string }[]> {
  const rows = await fetchAllRows<{ id: string; name: string; slug: string }>(() => supabase.from("organizations").select("id, name, slug").order("id"));
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

/** Shops whose WhatsApp link is down right now, as on the Platform Admin page. */
export async function fetchShopsLoggedOut(): Promise<Record<string, boolean>> {
  const { data, error } = await supabase.functions.invoke("whatsapp-gateway-proxy", { body: { action: "platform-link-alerts" } });
  if (error) throw error;
  const alerts = (data as { alerts?: { organizationId: string; integrationOn: boolean }[] } | null)?.alerts ?? [];
  return Object.fromEntries(alerts.filter((a) => a.integrationOn).map((a) => [a.organizationId, false]));
}

/** What to say when the two functions are not in the database yet, or the login may not use them. */
function explain(error: { message: string; code?: string }): Error {
  if (error.code === "PGRST202" || error.code === "42883" || /schema cache|does not exist/i.test(error.message)) return new Error("Run SQL 240 in Supabase once to see the replies of all shops here.");
  return new Error(error.message);
}

type InboxRow = {
  organization_id: string;
  conversation_id: string;
  customer_phone: string;
  customer_name: string | null;
  reply_at: string;
  reply_type: string | null;
  reply_text: string | null;
  answer_at: string | null;
  answer_type: string | null;
  answer_text: string | null;
  answer_status: string | null;
  unread_count: number | null;
  more: boolean | null;
};

export function ownerInboxItems(rows: readonly InboxRow[]): InboxItem[] {
  return rows.map((r) => ({
    key: `shop-${r.conversation_id}`,
    shop: r.organization_id,
    source: "shop",
    to: chatPath(r.customer_phone),
    phone: r.customer_phone,
    name: cleanChatName(r.customer_name, r.customer_phone),
    preview: r.answer_at ? messageLine(r.answer_type, r.answer_text) : messageLine(r.reply_type, r.reply_text),
    mine: r.answer_at ? r.answer_status || "sent" : null,
    at: r.answer_at ?? r.reply_at,
    unread: Number(r.unread_count) || 0,
    tags: [],
  }));
}

/** Customers who wrote to any shop (or to `shop`), from the latest `limit` replies. */
export async function fetchOwnerInbox(shop: string | null, limit: number): Promise<{ items: InboxItem[]; more: boolean }> {
  const { data, error } = await rpcClient.rpc("platform_whatsapp_inbox", { p_organization_id: shop, p_limit: limit });
  if (error) throw explain(error);
  const rows = (data ?? []) as InboxRow[];
  return { items: ownerInboxItems(rows), more: rows[0]?.more === true };
}

/** One customer's chat with one shop, the latest `limit` messages. */
export async function fetchOwnerChat(shop: string, phone: string, limit: number): Promise<ShopChat> {
  const { data, error } = await rpcClient.rpc("platform_whatsapp_chat", { p_organization_id: shop, p_phone: phone, p_limit: limit });
  if (error) throw explain(error);
  const rows = (data ?? []) as (ShopMessage & { customer_name: string | null })[];
  const name = rows.map((r) => cleanChatName(r.customer_name, phone)).find(Boolean) ?? null;
  return {
    ids: [...new Set(rows.map((r) => r.conversation_id))],
    phone: chatNumber(phone),
    name,
    messages: rows.map(({ customer_name: _name, ...m }) => m),
    more: rows.length >= limit,
  };
}
