import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";

/**
 * Other live bills that also use the credit of these sale returns. Deleting the return takes
 * its credit note away from them too, so the cashier is told before pressing delete.
 */
export async function fetchOtherBillsUsingReturns(
  client: SupabaseClient,
  params: { organizationId: string; saleId: string; returnIds: string[] },
): Promise<string[]> {
  if (!params.returnIds.length) return [];
  const returns = await fetchInIdBatches<{ credit_note_id: string | null }>(
    params.returnIds,
    (batch) =>
      client
        .from("sale_returns")
        .select("id, credit_note_id")
        .eq("organization_id", params.organizationId)
        .in("id", batch)
        .order("id") as never,
  );
  const noteIds = [...new Set(returns.map((r) => r.credit_note_id).filter((id): id is string => !!id))];
  if (!noteIds.length) return [];

  const vouchers = await fetchInIdBatches<{ reference_id: string | null }>(noteIds, (batch) =>
    client
      .from("voucher_entries")
      .select("id, reference_id")
      .eq("organization_id", params.organizationId)
      .eq("payment_method", "credit_note_adjustment")
      .is("deleted_at", null)
      .in("source_document_id", batch)
      .order("id") as never,
  );
  const saleIds = [
    ...new Set(vouchers.map((v) => v.reference_id).filter((id): id is string => !!id && id !== params.saleId)),
  ];
  if (!saleIds.length) return [];

  const sales = await fetchInIdBatches<{ sale_number: string | null }>(saleIds, (batch) =>
    client
      .from("sales")
      .select("id, sale_number")
      .eq("organization_id", params.organizationId)
      .is("deleted_at", null)
      .in("id", batch)
      .order("id") as never,
  );
  return sales.map((s) => s.sale_number || "").filter(Boolean);
}
