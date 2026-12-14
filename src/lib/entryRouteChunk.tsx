import { useState, type ComponentType } from "react";
import { lazyWithRetry } from "@/lib/chunkLoadRetry";
import { getLoadedTabPageComponent } from "@/lib/tabPageRegistry";

/**
 * Route page for a bill screen that is not kept in the tab cache (Sale Bill, Sale Return, …).
 *
 * A plain React.lazy page always waits one round even when its file is already downloaded
 * (the bill files are warmed after login), and while it waits the route shows the full
 * "Loading bill screen…" splash. On Sale Bill that was a white flash before the bill on
 * every first open (Dec 2026: "sale bill page open show flick"). When the warm-up already
 * has the page, draw it straight away; otherwise fall back to the lazy page as before.
 */
export function lazyEntryRoute(
  tabPath: string,
  importFn: () => Promise<{ default: ComponentType<unknown> }>,
): ComponentType<Record<string, unknown>> {
  const LazyPage = lazyWithRetry(importFn);
  function EntryRoutePage(props: Record<string, unknown>) {
    // Chosen once per mount: switching from the lazy page to the direct one later would
    // remount the bill and drop what was typed.
    const [DirectPage] = useState(() => getLoadedTabPageComponent(tabPath));
    return DirectPage ? <DirectPage {...props} /> : <LazyPage {...props} />;
  }
  EntryRoutePage.displayName = `EntryRoute(${tabPath})`;
  return EntryRoutePage;
}
