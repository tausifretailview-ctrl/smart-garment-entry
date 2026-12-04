import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { isDashboardCacheDataEvent } from "./dashboardCacheEvents";

describe("isDashboardCacheDataEvent", () => {
  it("passes data events and drops observer events", () => {
    for (const type of ["added", "removed", "updated"] as const) expect(isDashboardCacheDataEvent({ type })).toBe(true);
    for (const type of ["observerAdded", "observerRemoved", "observerResultsUpdated", "observerOptionsUpdated"] as const) {
      expect(isDashboardCacheDataEvent({ type })).toBe(false);
    }
  });

  it("a screen re-render (setOptions) sends no data event, so a listener that redraws cannot loop", () => {
    const client = new QueryClient();
    client.setQueryData(["dashboard-stats", "org"], { total: 1 });
    const observer = new QueryObserver(client, { queryKey: ["dashboard-stats", "org"], queryFn: () => ({ total: 1 }), staleTime: Infinity });
    const unsubscribeObserver = observer.subscribe(() => {});
    const seen: string[] = [];
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      if (isDashboardCacheDataEvent(event)) seen.push(event.type);
    });
    // What every render of the Dashboard does to its queries.
    for (let i = 0; i < 5; i++) {
      observer.setOptions({ queryKey: ["dashboard-stats", "org"], queryFn: () => ({ total: 1 }), staleTime: Infinity });
    }
    expect(seen).toEqual([]);
    // Fresh data (e.g. restored from the saved cache) still counts.
    client.setQueryData(["dashboard-stats", "org"], { total: 2 });
    expect(seen).toEqual(["updated"]);
    unsubscribe();
    unsubscribeObserver();
  });
});
