/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function renderHook(fn: () => void) {
  const Probe = () => {
    fn();
    return null;
  };
  const root = createRoot(document.createElement("div"));
  act(() => root.render(React.createElement(Probe)));
  return root;
}

const handlers: Array<() => void> = [];
const invalidate = vi.fn();

vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));
vi.mock("@/utils/posDashboardSales", () => ({
  invalidatePosDashboardQueries: (...args: unknown[]) => invalidate(...args),
}));
vi.mock("@/integrations/supabase/client", () => {
  const channel: any = {
    on: (_e: string, _f: unknown, cb: () => void) => {
      handlers.push(cb);
      return channel;
    },
    subscribe: () => channel,
  };
  return { supabase: { channel: () => channel, removeChannel: vi.fn() } };
});

import {
  usePosDashboardRealtimeRefresh,
  POS_DASHBOARD_REALTIME_MIN_GAP_MS,
} from "./usePosDashboardRealtimeRefresh";

let visibility: DocumentVisibilityState = "visible";

describe("usePosDashboardRealtimeRefresh", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    handlers.length = 0;
    invalidate.mockClear();
    visibility = "visible";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  });
  afterEach(() => vi.useRealTimers());

  it("merges a burst of other counters' bills and keeps a gap between refreshes", () => {
    renderHook(() => usePosDashboardRealtimeRefresh("org-1"));
    const fire = handlers[0];
    fire();
    fire();
    vi.advanceTimersByTime(1500);
    expect(invalidate).toHaveBeenCalledTimes(1);

    fire();
    vi.advanceTimersByTime(1500);
    expect(invalidate).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(POS_DASHBOARD_REALTIME_MIN_GAP_MS);
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it("does nothing while the browser tab is hidden and catches up once when shown", () => {
    renderHook(() => usePosDashboardRealtimeRefresh("org-1"));
    visibility = "hidden";
    handlers[0]();
    handlers[0]();
    vi.advanceTimersByTime(60_000);
    expect(invalidate).not.toHaveBeenCalled();

    visibility = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});
