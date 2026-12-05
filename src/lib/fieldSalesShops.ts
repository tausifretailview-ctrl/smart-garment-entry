import { normalizeLoginMobile } from "@/lib/fieldSalesLogin";
import { shopsWithoutMovedCopies } from "@/lib/myShopLinks";
import { shopDisplayName } from "@/lib/shopShortName";

/**
 * Field Sales in a group of shops (Jindal Trading + Deejay & Sons, one owner): one salesman
 * books orders for both. His login is a member of both shops and has Field Sales access in
 * each (an Employee Master row with his login and the switch on); the app's header then lets
 * him switch shop and book the order in the shop he picked.
 */

export type FieldSalesShop = {
  id: string;
  name: string;
  slug: string;
  settings?: unknown;
  is_suspended?: boolean | null;
  organization_number?: number | null;
};

/** The shops this login may open Field Sales in, in the order of the login's shop list. */
export function fieldSalesShopChoices<T extends FieldSalesShop>(
  shops: readonly T[],
  accessShopIds: Iterable<string>,
): T[] {
  const allowed = new Set(Array.from(accessShopIds, String));
  return shopsWithoutMovedCopies(shops).filter((s) => allowed.has(String(s.id)) && !s.is_suspended);
}

/** Where the Field Sales app of a shop opens. */
export function fieldSalesHomePath(slug: string): string {
  return `/${String(slug ?? "").trim()}/salesman`;
}

export type OtherShopSalesman = {
  employeeId: string;
  employeeName: string;
  phone: string | null;
  userId: string;
  email: string;
  shopId: string;
  shopName: string;
};

/**
 * Salesman logins of the owner's other shops, to give the same login Field Sales in this shop
 * too (instead of a second login for the same man). Logins already in this shop are listed
 * in "Link User Account" and are left out here; a login used in several shops is listed once.
 */
export function otherShopSalesmanLogins(args: {
  employees: ReadonlyArray<{
    id: string;
    employee_name?: string | null;
    phone?: string | null;
    user_id?: string | null;
    organization_id?: string | null;
  }>;
  currentShopId: string | null | undefined;
  shops: readonly FieldSalesShop[];
  /** Logins the owner may see (get-users), with their emails. */
  logins: ReadonlyArray<{ id: string; email?: string | null }>;
  /** Logins already in this shop. */
  currentShopUserIds: Iterable<string>;
}): OtherShopSalesman[] {
  const emailById = new Map(args.logins.map((l) => [String(l.id), String(l.email ?? "").trim()]));
  const shopById = new Map(args.shops.map((s) => [String(s.id), s]));
  const inShop = new Set(Array.from(args.currentShopUserIds, String));
  const seen = new Set<string>();
  const out: OtherShopSalesman[] = [];
  for (const e of args.employees) {
    const userId = String(e.user_id ?? "");
    const shopId = String(e.organization_id ?? "");
    if (!userId || !shopId || shopId === String(args.currentShopId ?? "")) continue;
    if (inShop.has(userId) || seen.has(userId)) continue;
    const email = emailById.get(userId);
    const shop = shopById.get(shopId);
    if (!email || !shop) continue;
    seen.add(userId);
    out.push({
      employeeId: String(e.id),
      employeeName: String(e.employee_name ?? "").trim(),
      phone: e.phone ? String(e.phone) : null,
      userId,
      email,
      shopId,
      shopName: shopDisplayName(shop, shop.slug),
    });
  }
  return out.sort((a, b) => a.employeeName.localeCompare(b.employeeName));
}

/** The other shop's salesman with this mobile number (the same man), if there is one. */
export function otherShopSalesmanForMobile(
  list: readonly OtherShopSalesman[],
  mobile: string | null | undefined,
): OtherShopSalesman | undefined {
  const digits = normalizeLoginMobile(mobile);
  if (!digits) return undefined;
  return list.find((s) => normalizeLoginMobile(s.phone) === digits);
}
