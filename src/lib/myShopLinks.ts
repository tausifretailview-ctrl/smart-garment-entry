/**
 * Which shops a login belongs to, and their login links.
 *
 * Patel R Choice (Nov 2026): shops were added again from Settings → Organizations with the same
 * names. Each became a second, empty shop whose link ends in "-1". Managers added there were told
 * "not a member" / "Access denied" at the original shop's link, with no hint of where they belong.
 * The messages now list this login's shops and links, and the add-shop dialog warns first.
 */
import { isValidOrgSlug, normalizeOrgSlug } from "@/lib/orgSlug";

export type MyShop = { name: string; slug: string; organization_number: number | null };

type DbError = { message?: string } | null;
type MembershipsQuery = {
  select: (cols: string) => { eq: (c: string, v: string) => PromiseLike<{ data: unknown; error: DbError }> };
};
export type MyShopsDb = { from: (t: string) => MembershipsQuery };

export function toMyShops(rows: unknown): MyShop[] {
  const out: MyShop[] = [];
  const seen = new Set<string>();
  for (const r of Array.isArray(rows) ? rows : []) {
    const o = (r as { organizations?: unknown })?.organizations as Record<string, unknown> | null | undefined;
    const slug = typeof o?.slug === "string" ? o.slug : "";
    if (!slug || seen.has(slug) || o?.is_suspended === true) continue;
    seen.add(slug);
    const n = Number(o?.organization_number);
    out.push({ name: String(o?.name ?? slug), slug, organization_number: Number.isFinite(n) && n > 0 ? n : null });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** The shops this login is a member of (empty when it cannot be read). */
export async function fetchMyShops(db: MyShopsDb, userId: string): Promise<MyShop[]> {
  try {
    const { data, error } = await db
      .from("organization_members")
      .select("organizations (name, slug, organization_number, is_suspended)")
      .eq("user_id", userId);
    if (error) return [];
    return toMyShops(data);
  } catch {
    return [];
  }
}

/** "PATEL RCHOICE PRCAMEN (Shop #12) → app.inventoryshop.in/patel-rchoice-prcamen-1" */
export function myShopLine(shop: MyShop, host: string): string {
  const num = shop.organization_number ? ` (Shop #${shop.organization_number})` : "";
  return `${shop.name}${num} → ${host}/${shop.slug}`;
}

/** Message for a login opened at a shop it is not a member of. */
export function notMemberOfShopMessage(shops: readonly MyShop[], host: string): string {
  if (shops.length === 0) {
    return "This login is not a member of this shop, or of any shop. Ask the shop's admin to add it (Settings → Organizations → Members).";
  }
  const lines = shops.slice(0, 6).map((s) => myShopLine(s, host));
  const more = shops.length > 6 ? `\n…and ${shops.length - 6} more` : "";
  return `This login is not a member of this shop. Sign in at ${shops.length === 1 ? "its shop" : "one of its shops"}:\n${lines.join("\n")}${more}`;
}

/** Same rule as create_organization: name → link (lower case, spaces → "-", other symbols dropped). */
export function shopNameToSlug(name: string): string {
  return name
    .trim()
    .replace(/[^a-zA-Z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .toLowerCase();
}

/**
 * A shop that was replaced by another one keeps `settings.moved_to_slug` (set by SQL): its old
 * link then opens the present shop's login instead. Returns that link's code, or null.
 *
 * Patel R Choice (Nov 2026): the old copies were suspended, but the browser kept offering their
 * links (the shorter address), and staff signing in there were refused.
 */
export function movedToShopSlug(settings: unknown, currentSlug?: string | null): string | null {
  const raw = settings && typeof settings === "object" ? (settings as Record<string, unknown>).moved_to_slug : null;
  if (typeof raw !== "string") return null;
  const target = normalizeOrgSlug(raw);
  if (!isValidOrgSlug(target) || target === normalizeOrgSlug(currentSlug)) return null;
  return target;
}

type PublicInfoDb = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError }> };

/**
 * The link a shop moved to (null: not moved, or it cannot be read).
 *
 * Asked from get_org_moved_to_slug (its own small function): the public login info passes only a
 * fixed list of settings on, so "moved_to_slug" did not reach the login page. A database without
 * that function falls back to the login info.
 */
export async function fetchMovedToShopSlug(db: PublicInfoDb, slug: string): Promise<string | null> {
  try {
    const moved = await db.rpc("get_org_moved_to_slug", { p_slug: slug });
    if (!moved.error) {
      const target = normalizeOrgSlug(typeof moved.data === "string" ? moved.data : "");
      return isValidOrgSlug(target) && target !== normalizeOrgSlug(slug) ? target : null;
    }
    const { data, error } = await db.rpc("get_org_public_info", { p_slug: slug });
    if (error || !data) return null;
    return movedToShopSlug((data as { settings?: unknown }).settings, slug);
  } catch {
    return null;
  }
}

/**
 * The shops to offer in a shop switcher: a suspended old copy whose present shop is also in the
 * list is left out (choosing it only led to the "suspended" screen).
 */
export function shopsWithoutMovedCopies<T extends { slug: string; settings?: unknown; is_suspended?: boolean | null }>(
  shops: readonly T[],
): T[] {
  const slugs = new Set(shops.map((s) => normalizeOrgSlug(s.slug)));
  return shops.filter((s) => {
    if (!s.is_suspended) return true;
    const target = movedToShopSlug(s.settings, s.slug);
    return !(target && slugs.has(target));
  });
}
