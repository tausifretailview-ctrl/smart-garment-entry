/**
 * The Dispatch Android app (product flavour "dispatch", app id "….dispatch") starts the site
 * with ?app=dispatch. While that mark is set, the shop picker and a signed-out screen lead to
 * the Dispatch login and app instead of the shop's owner / staff login. Kept for the session,
 * since the mark is lost from the address on the first redirect.
 */
const KEY = "dispatchApp";

export function isDispatchAppMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (new URLSearchParams(window.location.search).get("app") === "dispatch") {
      sessionStorage.setItem(KEY, "true");
      return true;
    }
    return sessionStorage.getItem(KEY) === "true";
  } catch {
    return false;
  }
}

/** "Open the shop login" on the Dispatch login: this session goes on as the office software. */
export function leaveDispatchAppMode(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

/** True for the Dispatch Android app by its app id, or by its start link. */
export function isDispatchNativeApp(appId: string | undefined, search: string): boolean {
  if (appId && appId.endsWith(".dispatch")) return true;
  return new URLSearchParams(search).get("app") === "dispatch";
}

/** Dispatch app header starts at Tailwind emerald-900; the phone's status bar above it matches. */
export const DISPATCH_STATUS_BAR_COLOR = "#064E3B";
