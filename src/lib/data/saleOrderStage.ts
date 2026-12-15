/**
 * Sale Order dashboard → Status column (Nov 2026): where the order stands, not only its billing.
 * Pending → Confirmed (accepted) → Delivered (Sales → Dispatch), with Partial / Completed when
 * its items go to Sale Bills.
 *
 * `sale_orders.status` stays the billing status the cards and filters count (pending / partial /
 * confirmed = every item billed / invoiced / cancelled); only the label shown changes:
 * - an accepted order not billed yet reads **Confirmed** (it used to read Pending);
 * - a delivered order reads **Delivered**;
 * - every item billed (status "confirmed") reads **Completed**, so "Confirmed" means accepted only;
 * - Hold / Reject from the Accept drop-down read On Hold / Rejected.
 * - Dec 2026: once Sales → Dispatch presses "Dispatch" (after packing) the order reads
 *   **Dispatched**, then Delivered.
 *
 * Confirmed vs Completed (asked Dec 2026): Confirmed = the shop accepted the order, no Sale Bill
 * yet. Completed = every item of the order has gone into Sale Bills (one or more). Invoiced = the
 * order was picked in one Sale Bill's "Sale Order No." and that bill covers it.
 */
import { readSaleOrderAcceptance } from "@/lib/data/saleOrderAcceptance";

export type SaleOrderStage =
  | "pending"
  | "confirmed"
  | "on_hold"
  | "rejected"
  | "partial"
  | "completed"
  | "dispatching"
  | "delivered"
  | "invoiced"
  | "cancelled";

export type SaleOrderStageRow = {
  status?: string | null;
  acceptance_status?: unknown;
  customer_accepted?: unknown;
  dispatch_status?: string | null;
};

export function saleOrderStage(row: SaleOrderStageRow): SaleOrderStage {
  const status = String(row.status ?? "pending");
  if (status === "cancelled") return "cancelled";
  const acceptance = readSaleOrderAcceptance(row);
  if (acceptance === "accepted" && row.dispatch_status === "delivered") return "delivered";
  // Dispatch lists an order only after it is billed; an older unbilled "in process" stays Confirmed.
  if (acceptance === "accepted" && row.dispatch_status === "in_process" && status !== "pending") return "dispatching";
  if (status === "invoiced") return "invoiced";
  if (status === "confirmed") return "completed";
  if (status === "partial") return "partial";
  if (acceptance === "accepted") return "confirmed";
  if (acceptance === "hold") return "on_hold";
  if (acceptance === "rejected") return "rejected";
  return "pending";
}

export const SALE_ORDER_STAGE_BADGE: Record<SaleOrderStage, { label: string; className: string; hint: string }> = {
  pending: { label: "Pending", className: "border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-100", hint: "New order, not accepted yet." },
  confirmed: {
    label: "Confirmed",
    className: "border-green-300 bg-green-100 text-green-800 hover:bg-green-100",
    hint: "Accepted by the shop. No Sale Bill made yet.",
  },
  on_hold: { label: "On Hold", className: "border-slate-300 bg-slate-200 text-slate-700 hover:bg-slate-200", hint: "Put on hold from Accept." },
  rejected: { label: "Rejected", className: "border-red-300 bg-red-100 text-red-700 hover:bg-red-100", hint: "Rejected from Accept." },
  partial: {
    label: "Partial",
    className: "border-orange-300 bg-orange-100 text-orange-800 hover:bg-orange-100",
    hint: "Some items billed in a Sale Bill, the rest still pending.",
  },
  completed: {
    label: "Completed",
    className: "border-teal-300 bg-teal-100 text-teal-800 hover:bg-teal-100",
    hint: "Every item of the order is billed (one or more Sale Bills).",
  },
  invoiced: {
    label: "Invoiced",
    className: "border-emerald-300 bg-emerald-100 text-emerald-800 hover:bg-emerald-100",
    hint: "Picked in a Sale Bill's Sale Order No. and billed. Next: Sales → Dispatch.",
  },
  dispatching: {
    label: "Dispatched",
    className: "border-blue-300 bg-blue-100 text-blue-800 hover:bg-blue-100",
    hint: "Packed and sent out from Sales → Dispatch, not delivered yet.",
  },
  delivered: {
    label: "Delivered",
    className: "border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-700",
    hint: "Marked Delivered on Sales → Dispatch.",
  },
  cancelled: { label: "Cancelled", className: "border-red-400 bg-white text-red-700 hover:bg-white", hint: "Order cancelled." },
};

/** The order the stages are explained in (Status column help). */
export const SALE_ORDER_STAGE_HELP_ORDER: readonly SaleOrderStage[] = [
  "pending",
  "confirmed",
  "partial",
  "completed",
  "invoiced",
  "dispatching",
  "delivered",
  "on_hold",
  "rejected",
  "cancelled",
];
