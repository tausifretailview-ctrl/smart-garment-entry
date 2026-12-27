// @vitest-environment jsdom
import React, { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { transferDraftKey } from "@/utils/stockTransfer";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  org: { currentOrganization: { id: "shop-a", name: "Shop A" }, organizations: [], organizationRole: "admin" },
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));
vi.mock("@/contexts/OrganizationContext", () => ({ useOrganization: () => h.org }));
vi.mock("@/hooks/useOrgNavigation", async () => {
  const { useNavigate } = await import("react-router-dom");
  return {
    useOrgNavigation: () => {
      const navigate = useNavigate();
      return { orgSlug: "shop", orgNavigate: (p: string) => navigate(`/shop${p}`) };
    },
  };
});
vi.mock("@/utils/invalidateDashboardQueries", () => ({ invalidateStatusBarSummary: vi.fn() }));
vi.mock("@/utils/stockTransferPrint", () => ({ printStockTransferNote: vi.fn() }));
vi.mock("@/utils/stockTransferSearch", () => ({ searchTransferProducts: vi.fn(async () => []) }));

import { useEscapeBack } from "@/hooks/useEscapeBack";
import StockTransferEntry from "./StockTransferEntry";

const line = (id: string, name: string, barcode: string, qty: number) => ({
  id, barcode, size: "M", color: null, stock_qty: 5, pur_price: 10, sale_price: 20, product_name: name, brand: null, qty,
});

function EscBack() {
  useEscapeBack();
  return null;
}

// The test build compiles JSX to React.createElement; the page itself does not import React.
(globalThis as { React?: typeof React }).React = React;

let root: Root | null = null;
let host: HTMLElement | null = null;

function mount(ui: ReactElement) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}

function unmount() {
  act(() => root?.unmount());
  host?.remove();
  root = null;
}

function openEntry() {
  mount(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/shop/stock-transfer-entry"]}>
        <EscBack />
        <Routes>
          <Route path="/shop/stock-transfer-entry" element={<StockTransferEntry />} />
          <Route path="/shop/stock-transfer" element={<p>transfer dashboard</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const text = () => document.body.textContent ?? "";
const button = (label: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;
const row = (name: string) => [...document.querySelectorAll("tbody tr")].find((r) => r.textContent?.includes(name));

/** Let queries, saves and timers settle until the check passes. */
async function until(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  expect(check()).toBe(true);
}

async function send() {
  await until(() => button("Send Transfer")?.disabled === false);
  act(() => {
    button("Send Transfer")!.focus();
    button("Send Transfer")!.click();
  });
  await until(() => !!button("Send stock"));
  act(() => button("Send stock")!.click());
}

const pressEsc = () =>
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });

const refused = () => !document.querySelector('[role="alertdialog"]') && !!row("JEANS")?.className.includes("bg-red-100");

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  sessionStorage.clear();
  sessionStorage.setItem(
    transferDraftKey("shop-a"),
    JSON.stringify({ toOrgId: "shop-b", notes: "", lines: [line("v1", "SHIRT", "95", 1), line("v2", "JEANS", "96", 2)] }),
  );
  h.rpc.mockReset();
  h.rpc.mockImplementation(async (fn: string) =>
    fn === "get_sibling_shops"
      ? { data: [{ id: "shop-b", name: "Shop B", slug: "b" }], error: null }
      : { data: null, error: new Error("Not enough stock for JEANS M (barcode 96): have 0, transfer 2") },
  );
});
afterEach(unmount);

describe("Stock Transfer Entry: Esc after a stock warning", () => {
  it("marks the short line and puts the cursor in the scan box, not on Send", async () => {
    openEntry();
    await send();
    await until(refused);
    expect(row("SHIRT")!.className).not.toContain("bg-red-100");
    await until(() => (document.activeElement as HTMLInputElement | null)?.placeholder?.startsWith("SCAN BARCODE") === true);
  });

  it("keeps every line when Esc leaves the page and the entry is opened again", async () => {
    openEntry();
    await send();
    await until(refused);
    pressEsc();
    await until(() => text().includes("transfer dashboard"));
    unmount();
    openEntry();
    await until(() => !!row("SHIRT") && !!row("JEANS"));
  });

  it("forgets the transfer once it is sent", async () => {
    h.rpc.mockImplementation(async (fn: string) =>
      fn === "get_sibling_shops"
        ? { data: [{ id: "shop-b", name: "Shop B", slug: "b" }], error: null }
        : { data: { transfer_id: "t1", transfer_number: "ST-1", total_qty: 3, created_products: 0, status: "pending" }, error: null },
    );
    openEntry();
    await send();
    await until(() => text().includes("has been sent successfully"));
    expect(sessionStorage.getItem(transferDraftKey("shop-a"))).toBeNull();
  });
});
