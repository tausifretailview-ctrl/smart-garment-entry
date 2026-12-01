import { formatINR } from "./format";

/**
 * Points on the bill page (customer_page_points, SQL 109): the balance of the customer of this
 * bill link, what this bill earned or used, and the shop's rule in plain lines. No login.
 * Self-contained: the customer bundle never imports ERP app code.
 */
export type PagePointsView = {
  balance: number;
  /** ₹ the balance is worth at billing; 0 when the shop does not take points back. */
  worth: number;
  billEarned: number;
  billUsed: number;
  totalEarned: number;
  totalUsed: number;
  /** "Every ₹1,000 you spend earns 100 points." and so on. */
  rules: string[];
};

const num = (v: unknown, fallback: number, min = 0): number => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= min ? n : fallback;
};
const whole = (v: unknown): number => Math.max(0, Math.round(num(v, 0)));
const plural = (n: number, word: string) => `${n.toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;

/** null when there is nothing to show: no answer, points off, or no customer on the bill. */
export function pagePointsView(raw: unknown): PagePointsView | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.ok !== true || r.enabled !== true || r.has_customer !== true) return null;
  const s = (r.rules && typeof r.rules === "object" ? r.rules : {}) as Record<string, unknown>;

  const balance = whole(r.balance);
  const redeemOn = s.enable_points_redemption === true;
  const pointValue = num(s.points_redemption_value, 1);
  const rules: string[] = [];

  if (s.shop_earns_no_points === true) {
    rules.push(`Bills at this shop do not earn points.${redeemOn ? " You can use your points here." : ""}`);
  } else {
    const perAmount = num(s.points_ratio_amount, 100, 0.01);
    const perPoints = num(s.points_per_ratio, 1);
    const minBill = num(s.min_purchase_for_points, 0);
    rules.push(
      `Every ${formatINR(perAmount)} you spend earns ${plural(perPoints, "point")}` +
        `${minBill > 0 ? ` (on bills over ${formatINR(minBill)})` : ""}.` +
        `${s.no_points_on_discount === true ? " Bills with a discount earn no points." : ""}`,
    );
  }
  if (redeemOn) {
    const minPoints = num(s.min_points_for_redemption, 1);
    rules.push(
      `1 point = ${formatINR(pointValue)} off at billing` +
        `${minPoints > 1 ? ` once you have ${minPoints.toLocaleString("en-IN")} points` : ""}, up to ` +
        `${num(s.max_redemption_percent, 50)}% of a bill. Just tell the cashier.`,
    );
  }
  const months = whole(s.points_expiry_months);
  if (months > 0) rules.push(`Points not used within ${plural(months, "month")} expire.`);

  return {
    balance,
    worth: redeemOn ? Math.round(balance * pointValue * 100) / 100 : 0,
    billEarned: whole(r.bill_earned),
    billUsed: whole(r.bill_used),
    totalEarned: whole(r.total_earned),
    totalUsed: whole(r.total_used),
    rules,
  };
}
