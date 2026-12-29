import React, { useLayoutEffect, useRef, useState } from "react";
import { normalizeGstTaxType, type GstTaxType } from "@/utils/gstRegisterUtils";
import { roundInvoiceMoney } from "@/utils/invoiceGstRateSlabs";
import { computeKrunalLines, estimateKrunalRowMm, type KrunalLine } from "@/utils/krunalA4Invoice";
import { computeSoniPayment, soniAmountInWords, soniPlaceOfSupply } from "@/utils/soniA4Invoice";
import { planMotasPages } from "@/components/invoice-templates/MotasA4Template";

interface InvoiceItem {
  sr: number;
  particulars: string;
  size: string;
  barcode: string;
  hsn: string;
  sp: number;
  qty: number;
  rate: number;
  mrp?: number;
  total: number;
  color?: string;
  gstPercent?: number;
  discountPercent?: number;
  uom?: string;
}

export interface SoniA4TemplateProps {
  businessName: string;
  address: string;
  mobile: string;
  email?: string;
  gstNumber?: string;
  logoUrl?: string;
  invoiceNumber: string;
  invoiceDate: Date;
  dueDate?: Date | string;
  customerName: string;
  customerAddress?: string;
  /** Ship-to address picked on the Sale Bill; blank = same as Bill To. */
  shippingAddress?: string;
  customerMobile?: string;
  customerGSTIN?: string;
  customerTransportDetails?: string;
  salesman?: string;
  taxType?: GstTaxType | string;
  items: InvoiceItem[];
  discount: number;
  saleReturnAdjust?: number;
  taxableAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  roundOff: number;
  grandTotal: number;
  /** Set when grandTotal already has the sale return taken off. */
  billNetAmount?: number | null;
  otherCharges?: number;
  pointsRedemptionValue?: number;
  paymentMethod?: string;
  paymentStatus?: string;
  cashAmount?: number;
  upiAmount?: number;
  cardAmount?: number;
  financeAmount?: number;
  paidAmount?: number;
  isCod?: boolean;
  termsConditions?: string[];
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
  qrCodeUrl?: string;
  upiId?: string;
  showBankDetails?: boolean;
  notes?: string;
  documentTitle?: string;
  customFooterText?: string;
  stampImageBase64?: string;
  stampSize?: "small" | "medium" | "large";
  copyLabel?: string;
  [key: string]: unknown;
}

/** Inside the 8 mm page padding: 297 − 16. */
const SONI_FRAME_MM = 281;

const INK = "#111";
const MUTED = "#555";
const RULE = "1px solid #222";
const HAIR = "1px solid #d4d4d4";
const BAND = "#e8e8e8";

const fmt = (n: number) => {
  const v = roundInvoiceMoney(n);
  return v.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
};
const money = (n: number) => `₹ ${fmt(n)}`;
const qtyText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, ""));
const clean = (v?: string | null) => (v && String(v).trim() ? String(v).trim() : "");
const dmy = (d?: Date | string | null) => {
  if (!d) return "";
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
};

/**
 * Soni A4 — clean tax invoice modelled on the SONI BROS (INDIA) bill: logo + shop header, grey
 * Invoice No / Date / Due Date / Salesman band, Bill To and Ship To side by side (Place of Supply),
 * Items · HSN · Qty · Rate · Tax (with %) · Amount, a Subtotal row, terms and bank on the left,
 * Taxable / GST / Round Off / Total and the payment details (each mode paid, received, balance or
 * COD to collect, mode of payment) on the right, amount in words and signatory. Long bills
 * continue on new A4 sheets that repeat the header.
 */
export const SoniA4Template: React.FC<SoniA4TemplateProps> = ({
  businessName,
  address,
  mobile,
  email,
  gstNumber,
  logoUrl,
  invoiceNumber,
  invoiceDate,
  dueDate,
  customerName,
  customerAddress,
  shippingAddress,
  customerMobile,
  customerGSTIN,
  customerTransportDetails,
  salesman,
  taxType: taxTypeProp = "exclusive",
  items,
  discount = 0,
  saleReturnAdjust = 0,
  taxableAmount = 0,
  cgstAmount = 0,
  sgstAmount = 0,
  igstAmount = 0,
  roundOff,
  grandTotal,
  billNetAmount,
  otherCharges = 0,
  pointsRedemptionValue = 0,
  paymentMethod,
  paymentStatus,
  cashAmount,
  upiAmount,
  cardAmount,
  financeAmount,
  paidAmount,
  isCod,
  termsConditions,
  bankDetails,
  qrCodeUrl,
  upiId,
  showBankDetails = true,
  notes,
  documentTitle,
  customFooterText,
  stampImageBase64,
  stampSize = "medium",
  copyLabel = "ORIGINAL FOR RECIPIENT",
}) => {
  const taxType = normalizeGstTaxType(taxTypeProp);
  const isNoGst = taxType === "no_gst";
  const { lines, slabs, isInterState: interByGstin, totals } = computeKrunalLines(items, {
    taxType: taxTypeProp,
    grandTotal,
    saleReturnAdjust,
    discount,
    sellerGstin: gstNumber,
    buyerGstin: customerGSTIN,
  });
  const billTaxes = (cgstAmount || 0) + (sgstAmount || 0) + (igstAmount || 0);
  const isInterState = billTaxes > 0.005 ? (igstAmount || 0) > 0.005 && (cgstAmount || 0) < 0.005 : interByGstin;

  // Bill totals come from the bill (they include a flat bill discount); line columns from the lines.
  const taxableShown = taxableAmount > 0.005 ? roundInvoiceMoney(taxableAmount) : totals.taxable;
  const billDiscount = roundInvoiceMoney(Math.max(0, totals.taxable - taxableShown));
  const taxShown = billTaxes > 0.005 ? roundInvoiceMoney(billTaxes) : totals.tax;
  const scale = totals.taxable > 0.005 ? taxableShown / totals.taxable : 1;
  const taxRows: Array<[string, number]> = isNoGst
    ? []
    : slabs.length === 0
      ? isInterState
        ? [["IGST", taxShown]]
        : [["CGST", taxShown / 2], ["SGST", taxShown / 2]]
      : slabs.flatMap((s): Array<[string, number]> =>
          isInterState
            ? [[`IGST @${s.gstPercent}%`, s.gst * scale]]
            : [
                [`CGST @${s.gstPercent / 2}%`, (s.gst * scale) / 2],
                [`SGST @${s.gstPercent / 2}%`, (s.gst * scale) / 2],
              ],
        );
  const showDisc = lines.some((l) => l.discAmt > 0.005);

  const amountDue = billNetAmount != null ? grandTotal : grandTotal - (saleReturnAdjust || 0);
  const pay = computeSoniPayment({
    amountDue,
    paymentMethod,
    paymentStatus,
    cashAmount,
    upiAmount,
    cardAmount,
    financeAmount,
    paidAmount,
    isCod,
  });

  const terms = (termsConditions || []).filter((t) => t?.trim());
  const bankName = clean(bankDetails?.bankName || bankDetails?.bank_name);
  const bankAc = clean(bankDetails?.accountNumber || bankDetails?.account_number);
  const bankIfsc = clean(bankDetails?.ifscCode || bankDetails?.ifsc_code);
  const bankHolder = clean(bankDetails?.accountHolder || bankDetails?.account_holder);
  const bankBranch = clean(bankDetails?.branch);
  const hasBank = Boolean(showBankDetails && (bankName || bankAc || bankIfsc || bankHolder || bankBranch));
  const stampW = stampSize === "small" ? "70px" : stampSize === "large" ? "120px" : "95px";

  const titleText = grandTotal < 0 ? "CREDIT NOTE" : clean(documentTitle) || "TAX INVOICE";
  const billTo = clean(customerAddress);
  const shipTo = clean(shippingAddress) || billTo;
  const placeOfSupply = soniPlaceOfSupply({ buyerGstin: customerGSTIN, sellerGstin: gstNumber, isInterState });
  const pointsValue = Math.max(0, Number(pointsRedemptionValue) || 0);
  const nonZero = (n: unknown) => Math.abs(Number(n) || 0) > 0.005;

  // ---- styles -------------------------------------------------------------------------------
  const gridTable: React.CSSProperties = { width: "100%", borderCollapse: "collapse", tableLayout: "fixed" };
  const colWidths: Array<string | undefined> = showDisc
    ? [undefined, "12%", "10%", "10%", "9%", "11%", "13%"]
    : [undefined, "13%", "11%", "11%", "12%", "14%"];
  const colGroup = (
    <colgroup>
      {colWidths.map((w, i) => (
        <col key={i} style={w ? { width: w } : undefined} />
      ))}
    </colgroup>
  );
  const th: React.CSSProperties = {
    padding: "7px 6px",
    fontSize: "11px",
    fontWeight: 700,
    textAlign: "right",
    letterSpacing: "0.3px",
    color: INK,
    borderTop: RULE,
    borderBottom: RULE,
  };
  const td: React.CSSProperties = {
    padding: "7px 6px",
    fontSize: "11px",
    lineHeight: 1.3,
    verticalAlign: "top",
    textAlign: "right",
    color: INK,
    borderBottom: HAIR,
    fontVariantNumeric: "tabular-nums",
  };
  const small: React.CSSProperties = { fontSize: "9px", color: MUTED };

  const tableHead = (
    <thead>
      <tr>
        <th style={{ ...th, textAlign: "left" }}>ITEMS</th>
        <th style={th}>HSN</th>
        <th style={th}>QTY.</th>
        <th style={th}>RATE</th>
        {showDisc ? <th style={th}>DISC.</th> : null}
        <th style={th}>TAX</th>
        <th style={th}>AMOUNT</th>
      </tr>
    </thead>
  );

  const renderRow = (l: KrunalLine) => (
    <tr key={l.sr}>
      <td style={{ ...td, textAlign: "left", wordBreak: "break-word" }}>{l.description}</td>
      <td style={td}>{l.hsn}</td>
      <td style={{ ...td, whiteSpace: "nowrap" }}>
        {qtyText(l.qty)} {l.unit.toUpperCase()}
      </td>
      <td style={td}>{fmt(l.basicRate)}</td>
      {showDisc ? (
        <td style={td}>
          {l.discAmt > 0.005 ? fmt(l.discAmt) : ""}
          {l.discAmt > 0.005 ? <div style={small}>({Math.round(l.discPct * 100) / 100}%)</div> : null}
        </td>
      ) : null}
      <td style={td}>
        {fmt(l.taxAmt)}
        <div style={small}>({l.taxPct}%)</div>
      </td>
      <td style={td}>{fmt(l.amount)}</td>
    </tr>
  );

  // ---- header (repeats on every page) -------------------------------------------------------
  const bandItem = (k: string, v: string, testId?: string) =>
    v ? (
      <div style={{ fontSize: "11.5px", whiteSpace: "nowrap" }} data-testid={testId}>
        <span style={{ fontWeight: 700 }}>{k}: </span>
        <span>{v}</span>
      </div>
    ) : null;

  const partyBlock = (heading: string, name: string, addr: string, extra: Array<[string, string]>) => (
    <div style={{ flex: 1, minWidth: 0, paddingRight: "10px" }}>
      <div style={{ fontSize: "11px", fontWeight: 700, marginBottom: "4px" }}>{heading}</div>
      <div style={{ fontSize: "12px", fontWeight: 700, marginBottom: "3px" }}>{name}</div>
      {addr ? <div style={{ fontSize: "10.5px", lineHeight: 1.4, whiteSpace: "pre-line" }}>{addr}</div> : null}
      {extra
        .filter(([, v]) => clean(v))
        .map(([k, v]) => (
          <div key={k} style={{ fontSize: "10.5px", lineHeight: 1.45 }}>
            {k}: {v}
          </div>
        ))}
    </div>
  );

  const header = (
    <div className="soni-a4-header">
      <div style={{ display: "flex", gap: "14px", alignItems: "center", paddingBottom: "10px" }}>
        {logoUrl ? (
          <img src={logoUrl} alt="" style={{ width: "24mm", height: "24mm", objectFit: "contain", flexShrink: 0 }} />
        ) : null}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: "22px", fontWeight: 800, lineHeight: 1.15, textTransform: "uppercase" }} data-testid="soni-business-name">
            {businessName}
          </div>
          {clean(address) ? (
            <div style={{ fontSize: "10.5px", lineHeight: 1.35, whiteSpace: "pre-line", marginTop: "3px" }}>{address}</div>
          ) : null}
          <div style={{ fontSize: "10.5px", marginTop: "2px", display: "flex", gap: "16px", flexWrap: "wrap" }}>
            {clean(mobile) ? (
              <span>
                <b>Mobile:</b> {mobile}
              </span>
            ) : null}
            {clean(gstNumber) ? (
              <span>
                <b>GSTIN:</b> {gstNumber}
              </span>
            ) : null}
          </div>
          {clean(email) ? (
            <div style={{ fontSize: "10.5px" }}>
              <b>Email:</b> {email}
            </div>
          ) : null}
        </div>
      </div>
      <div style={{ borderTop: "4px solid #111" }} />
      <div
        style={{
          background: BAND,
          padding: "8px 10px",
          display: "flex",
          justifyContent: "space-between",
          gap: "10px",
          flexWrap: "wrap",
        }}
      >
        {bandItem("Invoice No.", clean(invoiceNumber), "soni-invoice-no")}
        {bandItem("Invoice Date", dmy(invoiceDate))}
        {dueDate && dmy(dueDate) && dmy(dueDate) !== dmy(invoiceDate) ? bandItem("Due Date", dmy(dueDate)) : null}
        {bandItem("Salesman", clean(salesman), "soni-salesman")}
      </div>
      <div style={{ display: "flex", padding: "10px 0 10px" }}>
        {partyBlock("BILL TO", customerName || "Walk-in Customer", billTo, [
          ["Mobile", clean(customerMobile)],
          ["GSTIN", clean(customerGSTIN)],
          ["Place of Supply", placeOfSupply],
        ])}
        <div data-testid="soni-ship-to" style={{ flex: 1, minWidth: 0, display: "flex" }}>
          {partyBlock("SHIP TO", customerName || "Walk-in Customer", shipTo, [["Transport", clean(customerTransportDetails)]])}
        </div>
      </div>
    </div>
  );

  // ---- closing (last page) ------------------------------------------------------------------
  const sumRow = (k: string, v: string, opts: { bold?: boolean; top?: boolean; testId?: string } = {}) => (
    <tr key={k}>
      <td
        style={{
          fontSize: "11px",
          textAlign: "right",
          padding: "2px 12px 2px 0",
          fontWeight: opts.bold ? 700 : 400,
          borderTop: opts.top ? HAIR : undefined,
          paddingTop: opts.top ? "5px" : "2px",
        }}
      >
        {k}
      </td>
      <td
        data-testid={opts.testId}
        style={{
          fontSize: "11px",
          textAlign: "right",
          padding: "2px 0",
          whiteSpace: "nowrap",
          fontWeight: opts.bold ? 700 : 400,
          borderTop: opts.top ? HAIR : undefined,
          paddingTop: opts.top ? "5px" : "2px",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {v}
      </td>
    </tr>
  );

  const closing = (
    <div className="soni-a4-closing">
      <table style={gridTable}>
        {colGroup}
        <tbody>
          <tr>
            <td style={{ ...td, textAlign: "left", fontWeight: 700, borderTop: RULE, borderBottom: RULE }}>SUBTOTAL</td>
            <td style={{ ...td, borderTop: RULE, borderBottom: RULE }} />
            <td style={{ ...td, fontWeight: 700, borderTop: RULE, borderBottom: RULE }} data-testid="soni-total-qty">
              {qtyText(totals.qty)}
            </td>
            <td style={{ ...td, borderTop: RULE, borderBottom: RULE }} />
            {showDisc ? (
              <td style={{ ...td, fontWeight: 700, borderTop: RULE, borderBottom: RULE }}>{money(totals.lineDiscount)}</td>
            ) : null}
            <td style={{ ...td, fontWeight: 700, borderTop: RULE, borderBottom: RULE }}>{money(totals.tax)}</td>
            <td style={{ ...td, fontWeight: 700, borderTop: RULE, borderBottom: RULE }}>{money(totals.amount)}</td>
          </tr>
        </tbody>
      </table>

      <div style={{ display: "flex", gap: "18px", paddingTop: "10px" }}>
        {/* Terms, notes, bank */}
        <div style={{ flex: 1, minWidth: 0 }}>
          {terms.length > 0 ? (
            <>
              <div style={{ fontSize: "11px", fontWeight: 700, marginBottom: "3px" }}>TERMS AND CONDITIONS</div>
              {terms.map((t, i) => (
                <div key={i} style={{ fontSize: "10px", lineHeight: 1.4, marginBottom: "3px", whiteSpace: "pre-line" }}>
                  {/^\d+[.)]/.test(t.trim()) ? t : `${i + 1}. ${t}`}
                </div>
              ))}
            </>
          ) : null}
          {clean(notes) ? (
            <div style={{ marginTop: "6px" }}>
              <div style={{ fontSize: "11px", fontWeight: 700, marginBottom: "2px" }}>NOTES</div>
              <div style={{ fontSize: "10px", lineHeight: 1.4, whiteSpace: "pre-line" }}>{notes}</div>
            </div>
          ) : null}
          {hasBank || qrCodeUrl ? (
            <div style={{ marginTop: "8px", display: "flex", gap: "10px", alignItems: "flex-start" }} data-testid="soni-bank">
              {hasBank ? (
                <div style={{ fontSize: "10px", lineHeight: 1.45 }}>
                  <div style={{ fontSize: "11px", fontWeight: 700, marginBottom: "2px" }}>BANK DETAILS</div>
                  {bankHolder ? <div>Name: {bankHolder}</div> : null}
                  {bankName ? <div>Bank: {bankName}</div> : null}
                  {bankAc ? <div>A/c No.: {bankAc}</div> : null}
                  {bankIfsc ? <div>IFSC: {bankIfsc}</div> : null}
                  {bankBranch ? <div>Branch: {bankBranch}</div> : null}
                </div>
              ) : null}
              {qrCodeUrl ? (
                <div style={{ textAlign: "center" }}>
                  <img src={qrCodeUrl} alt="" style={{ width: "24mm", height: "24mm" }} />
                  {upiId ? <div style={{ fontSize: "8.5px" }}>{upiId}</div> : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Totals and payment */}
        <div style={{ width: "88mm", flexShrink: 0 }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <tbody>
              {billDiscount > 0.005 ? sumRow("Discount", `- ${money(billDiscount)}`) : null}
              {sumRow("Taxable Amount", money(taxableShown))}
              {taxRows.map(([k, v]) => sumRow(k, money(v)))}
              {nonZero(otherCharges) ? sumRow("Other Charges", money(otherCharges)) : null}
              {saleReturnAdjust > 0.005 ? sumRow("Less: Sale Return", `- ${money(saleReturnAdjust)}`) : null}
              {pointsValue > 0.005 ? sumRow("Less: Points", `- ${money(pointsValue)}`) : null}
              {nonZero(roundOff) ? sumRow("Round Off", money(Number(roundOff))) : null}
              {sumRow("Total Amount", money(amountDue), { bold: true, top: true, testId: "soni-total" })}
            </tbody>
          </table>

          <div data-testid="soni-payment" style={{ marginTop: "6px", border: HAIR, borderRadius: "4px", padding: "5px 8px" }}>
            <div style={{ fontSize: "10.5px", fontWeight: 700, marginBottom: "2px", display: "flex", justifyContent: "space-between" }}>
              <span>PAYMENT DETAILS</span>
              {pay.modeText ? (
                <span data-testid="soni-payment-mode" style={{ fontWeight: 700 }}>
                  {pay.modeText}
                </span>
              ) : null}
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <tbody>
                {pay.modes.map((m) => sumRow(m.label, money(m.amount)))}
                {sumRow("Received Amount", money(pay.received), { top: pay.modes.length > 0 })}
                {pay.codToCollect > 0.005
                  ? sumRow("COD to collect", money(pay.codToCollect), { bold: true, testId: "soni-cod" })
                  : sumRow("Balance", money(pay.balance), { bold: true, testId: "soni-balance" })}
              </tbody>
            </table>
          </div>

          <div style={{ textAlign: "right", marginTop: "8px" }}>
            <div style={{ fontSize: "11px", fontWeight: 700 }}>Total Amount (in words)</div>
            <div style={{ fontSize: "10.5px" }}>{soniAmountInWords(amountDue)}</div>
          </div>

          <div style={{ textAlign: "right", marginTop: "14px" }}>
            {stampImageBase64 ? (
              <img src={stampImageBase64} alt="" style={{ width: stampW, maxHeight: "18mm", objectFit: "contain" }} />
            ) : (
              <div style={{ height: "14mm" }} />
            )}
            <div style={{ fontSize: "10px" }}>For {businessName}</div>
            <div style={{ fontSize: "10.5px", fontWeight: 700 }}>Authorised Signatory</div>
          </div>
        </div>
      </div>
    </div>
  );

  // ---- pages: measure once per content change, then fill each sheet ---------------------------
  const layoutKey = JSON.stringify([
    lines.map((l) => [l.description, l.hsn, l.discAmt > 0.005]),
    businessName,
    address,
    email,
    mobile,
    gstNumber,
    logoUrl,
    customerName,
    billTo,
    shipTo,
    customerMobile,
    customerGSTIN,
    customerTransportDetails,
    salesman,
    terms,
    notes,
    hasBank,
    taxRows.length,
    pay.modes.length,
    qrCodeUrl,
    stampImageBase64,
  ]);
  const measureRef = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<{
    key: string;
    sizes: { headerMm: number; theadMm: number; closingMm: number; rowsMm: number[] } | null;
  } | null>(null);
  const needsMeasure = measured?.key !== layoutKey;

  useLayoutEffect(() => {
    if (!needsMeasure) return;
    const box = measureRef.current;
    const px = (el: Element | null | undefined) => ((el as HTMLElement | null)?.offsetHeight || 0) * (25.4 / 96);
    const headerMm = px(box?.querySelector(".soni-a4-titlebar")) + px(box?.querySelector(".soni-a4-header"));
    const theadMm = px(box?.querySelector("thead"));
    const closingMm = px(box?.querySelector(".soni-a4-closing"));
    const rowsMm = Array.from(box?.querySelectorAll("tbody.soni-a4-measure-rows > tr") || []).map((tr) => px(tr));
    const ok = headerMm > 0 && theadMm > 0 && closingMm > 0 && rowsMm.length === lines.length && rowsMm.every((h) => h > 0);
    setMeasured({ key: layoutKey, sizes: ok ? { headerMm, theadMm, closingMm, rowsMm } : null });
  }, [needsMeasure, layoutKey, lines.length]);

  const sizes = measured?.key === layoutKey ? measured.sizes : null;
  const pages = sizes
    ? planMotasPages(sizes.rowsMm, {
        headerMm: sizes.headerMm,
        theadMm: sizes.theadMm,
        closingMm: sizes.closingMm,
        frameMm: SONI_FRAME_MM,
        slackMm: 3,
      })
    : planMotasPages(
        lines.map((l) => estimateKrunalRowMm(l.description) + 2),
        { headerMm: 78, theadMm: 9, closingMm: 100, frameMm: SONI_FRAME_MM, slackMm: 6 },
      );
  const pageCount = pages.length;

  const titleBar = (
    <div className="soni-a4-titlebar" style={{ display: "flex", alignItems: "center", gap: "8px", paddingBottom: "8px" }}>
      <span style={{ fontSize: "12px", fontWeight: 800, letterSpacing: "0.3px" }}>{titleText}</span>
      <span style={{ fontSize: "9.5px", fontWeight: 600, color: MUTED, border: "1px solid #999", padding: "1px 5px" }}>{copyLabel}</span>
    </div>
  );

  return (
    <div className="soni-a4-invoice-root" style={{ position: "relative", width: "210mm", background: "#fff", color: INK }}>
      <style>{`
        /* The app's screen table style (big padding, grey stripes, uppercase grey headers) must not reach this sheet. */
        .soni-a4-invoice-root table { border-spacing: 0; }
        .soni-a4-invoice-root th,
        .soni-a4-invoice-root td {
          letter-spacing: normal;
          text-transform: none;
          color: ${INK};
        }
        .soni-a4-invoice-root tbody tr,
        .soni-a4-invoice-root tbody tr:nth-child(even),
        .soni-a4-invoice-root tbody tr:hover { background: transparent !important; cursor: default; }
        @media print {
          @page { size: A4 portrait; margin: 0; }
          .soni-a4-invoice-root { width: 210mm !important; margin: 0 !important; padding: 0 !important; }
          .soni-a4-page { margin: 0 !important; box-shadow: none !important; }
          .soni-a4-page:not(:last-child) { page-break-after: always; break-after: page; }
          .soni-a4-measure { display: none !important; }
          .soni-a4-invoice-root,
          .soni-a4-invoice-root * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>
      {needsMeasure ? (
        <div
          ref={measureRef}
          className="soni-a4-measure"
          aria-hidden="true"
          style={{
            position: "absolute",
            left: "-10000px",
            top: 0,
            width: "194mm",
            visibility: "hidden",
            pointerEvents: "none",
            fontFamily: "Arial, Helvetica, sans-serif",
            color: INK,
          }}
        >
          {titleBar}
          {header}
          <table style={gridTable}>
            {colGroup}
            {tableHead}
            <tbody className="soni-a4-measure-rows">{lines.map(renderRow)}</tbody>
          </table>
          {closing}
        </div>
      ) : null}
      {pages.map((pageIdx, p) => {
        const isLast = p === pageCount - 1;
        return (
          <div
            key={p}
            className="soni-a4-page"
            style={{
              width: "210mm",
              height: "297mm",
              padding: "8mm",
              boxSizing: "border-box",
              overflow: "hidden",
              background: "#fff",
              fontFamily: "Arial, Helvetica, sans-serif",
              color: INK,
            }}
          >
            <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
              {titleBar}
              {header}
              <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
                <table style={gridTable}>
                  {colGroup}
                  {tableHead}
                  <tbody>{pageIdx.map((i) => renderRow(lines[i]))}</tbody>
                </table>
                <div style={{ flex: 1 }} />
                {isLast ? closing : null}
              </div>
              <div
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "5mm", fontSize: "9px", color: MUTED }}
              >
                <span>{clean(customFooterText) || "This is a computer generated invoice"}</span>
                <span data-testid="soni-page-no">
                  {isLast ? "" : "Continued...  "}
                  {pageCount > 1 ? `Page ${p + 1} of ${pageCount}` : ""}
                </span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default SoniA4Template;
