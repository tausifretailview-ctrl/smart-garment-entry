/**
 * What the Android app's Back key does (Dec 2026: "back feature not working").
 *
 *  1. A save is running → nothing (the bill must finish saving).
 *  2. A sheet or pop-up is open → it closes (src/lib/overlayBack.ts, handled before this).
 *  3. On a home screen → "Press Back again to exit"; a second press within 2 s closes the app.
 *  4. A page this tab opened earlier exists → go back to it.
 *  5. First page of the visit (opened from a link or after a restart) → the shop's Home,
 *     instead of closing the app or landing on a page that sends the user forward again.
 *
 * "A page this tab opened earlier" is read from the router's own step number
 * (`history.state.idx`), not `history.length`, which never goes down and also counts the
 * login and redirect steps.
 */

export const EXIT_CONFIRM_MS = 2000;

export type NativeBackAction = "none" | "exit" | "confirm-exit" | "back" | "home";

export type NativeBackInput = {
  /** A bill is being saved (`blockBackWhile`). */
  blocked: boolean;
  /** Path of the screen on show, e.g. "/acme/owner-reports". */
  pathname: string;
  /** The router's step number for this entry (0 = first page of this tab). */
  routerIndex: number;
  /** Milliseconds since the last "press again to exit" prompt (Infinity when none). */
  msSinceExitPrompt: number;
  /** A phone app's Home opened from another app (WhatsApp app from the owner app's Menu): Back returns there. */
  insideOtherApp?: boolean;
};

const EXIT_ROOTS = ["/auth", "/install"];
/** Screens after the shop's name where Back offers to close the app. */
const HOME_SCREENS = new Set(["mobile-dashboard", "mobile-more", "salesman", "leads-app", "leads-app-login", "whatsapp-app", "whatsapp-app-login"]);
/** Phone apps with a Home of their own. */
const APP_HOMES = new Set(["salesman", "leads-app", "whatsapp-app"]);

/** True on a home screen: login, the shop's root, the owner app's Home / Menu, Field Sales, Leads and WhatsApp app Home. */
export function isHomeScreenPath(pathname: string): boolean {
  if (EXIT_ROOTS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true;
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length <= 1) return true;
  return segments.length === 2 && HOME_SCREENS.has(segments[1]);
}

export function decideNativeBack(input: NativeBackInput): NativeBackAction {
  if (input.blocked) return "none";
  if (input.insideOtherApp && input.routerIndex > 0) return "back";
  if (isHomeScreenPath(input.pathname)) {
    return input.msSinceExitPrompt <= EXIT_CONFIRM_MS ? "exit" : "confirm-exit";
  }
  if (input.routerIndex > 0) return "back";
  return "home";
}

/** The router's step number of the current history entry (react-router keeps it in `idx`). */
export function currentRouterIndex(): number {
  try {
    const idx = (window.history.state as { idx?: unknown } | null)?.idx;
    return typeof idx === "number" && idx > 0 ? idx : 0;
  } catch {
    return 0;
  }
}

/** The shop's root path ("/acme") for a path inside it; "/" outside a shop. */
export function shopRootPath(pathname: string): string {
  const first = pathname.split("/").filter(Boolean)[0];
  return first ? `/${first}` : "/";
}

/**
 * Where Back goes from the first page of a visit: Field Sales, Leads and WhatsApp app pages go to
 * that app's Home ("/acme/salesman", "/acme/leads-app"), not to the owner's Home, which its staff
 * have no use for.
 */
export function backHomePath(pathname: string): string {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length >= 2 && APP_HOMES.has(segments[1])) return `/${segments[0]}/${segments[1]}`;
  return shopRootPath(pathname);
}

// ── Back blocked while a bill saves ─────────────────────────────────────────

let blockers = 0;

/**
 * Back does nothing until the returned function is called. Used while a bill saves: leaving
 * the screen mid-save hides whether the bill was saved. Covers the Android Back key here and
 * the browser's Back through `useBlockBackWhile`.
 */
export function blockBack(): () => void {
  blockers += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    blockers = Math.max(0, blockers - 1);
  };
}

export function isBackBlocked(): boolean {
  return blockers > 0;
}
