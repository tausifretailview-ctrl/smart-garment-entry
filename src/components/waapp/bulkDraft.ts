import type { BulkContact, BulkLinks } from "@/utils/bulkWhatsAppContacts";
import { SLOW_DEFAULT_WINDOW, type SendWindow } from "@/utils/bulkWhatsAppSlow";
import { outgoingBulkText, readLinks, type SavedMedia, type VideoQuality } from "@/components/bulk-whatsapp/bulkSend";

/** The bulk message being made on the phone: who, message, when. */
export type BulkDraft = {
  contacts: BulkContact[];
  /** Numbers found on WhatsApp, or put back by the user: not looked up again. */
  verified: Set<string>;
  /** Taken out by the check, with "Put back". */
  notOnWhatsApp: BulkContact[];
  name: string;
  message: string;
  /** A file picked on this phone. */
  media: File | null;
  /** Or one already uploaded (template, "Use again"). */
  savedMedia: SavedMedia | null;
  videoQuality: VideoQuality;
  links: BulkLinks;
  addLinks: boolean;
  addStop: boolean;
  when: "now" | "later" | "slow";
  /** datetime-local value. */
  sendAt: string;
  slowWindow: SendWindow;
  slowTomorrow: boolean;
  /** Messages a day when sending slowly; "" = the whole list in one day. */
  slowPerDay: string;
};

export function emptyDraft(orgId: string): BulkDraft {
  const links = readLinks(orgId);
  return {
    contacts: [],
    verified: new Set(),
    notOnWhatsApp: [],
    name: "",
    message: "",
    media: null,
    savedMedia: null,
    videoQuality: "medium",
    links,
    addLinks: Object.values(links).some((v) => v.trim()),
    addStop: true,
    when: "now",
    sendAt: "",
    slowWindow: SLOW_DEFAULT_WINDOW,
    slowTomorrow: false,
    slowPerDay: "",
  };
}

const NO_LINKS: BulkLinks = { instagram: "", call: "", location: "", enquire: "" };

/** The text as the customer gets it ({name} still in it). */
export const draftText = (d: BulkDraft) => outgoingBulkText(d.message, d.addLinks ? d.links : NO_LINKS, d.addStop);
export const draftHasMessage = (d: BulkDraft) => d.message.trim() !== "" || !!d.media || !!d.savedMedia;
export const draftStarted = (d: BulkDraft) => d.contacts.length > 0 || draftHasMessage(d);
