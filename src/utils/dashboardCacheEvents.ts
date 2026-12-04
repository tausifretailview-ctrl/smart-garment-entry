import type { QueryCacheNotifyEvent } from "@tanstack/react-query";

/**
 * Cache events that change a query's data or state: a query added (e.g. restored from the saved
 * cache), removed, or updated (fetch started / finished / failed, set from the saved cache).
 * Observer events ("observerAdded", "observerOptionsUpdated", "observerResultsUpdated", …) are
 * left out: a screen's own render sends them, so redrawing on them never stops.
 */
export function isDashboardCacheDataEvent(event: Pick<QueryCacheNotifyEvent, "type">): boolean {
  return event.type === "added" || event.type === "removed" || event.type === "updated";
}
