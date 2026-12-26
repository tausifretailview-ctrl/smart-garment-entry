import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLEAN_GROUPS,
  CLEAN_TILES,
  allowedCleanTiles,
  chosenCleanTiles,
  defaultCleanTileChoice,
  isCleanDashboardEnabled,
  isCleanDashboardShown,
  isPhoneForCleanDashboard,
  isCleanOverviewHidden,
} from "./cleanDashboard";
import { getMenuPermissionForPath } from "./menuPermissions";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("Clean Dashboard (home board of chosen buttons)", () => {
  it("is off unless switched on in Settings", () => {
    expect(isCleanDashboardEnabled(undefined)).toBe(false);
    expect(isCleanDashboardEnabled({ wholesale_dashboard: true })).toBe(false);
    expect(isCleanDashboardEnabled({ clean_dashboard: true })).toBe(true);
  });

  it("every button is one page with a user right and a known column", () => {
    expect(new Set(CLEAN_TILES.map((t) => t.path)).size).toBe(CLEAN_TILES.length);
    for (const t of CLEAN_TILES) {
      expect(t.right ?? getMenuPermissionForPath(t.path), t.path).toBeTruthy();
      expect(CLEAN_GROUPS, t.path).toContain(t.group);
    }
  });

  it("rights decide which buttons a login can have", () => {
    const some = allowedCleanTiles((id) => id === "sales_invoice" || id === "gst_reports", false);
    expect(some.map((t) => t.path)).toEqual(["sales-invoice", "dialog:quick-sale", "gst-reports"]);
    expect(allowedCleanTiles(() => false, true)).toHaveLength(CLEAN_TILES.length);
  });

  it("has the top-bar shortcut windows as buttons (Quick Stock, Size wise Stock, Quick Sale)", () => {
    const byDialog = Object.fromEntries(CLEAN_TILES.filter((t) => t.dialog).map((t) => [t.dialog, t]));
    expect(Object.keys(byDialog).sort()).toEqual(["quickSale", "quickStock", "sizeStock"]);
    expect(byDialog.sizeStock.label).toBe("Size wise Stock");
    const stockOnly = allowedCleanTiles((id) => id === "stock_report", false).map((t) => t.path);
    expect(stockOnly).toEqual(expect.arrayContaining(["dialog:quick-stock", "dialog:size-stock"]));
    expect(stockOnly).not.toContain("dialog:quick-sale");
    expect(read("src/components/dashboard/CleanDashboard.tsx")).toMatch(/SizeStockDialog[\s\S]*FloatingStockReport[\s\S]*FloatingSaleReport/);
  });

  it("shows the default buttons until the shop chooses, then only the chosen ones", () => {
    const defaults = chosenCleanTiles(CLEAN_TILES, null).map((t) => t.path);
    expect(defaults).toContain("sales-invoice");
    expect(defaults).not.toContain("pos-sales");
    expect(chosenCleanTiles(CLEAN_TILES, defaultCleanTileChoice()).map((t) => t.path)).toEqual(defaults);
    const choice = { ...defaultCleanTileChoice(), "sales-invoice": false, "pos-sales": true };
    const chosen = chosenCleanTiles(CLEAN_TILES, choice).map((t) => t.path);
    expect(chosen).not.toContain("sales-invoice");
    expect(chosen).toContain("pos-sales");
    // A button added to the app later keeps its default for a shop with an older saved choice.
    expect(chosenCleanTiles(CLEAN_TILES, { "pos-sales": true }).map((t) => t.path)).toContain("purchase-entry");
  });

  it("home, the header and Settings are wired", () => {
    expect(read("src/pages/Index.tsx")).toContain("cleanOn ? <CleanDashboard /> : <WholesaleLauncher />");
    const header = read("src/components/Header.tsx");
    expect(header).toContain("{!cleanDashboard && (");
    const settings = read("src/pages/Settings.tsx");
    expect(settings).toContain('id="clean_dashboard"');
    expect(settings).toContain("checked={settings.sale_settings?.clean_dashboard === true}");
  });
});

describe("isCleanOverviewHidden", () => {
  it("is off unless Clean Dashboard and the switch are both on", () => {
    expect(isCleanOverviewHidden(null)).toBe(false);
    expect(isCleanOverviewHidden({ clean_dashboard_hide_overview: true })).toBe(false);
    expect(isCleanOverviewHidden({ clean_dashboard: true })).toBe(false);
    expect(isCleanOverviewHidden({ clean_dashboard: true, clean_dashboard_hide_overview: true })).toBe(true);
  });
});

describe("Clean Dashboard not on phones", () => {
  const setScreen = (width: number, height: number) => {
    const screen = { width, height };
    vi.stubGlobal("screen", screen);
    vi.stubGlobal("window", { screen });
  };
  afterEach(() => vi.unstubAllGlobals());

  it("shows on a computer screen when switched on", () => {
    setScreen(1920, 1080);
    expect(isCleanDashboardShown({ clean_dashboard: true })).toBe(true);
    expect(isCleanDashboardShown({})).toBe(false);
  });

  it("never shows on a phone, also in desktop view (portrait or landscape)", () => {
    setScreen(393, 852);
    expect(isPhoneForCleanDashboard()).toBe(true);
    expect(isCleanDashboardShown({ clean_dashboard: true })).toBe(false);
    setScreen(852, 393);
    expect(isCleanDashboardShown({ clean_dashboard: true })).toBe(false);
  });

  it("shows on a phone in Desktop View only when the shop turns on that switch", () => {
    setScreen(393, 852);
    const on = { clean_dashboard: true, clean_dashboard_phone_desktop_view: true };
    expect(isCleanDashboardShown(on, true)).toBe(true);
    expect(isCleanDashboardShown(on, false)).toBe(false);
    expect(isCleanDashboardShown({ clean_dashboard: true }, true)).toBe(false);
    expect(isCleanDashboardShown({ clean_dashboard_phone_desktop_view: true }, true)).toBe(false);
  });
});
