/**
 * Field Sales: which customers' balance and ledger the signed-in salesman may see (SQL 168).
 *
 * Settings → Sale → "Salesmen see only their own customers" (sale_settings.field_sales_own_customers_only).
 * When it is on, a salesman sees the customers assigned to him in Customer Master plus the
 * customers he booked a sale order for. Admins, managers and salesmen with "Can see all
 * customers" ticked in Employee Master see everyone. The server decides
 * (`get_field_sales_customer_scope`); before SQL 168 is run the app shows every customer, as before.
 * Booking a new order can still pick any customer: only balances and ledgers are kept back.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";

export const FIELD_SALES_OWN_CUSTOMERS_SETTING = "field_sales_own_customers_only";

export type FieldSalesCustomerScope = { restricted: false } | { restricted: true; ids: ReadonlySet<string> };

export const ALL_CUSTOMERS_SCOPE: FieldSalesCustomerScope = { restricted: false };

export function readFieldSalesOwnCustomersOnly(saleSettings: unknown): boolean {
  return (saleSettings as Record<string, unknown> | null | undefined)?.[FIELD_SALES_OWN_CUSTOMERS_SETTING] === true;
}

/** The RPC's answer as a scope. Anything unexpected (function not there yet) shows everyone. */
export function parseFieldSalesCustomerScope(data: unknown): FieldSalesCustomerScope {
  const d = data as { restricted?: unknown; customer_ids?: unknown } | null | undefined;
  if (!d || d.restricted !== true) return ALL_CUSTOMERS_SCOPE;
  const ids = Array.isArray(d.customer_ids) ? d.customer_ids.map(String) : [];
  return { restricted: true, ids: new Set(ids) };
}

export function customerInScope(scope: FieldSalesCustomerScope | undefined, customerId: string | null | undefined): boolean {
  if (!scope || !scope.restricted) return true;
  return !!customerId && scope.ids.has(customerId);
}

export function filterCustomersByScope<T extends { id: string }>(rows: readonly T[], scope: FieldSalesCustomerScope | undefined): T[] {
  if (!scope || !scope.restricted) return rows as T[];
  return rows.filter((r) => scope.ids.has(r.id));
}

export async function fetchFieldSalesCustomerScope(orgId: string): Promise<FieldSalesCustomerScope> {
  const { data, error } = await (supabase.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>)("get_field_sales_customer_scope", {
    p_org_id: orgId,
  });
  if (error) {
    // Not run yet (PGRST202 / 42883): show everyone, as before SQL 168.
    if (error.code === "PGRST202" || error.code === "42883") return ALL_CUSTOMERS_SCOPE;
    throw error;
  }
  return parseFieldSalesCustomerScope(data);
}

export const FIELD_SALES_CUSTOMER_SCOPE_QUERY_KEY = "field-sales-customer-scope";

/** `scope` is undefined while loading: screens wait for it before showing balances. */
export function useFieldSalesCustomerScope() {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  const query = useQuery({
    queryKey: [FIELD_SALES_CUSTOMER_SCOPE_QUERY_KEY, orgId],
    queryFn: () => fetchFieldSalesCustomerScope(orgId!),
    enabled: !!orgId,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  return { scope: query.data, isLoading: query.isLoading, error: query.error, refetch: query.refetch };
}
