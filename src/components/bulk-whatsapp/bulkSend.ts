import { supabase } from "@/integrations/supabase/client";
import {
  buildBulkLinkLines,
  EMPTY_BULK_LINKS,
  parseContactSheet,
  type BulkContact,
  type BulkLinks,
} from "@/utils/bulkWhatsAppContacts";
import { callBulkWhatsApp } from "./bulkWhatsAppApi";

/**
 * What the computer's Bulk WhatsApp page and the WhatsApp phone app share when making a bulk
 * send: limits, the poster upload, the text as it goes out, and the "is it on WhatsApp" check.
 */

export const MAX_CONTACTS = 5000;
export const MAX_MEDIA_BYTES = 16 * 1024 * 1024;
/** Videos made Small / Medium on the WhatsApp server may start bigger; it sends the smaller copy. */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const MEDIA_ACCEPT = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime,application/pdf";

export type VideoQuality = "small" | "medium" | "original";

/** Added under the message so customers know how to stop bulk messages (STOP is handled by the WhatsApp server). */
export const STOP_LINE = "Reply STOP to stop these messages";

const linksKey = (orgId: string) => `bulk_whatsapp_links_${orgId}`;

/** Shop links are kept per shop in this browser so they are filled in next time. */
export function readLinks(orgId: string): BulkLinks {
  try {
    const raw = localStorage.getItem(linksKey(orgId));
    return raw ? { ...EMPTY_BULK_LINKS, ...(JSON.parse(raw) as Partial<BulkLinks>) } : EMPTY_BULK_LINKS;
  } catch {
    return EMPTY_BULK_LINKS;
  }
}

export function saveLinks(orgId: string, links: BulkLinks): void {
  try {
    localStorage.setItem(linksKey(orgId), JSON.stringify(links));
  } catch {
    /* private mode: links are typed again next time */
  }
}

/** Original means WhatsApp gets the file as uploaded: only for MP4s that fit its 16 MB size. */
export const canSendOriginal = (file: File) => file.type === "video/mp4" && file.size <= MAX_MEDIA_BYTES;

/** Why this file cannot be sent, or null. */
export function mediaProblem(file: File): string | null {
  const isVideo = file.type.startsWith("video/");
  if (file.size <= (isVideo ? MAX_VIDEO_BYTES : MAX_MEDIA_BYTES)) return null;
  return isVideo ? "Video is too large (max 50 MB)" : "File is too large (max 16 MB)";
}

/** A poster already uploaded for an earlier campaign ("Use this message again"): sent by its link, not uploaded again. */
export interface SavedMedia {
  url: string;
  type: string;
  name: string;
  /** False when the video is known not to fit WhatsApp's original size (then Small / Medium only). */
  originalOk?: boolean;
}

/** Puts the poster in storage and returns its public link (sent by link, saved in templates). */
export async function uploadBulkMedia(orgId: string, file: File): Promise<string> {
  const safe = file.name.replace(/[^\w.-]+/g, "_").slice(-60);
  const path = `${orgId}/${crypto.randomUUID()}-${safe}`;
  const { error } = await supabase.storage
    .from("bulk-whatsapp-media")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) {
    throw new Error(
      file.size > MAX_MEDIA_BYTES && /size|large/i.test(error.message)
        ? "Videos over 16 MB need the new storage setting (SQL from the update). For now pick a video under 16 MB."
        : `Poster upload failed: ${error.message}`,
    );
  }
  return supabase.storage.from("bulk-whatsapp-media").getPublicUrl(path).data.publicUrl;
}

/** The text as the customer gets it ({name} still in it): message, shop links, STOP line. */
export function outgoingBulkText(message: string, links: BulkLinks, addStopLine: boolean): string {
  return [message.trimEnd(), buildBulkLinkLines(links).join("\n"), addStopLine ? `_${STOP_LINE}_` : ""]
    .filter((b) => b.trim())
    .join("\n\n");
}

/** Numbers are checked 50 at a time with a short pause, so WhatsApp sees a slow, normal lookup. */
export const CHECK_BATCH = 50;
export const CHECK_PAUSE_MS = 1500;

/** One batch: which of these numbers have no WhatsApp (numbers the server did not check stay in). */
export async function missingOnWhatsApp(orgId: string, batch: BulkContact[]): Promise<BulkContact[]> {
  const res = await callBulkWhatsApp<{ checked?: string[]; onWhatsApp?: string[] }>(orgId, "check-numbers", {
    phones: batch.map((c) => c.phone),
  });
  const ok = new Set(res.onWhatsApp ?? []);
  const checked = new Set(res.checked ?? batch.map((c) => c.phone));
  return batch.filter((c) => checked.has(c.phone) && !ok.has(c.phone));
}

/** Names and numbers of an Excel / CSV file (first sheet). The Excel code loads only now. */
export async function readContactsFile(file: File): Promise<{ contacts: BulkContact[]; invalid: number }> {
  const XLSX = await import("xlsx");
  const book = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const sheet = book.Sheets[book.SheetNames[0]];
  return parseContactSheet(XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: "" }));
}
