/**
 * Pieces held for open website orders (Booked / Payment approved), shown on the shop's own screens.
 *
 * Stock (product_variants.stock_qty) changes only when the bill is made: booking and cancelling a
 * website order never touch it. Until the bill, the website hides held pieces, Size Stock and the
 * Stock Report show them, and POS / Sale Bill warn before selling one (Tausif, 20 Dec 2026:
 * "Show held stock, warn in POS"; cutting stock at booking was turned down).
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { heldOrderLines, orderHoldsStock } from "@/lib/websiteOrderBook";

export const WEBSITE_HELD_STOCK_QUERY_HEAD = "website-held-stock";
/** Held pieces are re-read at most this often (on focus or when a check finds them older). */
export const WEBSITE_HELD_STOCK_STALE_MS = 30_000;

export type WebsiteHeldOrder = {
  id: string;
  customer_name: string | null;
  status: string | null;
  order_lines: unknown;
};

export type WebsiteHeldPiece = { qty: number; customers: string[] };
/** Pieces held per variant (size) id. */
export type WebsiteHeldStock = Record<string, WebsiteHeldPiece>;

/** Open website orders of the shop (small: only Booked / Payment approved, partial index). */
export async function fetchWebsiteHeldOrders(orgId: string): Promise<WebsiteHeldOrder[]> {
  const { data, error } = await supabase
    .from("website_enquiries" as never)
    .select("id, customer_name, status, order_lines")
    .eq("organization_id", orgId)
    .eq("kind", "order")
    .in("status", ["new", "contacted"]);
  if (error) throw error;
  return (data ?? []) as unknown as WebsiteHeldOrder[];
}

/**
 * Pieces held per size. `excludeOrderId`: the order POS is billing right now (Make bill), whose
 * own pieces are the ones being sold.
 */
export function websiteHeldStock(
  orders: readonly WebsiteHeldOrder[] | null | undefined,
  excludeOrderId?: string | null,
): WebsiteHeldStock {
  const out: WebsiteHeldStock = {};
  for (const order of orders ?? []) {
    if (!orderHoldsStock(order.status)) continue;
    if (excludeOrderId && order.id === excludeOrderId) continue;
    const customer = (order.customer_name || "").trim() || "website shopper";
    for (const line of heldOrderLines(order)) {
      const piece = (out[line.variant_id] ??= { qty: 0, customers: [] });
      piece.qty += line.qty;
      if (!piece.customers.includes(customer)) piece.customers.push(customer);
    }
  }
  return out;
}

/** Total pieces and orders held (for a one-line note above a report). */
export function websiteHeldTotals(orders: readonly WebsiteHeldOrder[] | null | undefined): {
  pieces: number;
  orders: number;
} {
  const held = websiteHeldStock(orders);
  const pieces = Object.values(held).reduce((s, p) => s + p.qty, 0);
  const withPieces = (orders ?? []).filter(
    (o) => orderHoldsStock(o.status) && heldOrderLines(o).length > 0,
  ).length;
  return { pieces, orders: withPieces };
}

function customersText(customers: readonly string[]): string {
  if (customers.length <= 2) return customers.join(", ");
  return `${customers.slice(0, 2).join(", ")} +${customers.length - 2} more`;
}

/**
 * Warning for a counter sale that eats into pieces held for a website order, or null.
 * `available`: stock the bill may use (stock now + pieces freed when editing a bill).
 */
export function websiteHeldWarning(args: {
  productName: string;
  size?: string | null;
  available: number;
  requested: number;
  held: WebsiteHeldPiece | null | undefined;
}): string | null {
  const held = args.held?.qty ?? 0;
  if (held <= 0 || args.requested <= 0) return null;
  if (args.available - held >= args.requested) return null;
  const name = `${args.productName || "Item"}${args.size ? ` (${args.size})` : ""}`;
  const orders = args.held!.customers.length === 1 ? "a website order" : "website orders";
  const verb = held === 1 ? "is" : "are";
  return (
    `${name}: ${held} of ${Math.max(args.available, 0)} in stock ${verb} held for ${orders} ` +
    `(${customersText(args.held!.customers)}). If you sell it, that order will be short. ` +
    "Check Website → Order Book."
  );
}

/** Open website orders of the shop, cached for 30 s. Empty when the read fails. */
export function useWebsiteHeldOrders(orgId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: [WEBSITE_HELD_STOCK_QUERY_HEAD, orgId],
    enabled: enabled && !!orgId,
    staleTime: WEBSITE_HELD_STOCK_STALE_MS,
    refetchOnWindowFocus: true,
    retry: false,
    queryFn: async () => {
      try {
        return await fetchWebsiteHeldOrders(orgId!);
      } catch {
        // A warning helper: never stop billing or a report because this read failed.
        return [] as WebsiteHeldOrder[];
      }
    },
  });
}
