/**
 * The size as it prints on a barcode label. An item with no real size is saved as "None"
 * (or "Free size"); those words are not printed, so the Size field on every label design
 * (preview, thermal TSPL, A4 / PDF, designer) is left blank and hidden like an empty field.
 */
const NO_SIZE_WORDS = new Set(["none", "free", "free size", "freesize", "free-size", "free_size"]);

export function isNoSizeWord(size: string | null | undefined): boolean {
  const k = String(size ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return NO_SIZE_WORDS.has(k);
}

export function labelSizeText(size: string | null | undefined): string {
  const s = String(size ?? "").trim();
  return isNoSizeWord(s) ? "" : s;
}
