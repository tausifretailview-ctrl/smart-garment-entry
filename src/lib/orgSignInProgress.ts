/**
 * A shop login is being signed in on the shop login page (OrgAuth).
 *
 * The login form is drawn on whatever address the browser is at (e.g. /shop/pos-sales after the
 * session ran out on the POS counter). As soon as the password was accepted, the page at that
 * address (POS) was drawn, and only when the sign-in checks finished did the app move to the
 * Dashboard: POS flashed first (Patel R Choice manager logins, Nov 2026). OrgLayout keeps the
 * login page up while this is on, so the first page drawn after sign-in is where it lands.
 */
import { useSyncExternalStore } from "react";

let signingIn = false;
/**
 * Where a finished sign-in is going. The login page stays up until the address is there: the
 * sign-in flag is a store (React draws its change at once) while the move to the Dashboard is
 * ordinary router state drawn a moment later, so for one draw the app showed the page at the old
 * address (POS) and the window tabs kept that POS loaded behind the Dashboard.
 */
let landingPath: string | null = null;
let landingTimer: ReturnType<typeof setTimeout> | null = null;
/** A landing the app never reaches (a redirect elsewhere) must not keep the login page up. */
const LANDING_WAIT_MS = 3000;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((l) => l());

export function setOrgSignInProgress(on: boolean): void {
  if (signingIn === on) return;
  signingIn = on;
  notify();
}

/** Call right before navigating to where the sign-in lands. */
export function setOrgSignInLanding(path: string): void {
  if (landingTimer) clearTimeout(landingTimer);
  landingPath = normalizePath(path);
  landingTimer = setTimeout(clearOrgSignInLanding, LANDING_WAIT_MS);
  notify();
}

export function clearOrgSignInLanding(): void {
  if (landingTimer) clearTimeout(landingTimer);
  landingTimer = null;
  if (landingPath === null) return;
  landingPath = null;
  notify();
}

function normalizePath(path: string): string {
  const bare = path.split(/[?#]/)[0];
  return bare.length > 1 ? bare.replace(/\/+$/, "") : bare;
}

export function isOrgSignInInProgress(): boolean {
  return signingIn;
}

/** Signing in, or signed in and not yet at the address the sign-in chose. */
export function isOrgSignInHolding(pathname: string): boolean {
  return signingIn || (landingPath !== null && normalizePath(pathname) !== landingPath);
}

/** The landing address has been reached (OrgLayout then forgets it). */
export function isOrgSignInLandingReached(pathname: string): boolean {
  return landingPath !== null && normalizePath(pathname) === landingPath;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useOrgSignInProgress(pathname: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => isOrgSignInHolding(pathname),
    () => false,
  );
}
