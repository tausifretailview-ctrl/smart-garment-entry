/**
 * Common stock for a shop group (SQL 213, migration 20280102120000).
 *
 * Yesha Creation (Dec 2026): the main shop buys the stock and the other companies of the group bill
 * it. With the switch on, every item is in every shop of the group (linked by
 * product_variants.group_stock_key), and a stock change in any shop gives the same qty in all of
 * them. Off by default: only groups that switch it on are affected.
 *
 * Common product master (SQL 231, migration 20280115120000), JOCKEY Dec 2026: the same item copy
 * and links, but each shop keeps its own stock qty (share_products, set_org_group_products).
 */
type DbError = { code?: string; message?: string } | null;
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError }>;
export type OrgGroupStockDb = { rpc: Rpc };

export type OrgGroupStockShop = { id: string; name: string; items: number; linked: number };

export type OrgGroupStock = {
  share_stock: boolean;
  /** Common product master: items shared, stock per shop (SQL 231; false before it is run). */
  share_products: boolean;
  main_organization_id: string;
  main_name: string;
  /** The login is an admin of the main shop. */
  can_switch: boolean;
  /** Main shop first. */
  shops: OrgGroupStockShop[];
  /** Items copied / linked by the switch just now (only from set_org_group_stock). */
  sync: { copied: number; linked: number } | null;
};

/** SQL 213 has not been run yet. */
export function isMissingOrgGroupStockSql(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  const msg = String(err.message || "");
  return /(get|set)_org_group_stock/i.test(msg) && /schema cache|does not exist|not find/i.test(msg);
}

export class OrgGroupStockSqlMissing extends Error {
  constructor() {
    super("Run SQL 213 (common stock) in Supabase first.");
  }
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};

export function toOrgGroupStock(raw: unknown): OrgGroupStock | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.main_organization_id !== "string" || !r.main_organization_id) return null;
  const shops = (Array.isArray(r.shops) ? r.shops : [])
    .filter((s): s is Record<string, unknown> => !!s && typeof s === "object" && typeof s.id === "string")
    .map((s) => ({ id: String(s.id), name: String(s.name ?? ""), items: num(s.items), linked: num(s.linked) }));
  const sync = r.sync && typeof r.sync === "object" ? (r.sync as Record<string, unknown>) : null;
  return {
    share_stock: r.share_stock === true,
    share_products: r.share_products === true,
    main_organization_id: r.main_organization_id,
    main_name: typeof r.main_name === "string" && r.main_name.trim() ? r.main_name.trim() : "the main shop",
    can_switch: r.can_switch === true,
    shops,
    sync: sync ? { copied: num(sync.copied), linked: num(sync.linked) } : null,
  };
}

/** null when the shop is in no group. */
export async function fetchOrgGroupStock(db: OrgGroupStockDb, organizationId: string): Promise<OrgGroupStock | null> {
  const { data, error } = await db.rpc("get_org_group_stock", { p_organization_id: organizationId });
  if (error) {
    if (isMissingOrgGroupStockSql(error)) throw new OrgGroupStockSqlMissing();
    throw new Error(error.message || "Could not read the group's common stock");
  }
  return toOrgGroupStock(data);
}

/** Switch on (or on again: copy what is missing) or off. */
export async function setOrgGroupStock(db: OrgGroupStockDb, organizationId: string, share: boolean): Promise<OrgGroupStock | null> {
  const { data, error } = await db.rpc("set_org_group_stock", { p_organization_id: organizationId, p_share: share });
  if (error) {
    if (isMissingOrgGroupStockSql(error)) throw new OrgGroupStockSqlMissing();
    if (/statement timeout|canceling statement/i.test(String(error.message || ""))) {
      throw new Error("Copying the items took too long. Ask support to run the common stock copy in Supabase.");
    }
    throw new Error(error.message || "Could not change Common stock");
  }
  return toOrgGroupStock(data);
}

/** SQL 231 (common product master) has not been run yet. */
export function isMissingOrgGroupProductsSql(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  const msg = String(err.message || "");
  return /set_org_group_products/i.test(msg) && /schema cache|does not exist|not find/i.test(msg);
}

export class OrgGroupProductsSqlMissing extends Error {
  constructor() {
    super("Run SQL 231 (common product master) in Supabase first.");
  }
}

/** Common product master on (or on again: copy what is missing) or off. Stock stays per shop. */
export async function setOrgGroupProducts(db: OrgGroupStockDb, organizationId: string, share: boolean): Promise<OrgGroupStock | null> {
  const { data, error } = await db.rpc("set_org_group_products", { p_organization_id: organizationId, p_share: share });
  if (error) {
    if (isMissingOrgGroupProductsSql(error)) throw new OrgGroupProductsSqlMissing();
    if (/statement timeout|canceling statement/i.test(String(error.message || ""))) {
      throw new Error("Copying the items took too long. Ask support to run the common items copy in Supabase.");
    }
    throw new Error(error.message || "Could not change Common product master");
  }
  return toOrgGroupStock(data);
}

/** Shops (other than the main one) still missing some of the main shop's items. */
export function shopsMissingItems(info: OrgGroupStock): OrgGroupStockShop[] {
  const main = info.shops.find((s) => s.id === info.main_organization_id);
  if (!main) return [];
  return info.shops.filter((s) => s.id !== main.id && s.linked < main.linked);
}

/** "Copied 1,204 items, linked 36." */
export function describeStockSync(sync: { copied: number; linked: number } | null): string {
  if (!sync || (sync.copied === 0 && sync.linked === 0)) return "Every shop already had all the items.";
  const f = (n: number) => n.toLocaleString("en-IN");
  const parts = [];
  if (sync.copied) parts.push(`copied ${f(sync.copied)} item${sync.copied === 1 ? "" : "s"}`);
  if (sync.linked) parts.push(`linked ${f(sync.linked)} the shops already had`);
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}
