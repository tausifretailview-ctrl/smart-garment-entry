import { describe, expect, it } from "vitest";
import { isHeldBack, runningLine } from "@/components/waapp/bulkWords";
import type { BulkCampaign, InboxChat } from "@/components/bulk-whatsapp/bulkWhatsAppApi";
import { bulkInboxItems, chatLines, chatPath, cleanChatName, filterInbox, messageLine, metaWindowOpen, nameKey, shopInboxItems, typedNumber, waitsForLink, whyAnswerFailed, type OutMessage, type ShopMessage } from "./waInbox";

const at = (time: string) => `2026-12-29T${time}:00.000Z`;

describe("Inbox list", () => {
  const chats = [
    { id: "c1", organization_id: "shop-a", customer_phone: "919812300001", customer_name: "meena ❤", last_message_at: at("10:30") },
    { id: "c2", organization_id: "shop-a", customer_phone: "919812300002", customer_name: null, last_message_at: at("09:00") },
    { id: "c3", organization_id: "shop-a", customer_phone: "919812300003", customer_name: "Only Billed", last_message_at: at("11:00") },
  ];
  const replies = [
    { conversation_id: "c1", message_type: "text", message_text: "Is the red one\nin M?", sent_at: at("10:00") },
    { conversation_id: "c1", message_type: "text", message_text: "Hello", sent_at: at("09:59") },
    { conversation_id: "c2", message_type: "image", message_text: "[image]", sent_at: at("09:00") },
  ];
  const sent = [{ conversation_id: "c1", message_type: "text", message_text: "Yes, come today", sent_at: at("10:30"), status: "read" }];
  const names = new Map([[nameKey("shop-a", "+91 98123 00001"), "Meena Patil"], [nameKey("shop-b", "9812300002"), "Known in the other shop only"]]);
  const shop = shopInboxItems({ chats, replies, sent, unread: { c2: 1 }, names });
  const bulk = bulkInboxItems([
    { id: "b1", user_id: "u", phone: "919812300009", name: "Gauri", tags: ["Interested"], unread_count: 2, last_message_at: at("09:30"), last_message_preview: "Price?", last_direction: "in" } as unknown as InboxChat,
  ], "shop-a");

  it("shows only customers who wrote, by the shop's own name, with the last message of either side", () => {
    expect(shop.map((i) => i.key)).toEqual(["shop-c1", "shop-c2"]);
    expect(shop[0]).toMatchObject({ name: "Meena Patil", preview: "Yes, come today", mine: "read", unread: 0, to: "inbox/919812300001" });
    expect(shop[1]).toMatchObject({ name: null, preview: "Photo", mine: null, unread: 1 });
  });

  it("puts the bill number's and the bulk number's chats in one list, the latest first", () => {
    const all = [...shop, ...bulk];
    expect(filterInbox(all, "all", "").map((i) => i.key)).toEqual(["shop-c1", "bulk-b1", "shop-c2"]);
    expect(filterInbox(all, "unread", "").map((i) => i.key)).toEqual(["bulk-b1", "shop-c2"]);
    expect(filterInbox(all, "bulk", "").map((i) => i.key)).toEqual(["bulk-b1"]);
    expect(filterInbox(all, "interested", "").map((i) => i.key)).toEqual(["bulk-b1"]);
    expect(filterInbox(all, "all", "98123 00002").map((i) => i.key)).toEqual(["shop-c2"]);
    expect(filterInbox(all, "all", "come today").map((i) => i.key)).toEqual(["shop-c1"]);
    expect(bulk[0].to).toBe("bulk/replies/b1");
  });

  it("does not take a number or a dot for a name", () => {
    expect(cleanChatName("+91 98123 00001", "919812300001")).toBeNull();
    expect(cleanChatName(".", "919812300001")).toBeNull();
    expect(cleanChatName(" Asha Traders ", "919812300001")).toBe("Asha Traders");
    expect(messageLine("audio", "")).toBe("Voice message");
    expect(chatPath("+91 98123-00001")).toBe("inbox/919812300001");
  });
});

describe("One chat", () => {
  const msg = (id: string, direction: string, time: string, text: string, more: Partial<ShopMessage> = {}): ShopMessage => ({
    id, conversation_id: "c1", wamid: null, direction, message_type: "text", message_text: text, status: direction === "inbound" ? "received" : "sent", sent_at: at(time), delivered_at: null, read_at: null, ...more,
  });

  it("runs from old to new, and an answer saved twice shows once with its best tick", () => {
    const lines = chatLines(
      [
        msg("3", "outbound", "10:05", "Yes", { wamid: "w1", status: "read" }),
        msg("2", "outbound", "10:05", "Yes", { wamid: "w1", status: "sent" }),
        msg("1", "inbound", "10:00", "Is it there?"),
        msg("4", "outbound", "10:10", "Dear customer, your bill", { message_type: "document" }),
        msg("5", "inbound", "10:12", "[image]", { message_type: "image" }),
      ],
      [],
    );
    expect(lines.map((l) => [l.mine, l.text, l.file, l.status])).toEqual([
      [false, "Is it there?", null, "received"],
      [true, "Yes", null, "read"],
      [true, "Dear customer, your bill", "PDF", "sent"],
      [false, "", "Photo", "received"],
    ]);
  });

  it("the same words sent twice on purpose stay two messages", () => {
    expect(chatLines([msg("1", "inbound", "10:00", "Ok"), msg("2", "inbound", "10:20", "Ok")], [])).toHaveLength(2);
    expect(chatLines([msg("1", "outbound", "10:00", "Ok", { wamid: "a" }), msg("2", "outbound", "10:00", "Ok", { wamid: "b" })], [])).toHaveLength(2);
  });

  it("a message being sent shows at once, and gives way to the saved one", () => {
    const out: OutMessage = { key: "o1", text: "Coming", at: at("10:30"), state: "sending" };
    expect(chatLines([], [out])).toMatchObject([{ key: "o1", status: "pending", mine: true }]);
    expect(chatLines([msg("9", "outbound", "10:30", "Coming", { wamid: "w9" })], [{ ...out, state: "sent", wamid: "w9" }]).map((l) => l.key)).toEqual(["9"]);
  });

  it("Meta's own API: free text only for 24 hours after the customer wrote", () => {
    const now = Date.parse(at("12:00"));
    expect(metaWindowOpen([msg("1", "inbound", "10:00", "Hi")], now)).toBe(true);
    expect(metaWindowOpen([{ direction: "inbound", sent_at: "2026-12-28T11:00:00Z" }], now)).toBe(false);
    expect(metaWindowOpen([msg("1", "outbound", "10:00", "Hi")], now)).toBe(false);
  });

  it("says in plain words why an answer did not go", () => {
    const off = "Ezzy ERP WhatsApp is not connected. Open Settings → WhatsApp and scan the QR code with the shop phone.";
    expect(whyAnswerFailed(off)).toMatch(/goes by itself/);
    expect(waitsForLink(off)).toBe(true);
    expect(whyAnswerFailed("Your WhatsApp message balance is over")).toMatch(/recharge/);
    expect(waitsForLink("Number is not on WhatsApp")).toBe(false);
    expect(whyAnswerFailed("Number is not on WhatsApp")).toBe("Number is not on WhatsApp");
  });

  it("takes a typed mobile for a new chat", () => {
    expect(typedNumber("98123 00001")).toBe("919812300001");
    expect(typedNumber("+971 50 123 4567")).toBe("971501234567");
    expect(typedNumber("98123")).toBeNull();
    expect(typedNumber("Meena 98123 00001")).toBeNull();
    expect(typedNumber("+65 9123 4567")).toBeNull();
  });
});

describe("What a started bulk message is doing", () => {
  const now = Date.parse(at("12:00"));
  const c = (id: string, created: string, more: Partial<BulkCampaign> = {}) =>
    ({ id, user_id: "u", name: id.toUpperCase(), status: "running", status_note: null, total_count: 1, sent_count: 0, delivered_count: 0, read_count: 0, failed_count: 0, created_at: at(created), ...more }) as BulkCampaign;

  it("gives the server's reason, never \"sending\" while nothing goes", () => {
    const first = c("hhgg", "08:00", { status_note: "New number warm-up: 20 messages today (day 1 after linking), more each day." });
    const second = c("tes", "08:10");
    expect(runningLine(first, [first, second], now)).toMatch(/^New number warm-up/);
    expect([first, second, c("slow", "08:00", { status_note: "Sending slowly. Next message about 4:30 PM." })].map(isHeldBack)).toEqual([true, false, false]);
    expect(runningLine(second, [first, second], now)).toBe("Waits for HHGG to finish");
    expect(runningLine(second, [second], now)).toMatch(/^Not started yet/);
    expect(runningLine(c("new", "11:59"), [], now)).toBe("Sending now, one by one");
    expect(runningLine(c("going", "08:00", { sent_count: 1, total_count: 9 }), [], now)).toBe("Sending now, one by one");
  });
});
