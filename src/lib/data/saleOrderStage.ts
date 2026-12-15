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
  pending: { label: "Pending", className: "bg-pink-400 hover:bg-pink-500 text-white", hint: "New order, not accepted yet." },
  confirmed: {
    label: "Confirmed",
    className: "bg-green-500 hover:bg-green-600 text-white",
    hint: "Accepted by the shop. No Sale Bill made yet.",
  },
  on_hold: { label: "On Hold", className: "bg-slate-500 hover:bg-slate-600 text-white", hint: "Put on hold from Accept." },
  rejected: { label: "Rejected", className: "bg-red-400 hover:bg-red-500 text-white", hint: "Rejected from Accept." },
  partial: {
    label: "Partial",
    className: "bg-amber-500 hover:bg-amber-600 text-white",
    hint: "Some items billed in a Sale Bill, the rest still pending.",
  },
  completed: {
    label: "Completed",
    className: "bg-teal-600 hover:bg-teal-700 text-white",
    hint: "Every item of the order is billed (one or more Sale Bills).",
  },
  invoiced: {
    label: "Invoiced",
    className: "bg-green-600 hover:bg-green-700 text-white",
    hint: "Picked in a Sale Bill's Sale Order No. and billed. Next: Sales → Dispatch.",
  },
  dispatching: {
    label: "Dispatched",
    className: "bg-blue-600 hover:bg-blue-700 text-white",
    hint: "Packed and sent out from Sales → Dispatch, not delivered yet.",
  },
  delivered: {
    label: "Delivered",
    className: "bg-emerald-700 hover:bg-emerald-800 text-white",
    hint: "Marked Delivered on Sales → Dispatch.",
  },
  cancelled: { label: "Cancelled", className: "bg-red-500 hover:bg-red-600 text-white", hint: "Order cancelled." },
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
