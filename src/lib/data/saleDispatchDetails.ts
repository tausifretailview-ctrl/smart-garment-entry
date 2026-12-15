import type { SupabaseClient } from "@supabase/supabase-js";
import type { SaleB2BDetails } from "@/utils/industrialMode";

/**
 * Dispatch details printed on the Wholesale Size-wise A4 invoice (Dec 2026): number of cartons,
 * number of rolls, transport, vehicle no and LR, filled on Sales → Dispatch.
 *
 * * A Sale Bill keeps them in `sales.b2b_details` (the same JSON the Industrial mode order &
 *   dispatch box writes), so both screens edit one set of values.
 * * A sale order not billed yet keeps them in `sale_orders.dispatch_details` (SQL 183); the
 *   bill made for that order prints them until the bill gets its own.
 */

export type DispatchDetails = Pick<
  SaleB2BDetails,
  "cartons" | "rolls" | "transporter_name" | "vehicle_no" | "lr_no" | "lr_date"
>;

export type DispatchDetailsForm = {
  cartons: string;
  rolls: string;
  transporter_name: string;
  vehicle_no: string;
  lr_no: string;
  lr_date: string;
};

export const EMPTY_DISPATCH_FORM: DispatchDetailsForm = {
  cartons: "",
  rolls: "",
  transporter_name: "",
  vehicle_no: "",
  lr_no: "",
  lr_date: "",
};

const DISPATCH_KEYS = ["cartons", "rolls", "transporter_name", "vehicle_no", "lr_no", "lr_date"] as const;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const asObject = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

/** Whole count from 0 to 99,999, else undefined. */
export function dispatchCount(v: unknown): number | undefined {
  if (v == null || v === "") return undefined;
  const n = Number(String(v).replace(/,/g, "").trim());
  return Number.isInteger(n) && n >= 0 && n <= 99999 ? n : undefined;
}

/** The dispatch part of a bill's b2b_details (or an order's dispatch_details). */
export function dispatchDetailsOf(raw: unknown): DispatchDetails {
  const r = asObject(raw);
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const out: DispatchDetails = {};
  const cartons = dispatchCount(r.cartons);
  const rolls = dispatchCount(r.rolls);
  if (cartons != null) out.cartons = cartons;
  if (rolls != null) out.rolls = rolls;
  if (str(r.transporter_name)) out.transporter_name = str(r.transporter_name);
  if (str(r.vehicle_no)) out.vehicle_no = str(r.vehicle_no);
  if (str(r.lr_no)) out.lr_no = str(r.lr_no);
  if (ISO_DATE_RE.test(str(r.lr_date))) out.lr_date = str(r.lr_date);
  return out;
}

export function hasDispatchDetails(d: DispatchDetails | null | undefined): boolean {
  return !!d && Object.keys(d).length > 0;
}

export function dispatchDetailsToForm(raw: unknown): DispatchDetailsForm {
  const d = dispatchDetailsOf(raw);
  return {
    cartons: d.cartons != null ? String(d.cartons) : "",
    rolls: d.rolls != null ? String(d.rolls) : "",
    transporter_name: d.transporter_name ?? "",
    vehicle_no: d.vehicle_no ?? "",
    lr_no: d.lr_no ?? "",
    lr_date: d.lr_date ?? "",
  };
}

/** Form → values; throws a plain-language error on bad input. Empty fields are left out. */
export function parseDispatchForm(form: DispatchDetailsForm): DispatchDetails {
  const out: DispatchDetails = {};
  const t = (v: string) => (v || "").trim();
  for (const [key, label] of [
    ["cartons", "Cartons"],
    ["rolls", "Rolls"],
  ] as const) {
    if (!t(form[key])) continue;
    const n = dispatchCount(form[key]);
    if (n == null) throw new Error(`${label} must be a whole number`);
    out[key] = n;
  }
  if (t(form.transporter_name)) out.transporter_name = t(form.transporter_name).slice(0, 80);
  const vehicle = t(form.vehicle_no).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (vehicle) {
    if (vehicle.length < 4 || vehicle.length > 15) throw new Error("Vehicle number looks wrong (e.g. MH12AB1234)");
    out.vehicle_no = vehicle;
  }
  if (t(form.lr_no)) out.lr_no = t(form.lr_no).slice(0, 30);
  if (t(form.lr_date)) {
    if (!ISO_DATE_RE.test(t(form.lr_date))) throw new Error("LR date is not a valid date");
    out.lr_date = t(form.lr_date);
  }
  return out;
}

/**
 * New b2b_details for a bill: the dispatch keys replaced by `details`, every other key
 * (customer PO, transporter ID, e-way bill fields, supply type) kept. All empty → null.
 */
export function mergeDispatchIntoB2B(existing: unknown, details: DispatchDetails): SaleB2BDetails | null {
  const out: Record<string, unknown> = { ...asObject(existing) };
  for (const k of DISPATCH_KEYS) delete out[k];
  Object.assign(out, details);
  if ((out.transporter_name || out.vehicle_no || out.lr_no) && !out.transport_mode) out.transport_mode = "road";
  if (!out.transporter_name && !out.transporter_id && !out.vehicle_no && !out.lr_no && out.distance_km == null) {
    delete out.transport_mode;
  }
  return Object.keys(out).length > 0 ? (out as SaleB2BDetails) : null;
}

/** Bill dispatch details first; the order's fill only the fields the bill leaves empty. */
export function pickInvoiceDispatch(
  bill: SaleB2BDetails | null | undefined,
  order: DispatchDetails | null | undefined,
): SaleB2BDetails | null {
  const b = { ...asObject(bill) } as SaleB2BDetails;
  const o = dispatchDetailsOf(order);
  for (const k of DISPATCH_KEYS) {
    if ((b as Record<string, unknown>)[k] == null || (b as Record<string, unknown>)[k] === "") {
      if (o[k] != null) (b as Record<string, unknown>)[k] = o[k];
    }
  }
  return Object.keys(b).length > 0 ? b : null;
}

type DbError = { code?: string; message?: string } | null;

/** Before SQL 183 sale_orders has no dispatch_details column. */
export function isMissingOrderDispatchDetails(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  return /dispatch_details/i.test(String(err.message || ""));
}

export type DispatchTarget =
  | { table: "sales"; id: string; label: string; current: unknown }
  | { table: "sale_orders"; id: string; label: string; current: unknown };

/**
 * Where a Dispatch row's details are kept: the bill (a Sale Bill row, or an order already
 * billed), else the order itself.
 */
export async function loadDispatchTarget(
  client: SupabaseClient,
  row: { id: string; kind?: "order" | "bill" },
): Promise<DispatchTarget> {
  let saleId: string | null = row.kind === "bill" ? row.id : null;
  let orderCurrent: unknown = null;
  if (!saleId) {
    let res = await client
      .from("sale_orders")
      .select("invoiced_sale_id, invoiced_sale_number, dispatch_details")
      .eq("id", row.id)
      .maybeSingle();
    if (res.error && isMissingOrderDispatchDetails(res.error)) {
      res = await client.from("sale_orders").select("invoiced_sale_id, invoiced_sale_number").eq("id", row.id).maybeSingle();
    }
    if (res.error) throw res.error;
    const o = (res.data ?? {}) as { invoiced_sale_id?: string | null; dispatch_details?: unknown };
    saleId = o.invoiced_sale_id || null;
    orderCurrent = o.dispatch_details ?? null;
  }
  if (saleId) {
    const { data, error } = await client.from("sales").select("sale_number, b2b_details").eq("id", saleId).maybeSingle();
    if (error) throw error;
    const s = (data ?? {}) as { sale_number?: string | null; b2b_details?: unknown };
    // A bill with no details yet starts from what was typed on its order.
    const current = hasDispatchDetails(dispatchDetailsOf(s.b2b_details)) ? s.b2b_details : orderCurrent;
    return { table: "sales", id: saleId, label: `Bill ${s.sale_number ?? ""}`.trim(), current };
  }
  return { table: "sale_orders", id: row.id, label: "Order (not billed yet)", current: orderCurrent };
}

export async function saveDispatchDetails(
  client: SupabaseClient,
  orgId: string,
  target: DispatchTarget,
  details: DispatchDetails,
): Promise<void> {
  if (target.table === "sales") {
    const { data, error: readErr } = await client.from("sales").select("b2b_details").eq("id", target.id).maybeSingle();
    if (readErr) throw readErr;
    const next = mergeDispatchIntoB2B((data as { b2b_details?: unknown } | null)?.b2b_details, details);
    const { error } = await client
      .from("sales")
      .update({ b2b_details: next } as never)
      .eq("id", target.id)
      .eq("organization_id", orgId);
    if (error) throw error;
    return;
  }
  // Keep other keys on the order (e.g. packing details) and replace only these fields.
  const { data: cur } = await client.from("sale_orders").select("dispatch_details").eq("id", target.id).maybeSingle();
  const kept: Record<string, unknown> = { ...asObject((cur as { dispatch_details?: unknown } | null)?.dispatch_details) };
  for (const k of DISPATCH_KEYS) delete kept[k];
  const next = { ...kept, ...details };
  const { error } = await client
    .from("sale_orders")
    .update({ dispatch_details: Object.keys(next).length > 0 ? next : null } as never)
    .eq("id", target.id)
    .eq("organization_id", orgId);
  if (error) {
    if (isMissingOrderDispatchDetails(error)) {
      throw new Error("Run SQL 183 in the database first (dispatch details on sale orders), or make the bill first.");
    }
    throw error;
  }
}

export type InvoiceOrderExtras = {
  saleOrderNumbers: string[];
  /** The bill's b2b_details with the order's dispatch details filling empty fields. */
  dispatch: SaleB2BDetails | null;
  salesman: string;
};

/** Sale order no(s) and dispatch details for a printed bill. Never throws. */
export async function fetchInvoiceOrderExtras(
  client: SupabaseClient,
  orgId: string,
  billNo: string,
): Promise<InvoiceOrderExtras> {
  const empty: InvoiceOrderExtras = { saleOrderNumbers: [], dispatch: null, salesman: "" };
  try {
    const { data: sales } = await client
      .from("sales")
      .select("id, b2b_details, salesman")
      .eq("organization_id", orgId)
      .eq("sale_number", billNo)
      .is("deleted_at", null)
      .limit(1);
    const sale = (sales?.[0] ?? null) as { id: string; b2b_details?: unknown; salesman?: string | null } | null;
    if (!sale) return empty;
    type OrderRow = { order_number: string; dispatch_details?: unknown };
    const read = (cols: string) =>
      client
        .from("sale_orders")
        .select(cols)
        .eq("organization_id", orgId)
        .eq("invoiced_sale_id", sale.id)
        .is("deleted_at", null)
        .order("order_date", { ascending: true });
    let res = await read("order_number, dispatch_details");
    if (res.error && isMissingOrderDispatchDetails(res.error)) res = await read("order_number");
    const orders = (res.error ? [] : (res.data ?? [])) as unknown as OrderRow[];
    const orderDispatch = orders.map((o) => dispatchDetailsOf(o.dispatch_details)).find(hasDispatchDetails) ?? null;
    return {
      saleOrderNumbers: orders.map((o) => o.order_number).filter(Boolean),
      dispatch: pickInvoiceDispatch((sale.b2b_details ?? null) as SaleB2BDetails | null, orderDispatch),
      salesman: (sale.salesman || "").trim(),
    };
  } catch {
    return empty;
  }
}
