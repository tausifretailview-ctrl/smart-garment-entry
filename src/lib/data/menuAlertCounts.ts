import type { SupabaseClient } from "@supabase/supabase-js";
import { DISPATCH_ACCEPTED_ORDER_STATUSES } from "@/lib/data/saleOrderDispatch";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { WHATSAPP_INBOUND_REPLY_TYPES } from "@/utils/whatsappInboxUnread";

/**
 * Red count badges in the side menu (Dec 2026): Website (new orders / enquiries), WhatsApp Inbox
 * (unread customer replies), Dispatch (pending) and Account Tally (days not closed). Each is one
 * small org-scoped read (a count, or ids only), cached by React Query and refreshed every few
 * minutes while the window is in front, so low-spec shop PCs are not slowed down. Opening the
 * page clears the badge for that user (src/lib/menuBadgeSeen.ts).
 */

/** Website → Enquiries rows still "new" (orders, bookings, reserve, restock and enquiries), after `sinceIso`. */
export async function countNewWebsiteEnquiries(
  client: SupabaseClient,
  orgId: string,
  sinceIso: string | null = null,
): Promise<number> {
  let q = client
    .from("website_enquiries")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("status", "new");
  if (sinceIso) q = q.gt("created_at", sinceIso);
  const { count, error } = await q;
  if (error) return 0;
  return count ?? 0;
}

/** Website → Order Book: website orders still Booked (status new). */
export async function countNewWebsiteOrders(client: SupabaseClient, orgId: string): Promise<number> {
  const { count, error } = await client
    .from("website_enquiries")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("status", "new")
    .like("message", "STORE ORDER · %");
  if (error) return 0;
  return count ?? 0;
}

/** Unread customer replies in WhatsApp Inbox that came after `sinceIso` (all unread when null). */
export async function countUnreadWhatsAppSince(
  client: SupabaseClient,
  orgId: string,
  sinceIso: string | null,
): Promise<number> {
  let q = client
    .from("whatsapp_messages")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("direction", "inbound")
    .in("message_type", [...WHATSAPP_INBOUND_REPLY_TYPES])
    .is("read_at", null);
  if (sinceIso) q = q.gt("created_at", sinceIso);
  const { count, error } = await q;
  if (error) return 0;
  return count ?? 0;
}

/** Bill delivery_status values that are no longer pending on Dispatch. */
export const NOT_PENDING_DELIVERY = ["in_process", "delivered", "order_cancelled"] as const;

/** Most pending rows read for the badge (ids only). */
const PENDING_ID_LIMIT = 1000;

/**
 * Sales → Dispatch "Pending" + "Packing" tab rows (ids, "o:" orders / "b:" bills): accepted, billed
 * sale orders not dispatched yet, plus (when Settings → Sale → "Dispatch Sale Bills too" is on) Sale Bills from
 * that day not dispatched and not made for a sale order. Same rules as the Dispatch page.
 * Empty before the dispatch SQL runs.
 */
export async function fetchDispatchPendingIds(
  client: SupabaseClient,
  orgId: string,
  billsFromYmd: string | null,
): Promise<string[]> {
  const { data: orders, error } = await client
    .from("sale_orders")
    .select("id")
    .eq("organization_id", orgId)
    .eq("customer_accepted", true)
    .in("status", [...DISPATCH_ACCEPTED_ORDER_STATUSES])
    .eq("dispatch_status", "pending")
    .is("deleted_at", null)
    .order("id")
    .limit(PENDING_ID_LIMIT);
  const out = error ? [] : (orders as Array<{ id: string }> | null ?? []).map((o) => `o:${o.id}`);
  if (!billsFromYmd) return out;

  // Only the ids of pending bills (a short list), then drop those made for a sale order.
  const { data: bills, error: billErr } = await client
    .from("sales")
    .select("id")
    .eq("organization_id", orgId)
    .eq("sale_type", "sale_invoice")
    .eq("is_cancelled", false)
    .is("deleted_at", null)
    .gte("sale_date", `${billsFromYmd}T00:00:00+05:30`)
    .or(`delivery_status.is.null,delivery_status.not.in.(${NOT_PENDING_DELIVERY.join(",")})`)
    .order("id")
    .limit(PENDING_ID_LIMIT);
  if (billErr || !bills?.length) return out;
  const ids = (bills as Array<{ id: string }>).map((b) => String(b.id));
  const linked = await fetchInIdBatches<{ invoiced_sale_id: string | null }>(ids, (batch) =>
    client
      .from("sale_orders")
      .select("invoiced_sale_id")
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .in("invoiced_sale_id", batch)
      .order("id") as never,
  ).catch(() => [] as Array<{ invoiced_sale_id: string | null }>);
  return [...out, ...pendingBillsWithoutOrder(ids, linked).map((id) => `b:${id}`)];
}

/** Pending bill ids that are not the bill of a sale order (that order is counted already). */
export function pendingBillsWithoutOrder(
  billIds: readonly string[],
  linked: ReadonlyArray<{ invoiced_sale_id: string | null }>,
): string[] {
  const fromOrder = new Set(linked.map((l) => String(l.invoiced_sale_id || "")).filter(Boolean));
  return billIds.filter((id) => !fromOrder.has(id));
}

/** One badge for a closed menu group: the sum of its items' counts. */
export function groupBadgeCount(...counts: ReadonlyArray<number | false | null | undefined>): number {
  return counts.reduce<number>((s, n) => s + (typeof n === "number" && n > 0 ? n : 0), 0);
}
