import { Capacitor, registerPlugin } from "@capacitor/core";

/**
 * "From contacts" when adding a lead: the staff pick one contact in the phone's own contact list
 * and only that name and number come to the app (no permission to read all contacts).
 *  - Leads Android app: the LeadsContacts plugin (android/app/src/leads), which opens the phone's
 *    contact picker.
 *  - Chrome on Android: the browser's contact picker.
 */
export type PickedContact = { name: string; mobile: string };

const LeadsContacts = registerPlugin<{ pick(): Promise<{ name?: string; number?: string; cancelled?: boolean }> }>("LeadsContacts");

type ContactsApi = { select(props: string[], opts?: { multiple?: boolean }): Promise<{ name?: string[]; tel?: string[] }[]> };
const browserContacts = (): ContactsApi | null =>
  typeof navigator !== "undefined" && "contacts" in navigator && "ContactsManager" in window
    ? (navigator as unknown as { contacts: ContactsApi }).contacts
    : null;

const inApp = () => {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("LeadsContacts");
  } catch {
    return false;
  }
};

export const canPickContact = (): boolean => inApp() || !!browserContacts();

/** null = closed without picking. */
export async function pickContact(): Promise<PickedContact | null> {
  if (inApp()) {
    const c = await LeadsContacts.pick();
    return c.cancelled || !c.number ? null : { name: c.name ?? "", mobile: c.number };
  }
  const [c] = (await browserContacts()?.select(["name", "tel"], { multiple: false })) ?? [];
  if (!c) return null;
  return { name: c.name?.[0] ?? "", mobile: c.tel?.[0] ?? "" };
}
