import { forwardRef } from "react";
import { saleReturnRefundModeLabel } from "@/utils/cashierSaleReturnRefunds";
import { formatReturnTime } from "@/utils/returnTimeDisplay";
import {
  saleReturnIsInclusive,
  saleReturnLineTaxable,
  saleReturnTaxableAmount,
  type SaleReturnCreditPrintInfo,
} from "@/utils/saleReturnPrintMeta";

interface SaleReturnItem {
  product_name: string;
  size: string;
  color: string | null;
  barcode: string | null;
  quantity: number;
  unit_price: number;
  gst_percent: number;
  line_total: number;
}

interface SaleReturn {
  return_number?: string | null;
  credit_note_number?: string | null;
  customer_name: string;
  customer_phone?: string | null;
  created_at?: string | null;
  credit_info?: SaleReturnCreditPrintInfo | null;
  original_sale_number: string | null;
  return_date: string;
  gross_amount: number;
  gst_amount: number;
  net_amount: number;
  notes: string | null;
  items?: SaleReturnItem[];
  /** cash_refund shows refund voucher title; credit_note / default shows credit note. */
  refund_type?: string | null;
  payment_method?: string | null;
  /** Credit later paid out to the customer (credit-note returns marked refunded). */
  refunded_amount?: number | null;
  refunded_on?: string | null;
  refunded_mode?: string | null;
}

interface BusinessDetails {
  business_name: string | null;
  address: string | null;
  mobile_number: string | null;
  gst_number: string | null;
}

interface SaleReturnPrintProps {
  saleReturn: SaleReturn;
  businessDetails: BusinessDetails;
  logoUrl?: string | null;
  format?: 'a4' | 'a5' | 'a5-horizontal';
}

function laserPageDimensions(format: 'a4' | 'a5' | 'a5-horizontal') {
  switch (format) {
    case 'a5-horizontal':
      return {
        width: '210mm',
        minHeight: '148mm',
        printWidth: '200mm',
        printMinHeight: '138mm',
        pageSize: 'A5 landscape',
      };
    case 'a5':
      return {
        width: '148mm',
        minHeight: '210mm',
        printWidth: '138mm',
        printMinHeight: '200mm',
        pageSize: 'A5 portrait',
      };
    default:
      return {
        width: '210mm',
        minHeight: '297mm',
        printWidth: '200mm',
        printMinHeight: '287mm',
        pageSize: 'A4 portrait',
      };
  }
}

// Number to words helper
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
      if (num % 10 > 0) words += ' ' + ones[num % 10];
    }
  }
  return words.trim();
}

function amountInWords(amount: number): string {
  const rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  let result = numberToWords(rupees) + ' Rupees';
  if (paise > 0) result += ' and ' + numberToWords(paise) + ' Paise';
  return result.toUpperCase() + ' ONLY';
}

export const SaleReturnPrint = forwardRef<HTMLDivElement, SaleReturnPrintProps>(
  ({ saleReturn, businessDetails, format = 'a4', logoUrl }, ref) => {
    const creditRefunded = saleReturn.refund_type !== 'cash_refund' ? Number(saleReturn.refunded_amount || 0) : 0;
    const totalQty = saleReturn.items?.reduce((sum, item) => sum + item.quantity, 0) || 0;
    const page = laserPageDimensions(format);
    const returnTime = formatReturnTime(saleReturn.created_at);
    const creditInfo = saleReturn.refund_type === 'cash_refund' ? null : saleReturn.credit_info ?? null;
    const inclusive = saleReturnIsInclusive(saleReturn);
    const taxableAmount = saleReturnTaxableAmount(saleReturn);

    return (
      <div 
        ref={ref} 
        className="credit-note-print print-document"
        style={{
          width: page.width,
          minHeight: page.minHeight,
          padding: '10mm',
          fontFamily: 'Arial, sans-serif',
          fontSize: '10pt',
          backgroundColor: 'white',
          color: 'black',
          boxSizing: 'border-box'
        }}
      >
        {/* Outer Border Container */}
        <div style={{ border: '2px solid #000' }}>
          {/* Company Header */}
          <div style={{ 
            textAlign: 'center', 
            borderBottom: '2px solid #000',
            padding: '10px'
          }}>
            {logoUrl && (
              <img
                src={logoUrl}
                alt="Logo"
                style={{ maxHeight: '18mm', maxWidth: '60mm', margin: '0 auto 4px', display: 'block', objectFit: 'contain' }}
              />
            )}
            <div style={{ fontSize: '16pt', fontWeight: 'bold', marginBottom: '4px' }}>
              {businessDetails.business_name || "Business Name"}
            </div>
            <div style={{ fontSize: '9pt', marginBottom: '2px' }}>
              {businessDetails.address || "Business Address"}
            </div>
            <div style={{ fontSize: '9pt' }}>
              Phone: {businessDetails.mobile_number || "N/A"} | GSTIN: {businessDetails.gst_number || "N/A"}
            </div>
          </div>

          {/* Document Title */}
          <div style={{ 
            textAlign: 'center', 
            borderBottom: '2px solid #000',
            padding: '8px',
            backgroundColor: '#f5f5f5',
            fontSize: '14pt',
            fontWeight: 'bold',
            letterSpacing: '2px'
          }}>
            {saleReturn.refund_type === 'cash_refund'
              ? 'REFUND VOUCHER (SALE RETURN)'
              : 'CREDIT NOTE (SALE RETURN)'}
          </div>

          {/* Customer & Return Details */}
          <div style={{ display: 'flex', borderBottom: '1px solid #000' }}>
            <div style={{ flex: 1, padding: '8px', borderRight: '1px solid #000', fontSize: '9pt' }}>
              <div style={{ fontWeight: 'bold', marginBottom: '6px', borderBottom: '1px solid #ccc', paddingBottom: '4px' }}>
                CUSTOMER DETAILS:
              </div>
              <div><strong>Name:</strong> {saleReturn.customer_name}</div>
              {saleReturn.customer_phone && (
                <div><strong>Mobile:</strong> {saleReturn.customer_phone}</div>
              )}
              {saleReturn.original_sale_number && (
                <div><strong>Original Invoice:</strong> {saleReturn.original_sale_number}</div>
              )}
            </div>
            <div style={{ width: '40%', padding: '8px', fontSize: '9pt' }}>
              <div style={{ fontWeight: 'bold', marginBottom: '6px', borderBottom: '1px solid #ccc', paddingBottom: '4px' }}>
                RETURN DETAILS:
              </div>
              {saleReturn.return_number && (
                <div><strong>Return No:</strong> {saleReturn.return_number}</div>
              )}
              {saleReturn.credit_note_number && (
                <div><strong>Credit Note No:</strong> {saleReturn.credit_note_number}</div>
              )}
              <div>
                <strong>Return Date:</strong> {new Date(saleReturn.return_date).toLocaleDateString('en-IN')}
                {returnTime ? ` ${returnTime}` : ''}
              </div>
              {saleReturn.refund_type === 'cash_refund' && (
                <div><strong>Refund Mode:</strong> {saleReturnRefundModeLabel(saleReturn)}</div>
              )}
              {creditInfo && (
                <>
                  <div><strong>CN Status:</strong> <strong>{creditInfo.label}</strong></div>
                  {creditInfo.state !== 'refunded' && creditInfo.adjustedAmount > 0.005 && (
                    <div><strong>Adjusted:</strong> ₹{creditInfo.adjustedAmount.toFixed(2)}</div>
                  )}
                  {creditInfo.state !== 'refunded' && creditInfo.state !== 'adjusted' && (
                    <div><strong>CN Balance:</strong> ₹{creditInfo.balanceAmount.toFixed(2)}</div>
                  )}
                  {creditInfo.redeemedBills.length > 0 && (
                    <div>
                      <strong>Used on:</strong>{' '}
                      {creditInfo.redeemedBills
                        .map((bill) =>
                          creditInfo.redeemedBills.length > 1 && bill.amount > 0.005
                            ? `${bill.saleNumber} (₹${bill.amount.toFixed(2)})`
                            : bill.saleNumber,
                        )
                        .join(', ')}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Items Table */}
          <table
            className="print-table"
            style={{
            width: '100%', 
            borderCollapse: 'collapse',
            tableLayout: 'fixed',
            fontSize: '9pt'
          }}>
            <colgroup>
              <col style={{ width: '5%' }} />
              <col style={{ width: '25%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '6%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '7%' }} />
              <col style={{ width: '13%' }} />
              <col style={{ width: '16%' }} />
            </colgroup>
            <thead>
              <tr style={{ backgroundColor: '#f5f5f5' }}>
                <th style={{ border: '1px solid #000', padding: '6px', fontWeight: 'bold' }}>Sr.</th>
                <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'left', fontWeight: 'bold' }}>Product Description</th>
                <th style={{ border: '1px solid #000', padding: '6px', fontWeight: 'bold' }}>Size</th>
                <th style={{ border: '1px solid #000', padding: '6px', fontWeight: 'bold' }}>Color</th>
                <th style={{ border: '1px solid #000', padding: '6px', fontWeight: 'bold' }}>Qty</th>
                <th style={{ border: '1px solid #000', padding: '6px', fontWeight: 'bold', textAlign: 'right' }}>Rate</th>
                <th style={{ border: '1px solid #000', padding: '6px', fontWeight: 'bold', textAlign: 'center' }}>GST %</th>
                <th style={{ border: '1px solid #000', padding: '6px', fontWeight: 'bold', textAlign: 'right' }}>Taxable</th>
                <th style={{ border: '1px solid #000', padding: '6px', fontWeight: 'bold', textAlign: 'right' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {saleReturn.items?.map((item, index) => (
                <tr key={index}>
                  <td style={{ border: '1px solid #000', padding: '5px', textAlign: 'center' }}>{index + 1}</td>
                  <td style={{ border: '1px solid #000', padding: '5px' }}>{item.product_name}</td>
                  <td style={{ border: '1px solid #000', padding: '5px', textAlign: 'center' }}>{item.size}</td>
                  <td style={{ border: '1px solid #000', padding: '5px', textAlign: 'center' }}>{item.color || '-'}</td>
                  <td style={{ border: '1px solid #000', padding: '5px', textAlign: 'center' }}>{item.quantity}</td>
                  <td style={{ border: '1px solid #000', padding: '5px', textAlign: 'right' }}>₹{item.unit_price.toFixed(2)}</td>
                  <td style={{ border: '1px solid #000', padding: '5px', textAlign: 'center' }}>{item.gst_percent}%</td>
                  <td style={{ border: '1px solid #000', padding: '5px', textAlign: 'right' }}>₹{saleReturnLineTaxable(item.line_total, item.gst_percent, inclusive).toFixed(2)}</td>
                  <td style={{ border: '1px solid #000', padding: '5px', textAlign: 'right', fontWeight: 'bold' }}>₹{item.line_total.toFixed(2)}</td>
                </tr>
              ))}
              {/* Empty rows for minimum display */}
              {(saleReturn.items?.length || 0) < 3 && Array.from({ length: 3 - (saleReturn.items?.length || 0) }).map((_, index) => (
                <tr key={`empty-${index}`}>
                  <td style={{ border: '1px solid #000', padding: '5px', height: '20px' }}>&nbsp;</td>
                  <td style={{ border: '1px solid #000', padding: '5px' }}>&nbsp;</td>
                  <td style={{ border: '1px solid #000', padding: '5px' }}>&nbsp;</td>
                  <td style={{ border: '1px solid #000', padding: '5px' }}>&nbsp;</td>
                  <td style={{ border: '1px solid #000', padding: '5px' }}>&nbsp;</td>
                  <td style={{ border: '1px solid #000', padding: '5px' }}>&nbsp;</td>
                  <td style={{ border: '1px solid #000', padding: '5px' }}>&nbsp;</td>
                  <td style={{ border: '1px solid #000', padding: '5px' }}>&nbsp;</td>
                  <td style={{ border: '1px solid #000', padding: '5px' }}>&nbsp;</td>
                </tr>
              ))}
              {/* Total Row */}
              <tr style={{ backgroundColor: '#f5f5f5', fontWeight: 'bold' }}>
                <td colSpan={4} style={{ border: '1px solid #000', padding: '6px', textAlign: 'right' }}>TOTAL</td>
                <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center' }}>{totalQty}</td>
                <td style={{ border: '1px solid #000', padding: '6px' }}>&nbsp;</td>
                <td style={{ border: '1px solid #000', padding: '6px' }}>&nbsp;</td>
                <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'right' }}>₹{taxableAmount.toFixed(2)}</td>
                <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'right' }}>₹{saleReturn.gross_amount.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>

          {/* Amount Summary & Amount in Words */}
          <div style={{ display: 'flex', borderTop: '1px solid #000' }}>
            {/* Amount in Words */}
            <div style={{ flex: 1, padding: '10px', borderRight: '1px solid #000', fontSize: '9pt' }}>
              <div style={{ fontWeight: 'bold', marginBottom: '4px' }}>Amount in Words:</div>
              <div style={{ fontStyle: 'italic' }}>{amountInWords(saleReturn.net_amount)}</div>
              
              {saleReturn.notes && (
                <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px solid #ccc' }}>
                  <strong>Notes:</strong> {saleReturn.notes}
                </div>
              )}
            </div>

            {/* Amount Summary */}
            <div style={{ width: '40%', fontSize: '9pt' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderBottom: '1px solid #ddd' }}>
                <span>Gross Amount:</span>
                <span>₹{saleReturn.gross_amount.toFixed(2)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderBottom: '1px solid #ddd', fontWeight: 'bold' }}>
                <span>Taxable Amount:</span>
                <span>₹{taxableAmount.toFixed(2)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderBottom: '1px solid #ddd' }}>
                <span>Total GST:</span>
                <span>₹{saleReturn.gst_amount.toFixed(2)}</span>
              </div>
              <div style={{ 
                display: 'flex', 
                justifyContent: 'space-between', 
                padding: '8px 10px',
                backgroundColor: '#f0f0f0',
                fontWeight: 'bold',
                fontSize: '11pt'
              }}>
                <span>NET CREDIT AMOUNT:</span>
                <span>₹{saleReturn.net_amount.toFixed(2)}</span>
              </div>
              {creditRefunded > 0.005 && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 10px', fontWeight: 'bold' }}>
                    <span>
                      Refunded to Customer ({saleReturnRefundModeLabel({ payment_method: saleReturn.refunded_mode })}
                      {saleReturn.refunded_on ? `, ${new Date(saleReturn.refunded_on).toLocaleDateString('en-IN')}` : ''}):
                    </span>
                    <span>₹{creditRefunded.toFixed(2)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 10px', fontWeight: 'bold' }}>
                    <span>BALANCE CREDIT:</span>
                    <span>₹{Math.max(0, saleReturn.net_amount - creditRefunded).toFixed(2)}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Declaration & Signature */}
          <div style={{ 
            display: 'flex', 
            borderTop: '2px solid #000',
            padding: '10px',
            fontSize: '8pt'
          }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 'bold', marginBottom: '4px' }}>Declaration:</div>
              <div style={{ lineHeight: 1.4 }}>
                We declare that this credit note shows the actual credit amount for goods returned.
                {creditRefunded > 0.005
                  ? "This credit has been refunded to the customer."
                  : creditInfo?.state === 'adjusted'
                    ? "This credit has been fully adjusted."
                    : "This credit can be adjusted against future purchases."}
              </div>
            </div>
            <div style={{ width: '150px', textAlign: 'center', paddingTop: '30px' }}>
              <div style={{ borderTop: '1px solid #000', paddingTop: '4px' }}>
                <div style={{ fontWeight: 'bold' }}>Authorised Signatory</div>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div style={{ 
            textAlign: 'center', 
            borderTop: '1px solid #000',
            padding: '8px',
            fontSize: '8pt',
            color: '#666'
          }}>
            Thank you for your business
          </div>
        </div>
      </div>
    );
  }
);

SaleReturnPrint.displayName = "SaleReturnPrint";
