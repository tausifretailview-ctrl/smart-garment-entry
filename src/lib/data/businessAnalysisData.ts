import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows, type RangeQuery } from "@/lib/data/fetchInIdBatches";
import { isMissingRpcFunctionError } from "@/utils/fetchAllRows";

/** Business Insights → Overview and Customers, added up in the database (SQL 212). */

export type DaySales = { day: string; sales: number };

export type BusinessOverview = {
  canViewProfit: boolean;
  current: {
    sales: number;
    bills: number;
    posSales: number;
    otherSales: number;
    cash: number;
    upi: number;
    card: number;
    finance: number;
  };
  compare: { sales: number; bills: number };
  daily: DaySales[];
  compareDaily: DaySales[];
  /** marginPct is null without the profit right, or when no purchase rate is known. */
  categories: { name: string; sales: number; marginPct: number | null }[];
  unpaid: { d30: number; d60: number; d90: number; d90plus: number; bills90plus: number };
  attention: {
    atRisk: number;
    soldOut: number;
    deadSizes: number;
    deadValue: number | null;
    noRate: number | null;
  };
};

export type CustomerGroupKey = "champion" | "loyal" | "new" | "at_risk" | "lost" | "occasional";

export type CustomerPeriodTotals = {
  customers: number;
  newCustomers: number;
  namedSales: number;
  walkinSales: number;
};

export type CustomerAnalysis = {
  current: CustomerPeriodTotals;
  compare: CustomerPeriodTotals;
  months: { month: string; customers: number; newCustomers: number }[];
  groups: Record<CustomerGroupKey, { customers: number; sales12m: number; salesAll: number }>;
  top: {
    customerId: string;
    name: string;
    area: string | null;
    bills: number;
    sales: number;
    lastDay: string | null;
  }[];
  areas: { area: string | null; kind: "area" | "other" | "unknown"; sales: number; customers: number }[];
};

export type CustomerGroupMember = {
  customerId: string;
  name: string;
  phone: string | null;
  area: string | null;
  bills12m: number;
  sales12m: number;
  salesAll: number;
  lastDay: string | null;
};

export type AnalysisRanges = { from: string; to: string; compareFrom: string; compareTo: string };

export const CUSTOMER_GROUP_KEYS: CustomerGroupKey[] = ["champion", "loyal", "new", "at_risk", "lost", "occasional"];

/** The functions of SQL 212 are not in this database yet. */
export class BusinessAnalysisSqlMissingError extends Error {
  constructor() {
    super("This screen needs SQL 212. Run it once in the SQL editor, then press Try again.");
    this.name = "BusinessAnalysisSqlMissingError";
  }
}

type Json = Record<string, unknown>;

const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const rows = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export function parseBusinessOverview(data: unknown): BusinessOverview {
  const r = obj(data);
  const cur = obj(r.current);
  const cmp = obj(r.compare);
  const unpaid = obj(r.unpaid);
  const att = obj(r.attention);
  const days = (v: unknown): DaySales[] => rows(v).map((d) => ({ day: String(d.day), sales: num(d.sales) }));
  return {
    canViewProfit: r.can_view_profit === true,
    current: {
      sales: num(cur.sales),
      bills: num(cur.bills),
      posSales: num(cur.pos_sales),
      otherSales: num(cur.other_sales),
      cash: num(cur.cash),
      upi: num(cur.upi),
      card: num(cur.card),
      finance: num(cur.finance),
    },
    compare: { sales: num(cmp.sales), bills: num(cmp.bills) },
    daily: days(r.daily),
    compareDaily: days(r.compare_daily),
    categories: rows(r.categories).map((c) => ({
      name: text(c.name) ?? "No category",
      sales: num(c.sales),
      marginPct: numOrNull(c.margin_pct),
    })),
    unpaid: {
      d30: num(unpaid.d30),
      d60: num(unpaid.d60),
      d90: num(unpaid.d90),
      d90plus: num(unpaid.d90plus),
      bills90plus: num(unpaid.bills_90plus),
    },
    attention: {
      atRisk: num(att.at_risk),
      soldOut: num(att.sold_out),
      deadSizes: num(att.dead_sizes),
      deadValue: numOrNull(att.dead_value),
      noRate: numOrNull(att.no_rate),
    },
  };
}

export function parseCustomerAnalysis(data: unknown): CustomerAnalysis {
  const r = obj(data);
  const totals = (v: unknown): CustomerPeriodTotals => {
    const t = obj(v);
    return {
      customers: num(t.customers),
      newCustomers: num(t.new_customers),
      namedSales: num(t.named_sales),
      walkinSales: num(t.walkin_sales),
    };
  };
  const groups = Object.fromEntries(
    CUSTOMER_GROUP_KEYS.map((k) => [k, { customers: 0, sales12m: 0, salesAll: 0 }]),
  ) as CustomerAnalysis["groups"];
  for (const g of rows(r.groups)) {
    const key = String(g.grp) as CustomerGroupKey;
    if (groups[key]) {
      groups[key] = { customers: num(g.customers), sales12m: num(g.sales_12m), salesAll: num(g.sales_all) };
    }
  }
  return {
    current: totals(r.current),
    compare: totals(r.compare),
    months: rows(r.months).map((m) => ({
      month: String(m.month),
      customers: num(m.customers),
      newCustomers: num(m.new_customers),
    })),
    groups,
    top: rows(r.top).map((t) => ({
      customerId: String(t.customer_id),
      name: text(t.name) ?? "—",
      area: text(t.area),
      bills: num(t.bills),
      sales: num(t.sales),
      lastDay: text(t.last_day),
    })),
    areas: rows(r.areas).map((a) => ({
      area: text(a.area),
      kind: a.kind === "other" || a.kind === "unknown" ? a.kind : "area",
      sales: num(a.sales),
      customers: num(a.customers),
    })),
  };
}

type LooseRpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

async function callAnalysis(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await (supabase.rpc as unknown as LooseRpc)(fn, args);
  if (error) throw isMissingRpcFunctionError(error) ? new BusinessAnalysisSqlMissingError() : error;
  return data;
}

const rangeArgs = (organizationId: string, r: AnalysisRanges, hideDc: boolean) => ({
  p_org_id: organizationId,
  p_from: r.from,
  p_to: r.to,
  p_compare_from: r.compareFrom,
  p_compare_to: r.compareTo,
  p_hide_dc: hideDc,
});

export async function fetchBusinessOverview(
  organizationId: string,
  ranges: AnalysisRanges,
  hideDc: boolean,
): Promise<BusinessOverview> {
  return parseBusinessOverview(await callAnalysis("get_business_overview", rangeArgs(organizationId, ranges, hideDc)));
}

export async function fetchCustomerAnalysis(
  organizationId: string,
  ranges: AnalysisRanges,
  hideDc: boolean,
): Promise<CustomerAnalysis> {
  return parseCustomerAnalysis(await callAnalysis("get_customer_analysis", rangeArgs(organizationId, ranges, hideDc)));
}

/** Everyone in one customer group, biggest buyers first. */
export async function fetchCustomerGroupMembers(
  organizationId: string,
  group: CustomerGroupKey,
  hideDc: boolean,
): Promise<CustomerGroupMember[]> {
  const data = await fetchAllRows<Json>(
    () =>
      (
        supabase.rpc as unknown as (
          fn: string,
          args: Record<string, unknown>,
        ) => { order: (column: string) => RangeQuery<Json> }
      )("get_customer_group_members", { p_org_id: organizationId, p_group: group, p_hide_dc: hideDc }).order(
        "customer_id",
      ),
  );
  return data
    .map((m) => ({
      customerId: String(m.customer_id),
      name: text(m.customer_name) ?? "—",
      phone: text(m.phone),
      area: text(m.area),
      bills12m: num(m.bills_12m),
      sales12m: num(m.sales_12m),
      salesAll: num(m.sales_all),
      lastDay: text(m.last_day),
    }))
    .sort((a, b) => b.salesAll - a.salesAll || a.name.localeCompare(b.name));
}
