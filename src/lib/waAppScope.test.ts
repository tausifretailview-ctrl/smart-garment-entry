import { describe, expect, it } from "vitest";
import { WA_OWNER_HOME } from "@/lib/waAppMode";
import { WA_OWNER_SLUG, waAppAccess, waAppHomePath, type WaAppAccess } from "@/lib/waApp";
import { chatAddress, ownerScope, readShops, scopeKey, shopScope, type AppShop, type ShopsOfLogin } from "./waAppScope";

const A: AppShop = { id: "a", slug: "shop-a", name: "Shop A" };
const B: AppShop = { id: "b", slug: "shop-b", name: "Shop B" };
const C: AppShop = { id: "c", slug: "shop-c", name: "Shop C" };
const owner = waAppAccess({ role: "admin", permissions: null, bulkEnabled: false });
const ids = (l: AppShop[]) => l.map((s) => s.id);
const mine = (all: boolean, rights?: Record<string, WaAppAccess>): ShopsOfLogin => ({ shops: [A, B, C], rights, all, choose: () => undefined });

describe("which shops are on the screens of the WhatsApp phone app", () => {
  it("shows the open shop alone until All shops is chosen", () => {
    const s = shopScope(mine(false, { b: owner, c: owner }), A, owner);
    expect(s).toMatchObject({ all: false, every: false, name: "Shop A", canAll: true });
    expect([ids(s.logs), ids(s.inbox), ids(s.may.logs)]).toEqual([["a"], ["a"], ["a", "b", "c"]]);
    expect(readShops(s, "logs")).toEqual(["a"]);
  });

  it("All shops takes only shops where this login has the right", () => {
    const inboxOnly = waAppAccess({ role: "user", permissions: { menu: { whatsapp_inbox: true }, mainMenu: {} } as never, bulkEnabled: false });
    const none = waAppAccess({ role: "user", permissions: null, bulkEnabled: false });
    const s = shopScope(mine(true, { b: inboxOnly, c: none }), A, owner);
    expect(s).toMatchObject({ all: true, name: "All shops" });
    expect(ids(s.logs)).toEqual(["a"]);
    expect(ids(s.inbox)).toEqual(["a", "b"]);
  });

  it("falls back to the open shop when the rights in the other shops could not be read", () => {
    const s = shopScope(mine(true), A, owner);
    expect(s).toMatchObject({ all: false, canAll: false, name: "Shop A" });
    expect(ids(s.may.logs)).toEqual(["a"]);
  });

  it("names the shop in a chat's address only while several shops are on the screen", () => {
    const all = shopScope(mine(true, { b: owner, c: owner }), A, owner);
    expect(chatAddress(all, "inbox/919812300001", "b")).toBe("inbox/919812300001?shop=shop-b");
    expect(chatAddress(shopScope(mine(false, { b: owner }), A, owner), "inbox/919812300001", "a")).toBe("inbox/919812300001");
  });
});

describe("the software owner's view", () => {
  const nothing = () => undefined;
  it("reads every shop without naming them, or the one that was picked", () => {
    const every = ownerScope([A, B, C], null, nothing);
    expect(every).toMatchObject({ all: true, every: true, name: "Every shop" });
    expect([readShops(every, "logs"), scopeKey(readShops(every, "inbox"))]).toEqual([null, "every"]);
    const one = ownerScope([A, B, C], "b", nothing);
    expect(one).toMatchObject({ all: false, every: true, name: "Shop B" });
    expect(readShops(one, "inbox")).toEqual(["b"]);
    expect(one.bulk).toEqual([]);
  });

  it("has the same address in the light file the start of the app uses", () => {
    expect(waAppHomePath(WA_OWNER_SLUG)).toBe(WA_OWNER_HOME);
  });
});
