/**
 * Who may add purchase bills in the Field Sales app (Tausif, 1 Jan 2027): the shop's switch in
 * Settings → Sale plus a tick per salesman, so purchase rates are not open to every salesman.
 * The database checks both again at Save (can_add_phone_purchase, SQL 246).
 */
import { supabase } from "@/integrations/supabase/client";
import { rpcClient } from "@/lib/data/supabaseRpcClient";
import { isMissingRpcFunctionError } from "@/utils/fetchAllRows";

/** Settings → Sale → Field Sales purchase entry. Off until the owner turns it on. */
export function isFieldSalesPurchaseOn(saleSettings: Record<string, unknown> | null | undefined): boolean {
  return saleSettings?.field_sales_purchase_entry === true;
}

/** "not_ready" = SQL 246 is not run yet. */
export type PurchaseRight = "yes" | "no" | "not_ready";

export async function fetchPurchaseRight(organizationId: string): Promise<PurchaseRight> {
  const { data, error } = await rpcClient.rpc("can_add_phone_purchase", { p_organization_id: organizationId });
  if (error) {
    if (isMissingRpcFunctionError(error)) return "not_ready";
    throw new Error(error.message);
  }
  return data === true ? "yes" : "no";
}

export type PurchaseSalesman = { id: string; name: string; allowed: boolean };

const isMissingColumn = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42703" || e.code === "PGRST204" || /field_purchase_access/.test(e.message || ""));

/** Salesmen of the Field Sales app with their purchase tick; "not_ready" = SQL 246 is not run yet. */
export async function fetchPurchaseSalesmen(organizationId: string): Promise<PurchaseSalesman[] | "not_ready"> {
  const { data, error } = await supabase
    .from("employees")
    .select("id, employee_name, field_purchase_access" as "id, employee_name")
    .eq("organization_id", organizationId)
    .eq("field_sales_access", true)
    .is("deleted_at", null)
    .order("employee_name");
  if (isMissingColumn(error)) return "not_ready";
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<{ id: string; employee_name: string; field_purchase_access?: boolean }>).map((e) => ({
    id: e.id,
    name: e.employee_name,
    allowed: e.field_purchase_access === true,
  }));
}

/** Tick or untick one salesman. Throws when nothing was saved. */
export async function setPurchaseSalesman(organizationId: string, employeeId: string, allowed: boolean): Promise<void> {
  const { data, error } = await supabase
    .from("employees")
    .update({ field_purchase_access: allowed } as never)
    .eq("organization_id", organizationId)
    .eq("id", employeeId)
    .select("id");
  if (error) throw new Error(isMissingColumn(error) ? "Run SQL 246 first." : error.message);
  if (!data?.length) throw new Error("This login may not change employees.");
}
