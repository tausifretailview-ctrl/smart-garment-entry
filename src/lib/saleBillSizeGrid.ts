/**
 * Sale Bill "Size wise" view (Nov 2026): the bill's lines as product × colour rows with one
 * quantity column per size, like the Wholesale Size-wise invoice. Shops billing many sizes of
 * one article check a bill faster this way than one barcode line per size.
 *
 * Settings → Sale → "Sale Bill lines view": Barcode wise (default) or Size wise; the bill can
 * switch between them at any time. Lines are not changed by the view.
 */
import { sizeMatrixKey, sortSizes } from "@/utils/sizeSort";

export type SaleBillLinesView = "barcode" | "size_grid" | "simple";

export const SALE_BILL_LINES_VIEWS: ReadonlyArray<{ id: SaleBillLinesView; label: string }> = [
  { id: "barcode", label: "Barcode wise" },
  { id: "size_grid", label: "Size wise" },
  { id: "simple", label: "Simple" },
];

/** sale_settings.sale_bill_lines_view; anything else is the default (barcode wise). */
export function readSaleBillLinesView(saleSettings: unknown): SaleBillLinesView {
  const v = (saleSettings as { sale_bill_lines_view?: unknown } | null)?.sale_bill_lines_view;
  return v === "size_grid" || v === "simple" ? v : "barcode";
}

/**
 * The views the bill's switch offers. "Simple" (Dec 2026, wholesale shops used to an offline
 * Windows billing software) shows only for shops that chose it in Settings → Sale, and there it
 * takes the place of "Size wise" (Tausif, 1 Jan 2027). The view on screen always has its button.
 */
export function saleBillLinesViewsFor(defaultView: SaleBillLinesView, current: SaleBillLinesView) {
  const simpleOn = defaultView === "simple" || current === "simple";
  return SALE_BILL_LINES_VIEWS.filter(
    (v) => v.id === "barcode" || v.id === current || v.id === (simpleOn ? "simple" : "size_grid"),
  );
}

export type SizeGridLine = {
  id: string;
  productId: string;
  /** For matching the line to a picked sale order (see saleBillSizeGridOrder.ts). */
  variantId?: string | null;
  barcode?: string | null;
  productName: string;
  color: string;
  size: string;
  quantity: number;
  salePrice: number;
  mrp: number;
  discountPercent: number;
  gstPercent: number;
  lineTotal: number;
  hsnCode: string;
};

export type SizeGridCell = { qty: number; lineIds: string[] };

export type SizeGridRow = {
  key: string;
  /** Stays the same while the row's rate is typed (the grouping key changes with it). */
  reactKey: string;
  productId: string;
  productName: string;
  color: string;
  hsnCode: string;
  salePrice: number;
  mrp: number;
  /** The row's Disc %; null when its lines differ. */
  discountPercent: number | null;
  /** The row's GST %; null when its lines differ. */
  gstPercent: number | null;
  /** By size key (see `columns`). */
  cells: Record<string, SizeGridCell>;
  totalQty: number;
  amount: number;
  lineIds: string[];
};

export type SizeGrid = {
  /** Size columns in size order: key + the size as typed on the first line that has it. */
  columns: Array<{ key: string; label: string }>;
  rows: SizeGridRow[];
  totals: { bySize: Record<string, number>; qty: number; amount: number };
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const NO_SIZE = "—";

/** Size key of a line: the shared size key; a line without a size goes under "—". */
export const sizeKeyOf = (size: string) => {
  const k = sizeMatrixKey(size);
  return k && k !== NO_SIZE ? k : NO_SIZE;
};

/**
 * Rows are one article (product, colour) at one rate and MRP — a size priced differently gets
 * its own row, so editing a row's rate never changes a price that was different. Rows keep the
 * order the lines come in (the caller passes the newest first, as the barcode view shows).
 */
export function buildSizeGrid(lines: readonly SizeGridLine[]): SizeGrid {
  const rows = new Map<string, SizeGridRow>();
  const labels = new Map<string, string>();
  const totals = { bySize: {} as Record<string, number>, qty: 0, amount: 0 };

  for (const line of lines) {
    if (!line.productId) continue;
    const key = [line.productId, line.color.trim().toLowerCase(), round2(line.salePrice), round2(line.mrp)].join("|");
    let row = rows.get(key);
    if (!row) {
      row = {
        key,
        reactKey: `${line.productId}|${line.id}`,
        productId: line.productId,
        productName: line.productName,
        color: line.color.trim(),
        hsnCode: line.hsnCode,
        salePrice: line.salePrice,
        mrp: line.mrp,
        discountPercent: line.discountPercent,
        gstPercent: line.gstPercent,
        cells: {},
        totalQty: 0,
        amount: 0,
        lineIds: [],
      };
      rows.set(key, row);
    }
    if (row.discountPercent !== null && row.discountPercent !== line.discountPercent) row.discountPercent = null;
    if (row.gstPercent !== null && row.gstPercent !== line.gstPercent) row.gstPercent = null;
    if (!row.hsnCode && line.hsnCode) row.hsnCode = line.hsnCode;

    const sizeKey = sizeKeyOf(line.size);
    if (!labels.has(sizeKey)) labels.set(sizeKey, sizeKey === NO_SIZE ? NO_SIZE : line.size.trim());
    const cell = (row.cells[sizeKey] ??= { qty: 0, lineIds: [] });
    const qty = Number(line.quantity) || 0;
    cell.qty = round2(cell.qty + qty);
    cell.lineIds.push(line.id);
    row.totalQty = round2(row.totalQty + qty);
    row.amount = round2(row.amount + (Number(line.lineTotal) || 0));
    row.lineIds.push(line.id);

    totals.bySize[sizeKey] = round2((totals.bySize[sizeKey] ?? 0) + qty);
    totals.qty = round2(totals.qty + qty);
    totals.amount = round2(totals.amount + (Number(line.lineTotal) || 0));
  }

  const sized = sortSizes([...labels.keys()].filter((k) => k !== NO_SIZE));
  const order = labels.has(NO_SIZE) ? [...sized, NO_SIZE] : sized;
  return {
    columns: order.map((key) => ({ key, label: labels.get(key) ?? key })),
    rows: groupRowsByArticle([...rows.values()]),
    totals,
  };
}

/** Article of a row: its product name (two product rows of one article name, e.g. per colour, are one article). */
const articleKeyOf = (row: { productId: string; productName: string }) =>
  row.productName.trim().replace(/\s+/g, " ").toLowerCase() || row.productId;

/**
 * Tausif, 31 Dec 2026: rows of one article sit together (1946, 1946, 1946, then 959, 959), so a
 * bill is easy to check. Articles keep the order they first come in (newest first), and rows of
 * one article keep their own order. Only the view changes; the bill's lines are not reordered.
 */
export function groupRowsByArticle<T extends { productId: string; productName: string }>(rows: readonly T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = articleKeyOf(row);
    const g = groups.get(k);
    if (g) g.push(row);
    else groups.set(k, [row]);
  }
  return [...groups.values()].flat();
}

/** Columns that can be dragged in the size wise view (# and Product stay first, the remove button last). */
export type SizeGridMovableCol = "hsn" | "sizes" | "qty" | "mrp" | "rate" | "disc" | "gst" | "amount";
export const SIZE_GRID_MOVABLE_COLS: readonly SizeGridMovableCol[] = ["hsn", "sizes", "qty", "mrp", "rate", "disc", "gst", "amount"];

/**
 * Sale Bill "Simple" view: one row per article (product at one rate and MRP), its colours on
 * lines inside the row, each with size | qty boxes, like an old wholesale software's remark
 * ("BLACK- 2/1 3/1"). Built from the size wise rows, so grouping and totals are the same.
 */
export type SimpleBillColour = {
  key: string;
  /** Size wise row keys joined into this colour line (two product rows of one article and colour). */
  gridKeys: string[];
  color: string;
  /** Sizes this colour has, in size order. */
  sizes: Array<{ key: string; label: string; cell: SizeGridCell }>;
};

export type SimpleBillRow = {
  key: string;
  reactKey: string;
  productId: string;
  productName: string;
  hsnCode: string;
  salePrice: number;
  mrp: number;
  discountPercent: number | null;
  gstPercent: number | null;
  colours: SimpleBillColour[];
  totalQty: number;
  amount: number;
  lineIds: string[];
};

export function buildSimpleBill(lines: readonly SizeGridLine[]): { rows: SimpleBillRow[]; totals: SizeGrid["totals"] } {
  const grid = buildSizeGrid(lines);
  const sizeOrder = new Map(grid.columns.map((c, i) => [c.key, i]));
  const rows = new Map<string, SimpleBillRow>();
  for (const g of grid.rows) {
    // Tausif, 1 Jan 2027: one row per article (by name, so colours saved as separate products
    // join too), like the old software — a different MRP, rate, GST or Disc % still gets its own row.
    const key = [articleKeyOf(g), round2(g.salePrice), round2(g.mrp), g.gstPercent ?? "mix", g.discountPercent ?? "mix"].join("|");
    let row = rows.get(key);
    if (!row) {
      row = {
        key,
        reactKey: g.reactKey,
        productId: g.productId,
        productName: g.productName,
        hsnCode: g.hsnCode,
        salePrice: g.salePrice,
        mrp: g.mrp,
        discountPercent: g.discountPercent,
        gstPercent: g.gstPercent,
        colours: [],
        totalQty: 0,
        amount: 0,
        lineIds: [],
      };
      rows.set(key, row);
    } else if (!row.hsnCode && g.hsnCode) {
      row.hsnCode = g.hsnCode;
    }
    const colourKey = g.color.trim().toLowerCase();
    let colour = row.colours.find((c) => c.color.trim().toLowerCase() === colourKey);
    if (!colour) {
      colour = { key: g.key, gridKeys: [], color: g.color, sizes: [] };
      row.colours.push(colour);
    }
    colour.gridKeys.push(g.key);
    for (const c of grid.columns) {
      const cell = g.cells[c.key];
      if (!cell) continue;
      const have = colour.sizes.find((s) => s.key === c.key);
      if (have) have.cell = { qty: round2(have.cell.qty + cell.qty), lineIds: [...have.cell.lineIds, ...cell.lineIds] };
      else colour.sizes.push({ key: c.key, label: c.label, cell });
    }
    colour.sizes.sort((a, b) => (sizeOrder.get(a.key) ?? 0) - (sizeOrder.get(b.key) ?? 0));
    row.totalQty = round2(row.totalQty + g.totalQty);
    row.amount = round2(row.amount + g.amount);
    row.lineIds.push(...g.lineIds);
  }
  return { rows: [...rows.values()], totals: grid.totals };
}
