import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";

/** One returned product printed under "SALE RETURN DETAILS" on a POS thermal bill. */
export interface BillSaleReturnItem {
  name: string;
  barcode?: string;
  qty: number;
  rate: number;
  total: number;
}

/** A sale return whose credit was used on the bill (sale_returns.linked_sale_id = the bill). */
export interface BillSaleReturn {
  returnNumber: string;
  returnDate?: string;
  netAmount: number;
  items: BillSaleReturnItem[];
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** "TOP FORMAL" + size "M" + colour "BLUE" → "TOP FORMAL M BLUE" (size/colour only when not already in the name). */
export function saleReturnItemName(productName: string, size?: string | null, color?: string | null): string {
  const base = String(productName || "").trim();
  const words = new Set(base.toUpperCase().split(/\s+/));
  const extra = [size, color]
    .map((s) => String(s || "").trim())
    .filter((s) => s && s !== "-" && s.toUpperCase() !== "FREE" && !s.toUpperCase().split(/\s+/).every((w) => words.has(w)));
  return [base, ...extra].join(" ").trim();
}

/** Sum of returned value; the bill's S/R Adjust can be lower when a return was only partly used. */
export function billSaleReturnsTotal(returns: BillSaleReturn[]): number {
  return Math.round(returns.reduce((s, r) => s + num(r.netAmount), 0) * 100) / 100;
}

/**
 * Sale returns adjusted on a bill, with their products, found by the bill number.
 * Returns [] when none are linked or a read fails (the bill still prints).
 */
export async function fetchBillSaleReturns(
  client: SupabaseClient,
  params: { organizationId: string; billNo: string },
): Promise<BillSaleReturn[]> {
  const billNo = String(params.billNo || "").trim();
  if (!params.organizationId || !billNo) return [];

  const { data: sale, error: saleErr } = await client
    .from("sales")
    .select("id")
    .eq("organization_id", params.organizationId)
    .eq("sale_number", billNo)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();
  if (saleErr || !sale?.id) return [];

  const { data: returns, error: retErr } = await client
    .from("sale_returns")
    .select("id, return_number, return_date, net_amount")
    .eq("organization_id", params.organizationId)
    .eq("linked_sale_id", sale.id)
    .is("deleted_at", null)
    .order("return_date", { ascending: true });
  if (retErr || !returns?.length) return [];

  const ids = returns.map((r: { id: string }) => r.id);
  let lines: Array<Record<string, unknown>>;
  try {
    lines = await fetchInIdBatches<Record<string, unknown>>(ids, (batch) =>
      client
        .from("sale_return_items")
        .select("id, return_id, product_name, size, color, barcode, quantity, unit_price, line_total, created_at")
        .in("return_id", batch)
        .is("deleted_at", null)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true }),
    );
  } catch {
    return [];
  }

  const byReturn = new Map<string, BillSaleReturnItem[]>();
  for (const l of lines) {
    const key = String(l.return_id);
    const list = byReturn.get(key) || [];
    list.push({
      name: saleReturnItemName(String(l.product_name || ""), l.size as string | null, l.color as string | null),
      barcode: String(l.barcode || "").trim() || undefined,
      qty: num(l.quantity),
      rate: num(l.unit_price),
      total: num(l.line_total),
    });
    byReturn.set(key, list);
  }

  return (returns as Array<Record<string, unknown>>).map((r) => ({
    returnNumber: String(r.return_number || "").trim(),
    returnDate: (r.return_date as string) || undefined,
    netAmount: num(r.net_amount),
    items: byReturn.get(String(r.id)) || [],
  }));
}
