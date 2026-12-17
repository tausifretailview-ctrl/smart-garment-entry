import { supabase } from "@/integrations/supabase/client";

/**
 * After the POS bill for a website order is saved: mark the order Billed (frees its held
 * stock). Works for any login of the shop (SQL 190, mark_website_order_billed); false when the
 * SQL has not run yet or the call failed.
 */
export async function markWebsiteOrderBilled(orderId: string, saleId: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc("mark_website_order_billed" as never, {
      p_order_id: orderId,
      p_sale_id: saleId,
    } as never);
    return !error && data === true;
  } catch {
    return false;
  }
}
