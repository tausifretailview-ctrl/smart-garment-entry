/**
 * CSS + HTML wrapper for thermal receipts (Electron / QZ / browser print).
 * Keeps content on one continuous roll page — avoids mid-receipt page breaks.
 */

import {
  type PosThermalPaper,
  thermalReceiptBrowserPageSize,
  thermalReceiptRollPageSize,
} from '@/utils/invoicePrintFormat';
import { PRINT_NESTED_STYLE_TAG_HIDE_CSS } from '@/utils/printNestedStyleTagSafety';

/** Microns: tall roll height so Electron/Chromium do not paginate at A4 (~297mm). */
const RECEIPT_ROLL_HEIGHT_MICRONS = 5_000_000;

/**
 * Beat InvoicePrint.css `body * { visibility: hidden }` in react-to-print iframe.
 * `body` prefix on descendants exceeds `body *` specificity — root-only rules leave A4/laser blank.
 */
export const INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS = `
  @media print {
    body .invoice-print-source-screen,
    body .invoice-print-source,
    body .invoice-print-source *,
    body .invoice-print-root,
    body .invoice-print-root *,
    body .invoice-print,
    body .invoice-print *,
    body .print-invoice-container,
    body .print-invoice-container *,
    body .retail-tax-ezzy-print-root,
    body .retail-tax-ezzy-print-root *,
    body .wholesale-a5-invoice,
    body .wholesale-a5-invoice *,
    body .wholesale-gst-a4-invoice-root,
    body .wholesale-gst-a4-invoice-root *,
    body .klear-a4-invoice-root,
    body .klear-a4-invoice-root *,
    body .wholesale-size-a4-invoice-root,
    body .wholesale-size-a4-invoice-root *,
    body .motas-a4-invoice-root,
    body .motas-a4-invoice-root *,
    body .krunal-a4-invoice-root,
    body .krunal-a4-invoice-root *,
    body .soni-a4-invoice-root,
    body .soni-a4-invoice-root *,
    body .rajhans-a4-invoice-root,
    body .rajhans-a4-invoice-root *,
    body .professional-invoice-template,
    body .professional-invoice-template *,
    body .sale-order-print-container,
    body .sale-order-print-container *,
    body .sale-order-print,
    body .sale-order-print *,
    body .sale-order-page,
    body .sale-order-page *,
    body .thermal-print-80mm,
    body .thermal-print-80mm *,
    body .thermal-receipt-container,
    body .thermal-receipt-container *,
    body .modern-thermal-receipt,
    body .modern-thermal-receipt *,
    body .kids-thermal-receipt-80mm,
    body .kids-thermal-receipt-80mm *,
    body .kids-camp-thermal-receipt-80mm,
    body .kids-camp-thermal-receipt-80mm *,
    body .vastrakala-thermal-receipt-80mm,
    body .vastrakala-thermal-receipt-80mm *,
    body .payment-receipt-print-root,
    body .payment-receipt-print-root *,
    body .payment-receipt-thermal,
    body .payment-receipt-thermal *,
    body .credit-note-print-source,
    body .credit-note-print-source *,
    body .credit-note-print,
    body .credit-note-print *,
    body .sale-return-thermal,
    body .sale-return-thermal *,
    body .tally-tax-invoice-print,
    body .tally-tax-invoice-print *,
    body .tally-finance-emi-block,
    body .tally-finance-emi-block * {
      visibility: visible !important;
      opacity: 1 !important;
    }
    /* Fixed 297mm + overflow:hidden used to clip Finance / EMI on full bills. */
    .tally-tax-invoice-print,
    .tally-tax-invoice-sheet,
    .tally-finance-emi-block {
      height: auto !important;
      max-height: none !important;
      overflow: visible !important;
    }
    .tally-finance-emi-block {
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
  }
  ${PRINT_NESTED_STYLE_TAG_HIDE_CSS}
`;

/** @deprecated Use INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS */
export const THERMAL_RECEIPT_PRINT_VISIBILITY_OVERRIDE_CSS = INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS;

/**
 * InvoicePrint.css hides `body *` in the print iframe. A4/A5 page styles that
 * omit the body-prefixed override print a blank sheet. Thermal styles already
 * include the override — do not append it twice.
 */
export function appendInvoicePrintVisibilityCss(pageStyle: string): string {
  if (pageStyle.includes("body .invoice-print-root")) return pageStyle;
  return `${pageStyle}\n${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}`;
}

/** Override global index.css / InvoicePrint.css page-break rules on thermal receipts. */
export const THERMAL_RECEIPT_PAGE_BREAK_OVERRIDE_CSS = `
  @media print {
    .invoice-print-root:has(.thermal-print-80mm, .thermal-receipt-container, .modern-thermal-receipt, .kids-thermal-receipt-80mm, .kids-camp-thermal-receipt-80mm, .vastrakala-thermal-receipt-80mm),
    .invoice-print-root:has(.thermal-print-80mm, .thermal-receipt-container, .modern-thermal-receipt, .kids-thermal-receipt-80mm, .kids-camp-thermal-receipt-80mm, .vastrakala-thermal-receipt-80mm) *,
    .print-thermal,
    .thermal-print-80mm,
    .thermal-receipt-container,
    .invoice-format-thermal-receipt,
    .invoice-print.invoice-format-thermal-receipt,
    .modern-thermal-receipt,
    .kids-thermal-receipt-80mm,
    .kids-camp-thermal-receipt-80mm,
    .vastrakala-thermal-receipt-80mm,
    .thermal-print-80mm *,
    .thermal-receipt-container *,
    .modern-thermal-receipt *,
    .kids-thermal-receipt-80mm *,
    .kids-camp-thermal-receipt-80mm *,
    .vastrakala-thermal-receipt-80mm *,
    .invoice-print.invoice-format-thermal-receipt * {
      page-break-inside: auto !important;
      break-inside: auto !important;
      page-break-before: auto !important;
      break-before: auto !important;
      page-break-after: auto !important;
      break-after: auto !important;
    }
    .thermal-print-80mm .thermal-row {
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
  }
`;

export type BuildThermalReceiptPrintCssOptions = {
  /** Electron/QZ silent print — use tall roll @page to avoid mid-receipt cuts. */
  forElectronRoll?: boolean;
};

export function buildThermalReceiptPrintCss(
  paper: PosThermalPaper = '80mm',
  options?: BuildThermalReceiptPrintCssOptions,
): string {
  const bodyWidth = paper === '58mm' ? '58mm' : '80mm';
  const contentWidth = paper === '58mm' ? '48mm' : '72mm';
  const browserPageSize = options?.forElectronRoll
    ? thermalReceiptRollPageSize(paper)
    : thermalReceiptBrowserPageSize(paper);

  return `
  @page {
    size: ${browserPageSize};
    margin: 0 !important;
  }
  html, body {
    width: ${bodyWidth} !important;
    max-width: ${bodyWidth} !important;
    height: auto !important;
    margin: 0 !important;
    padding: 0 !important;
    overflow-x: hidden !important;
    background: #fff !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .invoice-print-source-screen,
  .invoice-print-source,
  .invoice-print-root {
    width: ${bodyWidth} !important;
    max-width: ${bodyWidth} !important;
    margin: 0 !important;
    padding: 0 !important;
    transform: none !important;
    zoom: 1 !important;
  }
  .thermal-print-80mm,
  .thermal-receipt-container,
  .modern-thermal-receipt,
  .kids-thermal-receipt-80mm,
  .kids-camp-thermal-receipt-80mm,
  .vastrakala-thermal-receipt-80mm,
  .tvs-thermal-receipt-80mm {
    width: ${contentWidth} !important;
    max-width: ${contentWidth} !important;
    margin: 0 auto !important;
    padding: 1.5mm 2mm !important;
    overflow-x: visible !important;
    overflow-y: visible !important;
    box-sizing: border-box !important;
    page-break-inside: auto !important;
    break-inside: auto !important;
  }
  .kids-camp-thermal-receipt-80mm {
    width: ${paper === '58mm' ? '48mm' : '76mm'} !important;
    max-width: ${paper === '58mm' ? '48mm' : '76mm'} !important;
    font-family: "Courier New", Courier, monospace !important;
    font-weight: 700 !important;
  }
  .vastrakala-thermal-receipt-80mm {
    width: ${paper === '58mm' ? '48mm' : '76mm'} !important;
    max-width: ${paper === '58mm' ? '48mm' : '76mm'} !important;
    font-family: Arial, Helvetica, sans-serif !important;
    font-size: ${paper === '58mm' ? '10px' : '12px'} !important;
    font-weight: 400 !important;
  }
  .kids-thermal-receipt-80mm[data-thermal-paper="58mm"],
  .kids-camp-thermal-receipt-80mm[data-thermal-paper="58mm"],
  .vastrakala-thermal-receipt-80mm[data-thermal-paper="58mm"],
  .thermal-print-80mm[data-thermal-paper="58mm"] {
    width: 48mm !important;
    max-width: 48mm !important;
    padding: 1mm 0.5mm 1mm 1mm !important;
    font-size: 10px !important;
    overflow-x: visible !important;
  }
  .thermal-print-80mm *,
  .kids-thermal-receipt-80mm *,
  .kids-camp-thermal-receipt-80mm *,
  .vastrakala-thermal-receipt-80mm * {
    box-sizing: border-box !important;
  }
  .kids-thermal-receipt-80mm .kids-thermal-particulars {
    flex: 1 1 auto !important;
    min-width: 0 !important;
    overflow: hidden !important;
    text-overflow: ellipsis !important;
    white-space: nowrap !important;
  }
  .thermal-print-80mm table {
    width: 100% !important;
    max-width: 100% !important;
    table-layout: fixed !important;
  }
  .thermal-print-80mm img {
    max-width: 100% !important;
    height: auto !important;
  }
  ${THERMAL_RECEIPT_PAGE_BREAK_OVERRIDE_CSS}
`;
}

/** Default 80mm thermal print CSS (QZ / legacy imports). */
export const THERMAL_RECEIPT_PRINT_CSS = buildThermalReceiptPrintCss('80mm');

/** Fragment for react-to-print `pageStyle` when printing thermal receipts. */
export function getThermalReceiptPageStyleFragment(paper: PosThermalPaper = '80mm'): string {
  const pageSize = thermalReceiptBrowserPageSize(paper);
  return `
    @page { size: ${pageSize}; margin: 0; }
    ${buildThermalReceiptPrintCss(paper)}
    ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}
  `;
}

export function receiptElectronPageSizeMicrons(
  paper: PosThermalPaper = '80mm',
): { width: number; height: number } {
  return {
    width: paper === '58mm' ? 58_000 : 80_000,
    height: RECEIPT_ROLL_HEIGHT_MICRONS,
  };
}

export function isThermalReceiptHtml(html: string): boolean {
  return /thermal-print-80mm|thermal-receipt-container|modern-thermal-receipt|kids-thermal-receipt-80mm|kids-camp-thermal-receipt-80mm|vastrakala-thermal-receipt-80mm/i.test(
    html,
  );
}

export function detectThermalPaperFromHtml(html: string): PosThermalPaper {
  if (
    /thermal-paper-58|data-thermal-paper=["']58mm["']|58mm\s+auto|width:\s*58mm/i.test(html)
  ) {
    return '58mm';
  }
  return '80mm';
}

/** Resolve roll width from a live receipt DOM node (direct print extracts inner HTML only). */
export function detectThermalPaperFromElement(root: HTMLElement): PosThermalPaper {
  const fromAttr =
    root.getAttribute('data-thermal-paper') ??
    root.querySelector('[data-thermal-paper]')?.getAttribute('data-thermal-paper');
  if (fromAttr === '58mm') return '58mm';
  if (fromAttr === '80mm') return '80mm';
  if (root.closest('.thermal-paper-58')) return '58mm';
  return detectThermalPaperFromHtml(root.outerHTML);
}

/** Inject thermal print CSS and constrain document width for desktop silent print. */
export function wrapReceiptHtmlForElectron(
  html: string,
  paper?: PosThermalPaper,
): string {
  if (!html?.trim() || !isThermalReceiptHtml(html)) return html;

  if (html.includes('id="thermal-electron-print"')) return html;

  const resolvedPaper = paper ?? detectThermalPaperFromHtml(html);
  const styleBlock = `<style id="thermal-electron-print">${buildThermalReceiptPrintCss(resolvedPaper, { forElectronRoll: true })}${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}</style>`;

  if (/<html[\s>]/i.test(html)) {
    if (/<\/head>/i.test(html)) {
      return html.replace(/<\/head>/i, `${styleBlock}</head>`);
    }
    if (/<head[\s>]/i.test(html)) {
      return html.replace(/<head([^>]*)>/i, `<head$1>${styleBlock}`);
    }
    return html.replace(
      /<html([^>]*)>/i,
      `<html$1><head>${styleBlock}</head>`,
    );
  }

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  ${styleBlock}
</head>
<body>${html}</body>
</html>`;
}
