/**
 * Loyalty points change in one database step (apply_customer_points, migration
 * 20270605120000).
 *
 * The browser used to read the customer's balance and write balance + change. Two counters
 * billing the same customer at once both read the same balance and the second write lost
 * the first one's points. The database function locks the customer, changes the balance it
 * holds and writes the history row in one go; the same bill never earns or redeems twice.
 *
 * While the SQL has not been run, the old steps are used (same result as before).
 */
type DbError = { code?: string; message?: string } | null;

export type PointsKind = "earned" | "redeemed";

export type ApplyPointsArgs = {
  organizationId: string;
  customerId: string;
  kind: PointsKind;
  /** Positive; the kind gives the sign. */
  points: number;
  saleId?: string | null;
  invoiceAmount?: number | null;
  description?: string | null;
  userId?: string | null;
};

export type ApplyPointsResult = {
  mode: "one-step" | "steps";
  applied: number;
  /** This bill already had this change: nothing was written. */
  duplicate: boolean;
};

export function isMissingApplyPointsRpc(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  const msg = String(err.message || "");
  return /apply_customer_points/i.test(msg) && /schema cache|does not exist|not find/i.test(msg);
}

type Query = PromiseLike<{ data: unknown; error: DbError }>;
export type PointsDb = {
  rpc: (fn: string, args: Record<string, unknown>) => Query;
  from: (table: string) => {
    select: (cols: string) => { eq: (k: string, v: string) => { single: () => Query } };
    update: (patch: Record<string, unknown>) => { eq: (k: string, v: string) => PromiseLike<{ error: DbError }> };
    insert: (row: Record<string, unknown>) => PromiseLike<{ error: DbError }>;
  };
};

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export async function applyCustomerPoints(db: PointsDb, args: ApplyPointsArgs): Promise<ApplyPointsResult> {
  const points = Math.abs(num(args.points));
  if (points <= 0) return { mode: "one-step", applied: 0, duplicate: false };

  const { data, error } = await db.rpc("apply_customer_points", {
    p_organization_id: args.organizationId,
    p_customer_id: args.customerId,
    p_kind: args.kind,
    p_points: points,
    p_sale_id: args.saleId ?? null,
    p_invoice_amount: args.invoiceAmount ?? null,
    p_description: args.description ?? null,
  });
  if (!error) {
    const row = (data ?? {}) as { applied?: unknown; duplicate?: unknown };
    return { mode: "one-step", applied: num(row.applied), duplicate: row.duplicate === true };
  }
  if (!isMissingApplyPointsRpc(error)) throw error;

  // SQL not run yet: the old steps.
  const { error: historyError } = await db.from("customer_points_history").insert({
    organization_id: args.organizationId,
    customer_id: args.customerId,
    sale_id: args.saleId ?? null,
    transaction_type: args.kind,
    points: args.kind === "earned" ? points : -points,
    invoice_amount: args.invoiceAmount ?? null,
    description: args.description ?? null,
    created_by: args.userId ?? null,
  });
  if (historyError) throw historyError;

  const { data: customer, error: readError } = await db
    .from("customers")
    .select("points_balance, total_points_earned, points_redeemed")
    .eq("id", args.customerId)
    .single();
  if (readError) throw readError;
  const c = (customer ?? {}) as Record<string, unknown>;
  const patch =
    args.kind === "earned"
      ? { points_balance: num(c.points_balance) + points, total_points_earned: num(c.total_points_earned) + points }
      : { points_balance: Math.max(0, num(c.points_balance) - points), points_redeemed: num(c.points_redeemed) + points };
  const { error: updateError } = await db.from("customers").update(patch).eq("id", args.customerId);
  if (updateError) throw updateError;
  return { mode: "steps", applied: points, duplicate: false };
}

// ── Points follow the bill (migration 20270714120000_customer_points_bill_corrections.sql) ──────

/** The database function is not installed yet (SQL 101 not run). */
export function isMissingSyncPointsRpc(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  const msg = String(err.message || "");
  return /sync_customer_points_for_sale/i.test(msg) && /schema cache|does not exist|not find/i.test(msg);
}

/**
 * Bring a saved bill's points to what it should hold now (after an edit): `earned` points the
 * bill should have earned, `redeemed` points used on it. The database writes the difference as
 * "adjusted" rows. Returns false when the database step is not installed (nothing is changed).
 */
export async function syncSalePoints(
  db: Pick<PointsDb, "rpc">,
  args: { organizationId: string; saleId: string; customerId: string; earned: number; redeemed: number; reason: string },
): Promise<boolean> {
  const { error } = await db.rpc("sync_customer_points_for_sale", {
    p_organization_id: args.organizationId,
    p_sale_id: args.saleId,
    p_customer_id: args.customerId,
    p_earned: Math.max(0, num(args.earned)),
    p_redeemed: Math.max(0, num(args.redeemed)),
    p_reason: args.reason,
    p_step: "edit",
  });
  if (!error) return true;
  if (isMissingSyncPointsRpc(error)) return false;
  throw error;
}

/**
 * Can this bill use `wanted` points? Read fresh from the database just before saving: the
 * balance on screen is from when the customer was picked, and another counter or another shop
 * (common customers) may have used the points since. `alreadyOnBill` are points this same bill
 * used when it was saved before (an edit), which are not in the balance any more.
 */
export async function checkPointsAvailable(
  db: Pick<PointsDb, "from">,
  customerId: string,
  wanted: number,
  alreadyOnBill = 0,
): Promise<{ ok: boolean; balance: number; short: number }> {
  const extra = Math.max(0, num(wanted) - Math.max(0, num(alreadyOnBill)));
  if (extra <= 0) return { ok: true, balance: 0, short: 0 };
  const { data, error } = await db.from("customers").select("points_balance").eq("id", customerId).single();
  // A failed read must not stop billing: the save goes on as before.
  if (error || !data) return { ok: true, balance: 0, short: 0 };
  const balance = Math.max(0, num((data as { points_balance?: unknown }).points_balance));
  return { ok: balance >= extra, balance, short: Math.max(0, extra - balance) };
}

type HistoryRow = { points?: unknown; transaction_type?: unknown; description?: unknown };
export type BillPointsDb = {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (k: string, v: string) => {
        eq: (k: string, v: string) => PromiseLike<{ data: unknown; error: DbError }>;
        single: () => Query;
      };
    };
  };
};

/**
 * Points this saved bill has already taken from the customer's balance: its "redeemed" row
 * plus any "Redeem correction" rows written when it was edited. 0 for a new or held bill.
 */
export async function pointsAlreadyOnBill(db: BillPointsDb, saleId: string, customerId: string): Promise<number> {
  const { data, error } = await db
    .from("customer_points_history")
    .select("points, transaction_type, description")
    .eq("sale_id", saleId)
    .eq("customer_id", customerId);
  if (error || !Array.isArray(data)) return 0;
  let used = 0;
  for (const row of data as HistoryRow[]) {
    const kind = String(row.transaction_type || "");
    const isRedeemCorrection = kind === "adjusted" && String(row.description || "").startsWith("Redeem correction");
    if (kind === "redeemed" || isRedeemCorrection) used -= num(row.points);
  }
  return Math.max(0, used);
}

/**
 * The last check before any bill is saved (POS, Sales Invoice, held bill, edit): the points on
 * the bill may not be more than the customer's balance now plus what this same bill already
 * used. The database checks the same thing (migration 20271210120000); this one stops the save
 * before anything is written and gives a clear message.
 */
export async function checkBillPointsAvailable(
  db: BillPointsDb,
  args: { customerId: string | null | undefined; points: number | null | undefined; saleId?: string | null },
): Promise<{ ok: boolean; balance: number; short: number; alreadyOnBill: number }> {
  const wanted = Math.max(0, Math.round(num(args.points)));
  if (!args.customerId || wanted <= 0) return { ok: true, balance: 0, short: 0, alreadyOnBill: 0 };
  const already = args.saleId ? await pointsAlreadyOnBill(db, args.saleId, args.customerId) : 0;
  const res = await checkPointsAvailable(db as never, args.customerId, wanted, already);
  return { ...res, alreadyOnBill: already };
}

/** Message for a bill that uses more points than the customer has. */
export function notEnoughPointsMessage(res: { balance: number; short: number; alreadyOnBill: number }): string {
  const has = res.balance + res.alreadyOnBill;
  return `This customer has only ${has} points to use on this bill (${res.short} short). Lower the points and save again.`;
}
