/**
 * Loyalty points expiry (SQL 90, expire_customer_points). Points not used within the shop's
 * expiry period ("Points expire after N months") expire, oldest first. Run before POS / Sales
 * Invoice show a customer's balance, and for the whole shop from the Customer Points report.
 * Until SQL 90 is run nothing expires and nothing fails.
 */
type DbError = { code?: string; message?: string } | null;
export type ExpiryDb = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError }> };

export type ExpiryResult = { customers: number; points: number; missingSql: boolean };

export function pointsExpiryConfigured(saleSettings: Record<string, unknown> | null | undefined): boolean {
  if (!saleSettings || saleSettings.enable_points_system !== true) return false;
  return Number(saleSettings.points_expiry_months) > 0 || Number(saleSettings.points_expiry_days) > 0;
}

/** Months the setting stands for (months first; old shops may only have days). */
export function pointsExpiryMonths(saleSettings: Record<string, unknown> | null | undefined): number {
  const m = Math.floor(Number(saleSettings?.points_expiry_months) || 0);
  if (m > 0) return m;
  const d = Number(saleSettings?.points_expiry_days) || 0;
  return d > 0 ? Math.max(1, Math.round(d / 30)) : 0;
}

/** The settings keys to save for "expire after N months" (days kept for the customer app). */
export function pointsExpirySettings(months: number): { points_expiry_months: number; points_expiry_days: number } {
  const m = Math.max(0, Math.floor(Number(months) || 0));
  return { points_expiry_months: m, points_expiry_days: m * 30 };
}

const isMissing = (e: DbError) =>
  !!e && (e.code === "PGRST202" || e.code === "42883" || /expire_customer_points/i.test(String(e.message || "")));

export async function expireCustomerPoints(db: ExpiryDb, organizationId: string, customerId?: string | null): Promise<ExpiryResult> {
  try {
    const { data, error } = await db.rpc("expire_customer_points", {
      p_organization_id: organizationId,
      ...(customerId ? { p_customer_id: customerId } : {}),
    });
    if (error) return { customers: 0, points: 0, missingSql: isMissing(error) };
    const r = (data ?? {}) as Record<string, unknown>;
    return { customers: Number(r.customers) || 0, points: Number(r.points) || 0, missingSql: false };
  } catch {
    return { customers: 0, points: 0, missingSql: false };
  }
}
