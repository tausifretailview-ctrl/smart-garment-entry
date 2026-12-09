/**
 * All Shops → Transactions (Patel R Choice, Dec 2026): one list of every shop's bills, returns,
 * purchases, payments and stock transfers for a period, for the owner (admin in each shop),
 * on Windows and on the phone. Read only; no SQL: the owner is a member of every shop, so the
 * row rules already let this login read them.
 *
 * Each kind of transaction is a "source" read page by page (newest first by created_at). The
 * pages are merged: a row shows once every source that still has more rows has been read down
 * to it, so the merged list never skips a row of a source that is behind ("Load more" reads the
 * next page of each source). Nothing is capped silently.
 */
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { localDayBounds } from "@/lib/localDayBounds";

export type GroupTxnType = "sale" | "sale_return" | "purchase" | "receipt" | "payment" | "expense" | "transfer";

export const GROUP_TXN_TYPES: ReadonlyArray<{ id: GroupTxnType; label: string }> = [
  { id: "sale", label: "Sales" },
  { id: "sale_return", label: "Sale returns" },
  { id: "purchase", label: "Purchases" },
  { id: "receipt", label: "Payments received" },
  { id: "payment", label: "Payments made" },
  { id: "expense", label: "Expenses" },
  { id: "transfer", label: "Stock transfers" },
];

export const GROUP_TXN_LABEL: Record<GroupTxnType, string> = {
  sale: "Sale",
  sale_return: "Sale return",
  purchase: "Purchase",
  receipt: "Received",
  payment: "Paid",
  expense: "Expense",
  transfer: "Transfer",
};

/** Money comes in (+), goes out (−), or moves between the owner's shops (none). */
export const GROUP_TXN_DIRECTION: Record<GroupTxnType, "in" | "out" | "none"> = {
  sale: "in",
  receipt: "in",
  sale_return: "out",
  purchase: "out",
  payment: "out",
  expense: "out",
  transfer: "none",
};

export type GroupTxn = {
  /** Unique across sources ("sale:<id>"). */
  key: string;
  id: string;
  type: GroupTxnType;
  /** The shop of the row (a transfer: the shop that sent it). */
  organizationId: string;
  /** Transfer: the shop that receives it. */
  toOrganizationId?: string | null;
  number: string;
  /** Business date (bill / return / voucher date), yyyy-mm-dd or a timestamp. */
  date: string;
  /** When it was saved: the list order. */
  at: string;
  party: string;
  /** Customer mobile (sales), for search. */
  phone?: string | null;
  amount: number;
  /** Cash / UPI / Card / Credit / Mix … as saved. */
  mode: string | null;
  /** Paid / pending / partial / hold, accepted / pending (transfers). */
  status: string | null;
  cancelled: boolean;
  /** Sales: pos / invoice / delivery_challan … */
  saleType?: string | null;
  /** Voucher party, looked up after the page is read. */
  partyRef?: { kind: string; id: string } | null;
};

export type GroupTxnFilter = {
  /** The owner's shops to read (at most a few dozen: one per shop, not a growing list). */
  shops: ReadonlyArray<string>;
  types: ReadonlyArray<GroupTxnType>;
  from: string;
  to: string;
  search?: string;
  /** Leave out all-DC bills and DC purchases (this shop's DC view). */
  hideDc?: boolean;
};

/** Page size per source. */
export const GROUP_TXN_PAGE = 100;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST builder chains, typed at the edges
type Q = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- generated types do not cover every column used here
export type GroupTxnDb = { from: (table: string) => any };

/** Search text safe inside a PostgREST or=(…) filter. */
export function cleanSearch(raw: string | null | undefined): string {
  return String(raw ?? "")
    .replace(/[,()*%\\:"'.]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

/** A number typed in the search box ("1,299" / "₹1299.00") is also matched against the amount. */
export function searchAmount(raw: string | null | undefined): number | null {
  const s = String(raw ?? "").replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function orSearch(columns: string[], q: string, amountColumn?: string): string | null {
  const text = cleanSearch(q);
  const amount = searchAmount(q);
  const parts = text ? columns.map((c) => `${c}.ilike.${pgFilterValue(`*${text}*`)}`) : [];
  if (amountColumn && amount !== null) parts.push(`${amountColumn}.eq.${amount}`);
  return parts.length ? parts.join(",") : null;
}

/** Whether a row matches the search text (the database filters too; this keeps the merged list exact). */
export function matchesGroupTxnSearch(row: GroupTxn, raw: string | null | undefined): boolean {
  const text = cleanSearch(raw).toLowerCase();
  const amount = searchAmount(raw);
  if (!text && amount === null) return true;
  if (amount !== null && Math.abs(row.amount - amount) < 0.005) return true;
  if (!text) return false;
  return [row.number, row.party, row.phone ?? ""].some((v) => cleanSearch(v).toLowerCase().includes(text));
}

const num = (v: unknown) => Number(v) || 0;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

type SourceDef = {
  table: string;
  select: string;
  build: (q: Q, f: GroupTxnFilter, orgList: string) => Q;
  map: (r: Record<string, unknown>) => GroupTxn;
};

function vouchers(type: "receipt" | "payment" | "expense"): SourceDef {
  return {
    table: "voucher_entries",
    select:
      "id, organization_id, voucher_number, voucher_type, voucher_date, created_at, total_amount, payment_method, description, reference_type, reference_id, category, paid_by",
    build: (q, f) => {
      let out = q.eq("voucher_type", type).is("deleted_at", null).gte("voucher_date", f.from).lte("voucher_date", f.to);
      const s = f.search ? orSearch(["voucher_number", "description", "category", "paid_by"], f.search, "total_amount") : null;
      if (s) out = out.or(s);
      return out;
    },
    map: (r) => ({
      key: `${type}:${str(r.id)}`,
      id: str(r.id),
      type,
      organizationId: str(r.organization_id),
      number: str(r.voucher_number),
      date: str(r.voucher_date),
      at: str(r.created_at || r.voucher_date),
      party: str(r.category || r.paid_by || r.description),
      amount: num(r.total_amount),
      mode: r.payment_method ? str(r.payment_method) : null,
      status: null,
      cancelled: false,
      partyRef: r.reference_id && r.reference_type ? { kind: str(r.reference_type).toLowerCase(), id: str(r.reference_id) } : null,
    }),
  };
}

const SOURCES: Record<GroupTxnType, SourceDef> = {
  sale: {
    table: "sales",
    select:
      "id, organization_id, sale_number, sale_type, sale_date, created_at, customer_name, customer_phone, net_amount, payment_method, payment_status, is_cancelled",
    build: (q, f) => {
      const { startIso, endIso } = localDayBounds(f.from, f.to);
      let out = q.is("deleted_at", null).gte("sale_date", startIso).lte("sale_date", endIso);
      if (f.hideDc) out = out.eq("is_dc_bill", false);
      const s = f.search ? orSearch(["sale_number", "customer_name", "customer_phone"], f.search, "net_amount") : null;
      if (s) out = out.or(s);
      return out;
    },
    map: (r) => ({
      key: `sale:${str(r.id)}`,
      id: str(r.id),
      type: "sale",
      organizationId: str(r.organization_id),
      number: str(r.sale_number),
      date: str(r.sale_date),
      at: str(r.created_at || r.sale_date),
      party: str(r.customer_name) || "Walk-in Customer",
      phone: r.customer_phone ? str(r.customer_phone) : null,
      amount: num(r.net_amount),
      mode: r.payment_method ? str(r.payment_method) : null,
      status: r.payment_status ? str(r.payment_status) : null,
      cancelled: r.is_cancelled === true,
      saleType: r.sale_type ? str(r.sale_type) : null,
    }),
  },
  sale_return: {
    table: "sale_returns",
    select:
      "id, organization_id, return_number, original_sale_number, return_date, created_at, customer_name, net_amount, refund_type, payment_method",
    build: (q, f) => {
      let out = q.is("deleted_at", null).gte("return_date", f.from).lte("return_date", f.to);
      const s = f.search ? orSearch(["return_number", "customer_name", "original_sale_number"], f.search, "net_amount") : null;
      if (s) out = out.or(s);
      return out;
    },
    map: (r) => ({
      key: `sale_return:${str(r.id)}`,
      id: str(r.id),
      type: "sale_return",
      organizationId: str(r.organization_id),
      number: str(r.return_number) || (r.original_sale_number ? `Return of ${str(r.original_sale_number)}` : "Return"),
      date: str(r.return_date),
      at: str(r.created_at || r.return_date),
      party: str(r.customer_name) || "Walk-in Customer",
      amount: num(r.net_amount),
      mode: r.payment_method ? str(r.payment_method) : r.refund_type ? str(r.refund_type) : null,
      status: r.refund_type ? str(r.refund_type) : null,
      cancelled: false,
    }),
  },
  purchase: {
    table: "purchase_bills",
    select:
      "id, organization_id, software_bill_no, supplier_invoice_no, bill_date, created_at, supplier_name, net_amount, payment_status, is_cancelled",
    build: (q, f) => {
      let out = q.is("deleted_at", null).gte("bill_date", f.from).lte("bill_date", f.to);
      if (f.hideDc) out = out.or("is_dc_purchase.is.null,is_dc_purchase.eq.false");
      const s = f.search ? orSearch(["software_bill_no", "supplier_invoice_no", "supplier_name"], f.search, "net_amount") : null;
      // Two or=(…) filters are both applied (AND), so the DC filter and the search can sit together.
      if (s) out = out.or(s);
      return out;
    },
    map: (r) => ({
      key: `purchase:${str(r.id)}`,
      id: str(r.id),
      type: "purchase",
      organizationId: str(r.organization_id),
      number: [str(r.software_bill_no), r.supplier_invoice_no ? `Inv ${str(r.supplier_invoice_no)}` : ""].filter(Boolean).join(" · ") || "Purchase",
      date: str(r.bill_date),
      at: str(r.created_at || r.bill_date),
      party: str(r.supplier_name),
      amount: num(r.net_amount),
      mode: null,
      status: r.payment_status ? str(r.payment_status) : null,
      cancelled: r.is_cancelled === true,
    }),
  },
  receipt: vouchers("receipt"),
  payment: vouchers("payment"),
  expense: vouchers("expense"),
  transfer: {
    table: "stock_transfers",
    select:
      "id, from_organization_id, to_organization_id, transfer_number, transfer_date, created_at, total_qty, total_value, status, notes",
    build: (q, f, orgList) => {
      const { startIso, endIso } = localDayBounds(f.from, f.to);
      let out = q
        .or(`from_organization_id.in.(${orgList}),to_organization_id.in.(${orgList})`)
        .gte("transfer_date", startIso)
        .lte("transfer_date", endIso);
      const s = f.search ? orSearch(["transfer_number", "notes"], f.search, "total_value") : null;
      if (s) out = out.or(s);
      return out;
    },
    map: (r) => ({
      key: `transfer:${str(r.id)}`,
      id: str(r.id),
      type: "transfer",
      organizationId: str(r.from_organization_id),
      toOrganizationId: r.to_organization_id ? str(r.to_organization_id) : null,
      number: str(r.transfer_number),
      date: str(r.transfer_date),
      at: str(r.created_at || r.transfer_date),
      party: `${num(r.total_qty).toLocaleString("en-IN")} pcs`,
      amount: num(r.total_value),
      mode: null,
      status: r.status ? str(r.status) : null,
      cancelled: r.status === "cancelled" || r.status === "rejected",
    }),
  },
};

/** Where each source has been read to. */
export type GroupTxnCursor = Partial<Record<GroupTxnType, { offset: number; done: boolean }>>;

export type GroupTxnPage = { rows: GroupTxn[]; cursor: GroupTxnCursor };

/** Newest first; ties by key so pages never swap rows. */
export function compareGroupTxn(a: GroupTxn, b: GroupTxn): number {
  if (a.at !== b.at) return a.at < b.at ? 1 : -1;
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/** Read the next page of each selected source that has more. */
export async function fetchGroupTxnPage(
  db: GroupTxnDb,
  filter: GroupTxnFilter,
  cursor: GroupTxnCursor = {},
  pageSize = GROUP_TXN_PAGE,
): Promise<GroupTxnPage> {
  const orgs = [...new Set(filter.shops.filter(Boolean))];
  const next: GroupTxnCursor = { ...cursor };
  if (orgs.length === 0) return { rows: [], cursor: next };
  const orgList = orgs.join(",");
  const wanted = filter.types.filter((t) => !cursor[t]?.done);
  const pages = await Promise.all(
    wanted.map(async (type) => {
      const src = SOURCES[type];
      const offset = cursor[type]?.offset ?? 0;
      let q = db.from(src.table).select(src.select);
      // The owner's shops: one id per shop (a short fixed list, never a growing history list).
      if (type !== "transfer") q = q.in("organization_id", orgs);
      q = src.build(q, filter, orgList)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);
      const { data, error } = await q;
      if (error) throw error;
      const rows = ((data ?? []) as Record<string, unknown>[]).map(src.map);
      next[type] = { offset: offset + rows.length, done: rows.length < pageSize };
      return rows;
    }),
  );
  return { rows: pages.flat(), cursor: next };
}

/**
 * The merged list: every row read so far, newest first, down to the oldest row that is surely
 * complete (the newest "last row read" of the sources that still have more). Also whether more
 * can be read.
 */
export function mergeGroupTxnPages(
  pages: ReadonlyArray<GroupTxnPage>,
  filter: Pick<GroupTxnFilter, "types" | "search" | "shops">,
): { rows: GroupTxn[]; hasMore: boolean } {
  const byKey = new Map<string, GroupTxn>();
  for (const p of pages) for (const r of p.rows) byKey.set(r.key, r);
  const last = pages[pages.length - 1]?.cursor ?? {};
  const open = filter.types.filter((t) => last[t] && !last[t]!.done);
  const shops = new Set(filter.shops);
  let rows = [...byKey.values()]
    .filter((r) => filter.types.includes(r.type))
    .filter((r) => shops.has(r.organizationId) || (!!r.toOrganizationId && shops.has(r.toOrganizationId)))
    .filter((r) => matchesGroupTxnSearch(r, filter.search))
    .sort(compareGroupTxn);
  if (open.length > 0) {
    // Oldest row read of each open source; rows older than the newest of those may still be missing.
    let cutoff = "";
    for (const t of open) {
      const own = rows.filter((r) => r.type === t);
      const oldest = own.length ? own[own.length - 1].at : "";
      if (oldest > cutoff) cutoff = oldest;
    }
    rows = rows.filter((r) => r.at >= cutoff);
  }
  return { rows, hasMore: open.length > 0 };
}

/** Customer / supplier / bill names of voucher rows ("Received from RAVI KUMAR"). */
export async function fillVoucherParties(db: GroupTxnDb, rows: GroupTxn[]): Promise<GroupTxn[]> {
  const want = (kind: string) => [...new Set(rows.filter((r) => r.partyRef?.kind === kind).map((r) => r.partyRef!.id))];
  const customerIds = want("customer");
  const supplierIds = want("supplier");
  const saleIds = want("sale");
  const employeeIds = want("employee");
  if (!customerIds.length && !supplierIds.length && !saleIds.length && !employeeIds.length) return rows;
  const read = <T,>(table: string, cols: string, ids: string[]) =>
    ids.length
      ? fetchInIdBatches<T>(ids, (batch) => db.from(table).select(cols).in("id", batch).order("id")).catch(() => [] as T[])
      : Promise.resolve([] as T[]);
  const [customers, suppliers, sales, employees] = await Promise.all([
    read<{ id: string; customer_name: string }>("customers", "id, customer_name", customerIds),
    read<{ id: string; supplier_name: string }>("suppliers", "id, supplier_name", supplierIds),
    read<{ id: string; customer_name: string; sale_number: string }>("sales", "id, customer_name, sale_number", saleIds),
    read<{ id: string; employee_name: string }>("employees", "id, employee_name", employeeIds),
  ]);
  const names = new Map<string, string>();
  for (const c of customers) names.set(`customer:${c.id}`, c.customer_name);
  for (const s of suppliers) names.set(`supplier:${s.id}`, s.supplier_name);
  for (const s of sales) names.set(`sale:${s.id}`, [s.customer_name, s.sale_number ? `(${s.sale_number})` : ""].filter(Boolean).join(" "));
  for (const e of employees) names.set(`employee:${e.id}`, e.employee_name);
  return rows.map((r) => {
    const name = r.partyRef ? names.get(`${r.partyRef.kind}:${r.partyRef.id}`) : undefined;
    return name ? { ...r, party: name } : r;
  });
}

/** Counts and amounts by type of the rows shown (cancelled rows left out of the amount). */
export function summarizeGroupTxns(rows: ReadonlyArray<GroupTxn>): Record<GroupTxnType, { count: number; amount: number }> {
  const out = Object.fromEntries(GROUP_TXN_TYPES.map((t) => [t.id, { count: 0, amount: 0 }])) as Record<
    GroupTxnType,
    { count: number; amount: number }
  >;
  for (const r of rows) {
    out[r.type].count += 1;
    if (!r.cancelled) out[r.type].amount += r.amount;
  }
  return out;
}

/** "Cash", "UPI", "Mix", "Credit" … for the list. */
export function txnModeLabel(mode: string | null | undefined): string {
  const m = String(mode ?? "").toLowerCase();
  if (!m) return "";
  if (m === "pay_later" || m === "credit") return "Credit";
  if (m === "multiple" || m === "mix") return "Mix";
  if (m === "upi") return "UPI";
  if (m === "card") return "Card";
  if (m === "cash") return "Cash";
  if (m === "bank" || m === "bank_transfer" || m === "neft") return "Bank";
  return m.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** "Paid", "Pending", "Hold", "Accepted" … */
export function txnStatusLabel(row: Pick<GroupTxn, "status" | "cancelled" | "type">): string {
  if (row.cancelled) return row.type === "transfer" ? (row.status === "rejected" ? "Rejected" : "Cancelled") : "Cancelled";
  const s = String(row.status ?? "").toLowerCase();
  if (!s) return "";
  if (s === "completed" || s === "paid") return "Paid";
  if (s === "pending") return row.type === "transfer" ? "In transit" : "Pending";
  if (s === "partial") return "Partial";
  if (s === "hold") return "Hold";
  if (s === "accepted") return "Accepted";
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The screen of the shop that opens this transaction (for "Open in this shop"). */
export function txnShopPath(row: Pick<GroupTxn, "type" | "saleType">): string {
  switch (row.type) {
    case "sale":
      return row.saleType === "pos" ? "/pos-dashboard" : "/sales-invoice-dashboard";
    case "sale_return":
      return "/sale-returns";
    case "purchase":
      return "/purchase-bills";
    case "transfer":
      return "/stock-transfer";
    default:
      return "/payments-dashboard";
  }
}

// --- One transaction's lines (the read-only detail) ---------------------------------------------

export type GroupTxnLine = { name: string; size: string; qty: number; rate: number; amount: number };

const LINE_SOURCES: Partial<Record<GroupTxnType, { table: string; parent: string; select: string; map: (r: Record<string, unknown>) => GroupTxnLine }>> = {
  sale: {
    table: "sale_items",
    parent: "sale_id",
    select: "id, product_name, size, color, quantity, unit_price, line_total",
    map: (r) => ({ name: [str(r.product_name), str(r.color)].filter(Boolean).join(" · "), size: str(r.size), qty: num(r.quantity), rate: num(r.unit_price), amount: num(r.line_total) }),
  },
  sale_return: {
    table: "sale_return_items",
    parent: "return_id",
    select: "id, product_name, size, color, quantity, unit_price, line_total",
    map: (r) => ({ name: [str(r.product_name), str(r.color)].filter(Boolean).join(" · "), size: str(r.size), qty: num(r.quantity), rate: num(r.unit_price), amount: num(r.line_total) }),
  },
  purchase: {
    table: "purchase_items",
    parent: "bill_id",
    select: "id, product_name, size, color, qty, pur_price, line_total",
    map: (r) => ({ name: [str(r.product_name), str(r.color)].filter(Boolean).join(" · "), size: str(r.size), qty: num(r.qty), rate: num(r.pur_price), amount: num(r.line_total) }),
  },
  transfer: {
    table: "stock_transfer_items",
    parent: "transfer_id",
    select: "id, product_name, size, color, qty, unit_cost, line_value",
    map: (r) => ({ name: [str(r.product_name), str(r.color)].filter(Boolean).join(" · "), size: str(r.size), qty: num(r.qty), rate: num(r.unit_cost), amount: num(r.line_value) }),
  },
};

/** The lines of a bill / return / purchase / transfer; [] for payments. Every line, page by page. */
export async function fetchGroupTxnLines(db: GroupTxnDb, row: Pick<GroupTxn, "type" | "id">): Promise<GroupTxnLine[]> {
  const src = LINE_SOURCES[row.type];
  if (!src) return [];
  const out: GroupTxnLine[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db.from(src.table).select(src.select).eq(src.parent, row.id);
    if (row.type !== "transfer") q = q.is("deleted_at", null);
    const { data, error } = await q.order("id").range(from, from + 999);
    if (error) throw error;
    const page = (data ?? []) as Record<string, unknown>[];
    out.push(...page.map(src.map));
    if (page.length < 1000) break;
  }
  return out;
}
