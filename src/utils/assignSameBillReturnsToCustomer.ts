import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Same-bill POS exchange: the return is often saved before the cashier picks the
 * customer, so it lands as "Walk-in Customer". The bill's S/R adjust then has no
 * return of its own for that customer, and a later refund of the exchange-excess
 * credit note shows up as Due (ZIBA POS/26-27/323 + SR/26-27/25, 22 Sep 2026).
 *
 * Before the bill saves, move this bill's still-unlinked exchange returns onto the
 * bill's customer so the normal S/R consume links them to the new sale.
 *
 * A return saved under another customer is moved too: PATEL R CHOICE PRCAME SR/26-27/1
 * (₹1,249, 29 Dec 2026) was saved under the shop's "WALL KIN CUSTOMER" row, the cashier then
 * picked the buyer's mobile for POS/26-27/73, the move skipped it (it only took customer-less
 * returns), the buyer had no credit to use and the bill saved Partial with ₹1,249 due though
 * the print showed the S/R. Only exchange returns are touched: they have no credit_notes row
 * to keep in step, and the ids come from this bill's own S/R window.
 */
export async function assignSameBillReturnsToCustomer(
  client: SupabaseClient,
  params: {
    organizationId: string;
    customerId: string | null | undefined;
    customerName: string | null | undefined;
    returnIds: string[];
  },
): Promise<void> {
  const ids = [...new Set(params.returnIds.filter(Boolean))];
  if (!ids.length || !params.customerId || !params.organizationId) return;
  const { error } = await client
    .from("sale_returns")
    .update({
      customer_id: params.customerId,
      customer_name: (params.customerName || "").trim() || "Customer",
    } as never)
    .eq("organization_id", params.organizationId)
    .in("id", ids)
    .eq("refund_type", "exchange")
    .is("linked_sale_id", null)
    .is("deleted_at", null);
  if (error) console.error("assignSameBillReturnsToCustomer failed:", error);
}

/**
 * Same-bill POS exchange on a bill with no customer picked on screen: once the bill is saved,
 * tie the exchange return to it (and to the customer the save linked by mobile, if any).
 * The S/R is stored on the bill itself (walk-in rule), so nothing else links the return, and
 * Sale Returns showed it as "Exchange Credit Pending" though it was used
 * (PRCW SR/26-27/5 on POS/26-27/141, 19 Dec 2026). Only exchange returns already counted as
 * used (credit_status adjusted) and not yet linked to any bill are touched.
 */
export async function linkSameBillReturnsToSale(
  client: SupabaseClient,
  params: {
    organizationId: string;
    saleId: string;
    customerId: string | null | undefined;
    customerName: string | null | undefined;
    returnIds: string[];
  },
): Promise<void> {
  const ids = [...new Set(params.returnIds.filter(Boolean))];
  if (!ids.length || !params.saleId || !params.organizationId) return;
  await assignSameBillReturnsToCustomer(client, {
    organizationId: params.organizationId,
    customerId: params.customerId,
    customerName: params.customerName,
    returnIds: ids,
  });
  const { error } = await client
    .from("sale_returns")
    .update({ linked_sale_id: params.saleId, credit_available_balance: 0 } as never)
    .eq("organization_id", params.organizationId)
    .in("id", ids)
    .eq("refund_type", "exchange")
    .eq("credit_status", "adjusted")
    .is("linked_sale_id", null)
    .is("deleted_at", null);
  if (error) console.error("linkSameBillReturnsToSale failed:", error);
}
