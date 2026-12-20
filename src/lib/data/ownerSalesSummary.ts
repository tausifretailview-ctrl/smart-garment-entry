import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcFunctionError } from "@/utils/fetchAllRows";

/** Owner phone app → Sales tab, added up in the database (SQL 205, get_owner_sales_summary). */
export type OwnerSalesSummary = {
  total: number;
  count: number;
  qty: number;
  cash: number;
  upi: number;
  card: number;
  topProducts: Array<{ name: string; size: string; qty: number; revenue: number }>;
  topCustomers: Array<{ name: string; bills: number; total: number }>;
  brands: Array<{ name: string; total: number }>;
};

const num = (v: unknown) => Number(v) || 0;

export function parseOwnerSalesSummary(raw: unknown): OwnerSalesSummary {
  const r = (raw ?? {}) as Record<string, any>;
  const list = (v: unknown) => (Array.isArray(v) ? v : []) as Array<Record<string, any>>;
  return {
    total: num(r.total),
    count: num(r.count),
    qty: num(r.qty),
    cash: num(r.cash),
    upi: num(r.upi),
    card: num(r.card),
    topProducts: list(r.top_products).map((p) => ({
      name: p.name ?? "",
      size: p.size ?? "",
      qty: num(p.qty),
      revenue: num(p.revenue),
    })),
    topCustomers: list(r.top_customers).map((c) => ({
      name: c.name || "Walk-in",
      bills: num(c.bills),
      total: num(c.total),
    })),
    brands: list(r.brands).map((b) => ({ name: b.name || "Unknown", total: num(b.total) })),
  };
}

/**
 * One small answer instead of every bill and bill line of the period.
 * Null while SQL 205 is not installed: the screen then falls back to the old download.
 */
export async function fetchOwnerSalesSummary(
  organizationId: string,
  startIso: string,
  endIso: string,
): Promise<OwnerSalesSummary | null> {
  const { data, error } = await (supabase.rpc as any)("get_owner_sales_summary", {
    p_organization_id: organizationId,
    p_start: startIso,
    p_end: endIso,
  });
  if (error) {
    if (isMissingRpcFunctionError(error)) return null;
    throw error;
  }
  return parseOwnerSalesSummary(data);
}
