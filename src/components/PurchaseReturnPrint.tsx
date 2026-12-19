import React, { forwardRef, useMemo } from "react";
import { format } from "date-fns";
import {
  formatGstStateLabel,
  getStateFromGSTIN,
  isInterState,
} from "@/utils/gstRegisterUtils";
import {
  paginatePurchaseReturnItems,
  purchaseReturnPadRowCount,
} from "@/utils/purchaseReturnPrintLayout";

interface PurchaseReturnItem {
  id: string;
  product_name?: string;
  brand?: string;
  style?: string;
  color?: string;
  size: string;
  barcode?: string;
  hsn_code?: string;
  qty: number;
  pur_price: number;
  line_total: number;
  gst_per: number;
  remarks?: string;
  discount_percent?: number;
  discount_amount?: number;
}

/** Item table + Total row column widths (must add up to 100%). */
const COL = {
  sr: "4%",
  desc: "19%",
  style: "9%",
  color: "7%",
  size: "6%",
  hsn: "8%",
  gst: "6%",
  pcs: "5%",
  rate: "9%",
  discPct: "6%",
  discAmt: "9%",
  amount: "12%",
} as const;

interface BankDetails {
  bank_name?: string;
  account_number?: string;
  ifsc_code?: string;
  account_holder?: string;
}

interface PurchaseReturnPrintProps {
  returnData: {
    id: string;
    return_number?: string;
    return_date: string;
    supplier_name: string;
    supplier_address?: string;
    supplier_phone?: string;
    supplier_gst?: string;
    original_bill_number?: string;
    original_bill_date?: string;
    gross_amount: number;
    is_dc?: boolean;
    gst_amount: number;
    net_amount: number;
    notes?: string;
    discount_amount?: number;
    discount_percent?: number;
    round_off?: number | null;
  };
  items: PurchaseReturnItem[];
  businessDetails?: {
    business_name?: string;
    address?: string;
    mobile_number?: string;
    email_id?: string;
    gst_number?: string;
    state?: string;
    city?: string;
  };
  saleSettings?: {
    terms_list?: string[];
    bank_details?: BankDetails;
    show_bank_details?: boolean;
    logo_url?: string;
  };
  logoUrl?: string;
}

// Number to words conversion
const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 
              'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function numberToWords(num: number): string {
  if (num === 0) return 'Zero';
  if (num < 0) return 'Minus ' + numberToWords(Math.abs(num));
  
  let words = '';
  
  if (Math.floor(num / 10000000) > 0) {
    words += numberToWords(Math.floor(num / 10000000)) + ' Crore ';
    num %= 10000000;
  }
  
  if (Math.floor(num / 100000) > 0) {
    words += numberToWords(Math.floor(num / 100000)) + ' Lakh ';
    num %= 100000;
  }
  
  if (Math.floor(num / 1000) > 0) {
    words += numberToWords(Math.floor(num / 1000)) + ' Thousand ';
    num %= 1000;
  }
  
  if (Math.floor(num / 100) > 0) {
    words += numberToWords(Math.floor(num / 100)) + ' Hundred ';
    num %= 100;
  }
  
  if (num > 0) {
    if (num < 20) {
      words += ones[num];
    } else {
      words += tens[Math.floor(num / 10)];
      if (num % 10 > 0) {
        words += ' ' + ones[num % 10];
      }
    }
  }
  
  return words.trim();
}

function amountInWords(amount: number): string {
  const rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  
  let result = numberToWords(rupees) + ' Rupees';
  if (paise > 0) {
    result += ' and ' + numberToWords(paise) + ' Paise';
  }
  result += ' Only';
  
  return result.toUpperCase();
}

/** Best-effort city from a free-text address (last meaningful word, e.g. SURAT). */
function extractCityFromAddress(addr?: string): string {
  if (!addr?.trim()) return "";
  const words = addr.toUpperCase().match(/[A-Z]{3,}/g) || [];
  const noise = new Set([
    "ROAD", "ROSD", "GATE", "MAIN", "IND", "PLOT", "SHOP", "FLOOR", "NEAR", "OPP",
    "AREA", "ZONE", "PHASE", "BLOCK", "SECTOR", "STREET", "LANE", "CROSS", "COMPLEX",
    "BUILDING", "HOUSE", "LIMITED", "PRIVATE", "INDIA", "GATED", "INDUSTRIAL", "ESTATE",
  ]);
  const candidates = words.filter((w) => !noise.has(w));
  return candidates.length ? candidates[candidates.length - 1] : "";
}

export const PurchaseReturnPrint = forwardRef<HTMLDivElement, PurchaseReturnPrintProps>(
  ({ returnData, items, businessDetails, saleSettings, logoUrl }, ref) => {
    const isDC = !!returnData.is_dc;
    const totalQty = items.reduce((sum, item) => sum + item.qty, 0);
    const lineDiscountTotal = items.reduce((sum, item) => sum + (item.discount_amount || 0), 0);
    const grossWithoutDiscount = items.reduce(
      (sum, item) => sum + (Number(item.qty) || 0) * (Number(item.pur_price) || 0),
      0
    );
    const headerDiscount = returnData.discount_amount || 0;
    const discountAmount = lineDiscountTotal + headerDiscount;
    const discountPercent = returnData.discount_percent || 0;
    // Trust the saved return totals rather than re-deriving — keeps print
    // in sync with the Purchase Return summary (Net Amount on the form).
    const totalAfterTax = Number(returnData.net_amount) || 0;
    const gstAmount = Number(returnData.gst_amount) || 0;
    const roundOff = Number(returnData.round_off) || 0;
    const amountBeforeTax = totalAfterTax - gstAmount - roundOff;

    const orgGstin = businessDetails?.gst_number || null;
    const supplierGstin = returnData.supplier_gst || null;
    // Org (settings GSTIN) vs supplier GSTIN → IGST when states differ (GST rules).
    const interState = !isDC && isInterState(orgGstin, supplierGstin);
    const cgstAmount = interState ? 0 : gstAmount / 2;
    const sgstAmount = interState ? 0 : gstAmount / 2;
    const igstAmount = interState ? gstAmount : 0;

    const gstRates = items.map((i) => Number(i.gst_per) || 0).filter((r) => r > 0);
    const uniformGstRate =
      gstRates.length > 0 && gstRates.every((r) => r === gstRates[0]) ? gstRates[0] : 0;
    const halfRate = uniformGstRate > 0 ? uniformGstRate / 2 : 0;

    const supplierStateLabel = formatGstStateLabel(supplierGstin);
    const orgState = getStateFromGSTIN(orgGstin);
    const orgStateLabel =
      formatGstStateLabel(orgGstin) ||
      (businessDetails?.state
        ? `${String(businessDetails.state).toUpperCase()}${orgState.code ? ` - ${orgState.code}` : ""}`
        : "");
    const supplierCity =
      extractCityFromAddress(returnData.supplier_address) || "";
    const orgCity =
      businessDetails?.city || extractCityFromAddress(businessDetails?.address) || "";

    // Get bank details from settings
    const bankDetails = saleSettings?.bank_details;
    const showBankDetails = saleSettings?.show_bank_details !== false && bankDetails;
    
    // Get logo URL
    const logo = logoUrl || saleSettings?.logo_url;

    const itemPages = useMemo(() => paginatePurchaseReturnItems(items), [items]);
    const pageCount = itemPages.length;
    const returnDateLabel = format(new Date(returnData.return_date), "dd/MM/yyyy");

    const fmtDate = (iso?: string | null) =>
      iso ? format(new Date(iso), "dd/MM/yyyy") : "";

    return (
      <div
        ref={ref}
        className="pr-print-root bg-white text-black"
        style={{ width: "210mm", fontFamily: "Arial, Helvetica, sans-serif" }}
      >
        <style>
          {`
            @media print {
              @page {
                size: A4 portrait;
                margin: 8mm;
              }
              html, body {
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
                color: #000 !important;
              }
              .pr-print-root, .pr-print-root * {
                color: #000 !important;
              }
              .pr-print-page {
                page-break-after: always;
                break-after: page;
              }
              .pr-print-page:last-child {
                page-break-after: auto;
                break-after: auto;
              }
              .pr-print-footer-block {
                page-break-inside: avoid;
                break-inside: avoid;
              }
              thead { display: table-header-group; }
            }
            .pr-print-root {
              color: #000;
              font-size: 12px;
              line-height: 1.35;
              -webkit-font-smoothing: antialiased;
            }
            .pr-print-page {
              box-sizing: border-box;
              width: 100%;
              min-height: 281mm;
              padding: 0;
              display: flex;
              flex-direction: column;
            }
            .pr-border {
              border: 2px solid #000;
            }
            .pr-border-t { border-top: 2px solid #000; }
            .pr-border-b { border-bottom: 2px solid #000; }
            .pr-border-l { border-left: 2px solid #000; }
            .pr-border-r { border-right: 2px solid #000; }
            .pr-table {
              width: 100%;
              border-collapse: collapse;
              font-size: 12px;
            }
            .pr-table th, .pr-table td {
              border: 1.5px solid #000;
              padding: 3px 5px;
              color: #000;
            }
            .pr-table th {
              background-color: #dcdcdc;
              font-weight: 700;
              text-align: center;
              font-size: 11px;
              text-transform: uppercase;
              letter-spacing: 0.02em;
            }
            .pr-table tbody td {
              font-weight: 500;
            }
            .pr-cell {
              font-size: 12px;
              padding: 3px 5px;
              color: #000;
            }
            .pr-label {
              font-weight: 700;
              min-width: 78px;
              display: inline-block;
              color: #000;
            }
            .pr-value-emphasis {
              font-weight: 700;
            }
            .pr-section-title {
              font-weight: 700;
              font-size: 12px;
              background-color: #e8e8e8 !important;
              border-bottom: 1.5px solid #000;
            }
            .pr-doc-title {
              font-weight: 800;
              letter-spacing: 0.04em;
            }
            .pr-header-name {
              font-weight: 800;
              font-size: 17px;
              color: #000;
            }
            .pr-total-highlight {
              font-weight: 800;
              font-size: 13px;
            }
          `}
        </style>

        {itemPages.map((pageItems, pageIndex) => {
          const isFirst = pageIndex === 0;
          const isLast = pageIndex === pageCount - 1;
          const padRows = isLast ? purchaseReturnPadRowCount(items.length, pageCount) : 0;
          const srStart = itemPages.slice(0, pageIndex).reduce((acc, p) => acc + p.length, 0);
          return (
        <div key={pageIndex} className="pr-print-page pr-border">
          {isFirst ? (
          <>
          {/* Header Section - Business name centered, logo on right */}
          <div className="flex items-start pr-border-b p-1">
            {/* Empty left space for balance */}
            <div style={{ flex: 1 }}></div>
            
            {/* Center - Business Name & Address */}
            <div style={{ flex: 2 }} className="text-center">
              <h1 className="pr-header-name mb-0.5">{businessDetails?.business_name || "Company Name"}</h1>
              <p className="text-xs leading-snug font-medium">{businessDetails?.address || ""}</p>
              <p className="text-sm font-semibold">
                {businessDetails?.mobile_number && `Phone: ${businessDetails.mobile_number}`}
                {businessDetails?.email_id && ` | Email: ${businessDetails.email_id}`}
              </p>
              <p className="text-sm">
                <span className="pr-label">GSTIN</span>:{" "}
                <span className="pr-value-emphasis">{businessDetails?.gst_number || ""}</span>
              </p>
            </div>
            
            {/* Right - Logo */}
            <div style={{ flex: 1 }} className="text-right">
              {logo ? (
                <img src={logo} alt="Logo" style={{ maxHeight: "50px", maxWidth: "80px", marginLeft: "auto" }} />
              ) : (
                <div className="text-xs text-gray-400 italic">Logo</div>
              )}
            </div>
          </div>

          {/* Title */}
          <div className="text-center pr-border-b py-1.5" style={{ backgroundColor: "#e8e8e8" }}>
            <h2 className="text-base pr-doc-title">
              PURCHASE RETURN ({isDC ? "DELIVERY CHALLAN" : "DEBIT NOTE"})
            </h2>
          </div>

          {/* Billed To / Shipped To Section */}
          <div className="flex pr-border-b">
            <div className="w-1/2 pr-border-r p-1">
              <p className="pr-section-title mb-1 px-1 py-0.5">Details Of Supplier (Billed To)</p>
              <div className="pr-cell">
                <p>
                  <span className="pr-label">Name</span>:{" "}
                  <span className="pr-value-emphasis">{returnData.supplier_name}</span>
                </p>
                <p><span className="pr-label">Address</span>: {returnData.supplier_address || ""}</p>
                <p><span className="pr-label">City</span>: {supplierCity}</p>
                <p><span className="pr-label">State</span>: {supplierStateLabel}</p>
                <p>
                  <span className="pr-label">GSTIN No</span>:{" "}
                  <span className="pr-value-emphasis">{returnData.supplier_gst || ""}</span>
                </p>
              </div>
            </div>
            <div className="w-1/2 p-1">
              <p className="pr-section-title mb-1 px-1 py-0.5">Details Of Consignee (Shipped To)</p>
              <div className="pr-cell">
                <p>
                  <span className="pr-label">Name</span>:{" "}
                  <span className="pr-value-emphasis">{businessDetails?.business_name || ""}</span>
                </p>
                <p><span className="pr-label">Address</span>: {businessDetails?.address || ""}</p>
                <p><span className="pr-label">City</span>: {orgCity}</p>
                <p><span className="pr-label">State</span>: {orgStateLabel}</p>
                <p><span className="pr-label">Broker</span>: Direct Party</p>
              </div>
            </div>
          </div>

          {/* Return Details Section */}
          <div className="flex pr-border-b">
            <div className="w-1/2 pr-border-r p-1">
              <div className="pr-cell">
                <p><span className="pr-label">LrNo :</span></p>
                <p><span className="pr-label">Lr Dt :</span> {format(new Date(returnData.return_date), "dd/MM/yyyy")}</p>
                <p><span className="pr-label">Transport</span>:</p>
              </div>
            </div>
            <div className="w-1/2 p-1">
              <div className="flex">
                <div className="w-1/2 pr-cell">
                  <p>
                    <span className="pr-label">Return No</span>:{" "}
                    <span className="pr-value-emphasis">{returnData.return_number || ""}</span>
                  </p>
                  <p>
                    <span className="pr-label">Return Dt</span>:{" "}
                    <span className="pr-value-emphasis">{returnDateLabel}</span>
                  </p>
                  <p><span className="pr-label">Party DebitNote No.</span>:</p>
                  <p>
                    <span className="pr-label">Party DebitNote Date:</span> {returnDateLabel}
                  </p>
                </div>
                <div className="w-1/2 pr-cell">
                  <p>
                    <span className="pr-label">S Bill No.</span>:{" "}
                    <span className="pr-value-emphasis">{returnData.original_bill_number || ""}</span>
                  </p>
                  <p>
                    <span className="pr-label">S Bill Date.</span>:{" "}
                    <span className="pr-value-emphasis">{fmtDate(returnData.original_bill_date)}</span>
                  </p>
                  <p><span className="pr-label">Agst Bill No.</span>:</p>
                  <p><span className="pr-label">Agst Bill Date.</span>:</p>
                </div>
              </div>
            </div>
          </div>
          </>
          ) : (
            <div className="pr-border-b px-2 py-1 text-center" style={{ backgroundColor: "#f5f5f5" }}>
              <p className="text-sm font-bold">{businessDetails?.business_name || "Company Name"}</p>
              <p className="text-xs font-bold">
                PURCHASE RETURN ({isDC ? "DELIVERY CHALLAN" : "DEBIT NOTE"}) — Page {pageIndex + 1} of {pageCount}
              </p>
              <p className="text-xs">
                Return No: {returnData.return_number || "—"} | Date: {returnDateLabel}
                {returnData.original_bill_number ? ` | S Bill: ${returnData.original_bill_number}` : ""}
              </p>
            </div>
          )}

          <div style={{ flex: 1, minHeight: 0 }}>
          <table className="pr-table">
            <thead>
              <tr>
                <th style={{ width: COL.sr }}>Sr</th>
                <th style={{ width: COL.desc }}>Description Of Goods</th>
                <th style={{ width: COL.style }}>Style</th>
                <th style={{ width: COL.color }}>Color</th>
                <th style={{ width: COL.size }}>Size</th>
                <th style={{ width: COL.hsn }}>Hsn Code</th>
                <th style={{ width: COL.gst }}>GST%</th>
                <th style={{ width: COL.pcs }}>Pcs</th>
                <th style={{ width: COL.rate }}>Rate</th>
                <th style={{ width: COL.discPct }}>Disc%</th>
                <th style={{ width: COL.discAmt }}>Disc Amt</th>
                <th style={{ width: COL.amount }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((item, index) => (
                <tr key={item.id}>
                  <td className="text-center">{srStart + index + 1}</td>
                  <td className="font-semibold">{item.product_name || "-"}</td>
                  <td className="text-center">{item.style || "-"}</td>
                  <td className="text-center">{item.color || "-"}</td>
                  <td className="text-center">{item.size || "-"}</td>
                  <td className="text-center">{isDC ? "" : (item.hsn_code || "")}</td>
                  <td className="text-center">{isDC ? "" : `${Number(item.gst_per) || 0}%`}</td>
                  <td className="text-center">{item.qty}</td>
                  <td className="text-right">{(Number(item.pur_price) || 0).toFixed(2)}</td>
                  <td className="text-right">{(Number(item.discount_percent) || 0).toFixed(2)}</td>
                  <td className="text-right">{(Number(item.discount_amount) || 0).toFixed(2)}</td>
                  <td className="text-right">{((Number(item.qty) || 0) * (Number(item.pur_price) || 0)).toFixed(2)}</td>
                </tr>
              ))}
              {padRows > 0 &&
                Array.from({ length: padRows }).map((_, index) => (
                <tr key={`empty-${index}`} style={{ height: "18px" }}>
                  {Array.from({ length: 12 }).map((__, c) => (
                    <td key={c}>&nbsp;</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          </div>

          {isLast ? (
          <div className="pr-print-footer-block" style={{ marginTop: "auto" }}>
          {/* Total Row */}
          <div className="flex pr-border-t">
            <div className="pr-border-r p-1 text-center font-bold" style={{ width: COL.sr, fontSize: "12px" }}></div>
            <div className="pr-border-r p-1 font-bold" style={{ width: COL.desc, fontSize: "12px" }}>Total</div>
            <div className="pr-border-r p-1" style={{ width: COL.style, fontSize: "12px" }}></div>
            <div className="pr-border-r p-1" style={{ width: COL.color, fontSize: "12px" }}></div>
            <div className="pr-border-r p-1" style={{ width: COL.size, fontSize: "12px" }}></div>
            <div className="pr-border-r p-1" style={{ width: COL.hsn, fontSize: "12px" }}></div>
            <div className="pr-border-r p-1" style={{ width: COL.gst, fontSize: "12px" }}></div>
            <div className="pr-border-r p-1 text-center pr-value-emphasis" style={{ width: COL.pcs, fontSize: "13px" }}>{totalQty}</div>
            <div className="pr-border-r p-1" style={{ width: COL.rate, fontSize: "12px" }}></div>
            <div className="pr-border-r p-1" style={{ width: COL.discPct, fontSize: "12px" }}></div>
            <div className="pr-border-r p-1 text-right font-bold" style={{ width: COL.discAmt, fontSize: "12px" }}>{items.reduce((sum, item) => sum + (item.discount_amount || 0), 0).toFixed(2)}</div>
            <div className="p-1 text-right pr-total-highlight" style={{ width: COL.amount }}>{grossWithoutDiscount.toFixed(2)}</div>
          </div>

          {/* Remark & Discount Row */}
          <div className="flex pr-border-t">
            <div className="w-1/2 pr-border-r p-1">
              <span className="text-sm font-bold">Remark:</span>
              <span className="text-sm ml-2">{returnData.notes || ""}</span>
            </div>
            <div className="w-1/2 flex">
              <div className="w-1/2 pr-border-r p-1 text-sm">
                Less: Discount{discountPercent > 0 ? ` @ ${discountPercent.toFixed(2)}%` : ""}
              </div>
              <div className="w-1/2 p-1 text-right text-sm">{discountAmount.toFixed(2)}</div>
            </div>
          </div>

          {/* Amount in Words & Summary Section */}
          <div className="flex pr-border-t">
            <div className="w-1/2 pr-border-r">
              <div className="p-1">
                <p className="text-sm">
                  <span className="pr-label">In Words :</span>{" "}
                  <span className="pr-value-emphasis">{amountInWords(totalAfterTax)}</span>
                </p>
              </div>
              
              {/* Bank Details */}
              {showBankDetails && (
                <div className="pr-border-t p-1">
                  <p className="text-sm font-bold mb-1">BANK DETAILS:</p>
                  {bankDetails?.bank_name && <p className="text-sm">Bank: {bankDetails.bank_name}</p>}
                  {bankDetails?.account_holder && <p className="text-sm">A/c Holder: {bankDetails.account_holder}</p>}
                  {bankDetails?.account_number && <p className="text-sm">A/c No: {bankDetails.account_number}</p>}
                  {bankDetails?.ifsc_code && <p className="text-sm">IFSC: {bankDetails.ifsc_code}</p>}
                </div>
              )}

            </div>

            {/* Amount Summary */}
            <div className="w-1/2">
              {!isDC && (
                <div className="flex pr-border-b">
                  <div className="w-2/3 pr-border-r p-1 text-sm font-bold">Total Amount Before Tax</div>
                  <div className="w-1/3 p-1 text-right text-sm">{amountBeforeTax.toFixed(2)}</div>
                </div>
              )}
              {!isDC && (
                <>
                  {interState ? (
                    <div className="flex pr-border-b">
                      <div className="w-2/3 pr-border-r p-1 text-sm font-bold">
                        Add : IGST{uniformGstRate > 0 ? ` @ ${uniformGstRate}%` : ""}
                      </div>
                      <div className="w-1/3 p-1 text-right text-sm">{igstAmount.toFixed(2)}</div>
                    </div>
                  ) : (
                    <>
                      <div className="flex pr-border-b">
                        <div className="w-2/3 pr-border-r p-1 text-sm font-bold">
                          Add : CGST{halfRate > 0 ? ` @ ${halfRate}%` : ""}
                        </div>
                        <div className="w-1/3 p-1 text-right text-sm">{cgstAmount.toFixed(2)}</div>
                      </div>
                      <div className="flex pr-border-b">
                        <div className="w-2/3 pr-border-r p-1 text-sm font-bold">
                          Add : SGST{halfRate > 0 ? ` @ ${halfRate}%` : ""}
                        </div>
                        <div className="w-1/3 p-1 text-right text-sm">{sgstAmount.toFixed(2)}</div>
                      </div>
                    </>
                  )}
                  {roundOff !== 0 && (
                    <div className="flex pr-border-b">
                      <div className="w-2/3 pr-border-r p-1 text-sm font-bold">Round Off</div>
                      <div className="w-1/3 p-1 text-right text-sm">{roundOff > 0 ? "+" : ""}{roundOff.toFixed(2)}</div>
                    </div>
                  )}
                  <div className="flex pr-border-b" style={{ backgroundColor: "#f0f0f0" }}>
                    <div className="w-2/3 pr-border-r p-1 text-sm pr-total-highlight">Total Amount After Tax</div>
                    <div className="w-1/3 p-1 text-right pr-total-highlight">{totalAfterTax.toFixed(2)}</div>
                  </div>
                </>
              )}
              {isDC && roundOff !== 0 && (
                <div className="flex pr-border-b">
                  <div className="w-2/3 pr-border-r p-1 text-sm font-bold">Round Off</div>
                  <div className="w-1/3 p-1 text-right text-sm">{roundOff > 0 ? "+" : ""}{roundOff.toFixed(2)}</div>
                </div>
              )}
              {isDC && (
                <div className="flex pr-border-b">
                  <div className="w-2/3 pr-border-r p-1 text-sm font-bold">Total Amount</div>
                  <div className="w-1/3 p-1 text-right text-sm font-bold">{totalAfterTax.toFixed(2)}</div>
                </div>
              )}

              {/* Signatory */}
              <div className="p-2 text-center">
                <p className="text-sm font-bold mb-4">For, {businessDetails?.business_name || ""}</p>
                <p className="text-sm font-bold">Authorised Signatory</p>
              </div>
            </div>
          </div>
          </div>
          ) : (
            <div className="pr-border-t px-2 py-2 text-center text-xs" style={{ marginTop: "auto" }}>
              <p className="font-semibold">Continued on next page…</p>
              <p className="mt-1">For, {businessDetails?.business_name || ""}</p>
            </div>
          )}
        </div>
          );
        })}
      </div>
    );
  }
);

PurchaseReturnPrint.displayName = "PurchaseReturnPrint";
