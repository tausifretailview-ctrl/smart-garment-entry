/**
 * Menu red badges clear once the user opens the page (Dec 2026, "after check, remove red").
 * What this user has seen is kept per shop and login on this browser (localStorage), and other
 * browser tabs follow through the storage event. Two kinds of badge:
 *
 * * time badges (Website, WhatsApp): only items that came in after the last visit count;
 * * list badges (Dispatch, Account Tally, Planner): the ids on screen at the last visit are
 *   seen; a new id (a new pending order, a new day not closed) shows the badge again.
 *   `perDay` lists (Planner) are seen for today only, so work still pending reminds again
 *   the next day.
 */

export type MenuBadgeKind = "website" | "whatsapp" | "dispatch" | "tally" | "planner";

export const MENU_BADGE_SEEN_EVENT = "ezzy:menu-badge-seen";
const PREFIX = "menuBadgeSeen:";
/** Most ids kept for one list badge (pending lists are short; this only bounds storage). */
const MAX_IDS = 2000;

export type MenuBadgeSeen = { at: string | null; ids: string[]; day: string | null };

const key = (kind: MenuBadgeKind, orgId: string, userId: string) => `${PREFIX}${kind}:${orgId}:${userId}`;

export function isMenuBadgeSeenKey(k: string | null): boolean {
  return !!k && k.startsWith(PREFIX);
}

export function readMenuBadgeSeen(kind: MenuBadgeKind, orgId: string, userId: string): MenuBadgeSeen {
  try {
    const raw = localStorage.getItem(key(kind, orgId, userId));
    if (raw) {
      const v = JSON.parse(raw) as Partial<MenuBadgeSeen>;
      return {
        at: typeof v.at === "string" && !Number.isNaN(Date.parse(v.at)) ? v.at : null,
        ids: Array.isArray(v.ids) ? v.ids.filter((x): x is string => typeof x === "string") : [],
        day: typeof v.day === "string" ? v.day : null,
      };
    }
  } catch {
    /* blocked storage or bad JSON: nothing seen */
  }
  return { at: null, ids: [], day: null };
}

function write(kind: MenuBadgeKind, orgId: string, userId: string, value: MenuBadgeSeen): void {
  try {
    localStorage.setItem(key(kind, orgId, userId), JSON.stringify(value));
  } catch {
    /* private window: the badge clears only while this page stays open */
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(MENU_BADGE_SEEN_EVENT, { detail: { kind, orgId, userId } }));
  }
}

/** Time badge: everything up to `now` is seen. */
export function markMenuBadgeSeenAt(kind: MenuBadgeKind, orgId: string, userId: string, now = new Date()): void {
  const prev = readMenuBadgeSeen(kind, orgId, userId);
  write(kind, orgId, userId, { ...prev, at: now.toISOString() });
}

/** List badge: the ids on the list now are seen (for `day` only, when given). */
export function markMenuBadgeSeenIds(
  kind: MenuBadgeKind,
  orgId: string,
  userId: string,
  ids: readonly string[],
  day: string | null = null,
): void {
  const prev = readMenuBadgeSeen(kind, orgId, userId);
  // Only ids still on the list matter, so the seen list is the list now.
  write(kind, orgId, userId, { ...prev, ids: [...new Set(ids)].slice(0, MAX_IDS), day });
}

/** How many of `ids` this user has not seen yet. */
export function unseenCount(ids: readonly string[] | undefined, seen: MenuBadgeSeen, day: string | null = null): number {
  if (!ids?.length) return 0;
  if (day && seen.day !== day) return ids.length;
  const s = new Set(seen.ids);
  return ids.filter((id) => !s.has(id)).length;
}

/** Path → badge it clears when that page is opened. */
export function menuBadgeForPath(path: string): MenuBadgeKind | null {
  const p = path.replace(/\/+$/, "");
  if (p === "/website" || p.startsWith("/website/")) return "website";
  if (p === "/whatsapp-inbox") return "whatsapp";
  if (p === "/dispatch" || p === "/delivery-dashboard") return "dispatch";
  if (p === "/account-tally") return "tally";
  if (p === "/planner") return "planner";
  return null;
}

/** The page path after the shop's slug: "/shop-1/website" → "/website". */
export function pathAfterOrgSlug(pathname: string, orgSlug: string | null | undefined): string {
  const parts = pathname.split("/").filter(Boolean);
  if (orgSlug && parts[0] === orgSlug) parts.shift();
  return `/${parts.join("/")}`;
}
