/**
 * Cash tally acknowledgement slip (thermal), printed from Account Tally (day close), the POS Cash
 * Tally pop-up and Close Shift. Laid out like a bank deposit slip: receipt no., branch code, user,
 * machine (counter), cashier, note denominations, Cash / Card / UPI, total in words, signatures.
 * Below that: sale, sale return, discount and loyalty points redeemed for the period.
 */
import { paymentAmountToWords } from "@/utils/paymentReceiptWords";

/** Note rows printed on the slip. ₹2,000 (no longer in use) prints only when some were counted. */
export const SLIP_NOTES = [500, 200, 100, 50, 20, 10] as const;

export type SlipDenominationRow = { label: string; count: number | null; amount: number };

export type CashTallySlipData = {
  businessName: string;
  /** Running number of the day close / shift for this shop; null when not known. */
  receiptNo: number | null;
  branch: string;
  /** yyyy-MM-dd */
  date: string;
  user: string;
  machine: string;
  cashier: string;
  narration: string;
  /** ISO time the cash was handed over (closed). */
  depositedAt: string;
  notes: Record<number, number>;
  coins: number;
  cash: number;
  card: number;
  upi: number;
  sale: number | null;
  saleReturn: { amount: number; count: number } | null;
  discount: number | null;
  pointsRedeemed: { amount: number; bills: number } | null;
  /** Counted cash − expected cash (short is negative); null to leave out. */
  difference: number | null;
};

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

export function slipDenominationRows(notes: Record<number, number>, coins: number): SlipDenominationRow[] {
  const row = (n: number): SlipDenominationRow => {
    const count = Math.max(0, Math.floor(num(notes?.[n])));
    return { label: String(n), count, amount: n * count };
  };
  const rows: SlipDenominationRow[] = SLIP_NOTES.map(row);
  if (row(2000).count) rows.unshift(row(2000));
  // Coins are counted as ₹1 coins; an amount with paise (an older save) prints as a coins total.
  const coinAmount = r2(Math.max(0, num(coins)));
  rows.push(
    Number.isInteger(coinAmount)
      ? { label: "1", count: coinAmount, amount: coinAmount }
      : { label: "Coins", count: null, amount: coinAmount },
  );
  return rows;
}

export function slipCashFromNotes(notes: Record<number, number>, coins: number): number {
  return r2(slipDenominationRows(notes, coins).reduce((s, r) => s + r.amount, 0));
}

export function slipTotal(d: Pick<CashTallySlipData, "cash" | "card" | "upi">): number {
  return r2(num(d.cash) + num(d.card) + num(d.upi));
}

/** "Rupees Twenty Two Thousand Three Hundred Nineteen Only" (paise when any). */
export function slipAmountWords(amount: number): string {
  const a = Math.max(0, r2(num(amount)));
  const rupees = Math.floor(a);
  const paise = Math.round((a - rupees) * 100);
  const words = `Rupees ${paymentAmountToWords(rupees)}`;
  return paise > 0 ? `${words} and ${paymentAmountToWords(paise)} Paise Only` : `${words} Only`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** 2026-11-29 → 29-Nov-26 */
export function slipDate(ymd: string): string {
  const [y, m, d] = String(ymd || "").split("-").map(Number);
  if (!y || !m || !d) return "";
  return `${pad(d)}-${MONTHS[m - 1]}-${String(y).slice(-2)}`;
}

/** ISO → 29-NOV-26 21:55 (local time) */
export function slipDateTime(iso: string): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "";
  return `${pad(t.getDate())}-${MONTHS[t.getMonth()].toUpperCase()}-${String(t.getFullYear()).slice(-2)} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

/**
 * Branch code printed on the slip: Settings → Company → Branch code; otherwise the code after the
 * last "-" of the shop name ("PATEL R CHOICE-PRCL" → PRCL); otherwise the shop name.
 */
export function resolveBranchCode(saleSettings: { branch_code?: unknown } | null | undefined, shopName: string | null | undefined): string {
  const saved = String(saleSettings?.branch_code ?? "").trim().toUpperCase();
  if (saved) return saved;
  const name = String(shopName ?? "").trim();
  const m = name.match(/-\s*([A-Za-z0-9]{2,10})\s*$/);
  return m ? m[1].toUpperCase() : name.toUpperCase();
}

export type SlipSaleInput = {
  net_amount?: number | null;
  discount_amount?: number | null;
  flat_discount_amount?: number | null;
  points_redeemed_amount?: number | null;
  payment_status?: string | null;
  sale_number?: string | null;
};

export type SlipReturnInput = { net_amount?: number | null };

const isHold = (s: SlipSaleInput) =>
  s.payment_status === "hold" || (s.payment_status === "pending" && String(s.sale_number || "").startsWith("Hold/"));

/** Sale total, discount (item + bill), points redeemed (₹ and bills) and sale returns. */
export function slipSaleAdjustments(
  sales: ReadonlyArray<SlipSaleInput> | null | undefined,
  returns: ReadonlyArray<SlipReturnInput> | null | undefined,
): Pick<CashTallySlipData, "sale" | "discount" | "pointsRedeemed" | "saleReturn"> {
  let sale = 0;
  let discount = 0;
  let points = 0;
  let pointBills = 0;
  for (const s of sales ?? []) {
    if (!s || isHold(s)) continue;
    sale += num(s.net_amount);
    discount += num(s.discount_amount) + num(s.flat_discount_amount);
    const p = num(s.points_redeemed_amount);
    if (p > 0) {
      points += p;
      pointBills += 1;
    }
  }
  const rs = (returns ?? []).filter(Boolean);
  return {
    sale: r2(sale),
    discount: r2(discount),
    pointsRedeemed: { amount: r2(points), bills: pointBills },
    saleReturn: { amount: r2(rs.reduce((t, r) => t + num(r.net_amount), 0)), count: rs.length },
  };
}

/** 22319.00 (as on a bank slip: no symbol, no commas). */
export function slipMoney(n: number): string {
  return r2(num(n)).toFixed(2);
}

/** A shift's bills: returns are the ones taken back on those bills (exchange), by bill. */
export function shiftSlipAdjustments(
  sales: ReadonlyArray<SlipSaleInput & { is_cancelled?: boolean | null; sale_return_adjust?: number | null }> | null | undefined,
): Pick<CashTallySlipData, "sale" | "discount" | "pointsRedeemed" | "saleReturn"> {
  const live = (sales ?? []).filter((s) => s && !s.is_cancelled && !isHold(s));
  const adj = slipSaleAdjustments(live, []);
  const withReturn = live.filter((s) => num(s.sale_return_adjust) > 0);
  return {
    ...adj,
    saleReturn: { amount: r2(withReturn.reduce((t, s) => t + num(s.sale_return_adjust), 0)), count: withReturn.length },
  };
}
