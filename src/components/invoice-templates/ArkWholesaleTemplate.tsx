import React from "react";
import { numberToWords } from "@/lib/utils";
import { buildHsnTaxSummary } from "@/utils/hsnTaxSummary";
import { normalizeGstTaxType } from "@/utils/gstRegisterUtils";
import { computeInvoiceGstLine, resolveInvoiceLineTaxMode } from "@/utils/invoiceGstRateSlabs";

/**
 * ARK Wholesale — size-wise A4 tax invoice (based on Modern Wholesale).
 *
 * - Lines are grouped per product + colour + rate with sizes as "38/2, 40/3".
 * - Line Amount is the taxable value (before GST), so the box under the items reads
 *   Sub Total − Discount + GST = Total Amount and always adds up to the bill total.
 * - Column widths follow their content (auto table layout, numbers never wrap).
 * - A4 portrait only.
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
  rate: number;
  mrp?: number;
  gstPercent: number;
  discountPercent: number;
  sizeQtyList: Array<{ size: string; qty: number }>;
  totalQty: number;
  amount: number;
}

export interface ArkTotals {
  subTotal: number;
  discount: number;
  discountPercent: number;
  saleReturn: number;
  cgst: number;
  sgst: number;
  igst: number;
  otherCharges: number;
  roundOff: number;
  total: number;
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

const colorSchemes: Record<string, { primary: string; light: string; gradient: string }> = {
  blue: { primary: "#1e40af", light: "#dbeafe", gradient: "linear-gradient(135deg, #1e40af, #3b82f6)" },
  green: { primary: "#15803d", light: "#dcfce7", gradient: "linear-gradient(135deg, #15803d, #22c55e)" },
  purple: { primary: "#7c3aed", light: "#f3e8ff", gradient: "linear-gradient(135deg, #7c3aed, #a78bfa)" },
  red: { primary: "#dc2626", light: "#fee2e2", gradient: "linear-gradient(135deg, #dc2626, #f87171)" },
  orange: { primary: "#ea580c", light: "#ffedd5", gradient: "linear-gradient(135deg, #ea580c, #fb923c)" },
  teal: { primary: "#0d9488", light: "#ccfbf1", gradient: "linear-gradient(135deg, #0d9488, #2dd4bf)" },
  black: { primary: "#111827", light: "#f3f4f6", gradient: "linear-gradient(135deg, #111827, #374151)" },
};

const fontFamilyMap: Record<string, string> = {
  inter: "'Inter', 'Segoe UI', Arial, sans-serif",
  roboto: "'Roboto', Arial, sans-serif",
  poppins: "'Poppins', Arial, sans-serif",
};

/** Product rows that fit on a sheet without / with the totals box. */
export const ARK_ROWS_PER_PAGE = 15;
export const ARK_ROWS_LAST_PAGE = 9;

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
}): { lines: ArkGroupedLine[]; totals: ArkTotals; totalQty: number } {
  const gstOf = (i: ArkItem) => Number(i.gstPercent ?? i.gst_percent ?? 0) || 0;
  const taxType = normalizeGstTaxType(opts.taxType);
  const saleReturn = Math.max(0, Number(opts.saleReturnAdjust || 0));
  const mode = resolveInvoiceLineTaxMode({
    taxType,
    items: opts.items.map((i) => ({ total: i.total, gstPercent: gstOf(i) })),
    grandTotal: opts.grandTotal,
    saleReturnAdjust: saleReturn,
    discount: opts.discount,
  });

  const map = new Map<string, ArkGroupedLine>();
  let subTotal = 0;
  let grossWithGst = 0;
  for (const item of opts.items) {
    const g = gstOf(item);
    const calc = computeInvoiceGstLine({ total: item.total, gstPercent: g, qty: item.qty }, mode);
    subTotal += calc.taxable;
    grossWithGst += calc.amount;
    // GST-inclusive bills: print the rate without GST so Qty × Rate matches Amount.
    const rate = taxType === "inclusive" && mode === "inclusive" && g > 0 ? item.rate / (1 + g / 100) : item.rate;
    const disc = Number(item.discountPercent || 0) || 0;
    const key = `${item.particulars}|${item.color || ""}|${item.rate}|${g}|${disc}`;
    let line = map.get(key);
    if (!line) {
      line = {
        particulars: item.particulars,
        itemNotes: item.itemNotes,
        color: item.color,
        hsn: item.hsn,
        rate,
        mrp: item.mrp,
        gstPercent: mode === "no_gst" ? 0 : g,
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

  const cgst = Number(opts.cgstAmount || 0);
  const sgst = Number(opts.sgstAmount || 0);
  const igst = Number(opts.igstAmount || 0);
  const gst = cgst + sgst + igst;
  const otherCharges = Number(opts.otherCharges || 0);
  // S/R is a GST-inclusive amount: take it off on the taxable basis like the lines.
  const taxableShare = grossWithGst > 0 ? subTotal / grossWithGst : 1;
  const saleReturnTaxable = saleReturn * taxableShare;

  let discount: number;
  let srShown = 0;
  if (opts.taxableAmount != null && Number.isFinite(opts.taxableAmount)) {
    // The bill's own taxable value (after discount and S/R) keeps the box in step with GST.
    const reduction = Math.max(0, subTotal - Number(opts.taxableAmount));
    srShown = Math.min(reduction, saleReturnTaxable);
    discount = Math.max(0, reduction - srShown);
  } else {
    const d = Math.max(0, Number(opts.discount || 0));
    discount = mode === "inclusive" && taxType === "inclusive" ? d * taxableShare : d;
    srShown = saleReturnTaxable;
  }
  discount = round2(discount);
  srShown = round2(srShown);
  if (discount < 0.01) discount = 0;
  if (srShown < 0.01) srShown = 0;

  const beforeRound = round2(subTotal) - discount - srShown + gst + otherCharges;
  let roundOff = round2(Number(opts.grandTotal || 0) - beforeRound);
  if (Math.abs(roundOff) < 0.01) roundOff = 0;

  const totals: ArkTotals = {
    subTotal: round2(subTotal),
    discount,
    discountPercent: subTotal > 0 ? (discount / subTotal) * 100 : 0,
    saleReturn: srShown,
    cgst,
    sgst,
    igst,
    otherCharges,
    roundOff,
    total: Number(opts.grandTotal || 0),
  };
  const totalQty = opts.items.reduce((s, i) => s + (Number(i.qty) || 0), 0);
  return { lines: Array.from(map.values()), totals, totalQty };
}

/** Fill full sheets first, keep the last sheet short enough for the totals box. */
export function paginateArkLines<T>(lines: T[]): T[][] {
  if (lines.length === 0) return [[]];
  const pages: T[][] = [];
  let rest = [...lines];
  while (rest.length > 0) {
    if (rest.length <= ARK_ROWS_LAST_PAGE) {
      pages.push(rest);
      break;
    }
    const take = Math.min(ARK_ROWS_PER_PAGE, rest.length - 1);
    pages.push(rest.slice(0, take));
    rest = rest.slice(take);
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
  const border = "1px solid #374151";

  const money = (n: number) =>
    (Number(n) || 0).toLocaleString("en-IN", {
      minimumFractionDigits: amountWithDecimal ? 2 : 0,
      maximumFractionDigits: 2,
    });
  const money2 = (n: number) =>
    (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (n: number) => `${Number((Number(n) || 0).toFixed(2))}`;

  const { lines, totals, totalQty } = buildArkInvoice({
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

  const hsnSummary = buildHsnTaxSummary({
    items: items.map((i) => ({
      total: i.total,
      gstPercent: Number(i.gstPercent ?? i.gst_percent ?? 0) || 0,
      qty: i.qty,
      hsn: i.hsn,
    })),
    taxType,
    grandTotal: grandTotal - otherCharges,
    saleReturnAdjust,
    isInterState: igstAmount > 0 && cgstAmount + sgstAmount <= 0,
    targetTax: cgstAmount + sgstAmount + igstAmount,
    discount,
  });

  const pages = paginateArkLines(lines);
  const totalPages = pages.length;

  // Text sizes (pt) — readable on paper; numbers never wrap.
  const cell: React.CSSProperties = {
    border,
    padding: "5px 6px",
    fontSize: "10pt",
    lineHeight: "1.25",
    verticalAlign: "middle",
  };
  const num: React.CSSProperties = { ...cell, textAlign: "right", whiteSpace: "nowrap", width: "1%", fontVariantNumeric: "tabular-nums" };
  const mid: React.CSSProperties = { ...cell, textAlign: "center", whiteSpace: "nowrap", width: "1%" };
  const head: React.CSSProperties = {
    ...cell,
    background: colors.gradient,
    color: "#fff",
    fontWeight: 700,
    fontSize: "9pt",
    textAlign: "center",
    whiteSpace: "nowrap",
    padding: "6px 6px",
    WebkitPrintColorAdjust: "exact",
    printColorAdjust: "exact" as any,
  };

  const columns: Array<{ key: string; label: string; style: React.CSSProperties; grow?: boolean }> = [
    { key: "sr", label: "SR", style: mid },
    { key: "particulars", label: "PARTICULARS", style: { ...cell, minWidth: "40mm" }, grow: true },
    ...(showHsn ? [{ key: "hsn", label: "HSN", style: mid }] : []),
    { key: "sizes", label: "SIZE / QTY", style: { ...cell, minWidth: "30mm" }, grow: true },
    { key: "qty", label: "QTY", style: { ...mid, fontWeight: 700 } },
    ...(showMrp ? [{ key: "mrp", label: "MRP", style: num }] : []),
    { key: "rate", label: "RATE", style: num },
    ...(showDisc ? [{ key: "disc", label: "DISC %", style: mid }] : []),
    ...(showGst ? [{ key: "gst", label: "GST %", style: mid }] : []),
    { key: "amount", label: "AMOUNT", style: { ...num, fontWeight: 700 } },
  ];
  const qtyIndex = columns.findIndex((c) => c.key === "qty");

  const renderCell = (key: string, line: ArkGroupedLine, sr: number) => {
    switch (key) {
      case "sr":
        return sr;
      case "particulars":
        return (
          <>
            <div style={{ fontWeight: 700 }}>{line.particulars}</div>
            {line.color ? <div style={{ fontSize: "8.5pt", color: "#4b5563" }}>{line.color}</div> : null}
            {line.itemNotes ? (
              <div style={{ fontSize: "8pt", color: "#6b7280", fontStyle: "italic" }}>{line.itemNotes}</div>
            ) : null}
          </>
        );
      case "hsn":
        return line.hsn || "-";
      case "sizes":
        return sizeText(line.sizeQtyList);
      case "qty":
        return line.totalQty;
      case "mrp":
        return Number(line.mrp) > 0 ? money2(Number(line.mrp)) : "-";
      case "rate":
        return money2(line.rate);
      case "disc":
        return line.discountPercent > 0 ? `${pct(line.discountPercent)}%` : "-";
      case "gst":
        return `${pct(line.gstPercent)}%`;
      case "amount":
        return money(line.amount);
      default:
        return null;
    }
  };

  const renderHeader = () => (
    <>
      <div style={{ display: "flex", alignItems: "stretch", borderBottom: "1.5px solid #374151", background: colors.light }}>
        <div style={{ width: "26mm", borderRight: border, display: "flex", alignItems: "center", justifyContent: "center", padding: "6px", flexShrink: 0 }}>
          {logoUrl ? (
            <img src={logoUrl} alt="Logo" style={{ maxWidth: "100%", maxHeight: "18mm", objectFit: "contain" }} />
          ) : (
            <span style={{ fontSize: "8pt", color: "#9ca3af" }}>LOGO</span>
          )}
        </div>
        <div style={{ flex: 1, padding: "8px 10px", textAlign: "center", minWidth: 0 }}>
          <div style={{ fontSize: "20pt", fontWeight: 800, color: colors.primary, lineHeight: 1.1 }}>{businessName}</div>
          {address ? <div style={{ fontSize: "10pt", marginTop: "2px", lineHeight: 1.3 }}>{address}</div> : null}
          <div style={{ fontSize: "10pt", fontWeight: 600, marginTop: "1px" }}>
            {gstNumber ? `GSTIN: ${gstNumber}` : ""}
            {gstNumber && mobile ? "  |  " : ""}
            {mobile ? `Mob: ${mobile}` : ""}
          </div>
        </div>
        <div style={{ width: "30mm", borderLeft: border, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", flexShrink: 0 }}>
          <div style={{ fontSize: "12pt", fontWeight: 800, color: colors.primary, lineHeight: 1.3 }}>
            {creditNoteTitle ? (
              <>{creditNoteTitle}</>
            ) : grandTotal < 0 ? (
              <>CREDIT<br />NOTE</>
            ) : (
              <>TAX<br />INVOICE</>
            )}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "stretch", borderBottom: border }}>
        <div style={{ flex: 1, padding: "6px 8px", borderRight: border, minWidth: 0 }}>
          <div style={{ fontSize: "8pt", fontWeight: 700, color: colors.primary }}>BILL TO:</div>
          <div style={{ fontSize: "12pt", fontWeight: 700, lineHeight: 1.2 }}>{customerName}</div>
          {customerAddress ? <div style={{ fontSize: "9.5pt", lineHeight: 1.3 }}>{customerAddress}</div> : null}
          {customerMobile ? <div style={{ fontSize: "9.5pt" }}>Mob: {customerMobile}</div> : null}
          {customerGSTIN ? (
            <div style={{ fontSize: "10pt", fontWeight: 700, color: colors.primary }}>GSTIN: {customerGSTIN}</div>
          ) : null}
          {customerTransportDetails ? <div style={{ fontSize: "9pt" }}>Transport: {customerTransportDetails}</div> : null}
        </div>
        {shippingAddress?.trim() ? (
          <div style={{ flex: 1, padding: "6px 8px", borderRight: border, minWidth: 0 }}>
            <div style={{ fontSize: "8pt", fontWeight: 700, color: colors.primary }}>SHIP TO:</div>
            <div style={{ fontSize: "12pt", fontWeight: 700, lineHeight: 1.2 }}>{customerName}</div>
            <div style={{ fontSize: "9.5pt", lineHeight: 1.3, whiteSpace: "pre-line" }}>{shippingAddress.trim()}</div>
          </div>
        ) : null}
        <div style={{ width: "62mm", flexShrink: 0, padding: "6px 8px", background: colors.light, boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "center", gap: "4px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "10pt" }}>
            <span style={{ fontWeight: 600 }}>Invoice No:</span>
            <span style={{ fontWeight: 800, fontSize: "11pt", color: colors.primary, whiteSpace: "nowrap" }}>{invoiceNumber}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "10pt" }}>
            <span style={{ fontWeight: 600 }}>Date:</span>
            <span style={{ fontWeight: 700, fontSize: "11pt", whiteSpace: "nowrap" }}>{invoiceDate.toLocaleDateString("en-IN")}</span>
          </div>
        </div>
      </div>
    </>
  );

  const renderTable = (pageLines: ArkGroupedLine[], start: number, isLast: boolean) => {
    const fillers = totalPages === 1 ? Math.max(0, 5 - pageLines.length) : 0;
    return (
      <table className="ark-items" style={{ width: "100%", borderCollapse: "collapse", tableLayout: "auto" }}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} style={{ ...head, width: c.grow ? undefined : "1%" }}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pageLines.map((line, i) => (
            <tr key={i} data-testid="ark-line">
              {columns.map((c) => (
                <td key={c.key} style={c.style}>
                  {renderCell(c.key, line, start + i + 1)}
                </td>
              ))}
            </tr>
          ))}
          {Array.from({ length: fillers }).map((_, i) => (
            <tr key={`f${i}`} style={{ height: "26px" }}>
              {columns.map((c) => (
                <td key={c.key} style={cell}>&nbsp;</td>
              ))}
            </tr>
          ))}
        </tbody>
        {isLast && (
          <tfoot>
            <tr style={{ background: colors.light, WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" as any }}>
              <td colSpan={qtyIndex} style={{ ...cell, textAlign: "right", fontWeight: 800 }}>
                TOTAL QTY
              </td>
              <td style={{ ...mid, fontWeight: 800 }}>{totalQty}</td>
              <td colSpan={columns.length - qtyIndex - 2} style={cell} />
              <td style={{ ...num, fontWeight: 800 }}>{money(totals.subTotal)}</td>
            </tr>
          </tfoot>
        )}
      </table>
    );
  };

  const renderHsn = () => {
    if (!hsnSummary.rows.length) return null;
    const inter = hsnSummary.isInterState;
    const c: React.CSSProperties = { border: "1px solid #9ca3af", padding: "2px 4px", fontSize: "8pt", textAlign: "right", whiteSpace: "nowrap" };
    const h: React.CSSProperties = { ...c, textAlign: "center", fontWeight: 700, background: colors.light, WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" as any };
    return (
      <div style={{ marginTop: "6px" }}>
        <div style={{ fontSize: "8.5pt", fontWeight: 700, marginBottom: "2px" }}>TAX SUMMARY:</div>
        <table style={{ borderCollapse: "collapse", fontVariantNumeric: "tabular-nums" }}>
          <tbody>
            <tr>
              <td style={h}>HSN/SAC</td>
              <td style={h}>Taxable</td>
              {inter ? (
                <td style={h}>IGST</td>
              ) : (
                <>
                  <td style={h}>CGST</td>
                  <td style={h}>SGST</td>
                </>
              )}
              <td style={h}>Total Tax</td>
            </tr>
            {hsnSummary.rows.map((r) => (
              <tr key={`${r.hsn}|${r.gstPercent}`}>
                <td style={{ ...c, textAlign: "center" }}>{r.hsn}</td>
                <td style={c}>{money2(r.taxable)}</td>
                {inter ? (
                  <td style={c}>{money2(r.igst)} ({pct(r.gstPercent)}%)</td>
                ) : (
                  <>
                    <td style={c}>{money2(r.cgst)} ({pct(r.gstPercent / 2)}%)</td>
                    <td style={c}>{money2(r.sgst)} ({pct(r.gstPercent / 2)}%)</td>
                  </>
                )}
                <td style={c}>{money2(r.tax)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const sumRow = (label: string, value: string, testId?: string) => (
    <tr data-testid={testId}>
      <td style={{ padding: "3px 6px 3px 0", whiteSpace: "nowrap" }}>{label}</td>
      <td style={{ padding: "3px 0", textAlign: "right", whiteSpace: "nowrap" }}>{value}</td>
    </tr>
  );

  const renderSummary = () => (
    <div style={{ breakInside: "avoid", pageBreakInside: "avoid" }}>
      <div style={{ display: "flex", borderTop: border }}>
        <div style={{ flex: 1, padding: "8px", borderRight: border, minWidth: 0 }}>
          <div style={{ fontSize: "8.5pt", fontWeight: 700 }}>AMOUNT IN WORDS:</div>
          <div style={{ fontSize: "10pt", fontStyle: "italic", fontWeight: 600 }}>{numberToWords(grandTotal)}</div>
          {renderHsn()}
          {bankDetails && (bankDetails.bank_name || bankDetails.account_number) ? (
            <div style={{ marginTop: "6px", fontSize: "9pt", lineHeight: 1.35 }}>
              <div style={{ fontSize: "8.5pt", fontWeight: 700 }}>BANK DETAILS:</div>
              {bankDetails.bank_name ? <div>{bankDetails.bank_name}</div> : null}
              {bankDetails.account_number ? <div>A/C: {bankDetails.account_number}</div> : null}
              {bankDetails.ifsc_code ? <div>IFSC: {bankDetails.ifsc_code}</div> : null}
            </div>
          ) : null}
        </div>
        {qrCodeUrl ? (
          <div style={{ width: "30mm", padding: "6px", borderRight: border, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <img src={qrCodeUrl} alt="UPI QR" style={{ width: "24mm", height: "24mm" }} />
            <div style={{ fontSize: "7.5pt", marginTop: "2px" }}>Scan to Pay</div>
            {upiId ? <div style={{ fontSize: "6.5pt", color: "#6b7280", wordBreak: "break-all", textAlign: "center" }}>{upiId}</div> : null}
          </div>
        ) : null}
        <div style={{ width: "74mm", flexShrink: 0, padding: "8px 10px", background: colors.light, boxSizing: "border-box", WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" as any }}>
          <table data-testid="ark-totals" style={{ width: "100%", borderCollapse: "collapse", fontSize: "10.5pt", fontVariantNumeric: "tabular-nums" }}>
            <tbody>
              {sumRow("Sub Total", money(totals.subTotal), "ark-subtotal")}
              {totals.discount > 0 &&
                sumRow(
                  totals.discountPercent >= 0.01 ? `Less: Discount (${pct(totals.discountPercent)}%)` : "Less: Discount",
                  `-${money(totals.discount)}`,
                  "ark-discount",
                )}
              {totals.saleReturn > 0 && sumRow("Less: S/R Adjust", `-${money(totals.saleReturn)}`, "ark-sr")}
              {totals.cgst > 0 && sumRow("Add: CGST", money(totals.cgst), "ark-cgst")}
              {totals.sgst > 0 && sumRow("Add: SGST", money(totals.sgst), "ark-sgst")}
              {totals.igst > 0 && sumRow("Add: IGST", money(totals.igst), "ark-igst")}
              {totals.otherCharges > 0.005 && sumRow("Add: Charges", money(totals.otherCharges), "ark-charges")}
              {totals.roundOff !== 0 && sumRow("Round Off", `${totals.roundOff > 0 ? "+" : ""}${money2(totals.roundOff)}`, "ark-roundoff")}
              <tr data-testid="ark-total">
                <td style={{ paddingTop: "6px", borderTop: "1.5px solid #374151", fontSize: "13pt", fontWeight: 800, color: colors.primary, whiteSpace: "nowrap" }}>
                  TOTAL AMOUNT
                </td>
                <td style={{ paddingTop: "6px", borderTop: "1.5px solid #374151", fontSize: "13pt", fontWeight: 800, color: colors.primary, textAlign: "right", whiteSpace: "nowrap" }}>
                  ₹ {money(totals.total)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", padding: "8px 10px", borderTop: border, gap: "12px" }}>
        <div style={{ fontSize: "8.5pt", lineHeight: 1.4 }}>
          <strong>Terms:</strong>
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
        <div style={{ textAlign: "center", width: "62mm", flexShrink: 0 }}>
          <div style={{ fontSize: "9pt", marginBottom: stampImageBase64 ? "4px" : "28px" }}>
            For <strong>{businessName}</strong>
          </div>
          {stampImageBase64 ? (
            <img
              src={stampImageBase64}
              alt="Stamp"
              style={{
                width: stampSize === "small" ? "80px" : stampSize === "large" ? "160px" : "120px",
                maxHeight: "80px",
                objectFit: "contain",
                margin: "2px auto",
              }}
            />
          ) : null}
          <div style={{ borderTop: "1px solid #000", fontSize: "9pt", paddingTop: "2px" }}>Authorised Signatory</div>
        </div>
      </div>
    </div>
  );

  const renderPage = (pageLines: ArkGroupedLine[], pageIndex: number) => {
    const isLast = pageIndex === totalPages - 1;
    const start = pages.slice(0, pageIndex).reduce((s, p) => s + p.length, 0);
    return (
      <div
        key={pageIndex}
        className="invoice-page modern-wholesale-page ark-wholesale-page"
        style={{
          width: "210mm",
          minHeight: "297mm",
          margin: "0 auto",
          padding: "6mm",
          fontFamily: font,
          color: "#111827",
          backgroundColor: "#fff",
          boxSizing: "border-box",
          pageBreakAfter: isLast ? "auto" : "always",
          breakAfter: isLast ? "auto" : "page",
        }}
      >
        <div style={{ border: "1.5px solid #374151", minHeight: "calc(297mm - 12mm)", boxSizing: "border-box", display: "flex", flexDirection: "column" }}>
          {renderHeader()}
          <div style={{ flex: 1 }}>{renderTable(pageLines, start, isLast)}</div>
          {isLast && renderSummary()}
          <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 8px", fontSize: "8.5pt", color: "#4b5563", borderTop: border, background: colors.light }}>
            <span style={{ fontStyle: "italic" }}>{isLast ? `Invoice: ${invoiceNumber}` : "Continued on next page..."}</span>
            <span style={{ fontWeight: 600 }}>
              Page {pageIndex + 1} of {totalPages}
            </span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <style>
        {`
          .ark-wholesale-page table.ark-items td, .ark-wholesale-page table.ark-items th { box-sizing: border-box; }
          .ark-wholesale-page table.ark-items tbody tr:nth-child(even) td { background: transparent; }
          @media print {
            @page { size: A4; margin: 0 !important; }
            body { margin: 0; padding: 0; }
            .invoice-page { box-shadow: none !important; page-break-inside: avoid; break-inside: avoid; }
            .invoice-page:not(:last-child) { page-break-after: always; break-after: page; }
            .invoice-page:last-child { page-break-after: auto; break-after: auto; }
            .invoice-page th, .invoice-page thead th {
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
              background: ${colors.gradient} !important;
              color: #fff !important;
            }
          }
        `}
      </style>
      {pages.map((p, i) => renderPage(p, i))}
    </>
  );
};

export default ArkWholesaleTemplate;
