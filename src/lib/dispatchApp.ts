import type { DispatchDetails } from "@/lib/data/saleDispatchDetails";
import type { DispatchOrderRow } from "@/lib/data/saleOrderDispatch";
import { compareSizes } from "@/utils/sizeSort";

/**
 * Dispatch app (Dec 2026, SQL 201): the phone app of the staff who pack and dispatch orders,
 * at /{shop}/dispatch-app (login /{shop}/dispatch-app-login). Access is the "Dispatch App Access"
 * switch in Employee Master (employees.dispatch_app_access). Every save goes through the
 * database function dispatch_app_save, because a staff login may not update sale orders or
 * other people's bills directly.
 */

export const SQL201_HINT = "Run SQL 201 (Dispatch app) in the database to use this.";

type DbError = { code?: string; message?: string } | null | undefined;

/** True when the error says SQL 201 is not run yet (new columns or the save function missing). */
export function isMissingDispatchAppSql(e: unknown): boolean {
  const err = e as DbError;
  if (!err) return false;
  const msg = err.message || "";
  if (/dispatch_app_save|dispatch_app_allowed/i.test(msg) && (err.code === "PGRST202" || err.code === "42883" || /could not find|does not exist|schema cache/i.test(msg))) {
    return true;
  }
  return /dispatch_app_access|dispatch_app_only/i.test(msg)
    && (err.code === "42703" || err.code === "PGRST204" || /does not exist|could not find|schema cache/i.test(msg));
}

export type DispatchAppAction = "pack" | "unpack" | "start" | "delivered" | "undo";

export type DispatchAppPackData = DispatchDetails & { packing_note?: string; packing_photos?: string[] };

type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError }>;
};

/** One step of the app, saved by the database function (it checks the login's access). */
export async function dispatchAppSave(
  client: RpcClient,
  orgId: string,
  row: Pick<DispatchOrderRow, "id" | "kind">,
  action: DispatchAppAction,
  data: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await client.rpc("dispatch_app_save", {
    p_org: orgId,
    p_kind: row.kind === "bill" ? "bill" : "order",
    p_id: row.id,
    p_action: action,
    p_data: data,
  });
  if (!error) return;
  if (isMissingDispatchAppSql(error)) throw new Error(SQL201_HINT);
  throw new Error(error.message || "Not saved");
}

// ── New order alert ────────────────────────────────────────────────────────────────────────

/** How many row ids the phone remembers as already seen. */
export const DISPATCH_SEEN_LIMIT = 1500;

const seenKey = (orgId: string, userId: string) => `dispatch-app-seen:${orgId}:${userId}`;
const unreadKey = (orgId: string, userId: string) => `dispatch-app-new:${orgId}:${userId}`;

function readIds(key: string): string[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null;
  } catch {
    return null;
  }
}

function writeIds(key: string, ids: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    /* storage full or blocked: the alert just rings again next time */
  }
}

/** Row ids this phone has already seen waiting; null = first time (nothing rings). */
export const loadDispatchSeen = (orgId: string, userId: string) => readIds(seenKey(orgId, userId));
export const saveDispatchSeen = (orgId: string, userId: string, ids: string[]) => writeIds(seenKey(orgId, userId), ids);
/** Rows still marked NEW (not opened yet). */
export const loadDispatchUnread = (orgId: string, userId: string) => readIds(unreadKey(orgId, userId)) ?? [];
export const saveDispatchUnread = (orgId: string, userId: string, ids: string[]) => writeIds(unreadKey(orgId, userId), ids);

/**
 * Which waiting (Pending) rows are new for this phone.
 * * First look (seen = null): nothing is new, everything waiting is remembered.
 * * Later: a waiting row the phone has not seen is new. A row seen once never rings again,
 *   also when it is moved back to Pending.
 */
export function diffNewDispatchRows(
  seen: readonly string[] | null,
  waitingIds: readonly string[],
): { fresh: string[]; next: string[] } {
  if (seen === null) return { fresh: [], next: [...new Set(waitingIds)].slice(0, DISPATCH_SEEN_LIMIT) };
  const known = new Set(seen);
  const fresh = [...new Set(waitingIds)].filter((id) => !known.has(id));
  // Newest first, oldest dropped past the limit.
  const next = [...fresh, ...seen].slice(0, DISPATCH_SEEN_LIMIT);
  return { fresh, next };
}

export function newDispatchAlertTitle(rows: readonly Pick<DispatchOrderRow, "order_number">[]): string {
  return rows.length === 1 ? "New order to dispatch" : `${rows.length} new orders to dispatch`;
}

export function newDispatchAlertBody(rows: readonly Pick<DispatchOrderRow, "order_number" | "customer_name" | "total_qty">[]): string {
  if (rows.length === 1) {
    const r = rows[0];
    return [r.order_number, r.customer_name, r.total_qty > 0 ? `${r.total_qty} pcs` : ""].filter(Boolean).join(" · ");
  }
  const names = rows.slice(0, 3).map((r) => r.customer_name || r.order_number).filter(Boolean).join(", ");
  return rows.length > 3 ? `${names} and ${rows.length - 3} more` : names;
}

/** Message the owner sends a staff member from Employee Master. */
export function dispatchAppInviteText(employeeName: string | null | undefined, shopName: string | null | undefined, link: string): string {
  return [
    `Hi ${employeeName || ""}, your ${shopName || ""} Dispatch app:`.replace(/\s+/g, " "),
    `1. Open this link in Chrome on your phone: ${link}`,
    "2. Log in with your mobile number and the password the owner gave you.",
    "3. Tap \"Install Dispatch app\" to get the green icon on your phone.",
    "4. New orders to pack show under Pending. Pack, start dispatch, then mark delivered.",
  ].join("\n");
}

/**
 * The salesman on an order card. A Field Sales order keeps the salesman's login, which for a
 * mobile login is "8424034844.demo@fieldsales.ezzy.shop": the card shows the mobile number only.
 */
export function dispatchSalesmanLabel(salesman: string | null | undefined): string {
  const s = String(salesman ?? "").trim();
  if (!s.includes("@")) return s;
  const local = s.split("@")[0];
  const digits = local.match(/^\+?\d{6,15}/);
  return digits ? digits[0] : local.split(".")[0] || local;
}

// ── Shop switch ──────────────────────────────────────────────────────────────────────────────

export type DispatchAppShop = {
  id: string;
  name: string;
  slug: string;
  settings?: unknown;
  is_suspended?: boolean | null;
  organization_number?: number | null;
  member_role?: string | null;
};

/**
 * The shops this login may open the Dispatch app in, in the order of the login's shop list:
 * shops where it is owner or manager (owner view), and shops where its Employee Master row has
 * "Dispatch App Access" on. Like the Field Sales app, a login of two or more such shops (one
 * owner's group, e.g. Jindal Trading + Deejay & Sons) switches shop from the header.
 */
export function dispatchAppShopChoices<T extends DispatchAppShop>(
  shops: readonly T[],
  accessShopIds: Iterable<string>,
): T[] {
  const allowed = new Set(Array.from(accessShopIds, String));
  return shops.filter(
    (s) => !s.is_suspended && (allowed.has(String(s.id)) || s.member_role === "admin" || s.member_role === "manager"),
  );
}

/** Where the Dispatch app of a shop opens. */
export function dispatchAppHomePath(slug: string): string {
  return `/${String(slug ?? "").trim()}/dispatch-app`;
}

// ── Items list of one order (Dec 2026) ─────────────────────────────────────────────────────

/** One line of the items check. Stock is the item's stock now (null = not known). */
export type DispatchLine = {
  id: string;
  product_id: string | null;
  variant_id: string | null;
  product_name: string;
  brand: string;
  color: string;
  size: string;
  qty: number;
  stock: number | null;
};

/**
 * One row to tick: lines of the same article, colour and size merged, whatever their MRP
 * (separate MRP rows of one size were listed twice). Stock adds up each different item once.
 */
export type DispatchSizeRow = { key: string; ids: string[]; color: string; size: string; qty: number; stock: number | null };

export type DispatchLineGroup = { key: string; name: string; brand: string; qty: number; lines: DispatchLine[]; rows: DispatchSizeRow[] };

const text = (v: unknown) => String(v ?? "").trim();
const byText = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });

/** Order/bill line rows (order_qty = pieces) to items-check lines, without brand and stock yet. */
export function toDispatchLines(raw: ReadonlyArray<Record<string, unknown>>): DispatchLine[] {
  return raw.map((l) => ({
    id: text(l.id),
    product_id: text(l.product_id) || null,
    variant_id: text(l.variant_id) || null,
    product_name: text(l.product_name),
    brand: "",
    color: text(l.color),
    size: text(l.size),
    qty: Number(l.order_qty) || 0,
    stock: null,
  }));
}

/**
 * Fixed order: article name, then colour, then size (7, 8, 9, 10…). Order lines saved together
 * have the same time, so the database returned them in a different order on each load and the
 * list jumped while staff scrolled and ticked.
 */
export function sortDispatchLines(lines: readonly DispatchLine[]): DispatchLine[] {
  return [...lines].sort(
    (a, b) =>
      byText(a.product_name, b.product_name) ||
      byText(a.brand, b.brand) ||
      byText(a.color, b.color) ||
      compareSizes(a.size, b.size) ||
      byText(a.id, b.id),
  );
}

/** Sorted lines under one heading per article (same name and brand). */
export function groupDispatchLines(lines: readonly DispatchLine[]): DispatchLineGroup[] {
  const out: DispatchLineGroup[] = [];
  const stockSeen = new Map<string, Set<string>>();
  for (const l of sortDispatchLines(lines)) {
    const key = `${l.product_name.toLowerCase()}|${l.brand.toLowerCase()}`;
    let g = out[out.length - 1];
    if (!g || g.key !== key) {
      g = { key, name: l.product_name, brand: l.brand, qty: 0, lines: [], rows: [] };
      out.push(g);
    }
    g.qty += l.qty;
    g.lines.push(l);
    const rowKey = `${key}|${l.color.toLowerCase()}|${l.size.toLowerCase()}`;
    let r = g.rows[g.rows.length - 1];
    if (!r || r.key !== rowKey) {
      r = { key: rowKey, ids: [], color: l.color, size: l.size, qty: 0, stock: null };
      g.rows.push(r);
      stockSeen.set(rowKey, new Set());
    }
    r.ids.push(l.id);
    r.qty += l.qty;
    const seen = stockSeen.get(rowKey)!;
    const item = l.variant_id || l.id;
    if (l.stock != null && !seen.has(item)) {
      seen.add(item);
      r.stock = (r.stock ?? 0) + l.stock;
    }
  }
  return out;
}

/** Any client with from().select().in() (the app's Supabase client, or a test double). */
type SelectInClient = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: any) => any;
};

const CHUNK = 150;

async function selectIn(client: SelectInClient, table: string, cols: string, ids: string[]): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error } = await client.from(table).select(cols).in("id", ids.slice(i, i + CHUNK));
    if (error) throw new Error(error.message || `Could not load ${table}`);
    rows.push(...((data ?? []) as Array<Record<string, unknown>>));
  }
  return rows;
}

/**
 * Adds each line's brand (Product Master) and stock now (the size's stock). When either read
 * fails the lines are kept without it, so the items check still opens.
 */
export async function addDispatchLineBrandStock(client: SelectInClient, lines: readonly DispatchLine[]): Promise<DispatchLine[]> {
  const productIds = [...new Set(lines.map((l) => l.product_id).filter((x): x is string => !!x))];
  const variantIds = [...new Set(lines.map((l) => l.variant_id).filter((x): x is string => !!x))];
  const [products, variants] = await Promise.all([
    productIds.length ? selectIn(client, "products", "id, brand", productIds).catch(() => []) : Promise.resolve([]),
    variantIds.length ? selectIn(client, "product_variants", "id, stock_qty", variantIds).catch(() => []) : Promise.resolve([]),
  ]);
  const brandOf = new Map(products.map((p) => [text(p.id), text(p.brand)]));
  const stockOf = new Map(
    variants.filter((v) => v.stock_qty != null && Number.isFinite(Number(v.stock_qty))).map((v) => [text(v.id), Number(v.stock_qty)]),
  );
  return lines.map((l) => ({
    ...l,
    brand: (l.product_id && brandOf.get(l.product_id)) || l.brand,
    stock: l.variant_id && stockOf.has(l.variant_id) ? stockOf.get(l.variant_id)! : l.stock,
  }));
}
