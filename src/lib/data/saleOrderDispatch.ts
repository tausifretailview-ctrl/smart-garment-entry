/**
 * Dispatch of accepted sale orders (Nov 2026, migration 20270613120000): Sales → Dispatch.
 * pending → in_process (Start, with the staff who dispatches) → delivered.
 *
 * Dec 2026: an order is listed only once it is billed (Sale Bill made from it: Partial,
 * Completed or Invoiced), and a Packing step sits between Pending and Dispatching:
 * Pending (to pack) → Packing (boxes / cartons / rolls / photo saved) → Dispatching → Delivered.
 * Packing is not a database status: the row stays dispatch_status "pending" and its packing
 * details carry `packed_at` (dispatchPacking.ts), so older screens keep working.
 */
export type DispatchStatus = "pending" | "in_process" | "delivered";
/** The tab a row sits on: the database status, with packed "pending" rows on Packing. */
export type DispatchStep = DispatchStatus | "packing";

export const DISPATCH_TABS: ReadonlyArray<{ value: DispatchStep | "all"; label: string }> = [
  { value: "pending", label: "Pending" },
  { value: "packing", label: "Packing" },
  { value: "in_process", label: "Dispatching" },
  { value: "delivered", label: "Delivered" },
  { value: "all", label: "All" },
];

/** Sale order statuses that mean a Sale Bill was made from it (some or all items). */
export const DISPATCH_BILLED_ORDER_STATUSES = ["partial", "confirmed", "invoiced"] as const;

/**
 * Dispatch app (Dec 2026): an accepted order shows as soon as it is accepted, before its Sale Bill
 * ("pending" = no item billed yet). The office Dispatch screen stays billed-only.
 */
export const DISPATCH_ACCEPTED_ORDER_STATUSES = ["pending", ...DISPATCH_BILLED_ORDER_STATUSES] as const;

/** An accepted order with no Sale Bill made from it yet (only the Dispatch app lists these). */
export function isUnbilledDispatchOrder(row: Pick<DispatchOrderRow, "kind" | "status">): boolean {
  return row.kind !== "bill" && String(row.status || "pending") === "pending";
}

export function dispatchStatusLabel(s: string | null | undefined): string {
  return s === "in_process" ? "Dispatching" : s === "delivered" ? "Delivered" : s === "packing" ? "Packed" : "Pending";
}

/** Which tab a row is on. */
export function dispatchStepOf(row: { dispatch_status: DispatchStatus; packed_at?: string | null }): DispatchStep {
  return row.dispatch_status === "pending" && row.packed_at ? "packing" : row.dispatch_status;
}

export type DispatchOrderRow = {
  id: string;
  /** "bill": a Sale Bill made with no sale order (saleBillDispatch.ts). Orders leave it unset. */
  kind?: "order" | "bill";
  order_number: string;
  order_date: string;
  customer_name: string;
  customer_phone: string | null;
  net_amount: number;
  status: string;
  salesman: string | null;
  dispatch_status: DispatchStatus;
  /** When the packing details were saved (Packing tab); null = not packed yet. */
  packed_at?: string | null;
  dispatch_staff: string | null;
  dispatch_started_at: string | null;
  delivered_at: string | null;
  total_qty: number;
};

type DbError = { code?: string; message?: string } | null;

/** Before SQL 76 the dispatch columns do not exist. */
export function isMissingDispatchColumns(err: DbError): boolean {
  if (!err) return false;
  return /dispatch_|delivered_at/i.test(String(err.message || "")) || err.code === "42703" || err.code === "PGRST204";
}

type Filterable<T> = {
  eq: (c: string, v: unknown) => Filterable<T>;
  neq: (c: string, v: unknown) => Filterable<T>;
  in: (c: string, v: readonly unknown[]) => Filterable<T>;
  is: (c: string, v: null) => Filterable<T>;
  order: (c: string, o: { ascending: boolean }) => Filterable<T>;
  limit: (n: number) => PromiseLike<{ data: T[] | null; error: DbError }>;
};
type CountQuery = {
  eq: (c: string, v: unknown) => CountQuery;
  neq: (c: string, v: unknown) => CountQuery;
  in: (c: string, v: readonly unknown[]) => CountQuery;
  is: (c: string, v: null) => PromiseLike<{ count: number | null; error: DbError }>;
};
export type DispatchDb = {
  from: (table: string) => {
    select: ((cols: string) => Filterable<Record<string, unknown>>) &
      ((cols: string, opts: { count: "exact"; head: true }) => CountQuery);
    update: (values: Record<string, unknown>) => {
      eq: (c: string, v: string) => { eq: (c: string, v: string) => PromiseLike<{ error: DbError }> };
    };
  };
};

const LIST_COLUMNS =
  "id, order_number, order_date, customer_name, customer_phone, net_amount, status, salesman, dispatch_status, dispatch_staff, dispatch_started_at, delivered_at, sale_order_items(order_qty)";
/** With the packing / dispatch details (SQL 183); dropped when that column is not there yet. */
const LIST_COLUMNS_WITH_DETAILS = `${LIST_COLUMNS}, dispatch_details`;
let detailsColumnMissing = false;
const isMissingDetailsColumn = (err: DbError) => /dispatch_details/i.test(String(err?.message || ""));

function packedAtOf(details: unknown): string | null {
  const v = (details as Record<string, unknown> | null | undefined)?.packed_at;
  return typeof v === "string" && v ? v : null;
}

/** How many accepted orders the list shows at most per tab (newest first). */
export const DISPATCH_LIST_LIMIT = 300;

/** Accepted, billed orders for a tab (Pending and Packing both read "pending"); null before SQL 76. */
export async function fetchDispatchOrders(
  db: DispatchDb,
  orgId: string,
  tab: DispatchStep | "all",
): Promise<DispatchOrderRow[] | null> {
  const dbStatus: DispatchStatus | null = tab === "all" ? null : tab === "packing" ? "pending" : tab;
  const rows = await readOrderRows(db, orgId, dbStatus);
  if (rows && (tab === "pending" || tab === "packing")) return rows.filter((r) => dispatchStepOf(r) === tab);
  return rows;
}

/** Accepted, billed orders by their database status ("pending" holds Pending and Packing). */
export function fetchDispatchOrdersByStatus(
  db: DispatchDb,
  orgId: string,
  status: DispatchStatus,
  opts: { includeUnbilled?: boolean } = {},
): Promise<DispatchOrderRow[] | null> {
  return readOrderRows(db, orgId, status, opts.includeUnbilled);
}

async function readOrderRows(
  db: DispatchDb,
  orgId: string,
  dbStatus: DispatchStatus | null,
  includeUnbilled = false,
): Promise<DispatchOrderRow[] | null> {
  const read = (cols: string) => {
    let q = (db.from("sale_orders").select as (c: string) => Filterable<Record<string, unknown>>)(cols)
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .eq("customer_accepted", true)
      .in("status", includeUnbilled ? DISPATCH_ACCEPTED_ORDER_STATUSES : DISPATCH_BILLED_ORDER_STATUSES);
    if (dbStatus) q = q.eq("dispatch_status", dbStatus);
    return q.order("order_date", { ascending: false }).limit(DISPATCH_LIST_LIMIT);
  };
  let { data, error } = await read(detailsColumnMissing ? LIST_COLUMNS : LIST_COLUMNS_WITH_DETAILS);
  if (error && !detailsColumnMissing && isMissingDetailsColumn(error)) {
    detailsColumnMissing = true;
    ({ data, error } = await read(LIST_COLUMNS));
  }
  if (error) {
    if (isMissingDispatchColumns(error)) return null;
    throw new Error(error.message || "Could not load dispatch list");
  }
  return (data ?? []).map((r) => {
    const items = (r.sale_order_items as Array<{ order_qty?: number | null }> | null) ?? [];
    const ds = r.dispatch_status;
    return {
      id: String(r.id),
      order_number: String(r.order_number ?? ""),
      order_date: String(r.order_date ?? ""),
      customer_name: String(r.customer_name ?? ""),
      customer_phone: (r.customer_phone as string | null) ?? null,
      net_amount: Number(r.net_amount) || 0,
      status: String(r.status ?? ""),
      salesman: (r.salesman as string | null) ?? null,
      dispatch_status: ds === "in_process" || ds === "delivered" ? ds : "pending",
      packed_at: packedAtOf(r.dispatch_details),
      dispatch_staff: (r.dispatch_staff as string | null) ?? null,
      dispatch_started_at: (r.dispatch_started_at as string | null) ?? null,
      delivered_at: (r.delivered_at as string | null) ?? null,
      total_qty: items.reduce((s, i) => s + (Number(i.order_qty) || 0), 0),
    };
  });
}

/** Tab counts (accepted, billed). Pending and Packing are split by the packing details. */
export async function fetchDispatchCounts(db: DispatchDb, orgId: string): Promise<Record<DispatchStep, number> | null> {
  const out: Record<DispatchStep, number> = { pending: 0, packing: 0, in_process: 0, delivered: 0 };
  for (const s of ["in_process", "delivered"] as const) {
    const { count, error } = await (db.from("sale_orders").select as (c: string, o: { count: "exact"; head: true }) => CountQuery)(
      "id",
      { count: "exact", head: true },
    )
      .eq("organization_id", orgId)
      .eq("customer_accepted", true)
      .in("status", DISPATCH_BILLED_ORDER_STATUSES)
      .eq("dispatch_status", s)
      .is("deleted_at", null);
    if (error) {
      if (isMissingDispatchColumns(error)) return null;
      throw new Error(error.message || "Could not count orders");
    }
    out[s] = count ?? 0;
  }
  const pending = await readOrderRows(db, orgId, "pending");
  if (pending === null) return null;
  for (const r of pending) out[dispatchStepOf(r)] += 1;
  return out;
}

async function update(db: DispatchDb, orgId: string, orderId: string, values: Record<string, unknown>): Promise<void> {
  const { error } = await db.from("sale_orders").update(values).eq("id", orderId).eq("organization_id", orgId);
  if (!error) return;
  if (isMissingDispatchColumns(error)) throw new Error("Run SQL 76 (dispatch) in the database first.");
  throw new Error(error.message || "Not saved");
}

/** Start: the staff who dispatches (name as typed or picked; employee id when picked from the list). */
export async function startDispatch(
  db: DispatchDb,
  orgId: string,
  orderId: string,
  staff: { name: string; employeeId?: string | null },
  now = new Date(),
): Promise<void> {
  const name = staff.name.trim();
  if (!name) throw new Error("Pick or type the staff name");
  await update(db, orgId, orderId, {
    dispatch_status: "in_process",
    dispatch_staff: name,
    dispatch_staff_id: staff.employeeId || null,
    dispatch_started_at: now.toISOString(),
    delivered_at: null,
  });
}

export async function markDelivered(db: DispatchDb, orgId: string, orderId: string, now = new Date()): Promise<void> {
  await update(db, orgId, orderId, { dispatch_status: "delivered", delivered_at: now.toISOString() });
}

/** Undo one step: Delivered → Dispatching (keeps the staff), Dispatching → Pending (clears it). */
export async function undoDispatchStep(db: DispatchDb, orgId: string, orderId: string, from: DispatchStatus): Promise<void> {
  if (from === "delivered") {
    await update(db, orgId, orderId, { dispatch_status: "in_process", delivered_at: null });
  } else if (from === "in_process") {
    await update(db, orgId, orderId, {
      dispatch_status: "pending",
      dispatch_staff: null,
      dispatch_staff_id: null,
      dispatch_started_at: null,
    });
  }
}

/** Employee picked by name (case-insensitive), for the staff id. */
export function matchEmployee<T extends { id: string; employee_name: string }>(list: readonly T[], name: string): T | null {
  const n = name.trim().toLowerCase();
  return list.find((e) => e.employee_name.trim().toLowerCase() === n) ?? null;
}
