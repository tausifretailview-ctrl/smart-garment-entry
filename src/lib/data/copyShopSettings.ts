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
  "active_discount_scheme_id",
  "einvoice_settings",
];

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
];

/** sale_settings keys of the customer points scheme. */
export function isPointsKey(key: string): boolean {
  return (
    /^(enable_points_|points_|max_points_|min_points_|max_redemption_|min_purchase_for_)/.test(key) ||
    key === "join_welcome_points" ||
    key === "auto_birthday_points"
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
  if (sections.includes("product")) patch.product_settings = overlay(t.product_settings, source.product_settings, []);
  if (sections.includes("reports")) {
    patch.report_settings = overlay(t.report_settings, source.report_settings, []);
    patch.dashboard_settings = overlay(t.dashboard_settings, source.dashboard_settings, []);
  }
  if (sections.includes("company")) {
    if (source.business_name?.trim()) patch.business_name = source.business_name.trim();
    if (source.gst_number?.trim()) patch.gst_number = source.gst_number.trim();
  }
  return patch;
}

const COLUMNS =
  "id, organization_id, sale_settings, bill_barcode_settings, purchase_settings, product_settings, report_settings, dashboard_settings, business_name, gst_number";

type DbError = { message?: string } | null;
type Result<T> = PromiseLike<{ data: T; error: DbError }>;
export type CopySettingsDb = {
  from: (t: string) => {
    select: (cols: string) => { eq: (c: string, v: string) => { maybeSingle: () => Result<unknown> } };
    update: (row: Json) => { eq: (c: string, v: string) => PromiseLike<{ error: DbError }> };
    insert: (row: Json) => PromiseLike<{ error: DbError }>;
  };
};

export type CopyShopResult = { organizationId: string; ok: boolean; error?: string };

/** Copy the saved settings of `sourceOrgId` to each target shop. Shops are done one by one. */
export async function copyShopSettings(
  db: CopySettingsDb,
  sourceOrgId: string,
  targetOrgIds: ReadonlyArray<string>,
  sections: ReadonlyArray<CopySectionId>,
): Promise<CopyShopResult[]> {
  const { data: src, error: srcError } = await db.from("settings").select(COLUMNS).eq("organization_id", sourceOrgId).maybeSingle();
  if (srcError) throw new Error(srcError.message || "Could not read this shop's settings");
  if (!src) throw new Error("This shop has no saved settings yet. Press Save Settings first.");
  const results: CopyShopResult[] = [];
  for (const orgId of targetOrgIds) {
    if (orgId === sourceOrgId) continue;
    try {
      const { data: row, error } = await db.from("settings").select(COLUMNS).eq("organization_id", orgId).maybeSingle();
      if (error) throw new Error(error.message || "Could not read the shop's settings");
      const patch = buildCopiedSettings(src as SettingsRowLike, row as SettingsRowLike | null, sections);
      if (Object.keys(patch).length === 0) {
        results.push({ organizationId: orgId, ok: true });
        continue;
      }
      const id = (row as { id?: string } | null)?.id;
      const { error: writeError } = id
        ? await db.from("settings").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id)
        : await db.from("settings").insert({ ...patch, organization_id: orgId });
      if (writeError) throw new Error(writeError.message || "Not saved");
      results.push({ organizationId: orgId, ok: true });
    } catch (e) {
      results.push({ organizationId: orgId, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return results;
}
