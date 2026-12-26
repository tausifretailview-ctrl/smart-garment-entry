import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";

export type BillAdjustedReturnLine = {
  productName: string;
  size: string;
  barcode: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

export type BillAdjustedReturn = {
  id: string;
  returnNumber: string;
  returnDate: string | null;
  netAmount: number;
  refundType: string | null;
  lines: BillAdjustedReturnLine[];
};

function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/**
 * Sale returns already adjusted on a POS bill: the ones tied to the saved bill (linked_sale_id)
 * plus this bill's exchange returns not linked yet (held bill, or saved earlier in this edit).
 * The S/R window lists them when the bill is opened again, so the cashier sees what was
 * returned before adding more return products (Tausif, 26 Dec 2026).
 */
export async function fetchBillAdjustedReturns(
  client: SupabaseClient,
  params: { organizationId: string; saleId?: string | null; returnIds?: string[] | null },
): Promise<BillAdjustedReturn[]> {
  const orgId = String(params.organizationId || "").trim();
  const saleId = String(params.saleId || "").trim();
  const ids = [...new Set((params.returnIds || []).filter((id) => typeof id === "string" && !!id))];
  if (!orgId || (!saleId && !ids.length)) return [];

  const filters: string[] = [];
  if (saleId) filters.push(`linked_sale_id.eq.${saleId}`);
  if (ids.length) filters.push(`id.in.(${ids.join(",")})`);

  const { data: headers, error } = await client
    .from("sale_returns")
    .select("id, return_number, return_date, net_amount, refund_type, created_at")
    .eq("organization_id", orgId)
    .is("deleted_at", null)
    .or(filters.join(","))
    .order("created_at", { ascending: true });
  if (error) throw error;
  const rows = (headers || []) as Array<{
    id: string;
    return_number?: string | null;
    return_date?: string | null;
    net_amount?: number | null;
    refund_type?: string | null;
  }>;
  if (!rows.length) return [];

  const items = await fetchInIdBatches<Record<string, unknown>>(
    rows.map((r) => r.id),
    (batch) =>
      client
        .from("sale_return_items")
        .select("id, return_id, product_name, size, barcode, quantity, unit_price, line_total")
        .in("return_id", batch)
        .order("id") as never,
  );
  const byReturn = new Map<string, BillAdjustedReturnLine[]>();
  for (const it of items) {
    const rid = String(it.return_id || "");
    const list = byReturn.get(rid) || [];
    list.push({
      productName: String(it.product_name || ""),
      size: String(it.size || ""),
      barcode: (it.barcode as string | null) ?? null,
      quantity: Number(it.quantity) || 0,
      unitPrice: roundMoney(Number(it.unit_price) || 0),
      lineTotal: roundMoney(Number(it.line_total) || 0),
    });
    byReturn.set(rid, list);
  }

  return rows.map((r) => ({
    id: r.id,
    returnNumber: String(r.return_number || ""),
    returnDate: r.return_date ?? null,
    netAmount: roundMoney(Number(r.net_amount) || 0),
    refundType: r.refund_type ?? null,
    lines: byReturn.get(r.id) || [],
  }));
}

/**
 * S/R on the bill after one more same-bill return is saved from the S/R window. The new return
 * adds to what the bill already holds: before, it replaced it, so editing a bill with S/R and
 * returning one more product dropped the first return from the bill's S/R.
 */
export function addSameBillReturnToSr(params: {
  currentSaleReturnAdjust: number;
  currentSameBillReturnGross: number;
  newReturnAmount: number;
}): { saleReturnAdjust: number; sameBillReturnGross: number } {
  const current = Math.max(0, roundMoney(params.currentSaleReturnAdjust));
  const gross = Math.max(0, roundMoney(params.currentSameBillReturnGross));
  const added = Math.max(0, roundMoney(params.newReturnAmount));
  // The gross can be above the S/R field (exchange excess) — keep the larger as the base.
  const base = Math.max(current, gross);
  const total = roundMoney(base + added);
  return { saleReturnAdjust: total, sameBillReturnGross: total };
}
