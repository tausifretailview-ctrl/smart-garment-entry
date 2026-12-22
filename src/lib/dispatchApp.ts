import type { DispatchDetails } from "@/lib/data/saleDispatchDetails";
import type { DispatchOrderRow } from "@/lib/data/saleOrderDispatch";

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
