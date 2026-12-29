import { describe, expect, it } from "vitest";
import {
  buildTemplateMessage,
  buildTemplateRequest,
  campaignParams,
  cleanParam,
  dailyLimitNote,
  fillTemplate,
  messagingLimit,
  officialMediaProblem,
  readMetaError,
  readMetaTemplate,
  readOfficialWebhook,
  templateProblems,
  templateSlug,
  type OfficialTemplateDraft,
} from "../supabase/functions/_shared/officialWhatsApp";

const draft = (over: Partial<OfficialTemplateDraft> = {}): OfficialTemplateDraft => ({
  name: "Diwali Sale 2026!",
  language: "en",
  headerType: "NONE",
  body: "Hi {name}, flat {offer} off till Sunday.",
  examples: { name: "Asha", offer: "20%" },
  buttons: [],
  ...over,
});

describe("offer text before it goes to Meta", () => {
  it("accepts a normal offer", () => {
    expect(templateProblems(draft())).toEqual([]);
    expect(templateSlug("Diwali Sale 2026!")).toBe("diwali_sale_2026");
  });

  it.each([
    ["no English letters in the name", { name: "दिवाली" }, /English letters/],
    ["empty message", { body: " " }, /Write the message/],
    ["word at the start", { body: "{name}, come today" }, /start or end/],
    ["word at the end, only a full stop after it", { body: "Sale till {offer}." }, /start or end/],
    ["two words touching", { body: "Hi {name} {offer} today" }, /between two/],
    ["missing sample", { examples: { name: "Asha" } }, /sample for \{offer\}/],
    ["double brackets", { body: "Hi {{name}} come today" }, /one bracket/],
    ["Hindi word in brackets", { body: "Hi {नाम} come today" }, /only have English/],
    ["link without https", { buttons: [{ type: "URL" as const, text: "Shop", value: "myshop.com" }] }, /https/],
    ["short phone", { buttons: [{ type: "PHONE_NUMBER" as const, text: "Call", value: "98765" }] }, /full mobile/],
  ])("refuses: %s", (_label, over, message) => {
    expect(templateProblems(draft(over)).join(" | ")).toMatch(message);
  });

  it("writes Meta's form with named words and samples", () => {
    const req = buildTemplateRequest(
      draft({ headerType: "IMAGE", footer: "Reply STOP to stop", buttons: [{ type: "PHONE_NUMBER", text: "Call us", value: "98765 43210" }] }),
      "4::h",
    );
    expect(req).toMatchObject({ name: "diwali_sale_2026", category: "MARKETING", parameter_format: "named" });
    expect(req.components).toEqual([
      { type: "HEADER", format: "IMAGE", example: { header_handle: ["4::h"] } },
      {
        type: "BODY",
        text: "Hi {{name}}, flat {{offer}} off till Sunday.",
        example: { body_text_named_params: [{ param_name: "name", example: "Asha" }, { param_name: "offer", example: "20%" }] },
      },
      { type: "FOOTER", text: "Reply STOP to stop" },
      { type: "BUTTONS", buttons: [{ type: "PHONE_NUMBER", text: "Call us", phone_number: "+919876543210" }] },
    ]);
  });
});

describe("templates read from Meta", () => {
  const raw = {
    id: "1", name: "diwali", language: "en", category: "MARKETING", status: "APPROVED", parameter_format: "NAMED",
    components: [{ type: "BODY", text: "Hi {{name}}, flat {{offer}} off today." }],
  };

  it("asks for every word but the customer's name", () => {
    const t = readMetaTemplate(raw);
    expect(t.params).toEqual(["name", "offer"]);
    expect(campaignParams(t)).toEqual(["offer"]);
    expect(t.unsupported).toBeNull();
  });

  it("sends numbered words of a template made in WhatsApp Manager, and {name} typed in one", () => {
    const t = readMetaTemplate({ ...raw, parameter_format: "POSITIONAL", components: [{ type: "BODY", text: "Dear {{1}}, {{2}} off today." }] });
    expect(t.format).toBe("positional");
    const msg = buildTemplateMessage({ to: "919876543210", template: t, values: { "1": "{name}", "2": "10%" }, customerName: null, media: null, ref: "r" });
    expect((msg.template as { components: unknown[] }).components).toEqual([
      { type: "body", parameters: [{ type: "text", text: "Customer" }, { type: "text", text: "10%" }] },
    ]);
    expect(fillTemplate(t, { "1": "{name}", "2": "10%" }, "Asha")).toBe("Dear Asha, 10% off today.");
    expect(fillTemplate(t, { "1": "{name}", "2": "10%" })).toBe("Dear {name}, 10% off today.");
  });

  it("says why a template cannot be sent from the page", () => {
    expect(readMetaTemplate({ ...raw, category: "AUTHENTICATION" }).unsupported).toMatch(/OTP/);
    expect(readMetaTemplate({ ...raw, components: [...raw.components, { type: "CAROUSEL" }] }).unsupported).toBeTruthy();
    expect(
      readMetaTemplate({ ...raw, components: [...raw.components, { type: "BUTTONS", buttons: [{ type: "URL", text: "Go", url: "https://x.in/{{1}}" }] }] }).unsupported,
    ).toBeTruthy();
    expect(readMetaTemplate({ ...raw, status: "REJECTED", rejected_reason: "INVALID_FORMAT" }).reason).toMatch(/format/);
  });
});

describe("filled words", () => {
  it("never carries a line break or tab, which Meta refuses", () => {
    expect(cleanParam("Ravi\n\tKumar   Sons ")).toBe("Ravi Kumar Sons");
  });

  it("sends the poster by link, a PDF with its name", () => {
    const t = { ...readMetaTemplate({ name: "x", language: "en", components: [{ type: "HEADER", format: "DOCUMENT" }, { type: "BODY", text: "Price list" }] }) };
    const msg = buildTemplateMessage({ to: "91", template: t, values: {}, customerName: null, media: { url: "https://a/b.pdf", type: "application/pdf", name: "List.pdf" }, ref: "r" });
    expect((msg.template as { components: unknown[] }).components).toEqual([
      { type: "header", parameters: [{ type: "document", document: { link: "https://a/b.pdf", filename: "List.pdf" } }] },
    ]);
  });

  it("checks the poster kind and size", () => {
    expect(officialMediaProblem("IMAGE", "image/webp")).toBeTruthy();
    expect(officialMediaProblem("IMAGE", "image/jpeg", 6 * 1024 * 1024)).toMatch(/5 MB/);
    expect(officialMediaProblem("VIDEO", "video/mp4", 10)).toBeNull();
  });
});

describe("Meta's answers", () => {
  it.each([
    [131042, "stop"], [190, "stop"], [132001, "stop"], [131048, "stop"],
    [130429, "retry"], [131056, "retry"],
    [131026, "number"], [131049, "number"], [999999, "number"],
    [131050, "optout"],
  ])("code %i means %s", (code, kind) => {
    expect(readMetaError(code).kind).toBe(kind);
  });

  it("matches the page's rule that these numbers are not tried again", () => {
    const permanent = /not on whatsapp|invalid phone|bad-request|item-not-found|unsubscribed/i;
    for (const code of [131026, 131021, 131050]) expect(readMetaError(code).text).toMatch(permanent);
    for (const code of [131049, 130429]) expect(readMetaError(code).text).not.toMatch(permanent);
  });

  it("reads the daily limit", () => {
    expect([messagingLimit("TIER_250"), messagingLimit("TIER_2K"), messagingLimit("TIER_100K"), messagingLimit(null), messagingLimit("TIER_UNLIMITED")]).toEqual([
      250, 2000, 100000, 250, null,
    ]);
    expect(dailyLimitNote(2000, "2026-12-30T14:47:00Z")).toMatch(/2,000 customers a day .* 30 Dec, 8:17\spm$/i);
  });
});

describe("webhook", () => {
  const wrap = (value: unknown, field = "messages") => ({ entry: [{ id: "W1", changes: [{ field, value }] }] });
  const ref = "00000000-0000-0000-0000-000000000001";

  it("keeps delivered, read and failed ticks and drops sent", () => {
    const { statuses } = readOfficialWebhook(
      wrap({
        metadata: { phone_number_id: "P" },
        statuses: [
          { id: "wamid.1", status: "sent", timestamp: "1798550000" },
          { id: "wamid.1", status: "read", timestamp: "1798550000", biz_opaque_callback_data: ref },
          { id: "wamid.2", status: "failed", timestamp: "1798550000", biz_opaque_callback_data: "not-a-uuid", errors: [{ code: 131042, title: "Payment" }] },
        ],
      }),
    );
    expect(statuses.map((s) => [s.messageId, s.status, s.ref, s.errorCode])).toEqual([["wamid.1", "read", ref, 0], ["wamid.2", "failed", null, 131042]]);
    expect(statuses[0].at).toBe(new Date(1798550000 * 1000).toISOString());
  });

  it("reads replies, button taps and photos, not reactions", () => {
    const { incoming } = readOfficialWebhook(
      wrap({
        metadata: { phone_number_id: "P" },
        contacts: [{ wa_id: "919876543210", profile: { name: "Asha" } }],
        messages: [
          { from: "919876543210", id: "a", timestamp: "1798550000", type: "text", text: { body: "STOP" } },
          { from: "919876543210", id: "b", timestamp: "1798550000", type: "button", button: { text: "Yes" } },
          { from: "919876543210", id: "c", timestamp: "1798550000", type: "image", image: { caption: "this one?" } },
          { from: "919876543210", id: "d", timestamp: "1798550000", type: "reaction", reaction: { emoji: "👍" } },
        ],
      }),
    );
    expect(incoming.map((m) => [m.name, m.text, m.mediaType])).toEqual([["Asha", "STOP", null], ["Asha", "Yes", null], ["Asha", "this one?", "image"]]);
  });

  it("notices when the account is disconnected, and when it is back", () => {
    const news = (event: string, extra = {}) => readOfficialWebhook(wrap({ event, ...extra }, "account_update")).accounts;
    expect(news("PARTNER_REMOVED", { waba_info: { waba_id: "W9" } })[0]).toMatchObject({ wabaId: "W9" });
    expect(news("ACCOUNT_RECONNECTED")).toEqual([{ wabaId: "W1", note: null }]);
    expect(news("DISABLED_UPDATE", { ban_info: { waba_ban_state: "SCHEDULE_FOR_DISABLE" } })).toEqual([]);
    expect(news("PARTNER_ADDED")).toEqual([]);
  });

  it("survives junk", () => {
    expect(readOfficialWebhook(null)).toEqual({ statuses: [], incoming: [], accounts: [] });
    expect(readOfficialWebhook({ entry: [{ changes: [{}] }] }).statuses).toEqual([]);
  });
});
