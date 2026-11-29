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
 */
import { readSaleOrderAcceptance } from "@/lib/data/saleOrderAcceptance";

export type SaleOrderStage =
  | "pending"
  | "confirmed"
  | "on_hold"
  | "rejected"
  | "partial"
  | "completed"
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
  if (status === "invoiced") return "invoiced";
  if (status === "confirmed") return "completed";
  if (status === "partial") return "partial";
  if (acceptance === "accepted") return "confirmed";
  if (acceptance === "hold") return "on_hold";
  if (acceptance === "rejected") return "rejected";
  return "pending";
}

export const SALE_ORDER_STAGE_BADGE: Record<SaleOrderStage, { label: string; className: string }> = {
  pending: { label: "Pending", className: "bg-pink-400 hover:bg-pink-500 text-white" },
  confirmed: { label: "Confirmed", className: "bg-green-500 hover:bg-green-600 text-white" },
  on_hold: { label: "On Hold", className: "bg-slate-500 hover:bg-slate-600 text-white" },
  rejected: { label: "Rejected", className: "bg-red-400 hover:bg-red-500 text-white" },
  partial: { label: "Partial", className: "bg-amber-500 hover:bg-amber-600 text-white" },
  completed: { label: "Completed", className: "bg-teal-600 hover:bg-teal-700 text-white" },
  delivered: { label: "Delivered", className: "bg-emerald-700 hover:bg-emerald-800 text-white" },
  invoiced: { label: "Invoiced", className: "bg-green-600 hover:bg-green-700 text-white" },
  cancelled: { label: "Cancelled", className: "bg-red-500 hover:bg-red-600 text-white" },
};
