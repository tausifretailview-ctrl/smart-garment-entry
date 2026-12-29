import type html2canvasType from "html2canvas";
import type jsPDFType from "jspdf";
import { applyWappConnectInvoicePdfCloneFixes } from "@/utils/wappConnectInvoicePdfCapture";
import { PDF_IMAGE_COMPRESSION, resolveInvoicePdfRasterOptions } from "@/utils/invoicePdfRaster";
import { applyThermalPdfColourTheme } from "@/utils/thermalPdfColourTheme";
import {
  applyInlineImagesToClone,
  prepareInlineImages,
  type InlineImageResult,
} from "@/utils/pdfImageInline";

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Lazily loaded — keeps html2canvas + jsPDF (~350 KB gz) off the initial payload. */
let html2canvasPromise: Promise<typeof html2canvasType> | null = null;
const loadHtml2Canvas = (): Promise<typeof html2canvasType> =>
  (html2canvasPromise ??= import("html2canvas").then((m) => m.default));

let jsPdfPromise: Promise<typeof jsPDFType> | null = null;
const loadJsPdf = (): Promise<typeof jsPDFType> =>
  (jsPdfPromise ??= import("jspdf").then((m) => m.default));

export type InvoicePdfPageFormat = "a4" | "a5" | "thermal";

/**
 * Place a rasterized invoice on A4/A5 without cutting off the bottom.
 * A bill only a few millimetres over one sheet is scaled down so Finance / EMI
 * stays on page 1. Taller bills paginate. Never crop.
 */
export function planInvoicePdfPages(
  scaledHeightMm: number,
  pageHeightMm: number,
): { mode: "fit-page"; drawWidthScale: number } | { mode: "paginate" } {
  if (!(pageHeightMm > 0) || !(scaledHeightMm > 0)) return { mode: "paginate" };
  if (scaledHeightMm <= pageHeightMm) return { mode: "fit-page", drawWidthScale: 1 };
  if (scaledHeightMm <= pageHeightMm * 1.05) {
    return { mode: "fit-page", drawWidthScale: pageHeightMm / scaledHeightMm };
  }
  return { mode: "paginate" };
}

export interface CaptureElementToPdfOptions {
  pageFormat?: InvoicePdfPageFormat;
  thermalPaper?: "58mm" | "80mm";
  /** Lower scale on phones to reduce memory use. */
  mobileOptimized?: boolean;
  /**
   * WappConnect WhatsApp invoice PDF only — applies html2canvas clone fixes
   * so borders/fonts align. Does not affect print or Meta PDF paths.
   */
  wappConnectPdf?: boolean;
  /**
   * Clone only the invoice (and its parent chain + page styles) instead of the whole page.
   * Use it for a fixed-width off-screen box (POS WhatsApp bill), where the invoice's width
   * does not depend on the rest of the page.
   */
  isolateClone?: boolean;
}

/**
 * html2canvas copies the WHOLE document into an iframe before drawing, calling
 * getComputedStyle three times per element (and copying every style of every SVG icon).
 * On the POS that is the cart, product lists and every page kept in the tab cache:
 * thousands of nodes, 2-5 s of frozen counter on a Celeron/i3 after each WhatsApp bill
 * (JAI BHAVANI MOBILE, ASHA ELECTRONICS). Skip everything that is not the invoice, one of
 * its parents, or a stylesheet; the drawing only ever reads the invoice subtree.
 */
export function makeInvoiceCloneFilter(target: HTMLElement): (node: Element) => boolean {
  const head = target.ownerDocument?.head ?? null;
  return (node: Element) => {
    if (node === target) return false;
    const tag = node.tagName;
    if (tag === "STYLE" || tag === "LINK" || tag === "HEAD") return false;
    if (head && head.contains(node)) return false;
    if (node.contains(target)) return false; // parent chain keeps position / width / fonts
    if (target.contains(node)) return false; // the invoice itself
    return true;
  };
}

async function rasterizeElement(
  element: HTMLElement,
  mobileOptimized: boolean,
  wappConnectPdf = false,
  isolateClone = false,
): Promise<HTMLCanvasElement> {
  const { scale } = resolveInvoicePdfRasterOptions({ mobileOptimized, wappConnectPdf });
  const html2canvas = await loadHtml2Canvas();
  const thermalReceipt =
    element.classList.contains("thermal-receipt-container") ||
    Boolean(element.querySelector(".thermal-receipt-container"));
  // Logo etc. downloaded and checked whole first: a half-downloaded JPEG drew a grey
  // block over the shop logo in WhatsApp bills.
  const inlineImages = await prepareInlineImages(element).catch(
    () => new Map<string, InlineImageResult>(),
  );
  const releaseBaselineFix = thermalReceipt ? installHtml2CanvasBaselineFix() : () => {};
  try {
    return await renderWithHtml2Canvas(
      html2canvas,
      element,
      scale,
      wappConnectPdf,
      isolateClone,
      inlineImages,
    );
  } finally {
    releaseBaselineFix();
  }
}

/**
 * html2canvas measures each font's baseline in the LIVE document with a 1x1 <img>
 * placed next to sample text. Tailwind's preflight (`img { display: block }`) pushes
 * that probe onto its own line, so every text run is drawn several px too low and
 * dashed / solid rules cut through it in the PDF (VELVET WhatsApp bill). Keep the
 * probe inline while a capture runs.
 */
export const HTML2CANVAS_BASELINE_FIX_CSS =
  'body > div > img[width="1"][height="1"] { display: inline !important; }';

function installHtml2CanvasBaselineFix(): () => void {
  if (typeof document === "undefined" || !document.head) return () => {};
  const style = document.createElement("style");
  style.setAttribute("data-html2canvas-baseline-fix", "true");
  style.textContent = HTML2CANVAS_BASELINE_FIX_CSS;
  document.head.appendChild(style);
  return () => style.remove();
}

function renderWithHtml2Canvas(
  html2canvas: typeof html2canvasType,
  element: HTMLElement,
  scale: number,
  wappConnectPdf: boolean,
  isolateClone: boolean,
  inlineImages: Map<string, InlineImageResult> = new Map(),
): Promise<HTMLCanvasElement> {
  return html2canvas(element, {
    ...(isolateClone ? { ignoreElements: makeInvoiceCloneFilter(element) } : {}),
    scale,
    useCORS: true,
    allowTaint: true,
    logging: false,
    backgroundColor: "#ffffff",
    scrollX: 0,
    scrollY: 0,
    onclone: async (clonedDoc: Document, clonedElement: HTMLElement) => {
      await applyInlineImagesToClone(clonedElement, inlineImages);
      if (wappConnectPdf) applyWappConnectInvoicePdfCloneFixes(clonedDoc, clonedElement);
      // Colour look for thermal bill PDFs (WhatsApp / Download / Share). Clone only —
      // the thermal printer keeps printing black & white.
      applyThermalPdfColourTheme(clonedDoc, clonedElement);
    },
  });
}

/**
 * Retail ERP / Motas / Modern Wholesale multi-page invoices render one
 * `.retail-erp-invoice-template` (or `.motas-a4-page` / `.modern-wholesale-page`) per
 * physical page — capture each at exact page size instead of slicing one tall image.
 */
async function capturePagedInvoiceTemplatesToPdfBlob(
  element: HTMLElement,
  pageFormat: "a4" | "a5",
  mobileOptimized: boolean,
  wappConnectPdf = false,
  isolateClone = false,
): Promise<Blob | null> {
  const pageEls = Array.from(
    element.querySelectorAll<HTMLElement>(
      ".retail-erp-invoice-template, .motas-a4-page, .modern-wholesale-page, .krunal-a4-page, .soni-a4-page, .rajhans-a4-page, .wsa4-landscape-page",
    ),
    // Print-only copies (Krunal A4 DUPLICATE FOR SUPPLIER): the customer's PDF is the original.
  ).filter((el) => el.dataset.pdfSkip !== "true");
  if (pageEls.length === 0) return null;

  const jsPdfFormat = pageFormat === "a5" ? "a5" : "a4";
  const jsPDF = await loadJsPdf();
  // Wholesale Size-wise A4 Landscape: sideways A4 sheets.
  const landscape = pageEls[0].classList.contains("wsa4-landscape-page");
  const pdf = new jsPDF({
    orientation: landscape ? "landscape" : "portrait",
    unit: "mm",
    format: jsPdfFormat,
  });
  const pdfWidth = pdf.internal.pageSize.getWidth();
  const pdfHeight = pdf.internal.pageSize.getHeight();
  const { imageType, mimeType, imageQuality } = resolveInvoicePdfRasterOptions({
    mobileOptimized,
    wappConnectPdf,
  });

  for (let i = 0; i < pageEls.length; i++) {
    if (i > 0) pdf.addPage(jsPdfFormat, landscape ? "landscape" : "portrait");
    // Let the browser handle clicks / scans between pages of a long bill.
    if (i > 0) await yieldToBrowser();
    const canvas = await rasterizeElement(pageEls[i], mobileOptimized, wappConnectPdf, isolateClone);
    const imgData = canvas.toDataURL(mimeType, imageQuality);
    // Fit without stretching — full-bleed stretch warped WhatsApp (WappConnect) A5 Retail ERP PDFs.
    const canvasAspect = canvas.width / Math.max(1, canvas.height);
    const pageAspect = pdfWidth / Math.max(0.001, pdfHeight);
    let drawW = pdfWidth;
    let drawH = pdfHeight;
    let offsetX = 0;
    let offsetY = 0;
    if (canvasAspect > pageAspect) {
      drawH = pdfWidth / canvasAspect;
      // Modern Wholesale sheets start at the top like paper; others stay centred.
      offsetY = pageEls[i].classList.contains("modern-wholesale-page") ? 0 : (pdfHeight - drawH) / 2;
    } else {
      drawW = pdfHeight * canvasAspect;
      offsetX = (pdfWidth - drawW) / 2;
    }
    pdf.addImage(imgData, imageType, offsetX, offsetY, drawW, drawH, undefined, PDF_IMAGE_COMPRESSION);
  }

  return pdf.output("blob");
}

/**
 * Render a hidden/visible invoice DOM node to a PDF blob (html2canvas + jsPDF).
 * Shared by Sales Invoice download and native print preview.
 */
export async function captureElementToPdfBlob(
  element: HTMLElement,
  options: CaptureElementToPdfOptions = {},
): Promise<Blob> {
  const {
    pageFormat = "a4",
    thermalPaper = "80mm",
    mobileOptimized = window.innerWidth < 768,
    wappConnectPdf = false,
    isolateClone = false,
  } = options;

  if (pageFormat === "a4" || pageFormat === "a5") {
    const paged = await capturePagedInvoiceTemplatesToPdfBlob(
      element,
      pageFormat,
      mobileOptimized,
      wappConnectPdf,
      isolateClone,
    );
    if (paged) return paged;
  }

  const canvas = await rasterizeElement(element, mobileOptimized, wappConnectPdf, isolateClone);

  const { imageType, mimeType, imageQuality } = resolveInvoicePdfRasterOptions({
    mobileOptimized,
    wappConnectPdf,
  });
  const imgData = canvas.toDataURL(mimeType, imageQuality);

  if (pageFormat === "thermal") {
    const jsPDF = await loadJsPdf();
    const rollWidth = thermalPaper === "58mm" ? 58 : 80;
    // Size the page to the receipt content instead of a fixed 297mm sheet —
    // a fixed height left a long blank tail and made the receipt look mis-aligned.
    const contentHeight = Math.max(
      40,
      Math.round(((canvas.height * rollWidth) / Math.max(1, canvas.width)) * 100) / 100,
    );
    const pdf = new jsPDF({
      // jsPDF swaps width/height of a "portrait" page wider than tall, which squeezed a
      // short receipt (under 80 mm) sideways and stretched its logo.
      orientation: contentHeight < rollWidth ? "landscape" : "portrait",
      unit: "mm",
      format: [rollWidth, contentHeight],
    });
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeightThermal = pdf.internal.pageSize.getHeight();
    // Single continuous page, edge to edge across the roll width.
    pdf.addImage(imgData, imageType, 0, 0, pdfWidth, pdfHeightThermal, undefined, PDF_IMAGE_COMPRESSION);
    return pdf.output("blob");
  }

  const jsPdfFormat = pageFormat === "a5" ? "a5" : "a4";
  const jsPDF = await loadJsPdf();
  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: jsPdfFormat,
  });

  const pdfWidth = pdf.internal.pageSize.getWidth();
  const pdfHeight = pdf.internal.pageSize.getHeight();
  const imgWidth = canvas.width;
  const imgHeight = canvas.height;
  const scaledHeight = (imgHeight * pdfWidth) / imgWidth;
  const pagePlan = planInvoicePdfPages(scaledHeight, pdfHeight);

  if (pagePlan.mode === "fit-page") {
    const drawW = pdfWidth * pagePlan.drawWidthScale;
    const drawH = scaledHeight * pagePlan.drawWidthScale;
    const offsetX = (pdfWidth - drawW) / 2;
    pdf.addImage(imgData, imageType, offsetX, 0, drawW, drawH, undefined, PDF_IMAGE_COMPRESSION);
    return pdf.output("blob");
  }

  const pixelsPerPage = (pdfHeight / scaledHeight) * imgHeight;
  const totalPages = Math.ceil(scaledHeight / pdfHeight);

  for (let page = 0; page < totalPages; page++) {
    if (page > 0) pdf.addPage();

    const sourceY = page * pixelsPerPage;
    const sourceH = Math.min(pixelsPerPage, imgHeight - sourceY);
    const sliceScaledHeight = (sourceH * pdfWidth) / imgWidth;

    const pageCanvas = document.createElement("canvas");
    pageCanvas.width = imgWidth;
    pageCanvas.height = Math.ceil(sourceH);
    const ctx = pageCanvas.getContext("2d");

    if (ctx) {
      ctx.drawImage(canvas, 0, sourceY, imgWidth, sourceH, 0, 0, imgWidth, Math.ceil(sourceH));
      const pageImgData = pageCanvas.toDataURL(mimeType, imageQuality);
      pdf.addImage(pageImgData, imageType, 0, 0, pdfWidth, sliceScaledHeight, undefined, PDF_IMAGE_COMPRESSION);
    }
  }

  return pdf.output("blob");
}
