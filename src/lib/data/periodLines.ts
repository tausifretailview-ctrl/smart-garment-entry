import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows, fetchInIdBatches, type RangeQuery } from "@/lib/data/fetchInIdBatches";

/**
 * Every sale line of a period: the period's bills first, then their lines in batches of bill ids.
 *
 * One joined request returns at most 1,000 lines and silently drops the rest, so a busy month's
 * GST / brand / size totals on the phone were short (Dec 2026).
 *
 * `columns` must not need the bill itself; `refine` adds line filters (DC view and the like).
 */
export async function fetchSaleLinesOfPeriod<T>(opts: {
  organizationId: string;
  startIso: string;
  endIso: string;
  columns: string;
  /** Leave cancelled bills out. */
  skipCancelled?: boolean;
  refine?: <Q>(query: Q) => Q;
}): Promise<T[]> {
  const bills = await fetchAllRows<{ id: string }>(() => {
    let query = supabase
      .from("sales")
      .select("id")
      .eq("organization_id", opts.organizationId)
      .is("deleted_at", null)
      .gte("sale_date", opts.startIso)
      .lte("sale_date", opts.endIso);
    if (opts.skipCancelled) query = query.eq("is_cancelled", false);
    return query.order("id");
  });
  return fetchInIdBatches<T>(
    bills.map((b) => b.id),
    (ids) => {
      const query = supabase.from("sale_items").select(opts.columns).in("sale_id", ids);
      return (opts.refine ? opts.refine(query) : query).order("id") as unknown as RangeQuery<T>;
    },
  );
}

/** Every purchase line of a period, read the same way (bill dates are plain days). */
export async function fetchPurchaseLinesOfPeriod<T>(opts: {
  organizationId: string;
  fromDate: string;
  toDate: string;
  columns: string;
}): Promise<T[]> {
  const bills = await fetchAllRows<{ id: string }>(() =>
    supabase
      .from("purchase_bills")
      .select("id")
      .eq("organization_id", opts.organizationId)
      .is("deleted_at", null)
      .gte("bill_date", opts.fromDate)
      .lte("bill_date", opts.toDate)
      .order("id"),
  );
  return fetchInIdBatches<T>(
    bills.map((b) => b.id),
    (ids) =>
      supabase.from("purchase_items").select(opts.columns).in("bill_id", ids).order("id") as unknown as RangeQuery<T>,
  );
}
