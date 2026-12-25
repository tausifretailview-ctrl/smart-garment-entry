import React from "react";
import { printBillNetAmount } from "@/utils/saleBillFigures";

interface InvoiceItem {
  sr: number;
  particulars: string;
  size: string;
  barcode: string;
  hsn: string;
  sp: number;
  mrp?: number;
  qty: number;
  rate: number;
  total: number;
  brand?: string;
  category?: string;
  color?: string;
  style?: string;
  discountPercent?: number;
  itemNotes?: string;
}

interface RetailTemplateProps {
  businessName: string;
  address: string;
  mobile: string;
  email?: string;
  gstNumber?: string;
  logoUrl?: string;

  invoiceNumber: string;
  invoiceDate: Date;
  invoiceTime?: string;

  customerName: string;
  customerAddress?: string;
  customerMobile?: string;
  customerGSTIN?: string;

  items: InvoiceItem[];

  subtotal: number;
  discount: number;
  saleReturnAdjust?: number;
  billNetAmount?: number | null;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  roundOff: number;
  grandTotal: number;
  /** Sale Return printed in this invoice format: title shown instead of the invoice title. */
  creditNoteTitle?: string;

  paymentMethod?: string;
  amountPaid?: number;
  balanceDue?: number;
  cashAmount?: number;
  cardAmount?: number;
  upiAmount?: number;
  creditAmount?: number;
  paidAmount?: number;
  previousBalance?: number;

  qrCodeUrl?: string;
  upiId?: string;
  bankDetails?: {
    bank_name?: string;
    account_number?: string;
    ifsc_code?: string;
    account_holder?: string;
  };
  declarationText?: string;
  termsConditions?: string[];
  notes?: string;
  otherCharges?: number;

  showHSN?: boolean;
  showBarcode?: boolean;
  showGSTBreakdown?: boolean;
  showBankDetails?: boolean;
  showMRP?: boolean;
  showDiscountOnRate?: boolean;
  minItemRows?: number;
  showTotalQuantity?: boolean;
  amountWithDecimal?: boolean;
  showReceivedAmount?: boolean;
  showBalanceAmount?: boolean;
  showPartyBalance?: boolean;
  showTaxDetails?: boolean;
  showYouSaved?: boolean;
  amountWithGrouping?: boolean;
  format?: "a5-vertical" | "a5-horizontal" | "a4";
  colorScheme?: string;

  customHeaderText?: string;
  customFooterText?: string;
  logoPlacement?: string;
  fontFamily?: string;

  salesman?: string;

  enableWholesaleGrouping?: boolean;
  sizeDisplayFormat?: "size/qty" | "size×qty";
  showProductColor?: boolean;
  showProductBrand?: boolean;
  showProductStyle?: boolean;
}

const B = "1px solid #000";
const B2 = "2px solid #000";

export const RetailTemplate: React.FC<RetailTemplateProps> = ({
  businessName,
  address,
  mobile,
  email,
  gstNumber,
  logoUrl,
  invoiceNumber,
  invoiceDate,
  invoiceTime,
  customerName,
  customerAddress,
  customerMobile,
  customerGSTIN,
  items,
  subtotal,
  discount,
  saleReturnAdjust = 0,
  billNetAmount,
  grandTotal,
  creditNoteTitle,
  paymentMethod,
  cashAmount,
  cardAmount,
  upiAmount,
  creditAmount,
  paidAmount = 0,
  previousBalance = 0,
  qrCodeUrl,
  termsConditions = [],
  notes,
  otherCharges = 0,
  amountWithDecimal = true,
  amountWithGrouping = true,
  format = "a5-vertical",
  salesman,
  showDiscountOnRate = true,
}) => {
  const isA4 = format === "a4";
  const MAX_ITEMS_PER_PAGE = isA4 ? 20 : 15;
  const MIN_BLANK_ROWS = 2;
  const invoiceNoteText =
    notes && notes.trim() && !/^\d+$/.test(notes.trim()) ? notes.trim() : "";

  const fmt = (amount: number) => {
    const value = amountWithDecimal ? amount.toFixed(2) : Math.round(amount).toString();
    if (amountWithGrouping) {
      const parts = value.split(".");
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      return parts.join(".");
    }
    return value;
  };

  // Split items into pages
  const itemPages: (InvoiceItem | null)[][] = [];
  for (let i = 0; i < items.length; i += MAX_ITEMS_PER_PAGE) {
    const chunk: (InvoiceItem | null)[] = items.slice(i, i + MAX_ITEMS_PER_PAGE);
    itemPages.push(chunk);
  }
  // Pad last page with blank rows
  if (itemPages.length > 0) {
    const lastPage = itemPages[itemPages.length - 1];
    while (lastPage.length < Math.max(lastPage.length, MIN_BLANK_ROWS)) {
      lastPage.push(null);
      if (lastPage.length >= MAX_ITEMS_PER_PAGE) break;
    }
  }
  if (itemPages.length === 0) {
    const blank: (InvoiceItem | null)[] = Array(MIN_BLANK_ROWS).fill(null);
    itemPages.push(blank);
  }

  const totalQty = items.reduce((s, i) => s + i.qty, 0);
  const getDisplayBaseRate = (item: InvoiceItem) => {
    const mrp = Number(item.mrp || 0);
    const rate = Number(item.rate || 0);
    return mrp > 0 && mrp > rate ? mrp : rate;
  };
  const displaySubTotal = items.reduce((sum, item) => sum + getDisplayBaseRate(item) * (Number(item.qty) || 0), 0);
  const merchandiseNetBeforeAdjustments = printBillNetAmount({
    grandTotal,
    saleReturnAdjust,
    billNetAmount,
  });
  const computedDiscountFromLines = Math.max(0, displaySubTotal - merchandiseNetBeforeAdjustments);
  const displayDiscount = computedDiscountFromLines > 0 ? computedDiscountFromLines : Math.max(0, Number(discount || 0));
  const explicitOtherCharges = Math.max(0, Number(otherCharges || 0));
  const derivedOtherCharges = Math.max(
    0,
    merchandiseNetBeforeAdjustments - displaySubTotal - displayDiscount
  );
  const displayOtherCharges =
    explicitOtherCharges > 0.005 ? explicitOtherCharges : derivedOtherCharges > 0.005 ? derivedOtherCharges : 0;
  const billTotal = grandTotal;
  const receivedToday = paidAmount;
  const currentBalance = billTotal - receivedToday;
  const totalDue = currentBalance + previousBalance;

  // Mix payment breakdown
  const paymentParts: string[] = [];
  if (cashAmount && cashAmount > 0) paymentParts.push(`Cash: ₹${fmt(cashAmount)}`);
  if (upiAmount && upiAmount > 0) paymentParts.push(`UPI: ₹${fmt(upiAmount)}`);
  if (cardAmount && cardAmount > 0) paymentParts.push(`Card: ₹${fmt(cardAmount)}`);
  if (creditAmount && creditAmount > 0) paymentParts.push(`Credit: ₹${fmt(creditAmount)}`);
  const mixPaymentBreakdown = paymentParts.length > 1 ? paymentParts.join(' | ') : '';

  const pageW = isA4 ? "210mm" : "148mm";
  const pageH = isA4 ? "297mm" : "210mm";
  const pad = isA4 ? "10mm" : "5mm";
  const fsBody = isA4 ? "12px" : "10px";
  const fsHeader = isA4 ? "13px" : "9px";
  const fsHeading = isA4 ? "12px" : "10px";
  const fsTotals = isA4 ? "13px" : "11px";
  const fsGrand = isA4 ? "14px" : "12px";
  const headerFs = isA4 ? "20px" : "16px";
  const titleFs = isA4 ? "14px" : "11px";
  const fsCustName = isA4 ? "14px" : "12px";
  const fsCustDetail = isA4 ? "13px" : "11px";
  const fsInvoiceNo = isA4 ? "14px" : "12px";

  const cellBase: React.CSSProperties = {
    borderLeft: B,
    borderBottom: B,
    padding: "2px 6px",
    fontSize: fsBody,
    verticalAlign: "middle",
    lineHeight: "1.3",
    height: "18px",
    maxHeight: "18px",
    overflow: "hidden",
  };
  const cellR: React.CSSProperties = { ...cellBase, textAlign: "right" };
  const cellC: React.CSSProperties = { ...cellBase, textAlign: "center" };
  const cellL: React.CSSProperties = { ...cellBase, textAlign: "left" };

  return (
    <div className="retail-invoice-all-pages">
      {itemPages.map((pageItems, pageIndex) => {
        const isLastPage = pageIndex === itemPages.length - 1;
        const pageStartSr = pageIndex * MAX_ITEMS_PER_PAGE;
        let srCounter = 0;

        return (
          <div
            key={pageIndex}
            className="retail-invoice-template bg-white text-black"
            style={{
              width: pageW,
              minHeight: pageH,
              padding: pad,
              fontFamily: "Arial, Helvetica, sans-serif",
              fontSize: fsBody,
              boxSizing: "border-box",
              display: "flex",
              flexDirection: "column",
              position: "relative",
            }}
          >
            <div style={{ border: B2, flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>

              {/* ===== HEADER ===== */}
              <div style={{ borderBottom: B2, padding: "6px 8px 4px", position: "relative", textAlign: "center" }}>
                <div style={{ fontSize: headerFs, fontWeight: "bold", textTransform: "uppercase", letterSpacing: "1px" }}>
                  {businessName}
                </div>
                <div style={{ fontSize: fsHeader, marginTop: "2px", textTransform: "uppercase", lineHeight: 1.4 }}>
                  {address}
                </div>
                <div style={{ fontSize: fsHeader, lineHeight: 1.4 }}>
                  {mobile && `Mob: ${mobile}`}
                  {email && ` | ${email}`}
                </div>
                {gstNumber && (
                  <div style={{ fontSize: fsHeader, fontWeight: "bold" }}>GSTIN: {gstNumber}</div>
                )}
                {logoUrl && (
                  <img
                    src={logoUrl}
                    alt="Logo"
                    style={{
                      height: isA4 ? "60px" : "50px",
                      maxWidth: "90px",
                      objectFit: "contain",
                      position: "absolute",
                      right: "8px",
                      top: "6px",
                    }}
                  />
                )}
              </div>

              {/* ===== TITLE ===== */}
              <div style={{ textAlign: "center", fontWeight: "bold", fontSize: titleFs, borderBottom: B, padding: "3px 0" }}>
                {(() => {
                  const docTitle = creditNoteTitle || (grandTotal < 0 ? 'Credit Note' : 'Tax Invoice');
                  return itemPages.length > 1
                    ? `${docTitle}${pageIndex > 0 ? ` (Page ${pageIndex + 1} of ${itemPages.length})` : ''}`
                    : docTitle;
                })()}
              </div>

              {/* ===== BILL TO + INVOICE INFO ===== */}
              <div style={{ display: "flex", borderBottom: B, fontSize: fsHeader, lineHeight: 1.5 }}>
                <div style={{ flex: 1, padding: "4px 8px", borderRight: B }}>
                  <div style={{ fontWeight: "bold" }}>BILL TO:</div>
                  <div style={{ fontWeight: "bold", fontSize: fsCustName }}>{customerName || "Walk-in Customer"}</div>
                  {customerAddress && <div style={{ fontSize: fsCustDetail }}>{customerAddress}</div>}
                  {customerMobile && <div style={{ fontSize: fsCustDetail }}>Ph: {customerMobile}</div>}
                  {customerGSTIN && <div style={{ fontSize: fsCustDetail }}>GSTIN: {customerGSTIN}</div>}
                </div>
                <div style={{ width: "40%", padding: "4px 8px" }}>
                  <div style={{ fontSize: fsInvoiceNo, fontWeight: "bold" }}>Invoice No: {invoiceNumber}</div>
                  <div style={{ fontSize: fsCustDetail }}>
                    <strong>Date:</strong> {invoiceDate.toLocaleDateString("en-IN")}
                    {invoiceTime && ` ${invoiceTime}`}
                  </div>
                  {salesman && <div style={{ fontSize: fsCustDetail }}><strong>Salesman:</strong> {salesman}</div>}
                  {paymentMethod && (
                    <div style={{ fontSize: fsCustDetail }}><strong>Payment:</strong> {paymentMethod}</div>
                  )}
                  {mixPaymentBreakdown && (
                    <div style={{ fontSize: isA4 ? "10px" : "8px", marginTop: "2px" }}>
                      {mixPaymentBreakdown}
                    </div>
                  )}
                </div>
              </div>

              {/* ===== ITEMS TABLE ===== */}
              <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", flex: 1 }}>
                <colgroup>
                  <col style={{ width: isA4 ? "5%" : "8%" }} />
                  <col style={{ width: isA4 ? "35%" : "32%" }} />
                  <col style={{ width: "15%" }} />
                  <col style={{ width: "10%" }} />
                  <col style={{ width: "15%" }} />
                  <col style={{ width: "20%" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th style={{ ...cellC, borderTop: "none", fontWeight: "bold", fontSize: fsHeading, backgroundColor: "#f5f5f5" }}>Sr.</th>
                    <th style={{ ...cellL, borderTop: "none", fontWeight: "bold", fontSize: fsHeading, backgroundColor: "#f5f5f5" }}>Description</th>
                    <th style={{ ...cellC, borderTop: "none", fontWeight: "bold", fontSize: fsHeading, backgroundColor: "#f5f5f5" }}>Barcode</th>
                    <th style={{ ...cellC, borderTop: "none", fontWeight: "bold", fontSize: fsHeading, backgroundColor: "#f5f5f5" }}>Qty</th>
                    <th style={{ ...cellR, borderTop: "none", fontWeight: "bold", fontSize: fsHeading, backgroundColor: "#f5f5f5" }}>Rate</th>
                    <th style={{ ...cellR, borderTop: "none", fontWeight: "bold", fontSize: fsHeading, borderRight: "none", backgroundColor: "#f5f5f5" }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((item, idx) => {
                    if (item) srCounter++;
                    const srNo = item ? pageStartSr + srCounter : null;
                    return (
                      <tr key={idx} style={{ height: "18px" }}>
                        <td style={{ ...cellC, fontSize: isA4 ? cellC.fontSize : "13px", fontWeight: 900 }}>
                          {srNo || "\u00A0"}
                        </td>
                        <td style={{ ...cellL, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {item ? (
                            <>
                              {item.particulars}
                              {(item.brand || item.size || item.color) && (
                                <span style={{ fontSize: "11px", color: "#000", fontWeight: "600", marginLeft: "4px" }}>
                                  ({[item.brand, item.size, item.color].filter(Boolean).join(" | ")})
                                </span>
                              )}
                              {item.itemNotes ? (
                                <div style={{ fontSize: "9px", color: "#666", fontStyle: "italic", marginTop: "2px" }}>
                                  {item.itemNotes}
                                </div>
                              ) : null}
                            </>
                          ) : "\u00A0"}
                        </td>
                        <td style={{ ...cellC, fontSize: "10px" }}>{item?.barcode || "\u00A0"}</td>
                        <td style={cellC}>{item ? item.qty : "\u00A0"}</td>
                        <td style={cellR}>
                          {item ? (
                            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", lineHeight: "1.1" }}>
                              <span>{fmt(getDisplayBaseRate(item))}</span>
                              {showDiscountOnRate && (Number(item.discountPercent || 0) > 0) && (
                                <span style={{ fontSize: isA4 ? "10px" : "8px", color: "#b45309" }}>
                                  -{Number(item.discountPercent).toFixed(0)}%
                                </span>
                              )}
                            </div>
                          ) : "\u00A0"}
                        </td>
                        <td style={{ ...cellR, borderRight: "none" }}>{item ? fmt(item.total) : "\u00A0"}</td>
                      </tr>
                    );
                  })}

                  {/* Totals row */}
                  <tr style={{ borderTop: B2 }}>
                    <td colSpan={3} style={{ ...cellL, fontWeight: "bold", borderTop: B2, fontSize: fsTotals, height: "28px" }}>
                      {isLastPage ? `Total Qty: ${totalQty}` : `Page ${pageIndex + 1} — Continued...`}
                    </td>
                    <td style={{ ...cellR, fontWeight: "bold", borderTop: B2, fontSize: fsTotals, height: "28px" }}>
                      {isLastPage ? totalQty : pageItems.filter(Boolean).reduce((s, i) => s + (i?.qty || 0), 0)}
                    </td>
                    <td style={{ ...cellR, fontWeight: "bold", borderTop: B2, fontSize: fsTotals, height: "28px" }}>
                      {isLastPage ? "Sub Total" : "Page Sub"}
                    </td>
                    <td style={{ ...cellR, fontWeight: "bold", borderRight: "none", borderTop: B2, fontSize: fsTotals, height: "28px" }}>
                      {isLastPage
                        ? `₹${fmt(displaySubTotal)}`
                        : `₹${fmt(pageItems.filter(Boolean).reduce((s, i) => s + ((i ? getDisplayBaseRate(i) * (i.qty || 0) : 0)), 0))}`}
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* ===== FOOTER ===== */}
              {isLastPage && invoiceNoteText ? (
                <div
                  style={{
                    display: "flex",
                    borderTop: B2,
                    borderBottom: B,
                    fontSize: fsBody,
                    minHeight: isA4 ? "56px" : "48px",
                  }}
                >
                  <div
                    style={{
                      flex: 1,
                      borderRight: B,
                      padding: isA4 ? "6px 10px" : "5px 8px",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "flex-start",
                    }}
                  >
                    <span style={{ fontSize: isA4 ? "11px" : "9px", fontWeight: 800, marginBottom: "2px" }}>
                      Note:
                    </span>
                    <span
                      style={{
                        fontSize: isA4 ? "12px" : "10px",
                        fontWeight: invoiceNoteText ? 700 : 500,
                        lineHeight: 1.35,
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                        color: invoiceNoteText ? "#000" : "#6b7280",
                      }}
                    >
                      {invoiceNoteText || "\u00a0"}
                    </span>
                  </div>
                </div>
              ) : null}
              <div
                className="retail-footer"
                style={{ display: "grid", gridTemplateColumns: "70% 30%", borderTop: isLastPage && invoiceNoteText ? "none" : B2, fontSize: fsBody }}
              >
                {/* Left Column */}
                <div style={{ borderRight: B, padding: "6px 8px", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
                  <div>
                    {termsConditions.length > 0 && (
                      <div>
                        <strong style={{ textDecoration: "underline" }}>Terms & Conditions:</strong>
                        <ul style={{ margin: "2px 0 0 14px", padding: 0, listStyleType: "disc", fontSize: isA4 ? "11px" : "8px", lineHeight: 1.5 }}>
                          {termsConditions.map((t, i) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {qrCodeUrl && isLastPage && (
                      <div style={{ marginTop: "6px" }}>
                        <img src={qrCodeUrl} alt="QR Code" style={{ width: isA4 ? "120px" : "96px", height: isA4 ? "120px" : "96px", border: "1px solid #ccc" }} />
                      </div>
                    )}
                    <div style={{ marginTop: "4px", fontSize: isA4 ? "10px" : "8px" }}>E. & O.E.</div>
                  </div>
                  <div style={{ marginTop: "12px", paddingTop: "20px" }}>
                    <div style={{ borderTop: B, display: "inline-block", paddingTop: "2px", minWidth: "100px", textAlign: "center", fontSize: "9px" }}>
                      Receiver's Signature
                    </div>
                  </div>
                </div>

                {/* Right Column */}
                <div style={{ display: "flex", flexDirection: "column", fontSize: fsTotals }}>
                  {isLastPage ? (
                    <>
                      {displayDiscount > 0 && (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "28px", borderBottom: B, padding: "0 8px" }}>
                          <span>Discount</span>
                          <span>- ₹{fmt(displayDiscount)}</span>
                        </div>
                      )}
                      {saleReturnAdjust > 0 && (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "28px", borderBottom: B, padding: "0 8px", color: "#b45309" }}>
                          <span>S/R Adjust</span>
                          <span>- ₹{fmt(saleReturnAdjust)}</span>
                        </div>
                      )}
                      {displayOtherCharges > 0 && (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "28px", borderBottom: B, padding: "0 8px" }}>
                          <span>Other Charges</span>
                          <span>+ ₹{fmt(displayOtherCharges)}</span>
                        </div>
                      )}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "30px", borderBottom: B, borderTop: B2, padding: "0 8px", fontWeight: "bold", fontSize: fsGrand, backgroundColor: "#f5f5f5" }}>
                        <span>Bill Total</span>
                        <span>₹{fmt(billTotal)}</span>
                      </div>
                      {/* Mix payment individual rows */}
                      {cashAmount && cashAmount > 0 && paymentParts.length > 1 && (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "24px", borderBottom: B, padding: "0 8px", fontSize: isA4 ? "11px" : "9px" }}>
                          <span>Cash</span><span>₹{fmt(cashAmount)}</span>
                        </div>
                      )}
                      {upiAmount && upiAmount > 0 && paymentParts.length > 1 && (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "24px", borderBottom: B, padding: "0 8px", fontSize: isA4 ? "11px" : "9px" }}>
                          <span>UPI</span><span>₹{fmt(upiAmount)}</span>
                        </div>
                      )}
                      {cardAmount && cardAmount > 0 && paymentParts.length > 1 && (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "24px", borderBottom: B, padding: "0 8px", fontSize: isA4 ? "11px" : "9px" }}>
                          <span>Card</span><span>₹{fmt(cardAmount)}</span>
                        </div>
                      )}
                      {creditAmount && creditAmount > 0 && paymentParts.length > 1 && (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "24px", borderBottom: B, padding: "0 8px", fontSize: isA4 ? "11px" : "9px" }}>
                          <span>Credit</span><span>₹{fmt(creditAmount)}</span>
                        </div>
                      )}
                      {/* Received row when single payment */}
                      {paymentParts.length <= 1 && receivedToday > 0 && (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "28px", borderBottom: B, padding: "0 8px" }}>
                          <span>Received</span><span>₹{fmt(receivedToday)}</span>
                        </div>
                      )}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "28px", borderBottom: B, padding: "0 8px" }}>
                        <span>Balance</span>
                        <span style={{ color: currentBalance > 0 ? "#dc2626" : "#16a34a" }}>₹{fmt(currentBalance)}</span>
                      </div>
                      {previousBalance > 0 && (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "28px", borderBottom: B, padding: "0 8px" }}>
                          <span>Prev. Balance</span><span>₹{fmt(previousBalance)}</span>
                        </div>
                      )}
                      {totalDue > 0 && (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "28px", borderBottom: B, padding: "0 8px", fontWeight: "bold", fontSize: fsGrand }}>
                          <span>TOTAL DUE</span><span>₹{fmt(totalDue)}</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "30px", borderBottom: B, padding: "0 8px", fontWeight: "bold", fontSize: fsGrand, backgroundColor: "#f5f5f5" }}>
                      <span>Page Total</span>
                      <span>₹{fmt(pageItems.filter(Boolean).reduce((s, i) => s + (i?.total || 0), 0))}</span>
                    </div>
                  )}
                  {/* Authorized Signatory */}
                  <div style={{ flex: 1, display: "flex", alignItems: "flex-end", justifyContent: "center", padding: "4px 8px", minHeight: "30px" }}>
                    <div style={{ borderTop: B, paddingTop: "2px", textAlign: "center", fontSize: "9px", minWidth: "80px" }}>
                      Authorized Signatory
                    </div>
                  </div>
                </div>
              </div>

            </div>
          </div>
        );
      })}

      <style>{`
        @media print {
          body { margin: 0; padding: 0; background: #fff; }
          @page { size: ${isA4 ? "A4 portrait" : "A5 portrait"}; margin: 0; }
          .retail-invoice-template {
            width: ${pageW} !important;
            min-height: ${pageH} !important;
            padding: ${pad} !important;
          }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .retail-footer { page-break-inside: avoid; }
          .retail-invoice-all-pages .retail-invoice-template:not(:last-child) {
            page-break-after: always;
            break-after: page;
          }
        }
      `}</style>
    </div>
  );
};
