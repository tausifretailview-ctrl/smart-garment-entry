/**
 * Goods of a bill came back (or a return was deleted): the bill's earned points follow.
 *
 * A ₹3,999 bill earns 400 points; the customer returns ₹1,000 of it and used to keep all 400.
 * The bill now earns what (bill amount − returns of that bill) earns by the shop's points rule.
 * Only returns saved against a bill (the bill was loaded on the return, so the return carries
 * its number) can be matched; a return scanned without a bill changes no points.
 *
 * The database step (sync_customer_points_for_sale, step "return") never starts a bill earning
 * that did not earn before, and leaves points used on the bill alone. Nothing happens where
 * that step is not installed (SQL 101).
 */
import { pointsForBillAmount } from "@/utils/whatsappInvoiceCaption";
import { fetchOrgSettingsRow } from "@/lib/data/orgSettingsRow";
import { isMissingSyncPointsRpc } from "@/lib/data/customerPoints";

type DbError = { code?: string; message?: string } | null;
type Rows = PromiseLike<{ data: unknown; error: DbError }>;
type Filter = { eq: (c: string, v: string) => Filter; is: (c: string, v: null) => Filter; maybeSingle: () => Rows } & Rows;
export type BillPointsDb = {
  from: (t: string) => { select: (cols: string) => Filter };
  rpc: (fn: string, args: Record<string, unknown>) => Rows;
};

type BillRow = { id?: string; customer_id?: string | null; net_amount?: number | null; payment_method?: string | null; points_redeemed_amount?: number | null };

/** Points the bill should hold as earned after `returnedTotal` of it came back. */
export function billEarnAfterReturns(bill: BillRow, returnedTotal: number, saleSettings: Record<string, unknown>): number {
  // A credit bill, and a bill that used points, earn nothing (the same rule as at billing).
  if (String(bill.payment_method || "") === "pay_later" || (Number(bill.points_redeemed_amount) || 0) > 0) return 0;
  const kept = Math.max(0, (Number(bill.net_amount) || 0) - Math.max(0, Number(returnedTotal) || 0));
  // A bill that earned keeps earning on what was kept, also when the shop was set to give no
  // points afterwards (a bill that never earned does not start here: the database step).
  return pointsForBillAmount(kept, { ...saleSettings, shop_earns_no_points: false });
}

export async function syncBillPointsAfterReturn(
  db: BillPointsDb,
  args: { organizationId: string; saleNumber: string; reason: string; saleSettings?: Record<string, unknown> | null },
): Promise<"synced" | "skipped"> {
  const saleNumber = args.saleNumber.trim();
  if (!args.organizationId || !saleNumber) return "skipped";
  const settings =
    args.saleSettings ??
    (((await fetchOrgSettingsRow(args.organizationId)) as { sale_settings?: Record<string, unknown> } | null)?.sale_settings ?? null);
  if (!settings || settings.enable_points_system !== true) return "skipped";

  const { data: bill, error: billError } = await db
    .from("sales")
    .select("id, customer_id, net_amount, payment_method, points_redeemed_amount")
    .eq("organization_id", args.organizationId)
    .eq("sale_number", saleNumber)
    .is("deleted_at", null)
    .maybeSingle();
  const b = bill as BillRow | null;
  if (billError || !b?.id || !b.customer_id) return "skipped";

  const { data: returns, error: returnsError } = await db
    .from("sale_returns")
    .select("net_amount")
    .eq("organization_id", args.organizationId)
    .eq("original_sale_number", saleNumber)
    .is("deleted_at", null);
  if (returnsError) return "skipped";
  const returned = (Array.isArray(returns) ? returns : []).reduce((sum, r) => sum + (Number((r as { net_amount?: unknown }).net_amount) || 0), 0);

  const { error } = await db.rpc("sync_customer_points_for_sale", {
    p_organization_id: args.organizationId,
    p_sale_id: b.id,
    p_customer_id: b.customer_id,
    p_earned: billEarnAfterReturns(b, returned, settings),
    p_redeemed: null,
    p_reason: args.reason,
    p_step: "return",
  });
  if (error) {
    if (isMissingSyncPointsRpc(error)) return "skipped";
    throw new Error(error.message || "Points not corrected");
  }
  return "synced";
}
