import JsBarcode from "jsbarcode";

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
  /** Chosen bar width in printer dots (TSPL "narrow"); else from lineWidthPx. */
  desiredDots?: number;
  dpi?: number;
}): BarcodeModulePlan {
  // Label printers print whole dots per mm: "203 dpi" is 8 dots/mm (0.125 mm), "300 dpi" 12.
  const dotMm = 1 / Math.max(1, Math.round((opts.dpi && opts.dpi > 0 ? opts.dpi : 203) / 25.4));
  const modules = Math.max(1, Math.round(opts.modules));
  const desired =
    opts.desiredDots && opts.desiredDots > 0
      ? Math.max(1, Math.round(opts.desiredDots))
      : Math.max(2, Math.round(((opts.lineWidthPx ?? 1.5) * 25.4) / 96 / dotMm));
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
  for (const dots of [2, 1].filter((d) => d <= desired)) {
    const q = quietFor(dots);
    if (q >= 0) return plan(dots, Math.min(q, BARCODE_IDEAL_QUIET_MODULES));
  }
  return plan(1, 0, false);
}

/**
 * Modules (narrowest-bar widths) of the Code 128 the app draws for `code`: start, data, check and
 * stop characters; digits in pairs (code set C). 0 when the code cannot be encoded.
 */
export function code128ModuleCount(code: string): number {
  try {
    const out: { encodings?: Array<{ data?: string }> } = {};
    JsBarcode(out, code, { format: "CODE128" });
    return (out.encodings || []).reduce((n, e) => n + (e.data?.length || 0), 0);
  } catch {
    return 0;
  }
}

/** Shortest bar height that scans well: 4 mm, or 15% of the barcode's width if more. */
export function minBarcodeHeightMm(barcodeWidthMm: number): number {
  return Math.max(4, Math.round(barcodeWidthMm * 0.15 * 10) / 10);
}

export type BarcodeScanCheck = { plan: BarcodeModulePlan | null; problems: string[] };

/** Label designer: will this barcode scan well in its slot? Plain-language problems, none if fine. */
export function checkBarcodeScan(opts: {
  code: string;
  slotWidthMm: number;
  slotHeightMm: number;
  lineWidthPx?: number;
  dpi?: number;
}): BarcodeScanCheck {
  const modules = code128ModuleCount(opts.code);
  if (!modules) return { plan: null, problems: [] };
  const plan = planBarcodeModules({ modules, slotWidthMm: opts.slotWidthMm, lineWidthPx: opts.lineWidthPx, dpi: opts.dpi });
  const problems: string[] = [];
  const room = `${opts.slotWidthMm.toFixed(1)} mm`;
  if (!plan.fits) {
    problems.push(`Barcode is too long for its ${room} space: bars are squeezed and may not scan. Widen the barcode or the label, or use shorter barcodes.`);
  } else {
    if (plan.dots < 2) problems.push(`Bars are only 1 printer dot thin in ${room}: widen the barcode space for reliable scanning.`);
    if (plan.quiet < BARCODE_MIN_QUIET_MODULES) {
      problems.push(`Little blank space at the barcode's ends (${(plan.quiet * plan.moduleMm).toFixed(1)} mm a side): widen the barcode space.`);
    }
    const minH = minBarcodeHeightMm(plan.widthMm);
    if (opts.slotHeightMm < minH) {
      problems.push(`Barcode is ${opts.slotHeightMm.toFixed(1)} mm tall; at least ${minH} mm scans better.`);
    }
  }
  return { plan, problems };
}

