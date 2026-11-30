/**
 * Settings: which tab the page opens on, kept on this computer.
 *
 * Patel R Choice (Nov 2026): Settings sometimes came back on the Company tab (a background window
 * reloaded, the app was reopened). With "Open on last tab" on (the default), Settings reopens on
 * the tab last used in that shop; with it off, it always opens on Company.
 */
import { coerceSettingsTab, type SettingsTabId } from "@/components/settings/settingsChrome";

const REMEMBER_KEY = "ezzy-settings-remember-tab";
const lastTabKey = (orgId: string) => `ezzy-settings-last-tab:${orgId}`;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private mode: Settings opens on Company */
  }
}

/** On unless switched off on this computer. */
export function readRememberSettingsTab(): boolean {
  return read(REMEMBER_KEY) !== "0";
}

export function saveRememberSettingsTab(on: boolean): void {
  write(REMEMBER_KEY, on ? "1" : "0");
}

/** The tab Settings opens on for this shop: the last one used, or Company. */
export function initialSettingsTab(orgId: string | null | undefined): SettingsTabId {
  if (!orgId || !readRememberSettingsTab()) return "company";
  return coerceSettingsTab(read(lastTabKey(orgId)));
}

export function saveLastSettingsTab(orgId: string | null | undefined, tab: string): void {
  if (!orgId || !readRememberSettingsTab()) return;
  write(lastTabKey(orgId), coerceSettingsTab(tab));
}
