/**
 * Centralised settings for a group of shops (SQL 84, migration 20270625120000):
 * one owner, a main shop and its other shops (Patel R Choice: PATEL R CHOICE + PRCM, …).
 *  - share_customers: a customer added or edited in one shop is in every shop (same mobile).
 *  - share_suppliers: the same for suppliers (same GSTIN, else mobile, else name — SQL 210).
 *  - share_points: one loyalty points balance in every shop (earn in one, redeem in any).
 * Dues stay per shop. The database keeps the shops in step (triggers); this file reads and saves
 * the group through get_org_group / save_org_group / delete_org_group.
 */
type DbError = { code?: string; message?: string } | null;
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError }>;
export type OrgGroupDb = { rpc: Rpc };

export type OrgGroupShop = { id: string; name: string; slug: string; is_main: boolean };

export type OrgGroup = {
  id: string;
  name: string;
  main_organization_id: string;
  share_customers: boolean;
  share_suppliers: boolean;
  share_points: boolean;
  shops: OrgGroupShop[];
};

export type OrgGroupSync = { customers_copied: number; suppliers_copied: number; points_updated: number };

export type OrgGroupFeature = "share_customers" | "share_suppliers" | "share_points";

export const ORG_GROUP_FEATURES: ReadonlyArray<{ key: OrgGroupFeature; label: string; help: string }> = [
  {
    key: "share_customers",
    label: "Common customers",
    help: "A customer added or edited in one shop is in every shop (same mobile number = same customer). Dues stay in each shop.",
  },
  {
    key: "share_suppliers",
    label: "Common suppliers",
    help: "A supplier added or edited in one shop is in every shop (same GSTIN, mobile, or name when it has neither). Dues stay in each shop.",
  },
  {
    key: "share_points",
    label: "Common loyalty points",
    help: "One points balance for the customer in every shop: earn in one shop, redeem in any. Points a customer already has in each shop are added together.",
  },
];

/** The SQL has not been run yet (function missing). */
export function isMissingOrgGroupSql(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  const msg = String(err.message || "");
  return /(get|save|delete)_org_group/i.test(msg) && /schema cache|does not exist|not find/i.test(msg);
}

export class OrgGroupSqlMissing extends Error {
  constructor() {
    super("Run SQL 84 (centralised settings) in Supabase first.");
  }
}

const bool = (v: unknown) => v === true;

export function toOrgGroup(raw: unknown): OrgGroup | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string") return null;
  const shops = Array.isArray(r.shops) ? (r.shops as Record<string, unknown>[]) : [];
  return {
    id: r.id,
    name: String(r.name ?? ""),
    main_organization_id: String(r.main_organization_id ?? ""),
    share_customers: bool(r.share_customers),
    share_suppliers: bool(r.share_suppliers),
    share_points: bool(r.share_points),
    shops: shops
      .filter((s) => typeof s?.id === "string")
      .map((s) => ({ id: String(s.id), name: String(s.name ?? ""), slug: String(s.slug ?? ""), is_main: bool(s.is_main) })),
  };
}

export function toOrgGroupSync(raw: unknown): OrgGroupSync {
  const r = (raw ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => Number(v) || 0;
  return { customers_copied: n(r.customers_copied), suppliers_copied: n(r.suppliers_copied), points_updated: n(r.points_updated) };
}

export async function fetchOrgGroup(db: OrgGroupDb, organizationId: string): Promise<OrgGroup | null> {
  const { data, error } = await db.rpc("get_org_group", { p_organization_id: organizationId });
  if (error) {
    if (isMissingOrgGroupSql(error)) throw new OrgGroupSqlMissing();
    throw new Error(error.message || "Could not read the shop group");
  }
  return toOrgGroup(data);
}

export type SaveOrgGroupInput = {
  organizationId: string;
  name: string;
  shopIds: string[];
} & Record<OrgGroupFeature, boolean>;

export async function saveOrgGroup(
  db: OrgGroupDb,
  input: SaveOrgGroupInput,
): Promise<{ group: OrgGroup | null; sync: OrgGroupSync }> {
  const { data, error } = await db.rpc("save_org_group", {
    p_organization_id: input.organizationId,
    p_name: input.name.trim(),
    p_shop_ids: input.shopIds.filter((id) => id !== input.organizationId),
    p_share_customers: input.share_customers,
    p_share_suppliers: input.share_suppliers,
    p_share_points: input.share_points,
  });
  if (error) {
    if (isMissingOrgGroupSql(error)) throw new OrgGroupSqlMissing();
    throw new Error(error.message || "Could not save the shop group");
  }
  return { group: toOrgGroup(data), sync: toOrgGroupSync((data as Record<string, unknown> | null)?.sync) };
}

export async function deleteOrgGroup(db: OrgGroupDb, organizationId: string): Promise<void> {
  const { error } = await db.rpc("delete_org_group", { p_organization_id: organizationId });
  if (error) {
    if (isMissingOrgGroupSql(error)) throw new OrgGroupSqlMissing();
    throw new Error(error.message || "Could not delete the shop group");
  }
}

/** Features switched on now that were off before (they merge data: confirm first). */
export function newlyOnFeatures(
  before: Pick<OrgGroup, OrgGroupFeature> | null,
  after: Record<OrgGroupFeature, boolean>,
): OrgGroupFeature[] {
  return ORG_GROUP_FEATURES.map((f) => f.key).filter((k) => after[k] && !(before?.[k] ?? false));
}

/** One line for the toast after saving. */
export function describeOrgGroupSync(sync: OrgGroupSync): string {
  const parts: string[] = [];
  if (sync.customers_copied) parts.push(`${sync.customers_copied} customer${sync.customers_copied === 1 ? "" : "s"} copied`);
  if (sync.suppliers_copied) parts.push(`${sync.suppliers_copied} supplier${sync.suppliers_copied === 1 ? "" : "s"} copied`);
  if (sync.points_updated) parts.push(`points joined for ${sync.points_updated} customer record${sync.points_updated === 1 ? "" : "s"}`);
  return parts.length ? parts.join(", ") : "Nothing to copy";
}
