/**
 * All Shops: each shop's day close (Account Tally) for the period, so the owner sees from one
 * screen which shops closed the day, with how much cash, and any short / excess.
 */
import { parseAccountTallyData } from "@/utils/accountTally";

export type ShopDayClose = {
  /** yyyy-MM-dd of the latest day saved in the period. */
  date: string;
  /** Closed with "Close the day" in Account Tally (a count only saved is not a close). */
  closed: boolean;
  closedAt: string | null;
  closedBy: string;
  expected: number;
  counted: number;
  /** counted − expected (short is negative). */
  difference: number;
  toOwner: number;
  toBank: number;
  keptInDrawer: number;
  /** Sales by payment mode as saved with the close (null: a count saved without Account Tally details). */
  sale: { cash: number; card: number; upi: number; total: number } | null;
  /** Reason written for a short / excess ("" when none). */
  shortReason: string;
  /** Loyalty points of the day's bills (null/absent: points off, or a close saved before Dec 2026). */
  /** Sale returns entered that day (null/absent: a close saved before Dec 2026). */
  saleReturn?: { amount: number; count: number } | null;
  points?: { issued: number; issuedBills: number; redeemed: number; redeemedBills: number; redeemedValue: number } | null;
};

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function toShopDayClose(row: unknown): ShopDayClose | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const date = String(r.tally_date ?? "");
  if (!date) return null;
  const meta = parseAccountTallyData(r.denomination_data).meta;
  const counted = num(r.physical_cash);
  const expected = num(r.expected_cash);
  const keptInDrawer = num(r.leave_in_drawer);
  const toBank = num(r.deposit_to_bank);
  return {
    date,
    closed: !!meta?.closedAt,
    closedAt: meta?.closedAt || null,
    closedBy: meta?.closedBy || "",
    expected,
    counted,
    difference: Math.round((counted - expected) * 100) / 100,
    // Older saves stored the handover as a formula result: rebuild it, like Account Tally does.
    toOwner: Math.max(0, Math.round((counted - keptInDrawer - toBank) * 100) / 100),
    toBank,
    keptInDrawer,
    sale: meta
      ? { cash: num(meta.cashSale), card: num(meta.cardSale), upi: num(meta.upiSale), total: num(meta.totalSale) }
      : null,
    shortReason: String(meta?.shortReason ?? "").trim(),
    saleReturn: meta && meta.saleReturn != null ? { amount: num(meta.saleReturn), count: num(meta.saleReturnCount) } : null,
    points:
      meta && meta.pointsIssued != null
        ? {
            issued: num(meta.pointsIssued),
            issuedBills: num(meta.pointsIssuedBills),
            redeemed: num(meta.pointsRedeemed),
            redeemedBills: num(meta.pointsRedeemedBills),
            redeemedValue: num(meta.actualPoints ?? meta.expectedPoints),
          }
        : null,
  };
}

export type DayCloseTone = "closed" | "counted" | "open";
/** Text colour of a day-close state: closed green, counted only amber, not closed red. */
export const DAY_CLOSE_TONE_CLASS: Record<DayCloseTone, string> = {
  closed: "text-emerald-700",
  counted: "text-amber-700",
  open: "text-red-600",
};

/** Time of day in India, "9:10 pm" ("" when there is none). */
export function dayCloseTime(closedAt: string | null): string {
  if (!closedAt) return "";
  const t = new Date(closedAt);
  if (Number.isNaN(t.getTime())) return "";
  return t.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

/**
 * A shop's day close in a few words (phone All Shops card): "Closed · 9:10 pm", "Counted, not
 * closed", "Not closed". A period of several days names the day instead of the time.
 */
export function dayCloseShortLabel(close: ShopDayClose | null | undefined, oneDay: boolean): { text: string; tone: DayCloseTone } {
  if (!close) return { text: oneDay ? "Not closed" : "No day closed", tone: "open" };
  const day = `${close.date.slice(8, 10)}/${close.date.slice(5, 7)}`;
  if (!close.closed) return { text: oneDay ? "Counted, not closed" : `Counted, not closed · ${day}`, tone: "counted" };
  const time = dayCloseTime(close.closedAt);
  return { text: oneDay ? (time ? `Closed · ${time}` : "Closed") : `Closed · ${day}`, tone: "closed" };
}

type DbError = { message?: string } | null;
export type DayCloseDb = {
  from: (t: string) => {
    select: (cols: string) => {
      eq: (c: string, v: string) => {
        gte: (c: string, v: string) => {
          lte: (c: string, v: string) => {
            order: (c: string, o: { ascending: boolean }) => {
              limit: (n: number) => { maybeSingle: () => PromiseLike<{ data: unknown; error: DbError }> };
            };
          };
        };
      };
    };
  };
};

/** The latest day saved in [from, to] for one shop (null: none, or it cannot be read). */
export async function fetchShopDayClose(db: DayCloseDb, organizationId: string, from: string, to: string): Promise<ShopDayClose | null> {
  const { data, error } = await db
    .from("daily_tally_snapshot")
    .select("tally_date, expected_cash, physical_cash, deposit_to_bank, leave_in_drawer, denomination_data")
    .eq("organization_id", organizationId)
    .gte("tally_date", from)
    .lte("tally_date", to)
    .order("tally_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return null;
  return toShopDayClose(data);
}
