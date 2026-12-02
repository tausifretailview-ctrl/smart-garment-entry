/**
 * Field Sales: the salesman edits his own order before the shop accepts it (Dec 2026). The
 * customer adds or removes products after the order was saved; the order can be changed until the
 * shop accepts it or bills it.
 *
 * The same rules are checked in the database (salesman_update_sale_order, SQL 110), which saves
 * the lines and totals in one step; this file decides whether the app offers "Edit".
 */
import { readSaleOrderAcceptance } from "@/lib/data/saleOrderAcceptance";

/** User Rights → special right; on unless switched off for the login. */
export const SALESMAN_EDIT_ORDER_RIGHT = "salesman_edit_order";

export type EditableOrderLike = {
  status?: string | null;
  created_by?: string | null;
  acceptance_status?: unknown;
  customer_accepted?: unknown;
  deleted_at?: string | null;
};

/**
 * Why the order cannot be edited by this login, or null when it can. `isManager`: admin or
 * manager of the shop (may edit any salesman's order).
 */
export function salesmanOrderEditBlock(
  order: EditableOrderLike | null | undefined,
  lines: ReadonlyArray<{ fulfilled_qty?: number | null }>,
  who: { userId: string | null | undefined; isManager: boolean; hasRight: boolean },
): string | null {
  if (!order || order.deleted_at) return "This order was deleted.";
  if (!who.isManager && !who.hasRight) return "Editing orders is switched off for this login (User Rights).";
  if (!who.isManager && order.created_by && order.created_by !== who.userId) {
    return "Only the salesman who took this order can change it.";
  }
  const acceptance = readSaleOrderAcceptance(order);
  if (acceptance === "accepted") return "The shop has accepted this order.";
  if (acceptance === "rejected") return "The shop has rejected this order.";
  if ((order.status || "") !== "pending") return `This order is ${order.status || "closed"}.`;
  if (lines.some((l) => (Number(l.fulfilled_qty) || 0) > 0)) return "Part of this order is already delivered or billed.";
  return null;
}

export type SalesmanOrderEditLine = {
  product_id: string;
  variant_id: string | null;
  product_name: string;
  size: string;
  color: string | null;
  barcode: string | null;
  order_qty: number;
  unit_price: number;
  mrp: number;
  discount_percent: number;
  gst_percent: number;
  line_total: number;
};

type RpcError = { code?: string; message?: string } | null;
type Db = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: RpcError }> };

/** The function is not in the database yet (SQL 110 not run). */
export function isMissingEditOrderFunction(err: RpcError): boolean {
  if (!err) return false;
  return err.code === "PGRST202" || err.code === "42883";
}

/** Saves the order's new lines and totals in one step; throws with a message for the salesman. */
export async function saveSalesmanOrderEdit(
  db: Db,
  orderId: string,
  header: { gross_amount: number; discount_amount: number; gst_amount: number; net_amount: number; notes: string },
  lines: SalesmanOrderEditLine[],
): Promise<void> {
  const { data, error } = await db.rpc("salesman_update_sale_order", {
    p_order_id: orderId,
    p_header: header,
    p_lines: lines,
  });
  if (error) {
    if (isMissingEditOrderFunction(error)) {
      throw new Error("Editing orders needs SQL 110 in the database. Ask the shop to run it.");
    }
    throw new Error(error.message || "The order was not saved. Please try again.");
  }
  if (!(data && typeof data === "object" && (data as { success?: boolean }).success === true)) {
    throw new Error("The order was not saved. Please try again.");
  }
}
