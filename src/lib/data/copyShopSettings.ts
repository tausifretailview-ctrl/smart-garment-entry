/**
 * Settings → Company → "Copy settings to other shops" (Patel R Choice, Nov 2026: one owner, 6 shops).
 * Copies the SAVED settings of this shop, section by section, to the other shops where this login
 * is admin. Settings rows are already editable by a shop's admin (RLS "Admins can manage
 * settings"); no SQL needed.
 *
 * Copy = the source's values over the target's (a setting only the target has is kept). Things
 * that belong to one shop are never copied: branch code, bill-number series, counters, today's
 * close-day emergency, the active discount scheme (an id of this shop), e-invoice login, FSSAI,
 * UPI ids, printer names, the login page name.
 */
export type CopySectionId = "sale" | "points" | "print" | "purchase" | "product" | "reports" | "company";

export const COPY_SECTIONS: ReadonlyArray<{ id: CopySectionId; label: string; help: string }> = [
  { id: "sale", label: "Sale & POS", help: "Bill formats, templates, GST type, discounts, POS options, payment modes, points." },
  { id: "points", label: "Customer points only", help: "Earning (slabs, minimum, maximum), redemption and expiry." },
  { id: "print", label: "Bill & Barcode (printing)", help: "Barcode labels, print layout, logo, stamp, header and footer." },
  { id: "purchase", label: "Purchase", help: "Purchase entry options." },
  { id: "product", label: "Product", help: "Product entry options (sizes, fields, codes)." },
  { id: "reports", label: "Reports & Dashboard", help: "Report and dashboard options." },
  { id: "company", label: "Business name & GSTIN", help: "Address and phone stay as each shop has them." },
];

/** sale_settings keys that belong to one shop. */
export const SALE_KEYS_KEPT_PER_SHOP: ReadonlyArray<string> = [
  "branch_code",
  "pos_close_day_override_date",
  "pos_shifts",
  "invoice_series_start",
  "pos_series_start",
  "invoice_numbering_format",
  "pos_numbering_format",
  "sale_order_numbering_format",
  "sale_order_series_start",
  "active_discount_scheme_id",
  "einvoice_settings",
  // Pine Labs card machine: each shop has its own machine and switches it on itself.
  "pine_labs_enabled",
  // The bank account printed on bills (like the UPI ids, which are kept in the print settings).
  "bank_details",
  // Centralised settings → "Shops that give no points": chosen shop by shop.
  "shop_earns_no_points",
];

/** report_settings keys that belong to one shop: its GST filing record (filed periods, ARN, locks) and its second firm. */
export const REPORT_KEYS_KEPT_PER_SHOP: ReadonlyArray<string> = ["gst_filing", "second_firm"];

/** product_settings keys that belong to one shop: the default size group is a row id of that shop. */
export const PRODUCT_KEYS_KEPT_PER_SHOP: ReadonlyArray<string> = ["default_size_group"];

/** bill_barcode_settings keys that belong to one shop (or one computer). */
export const PRINT_KEYS_KEPT_PER_SHOP: ReadonlyArray<string> = [
  "fssai_number",
  "upi_id",
  "upi_id_2",
  "active_upi_id",
  "dc_upi_id",
  "login_display_name",
  "cash_drawer_printer",
  "cash_drawer_pin",
  "direct_print_sale_printer",
  "direct_print_pos_printer",
  "default_precision_preset_id",
  // Each shop has its own Google review page.
  "google_review_link",
];

/** sale_settings keys of the customer points scheme. */
export function isPointsKey(key: string): boolean {
  return (
    /^(enable_points_|points_|max_points_|min_points_|max_redemption_|min_purchase_for_)/.test(key) ||
    key === "join_welcome_points" ||
    key === "auto_birthday_points" ||
    key === "no_points_on_discount" ||
    key === "no_points_below_mrp"
  );
}

type Json = Record<string, unknown>;
export type SettingsRowLike = {
  sale_settings?: unknown;
  bill_barcode_settings?: unknown;
  purchase_settings?: unknown;
  product_settings?: unknown;
  report_settings?: unknown;
  dashboard_settings?: unknown;
  business_name?: string | null;
  gst_number?: string | null;
};

const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});

function overlay(target: unknown, source: unknown, keep: ReadonlyArray<string>, only?: (k: string) => boolean): Json {
  const out: Json = { ...obj(target) };
  for (const [k, v] of Object.entries(obj(source))) {
    if (keep.includes(k)) continue;
    if (only && !only(k)) continue;
    out[k] = v;
  }
  return out;
}

/** The columns to write on one target shop. Empty when nothing would change. */
export function buildCopiedSettings(
  source: SettingsRowLike,
  target: SettingsRowLike | null,
  sections: ReadonlyArray<CopySectionId>,
): Partial<Record<keyof SettingsRowLike, unknown>> {
  const t = target ?? {};
  const patch: Partial<Record<keyof SettingsRowLike, unknown>> = {};
  if (sections.includes("sale")) {
    patch.sale_settings = overlay(t.sale_settings, source.sale_settings, SALE_KEYS_KEPT_PER_SHOP);
  } else if (sections.includes("points")) {
    patch.sale_settings = overlay(t.sale_settings, source.sale_settings, [], isPointsKey);
  }
  if (sections.includes("print")) patch.bill_barcode_settings = overlay(t.bill_barcode_settings, source.bill_barcode_settings, PRINT_KEYS_KEPT_PER_SHOP);
  if (sections.includes("purchase")) patch.purchase_settings = overlay(t.purchase_settings, source.purchase_settings, []);
  if (sections.includes("product")) patch.product_settings = overlay(t.product_settings, source.product_settings, PRODUCT_KEYS_KEPT_PER_SHOP);
  if (sections.includes("reports")) {
    patch.report_settings = overlay(t.report_settings, source.report_settings, REPORT_KEYS_KEPT_PER_SHOP);
    patch.dashboard_settings = overlay(t.dashboard_settings, source.dashboard_settings, []);
  }
  if (sections.includes("company")) {
    if (source.business_name?.trim()) patch.business_name = source.business_name.trim();
    if (source.gst_number?.trim()) patch.gst_number = source.gst_number.trim();
  }
  return patch;
}

/** Reads and writes one shop's settings row (the card passes the shared reader and one writer). */
export type CopySettingsStore = {
  read: (organizationId: string) => Promise<(SettingsRowLike & { id?: string }) | null>;
  /** Update the row `id`, or create the shop's row when `id` is null. Throws when not saved. */
  write: (organizationId: string, id: string | null, patch: Json) => Promise<void>;
};

export type CopyShopResult = { organizationId: string; ok: boolean; error?: string };

/** Copy the saved settings of `sourceOrgId` to each target shop. Shops are done one by one. */
export async function copyShopSettings(
  store: CopySettingsStore,
  sourceOrgId: string,
  targetOrgIds: ReadonlyArray<string>,
  sections: ReadonlyArray<CopySectionId>,
): Promise<CopyShopResult[]> {
  const src = await store.read(sourceOrgId);
  if (!src) throw new Error("This shop has no saved settings yet. Press Save Settings first.");
  const results: CopyShopResult[] = [];
  for (const orgId of targetOrgIds) {
    if (orgId === sourceOrgId) continue;
    try {
      const row = await store.read(orgId);
      const patch = buildCopiedSettings(src, row, sections);
      if (Object.keys(patch).length > 0) await store.write(orgId, row?.id ?? null, patch as Json);
      results.push({ organizationId: orgId, ok: true });
    } catch (e) {
      const message = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e);
      results.push({ organizationId: orgId, ok: false, error: message || "Not saved" });
    }
  }
  return results;
}
