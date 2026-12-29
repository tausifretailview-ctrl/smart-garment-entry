// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { isWaAppMode, isWaNativeApp, leaveWaAppMode } from "./waAppMode";

afterEach(() => {
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("WhatsApp phone app mode", () => {
  it("is off in the office software", () => {
    expect(isWaAppMode()).toBe(false);
  });

  it("stays on after the start link is gone, until the shop login is chosen", () => {
    window.history.replaceState(null, "", "/?app=whatsapp");
    expect(isWaAppMode()).toBe(true);
    window.history.replaceState(null, "", "/demo/whatsapp-app-login");
    expect(isWaAppMode()).toBe(true);
    leaveWaAppMode();
    expect(isWaAppMode()).toBe(false);
  });

  it("knows its Android app from the other phone apps", () => {
    expect(isWaNativeApp("com.ezzyerp.app.whatsapp", "")).toBe(true);
    expect(isWaNativeApp("com.ezzyerp.app.leads", "")).toBe(false);
    expect(isWaNativeApp(undefined, "?app=whatsapp")).toBe(true);
    expect(isWaNativeApp(undefined, "?app=leads")).toBe(false);
  });
});
