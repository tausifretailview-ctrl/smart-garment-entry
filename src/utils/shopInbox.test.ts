import { describe, expect, it } from "vitest";
import { phoneForms, shopOfReply } from "../../supabase/functions/_shared/shopInbox";

/** Which chats of a shop's own phone reach the Inbox: customers only, in the right shop of a group. */

const NOW = Date.parse("2026-12-29T10:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

type Log = { organization_id: string; phone_number: string; template_type: string; status: string; created_at: string; provider?: string };
type Chat = { organization_id: string; customer_phone: string; last_message_at: string };

/** Just enough of the database client for these reads. */
function db(tables: { whatsapp_logs: Log[]; whatsapp_conversations: Chat[] }) {
  const reads: string[] = [];
  const from = (table: "whatsapp_logs" | "whatsapp_conversations") => {
    reads.push(table);
    let rows = (tables[table] as unknown as Record<string, string>[]).map((r) => ({ provider: "builtin", ...r }) as Record<string, string>);
    const q = {
      select: () => q,
      eq: (c: string, v: string) => ((rows = rows.filter((r) => r[c] === v)), q),
      in: (c: string, v: string[]) => ((rows = rows.filter((r) => v.includes(r[c]))), q),
      not: (c: string, _op: string, v: string) => ((rows = rows.filter((r) => !v.slice(1, -1).split(",").includes(r[c]))), q),
      gte: (c: string, v: string) => ((rows = rows.filter((r) => r[c] >= v)), q),
      order: (c: string) => ((rows = [...rows].sort((a, b) => b[c].localeCompare(a[c]))), q),
      limit: async (n: number) => ({ data: rows.slice(0, n) }),
    };
    return q;
  };
  return { from, reads };
}

const own = async (id: string) => id;
const PHONE = "919812300001";
const log = (organization_id: string, days: number, template_type = "sales_invoice_pdf", status = "read", phone_number = PHONE): Log => ({ organization_id, phone_number, template_type, status, created_at: ago(days) });
const chat = (organization_id: string, days: number, customer_phone = PHONE): Chat => ({ organization_id, customer_phone, last_message_at: ago(days) });

describe("shop Inbox: whose replies are kept", () => {
  it("a customer who got a bill, a reminder or a chat answer in the last 90 days", async () => {
    expect(await shopOfReply(db({ whatsapp_conversations: [chat("a", 2)], whatsapp_logs: [log("a", 2)] }), "a", PHONE, own, NOW)).toBe("a");
    expect(await shopOfReply(db({ whatsapp_conversations: [chat("a", 60)], whatsapp_logs: [log("a", 60, "payment_reminder", "sent")] }), "a", PHONE, own, NOW)).toBe("a");
    expect(await shopOfReply(db({ whatsapp_conversations: [chat("a", 20)], whatsapp_logs: [log("a", 20, "manual_message")] }), "a", PHONE, own, NOW)).toBe("a");
    expect(await shopOfReply(db({ whatsapp_conversations: [chat("a", 120)], whatsapp_logs: [log("a", 120)] }), "a", PHONE, own, NOW)).toBeNull();
  });

  it("friends, family, staff and the owner stay private", async () => {
    const strangers = db({ whatsapp_conversations: [], whatsapp_logs: [log("a", 1, "sales_invoice", "read", "919800000000")] });
    expect(await shopOfReply(strangers, "a", PHONE, own, NOW)).toBeNull();
    const staff = [log("a", 1, "stock_pick_list"), log("a", 1, "owner_day_close"), log("a", 1, "test"), log("a", 1, "sales_invoice", "failed")];
    expect(await shopOfReply(db({ whatsapp_conversations: [chat("a", 1)], whatsapp_logs: staff }), "a", PHONE, own, NOW)).toBeNull();
    expect(await shopOfReply(db({ whatsapp_conversations: [], whatsapp_logs: [] }), "a", "", own, NOW)).toBeNull();
  });

  it("a website shopper has no chat yet, only the order message", async () => {
    expect(await shopOfReply(db({ whatsapp_conversations: [], whatsapp_logs: [log("a", 3, "website_order_confirm", "sent")] }), "a", PHONE, own, NOW)).toBe("a");
    expect(await shopOfReply(db({ whatsapp_conversations: [], whatsapp_logs: [log("a", 30, "website_order_confirm", "sent")] }), "a", PHONE, own, NOW)).toBeNull();
  });

  it("one number for a group: the shop that wrote last gets it, another shop's customer does not mix in", async () => {
    const login = async (id: string) => (id === "b" ? "a" : id);
    const data = { whatsapp_conversations: [chat("c", 0), chat("b", 1), chat("a", 5)], whatsapp_logs: [log("a", 5), log("b", 1), log("c", 0)] };
    expect(await shopOfReply(db(data), "a", PHONE, login, NOW)).toBe("b");
    expect(await shopOfReply(db(data), "c", PHONE, login, NOW)).toBe("c");
  });

  it("the same mobile saved with and without 91", async () => {
    expect(phoneForms("+91 98123 00001")).toEqual([PHONE, "9812300001"]);
    expect(phoneForms("971501234567")).toEqual(["971501234567"]);
    expect(await shopOfReply(db({ whatsapp_conversations: [chat("a", 1, "9812300001")], whatsapp_logs: [log("a", 1, "invoice", "sent", "9812300001")] }), "a", PHONE, own, NOW)).toBe("a");
  });
});
