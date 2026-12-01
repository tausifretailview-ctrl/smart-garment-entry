/**
 * Field Sales app: its own screens are downloaded in the background as soon as Home is on
 * screen (Dec 2026: on a weak signal a tap on Customers or New Order waited for that screen's
 * file, and the whole app turned into a grey loading page). They are small (about 40 KB in
 * all), one at a time, most used first. A file that fails is fetched again when its screen
 * is opened.
 *
 * The same files as the routes in src/app/lazyPages.ts, so the browser loads each once.
 */
const FIELD_SALES_PAGE_LOADERS: ReadonlyArray<() => Promise<unknown>> = [
  () => import("@/pages/salesman/SalesmanOrderEntry"),
  () => import("@/pages/salesman/SalesmanCustomers"),
  () => import("@/pages/salesman/SalesmanOrders"),
  () => import("@/pages/salesman/SalesmanOutstanding"),
  () => import("@/pages/salesman/SalesmanCustomerAccount"),
  () => import("@/pages/salesman/SalesmanOrderView"),
];

export const FIELD_SALES_WARM_START_MS = 1_500;
export const FIELD_SALES_WARM_GAP_MS = 150;

let warmed = false;

/** Starts the downloads once per app run; the returned function stops what has not started. */
export function warmFieldSalesPages(
  loaders: ReadonlyArray<() => Promise<unknown>> = FIELD_SALES_PAGE_LOADERS,
): () => void {
  if (warmed && loaders === FIELD_SALES_PAGE_LOADERS) return () => {};
  if (loaders === FIELD_SALES_PAGE_LOADERS) warmed = true;
  let cancelled = false;
  let timer = 0;
  const next = (i: number) => {
    if (cancelled || i >= loaders.length) return;
    const after = () => {
      timer = window.setTimeout(() => next(i + 1), FIELD_SALES_WARM_GAP_MS);
    };
    // Offline: nothing to fetch now; the screen's own open fetches its file later.
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    loaders[i]().then(after, after);
  };
  timer = window.setTimeout(() => next(0), FIELD_SALES_WARM_START_MS);
  return () => {
    cancelled = true;
    window.clearTimeout(timer);
  };
}
