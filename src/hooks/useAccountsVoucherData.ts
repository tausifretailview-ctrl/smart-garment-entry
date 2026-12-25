import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrgLedgerReferenceData } from "@/hooks/useOrgLedgerReferenceData";

export type AccountsPaymentTabId =
  | "customer-payment"
  | "supplier-payment"
  | "expenses"
  | "employee-salary";

async function fetchAllVoucherEntries(organizationId: string) {
  const allVouchers: any[] = [];
  const PAGE_SIZE = 1000;
  let offset = 0;
  let hasMore = true;
  while (hasMore) {
    const { data, error } = await supabase
      .from("voucher_entries")
      .select(
        "id, voucher_number, voucher_date, voucher_type, total_amount, description, reference_type, reference_id, payment_method, discount_amount, discount_reason, created_at, created_by, category, paid_by, receipt_number"
      )
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    if (data && data.length > 0) {
      allVouchers.push(...data);
      offset += PAGE_SIZE;
      hasMore = data.length === PAGE_SIZE;
    } else {
      hasMore = false;
    }
  }
  return allVouchers;
}

/**
 * Whether the all-vouchers list is needed. With `customerPartiesWanted` given (the full Payments
 * page), Customer Payment shows receipts only in its Customer Receipts window, which reads them
 * with its own query (customer-receipt-vouchers), so the whole voucher list is not needed there
 * (Ella Noor: 8,677 vouchers, 9 trips). The other tabs still use it.
 */
export function accountsVouchersNeeded(
  activeTab: AccountsPaymentTabId,
  customerPartiesWanted?: boolean,
): boolean {
  return !(activeTab === "customer-payment" && customerPartiesWanted !== undefined);
}

/** Whether the Payments screen needs customers and the bills summary now. */
export function accountsPartiesNeeded(
  activeTab: AccountsPaymentTabId,
  loadAllParties: boolean,
  customerPartiesWanted?: boolean,
): boolean {
  return loadAllParties || (activeTab === "customer-payment" && customerPartiesWanted !== false);
}

/**
 * @param loadAllParties load customers and the bills summary on every tab.
 * @param customerPartiesWanted Customer Payment only: whether its customers and bills summary are
 *   needed now. The full Payments page shows them only in the Customer Receipts window (names,
 *   reprint balances), so it passes that window's open state: opening the page no longer
 *   downloads every customer and every bill (Mulund 18k customers: 19 of 26 trips). Leave it
 *   undefined to keep loading them whenever Customer Payment is the tab.
 */
export function useAccountsVoucherData(
  organizationId: string | undefined,
  activeTab: AccountsPaymentTabId,
  enabled: boolean,
  loadAllParties = false,
  customerPartiesWanted?: boolean,
) {
  const orgReady = !!organizationId && enabled;

  const { data: vouchers, isLoading: vouchersLoading } = useQuery({
    queryKey: ["voucher-entries", organizationId],
    queryFn: () => fetchAllVoucherEntries(organizationId!),
    enabled: orgReady && accountsVouchersNeeded(activeTab, customerPartiesWanted),
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const needsSales = accountsPartiesNeeded(activeTab, loadAllParties, customerPartiesWanted);
  const needsCustomers = needsSales;

  const { customers, salesSummary: sales } = useOrgLedgerReferenceData(organizationId, {
    enabled: orgReady,
    loadCustomers: needsCustomers,
    loadSalesSummary: needsSales,
  });

  const needsEmployees = loadAllParties || activeTab === "employee-salary";
  const { data: employees } = useQuery({
    queryKey: ["employees", "vouchers", organizationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("employees")
        .select("id, employee_name, designation")
        .eq("organization_id", organizationId!)
        .order("employee_name");
      if (error) throw error;
      return data || [];
    },
    enabled: orgReady && needsEmployees,
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  return {
    vouchers,
    vouchersLoading,
    sales,
    customers,
    employees,
  };
}
