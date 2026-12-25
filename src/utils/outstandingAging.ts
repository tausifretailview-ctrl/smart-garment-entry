import type { SupabaseClient } from "@supabase/supabase-js";
import { differenceInDays } from "date-fns";
import { daysPastDue, dueAgeBucket } from "@/utils/industrialMode";
import { isMissingRpcFunctionError } from "@/utils/fetchAllRows";

/**
 * Accounts → Outstanding: per customer, what is owed and how old it is.
 *
 * The database works it out (get_outstanding_aging, SQL 220) and sends one small row per
 * customer. Before that, the tab downloaded every customer, every live bill and the shop's
 * receipts to work it out here; that path stays as the fallback while the function is missing.
 */

export type AgingBuckets = { current: number; d30: number; d60: number; d90: number; d90plus: number };

export type CustomerOutstanding = {
  id: string;
  name: string;
  phone: string | null;
  totalOutstanding: number;
  invoiceCount: number;
  oldestDays: number;
  aging: AgingBuckets;
  /** Industrial mode: the same dues aged by days past the bill's due date ("current" = not due yet). */
  dueAging: AgingBuckets;
  /** Industrial mode: most days any open bill is past its due date (0 when nothing is overdue). */
  maxOverdueDays: number;
};

export const emptyAging = (): AgingBuckets => ({ current: 0, d30: 0, d60: 0, d90: 0, d90plus: 0 });

export const OUTSTANDING_AGING_RPC = "get_outstanding_aging" as const;

type AgingCustomer = { id: string; customer_name: string; phone?: string | null; opening_balance?: number | null };
type AgingSale = {
  id: string;
  customer_id?: string | null;
  net_amount?: number | null;
  paid_amount?: number | null;
  sale_return_adjust?: number | null;
  sale_date: string;
  due_date?: string | null;
};
export type AgingVoucher = {
  reference_id?: string | null;
  reference_type?: string | null;
  total_amount?: number | null;
  payment_method?: string | null;
  description?: string | null;
};

/** The browser version (fallback): the same rules the database function follows. */
export function buildOutstandingAging(
  customersData: readonly AgingCustomer[],
  salesData: readonly AgingSale[],
  receiptVouchers: readonly AgingVoucher[] | null | undefined,
  today: Date = new Date(),
): Map<string, CustomerOutstanding> {
  // Build voucher payment map (sale_id -> total paid via vouchers)
  const invoiceVoucherPayments = new Map<string, number>();
  const openingBalancePayments = new Map<string, number>();
  const saleToCustomerMap = new Map<string, string>();

  salesData.forEach((s) => {
    if (s.customer_id) saleToCustomerMap.set(s.id, s.customer_id);
  });

  receiptVouchers?.forEach((v) => {
    if (!v.reference_id) return;
    // Skip advance/CN adjustment receipts so they don't inflate cash voucherPaid
    const desc = (v.description || "").toLowerCase();
    const isAdv =
      v.payment_method === "advance_adjustment" ||
      desc.includes("adjusted from advance balance") ||
      desc.includes("advance adjusted");
    const isCn =
      v.payment_method === "credit_note_adjustment" ||
      desc.includes("credit note adjusted") ||
      desc.includes("cn adjusted");
    if (isAdv || isCn) return;
    const customerId = saleToCustomerMap.get(v.reference_id);
    if (v.reference_type === "sale" || customerId) {
      invoiceVoucherPayments.set(
        v.reference_id,
        (invoiceVoucherPayments.get(v.reference_id) || 0) + (Number(v.total_amount) || 0),
      );
    } else if (v.reference_type === "customer") {
      openingBalancePayments.set(
        v.reference_id,
        (openingBalancePayments.get(v.reference_id) || 0) + (Number(v.total_amount) || 0),
      );
    }
  });

  const customerMap = new Map<string, AgingCustomer>();
  customersData.forEach((c) => customerMap.set(c.id, c));

  const customerOutstandings = new Map<string, CustomerOutstanding>();

  salesData.forEach((sale) => {
    if (!sale.customer_id) return;
    const netAmount = Number(sale.net_amount) || 0;
    const salePaid = Number(sale.paid_amount) || 0;
    const sra = Number(sale.sale_return_adjust) || 0;
    const voucherPaid = invoiceVoucherPayments.get(sale.id) || 0;
    const effectivePaid = Math.max(salePaid, voucherPaid);
    const outstanding = Math.max(0, Math.round(netAmount - effectivePaid - sra));

    if (outstanding < 1) return;

    const daysOld = differenceInDays(today, new Date(sale.sale_date));
    const customer = customerMap.get(sale.customer_id);
    if (!customer) return;

    let entry = customerOutstandings.get(sale.customer_id);
    if (!entry) {
      entry = {
        id: sale.customer_id,
        name: customer.customer_name,
        phone: customer.phone ?? null,
        totalOutstanding: 0,
        invoiceCount: 0,
        oldestDays: 0,
        aging: emptyAging(),
        dueAging: emptyAging(),
        maxOverdueDays: 0,
      };
      customerOutstandings.set(sale.customer_id, entry);
    }

    entry.totalOutstanding += outstanding;
    entry.invoiceCount += 1;
    entry.oldestDays = Math.max(entry.oldestDays, daysOld);

    if (daysOld <= 7) entry.aging.current += outstanding;
    else if (daysOld <= 30) entry.aging.d30 += outstanding;
    else if (daysOld <= 60) entry.aging.d60 += outstanding;
    else if (daysOld <= 90) entry.aging.d90 += outstanding;
    else entry.aging.d90plus += outstanding;

    const overdueDays = daysPastDue(sale.due_date, sale.sale_date, today);
    const dueKey = dueAgeBucket(overdueDays);
    entry.dueAging[dueKey === "notDue" ? "current" : dueKey] += outstanding;
    entry.maxOverdueDays = Math.max(entry.maxOverdueDays, overdueDays);
  });

  // Add opening balances as 90+ day outstanding
  customersData.forEach((c) => {
    const ob = Number(c.opening_balance) || 0;
    const obPaid = openingBalancePayments.get(c.id) || 0;
    const obOutstanding = Math.max(0, Math.round(ob - obPaid));
    if (obOutstanding < 1) return;

    let entry = customerOutstandings.get(c.id);
    if (!entry) {
      entry = {
        id: c.id,
        name: c.customer_name,
        phone: c.phone ?? null,
        totalOutstanding: 0,
        invoiceCount: 0,
        oldestDays: 999,
        aging: emptyAging(),
        dueAging: emptyAging(),
        maxOverdueDays: 0,
      };
      customerOutstandings.set(c.id, entry);
    }
    entry.totalOutstanding += obOutstanding;
    entry.aging.d90plus += obOutstanding;
    entry.oldestDays = Math.max(entry.oldestDays, 365);
    entry.dueAging.d90plus += obOutstanding;
    entry.maxOverdueDays = Math.max(entry.maxOverdueDays, 365);
  });

  return customerOutstandings;
}

export type OutstandingAgingRpcRow = {
  customer_id: string;
  customer_name: string | null;
  phone: string | null;
  total_outstanding: number | string | null;
  invoice_count: number | null;
  oldest_days: number | null;
  age_current: number | string | null;
  age_d30: number | string | null;
  age_d60: number | string | null;
  age_d90: number | string | null;
  age_d90plus: number | string | null;
  due_current: number | string | null;
  due_d30: number | string | null;
  due_d60: number | string | null;
  due_d90: number | string | null;
  due_d90plus: number | string | null;
  max_overdue_days: number | null;
};

const n = (v: unknown) => Number(v) || 0;

export function outstandingAgingFromRpcRows(rows: readonly OutstandingAgingRpcRow[]): Map<string, CustomerOutstanding> {
  const map = new Map<string, CustomerOutstanding>();
  for (const r of rows) {
    if (!r?.customer_id) continue;
    map.set(r.customer_id, {
      id: r.customer_id,
      name: r.customer_name ?? "",
      phone: r.phone ?? null,
      totalOutstanding: n(r.total_outstanding),
      invoiceCount: n(r.invoice_count),
      oldestDays: n(r.oldest_days),
      aging: { current: n(r.age_current), d30: n(r.age_d30), d60: n(r.age_d60), d90: n(r.age_d90), d90plus: n(r.age_d90plus) },
      dueAging: { current: n(r.due_current), d30: n(r.due_d30), d60: n(r.due_d60), d90: n(r.due_d90), d90plus: n(r.due_d90plus) },
      maxOverdueDays: n(r.max_overdue_days),
    });
  }
  return map;
}

let agingRpcMissing = false;

/** Test hook: forget a previous "function missing" answer. */
export function resetOutstandingAgingProbe(): void {
  agingRpcMissing = false;
}

/**
 * Ask the database for the age buckets. null = function not installed yet (use the browser
 * version). Other errors throw, like the old downloads did.
 */
export async function fetchOutstandingAgingFromDb(
  client: SupabaseClient,
  organizationId: string,
): Promise<Map<string, CustomerOutstanding> | null> {
  if (agingRpcMissing) return null;
  const { data, error } = await client.rpc(OUTSTANDING_AGING_RPC, { p_organization_id: organizationId });
  if (error) {
    if (isMissingRpcFunctionError(error)) {
      agingRpcMissing = true;
      return null;
    }
    throw error;
  }
  return outstandingAgingFromRpcRows((data ?? []) as OutstandingAgingRpcRow[]);
}
