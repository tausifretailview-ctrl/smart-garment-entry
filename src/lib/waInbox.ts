import { chatNumber, showPhone } from "@/lib/waApp";
import type { InboxChat } from "@/components/bulk-whatsapp/bulkWhatsAppApi";

/**
 * Inbox of the WhatsApp phone app: chats of the shop's bill number (whatsapp_conversations) and of
 * the login's own bulk number (bulk_whatsapp_chats) in one list. Words, order and filters only; the
 * reads are in src/lib/data/waInbox.ts.
 */

/** What a customer sent besides text; the picture itself stays in WhatsApp on the phone. */
export const MEDIA_WORD: Record<string, string> = {
  image: "Photo",
  video: "Video",
  audio: "Voice message",
  document: "File",
  sticker: "Sticker",
  location: "Location",
  contact: "Contact",
};

export type InboxSource = "shop" | "bulk";

export type InboxItem = {
  key: string;
  /** Id of the shop the customer wrote to. */
  shop: string;
  source: InboxSource;
  /** Where the chat opens. */
  to: string;
  phone: string;
  name: string | null;
  preview: string;
  /** Status of the shop's own last message; null when the customer wrote last. */
  mine: string | null;
  at: string;
  unread: number;
  tags: string[];
  /** A customer who has not written yet (found by search). */
  silent?: boolean;
};

export type ShopReplyRow = { conversation_id: string; message_type: string | null; message_text: string | null; sent_at: string };
export type ShopSentRow = ShopReplyRow & { status: string | null };
export type ShopChatRow = { id: string; organization_id: string; customer_phone: string; customer_name: string | null; last_message_at: string };

/** One line of a message: its text, or "Photo". The webhook saves a Meta photo's text as "[image]". */
export function messageLine(type: string | null, text: string | null): string {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (t && !/^\[[a-z_]+\]$/i.test(t)) return t;
  return MEDIA_WORD[String(type ?? "")] ?? "Message";
}

export const chatPath = (phone: string) => `inbox/${String(phone).replace(/\D/g, "")}`;

/** Chats of the bill number, each with its latest message from either side. */
export function shopInboxItems(input: {
  chats: readonly ShopChatRow[];
  replies: readonly ShopReplyRow[];
  sent: readonly ShopSentRow[];
  unread: Readonly<Record<string, number>>;
  /** Customer Master names by `nameKey`. */
  names: ReadonlyMap<string, string>;
}): InboxItem[] {
  const latest = <T extends ShopReplyRow>(rows: readonly T[]) => {
    const m = new Map<string, T>();
    for (const r of rows) if (!m.has(r.conversation_id) || m.get(r.conversation_id)!.sent_at < r.sent_at) m.set(r.conversation_id, r);
    return m;
  };
  const reply = latest(input.replies);
  const sent = latest(input.sent);
  return input.chats.flatMap((c) => {
    const theirs = reply.get(c.id);
    if (!theirs) return [];
    const ours = sent.get(c.id);
    const last = ours && ours.sent_at > theirs.sent_at ? ours : null;
    return [
      {
        key: `shop-${c.id}`,
        shop: c.organization_id,
        source: "shop" as const,
        to: chatPath(c.customer_phone),
        phone: c.customer_phone,
        name: input.names.get(nameKey(c.organization_id, c.customer_phone)) ?? cleanChatName(c.customer_name, c.customer_phone),
        preview: messageLine((last ?? theirs).message_type, (last ?? theirs).message_text),
        mine: last ? last.status || "sent" : null,
        at: (last ?? theirs).sent_at,
        unread: input.unread[c.id] ?? 0,
        tags: [],
      },
    ];
  });
}

export function bulkInboxItems(chats: readonly InboxChat[], shop: string): InboxItem[] {
  return chats.map((c) => ({
    key: `bulk-${c.id}`,
    shop,
    source: "bulk" as const,
    to: `bulk/replies/${c.id}`,
    phone: c.phone,
    name: cleanChatName(c.name, c.phone),
    preview: c.last_message_preview ?? "",
    mine: c.last_direction === "out" ? "sent" : null,
    at: c.last_message_at,
    unread: c.unread_count,
    tags: c.tags ?? [],
  }));
}

/** The last ten digits: how a customer is matched, whatever way the mobile was typed. */
export const tenDigits = (phone: string | null | undefined) => String(phone ?? "").replace(/\D/g, "").slice(-10);

/** A customer is known by mobile within one shop: two shops may have the same mobile under other names. */
export const nameKey = (shop: string, phone: string | null | undefined) => `${shop} ${tenDigits(phone)}`;

/** WhatsApp sometimes gives the number, "." or nothing as the name. */
export function cleanChatName(name: string | null | undefined, phone: string): string | null {
  const n = String(name ?? "").trim();
  if (!/\p{L}/u.test(n)) return null;
  return tenDigits(n) === tenDigits(phone) && /\d{10}/.test(n) ? null : n;
}

export const itemTitle = (i: Pick<InboxItem, "name" | "phone">) => i.name || showPhone(i.phone);

/** "all", "unread", "shop", "bulk" or a mark (tag) of the bulk chats; the latest first. */
export function filterInbox(items: readonly InboxItem[], show: string, search: string): InboxItem[] {
  const s = search.trim().toLowerCase();
  const digits = s.replace(/\D/g, "");
  return items
    .filter(
      (i) =>
        (show === "all" ||
          (show === "unread" ? i.unread > 0 : show === "shop" || show === "bulk" ? i.source === show : i.tags.some((t) => t.toLowerCase() === show.toLowerCase()))) &&
        (!s || (i.name ?? "").toLowerCase().includes(s) || (digits.length >= 3 && i.phone.includes(digits)) || i.preview.toLowerCase().includes(s)),
    )
    .sort((a, b) => b.at.localeCompare(a.at));
}

// ── One chat ───────────────────────────────────────────────────────────────────────────────

export type ShopMessage = {
  id: string;
  conversation_id: string;
  wamid: string | null;
  direction: string;
  message_type: string | null;
  message_text: string | null;
  status: string | null;
  sent_at: string;
  delivered_at: string | null;
  read_at: string | null;
};

/**
 * A message written here: shown at once, with a clock until WhatsApp has it. `waits` = the server
 * keeps it and sends it when the number is linked again, so it must not be sent by hand too.
 */
export type OutMessage = { key: string; text: string; at: string; state: "sending" | "sent" | "failed"; wamid?: string | null; error?: string; waits?: boolean };

export type ChatLine = {
  key: string;
  mine: boolean;
  text: string;
  /** "Photo", "Voice message"…, or the shop's own file. */
  file: string | null;
  at: string;
  status: string;
  error?: string;
  out?: OutMessage;
};

/** The same answer saved twice: the computer's Inbox adds its own row next to the server's. */
const sameMessage = (a: ShopMessage, b: ShopMessage) =>
  a.direction === b.direction &&
  (a.wamid && b.wamid ? a.wamid === b.wamid : a.message_text === b.message_text && Math.abs(Date.parse(a.sent_at) - Date.parse(b.sent_at)) < 15_000);

const RANK: Record<string, number> = { pending: 0, sent: 1, delivered: 2, read: 3 };

export function chatLines(messages: readonly ShopMessage[], out: readonly OutMessage[]): ChatLine[] {
  const rows = [...messages].sort((a, b) => a.sent_at.localeCompare(b.sent_at));
  const kept: ShopMessage[] = [];
  for (const m of rows) {
    const i = kept.findIndex((k) => sameMessage(k, m));
    if (i < 0) kept.push(m);
    else if ((RANK[m.status ?? ""] ?? 0) > (RANK[kept[i].status ?? ""] ?? 0)) kept[i] = { ...kept[i], status: m.status };
  }
  const lines = kept.map((m): ChatLine => {
    const mine = m.direction === "outbound";
    const text = String(m.message_text ?? "").trim();
    const onlyKind = /^\[[a-z_]+\]$/i.test(text);
    const word = MEDIA_WORD[String(m.message_type ?? "")] ?? null;
    return {
      key: m.id,
      mine,
      text: onlyKind ? "" : text,
      file: word ? (mine && m.message_type === "document" ? "PDF" : word) : onlyKind ? "Message" : null,
      at: m.sent_at,
      status: m.status ?? "sent",
    };
  });
  const saved = new Set(kept.map((m) => m.wamid).filter(Boolean));
  for (const o of out) {
    if (o.wamid && saved.has(o.wamid)) continue;
    lines.push({ key: o.key, mine: true, text: o.text, file: null, at: o.at, status: o.state === "sending" ? "pending" : o.state, error: o.error, out: o });
  }
  return lines;
}

/** Meta (WhatsApp's own API): a free text goes only within 24 hours of the customer's last message. */
export function metaWindowOpen(messages: readonly Pick<ShopMessage, "direction" | "sent_at">[], now: number): boolean {
  return messages.some((m) => m.direction === "inbound" && now - Date.parse(m.sent_at) < 24 * 3_600_000);
}

/** The server keeps what failed because the number was not linked, and sends it after the next link. */
export const waitsForLink = (error: string) => /not connected|logged out|not linked/i.test(error);

/** Why an answer did not go, in one line. */
export function whyAnswerFailed(error: string): string {
  if (waitsForLink(error)) return "WhatsApp is not linked. This goes by itself once the number is linked again.";
  if (/re-?engagement|24 ?hours?|131047|131026.*window/i.test(error)) return "WhatsApp allows a free message only within 24 hours of the customer’s last one.";
  if (/integration is disabled/i.test(error)) return "WhatsApp sending is turned off for this shop.";
  if (/recharge|balance is over|validity/i.test(error)) return "Your message balance is over. Contact Ezzy ERP to recharge.";
  if (/daily send limit/i.test(error)) return "Today’s limit is reached. Send this tomorrow.";
  if (/failed to (fetch|send a request)|network/i.test(error)) return "No internet. Try again.";
  return error;
}

/** Typed text that is a full mobile number (new chat), in the form WhatsApp wants. */
export function typedNumber(text: string): string | null {
  if (!/^[\d\s+()-]+$/.test(text.trim())) return null;
  // "+65 9123 4567" has ten digits in all and would be taken for an Indian mobile: not from here.
  if (text.trim().startsWith("+") && text.replace(/\D/g, "").length === 10) return null;
  const n = chatNumber(text);
  return n.length >= 11 && n.length <= 15 ? n : null;
}
