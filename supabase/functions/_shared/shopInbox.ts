/**
 * Which shop's Inbox a customer's WhatsApp reply belongs to (Ezzy ERP WhatsApp, the shop's bill number).
 *
 * The number is the shop's own phone, so friends, family and staff write to it too. A text is kept
 * only when Ezzy ERP sent that person a customer message (bill, order, reminder, offer or a chat
 * answer) in the last SHOP_INBOX_DAYS days. Messages to the owner or staff do not count.
 *
 * With Common WhatsApp (SQL 106) one number serves a whole group: the reply goes to the shop that
 * wrote to the customer last.
 *
 * Pure: the database client and the "which login does this shop use" lookup are passed in.
 */

/** The logs table itself keeps 90 days (older rows move to the archive). */
export const SHOP_INBOX_DAYS = 90;
/** Without an earlier chat row (website order confirmations, wishes) only this far back is read. */
export const SHOP_INBOX_LOG_ONLY_DAYS = 14;

/** Sent to the owner or staff, not to a customer. */
export const NOT_CUSTOMER_MESSAGE_TYPES = [
  "test",
  "stock_pick_list",
  "owner_day_close",
  "low_rating_alert",
  "website_order_paid_shop",
] as const;

/** How the same mobile may be saved: "919812345678" and "9812345678". */
export function phoneForms(phone: string): string[] {
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (!digits) return [];
  return digits.length === 12 && digits.startsWith("91") ? [digits, digits.slice(2)] : [digits];
}

// deno-lint-ignore no-explicit-any
type Db = any;

/** When this shop last sent the number a customer message, or null. */
async function lastCustomerMessageAt(db: Db, organizationId: string, phones: string[], days: number, now: number): Promise<string | null> {
  const { data } = await db
    .from("whatsapp_logs")
    .select("created_at")
    .eq("organization_id", organizationId)
    .eq("provider", "builtin")
    .in("phone_number", phones)
    .in("status", ["sent", "delivered", "read"])
    .not("template_type", "in", `(${NOT_CUSTOMER_MESSAGE_TYPES.join(",")})`)
    .gte("created_at", new Date(now - days * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(1);
  return (data?.[0]?.created_at as string | undefined) ?? null;
}

/**
 * The shop this reply is for, or null when nobody with this number is a customer (then nothing is
 * saved). `loginShop` = the shop whose number got the message; `loginOf` = the shop whose number a
 * shop sends from (itself, or its group's main shop).
 */
export async function shopOfReply(
  db: Db,
  loginShop: string,
  phone: string,
  loginOf: (organizationId: string) => Promise<string>,
  now = Date.now(),
): Promise<string | null> {
  const phones = phoneForms(phone);
  if (phones.length === 0) return null;
  // Every message sent through send-whatsapp has a chat row, so a stranger ends here with one indexed read.
  const { data: chats } = await db
    .from("whatsapp_conversations")
    .select("organization_id")
    .in("customer_phone", phones)
    .order("last_message_at", { ascending: false })
    .limit(20);
  const shops = [...new Set(((chats ?? []) as { organization_id: string }[]).map((c) => c.organization_id))];
  let best: { shop: string; at: string } | null = null;
  for (const shop of shops) {
    // A customer of another, unrelated shop that also uses Ezzy ERP.
    if (shop !== loginShop && (await loginOf(shop)) !== loginShop) continue;
    const at = await lastCustomerMessageAt(db, shop, phones, SHOP_INBOX_DAYS, now);
    if (at && (!best || at > best.at)) best = { shop, at };
  }
  if (best) return best.shop;
  return (await lastCustomerMessageAt(db, loginShop, phones, SHOP_INBOX_LOG_ONLY_DAYS, now)) ? loginShop : null;
}
