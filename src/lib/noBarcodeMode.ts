/**
 * Wholesale, no barcode (Dec 2026): some organisations (wholesale) keep no barcodes. A product
 * is a name, brand and colours; each colour is one stock row (size "None"), and a purchase at a
 * new rate updates that row instead of making a new one. Size, when needed, is part of the name
 * or style.
 *
 * Switch: Settings → Purchase → Barcode Mode = "No barcode" (purchase_settings.barcode_mode
 * 'none'), set in one go by Settings → Product → Business type "Wholesale (no barcode)".
 * Rows made in this mode carry barcode_source 'none' (the column is free text).
 */
export type BarcodeMode = "auto" | "scan" | "none";

/** barcode_source of a stock row made without a barcode. */
export const NO_BARCODE_SOURCE = "none";

type SettingsLike = { purchase_settings?: unknown; product_settings?: unknown } | null | undefined;

/**
 * The shop's barcode mode. Business type "Wholesale (no barcode)" alone means no barcode: a shop
 * that chose it and saved without pressing "Apply wholesale setup" still had Barcode Mode
 * "Auto Generate", and Purchase kept making barcodes (Dec 2026).
 */
export function readBarcodeMode(settings: SettingsLike): BarcodeMode {
  const businessType = (settings?.product_settings as { business_type?: unknown } | null | undefined)?.business_type;
  if (businessType === "wholesale") return "none";
  const v = (settings?.purchase_settings as { barcode_mode?: unknown } | null | undefined)?.barcode_mode;
  return v === "scan" || v === "none" ? v : "auto";
}

/**
 * Settings → Purchase → Same barcode series: a product keeps one barcode on every repeat
 * purchase (picked by barcode, name, size grid or re-purchase); a new sale price / MRP becomes a
 * second price under the same barcode — old stock keeps its price (Patel R Choice, Dec 2026).
 */
export function readSameBarcodeSeries(settings: SettingsLike): boolean {
  return (settings?.purchase_settings as { same_barcode_series?: unknown } | null | undefined)?.same_barcode_series === true;
}

/** The shop works without barcodes. */
export function isNoBarcodeMode(settings: SettingsLike): boolean {
  return readBarcodeMode(settings) === "none";
}

/** New products get a barcode from the shop's series (Barcode Mode "Auto Generate"). */
export function isAutoBarcodeMode(mode: BarcodeMode | string | null | undefined): boolean {
  return mode !== "scan" && mode !== "none";
}

/** A stock row made without a barcode (wholesale): the same row is bought and sold again. */
export function isNoBarcodeVariant(v: { barcode_source?: string | null } | null | undefined): boolean {
  return (v?.barcode_source || "").trim().toLowerCase() === NO_BARCODE_SOURCE;
}

/** barcode_source for a new row: 'none' in no-barcode mode when it has no barcode. */
export function barcodeSourceForNewRow(
  mode: BarcodeMode,
  barcode: string | null | undefined,
  otherwise: () => string,
): string {
  return mode === "none" && !(barcode || "").trim() ? NO_BARCODE_SOURCE : otherwise();
}
