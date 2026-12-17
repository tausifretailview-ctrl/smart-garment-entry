/**
 * Sale Bill → Size wise view with a Sale Order No. picked (Dec 2026): each size shows the
 * quantity the order asks for, green when the bill's quantity matches it and red when not
 * (short or extra). Sizes the order has that are not on the bill yet show as "0 of N"; ordered
 * articles not on the bill at all are listed under the grid.
 *
 * Matching is the barcode view's (ORDER QTY column): the item id, else the barcode, else
 * product + size + colour, else article name + size + colour (one article kept as several price
 * lots, each its own product); the bill's lines of one order item are added up.
 */
import { articleWithoutSizeGroup, buildSaleOrderQtyLookup, type SaleOrderLineQty } from "@/lib/saleOrderInvoiceLink";
import { sizeKeyOf, type SizeGrid, type SizeGridLine } from "@/lib/saleBillSizeGrid";
import { sortSizes } from "@/utils/sizeSort";
import { articleNameOf, sameProductName } from "@/utils/salesmanArticle";

export type OrderTone = "match" | "short" | "extra";

export type SizeGridOrderCell = {
  /** Still to deliver for this item (pending once part was delivered, else ordered). */
  required: number;
  /** This bill's quantity of the item (all its lines). */
  billed: number;
  ordered: number;
  delivered: number;
  tone: OrderTone;
  /** On the bill but not in the order. */
  notInOrder?: boolean;
  /** In the order but not on the bill yet (no line to type into). */
  orderOnly?: boolean;
};

export type SizeGridOrderView = {
  /** By grid row key, then size key. */
  cells: Record<string, Record<string, SizeGridOrderCell>>;
  /** Billed / ordered per grid row (the row's sizes that are in the order). */
  rows: Record<string, { required: number; billed: number; tone: OrderTone }>;
  /** Size columns the order needs that no bill line has yet (to add to the grid). */
  extraColumns: Array<{ key: string; label: string }>;
  /** Ordered articles with no row on the bill. */
  notOnBill: Array<{ name: string; color: string; sizes: Array<{ size: string; required: number }>; required: number }>;
  totals: { required: number; billed: number; tone: OrderTone };
};

/** A row's article, tried as the whole shown name and each shorter "-" prefix (name-style-brand-category). */
function rowArticles(r: { productName: string; color: string }): string[] {
  const parts = String(r.productName ?? "").split("-");
  const out: string[] = [];
  for (let n = parts.length; n >= 1; n--) out.push(sameProductName(articleNameOf(parts.slice(0, n).join("-"), [], [r.color])));
  return out.filter(Boolean);
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();

export function orderTone(required: number, billed: number): OrderTone {
  const diff = round3(billed - required);
  return diff < 0 ? "short" : diff > 0 ? "extra" : "match";
}

export function buildSizeGridOrderView(
  grid: SizeGrid,
  lines: readonly SizeGridLine[],
  orderLines: readonly SaleOrderLineQty[],
): SizeGridOrderView {
  const lookup = buildSaleOrderQtyLookup(orderLines);
  const lineById = new Map(lines.map((l) => [l.id, l]));
  const match = (l: SizeGridLine) =>
    l.productId ? lookup({ variantId: l.variantId, barcode: l.barcode, productId: l.productId, productName: l.productName, size: l.size, color: l.color }) : null;

  // The bill's quantity per order item.
  const billedByKey = new Map<string, number>();
  for (const l of lines) {
    const need = match(l);
    if (need) billedByKey.set(need.key, round3((billedByKey.get(need.key) ?? 0) + (Number(l.quantity) || 0)));
  }

  const cells: SizeGridOrderView["cells"] = {};
  const rows: SizeGridOrderView["rows"] = {};
  for (const row of grid.rows) {
    const out: Record<string, SizeGridOrderCell> = {};
    for (const [sizeKey, cell] of Object.entries(row.cells)) {
      const first = lineById.get(cell.lineIds[0]);
      const need = first ? match(first) : null;
      if (need) {
        const billed = billedByKey.get(need.key) ?? 0;
        out[sizeKey] = { required: need.required, billed, ordered: need.ordered, delivered: need.delivered, tone: orderTone(need.required, billed) };
      } else {
        out[sizeKey] = { required: 0, billed: cell.qty, ordered: 0, delivered: 0, tone: cell.qty > 0 ? "extra" : "match", notInOrder: true };
      }
    }
    cells[row.key] = out;
  }

  // Order items with nothing on the bill: a "0 of N" box in the article's row, else listed.
  const extraColumns = new Map<string, string>();
  const known = new Set(grid.columns.map((c) => c.key));
  const missing = new Map<string, SizeGridOrderView["notOnBill"][number]>();
  const seen = new Set<string>();
  for (const o of orderLines) {
    const need = lookup({ variantId: o.variant_id, barcode: o.barcode, productId: o.product_id, productName: o.product_name, size: o.size, color: o.color });
    if (!need || seen.has(need.key)) continue;
    seen.add(need.key);
    if (billedByKey.has(need.key) || need.required <= 0) continue;
    const sizeKey = sizeKeyOf(String(o.size ?? ""));
    const sameColour = (r: SizeGrid["rows"][number]) => (!norm(o.color) || norm(o.color) === norm(r.color)) && !r.cells[sizeKey];
    // Its own product's row, else a row of the same article (another price lot of it).
    const article = sameProductName(articleNameOf(String(o.product_name ?? ""), [o.size], [o.color]));
    const looseArticle = articleWithoutSizeGroup(article);
    const row =
      grid.rows.find((r) => r.productId === o.product_id && sameColour(r)) ??
      (article ? grid.rows.find((r) => sameColour(r) && rowArticles(r).includes(article)) : undefined) ??
      (looseArticle
        ? grid.rows.find((r) => sameColour(r) && rowArticles(r).some((a) => articleWithoutSizeGroup(a) === looseArticle))
        : undefined);
    if (row) {
      cells[row.key][sizeKey] = { required: need.required, billed: 0, ordered: need.ordered, delivered: need.delivered, tone: "short", orderOnly: true };
      if (!known.has(sizeKey) && !extraColumns.has(sizeKey)) extraColumns.set(sizeKey, String(o.size ?? "").trim() || sizeKey);
      continue;
    }
    const groupKey = `${o.product_id ?? ""}|${norm(o.color)}`;
    const group = missing.get(groupKey) ?? { name: String(o.product_name ?? "").trim() || "Item", color: String(o.color ?? "").trim(), sizes: [], required: 0 };
    group.sizes.push({ size: String(o.size ?? "").trim(), required: need.required });
    group.required = round3(group.required + need.required);
    missing.set(groupKey, group);
  }

  // Row and bill totals: what the order asks for against what is billed.
  let totalRequired = 0;
  let totalBilled = 0;
  let allMatch = true;
  for (const row of grid.rows) {
    const rowCells = Object.values(cells[row.key]);
    const required = round3(rowCells.reduce((s, c) => s + c.required, 0));
    const billed = row.totalQty;
    const rowMatch = rowCells.every((c) => c.tone === "match");
    rows[row.key] = { required, billed, tone: rowMatch ? "match" : billed < required ? "short" : billed > required ? "extra" : "short" };
    totalRequired += required;
    totalBilled += billed;
    if (!rowMatch) allMatch = false;
  }
  const notOnBill = [...missing.values()].map((g) => ({
    ...g,
    sizes: (() => {
      const order = sortSizes(g.sizes.map((s) => s.size));
      return [...g.sizes].sort((a, b) => order.indexOf(a.size) - order.indexOf(b.size));
    })(),
  }));
  for (const g of notOnBill) totalRequired += g.required;
  if (notOnBill.length > 0) allMatch = false;
  totalRequired = round3(totalRequired);
  totalBilled = round3(totalBilled);

  return {
    cells,
    rows,
    extraColumns: [...extraColumns.entries()].map(([key, label]) => ({ key, label })),
    notOnBill,
    totals: {
      required: totalRequired,
      billed: totalBilled,
      tone: allMatch ? "match" : totalBilled < totalRequired ? "short" : totalBilled > totalRequired ? "extra" : "short",
    },
  };
}

/** "2 short", "1 extra", "matches", "not in order", "not on bill". */
export function orderCellNote(c: SizeGridOrderCell): string {
  if (c.notInOrder) return "Not in the sale order";
  const base = c.delivered > 0 ? `Ordered ${c.ordered}, delivered ${c.delivered}, to deliver ${c.required}` : `Ordered ${c.required}`;
  if (c.orderOnly) return `${base} · not on the bill yet (scan or search to add)`;
  const diff = round3(c.billed - c.required);
  return `${base} · billed ${c.billed}${diff === 0 ? " · matches" : diff < 0 ? ` · ${-diff} short` : ` · ${diff} extra`}`;
}
