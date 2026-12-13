/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const navigate = vi.fn();
let allowed: Set<string> | null = null; // null = full access (owner)
vi.mock("@/hooks/useOrgNavigation", () => ({ useOrgNavigation: () => ({ orgNavigate: navigate }) }));
vi.mock("@/hooks/useUserPermissions", () => ({
  useUserPermissions: () => ({
    hasMenuAccess: (id: string) => allowed === null || allowed.has(id),
    permissions: allowed === null ? null : {},
    loading: false,
  }),
}));
vi.mock("@/contexts/OrganizationContext", () => ({ useOrganization: () => ({ organizationRole: "admin" }) }));
vi.mock("@/lib/menuPermissions", () => ({ resolveFirstAllowedPath: () => "" }));
vi.mock("@/lib/tabPageRegistry", () => ({ prefetchTabPage: () => undefined }));
vi.mock("@/components/lazyFloatingWidgets", () => ({
  LazyFloatingPayments: ({ open }: { open: boolean }) => (open ? <div data-testid="payments-open" /> : null),
}));
vi.mock("@/components/SizeStockDialog", () => ({
  SizeStockDialog: ({ open }: { open: boolean }) => (open ? <div data-testid="size-stock-open" /> : null),
}));
vi.mock("@/components/FloatingStockReport", () => ({
  FloatingStockReport: ({ open }: { open: boolean }) => (open ? <div data-testid="stock-open" /> : null),
}));

import { SaleBillShortcutBar } from "./SaleBillShortcutBar";

let host: HTMLDivElement;
let root: Root;
const q = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  allowed = null;
  navigate.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  // jsdom has no layout: treat the bar as on screen unless a test hides it.
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement) {
    return (this.closest("[hidden]") ? [] : [{}]) as unknown as DOMRectList;
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe("Sale Bill shortcut bar", () => {
  it("shows every tool to a full-access user; Home and S/R open their pages", () => {
    act(() => root.render(<SaleBillShortcutBar hasCustomer onOpenLedger={() => undefined} />));
    for (const id of ["home", "size-stock", "stock", "ledger", "sr", "payments"]) {
      expect(q(`sale-shortcut-${id}`)).not.toBeNull();
    }
    act(() => q("sale-shortcut-home")!.click());
    expect(navigate).toHaveBeenLastCalledWith("/");
    act(() => q("sale-shortcut-sr")!.click());
    expect(navigate).toHaveBeenLastCalledWith("/sale-return-entry");
  });

  it("hides tools the user has no right for", () => {
    allowed = new Set(["sales_invoice"]);
    act(() => root.render(<SaleBillShortcutBar hasCustomer onOpenLedger={() => undefined} />));
    expect(q("sale-shortcut-size-stock")).toBeNull();
    expect(q("sale-shortcut-stock")).toBeNull();
    expect(q("sale-shortcut-sr")).toBeNull();
    expect(q("sale-shortcut-payments")).toBeNull();
    expect(q("sale-shortcut-home")).not.toBeNull();
  });

  it("Ledger needs a customer and opens the customer's account", () => {
    const onOpenLedger = vi.fn();
    act(() => root.render(<SaleBillShortcutBar hasCustomer={false} onOpenLedger={onOpenLedger} />));
    expect(q("sale-shortcut-ledger")!.disabled).toBe(true);
    act(() => root.render(<SaleBillShortcutBar hasCustomer onOpenLedger={onOpenLedger} />));
    act(() => q("sale-shortcut-ledger")!.click());
    expect(onOpenLedger).toHaveBeenCalledTimes(1);
  });

  it("opens Size Stock, Stock and Payments popups", async () => {
    act(() => root.render(<SaleBillShortcutBar hasCustomer onOpenLedger={() => undefined} />));
    act(() => q("sale-shortcut-size-stock")!.click());
    act(() => q("sale-shortcut-stock")!.click());
    act(() => q("sale-shortcut-payments")!.click());
    await flush();
    expect(q("size-stock-open")).not.toBeNull();
    expect(q("stock-open")).not.toBeNull();
    expect(q("payments-open")).not.toBeNull();
  });

  it("Ctrl+G opens Size Stock only in the Sale Bill on screen", async () => {
    act(() => root.render(<div hidden><SaleBillShortcutBar hasCustomer onOpenLedger={() => undefined} /></div>));
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "g", ctrlKey: true })); });
    await flush();
    expect(q("size-stock-open")).toBeNull();

    act(() => root.render(<div><SaleBillShortcutBar hasCustomer onOpenLedger={() => undefined} /></div>));
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "g", ctrlKey: true })); });
    await flush();
    expect(q("size-stock-open")).not.toBeNull();
  });
});
