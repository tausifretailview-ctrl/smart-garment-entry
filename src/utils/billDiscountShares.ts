/**
 * The bill (flat) discount, and the round off, split over the lines of a bill.
 *
 * Each line takes its part in proportion to its value AFTER its own line discount: the same
 * amounts the bill's GST is worked out on. Sales Invoice used to divide by the bill's gross
 * before line discounts (and POS by the saved gross, which for an Exclusive bill includes GST),
 * so with a line discount the parts added up to less than the bill discount:
 *   - GST was charged on too much: rate 2,000, 50% line discount, bill discount 100, GST 5%
 *     exclusive came to 947.50 instead of 945;
 *   - the parts saved on each line (discount_share) were too small, so a later return credited
 *     more than the piece was sold for.
 */

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** The bill discount as a part of the lines' value after line discounts (0 to 1). */
export function billDiscountRatio(billDiscount: number, lineValues: number[]): number {
  const total = lineValues.reduce((s, v) => s + Math.max(0, Number(v) || 0), 0);
  if (total <= 0.005) return 0;
  return Math.min(1, Math.max(0, (Number(billDiscount) || 0) / total));
}

/**
 * Splits `amount` over the lines in proportion to `lineValues`. Each part is rounded to the
 * paisa and the parts always add up to `amount` (rounded): the paise left by rounding go to
 * the largest line. A negative amount (a round off down) splits the same way.
 */
export function splitOverLines(amount: number, lineValues: number[]): number[] {
  const weights = lineValues.map((v) => Math.max(0, Number(v) || 0));
  const total = weights.reduce((s, w) => s + w, 0);
  const target = round2(amount);
  if (total <= 0.005 || Math.abs(target) < 0.005) return weights.map(() => 0);

  const parts = weights.map((w) => round2((w / total) * target));
  const diff = round2(target - parts.reduce((s, p) => s + p, 0));
  if (Math.abs(diff) >= 0.005) {
    let largest = 0;
    weights.forEach((w, i) => {
      if (w > weights[largest]) largest = i;
    });
    parts[largest] = round2(parts[largest] + diff);
  }
  return parts;
}
