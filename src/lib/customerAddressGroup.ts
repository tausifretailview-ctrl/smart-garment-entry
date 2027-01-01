import { supabase } from "@/integrations/supabase/client";
import { GSTIN_STATE_NAMES, extractStateCode } from "@/utils/gstRegisterUtils";

/**
 * Customer Master: State / Pin code / Country boxes beside the address, and a Customer Group
 * (like Tally's customer groups: area, route, type). Columns come from SQL 245; every read here
 * copes with the columns not being there yet.
 */
export type CustomerAddressGroup = {
  state: string;
  pincode: string;
  country: string;
  customer_group: string;
};

export const EMPTY_ADDRESS_GROUP: CustomerAddressGroup = {
  state: "",
  pincode: "",
  country: "",
  customer_group: "",
};

const KEYS = ["state", "pincode", "country", "customer_group"] as const;

export const CUSTOMER_ADDRESS_GROUP_COLUMNS = "state, pincode, country, customer_group";

/** Indian states / UTs for the State box suggestions (from the GSTIN state list). */
export const INDIAN_STATE_NAMES: string[] = Array.from(new Set(Object.values(GSTIN_STATE_NAMES))).sort((a, b) =>
  a.localeCompare(b),
);

const squash = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

/** Group names are kept upper case so "andheri" and "ANDHERI" are one group. */
export function normalizeCustomerGroup(v: unknown): string {
  return squash(v).toUpperCase().slice(0, 60);
}

export function normalizePincode(v: unknown): string {
  return squash(v).slice(0, 12);
}

export function readCustomerAddressGroup(row: unknown): CustomerAddressGroup {
  const r = (row ?? {}) as Record<string, unknown>;
  return {
    state: squash(r.state).slice(0, 60),
    pincode: normalizePincode(r.pincode),
    country: squash(r.country).slice(0, 60),
    customer_group: normalizeCustomerGroup(r.customer_group),
  };
}

/** Only the boxes that changed, so saving works before SQL 245 when nothing new was typed. */
export function customerAddressGroupPatch(
  next: CustomerAddressGroup,
  previous?: CustomerAddressGroup | null,
): Partial<Record<keyof CustomerAddressGroup, string | null>> {
  const a = readCustomerAddressGroup(next);
  const b = readCustomerAddressGroup(previous ?? EMPTY_ADDRESS_GROUP);
  const patch: Partial<Record<keyof CustomerAddressGroup, string | null>> = {};
  for (const key of KEYS) {
    if (a[key] !== b[key]) patch[key] = a[key] || null;
  }
  return patch;
}

/** State name from the GST number's first two digits ("27…" → Maharashtra), "" when unknown. */
export function stateFromGstin(gstin: string | null | undefined): string {
  return GSTIN_STATE_NAMES[extractStateCode(gstin ?? null)] ?? "";
}

/** True when SQL 245 has not been run yet. */
export function isMissingAddressGroupColumn(error: { message?: string; code?: string } | null | undefined): boolean {
  const text = `${error?.code ?? ""} ${error?.message ?? ""}`;
  return /(state|pincode|country|customer_group)/i.test(text) && /(42703|PGRST204|does not exist|schema cache|Could not find)/i.test(text);
}

const PAGE = 1000;

/**
 * customer id → group for every customer of the shop that has one.
 * Returns null when SQL 245 is not run (callers hide the group filter).
 */
export async function fetchCustomerGroupMap(organizationId: string): Promise<Map<string, string> | null> {
  const map = new Map<string, string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("customers")
      .select("id, customer_group")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .not("customer_group", "is", null)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) {
      if (isMissingAddressGroupColumn(error)) return null;
      throw error;
    }
    for (const row of (data ?? []) as { id: string; customer_group: string | null }[]) {
      const g = normalizeCustomerGroup(row.customer_group);
      if (g) map.set(row.id, g);
    }
    if (!data || data.length < PAGE) break;
  }
  return map;
}

/** Group names with how many customers are in each, A→Z. */
export function customerGroupsFromMap(map: Map<string, string> | null | undefined): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const g of map?.values() ?? []) counts.set(g, (counts.get(g) ?? 0) + 1);
  return Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
}

export const CUSTOMER_GROUP_MAP_QUERY_KEY = "customer-group-map";
