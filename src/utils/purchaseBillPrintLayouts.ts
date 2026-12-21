import {
  collectSizesOnBill,
  pivotSaleItemsBySize,
  pivotRowKey,
  resolveInvoiceSizeColumns,
  type InvoiceSizePivotLine,
} from "@/utils/invoiceSizePivot";

export type PurchaseBillPdfItemLayout = "standard" | "size-grid" | "barcode";

export type PurchaseBillPrintLine = {
  id: string;
  productName: string;
  brand?: string;
  color?: string;
  size?: string;
  barcode?: string;
  hsn?: string;
  qty: number;
  purPrice: number;
  gstPercent: number;
  lineTotal: number;
  /** Sale rate of the line, for the MARGIN ₹ / % columns. */
  salePrice?: number;
};

export type PurchaseBillPrintLineInput = {
  id: string;
  product_name?: string | null;
  brand?: string | null;
  color?: string | null;
  style?: string | null;
  product_style?: string | null;
  size?: string | null;
  barcode?: string | null;
  hsn_code?: string | null;
  qty?: number | null;
  pur_price?: number | null;
  sale_price?: number | null;
  gst_per?: number | null;
  line_total?: number | null;
};

const PURCHASE_BILL_PDF_LAYOUT_KEY = "purchase_bill_pdf_item_layout";

export function readPurchaseBillPdfItemLayout(orgId?: string | null): PurchaseBillPdfItemLayout {
  try {
    const raw = localStorage.getItem(`${PURCHASE_BILL_PDF_LAYOUT_KEY}:${orgId || "default"}`);
    if (raw === "size-grid" || raw === "barcode" || raw === "standard") return raw;
  } catch {
    /* ignore */
  }
  return "standard";
}

export function persistPurchaseBillPdfItemLayout(
  layout: PurchaseBillPdfItemLayout,
  orgId?: string | null,
): void {
  try {
    localStorage.setItem(`${PURCHASE_BILL_PDF_LAYOUT_KEY}:${orgId || "default"}`, layout);
  } catch {
    /* ignore */
  }
}

export function formatPurchaseBillProductSubtitle(item: PurchaseBillPrintLine): string {
  const parts = [item.brand, item.size, item.color].filter(Boolean);
  return parts.join(" / ");
}

export function mapPurchaseItemsToPrintLines(
  items: PurchaseBillPrintLineInput[],
): PurchaseBillPrintLine[] {
  return items.map((item) => ({
    id: item.id,
    productName: (item.product_name || "").trim() || "—",
    brand: item.brand?.trim() || undefined,
    color: item.color?.trim() || undefined,
    size: item.size?.trim() || undefined,
    barcode: item.barcode?.trim() || undefined,
    hsn: item.hsn_code?.trim() || undefined,
    qty: Number(item.qty) || 0,
    purPrice: Number(item.pur_price) || 0,
    gstPercent: Number(item.gst_per) || 0,
    lineTotal: Number(item.line_total) || 0,
    salePrice: Number(item.sale_price) || 0,
  }));
}

function toPivotLines(lines: PurchaseBillPrintLine[]): InvoiceSizePivotLine[] {
  return lines.map((line) => ({
    particulars: line.productName,
    color: line.color,
    brand: line.brand,
    hsn: line.hsn,
    gstPercent: line.gstPercent,
    rate: line.purPrice,
    size: line.size || "",
    qty: line.qty,
    total: line.lineTotal,
  }));
}

export function buildPurchaseBillSizeGrid(lines: PurchaseBillPrintLine[]) {
  const pivotLines = toPivotLines(lines);
  const columns = resolveInvoiceSizeColumns(pivotLines);
  const pivot = pivotSaleItemsBySize(pivotLines, columns);
  // Sale value per grid row (sizes can have different sale rates) for the margin columns.
  const saleValueByKey = new Map<string, number>();
  pivotLines.forEach((pl, i) => {
    const key = pivotRowKey(pl);
    saleValueByKey.set(key, (saleValueByKey.get(key) || 0) + (lines[i].salePrice || 0) * pl.qty);
  });
  const rows = pivot.rows.map((row) => ({
    ...row,
    saleRate: row.totalPairs > 0 ? (saleValueByKey.get(row.key) || 0) / row.totalPairs : 0,
  }));
  return { columns, ...pivot, rows };
}

/**
 * Per-piece margin on a saved purchase line (same as the Purchase Entry MARGIN columns):
 * sale rate − net purchase rate (pur rate after line DISC %). The saved line has no DISC %,
 * so the net rate is line total ÷ qty. % is on the sale rate.
 */
export function purchasePrintMargin(salePrice: number, netPurRate: number): { amount: number; percent: number } {
  const sale = Number(salePrice) || 0;
  const amount = Math.round((sale - (Number(netPurRate) || 0)) * 100) / 100;
  const percent = sale > 0 ? Math.round((amount / sale) * 10000) / 100 : 0;
  return { amount, percent };
}

/** Net purchase rate per piece of a print line: line total ÷ qty (pur rate when the qty is 0). */
export function purchasePrintNetRate(line: PurchaseBillPrintLine): number {
  if (line.qty > 0 && line.lineTotal > 0) {
    const net = line.lineTotal / line.qty;
    // Metre lines (line total = metres × rate) come out above the rate: keep the rate there.
    return net <= line.purPrice + 0.005 ? net : line.purPrice;
  }
  return line.purPrice;
}

/** GST on a line's amount (line total × GST %), rounded to paise. */
export function purchasePrintLineGst(lineTotal: number, gstPercent: number): number {
  return Math.round((Number(lineTotal) || 0) * (Number(gstPercent) || 0)) / 100;
}

/** Rate with GST added: net rate × (1 + GST %), rounded to paise. */
export function purchasePrintRateWithGst(netRate: number, gstPercent: number): number {
  return Math.round((Number(netRate) || 0) * (100 + (Number(gstPercent) || 0))) / 100;
}

const PURCHASE_BILL_PDF_GST_INCL_KEY = "purchase_bill_pdf_gst_inclusive";

export function readPurchaseBillPdfGstInclusive(orgId?: string | null): boolean {
  try {
    return localStorage.getItem(`${PURCHASE_BILL_PDF_GST_INCL_KEY}:${orgId || "default"}`) === "1";
  } catch {
    return false;
  }
}

export function persistPurchaseBillPdfGstInclusive(on: boolean, orgId?: string | null): void {
  try {
    localStorage.setItem(`${PURCHASE_BILL_PDF_GST_INCL_KEY}:${orgId || "default"}`, on ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function purchaseBillPrintSizeColumns(lines: PurchaseBillPrintLine[]): string[] {
  return collectSizesOnBill(toPivotLines(lines));
}
