/**
 * The Leads Android app (product flavour "leads", app id "….leads") starts the site with
 * ?app=leads. While that mark is set, the shop picker and a signed-out screen lead to the Leads
 * login and app instead of the shop's owner / staff login. Kept for the session, since the mark
 * is lost from the address on the first redirect. Same idea as src/lib/dispatchAppMode.ts.
 */
const KEY = "leadsApp";

export function isLeadsAppMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (new URLSearchParams(window.location.search).get("app") === "leads") {
      sessionStorage.setItem(KEY, "true");
      return true;
    }
    return sessionStorage.getItem(KEY) === "true";
  } catch {
    return false;
  }
}

/** "Open the shop login" on the Leads login: this session goes on as the office software. */
export function leaveLeadsAppMode(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

/** True for the Leads Android app by its app id, or by its start link. */
export function isLeadsNativeApp(appId: string | undefined, search: string): boolean {
  if (appId && appId.endsWith(".leads")) return true;
  return new URLSearchParams(search).get("app") === "leads";
}

/** The Leads app header; the phone's status bar above it matches. */
export const LEADS_STATUS_BAR_COLOR = "#24103A";
