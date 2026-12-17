/**
 * Website → Catalogue and Website → Add products: which columns show. The shop owner picks them
 * with the Columns button; the choice is kept on this computer (localStorage), per table.
 */
export type WebsiteTableId = "catalogue" | "add";

export type WebsiteColumnDef = { key: string; label: string; defaultOn: boolean };

export const WEBSITE_TABLE_COLUMNS: Record<WebsiteTableId, WebsiteColumnDef[]> = {
  catalogue: [
    { key: "photo", label: "Photo", defaultOn: true },
    { key: "category", label: "Category", defaultOn: true },
    { key: "brand", label: "Brand", defaultOn: false },
    { key: "size", label: "Size", defaultOn: true },
    { key: "barcode", label: "Barcode", defaultOn: true },
    { key: "colour", label: "Colour", defaultOn: false },
    { key: "section", label: "Section", defaultOn: true },
    { key: "stock", label: "Stock", defaultOn: true },
    { key: "price", label: "Display price", defaultOn: true },
    { key: "details", label: "Details (Edit)", defaultOn: true },
    { key: "photos", label: "Upload photos", defaultOn: true },
    { key: "active", label: "Active", defaultOn: true },
  ],
  add: [
    { key: "category", label: "Category", defaultOn: true },
    { key: "brand", label: "Brand", defaultOn: false },
    { key: "size", label: "Size", defaultOn: true },
    { key: "barcode", label: "Barcode", defaultOn: true },
    { key: "colour", label: "Colour", defaultOn: false },
    { key: "stock", label: "Stock", defaultOn: true },
    { key: "section", label: "Section", defaultOn: true },
    { key: "erpPrice", label: "ERP price", defaultOn: true },
    { key: "websitePrice", label: "Website price", defaultOn: true },
  ],
};

/** Saved choice: only the columns the owner changed from the default. */
export type WebsiteColumnPrefs = Record<string, boolean>;

export function websiteColumnsStorageKey(table: WebsiteTableId): string {
  return `website-table-columns-v1:${table}`;
}

export function parseWebsiteColumnPrefs(raw: string | null | undefined): WebsiteColumnPrefs {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: WebsiteColumnPrefs = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "boolean") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function isWebsiteColumnOn(table: WebsiteTableId, prefs: WebsiteColumnPrefs, key: string): boolean {
  if (typeof prefs[key] === "boolean") return prefs[key];
  return WEBSITE_TABLE_COLUMNS[table].find((c) => c.key === key)?.defaultOn ?? true;
}

export function hiddenWebsiteColumnCount(table: WebsiteTableId, prefs: WebsiteColumnPrefs): number {
  return WEBSITE_TABLE_COLUMNS[table].filter((c) => !isWebsiteColumnOn(table, prefs, c.key)).length;
}
