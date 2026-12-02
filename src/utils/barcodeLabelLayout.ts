import JsBarcode from "jsbarcode";
import type { LabelFieldConfig } from "@/types/labelTypes";
import {
  computeLabelBarcodeLayout,
  mmToDots,
  type LabelBarcodeLayout,
  type LabelData,
  type TSPLLabelConfig,
  type TSPLTemplateConfig,
} from "@/utils/tsplGenerator";

export const BARCODE_MM_TO_PX = 3.7795275591;

export type BarcodeSlotMm = {
  heightMm: number;
  widthMm: number;
  layout: LabelBarcodeLayout | null;
};

function hasAbsoluteLabelPositions(templateConfig: TSPLTemplateConfig): boolean {
  return (templateConfig.fieldOrder || []).some((fieldKey) => {
    const field = templateConfig[fieldKey as keyof TSPLTemplateConfig] as { x?: number; y?: number } | undefined;
    return field && (field.x !== undefined || field.y !== undefined);
  });
}

function resolveBarcodeWidthMm(
  barcodeConfig: TSPLTemplateConfig["barcode"] | undefined,
  labelWidthMm: number,
): number {
  const slotX = barcodeConfig?.x ?? 0;
  const available = Math.max(1, labelWidthMm - slotX);
  if (!barcodeConfig?.width) return available;
  if (barcodeConfig.width > labelWidthMm) {
    return Math.min(available, (barcodeConfig.width / 100) * labelWidthMm);
  }
  return Math.min(available, barcodeConfig.width);
}

/** Shared barcode band height — matches Precision Pro preview and TSPL direct print. */
export function resolveBarcodeSlotMm(
  labelConfig: Pick<TSPLLabelConfig, "width" | "height">,
  templateConfig: TSPLTemplateConfig,
  data: LabelData,
  dpi = 203,
): BarcodeSlotMm {
  const hasAbsolutePos = hasAbsoluteLabelPositions(templateConfig);
  const isCompactLabel = labelConfig.width <= 40 && labelConfig.height <= 25;
  const applyCompactAdjustments = isCompactLabel && !hasAbsolutePos;
  const compactBottomPaddingDots = applyCompactAdjustments
    ? mmToDots(0.8, dpi)
    : mmToDots(0.5, dpi);

  const layout = computeLabelBarcodeLayout(
    { width: labelConfig.width, height: labelConfig.height, gap: 2 },
    templateConfig,
    data,
    {
      dpi,
      hasAbsolutePos,
      applyCompactAdjustments,
      compactBottomPaddingDots,
    },
  );

  const slider = templateConfig.barcodeHeight ?? 30;
  const fallbackHeightMm = (slider / 100) * labelConfig.height;
  const heightMm = layout?.barcodeHeightMm ?? fallbackHeightMm;
  const widthMm = resolveBarcodeWidthMm(templateConfig.barcode, labelConfig.width);

  return { heightMm, widthMm, layout };
}

/**
 * Bar widths in whole printer dots, with a quiet zone (Dec 2026, Precision Pro 3-up small labels
 * needed 5–6 scans). The barcode used to be drawn with no blank margin (`margin: 0`) and a module
 * of 1.5 CSS px (3.2 dots at 203 dpi) that was squeezed by a fraction to fit: bars printed 2 or 3
 * dots wide at random, and Code 128 is read from those width ratios.
 *
 * Plan: the widest module of whole dots (from the chosen line width, at least 2 dots) that fits
 * the slot with a quiet zone of at least MIN_QUIET modules a side (up to IDEAL_QUIET = 10, the
 * Code 128 rule); else 2-dot bars with what quiet zone fits; else 1-dot bars; else it does not
 * fit (`fits: false`, the caller falls back to squeezing).
 */
export const BARCODE_IDEAL_QUIET_MODULES = 10;
export const BARCODE_MIN_QUIET_MODULES = 6;

export type BarcodeModulePlan = {
  /** Printer dots per module (narrowest bar). */
  dots: number;
  /** Quiet zone, in modules, on each side. */
  quiet: number;
  moduleMm: number;
  /** Whole width incl. quiet zones, in mm. */
  widthMm: number;
  fits: boolean;
};

export function planBarcodeModules(opts: {
  modules: number;
  slotWidthMm: number;
  lineWidthPx?: number;
  dpi?: number;
}): BarcodeModulePlan {
  // Label printers print whole dots per mm: "203 dpi" is 8 dots/mm (0.125 mm), "300 dpi" 12.
  const dotMm = 1 / Math.max(1, Math.round((opts.dpi && opts.dpi > 0 ? opts.dpi : 203) / 25.4));
  const modules = Math.max(1, Math.round(opts.modules));
  const desired = Math.max(2, Math.round(((opts.lineWidthPx ?? 1.5) * 25.4) / 96 / dotMm));
  const plan = (dots: number, quiet: number, fits = true): BarcodeModulePlan => ({
    dots,
    quiet,
    moduleMm: dots * dotMm,
    widthMm: (modules + 2 * quiet) * dots * dotMm,
    fits,
  });
  const quietFor = (dots: number) => Math.floor((opts.slotWidthMm / (dots * dotMm) - modules) / 2);
  for (let dots = desired; dots >= 2; dots -= 1) {
    const q = quietFor(dots);
    if (q >= BARCODE_MIN_QUIET_MODULES) return plan(dots, Math.min(q, BARCODE_IDEAL_QUIET_MODULES));
  }
  for (const dots of [2, 1]) {
    const q = quietFor(dots);
    if (q >= 0) return plan(dots, Math.min(q, BARCODE_IDEAL_QUIET_MODULES));
  }
  return plan(1, 0, false);
}

export function applyJsBarcodeToElement(
  svg: SVGSVGElement,
  code: string,
  slotWidthMm: number,
  slotHeightMm: number,
  lineWidth = 1.5,
  dpi = 203,
): void {
  const heightPx = Math.max(8, slotHeightMm * BARCODE_MM_TO_PX);
  const maxWidthPx = Math.max(12, slotWidthMm * BARCODE_MM_TO_PX);

  const render = (moduleWidth: number, quiet = 0, height = heightPx) => {
    JsBarcode(svg, code, {
      format: "CODE128",
      height,
      width: moduleWidth,
      displayValue: false,
      margin: 0,
      marginLeft: quiet,
      marginRight: quiet,
      background: "transparent",
      lineColor: "#000000",
    });
  };

  // Module count from the encoder itself (start, check and stop characters included).
  render(1);
  const modules = parseFloat(svg.getAttribute("width") || "0");
  const plan = modules > 0 ? planBarcodeModules({ modules, slotWidthMm, lineWidthPx: lineWidth, dpi }) : null;

  if (plan?.fits) {
    // One unit per module plus the quiet zones, drawn at exactly whole printer dots per module.
    // Height in the same units (modules), so the drawing keeps the label's real shape even where
    // print CSS sets `height: auto` and the size comes from the viewBox.
    const heightUnits = Math.round((slotHeightMm / plan.moduleMm) * 1000) / 1000;
    render(1, plan.quiet, heightUnits);
    const units = parseFloat(svg.getAttribute("width") || "0") || modules + 2 * plan.quiet;
    svg.setAttribute("viewBox", `0 0 ${units} ${heightUnits}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("shape-rendering", "crispEdges");
    svg.setAttribute("width", `${plan.widthMm}mm`);
    svg.setAttribute("height", `${slotHeightMm}mm`);
    svg.style.width = `${plan.widthMm}mm`;
    svg.style.height = `${slotHeightMm}mm`;
    svg.style.maxWidth = "none";
    svg.style.display = "block";
    svg.style.flexShrink = "0";
    svg.setAttribute("data-barcode-dots", String(plan.dots));
    svg.setAttribute("data-barcode-quiet", String(plan.quiet));
    return;
  }

  // Too long for the slot even at 1-dot bars: the old squeeze (better a hard read than none).
  render(lineWidth);
  const renderedW = parseFloat(svg.getAttribute("width") || "0");
  if (renderedW > maxWidthPx && renderedW > 0) {
    const fitted = Math.max(0.5, lineWidth * (maxWidthPx / renderedW));
    render(fitted);
  }

  svg.setAttribute("height", String(heightPx));
  svg.removeAttribute("width");
  svg.style.height = `${slotHeightMm}mm`;
  svg.style.width = "auto";
  svg.style.maxWidth = `${slotWidthMm}mm`;
  svg.style.display = "block";
  svg.style.flexShrink = "0";
}

export function renderBarcodeSvgString(
  code: string,
  slotWidthMm: number,
  slotHeightMm: number,
  lineWidth = 1.5,
): string {
  try {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    applyJsBarcodeToElement(svg, code, slotWidthMm, slotHeightMm, lineWidth);
    return new XMLSerializer().serializeToString(svg);
  } catch {
    return "";
  }
}

export function barcodeHeightPxFromMm(heightMm: number): number {
  return heightMm * BARCODE_MM_TO_PX;
}

/** Legacy px slider → mm when layout is unavailable (standard print HTML). */
export function legacyBarcodeHeightMm(barcodeHeightSlider: number | undefined, labelHeightMm: number): number {
  const slider = barcodeHeightSlider ?? 30;
  return (slider / 100) * labelHeightMm;
}

/** Tight lineHeight (≤1.15) signals a designed multi-line text slot. */
export function labelFieldAllowsMultiline(field: Pick<LabelFieldConfig, "lineHeight">): boolean {
  return field.lineHeight != null && field.lineHeight <= 1.15;
}
