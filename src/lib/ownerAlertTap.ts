const SALE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Old owner-alerts bundles sent these for cashier, day-end and test alerts. */
const REPORT_ROUTES = new Set(["/pos-dashboard", "/daily-cashier-report"]);

/**
 * Screen a tapped owner alert opens: a bill alert opens just that bill, cashier and
 * day-end alerts open the colour day report. Older owner-alerts bundles sent
 * "/pos-dashboard", so the mapping is done here and works without a redeploy.
 */
export function ownerAlertTapPath(data: unknown): string | null {
  const d = (data ?? {}) as { route?: unknown; sale_id?: unknown };
  const saleId = typeof d.sale_id === "string" ? d.sale_id : "";
  if (SALE_ID.test(saleId)) return `/owner-alert/bill/${saleId}`;
  const route = typeof d.route === "string" ? d.route : "";
  if (!route.startsWith("/") || route.startsWith("//")) return null;
  if (REPORT_ROUTES.has(route)) return "/owner-alert/report";
  return route;
}

/** Sender's user id when the tapped push is an in-shop chat message (owner-alerts "chat"), else null. */
export function chatTapUserId(data: unknown): string | null {
  const d = (data ?? {}) as { kind?: unknown; chat_user_id?: unknown };
  if (d.kind !== "team_chat" || typeof d.chat_user_id !== "string") return null;
  return SALE_ID.test(d.chat_user_id) ? d.chat_user_id : null;
}

/**
 * Shop a tapped alert belongs to. owner-alerts sends `org_id` since Dec 2026; an alert from an
 * older bundle has none and opens in the shop that is open, as before.
 */
export function alertTapOrgId(data: unknown): string | null {
  const id = ((data ?? {}) as { org_id?: unknown }).org_id;
  return typeof id === "string" && SALE_ID.test(id) ? id.toLowerCase() : null;
}

export type AlertTapShop = { id: string; slug: string };
export type AlertTapPlace<S extends AlertTapShop> =
  /** The alert is of the shop that is open (or names no shop). */
  | { kind: "here" }
  /** The alert is of another shop of this login: switch to it first. */
  | { kind: "switch"; shop: S }
  /** The login's shops are not loaded yet. */
  | { kind: "wait" }
  /** A shop this login cannot open. */
  | { kind: "no-access" };

/**
 * Where a tapped alert opens. An owner of several shops gets every shop's alerts on one phone:
 * a bill alert of shop B opened inside shop A found no bill.
 */
export function alertTapPlace<S extends AlertTapShop>(
  alertOrgId: string | null,
  currentOrgId: string | undefined,
  shops: readonly S[],
  shopsLoaded: boolean,
): AlertTapPlace<S> {
  if (!alertOrgId || alertOrgId === currentOrgId?.toLowerCase()) return { kind: "here" };
  const shop = shops.find((s) => s.id.toLowerCase() === alertOrgId && !!s.slug);
  if (shop) return { kind: "switch", shop };
  return shopsLoaded ? { kind: "no-access" } : { kind: "wait" };
}
