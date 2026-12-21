/**
 * Settings used to print a bill when the shop has no settings row (or it could not be read):
 * only the shop's own name as header, so the bill never stays on "Loading...".
 */
export function missingSettingsFallback(shopName: string | null | undefined): Record<string, unknown> {
  return { business_name: String(shopName || '').trim(), sale_settings: {}, bill_barcode_settings: {} };
}
