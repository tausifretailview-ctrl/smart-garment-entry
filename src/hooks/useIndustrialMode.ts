import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSettings } from "./useSettings";
import { useOrganization } from "@/contexts/OrganizationContext";
import {
  EMPTY_CUSTOMER_CREDIT_TERMS,
  INDUSTRIAL_MODE_FEATURE,
  godownsEnabled,
  resolveIndustrialMode,
  type CustomerCreditTerms,
  type IndustrialModeConfig,
  type IndustrialModeSettings,
} from "@/utils/industrialMode";
import {
  readCustomerCreditControlConfig,
  resolveCustomerCreditControl,
  type CustomerCreditControl,
  type OpenBillRow,
} from "@/utils/customerCreditControl";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";

/** True when Platform Admin turned on Industrial mode for this shop (shows the Settings switch). */
export function useIndustrialModeAvailable(): boolean {
  const { hasFeature } = useOrganization();
  return hasFeature(INDUSTRIAL_MODE_FEATURE);
}

export function useIndustrialMode(): IndustrialModeSettings {
  const { data } = useSettings();
  const available = useIndustrialModeAvailable();
  const config = (data as { sale_settings?: { industrial_mode?: IndustrialModeConfig } } | null)
    ?.sale_settings?.industrial_mode;
  return resolveIndustrialMode(available, config);
}

/**
 * Godowns (Godowns, Godown Transfers, "Receive into" / "Dispatch from" / "Return from"):
 * on in Industrial mode, and for any shop that turns on Settings → Purchase → "Godown module".
 */
export function useGodownsEnabled(): boolean {
  const { data } = useSettings();
  const industrialOn = useIndustrialMode().enabled;
  return godownsEnabled(industrialOn, (data as { purchase_settings?: unknown } | null)?.purchase_settings);
}

export const customerCreditTermsKey = (orgId: string | null | undefined, customerId: string | null | undefined) =>
  ["customer-credit-terms", orgId || "", customerId || ""] as const;

/**
 * Credit limit / days for one party. Read separately from the main customer
 * select so shops that have not run the industrial SQL keep working.
 * Only runs when Industrial mode is on.
 */
export async function fetchCustomerCreditTerms(
  organizationId: string,
  customerId: string,
): Promise<CustomerCreditTerms> {
  // Columns are new (industrial SQL); not in generated types yet.
  const { data, error } = await supabase
    .from("customers" as any)
    .select("credit_limit, credit_days, contact_person, pan_number")
    .eq("id", customerId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) throw error;
  const row = (data ?? {}) as unknown as Partial<Record<keyof CustomerCreditTerms, unknown>>;
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  return {
    credit_limit: num(row.credit_limit),
    credit_days: num(row.credit_days),
    contact_person: (row.contact_person as string | null) ?? null,
    pan_number: (row.pan_number as string | null) ?? null,
  };
}

export function useCustomerCreditTerms(customerId: string | null | undefined, enabled: boolean) {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  return useQuery({
    queryKey: customerCreditTermsKey(orgId, customerId),
    queryFn: () => fetchCustomerCreditTerms(orgId as string, customerId as string),
    enabled: enabled && !!orgId && !!customerId,
    staleTime: 60_000,
    placeholderData: EMPTY_CUSTOMER_CREDIT_TERMS,
  });
}

/**
 * Credit limit / credit days checks for any shop: Settings → Sale → "Customer credit limit &
 * due days", or Industrial mode (which keeps its own limit setting unless that one is set).
 */
export function useCustomerCreditControl(): CustomerCreditControl {
  const { data } = useSettings();
  const industrial = useIndustrialMode();
  const saleSettings = (data as { sale_settings?: unknown } | null)?.sale_settings;
  return resolveCustomerCreditControl(industrial, readCustomerCreditControlConfig(saleSettings));
}

export const customerOpenBillsKey = (orgId: string | null | undefined, customerId: string | null | undefined) =>
  ["customer-open-bills", orgId || "", customerId || ""] as const;

/** Unpaid / part-paid bills of one party (oldest first), for the overdue check on Sale Bill. */
export async function fetchCustomerOpenBills(organizationId: string, customerId: string): Promise<OpenBillRow[]> {
  const { data, error } = await supabase
    .from("sales")
    .select("id, sale_number, sale_date, net_amount, paid_amount, sale_return_adjust")
    .eq("organization_id", organizationId)
    .eq("customer_id", customerId)
    .is("deleted_at", null)
    .eq("is_cancelled", false)
    .or("payment_status.is.null,payment_status.not.in.(completed,hold)")
    .order("sale_date", { ascending: true })
    .limit(500);
  if (error) throw error;
  const bills = (data ?? []) as OpenBillRow[];
  if (bills.length === 0) return bills;

  // Receipts entered against a bill may not have moved its paid_amount yet (as on Outstanding).
  const voucherPaid = new Map<string, number>();
  const vouchers = await fetchInIdBatches(
    bills.map((b) => b.id),
    (ids) =>
      supabase
        .from("voucher_entries")
        .select("reference_id, total_amount, payment_method, description")
        .eq("organization_id", organizationId)
        .eq("voucher_type", "receipt")
        .is("deleted_at", null)
        .in("reference_id", ids),
  );
  for (const v of vouchers as Array<{ reference_id: string | null; total_amount: number | null; payment_method: string | null; description: string | null }>) {
    if (!v.reference_id) continue;
    const desc = (v.description || "").toLowerCase();
    if (
      v.payment_method === "advance_adjustment" ||
      v.payment_method === "credit_note_adjustment" ||
      desc.includes("advance adjusted") ||
      desc.includes("adjusted from advance balance") ||
      desc.includes("credit note adjusted") ||
      desc.includes("cn adjusted")
    ) continue;
    voucherPaid.set(v.reference_id, (voucherPaid.get(v.reference_id) || 0) + (Number(v.total_amount) || 0));
  }
  return bills.map((b) => ({ ...b, voucher_paid: voucherPaid.get(b.id) ?? 0 }));
}

export function useCustomerOpenBills(customerId: string | null | undefined, enabled: boolean) {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  return useQuery({
    queryKey: customerOpenBillsKey(orgId, customerId),
    queryFn: () => fetchCustomerOpenBills(orgId as string, customerId as string),
    enabled: enabled && !!orgId && !!customerId,
    staleTime: 30_000,
  });
}
