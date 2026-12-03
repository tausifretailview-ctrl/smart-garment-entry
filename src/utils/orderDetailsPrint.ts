/**
 * Sale order → "Order Details" print (Dec 2026, wholesale footwear): the order grouped by article,
 * one row per colour with its sizes on one line, like the shops' old desktop software:
 *
 *   WIKES - (1199.00) - (6X10)
 *     NAVY   6/1, 7/1, 8/2, 9/1, 10/1    6   7194.00
 *   Grand Total                         66 104334.00
 *
 * The article heading is the article name, its price and its size range (first X last size of the
 * product's size group; the ordered sizes when the product has no size group). A row's amount is
 * qty × price. Used by the Sale Order dashboard and Dispatch print (PrintSaleOrderDialog) and by
 * the Field Sales order screen.
 */
import { formatSizeQty, type SizeQty } from "@/utils/articleSizeStock";
import { articleNameOf } from "@/utils/salesmanArticle";
import { sortSizes } from "@/utils/sizeSort";

export type OrderDetailsLine = {
  productId?: string | null;
  productName: string | null;
  color?: string | null;
  size?: string | null;
  qty: number | null;
  price: number | null;
};

export type OrderDetailsColour = { colour: string; sizes: SizeQty[]; sizeText: string; qty: number; amount: number };

export type OrderDetailsArticle = {
  name: string;
  price: number;
  /** "6X10"; empty when the article has one size or no sizes. */
  sizeRange: string;
  /** "WIKES - (1199.00) - (6X10)" */
  heading: string;
  colours: OrderDetailsColour[];
  qty: number;
  amount: number;
};

export type OrderDetails = { articles: OrderDetailsArticle[]; totalQty: number; totalAmount: number };

const clean = (v: string | null | undefined) => String(v ?? "").trim();
const round2 = (v: number) => Math.round(v * 100) / 100;
const realSize = (s: string) => s !== "" && s.toLowerCase() !== "none" && s.toLowerCase() !== "free";

/** "6X10" from a list of sizes in order (empty for one size or none). */
export function sizeRangeLabel(sizes: readonly string[]): string {
  const list = sizes.map(clean).filter(realSize);
  if (list.length < 2) return "";
  return `${list[0]}X${list[list.length - 1]}`;
}

export function money2(v: number): string {
  return round2(v).toFixed(2);
}

/**
 * Group order lines by article and price, then colour. `sizeGroupOf(productId)` gives the sizes
 * of the product's size group in their set order (null when it has none).
 */
export function buildOrderDetails(
  lines: readonly OrderDetailsLine[],
  sizeGroupOf: (productId: string) => readonly string[] | null | undefined = () => null,
): OrderDetails {
  type Acc = {
    name: string;
    price: number;
    groupSizes: string[] | null;
    ordered: Set<string>;
    colours: Map<string, Map<string, number>>;
  };
  const byArticle = new Map<string, Acc>();

  for (const l of lines) {
    const qty = Number(l.qty) || 0;
    if (qty === 0) continue;
    const size = clean(l.size);
    const colour = clean(l.color);
    const price = round2(Number(l.price) || 0);
    const name = articleNameOf(clean(l.productName) || "—", [size], [colour]).toUpperCase();
    const key = `${name}|${price}`;
    let a = byArticle.get(key);
    if (!a) {
      a = { name, price, groupSizes: null, ordered: new Set(), colours: new Map() };
      byArticle.set(key, a);
    }
    if (!a.groupSizes && l.productId) {
      const g = sizeGroupOf(l.productId);
      if (g && g.length > 0) a.groupSizes = [...g];
    }
    if (size) a.ordered.add(size);
    const colourKey = colour.toUpperCase() || "—";
    let c = a.colours.get(colourKey);
    if (!c) a.colours.set(colourKey, (c = new Map()));
    c.set(size, (c.get(size) || 0) + qty);
  }

  const articles: OrderDetailsArticle[] = [];
  for (const a of byArticle.values()) {
    const sizeRange = sizeRangeLabel(a.groupSizes ?? sortSizes([...a.ordered]));
    const colours: OrderDetailsColour[] = [];
    for (const [colour, sizeMap] of a.colours) {
      const sizes = sortSizes([...sizeMap.keys()]).map((size) => ({ size, qty: sizeMap.get(size) || 0 }));
      const qty = sizes.reduce((s, z) => s + z.qty, 0);
      colours.push({ colour, sizes, sizeText: formatSizeQty(sizes), qty, amount: round2(qty * a.price) });
    }
    const qty = colours.reduce((s, c) => s + c.qty, 0);
    const amount = round2(colours.reduce((s, c) => s + c.amount, 0));
    const heading = [a.name, `(${money2(a.price)})`, sizeRange ? `(${sizeRange})` : ""].filter(Boolean).join(" - ");
    articles.push({ name: a.name, price: a.price, sizeRange, heading, colours, qty, amount });
  }

  return {
    articles,
    totalQty: articles.reduce((s, a) => s + a.qty, 0),
    totalAmount: round2(articles.reduce((s, a) => s + a.amount, 0)),
  };
}
