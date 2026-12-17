import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";

export const SALE_ORDER_LIST_PAGE_SIZE = 50;

// Narrow list-only column set. Wide fields (tax_type, invoice_format, gross/discount/gst,
// round_off, notes, terms_conditions, shipping_address, customer_email, customer_address,
// quotation_id) are re-fetched on demand via fetchSaleOrderWithItems(id) for
// Convert / Print / WhatsApp actions — never rendered in the list itself.
const SALE_ORDER_LIST_COLUMNS = [
  "id",
  "order_number",
  "order_date",
  "expected_delivery_date",
  "customer_id",
  "customer_name",
  "customer_phone",
  "net_amount",
  "status",
  "customer_accepted",
  "created_at",
  "organization_id",
  // Salesman column + filter (Dec 2026): field app orders save created_by = salesman login
  // and salesman = login email; desktop orders save salesman = picked staff name.
  "created_by",
  "salesman",
].join(", ");

/** Qty fields only — enough for list subtext (fulfilled/total items). */
const SALE_ORDER_ITEM_QTY_EMBED = "order_qty, fulfilled_qty, pending_qty";

/** Columns added by later SQL (75 acceptance, 76 dispatch); left out when not run yet. */
const OPTIONAL_LIST_COLUMNS = [
  { cols: "acceptance_status", pattern: /acceptance_status/i },
  { cols: "dispatch_status, dispatch_staff", pattern: /dispatch_/i },
];
const missingOptional = new Set<string>();
function saleOrderListSelect(): string {
  const extra = OPTIONAL_LIST_COLUMNS.filter((o) => !missingOptional.has(o.cols)).map((o) => o.cols);
  return [SALE_ORDER_LIST_COLUMNS, ...extra, `sale_order_items(${SALE_ORDER_ITEM_QTY_EMBED})`].join(", ");
}
export const SALE_ORDER_LIST_SELECT = saleOrderListSelect();

/** Status filter value for orders put on Hold from the acceptance drop-down. */
export const SALE_ORDER_HOLD_FILTER = "hold";

/** Orders on Hold (acceptance drop-down); null before SQL 75 is run. */
export async function fetchSaleOrderHoldCount(organizationId: string): Promise<number | null> {
  const { count, error } = await supabase
    .from("sale_orders")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .eq("acceptance_status" as never, "hold" as never);
  if (error) {
    if (/acceptance_status/i.test(String(error.message || "")) || error.code === "42703") return null;
    throw error;
  }
  return count ?? 0;
}

export type SaleOrderListFilters = {
  statusFilter: string;
  customerFilter: string;
  /** "all", or a salesman key from saleOrderSalesmanOptions (staff id / plain name). */
  salesmanFilter?: string;
  /** Options shown in the Salesman filter, to turn the key into a query. */
  salesmanOptions?: SaleOrderSalesmanOption[];
  fromDate?: Date;
  toDate?: Date;
  searchQuery: string;
};

/** Staff row used to name the salesman of an order. */
export type SaleOrderStaff = {
  id: string;
  employee_name: string;
  user_id: string | null;
  email: string | null;
};

export type SaleOrderSalesmanOption = {
  key: string;
  name: string;
  userId: string | null;
  /** Texts saved in sale_orders.salesman for this person (staff name, login email). */
  texts: string[];
};

/** All staff of the shop not in the recycle bin (inactive kept, old orders still name them). */
export async function fetchSaleOrderStaff(organizationId: string): Promise<SaleOrderStaff[]> {
  const { data, error } = await supabase
    .from("employees")
    .select("id, employee_name, user_id, email")
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .order("employee_name");
  if (error) throw error;
  return (data || []) as SaleOrderStaff[];
}

function looksLikeEmail(v: string) {
  return /^[^\s@]+@[^\s@]+$/.test(v);
}

/**
 * Who took the order. Field app orders: the staff linked to the login (created_by), else the
 * part of the saved email before "@". Desktop orders: the salesman picked on the order.
 */
export function saleOrderSalesmanName(
  order: { created_by?: string | null; salesman?: string | null },
  staff: SaleOrderStaff[],
): string {
  const text = String(order.salesman || "").trim();
  if (text && !looksLikeEmail(text)) return text;
  if (order.created_by && text) {
    const byLogin = staff.find((s) => s.user_id && s.user_id === order.created_by);
    if (byLogin) return byLogin.employee_name;
  }
  if (text) {
    const byEmail = staff.find((s) => s.email && s.email.trim().toLowerCase() === text.toLowerCase());
    if (byEmail) return byEmail.employee_name;
    return text.split("@")[0];
  }
  return "";
}

/** Salesman filter choices: every staff member (name + login email), A→Z. */
export function saleOrderSalesmanOptions(staff: SaleOrderStaff[]): SaleOrderSalesmanOption[] {
  return staff
    .filter((s) => s.employee_name?.trim())
    .map((s) => ({
      key: s.id,
      name: s.employee_name.trim(),
      userId: s.user_id,
      texts: Array.from(new Set([s.employee_name.trim(), s.email?.trim()].filter(Boolean) as string[])),
    }));
}

export type SaleOrderDashboardStats = {
  total: number;
  totalValue: number;
  pending: number;
  partial: number;
  confirmed: number;
  pendingItems: number;
  pendingValue: number;
  conversionRate: string;
};

type FilterableQuery = {
  eq: (column: string, value: unknown) => FilterableQuery;
  or: (filters: string) => FilterableQuery;
  gte: (column: string, value: string) => FilterableQuery;
  lte: (column: string, value: string) => FilterableQuery;
};

function escapeIlikeTerm(raw: string): string {
  return raw.replace(/[%_,]/g, " ").trim();
}

export function applySaleOrderListFilters<Q extends FilterableQuery>(
  query: Q,
  filters: SaleOrderListFilters,
): Q {
  let q = query;

  if (filters.statusFilter === SALE_ORDER_HOLD_FILTER) {
    // "On hold" is the acceptance drop-down (SQL 75), not the order status.
    q = q.eq("acceptance_status", "hold") as Q;
  } else if (filters.statusFilter !== "all") {
    q = q.eq("status", filters.statusFilter) as Q;
  }

  if (filters.customerFilter !== "all") {
    q = q.or(
      `customer_id.eq.${filters.customerFilter},customer_name.eq.${pgFilterValue(filters.customerFilter)}`,
    ) as Q;
  }

  if (filters.fromDate) {
    q = q.gte("order_date", format(filters.fromDate, "yyyy-MM-dd")) as Q;
  }

  if (filters.toDate) {
    const end = format(filters.toDate, "yyyy-MM-dd");
    q = q.lte("order_date", `${end}T23:59:59.999Z`) as Q;
  }

  if (filters.salesmanFilter && filters.salesmanFilter !== "all") {
    const opt = filters.salesmanOptions?.find((o) => o.key === filters.salesmanFilter);
    const parts = [
      ...(opt?.texts ?? [filters.salesmanFilter]).map((t) => `salesman.eq.${pgFilterValue(t)}`),
      // Field app login of this staff (salesman text saved as email).
      ...(opt?.userId ? [`and(created_by.eq.${opt.userId},salesman.ilike.${pgFilterValue("%@%")})`] : []),
    ];
    q = q.or(parts.join(",")) as Q;
  }

  const term = escapeIlikeTerm(filters.searchQuery);
  if (term) {
    const pattern = `%${term}%`;
    q = q.or(
      `order_number.ilike.${pgFilterValue(pattern)},customer_name.ilike.${pgFilterValue(pattern)},customer_phone.ilike.${pgFilterValue(pattern)}`,
    ) as Q;
  }

  return q;
}

export function sumSaleOrderItemQtys(
  items: Array<{ order_qty?: number | null; fulfilled_qty?: number | null; pending_qty?: number | null }> | null | undefined,
) {
  const rows = items ?? [];
  return {
    totalItems: rows.reduce((sum, row) => sum + Number(row.order_qty || 0), 0),
    fulfilledItems: rows.reduce((sum, row) => sum + Number(row.fulfilled_qty || 0), 0),
    pendingItems: rows.reduce((sum, row) => sum + Number(row.pending_qty || 0), 0),
  };
}

export async function fetchSaleOrderListPage(
  organizationId: string,
  filters: SaleOrderListFilters,
  page: number,
  pageSize: number,
) {
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const run = (select: string) => {
    let query = supabase
      .from("sale_orders")
      .select(select, { count: "exact" })
      .eq("organization_id", organizationId)
      .is("deleted_at", null);
    query = applySaleOrderListFilters(query as any, filters) as any;
    return query.order("created_at", { ascending: false }).range(from, to);
  };

  let { data, error, count } = await run(saleOrderListSelect());
  for (let tries = 0; error && tries < OPTIONAL_LIST_COLUMNS.length; tries += 1) {
    const missing = OPTIONAL_LIST_COLUMNS.find(
      (o) => !missingOptional.has(o.cols) && o.pattern.test(String(error?.message || "")),
    );
    if (!missing) break;
    missingOptional.add(missing.cols);
    ({ data, error, count } = await run(saleOrderListSelect()));
  }

  if (error) throw error;

  return {
    rows: data ?? [],
    totalCount: count ?? 0,
  };
}

export async function fetchSaleOrderDashboardStats(
  organizationId: string,
): Promise<SaleOrderDashboardStats> {
  const { data, error } = await (supabase.rpc as any)("get_sale_order_dashboard_stats", {
    p_organization_id: organizationId,
  });

  if (error) throw error;

  const row = (Array.isArray(data) ? data[0] : data) as
    | {
        total?: number | null;
        total_value?: number | null;
        pending?: number | null;
        partial?: number | null;
        confirmed?: number | null;
        pending_items?: number | null;
        pending_value?: number | null;
        conversion_rate?: number | null;
      }
    | null
    | undefined;

  const total = Number(row?.total ?? 0);
  const confirmed = Number(row?.confirmed ?? 0);

  return {
    total,
    totalValue: Number(row?.total_value ?? 0),
    pending: Number(row?.pending ?? 0),
    partial: Number(row?.partial ?? 0),
    confirmed,
    pendingItems: Number(row?.pending_items ?? 0),
    pendingValue: Number(row?.pending_value ?? 0),
    conversionRate: total > 0 ? ((confirmed / total) * 100).toFixed(1) : "0",
  };
}

async function fetchSaleOrderCustomerOptionsPaginated(organizationId: string) {
  const rows: Array<{ customer_id: string | null; customer_name: string }> = [];
  let offset = 0;
  const pageSize = 1000;

  while (true) {
    const { data, error } = await supabase
      .from("sale_orders")
      .select("customer_id, customer_name")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("customer_name")
      .range(offset, offset + pageSize - 1);

    if (error) throw error;

    const page = data ?? [];
    if (page.length === 0) break;
    rows.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }

  return rows;
}

/** Distinct customers for dashboard filter (all-time). Prefers org-scoped RPC; paginated fallback pre-migration. */
export async function fetchSaleOrderCustomerOptions(organizationId: string) {
  const { data, error } = await (supabase.rpc as any)("get_sale_order_customer_options", {
    p_organization_id: organizationId,
  });

  if (!error) {
    const rows = (data ?? []) as Array<{ customer_id: string | null; customer_name: string }>;
    return Array.from(
      new Map(
        rows.map((row) => [
          row.customer_id || row.customer_name,
          { id: row.customer_id, name: row.customer_name },
        ]),
      ).values(),
    ).filter((customer) => customer.name);
  }

  const code = (error as { code?: string })?.code;
  if (code !== "PGRST202" && code !== "42883") throw error;

  const rows = await fetchSaleOrderCustomerOptionsPaginated(organizationId);
  return Array.from(
    new Map(
      rows.map((row) => [
        row.customer_id || row.customer_name,
        { id: row.customer_id, name: row.customer_name },
      ]),
    ).values(),
  ).filter((customer) => customer.name);
}

/** Full order + line items — for edit, print, WhatsApp, convert (not list bootstrap). */
export async function fetchSaleOrderWithItems(orderId: string) {
  const { data, error } = await supabase
    .from("sale_orders")
    .select("*, sale_order_items(*)")
    .eq("id", orderId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) throw error;
  return data;
}

/** Line items only — for expanded list row. */
export async function fetchSaleOrderLineItems(orderId: string) {
  const { data, error } = await supabase
    .from("sale_order_items")
    .select("*")
    .eq("order_id", orderId)
    .order("created_at", { ascending: true });

  if (error) throw error;
  return data ?? [];
}
