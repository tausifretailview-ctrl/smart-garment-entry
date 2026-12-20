/**
 * Cash tally acknowledgement slip (thermal), printed from Account Tally (day close), the POS Cash
 * Tally pop-up and Close Shift.
 *
 * Dec 2026 (Patel R Choice: "Total sale 8730, Sale return 1440, Discount 965" under Cash / UPI did
 * not show how the figures add up). Now laid out as a calculation:
 *   Sale (before discount) − Discount − Points − Sale return = NET SALE,
 *   then the net sale by Cash / Card / UPI (/ Bank / Credit / credit note), adding up to it,
 *   then the cash count: notes, opening cash, cash expected, cash counted, short / excess.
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
  /** Sale returns adjusted on the day's bills (S/R adjust ₹, bills). Returns issued are not shown (Dec 2026). */
  saleReturn: { amount: number; count: number } | null;
  /** Return money paid back to customers (cash / UPI…); prints only when there is some. */
  saleReturnRefund?: number | null;
  discount: number | null;
  pointsRedeemed: { amount: number; bills: number } | null;
  /** Account Tally "Points redeemed" check (₹): entered by the user, else the app's figure; null/undefined to leave out. */
  pointsCheck?: number | null;
  /** Loyalty points the day's bills gave and used (points and bills); null/undefined to leave out. */
  dayPoints?: { issued: number; issuedBills: number; redeemed: number; redeemedBills: number } | null;
  /** Account Tally "S/R adjust" check (₹): entered by the user, else the app's figure; null/undefined to leave out. */
  srAdjustCheck?: number | null;
  /** Counted cash − expected cash (short is negative); null to leave out. */
  difference: number | null;
  /** Bills in the sale total. */
  bills?: number | null;
  /** The net sale by how it was received (sale money less return refunds); see slipReceivedFromFlows. */
  received?: SlipReceived | null;
  /** Cash in the drawer at the start of the day / shift. */
  openingCash?: number | null;
};

export type SlipReceived = { cash: number; card: number; upi: number; bank: number; credit: number };

type FlowModes = { cash: number; card: number; upi: number; bank: number; credit: number };

/**
 * Net sale by mode from the tally's drawer flows: what the bills took by Cash / Card / UPI / Bank,
 * less sale-return money paid back by that mode; Credit = pay-later bills.
 */
/** Return money paid back by any mode (for the slip's "Less: S/R refund" line). */
export function slipSaleReturnRefund(flows: { saleReturnRefunds?: FlowModes | null }): number {
  const b = flows.saleReturnRefunds;
  return b ? r2(num(b.cash) + num(b.card) + num(b.upi) + num(b.bank)) : 0;
}

export function slipReceivedFromFlows(flows: {
  posSales: FlowModes;
  invoiceSales?: FlowModes | null;
  saleReturnRefunds?: FlowModes | null;
}): SlipReceived {
  const inv = flows.invoiceSales;
  const back = flows.saleReturnRefunds;
  const mode = (k: keyof FlowModes) => r2(num(flows.posSales[k]) + num(inv?.[k]) - (k === "credit" ? 0 : num(back?.[k])));
  return { cash: mode("cash"), card: mode("card"), upi: mode("upi"), bank: mode("bank"), credit: mode("credit") };
}

export type SlipSummaryLine = { key: string; label: string; amount: number };

export type SlipSaleSummary = {
  /** Sale before discount and points (bills' net + discount + points). */
  gross: number;
  discount: number;
  points: number;
  pointBills: number;
  returnAmount: number;
  returnCount: number;
  /** Return money paid back (S/R refund). */
  refund: number;
  /** Bills' net less S/R adjust and S/R refund. */
  net: number;
  /** Net sale by mode; only modes with money, Cash / Card / UPI always. */
  received: SlipSummaryLine[];
  /** Sum of `received` (equals `net`). */
  receivedTotal: number;
};

/**
 * The slip's sale calculation. A difference between the net sale and the money received by mode
 * (a return kept as a credit note, a bill paid by credit note or advance) prints as its own line so
 * the column always adds up to the net sale.
 */
export function slipSaleSummary(d: CashTallySlipData): SlipSaleSummary | null {
  if (d.sale == null) return null;
  const discount = r2(num(d.discount));
  const points = r2(num(d.pointsRedeemed?.amount));
  const returnAmount = r2(num(d.saleReturn?.amount));
  const refund = r2(num(d.saleReturnRefund));
  const gross = r2(num(d.sale) + discount + points);
  const net = r2(num(d.sale) - returnAmount - refund);
  const rec: SlipReceived = d.received ?? { cash: num(d.cash), card: num(d.card), upi: num(d.upi), bank: 0, credit: 0 };
  const received: SlipSummaryLine[] = [
    { key: "cash", label: "Cash", amount: r2(num(rec.cash)) },
    { key: "card", label: "Card", amount: r2(num(rec.card)) },
    { key: "upi", label: "UPI", amount: r2(num(rec.upi)) },
  ];
  if (Math.abs(num(rec.bank)) >= 0.01) received.push({ key: "bank", label: "Bank", amount: r2(num(rec.bank)) });
  if (Math.abs(num(rec.credit)) >= 0.01) received.push({ key: "credit", label: "Credit (pay later)", amount: r2(num(rec.credit)) });
  if (d.received) {
    const other = r2(net - received.reduce((t, l) => t + l.amount, 0));
    if (Math.abs(other) >= 0.01) {
      received.push({
        key: "adjusted",
        label: other > 0 ? "Credit note / advance used" : "Return kept as credit note",
        amount: other,
      });
    }
  }
  return {
    gross,
    discount,
    points,
    pointBills: num(d.pointsRedeemed?.bills),
    returnAmount,
    returnCount: num(d.saleReturn?.count),
    refund,
    net,
    received,
    receivedTotal: r2(received.reduce((t, l) => t + l.amount, 0)),
  };
}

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
): Pick<CashTallySlipData, "sale" | "discount" | "pointsRedeemed" | "saleReturn" | "bills"> {
  let sale = 0;
  let bills = 0;
  let discount = 0;
  let points = 0;
  let pointBills = 0;
  for (const s of sales ?? []) {
    if (!s || isHold(s)) continue;
    bills += 1;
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
    bills,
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
): Pick<CashTallySlipData, "sale" | "discount" | "pointsRedeemed" | "saleReturn" | "bills"> {
  const live = (sales ?? []).filter((s) => s && !s.is_cancelled && !isHold(s));
  const adj = slipSaleAdjustments(live, []);
  const withReturn = live.filter((s) => num(s.sale_return_adjust) > 0);
  return {
    ...adj,
    saleReturn: { amount: r2(withReturn.reduce((t, s) => t + num(s.sale_return_adjust), 0)), count: withReturn.length },
  };
}
