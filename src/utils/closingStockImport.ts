/**
 * Product Dashboard → Import Stock (closing stock file).
 *
 * It looked barcodes up only among the products on the page on screen (the dashboard shows
 * one page at a time), so most of a shop's file was skipped without a word, and the
 * template held only that page. It also needed the exact header "New Stock Qty". Now the
 * whole shop is read and the usual stock headers are accepted.
 */

export type ClosingStockVariant = {
  variant_id: string;
  barcode: string;
  product_name: string;
  size: string;
  current_qty: number;
};

export type ClosingStockPreviewRow = ClosingStockVariant & { new_qty: number };

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

const BARCODE_HEADERS = ["barcode", "barcodeno", "bcode", "barcodenumber", "itemcode", "sku", "ean"];
/** In order of preference: the template's "New Stock Qty" wins over "Current Stock Qty". */
const QTY_HEADERS = [
  "newstockqty", "newqty", "newstock", "closingstock", "closingqty", "physicalqty", "physicalstock",
  "actualqty", "actualstock", "livestock", "stockqty", "stock", "qty", "quantity", "balanceqty",
];

export function pickClosingStockColumns(headers: string[]): { barcode: string | null; qty: string | null } {
  const byNorm = new Map<string, string>();
  for (const h of headers) {
    const k = norm(String(h));
    if (k && !byNorm.has(k)) byNorm.set(k, h);
  }
  const first = (list: string[]) => {
    for (const k of list) {
      const h = byNorm.get(k);
      if (h !== undefined) return h;
    }
    return null;
  };
  return { barcode: first(BARCODE_HEADERS), qty: first(QTY_HEADERS) };
}

/**
 * Rows whose stock differs from the software's. A barcode on several rows is added up
 * (one size counted on two racks). Blank, negative or non-number quantities are left out.
 */
export function buildClosingStockPreview(
  rows: Record<string, unknown>[],
  byBarcode: Map<string, ClosingStockVariant>,
): { preview: ClosingStockPreviewRow[]; notFound: number; barcodeColumn: string | null; qtyColumn: string | null } {
  const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
  const { barcode: barcodeColumn, qty: qtyColumn } = pickClosingStockColumns(headers);
  if (!barcodeColumn || !qtyColumn) return { preview: [], notFound: 0, barcodeColumn, qtyColumn };

  const totals = new Map<string, { info: ClosingStockVariant; qty: number }>();
  let notFound = 0;
  for (const row of rows) {
    const barcode = String(row[barcodeColumn] ?? "").trim();
    const cell = String(row[qtyColumn] ?? "").trim();
    if (!barcode || cell === "") continue;
    const qty = Number(cell.replace(/,/g, ""));
    if (!Number.isFinite(qty) || qty < 0) continue;
    const info = byBarcode.get(barcode);
    if (!info) {
      notFound++;
      continue;
    }
    const prev = totals.get(barcode);
    totals.set(barcode, { info, qty: (prev?.qty ?? 0) + qty });
  }
  const preview: ClosingStockPreviewRow[] = [];
  for (const { info, qty } of totals.values()) {
    const newQty = Math.round(qty * 1000) / 1000;
    if (newQty === info.current_qty) continue;
    preview.push({ ...info, new_qty: newQty });
  }
  return { preview, notFound, barcodeColumn, qtyColumn };
}
