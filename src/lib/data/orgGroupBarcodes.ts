/**
 * Common barcode series for a shop group (SQL 175, migration 20271212120000).
 *
 * Patel R Choice (Dec 2026): every shop imported the same product codes (1 to 35558: one code per
 * product, the items under it differ only by price), but each shop then made new barcodes from its
 * own app series (e.g. 1050001001). With the switch on, a new barcode in any shop of the group is
 * the next number of ONE group series (continuing the imported numbers, or filling the numbers
 * missing from them first), and one barcode means one product name in every shop. Off by default:
 * only groups that switch it on are affected.
 */
type DbError = { code?: string; message?: string } | null;
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError }>;
export type OrgGroupBarcodesDb = { rpc: Rpc };

export type BarcodeConflict = { barcode: string; items: Array<{ shop: string; product_name: string }> };

export type OrgGroupBarcodes = {
  /** The switch. */
  share_barcodes: boolean;
  /** Highest series barcode (plain number below 10,000,000) on a live item of the group. */
  highest_used: number | null;
  /** The number the next new product gets. */
  next_barcode: number;
  /** Numbers from 1 to highest_used that no item of the group carries. */
  missing_count: number;
  /** The lowest of them. */
  first_missing: number | null;
  /** Barcodes already used for different product names (made before the switch). */
  conflicts: { count: number; list: BarcodeConflict[] };
  main_organization_id: string;
  main_name: string;
  /** The login is an admin of the main shop. */
  can_switch: boolean;
  shops: number;
};

/** SQL 175 has not been run yet. */
export function isMissingOrgGroupBarcodesSql(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  const msg = String(err.message || "");
  return /(get|set)_org_group_barcodes/i.test(msg) && /schema cache|does not exist|not find/i.test(msg);
}

export class OrgGroupBarcodesSqlMissing extends Error {
  constructor() {
    super("Run SQL 175 (common barcode series) in Supabase first.");
  }
}

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

function toConflicts(raw: unknown): OrgGroupBarcodes["conflicts"] {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = Array.isArray(r.list) ? r.list : [];
  return {
    count: num(r.count) ?? 0,
    list: list
      .filter((c): c is Record<string, unknown> => !!c && typeof c === "object")
      .map((c) => ({
        barcode: String(c.barcode ?? ""),
        items: (Array.isArray(c.items) ? c.items : [])
          .filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
          .map((i) => ({ shop: String(i.shop ?? ""), product_name: String(i.product_name ?? "") })),
      })),
  };
}

export function toOrgGroupBarcodes(raw: unknown): OrgGroupBarcodes | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.main_organization_id !== "string" || !r.main_organization_id) return null;
  const highest = num(r.highest_used);
  return {
    share_barcodes: r.share_barcodes === true,
    highest_used: highest,
    next_barcode: num(r.next_barcode) ?? (highest ?? 0) + 1,
    missing_count: Math.max(0, num(r.missing_count) ?? 0),
    first_missing: (num(r.missing_count) ?? 0) > 0 ? num(r.first_missing) : null,
    conflicts: toConflicts(r.conflicts),
    main_organization_id: r.main_organization_id,
    main_name: typeof r.main_name === "string" && r.main_name.trim() ? r.main_name.trim() : "the main shop",
    can_switch: r.can_switch === true,
    shops: num(r.shops) ?? 0,
  };
}

/** null when the shop is in no group. */
export async function fetchOrgGroupBarcodes(db: OrgGroupBarcodesDb, organizationId: string): Promise<OrgGroupBarcodes | null> {
  const { data, error } = await db.rpc("get_org_group_barcodes", { p_organization_id: organizationId });
  if (error) {
    if (isMissingOrgGroupBarcodesSql(error)) throw new OrgGroupBarcodesSqlMissing();
    throw new Error(error.message || "Could not read the group's barcode series");
  }
  return toOrgGroupBarcodes(data);
}

export type BarcodeSeriesStart =
  /** Keep where the series is (after the highest number, the first time). */
  | { kind: "keep" }
  /** Give out the numbers missing from the imported series first, lowest first. */
  | { kind: "fill_gaps" }
  /** Start from this number (numbers in use are skipped). */
  | { kind: "from"; next: number };

export async function setOrgGroupBarcodes(
  db: OrgGroupBarcodesDb,
  organizationId: string,
  share: boolean,
  start: BarcodeSeriesStart = { kind: "keep" },
): Promise<OrgGroupBarcodes | null> {
  const { data, error } = await db.rpc("set_org_group_barcodes", {
    p_organization_id: organizationId,
    p_share: share,
    p_next: start.kind === "from" ? Math.floor(start.next) : null,
    p_fill_gaps: start.kind === "fill_gaps",
  });
  if (error) {
    if (isMissingOrgGroupBarcodesSql(error)) throw new OrgGroupBarcodesSqlMissing();
    throw new Error(error.message || "Could not change Common barcode series");
  }
  return toOrgGroupBarcodes(data);
}

/** A typed start number, or null when it is not a whole number from 1 to 9,999,999. */
export function parseSeriesStart(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,7}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 ? n : null;
}

/** "Barcode 1: OCTAVE T-SHIRT 2501 (PRCL), ST KURTIS (PRCW)" */
export function describeConflict(c: BarcodeConflict): string {
  return `Barcode ${c.barcode}: ${c.items.map((i) => `${i.product_name} (${i.shop})`).join(", ")}`;
}

/** SQL 176 (org_group_barcode_for_name) has not been run yet. */
function isMissingBarcodeForNameSql(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  const msg = String(err.message || "");
  return /org_group_barcode_for_name/i.test(msg) && /schema cache|does not exist|not find/i.test(msg);
}

/**
 * Common barcode series (SQL 176): the barcode the shop group already uses for this product name,
 * so a new price of the product (Purchase → Add New Product) keeps the product's barcode instead
 * of the next number. Null when the group's switch is off, the shop is in no group, the name has
 * no barcode yet, or SQL 176 is not run (the next number is used then, as before).
 */
export async function fetchGroupBarcodeForProductName(
  db: OrgGroupBarcodesDb,
  organizationId: string,
  productName: string,
): Promise<string | null> {
  const name = productName.trim();
  if (!organizationId || !name) return null;
  const { data, error } = await db.rpc("org_group_barcode_for_name", {
    p_organization_id: organizationId,
    p_product_name: name,
  });
  if (error) {
    if (isMissingBarcodeForNameSql(error)) return null;
    throw new Error(error.message || "Could not read the product's barcode");
  }
  const code = typeof data === "string" ? data.trim() : "";
  return code || null;
}

/**
 * Fill blank barcodes with the product's group barcode. Rows that already have a barcode (typed,
 * scanned, generated) keep it. Returns the indexes that were filled.
 */
export function fillBlankBarcodesWithGroupBarcode<T extends { barcode?: string | null }>(
  rows: T[],
  groupBarcode: string | null,
  fill: (row: T, barcode: string) => T,
): number[] {
  const code = (groupBarcode || "").trim();
  if (!code) return [];
  const filled: number[] = [];
  rows.forEach((row, i) => {
    if (String(row.barcode || "").trim()) return;
    rows[i] = fill(row, code);
    filled.push(i);
  });
  return filled;
}

/** What the group has on a barcode this shop does not have (SQL 186). */
export type GroupBarcodeProduct = {
  status: "found" | "loaded" | "in_shop";
  barcode: string;
  product_name: string;
  /** Short name of the shop it comes from. */
  shop: string;
  /** Items (one per price) carrying the barcode there, or copied in. */
  items: number;
  sale_prices: number[];
};

/** SQL 186 (org_group_product_by_barcode) has not been run yet. */
function isMissingProductByBarcodeSql(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  const msg = String(err.message || "");
  return /org_group_product_by_barcode/i.test(msg) && /schema cache|does not exist|not find/i.test(msg);
}

export function toGroupBarcodeProduct(raw: unknown): GroupBarcodeProduct | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const status = r.status;
  if (status !== "found" && status !== "loaded" && status !== "in_shop") return null;
  const barcode = String(r.barcode ?? "").trim();
  if (!barcode) return null;
  return {
    status,
    barcode,
    product_name: String(r.product_name ?? "").trim(),
    shop: String(r.shop ?? "").trim(),
    items: Math.max(0, num(r.items) ?? 0),
    sale_prices: (Array.isArray(r.sale_prices) ? r.sale_prices : [])
      .map((p) => num(p))
      .filter((p): p is number => p !== null),
  };
}

/**
 * Common barcode series (SQL 186): a barcode another shop of the group has and this shop does not.
 * `load: false` only looks; `load: true` copies those items into this shop (stock 0, same barcode)
 * so the purchase bill can add them. Null when the group's switch is off, the shop is in no group,
 * no other shop has the barcode, or SQL 186 is not run.
 */
export async function groupProductByBarcode(
  db: OrgGroupBarcodesDb,
  organizationId: string,
  barcode: string,
  load: boolean,
): Promise<GroupBarcodeProduct | null> {
  const code = barcode.trim();
  if (!organizationId || !code) return null;
  const { data, error } = await db.rpc("org_group_product_by_barcode", {
    p_organization_id: organizationId,
    p_barcode: code,
    p_load: load,
  });
  if (error) {
    if (isMissingProductByBarcodeSql(error)) return null;
    throw new Error(error.message || "Could not read the barcode from the other shops");
  }
  return toGroupBarcodeProduct(data);
}

/** "BLUE OLIVES SHIRTS in PRCW (3 prices: 499, 599, 699)" */
export function describeGroupBarcodeProduct(p: GroupBarcodeProduct): string {
  const name = p.product_name || `Barcode ${p.barcode}`;
  const where = p.shop ? ` in ${p.shop}` : "";
  if (p.items <= 1) return `${name}${where}`;
  const prices = p.sale_prices.slice(0, 6).join(", ");
  const more = p.sale_prices.length > 6 ? ", …" : "";
  return `${name}${where} (${p.items} prices${prices ? `: ${prices}${more}` : ""})`;
}

/**
 * A short plain-number product code (PRC 126, 196) that Purchase search does not treat as a scan
 * (scans need 5+ characters), but may be a barcode another shop of the group has.
 */
export function isShortNumericProductCode(term: string): boolean {
  return /^[1-9]\d{0,6}$/.test(term.trim());
}
