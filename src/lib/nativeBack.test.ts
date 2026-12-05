import { describe, expect, it } from "vitest";
import {
  backHomePath,
  blockBack,
  decideNativeBack,
  EXIT_CONFIRM_MS,
  isBackBlocked,
  isHomeScreenPath,
  shopRootPath,
} from "./nativeBack";

const base = { blocked: false, routerIndex: 3, msSinceExitPrompt: Infinity };

describe("Android Back key", () => {
  it("home screens: login, the shop's root, owner Home and Menu, Field Sales Home", () => {
    for (const p of ["/auth", "/auth/reset", "/install", "/acme", "/acme/mobile-dashboard", "/acme/mobile-more", "/acme/salesman"]) {
      expect(isHomeScreenPath(p), p).toBe(true);
    }
    for (const p of ["/acme/owner-reports", "/acme/mobile-pos", "/acme/salesman/order", "/acme/pos-sales"]) {
      expect(isHomeScreenPath(p), p).toBe(false);
    }
  });

  it("on Home the first press asks, a second press within 2 s closes the app", () => {
    expect(decideNativeBack({ ...base, pathname: "/acme/mobile-dashboard" })).toBe("confirm-exit");
    expect(decideNativeBack({ ...base, pathname: "/acme/mobile-dashboard", msSinceExitPrompt: 900 })).toBe("exit");
    expect(
      decideNativeBack({ ...base, pathname: "/acme/mobile-dashboard", msSinceExitPrompt: EXIT_CONFIRM_MS + 1 }),
    ).toBe("confirm-exit");
  });

  it("inside the app goes back; on the first page of the visit goes Home instead of closing", () => {
    expect(decideNativeBack({ ...base, pathname: "/acme/owner-reports" })).toBe("back");
    expect(decideNativeBack({ ...base, pathname: "/acme/owner-reports", routerIndex: 0 })).toBe("home");
    expect(shopRootPath("/acme/owner-reports")).toBe("/acme");
    expect(shopRootPath("/")).toBe("/");
  });

  it("Field Sales pages go to Field Sales Home on the first page, and Field Sales Home offers to exit", () => {
    expect(backHomePath("/acme/salesman/customer/c1")).toBe("/acme/salesman");
    expect(backHomePath("/acme/salesman/invoice/s1")).toBe("/acme/salesman");
    expect(backHomePath("/acme/owner-reports")).toBe("/acme");
    expect(decideNativeBack({ ...base, pathname: "/acme/salesman/tasks", routerIndex: 0 })).toBe("home");
    expect(decideNativeBack({ ...base, pathname: "/acme/salesman", msSinceExitPrompt: Infinity })).toBe("confirm-exit");
  });

  it("does nothing while a bill saves, until the save releases it", () => {
    const release = blockBack();
    expect(isBackBlocked()).toBe(true);
    expect(decideNativeBack({ ...base, blocked: isBackBlocked(), pathname: "/acme/mobile-dashboard" })).toBe("none");
    release();
    release(); // a second call changes nothing
    expect(isBackBlocked()).toBe(false);
  });
});
