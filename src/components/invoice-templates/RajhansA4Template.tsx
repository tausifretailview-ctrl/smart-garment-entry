import React, { useLayoutEffect, useRef, useState } from "react";
import { normalizeGstTaxType, type GstTaxType } from "@/utils/gstRegisterUtils";
import { roundInvoiceMoney } from "@/utils/invoiceGstRateSlabs";
import { krunalStateLabel } from "@/utils/krunalA4Invoice";
import { formatInvoicePaymentModeFallback } from "@/utils/invoicePaymentModeDisplay";
import { formatCustomerPoRef, type SaleB2BDetails } from "@/utils/industrialMode";
import {
  RAJHANS_A4_COPY_LABELS,
  computeRajhansInvoice,
  estimateRajhansRowMm,
  rajhansAmountInWords,
  rajhansDate,
  rajhansDiscountPercent,
  rajhansSplitUdyam,
  rajhansTotalQtyUnit,
  type RajhansLine,
} from "@/utils/rajhansA4Invoice";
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
  style?: string;
  gstPercent?: number;
  discountPercent?: number;
  uom?: string;
}

export interface RajhansA4TemplateProps {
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
  b2bDetails?: SaleB2BDetails | null;
  salesman?: string;
  paymentMethod?: string;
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
  otherCharges?: number;
  pointsRedemptionValue?: number;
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
  /** Copies printed one after another; the online invoice shows only the first. */
  copyLabels?: readonly string[];
  [key: string]: unknown;
}

/** Inside the 7 mm page padding: 297 − 14. */
const RAJHANS_FRAME_MM = 283;

const INK = "#000";
/** Colour look for the WhatsApp PDF (Rajhans, Dec 2026): navy frame and bands, light blue fills. */
const NAVY = "#0b3a5b";
const TINT = "#e3edf7";
const LINE = `1px solid ${NAVY}`;
/** Column lines through the items, thin and grey as on the Tally bill (Rajhans, 23 Dec 2026). */
const GRID = "1px solid #9aa3ad";
/** Shade of every second product row. */
const ROW_SHADE = "#ececec";

/**
 * ₹ drawn as a small picture: the WhatsApp PDF is drawn by the phone/PC browser, and some of them
 * have no ₹ in the bold font, which printed an empty box (Rajhans, 23 Dec 2026).
 */
const Rupee: React.FC = () => (
  <svg
    viewBox="0 0 10 14"
    aria-label="₹"
    role="img"
    style={{ display: "inline-block", width: "0.55em", height: "0.8em", verticalAlign: "-0.05em", marginRight: "0.25em" }}
  >
    <path d="M1 1.5h8M1 4.6h8M2.4 1.5h2.2a3 3 0 0 1 0 6.2H2.2L7.6 13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const fmt = (n: number) =>
  roundInvoiceMoney(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, ""));
const clean = (v?: string | null) => (v && String(v).trim() ? String(v).trim() : "");

/**
 * Rajhans A4 — the Tally bill layout of the shop's suppliers (KRAZYKAT KNITWEAR sample):
 * shop header with the logo at both sides (a Udyam No. typed in the address prints after the GSTIN), Buyer (Bill
 * to) beside the invoice details grid, items with ART No. / Size / Quantity / Rate / Disc % /
 * Amount, a flat bill discount, GST and round off written under the items, the Total row, amount
 * in words, the GST table with the UPI QR, bank details and the authorised signatory. Long bills
 * continue on new A4 sheets that repeat the header; original and duplicate print one after the
 * other.
 */
export const RajhansA4Template: React.FC<RajhansA4TemplateProps> = ({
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
  b2bDetails,
  salesman,
  paymentMethod,
  taxType: taxTypeProp = "inclusive",
  items,
  discount = 0,
  saleReturnAdjust = 0,
  taxableAmount = 0,
  cgstAmount = 0,
  sgstAmount = 0,
  igstAmount = 0,
  roundOff,
  grandTotal,
  otherCharges = 0,
  pointsRedemptionValue = 0,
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
  copyLabels = RAJHANS_A4_COPY_LABELS,
}) => {
  const isNoGst = normalizeGstTaxType(taxTypeProp) === "no_gst";
  const { lines, isInterState, taxRows, totals } = computeRajhansInvoice(items, {
    taxType: taxTypeProp,
    grandTotal,
    saleReturnAdjust,
    discount,
    sellerGstin: gstNumber,
    buyerGstin: customerGSTIN,
    taxableAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
  });
  const showArtNo = lines.some((l) => l.artNo);
  const totalUnit = rajhansTotalQtyUnit(lines);

  const bankName = clean(bankDetails?.bankName || bankDetails?.bank_name);
  const bankAc = clean(bankDetails?.accountNumber || bankDetails?.account_number);
  const bankIfsc = clean(bankDetails?.ifscCode || bankDetails?.ifsc_code);
  const bankHolder = clean(bankDetails?.accountHolder || bankDetails?.account_holder);
  const bankBranch = clean(bankDetails?.branch);
  const hasBank = Boolean(showBankDetails && (bankName || bankAc || bankIfsc || bankHolder || bankBranch));
  const stampW = stampSize === "small" ? "70px" : stampSize === "large" ? "120px" : "95px";

  // A "Subject to … jurisdiction" term prints under the bill, as on the Tally bill; the rest
  // go in the declaration box.
  const allTerms = (termsConditions || []).map((t) => clean(t)).filter(Boolean);
  const jurisdiction = allTerms.find((t) => /jurisdiction/i.test(t)) || "";
  const terms = allTerms.filter((t) => t !== jurisdiction);

  const titleText = grandTotal < 0 ? "Credit Note" : clean(documentTitle) || "Tax Invoice";
  const billTo = clean(customerAddress);
  const shipTo = clean(shippingAddress);
  const shipsElsewhere = Boolean(shipTo && shipTo !== billTo);
  const buyerState = krunalStateLabel(customerGSTIN);
  const sellerState = krunalStateLabel(gstNumber);
  const stateLine = (gstin?: string | null) => {
    const label = krunalStateLabel(gstin);
    const m = label.match(/^(.*) \[(\d+)\]$/);
    return m ? `${m[1]}, Code : ${m[2]}` : label;
  };
  const pointsValue = Math.max(0, Number(pointsRedemptionValue) || 0);
  // A pay-later bill prints as "Credit" (Rajhans, Dec 2026).
  const paymentMode = clean(formatInvoicePaymentModeFallback(paymentMethod));
  const payment = [paymentMode === "Pay Later" ? "Credit" : paymentMode, dueDate && rajhansDate(dueDate) !== rajhansDate(invoiceDate) ? `Due ${rajhansDate(dueDate)}` : ""]
    .filter(Boolean)
    .join(" · ");
  // Udyam No. typed into the shop address (Rajhans, Dec 2026) prints after the GSTIN instead.
  const { address: shopAddress, udyam } = rajhansSplitUdyam(address);

  // ---- columns ------------------------------------------------------------------------------
  type Col = { key: string; title: React.ReactNode; width?: string };
  const cols: Col[] = [
    { key: "sl", title: <>Sl<br />No.</>, width: "5%" },
    ...(showArtNo ? [{ key: "art", title: "ART No.", width: "9%" }] : []),
    { key: "desc", title: "Description of Goods" },
    { key: "hsn", title: "HSN/SAC", width: "10%" },
    { key: "size", title: "Size", width: "7%" },
    { key: "qty", title: "Quantity", width: "12.5%" },
    // No Disc % per product: only the total discount under the items (Rajhans, 23 Dec 2026).
    { key: "rate", title: "Rate", width: "11%" },
    { key: "amt", title: "Amount", width: "15%" },
  ];
  const n = cols.length;
  const idx = (key: string) => cols.findIndex((c) => c.key === key);
  const gridTable: React.CSSProperties = { width: "100%", borderCollapse: "collapse", tableLayout: "fixed" };
  const colGroup = (
    <colgroup>
      {cols.map((c) => (
        <col key={c.key} style={c.width ? { width: c.width } : undefined} />
      ))}
    </colgroup>
  );
  const edge = (i: number): React.CSSProperties =>
    i === 0 ? { borderLeft: "none" } : i === n - 1 ? { borderRight: "none" } : {};
  const td: React.CSSProperties = {
    borderLeft: GRID,
    borderRight: GRID,
    padding: "2px 5px",
    fontSize: "12px",
    lineHeight: 1.3,
    verticalAlign: "top",
    color: INK,
  };
  const num: React.CSSProperties = { ...td, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
  const small: React.CSSProperties = { fontSize: "10px", lineHeight: 1.2, color: NAVY, fontWeight: 600 };

  // ---- header (repeats on every page) -------------------------------------------------------
  const detailCell = (labelText: string, valueText: string, testId?: string, last = false) => (
    <div style={{ flex: 1, minWidth: 0, padding: "2px 5px", borderRight: last ? "none" : LINE, minHeight: "9mm", boxSizing: "border-box" }}>
      <div style={small}>{labelText}</div>
      <div style={{ fontSize: "12px", fontWeight: 700, lineHeight: 1.3, wordBreak: "break-word" }} data-testid={testId}>
        {valueText}
      </div>
    </div>
  );
  const detailRow = (a: [string, string, string?], b: [string, string, string?], lastRow = false) => (
    <div style={{ display: "flex", borderBottom: lastRow ? "none" : LINE }}>
      {detailCell(a[0], a[1], a[2])}
      {detailCell(b[0], b[1], b[2], true)}
    </div>
  );

  const party = (heading: string, address: string, testId: string) => (
    <div style={{ padding: "2px 6px" }} data-testid={testId}>
      <div style={small}>{heading}</div>
      <div style={{ fontSize: "13.5px", fontWeight: 800, textTransform: "uppercase", lineHeight: 1.3 }}>{customerName || "Walk-in Customer"}</div>
      {address ? <div style={{ fontSize: "12px", lineHeight: 1.35, whiteSpace: "pre-line", textTransform: "uppercase" }}>{address}</div> : null}
      <table style={{ borderCollapse: "collapse", marginTop: "1px" }}>
        <tbody>
          {(
            [
              ["Mobile", clean(customerMobile)],
              ["GSTIN/UIN", clean(customerGSTIN)],
              ["State Name", buyerState ? stateLine(customerGSTIN) : ""],
            ] as Array<[string, string]>
          )
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <tr key={k}>
                <td style={{ fontSize: "12px", paddingRight: "8px", whiteSpace: "nowrap" }}>{k}</td>
                <td style={{ fontSize: "12px", fontWeight: k === "GSTIN/UIN" || k === "Mobile" ? 700 : 400 }}>: {v}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );

  const header = (
    <div className="rajhans-a4-header">
      {/* Shop: logo at both sides, name and address centred */}
      <div style={{ position: "relative", borderBottom: LINE, padding: "5px 8px 5px", minHeight: "27mm", boxSizing: "border-box", background: "linear-gradient(#ffffff, #f3f8fc)" }}>
        {logoUrl
          ? (["left", "right"] as const).map((side) => (
              <img
                key={side}
                src={logoUrl}
                alt=""
                data-testid={`rajhans-logo-${side}`}
                style={{ position: "absolute", [side]: "6px", top: "5px", width: "30mm", height: "22mm", objectFit: "contain" }}
              />
            ))
          : null}
        <div style={{ textAlign: "center", padding: logoUrl ? "0 33mm" : "0 4mm" }}>
          <div style={{ fontSize: "30px", fontWeight: 900, lineHeight: 1.1, textTransform: "uppercase", letterSpacing: "1.5px", color: NAVY }} data-testid="rajhans-shop-name">
            {businessName}
          </div>
          {shopAddress ? (
            <div style={{ fontSize: "12px", fontWeight: 600, lineHeight: 1.35, whiteSpace: "pre-line", textTransform: "uppercase", marginTop: "2px" }} data-testid="rajhans-shop-address">
              {shopAddress}
            </div>
          ) : null}
          {mobile || email ? (
            <div style={{ fontSize: "12px", lineHeight: 1.35 }}>
              {mobile ? <><b>Mob :</b> {mobile}</> : ""}
              {mobile && email ? ", " : ""}
              {email ? <><b>E-Mail :</b> {email}</> : ""}
            </div>
          ) : null}
          {gstNumber || udyam ? (
            <div
              style={{ display: "inline-block", marginTop: "3px", padding: "2px 10px", borderRadius: "3px", background: TINT, color: NAVY, fontSize: "12px", fontWeight: 800, lineHeight: 1.35 }}
              data-testid="rajhans-shop-gstin"
            >
              {[
                gstNumber ? `GSTIN No : ${gstNumber}` : "",
                udyam ? `UDYAM NO : ${udyam}` : "",
                gstNumber && sellerState ? `State Name : ${stateLine(gstNumber)}` : "",
              ]
                .filter(Boolean)
                .map((part, i, all) => (
                  <React.Fragment key={i}>
                    {/* Each part stays whole; a narrow header breaks the line after a comma. */}
                    <span style={{ whiteSpace: "nowrap" }}>
                      {part}
                      {i < all.length - 1 ? "," : ""}
                    </span>
                    {i < all.length - 1 ? " " : ""}
                  </React.Fragment>
                ))}
            </div>
          ) : null}
        </div>
      </div>
      {/* Buyer | invoice details */}
      <div style={{ display: "flex", borderBottom: LINE }}>
        <div style={{ width: "50%", flexShrink: 0, borderRight: LINE, display: "flex", flexDirection: "column" }}>
          {shipsElsewhere ? (
            <>
              {party("Consignee (Ship to)", shipTo, "rajhans-ship-to")}
              <div style={{ borderTop: LINE }} />
            </>
          ) : null}
          {party("Buyer (Bill to)", billTo, "rajhans-bill-to")}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          {detailRow(["Invoice No.", invoiceNumber, "rajhans-invoice-no"], ["Dated", rajhansDate(invoiceDate), "rajhans-date"])}
          {detailRow(["Delivery Note", ""], ["Mode/Terms of Payment", payment, "rajhans-payment"])}
          {/* No "Other References" or "Delivery Note Date" (Rajhans, Dec 2026). */}
          {detailRow(["Reference No. & Date.", formatCustomerPoRef(b2bDetails)], ["Destination", ""], true)}
        </div>
      </div>
    </div>
  );

  const tableHead = (
    <thead>
      <tr>
        {cols.map((c, i) => (
          <th
            key={c.key}
            style={{
              borderLeft: GRID,
              borderRight: GRID,
              borderBottom: LINE,
              padding: "4px 3px",
              fontSize: "12px",
              fontWeight: 800,
              textAlign: "center",
              verticalAlign: "middle",
              lineHeight: 1.15,
              color: "#000",
              background: TINT,
              ...edge(i),
            }}
          >
            {c.title}
          </th>
        ))}
      </tr>
    </thead>
  );

  // Every second product row light grey, as on the Tally bill (Rajhans, 23 Dec 2026). Set on the
  // cells: the scoped reset clears row backgrounds.
  const renderRow = (l: RajhansLine) => (
    <tr key={l.sr}>
      {cols.map((c, i) => {
        const e: React.CSSProperties = { ...edge(i), ...(l.sr % 2 === 0 ? { background: ROW_SHADE, backgroundClip: "padding-box" } : {}) };
        switch (c.key) {
          case "sl":
            return <td key={c.key} style={{ ...td, textAlign: "center", ...e }}>{l.sr}</td>;
          case "art":
            return <td key={c.key} style={{ ...td, ...e }}>{l.artNo}</td>;
          case "desc":
            return (
              <td key={c.key} style={{ ...td, fontWeight: 700, wordBreak: "break-word", ...e }}>
                {l.description}
                {l.note ? (
                  <div style={{ fontWeight: 400, fontStyle: "italic", fontSize: "10.5px", lineHeight: 1.25, paddingLeft: "10px" }} data-testid="rajhans-line-note">
                    {l.note}
                  </div>
                ) : null}
              </td>
            );
          case "hsn":
            return <td key={c.key} style={{ ...td, ...e }}>{l.hsn}</td>;
          case "size":
            return <td key={c.key} style={{ ...td, textAlign: "center", ...e }}>{l.size}</td>;
          case "qty":
            return (
              <td key={c.key} style={{ ...num, fontWeight: 700, ...e }}>
                {qtyText(l.qty)} {l.unit}
              </td>
            );
          case "rate":
            return <td key={c.key} style={{ ...num, ...e }}>{fmt(l.rate)}</td>;
          default:
            // Qty × Rate: the discount is taken once, under the items.
            return <td key={c.key} style={{ ...num, fontWeight: 700, ...e }}>{fmt(l.gross)}</td>;
        }
      })}
    </tr>
  );

  // ---- under the items (last page): trade discount, GST, round off -------------------------
  type SumRow = { label: string; less?: boolean; rate?: string; value: string; rule?: boolean; testId?: string };
  // Line discounts (on RAJHANS inclusive bills: the GST inside the price) are spelled out under the
  // items as on the suppliers' bills (Dec 2026): Gross Amount, Discount 4.76 %, Taxable Amount.
  // One Discount line (23 Dec 2026): line discounts and a flat bill discount together, so no
  // second "Discount 0 %" line for a few paise; a rate that rounds to 0 % is not printed.
  const showGross = totals.lineDiscount > 0.005;
  // One GST rate on the bill: printed beside SGST/CGST as on the Tally bill.
  const oneRate = taxRows.length === 1 ? taxRows[0].rate : 0;
  const pctText = (p: string | null) => (p && Number(p) > 0 ? `${p} %` : "");
  const sumRows: SumRow[] = [
    ...(showGross
      ? [
          { label: "Gross Amount", value: fmt(totals.gross), rule: true, testId: "rajhans-gross-amount" },
          {
            label: "Discount",
            less: true,
            rate: pctText(rajhansDiscountPercent(totals.gross, totals.totalDiscount)),
            value: `(-)${fmt(totals.totalDiscount)}`,
            testId: "rajhans-line-discount",
          },
        ]
      : [
          { label: "", value: fmt(totals.amount), rule: true, testId: "rajhans-items-amount" },
          ...(totals.discount > 0.005
            ? [{ label: "Discount", less: true, rate: pctText(totals.discountPercent), value: `(-)${fmt(totals.discount)}`, testId: "rajhans-discount" }]
            : []),
        ]),
    ...(showGross ? [{ label: "Taxable Amount", value: fmt(totals.taxable), rule: true, testId: "rajhans-taxable-amount" }] : []),
    ...(otherCharges > 0.005 ? [{ label: "Other Charges", value: fmt(otherCharges) }] : []),
    ...(isNoGst
      ? []
      : isInterState
        ? [{ label: "IGST", rate: oneRate ? `${oneRate} %` : "", value: fmt(totals.igst), testId: "rajhans-igst" }]
        : [
            { label: "SGST", rate: oneRate ? `${oneRate / 2} %` : "", value: fmt(totals.sgst), testId: "rajhans-sgst" },
            { label: "CGST", rate: oneRate ? `${oneRate / 2} %` : "", value: fmt(totals.cgst), testId: "rajhans-cgst" },
          ]),
    ...(saleReturnAdjust > 0.005 ? [{ label: "Sale Return", less: true, value: `(-)${fmt(saleReturnAdjust)}` }] : []),
    ...(pointsValue > 0.005 ? [{ label: "Points Redeemed", less: true, value: `(-)${fmt(pointsValue)}` }] : []),
    ...(Math.abs(Number(roundOff) || 0) > 0.004
      ? [{ label: "Round Off", value: `${Number(roundOff) < 0 ? "(-)" : ""}${fmt(Math.abs(Number(roundOff)))}` }]
      : []),
  ];
  const lessShown = sumRows.findIndex((r) => r.less);
  const summary = (
    <table style={gridTable} className="rajhans-a4-summary">
      {colGroup}
      <tbody>
        {sumRows.map((r, k) => (
          <tr key={k}>
            {cols.map((c, i) => {
              const e = edge(i);
              if (c.key === "desc") {
                return (
                  <td key={c.key} style={{ ...td, ...e, fontWeight: 700, fontStyle: "italic" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}>
                      <span style={{ fontWeight: 400, fontStyle: "normal" }}>{k === lessShown ? "Less :" : ""}</span>
                      <span>{r.label}</span>
                    </div>
                  </td>
                );
              }
              if (c.key === "rate") return <td key={c.key} style={{ ...num, ...e }}>{r.rate || ""}</td>;
              if (c.key === "amt") {
                return (
                  <td
                    key={c.key}
                    // Only set borderTop/paddingTop on rule rows: an undefined paddingTop wipes the padding,
                    // which lifted the amounts above their labels.
                    style={{ ...num, ...e, fontWeight: 700, ...(r.rule ? { borderTop: GRID } : {}) }}
                    data-testid={r.testId}
                  >
                    {r.value}
                  </td>
                );
              }
              return <td key={c.key} style={{ ...td, ...e }} />;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );

  // ---- closing (last page): Total row, words, GST table + QR, bank, signature --------------
  const taxCell: React.CSSProperties = { border: LINE, padding: "2px 4px", fontSize: "11px", textAlign: "right", fontVariantNumeric: "tabular-nums" };
  const taxHead: React.CSSProperties = { ...taxCell, textAlign: "center", fontWeight: 800, background: TINT };
  const taxTotal = taxRows.reduce(
    (s, r) => ({ taxable: s.taxable + r.taxable, cgst: s.cgst + r.cgst, sgst: s.sgst + r.sgst, igst: s.igst + r.igst }),
    { taxable: 0, cgst: 0, sgst: 0, igst: 0 },
  );
  const taxTable =
    !isNoGst && taxRows.length > 0 ? (
      <table style={{ borderCollapse: "collapse", width: "100%" }} data-testid="rajhans-tax-table">
        <thead>
          <tr>
            <th rowSpan={2} style={taxHead}>Taxable<br />Value</th>
            {isInterState ? (
              <th colSpan={2} style={taxHead}>Integrated Tax</th>
            ) : (
              <>
                <th colSpan={2} style={taxHead}>Central Tax</th>
                <th colSpan={2} style={taxHead}>State Tax</th>
              </>
            )}
          </tr>
          <tr>
            {(isInterState ? ["Rate", "Amount"] : ["Rate", "Amount", "Rate", "Amount"]).map((h, i) => (
              <th key={i} style={taxHead}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {taxRows.map((r) => (
            <tr key={r.rate}>
              <td style={taxCell}>{fmt(r.taxable)}</td>
              {isInterState ? (
                <>
                  <td style={taxCell}>{`${r.rate}%`}</td>
                  <td style={taxCell}>{fmt(r.igst)}</td>
                </>
              ) : (
                <>
                  <td style={taxCell}>{`${r.rate / 2}%`}</td>
                  <td style={taxCell}>{fmt(r.cgst)}</td>
                  <td style={taxCell}>{`${r.rate / 2}%`}</td>
                  <td style={taxCell}>{fmt(r.sgst)}</td>
                </>
              )}
            </tr>
          ))}
          <tr>
            <td style={{ ...taxCell, fontWeight: 700 }}>{fmt(taxTotal.taxable)}</td>
            {isInterState ? (
              <>
                <td style={taxCell} />
                <td style={{ ...taxCell, fontWeight: 700 }}>{fmt(taxTotal.igst)}</td>
              </>
            ) : (
              <>
                <td style={taxCell} />
                <td style={{ ...taxCell, fontWeight: 700 }}>{fmt(taxTotal.cgst)}</td>
                <td style={taxCell} />
                <td style={{ ...taxCell, fontWeight: 700 }}>{fmt(taxTotal.sgst)}</td>
              </>
            )}
          </tr>
        </tbody>
      </table>
    ) : null;

  const closing = (
    <div className="rajhans-a4-closing">
      <table style={gridTable}>
        {colGroup}
        <tbody>
          <tr>
            {cols.map((c, i) => {
              const base: React.CSSProperties = { ...td, ...edge(i), borderTop: LINE, borderBottom: LINE, paddingTop: "4px", paddingBottom: "4px", background: TINT };
              if (c.key === "desc") return <td key={c.key} style={{ ...base, textAlign: "right", fontWeight: 800, fontSize: "13px" }}>Total</td>;
              if (c.key === "qty") {
                return (
                  <td key={c.key} style={{ ...base, ...num, ...edge(i), borderTop: LINE, borderBottom: LINE, fontWeight: 800, fontSize: "13px" }} data-testid="rajhans-total-qty">
                    {qtyText(totals.qty)} {totalUnit}
                  </td>
                );
              }
              if (c.key === "amt") {
                return (
                  <td key={c.key} style={{ ...base, ...num, ...edge(i), borderTop: LINE, borderBottom: LINE, fontWeight: 900, fontSize: "14px" }} data-testid="rajhans-grand-total">
                    <Rupee />
                    {fmt(grandTotal)}
                  </td>
                );
              }
              return <td key={c.key} style={base} />;
            })}
          </tr>
        </tbody>
      </table>

      {/* Amount in words beside the navy NET AMOUNT band */}
      <div style={{ display: "flex", alignItems: "stretch", borderBottom: LINE }}>
        <div style={{ flex: 1, minWidth: 0, padding: "4px 6px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}>
            <div style={small}>Amount Chargeable (in words)</div>
            <div style={{ fontSize: "10px", fontStyle: "italic", whiteSpace: "nowrap" }}>E. &amp; O.E</div>
          </div>
          <div style={{ fontSize: "12.5px", fontWeight: 800 }} data-testid="rajhans-words">
            {rajhansAmountInWords(grandTotal)}
          </div>
          {totals.totalDiscount > 0.005 ? (
            <div style={{ fontSize: "12px", fontWeight: 800, marginTop: "2px" }} data-testid="rajhans-total-discount">
              Total Discount : <Rupee />
              {fmt(totals.totalDiscount)}
            </div>
          ) : null}
        </div>
        <div
          style={{ width: "48%", flexShrink: 0, background: NAVY, color: "#fff", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 10px", boxSizing: "border-box" }}
          data-testid="rajhans-net-amount"
        >
          <span style={{ fontSize: "14px", fontWeight: 800, letterSpacing: "1.5px" }}>NET AMOUNT</span>
          <span style={{ fontSize: "22px", fontWeight: 900, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
            <Rupee />
            {fmt(grandTotal)}
          </span>
        </div>
      </div>

      <div style={{ display: "flex" }}>
        {/* QR, GST table, declaration */}
        <div style={{ width: "52%", flexShrink: 0, borderRight: LINE, padding: "4px 6px", display: "flex", flexDirection: "column", gap: "4px" }}>
          {qrCodeUrl ? (
            <div style={{ display: "flex", alignItems: "flex-end", gap: "8px" }}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                <img src={qrCodeUrl} alt="UPI QR" style={{ width: "24mm", height: "24mm" }} />
                <div style={{ fontSize: "10px" }}>Scan to pay</div>
              </div>
              {upiId ? <div style={{ fontSize: "9.5px", wordBreak: "break-all", paddingBottom: "12px" }}>UPI : {upiId}</div> : null}
            </div>
          ) : null}
          {taxTable}
          {terms.length > 0 || clean(notes) ? (
            <div style={{ fontSize: "10.5px", lineHeight: 1.35 }}>
              {terms.length > 0 ? (
                <>
                  <div style={{ fontWeight: 800, color: NAVY, textDecoration: "underline" }}>Declaration</div>
                  {terms.map((t, i) => (
                    <div key={i}>
                      {terms.length > 1 ? `${i + 1}. ` : ""}
                      {t}
                    </div>
                  ))}
                </>
              ) : null}
              {clean(notes) ? (
                <div style={{ marginTop: "2px", whiteSpace: "pre-line" }}>
                  <strong>Note : </strong>
                  {notes}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        {/* Bank, signatory */}
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ padding: "4px 6px", flex: 1 }}>
            {hasBank ? (
              <>
                <div style={{ fontSize: "11.5px", fontWeight: 800, color: NAVY, marginBottom: "2px" }}>Company&apos;s Bank Details</div>
                <table style={{ borderCollapse: "collapse" }} data-testid="rajhans-bank">
                  <tbody>
                    {(
                      [
                        ["A/c Holder's Name", bankHolder],
                        ["Bank Name", bankName],
                        ["A/c No.", bankAc],
                        ["Branch & IFS Code", [bankBranch, bankIfsc].filter(Boolean).join(" & ")],
                      ] as Array<[string, string]>
                    )
                      .filter(([, v]) => v)
                      .map(([k, v]) => (
                        <tr key={k}>
                          <td style={{ fontSize: "11.5px", paddingRight: "6px", whiteSpace: "nowrap", lineHeight: 1.4 }}>{k}</td>
                          <td style={{ fontSize: "11.5px", fontWeight: 700, lineHeight: 1.4 }}>: {v}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </>
            ) : null}
          </div>
          <div
            style={{
              borderTop: hasBank ? LINE : "none",
              padding: "3px 6px",
              minHeight: "24mm",
              boxSizing: "border-box",
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-end",
              justifyContent: "space-between",
            }}
          >
            <div style={{ fontSize: "12.5px", fontWeight: 800, color: NAVY }}>for {businessName}</div>
            {stampImageBase64 ? <img src={stampImageBase64} alt="" style={{ width: stampW, maxHeight: "15mm", objectFit: "contain" }} /> : null}
            <div style={{ fontSize: "11.5px", fontWeight: 600 }}>Authorised Signatory</div>
          </div>
        </div>
      </div>
    </div>
  );

  // ---- pages: measure once per content change, then fill each sheet ---------------------------
  const layoutKey = JSON.stringify([
    lines.map((l) => [l.description, l.artNo, l.hsn]),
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
    payment,
    salesman,
    terms,
    notes,
    hasBank,
    bankName,
    bankAc,
    bankBranch,
    bankHolder,
    taxRows.length,
    sumRows.length,
    qrCodeUrl,
    upiId,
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
    const headerMm = px(box?.querySelector(".rajhans-a4-titlebar")) + px(box?.querySelector(".rajhans-a4-header"));
    const theadMm = px(box?.querySelector("thead"));
    const closingMm = px(box?.querySelector(".rajhans-a4-summary")) + px(box?.querySelector(".rajhans-a4-closing"));
    const rowsMm = Array.from(box?.querySelectorAll("tbody.rajhans-a4-measure-rows > tr") || []).map((tr) => px(tr));
    const ok = headerMm > 0 && theadMm > 0 && closingMm > 0 && rowsMm.length === lines.length && rowsMm.every((h) => h > 0);
    setMeasured({ key: layoutKey, sizes: ok ? { headerMm, theadMm, closingMm, rowsMm } : null });
  }, [needsMeasure, layoutKey, lines.length]);

  const sizes = measured?.key === layoutKey ? measured.sizes : null;
  const pages = sizes
    ? planMotasPages(sizes.rowsMm, {
        headerMm: sizes.headerMm,
        theadMm: sizes.theadMm,
        closingMm: sizes.closingMm,
        frameMm: RAJHANS_FRAME_MM,
        // The jurisdiction line makes the page foot two lines tall.
        slackMm: jurisdiction ? 7 : 3,
      })
    : planMotasPages(
        lines.map((l) => estimateRajhansRowMm(l.description, l.note)),
        { headerMm: 85, theadMm: 8, closingMm: 100, frameMm: RAJHANS_FRAME_MM, slackMm: 6 },
      );
  const pageCount = pages.length;

  const titleBar = (copyLabel: string) => (
    <div
      className="rajhans-a4-titlebar"
      style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", padding: "3px 6px", background: NAVY, color: "#fff", border: LINE, borderBottom: "none" }}
    >
      <span />
      <span style={{ fontSize: "15px", fontWeight: 800, letterSpacing: "2px", textTransform: "uppercase" }} data-testid="rajhans-title">{titleText}</span>
      <span style={{ fontSize: "10px", fontStyle: "italic", textAlign: "right" }} data-testid="rajhans-copy-label">
        ({copyLabel})
      </span>
    </div>
  );

  const copies = copyLabels.length > 0 ? copyLabels : RAJHANS_A4_COPY_LABELS;

  return (
    <div className="rajhans-a4-invoice-root" style={{ position: "relative", width: "210mm", background: "#fff", color: INK }}>
      <style>{`
        /* The app's table look (capital headings, padding, striped rows) stays out of the bill. */
        .rajhans-a4-invoice-root table { border-spacing: 0; }
        .rajhans-a4-invoice-root th,
        .rajhans-a4-invoice-root td {
          text-transform: none;
          letter-spacing: normal;
          color: #000;
          padding: 0;
          border-bottom-width: 0;
          font-size: inherit;
        }
        .rajhans-a4-invoice-root tbody tr,
        .rajhans-a4-invoice-root tbody tr:nth-child(even) { background: transparent !important; cursor: default; transition: none; }
        @media print {
          @page { size: A4 portrait; margin: 0; }
          .rajhans-a4-invoice-root { width: 210mm !important; margin: 0 !important; padding: 0 !important; }
          .rajhans-a4-page { margin: 0 !important; box-shadow: none !important; }
          .rajhans-a4-page:not(:last-child) { page-break-after: always; break-after: page; }
          .rajhans-a4-measure { display: none !important; }
          .rajhans-a4-invoice-root,
          .rajhans-a4-invoice-root * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>
      {needsMeasure ? (
        <div
          ref={measureRef}
          className="rajhans-a4-measure"
          aria-hidden="true"
          style={{
            position: "absolute",
            left: "-10000px",
            top: 0,
            width: "196mm",
            visibility: "hidden",
            pointerEvents: "none",
            fontFamily: "Arial, Helvetica, sans-serif",
            color: INK,
          }}
        >
          {titleBar(copies[0])}
          <div style={{ border: LINE }}>
            {header}
            <table style={gridTable}>
              {colGroup}
              {tableHead}
              <tbody className="rajhans-a4-measure-rows">{lines.map(renderRow)}</tbody>
            </table>
            {summary}
            {closing}
          </div>
        </div>
      ) : null}
      {copies.map((copyLabel, c) =>
        pages.map((pageIdx, p) => {
          const isLast = p === pageCount - 1;
          return (
            <div
              key={`${c}-${p}`}
              className="rajhans-a4-page"
              data-copy={c === 0 ? "original" : "duplicate"}
              data-pdf-skip={c > 0 ? "true" : undefined}
              style={{
                width: "210mm",
                height: "297mm",
                padding: "7mm",
                boxSizing: "border-box",
                overflow: "hidden",
                background: "#fff",
                fontFamily: "Arial, Helvetica, sans-serif",
                color: INK,
              }}
            >
              <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
                {titleBar(copyLabel)}
                <div style={{ flex: 1, minHeight: 0, border: LINE, display: "flex", flexDirection: "column" }}>
                  {header}
                  <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
                    <table style={gridTable}>
                      {colGroup}
                      {tableHead}
                      <tbody>{pageIdx.map((i) => renderRow(lines[i]))}</tbody>
                    </table>
                    {isLast ? summary : null}
                    {/* Column lines run down to the Total row (last page) or the page foot. */}
                    <div aria-hidden="true" style={{ flex: 1, position: "relative", minHeight: "1mm" }}>
                      <table style={{ ...gridTable, position: "absolute", top: 0, left: 0, height: "100%" }}>
                        {colGroup}
                        <tbody>
                          <tr>
                            {cols.map((col, i) => (
                              <td key={col.key} style={{ borderLeft: GRID, borderRight: GRID, padding: 0, ...edge(i) }} />
                            ))}
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    {isLast ? closing : null}
                  </div>
                </div>
                <div style={{ textAlign: "center", fontSize: "10.5px", lineHeight: 1.35, paddingTop: "2px" }}>
                  {jurisdiction ? <div style={{ fontWeight: 700, color: NAVY, textTransform: "uppercase" }} data-testid="rajhans-jurisdiction">{jurisdiction}</div> : null}
                  <div style={{ position: "relative" }}>
                    {clean(customFooterText) || "This is a Computer Generated Invoice"}
                    {pageCount > 1 ? (
                      <span style={{ position: "absolute", right: "2px", top: 0, fontSize: "9px" }} data-testid="rajhans-page-no">
                        {isLast ? "" : "Continued..  "}
                        {`Page ${p + 1} of ${pageCount}`}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          );
        }),
      )}
    </div>
  );
};

export default RajhansA4Template;
