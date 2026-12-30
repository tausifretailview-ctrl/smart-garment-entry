/**
 * The "Ezzy Messages" Android app (WhatsApp phone app; product flavour "whatsapp", app id
 * "….whatsapp") starts the site with ?app=whatsapp. While that mark is set, the shop picker and
 * a signed-out screen lead to this app's login instead of the shop's owner / staff login. Kept
 * for the session, since the mark is lost from the address on the first redirect. Same idea as
 * src/lib/leadsAppMode.ts.
 */
const KEY = "whatsappApp";

export function isWaAppMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (new URLSearchParams(window.location.search).get("app") === "whatsapp") {
      sessionStorage.setItem(KEY, "true");
      return true;
    }
    return sessionStorage.getItem(KEY) === "true";
  } catch {
    return false;
  }
}

/** "Open the shop login" on this app's login: the session goes on as the office software. */
export function leaveWaAppMode(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

/** The software owner's view of every shop (src/pages/WhatsAppOwnerApp.tsx), outside any shop. */
export const WA_OWNER_HOME = "/platform-admin/whatsapp-app";
const OWNER_KEY = "ezzy:whatsapp-app-every-shop";

/** The software owner had the view of every shop open last: the app opens there again. */
export function isWaOwnerView(): boolean {
  try {
    return window.localStorage.getItem(OWNER_KEY) === "1";
  } catch {
    return false;
  }
}

export function rememberWaOwnerView(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(OWNER_KEY, "1");
    else window.localStorage.removeItem(OWNER_KEY);
  } catch {
    /* the app opens at the shop */
  }
}

/** True for the Android app by its app id, or by its start link. */
export function isWaNativeApp(appId: string | undefined, search: string): boolean {
  if (appId && appId.endsWith(".whatsapp")) return true;
  return new URLSearchParams(search).get("app") === "whatsapp";
}

/** The app's header; the phone's status bar above it matches. */
export const WA_APP_STATUS_BAR_COLOR = "#075E54";
