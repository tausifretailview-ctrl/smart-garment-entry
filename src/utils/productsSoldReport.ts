/**
 * Products Sold report (Reports → Products Sold): what each shop sold in a period, product by
 * product under its category (or brand / supplier), with the MRP value, the bill value after
 * discounts, the purchase cost and three percentages:
 *  - Saving %          = (MRP − Net) / MRP     — discount the customer got off MRP
 *  - Actual margin %   = (Net − Cost) / Net    — profit on what was billed
 *  - Supplier margin % = (MRP − Cost) / MRP    — margin the MRP leaves over cost
 * Sale returns in the period come off the product they returned (qty, MRP, net and cost).
 * Lines come from loadProfitDataset (the same figures as Net Profit Analysis).
 */
import type { ProfitLine } from "@/utils/netProfitAnalysis";

export type ProductsSoldGroupBy = "category" | "brand" | "supplier";

export const PRODUCTS_SOLD_GROUP_LABELS: Record<ProductsSoldGroupBy, string> = {
  category: "Category",
  brand: "Brand",
  supplier: "Supplier",
};

/** Summed amounts; percentages come from `productsSoldPercents`. */
export type ProductsSoldAmounts = {
  qty: number;
  mrpValue: number;
  net: number;
  cost: number;
  /** Pieces sold with no purchase cost on record (their cost counts as 0). */
  zeroCostQty: number;
};

export type ProductsSoldFigures = ProductsSoldAmounts & {
  saving: number;
  profit: number;
  savingPct: number;
  marginPct: number;
  supplierMarginPct: number;
};

export type ProductsSoldRow = ProductsSoldFigures & {
  key: string;
  productName: string;
  /** Style / article no., else the barcode on the bill line. */
  code: string;
};

export type ProductsSoldGroup = {
  name: string;
  rows: ProductsSoldRow[];
  totals: ProductsSoldFigures;
};

export type ProductsSoldShopReport = {
  groups: ProductsSoldGroup[];
  totals: ProductsSoldFigures;
};

export const NO_GROUP_LABEL = "(No category)";

const round2 = (n: number) => Math.round(n * 100) / 100;

function emptyAmounts(): ProductsSoldAmounts {
  return { qty: 0, mrpValue: 0, net: 0, cost: 0, zeroCostQty: 0 };
}

function addLine(acc: ProductsSoldAmounts, line: ProfitLine): void {
  if (line.sign === -1) {
    acc.qty -= Number(line.returnQty) || 0;
    const returned = Number(line.returnAmount) || 0;
    acc.net -= returned;
    acc.mrpValue -= line.returnMrp != null ? Number(line.returnMrp) || 0 : returned;
    acc.cost -= Number(line.returnCOGS) || 0;
    return;
  }
  acc.qty += Number(line.qty) || 0;
  acc.mrpValue += Number(line.grossSales) || 0;
  acc.net += Number(line.netSales) || 0;
  acc.cost += Number(line.totalCOGS) || 0;
  acc.zeroCostQty += Number(line.zeroCostQty) || 0;
}

function addAmounts(acc: ProductsSoldAmounts, more: ProductsSoldAmounts): void {
  acc.qty += more.qty;
  acc.mrpValue += more.mrpValue;
  acc.net += more.net;
  acc.cost += more.cost;
  acc.zeroCostQty += more.zeroCostQty;
}

const pct = (part: number, whole: number) => (Math.abs(whole) > 0.005 ? round2((part / whole) * 100) : 0);

/** Rounds the amounts and works out saving, profit and the three percentages. */
export function productsSoldPercents(a: ProductsSoldAmounts): ProductsSoldFigures {
  const mrpValue = round2(a.mrpValue);
  const net = round2(a.net);
  const cost = round2(a.cost);
  return {
    qty: round2(a.qty),
    mrpValue,
    net,
    cost,
    zeroCostQty: round2(a.zeroCostQty),
    saving: round2(mrpValue - net),
    profit: round2(net - cost),
    savingPct: pct(mrpValue - net, mrpValue),
    marginPct: pct(net - cost, net),
    supplierMarginPct: pct(mrpValue - cost, mrpValue),
  };
}

function groupName(line: ProfitLine, groupBy: ProductsSoldGroupBy): string {
  const raw =
    groupBy === "brand" ? line.brand : groupBy === "supplier" ? line.supplierName : line.category;
  const name = (raw ?? "").trim();
  return name || (groupBy === "category" ? NO_GROUP_LABEL : "(Blank)");
}

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/** One shop's lines → groups (A–Z) → products (A–Z), with totals at each level. */
export function buildProductsSold(
  lines: readonly ProfitLine[],
  groupBy: ProductsSoldGroupBy,
): ProductsSoldShopReport {
  type ProductAcc = { key: string; productName: string; code: string; amounts: ProductsSoldAmounts };
  const groups = new Map<string, Map<string, ProductAcc>>();

  for (const line of lines) {
    const gName = groupName(line, groupBy);
    let products = groups.get(gName);
    if (!products) {
      products = new Map();
      groups.set(gName, products);
    }
    const key = line.productId || line.productName;
    let acc = products.get(key);
    if (!acc) {
      acc = { key, productName: line.productName, code: "", amounts: emptyAmounts() };
      products.set(key, acc);
    }
    if (!acc.code) acc.code = (line.style ?? "").trim() || (line.barcode ?? "").trim();
    addLine(acc.amounts, line);
  }

  const reportAmounts = emptyAmounts();
  const out: ProductsSoldGroup[] = [];
  for (const [name, products] of groups) {
    const groupAmounts = emptyAmounts();
    const rows: ProductsSoldRow[] = [];
    for (const p of products.values()) {
      addAmounts(groupAmounts, p.amounts);
      rows.push({ key: p.key, productName: p.productName, code: p.code, ...productsSoldPercents(p.amounts) });
    }
    rows.sort((a, b) => a.productName.localeCompare(b.productName, undefined, { sensitivity: "base" }));
    addAmounts(reportAmounts, groupAmounts);
    out.push({ name, rows, totals: productsSoldPercents(groupAmounts) });
  }
  out.sort(byName);
  return { groups: out, totals: productsSoldPercents(reportAmounts) };
}

/** Rows a search box keeps: product name, code or group name contains every word typed. */
export function filterProductsSold(
  report: ProductsSoldShopReport,
  search: string,
): ProductsSoldShopReport {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return report;
  const groups: ProductsSoldGroup[] = [];
  const reportAmounts = emptyAmounts();
  for (const g of report.groups) {
    const rows = g.rows.filter((r) => {
      const hay = `${r.productName} ${r.code} ${g.name}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    if (rows.length === 0) continue;
    const amounts = emptyAmounts();
    rows.forEach((r) => addAmounts(amounts, r));
    addAmounts(reportAmounts, amounts);
    groups.push({ name: g.name, rows, totals: productsSoldPercents(amounts) });
  }
  return { groups, totals: productsSoldPercents(reportAmounts) };
}

/** Shop summary (one line per shop) and the grand total of all shops shown. */
export function productsSoldShopSummary(
  shops: ReadonlyArray<{ shopId: string; shopName: string; report: ProductsSoldShopReport }>,
): { rows: Array<{ shopId: string; shopName: string } & ProductsSoldFigures>; totals: ProductsSoldFigures } {
  const all = emptyAmounts();
  const rows = shops.map((s) => {
    addAmounts(all, s.report.totals);
    return { shopId: s.shopId, shopName: s.shopName, ...s.report.totals };
  });
  return { rows, totals: productsSoldPercents(all) };
}

export type ProductsSoldShopSection = {
  shopId: string;
  shopName: string;
  report: ProductsSoldShopReport;
};

const FIGURE_HEADERS = [
  "Qty",
  "MRP value",
  "Net",
  "Saving",
  "Saving %",
  "Cost",
  "Actual margin %",
  "Supplier margin %",
] as const;

function figureCells(f: ProductsSoldFigures): number[] {
  return [f.qty, f.mrpValue, f.net, f.saving, f.savingPct, f.cost, f.marginPct, f.supplierMarginPct];
}

/** Rows for the Excel sheet: shop / group / product lines with group, shop and grand totals. */
export function productsSoldSheetRows(
  sections: readonly ProductsSoldShopSection[],
  groupLabel: string,
): (string | number)[][] {
  const out: (string | number)[][] = [["Shop", groupLabel, "Product", "Code", ...FIGURE_HEADERS]];
  for (const s of sections) {
    for (const g of s.report.groups) {
      for (const r of g.rows) out.push([s.shopName, g.name, r.productName, r.code, ...figureCells(r)]);
      out.push([s.shopName, `${g.name} total`, "", "", ...figureCells(g.totals)]);
    }
    out.push([`${s.shopName} total`, "", "", "", ...figureCells(s.report.totals)]);
  }
  if (sections.length > 1) {
    out.push(["All shops total", "", "", "", ...figureCells(productsSoldShopSummary(sections).totals)]);
  }
  return out;
}

const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (n: number) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyText = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

function figureTds(f: ProductsSoldFigures): string {
  return [
    qtyText(f.qty),
    money(f.mrpValue),
    money(f.net),
    money(f.saving),
    f.savingPct.toFixed(2),
    money(f.cost),
    f.marginPct.toFixed(2),
    f.supplierMarginPct.toFixed(2),
  ]
    .map((v) => `<td class="n">${v}</td>`)
    .join("");
}

/** A4 printout: the shop summary (several shops), then each shop's groups and products. */
export function productsSoldPrintHtml(opts: {
  title: string;
  period: string;
  groupLabel: string;
  sections: readonly ProductsSoldShopSection[];
}): string {
  const head = `<tr><th>Product</th><th>Code</th>${FIGURE_HEADERS.map((h) => `<th class="n">${h}</th>`).join("")}</tr>`;
  const parts: string[] = [];
  if (opts.sections.length > 1) {
    const summary = productsSoldShopSummary(opts.sections);
    parts.push(
      `<h2>Shop summary</h2><table><thead><tr><th>Shop</th>${FIGURE_HEADERS.map((h) => `<th class="n">${h}</th>`).join("")}</tr></thead><tbody>` +
        summary.rows.map((r) => `<tr><td>${esc(r.shopName)}</td>${figureTds(r)}</tr>`).join("") +
        `<tr class="t"><td>All shops</td>${figureTds(summary.totals)}</tr></tbody></table>`,
    );
  }
  for (const s of opts.sections) {
    const body: string[] = [];
    for (const g of s.report.groups) {
      body.push(`<tr class="g"><td colspan="10">${esc(opts.groupLabel)}: ${esc(g.name)}</td></tr>`);
      for (const r of g.rows) {
        body.push(`<tr><td>${esc(r.productName)}</td><td>${esc(r.code)}</td>${figureTds(r)}</tr>`);
      }
      body.push(`<tr class="st"><td colspan="2">${esc(g.name)} total</td>${figureTds(g.totals)}</tr>`);
    }
    if (s.report.groups.length === 0) body.push(`<tr><td colspan="10">No sales in this period.</td></tr>`);
    body.push(`<tr class="t"><td colspan="2">${esc(s.shopName)} total</td>${figureTds(s.report.totals)}</tr>`);
    parts.push(`<h2>${esc(s.shopName)}</h2><table><thead>${head}</thead><tbody>${body.join("")}</tbody></table>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(opts.title)}</title><style>
@page{size:A4 landscape;margin:10mm}
body{font-family:Arial,sans-serif;font-size:10px;color:#000;margin:0}
h1{font-size:15px;margin:0 0 2px}.p{margin:0 0 8px;color:#333}
h2{font-size:12px;margin:10px 0 4px;page-break-after:avoid}
table{width:100%;border-collapse:collapse;margin-bottom:6px}
th,td{border:1px solid #999;padding:2px 4px;text-align:left}
th{background:#eee}.n{text-align:right;white-space:nowrap}
tr.g td{background:#f3f3f3;font-weight:bold}tr.st td{font-weight:bold}
tr.t td{font-weight:bold;background:#e6e6e6}thead{display:table-header-group}tr{page-break-inside:avoid}
</style></head><body><h1>${esc(opts.title)}</h1><p class="p">${esc(opts.period)} · grouped by ${esc(opts.groupLabel.toLowerCase())} · saving % = (MRP − net) ÷ MRP · actual margin % = (net − cost) ÷ net · supplier margin % = (MRP − cost) ÷ MRP</p>${parts.join("")}</body></html>`;
}
