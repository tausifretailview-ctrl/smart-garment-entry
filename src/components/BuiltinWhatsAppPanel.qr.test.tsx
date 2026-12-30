/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Answer = { status: string; qr?: string | null };
const { invoke, calls } = vi.hoisted(() => {
  const calls: { action: string; answer: (a: unknown) => void }[] = [];
  return {
    calls,
    invoke: (_fn: string, { body }: { body: { action: string } }) =>
      new Promise((resolve) => calls.push({ action: body.action, answer: (data) => resolve({ data, error: null }) })),
  };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke }, rpc: vi.fn(async () => ({ error: null })) },
}));
vi.mock("@/contexts/OrganizationContext", () => ({ useOrganization: () => ({ currentOrganization: { id: "org-1" } }) }));
vi.mock("@/lib/data/orgGroupWhatsApp", () => ({ fetchOrgGroupWhatsApp: async () => null }));
vi.mock("@/components/WhatsAppMessageBalance", () => ({ WhatsAppMessageBalance: () => null }));
vi.mock("@/components/whatsapp/BillCustomerGroupSettings", () => ({ BillCustomerGroupSettings: () => null }));

import { BuiltinWhatsAppPanel } from "./BuiltinWhatsAppPanel";

let host: HTMLDivElement;
let root: Root;
const answer = (i: number, a: Answer) => act(async () => calls[i].answer(a));
const qrImage = () => host.querySelector('img[alt="WhatsApp link QR code"]');
const clickConnect = () =>
  act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Connect WhatsApp"))!.click());

beforeEach(async () => {
  vi.useFakeTimers();
  calls.length = 0;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <BuiltinWhatsAppPanel />
      </QueryClientProvider>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("Connect WhatsApp: QR code", () => {
  it("shows the QR box at once, even before the first status answer", async () => {
    await clickConnect();
    expect(host.textContent).toContain("Making your QR code");
    await answer(1, { status: "qr", qr: "data:image/png;base64,AA" });
    expect(qrImage()).toBeTruthy();
    expect(host.textContent).not.toContain("Making your QR code");
  });

  it("a status asked before the click does not wipe the QR off the screen", async () => {
    await clickConnect();
    expect(calls.map((c) => c.action)).toEqual(["status", "start"]);
    await answer(1, { status: "qr", qr: "data:image/png;base64,AA" });
    await answer(0, { status: "disconnected", qr: null });
    expect(qrImage()).toBeTruthy();
  });

  it("asks again after 1 second while there is no QR yet, then every 2 seconds", async () => {
    await answer(0, { status: "logged_out" });
    await clickConnect();
    await answer(1, { status: "connecting", qr: null });
    expect(host.textContent).toContain("Making your QR code");
    await act(async () => vi.advanceTimersByTime(1000));
    expect(calls).toHaveLength(3);
    await answer(2, { status: "qr", qr: "data:image/png;base64,AA" });
    expect(qrImage()).toBeTruthy();
    await act(async () => vi.advanceTimersByTime(1000));
    expect(calls).toHaveLength(3);
    await act(async () => vi.advanceTimersByTime(1000));
    expect(calls).toHaveLength(4);
    // Scanned: WhatsApp restarts the link once, so the QR goes before "connected" comes.
    await answer(3, { status: "connecting", qr: null });
    expect(host.textContent).toContain("Scanned. Linking your WhatsApp");
    expect(host.textContent).not.toContain("Making your QR code");
    await act(async () => vi.advanceTimersByTime(1000));
    expect(calls).toHaveLength(5);
    // Expired without a link: the box goes away and nothing asks any more.
    await answer(4, { status: "disconnected", qr: null });
    expect(host.textContent).toContain("Click Connect WhatsApp to get the QR code");
    await act(async () => vi.advanceTimersByTime(10_000));
    expect(calls).toHaveLength(5);
  });
});
