import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import { isLeadActive, leadSourceLabel, type Lead, type LeadStage, type LeadTemperature } from "@/lib/data/leads";
import { mobileDigits } from "@/utils/mobileNumberValidation";

/**
 * Leads app (Dec 2026, SQL 233): the phone app for Sales → Leads at /{shop}/leads-app (login
 * /{shop}/leads-app-login). Access is the "Leads App Access" switch in Employee Master
 * (employees.leads_app_access); the owner and managers can always open it. This file holds the
 * parts without screens or database: dates, lists, message texts, quotation amounts, reports.
 */

export const SQL233_HINT = "Run SQL 233 (Leads app) in the database to use this.";

type DbError = { code?: string; message?: string } | null | undefined;

/** True when the error says SQL 233 is not run yet (a new column, table or function missing). */
export function isMissingLeadsAppSql(e: unknown): boolean {
  const err = e as DbError;
  if (!err) return false;
  const msg = err.message || "";
  const missing =
    ["42703", "42P01", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(err.code ?? "") ||
    /does not exist|could not find|schema cache/i.test(msg);
  return missing && /leads_app|lead_app_settings|temperature|\bstage\b|lead_id|\bkind\b|\boutcome\b|quotation_id/i.test(msg);
}

export const leadsAppHomePath = (slug: string) => `/${String(slug ?? "").trim()}/leads-app`;

/** Message the owner sends a staff member from Employee Master. */
export function leadsAppInviteText(employeeName: string | null | undefined, shopName: string | null | undefined, link: string): string {
  return [
    `Hi ${employeeName || ""}, your ${shopName || ""} Leads app:`.replace(/\s+/g, " "),
    `1. Open this link in Chrome on your phone: ${link}`,
    "2. Log in with your mobile number and the password the owner gave you.",
    "3. Tap \"Install Leads app\" to get the violet icon on your phone.",
    "4. Today shows whom to call. Tap + to add a new lead.",
  ].join("\n");
}

// ── Money and names ────────────────────────────────────────────────────────────────────────

export const rupees = (n: number | null | undefined) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;

/** ₹85,000 · ₹1.2 L · ₹2.35 Cr, for the small boxes. */
export function shortRupees(n: number): string {
  const trim = (x: number) => x.toFixed(2).replace(/\.?0+$/, "");
  if (n >= 1e7) return `₹${trim(n / 1e7)} Cr`;
  if (n >= 1e5) return `₹${trim(n / 1e5)} L`;
  return rupees(n);
}

export function leadInitials(name: string): string {
  const words = name.replace(/[^\p{L}\p{M}\p{N} ]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "L";
}

/** 98765 43210; anything that is not a 10-digit number stays as typed. */
export function showMobile(mobile: string | null | undefined): string {
  const d = mobileDigits(mobile);
  return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : String(mobile ?? "").trim();
}

// ── Follow-up dates ────────────────────────────────────────────────────────────────────────

/** 11 AM · 4:30 PM ("" when there is no time). */
export function showTime(time: string | null | undefined): string {
  const m = /^(\d{2}):(\d{2})/.exec(String(time ?? ""));
  if (!m) return "";
  const h = Number(m[1]);
  return `${h % 12 || 12}${m[2] === "00" ? "" : `:${m[2]}`} ${h < 12 ? "AM" : "PM"}`;
}

export function showDay(date: string, today: string): string {
  const off = differenceInCalendarDays(parseISO(date), parseISO(today));
  if (off === 0) return "Today";
  if (off === 1) return "Tomorrow";
  if (off === -1) return "Yesterday";
  const d = parseISO(date);
  return format(d, date.slice(0, 4) === today.slice(0, 4) ? "d MMM" : "d MMM yyyy");
}

export const showWhen = (date: string, time: string | null | undefined, today: string) =>
  [showDay(date, today), showTime(time)].filter(Boolean).join(", ");

export type LeadDue = { text: string; tone: "late" | "today" | "later" | "won" | "lost" | "none"; late: boolean };

/** The follow-up line of a lead: "Late by 2 days", "Today, 4:30 PM", "3 Jan, 11 AM", "Confirmed". */
export function leadDue(l: Pick<Lead, "status" | "follow_up_date" | "follow_up_time">, today: string): LeadDue {
  if (l.status === "confirmed") return { text: "Confirmed", tone: "won", late: false };
  if (l.status === "cancelled") return { text: "Cancelled", tone: "lost", late: false };
  if (!l.follow_up_date) return { text: "No follow-up date", tone: "none", late: false };
  const days = differenceInCalendarDays(parseISO(today), parseISO(l.follow_up_date));
  if (days > 0) return { text: `Late by ${days} ${days === 1 ? "day" : "days"}`, tone: "late", late: true };
  return { text: showWhen(l.follow_up_date, l.follow_up_time, today), tone: days === 0 ? "today" : "later", late: false };
}

const TEMP_ORDER: Record<string, number> = { hot: 0, warm: 1, cold: 2 };
const tempRank = (t: LeadTemperature | null) => (t ? TEMP_ORDER[t] : 3);

/** Late leads (oldest first) and today's leads (by time, no time last, then Hot first). */
export function todayLists(leads: readonly Lead[], today: string): { late: Lead[]; today: Lead[] } {
  const due = leads.filter((l) => isLeadActive(l.status) && !!l.follow_up_date && l.follow_up_date <= today);
  const byTime = (a: Lead, b: Lead) =>
    (a.follow_up_time ?? "99").localeCompare(b.follow_up_time ?? "99") || tempRank(a.temperature) - tempRank(b.temperature) || a.name.localeCompare(b.name);
  return {
    late: due.filter((l) => l.follow_up_date! < today).sort((a, b) => a.follow_up_date!.localeCompare(b.follow_up_date!) || byTime(a, b)),
    today: due.filter((l) => l.follow_up_date === today).sort(byTime),
  };
}

export const FOLLOW_DAYS: ReadonlyArray<{ days: number; label: string }> = [
  { days: 1, label: "Tomorrow" },
  { days: 3, label: "3 days" },
  { days: 7, label: "1 week" },
  { days: 15, label: "15 days" },
];
export const FOLLOW_TIMES = ["11:00", "13:00", "16:00", "18:00"] as const;
export const dayAfter = (today: string, days: number) => format(addDays(parseISO(today), days), "yyyy-MM-dd");

/** The time one hour from now, rounded up to 5 minutes ("After 1 hour" on a phone alert). */
export function afterOneHour(now: Date): { date: string; time: string } {
  const step = 5 * 60_000;
  const d = new Date(Math.ceil((now.getTime() + 60 * 60_000) / step) * step);
  return { date: format(d, "yyyy-MM-dd"), time: format(d, "HH:mm") };
}

/** Days of a month's calendar, Monday first, whole weeks. */
export function calendarDays(month: string): string[] {
  const first = parseISO(`${month}-01`);
  const lead = (first.getDay() + 6) % 7;
  const start = addDays(first, -lead);
  const inMonth = differenceInCalendarDays(parseISO(`${nextMonth(month)}-01`), first);
  const cells = Math.ceil((lead + inMonth) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => format(addDays(start, i), "yyyy-MM-dd"));
}
export function nextMonth(month: string, by = 1): string {
  const [y, m] = month.split("-").map(Number);
  return format(new Date(y, m - 1 + by, 1), "yyyy-MM");
}
export const monthName = (month: string) => format(parseISO(`${month}-01`), "MMMM yyyy");

// ── Stages, filters, search ────────────────────────────────────────────────────────────────

/** 0 New, 1 Talking, 2 Quotation, 3 Confirmed. */
export function stageIndex(l: Pick<Lead, "status" | "stage">): 0 | 1 | 2 | 3 {
  if (l.status === "confirmed") return 3;
  return l.stage === "quotation" ? 2 : l.stage === "talking" ? 1 : 0;
}
export const STAGE_STEPS = ["New", "Talking", "Quotation", "Confirmed"] as const;
export const STAGE_BY_INDEX: readonly LeadStage[] = ["new", "talking", "quotation"];

export type LeadFilter = "all" | "hot" | "late" | "quote" | "hold" | "confirmed" | "cancelled";
export const LEAD_FILTERS: ReadonlyArray<{ id: LeadFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "hot", label: "Hot" },
  { id: "late", label: "Late" },
  { id: "quote", label: "Quotation sent" },
  { id: "hold", label: "Hold" },
  { id: "confirmed", label: "Confirmed" },
  { id: "cancelled", label: "Cancelled" },
];

export function matchesFilter(l: Lead, filter: LeadFilter, today: string): boolean {
  switch (filter) {
    case "hot":
      return l.temperature === "hot" && isLeadActive(l.status);
    case "late":
      return leadDue(l, today).late;
    case "quote":
      return l.status === "open" && l.stage === "quotation";
    case "hold":
    case "confirmed":
    case "cancelled":
      return l.status === filter;
    default:
      return true;
  }
}

/** Every typed word must be found in the name, item, city or number. */
export function searchLeads(leads: readonly Lead[], query: string): Lead[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...leads];
  const allDigits = query.replace(/\D/g, "");
  return leads.filter((l) => {
    const mobile = String(l.mobile ?? "").replace(/\D/g, "");
    if (allDigits.length >= 3 && /^[\d\s+()-]+$/.test(query.trim())) return mobile.includes(allDigits);
    const text = `${l.name} ${l.requirement ?? ""} ${l.city ?? ""} ${mobile}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** The leads list: what needs a call first (late, today, then later), closed leads last. */
export function sortLeadsForList(leads: readonly Lead[]): Lead[] {
  return [...leads].sort((a, b) => {
    const active = Number(isLeadActive(b.status)) - Number(isLeadActive(a.status));
    if (active) return active;
    if (!isLeadActive(a.status)) return (b.closed_at ?? b.created_at).localeCompare(a.closed_at ?? a.created_at);
    return (
      (a.follow_up_date ?? "9999").localeCompare(b.follow_up_date ?? "9999") ||
      (a.follow_up_time ?? "99").localeCompare(b.follow_up_time ?? "99") ||
      b.created_at.localeCompare(a.created_at)
    );
  });
}

/** Another lead with the same mobile number (open ones first). */
export function leadWithMobile(leads: readonly Lead[], mobile: string, exceptId?: string | null): Lead | null {
  const d = mobileDigits(mobile);
  if (d.length < 8) return null;
  const same = leads.filter((l) => l.id !== exceptId && mobileDigits(l.mobile) === d);
  return same.find((l) => isLeadActive(l.status)) ?? same[0] ?? null;
}

// ── Follow-up results and reasons ──────────────────────────────────────────────────────────

export type LeadOutcome = "interested" | "later" | "no_answer" | "wants_quotation" | "will_visit" | "not_interested";
export const LEAD_OUTCOMES: ReadonlyArray<{ id: LeadOutcome; label: string }> = [
  { id: "interested", label: "Interested" },
  { id: "later", label: "Call later" },
  { id: "no_answer", label: "No answer" },
  { id: "wants_quotation", label: "Wants quotation" },
  { id: "will_visit", label: "Will visit shop" },
  { id: "not_interested", label: "Not interested" },
];
export const outcomeLabel = (id: string | null | undefined) => LEAD_OUTCOMES.find((o) => o.id === id)?.label ?? null;

export const CANCEL_REASONS = ["Price too high", "Bought elsewhere", "No reply", "Not needed now"] as const;
export const HOLD_REASONS = ["Will buy later", "Waiting for family", "Waiting for payment", "Travelling"] as const;

// ── Ready WhatsApp messages ────────────────────────────────────────────────────────────────

export type MessageKind = "hello" | "follow" | "quote" | "visit" | "thanks";
export type MessageLang = "en" | "hi" | "mr";
export const MESSAGE_KINDS: ReadonlyArray<{ id: MessageKind; label: string }> = [
  { id: "hello", label: "First hello" },
  { id: "follow", label: "Follow-up" },
  { id: "quote", label: "Quotation" },
  { id: "visit", label: "Visit shop" },
  { id: "thanks", label: "Thank you" },
];
export const MESSAGE_LANGS: ReadonlyArray<{ id: MessageLang; label: string }> = [
  { id: "en", label: "English" },
  { id: "hi", label: "हिंदी" },
  { id: "mr", label: "मराठी" },
];

/** Which ready message the sheet opens on. */
export function leadStageForMessage(l: Pick<Lead, "status" | "stage">, withQuotation: boolean): MessageKind {
  if (withQuotation) return "quote";
  if (l.status === "confirmed") return "thanks";
  return l.stage === "new" ? "hello" : "follow";
}

/** Words the shop can use in its own messages; each is filled in for the lead. */
export const MESSAGE_WORDS = ["[name]", "[items]", "[staff]", "[shop]", "[quotation]", "[amount]", "[valid till]"] as const;

export type MessageTexts = Partial<Record<MessageKind, Partial<Record<MessageLang, string>>>>;

export const DEFAULT_MESSAGES: Record<MessageKind, Record<MessageLang, string>> = {
  hello: {
    en: "Hello [name], thank you for your enquiry about [items]. This is [staff] from [shop]. When is a good time to talk?",
    hi: "नमस्ते [name], आपकी पूछताछ के लिए धन्यवाद। [shop] से [staff]। आपसे बात करने का सही समय कौन सा है?",
    mr: "नमस्कार [name], आपल्या चौकशीबद्दल धन्यवाद. [shop] मधून [staff]. आपल्याशी बोलण्यासाठी कोणती वेळ योग्य आहे?",
  },
  follow: {
    en: "Hello [name], this is [staff] from [shop] about your enquiry: [items]. Shall I call you today?",
    hi: "नमस्ते [name], [shop] से [staff]। आपकी पूछताछ के बारे में क्या आज आपको कॉल करूँ?",
    mr: "नमस्कार [name], [shop] मधून [staff]. आपल्या चौकशीबद्दल आज आपल्याला कॉल करू का?",
  },
  quote: {
    en: "Hello [name], here is our quotation [quotation] for [amount]. It is valid till [valid till]. Reply here if you want any change.",
    hi: "नमस्ते [name], हमारा कोटेशन [quotation], [amount], साथ में भेज रहे हैं। यह [valid till] तक मान्य है। कोई बदलाव चाहिए तो यहीं बताइए।",
    mr: "नमस्कार [name], आमचे कोटेशन [quotation], [amount], सोबत पाठवत आहोत. ते [valid till] पर्यंत वैध आहे. काही बदल हवा असल्यास इथेच कळवा.",
  },
  visit: {
    en: "Hello [name], we have kept some pieces ready for you. Please visit [shop]. Which day suits you?",
    hi: "नमस्ते [name], हमने आपके लिए कुछ पीस अलग रखे हैं। [shop] पर आइए। कौन सा दिन ठीक रहेगा?",
    mr: "नमस्कार [name], आम्ही तुमच्यासाठी काही पीस बाजूला ठेवले आहेत. [shop] मध्ये या. कोणता दिवस चालेल?",
  },
  thanks: {
    en: "Thank you [name] for your order with [shop]. We will message you when it is ready.",
    hi: "धन्यवाद [name], [shop] को ऑर्डर देने के लिए। ऑर्डर तैयार होने पर हम आपको मैसेज करेंगे।",
    mr: "धन्यवाद [name], [shop] ला ऑर्डर दिल्याबद्दल. ऑर्डर तयार झाल्यावर आम्ही तुम्हाला मेसेज करू.",
  },
};

/** Only known messages, trimmed, that differ from the ready ones. */
export function cleanMessageTexts(raw: unknown): MessageTexts {
  const out: MessageTexts = {};
  if (!raw || typeof raw !== "object") return out;
  for (const { id: kind } of MESSAGE_KINDS) {
    const byLang = (raw as Record<string, unknown>)[kind];
    if (!byLang || typeof byLang !== "object") continue;
    for (const { id: lang } of MESSAGE_LANGS) {
      const text = String((byLang as Record<string, unknown>)[lang] ?? "").trim().slice(0, 1000);
      if (text && text !== DEFAULT_MESSAGES[kind][lang]) (out[kind] ??= {})[lang] = text;
    }
  }
  return out;
}

export type MessageFill = {
  name: string;
  items?: string | null;
  staff?: string | null;
  shop: string;
  quotation?: string | null;
  amount?: number | null;
  validTill?: string | null;
};

/** The ready message for a lead. A word with nothing to fill in is left out with its joining word. */
export function leadMessage(kind: MessageKind, lang: MessageLang, fill: MessageFill, own: MessageTexts = {}): string {
  let t = own[kind]?.[lang] || DEFAULT_MESSAGES[kind][lang];
  const items = String(fill.items ?? "").trim().replace(/[.\s]+$/, "");
  if (items) {
    // "Kids T-shirts" reads "kids T-shirts" inside a sentence; codes and brand words stay.
    const inside = /^[A-Z][a-z]+(\s|,|$)/.test(items) ? items[0].toLowerCase() + items.slice(1) : items;
    t = t.split("[items]").join(inside);
  } else {
    t = t.replace(/(\s+(about|for|regarding)|:)?\s*\[items\]/gi, "");
  }
  const staff = String(fill.staff ?? "").trim();
  t = staff
    ? t.split("[staff]").join(staff)
    : t.replace(/\[staff\]\s+from\s+/gi, "").replace(/\s+(से|मधून)\s+\[staff\]/g, "").replace(/\s*\[staff\]/g, "");
  const quotation = String(fill.quotation ?? "").trim();
  const amount = fill.amount ? rupees(fill.amount) : "";
  t = quotation ? t.split("[quotation]").join(quotation) : t.replace(/\s*\[quotation\]/g, "");
  t = amount ? t.split("[amount]").join(amount) : t.replace(/(\s+for|,)?\s*\[amount\]/gi, "");
  t = fill.validTill
    ? t.split("[valid till]").join(format(parseISO(fill.validTill), "d MMM yyyy"))
    : t.replace(/\s*(It is valid till \[valid till\]\.|यह \[valid till\] तक मान्य है।|ते \[valid till\] पर्यंत वैध आहे\.)/g, "").replace(/\s*\[valid till\]/g, "");
  return t.split("[name]").join(fill.name.trim() || "Sir/Madam").split("[shop]").join(fill.shop.trim() || "our shop");
}

// ── Quotation ──────────────────────────────────────────────────────────────────────────────

export type QuoteTax = "inclusive" | "exclusive";
export type QuoteLine = {
  productId: string;
  variantId: string;
  name: string;
  size: string;
  color: string;
  barcode: string;
  hsn: string;
  rate: number;
  mrp: number;
  gst: number;
  qty: number;
  stock: number | null;
};

export type QuoteTotals = {
  /** Rate × qty of every line. */
  gross: number;
  discount: number;
  /** GST added on top (0 when the rates include GST). */
  gst: number;
  /** GST inside the rates, for "GST included". */
  gstInside: number;
  roundOff: number;
  net: number;
  pcs: number;
};

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Same amounts as Sales → Quotation with the discount % on every line; total in whole rupees. */
export function quoteTotals(lines: readonly QuoteLine[], discountPercent: number, tax: QuoteTax): QuoteTotals {
  let gross = 0;
  let after = 0;
  let gst = 0;
  let gstInside = 0;
  let pcs = 0;
  for (const l of lines) {
    const amount = l.rate * l.qty;
    const left = amount * (1 - discountPercent / 100);
    gross += amount;
    after += left;
    pcs += l.qty;
    if (tax === "exclusive") gst += (left * l.gst) / 100;
    else gstInside += left - left / (1 + l.gst / 100);
  }
  const net = Math.round(after + gst);
  const shown = { gross: r2(gross), discount: r2(gross - after), gst: r2(gst) };
  // From the printed amounts, so the paper adds up to the paisa.
  return { ...shown, gstInside: r2(gstInside), roundOff: r2(net - (shown.gross - shown.discount + shown.gst)), net, pcs };
}

export function quoteItemSub(l: Pick<QuoteLine, "size" | "color" | "stock">): string {
  const size = l.size && !/^(none|na|n\/a|-)$/i.test(l.size) ? `Size ${l.size}` : "";
  const stock = l.stock == null ? "" : `${l.stock} in stock`;
  return [size, l.color, stock].filter(Boolean).join(" · ");
}

/** The discount buttons: only what this staff may give. */
export function discountChoices(maxDiscount: number | null): number[] {
  const base = [0, 5, 10, 15];
  if (maxDiscount == null) return base;
  const list = base.filter((d) => d <= maxDiscount);
  if (!list.includes(maxDiscount) && maxDiscount > 0) list.push(maxDiscount);
  return list;
}

/** QT/26-27/42 → "QT/42" on small screens; other formats stay. */
export const shortQuoteNumber = (n: string) => n.replace(/^QT\/\d{2}-\d{2}\/(\d+)$/, "QT/$1");
export const quoteFileName = (n: string) => `Quotation_${n.replace(/[\\/:*?"<>|]+/g, "-")}.pdf`;

// ── Reports ────────────────────────────────────────────────────────────────────────────────

export type LeadsReport = {
  wonValue: number;
  won: number;
  closed: number;
  wonPercent: number;
  funnel: { label: string; count: number; percent: number }[];
  sources: { label: string; all: number; won: number }[];
  staff: { id: string | null; name: string; leads: number; late: number; won: number }[];
  lost: { reason: string; count: number }[];
};

export const localMonth = (iso: string | null) => (iso ? format(new Date(iso), "yyyy-MM") : "");

/**
 * One month: money and closed leads by the day they were closed; the funnel, sources and staff
 * by the day the lead came. "Late" is now, whatever the month.
 */
export function leadsReport(
  leads: readonly Lead[],
  month: string,
  today: string,
  staffName: (id: string | null) => string,
): LeadsReport {
  const closedNow = leads.filter((l) => !isLeadActive(l.status) && localMonth(l.closed_at) === month);
  const wonRows = closedNow.filter((l) => l.status === "confirmed");
  const came = leads.filter((l) => l.lead_date.slice(0, 7) === month);
  const at = (i: number) => came.filter((l) => stageIndex(l) >= i).length;
  const pct = (n: number) => (came.length ? Math.round((n / came.length) * 100) : 0);
  const funnel = [
    { label: "All leads", count: came.length },
    { label: "Talked", count: at(1) },
    { label: "Quotation sent", count: at(2) },
    { label: "Confirmed", count: at(3) },
  ].map((f) => ({ ...f, percent: pct(f.count) }));

  const sources = new Map<string, { label: string; all: number; won: number }>();
  for (const l of came) {
    const label = l.source ? leadSourceLabel(l.source) : "Not written";
    const s = sources.get(label) ?? { label, all: 0, won: 0 };
    s.all += 1;
    if (l.status === "confirmed") s.won += 1;
    sources.set(label, s);
  }

  const staff = new Map<string, LeadsReport["staff"][number]>();
  const person = (id: string | null) => {
    const key = id ?? "";
    const row = staff.get(key) ?? { id, name: id ? staffName(id) : "Not given", leads: 0, late: 0, won: 0 };
    staff.set(key, row);
    return row;
  };
  for (const l of came) person(l.assigned_employee_id).leads += 1;
  for (const l of leads) if (leadDue(l, today).late) person(l.assigned_employee_id).late += 1;
  for (const l of wonRows) person(l.assigned_employee_id).won += 1;

  const lost = new Map<string, number>();
  for (const l of closedNow) {
    if (l.status !== "cancelled") continue;
    const reason = l.status_reason?.trim() || "No reason written";
    lost.set(reason, (lost.get(reason) ?? 0) + 1);
  }

  return {
    wonValue: wonRows.reduce((a, l) => a + (l.expected_value ?? 0), 0),
    won: wonRows.length,
    closed: closedNow.length,
    wonPercent: closedNow.length ? Math.round((wonRows.length / closedNow.length) * 100) : 0,
    funnel,
    sources: [...sources.values()].sort((a, b) => b.won - a.won || b.all - a.all || a.label.localeCompare(b.label)),
    staff: [...staff.values()].sort((a, b) => b.won - a.won || b.leads - a.leads || a.name.localeCompare(b.name)),
    lost: [...lost].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  };
}

// ── New lead given to me ───────────────────────────────────────────────────────────────────

/**
 * Leads given to this staff member that this phone has not seen yet. First look (seen = null):
 * nothing rings, everything is remembered. A lead the person added themself never rings.
 */
export function newlyGivenLeads(
  seen: readonly string[] | null,
  leads: readonly Lead[],
  me: { userId?: string; employeeId?: string | null },
): { fresh: Lead[]; next: string[] } {
  const mine = me.employeeId ? leads.filter((l) => l.assigned_employee_id === me.employeeId && l.status === "open") : [];
  if (seen === null) return { fresh: [], next: mine.map((l) => l.id).slice(0, 1500) };
  const known = new Set(seen);
  const unseen = mine.filter((l) => !known.has(l.id));
  return {
    fresh: unseen.filter((l) => l.created_by !== me.userId),
    next: [...unseen.map((l) => l.id), ...seen].slice(0, 1500),
  };
}
