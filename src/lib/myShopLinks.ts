/**
 * Which shops a login belongs to, and their login links.
 *
 * Patel R Choice (Nov 2026): shops were added again from Settings → Organizations with the same
 * names. Each became a second, empty shop whose link ends in "-1". Managers added there were told
 * "not a member" / "Access denied" at the original shop's link, with no hint of where they belong.
 * The messages now list this login's shops and links, and the add-shop dialog warns first.
 */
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
