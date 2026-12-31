import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingRpcFunctionError } from "@/utils/fetchAllRows";

/**
 * Bills by a long id list, through `sales_in_id_list` (SQL 242).
 *
 * A list filtered `id=in.(…)` carries the ids in the web address, and the gateway refuses past
 * about 200 ids. So a Sales Invoice search with more matches (or under 3 letters) read the
 * shop's bills with ILIKE instead: under Row Level Security that cannot use an index and read
 * every bill (31 Dec 2026: 12,045 such pages at ~0.4 s and 3,054 counts at ~0.8 s).
 *
 * The function takes the ids in the request body and returns `sales` rows, still under Row
 * Level Security, so the usual select (with embeds), filters, order, range and count go on top.
 */
export const SALES_ID_LIST_RPC = "sales_in_id_list" as const;

/** Most ids sent in one request (body, not address). */
export const SALES_ID_LIST_MAX = 3000;

/** undefined = not asked yet; then the database's answer for this page load. */
let idListAvailable: boolean | undefined;
let probe: Promise<boolean> | null = null;

/** Test hook. */
export function resetSalesIdListProbe(): void {
  idListAvailable = undefined;
  probe = null;
}

/** True when the function is known to be missing (skip it without asking). */
export function salesIdListKnownMissing(): boolean {
  return idListAvailable === false;
}

/**
 * Whether `sales_in_id_list` is installed. Asked once per page load with an empty list: a list
 * back means yes, "function missing" or any other answer means no (a failed request asks again).
 */
export function salesIdListAvailable(client: SupabaseClient, organizationId: string): Promise<boolean> {
  if (idListAvailable !== undefined) return Promise.resolve(idListAvailable);
  if (!probe) {
    probe = (async () => {
      try {
        const { data, error } = await client.rpc(SALES_ID_LIST_RPC, {
          p_organization_id: organizationId,
          p_ids: [],
        });
        if (error && isMissingRpcFunctionError(error)) {
          idListAvailable = false;
          return false;
        }
        if (error) {
          probe = null;
          return false;
        }
        // The function answers an empty list with []; anything else is not this function.
        idListAvailable = Array.isArray(data);
        return idListAvailable;
      } catch {
        probe = null;
        return false;
      }
    })();
  }
  return probe;
}

/**
 * `sales` rows for these ids, as a query builder: chain filters, order and range as on
 * `client.from("sales").select(select)`. Count is exact (the set is at most
 * {@link SALES_ID_LIST_MAX} bills).
 */
export function salesByIdList(
  client: SupabaseClient,
  organizationId: string,
  ids: readonly string[],
  select: string,
  opts?: { count?: boolean },
) {
  const args = { p_organization_id: organizationId, p_ids: [...ids] };
  const builder = opts?.count
    ? client.rpc(SALES_ID_LIST_RPC, args, { count: "exact" })
    : client.rpc(SALES_ID_LIST_RPC, args);
  return builder.select(select);
}
