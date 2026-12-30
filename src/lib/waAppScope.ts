import type { WaAppAccess } from "@/lib/waApp";

/**
 * Which shops the WhatsApp phone app shows: the open shop, all shops of the login together, or
 * (software owner) every shop on Ezzy ERP. No reads here (src/components/waapp/useWaAppShops.ts).
 */

export type AppShop = { id: string; slug: string; name: string };

/** What the screens show: one shop, or all shops of the login together. */
export type WaScope = {
  /** All shops together: lines say their shop, and what belongs to one shop (linking, bulk) is away. */
  all: boolean;
  /** The software owner's view of every shop on Ezzy ERP: to read, not to answer. */
  every: boolean;
  /** Name on the switch: the shop's, or "All shops". */
  name: string;
  /** Shops to choose from. */
  choices: AppShop[];
  /** "All shops" can be chosen. */
  canAll: boolean;
  /** Shops whose messages / replies / bulk replies are on the screens now. */
  logs: AppShop[];
  inbox: AppShop[];
  bulk: AppShop[];
  /** Shops this login may read, on the screens now or not. */
  may: { logs: AppShop[]; inbox: AppShop[] };
  /** Another shop, or null = all shops; the screen (`sub`) stays the same where it can. */
  choose: (id: string | null, sub?: string) => void;
};

/** The login's shops, and what it may use in each (undefined = not known: only the open shop then). */
export type ShopsOfLogin = {
  shops: AppShop[];
  rights: Record<string, WaAppAccess> | undefined;
  /** "All shops" was chosen, here or the last time. */
  all: boolean;
  choose: WaScope["choose"];
};

/** The scope of the shop's own app: the open shop, or all shops of this login that it may read. */
export function shopScope(shops: ShopsOfLogin, open: AppShop, access: WaAppAccess): WaScope {
  const may = (what: "logs" | "inbox" | "bulk") => shops.shops.filter((s) => (s.id === open.id ? access[what] : shops.rights?.[s.id]?.[what]));
  const logs = may("logs");
  const inbox = may("inbox");
  const canAll = logs.length > 1 || inbox.length > 1;
  const all = shops.all && canAll;
  const one = (list: AppShop[]) => (all ? list : list.filter((s) => s.id === open.id));
  return {
    all,
    every: false,
    name: all ? "All shops" : open.name,
    choices: shops.shops.map((s) => (s.id === open.id ? open : s)),
    canAll,
    logs: one(logs),
    inbox: one(inbox),
    bulk: one(may("bulk")),
    may: { logs, inbox },
    choose: shops.choose,
  };
}

/** The software owner's view: every shop on Ezzy ERP, or one picked from them. */
export function ownerScope(shops: AppShop[], picked: string | null, choose: WaScope["choose"]): WaScope {
  const one = shops.find((s) => s.id === picked);
  const shown = one ? [one] : shops;
  return { all: !one, every: true, name: one?.name ?? "Every shop", choices: shops, canAll: true, logs: shown, inbox: shown, bulk: [], may: { logs: shops, inbox: shops }, choose };
}

/** Which rows to read: null = no shop named, for the software owner's view of all. */
export const readShops = (scope: WaScope, what: "logs" | "inbox"): string[] | null => (scope.every && scope.all ? null : scope[what].map((s) => s.id));
export const scopeKey = (ids: readonly string[] | null) => ids?.join(",") ?? "every";

/** Address of a chat: with several shops on the screen it also names the shop. */
export function chatAddress(scope: WaScope, to: string, shopId: string): string {
  const shop = scope.all ? scope.choices.find((s) => s.id === shopId) : undefined;
  return shop ? `${to}?shop=${encodeURIComponent(shop.slug)}` : to;
}
