import { labelSizeText } from "@/lib/barcode/labelSizeText";
import { PDFDocument, PDFName, rgb } from 'pdf-lib';
import JsBarcode from 'jsbarcode';
import { LabelDesignConfig, LabelFieldConfig, LabelItem, FieldKey } from '@/types/labelTypes';
import { formatLabelSaleDiscPercent } from '@/utils/labelDesignerPlaceholders';
import {
  computeA4SheetMargins,
  resolveA4LayoutGap,
  resolveA4LabelWidthMm,
  novaJetBrandFromSheetType,
  A4_PAGE_WIDTH_MM,
  A4_PAGE_HEIGHT_MM,
  type NovaJetSheetBrand,
} from '@/utils/a4SheetLayout';
import { resolveBarcodeSlotMm } from '@/utils/barcodeLabelLayout';
import { code128ModuleCount, planBarcodeModules } from '@/utils/barcodeModulePlan';
import {
  embedLabelPdfStandardFonts,
  labelFontSizePxToPt,
  pickLabelPdfFont,
} from '@/utils/labelPdfFonts';
import type { LabelData, TSPLTemplateConfig } from '@/utils/tsplGenerator';
import { labelSalePriceText } from "@/utils/salePriceCode";

/** Exact PDF point conversion (72 pt / inch ÷ 25.4 mm/inch). */
const mmToPt = (mm: number): number => (mm * 72) / 25.4;

/** Canvas pixels per mm for the barcode image (≈ 300 dpi; sheet printers are 300 / 600 dpi). */
const BARCODE_PX_PER_MM = 12;

/**
 * Barcode image for one label: whole pixels per bar (at 12 px/mm), blank quiet zone each side,
 * drawn at its own exact width. It used to be stretched to the slot width with no quiet zone,
 * so bars were fractions of a printer dot (Dec 2026, small labels needing several scans).
 */
const barcodeToImage = (
  barcode: string,
  slotWidthMm: number,
  slotHeightMm: number,
): { dataUrl: string; widthMm: number } | null => {
  try {
    const canvas = document.createElement('canvas');
    const modules = code128ModuleCount(barcode);
    const plan = modules
      ? planBarcodeModules({ modules, slotWidthMm, dpi: BARCODE_PX_PER_MM * 25.4 })
      : null;
    const heightPx = Math.max(8, Math.round(slotHeightMm * BARCODE_PX_PER_MM));
    if (plan?.fits) {
      JsBarcode(canvas, barcode, {
        format: 'CODE128',
        width: plan.dots,
        height: heightPx,
        displayValue: false,
        margin: 0,
        marginLeft: plan.quiet * plan.dots,
        marginRight: plan.quiet * plan.dots,
        background: '#ffffff',
        lineColor: '#000000',
      });
      return { dataUrl: canvas.toDataURL('image/png'), widthMm: plan.widthMm };
    }
    // Too long even at 1-pixel bars: stretched to the slot as before.
    JsBarcode(canvas, barcode, {
      format: 'CODE128',
      width: 1,
      height: heightPx,
      displayValue: false,
      margin: 0,
      background: '#ffffff',
      lineColor: '#000000',
    });
    return { dataUrl: canvas.toDataURL('image/png'), widthMm: slotWidthMm };
  } catch { return null; }
};

// Map field keys to item data — matches PrecisionLabelPreview exactly
const getFieldContent = (key: FieldKey, item: LabelItem, customTextValue?: string, businessName?: string): string => {
  switch (key) {
    case 'productName': return item.product_name || '';
    case 'brand': return item.brand || '';
    case 'category': return item.category || '';
    case 'color': return item.color || '';
    case 'style': return item.style || '';
    case 'size': return labelSizeText(item.size);
    case 'price': return labelSalePriceText(item);
    case 'mrp': return item.mrp ? `MRP: ${item.mrp}` : '';
    case 'saleDiscPercent': return formatLabelSaleDiscPercent(item.sale_disc_percent);
    case 'qty': return item.qty ? `${item.qty} ${item.uom || 'NOS'}` : '';
    case 'barcodeText': return item.barcode || '';
    case 'billNumber': return item.bill_number || '';
    case 'supplierCode': return item.supplier_code || '';
    case 'purchaseCode': return item.purchase_code || '';
    case 'saleCode': return item.sale_price_code || '';
    case 'customText': return customTextValue || '';
    case 'businessName': return businessName || item.businessName || '';
    default: return '';
  }
};

export interface A4SheetOptions {
  labelWidthMm: number;
  labelHeightMm: number;
  cols: number;
  rows: number;
  /** Gap between columns (and rows, unless rowGapMm is given). */
  gapMm: number;
  /** Gap between rows when it differs (A4 65-label 38.1×21.2: columns 2.5mm, rows 0). */
  rowGapMm?: number | null;
  topOffsetMm?: number;
  leftOffsetMm?: number;
  bottomOffsetMm?: number;
  rightOffsetMm?: number;
  labelConfig: LabelDesignConfig;
  businessName?: string;
  /** Start printing from this 1-based slot on the first page (default 1).
   *  Used to skip already-used labels on a partially-used A4 sheet. */
  startPosition?: number;
  /**
   * BarcodePrinting sheetType — gates NovaJet manufacturer overrides.
   * Prefer this over guessing from cols/rows/size.
   */
  sheetType?: string | null;
  /** Explicit brand override when sheetType is unavailable (e.g. tests). */
  novaJetBrand?: NovaJetSheetBrand | null;
}

export const generateA4LabelPdf = async (
  items: LabelItem[],
  options: A4SheetOptions
): Promise<Uint8Array> => {
  const {
    labelWidthMm, labelHeightMm, cols, rows, gapMm, rowGapMm,
    topOffsetMm: rawTopOffsetMm = 0,
    leftOffsetMm: rawLeftOffsetMm = 0,
    bottomOffsetMm: rawBottomOffsetMm = 0,
    rightOffsetMm: rawRightOffsetMm = 0,
    labelConfig, businessName = '',
    startPosition: rawStartPosition = 1,
    sheetType = null,
    novaJetBrand: novaJetBrandOpt = undefined,
  } = options;
  const labelsPerSlot = Math.max(1, cols * rows);
  const startPosition = Math.min(
    labelsPerSlot,
    Math.max(1, Math.floor(rawStartPosition || 1))
  );
  const skipSlots = startPosition - 1;
  // Allow negative nudges (Sheet Margin fields = fine-tune from die-cut base).
  const topOffsetMm = Number.isFinite(rawTopOffsetMm) ? rawTopOffsetMm : 0;
  const leftOffsetMm = Number.isFinite(rawLeftOffsetMm) ? rawLeftOffsetMm : 0;
  const bottomOffsetMm = Number.isFinite(rawBottomOffsetMm) ? rawBottomOffsetMm : 0;
  const rightOffsetMm = Number.isFinite(rawRightOffsetMm) ? rawRightOffsetMm : 0;
  const novaJetBrand =
    novaJetBrandOpt !== undefined ? novaJetBrandOpt : novaJetBrandFromSheetType(sheetType);

  // Informational warning if layout exceeds A4 dimensions
  const pdfDoc = await PDFDocument.create();
  const fonts = await embedLabelPdfStandardFonts(pdfDoc);

  // NovaJet MPL 48L / 40L: force gap 0 (+ official 39mm width for 40L) so pitch
  // matches die-cut — only when sheetType is the NovaJet brand (not shape alone).
  const layoutGapMm = resolveA4LayoutGap(
    cols,
    rows,
    labelWidthMm,
    labelHeightMm,
    gapMm,
    novaJetBrand,
  );
  // NovaJet brands keep their one die-cut gap; other sheets may set rows apart.
  const layoutRowGapMm = novaJetBrand ? layoutGapMm : rowGapMm ?? layoutGapMm;
  const layoutWidthMm = resolveA4LabelWidthMm(
    cols,
    rows,
    labelWidthMm,
    labelHeightMm,
    gapMm,
    novaJetBrand,
  );

  const totalWidthMm =
    leftOffsetMm + rightOffsetMm + cols * layoutWidthMm + (cols - 1) * layoutGapMm;
  const totalHeightMm =
    topOffsetMm + bottomOffsetMm + rows * labelHeightMm + (rows - 1) * layoutRowGapMm;
  if (totalWidthMm > 210 || totalHeightMm > 297) {
    console.warn(
      `[a4LabelPdf] Layout may exceed A4 page bounds: ${totalWidthMm.toFixed(1)}mm x ${totalHeightMm.toFixed(1)}mm (A4 = 210x297mm)`,
    );
  }

  const PAGE_W = mmToPt(A4_PAGE_WIDTH_MM);
  const PAGE_H = mmToPt(A4_PAGE_HEIGHT_MM);
  const labelW = mmToPt(layoutWidthMm);
  const labelH = mmToPt(labelHeightMm);
  const gap = mmToPt(layoutGapMm);
  const rowGap = mmToPt(layoutRowGapMm);
  const { marginLeft: marginLeftMm, marginTop: marginTopMm } = computeA4SheetMargins(
    cols,
    rows,
    layoutWidthMm,
    labelHeightMm,
    layoutGapMm,
    { top: topOffsetMm, left: leftOffsetMm, bottom: bottomOffsetMm, right: rightOffsetMm },
    novaJetBrand,
    layoutRowGapMm,
  );
  const marginLeft = mmToPt(marginLeftMm);
  const marginTop = mmToPt(marginTopMm);

  // Discourage browser/Acrobat "Fit" / "Shrink oversized pages" — that skews
  // A4 label sheets (top row drifts one way, bottom the other).
  const viewerPrefs = pdfDoc.context.obj({
    PrintScaling: PDFName.of('None'),
  });
  pdfDoc.catalog.set(PDFName.of('ViewerPreferences'), viewerPrefs);

  const allLabels: (LabelItem | null)[] = [];
  for (let s = 0; s < skipSlots; s++) allLabels.push(null);
  items.forEach(item => {
    const qty = item.qty || 1;
    for (let i = 0; i < qty; i++) allLabels.push(item);
  });

  const labelsPerPage = cols * rows;
  const totalPages = Math.ceil(allLabels.length / labelsPerPage);

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    const pageLabels = allLabels.slice(pageIdx * labelsPerPage, (pageIdx + 1) * labelsPerPage);

    for (let i = 0; i < pageLabels.length; i++) {
      const item = pageLabels[i];
      if (!item) continue; // skipped slot — leave blank
      const col = i % cols;
      const row = Math.floor(i / cols);

      const x = marginLeft + col * (labelW + gap);
      const y = PAGE_H - marginTop - (row + 1) * labelH - row * rowGap;

      // No cell borders on the print PDF — grey grid lines look like inter-label
      // "columns"/gaps and confuse alignment against the physical die-cut sheet.
      // On-screen preview keeps dashed borders separately.

      // Helper: convert mm position within label to PDF coordinates
      const toX = (fieldXmm: number) => x + mmToPt(fieldXmm);
      // PDF y is bottom-up, field y is top-down within label
      const toY = (fieldYmm: number, fontSizePt: number) => y + labelH - mmToPt(fieldYmm) - fontSizePt;

      // Render text fields using config x/y positions (precision layout)
      const fieldKeys: FieldKey[] = (labelConfig.fieldOrder || []).filter(
        k => k !== 'barcode' && labelConfig[k]?.show
      );

      for (const key of fieldKeys) {
        const field = labelConfig[key] as LabelFieldConfig;
        if (!field || !field.show) continue;

        const content = getFieldContent(key, item, labelConfig.customTextValue, businessName);
        if (!content) continue;

        const f = pickLabelPdfFont(fonts, field.fontFamily, field.bold);
        // Designer stores CSS px; convert to pt. No silent 14pt cap (preview has none).
        const fsPt = labelFontSizePxToPt(field.fontSize);

        const fieldX = field.x ?? 0;
        const fieldY = field.y ?? 0;

        const pdfX = toX(fieldX);
        const pdfY = toY(fieldY, fsPt);

        // Field width is stored by the label designer as a percentage of the
        // label width (20-100), not as millimetres. Match the Standard Printing
        // HTML renderer so left/right-half fields do not print on the wrong side.
        const availableWidthMm = Math.max(1, layoutWidthMm - fieldX);
        const requestedWidthMm = ((field.width ?? 100) / 100) * layoutWidthMm;
        const maxWidthMm = Math.min(requestedWidthMm, availableWidthMm);
        const maxWidthPt = mmToPt(maxWidthMm);
        
        let displayText = content;
        try {
          while (displayText.length > 1 && f.widthOfTextAtSize(displayText, fsPt) > maxWidthPt) {
            displayText = displayText.slice(0, -1);
          }
        } catch { /* skip invalid chars */ }

        // Handle text alignment
        const textAlign = field.textAlign || 'left';
        let drawX = pdfX;
        try {
          const textW = f.widthOfTextAtSize(displayText, fsPt);
          if (textAlign === 'center') {
            drawX = pdfX + (maxWidthPt - textW) / 2;
          } else if (textAlign === 'right') {
            drawX = pdfX + maxWidthPt - textW;
          }
        } catch { /* use left */ }

        try {
          page.drawText(displayText, {
            x: drawX, y: pdfY,
            size: fsPt, font: f, color: rgb(0, 0, 0),
          });

          // Draw strikethrough line if enabled
          if (field.strikethrough) {
            const textW = f.widthOfTextAtSize(displayText, fsPt);
            const offsetY = (field.strikethroughOffsetY ?? 0) * fsPt * 0.01;
            const lineY = pdfY + fsPt * 0.35 - offsetY;
            page.drawLine({
              start: { x: drawX, y: lineY },
              end: { x: drawX + textW, y: lineY },
              thickness: Math.max(0.5, fsPt * 0.06),
              color: rgb(0, 0, 0),
            });
          }
        } catch { /* skip invalid chars */ }
      }

      // Render barcode using config position
      const barcodeConfig = labelConfig.barcode;
      if (barcodeConfig?.show && item.barcode) {
        const bcX = barcodeConfig.x ?? 1;
        const bcY = barcodeConfig.y ?? (labelHeightMm * 0.35);
        const labelData: LabelData = {
          productName: item.product_name,
          brand: item.brand,
          category: item.category,
          style: item.style,
          color: item.color,
          size: labelSizeText(item.size),
          mrp: item.mrp,
          salePrice: item.sale_price,
          salePriceCode: item.sale_price_code,
          saleDiscPercent: item.sale_disc_percent,
          barcode: item.barcode,
          billNumber: item.bill_number,
          purchaseCode: item.purchase_code,
          supplierCode: item.supplier_code,
          businessName,
        };
        const barcodeSlot = resolveBarcodeSlotMm(
          { width: layoutWidthMm, height: labelHeightMm },
          labelConfig as unknown as TSPLTemplateConfig,
          labelData,
        );
        const bcWidthMm = barcodeSlot.widthMm;
        const bcHeightMm = barcodeSlot.heightMm;
        const image = barcodeToImage(item.barcode, bcWidthMm, bcHeightMm);
        if (image) {
          try {
            const pngData = await pdfDoc.embedPng(
              Uint8Array.from(atob(image.dataUrl.split(',')[1]), c => c.charCodeAt(0))
            );
            // Centred in its slot, as on screen (the preview centres the barcode).
            const pdfBcX = toX(bcX) + mmToPt(Math.max(0, (bcWidthMm - image.widthMm) / 2));
            const pdfBcY = y + labelH - mmToPt(bcY) - mmToPt(bcHeightMm);
            page.drawImage(pngData, {
              x: pdfBcX,
              y: pdfBcY,
              width: mmToPt(image.widthMm),
              height: mmToPt(bcHeightMm),
            });
          } catch { /* skip */ }
        }
      }
    }
  }

  return await pdfDoc.save();
};
