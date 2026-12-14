/** @vitest-environment jsdom */
import React, { act, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let warmed: React.ComponentType<unknown> | null = null;
vi.mock("@/lib/tabPageRegistry", () => ({ getLoadedTabPageComponent: () => warmed }));

import { lazyEntryRoute } from "./entryRouteChunk";

const Bill = () => <div data-testid="bill">Sale Bill</div>;

describe("lazyEntryRoute (Sale Bill opens without the loading splash)", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    warmed = null;
  });

  it("draws an already-downloaded bill screen in the first frame, no fallback", () => {
    warmed = Bill as React.ComponentType<unknown>;
    const Page = lazyEntryRoute("sales-invoice", () => new Promise(() => {}));
    act(() => root.render(<Suspense fallback={<p>Loading bill screen…</p>}><Page /></Suspense>));
    expect(host.textContent).toBe("Sale Bill");
  });

  it("falls back to the lazy page while the file is not downloaded yet", async () => {
    let resolve!: (m: { default: React.ComponentType<unknown> }) => void;
    const Page = lazyEntryRoute("sales-invoice", () => new Promise((r) => { resolve = r; }));
    act(() => root.render(<Suspense fallback={<p>Loading bill screen…</p>}><Page /></Suspense>));
    expect(host.textContent).toBe("Loading bill screen…");
    await act(async () => resolve({ default: Bill as React.ComponentType<unknown> }));
    expect(host.textContent).toBe("Sale Bill");
  });
});
