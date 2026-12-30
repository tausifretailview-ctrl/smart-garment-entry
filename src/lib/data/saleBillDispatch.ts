import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { dispatchStepOf, type DispatchOrderRow, type DispatchStatus, type DispatchStep } from "@/lib/data/saleOrderDispatch";
import { packingOf } from "@/lib/data/dispatchPacking";

/**
 * Sales → Dispatch also lists Sale Bills made directly, with no sale order (Dec 2026).
 *
 * * Settings → Sale → "Dispatch Sale Bills too" stores the day it was switched on
 *   (`sale_settings.dispatch_sale_bills_from`, yyyy-mm-dd). Only Sale Bills (not POS) dated
 *   from that day appear, so the Pending tab does not fill with old bills.
 * * A bill made for a sale order (`sale_orders.invoiced_sale_id`) stays on its order's row.
 * * The status is the bill's own Delivery status (`sales.delivery_status`), so Dispatch, the
 *   Delivery dashboard and the Sale Bill badge always agree:
 *   undelivered = Pending, in_process = Dispatching, delivered = Delivered.
 * * Staff and times go in `sales.dispatch_staff` / `dispatch_staff_id` / `dispatch_started_at`
 *   / `delivered_at` (SQL 134). Until that SQL runs, only the status is saved.
 */

export const DISPATCH_SALE_BILLS_FROM_KEY = "dispatch_sale_bills_from";

/** The day Sale Bills start appearing on Dispatch, or null when the option is off. */
export function dispatchSaleBillsFrom(saleSettings: unknown): string | null {
  const v = (saleSettings as Record<string, unknown> | null | undefined)?.[DISPATCH_SALE_BILLS_FROM_KEY];
  const s = typeof v === "string" ? v.trim().slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

/** Bill delivery_status → the Dispatch step. Cancelled orders are not dispatched (null). */
export function billDispatchStatus(deliveryStatus: string | null | undefined): DispatchStatus | null {
  const s = String(deliveryStatus || "").trim().toLowerCase();
  if (s === "order_cancelled") return null;
  if (s === "in_process") return "in_process";
  if (s === "delivered") return "delivered";
  return "pending";
}

/** The Dispatch step → the bill's delivery_status. */
export function deliveryStatusForDispatch(s: DispatchStatus): string {
  return s === "pending" ? "undelivered" : s;
}

type DbError = { code?: string; message?: string } | null;

/** Before SQL 134 the bill's dispatch columns do not exist. */
export function isMissingBillDispatchColumns(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  return /dispatch_staff|dispatch_started_at|delivered_at/i.test(String(err.message || ""));
}

const BASE_COLUMNS =
  "id, sale_number, sale_date, customer_name, customer_phone, net_amount, salesman, total_qty, delivery_status, b2b_details";
const DISPATCH_COLUMNS = `${BASE_COLUMNS}, dispatch_staff, dispatch_started_at, delivered_at`;

type BillRow = Record<string, unknown>;

/** Sale Bills to dispatch (every step), newest first. Bills made for a sale order are left out. */
export async function fetchDispatchSaleBills(
  client: SupabaseClient,
  orgId: string,
  fromYmd: string,
): Promise<{ rows: DispatchOrderRow[]; staffSaved: boolean }> {
  const read = (cols: string) =>
    fetchAllRows<BillRow>(() =>
      client
        .from("sales")
        .select(cols)
        .eq("organization_id", orgId)
        .eq("sale_type", "sale_invoice")
        .eq("is_cancelled", false)
        .is("deleted_at", null)
        .gte("sale_date", `${fromYmd}T00:00:00+05:30`)
        .order("sale_date", { ascending: false })
        .order("id", { ascending: false }) as never,
    );
  let staffSaved = true;
  let bills: BillRow[];
  try {
    bills = await read(DISPATCH_COLUMNS);
  } catch (err) {
    if (!isMissingBillDispatchColumns(err as DbError)) throw err;
    staffSaved = false;
    bills = await read(BASE_COLUMNS);
  }

  const billIds = bills.map((b) => String(b.id));
  const linked = await fetchInIdBatches<{ invoiced_sale_id: string | null }>(billIds, (batch) =>
    client
      .from("sale_orders")
      .select("invoiced_sale_id")
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .in("invoiced_sale_id", batch)
      .order("id") as never,
  ).catch(() => [] as Array<{ invoiced_sale_id: string | null }>);
  const fromOrder = new Set(linked.map((l) => String(l.invoiced_sale_id || "")).filter(Boolean));

  const rows: DispatchOrderRow[] = [];
  for (const b of bills) {
    const id = String(b.id);
    if (fromOrder.has(id)) continue;
    const step = billDispatchStatus(b.delivery_status as string | null);
    if (!step) continue;
    rows.push({
      id,
      kind: "bill",
      order_number: String(b.sale_number ?? ""),
      order_date: String(b.sale_date ?? ""),
      customer_name: String(b.customer_name ?? ""),
      customer_phone: (b.customer_phone as string | null) ?? null,
      net_amount: Number(b.net_amount) || 0,
      status: "invoiced",
      salesman: (b.salesman as string | null) ?? null,
      dispatch_status: step,
      packed_at: packingOf(b.b2b_details).packed_at ?? null,
      dispatch_staff: (b.dispatch_staff as string | null) ?? null,
      dispatch_started_at: (b.dispatch_started_at as string | null) ?? null,
      delivered_at: (b.delivered_at as string | null) ?? null,
      total_qty: Number(b.total_qty) || 0,
    });
  }
  return { rows, staffSaved };
}

export function countDispatchRows(rows: readonly DispatchOrderRow[]): Record<DispatchStep, number> {
  const out: Record<DispatchStep, number> = { pending: 0, packing: 0, in_process: 0, delivered: 0 };
  for (const r of rows) out[dispatchStepOf(r)] += 1;
  return out;
}

async function updateBill(
  client: SupabaseClient,
  orgId: string,
  saleId: string,
  status: DispatchStatus,
  extra: Record<string, unknown>,
): Promise<void> {
  const values = { delivery_status: deliveryStatusForDispatch(status), ...extra };
  const { error } = await client.from("sales").update(values).eq("id", saleId).eq("organization_id", orgId);
  if (!error) return;
  if (isMissingBillDispatchColumns(error)) {
    // Before SQL 134: the status still moves (staff and times wait for the SQL).
    const { error: statusError } = await client
      .from("sales")
      .update({ delivery_status: values.delivery_status })
      .eq("id", saleId)
      .eq("organization_id", orgId);
    if (!statusError) return;
    throw new Error(statusError.message || "Not saved");
  }
  throw new Error(error.message || "Not saved");
}

export async function startBillDispatch(
  client: SupabaseClient,
  orgId: string,
  saleId: string,
  staff: { name: string; employeeId?: string | null },
  now = new Date(),
): Promise<void> {
  // Complete (30 Dec 2026): the staff name is optional.
  const name = staff.name.trim();
  await updateBill(client, orgId, saleId, "in_process", {
    dispatch_staff: name || null,
    dispatch_staff_id: staff.employeeId || null,
    dispatch_started_at: now.toISOString(),
    delivered_at: null,
  });
}

export async function markBillDelivered(client: SupabaseClient, orgId: string, saleId: string, now = new Date()): Promise<void> {
  await updateBill(client, orgId, saleId, "delivered", { delivered_at: now.toISOString() });
}

/** Undo one step: Delivered → Dispatching (keeps the staff), Dispatching → Pending (clears it). */
export async function undoBillDispatchStep(
  client: SupabaseClient,
  orgId: string,
  saleId: string,
  from: DispatchStatus,
): Promise<void> {
  if (from === "delivered") {
    await updateBill(client, orgId, saleId, "in_process", { delivered_at: null });
  } else if (from === "in_process") {
    await updateBill(client, orgId, saleId, "pending", {
      dispatch_staff: null,
      dispatch_staff_id: null,
      dispatch_started_at: null,
      delivered_at: null,
    });
  }
}

/** The bill's lines for the items check (same shape as an order line: order_qty = qty). */
export async function fetchSaleBillLines(client: SupabaseClient, saleId: string): Promise<Array<Record<string, unknown>>> {
  const { data, error } = await client
    .from("sale_items")
    .select("id, product_id, variant_id, product_name, color, size, barcode, quantity")
    .eq("sale_id", saleId)
    .is("deleted_at", null)
    .order("id");
  if (error) throw new Error(error.message || "Could not load the bill's items");
  return ((data ?? []) as Array<Record<string, unknown>>).map((l) => ({ ...l, order_qty: Number(l.quantity) || 0 }));
}

/** Orders and bills together, newest first by their date. */
export function mergeDispatchRows(
  orders: readonly DispatchOrderRow[],
  bills: readonly DispatchOrderRow[],
): DispatchOrderRow[] {
  return [...orders, ...bills].sort((a, b) => String(b.order_date).localeCompare(String(a.order_date)));
}
