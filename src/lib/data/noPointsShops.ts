/**
 * Centralised settings → "Shops that give no points" (Patel R Choice, Dec 2026: six shops share
 * one points balance, two of them must not add to it).
 *
 * A ticked shop's bills earn no points; its customers can still use their points there. The
 * choice is the shop's own sale_settings.shop_earns_no_points, which the one earn rule
 * (pointsForBillAmount) reads, so billing needs no extra read. It is never copied between shops
 * (SALE_KEYS_KEPT_PER_SHOP). Written through the shared settings reader / writer: the login must
 * be admin of that shop, like "Copy settings to other shops". No SQL needed.
 */
export type NoPointsShop = { id: string; name: string };

export type ShopPointsState = NoPointsShop & {
  /** The shop's points scheme is switched on. */
  pointsOn: boolean;
  /** The shop's bills earn no points. */
  noPoints: boolean;
  /** The shop's settings could not be read (this login is not a member there). */
  unreadable: boolean;
};

export type NoPointsStore = {
  read: (organizationId: string) => Promise<{ sale_settings?: unknown } | null>;
  /** Merge keys into the shop's sale_settings. Throws when not saved. */
  merge: (organizationId: string, patch: Record<string, unknown>) => Promise<void>;
};

const saleSettingsOf = (row: { sale_settings?: unknown } | null): Record<string, unknown> =>
  row?.sale_settings && typeof row.sale_settings === "object" && !Array.isArray(row.sale_settings)
    ? (row.sale_settings as Record<string, unknown>)
    : {};

/** Each shop's points switch and its "gives no points" choice, in the order given. */
export async function fetchShopPointsStates(
  read: NoPointsStore["read"],
  shops: ReadonlyArray<NoPointsShop>,
): Promise<ShopPointsState[]> {
  return Promise.all(
    shops.map(async (shop) => {
      try {
        const sale = saleSettingsOf(await read(shop.id));
        return {
          ...shop,
          pointsOn: sale.enable_points_system === true,
          noPoints: sale.shop_earns_no_points === true,
          unreadable: false,
        };
      } catch {
        return { ...shop, pointsOn: false, noPoints: false, unreadable: true };
      }
    }),
  );
}

/** Tick or untick one shop. */
export function setShopEarnsNoPoints(merge: NoPointsStore["merge"], organizationId: string, noPoints: boolean): Promise<void> {
  return merge(organizationId, { shop_earns_no_points: noPoints });
}

/** "PRCW and PRCM give no points" / "Every shop gives points". */
export function describeNoPointsShops(states: ReadonlyArray<ShopPointsState>): string {
  const names = states.filter((s) => s.noPoints).map((s) => s.name);
  if (names.length === 0) return "Every shop gives points.";
  if (names.length === 1) return `${names[0]} gives no points.`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} give no points.`;
}
