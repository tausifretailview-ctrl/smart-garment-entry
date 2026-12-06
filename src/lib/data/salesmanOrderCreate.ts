/**
 * Field Sales: a new order is written in two steps, the order row and then its lines. On a
 * phone the network can drop between the two: the order row is saved without lines. If the
 * salesman then tapped Save again, the app made a second order and the first one stayed in
 * the shop's list as an empty order.
 *
 * Now the app remembers the order row of a failed save. Tapping Save again finishes that order
 * instead of starting a new one:
 * - same customer and same cart: its lines are checked; if they already reached the database
 *   (only the answer was lost) nothing is written again, otherwise the lines are written;
 * - same customer, cart changed meanwhile: lines and totals are saved in one step by
 *   salesman_update_sale_order (SQL 110), the function the "Edit order" screen uses;
 * - another customer: the remembered row is dropped and a new order is made.
 */
import { saveSalesmanOrderEdit, type SalesmanOrderEditLine } from "@/lib/data/salesmanOrderEdit";

/** Order row saved by a save whose lines did not (or may not have) followed. */
export type PendingSalesmanOrder = {
  id: string;
  orderNumber: string;
  customerId: string;
  cartFingerprint: string;
};

export type SalesmanOrderCartLine = {
  variant_id: string | null;
  product_id: string;
  size: string;
  color: string | null;
  order_qty: number;
  unit_price: number;
  line_total: number;
};

/** Same text for the same cart, whatever the order of its lines. */
export function salesmanOrderCartFingerprint(lines: ReadonlyArray<SalesmanOrderCartLine>, netAmount: number): string {
  const parts = lines
    .map((l) =>
      [l.product_id, l.variant_id ?? "", l.size ?? "", l.color ?? "", Number(l.order_qty) || 0, Number(l.unit_price) || 0, Number(l.line_total) || 0].join("|"),
    )
    .sort();
  return `${Math.round((Number(netAmount) || 0) * 100)}#${parts.join(";")}`;
}

/** Which remembered order row (if any) this save should finish. */
export function pendingOrderToFinish(
  pending: PendingSalesmanOrder | null,
  customerId: string,
): PendingSalesmanOrder | null {
  if (!pending) return null;
  return pending.customerId === customerId ? pending : null;
}

type DbError = { code?: string; message?: string } | null;
type ItemsTable = {
  select: (
    cols: string,
    opts: { count: "exact"; head: true },
  ) => { eq: (col: string, v: string) => { is: (col: string, v: null) => PromiseLike<{ count: number | null; error: DbError }> } };
  delete: () => { eq: (col: string, v: string) => PromiseLike<{ error: DbError }> };
  insert: (rows: unknown[]) => PromiseLike<{ error: DbError }>;
};
type Db = {
  from: (table: "sale_order_items") => ItemsTable;
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError }>;
};

export type SalesmanOrderItemRow = SalesmanOrderEditLine & {
  order_id: string;
  pending_qty: number;
  fulfilled_qty: number;
  hsn_code: string | null;
};

/**
 * Finish the remembered order row. Returns "already_saved" when its lines were found in the
 * database (nothing written), "lines_saved" when they were written now. Throws on failure; the
 * caller keeps `pending` so the next tap tries again.
 */
export async function finishPendingSalesmanOrder(
  db: Db,
  pending: PendingSalesmanOrder,
  cartFingerprint: string,
  header: { gross_amount: number; discount_amount: number; gst_amount: number; net_amount: number; notes: string },
  items: ReadonlyArray<SalesmanOrderItemRow>,
): Promise<"already_saved" | "lines_saved"> {
  if (cartFingerprint !== pending.cartFingerprint) {
    const lines: SalesmanOrderEditLine[] = items.map(
      ({ order_id: _o, pending_qty: _p, fulfilled_qty: _f, hsn_code: _h, ...line }) => line,
    );
    await saveSalesmanOrderEdit(db as never, pending.id, header, lines);
    return "lines_saved";
  }

  const { count, error: countError } = await db
    .from("sale_order_items")
    .select("id", { count: "exact", head: true })
    .eq("order_id", pending.id)
    .is("deleted_at", null);
  if (countError) throw countError;
  if ((count ?? 0) === items.length && items.length > 0) return "already_saved";

  if ((count ?? 0) > 0) {
    // Part of the lines arrived: put the whole cart in their place.
    const { error: clearError } = await db.from("sale_order_items").delete().eq("order_id", pending.id);
    if (clearError) throw clearError;
  }
  const { error: insertError } = await db.from("sale_order_items").insert(items.map((i) => ({ ...i, order_id: pending.id })));
  if (insertError) throw insertError;
  return "lines_saved";
}
