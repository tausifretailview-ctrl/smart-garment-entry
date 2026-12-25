import React from "react";
import { numberToWords } from "@/lib/utils";
import { getBillLevelDiscountNotInLineTotals, normalizeGstTaxType } from "@/utils/gstRegisterUtils";
import { computeInvoiceGstLine, resolveInvoiceLineTaxMode } from "@/utils/invoiceGstRateSlabs";

/**
 * ARK Wholesale — size-wise A4 tax invoice.
 *
 * - One row per product + colour + price with sizes as "38/2, 40/3"; no Rate column.
 * - Line Amount is the taxable value (before GST), so the box under the items reads
 *   Sub Total − Discount + GST = Total Amount and always adds up to the bill total,
 *   on GST-inclusive bills too (the flat bill discount is shown on the taxable basis).
 * - Sheets are cut by estimated row height (long names / many sizes take more room),
 *   so a sheet never spills onto a second piece of paper.
 * - Print: A4 portrait with 6 mm printer margin; each sheet is 198 × 283 mm (like the
 *   Wholesale Size-wise A4 format), so nothing is cut on the right.
 */

interface ArkItem {
  particulars: string;
  color?: string;
  hsn?: string;
  size: string;
  qty: number;
  rate: number;
  mrp?: number;
  gstPercent?: number;
  gst_percent?: number;
  discountPercent?: number;
  total: number;
  itemNotes?: string;
}

export interface ArkGroupedLine {
  particulars: string;
  itemNotes?: string;
  color?: string;
  hsn?: string;
  mrp?: number;
  gstPercent: number;
  discountPercent: number;
  sizeQtyList: Array<{ size: string; qty: number }>;
  totalQty: number;
  /** Taxable value before the bill discount. */
  amount: number;
}

export interface ArkTotals {
  subTotal: number;
  discount: number;
  discountPercent: number;
  saleReturn: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  otherCharges: number;
  roundOff: number;
  total: number;
}

export interface ArkHsnRow {
  hsn: string;
  gstPercent: number;
  taxable: number;
  tax: number;
}

interface ArkWholesaleTemplateProps {
  businessName: string;
  address: string;
  mobile: string;
  gstNumber?: string;
  logoUrl?: string;
  invoiceNumber: string;
  invoiceDate: Date;
  customerName: string;
  customerAddress?: string;
  shippingAddress?: string;
  customerMobile?: string;
  customerGSTIN?: string;
  customerTransportDetails?: string;
  items: ArkItem[];
  subtotal: number;
  discount: number;
  saleReturnAdjust?: number;
  taxableAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  taxType?: string;
  otherCharges?: number;
  grandTotal: number;
  /** Sale Return printed in this invoice format: title shown instead of the invoice title. */
  creditNoteTitle?: string;
  bankDetails?: { bank_name?: string; account_number?: string; ifsc_code?: string };
  amountWithDecimal?: boolean;
  sizeDisplayFormat?: "size/qty" | "size×qty";
  colorScheme?: string;
  fontFamily?: string;
  qrCodeUrl?: string;
  upiId?: string;
  termsConditions?: string[];
  notes?: string;
  stampImageBase64?: string;
  stampSize?: "small" | "medium" | "large";
  [key: string]: any;
}

const colorSchemes: Record<string, { primary: string; light: string; soft: string }> = {
  blue: { primary: "#1e3a8a", light: "#e8eefb", soft: "#f5f8fe" },
  green: { primary: "#14532d", light: "#e3f3e8", soft: "#f4faf6" },
  purple: { primary: "#4c1d95", light: "#efe8fb", soft: "#f8f5fe" },
  red: { primary: "#991b1b", light: "#fbe9e9", soft: "#fef6f6" },
  orange: { primary: "#9a3412", light: "#fcefe4", soft: "#fef8f3" },
  teal: { primary: "#115e59", light: "#e0f2f0", soft: "#f3faf9" },
  black: { primary: "#111827", light: "#eceef2", soft: "#f7f8fa" },
};

const fontFamilyMap: Record<string, string> = {
  inter: "'Inter', 'Segoe UI', Arial, sans-serif",
  roboto: "'Roboto', 'Segoe UI', Arial, sans-serif",
  poppins: "'Poppins', 'Segoe UI', Arial, sans-serif",
};

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** Group lines and work out the taxable amounts + the totals box. Exported for tests. */
export function buildArkInvoice(opts: {
  items: ArkItem[];
  taxType?: string;
  discount: number;
  saleReturnAdjust?: number;
  taxableAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  otherCharges?: number;
  grandTotal: number;
}): { lines: ArkGroupedLine[]; totals: ArkTotals; totalQty: number; hsnRows: ArkHsnRow[]; interState: boolean } {
  const gstOf = (i: ArkItem) => Number(i.gstPercent ?? i.gst_percent ?? 0) || 0;
  const taxType = normalizeGstTaxType(opts.taxType);
  const saleReturn = Math.max(0, Number(opts.saleReturnAdjust || 0));
  const otherCharges = Number(opts.otherCharges || 0);
  const grandTotal = Number(opts.grandTotal || 0);
  const propCgst = Number(opts.cgstAmount || 0);
  const propSgst = Number(opts.sgstAmount || 0);
  const propIgst = Number(opts.igstAmount || 0);
  const interState = propIgst > 0 && propCgst + propSgst <= 0;
  const mode = resolveInvoiceLineTaxMode({
    taxType,
    items: opts.items.map((i) => ({ total: i.total, gstPercent: gstOf(i) })),
    grandTotal,
    saleReturnAdjust: saleReturn,
    discount: opts.discount,
  });

  const map = new Map<string, ArkGroupedLine>();
  const perItem: Array<{ taxable: number; g: number; hsn: string }> = [];
  let subTotal = 0;
  let gross = 0;
  for (const item of opts.items) {
    const g = mode === "no_gst" ? 0 : gstOf(item);
    const calc = computeInvoiceGstLine({ total: item.total, gstPercent: g, qty: item.qty }, mode);
    subTotal += calc.taxable;
    gross += calc.amount;
    perItem.push({ taxable: calc.taxable, g, hsn: String(item.hsn ?? "").trim() || "-" });
    const disc = Number(item.discountPercent || 0) || 0;
    const key = `${item.particulars}|${item.color || ""}|${item.rate}|${g}|${disc}`;
    let line = map.get(key);
    if (!line) {
      line = {
        particulars: item.particulars,
        itemNotes: item.itemNotes,
        color: item.color,
        hsn: item.hsn,
        mrp: item.mrp,
        gstPercent: g,
        discountPercent: disc,
        sizeQtyList: [],
        totalQty: 0,
        amount: 0,
      };
      map.set(key, line);
    }
    if (item.itemNotes && !line.itemNotes) line.itemNotes = item.itemNotes;
    const size = String(item.size ?? "").trim();
    const existing = line.sizeQtyList.find((s) => s.size === size);
    if (existing) existing.qty += item.qty;
    else line.sizeQtyList.push({ size, qty: item.qty });
    line.totalQty += item.qty;
    line.amount += calc.taxable;
  }

  let discount = 0;
  let srShown = 0;
  let taxable = subTotal;
  let gst = 0;

  if (mode === "inclusive" && taxType === "inclusive" && gross > 0) {
    // GST-inclusive bill: the flat discount comes off the GST-inclusive lines. The net
    // after discount and S/R carries GST in the same share as the lines, so split it back.
    const billDisc = getBillLevelDiscountNotInLineTotals(
      opts.items.map((i) => ({ qty: i.qty, rate: i.rate, total: i.total })),
      opts.discount,
    );
    let netBeforeSr = Math.max(0, gross - billDisc);
    let net = Math.max(0, netBeforeSr - saleReturn);
    // Discount saved another way (it doesn't explain the bill total): go by the total.
    if (Math.abs(grandTotal - otherCharges - net) > 1) {
      net = Math.max(0, grandTotal - otherCharges);
      netBeforeSr = net + saleReturn;
    }
    const taxableBeforeSr = subTotal * (netBeforeSr / gross);
    taxable = subTotal * (net / gross);
    discount = subTotal - taxableBeforeSr;
    srShown = taxableBeforeSr - taxable;
    gst = net - taxable;
  } else {
    gst = propCgst + propSgst + propIgst;
    const gstShare = gross > 0 ? subTotal / gross : 1;
    const srTaxable = saleReturn * gstShare;
    if (opts.taxableAmount != null && Number.isFinite(opts.taxableAmount)) {
      const reduction = Math.max(0, subTotal - Number(opts.taxableAmount));
      srShown = Math.min(reduction, srTaxable);
      discount = Math.max(0, reduction - srShown);
    } else {
      discount = Math.max(0, Number(opts.discount || 0));
      srShown = srTaxable;
    }
    taxable = subTotal - discount - srShown;
  }

  discount = round2(discount);
  srShown = round2(srShown);
  if (discount < 0.01) discount = 0;
  if (srShown < 0.01) srShown = 0;
  gst = round2(gst);
  const half = round2(gst / 2);
  const cgst = interState ? 0 : half;
  const sgst = interState ? 0 : round2(gst - half);
  const igst = interState ? gst : 0;

  const beforeRound = round2(subTotal) - discount - srShown + gst + otherCharges;
  let roundOff = round2(grandTotal - beforeRound);
  if (Math.abs(roundOff) < 0.01) roundOff = 0;

  // HSN summary: same taxable / GST as the totals box.
  const taxScale = subTotal > 0 ? taxable / subTotal : 0;
  const rawTax = perItem.reduce((s, p) => s + p.taxable * taxScale * (p.g / 100), 0);
  const gstScale = rawTax > 0 ? gst / rawTax : 0;
  const hsnMap = new Map<string, ArkHsnRow>();
  for (const p of perItem) {
    if (p.g <= 0) continue;
    const key = `${p.hsn}|${p.g}`;
    const row = hsnMap.get(key) || { hsn: p.hsn, gstPercent: p.g, taxable: 0, tax: 0 };
    row.taxable += p.taxable * taxScale;
    row.tax += p.taxable * taxScale * (p.g / 100) * gstScale;
    hsnMap.set(key, row);
  }

  const totals: ArkTotals = {
    subTotal: round2(subTotal),
    discount,
    discountPercent: subTotal > 0 ? (discount / subTotal) * 100 : 0,
    saleReturn: srShown,
    taxable: round2(round2(subTotal) - discount - srShown),
    cgst,
    sgst,
    igst,
    otherCharges,
    roundOff,
    total: grandTotal,
  };
  const totalQty = opts.items.reduce((s, i) => s + (Number(i.qty) || 0), 0);
  return {
    lines: Array.from(map.values()),
    totals,
    totalQty,
    hsnRows: Array.from(hsnMap.values()).map((r) => ({ ...r, taxable: round2(r.taxable), tax: round2(r.tax) })),
    interState,
  };
}

// ---------- sheet layout (mm), measured in Chrome print ----------
/** Inside of the sheet frame: A4 297 mm − 2 × 6 mm printer margin (283), less slack. */
export const ARK_FRAME_MM = 281;
const TABLE_HEAD_MM = 7; // measured 6.5
const TOTAL_ROW_MM = 7; // measured 6.6
const PAGE_STRIP_MM = 5.5; // measured 5
/** Words, totals box, bank, signatory (measured ~31); terms and HSN rows are added on top. */
const SUMMARY_BASE_MM = 34;
const TERM_LINE_MM = 3.8;
const HSN_ROW_MM = 4.3;
/** Characters per line in the PARTICULARS (bold 9.5pt, ~67 mm) / SIZE (9pt, ~46 mm) columns. */
const NAME_CHARS = 30;
const SIZE_CHARS = 22;

/** Shop block + bill-to / invoice block (measured 43 mm, 50 with ship-to and transport). */
export function arkHeaderMm(opts: { addressChars?: number; shipLines?: number; transport?: boolean }): number {
  const addrExtra = (opts.addressChars || 0) > 170 ? 3.5 : 0;
  const shipExtra = Math.max(0, (opts.shipLines || 0) - 2) * 3.6;
  return 44 + addrExtra + shipExtra + (opts.transport ? 4 : 0);
}

export function estimateArkRowMm(line: ArkGroupedLine, sizeText: string): number {
  const nameLines = Math.max(1, Math.ceil(String(line.particulars || "").length / NAME_CHARS));
  const nameMm =
    nameLines * 4.3 + (line.color ? 3.7 : 0) + (line.itemNotes ? Math.ceil(line.itemNotes.length / 34) * 3.7 : 0);
  const sizeMm = Math.max(1, Math.ceil(sizeText.length / SIZE_CHARS)) * 4.1;
  return 3 + Math.max(nameMm, sizeMm);
}

export function arkSummaryMm(hsnRows: number, termLines = 2): number {
  const hsnMm = hsnRows > 0 ? 5 + (hsnRows + 1 + (hsnRows > 1 ? 1 : 0)) * HSN_ROW_MM : 0;
  return SUMMARY_BASE_MM + Math.max(2, termLines) * TERM_LINE_MM + hsnMm;
}

/**
 * Cut lines into sheets by height. Every sheet but the last is filled; the last also
 * holds the totals box. Exported for tests.
 */
export function paginateArkByHeight<T>(rows: T[], rowMm: (r: T) => number, summaryMm: number, headerMm = 44): T[][] {
  const itemRoom = ARK_FRAME_MM - headerMm - TABLE_HEAD_MM - PAGE_STRIP_MM;
  const lastRoom = itemRoom - TOTAL_ROW_MM - summaryMm;
  if (rows.length === 0) return [[]];
  const heights = rows.map(rowMm);
  const pages: T[][] = [];
  let i = 0;
  while (i < rows.length) {
    let restMm = 0;
    for (let j = i; j < rows.length; j++) restMm += heights[j];
    if (restMm <= lastRoom) {
      pages.push(rows.slice(i));
      break;
    }
    let end = i;
    let used = 0;
    while (end < rows.length && (end === i || used + heights[end] <= itemRoom)) {
      used += heights[end];
      end++;
    }
    // Fill this sheet; keep at least one row for the sheet with the totals.
    if (end >= rows.length && end - i > 1) end--;
    pages.push(rows.slice(i, end));
    i = end;
  }
  return pages;
}

export const ArkWholesaleTemplate: React.FC<ArkWholesaleTemplateProps> = ({
  businessName,
  address,
  mobile,
  gstNumber,
  logoUrl,
  invoiceNumber,
  invoiceDate,
  customerName,
  customerAddress,
  shippingAddress,
  customerMobile,
  customerGSTIN,
  customerTransportDetails,
  items,
  discount,
  saleReturnAdjust = 0,
  taxableAmount,
  cgstAmount = 0,
  sgstAmount = 0,
  igstAmount = 0,
  taxType,
  otherCharges = 0,
  grandTotal,
  creditNoteTitle,
  bankDetails,
  amountWithDecimal = true,
  sizeDisplayFormat = "size/qty",
  colorScheme = "blue",
  fontFamily = "inter",
  qrCodeUrl,
  upiId,
  termsConditions,
  notes,
  stampImageBase64,
  stampSize = "medium",
}) => {
  const colors = colorSchemes[colorScheme] || colorSchemes.blue;
  const font = fontFamilyMap[fontFamily] || fontFamilyMap.inter;
  const displayNote = notes && notes.trim() && !/^\d+$/.test(notes.trim()) ? notes.trim() : "";
  const ink = "#0f172a";
  const frameLine = "1.2px solid #334155";
  const line = "1px solid #94a3b8";
  const exact = { WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" } as React.CSSProperties;

  const money = (n: number) =>
    (Number(n) || 0).toLocaleString("en-IN", {
      minimumFractionDigits: amountWithDecimal ? 2 : 0,
      maximumFractionDigits: 2,
    });
  const money2 = (n: number) =>
    (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  /** MRP: whole rupees print without ".00". */
  const mrpText = (n: number) =>
    (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const pct = (n: number) => `${Number((Number(n) || 0).toFixed(2))}`;

  const { lines, totals, totalQty, hsnRows, interState } = buildArkInvoice({
    items,
    taxType,
    discount,
    saleReturnAdjust,
    taxableAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    otherCharges,
    grandTotal,
  });

  const showHsn = lines.some((l) => String(l.hsn ?? "").trim());
  const showMrp = lines.some((l) => Number(l.mrp) > 0);
  const showDisc = lines.some((l) => l.discountPercent > 0);
  const showGst = lines.some((l) => l.gstPercent > 0);
  const sep = sizeDisplayFormat === "size×qty" ? "×" : "/";
  const sizeText = (list: ArkGroupedLine["sizeQtyList"]) =>
    list.map((s) => (s.size ? `${s.size}${sep}${s.qty}` : `${s.qty}`)).join(", ");

  const pages = paginateArkByHeight(
    lines,
    (l) => estimateArkRowMm(l, sizeText(l.sizeQtyList)),
    arkSummaryMm(hsnRows.length, (termsConditions?.length || 2) + (displayNote ? 1 : 0)),
    arkHeaderMm({
      addressChars: String(address || "").length,
      shipLines: shippingAddress?.trim() ? shippingAddress.trim().split("\n").length : 0,
      transport: Boolean(customerTransportDetails),
    }),
  );
  const totalPages = pages.length;

  // Text sizes (pt) — readable on paper; numbers never wrap.
  const cell: React.CSSProperties = {
    borderLeft: line,
    borderRight: line,
    borderBottom: "1px solid #cbd5e1",
    padding: "4px 5px",
    fontSize: "9.5pt",
    lineHeight: "1.3",
    verticalAlign: "middle",
    color: ink,
  };
  const num: React.CSSProperties = { ...cell, textAlign: "right", whiteSpace: "nowrap", width: "1%", fontVariantNumeric: "tabular-nums" };
  const mid: React.CSSProperties = { ...cell, textAlign: "center", whiteSpace: "nowrap", width: "1%" };
  const head: React.CSSProperties = {
    ...cell,
    ...exact,
    background: colors.primary,
    borderBottom: "none",
    borderLeft: "1px solid rgba(255,255,255,0.35)",
    borderRight: "1px solid rgba(255,255,255,0.35)",
    color: "#fff",
    fontWeight: 700,
    fontSize: "8.5pt",
    letterSpacing: "0.4px",
    textAlign: "center",
    whiteSpace: "nowrap",
    padding: "5px 5px",
  };

  const columns: Array<{ key: string; label: string; style: React.CSSProperties; width?: string }> = [
    { key: "sr", label: "SR", style: mid },
    { key: "particulars", label: "PARTICULARS", style: cell, width: "34%" },
    ...(showHsn ? [{ key: "hsn", label: "HSN", style: { ...mid, fontSize: "8.5pt" } }] : []),
    { key: "sizes", label: "SIZE / QTY", style: { ...cell, fontSize: "9pt" }, width: "auto" },
    { key: "qty", label: "QTY", style: { ...mid, fontWeight: 700 } },
    ...(showMrp ? [{ key: "mrp", label: "MRP", style: num }] : []),
    ...(showDisc ? [{ key: "disc", label: "DISC%", style: mid }] : []),
    ...(showGst ? [{ key: "gst", label: "GST%", style: mid }] : []),
    { key: "amount", label: "AMOUNT", style: { ...num, fontWeight: 700 } },
  ];
  const qtyIndex = columns.findIndex((c) => c.key === "qty");

  const renderCell = (key: string, l: ArkGroupedLine, sr: number) => {
    switch (key) {
      case "sr":
        return sr;
      case "particulars":
        return (
          <>
            <div style={{ fontWeight: 700 }}>{l.particulars}</div>
            {l.color ? (
              <div style={{ fontSize: "8pt", color: "#475569", textTransform: "uppercase", letterSpacing: "0.2px" }}>{l.color}</div>
            ) : null}
            {l.itemNotes ? <div style={{ fontSize: "8pt", color: "#64748b", fontStyle: "italic" }}>{l.itemNotes}</div> : null}
          </>
        );
      case "hsn":
        return l.hsn || "-";
      case "sizes":
        return sizeText(l.sizeQtyList);
      case "qty":
        return l.totalQty;
      case "mrp":
        return Number(l.mrp) > 0 ? mrpText(Number(l.mrp)) : "-";
      case "disc":
        return l.discountPercent > 0 ? `${pct(l.discountPercent)}%` : "-";
      case "gst":
        return `${pct(l.gstPercent)}%`;
      case "amount":
        return money(l.amount);
      default:
        return null;
    }
  };

  const title = creditNoteTitle || (grandTotal < 0 ? "CREDIT NOTE" : "TAX INVOICE");
  const label: React.CSSProperties = { fontSize: "7.5pt", fontWeight: 700, color: colors.primary, letterSpacing: "0.5px" };

  const renderHeader = () => (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "7px 10px", borderBottom: frameLine }}>
        <div style={{ width: "24mm", height: "17mm", display: "flex", alignItems: "center", justifyContent: "flex-start", flexShrink: 0 }}>
          {logoUrl ? <img src={logoUrl} alt="Logo" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} /> : null}
        </div>
        <div style={{ flex: 1, textAlign: "center", minWidth: 0 }}>
          <div style={{ fontSize: "19pt", fontWeight: 800, color: colors.primary, lineHeight: 1.1, letterSpacing: "0.5px" }}>{businessName}</div>
          {address ? <div style={{ fontSize: "8.5pt", marginTop: "2px", lineHeight: 1.3, color: "#334155" }}>{address}</div> : null}
          <div style={{ fontSize: "9pt", fontWeight: 700, marginTop: "2px" }}>
            {gstNumber ? `GSTIN: ${gstNumber}` : ""}
            {gstNumber && mobile ? "   |   " : ""}
            {mobile ? `Mob: ${mobile}` : ""}
          </div>
        </div>
        <div style={{ width: "24mm", display: "flex", justifyContent: "flex-end", flexShrink: 0 }}>
          <div
            data-testid="ark-title"
            style={{
              ...exact,
              background: colors.primary,
              color: "#fff",
              fontSize: "9.5pt",
              fontWeight: 800,
              letterSpacing: "0.6px",
              padding: "4px 7px",
              borderRadius: "3px",
              whiteSpace: "nowrap",
            }}
          >
            {title}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "stretch", borderBottom: frameLine }}>
        <div style={{ flex: 1, padding: "5px 8px", borderRight: line, minWidth: 0 }}>
          <div style={label}>BILL TO</div>
          <div style={{ fontSize: "11pt", fontWeight: 800, lineHeight: 1.25 }}>{customerName}</div>
          {customerAddress ? <div style={{ fontSize: "8.5pt", lineHeight: 1.3, color: "#334155" }}>{customerAddress}</div> : null}
          {customerMobile || customerGSTIN ? (
            <div style={{ fontSize: "8.5pt", display: "flex", flexWrap: "wrap", columnGap: "12px" }}>
              {customerMobile ? <span>Mob: {customerMobile}</span> : null}
              {customerGSTIN ? <span style={{ fontWeight: 700 }}>GSTIN: {customerGSTIN}</span> : null}
            </div>
          ) : null}
          {customerTransportDetails ? <div style={{ fontSize: "8pt" }}>Transport: {customerTransportDetails}</div> : null}
        </div>
        {shippingAddress?.trim() ? (
          <div style={{ flex: 1, padding: "5px 8px", borderRight: line, minWidth: 0 }}>
            <div style={label}>SHIP TO</div>
            <div style={{ fontSize: "11pt", fontWeight: 800, lineHeight: 1.25 }}>{customerName}</div>
            <div style={{ fontSize: "8.5pt", lineHeight: 1.3, whiteSpace: "pre-line", color: "#334155" }}>{shippingAddress.trim()}</div>
          </div>
        ) : null}
        <div
          style={{
            ...exact,
            width: "58mm",
            flexShrink: 0,
            padding: "5px 8px",
            background: colors.soft,
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: "3px",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "9pt" }}>
            <span style={{ color: "#475569" }}>Invoice No</span>
            <span style={{ fontWeight: 800, fontSize: "10pt", color: colors.primary, whiteSpace: "nowrap" }}>{invoiceNumber}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "9pt" }}>
            <span style={{ color: "#475569" }}>Date</span>
            <span style={{ fontWeight: 700, fontSize: "10pt", whiteSpace: "nowrap" }}>{invoiceDate.toLocaleDateString("en-IN")}</span>
          </div>
        </div>
      </div>
    </>
  );

  const edge = (ci: number, s: React.CSSProperties): React.CSSProperties => ({
    ...s,
    borderLeft: ci === 0 ? "none" : s.borderLeft,
    borderRight: ci === columns.length - 1 ? "none" : s.borderRight,
  });

  const renderTable = (pageLines: ArkGroupedLine[], start: number, isLast: boolean) => (
    <table className="ark-items" style={{ width: "100%", borderCollapse: "collapse", tableLayout: "auto" }}>
      <thead>
        <tr>
          {columns.map((c, ci) => (
            <th key={c.key} style={edge(ci, { ...head, width: c.width ?? "1%" })}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {pageLines.map((l, i) => (
          <tr key={i} data-testid="ark-line">
            {columns.map((c, ci) => (
              <td
                key={c.key}
                style={edge(ci, {
                  ...c.style,
                  ...(i % 2 === 1 ? { ...exact, background: colors.soft } : {}),
                  width: c.width ?? c.style.width,
                  backgroundClip: "padding-box",
                })}
              >
                {renderCell(c.key, l, start + i + 1)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {isLast && (
        <tfoot>
          <tr>
            <td
              colSpan={qtyIndex}
              style={edge(0, { ...cell, ...exact, background: colors.light, borderTop: frameLine, borderBottom: "none", textAlign: "right", fontWeight: 800, letterSpacing: "0.4px" })}
            >
              TOTAL
            </td>
            <td style={{ ...mid, ...exact, background: colors.light, borderTop: frameLine, borderBottom: "none", fontWeight: 800 }}>{totalQty}</td>
            {columns.length - qtyIndex - 2 > 0 ? (
              <td colSpan={columns.length - qtyIndex - 2} style={{ ...cell, ...exact, background: colors.light, borderTop: frameLine, borderBottom: "none" }} />
            ) : null}
            <td style={edge(columns.length - 1, { ...num, ...exact, background: colors.light, borderTop: frameLine, borderBottom: "none", fontWeight: 800 })}>
              {money(totals.subTotal)}
            </td>
          </tr>
        </tfoot>
      )}
    </table>
  );

  const renderHsn = () => {
    if (!hsnRows.length) return null;
    const c: React.CSSProperties = { border: "1px solid #cbd5e1", padding: "1.5px 4px", fontSize: "7.5pt", textAlign: "right", whiteSpace: "nowrap" };
    const h: React.CSSProperties = { ...c, ...exact, textAlign: "center", fontWeight: 700, background: colors.light };
    const sum = hsnRows.reduce((s, r) => ({ taxable: s.taxable + r.taxable, tax: s.tax + r.tax }), { taxable: 0, tax: 0 });
    return (
      <div style={{ marginTop: "5px" }}>
        <div style={{ ...label, marginBottom: "2px" }}>TAX SUMMARY</div>
        <table data-testid="ark-hsn" style={{ borderCollapse: "collapse", fontVariantNumeric: "tabular-nums" }}>
          <tbody>
            <tr>
              <td style={h}>HSN/SAC</td>
              <td style={h}>Taxable</td>
              {interState ? (
                <td style={h}>IGST</td>
              ) : (
                <>
                  <td style={h}>CGST</td>
                  <td style={h}>SGST</td>
                </>
              )}
              <td style={h}>Total Tax</td>
            </tr>
            {hsnRows.map((r) => (
              <tr key={`${r.hsn}|${r.gstPercent}`}>
                <td style={{ ...c, textAlign: "center" }}>{r.hsn}</td>
                <td style={c}>{money2(r.taxable)}</td>
                {interState ? (
                  <td style={c}>
                    {money2(r.tax)} ({pct(r.gstPercent)}%)
                  </td>
                ) : (
                  <>
                    <td style={c}>
                      {money2(r.tax / 2)} ({pct(r.gstPercent / 2)}%)
                    </td>
                    <td style={c}>
                      {money2(r.tax / 2)} ({pct(r.gstPercent / 2)}%)
                    </td>
                  </>
                )}
                <td style={c}>{money2(r.tax)}</td>
              </tr>
            ))}
            {hsnRows.length > 1 ? (
              <tr style={{ fontWeight: 700 }}>
                <td style={{ ...c, textAlign: "center" }}>Total</td>
                <td style={c}>{money2(sum.taxable)}</td>
                {interState ? (
                  <td style={c}>{money2(sum.tax)}</td>
                ) : (
                  <>
                    <td style={c}>{money2(sum.tax / 2)}</td>
                    <td style={c}>{money2(sum.tax / 2)}</td>
                  </>
                )}
                <td style={c}>{money2(sum.tax)}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    );
  };

  const sumRow = (text: string, value: string, testId?: string, strong = false) => (
    <tr data-testid={testId}>
      <td style={{ padding: "2.5px 6px 2.5px 8px", whiteSpace: "nowrap", color: strong ? ink : "#334155", fontWeight: strong ? 700 : 500 }}>{text}</td>
      <td style={{ padding: "2.5px 8px 2.5px 0", textAlign: "right", whiteSpace: "nowrap", fontWeight: strong ? 700 : 600 }}>{value}</td>
    </tr>
  );

  const renderSummary = () => (
    <div style={{ breakInside: "avoid", pageBreakInside: "avoid" }}>
      <div style={{ display: "flex" }}>
        <div style={{ flex: 1, padding: "6px 8px", borderRight: line, minWidth: 0 }}>
          <div style={label}>AMOUNT IN WORDS</div>
          <div style={{ fontSize: "9pt", fontStyle: "italic", fontWeight: 600 }}>{numberToWords(grandTotal)}</div>
          {renderHsn()}
          {bankDetails && (bankDetails.bank_name || bankDetails.account_number) ? (
            <div style={{ marginTop: "5px", fontSize: "8.5pt", lineHeight: 1.35 }}>
              <div style={label}>BANK DETAILS</div>
              <div>
                {[
                  bankDetails.bank_name,
                  bankDetails.account_number ? `A/C: ${bankDetails.account_number}` : "",
                  bankDetails.ifsc_code ? `IFSC: ${bankDetails.ifsc_code}` : "",
                ]
                  .filter(Boolean)
                  .join("  |  ")}
              </div>
            </div>
          ) : null}
        </div>
        {qrCodeUrl ? (
          <div
            style={{
              width: "28mm",
              padding: "5px",
              borderRight: line,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <img src={qrCodeUrl} alt="UPI QR" style={{ width: "22mm", height: "22mm" }} />
            <div style={{ fontSize: "7pt", marginTop: "2px" }}>Scan to Pay</div>
            {upiId ? <div style={{ fontSize: "6pt", color: "#64748b", wordBreak: "break-all", textAlign: "center" }}>{upiId}</div> : null}
          </div>
        ) : null}
        <div style={{ width: "76mm", flexShrink: 0, boxSizing: "border-box", display: "flex", flexDirection: "column" }}>
          <table data-testid="ark-totals" style={{ width: "100%", borderCollapse: "collapse", fontSize: "9.5pt", fontVariantNumeric: "tabular-nums", margin: "4px 0" }}>
            <tbody>
              {sumRow("Sub Total", money(totals.subTotal), "ark-subtotal", true)}
              {totals.discount > 0 &&
                sumRow(
                  totals.discountPercent >= 0.01 ? `Less: Discount (${pct(totals.discountPercent)}%)` : "Less: Discount",
                  `- ${money(totals.discount)}`,
                  "ark-discount",
                )}
              {totals.saleReturn > 0 && sumRow("Less: S/R Adjust", `- ${money(totals.saleReturn)}`, "ark-sr")}
              {(totals.discount > 0 || totals.saleReturn > 0) && sumRow("Taxable Amount", money(totals.taxable), "ark-taxable", true)}
              {totals.cgst > 0 && sumRow("Add: CGST", money(totals.cgst), "ark-cgst")}
              {totals.sgst > 0 && sumRow("Add: SGST", money(totals.sgst), "ark-sgst")}
              {totals.igst > 0 && sumRow("Add: IGST", money(totals.igst), "ark-igst")}
              {totals.otherCharges > 0.005 && sumRow("Add: Charges", money(totals.otherCharges), "ark-charges")}
              {totals.roundOff !== 0 &&
                sumRow("Round Off", `${totals.roundOff > 0 ? "+ " : "- "}${money2(Math.abs(totals.roundOff))}`, "ark-roundoff")}
            </tbody>
          </table>
          <div style={{ flex: 1 }} />
          <div
            data-testid="ark-total"
            style={{
              ...exact,
              background: colors.primary,
              color: "#fff",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "6px 8px",
              fontWeight: 800,
            }}
          >
            <span style={{ fontSize: "10pt", letterSpacing: "0.6px", whiteSpace: "nowrap" }}>TOTAL AMOUNT</span>
            <span style={{ fontSize: "12.5pt", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>₹ {money(totals.total)}</span>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", padding: "6px 8px", borderTop: line, gap: "12px" }}>
        <div style={{ fontSize: "7.5pt", lineHeight: 1.4, color: "#334155" }}>
          <strong style={{ color: ink }}>Terms &amp; Conditions</strong>
          {(termsConditions && termsConditions.length > 0
            ? termsConditions
            : ["Goods once sold will not be taken back.", "Subject to local jurisdiction."]
          ).map((t, i) => (
            <div key={i}>
              {i + 1}. {t}
            </div>
          ))}
          {displayNote ? (
            <div>
              <strong>Note:</strong> {displayNote}
            </div>
          ) : null}
        </div>
        <div style={{ textAlign: "center", width: "60mm", flexShrink: 0 }}>
          <div style={{ fontSize: "8.5pt", marginBottom: stampImageBase64 ? "3px" : "22px" }}>
            For <strong>{businessName}</strong>
          </div>
          {stampImageBase64 ? (
            <img
              src={stampImageBase64}
              alt="Stamp"
              style={{
                width: stampSize === "small" ? "70px" : stampSize === "large" ? "140px" : "105px",
                maxHeight: "64px",
                objectFit: "contain",
                margin: "1px auto",
              }}
            />
          ) : null}
          <div style={{ borderTop: "1px solid #0f172a", fontSize: "8pt", paddingTop: "2px" }}>Authorised Signatory</div>
        </div>
      </div>
    </div>
  );

  const renderPage = (pageLines: ArkGroupedLine[], pageIndex: number) => {
    const isLast = pageIndex === totalPages - 1;
    const start = pages.slice(0, pageIndex).reduce((s, p) => s + p.length, 0);
    return (
      <React.Fragment key={pageIndex}>
        {pageIndex > 0 ? <div className="ark-gap" style={{ height: "6mm", background: "#e5e7eb" }} /> : null}
        <div
          className="invoice-page modern-wholesale-page ark-wholesale-page"
          data-testid="ark-page"
          style={{
            width: "210mm",
            minHeight: "297mm",
            margin: "0 auto",
            padding: "6mm",
            fontFamily: font,
            color: ink,
            backgroundColor: "#fff",
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div
            className="ark-frame"
            style={{ border: frameLine, flex: 1, minHeight: "283mm", boxSizing: "border-box", display: "flex", flexDirection: "column" }}
          >
            {renderHeader()}
            {renderTable(pageLines, start, isLast)}
            <div style={{ flex: 1 }} />
            {isLast ? <div style={{ borderTop: frameLine }}>{renderSummary()}</div> : null}
            <div
              style={{
                ...exact,
                display: "flex",
                justifyContent: "space-between",
                padding: "3px 8px",
                fontSize: "7.5pt",
                color: "#475569",
                borderTop: line,
                background: colors.soft,
              }}
            >
              <span style={{ fontStyle: "italic" }}>
                {isLast ? `Invoice ${invoiceNumber}` : `Invoice ${invoiceNumber} · continued on next page`}
              </span>
              <span style={{ fontWeight: 700 }}>
                Page {pageIndex + 1} of {totalPages}
              </span>
            </div>
          </div>
        </div>
      </React.Fragment>
    );
  };

  return (
    <div className="ark-wholesale-invoice-root">
      <style>
        {`
          @page { size: A4 portrait; margin: 6mm; }
          .ark-wholesale-page table.ark-items td, .ark-wholesale-page table.ark-items th { box-sizing: border-box; }
          @media print {
            .ark-wholesale-invoice-root { width: 198mm !important; margin: 0 !important; padding: 0 !important; }
            .ark-wholesale-page {
              width: 198mm !important; min-height: 0 !important; height: auto !important;
              padding: 0 !important; margin: 0 !important; box-shadow: none !important;
              page-break-after: auto !important; break-after: auto !important;
              page-break-inside: avoid; break-inside: avoid;
            }
            .ark-wholesale-page .ark-frame { min-height: 283mm !important; }
            .ark-gap + .ark-wholesale-page { break-before: page; page-break-before: always; }
            .ark-gap { display: none !important; }
            .ark-wholesale-page th { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; background: ${colors.primary} !important; color: #fff !important; }
          }
        `}
      </style>
      {pages.map((p, i) => renderPage(p, i))}
    </div>
  );
};

export default ArkWholesaleTemplate;
