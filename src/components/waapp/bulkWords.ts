import type { BulkCampaign } from "@/components/bulk-whatsapp/bulkWhatsAppApi";

/** The server's own note, when it says more than the state (an error, "waiting for shop hours"). */
export const campaignNote = (c: BulkCampaign) => (c.status_note && !/^starts at /i.test(c.status_note) ? c.status_note : null);

/** Started, but the server holds it back: number not linked, the day's limit, shop hours closed. */
export const isHeldBack = (c: BulkCampaign) => c.status === "running" && !!campaignNote(c) && !/^(sending slowly|making the video)/i.test(campaignNote(c)!);

/**
 * What a started bulk message is doing, in one line: the server's reason when it waits (number not
 * linked, day's limit, shop hours), or that another one goes first. Never "sending" while nothing goes.
 */
export function runningLine(c: BulkCampaign, running: readonly BulkCampaign[], now: number): string {
  const note = campaignNote(c);
  if (note) return note;
  if (c.sent_count + c.failed_count > 0 || now - Date.parse(c.created_at) < 5 * 60_000) return "Sending now, one by one";
  // One number sends its bulk messages one after another, the oldest first.
  const first = running.find((o) => o.id !== c.id && o.user_id === c.user_id && o.created_at < c.created_at);
  return first ? `Waits for ${first.name || "the bulk message before it"} to finish` : "Not started yet. Check that your bulk number is linked.";
}
