import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { ATOMIC_SALE_ID_PLACEHOLDER, saveSaleWithItemsAtomic } from "@/lib/saveSaleAtomic";
import { softCancelEmptySaleHeader } from "@/utils/saleEmptyHeaderRollback";

/**
 * Review B9 / B10 (Dec 2026): a new bill and its lines, saved together.
 *
 * The POS Delivery Challan screen and Sale Order → "Convert to Sale Bill" inserted the bill, then
 * its lines, as two requests. When the lines failed, a bill with no items stayed behind (a POS DC
 * bill already marked paid in cash). Now:
 *  - one database transaction (save_sale_with_items_atomic): all of it or nothing;
 *  - while that function is missing, or the shop turned "One-step bill save" off: the old two
 *    steps, and a header whose lines did not save is cancelled again (the lines go in one insert,
 *    so either all of them are in or none).
 * Throws when the bill was not saved; nothing is left behind then.
 */
export async function saveSaleHeaderAndLines(
  client: SupabaseClient<Database>,
  args: {
    organizationId: string;
    userId: string | null | undefined;
    header: Record<string, unknown>;
    /** The bill's lines for a sale id (the database sets the real one in the one-step save). */
    lines: (saleId: string) => Record<string, unknown>[];
    /** Settings → POS "One-step bill save" (isAtomicBillSaveEnabled). */
    oneStep: boolean;
  },
): Promise<Record<string, unknown> & { id: string }> {
  const { organizationId, userId, header, lines, oneStep } = args;
  if (oneStep) {
    const atomic = await saveSaleWithItemsAtomic(client, organizationId, header, lines(ATOMIC_SALE_ID_PLACEHOLDER));
    if (atomic) return atomic.sale;
  }

  const { data: sale, error: saleError } = await client
    .from("sales")
    .insert([{ ...header, organization_id: organizationId } as never])
    .select()
    .single();
  if (saleError) throw saleError;
  const saved = sale as unknown as Record<string, unknown> & { id: string };

  const { error: itemsError } = await client.from("sale_items").insert(lines(saved.id) as never);
  if (itemsError) {
    try {
      await softCancelEmptySaleHeader(client, saved.id, userId);
    } catch {
      throw new Error(
        `Bill ${String(saved.sale_number ?? "")} was saved without its items and could not be cancelled. Cancel it on the Sales dashboard before saving again.`,
      );
    }
    throw itemsError;
  }
  return saved;
}
