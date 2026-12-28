/**
 * "Shop: This shop / All shops / <one shop>" on dashboards (Patel R Choice, Dec 2026): an owner
 * who is admin in several shops (separate organizations, get_sibling_shops) sees the figures of
 * the shops picked, added up. Same idea as WhatsApp Logs' shop filter.
 *
 * Read only; no SQL: the owner is a member of every shop, so each shop's own dashboard functions
 * already answer for it. Bills of another shop are shown, never changed, from here.
 */
import { resolveDcVisibilityMode, shouldHideDc } from "@/lib/dcVisibility";
import type { NetProfitKpis } from "@/utils/netProfitKpis";

/** "this" (default), "all", or one shop's organization id. */
export type ShopScope = string;
export const THIS_SHOP: ShopScope = "this";
export const ALL_SHOPS: ShopScope = "all";

/** The shops a scope covers; the current shop alone unless the login has several shops. */
export function scopeShopIds(
  scope: ShopScope,
  currentId: string | null | undefined,
  groupShopIds: ReadonlyArray<string>,
): string[] {
  if (!currentId) return [];
  if (groupShopIds.length < 2 || scope === THIS_SHOP) return [currentId];
  if (scope === ALL_SHOPS) return [...groupShopIds];
  return groupShopIds.includes(scope) ? [scope] : [currentId];
}

/** Part of a query key: null for this shop alone (keys stay as they were), else the shops. */
export function shopScopeKey(currentId: string | null | undefined, ids: ReadonlyArray<string>): string | null {
  if (!currentId || ids.length === 0) return null;
  if (ids.length === 1 && ids[0] === currentId) return null;
  return ids.join(",");
}

const asNumber = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};

/**
 * Shops' figures added up: every field that is a number in a row is summed; anything else is
 * taken from the first row that has it. Rows that are null (a shop with nothing) are skipped.
 */
export function sumShopFigures<T extends object>(rows: ReadonlyArray<T | null | undefined>): T | null {
  const present = rows.filter((r): r is T => r != null);
  if (present.length === 0) return null;
  const out: Record<string, unknown> = {};
  for (const row of present) {
    for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
      const n = asNumber(v);
      const prev = out[k];
      if (n !== null && (prev === undefined || typeof prev === "number")) {
        out[k] = ((prev as number | undefined) ?? 0) + n;
      } else if (prev === undefined) {
        out[k] = v;
      }
    }
  }
  return out as T;
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 10000) / 100 : 0);

/** Gross profit of several shops: amounts added, margins worked out again from the totals. */
export function sumNetProfitKpis(rows: ReadonlyArray<NetProfitKpis | null | undefined>): NetProfitKpis | null {
  const present = rows.filter((r): r is NetProfitKpis => r != null);
  const sum = sumShopFigures(present);
  if (!sum) return null;
  return {
    ...sum,
    // The S/R Adjusted fields count only when every shop's database returns them.
    sr_adjusted: present.every((r) => r.sr_adjusted),
    margin_percent: pct(sum.gross_profit, sum.net_sales),
    margin_after_sr: pct(sum.gross_profit_after_sr, sum.net_sales_after_sr),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- generated types lack these columns
type Db = { from: (t: string) => any };

/**
 * Whether each shop leaves DC (No GST) bills out. The current shop follows this screen's state
 * (its saved mode, or Ctrl+Shift+H); every other shop follows its own saved mode, read through
 * the shared settings cache (`getOrgSettingsRow`). A shop whose settings can't be read shows DC.
 */
export async function fetchShopsHideDc(
  readSettings: (orgId: string) => Promise<{ purchase_settings?: unknown } | null | undefined>,
  ids: ReadonlyArray<string>,
  currentId: string,
  currentHideDc: boolean,
): Promise<Map<string, boolean>> {
  const out = new Map<string, boolean>([[currentId, currentHideDc]]);
  const others = ids.filter((id) => id !== currentId);
  const modes = await Promise.all(
    others.map((id) =>
      readSettings(id).then(
        (row) => shouldHideDc(resolveDcVisibilityMode((row?.purchase_settings ?? null) as never), false),
        () => false,
      ),
    ),
  );
  others.forEach((id, i) => out.set(id, modes[i]));
  return out;
}

/** A shop younger than this with no bills is a new shop, not a head office. */
export const NEW_SHOP_DAYS = 30;

/**
 * The login's shop has no sale bills and no purchase bills of its own (deleted ones aside): the owner's head-office
 * account (Patel R Choice "ADMIN", Dec 2026), whose own figures are always ₹0. Its dashboards open
 * on "All shops". A shop made in the last NEW_SHOP_DAYS days is just new (JOCKEY SV ROAD, 28 Dec
 * 2026: its Purchase dashboard opened on the other shop's bills), so it opens on itself. On an
 * error the answer is false, so the screen opens on this shop as before.
 */
export async function shopHasNoBills(db: Db, orgId: string, now: Date = new Date()): Promise<boolean> {
  try {
    const [sales, purchases, org] = await Promise.all([
      db.from("sales").select("id").eq("organization_id", orgId).is("deleted_at", null).limit(1),
      db.from("purchase_bills").select("id").eq("organization_id", orgId).is("deleted_at", null).limit(1),
      db.from("organizations").select("created_at").eq("id", orgId).maybeSingle(),
    ]);
    if (sales.error || purchases.error || org.error) return false;
    const created = Date.parse(String((org.data as { created_at?: string } | null)?.created_at ?? ""));
    if (!Number.isFinite(created) || now.getTime() - created < NEW_SHOP_DAYS * 86_400_000) return false;
    return (sales.data ?? []).length === 0 && (purchases.data ?? []).length === 0;
  } catch {
    return false;
  }
}

/** The scope a screen opens on: the choice saved on this computer, else all shops for a head office. */
export function defaultShopScope(saved: ShopScope | null, headOffice: boolean): ShopScope {
  return saved || (headOffice ? ALL_SHOPS : THIS_SHOP);
}

export type ShopListPage<Row, Summary> = { rows: Row[]; totalCount: number; summary: Summary | null };

/**
 * Page `page` of several shops' bill lists, merged in one order. Each shop is asked for its first
 * `page × pageSize` rows (its own order), so the merged page is exact. Rows carry the shop's
 * `organization_id`; totals are each shop's added up by the caller (`summaries`).
 */
export async function fetchMergedShopPage<Row extends object, Summary>(
  shopIds: ReadonlyArray<string>,
  page: number,
  pageSize: number,
  fetchShop: (orgId: string, limit: number) => Promise<ShopListPage<Row, Summary>>,
  compare: (a: Row, b: Row) => number,
): Promise<{ rows: Array<Row & { organization_id: string }>; totalCount: number; summaries: Summary[] }> {
  const limit = Math.max(1, page) * pageSize;
  const pages = await Promise.all(shopIds.map((id) => fetchShop(id, limit).then((p) => ({ id, p }))));
  const merged = pages
    .flatMap(({ id, p }) => p.rows.map((r) => ({ ...r, organization_id: id })))
    .sort(compare);
  const start = (Math.max(1, page) - 1) * pageSize;
  return {
    rows: merged.slice(start, start + pageSize),
    totalCount: pages.reduce((n, { p }) => n + (Number(p.totalCount) || 0), 0),
    summaries: pages.map(({ p }) => p.summary).filter((s): s is Summary => s != null),
  };
}

/** Newest (or oldest) first by a timestamp field; ties by id, so pages never overlap. */
export function byTimeThenId<Row extends { id: string }>(time: (r: Row) => string | null | undefined, asc: boolean) {
  return (a: Row, b: Row): number => {
    const ta = new Date(time(a) || 0).getTime();
    const tb = new Date(time(b) || 0).getTime();
    if (ta !== tb) return asc ? ta - tb : tb - ta;
    return String(a.id).localeCompare(String(b.id));
  };
}
