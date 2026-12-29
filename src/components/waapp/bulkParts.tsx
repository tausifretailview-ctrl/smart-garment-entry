import { CalendarClock, Check, CircleAlert, Pause, RotateCw, Square } from "lucide-react";
import { scheduledStart, type BulkCampaign, type BulkRecipient } from "@/components/bulk-whatsapp/bulkWhatsAppApi";
import { whenWord } from "@/lib/waApp";

/** Words and small parts of a bulk send, used by the list, one send and the analysis. */


/** Start time still ahead, or null. */
export function waitsUntil(c: BulkCampaign): Date | null {
  const at = scheduledStart(c);
  return at && at.getTime() > Date.now() ? at : null;
}

/** "Today, 3:30 PM", or "Starts Thu, 31 Dec, 11:00 AM" while it waits for its time. */
export function campaignWhen(c: BulkCampaign, today: string): string {
  const at = waitsUntil(c);
  if (at) return `Starts ${whenWord(at.toISOString(), today).replace(/^(Today|Tomorrow)/, (w) => w.toLowerCase())}`;
  return whenWord(c.created_at, today);
}

export type CampaignState = { word: string; bg: string; fg: string; icon: React.ReactNode };
export function campaignState(c: BulkCampaign): CampaignState {
  if (waitsUntil(c)) {
    return { word: "Set for later", bg: "#E6F0FC", fg: "#1C579F", icon: <CalendarClock size={15} /> };
  }
  switch (c.status) {
    case "running":
      return { word: "Sending", bg: "#E0F5E6", fg: "#005C4B", icon: <RotateCw size={15} className="la-spin" /> };
    case "paused":
      return { word: "Paused", bg: "#FFF1D6", fg: "#8A5200", icon: <Pause size={15} /> };
    case "stopped":
      return { word: "Stopped", bg: "#E8EDEA", fg: "#3B4A54", icon: <Square size={13} /> };
    case "failed":
      return { word: "Could not send", bg: "#FDEAE7", fg: "#B3261A", icon: <CircleAlert size={15} /> };
    default:
      return { word: "Done", bg: "#E0F5E6", fg: "#005C4B", icon: <Check size={16} /> };
  }
}

export function StateBadge({ c }: { c: BulkCampaign }) {
  const s = campaignState(c);
  return (
    <span className="la-temp" style={{ background: s.bg, color: s.fg }}>
      {s.icon}
      {s.word}
    </span>
  );
}

/** The server's own note, when it says more than the state (an error, "waiting for shop hours"). */
export const campaignNote = (c: BulkCampaign) => (c.status_note && !/^starts at /i.test(c.status_note) ? c.status_note : null);

export const isLive = (c: BulkCampaign) => c.status === "running" || c.status === "paused";

export type RecipientFilter = "all" | "delivered" | "read" | "failed" | "waiting";
export const recipientIn = (r: Pick<BulkRecipient, "status">, f: RecipientFilter) =>
  f === "all" ||
  (f === "delivered" && (r.status === "delivered" || r.status === "read")) ||
  (f === "read" && r.status === "read") ||
  (f === "failed" && r.status === "failed") ||
  (f === "waiting" && (r.status === "pending" || r.status === "skipped"));
