/**
 * Stock Report → "Article sizes" (Dec 2026, wholesale footwear): stock of each article by MRP and
 * colour, its sizes on one line as size/qty ("6/4, 7/6, 8/6, 9/6") with the colour's total, like
 * the shops' old desktop software.
 */
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { sortSizes } from "@/utils/sizeSort";
import { cleanProductName, productNameMergeKey } from "@/utils/productNameMerge";

export type ArticleSizeStockRow = {
  product_name: string | null;
  brand?: string | null;
  color: string | null;
  size: string | null;
  mrp: number | null;
  stock_qty: number | null;
};

export type SizeQty = { size: string; qty: number };
export type ColourLine = { colour: string; sizes: SizeQty[]; total: number };
export type MrpGroup = { mrp: number; colours: ColourLine[]; total: number };
export type ArticleGroup = { article: string; brand: string; mrps: MrpGroup[]; total: number; lines: number };

export type ArticleSizeStockFilters = {
  /** Leave out colours with no stock. */
  hideZero?: boolean;
  /** A colour's total qty between (null: no limit). */
  qtyMin?: number | null;
  qtyMax?: number | null;
};

/** "6/4, 7/6": sizes with stock, smallest first; a size of "None" shows the qty alone. */
export function formatSizeQty(sizes: readonly SizeQty[]): string {
  return sizes.map((s) => (s.size && s.size.toLowerCase() !== "none" ? `${s.size}/${s.qty}` : String(s.qty))).join(", ");
}

const clean = (v: string | null | undefined) => (v || "").trim();

export function buildArticleSizeStock(
  rows: readonly ArticleSizeStockRow[],
  filters: ArticleSizeStockFilters = {},
): { articles: ArticleGroup[]; totalQty: number; colourLines: number } {
  type Acc = Map<string, { name: string; brand: string; mrps: Map<number, Map<string, Map<string, number>>> }>;
  const acc: Acc = new Map();
  for (const r of rows) {
    // One article per name whatever the capitals, double spaces or hidden characters
    // (an imported "BINGO VELCRO 11X1" with a no-break space showed as a second row).
    const article = productNameMergeKey(r.product_name) || "—";
    const mrp = Math.round((Number(r.mrp) || 0) * 100) / 100;
    const colour = clean(r.color) || "—";
    const size = clean(r.size);
    const qty = Number(r.stock_qty) || 0;
    let a = acc.get(article);
    if (!a) {
      a = { name: cleanProductName(r.product_name) || "—", brand: clean(r.brand), mrps: new Map() };
      acc.set(article, a);
    }
    let m = a.mrps.get(mrp);
    if (!m) a.mrps.set(mrp, (m = new Map()));
    let c = m.get(colour);
    if (!c) m.set(colour, (c = new Map()));
    c.set(size, (c.get(size) || 0) + qty);
  }

  const articles: ArticleGroup[] = [];
  let totalQty = 0;
  let colourLines = 0;
  for (const key of [...acc.keys()].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }))) {
    const a = acc.get(key)!;
    const article = a.name;
    const mrps: MrpGroup[] = [];
    for (const mrp of [...a.mrps.keys()].sort((x, y) => x - y)) {
      const colours: ColourLine[] = [];
      for (const [colour, bySize] of [...a.mrps.get(mrp)!.entries()].sort(([x], [y]) => x.localeCompare(y))) {
        const sizes = sortSizes([...bySize.keys()])
          .map((size) => ({ size, qty: bySize.get(size) || 0 }))
          .filter((s) => s.qty > 0);
        const total = sizes.reduce((sum, s) => sum + s.qty, 0);
        if (filters.hideZero && total <= 0) continue;
        if (filters.qtyMin != null && total < filters.qtyMin) continue;
        if (filters.qtyMax != null && total > filters.qtyMax) continue;
        colours.push({ colour, sizes, total });
      }
      if (colours.length) mrps.push({ mrp, colours, total: colours.reduce((s, c) => s + c.total, 0) });
    }
    if (!mrps.length) continue;
    const total = mrps.reduce((s, m) => s + m.total, 0);
    const lines = mrps.reduce((s, m) => s + m.colours.length, 0);
    articles.push({ article, brand: a.brand, mrps, total, lines });
    totalQty += total;
    colourLines += lines;
  }
  return { articles, totalQty, colourLines };
}

/** One article picked in the Article sizes filter: `exact` when chosen from the list, else a part of the name. */
export type ArticlePick = { text: string; exact: boolean };

/** PostgREST `or` filter on products.product_name for several picked articles (values quoted so commas/brackets are safe). */
export function articleNameOrFilter(picks: readonly ArticlePick[]): string | null {
  const parts = picks
    .map((p) => ({ text: p.text.trim(), exact: p.exact }))
    .filter((p) => p.text)
    .map((p) => `product_name.ilike.${pgFilterValue(p.exact ? p.text : `%${p.text}%`)}`);
  return parts.length ? parts.join(",") : null;
}
