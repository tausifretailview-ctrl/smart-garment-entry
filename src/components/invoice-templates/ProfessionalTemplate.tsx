import React from 'react';
import { numberToWords } from '@/lib/utils';
import '@/styles/professional-invoice.css';
import '@/styles/print-invoice-core.css';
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
  brand?: string;
  category?: string;
  color?: string;
  style?: string;
  gstPercent?: number;
  itemNotes?: string;
}

interface GroupedItem {
  particulars: string;
  itemNotes?: string;
  color?: string;
  brand?: string;
  style?: string;
  rate: number;
  sizeQtyList: Array<{ size: string; qty: number }>;
  totalQty: number;
  totalAmount: number;
}

interface ProfessionalTemplateProps {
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
  salesman?: string;
  notes?: string;
  items: InvoiceItem[];
  subtotal: number;
  discount: number;
  saleReturnAdjust?: number;
  taxableAmount: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  totalTax: number;
  roundOff: number;
  grandTotal: number;
  /** Sale Return printed in this invoice format: title shown instead of the invoice title. */
  creditNoteTitle?: string;
  totalSavings?: number;
  showMRP?: boolean;
  showHSN?: boolean;
  showBarcode?: boolean;
  showGSTBreakdown?: boolean;
  showBankDetails?: boolean;
  minItemRows?: number;
  showTotalQuantity?: boolean;
  amountWithDecimal?: boolean;
  showReceivedAmount?: boolean;
  showBalanceAmount?: boolean;
  showPartyBalance?: boolean;
  showTaxDetails?: boolean;
  showYouSaved?: boolean;
  amountWithGrouping?: boolean;
  paymentMethod?: string;
  amountPaid?: number;
  balanceDue?: number;
  cashAmount?: number;
  cardAmount?: number;
  upiAmount?: number;
  creditAmount?: number;
  paidAmount?: number;
  declarationText?: string;
  termsConditions?: string[];
  bankDetails?: {
    bank_name?: string;
    account_number?: string;
    ifsc_code?: string;
    branch?: string;
  };
  format?: 'a5-vertical' | 'a5-horizontal' | 'a4';
  colorScheme?: string;
  customHeaderText?: string;
  customFooterText?: string;
  logoPlacement?: string;
  fontFamily?: string;
  qrCodeUrl?: string;
  upiId?: string;
  enableWholesaleGrouping?: boolean;
  sizeDisplayFormat?: 'size/qty' | 'size×qty';
  showProductColor?: boolean;
  showProductBrand?: boolean;
  showProductStyle?: boolean;
  pointsRedeemed?: number;
  pointsRedemptionValue?: number;
  pointsBalance?: number;
  stampImageBase64?: string;
  stampPosition?: 'bottom-right' | 'bottom-left';
  stampSize?: 'small' | 'medium' | 'large';
}

export const ProfessionalTemplate: React.FC<ProfessionalTemplateProps> = ({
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
  salesman,
  notes,
  items,
  subtotal,
  discount,
  saleReturnAdjust = 0,
  taxableAmount,
  cgstAmount = 0,
  sgstAmount = 0,
  igstAmount = 0,
  totalTax,
  roundOff,
  grandTotal,
  creditNoteTitle,
  totalSavings = 0,
  showMRP = false,
  showHSN = true,
  showBarcode = false,
  showGSTBreakdown = true,
  showBankDetails = true,
  minItemRows = 12,
  showTotalQuantity = true,
  amountWithDecimal = true,
  showReceivedAmount = false,
  showBalanceAmount = false,
  showPartyBalance = false,
  showTaxDetails = true,
  showYouSaved = false,
  amountWithGrouping = true,
  paymentMethod,
  amountPaid,
  balanceDue = 0,
  cashAmount,
  cardAmount,
  upiAmount,
  paidAmount,
  declarationText,
  termsConditions,
  bankDetails,
  format = 'a4',
  colorScheme = 'blue',
  customHeaderText,
  customFooterText,
  logoPlacement = 'left',
  fontFamily = 'inter',
  qrCodeUrl,
  upiId,
  enableWholesaleGrouping = false,
  sizeDisplayFormat = 'size/qty',
  showProductColor = true,
  showProductBrand = false,
  showProductStyle = false,
  pointsRedeemed = 0,
  pointsRedemptionValue = 0,
  pointsBalance = 0,
  stampImageBase64,
  stampPosition = 'bottom-right',
  stampSize = 'medium',
}) => {
  const formatDate = (date: Date) => {
    return date.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  const formatCurrency = (amount: number) => {
    if (amountWithGrouping) {
      return amountWithDecimal 
        ? `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : `₹${Math.round(amount).toLocaleString('en-IN')}`;
    }
    return amountWithDecimal 
      ? `₹${amount.toFixed(2)}`
      : `₹${Math.round(amount)}`;
  };

  const getPageDimensions = () => {
    switch (format) {
      case 'a5-horizontal':
        return { width: '210mm', minHeight: '148mm', padding: '4mm' };
      case 'a5-vertical':
        return { width: '148mm', minHeight: '210mm', padding: '3mm' };
      case 'a4':
      default:
        return { width: '210mm', minHeight: '297mm', padding: '5mm' };
    }
  };

  const { width, minHeight, padding } = getPageDimensions();
  const isA5Paper = format === 'a5-vertical' || format === 'a5-horizontal';
  const srColWidth = isA5Paper ? '34px' : '25px';
  const qrSizePx = isA5Paper ? 120 : 100;

  const getFontSizes = () => {
    switch (format) {
      case 'a5-horizontal':
        return {
          headerTitle: '14pt',
          businessName: '12pt',
          normal: '8pt',
          small: '7pt',
          heading: '9pt',
          grandTotal: '10pt',
          terms: '7pt',
        };
      case 'a5-vertical':
        return {
          headerTitle: '12pt',
          businessName: '11pt',
          normal: '7pt',
          small: '6pt',
          heading: '8pt',
          grandTotal: '9pt',
          terms: '6pt',
        };
      case 'a4':
      default:
        return {
          headerTitle: '16pt',
          businessName: '14pt',
          normal: '9pt',
          small: '8pt',
          heading: '10pt',
          grandTotal: '12pt',
          terms: '8pt',
        };
    }
  };

  const fontSizes = getFontSizes();

  const colorSchemes: Record<string, { primary: string; secondary: string; accent: string }> = {
    blue: { primary: '#1e40af', secondary: '#3b82f6', accent: '#dbeafe' },
    green: { primary: '#15803d', secondary: '#22c55e', accent: '#dcfce7' },
    purple: { primary: '#7c3aed', secondary: '#a78bfa', accent: '#f3e8ff' },
    red: { primary: '#dc2626', secondary: '#f87171', accent: '#fee2e2' },
    orange: { primary: '#ea580c', secondary: '#fb923c', accent: '#ffedd5' },
    teal: { primary: '#0d9488', secondary: '#2dd4bf', accent: '#ccfbf1' },
    indigo: { primary: '#4f46e5', secondary: '#818cf8', accent: '#e0e7ff' },
    black: { primary: '#111827', secondary: '#374151', accent: '#f3f4f6' },
  };

  const fontFamilyMap: Record<string, string> = {
    inter: "'Inter', sans-serif",
    roboto: "'Roboto', sans-serif",
    montserrat: "'Montserrat', sans-serif",
    opensans: "'Open Sans', sans-serif",
    poppins: "'Poppins', sans-serif",
    raleway: "'Raleway', sans-serif",
    playfair: "'Playfair Display', serif",
    merriweather: "'Merriweather', serif",
    lora: "'Lora', serif",
  };

  const colors = colorSchemes[colorScheme] || colorSchemes.blue;
  const font = fontFamilyMap[fontFamily] || fontFamilyMap.inter;

  const groupItems = (items: InvoiceItem[]): GroupedItem[] => {
    if (!enableWholesaleGrouping) {
      return items.map(item => ({
        particulars: item.particulars,
        itemNotes: item.itemNotes,
        color: item.color,
        brand: item.brand,
        style: item.style,
        rate: item.rate,
        sizeQtyList: [{ size: item.size, qty: item.qty }],
        totalQty: item.qty,
        totalAmount: item.total,
      }));
    }

    const grouped: Record<string, GroupedItem> = {};
    items.forEach(item => {
      const key = `${item.particulars}-${item.color || ''}-${item.rate}`;
      if (!grouped[key]) {
        grouped[key] = {
          particulars: item.particulars,
          itemNotes: item.itemNotes,
          color: item.color,
          brand: item.brand,
          style: item.style,
          rate: item.rate,
          sizeQtyList: [],
          totalQty: 0,
          totalAmount: 0,
        };
      }
      if (item.itemNotes && !grouped[key].itemNotes) {
        grouped[key].itemNotes = item.itemNotes;
      }
      const existingSize = grouped[key].sizeQtyList.find(sq => sq.size === item.size);
      if (existingSize) {
        existingSize.qty += item.qty;
      } else {
        grouped[key].sizeQtyList.push({ size: item.size, qty: item.qty });
      }
      grouped[key].totalQty += item.qty;
      grouped[key].totalAmount += item.total;
    });
    return Object.values(grouped);
  };

  const formatSizeQty = (sizeQtyList: Array<{ size: string; qty: number }>) => {
    const separator = sizeDisplayFormat === 'size×qty' ? '×' : '/';
    return sizeQtyList.map(sq => `${sq.size}${separator}${sq.qty}`).join(', ');
  };

  const groupedItems = groupItems(items);
  const totalQty = items.reduce((sum, item) => sum + item.qty, 0);

  // Calculate items per page based on format
  const getItemsPerPage = () => {
    if (format === 'a4') return 18;
    if (format === 'a5-horizontal') return 10;
    return 12; // a5-vertical
  };

  const itemsPerPage = getItemsPerPage();

  // Split items into pages
  const pages: GroupedItem[][] = [];
  for (let i = 0; i < groupedItems.length; i += itemsPerPage) {
    pages.push(groupedItems.slice(i, i + itemsPerPage));
  }
  if (pages.length === 0) pages.push([]);

  const totalPages = pages.length;

  // Render header section
  const renderHeader = () => (
    <>
      {customHeaderText && (
        <div style={{ 
          textAlign: 'center', 
          marginBottom: '4px', 
          fontSize: fontSizes.heading, 
          fontWeight: 'bold', 
          color: colors.primary 
        }}>
          {customHeaderText}
        </div>
      )}

      <div style={{ 
        textAlign: 'center',
        background: `linear-gradient(135deg, ${colors.primary} 0%, ${colors.secondary} 100%)`,
        padding: format === 'a4' ? '8px' : '5px',
        marginBottom: '6px',
        borderRadius: '3px',
        color: 'white'
      }}>
        <div style={{ fontSize: fontSizes.headerTitle, fontWeight: 'bold', letterSpacing: '2px' }}>
          {creditNoteTitle || 'BILL OF SUPPLY'}
        </div>
      </div>

      <div style={{ 
        display: 'flex', 
        alignItems: 'center',
        marginBottom: '6px',
        padding: '6px',
        border: `1px solid ${colors.primary}`,
        borderRadius: '3px',
        gap: '8px'
      }}>
        {logoPlacement === 'left' && logoUrl && (
          <div style={{ flexShrink: 0 }}>
            <img 
              src={logoUrl} 
              alt="Logo" 
              style={{ 
                maxWidth: format === 'a4' ? '60px' : '45px', 
                maxHeight: format === 'a4' ? '60px' : '45px' 
              }} 
            />
          </div>
        )}
        
        <div style={{ flex: 1, textAlign: logoPlacement === 'center' ? 'center' : 'left' }}>
          {logoPlacement === 'center' && logoUrl && (
            <div style={{ marginBottom: '4px' }}>
              <img 
                src={logoUrl} 
                alt="Logo" 
                style={{ 
                  maxWidth: format === 'a4' ? '50px' : '40px', 
                  maxHeight: format === 'a4' ? '50px' : '40px' 
                }} 
              />
            </div>
          )}
          <div style={{ 
            fontSize: fontSizes.businessName, 
            fontWeight: 'bold', 
            color: colors.primary,
            marginBottom: '2px'
          }}>
            {businessName}
          </div>
          <div style={{ fontSize: fontSizes.small, lineHeight: 1.3 }}>
            {address}
          </div>
          <div style={{ fontSize: fontSizes.small }}>
            Ph: {mobile} {email && `| Email: ${email}`}
          </div>
          {gstNumber && (
            <div style={{ fontSize: fontSizes.small, fontWeight: 'bold' }}>
              GSTIN: {gstNumber}
            </div>
          )}
        </div>

        {logoPlacement === 'right' && logoUrl && (
          <div style={{ flexShrink: 0 }}>
            <img 
              src={logoUrl} 
              alt="Logo" 
              style={{ 
                maxWidth: format === 'a4' ? '60px' : '45px', 
                maxHeight: format === 'a4' ? '60px' : '45px' 
              }} 
            />
          </div>
        )}
      </div>

      <div style={{ 
        display: 'flex', 
        gap: '6px', 
        marginBottom: '6px', 
        border: `1px solid ${colors.primary}`,
        borderRadius: '3px'
      }}>
        <div style={{ 
          flex: 1, 
          padding: '5px', 
          borderRight: `1px solid ${colors.primary}` 
        }}>
          <div style={{ 
            fontWeight: 'bold', 
            fontSize: fontSizes.heading, 
            marginBottom: '3px', 
            color: colors.primary,
            borderBottom: `1px solid ${colors.secondary}`,
            paddingBottom: '2px'
          }}>
            Bill To:
          </div>
          <div style={{ fontSize: fontSizes.normal, lineHeight: 1.4 }}>
            <strong>{customerName || 'Walk-in Customer'}</strong>
            {customerAddress && <><br/>{customerAddress}</>}
            {customerMobile && <><br/>Ph: {customerMobile}</>}
            {customerGSTIN && <><br/><strong>GSTIN:</strong> {customerGSTIN}</>}
            {salesman && <><br/><strong>Salesman:</strong> {salesman}</>}
          </div>
        </div>

        <div style={{ 
          width: format === 'a4' ? '160px' : '130px', 
          padding: '5px' 
        }}>
          <div style={{ 
            fontWeight: 'bold', 
            fontSize: fontSizes.heading, 
            marginBottom: '3px', 
            color: colors.primary,
            borderBottom: `1px solid ${colors.secondary}`,
            paddingBottom: '2px'
          }}>
            Invoice Details:
          </div>
          <div style={{ fontSize: fontSizes.normal, lineHeight: 1.4 }}>
            <strong>Invoice No:</strong> {invoiceNumber}<br/>
            <strong>Date:</strong> {formatDate(invoiceDate)} {invoiceTime && invoiceTime}<br/>
            {paymentMethod && <><strong>Payment:</strong> {paymentMethod.toUpperCase()}</>}
          </div>
        </div>
      </div>
    </>
  );

  // Render items table for a specific page
  const renderItemsTable = (pageItems: GroupedItem[], startIndex: number, isLastPage: boolean) => (
    <table style={{ 
      width: '100%', 
      borderCollapse: 'collapse', 
      marginBottom: '6px', 
      fontSize: fontSizes.small,
      border: `1px solid ${colors.primary}`
    }}>
      <thead>
        <tr style={{ 
          background: `linear-gradient(135deg, ${colors.primary} 0%, ${colors.secondary} 100%)`, 
          color: 'white' 
        }}>
          <th style={{ padding: '4px 2px', border: `1px solid ${colors.primary}`, width: srColWidth, fontSize: isA5Paper ? '9pt' : undefined }}>Sr</th>
          <th style={{ padding: '4px 2px', border: `1px solid ${colors.primary}`, textAlign: 'left' }}>Description</th>
          {showHSN && !enableWholesaleGrouping && (
            <th style={{ padding: '4px 2px', border: `1px solid ${colors.primary}`, width: '50px' }}>HSN</th>
          )}
          {enableWholesaleGrouping && (
            <th style={{ padding: '4px 2px', border: `1px solid ${colors.primary}`, width: '80px' }}>Sizes</th>
          )}
          <th style={{ padding: '4px 2px', border: `1px solid ${colors.primary}`, width: '35px' }}>Qty</th>
          {showMRP && (
            <th style={{ padding: '4px 2px', border: `1px solid ${colors.primary}`, width: '50px', textAlign: 'right' }}>MRP</th>
          )}
          <th style={{ padding: '4px 2px', border: `1px solid ${colors.primary}`, width: '55px', textAlign: 'right' }}>Rate</th>
          <th style={{ padding: '4px 2px', border: `1px solid ${colors.primary}`, width: '65px', textAlign: 'right' }}>Amount</th>
        </tr>
      </thead>
      <tbody>
        {pageItems.map((item, index) => {
          const wholesaleDetails: string[] = [];
          if (enableWholesaleGrouping) {
            if (showProductColor && item.color) wholesaleDetails.push(item.color);
            if (showProductBrand && item.brand) wholesaleDetails.push(item.brand);
            if (showProductStyle && item.style) wholesaleDetails.push(item.style);
          }
          const originalIndex = startIndex + index;
          return (
            <tr key={index}>
              <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}`, textAlign: 'center', fontSize: isA5Paper ? '10pt' : undefined, fontWeight: isA5Paper ? 800 : undefined }}>{originalIndex + 1}</td>
              <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}` }}>
                {item.particulars}
                {!enableWholesaleGrouping && items[originalIndex]?.size && ` (${items[originalIndex].size})`}
                {item.itemNotes ? (
                  <div style={{ fontSize: '6pt', color: '#666', fontStyle: 'italic' }}>{item.itemNotes}</div>
                ) : null}
                {wholesaleDetails.length > 0 && (
                  <div style={{ fontSize: '6pt', color: colors.secondary }}>{wholesaleDetails.join(' | ')}</div>
                )}
              </td>
              {showHSN && !enableWholesaleGrouping && (
                <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}`, textAlign: 'center' }}>
                  {items[originalIndex]?.hsn || '-'}
                </td>
              )}
              {enableWholesaleGrouping && (
                <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}`, textAlign: 'center', fontSize: '6pt' }}>
                  {formatSizeQty(item.sizeQtyList)}
                </td>
              )}
              <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}`, textAlign: 'center' }}>{item.totalQty}</td>
              {showMRP && (
                <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}`, textAlign: 'right' }}>
                  {formatCurrency(items[originalIndex]?.mrp || item.rate)}
                </td>
              )}
              <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}`, textAlign: 'right' }}>
                {formatCurrency(item.rate)}
              </td>
              <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}`, textAlign: 'right', fontWeight: 'bold' }}>
                {formatCurrency(item.totalAmount)}
              </td>
            </tr>
          );
        })}
        {/* Empty rows only on last page */}
        {isLastPage && Array.from({ length: Math.max(0, minItemRows - pageItems.length) }).map((_, index) => (
          <tr key={`empty-${index}`}>
            <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}`, height: '16px' }}>&nbsp;</td>
            <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}` }}>&nbsp;</td>
            {showHSN && !enableWholesaleGrouping && (
              <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}` }}>&nbsp;</td>
            )}
            {enableWholesaleGrouping && (
              <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}` }}>&nbsp;</td>
            )}
            <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}` }}>&nbsp;</td>
            {showMRP && <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}` }}>&nbsp;</td>}
            <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}` }}>&nbsp;</td>
            <td style={{ padding: '3px 2px', border: `1px solid ${colors.primary}` }}>&nbsp;</td>
          </tr>
        ))}
      </tbody>
      {/* Total Row only on last page */}
      {isLastPage && (
        <tfoot>
          <tr style={{ background: colors.accent, fontWeight: 'bold' }}>
            <td 
              colSpan={showHSN || enableWholesaleGrouping ? 2 : 1} 
              style={{ padding: '4px', border: `1px solid ${colors.primary}`, textAlign: 'right' }}
            >
              {showTotalQuantity ? `Total Qty: ${totalQty}` : 'Total:'}
            </td>
            {(showHSN || enableWholesaleGrouping) && (
              <td style={{ padding: '4px', border: `1px solid ${colors.primary}` }}>&nbsp;</td>
            )}
            <td style={{ padding: '4px', border: `1px solid ${colors.primary}`, textAlign: 'center' }}>{totalQty}</td>
            {showMRP && <td style={{ padding: '4px', border: `1px solid ${colors.primary}` }}>&nbsp;</td>}
            <td style={{ padding: '4px', border: `1px solid ${colors.primary}` }}>&nbsp;</td>
            <td style={{ padding: '4px', border: `1px solid ${colors.primary}`, textAlign: 'right' }}>
              {formatCurrency(subtotal)}
            </td>
          </tr>
        </tfoot>
      )}
    </table>
  );

  // Render summary section (only on last page)
  const renderSummary = () => (
    <>
      <div style={{ display: 'flex', gap: '6px', marginBottom: '6px' }}>
        {showTaxDetails && showGSTBreakdown && (
          <div style={{ 
            flex: 1, 
            border: `1px solid ${colors.primary}`, 
            padding: '5px', 
            fontSize: fontSizes.small,
            borderRadius: '3px'
          }}>
            <div style={{ 
              fontWeight: 'bold', 
              marginBottom: '3px', 
              textAlign: 'center', 
              color: colors.primary,
              borderBottom: `1px solid ${colors.secondary}`,
              paddingBottom: '2px'
            }}>
              TAX DETAILS
            </div>
            <table style={{ width: '100%', fontSize: fontSizes.small }}>
              <tbody>
                {cgstAmount > 0 && (
                  <tr>
                    <td style={{ padding: '1px 0' }}>CGST:</td>
                    <td style={{ textAlign: 'right', padding: '1px 0' }}>{formatCurrency(cgstAmount)}</td>
                  </tr>
                )}
                {sgstAmount > 0 && (
                  <tr>
                    <td style={{ padding: '1px 0' }}>SGST:</td>
                    <td style={{ textAlign: 'right', padding: '1px 0' }}>{formatCurrency(sgstAmount)}</td>
                  </tr>
                )}
                {igstAmount > 0 && (
                  <tr>
                    <td style={{ padding: '1px 0' }}>IGST:</td>
                    <td style={{ textAlign: 'right', padding: '1px 0' }}>{formatCurrency(igstAmount)}</td>
                  </tr>
                )}
                <tr style={{ borderTop: `1px solid ${colors.primary}`, fontWeight: 'bold' }}>
                  <td style={{ padding: '2px 0' }}>Total Tax:</td>
                  <td style={{ textAlign: 'right', padding: '2px 0' }}>{formatCurrency(totalTax)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        <div style={{ 
          width: showTaxDetails && showGSTBreakdown ? '50%' : '100%', 
          border: `1px solid ${colors.primary}`, 
          padding: '5px', 
          fontSize: fontSizes.normal,
          borderRadius: '3px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', borderBottom: '1px dotted #ccc' }}>
            <span>Subtotal:</span>
            <span>{formatCurrency(subtotal)}</span>
          </div>
          {discount > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', borderBottom: '1px dotted #ccc' }}>
              <span>Discount:</span>
              <span>- {formatCurrency(discount)}</span>
            </div>
          )}
          {saleReturnAdjust > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', borderBottom: '1px dotted #ccc', color: '#d97706' }}>
              <span>S/R Adjust:</span>
              <span>- {formatCurrency(saleReturnAdjust)}</span>
            </div>
          )}
          {pointsRedeemed > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', borderBottom: '1px dotted #ccc', color: '#d97706' }}>
              <span>Points Redeemed ({pointsRedeemed} pts):</span>
              <span>- {formatCurrency(pointsRedemptionValue)}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', borderBottom: '1px dotted #ccc' }}>
            <span>Taxable Amount:</span>
            <span>{formatCurrency(taxableAmount)}</span>
          </div>
          {showTaxDetails && totalTax > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', borderBottom: '1px dotted #ccc' }}>
              <span>Total Tax:</span>
              <span>{formatCurrency(totalTax)}</span>
            </div>
          )}
          {roundOff !== 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', borderBottom: '1px dotted #ccc' }}>
              <span>Round Off:</span>
              <span>{formatCurrency(roundOff)}</span>
            </div>
          )}
          <div style={{ 
            display: 'flex', 
            justifyContent: 'space-between', 
            padding: '4px', 
            background: `linear-gradient(135deg, ${colors.primary} 0%, ${colors.secondary} 100%)`,
            color: 'white',
            marginTop: '3px', 
            fontWeight: 'bold', 
            fontSize: fontSizes.grandTotal,
            borderRadius: '3px'
          }}>
            <span>GRAND TOTAL:</span>
            <span>{formatCurrency(grandTotal)}</span>
          </div>
          {showYouSaved && totalSavings > 0 && (
            <div style={{ 
              display: 'flex', 
              justifyContent: 'space-between', 
              padding: '2px 0', 
              color: '#155724', 
              fontWeight: 'bold', 
              fontSize: fontSizes.small,
              marginTop: '2px'
            }}>
              <span>You Saved:</span>
              <span>{formatCurrency(totalSavings)}</span>
            </div>
          )}
          {(() => {
            // Auto-show Paid + Balance whenever a partial payment exists (paid > 0 but < grandTotal),
            // regardless of the toggles. The toggles still apply for fully-paid invoices.
            const hasPartialPayment = (paidAmount ?? 0) > 0 && (paidAmount ?? 0) < grandTotal;
            const showPaid = hasPartialPayment || (showReceivedAmount && paidAmount !== undefined && paidAmount > 0);
            const showBalance = hasPartialPayment || (showBalanceAmount && balanceDue > 0);
            return (
              <>
                {showPaid && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', fontSize: fontSizes.small }}>
                    <span>Amount Received:</span>
                    <span>{formatCurrency(paidAmount ?? 0)}</span>
                  </div>
                )}
                {showBalance && balanceDue > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', color: '#dc2626', fontWeight: 'bold', fontSize: fontSizes.small }}>
                    <span>Balance Due:</span>
                    <span>{formatCurrency(balanceDue)}</span>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      </div>

      <div style={{ 
        border: `1px solid ${colors.primary}`, 
        padding: '4px 6px', 
        marginBottom: '6px',
        fontSize: fontSizes.small,
        borderRadius: '3px',
        background: colors.accent
      }}>
        <strong>Amount in Words:</strong> {numberToWords(grandTotal)}
      </div>
      
      {(pointsRedeemed > 0 || pointsBalance > 0) && (
        <div style={{ 
          border: '1px solid #d97706', 
          padding: '4px 6px', 
          marginBottom: '6px',
          fontSize: fontSizes.small,
          borderRadius: '3px',
          background: '#fef3c7',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <span>🎁 <strong>Loyalty Points</strong></span>
          <span>
            {pointsRedeemed > 0 && <span style={{ marginRight: '10px' }}>Redeemed: {pointsRedeemed} pts</span>}
            <strong>Balance: {pointsBalance} pts</strong>
          </span>
        </div>
      )}

      {(showBankDetails || qrCodeUrl) && (
        <div style={{ display: 'flex', gap: '6px', marginBottom: '6px' }}>
          {showBankDetails && bankDetails && (
            <div style={{ 
              flex: 1, 
              border: `1px solid ${colors.primary}`, 
              padding: '5px', 
              fontSize: fontSizes.small,
              borderRadius: '3px'
            }}>
              <div style={{ fontWeight: 'bold', marginBottom: '3px', color: colors.primary }}>Bank Details:</div>
              {bankDetails.bank_name && <div>Bank: {bankDetails.bank_name}</div>}
              {bankDetails.account_number && <div>A/C No: {bankDetails.account_number}</div>}
              {bankDetails.ifsc_code && <div>IFSC: {bankDetails.ifsc_code}</div>}
              {bankDetails.branch && <div>Branch: {bankDetails.branch}</div>}
            </div>
          )}
          {qrCodeUrl && (
            <div style={{ 
              width: isA5Paper ? '130px' : '110px', 
              border: `1px solid ${colors.primary}`, 
              padding: '4px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '3px'
            }}>
              <img src={qrCodeUrl} alt="UPI QR" style={{ width: `${qrSizePx}px`, height: `${qrSizePx}px` }} />
              <div style={{ fontSize: '6pt', textAlign: 'center', marginTop: '2px' }}>Scan to Pay</div>
            </div>
          )}
        </div>
      )}

      <div style={{ display: 'flex', gap: '6px', marginBottom: '6px' }}>
        <div style={{ 
          flex: 1, 
          border: `1px solid ${colors.primary}`, 
          padding: '5px', 
          fontSize: fontSizes.small,
          borderRadius: '3px'
        }}>
          <div style={{ fontWeight: 'bold', marginBottom: '2px', color: colors.primary }}>Declaration:</div>
          <div style={{ fontStyle: 'italic' }}>
            {declarationText || 'Certified that the particulars given above are true and correct.'}
          </div>
        </div>
        <div style={{ 
          width: stampImageBase64 ? '160px' : '120px', 
          border: `1px solid ${colors.primary}`, 
          padding: '5px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          alignItems: stampPosition === 'bottom-left' ? 'flex-start' : 'center',
          borderRadius: '3px'
        }}>
          <div style={{ fontSize: fontSizes.small, fontWeight: 'bold', color: colors.primary }}>For {businessName}</div>
          {stampImageBase64 && (
            <img
              src={stampImageBase64}
              alt="Authorised Stamp"
              style={{
                width: stampSize === 'small' ? '80px' : stampSize === 'large' ? '160px' : '120px',
                maxHeight: stampSize === 'small' ? '60px' : stampSize === 'large' ? '120px' : '90px',
                objectFit: 'contain',
                margin: '4px 0',
              }}
            />
          )}
          <div style={{ marginTop: 'auto', fontSize: fontSizes.small }}>Authorised Signatory</div>
        </div>
      </div>

      {notes && notes.trim() && !/^\d+$/.test(notes.trim()) && (
        <div style={{ 
          border: `1px solid ${colors.primary}`, 
          padding: '5px', 
          fontSize: fontSizes.small,
          borderRadius: '3px',
          marginBottom: '6px',
          background: '#fff9e6'
        }}>
          <div style={{ fontWeight: 'bold', marginBottom: '2px', color: colors.primary }}>Note:</div>
          <div style={{ fontStyle: 'italic' }}>{notes}</div>
        </div>
      )}

      {termsConditions && termsConditions.length > 0 && (
        <div style={{ 
          border: `1px solid ${colors.primary}`, 
          padding: '5px', 
          fontSize: fontSizes.terms,
          borderRadius: '3px'
        }}>
          <div style={{ fontWeight: 'bold', marginBottom: '3px', color: colors.primary, fontSize: fontSizes.small }}>
            Terms & Conditions:
          </div>
          <ol style={{ margin: 0, paddingLeft: '15px', lineHeight: 1.4 }}>
            {termsConditions.map((term, index) => (
              <li key={index}>{term}</li>
            ))}
          </ol>
        </div>
      )}

      {customFooterText && (
        <div style={{ 
          textAlign: 'center', 
          marginTop: '6px', 
          fontSize: fontSizes.small, 
          color: colors.primary,
          fontWeight: 'bold'
        }}>
          {customFooterText}
        </div>
      )}
    </>
  );

  // Render page indicator
  const renderPageIndicator = (pageNum: number) => (
    totalPages > 1 && (
      <div style={{ 
        textAlign: 'right', 
        padding: '4px 8px', 
        fontSize: fontSizes.small, 
        color: '#666',
        borderTop: '1px solid #e5e7eb'
      }}>
        Page {pageNum} of {totalPages}
      </div>
    )
  );

  // Render a single page
  const renderPage = (pageItems: GroupedItem[], pageIndex: number) => {
    const isLastPage = pageIndex === totalPages - 1;
    const startIndex = pageIndex * itemsPerPage;

    return (
      <div 
        key={pageIndex}
        className="professional-invoice invoice-page"
        style={{
          width,
          minHeight,
          margin: '0 auto',
          padding,
          backgroundColor: 'white',
          fontFamily: font,
          fontSize: fontSizes.normal,
          color: '#000',
          border: `1px solid ${colors.primary}`,
          boxSizing: 'border-box',
          pageBreakAfter: isLastPage ? 'auto' : 'always',
          breakAfter: isLastPage ? 'auto' : 'page',
        }}
      >
        {renderHeader()}
        {renderItemsTable(pageItems, startIndex, isLastPage)}
        {isLastPage && renderSummary()}
        {renderPageIndicator(pageIndex + 1)}
      </div>
    );
  };

  return (
    <>
      <style>
        {`
          @media print {
            .invoice-page {
              box-shadow: none !important;
              border: none !important;
              background: white !important;
            }
            .invoice-page:last-child {
              page-break-after: auto;
              break-after: auto;
            }
            /* Force black text and borders for clean print output */
            .invoice-page * {
              color: black !important;
            }
            .invoice-page table,
            .invoice-page th,
            .invoice-page td {
              border-color: black !important;
            }
            /* Remove gradient backgrounds for print */
            .invoice-page [style*="linear-gradient"] {
              background: #f5f5f5 !important;
            }
          }
        `}
      </style>
      {pages.map((pageItems, pageIndex) => renderPage(pageItems, pageIndex))}
    </>
  );
};
