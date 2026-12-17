import { isValidEan13, isValidGtin14, isValidUpcA } from "@/utils/barcodeChecksum";

/**
 * Settings > Purchase > "Size grid: branded keep universal barcode, scan new sizes"
 * (purchase_settings.size_grid_brand_barcode). Default OFF.
 *
 * For shops that sell branded and local goods together (DEEJAY & SONS, CAMPUS EAN 8905701…):
 * - Branded product (any of its sizes carries a universal code): an existing size keeps its
 *   code in the size grid; a NEW size/colour must be scanned before it goes on the bill.
 * - Local product (shop-series barcodes): unchanged, new sizes get an auto barcode.
 */
export function isSizeGridBrandBarcodeEnabled(purchaseSettings: unknown): boolean {
  return (
    (purchaseSettings as { size_grid_brand_barcode?: boolean } | null | undefined)
      ?.size_grid_brand_barcode === true
  );
}

/**
 * A manufacturer / universal code: marked external, or a 12–14 digit GTIN with a valid
 * check digit (not starting 0000). EAN-8 is left out on purpose: an 8-digit shop-series code (org 9 → 90001001)
 * passes the EAN-8 check about 1 time in 10.
 */
export function isUniversalBrandBarcode(
  barcode: string | null | undefined,
  barcodeSource?: string | null,
): boolean {
  const code = String(barcode ?? "").trim();
  if (!code) return false;
  if (String(barcodeSource ?? "").trim().toLowerCase() === "external") return true;
  // 0000… = an old-software code padded with zeros (KS FOOTWEAR 0000040007427), not a brand code.
  if (code.startsWith("0000")) return false;
  return isValidEan13(code) || isValidUpcA(code) || isValidGtin14(code);
}

/** Product ids (of the open size grid) that have at least one size with a universal code. */
export function brandedProductIds(
  variants: ReadonlyArray<{ product_id?: string | null; barcode?: string | null; barcode_source?: string | null; isCustomSize?: boolean }>,
  fallbackProductId?: string | null,
): Set<string> {
  const ids = new Set<string>();
  for (const v of variants) {
    if (v.isCustomSize) continue;
    const pid = v.product_id || fallbackProductId;
    if (pid && isUniversalBrandBarcode(v.barcode, v.barcode_source)) ids.add(pid);
  }
  return ids;
}

/** Why a scanned code can't be used for a new size, or null when it is fine. */
export function scannedNewSizeBarcodeProblem(
  code: string,
  otherCodesInThisScan: readonly string[],
): string | null {
  const c = code.trim();
  if (!c) return "Scan the barcode";
  if (/\s/.test(c)) return "Barcode cannot have spaces";
  if (otherCodesInThisScan.some((o) => o.trim() === c)) return "Same barcode scanned twice";
  return null;
}
