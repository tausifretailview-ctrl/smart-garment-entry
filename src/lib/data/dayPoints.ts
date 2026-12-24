/**
 * Loyalty points of one day's bills (Dec 2026, owner day close): how many points the bills
 * gave (issued) and how many customers used (redeemed), from customer_points_history so that a
 * bill edited after saving counts its correction rows too ("Earn correction…", "Redeem correction…").
 */
export type DayPoints = {
  issued: number;
  issuedBills: number;
  redeemed: number;
  redeemedBills: number;
};

export const NO_DAY_POINTS: DayPoints = { issued: 0, issuedBills: 0, redeemed: 0, redeemedBills: 0 };

type HistoryRow = {
  sale_id?: string | null;
  points?: number | string | null;
  transaction_type?: string | null;
  description?: string | null;
};

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Net points given (earn) and used (redeem) per bill id. */
export function pointsBySale(rows: ReadonlyArray<HistoryRow> | null | undefined): Map<string, { earn: number; redeem: number }> {
  const bySale = new Map<string, { earn: number; redeem: number }>();
  for (const row of rows ?? []) {
    if (!row?.sale_id) continue;
    const kind = String(row.transaction_type || "");
    const desc = String(row.description || "");
    const isEarn = kind === "earned" || (kind === "adjusted" && desc.startsWith("Earn correction"));
    const isRedeem = kind === "redeemed" || (kind === "adjusted" && desc.startsWith("Redeem correction"));
    if (!isEarn && !isRedeem) continue;
    const cur = bySale.get(row.sale_id) ?? { earn: 0, redeem: 0 };
    if (isEarn) cur.earn += num(row.points);
    else cur.redeem -= num(row.points); // redeemed rows are stored as minus points
    bySale.set(row.sale_id, cur);
  }
  return bySale;
}

/** The day's totals from the per-bill points (a bill counts when its net is above 0). */
export function summarizeDayPoints(rows: ReadonlyArray<HistoryRow> | null | undefined): DayPoints {
  return totalDayPoints(pointsBySale(rows));
}

export function totalDayPoints(bySale: ReadonlyMap<string, { earn: number; redeem: number }>): DayPoints {
  const out = { ...NO_DAY_POINTS };
  for (const { earn, redeem } of bySale.values()) {
    if (earn > 0) {
      out.issued += earn;
      out.issuedBills += 1;
    }
    if (redeem > 0) {
      out.redeemed += redeem;
      out.redeemedBills += 1;
    }
  }
  return { ...out, issued: r2(out.issued), redeemed: r2(out.redeemed) };
}

type DbError = { message?: string } | null;
export type DayPointsDb = {
  from: (t: string) => {
    select: (cols: string) => {
      eq: (c: string, v: string) => {
        in: (c: string, v: string[]) => PromiseLike<{ data: unknown; error: DbError }>;
      };
    };
  };
};

/** Points rows of the given bills (read in parts so the request stays short). */
export async function fetchDayPoints(db: DayPointsDb, organizationId: string, saleIds: readonly string[]): Promise<DayPoints> {
  return totalDayPoints(await fetchPointsBySale(db, organizationId, saleIds));
}

/** Net points given and used per bill of the given bills. */
export async function fetchPointsBySale(
  db: DayPointsDb,
  organizationId: string,
  saleIds: readonly string[],
): Promise<Map<string, { earn: number; redeem: number }>> {
  const ids = [...new Set(saleIds.filter(Boolean))];
  const rows: HistoryRow[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await db
      .from("customer_points_history")
      .select("sale_id, points, transaction_type, description")
      .eq("organization_id", organizationId)
      .in("sale_id", ids.slice(i, i + 150));
    if (error) throw new Error(error.message || "Could not read points");
    if (Array.isArray(data)) rows.push(...(data as HistoryRow[]));
  }
  return pointsBySale(rows);
}
