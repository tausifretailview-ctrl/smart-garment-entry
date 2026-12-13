import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";

/**
 * Red count badges in the side menu (Dec 2026): Website (new orders / enquiries), WhatsApp Inbox
 * (unread customer replies), Dispatch (pending) and Account Tally (days not closed). Each is one
 * small org-scoped count read, cached by React Query and refreshed every few minutes while the
 * window is in front, so low-spec shop PCs are not slowed down.
 */

/** Website → Enquiries rows still "new" (orders, bookings, reserve, restock and enquiries). */
export async function countNewWebsiteEnquiries(client: SupabaseClient, orgId: string): Promise<number> {
  const { count, error } = await client
    .from("website_enquiries")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("status", "new");
  if (error) return 0;
  return count ?? 0;
}

/** Bill delivery_status values that are no longer pending on Dispatch. */
export const NOT_PENDING_DELIVERY = ["in_process", "delivered", "order_cancelled"] as const;

/**
 * Sales → Dispatch "Pending" tab total: accepted sale orders not dispatched yet, plus (when
 * Settings → Sale → "Dispatch Sale Bills too" is on) Sale Bills from that day not dispatched and
 * not made for a sale order. Same rules as the Dispatch page. 0 before the dispatch SQL runs.
 */
export async function countDispatchPending(
  client: SupabaseClient,
  orgId: string,
  billsFromYmd: string | null,
): Promise<number> {
  const { count: orders, error } = await client
    .from("sale_orders")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("customer_accepted", true)
    .neq("status", "cancelled")
    .eq("dispatch_status", "pending")
    .is("deleted_at", null);
  const orderCount = error ? 0 : orders ?? 0;
  if (!billsFromYmd) return orderCount;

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
    .limit(1000);
  if (billErr || !bills?.length) return orderCount;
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
  return orderCount + pendingBillsWithoutOrder(ids, linked);
}

/** Pending bill ids that are not the bill of a sale order (that order is counted already). */
export function pendingBillsWithoutOrder(
  billIds: readonly string[],
  linked: ReadonlyArray<{ invoiced_sale_id: string | null }>,
): number {
  const fromOrder = new Set(linked.map((l) => String(l.invoiced_sale_id || "")).filter(Boolean));
  return billIds.filter((id) => !fromOrder.has(id)).length;
}

/** One badge for a closed menu group: the sum of its items' counts. */
export function groupBadgeCount(...counts: ReadonlyArray<number | false | null | undefined>): number {
  return counts.reduce<number>((s, n) => s + (typeof n === "number" && n > 0 ? n : 0), 0);
}
