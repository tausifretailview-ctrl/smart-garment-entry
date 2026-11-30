/**
 * "Shop #12 · /patel-rchoice-prcamen": tells shops with the same name apart (Patel R Choice,
 * Nov 2026: two shops both named "PATEL RCHOICE PRCAMEN"; staff added in one could not sign in
 * at the other's login page). Shown in the bottom bar and the shop switchers.
 */
export type ShopIdentity = { slug?: string | null; organization_number?: number | null };

export function shopIdentityLabel(org: ShopIdentity | null | undefined): string {
  if (!org) return "";
  const n = Number(org.organization_number);
  const parts: string[] = [];
  if (Number.isFinite(n) && n > 0) parts.push(`Shop #${n}`);
  const slug = String(org.slug ?? "").trim();
  if (slug) parts.push(`/${slug}`);
  return parts.join(" · ");
}
