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
const listeners = new Set<() => void>();

export function setOrgSignInProgress(on: boolean): void {
  if (signingIn === on) return;
  signingIn = on;
  listeners.forEach((l) => l());
}

export function isOrgSignInInProgress(): boolean {
  return signingIn;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useOrgSignInProgress(): boolean {
  return useSyncExternalStore(subscribe, isOrgSignInInProgress, () => false);
}
