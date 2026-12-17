import type { SupabaseClient } from "@supabase/supabase-js";
import { packingOf } from "@/lib/data/dispatchPacking";
import { dispatchDetailsOf, pickInvoiceDispatch } from "@/lib/data/saleDispatchDetails";

/**
 * Field Sales → order screen (Dec 2026): the salesman sees how the shop is sending his order:
 * packed (cartons, bundles), dispatched (staff, transport, vehicle, LR) and delivered, from
 * Sales → Dispatch. Bundles are kept in the `rolls` key (the Pack window's "No. of bundles").
 *
 * Counts and transport sit on the bill (`sales.b2b_details`) once the order is billed, else on
 * the order (`sale_orders.dispatch_details`); the bill's values win, the order's fill gaps.
 */
export type FieldDispatchStep = "waiting" | "packed" | "dispatched" | "delivered";

export type FieldDispatchInfo = {
  step: FieldDispatchStep;
  billNo: string | null;
  packedAt: string | null;
  cartons: number | null;
  bundles: number | null;
  transport: string | null;
  vehicleNo: string | null;
  lrNo: string | null;
  lrDate: string | null;
  dispatchedBy: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
};

export type FieldDispatchOrder = {
  dispatch_status?: string | null;
  dispatch_staff?: string | null;
  dispatch_started_at?: string | null;
  delivered_at?: string | null;
  dispatch_details?: unknown;
  invoiced_sale_number?: string | null;
};

export function fieldDispatchInfo(
  order: FieldDispatchOrder,
  bill: { sale_number?: string | null; b2b_details?: unknown } | null,
): FieldDispatchInfo {
  const d = dispatchDetailsOf(pickInvoiceDispatch(bill?.b2b_details as never, dispatchDetailsOf(order.dispatch_details)));
  const packedAt = packingOf(order.dispatch_details).packed_at ?? packingOf(bill?.b2b_details).packed_at ?? null;
  const ds = order.dispatch_status;
  const step: FieldDispatchStep =
    ds === "delivered" ? "delivered" : ds === "in_process" ? "dispatched" : packedAt ? "packed" : "waiting";
  return {
    step,
    billNo: (bill?.sale_number || order.invoiced_sale_number || "").trim() || null,
    packedAt,
    cartons: d.cartons ?? null,
    bundles: d.rolls ?? null,
    transport: d.transporter_name ?? null,
    vehicleNo: d.vehicle_no ?? null,
    lrNo: d.lr_no ?? null,
    lrDate: d.lr_date ?? null,
    dispatchedBy: (order.dispatch_staff || "").trim() || null,
    dispatchedAt: order.dispatch_started_at ?? null,
    deliveredAt: order.delivered_at ?? null,
  };
}

/** Something worth showing: packed, sent, or counts / transport typed in. */
export function hasFieldDispatchInfo(i: FieldDispatchInfo): boolean {
  return i.step !== "waiting" || i.cartons != null || i.bundles != null || !!i.transport || !!i.lrNo;
}

/** Reads the order's bill (if any) and builds the dispatch info. Never throws. */
export async function fetchFieldDispatchInfo(
  client: SupabaseClient,
  order: FieldDispatchOrder & { invoiced_sale_id?: string | null },
): Promise<FieldDispatchInfo> {
  let bill: { sale_number?: string | null; b2b_details?: unknown } | null = null;
  if (order.invoiced_sale_id) {
    try {
      const { data } = await client.from("sales").select("sale_number, b2b_details").eq("id", order.invoiced_sale_id).maybeSingle();
      bill = (data as typeof bill) ?? null;
    } catch {
      bill = null;
    }
  }
  return fieldDispatchInfo(order, bill);
}
