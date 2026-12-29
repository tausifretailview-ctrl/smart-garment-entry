import { describe, expect, it } from "vitest";
import {
  canOpenWaApp,
  changeText,
  chatNumber,
  codeLetters,
  countReasons,
  dayColumns,
  dayWord,
  initials,
  linkNumber,
  messageTypeWord,
  percent,
  periodDays,
  searchFilter,
  showPhone,
  sumStats,
  textParts,
  waAppAccess,
  waAppHomePath,
  waAppLoginPath,
  whyNotSent,
  type DayStat,
} from "./waApp";
import { buildWaAppManifest, waAppLink } from "./orgPwaManifest";
import { decideNativeBack, isHomeScreenPath } from "./nativeBack";
import { savedBill, type MessageDetail, type MessageRow } from "./data/waApp";

const TODAY = "2026-12-29";
const day = (stat_date: string, sent: number, delivered: number, read: number, failed: number, organization_id = "a"): DayStat => ({
  organization_id, stat_date, total_count: sent + delivered + read + failed, sent_count: sent, delivered_count: delivered, read_count: read, failed_count: failed, pending_count: 0,
});

describe("WhatsApp phone app: who may see what", () => {
  const logs = { menu: { whatsapp_logs: true } } as never;
  const bulk = { menu: { bulk_whatsapp: true } } as never;
  const nothing = { menu: { sales_dashboard: true } } as never;

  it("owner and manager see logs and link the number; bulk only where the shop turned it on", () => {
    expect(waAppAccess({ role: "admin", permissions: null, bulkEnabled: false })).toEqual({ manage: true, logs: true, bulk: false, inbox: true });
    expect(waAppAccess({ role: "admin", permissions: null, bulkEnabled: true })).toEqual({ manage: true, logs: true, bulk: true, inbox: true });
    expect(waAppAccess({ role: "manager", permissions: nothing, bulkEnabled: true })).toMatchObject({ manage: true, logs: true, bulk: false });
  });

  it("staff see only what User Rights give, and never link the shop's number", () => {
    expect(waAppAccess({ role: "user", permissions: logs, bulkEnabled: true })).toEqual({ manage: false, logs: true, bulk: false, inbox: false });
    expect(waAppAccess({ role: "user", permissions: bulk, bulkEnabled: true })).toEqual({ manage: false, logs: false, bulk: true, inbox: false });
    expect(waAppAccess({ role: "user", permissions: { menu: { whatsapp_inbox: true } } as never, bulkEnabled: true })).toEqual({ manage: false, logs: false, bulk: false, inbox: true });
    // The right alone is not enough: the shop's own switch must be on.
    expect(canOpenWaApp(waAppAccess({ role: "user", permissions: bulk, bulkEnabled: false }))).toBe(false);
    expect(canOpenWaApp(waAppAccess({ role: "user", permissions: nothing, bulkEnabled: true }))).toBe(false);
    expect(canOpenWaApp(waAppAccess({ role: null, permissions: null, bulkEnabled: true }))).toBe(false);
  });

  it("a WhatsApp-only shop has bulk messages and nothing of bills", () => {
    expect(waAppAccess({ role: "admin", organizationType: "whatsapp", permissions: null, bulkEnabled: false })).toEqual({ manage: false, logs: false, bulk: true, inbox: false });
  });
});

describe("WhatsApp phone app: numbers", () => {
  it("a message is in one status only: delivered counts the read ones too", () => {
    expect(sumStats([day("2026-12-29", 4, 11, 27, 3)])).toEqual({ all: 45, out: 42, delivered: 38, read: 27, failed: 3, waiting: 0 });
  });

  it("percent never rounds to 0 or 100 when it is not", () => {
    expect([percent(0, 0), percent(1, 1000), percent(999, 1000), percent(5, 5), percent(38, 42)]).toEqual([0, 1, 99, 100, 90]);
  });

  it("the days of a period and of the one before it", () => {
    expect(periodDays(TODAY, 7)).toEqual({ from: "2026-12-23", to: TODAY, prevFrom: "2026-12-16", prevTo: "2026-12-22" });
  });

  it("a column for each day, empty days too; whole weeks counted back from today for 90 days", () => {
    const cols = dayColumns([day("2026-12-29", 1, 0, 1, 2), day("2026-12-27", 0, 5, 0, 0), day("2026-12-01", 9, 9, 9, 9)], "2026-12-23", TODAY);
    expect(cols.map((c) => c.out)).toEqual([0, 0, 0, 0, 5, 0, 2]);
    expect(cols[6].failed).toBe(2);
    const weeks = dayColumns([day("2026-12-23", 1, 0, 0, 0), day("2026-12-29", 1, 0, 0, 0)], periodDays(TODAY, 90).from, TODAY, 7);
    expect(weeks).toHaveLength(13);
    expect(weeks.at(-1)).toMatchObject({ from: "2026-12-23", to: TODAY, out: 2 });
    expect(weeks[0].from).toBe(periodDays(TODAY, 90).from);
  });

  it("more or less than before, and nothing when there is no before", () => {
    expect(changeText(117, 100, 30)).toEqual({ text: "17% more than the 30 days before", up: true });
    expect(changeText(50, 100, 7)).toEqual({ text: "50% less than the 7 days before", up: false });
    expect(changeText(5, 0, 7)).toBeNull();
  });
});

describe("WhatsApp phone app: words", () => {
  it("days, kinds, numbers and initials", () => {
    expect([dayWord(TODAY, TODAY), dayWord("2026-12-28", TODAY), dayWord("2026-12-30", TODAY), dayWord("2026-12-21", TODAY), dayWord("2025-12-21", TODAY)]).toEqual(["Today", "Yesterday", "Tomorrow", "Mon, 21 Dec", "21 Dec 2025"]);
    expect([messageTypeWord("sales_invoice_pdf"), messageTypeWord("new_kind_of_message"), messageTypeWord("custom", "payment_receipt"), messageTypeWord(null)]).toEqual(["Bill PDF", "New kind of message", "Payment receipt", "Message"]);
    expect([showPhone("919876543210"), showPhone("09876543210"), showPhone("971501234567"), showPhone("")]).toEqual(["98765 43210", "98765 43210", "+971501234567", ""]);
    expect([chatNumber("98765 43210"), chatNumber("919876543210"), chatNumber("09876543210")]).toEqual(["919876543210", "919876543210", "919876543210"]);
    expect([initials("Meena Patil"), initials("Rohit"), initials("9876543210"), initials(null)]).toEqual(["MP", "RO", "", ""]);
  });

  it("why a message did not go, with what fixes it", () => {
    expect(whyNotSent("WhatsApp not connected. Scan the QR again.")).toMatchObject({ label: "WhatsApp was logged out", fix: "link" });
    expect(whyNotSent("Message balance is over. Please recharge.")).toMatchObject({ fix: "recharge" });
    expect(whyNotSent("Number is not on WhatsApp").label).toBe("Not on WhatsApp");
    expect(whyNotSent("Daily send limit reached (300)").label).toBe("Daily limit reached");
    expect(whyNotSent(null).label).toBe("Not sent");
    expect(countReasons([whyNotSent("fetch failed"), whyNotSent("Number is not on WhatsApp"), whyNotSent("fetch failed")]).map((r) => [r.label, r.count])).toEqual([
      ["WhatsApp server was offline", 2],
      ["Not on WhatsApp", 1],
    ]);
  });

  it("*bold*, _italic_ and ~strike~ as WhatsApp shows them", () => {
    expect(textParts("Dear *Meena Patil*, _thanks_")).toEqual([{ text: "Dear " }, { text: "Meena Patil", mark: "b" }, { text: ", " }, { text: "thanks", mark: "i" }]);
    // Stars that are no marks stay: 2*3, and a bill number with underscores.
    expect(textParts("2*3 and INV_26_27")).toEqual([{ text: "2*3 and INV_26_27" }]);
  });
});

describe("WhatsApp phone app: search and linking", () => {
  it("the search cannot break out of its filter", () => {
    expect(searchFilter("a")).toBeNull();
    expect(searchFilter("98765 43210")).toBe('message.ilike."%98765 43210%",phone_number.ilike."%9876543210%"');
    expect(searchFilter('x",id.neq."1')).toBe('message.ilike."%x\\",id.neq.\\"1%"');
    expect(searchFilter("50%_off")).toBe('message.ilike."%50\\\\%\\\\_off%"');
  });

  it("the code as eight letters, and a number good enough to ask one for", () => {
    expect(codeLetters("k7m2-px9d").join("")).toBe("K7M2PX9D");
    expect(codeLetters("K7M2")).toEqual([]);
    expect([linkNumber("98765 43210"), linkNumber("098765 43210"), linkNumber("+971 50 123 4567"), linkNumber("98765")]).toEqual(["9876543210", "9876543210", "971501234567", null]);
  });

  it("a bill saved while WhatsApp was logged out goes out as it was; other messages have nothing saved", () => {
    const row = { id: "l1", status: "failed", provider: "builtin", phone_number: "919876543210", reference_id: "s1", created_at: "2026-12-27T08:00:00Z" } as MessageRow;
    const detail = { provider_response: { retry: { message: "Dear *Imran*", fileUrl: "https://x/bill.pdf", filename: "B1.pdf" } } } as unknown as MessageDetail;
    expect(savedBill(row, detail)).toMatchObject({ logId: "l1", referenceId: "s1", message: "Dear *Imran*", fileUrl: "https://x/bill.pdf", filename: "B1.pdf" });
    expect(savedBill({ ...row, status: "sent" }, detail)).toBeNull();
    expect(savedBill(row, { provider_response: null } as MessageDetail)).toBeNull();
  });
});

describe("WhatsApp phone app: address, install and Back", () => {
  it("installs as Ezzy Messages with its own icon, never named WhatsApp", () => {
    const m = buildWaAppManifest("demo", "Demo Shop", "https://app.inventoryshop.in");
    expect(m).toMatchObject({ short_name: "Ezzy Messages", start_url: "https://app.inventoryshop.in/demo/whatsapp-app", theme_color: "#075E54" });
    expect(JSON.stringify(m.icons)).toContain("/icon-messages-512.png");
    expect(m.name).not.toMatch(/whatsapp/i);
    expect(waAppLink("demo", "https://app.inventoryshop.in")).toBe("https://app.inventoryshop.in/demo/whatsapp-app");
    expect([waAppHomePath("demo"), waAppLoginPath("demo")]).toEqual(["/demo/whatsapp-app", "/demo/whatsapp-app-login"]);
  });

  it("Back on Home asks before closing the app, but returns to the owner app when opened from its Menu", () => {
    expect(isHomeScreenPath("/demo/whatsapp-app")).toBe(true);
    expect(isHomeScreenPath("/demo/whatsapp-app/messages")).toBe(false);
    const home = { pathname: "/demo/whatsapp-app", routerIndex: 3, msSinceExitPrompt: Infinity, blocked: false } as Parameters<typeof decideNativeBack>[0];
    expect(decideNativeBack(home)).toBe("confirm-exit");
    expect(decideNativeBack({ ...home, insideOtherApp: true })).toBe("back");
  });
});
