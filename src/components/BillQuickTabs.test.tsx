/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const openWindow = vi.fn();
const switchWindow = vi.fn();
let allowed: Set<string> | null = null;
let ctx = {
  openWindows: [] as Array<{ id?: string; path: string; label: string; icon: string }>,
  activeWindow: "sales-invoice",
  windowsByRecent: [] as Array<{ id?: string; path: string; label: string; icon: string }>,
};
vi.mock("@/contexts/WindowTabsContext", () => ({
  useWindowTabs: () => ({ ...ctx, openWindow, switchWindow }),
}));
vi.mock("@/hooks/useUserPermissions", () => ({
  useUserPermissions: () => ({
    hasMenuAccess: (id: string) => allowed === null || allowed.has(id),
    permissions: allowed === null ? null : {},
    loading: false,
  }),
}));
vi.mock("@/lib/tabPageRegistry", () => ({
  prefetchTabPage: () => undefined,
  resolveTabCachePath: (p: string) => p,
}));

import { BillQuickTabs } from "./BillQuickTabs";

let host: HTMLDivElement;
let root: Root;
const q = (path: string) => host.querySelector(`[data-testid="bill-quick-tab-${path}"]`) as HTMLButtonElement | null;

beforeEach(() => {
  allowed = null;
  openWindow.mockReset();
  switchWindow.mockReset();
  ctx = { openWindows: [], activeWindow: "sales-invoice", windowsByRecent: [] };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("Bill quick tabs", () => {
  it("shows Sale Bill, Sale Order, Sale Return and Purchase Bill; the open screen is marked", () => {
    act(() => root.render(<BillQuickTabs />));
    expect(q("sales-invoice")?.getAttribute("aria-current")).toBe("page");
    expect(q("sale-order-entry")).not.toBeNull();
    expect(q("sale-return-entry")).not.toBeNull();
    expect(q("purchase-entry")).not.toBeNull();
  });

  it("opens Sale Return, and goes back to the Sale Bill window used last", () => {
    const sb2 = { id: "sales-invoice~2", path: "sales-invoice", label: "Sales Invoice 2", icon: "FileText" };
    ctx = {
      activeWindow: "sale-return-entry",
      openWindows: [sb2, { path: "sale-return-entry", label: "Sale Return", icon: "x" }],
      windowsByRecent: [{ path: "sale-return-entry", label: "Sale Return", icon: "x" }, sb2],
    };
    act(() => root.render(<BillQuickTabs />));
    act(() => q("sales-invoice")!.click());
    expect(switchWindow).toHaveBeenCalledWith("sales-invoice~2");
    act(() => q("purchase-entry")!.click());
    expect(openWindow).toHaveBeenCalledWith("purchase-entry");
    act(() => q("sale-return-entry")!.click());
    expect(openWindow).toHaveBeenCalledTimes(1);
  });

  it("hides a tab without its right, and the strip when only one is left", () => {
    allowed = new Set(["sales_invoice", "sale_return"]);
    act(() => root.render(<BillQuickTabs />));
    expect(q("purchase-entry")).toBeNull();
    expect(q("sale-order-entry")).toBeNull();
    expect(q("sale-return-entry")).not.toBeNull();
    allowed = new Set(["sales_invoice"]);
    act(() => root.render(<BillQuickTabs key="x" />));
    expect(host.querySelector('[data-testid="bill-quick-tabs"]')).toBeNull();
  });
});
