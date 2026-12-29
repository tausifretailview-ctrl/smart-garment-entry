/**
 * Official WhatsApp API (Meta Cloud API) for bulk offers: the rules that need no network, used by
 * the whatsapp-official / bulk-whatsapp functions, the Bulk WhatsApp page and the tests.
 *
 * A shop writes "Hi {name}, flat {offer} off". Meta stores it as "Hi {{name}}, flat {{offer}} off".
 * {name} is filled per customer, every other word in { } once for the whole campaign.
 */
export const META_API_VERSION = "v27.0";
export const GRAPH_URL = "https://graph.facebook.com";

/** Campaign note while Meta's 24-hour limit is used up. Shops are in India, so the time is IST. */
export function dailyLimitNote(limit: number, nextAt: string): string {
  const when = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "numeric", minute: "2-digit", hour12: true,
  }).format(new Date(nextAt));
  return `Meta's limit of ${limit.toLocaleString("en-IN")} customers a day is reached. The rest go by themselves from ${when}`;
}

export type HeaderType = "NONE" | "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT";
export type ParamFormat = "named" | "positional";

export interface OfficialButton {
  type: "URL" | "PHONE_NUMBER";
  text: string;
  /** Web link, or phone number with country code. */
  value: string;
}

export interface OfficialTemplateDraft {
  name: string;
  language: string;
  headerType: HeaderType;
  headerText?: string;
  body: string;
  /** Sample value per { } word; Meta's reviewers read the offer with these. */
  examples: Record<string, string>;
  footer?: string;
  buttons: OfficialButton[];
}

export interface OfficialTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  /** APPROVED, PENDING, REJECTED, PAUSED, DISABLED ... as Meta says it. */
  status: string;
  reason: string | null;
  headerType: HeaderType;
  headerText: string | null;
  /** With { } words, not Meta's {{ }}. */
  body: string;
  footer: string | null;
  buttons: { type: string; text: string; value?: string }[];
  format: ParamFormat;
  params: string[];
  /** Why this template cannot be sent from the page (made in WhatsApp Manager with other features). */
  unsupported: string | null;
}

export const TEMPLATE_LANGUAGES: { code: string; label: string }[] = [
  { code: "en", label: "English" },
  { code: "hi", label: "Hindi" },
  { code: "mr", label: "Marathi" },
  { code: "gu", label: "Gujarati" },
  { code: "bn", label: "Bengali" },
  { code: "ta", label: "Tamil" },
  { code: "te", label: "Telugu" },
  { code: "kn", label: "Kannada" },
  { code: "ml", label: "Malayalam" },
  { code: "pa", label: "Punjabi" },
  { code: "ur", label: "Urdu" },
];

export const BODY_MAX = 1024;
export const SHORT_MAX = 60;
export const BUTTON_TEXT_MAX = 25;
const PARAM_RE = /\{\s*([a-z][a-z0-9_]{0,29})\s*\}/gi;

/** The { } words of a text, once each, in order. */
export function placeholdersOf(text: string): string[] {
  const out: string[] = [];
  for (const m of String(text ?? "").matchAll(PARAM_RE)) {
    const key = m[1].toLowerCase();
    if (!out.includes(key)) out.push(key);
  }
  return out;
}

const toMetaText = (text: string) => text.replace(PARAM_RE, (_m, key: string) => `{{${key.toLowerCase()}}}`);
const fromMetaText = (text: string) => text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, "{$1}");

/** "Diwali Offer 2026!" → "diwali_offer_2026" (what Meta allows). */
export function templateSlug(name: string): string {
  return String(name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}

/** Everything Meta would refuse, in plain words, before it is sent for approval. */
export function templateProblems(d: OfficialTemplateDraft): string[] {
  const out: string[] = [];
  const body = String(d.body ?? "").trim();
  if (!templateSlug(d.name)) out.push("Give the offer a name in English letters or numbers");
  if (!body) out.push("Write the message");
  if (body.length > BODY_MAX) out.push(`The message can have at most ${BODY_MAX} letters`);
  if (/\{\{|\}\}/.test(body)) out.push("Use one bracket on each side, like {name}");
  else if (/[{}]/.test(body.replace(PARAM_RE, ""))) {
    out.push("A word in { } can only have English letters, numbers and _ , like {offer}");
  }
  const words = placeholdersOf(body);
  if (words.length) {
    const plain = body.replace(PARAM_RE, "\u0000");
    if (/^[\s\W]*\u0000/.test(plain) || /\u0000[\s\W]*$/.test(plain)) {
      out.push("Meta does not allow a { } word at the very start or end. Add a word before or after it");
    }
    if (/\u0000\s*\u0000/.test(plain)) out.push("Put some words between two { } words");
    const missing = words.filter((w) => !String(d.examples?.[w] ?? "").trim());
    if (missing.length) out.push(`Give a sample for ${missing.map((w) => `{${w}}`).join(", ")}`);
  }
  if (d.headerType === "TEXT") {
    const h = String(d.headerText ?? "").trim();
    if (!h) out.push("Write the heading, or pick No heading");
    else if (h.length > SHORT_MAX) out.push(`The heading can have at most ${SHORT_MAX} letters`);
    else if (/[{}*_~`\n]/.test(h)) out.push("The heading cannot have { }, * or _");
  }
  const footer = String(d.footer ?? "").trim();
  if (footer.length > SHORT_MAX) out.push(`The last line can have at most ${SHORT_MAX} letters`);
  if (/[{}]/.test(footer)) out.push("The last line cannot have { }");
  for (const b of d.buttons ?? []) {
    const label = b.type === "URL" ? "Website button" : "Call button";
    if (!b.text.trim()) out.push(`${label}: write what the button says`);
    if (b.text.trim().length > BUTTON_TEXT_MAX) out.push(`${label}: at most ${BUTTON_TEXT_MAX} letters`);
    if (b.type === "URL" && !/^https:\/\/[^\s{}]+\.[^\s{}]+$/i.test(b.value.trim())) {
      out.push("Website button: the link must start with https://");
    }
    if (b.type === "PHONE_NUMBER" && !/^\+?\d{10,15}$/.test(b.value.replace(/[\s-]/g, ""))) {
      out.push("Call button: give the full mobile number");
    }
  }
  if ((d.buttons ?? []).filter((b) => b.type === "URL").length > 1 || (d.buttons ?? []).filter((b) => b.type === "PHONE_NUMBER").length > 1) {
    out.push("Only one website button and one call button");
  }
  return out;
}

/** 10-digit Indian numbers get +91. */
export function buttonPhone(raw: string): string {
  const d = String(raw ?? "").replace(/\D/g, "");
  return `+${d.length === 10 ? `91${d}` : d}`;
}

/** The body of POST /{waba}/message_templates. `headerHandle`: Meta's handle of the sample poster. */
export function buildTemplateRequest(d: OfficialTemplateDraft, headerHandle: string | null): Record<string, unknown> {
  const components: Record<string, unknown>[] = [];
  if (d.headerType === "TEXT") {
    components.push({ type: "HEADER", format: "TEXT", text: String(d.headerText).trim() });
  } else if (d.headerType !== "NONE") {
    components.push({ type: "HEADER", format: d.headerType, example: { header_handle: [headerHandle] } });
  }
  const body = d.body.trim();
  const words = placeholdersOf(body);
  components.push({
    type: "BODY",
    text: toMetaText(body),
    ...(words.length
      ? { example: { body_text_named_params: words.map((w) => ({ param_name: w, example: cleanParam(d.examples[w]) })) } }
      : {}),
  });
  if (d.footer?.trim()) components.push({ type: "FOOTER", text: d.footer.trim() });
  if (d.buttons.length) {
    components.push({
      type: "BUTTONS",
      buttons: d.buttons.map((b) =>
        b.type === "URL"
          ? { type: "URL", text: b.text.trim(), url: b.value.trim() }
          : { type: "PHONE_NUMBER", text: b.text.trim(), phone_number: buttonPhone(b.value) },
      ),
    });
  }
  return {
    name: templateSlug(d.name),
    language: d.language,
    category: "MARKETING",
    parameter_format: "named",
    components,
  };
}

type RawComponent = { type?: string; format?: string; text?: string; buttons?: Record<string, unknown>[] };

/** One template as Meta lists it → what the page shows and sends. */
export function readMetaTemplate(raw: Record<string, unknown>): OfficialTemplate {
  const components = (Array.isArray(raw.components) ? raw.components : []) as RawComponent[];
  const part = (type: string) => components.find((c) => String(c.type).toUpperCase() === type);
  const header = part("HEADER");
  const format = String(header?.format ?? (header ? "TEXT" : "NONE")).toUpperCase();
  const known = ["NONE", "TEXT", "IMAGE", "VIDEO", "DOCUMENT"].includes(format);
  const body = fromMetaText(String(part("BODY")?.text ?? ""));
  const params: string[] = [];
  for (const m of body.matchAll(/\{([^{}]+)\}/g)) if (!params.includes(m[1])) params.push(m[1]);
  const buttons = (part("BUTTONS")?.buttons ?? []).map((b) => ({
    type: String(b.type ?? "").toUpperCase(),
    text: String(b.text ?? ""),
    value: b.url ? String(b.url) : b.phone_number ? String(b.phone_number) : undefined,
  }));
  const category = String(raw.category ?? "").toUpperCase();
  let unsupported: string | null = null;
  if (category === "AUTHENTICATION") unsupported = "OTP templates are not for offers";
  else if (!known || part("CAROUSEL") || part("LIMITED_TIME_OFFER")) unsupported = "Made with a WhatsApp feature this page does not send yet";
  else if (/\{\{/.test(String(header?.text ?? ""))) unsupported = "Its heading has a { } word";
  else if (buttons.some((b) => !["URL", "PHONE_NUMBER", "QUICK_REPLY"].includes(b.type) || /\{\{/.test(b.value ?? ""))) {
    unsupported = "It has a button this page does not send yet";
  }
  const reason = String(raw.rejected_reason ?? "").toUpperCase();
  return {
    id: String(raw.id ?? ""),
    name: String(raw.name ?? ""),
    language: String(raw.language ?? "en"),
    category,
    status: String(raw.status ?? "").toUpperCase(),
    reason: reason && reason !== "NONE" ? rejectionText(reason) : null,
    headerType: (known ? format : "NONE") as HeaderType,
    headerText: header?.text ? fromMetaText(header.text) : null,
    body,
    footer: part("FOOTER")?.text ?? null,
    buttons,
    format: String(raw.parameter_format ?? "").toLowerCase() === "named" || params.some((p) => !/^\d+$/.test(p)) ? "named" : "positional",
    params,
    unsupported,
  };
}

function rejectionText(reason: string): string {
  if (reason.includes("ABUSIVE")) return "Meta found the words abusive or misleading";
  if (reason.includes("INVALID_FORMAT")) return "Meta could not read the format. Check the { } words and the links";
  if (reason.includes("PROMOTIONAL") || reason.includes("INCORRECT_CATEGORY") || reason.includes("TAG_CONTENT")) return "Meta says the category is wrong";
  if (reason.includes("SCAM")) return "Meta found it looks like a scam. Remove odd links and big promises";
  return `Meta's reason: ${reason.toLowerCase().replace(/_/g, " ")}`;
}

/** Meta refuses line breaks, tabs and long gaps inside a filled word. */
export function cleanParam(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
}

/** Per customer: {name} (also {1} of templates made in WhatsApp Manager), the rest from the campaign. */
export function paramValue(key: string, values: Record<string, string>, name: string | null): string {
  if (key === "name") return cleanParam(name) || "Customer";
  const v = cleanParam(values[key]);
  // A word filled with "{name}" on the page also gives each customer's own name.
  return /^\{\s*name\s*\}$/i.test(v) ? cleanParam(name) || "Customer" : v;
}

/** Campaign words the page must ask for (all but {name}). */
export const campaignParams = (t: Pick<OfficialTemplate, "params">) => t.params.filter((p) => p !== "name");

/** The text a customer reads; {name} stays when `name` is undefined (for the report). */
export function fillTemplate(t: Pick<OfficialTemplate, "headerText" | "body" | "footer">, values: Record<string, string>, name?: string | null): string {
  const fill = (text: string) =>
    text.replace(/\{([^{}]+)\}/g, (whole, key: string) => {
      const isName = key === "name" || /^\{\s*name\s*\}$/i.test(cleanParam(values[key]));
      if (isName && name === undefined) return "{name}";
      return isName ? paramValue("name", values, name ?? null) : cleanParam(values[key]) || whole;
    });
  return [t.headerText ? `*${t.headerText}*` : "", fill(t.body), t.footer ? `_${t.footer}_` : ""].filter(Boolean).join("\n\n");
}

export interface OfficialMedia {
  url: string;
  type: string;
  name: string | null;
}

/** The body of POST /{phone}/messages. `ref` comes back in every status, so ticks find their row. */
export function buildTemplateMessage(input: {
  to: string;
  template: Pick<OfficialTemplate, "name" | "language" | "headerType" | "params" | "format">;
  values: Record<string, string>;
  customerName: string | null;
  media: OfficialMedia | null;
  ref: string;
}): Record<string, unknown> {
  const { template: t, media } = input;
  const components: Record<string, unknown>[] = [];
  if (media && t.headerType !== "NONE" && t.headerType !== "TEXT") {
    const kind = t.headerType.toLowerCase();
    components.push({
      type: "header",
      parameters: [{ type: kind, [kind]: kind === "document" ? { link: media.url, filename: media.name || "offer.pdf" } : { link: media.url } }],
    });
  }
  if (t.params.length) {
    components.push({
      type: "body",
      parameters: t.params.map((p) => ({
        type: "text",
        ...(t.format === "named" ? { parameter_name: p } : {}),
        text: paramValue(p, input.values, input.customerName),
      })),
    });
  }
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: input.to,
    type: "template",
    biz_opaque_callback_data: input.ref,
    template: { name: t.name, language: { code: t.language }, ...(components.length ? { components } : {}) },
  };
}

/** What Meta accepts as a template's poster. Null when fine. */
export function officialMediaProblem(headerType: HeaderType, type: string, size?: number): string | null {
  const mb = 1024 * 1024;
  if (headerType === "IMAGE") {
    if (!/^image\/(jpeg|png)$/.test(type)) return "Pick a JPG or PNG photo";
    if (size && size > 5 * mb) return "The photo must be under 5 MB";
  }
  if (headerType === "VIDEO") {
    if (type !== "video/mp4") return "Pick an MP4 video";
    if (size && size > 16 * mb) return "The video must be under 16 MB";
  }
  if (headerType === "DOCUMENT") {
    if (type !== "application/pdf") return "Pick a PDF";
    if (size && size > 16 * mb) return "The PDF must be under 16 MB";
  }
  return null;
}

export type MetaErrorKind =
  /** Not sent; try this number again in a little while. */
  | "retry"
  /** Nothing will go out until the shop fixes this: pause the campaign. */
  | "stop"
  /** Only this number failed. */
  | "number"
  /** The customer turned off offers from this shop. */
  | "optout";

export interface MetaError {
  kind: MetaErrorKind;
  text: string;
}

const RETRY = new Set([4, 80007, 130429, 131000, 131016, 131056, 131057, 133004, 2494100]);

/** Meta's error code in words a shop understands, and what the sender should do. */
export function readMetaError(code: number, message = "", httpStatus = 400): MetaError {
  const stop = (text: string): MetaError => ({ kind: "stop", text });
  const number = (text: string): MetaError => ({ kind: "number", text });
  if (RETRY.has(code)) return { kind: "retry", text: "Meta is busy" };
  if (code === 131042) return stop("Meta could not charge the payment card. Add or fix the payment method in WhatsApp Manager, then Resume");
  if (code === 190 || code === 0 || code === 3 || code === 10 || code === 131005 || (code >= 200 && code < 300)) {
    return stop("Meta says the connection has ended. Connect the official WhatsApp API again, then Resume");
  }
  if (code === 368 || code === 131031) return stop("Meta has restricted this WhatsApp account. Open WhatsApp Manager to see why");
  if (code === 131048 || code === 131064) return stop("Meta stopped sending because customers blocked or reported the messages. Wait a day before you resume");
  if (code === 132015 || code === 132016) return stop("Meta paused this template because customers did not like it. Use another template");
  if (code === 132001 || code === 132007) return stop("This template is not approved any more. Use another template");
  if (code === 133010 || code === 131045 || code === 33) return stop("This number is not registered with Meta. Connect the official WhatsApp API again");
  if (code === 131037) return stop("Meta has not approved the shop's display name yet");
  if (code === 131063) return stop("Offer templates are turned off for this WhatsApp account in WhatsApp Manager");
  if (code === 132000 || code === 132012 || code === 132018 || code === 131008) return stop(`The template did not match what was filled in: ${message || "check the template"}`);
  if (code === 131053) return stop("Meta could not open the poster. Attach it again in a new campaign");
  if (code === 131026) return number("Not on WhatsApp, or WhatsApp cannot reach this number");
  if (code === 131049) return number("Meta held it back: this customer got many offers lately. Try after a day");
  if (code === 130472) return number("Meta did not send it: this customer is in a Meta test group");
  if (code === 131050) return { kind: "optout", text: "Unsubscribed (stopped offers in WhatsApp)" };
  if (code === 130403) return number("This number is blocked on your WhatsApp");
  if (code === 131021) return number("Invalid phone: this is your own number");
  if (code === 131030) return number("Not in the test list: until Meta approves Ezzy, only test numbers get messages");
  if (code === 131047) return number("More than 24 hours since the customer's last message, so Meta allows only a template");
  if (httpStatus >= 500) return { kind: "retry", text: "Meta is busy" };
  return number((message || `Meta error ${code}`).slice(0, 280));
}

/** "TIER_2K" → 2000; null = no limit. Unknown words count as the smallest limit. */
export function messagingLimit(tier: string | null | undefined): number | null {
  const t = String(tier ?? "").toUpperCase();
  if (t.includes("UNLIMITED")) return null;
  const m = /(\d+)\s*(K)?/.exec(t);
  if (!m) return 250;
  return Math.max(250, Number(m[1]) * (m[2] ? 1000 : 1));
}

export interface OfficialStatus {
  ref: string | null;
  messageId: string;
  status: "delivered" | "read" | "failed";
  at: string;
  errorCode: number;
  errorMessage: string;
}
export interface OfficialIncoming {
  phoneNumberId: string;
  phone: string;
  name: string | null;
  messageId: string;
  at: string;
  text: string;
  mediaType: string | null;
}
export interface OfficialWebhook {
  statuses: OfficialStatus[];
  incoming: OfficialIncoming[];
  /** WhatsApp accounts whose link ended (`note` says why) or came back by itself (`note` null). */
  accounts: { wabaId: string; note: string | null }[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const seconds = (v: unknown) => {
  const n = Number(v);
  return new Date(Number.isFinite(n) && n > 0 ? n * 1000 : Date.now()).toISOString();
};
const MEDIA_TYPES: Record<string, string> = {
  image: "image", video: "video", audio: "audio", document: "document", sticker: "sticker", location: "location", contacts: "contact",
};
const ENDED: Record<string, string> = {
  PARTNER_REMOVED: "Ezzy ERP was removed from this WhatsApp account at Meta",
  PARTNER_APP_UNINSTALLED: "Ezzy ERP was removed from this WhatsApp account at Meta",
  ACCOUNT_DELETED: "This WhatsApp account was deleted at Meta",
  ACCOUNT_OFFBOARDED: "The WhatsApp Business app was moved to another phone or signed in again. Connect once more",
};

/** undefined = this event changes nothing for us. */
function accountNote(value: Record<string, unknown>): string | null | undefined {
  const event = String(value.event ?? "").toUpperCase();
  if (event === "ACCOUNT_RECONNECTED") return null;
  if (event === "DISABLED_UPDATE") {
    const state = String((value.ban_info as { waba_ban_state?: unknown } | undefined)?.waba_ban_state ?? "").toUpperCase();
    if (state === "REINSTATE") return null;
    return state === "DISABLE" ? "Meta closed this WhatsApp account. Open WhatsApp Manager to see why" : undefined;
  }
  return ENDED[event];
}

/** One webhook call from Meta, reduced to what the app stores. "sent" is dropped: the sender wrote it. */
export function readOfficialWebhook(body: unknown): OfficialWebhook {
  const out: OfficialWebhook = { statuses: [], incoming: [], accounts: [] };
  const entries = (body as { entry?: unknown })?.entry;
  for (const entry of (Array.isArray(entries) ? entries : []) as Record<string, unknown>[]) {
    for (const change of (Array.isArray(entry?.changes) ? entry.changes : []) as Record<string, unknown>[]) {
      const value = (change?.value ?? {}) as Record<string, unknown>;
      if (change.field === "account_update") {
        const note = accountNote(value);
        const info = value.waba_info as { waba_id?: unknown } | undefined;
        const wabaId = String(info?.waba_id ?? entry.id ?? "");
        if (note !== undefined && wabaId) out.accounts.push({ wabaId, note });
        continue;
      }
      if (change.field !== "messages") continue;
      const phoneNumberId = String((value.metadata as { phone_number_id?: unknown } | undefined)?.phone_number_id ?? "");
      for (const s of (Array.isArray(value.statuses) ? value.statuses : []) as Record<string, unknown>[]) {
        const status = String(s.status ?? "");
        if (status !== "delivered" && status !== "read" && status !== "failed") continue;
        const err = ((s.errors as Record<string, unknown>[] | undefined) ?? [])[0] ?? {};
        const ref = String(s.biz_opaque_callback_data ?? "");
        out.statuses.push({
          ref: UUID_RE.test(ref) ? ref : null,
          messageId: String(s.id ?? ""),
          status,
          at: seconds(s.timestamp),
          errorCode: Number(err.code) || 0,
          errorMessage: String((err.error_data as { details?: unknown } | undefined)?.details ?? err.title ?? ""),
        });
      }
      const contacts = (Array.isArray(value.contacts) ? value.contacts : []) as Record<string, unknown>[];
      for (const m of (Array.isArray(value.messages) ? value.messages : []) as Record<string, unknown>[]) {
        const phone = String(m.from ?? "").replace(/\D/g, "");
        // Reactions and system notes are not replies; without a number there is no chat to add to.
        if (!phone || !phoneNumberId || m.type === "reaction" || m.type === "system" || m.type === "unsupported") continue;
        const type = String(m.type ?? "text");
        const media = (m[type] ?? {}) as Record<string, unknown>;
        const interactive = (m.interactive ?? {}) as Record<string, { title?: unknown } | undefined>;
        const text =
          type === "text"
            ? String((m.text as { body?: unknown } | undefined)?.body ?? "")
            : type === "button"
              ? String((m.button as { text?: unknown } | undefined)?.text ?? "")
              : type === "interactive"
                ? String(interactive.button_reply?.title ?? interactive.list_reply?.title ?? "")
                : String(media.caption ?? "");
        const contact = contacts.find((c) => String(c.wa_id ?? "") === String(m.from)) ?? contacts[0];
        out.incoming.push({
          phoneNumberId,
          phone,
          name: String((contact?.profile as { name?: unknown } | undefined)?.name ?? "").trim() || null,
          messageId: String(m.id ?? ""),
          at: seconds(m.timestamp),
          text: text.slice(0, 4000),
          mediaType: MEDIA_TYPES[type] ?? null,
        });
      }
    }
  }
  return out;
}

/** Ids of messages Meta gives; the linked-number server's ids never look like this. */
export const isOfficialMessageId = (id: string | null | undefined) => String(id ?? "").startsWith("wamid.");
