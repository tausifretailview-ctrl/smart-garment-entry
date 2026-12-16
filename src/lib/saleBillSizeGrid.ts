/**
 * Sale Bill "Size wise" view (Nov 2026): the bill's lines as product × colour rows with one
 * quantity column per size, like the Wholesale Size-wise invoice. Shops billing many sizes of
 * one article check a bill faster this way than one barcode line per size.
 *
 * Settings → Sale → "Sale Bill lines view": Barcode wise (default) or Size wise; the bill can
 * switch between them at any time. Lines are not changed by the view.
 */
import { sizeMatrixKey, sortSizes } from "@/utils/sizeSort";

export type SaleBillLinesView = "barcode" | "size_grid";

export const SALE_BILL_LINES_VIEWS: ReadonlyArray<{ id: SaleBillLinesView; label: string }> = [
  { id: "barcode", label: "Barcode wise" },
  { id: "size_grid", label: "Size wise" },
];

/** sale_settings.sale_bill_lines_view; anything else is the default (barcode wise). */
export function readSaleBillLinesView(saleSettings: unknown): SaleBillLinesView {
  const v = (saleSettings as { sale_bill_lines_view?: unknown } | null)?.sale_bill_lines_view;
  return v === "size_grid" ? "size_grid" : "barcode";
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
    rows: [...rows.values()],
    totals,
  };
}

/** Columns that can be dragged in the size wise view (# and Product stay first, the remove button last). */
export type SizeGridMovableCol = "hsn" | "sizes" | "qty" | "mrp" | "rate" | "disc" | "gst" | "amount";
export const SIZE_GRID_MOVABLE_COLS: readonly SizeGridMovableCol[] = ["hsn", "sizes", "qty", "mrp", "rate", "disc", "gst", "amount"];
