import React from "react";
import { format } from "date-fns";
import { numberToWords } from "@/lib/utils";
import { formatPlaceOfSupplyFromGstin, normalizeGstTaxType, type GstTaxType } from "@/utils/gstRegisterUtils";
import { roundInvoiceMoney } from "@/utils/invoiceGstRateSlabs";
import {
  groupWholesaleSizeRows,
  paginateWholesaleLines,
  WSA4_PAGE_ITEMS_MM,
  WSA4L_BODY_MM,
  WSA4L_PAGE_ITEMS_MM,
  WSA4L_ROW_MM,
  wholesaleBrandSizeColumns,
  wholesaleSizeColumns,
  type WholesalePrintLine,
} from "@/utils/wholesaleSizeInvoice";
import { buildHsnTaxSummary } from "@/utils/hsnTaxSummary";
import { formatCustomerPoRef, type SaleB2BDetails } from "@/utils/industrialMode";

interface InvoiceItem {
  sr: number;
  particulars: string;
  size: string;
  barcode?: string;
  hsn?: string;
  sp?: number;
  qty: number;
  rate: number;
  mrp?: number;
  total: number;
  brand?: string;
  color?: string;
  gstPercent?: number;
  discountPercent?: number;
}

export interface WholesaleSizeA4TemplateProps {
  businessName: string;
  address: string;
  mobile: string;
  email?: string;
  gstNumber?: string;
  logoUrl?: string;
  invoiceNumber: string;
  invoiceDate: Date;
  /** Not printed on this format (Dec 2026: sale order no. and salesman instead). */
  dueDate?: Date | string | null;
  customerName: string;
  customerAddress?: string;
  /** Ship-to branch picked on the Sale Bill; "same as buyer" when empty. */
  shippingAddress?: string;
  customerMobile?: string;
  customerGSTIN?: string;
  /** Party's transport text (Customer Master), used when the bill has no transporter. */
  customerTransportDetails?: string;
  b2bDetails?: SaleB2BDetails | null;
  /** Saved bill's dispatch details (Sales → Dispatch: cartons, rolls, vehicle…), read by InvoiceWrapper. */
  dispatchDetails?: SaleB2BDetails | null;
  /** Sale order(s) this bill was made for. */
  saleOrderNumber?: string;
  salesman?: string;
  /** Salesman saved on the bill, when the printing screen did not pass one. */
  orderSalesman?: string;
  taxType?: GstTaxType | string;
  items: InvoiceItem[];
  /** Not printed (rate and amount columns already add up to the items value). */
  subtotal?: number;
  discount?: number;
  saleReturnAdjust?: number;
  taxableAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  roundOff?: number;
  /** Sale Bill "Charges" (transport / freight), added after tax. */
  otherCharges?: number;
  grandTotal: number;
  termsConditions?: string[];
  declarationText?: string;
  notes?: string;
  bankDetails?: {
    bankName?: string;
    accountNumber?: string;
    ifscCode?: string;
    accountHolder?: string;
    branch?: string;
    bank_name?: string;
    account_number?: string;
    ifsc_code?: string;
    account_holder?: string;
  };
  showBankDetails?: boolean;
  qrCodeUrl?: string;
  upiId?: string;
  sizeColumnHints?: string[] | null;
  /** All of the shop's size groups (sizes in saved order), to pick each brand's own size columns. */
  sizeGroupHints?: Array<string[] | null | undefined> | null;
  stampImageBase64?: string;
  stampSize?: "small" | "medium" | "large";
  documentTitle?: string;
  /** A4 landscape (Wholesale Size-wise A4 Landscape): MRP before HSN, colour always shown. */
  landscape?: boolean;
  [key: string]: unknown;
}

const DEFAULT_TERMS = [
  "Goods once sold will not be taken back or exchanged.",
  "Interest @18% p.a. will be charged on payments not received in time.",
  "Any objection in this invoice must be informed in writing within 7 days.",
  "Subject to local jurisdiction only.",
];

const INK = "#0f172a";
const MUTED = "#475569";
const ACCENT = "#0f3d3e";
const ACCENT_2 = "#1f5556";
const GOLD = "#b08d3c";
const SOFT = "#eef5f4";
const LINE = "#334155";
const HAIR = "#d6dde3";

const printExact: React.CSSProperties = { WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" };

const money = (n: number) =>
  roundInvoiceMoney(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "5%" / "2.5%"; blank when 0. */
const pct = (n: number | undefined): string => {
  const v = roundInvoiceMoney(Number(n || 0));
  return v > 0 ? `${v}%` : "";
};

const dmy = (date?: Date | string | null): string => {
  if (!date) return "";
  const d =
    date instanceof Date
      ? date
      : /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), 12)
        : new Date(date);
  return Number.isNaN(d.getTime()) ? "" : format(d, "dd/MM/yyyy");
};

/**
 * Wholesale Size-wise A4 — garment / footwear wholesale tax invoice.
 * Every page is a full sheet with the shop header, buyer / ship-to / invoice details and dispatch
 * details (cartons, rolls, vehicle) on top and a page footer; items are product rows with Colour
 * and HSN columns and one column per size (grouped under brand rows). The last page carries the
 * totals, HSN-wise GST summary, bank, UPI QR and a compact signatory box; earlier pages end with
 * the amount carried forward.
 */
export const WholesaleSizeA4Template: React.FC<WholesaleSizeA4TemplateProps> = ({
  businessName,
  address,
  mobile,
  email,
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
  b2bDetails,
  dispatchDetails,
  saleOrderNumber,
  salesman,
  orderSalesman,
  taxType: taxTypeProp = "inclusive",
  items,
  discount = 0,
  saleReturnAdjust = 0,
  taxableAmount,
  cgstAmount = 0,
  sgstAmount = 0,
  igstAmount = 0,
  roundOff = 0,
  otherCharges = 0,
  grandTotal,
  termsConditions,
  declarationText,
  notes,
  bankDetails,
  showBankDetails = true,
  qrCodeUrl,
  upiId,
  sizeColumnHints,
  sizeGroupHints,
  stampImageBase64,
  stampSize = "medium",
  documentTitle,
  landscape = false,
}) => {
  const taxType = normalizeGstTaxType(taxTypeProp);
  const isNoGst = taxType === "no_gst";
  const isInterState = igstAmount > 0.005 && cgstAmount < 0.005;

  const columns = wholesaleSizeColumns(items, sizeColumnHints, sizeGroupHints);
  // Brands with different size groups (CAMPUS 6 … 10, a kids brand 1 … 5): each brand row prints
  // its own sizes over the size columns, and the product rows below fill those columns.
  const brandColumns = wholesaleBrandSizeColumns(items, sizeColumnHints, sizeGroupHints);
  const perBrandSizes = !!brandColumns;
  // GST-exclusive bill: rate and amount print without GST; the GST is added in the totals.
  const { groups, columnQtyTotals, totalPcs, totalAmount } = groupWholesaleSizeRows(items, columns, {
    gstExclusive: taxType === "exclusive",
    brandColumns,
  });
  /** Size columns printed: one per size, or (per brand) as many as the brand with the most sizes. */
  const slotCount = perBrandSizes ? Math.max(0, ...groups.map((g) => g.columns.length)) : columns.length;
  const slots = Array.from({ length: slotCount }, (_, i) => i);
  const sizeAt = (cols: string[], i: number) => (perBrandSizes ? cols[i] : columns[i]);
  // Landscape always prints the Color column (Dec 2026); portrait only when a line has one.
  const showColor = landscape || groups.some((g) => g.rows.some((r) => (r.color || "").trim()));
  const showDisc = groups.some((g) => g.rows.some((r) => Number(r.discountPercent || 0) > 0.005));

  // ---- GST summary (HSN-wise), with nil-rated lines so it adds up to the taxable value ----
  const hsnSummary = isNoGst
    ? null
    : buildHsnTaxSummary({
        items: items.map((item) => ({ total: item.total, gstPercent: item.gstPercent, qty: item.qty, hsn: item.hsn })),
        taxType,
        grandTotal,
        saleReturnAdjust,
        isInterState,
        targetTax: cgstAmount + sgstAmount + igstAmount,
        discount,
      });
  const nilRows = (() => {
    if (!hsnSummary) return [] as Array<{ hsn: string; taxable: number }>;
    const byHsn = new Map<string, number>();
    for (const it of items) {
      if (Number(it.gstPercent || 0) > 0) continue;
      const hsn = (it.hsn || "").trim() || "-";
      byHsn.set(hsn, (byHsn.get(hsn) || 0) + Number(it.total || 0));
    }
    const raw = [...byHsn.entries()].filter(([, v]) => v > 0.005);
    if (raw.length === 0) return [];
    const rawSum = raw.reduce((s, [, v]) => s + v, 0);
    // The bill discount comes off before tax: scale to the taxable value left for these lines.
    const left = taxableAmount != null ? Number(taxableAmount) - hsnSummary.total.taxable : rawSum;
    const scale = left > 0.005 && Math.abs(left - rawSum) > 0.05 && left < rawSum ? left / rawSum : 1;
    return raw.map(([hsn, v]) => ({ hsn, taxable: roundInvoiceMoney(v * scale) }));
  })();
  const gstTotals = hsnSummary
    ? {
        taxable: roundInvoiceMoney(hsnSummary.total.taxable + nilRows.reduce((s, r) => s + r.taxable, 0)),
        cgst: hsnSummary.total.cgst,
        sgst: hsnSummary.total.sgst,
        igst: hsnSummary.total.igst,
        tax: hsnSummary.total.tax,
      }
    : null;
  const showGstTable = !!hsnSummary && hsnSummary.rows.length + nilRows.length > 0;

  // ---- header data ----
  const placeOfSupply = formatPlaceOfSupplyFromGstin(customerGSTIN) || formatPlaceOfSupplyFromGstin(gstNumber) || "";
  const dispatch = dispatchDetails ?? b2bDetails ?? null;
  const transportName =
    (dispatch?.transporter_name || "").trim() ||
    (b2bDetails?.transporter_name || "").trim() ||
    (!b2bDetails?.transporter_name ? (customerTransportDetails || "").split(" · ")[0].trim() : "");
  const poRef = formatCustomerPoRef(b2bDetails ?? dispatch);
  const shipTo = (shippingAddress || "").trim();
  const salesmanName = (salesman || "").trim() || (orderSalesman || "").trim();
  const lrText = [dispatch?.lr_no || "", dispatch?.lr_date ? `dt ${dmy(dispatch.lr_date)}` : ""].filter(Boolean).join(" ");
  const dispatchFields: Array<[string, string]> = [
    ["Cartons", dispatch?.cartons != null ? String(dispatch.cartons) : ""],
    ["Bundles", dispatch?.rolls != null ? String(dispatch.rolls) : ""],
    ["Transport", transportName],
    ["Vehicle No", dispatch?.vehicle_no || ""],
    ["L.R. No", lrText],
  ];
  // Packing note typed in Sales → Dispatch → Pack (e.g. "fragile, 1 loose bundle").
  const packingNote = String((dispatch as { packing_note?: unknown } | null)?.packing_note ?? "").trim();

  const terms = (termsConditions || []).filter((t) => t?.trim());
  const printedTerms = terms.length > 0 ? terms : DEFAULT_TERMS;
  const bankName = bankDetails?.bankName || bankDetails?.bank_name || "";
  const bankAc = bankDetails?.accountNumber || bankDetails?.account_number || "";
  const bankIfsc = bankDetails?.ifscCode || bankDetails?.ifsc_code || "";
  const bankHolder = bankDetails?.accountHolder || bankDetails?.account_holder || "";
  const bankBranch = bankDetails?.branch || "";
  const hasBank = Boolean(showBankDetails && (bankName || bankAc || bankIfsc));
  const stampH = stampSize === "small" ? "10mm" : stampSize === "large" ? "16mm" : "13mm";

  // ---- column widths (%): sizes share what the fixed columns leave, description the rest ----
  // Landscape is ~1.45× wider: same mm per column, so each column takes a smaller share.
  const sizeW =
    slotCount > 0
      ? landscape
        ? Math.max(1.8, Math.min(3.0, 36 / slotCount))
        : Math.max(2.2, Math.min(3.9, 30 / slotCount))
      : 0;
  const fixed = landscape
    ? {
        sr: 2.3,
        color: 6.6,
        hsn: 5.8,
        gst: 3.0,
        pcs: 3.2,
        mrp: 5.6,
        rate: 5.4,
        disc: showDisc ? 3.0 : 0,
        amount: 7.0,
      }
    : {
        sr: 3.2,
        color: showColor ? 8.4 : 0,
        hsn: 8.2,
        gst: 4.2,
        pcs: 4.4,
        mrp: 6.6,
        rate: 7.4,
        disc: showDisc ? 4.2 : 0,
        amount: 9.6,
      };
  const descW = Math.max(landscape ? 9 : 11, 100 - Object.values(fixed).reduce((a, b) => a + b, 0) - sizeW * slotCount);
  const sizeFont = slotCount > (landscape ? 20 : 14) ? "9px" : slotCount > (landscape ? 15 : 10) ? "10px" : "11px";
  const colSpanAll = 8 + (showColor ? 1 : 0) + (showDisc ? 1 : 0) + slotCount;
  /** Item table cells left of the sizes (Sr … GST %) and right of them (Pcs … Amount). */
  const colsBeforeSizes = 4 + (showColor ? 1 : 0) + (landscape ? 1 : 0);
  const colsAfterSizes = colSpanAll - colsBeforeSizes - slotCount;
  // Landscape puts MRP before HSN, so it sits left of the sizes in the totals band too.
  const beforeSizesW = fixed.sr + descW + fixed.color + fixed.hsn + fixed.gst + (landscape ? fixed.mrp : 0);
  const afterPcsW = fixed.rate + fixed.disc + (landscape ? 0 : fixed.mrp);
  /** Inside width of the frame in mm (sheet less 6 mm margins and borders), for row heights. */
  const innerMm = landscape ? 280 : 186;

  // ---- last page footer height (mm), measured on A4 print: the taller of its two columns ----
  const totalsRowCount =
    1 +
    [discount > 0.005, saleReturnAdjust > 0.005, !isNoGst && taxableAmount != null, otherCharges > 0.005, Math.abs(roundOff) > 0.004]
      .filter(Boolean).length +
    (isNoGst ? 0 : isInterState ? 1 : (cgstAmount > 0.005 ? 1 : 0) + (sgstAmount > 0.005 ? 1 : 0));
  const termLines =
    printedTerms.reduce((n, t) => n + Math.max(1, Math.ceil(t.length / 46)), 0) +
    (declarationText?.trim() ? Math.ceil(declarationText.trim().length / 50) : 0);
  const gstMm = showGstTable ? 23 + (hsnSummary!.rows.length + nilRows.length) * 5.3 : 0;
  const bankMm = hasBank || qrCodeUrl ? 31 : 0;
  const notesMm = notes?.trim() ? 5 + Math.floor(notes.trim().length / 90) * 4 : 0;
  // Landscape footer columns (measured in Chrome print): GST summary + amount in words ·
  // bank + remarks + terms (a wider column, ~62 characters a line) · totals + signatory.
  const termLinesWide =
    printedTerms.reduce((n, t) => n + Math.max(1, Math.ceil(t.length / 62)), 0) +
    (declarationText?.trim() ? Math.ceil(declarationText.trim().length / 66) : 0);
  const footerMm = landscape
    ? Math.max(gstMm + 7, (bankMm ? bankMm - 2 : 0) + notesMm + 5 + termLinesWide * 2.4, 27.5 + totalsRowCount * 4.75)
    : Math.max(gstMm + 7 + bankMm + notesMm, 31 + totalsRowCount * 5.5 + termLines * 3.0);

  // ---- pages ----
  const pages = paginateWholesaleLines(groups, {
    showGroupHeaders: groups.some((g) => g.brand),
    descWidthMm: (descW / 100) * innerMm,
    colorWidthMm: (fixed.color / 100) * innerMm,
    hsnWidthMm: (fixed.hsn / 100) * innerMm,
    ...(landscape ? { bodyMm: WSA4L_BODY_MM, rowMm: WSA4L_ROW_MM } : {}),
    lastBodyMm: (landscape ? WSA4L_PAGE_ITEMS_MM : WSA4_PAGE_ITEMS_MM) - footerMm,
  });
  const pageCount = pages.length;

  const frame = `1.5px solid ${ACCENT}`;
  const boxPad = landscape ? "4px 10px" : "5px 10px";
  const line = `1px solid ${LINE}`;
  const cell: React.CSSProperties = {
    borderLeft: line,
    borderRight: line,
    borderBottom: `1px solid ${HAIR}`,
    // Landscape rows are a little tighter so more lines fit on the shorter sheet.
    padding: landscape ? "2px 3px" : "3px 3px",
    fontSize: "11.5px",
    lineHeight: 1.25,
    color: INK,
    verticalAlign: "middle",
  };
  const num: React.CSSProperties = { ...cell, textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  const sizeCell: React.CSSProperties = { ...cell, textAlign: "center", fontSize: sizeFont, padding: landscape ? "2px 1px" : "3px 1px", fontWeight: 700 };
  const th: React.CSSProperties = {
    border: `1px solid ${ACCENT}`,
    background: ACCENT,
    color: "#fff",
    fontSize: "10px",
    fontWeight: 700,
    padding: "4px 2px",
    textAlign: "center",
    lineHeight: 1.15,
    letterSpacing: "0.3px",
    textTransform: "uppercase",
    ...printExact,
  };
  const label: React.CSSProperties = {
    fontSize: "9px",
    fontWeight: 800,
    letterSpacing: "1.2px",
    textTransform: "uppercase",
    color: ACCENT,
  };
  const metaRow = (k: string, v: React.ReactNode, testId?: string) =>
    v ? (
      <tr key={k}>
        <td style={{ padding: landscape ? "1px 8px 1px 0" : "1.5px 8px 1.5px 0", fontSize: "10.5px", color: MUTED, fontWeight: 600, whiteSpace: "nowrap", verticalAlign: "top" }}>
          {k}
        </td>
        <td style={{ padding: landscape ? "1px 0" : "1.5px 0", fontSize: "11.5px", fontWeight: 700, color: INK }} data-testid={testId}>
          {v}
        </td>
      </tr>
    ) : null;
  const sumRow = (k: string, v: number, opts: { strong?: boolean; minus?: boolean } = {}) => (
    <tr key={k}>
      <td style={{ padding: opts.strong ? "6px 8px" : landscape ? "2px 8px" : "3px 8px", fontSize: opts.strong ? "13px" : "11px", fontWeight: opts.strong ? 800 : 600, color: opts.strong ? "#fff" : "#334155", borderBottom: opts.strong ? "none" : `1px solid ${HAIR}`, letterSpacing: opts.strong ? "1px" : undefined }}>
        {k}
      </td>
      <td style={{ padding: opts.strong ? "6px 8px" : landscape ? "2px 8px" : "3px 8px", textAlign: "right", fontSize: opts.strong ? "15px" : "11.5px", fontWeight: 800, color: opts.strong ? "#fff" : INK, borderBottom: opts.strong ? "none" : `1px solid ${HAIR}`, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
        {opts.minus && v > 0 ? "− " : ""}₹ {money(Math.abs(v))}
      </td>
    </tr>
  );

  const colgroup = (
    <colgroup>
      <col style={{ width: `${fixed.sr}%` }} />
      <col style={{ width: `${descW}%` }} />
      {showColor ? <col style={{ width: `${fixed.color}%` }} /> : null}
      {landscape ? <col style={{ width: `${fixed.mrp}%` }} /> : null}
      <col style={{ width: `${fixed.hsn}%` }} />
      <col style={{ width: `${fixed.gst}%` }} />
      {slots.map((i) => (
        <col key={i} style={{ width: `${sizeW}%` }} />
      ))}
      <col style={{ width: `${fixed.pcs}%` }} />
      {landscape ? null : <col style={{ width: `${fixed.mrp}%` }} />}
      <col style={{ width: `${fixed.rate}%` }} />
      {showDisc ? <col style={{ width: `${fixed.disc}%` }} /> : null}
      <col style={{ width: `${fixed.amount}%` }} />
    </colgroup>
  );

  // ---------------- blocks repeated on every page ----------------
  const header = (pageNo: number) => (
    <>
      {/* Shop: logo, name and details · invoice title */}
      <div style={{ display: "flex", alignItems: "stretch", borderBottom: frame }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flex: 1, padding: landscape ? "5px 12px" : "7px 12px", minWidth: 0 }}>
          {logoUrl ? (
            <img
              src={logoUrl}
              alt=""
              data-testid="wsa4-logo"
              style={{ width: landscape ? "22mm" : "24mm", height: landscape ? "16mm" : "20mm", objectFit: "contain", flexShrink: 0 }}
            />
          ) : null}
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontFamily: "Georgia, 'Times New Roman', serif",
                fontSize: landscape ? "22px" : "23px",
                fontWeight: 800,
                letterSpacing: "1px",
                textTransform: "uppercase",
                lineHeight: 1.1,
                color: ACCENT,
              }}
            >
              {businessName}
            </div>
            <div style={{ height: "2px", width: "38mm", background: GOLD, margin: "4px 0 3px", ...printExact }} />
            {landscape ? (
              // Landscape: address, phone and email share one line (the sheet is wide, not tall).
              <div style={{ fontSize: "11px", lineHeight: 1.35, color: "#1e293b" }}>
                {[address ? address.replace(/\s*\n\s*/g, ", ") : "", mobile ? `Ph: ${mobile}` : "", email ? `Email: ${email}` : ""]
                  .filter(Boolean)
                  .join("   •   ")}
              </div>
            ) : (
              <>
                {address ? (
                  <div style={{ fontSize: "11px", lineHeight: 1.35, whiteSpace: "pre-line", color: "#1e293b" }}>{address}</div>
                ) : null}
                <div style={{ marginTop: "1px", fontSize: "11px", color: "#1e293b" }}>
                  {[mobile ? `Ph: ${mobile}` : "", email ? `Email: ${email}` : ""].filter(Boolean).join("   •   ")}
                </div>
              </>
            )}
            {gstNumber ? (
              <div style={{ marginTop: "2px", fontSize: "11.5px", fontWeight: 800, letterSpacing: "0.6px" }}>GSTIN: {gstNumber}</div>
            ) : null}
          </div>
        </div>
        <div
          style={{
            width: "44mm",
            flexShrink: 0,
            borderLeft: frame,
            background: ACCENT,
            color: "#fff",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            gap: "3px",
            padding: "6px",
            ...printExact,
          }}
        >
          <div style={{ fontSize: "16px", fontWeight: 800, letterSpacing: "2px", textTransform: "uppercase", textAlign: "center" }}>
            {documentTitle || (isNoGst ? "Bill of Supply" : "Tax Invoice")}
          </div>
          <div style={{ height: "1.5px", width: "20mm", background: GOLD, ...printExact }} />
          <div style={{ fontSize: "9.5px", fontWeight: 700, letterSpacing: "1px", opacity: 0.9 }}>ORIGINAL FOR BUYER</div>
          {pageCount > 1 ? (
            <div style={{ fontSize: "9.5px", fontWeight: 700, opacity: 0.9 }} data-testid="wsa4-page-no">
              Page {pageNo} of {pageCount}
            </div>
          ) : null}
        </div>
      </div>

      {/* Buyer · Ship to · Invoice details */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: landscape ? "1.15fr 1fr 0.9fr 0.95fr" : "1.1fr 1fr 0.95fr",
          borderBottom: frame,
        }}
      >
        <div style={{ padding: boxPad, borderRight: line, minWidth: 0 }}>
          <div style={label}>Buyer (Bill To)</div>
          <div style={{ marginTop: "2px", fontSize: "13.5px", fontWeight: 800, textTransform: "uppercase", lineHeight: 1.2 }}>
            {customerName || "Walk-in Customer"}
          </div>
          {customerAddress ? (
            <div style={{ marginTop: "1px", fontSize: "10.5px", lineHeight: 1.3, whiteSpace: "pre-line" }}>{customerAddress}</div>
          ) : null}
          <table style={{ borderCollapse: "collapse", marginTop: "2px" }}>
            <tbody>
              {metaRow("GSTIN", customerGSTIN)}
              {landscape && placeOfSupply && customerMobile ? (
                // Landscape: state and mobile share a line to keep the header short.
                metaRow("State", `${placeOfSupply}   ·   Mob: ${customerMobile}`)
              ) : (
                <>
                  {metaRow("State", placeOfSupply)}
                  {metaRow("Mobile", customerMobile)}
                </>
              )}
            </tbody>
          </table>
        </div>
        <div style={{ padding: boxPad, borderRight: line, minWidth: 0 }} data-testid="wsa4-ship-to">
          <div style={label}>Ship To</div>
          <div style={{ marginTop: "2px", fontSize: "12.5px", fontWeight: 800, textTransform: "uppercase", lineHeight: 1.2 }}>
            {customerName || "—"}
          </div>
          <div style={{ marginTop: "1px", fontSize: "10.5px", lineHeight: 1.3, whiteSpace: "pre-line" }}>
            {shipTo || customerAddress || ""}
          </div>
          {!shipTo ? <div style={{ marginTop: "1px", fontSize: "9.5px", color: MUTED, fontStyle: "italic" }}>Same as buyer</div> : null}
        </div>
        <div style={{ padding: boxPad, minWidth: 0, background: SOFT, ...printExact }}>
          <table style={{ borderCollapse: "collapse", width: "100%" }}>
            <tbody>
              {metaRow("Invoice No", <span style={{ fontSize: "13.5px" }}>{invoiceNumber || "—"}</span>)}
              {metaRow("Date", dmy(invoiceDate))}
              {metaRow("Sale Order No", saleOrderNumber || "—", "wsa4-order-no")}
              {metaRow("Salesman", salesmanName || "—", "wsa4-salesman")}
              {metaRow("Customer PO", poRef)}
              {/* Landscape: the buyer's State already shows the place of supply (same value). */}
              {landscape ? null : metaRow("Place of Supply", placeOfSupply)}
            </tbody>
          </table>
        </div>
        {landscape ? (
          // Landscape: dispatch details as a fourth column instead of a strip (saves a line).
          <div style={{ padding: boxPad, borderLeft: line, minWidth: 0 }} data-testid="wsa4-dispatch">
            <div style={label}>Packing &amp; Dispatch</div>
            {/* Cartons / bundles from Sales → Dispatch → Pack, as two boxed counts. */}
            <div style={{ display: "flex", gap: "4px", marginTop: "2px" }} data-testid="wsa4-packing-counts">
              {dispatchFields.slice(0, 2).map(([k, v]) => (
                <div
                  key={k}
                  style={{
                    flex: 1,
                    display: "flex",
                    alignItems: "baseline",
                    justifyContent: "space-between",
                    gap: "4px",
                    border: line,
                    borderRadius: "3px",
                    padding: "1px 6px",
                    background: v ? SOFT : undefined,
                    ...printExact,
                  }}
                >
                  <span style={{ fontSize: "10px", color: MUTED, fontWeight: 700, textTransform: "uppercase" }}>{k}</span>
                  <span style={{ fontSize: "13.5px", fontWeight: 800, color: INK }}>{v || "—"}</span>
                </div>
              ))}
            </div>
            <table style={{ borderCollapse: "collapse", marginTop: "1px" }}>
              <tbody>
                {dispatchFields.slice(2).map(([k, v]) => metaRow(k, v || "—"))}
                {metaRow("Note", packingNote, "wsa4-packing-note")}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {/* Dispatch details (filled on Sales → Dispatch) */}
      {landscape ? null : (
      <div
        data-testid="wsa4-dispatch"
        style={{
          display: "grid",
          gridTemplateColumns: "auto 0.62fr 0.55fr 1.45fr 1.25fr 1.35fr",
          alignItems: "stretch",
          borderBottom: frame,
          fontSize: "11px",
        }}
      >
        <div
          style={{
            ...label,
            color: "#fff",
            background: ACCENT_2,
            padding: "4px 8px",
            display: "flex",
            alignItems: "center",
            whiteSpace: "nowrap",
            ...printExact,
          }}
        >
          Dispatch
        </div>
        {dispatchFields.map(([k, v]) => (
          <div key={k} style={{ padding: "4px 8px", borderLeft: line, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            <span style={{ color: MUTED, fontWeight: 600 }}>{k}: </span>
            <span style={{ fontWeight: 800 }}>{v || "—"}</span>
          </div>
        ))}
      </div>
      )}
    </>
  );

  const tableHead = (
    <thead>
      <tr>
        <th style={th} rowSpan={2}>Sr</th>
        <th style={{ ...th, textAlign: "left", paddingLeft: "6px" }} rowSpan={2}>Description of Goods</th>
        {showColor ? <th style={th} rowSpan={2}>Color</th> : null}
        {landscape ? <th style={th} rowSpan={2}>MRP</th> : null}
        <th style={th} rowSpan={2}>HSN</th>
        <th style={th} rowSpan={2}>GST %</th>
        {slotCount > 0 ? (
          <th
            style={{ ...th, fontSize: "9px", letterSpacing: "1px", padding: "2px" }}
            colSpan={slotCount}
            rowSpan={perBrandSizes ? 2 : 1}
          >
            {perBrandSizes ? "SIZE-WISE QUANTITY (sizes on brand row)" : "SIZE-WISE QUANTITY"}
          </th>
        ) : null}
        <th style={th} rowSpan={2}>Pcs</th>
        {landscape ? null : <th style={th} rowSpan={2}>MRP</th>}
        <th style={th} rowSpan={2}>Rate</th>
        {showDisc ? <th style={th} rowSpan={2}>Disc %</th> : null}
        <th style={th} rowSpan={2}>Amount ₹</th>
      </tr>
      <tr>
        {perBrandSizes
          ? null
          : columns.map((sz) => (
              <th key={sz} style={{ ...th, fontSize: sizeFont, padding: "3px 0", background: ACCENT_2 }}>
                {sz}
              </th>
            ))}
      </tr>
    </thead>
  );

  const renderLine = (l: WholesalePrintLine, i: number) => {
    if (l.kind === "group") {
      const brandCell: React.CSSProperties = {
        ...cell,
        background: SOFT,
        fontSize: "10.5px",
        fontWeight: 800,
        letterSpacing: "0.5px",
        borderTop: `1px solid ${LINE}`,
        color: ACCENT,
        ...printExact,
      };
      const brandName = (
        <>
          {l.brand || "ITEMS"}
          {l.continued ? <span style={{ fontWeight: 600, color: MUTED }}> (contd.)</span> : null}
        </>
      );
      if (perBrandSizes) {
        return (
          <tr key={`g${i}`}>
            <td colSpan={colsBeforeSizes} data-testid="wsa4-group" style={brandCell}>
              {brandName}
            </td>
            {slots.map((si) => (
              <th
                key={si}
                data-testid="wsa4-brand-size"
                style={{ ...th, fontSize: sizeFont, padding: "2px 0", background: ACCENT_2, border: `1px solid ${ACCENT_2}` }}
              >
                {l.columns[si] ?? ""}
              </th>
            ))}
            <td colSpan={colsAfterSizes} style={brandCell} />
          </tr>
        );
      }
      return (
        <tr key={`g${i}`}>
          <td colSpan={colSpanAll} data-testid="wsa4-group" style={brandCell}>
            {brandName}
          </td>
        </tr>
      );
    }
    const { row } = l;
    const mrpCell = <td style={num} data-testid="wsa4-mrp-cell">{row.mrp > 0 ? money(row.mrp) : ""}</td>;
    return (
      <tr key={row.key} data-testid="wsa4-row">
        <td style={{ ...cell, textAlign: "center" }}>{l.sr}</td>
        <td style={{ ...cell, fontWeight: 700, wordBreak: "break-word" }} data-testid="wsa4-desc-cell">{row.productName}</td>
        {showColor ? (
          <td style={{ ...cell, fontSize: "10.5px", fontWeight: 600, wordBreak: "break-word" }} data-testid="wsa4-color">
            {row.color || ""}
          </td>
        ) : null}
        {landscape ? mrpCell : null}
        <td style={{ ...cell, textAlign: "center", fontSize: "10px", padding: "3px 1px", wordBreak: "break-word" }} data-testid="wsa4-hsn-cell">
          {l.hsn || ""}
        </td>
        <td style={{ ...cell, textAlign: "center" }} data-testid="wsa4-gst-cell">{pct(row.gstPercent)}</td>
        {slots.map((si) => {
          const sz = sizeAt(l.columns, si);
          return (
            <td key={si} style={sizeCell}>
              {sz && row.qtyBySize[sz] ? row.qtyBySize[sz] : ""}
            </td>
          );
        })}
        <td style={{ ...num, textAlign: "center", fontWeight: 800 }}>{row.totalPairs}</td>
        {landscape ? null : mrpCell}
        <td style={num} data-testid="wsa4-rate-cell">{money(row.listRate)}</td>
        {showDisc ? (
          <td style={{ ...num, textAlign: "center" }} data-testid="wsa4-disc-cell">{pct(row.discountPercent)}</td>
        ) : null}
        <td style={{ ...num, fontWeight: 700 }} data-testid="wsa4-amount-cell">{money(row.amount)}</td>
      </tr>
    );
  };

  const totalsBand = (
    kind: "total" | "cf",
    sizeTotals: Record<string, number>,
    pcs: number,
    amount: number,
  ) => {
    const band: React.CSSProperties = {
      ...cell,
      borderTop: frame,
      borderBottom: frame,
      background: SOFT,
      fontWeight: 800,
      ...printExact,
    };
    return (
      <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
        <colgroup>
          <col style={{ width: `${beforeSizesW}%` }} />
          {slots.map((i) => (
            <col key={i} style={{ width: `${sizeW}%` }} />
          ))}
          <col style={{ width: `${fixed.pcs}%` }} />
          <col style={{ width: `${afterPcsW}%` }} />
          <col style={{ width: `${fixed.amount}%` }} />
        </colgroup>
        <tbody>
          <tr data-testid={kind === "total" ? "wsa4-total-row" : "wsa4-cf-row"}>
            <td style={{ ...band, textAlign: "right", paddingRight: "8px", letterSpacing: "0.5px" }}>
              {kind === "total" ? "TOTAL" : "CARRIED FORWARD"}
            </td>
            {slots.map((si) => {
              // Per-brand sizes: a column holds different sizes for each brand, so no size totals.
              const sz = perBrandSizes ? undefined : columns[si];
              return (
                <td key={si} style={{ ...sizeCell, ...band, textAlign: "center" }}>
                  {sz ? sizeTotals[sz] || "" : ""}
                </td>
              );
            })}
            <td style={{ ...num, ...band, textAlign: "center" }}>{pcs}</td>
            <td style={{ ...band, textAlign: "right", fontSize: "10px", color: MUTED, fontWeight: 600 }}>
              {kind === "cf" ? "contd. on next page" : ""}
            </td>
            <td style={{ ...num, ...band }}>{money(amount)}</td>
          </tr>
        </tbody>
      </table>
    );
  };

  const pageFooterBar = (pageNo: number) => (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        padding: "3px 10px",
        fontSize: "9px",
        color: MUTED,
        borderTop: `1px solid ${HAIR}`,
      }}
    >
      <span>This is a computer generated invoice.</span>
      <span style={{ fontWeight: 700, color: INK }}>
        {invoiceNumber}
        {pageCount > 1 ? `  ·  Page ${pageNo} of ${pageCount}` : ""}
      </span>
    </div>
  );

  // ---------------- last-page footer ----------------
  const gstBlock = (
    <>
        {showGstTable && hsnSummary && gstTotals ? (
          <div>
            <div style={{ ...label, padding: "4px 8px 2px", color: ACCENT }}>GST Details (HSN-wise)</div>
            <table data-testid="wsa4-hsn" style={{ width: "100%", borderCollapse: "collapse", fontSize: "10.5px" }}>
              <thead>
                <tr>
                  {["HSN / SAC", "GST %", "Taxable ₹", ...(isInterState ? ["IGST ₹"] : ["CGST", "CGST ₹", "SGST", "SGST ₹"]), "Total Tax ₹"].map(
                    (h, i) => (
                      <th key={`${h}${i}`} style={{ ...th, fontSize: "9px", padding: "3px 2px", background: ACCENT_2 }}>
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {hsnSummary.rows.map((r) => (
                  <tr key={`${r.hsn}|${r.gstPercent}`}>
                    <td style={{ ...cell, fontSize: "10.5px", textAlign: "center" }}>{r.hsn}</td>
                    <td style={{ ...cell, fontSize: "10.5px", textAlign: "center" }}>{pct(r.gstPercent)}</td>
                    <td style={{ ...num, fontSize: "10.5px" }}>{money(r.taxable)}</td>
                    {isInterState ? (
                      <td style={{ ...num, fontSize: "10.5px" }}>{money(r.igst)}</td>
                    ) : (
                      <>
                        <td style={{ ...cell, fontSize: "10px", textAlign: "center" }}>{pct(r.gstPercent / 2)}</td>
                        <td style={{ ...num, fontSize: "10.5px" }}>{money(r.cgst)}</td>
                        <td style={{ ...cell, fontSize: "10px", textAlign: "center" }}>{pct(r.gstPercent / 2)}</td>
                        <td style={{ ...num, fontSize: "10.5px" }}>{money(r.sgst)}</td>
                      </>
                    )}
                    <td style={{ ...num, fontSize: "10.5px", fontWeight: 700 }}>{money(r.tax)}</td>
                  </tr>
                ))}
                {nilRows.map((r) => (
                  <tr key={`nil|${r.hsn}`} data-testid="wsa4-hsn-nil">
                    <td style={{ ...cell, fontSize: "10.5px", textAlign: "center" }}>{r.hsn}</td>
                    <td style={{ ...cell, fontSize: "10px", textAlign: "center", color: MUTED }}>Nil</td>
                    <td style={{ ...num, fontSize: "10.5px" }}>{money(r.taxable)}</td>
                    {isInterState ? (
                      <td style={{ ...num, fontSize: "10.5px" }}>{money(0)}</td>
                    ) : (
                      <>
                        <td style={{ ...cell, fontSize: "10px" }} />
                        <td style={{ ...num, fontSize: "10.5px" }}>{money(0)}</td>
                        <td style={{ ...cell, fontSize: "10px" }} />
                        <td style={{ ...num, fontSize: "10.5px" }}>{money(0)}</td>
                      </>
                    )}
                    <td style={{ ...num, fontSize: "10.5px" }}>{money(0)}</td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={2} style={{ ...cell, fontWeight: 800, textAlign: "right", borderTop: line, background: SOFT, ...printExact }}>
                    Total
                  </td>
                  <td style={{ ...num, fontWeight: 800, borderTop: line, background: SOFT, ...printExact }}>{money(gstTotals.taxable)}</td>
                  {isInterState ? (
                    <td style={{ ...num, fontWeight: 800, borderTop: line, background: SOFT, ...printExact }}>{money(gstTotals.igst)}</td>
                  ) : (
                    <>
                      <td style={{ ...cell, borderTop: line, background: SOFT, ...printExact }} />
                      <td style={{ ...num, fontWeight: 800, borderTop: line, background: SOFT, ...printExact }}>{money(gstTotals.cgst)}</td>
                      <td style={{ ...cell, borderTop: line, background: SOFT, ...printExact }} />
                      <td style={{ ...num, fontWeight: 800, borderTop: line, background: SOFT, ...printExact }}>{money(gstTotals.sgst)}</td>
                    </>
                  )}
                  <td style={{ ...num, fontWeight: 800, borderTop: line, background: SOFT, ...printExact }}>{money(gstTotals.tax)}</td>
                </tr>
              </tbody>
            </table>
            {gstTotals.tax > 0.005 ? (
              <div style={{ padding: "3px 8px", fontSize: "10px", borderTop: `1px solid ${HAIR}` }} data-testid="wsa4-tax-words">
                <span style={{ color: MUTED, fontWeight: 600 }}>Tax amount in words: </span>
                <span style={{ fontWeight: 700 }}>{numberToWords(Math.round(gstTotals.tax))}</span>
              </div>
            ) : null}
          </div>
        ) : null}
    </>
  );
  const wordsBlock = (
    <>
        <div style={{ padding: "4px 10px", borderTop: line, fontSize: "11px" }}>
          <span style={{ color: MUTED, fontWeight: 600 }}>Amount in words: </span>
          <span style={{ fontWeight: 800, textTransform: "uppercase" }} data-testid="wsa4-words">
            {numberToWords(Math.round(grandTotal))}
          </span>
        </div>
    </>
  );
  const bankBlock = (
    <>
        {hasBank || qrCodeUrl ? (
          <div style={{ display: "flex", borderTop: line }}>
            {hasBank ? (
              <div style={{ flex: 1, padding: "4px 10px", fontSize: "10.5px", lineHeight: 1.4, minWidth: 0 }} data-testid="wsa4-bank">
                <div style={label}>Bank Details</div>
                {bankHolder ? <div>A/c Name: <b>{bankHolder}</b></div> : null}
                {bankName ? <div>Bank: <b>{bankName}</b>{bankBranch ? `, ${bankBranch}` : ""}</div> : null}
                {bankAc ? <div>A/c No: <b>{bankAc}</b></div> : null}
                {bankIfsc ? <div>IFSC: <b>{bankIfsc}</b></div> : null}
              </div>
            ) : (
              <div style={{ flex: 1 }} />
            )}
            {qrCodeUrl ? (
              <div style={{ padding: "4px 6px", borderLeft: line, textAlign: "center", width: "28mm", flexShrink: 0 }}>
                <img src={qrCodeUrl} alt="" style={{ width: "21mm", height: "21mm" }} data-testid="wsa4-qr" />
                <div style={{ fontSize: "8.5px", fontWeight: 700 }}>Scan &amp; Pay</div>
                {upiId ? <div style={{ fontSize: "8px", color: MUTED, wordBreak: "break-all" }}>{upiId}</div> : null}
              </div>
            ) : null}
          </div>
        ) : null}
    </>
  );
  const notesBlock = (
    <>
        {notes?.trim() ? (
          <div style={{ padding: "3px 10px", borderTop: line, fontSize: "10.5px", whiteSpace: "pre-line" }}>
            <b>Remarks: </b>
            {notes}
          </div>
        ) : null}
    </>
  );
  const totalsBlock = (
    <>
        <table style={{ width: "100%", borderCollapse: "collapse" }} data-testid="wsa4-totals">
          <tbody>
            {sumRow("Items Value", totalAmount)}
            {discount > 0.005 ? sumRow("Less: Discount", discount, { minus: true }) : null}
            {saleReturnAdjust > 0.005 ? sumRow("Less: Sale Return", saleReturnAdjust, { minus: true }) : null}
            {!isNoGst && taxableAmount != null ? sumRow("Taxable Value", taxableAmount) : null}
            {!isNoGst && !isInterState && cgstAmount > 0.005 ? sumRow("CGST", cgstAmount) : null}
            {!isNoGst && !isInterState && sgstAmount > 0.005 ? sumRow("SGST", sgstAmount) : null}
            {!isNoGst && isInterState ? sumRow("IGST", igstAmount) : null}
            {otherCharges > 0.005 ? sumRow("Add: Transport Charges", otherCharges) : null}
            {Math.abs(roundOff) > 0.004 ? sumRow("Round Off", roundOff) : null}
          </tbody>
        </table>
        <table style={{ width: "100%", borderCollapse: "collapse", background: ACCENT, ...printExact }}>
          <tbody>{sumRow("BILL AMOUNT", grandTotal, { strong: true })}</tbody>
        </table>
    </>
  );
  const termsBlock = (
    <>
        <div style={{ padding: "3px 10px", borderTop: line, fontSize: "8.5px", lineHeight: 1.35, color: "#1e293b" }}>
          <div style={label}>Terms &amp; Conditions</div>
          <ol style={{ margin: "1px 0 0", paddingLeft: "14px" }}>
            {printedTerms.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ol>
          {declarationText?.trim() ? <div style={{ marginTop: "2px", fontStyle: "italic" }}>{declarationText}</div> : null}
        </div>
    </>
  );
  const signBlock = (
    <>
        <div
          data-testid="wsa4-sign"
          style={{
            borderTop: line,
            padding: "4px 10px 3px",
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-end",
            gap: "1px",
          }}
        >
          <div style={{ fontSize: "10.5px", fontWeight: 700, textAlign: "right" }}>For {businessName}</div>
          {stampImageBase64 ? (
            <img src={stampImageBase64} alt="" style={{ height: stampH, maxWidth: "40mm", objectFit: "contain" }} />
          ) : (
            <div style={{ height: landscape ? "8mm" : "10mm" }} />
          )}
          <div style={{ fontSize: "10px", fontWeight: 700, borderTop: `1px solid ${LINE}`, paddingTop: "1px", minWidth: "34mm", textAlign: "center" }}>
            Authorised Signatory
          </div>
        </div>
    </>
  );
  const finalFooter = landscape ? (
    // Landscape: three columns (GST summary · bank / terms · totals / signatory) to keep it short.
    <div className="wsa4-footer" style={{ display: "grid", gridTemplateColumns: "1.35fr 1fr 0.9fr" }}>
      <div style={{ borderRight: line, minWidth: 0 }}>
        {gstBlock}
        {wordsBlock}
      </div>
      <div style={{ borderRight: line, minWidth: 0, display: "flex", flexDirection: "column" }}>
        {bankBlock}
        {notesBlock}
        {termsBlock}
      </div>
      <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        {totalsBlock}
        <div style={{ flex: 1 }} />
        {signBlock}
      </div>
    </div>
  ) : (
    <div className="wsa4-footer" style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr" }}>
      <div style={{ borderRight: line, minWidth: 0 }}>
        {gstBlock}
        {wordsBlock}
        {bankBlock}
        {notesBlock}
      </div>

      <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        {totalsBlock}
        {termsBlock}
        <div style={{ flex: 1 }} />
        {signBlock}
      </div>
    </div>
  );

  // ---------------- pages ----------------
  const sheetW = landscape ? "297mm" : "210mm";
  const sheetH = landscape ? "210mm" : "297mm";
  const printW = landscape ? "285mm" : "198mm";
  const printMinH = landscape ? "197mm" : "283mm";
  let carriedSizes: Record<string, number> = {};
  let carriedPcs = 0;
  let carriedAmount = 0;

  return (
    <div
      className={`wholesale-size-a4-invoice-root${landscape ? " wsa4-landscape" : ""}`}
      data-testid={landscape ? "wholesale-size-a4-landscape" : "wholesale-size-a4"}
      style={{ width: sheetW, background: "#fff" }}
    >
      <style>{`
        @page { size: A4 ${landscape ? "landscape" : "portrait"}; margin: 6mm; }
        .wholesale-size-a4-invoice-root td, .wholesale-size-a4-invoice-root th { background-clip: padding-box; }
        @media print {
          .wholesale-size-a4-invoice-root { width: ${printW} !important; padding: 0 !important; margin: 0 !important; overflow: visible !important; }
          .wsa4-page { width: ${printW} !important; height: auto !important; min-height: ${printMinH} !important; padding: 0 !important; margin: 0 !important; overflow: visible !important; }
          .wsa4-page + .wsa4-page { break-before: page; page-break-before: always; }
          .wsa4-gap { display: none !important; }
        }
      `}</style>
      {pages.map((page, pi) => {
        const pageNo = pi + 1;
        const isLast = pageNo === pageCount;
        for (const l of page.lines) {
          if (l.kind !== "row") continue;
          carriedPcs += l.row.totalPairs;
          carriedAmount += l.row.amount;
          for (const sz of columns) carriedSizes = { ...carriedSizes, [sz]: (carriedSizes[sz] || 0) + (l.row.qtyBySize[sz] || 0) };
        }
        return (
          <React.Fragment key={pi}>
            {pi > 0 ? <div className="wsa4-gap" style={{ height: "6mm", background: "#e5e7eb" }} /> : null}
            <div
              className={`wsa4-page${landscape ? " wsa4-landscape-page" : ""}`}
              data-testid="wsa4-page"
              style={{
                width: sheetW,
                minHeight: sheetH,
                padding: "6mm",
                fontFamily: "'Segoe UI', Arial, Helvetica, sans-serif",
                color: INK,
                background: "#fff",
                boxSizing: "border-box",
                display: "flex",
                flexDirection: "column",
              }}
            >
              <div style={{ border: frame, flex: 1, display: "flex", flexDirection: "column", boxSizing: "border-box", minHeight: 0 }}>
                {header(pageNo)}
                {/* Items: product rows, colour, HSN and one column per size */}
                <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
                  <table className="wsa4-items" style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
                    {colgroup}
                    {tableHead}
                    <tbody>{page.lines.map(renderLine)}</tbody>
                  </table>
                  {/* Column lines run down to the totals */}
                  <table className="wsa4-filler" style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", flex: 1 }}>
                    {colgroup}
                    <tbody>
                      <tr style={{ height: "100%" }}>
                        {Array.from({ length: colSpanAll }, (_, i) => (
                          <td key={i} style={{ borderLeft: line, borderRight: line, padding: 0 }} />
                        ))}
                      </tr>
                    </tbody>
                  </table>
                  {isLast
                    ? totalsBand("total", columnQtyTotals, totalPcs, totalAmount)
                    : totalsBand("cf", carriedSizes, carriedPcs, roundInvoiceMoney(carriedAmount))}
                </div>
                {isLast ? finalFooter : null}
                {pageFooterBar(pageNo)}
              </div>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
};
