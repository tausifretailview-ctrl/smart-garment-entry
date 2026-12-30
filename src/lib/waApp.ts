import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import { describeBulkFailure } from "@/utils/bulkWhatsAppFailure";
import { getWhatsAppErrorHint } from "@/utils/whatsappErrorHints";
import { isMenuPermissionGranted } from "@/lib/menuPermissions";

/**
 * WhatsApp phone app ("Ezzy Messages", /<shop>/whatsapp-app): who may use it, the words it shows
 * and the sums behind its charts. No reads here (src/lib/data/waApp.ts).
 */

export const WA_APP_NAME = "Ezzy Messages";
export const waAppHomePath = (slug: string) => `/${String(slug ?? "").trim()}/whatsapp-app`;
/** In place of a shop: the software owner's view of every shop, /platform-admin/whatsapp-app. */
export const WA_OWNER_SLUG = "platform-admin";
export const waAppLoginPath = (slug: string) => `/${String(slug ?? "").trim()}/whatsapp-app-login`;

// ── Who may use what ───────────────────────────────────────────────────────────────────────

export type WaAppAccess = {
  /** Owner or manager: link the shop's number, waiting bills, send again. */
  manage: boolean;
  /** Message logs and analysis. */
  logs: boolean;
  /** Bulk messages from the login's own number. */
  bulk: boolean;
  /** Customers' replies to the shop's number, and answering them. */
  inbox: boolean;
};

/**
 * Same rules as the computer: WhatsApp Logs, WhatsApp Inbox and Bulk WhatsApp follow User Rights, bulk also needs
 * the shop's Settings → WhatsApp → Bulk WhatsApp switch (a WhatsApp-only shop needs no switch), and
 * the bulk-whatsapp function checks the right again on every call.
 */
export function waAppAccess(input: {
  role: string | null | undefined;
  organizationType?: string | null;
  permissions: Parameters<typeof isMenuPermissionGranted>[0];
  bulkEnabled: boolean;
}): WaAppAccess {
  const { role, permissions, bulkEnabled } = input;
  const whatsappOnlyShop = input.organizationType === "whatsapp";
  const manage = role === "admin" || role === "manager";
  const has = (id: string) => permissions !== null && isMenuPermissionGranted(permissions, id);
  return {
    manage: manage && !whatsappOnlyShop,
    logs: !whatsappOnlyShop && !!role && (manage || has("whatsapp_logs")),
    bulk: !!role && (bulkEnabled || whatsappOnlyShop) && (role === "admin" || permissions === null || has("bulk_whatsapp")),
    inbox: !whatsappOnlyShop && !!role && (manage || has("whatsapp_inbox")),
  };
}

export const canOpenWaApp = (a: WaAppAccess) => a.logs || a.bulk || a.inbox;

// ── Numbers of a period ────────────────────────────────────────────────────────────────────

/** One shop's day in whatsapp_message_stats. A message is counted in one status column only. */
export type DayStat = {
  organization_id: string;
  stat_date: string;
  total_count: number;
  sent_count: number;
  delivered_count: number;
  read_count: number;
  failed_count: number;
  pending_count: number;
};

export type Totals = {
  /** Every message made, sent or not. */
  all: number;
  /** WhatsApp took it: sent, delivered or read. */
  out: number;
  /** Reached the phone (delivered or read). */
  delivered: number;
  read: number;
  failed: number;
  waiting: number;
};

export function sumStats(rows: readonly DayStat[]): Totals {
  const t: Totals = { all: 0, out: 0, delivered: 0, read: 0, failed: 0, waiting: 0 };
  for (const r of rows) {
    t.all += r.total_count || 0;
    t.out += (r.sent_count || 0) + (r.delivered_count || 0) + (r.read_count || 0);
    t.delivered += (r.delivered_count || 0) + (r.read_count || 0);
    t.read += r.read_count || 0;
    t.failed += r.failed_count || 0;
    t.waiting += r.pending_count || 0;
  }
  return t;
}

/** Whole percent; 0 only when nothing, 100 only when all. */
export function percent(part: number, whole: number): number {
  if (whole <= 0 || part <= 0) return 0;
  if (part >= whole) return 100;
  return Math.min(99, Math.max(1, Math.round((part / whole) * 100)));
}

export const num = (n: number) => Math.round(n || 0).toLocaleString("en-IN");
export const dayText = (d: Date) => format(d, "yyyy-MM-dd");
export const shiftDay = (day: string, by: number) => dayText(addDays(parseISO(day), by));

export type Period = 7 | 30 | 90;
/** The last `days` days with today, and the same number of days before them. */
export function periodDays(today: string, days: number) {
  const from = shiftDay(today, -(days - 1));
  return { from, to: today, prevFrom: shiftDay(from, -days), prevTo: shiftDay(from, -1) };
}

export type Column = { key: string; from: string; to: string; out: number; failed: number };

/** Chart columns from `from` to `to`: a day each, or 7 days each for a long period. */
export function dayColumns(rows: readonly DayStat[], from: string, to: string, step: 1 | 7 = 1): Column[] {
  const cols: Column[] = [];
  // Whole weeks counted back from today, so the last column is never a short week.
  const days = differenceInCalendarDays(parseISO(to), parseISO(from)) + 1;
  let start = step === 1 ? from : shiftDay(from, -((step - (days % step)) % step));
  while (start <= to) {
    const end = shiftDay(start, step - 1);
    cols.push({ key: start, from: start < from ? from : start, to: end, out: 0, failed: 0 });
    start = shiftDay(end, 1);
  }
  for (const r of rows) {
    if (r.stat_date < from || r.stat_date > to) continue;
    const c = cols.find((x) => r.stat_date >= x.from && r.stat_date <= x.to);
    if (!c) continue;
    c.out += (r.sent_count || 0) + (r.delivered_count || 0) + (r.read_count || 0);
    c.failed += r.failed_count || 0;
  }
  return cols;
}

/** "12% more than the 30 days before", or null when there is nothing to compare. */
export function changeText(now: number, before: number, days: number): { text: string; up: boolean } | null {
  if (before <= 0) return null;
  const diff = Math.round(((now - before) / before) * 100);
  if (diff === 0) return { text: `Same as the ${days} days before`, up: true };
  return { text: `${Math.abs(diff)}% ${diff > 0 ? "more" : "less"} than the ${days} days before`, up: diff > 0 };
}

// ── One message ────────────────────────────────────────────────────────────────────────────

export type MessageStatus = "pending" | "sent" | "delivered" | "read" | "failed" | "retried";

export const STATUS_WORD: Record<MessageStatus, string> = {
  pending: "Waiting",
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
  failed: "Not sent",
  retried: "Sent again",
};
export const statusWord = (s: string) => STATUS_WORD[s as MessageStatus] ?? s;

const TYPE_WORD: Record<string, string> = {
  sales_invoice: "Bill",
  sales_invoice_pdf: "Bill PDF",
  invoice: "Bill",
  invoice_pdf: "Bill PDF",
  document_attachment: "PDF file",
  quotation: "Quotation",
  sale_order: "Sale order",
  purchase_order: "Purchase order",
  stock_pick_list: "Pick list",
  payment_reminder: "Payment reminder",
  payment_receipt: "Payment receipt",
  fee_receipt: "Fee receipt",
  fee_reminder: "Fee reminder",
  owner_day_close: "Day close report",
  review_shopping: "Review request",
  low_rating_alert: "Low rating alert",
  gift_voucher: "Gift voucher",
  credit_note: "Credit note",
  manual_message: "Chat message",
  test: "Test message",
};

/** "Bill", "Payment reminder"… for a log's template type. */
export function messageTypeWord(type: string | null | undefined, referenceType?: string | null): string {
  if (referenceType && ["payment_receipt", "credit_note"].includes(referenceType)) return TYPE_WORD[referenceType];
  const t = String(type ?? "").trim();
  if (TYPE_WORD[t]) return TYPE_WORD[t];
  const plain = t.replace(/_/g, " ").trim();
  return plain ? plain[0].toUpperCase() + plain.slice(1) : "Message";
}

export type MessageGroup = "bills" | "orders" | "payments" | "other";
export const MESSAGE_GROUPS: ReadonlyArray<{ id: MessageGroup; label: string; types: readonly string[] }> = [
  { id: "bills", label: "Bills", types: ["sales_invoice", "sales_invoice_pdf", "invoice", "invoice_pdf", "document_attachment"] },
  { id: "orders", label: "Orders", types: ["quotation", "sale_order", "purchase_order", "stock_pick_list"] },
  { id: "payments", label: "Payments", types: ["payment_reminder", "payment_receipt", "fee_receipt", "fee_reminder"] },
  /** Everything not named above (reports, reviews, vouchers, tests). */
  { id: "other", label: "Other", types: [] },
];
export const NAMED_TYPES = MESSAGE_GROUPS.flatMap((g) => g.types);

/** "98765 43210", or "+971 …" digits for another country. */
export function showPhone(phone: string | null | undefined): string {
  const d = String(phone ?? "").replace(/\D/g, "");
  const ten = d.length === 12 && d.startsWith("91") ? d.slice(2) : d.length === 11 && d.startsWith("0") ? d.slice(1) : d;
  if (ten.length === 10) return `${ten.slice(0, 5)} ${ten.slice(5)}`;
  return d ? `+${d}` : "";
}

/** Digits for wa.me: 10-digit numbers get 91. */
export function chatNumber(phone: string | null | undefined): string {
  const d = String(phone ?? "").replace(/\D/g, "");
  return d.length === 10 ? `91${d}` : d.length === 11 && d.startsWith("0") ? `91${d.slice(1)}` : d;
}

/** Two letters for the round picture; "" when there is no name to take them from. */
export function initials(name: string | null | undefined): string {
  const words = String(name ?? "").replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || /^\d+$/.test(words.join(""))) return "";
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]).toUpperCase();
}

/** "Today", "Yesterday", "Tomorrow" or "Mon, 21 Dec". */
export function dayWord(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === shiftDay(today, -1)) return "Yesterday";
  if (day === shiftDay(today, 1)) return "Tomorrow";
  return format(parseISO(day), day.slice(0, 4) === today.slice(0, 4) ? "EEE, d MMM" : "d MMM yyyy");
}

export const clock = (iso: string | null | undefined) => (iso ? format(new Date(iso), "h:mm a") : "");

/** "Today, 4:05 PM" */
export const whenWord = (iso: string, today: string) => `${dayWord(dayText(new Date(iso)), today)}, ${clock(iso)}`;

// ── Why a message did not go ───────────────────────────────────────────────────────────────

export type Failure = {
  label: string;
  hint: string;
  /** What fixes it: link the number again, recharge, or nothing here. */
  fix?: "link" | "recharge";
};

/** In plain words, for the owner on a phone. */
export function whyNotSent(error: string | null | undefined, providerResponse?: unknown, provider?: string | null): Failure {
  const raw = String(error ?? "").trim();
  const all = `${raw} ${providerResponse ? JSON.stringify(providerResponse) : ""}`;
  if (/not connected|scan the qr|logged out|not linked/i.test(all)) {
    return { label: "WhatsApp was logged out", hint: "Your number was not linked at that time. Link it, then send this again.", fix: "link" };
  }
  if (/recharge|validity is over|balance is over/i.test(all)) {
    return { label: "Message balance over", hint: "Your WhatsApp message balance was over or expired. Contact Ezzy ERP to recharge.", fix: "recharge" };
  }
  if (/daily send limit|daily limit/i.test(all)) {
    return { label: "Daily limit reached", hint: "The day's limit keeps your number safe from a WhatsApp ban. Send this again tomorrow." };
  }
  if (/not configured|not set up|not reachable|fetch failed|bad gateway/i.test(all)) {
    return { label: "WhatsApp server was offline", hint: "The message could not reach the WhatsApp server. Send it again." };
  }
  if (/not on whatsapp|undeliverable|131026|not a whatsapp|not registered/i.test(all)) {
    return { label: "Not on WhatsApp", hint: "This number has no WhatsApp account, or it is typed wrong." };
  }
  // Old provider texts keep the computer page's words.
  const known = getWhatsAppErrorHint(error, providerResponse, provider);
  if (known) return { label: known.title, hint: known.reason };
  const plain = describeBulkFailure(raw);
  if (plain) return { label: plain.label, hint: plain.hint };
  return { label: "Not sent", hint: "WhatsApp gave no reason. Send it again." };
}

/** Failed messages by reason, the most common first. */
export function countReasons(rows: readonly Failure[]): { label: string; hint: string; count: number }[] {
  const m = new Map<string, { label: string; hint: string; count: number }>();
  for (const r of rows) {
    const old = m.get(r.label);
    if (old) old.count += 1;
    else m.set(r.label, { label: r.label, hint: r.hint, count: 1 });
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
}

// ── Search ─────────────────────────────────────────────────────────────────────────────────

/** The `or=` filter for the logs search: the number, or words of the message (bill no., name). */
export function searchFilter(typed: string): string | null {
  const text = typed.trim().replace(/\s+/g, " ");
  if (text.length < 2) return null;
  // In a quoted PostgREST value only " and \ need a backslash; % and _ are ilike wildcards.
  const safe = text.replace(/[\\%_]/g, "\\$&").replace(/[\\"]/g, "\\$&");
  const parts = [`message.ilike."%${safe}%"`];
  const digits = text.replace(/\D/g, "");
  if (digits.length >= 3 && /^[\d\s+()-]+$/.test(text)) parts.push(`phone_number.ilike."%${digits}%"`);
  return parts.join(",");
}

// ── Linking ────────────────────────────────────────────────────────────────────────────────

export type LinkState = "connected" | "connecting" | "qr" | "disconnected" | "logged_out";

/** WhatsApp's own address of its Linked devices page (the link inside its QR codes). */
export const LINKED_DEVICES_URL = "https://wa.me/settings/linked_devices";

/** "ABCD-1234" (or without the dash) as eight characters; [] until the server gave a code. */
export function codeLetters(code: string | null | undefined): string[] {
  const c = String(code ?? "").replace(/[^a-z0-9]/gi, "").toUpperCase();
  return c.length === 8 ? [...c] : [];
}

/** A number good enough to ask a code for: 10 digits, or with the country code. */
export function linkNumber(typed: string): string | null {
  let d = typed.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.length >= 10 && d.length <= 15 ? d : null;
}

// ── WhatsApp text: *bold*, _italic_, ~strike~ ──────────────────────────────────────────────

export type TextPart = { text: string; mark?: "b" | "i" | "s" };
const MARKS = { "*": "b", _: "i", "~": "s" } as const;

export function textParts(text: string): TextPart[] {
  const out: TextPart[] = [];
  const re = /(^|[\s([{"'.,:;!?*_~-])([*_~])(?=\S)([^\n]*?\S)\2(?=$|[\s)\]}"'.,:;!?*_~-])/g;
  let at = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const start = m.index + m[1].length;
    if (start > at) out.push({ text: text.slice(at, start) });
    out.push({ text: m[3], mark: MARKS[m[2] as keyof typeof MARKS] });
    at = re.lastIndex;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
