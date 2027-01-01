import { describe, expect, it } from "vitest";
import { isOptInMenuOn, isOptInMenuShown, optInMenusForUser, withOptInMenu } from "./optInMenus";

describe("opt-in main menus (Dispatch, Delivery Status)", () => {
  it("is off for an admin with no rights row until the shop settings tick it", () => {
    expect(isOptInMenuOn("dispatch", null, {}, "u1")).toBe(false);
    const settings = withOptInMenu({ theme: "x" }, "u1", "dispatch", true);
    expect(settings.theme).toBe("x");
    expect(isOptInMenuOn("dispatch", null, settings, "u1")).toBe(true);
    expect(isOptInMenuOn("delivery", null, settings, "u1")).toBe(false);
    expect(isOptInMenuOn("dispatch", null, settings, "u2")).toBe(false);
  });

  it("follows the saved main menu tick for a login with rights", () => {
    expect(isOptInMenuOn("delivery", { mainMenu: { sales: true } }, {}, "u1")).toBe(false);
    expect(isOptInMenuOn("delivery", { mainMenu: { delivery: true } }, {}, "u1")).toBe(true);
    // Shop-settings ticks are only for logins without saved rights.
    const settings = withOptInMenu({}, "u1", "dispatch", true);
    expect(isOptInMenuOn("dispatch", { mainMenu: {} }, settings, "u1")).toBe(false);
  });

  it("keeps other logins' ticks when one changes", () => {
    const a = withOptInMenu({}, "u1", "dispatch", true);
    const b = withOptInMenu(a, "u2", "delivery", true);
    const c = withOptInMenu(b, "u1", "delivery", true);
    expect(optInMenusForUser(c, "u1")).toEqual({ dispatch: true, delivery: true });
    expect(optInMenusForUser(c, "u2")).toEqual({ delivery: true });
  });
});

describe("isOptInMenuShown", () => {
  it("hides Delivery Status for a login that has Dispatch", () => {
    const rights = { mainMenu: { dispatch: true, delivery: true } };
    expect(isOptInMenuShown("delivery", rights, {}, "u1")).toBe(false);
    expect(isOptInMenuShown("dispatch", rights, {}, "u1")).toBe(true);
  });
  it("keeps Delivery Status for a login without Dispatch", () => {
    expect(isOptInMenuShown("delivery", { mainMenu: { delivery: true } }, {}, "u1")).toBe(true);
  });
  it("applies to the owner's ticks in shop settings too", () => {
    const settings = { opt_in_menus_by_user: { u1: { dispatch: true, delivery: true } } };
    expect(isOptInMenuShown("delivery", null, settings, "u1")).toBe(false);
  });
});

describe("owner Cancel Invoice switch in shop settings", () => {
  it("is kept beside the owner's menu ticks without touching them", () => {
    const settings = withOptInMenu({ opt_in_menus_by_user: { u1: { dispatch: true } } }, "u1", "cancel_invoice_dashboard", true);
    expect(optInMenusForUser(settings, "u1")).toEqual({ dispatch: true, cancel_invoice_dashboard: true });
    expect(isOptInMenuOn("dispatch", null, settings, "u1")).toBe(true);
    expect(optInMenusForUser(settings, "u2")).toEqual({});
  });
});
