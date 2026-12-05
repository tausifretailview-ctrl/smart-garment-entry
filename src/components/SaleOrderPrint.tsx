import React from 'react';
import { sortSizes } from "@/utils/sizeSort";
import {
  buildAvailableStockMatrix,
  estimatePickListRowHeightMm,
  pickListCellLayout,
  pickListMaxDigits,
  pickListPageBudget,
  pickListSizeColPercent,
  paginateByHeight,
  pickListArticleText,
  type AvailableStockMatrixRow,
} from "@/utils/availableStockPrintMatrix";

interface SaleOrderItem {
  sr: number;
  particulars: string;
  size: string;
  barcode: string;
  hsn: string;
  orderQty: number;
  fulfilledQty: number;
  pendingQty: number;
  /** min(pending, stock) — used only when documentMode is available-stock */
  availableQty?: number;
  stockQty?: number;
  /** Size-wise on-hand stock for this product+colour (available-stock print only) */
  sizeStock?: { size: string; qty: number }[];
  rate: number;
  mrp: number;
  discountPercent: number;
  total: number;
  color?: string;
  brand?: string;
  style?: string;
}

interface SaleOrderPrintProps {
  businessName: string;
  address: string;
  mobile: string;
  email?: string;
  gstNumber?: string;
  logoUrl?: string;
  orderNumber: string;
  orderDate: Date;
  expectedDeliveryDate?: Date;
  quotationNumber?: string;
  salesman?: string;
  customerName: string;
  customerAddress?: string;
  customerMobile?: string;
  customerEmail?: string;
  customerGSTIN?: string;
  items: SaleOrderItem[];
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  gstAmount: number;
  roundOff: number;
  netAmount: number;
  status: string;
  termsConditions?: string;
  notes?: string;
  shippingAddress?: string;
  showHSN?: boolean;
  showBarcode?: boolean;
  showMRP?: boolean;
  showColor?: boolean;
  showFulfillmentStatus?: boolean;
  taxType?: string;
  format?: 'a5-vertical' | 'a5-horizontal' | 'a4';
  colorScheme?: string;
  invoiceFormat?: 'standard' | 'wholesale-size-grouping';
  /**
   * Default 'order' preserves the existing Sale Order print.
   * 'available-stock' = picking list (qty columns, no money).
   */
  documentMode?: 'order' | 'available-stock';
  /** Snapshot time for available-stock disclaimer. */
  printedAt?: Date;
}

export const SaleOrderPrint = React.forwardRef<HTMLDivElement, SaleOrderPrintProps>(
  (props, ref) => {
    const {
      businessName, address, mobile, email, gstNumber, logoUrl,
      orderNumber, orderDate, expectedDeliveryDate, quotationNumber, salesman,
      customerName, customerAddress, customerMobile, customerEmail, customerGSTIN,
      items, grossAmount, discountAmount, gstAmount, roundOff, netAmount,
      termsConditions, notes,
      showMRP = true, showColor = true,
      format = 'a4',
      invoiceFormat = 'standard',
      documentMode = 'order',
      printedAt,
    } = props;

    const PRIMARY = '#1a3a5c';
    const LIGHT = '#f4f4f4';
    const BORDER = '#333';

    const isA4 = format === 'a4';
    const isHorizontal = format === 'a5-horizontal';
    const isAvailableStock = documentMode === 'available-stock';
    // Wide size matrix does not fit A4 portrait — pick list always prints landscape.
    const isPickListLandscape = isAvailableStock;

    // A missing amount prints as ₹0.00 instead of crashing the whole tab.
    const fmt = (n: number | null | undefined) =>
      `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    const fmtDate = (d: Date) =>
      d.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });

    const fmtDateTime = (d: Date) =>
      d.toLocaleString('en-IN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

    const lineQty = (i: SaleOrderItem) =>
      isAvailableStock ? (i.availableQty ?? 0) : i.orderQty;

    const totalQty = items.reduce((s, i) => s + lineQty(i), 0);
    const totalAvailable = items.reduce((s, i) => s + (i.availableQty ?? 0), 0);

    // ── Smart pagination with product grouping ──────────────────────────────
    const FIRST_PAGE_ROWS = isA4 ? 30 : isHorizontal ? 12 : 15;
    const MIDDLE_PAGE_ROWS = isA4 ? 35 : isHorizontal ? 14 : 18;
    const LAST_PAGE_ROWS = isA4 ? 25 : isHorizontal ? 9 : 12;

    const pages: SaleOrderItem[][] = React.useMemo(() => {
      if (items.length === 0) return [[]];

      // Group items by product+color to avoid orphans
      const groups: SaleOrderItem[][] = [];
      let currentGroup: SaleOrderItem[] = [];
      items.forEach((item, idx) => {
        if (idx === 0) {
          currentGroup = [item];
        } else {
          const prev = items[idx - 1];
          if (item.particulars === prev.particulars && item.color === prev.color) {
            currentGroup.push(item);
          } else {
            groups.push(currentGroup);
            currentGroup = [item];
          }
        }
      });
      if (currentGroup.length > 0) groups.push(currentGroup);

      const result: SaleOrderItem[][] = [];
      let currentPage: SaleOrderItem[] = [];
      let pageIdx = 0;

      const getLimit = (pIdx: number, isDefinitelyLast: boolean) => {
        if (pIdx === 0) return isDefinitelyLast ? LAST_PAGE_ROWS : FIRST_PAGE_ROWS;
        return isDefinitelyLast ? LAST_PAGE_ROWS : MIDDLE_PAGE_ROWS;
      };

      let groupIndex = 0;
      while (groupIndex < groups.length) {
        const group = groups[groupIndex];
        const remainingItems = groups.slice(groupIndex).reduce((s, g) => s + g.length, 0);
        const isLastBatch = remainingItems <= getLimit(pageIdx, true);
        const limit = getLimit(pageIdx, isLastBatch);
        const slotsLeft = limit - currentPage.length;

        if (group.length <= slotsLeft) {
          // Group fits on current page
          currentPage.push(...group);
          groupIndex++;
        } else if (group.length > limit) {
          // Group is larger than a full page — split it
          const chunk = group.splice(0, slotsLeft);
          currentPage.push(...chunk);
          // Don't increment groupIndex — remaining items stay
        } else if (slotsLeft < 3 || (group.length <= 5 && slotsLeft < group.length)) {
          // Avoid orphans: push group to next page
          result.push(currentPage);
          currentPage = [];
          pageIdx++;
        } else {
          // Split group at page boundary
          const chunk = group.splice(0, slotsLeft);
          currentPage.push(...chunk);
        }

        // If current page is full, push it
        const currentLimit = getLimit(pageIdx, false);
        if (currentPage.length >= currentLimit) {
          result.push(currentPage);
          currentPage = [];
          pageIdx++;
        }
      }

      if (currentPage.length > 0) {
        result.push(currentPage);
      }

      return result.length > 0 ? result : [[]];
    }, [items, FIRST_PAGE_ROWS, MIDDLE_PAGE_ROWS, LAST_PAGE_ROWS]);

    // ── Article-wise size matrix (available-stock print) ────────────────────
    type MatrixRow = AvailableStockMatrixRow;

    const availableStockMatrix = React.useMemo(
      () =>
        isAvailableStock
          ? buildAvailableStockMatrix(
              items.map((i) => ({
                particulars: i.particulars,
                color: i.color,
                brand: i.brand,
                style: i.style,
                size: i.size,
                orderQty: i.orderQty,
                pendingQty: i.pendingQty,
                sizeStock: i.sizeStock,
                onHandQty: i.stockQty ?? i.availableQty,
              })),
            )
          : null,
      [items, isAvailableStock],
    );
    const matrixRows: MatrixRow[] = React.useMemo(() => availableStockMatrix?.rows ?? [], [availableStockMatrix]);
    const matrixSizes: string[] = React.useMemo(() => availableStockMatrix?.sizes ?? [], [availableStockMatrix]);
    const matrixGrandAvailable = availableStockMatrix?.grandAvailable ?? totalAvailable;
    const matrixGrandOrdered = availableStockMatrix?.grandOrdered ?? 0;

    // Per-size totals (only sizes this order asks for), printed in the totals row.
    const matrixColTotals = React.useMemo(
      () =>
        matrixSizes.map((sz) => {
          let available = 0;
          let ordered = 0;
          for (const r of matrixRows) {
            const c = r.cells.get(sz);
            if (!c) continue;
            if (c.ordered > 0) available += c.available ?? 0;
            ordered += c.ordered ?? 0;
          }
          return { available, ordered };
        }),
      [matrixRows, matrixSizes],
    );
    // How a size cell prints (label words, figure size): the biggest that fits the column.
    const pickCellLayout = React.useMemo(() => {
      const figures: number[] = [];
      for (const r of matrixRows) {
        for (const c of r.cells.values()) {
          if (c.ordered > 0) figures.push(c.available ?? 0, c.ordered);
        }
      }
      for (const t of matrixColTotals) figures.push(t.available, t.ordered);
      return pickListCellLayout({ sizeCount: matrixSizes.length, maxDigits: pickListMaxDigits(figures), isA4: format === 'a4' });
    }, [matrixRows, matrixSizes, matrixColTotals, format]);

    // Pages sized by row height (long article names wrap to 2–3 lines), not a fixed row count:
    // a fixed 14 rows overflowed the landscape page and left a nearly blank sheet.
    const matrixPages: MatrixRow[][] = React.useMemo(() => {
      if (!isAvailableStock) return [];
      return paginateByHeight(
        matrixRows,
        (row) => estimatePickListRowHeightMm(pickListArticleText(row), pickCellLayout.cellHeightMm, matrixSizes.length),
        pickListPageBudget(pickCellLayout.cellHeightMm),
      );
    }, [matrixRows, isAvailableStock, pickCellLayout, matrixSizes.length]);
    /** Sr. no. of the first row on each page. */
    const matrixPageStart = React.useMemo(() => {
      const starts: number[] = [];
      let n = 0;
      for (const p of matrixPages) {
        starts.push(n);
        n += p.length;
      }
      return starts;
    }, [matrixPages]);

    const totalPages = isAvailableStock ? matrixPages.length : pages.length;

    const groupedItems = React.useMemo(() => {
      if (invoiceFormat !== 'wholesale-size-grouping') return null;
      const groups: Map<string, {
        productName: string; brand?: string; style?: string; color?: string;
        rate: number; mrp: number;
        sizes: Map<string, { qty: number }>; totalQty: number; totalAmount: number;
      }> = new Map();
      items.forEach(item => {
        const key = `${item.particulars}-${item.color || ''}-${item.rate}`;
        if (!groups.has(key)) {
          groups.set(key, {
            productName: item.particulars, brand: item.brand, style: item.style,
            color: item.color, rate: item.rate, mrp: item.mrp,
            sizes: new Map(), totalQty: 0, totalAmount: 0,
          });
        }
        const g = groups.get(key)!;
        const cur = g.sizes.get(item.size) || { qty: 0 };
        g.sizes.set(item.size, { qty: cur.qty + item.orderQty });
        g.totalQty += item.orderQty;
        g.totalAmount += item.total;
      });
      return Array.from(groups.values());
    }, [items, invoiceFormat]);

    const uniqueSizes = React.useMemo(() => {
      if (invoiceFormat !== 'wholesale-size-grouping') return [];
      const sizes = new Set<string>();
      items.forEach(i => sizes.add(i.size));
      return sortSizes(Array.from(sizes));
    }, [items, invoiceFormat]);

    // ── Compact styling ─────────────────────────────────────────────────────
    const baseFontSize = isA4 ? '8.5pt' : '7.5pt';
    const smallFont = isA4 ? '8.5pt' : '7pt';
    const tinyFont = isA4 ? '7.5pt' : '6pt';

    const thStyle = (extra: React.CSSProperties = {}): React.CSSProperties => ({
      border: `1px solid ${BORDER}`,
      padding: isA4 ? '5px 4px' : '4px 3px',
      background: '#f4f4f4',
      color: '#000',
      fontWeight: 800,
      fontSize: isA4 ? '9pt' : '7.5pt',
      textTransform: 'uppercase',
      letterSpacing: '0.03em',
      lineHeight: 1.25,
      ...extra,
    });

    const tdStyle = (extra: React.CSSProperties = {}): React.CSSProperties => ({
      border: `1px solid ${BORDER}`,
      padding: isA4 ? '5px 4px' : '4px 3px',
      fontSize: baseFontSize,
      verticalAlign: 'middle',
      lineHeight: 1.25,
      ...extra,
    });

    const pageWidth = isPickListLandscape ? '297mm' : isA4 ? '210mm' : isHorizontal ? '210mm' : '148mm';
    const pageMinHeight = isPickListLandscape ? '210mm' : isA4 ? '297mm' : isHorizontal ? '148mm' : '210mm';
    const pagePadding = isPickListLandscape ? '6mm' : isA4 ? '8mm' : isHorizontal ? '6mm' : '4mm';

    // ── Full Header (first page) ────────────────────────────────────────────
    const renderFullHeader = () => (
      <div style={{ marginBottom: isA4 ? '6px' : '4px' }}>
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
          paddingBottom: isA4 ? '6px' : '4px',
          borderBottom: `2px solid ${PRIMARY}`,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1 }}>
            {logoUrl && (
              <img src={logoUrl} alt="Logo" style={{
                width: isA4 ? '50px' : '36px', height: isA4 ? '50px' : '36px',
                objectFit: 'contain', borderRadius: '4px',
              }} />
            )}
            <div>
              <div style={{
                fontSize: isA4 ? '16pt' : '12pt', fontWeight: 800,
                color: PRIMARY, textTransform: 'uppercase', letterSpacing: '0.02em',
              }}>
                {businessName}
              </div>
              <div style={{ fontSize: tinyFont, color: '#555', marginTop: '1px', lineHeight: 1.3 }}>
                {address}
              </div>
              <div style={{ fontSize: tinyFont, color: '#666', display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '2px' }}>
                {mobile && <span>📞 {mobile}</span>}
                {email && <span>✉ {email}</span>}
                {gstNumber && <span style={{ fontWeight: 600 }}>GSTIN: {gstNumber}</span>}
              </div>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{
              background: PRIMARY, color: '#fff', padding: isA4 ? '6px 16px' : '4px 10px',
              borderRadius: '4px', fontWeight: 800, fontSize: isA4 ? '11pt' : '9pt',
              letterSpacing: '0.1em', display: 'inline-block', marginBottom: '4px',
            }}>
              {isAvailableStock ? 'AVAILABLE STOCK PICK LIST' : 'SALE ORDER'}
            </div>
            <div style={{ fontSize: smallFont, color: '#333', lineHeight: 1.5 }}>
              <div><strong>Order No:</strong> {orderNumber}</div>
              <div><strong>Date:</strong> {fmtDate(orderDate)}</div>
              {expectedDeliveryDate && <div><strong>Delivery By:</strong> {fmtDate(expectedDeliveryDate)}</div>}
              {quotationNumber && <div><strong>Ref. Quotation:</strong> {quotationNumber}</div>}
              {isAvailableStock && printedAt && (
                <div><strong>Printed at:</strong> {fmtDateTime(printedAt)}</div>
              )}
            </div>
          </div>
        </div>
        {isAvailableStock && (
          <div style={{
            marginTop: isA4 ? '6px' : '4px',
            padding: isA4 ? '6px 8px' : '4px 6px',
            border: `1px solid ${BORDER}`,
            background: '#fff8e6',
            fontSize: tinyFont,
            color: '#333',
            lineHeight: 1.4,
          }}>
            <strong>Snapshot only — not a stock reservation.</strong>
            {' '}Each size shows <strong>stock in hand</strong> and <strong>pieces ordered</strong>, only where this article has order qty
            {' '}(same on-hand as Size-wise Stock Report).
            {' '}Stock can change before Convert to Sale Bill.
          </div>
        )}
      </div>
    );

    // ── Slim Header (continuation pages) ────────────────────────────────────
    const renderSlimHeader = (pageIndex: number) => (
      <table style={{
        width: '100%', borderCollapse: 'collapse',
        marginBottom: '3px',
      }}>
        <tbody>
          <tr>
            <td style={{ border: `1px solid ${BORDER}`, padding: '2px 6px', fontWeight: 800, fontSize: isA4 ? '9pt' : '7pt', textTransform: 'uppercase' }}>
              {businessName}
            </td>
            <td style={{ border: `1px solid ${BORDER}`, padding: '2px 6px', fontSize: '7pt', textAlign: 'center' }}>
              <strong>Bill To:</strong> {customerName}
              {customerMobile && <span style={{ marginLeft: '6px' }}>📞 {customerMobile}</span>}
            </td>
            <td style={{ border: `1px solid ${BORDER}`, padding: '2px 6px', fontSize: '7pt', textAlign: 'center' }}>
              <strong>Order:</strong> {orderNumber}
            </td>
            <td style={{ border: `1px solid ${BORDER}`, padding: '2px 6px', fontSize: '7pt', textAlign: 'center' }}>
              <strong>Date:</strong> {fmtDate(orderDate)}
            </td>
            <td style={{ border: `1px solid ${BORDER}`, padding: '2px 6px', fontSize: '7pt', textAlign: 'center', fontWeight: 700 }}>
              Page {pageIndex + 1}/{totalPages}
            </td>
          </tr>
        </tbody>
      </table>
    );

    // ── Slim Customer Strip (continuation pages) — merged into slim header above
    const renderSlimCustomerStrip = (_pageIndex: number) => null;

    // ── Full Customer Info Strip (first page) ───────────────────────────────
    const renderCustomerStrip = (pageIndex: number) => (
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
        background: LIGHT, border: `1px solid ${BORDER}`, borderRadius: '4px',
        padding: isA4 ? '6px 10px' : '4px 6px',
        marginBottom: isA4 ? '6px' : '4px',
        fontSize: smallFont,
      }}>
        <div style={{ flex: 1 }}>
          <div style={{
            fontSize: tinyFont, fontWeight: 700, color: PRIMARY,
            textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '2px',
          }}>
            Bill To
          </div>
          <div style={{ fontWeight: 700, fontSize: baseFontSize, color: '#111' }}>{customerName}</div>
          {customerAddress && <div style={{ color: '#444', marginTop: '1px', lineHeight: 1.2 }}>{customerAddress}</div>}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '2px', color: '#555' }}>
            {customerMobile && <span>📞 {customerMobile}</span>}
            {customerEmail && <span>✉ {customerEmail}</span>}
            {customerGSTIN && <span style={{ fontWeight: 600 }}>GSTIN: {customerGSTIN}</span>}
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: tinyFont, color: '#555' }}>
          {salesman && <div style={{ marginBottom: '2px' }}><strong>Salesman:</strong> {salesman}</div>}
          {totalPages > 1 && <div>Page {pageIndex + 1} / {totalPages}</div>}
        </div>
      </div>
    );

    // ── Footer (last page only) ─────────────────────────────────────────────
    const renderFooter = () => (
      <div style={{ marginTop: isA4 ? '8px' : '5px' }}>
        <div style={{
          display: 'flex', gap: isA4 ? '12px' : '6px',
          alignItems: 'flex-start', marginBottom: isA4 ? '8px' : '5px',
        }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            {notes && (
              <div style={{
                border: `1px solid ${BORDER}`, borderRadius: '4px',
                padding: isA4 ? '6px' : '4px', marginBottom: '5px',
              }}>
                <div style={{
                  fontSize: tinyFont, fontWeight: 700, color: PRIMARY,
                  textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '2px',
                }}>
                  📝 Notes
                </div>
                <div style={{ fontSize: smallFont, color: '#333', whiteSpace: 'pre-wrap', lineHeight: 1.3 }}>
                  {notes}
                </div>
              </div>
            )}
            {termsConditions && (
              <div style={{
                border: `1px solid ${BORDER}`, borderRadius: '4px',
                padding: isA4 ? '6px' : '4px',
              }}>
                <div style={{
                  fontSize: tinyFont, fontWeight: 700, color: PRIMARY,
                  textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '2px',
                }}>
                  Terms & Conditions
                </div>
                <div style={{ fontSize: tinyFont, color: '#555', whiteSpace: 'pre-wrap', lineHeight: 1.3 }}>
                  {termsConditions}
                </div>
              </div>
            )}
            {!notes && !termsConditions && (
              <div style={{
                border: `1px dashed ${BORDER}`, borderRadius: '4px',
                padding: isA4 ? '6px' : '4px', minHeight: isA4 ? '30px' : '20px',
              }}>
                <div style={{
                  fontSize: tinyFont, fontWeight: 700, color: '#aaa',
                  textTransform: 'uppercase', letterSpacing: '0.05em',
                }}>
                  Notes
                </div>
              </div>
            )}
          </div>
          <div style={{
            width: isA4 ? '200px' : '150px', flexShrink: 0,
            border: `1.5px solid ${PRIMARY}`, borderRadius: '4px', overflow: 'hidden',
          }}>
            <div style={{
              background: PRIMARY, color: '#fff', padding: '3px 8px',
              fontSize: tinyFont, fontWeight: 700, textTransform: 'uppercase',
              letterSpacing: '0.06em', textAlign: 'center',
            }}>
              Order Summary
            </div>
            <div style={{ padding: isA4 ? '5px 8px' : '3px 6px' }}>
              {[
                ['Total Items', items.length.toString()],
                ['Total Qty', totalQty.toString()],
                ...(grossAmount !== netAmount ? [['Gross Amount', fmt(grossAmount)]] : []),
                ...(discountAmount > 0 ? [['Discount', `− ${fmt(discountAmount)}`]] : []),
                ...(gstAmount > 0 ? [['GST', fmt(gstAmount)]] : []),
                ...(roundOff !== 0 ? [['Round Off', (roundOff > 0 ? '+' : '') + fmt(roundOff)]] : []),
              ].map(([label, value]) => (
                <div key={label} style={{
                  display: 'flex', justifyContent: 'space-between',
                  fontSize: smallFont, padding: '1px 0', color: '#333',
                }}>
                  <span>{label}</span>
                  <span style={{ fontWeight: 600 }}>{value}</span>
                </div>
              ))}
              <div style={{
                display: 'flex', justifyContent: 'space-between',
                fontSize: isA4 ? '10pt' : '8.5pt', fontWeight: 800,
                borderTop: `1.5px solid ${PRIMARY}`, marginTop: '3px', paddingTop: '3px',
                color: PRIMARY,
              }}>
                <span>NET AMOUNT</span>
                <span>{fmt(netAmount)}</span>
              </div>
            </div>
          </div>
        </div>
        <div style={{
          display: 'flex', justifyContent: 'space-between',
          borderTop: `1.5px solid ${PRIMARY}`, paddingTop: isA4 ? '25px' : '16px',
          fontSize: smallFont, color: '#555',
        }}>
          <div style={{ textAlign: 'center', width: '30%' }}>
            <div style={{ borderTop: `1px solid ${BORDER}`, paddingTop: '4px' }}>Customer's Signature</div>
          </div>
          <div style={{ textAlign: 'center', width: '30%' }}>
            <div style={{ borderTop: `1px solid ${BORDER}`, paddingTop: '4px' }}>Prepared By</div>
          </div>
          <div style={{ textAlign: 'center', width: '30%' }}>
            <div style={{ fontWeight: 600, color: PRIMARY, marginBottom: '2px' }}>For {businessName}</div>
            <div style={{ borderTop: `1px solid ${BORDER}`, paddingTop: '4px' }}>Authorised Signatory</div>
          </div>
        </div>
      </div>
    );

    // ── Available-stock: article-wise size matrix page ──────────────────────
    // Each size shows two labelled figures, one under the other:
    //     STOCK 22      pieces in hand now: blue (red when fewer than ordered)
    //     ORDER  1      pieces ordered: black
    // It was "22/1" in small type: staff could not tell which number was stock and which the order.
    // Dec 2026 (KS Footwear): stock in blue and the order in black, so the order stands out.
    const stockOrderLabels = pickCellLayout.labels;
    const STOCK_COLOR = '#1d4ed8';
    const ORDER_COLOR = '#000';
    const renderAvlOrd = (available: number, ordered: number) => {
      const short = ordered > 0 && available < ordered;
      const avlColor = short || (ordered > 0 && available <= 0) ? '#b91c1c' : STOCK_COLOR;
      const label: React.CSSProperties = {
        fontSize: `${pickCellLayout.labelPt}pt`, fontWeight: 800, color: '#444', letterSpacing: '0.04em',
        textAlign: 'left', whiteSpace: 'nowrap',
      };
      const num: React.CSSProperties = { fontSize: `${pickCellLayout.numPt}pt`, fontWeight: 900, textAlign: 'right', whiteSpace: 'nowrap' };
      return (
        <span
          data-pick-cell
          style={{
            display: 'inline-grid', gridTemplateColumns: 'auto auto', columnGap: `${pickCellLayout.gapMm}mm`,
            alignItems: 'baseline', lineHeight: 1.12,
          }}
        >
          {/* One-letter labels stay grey: a coloured "S" / "O" beside a number reads as a digit. */}
          <span style={{ ...label, color: pickCellLayout.oneLetter ? '#444' : STOCK_COLOR }}>{stockOrderLabels[0]}</span>
          <span data-pick-stock style={{ ...num, color: avlColor }}>{available}</span>
          <span style={{ ...label, color: pickCellLayout.oneLetter ? '#444' : ORDER_COLOR }}>{stockOrderLabels[1]}</span>
          <span data-pick-order style={{ ...num, color: ORDER_COLOR }}>{ordered}</span>
        </span>
      );
    };
    /** Printed above the table on every page: what the two numbers are. */
    const renderStockOrderLegend = () => (
      <div
        data-pick-legend
        style={{
          display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 16px',
          border: `1px solid ${BORDER}`, borderBottom: 'none', background: '#fafafa',
          padding: isA4 ? '4px 6px' : '3px 4px', fontSize: isA4 ? '9pt' : '7.5pt', fontWeight: 800, color: '#000',
        }}
      >
        <span style={{ color: STOCK_COLOR }}>
          <span style={{ fontWeight: 900 }}>{stockOrderLabels[0]}</span> = pieces in stock now
        </span>
        <span style={{ color: ORDER_COLOR }}>
          <span style={{ fontWeight: 900 }}>{stockOrderLabels[1]}</span> = pieces ordered
        </span>
        <span style={{ color: '#b91c1c' }}>Red stock = less than the order</span>
      </div>
    );

    const renderSizeMatrixPage = (pageRows: MatrixRow[], pageIndex: number) => {
      const isLastPage = pageIndex === totalPages - 1;
      const isFirstPage = pageIndex === 0;
      const sizeColWidth = `${pickListSizeColPercent(matrixSizes.length)}%`;

      return (
        <div
          key={`m-${pageIndex}`}
          className="sale-order-page"
          style={{
            width: pageWidth, minHeight: pageMinHeight,
            padding: pagePadding, fontFamily: 'Arial, sans-serif',
            fontSize: baseFontSize, backgroundColor: 'white', color: 'black',
            boxSizing: 'border-box',
            pageBreakAfter: isLastPage ? 'auto' : 'always',
          }}
        >
          {isFirstPage ? renderFullHeader() : renderSlimHeader(pageIndex)}
          {isFirstPage ? renderCustomerStrip(pageIndex) : renderSlimCustomerStrip(pageIndex)}
          {renderStockOrderLegend()}
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <thead>
              <tr>
                <th style={thStyle({ width: '4%', textAlign: 'center' })}>Sr</th>
                <th style={thStyle({ width: isPickListLandscape ? '16%' : undefined, textAlign: 'left' })}>Article / Colour</th>
                {matrixSizes.map((sz) => (
                  <th key={sz} style={thStyle({ width: sizeColWidth, textAlign: 'center', fontSize: isA4 ? '11pt' : '9pt' })}>
                    {sz}
                  </th>
                ))}
                <th style={thStyle({ width: '12%', textAlign: 'center', fontSize: isA4 ? '11pt' : '9pt' })}>
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row, idx) => {
                const details = [row.brand, row.style].filter(Boolean).join(' · ');
                const rowShort = row.totalAvailable < row.totalOrdered;
                return (
                  <tr key={row.key}>
                    <td style={tdStyle({ textAlign: 'center', color: '#333', fontWeight: 700 })}>
                      {(matrixPageStart[pageIndex] ?? 0) + idx + 1}
                    </td>
                    <td style={tdStyle({ textAlign: 'left' })}>
                      <span style={{ fontWeight: 800, fontSize: isA4 ? '9pt' : '7.5pt', color: '#000' }}>
                        {row.productName}
                      </span>
                      {row.color && (
                        <span style={{ marginLeft: '4px', fontWeight: 700, fontSize: isA4 ? '8.5pt' : '7pt', color: '#000' }}>
                          – {row.color}
                        </span>
                      )}
                      {details && (
                        <span style={{ marginLeft: '3px', fontSize: isA4 ? '8pt' : '7pt', fontWeight: 800, color: '#000' }}>
                          ({details})
                        </span>
                      )}
                    </td>
                    {matrixSizes.map((sz) => {
                      const cell = row.cells.get(sz);
                      const available = cell?.available ?? 0;
                      const ordered = cell?.ordered ?? 0;
                      const hasQty = ordered > 0;
                      const short = ordered > 0 && available < ordered;
                      return (
                        <td
                          key={sz}
                          style={tdStyle({
                            textAlign: 'center',
                            overflow: 'visible',
                            background: short ? '#fff5f5' : ordered > 0 ? '#f2fbf4' : '#fff',
                          })}
                        >
                          {hasQty ? renderAvlOrd(available, ordered) : '—'}
                        </td>
                      );
                    })}
                    <td
                      style={tdStyle({
                        textAlign: 'center',
                        background: rowShort ? '#fff5f5' : '#f2fbf4',
                      })}
                    >
                      {renderAvlOrd(row.totalAvailable, row.totalOrdered)}
                    </td>
                  </tr>
                );
              })}
              {isLastPage && (
                <tr style={{ backgroundColor: '#f4f4f4' }}>
                  <td
                    colSpan={2}
                    style={{
                      border: `1px solid ${BORDER}`, padding: '4px 3px',
                      fontWeight: 800, fontSize: isA4 ? '8.5pt' : '7.5pt', textAlign: 'right',
                    }}
                  >
                    Total
                  </td>
                  {matrixSizes.map((sz, i) => (
                    <td
                      key={sz}
                      style={{ border: `1px solid ${BORDER}`, padding: '4px 3px', textAlign: 'center' }}
                    >
                      {renderAvlOrd(matrixColTotals[i].available, matrixColTotals[i].ordered)}
                    </td>
                  ))}
                  <td style={{ border: `1px solid ${BORDER}`, padding: '4px 3px', textAlign: 'center' }}>
                    {renderAvlOrd(matrixGrandAvailable, matrixGrandOrdered)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {isLastPage && (
            <div style={{
              marginTop: isA4 ? '10px' : '6px', fontSize: tinyFont, color: '#555',
              borderTop: `1px solid ${BORDER}`, paddingTop: '6px',
            }}>
              Each size shows <strong>stock in hand</strong> and <strong>pieces ordered</strong>, only for sizes ordered on that article (Size-wise Stock).
              {' '}Ordered {matrixGrandOrdered} pcs.
              {' '}On-hand {matrixGrandAvailable} pcs.
              {' '}Snapshot only — this document does not reserve stock.
            </div>
          )}
          {!isLastPage && (
            <div style={{
              textAlign: 'center', fontSize: tinyFont, color: '#999',
              marginTop: '3px', fontStyle: 'italic',
            }}>
              Continued on next page...
            </div>
          )}
        </div>
      );
    };


    // ── Render standard page ────────────────────────────────────────────────
    const renderPage = (pageItems: SaleOrderItem[], pageIndex: number) => {
      const isLastPage = pageIndex === totalPages - 1;
      const isFirstPage = pageIndex === 0;

      const pageQty = pageItems.reduce((s, i) => s + i.orderQty, 0);
      const pageAmount = pageItems.reduce((s, i) => s + i.total, 0);

      const cumulativeQty = pages
        .slice(0, pageIndex + 1)
        .flat()
        .reduce((s, i) => s + i.orderQty, 0);
      const cumulativeAmount = pages
        .slice(0, pageIndex + 1)
        .flat()
        .reduce((s, i) => s + i.total, 0);

      // Calculate SR offset
      const srOffset = pages.slice(0, pageIndex).reduce((s, p) => s + p.length, 0);

      return (
        <div
          key={pageIndex}
          className="sale-order-page"
          style={{
            width: pageWidth, minHeight: pageMinHeight,
            padding: pagePadding, fontFamily: 'Arial, sans-serif',
            fontSize: baseFontSize, backgroundColor: 'white', color: 'black',
            boxSizing: 'border-box',
            pageBreakAfter: isLastPage ? 'auto' : 'always',
          }}
        >
          {isFirstPage ? renderFullHeader() : renderSlimHeader(pageIndex)}
          {isFirstPage ? renderCustomerStrip(pageIndex) : renderSlimCustomerStrip(pageIndex)}
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={thStyle({ width: '4%', textAlign: 'center' })}>Sr</th>
                <th style={thStyle({ textAlign: 'left' })}>Product</th>
                {showColor && <th style={thStyle({ width: '9%', textAlign: 'center' })}>Color</th>}
                <th style={thStyle({ width: '6%', textAlign: 'center' })}>Size</th>
                <th style={thStyle({ width: '6%', textAlign: 'center' })}>Qty</th>
                {showMRP && <th style={thStyle({ width: '10%', textAlign: 'right' })}>MRP</th>}
                <th style={thStyle({ width: '10%', textAlign: 'right' })}>Rate</th>
                <th style={thStyle({ width: '12%', textAlign: 'right' })}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((item, idx) => {
                const details = [item.brand, item.style].filter(Boolean).join(' · ');
                const rowBg = '#fff';
                return (
                  <tr key={item.sr} style={{ background: rowBg }}>
                    <td style={tdStyle({ textAlign: 'center', color: '#333' })}>{item.sr}</td>
                    <td style={tdStyle({ textAlign: 'left' })}>
                      {item.particulars}
                      {details && (
                        <span style={{ color: '#333', marginLeft: '3px', fontSize: '85%' }}>({details})</span>
                      )}
                    </td>
                    {showColor && (
                      <td style={tdStyle({ textAlign: 'center', fontWeight: 600, color: '#000' })}>{item.color || '—'}</td>
                    )}
                    <td style={tdStyle({ textAlign: 'center', fontWeight: 700, fontSize: isA4 ? '9pt' : '7.5pt' })}>
                      {item.size}
                    </td>
                    <td style={tdStyle({ textAlign: 'center', fontWeight: 600 })}>{item.orderQty}</td>
                    {showMRP && <td style={tdStyle({ textAlign: 'right' })}>{fmt(item.mrp)}</td>}
                    <td style={tdStyle({ textAlign: 'right' })}>{fmt(item.rate)}</td>
                    <td style={tdStyle({ textAlign: 'right', fontWeight: 700 })}>{fmt(item.total)}</td>
                  </tr>
                );
              })}

              {/* Page subtotal row */}
              <tr style={{ backgroundColor: '#f4f4f4' }}>
                <td
                  colSpan={showColor ? (showMRP ? 4 : 3) : (showMRP ? 3 : 2)}
                  style={{
                    border: `1px solid ${BORDER}`,
                    padding: '1px 3px',
                    fontWeight: 700,
                    fontSize: isA4 ? '7.5pt' : '6.5pt',
                    color: '#000',
                    textAlign: 'right',
                  }}
                >
                  {isLastPage ? 'Grand Total' : `Page ${pageIndex + 1} Total`}
                </td>
                <td style={{
                  border: `1px solid ${BORDER}`,
                  padding: '1px 3px',
                  textAlign: 'center',
                  fontWeight: 800,
                  fontSize: isA4 ? '8pt' : '7pt',
                  color: '#000',
                  backgroundColor: '#f4f4f4',
                }}>
                  {isLastPage ? totalQty : pageQty}
                </td>
                {showMRP && (
                  <td style={{
                    border: `1px solid ${BORDER}`,
                    padding: '1px 3px',
                    backgroundColor: '#f4f4f4',
                  }} />
                )}
                <td style={{
                  border: `1px solid ${BORDER}`,
                  padding: '1px 3px',
                  backgroundColor: '#f4f4f4',
                }} />
                <td style={{
                  border: `1px solid ${BORDER}`,
                  padding: '1px 3px',
                  textAlign: 'right',
                  fontWeight: 800,
                  fontSize: isA4 ? '8pt' : '7pt',
                  color: '#000',
                  backgroundColor: '#f4f4f4',
                }}>
                  {isLastPage ? fmt(netAmount) : fmt(pageAmount)}
                </td>
              </tr>

              {/* Cumulative running total row — only on non-last pages */}
              {!isLastPage && (
                <tr style={{ backgroundColor: LIGHT }}>
                  <td
                    colSpan={showColor ? (showMRP ? 4 : 3) : (showMRP ? 3 : 2)}
                    style={{
                      border: `1px solid ${BORDER}`,
                      padding: isA4 ? '2px 3px' : '2px 2px',
                      fontWeight: 600,
                      fontSize: isA4 ? '7pt' : '6pt',
                      color: PRIMARY,
                      textAlign: 'right',
                      fontStyle: 'italic',
                    }}
                  >
                    Running Total (SR 1–{srOffset + pageItems.length})
                  </td>
                  <td style={{
                    border: `1px solid ${BORDER}`,
                    padding: isA4 ? '2px 3px' : '2px 2px',
                    textAlign: 'center',
                    fontWeight: 700,
                    fontSize: isA4 ? '7.5pt' : '6.5pt',
                    color: PRIMARY,
                    backgroundColor: LIGHT,
                  }}>
                    {cumulativeQty}
                  </td>
                  {showMRP && (
                    <td style={{
                      border: `1px solid ${BORDER}`,
                      backgroundColor: LIGHT,
                    }} />
                  )}
                  <td style={{
                    border: `1px solid ${BORDER}`,
                    backgroundColor: LIGHT,
                  }} />
                  <td style={{
                    border: `1px solid ${BORDER}`,
                    padding: isA4 ? '2px 3px' : '2px 2px',
                    textAlign: 'right',
                    fontWeight: 700,
                    fontSize: isA4 ? '7.5pt' : '6.5pt',
                    color: PRIMARY,
                    backgroundColor: LIGHT,
                  }}>
                    {fmt(cumulativeAmount)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {isLastPage && renderFooter()}
          {!isLastPage && (
            <div style={{
              textAlign: 'center', fontSize: tinyFont, color: '#999',
              marginTop: '3px', fontStyle: 'italic',
            }}>
              Continued on next page...
            </div>
          )}
        </div>
      );
    };

    // ── Render wholesale page ───────────────────────────────────────────────
    const renderWholesalePage = () => {
      if (!groupedItems) return null;
      return (
        <div
          className="sale-order-page"
          style={{
            width: pageWidth, minHeight: pageMinHeight,
            padding: pagePadding, fontFamily: 'Arial, sans-serif',
            fontSize: baseFontSize, backgroundColor: 'white', color: 'black',
            boxSizing: 'border-box',
          }}
        >
          {renderFullHeader()}
          {renderCustomerStrip(0)}
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={thStyle({ width: '4%', textAlign: 'center' })}>Sr</th>
                <th style={thStyle({ textAlign: 'left' })}>Product</th>
                {showColor && <th style={thStyle({ width: '8%', textAlign: 'center' })}>Color</th>}
                {uniqueSizes.map(sz => (
                  <th key={sz} style={thStyle({
                    width: `${Math.max(5, 50 / uniqueSizes.length)}%`,
                    textAlign: 'center',
                    fontSize: isA4 ? '9pt' : '7.5pt',
                  })}>
                    {sz}
                  </th>
                ))}
                <th style={thStyle({ width: '6%', textAlign: 'center' })}>Total</th>
                {showMRP && <th style={thStyle({ width: '8%', textAlign: 'right' })}>MRP</th>}
                <th style={thStyle({ width: '8%', textAlign: 'right' })}>Rate</th>
                <th style={thStyle({ width: '10%', textAlign: 'right' })}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {groupedItems.map((g, idx) => {
                const details = [g.brand, g.style].filter(Boolean).join(' · ');
                const rowBg = '#fff';
                return (
                  <tr key={idx} style={{ background: rowBg }}>
                    <td style={tdStyle({ textAlign: 'center', color: '#333' })}>{idx + 1}</td>
                    <td style={tdStyle({ textAlign: 'left' })}>
                      {g.productName}
                      {details && <span style={{ color: '#333', marginLeft: '4px', fontSize: '85%' }}>({details})</span>}
                    </td>
                    {showColor && <td style={tdStyle({ textAlign: 'center', fontWeight: 600, color: '#000' })}>{g.color || '—'}</td>}
                    {uniqueSizes.map(sz => (
                      <td key={sz} style={tdStyle({
                        textAlign: 'center', fontWeight: 700,
                        fontSize: isA4 ? '9pt' : '7.5pt',
                      })}>
                        {g.sizes.get(sz)?.qty ?? '—'}
                      </td>
                    ))}
                    <td style={tdStyle({ textAlign: 'center', fontWeight: 700 })}>{g.totalQty}</td>
                    {showMRP && <td style={tdStyle({ textAlign: 'right' })}>{fmt(g.mrp)}</td>}
                    <td style={tdStyle({ textAlign: 'right' })}>{fmt(g.rate)}</td>
                    <td style={tdStyle({ textAlign: 'right', fontWeight: 700 })}>{fmt(g.totalAmount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {renderFooter()}
        </div>
      );
    };

    return (
      <div ref={ref} className="sale-order-print-container sale-order-print print-document">
        <style>{`
          @media print {
            @page { size: ${isPickListLandscape ? 'A4 landscape' : isA4 ? 'A4' : isHorizontal ? 'A5 landscape' : 'A5 portrait'}; margin: 0; }
            .sale-order-print-container { margin: 0; padding: 0; }
            .sale-order-page { page-break-after: always; margin: 0; }
            .sale-order-page tr { break-inside: avoid; page-break-inside: avoid; }
            .sale-order-page:last-child { page-break-after: auto; }
          }
        `}</style>
        {isAvailableStock
          ? matrixPages.map((pageRows, index) => renderSizeMatrixPage(pageRows, index))
          : invoiceFormat === 'wholesale-size-grouping'
            ? renderWholesalePage()
            : pages.map((pageItems, index) => renderPage(pageItems, index))
        }
      </div>
    );
  }
);

SaleOrderPrint.displayName = 'SaleOrderPrint';
