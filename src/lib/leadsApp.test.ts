import { describe, expect, it } from "vitest";
import type { Lead } from "@/lib/data/leads";
import {
  afterOneHour,
  calendarDays,
  cleanMessageTexts,
  DEFAULT_MESSAGES,
  discountChoices,
  isMissingLeadsAppSql,
  leadDue,
  leadInitials,
  leadMessage,
  leadsAppInviteText,
  leadsReport,
  leadStageForMessage,
  leadWithMobile,
  matchesFilter,
  MESSAGE_KINDS,
  MESSAGE_LANGS,
  newlyGivenLeads,
  quoteFileName,
  quoteItemSub,
  quoteTotals,
  searchLeads,
  shortQuoteNumber,
  shortRupees,
  showMobile,
  showTime,
  showWhen,
  sortLeadsForList,
  stageIndex,
  todayLists,
  type QuoteLine,
} from "./leadsApp";
import { buildLeadsManifest, leadsAppLink } from "./orgPwaManifest";
import { isLeadsNativeApp } from "./leadsAppMode";

const TODAY = "2026-12-28";
const lead = (id: string, extra: Partial<Lead> = {}): Lead => ({
  id, organization_id: "o", lead_date: "2026-12-20", name: `Lead ${id}`, mobile: null, email: null, address: null, city: null,
  source: "whatsapp", requirement: null, expected_value: null, status: "open", status_reason: null, follow_up_date: null,
  follow_up_time: null, assigned_employee_id: null, customer_id: null, closed_at: null, created_at: "2026-12-20T10:00:00Z",
  created_by: null, temperature: "warm", stage: "new", ...extra,
});
const ids = (l: readonly Lead[]) => l.map((x) => x.id);

describe("Leads app: dates and names", () => {
  it("says the follow-up in plain words", () => {
    expect(leadDue(lead("a", { follow_up_date: "2026-12-26" }), TODAY)).toMatchObject({ text: "Late by 2 days", tone: "late", late: true });
    expect(leadDue(lead("a", { follow_up_date: "2026-12-27" }), TODAY).text).toBe("Late by 1 day");
    expect(leadDue(lead("a", { follow_up_date: TODAY, follow_up_time: "16:30" }), TODAY)).toMatchObject({ text: "Today, 4:30 PM", tone: "today" });
    expect(leadDue(lead("a", { follow_up_date: "2027-01-03", follow_up_time: "11:00" }), TODAY).text).toBe("3 Jan 2027, 11 AM");
    expect(leadDue(lead("a", { status: "confirmed", follow_up_date: "2026-12-01" }), TODAY)).toMatchObject({ text: "Confirmed", late: false });
    expect(leadDue(lead("a"), TODAY).text).toBe("No follow-up date");
  });

  it("times, amounts, mobile and initials", () => {
    expect([showTime("00:15"), showTime("12:00"), showTime("18:05:00"), showTime(null)]).toEqual(["12:15 AM", "12 PM", "6:05 PM", ""]);
    expect(showWhen("2026-12-29", "11:00", TODAY)).toBe("Tomorrow, 11 AM");
    expect([shortRupees(85000), shortRupees(212000), shortRupees(23500000)]).toEqual(["₹85,000", "₹2.12 L", "₹2.35 Cr"]);
    expect([showMobile("+91 9876543210"), showMobile("022-1234")]).toEqual(["98765 43210", "022-1234"]);
    expect([leadInitials("Meena Patil"), leadInitials("मीना पाटील"), leadInitials("--")]).toEqual(["MP", "मप", "L"]);
  });

  it("after 1 hour is rounded up to 5 minutes, also over midnight", () => {
    expect(afterOneHour(new Date(2026, 11, 28, 16, 31))).toEqual({ date: TODAY, time: "17:35" });
    expect(afterOneHour(new Date(2026, 11, 28, 23, 30))).toEqual({ date: "2026-12-29", time: "00:30" });
  });

  it("calendar has whole weeks from Monday", () => {
    const days = calendarDays("2026-12");
    expect(days[0]).toBe("2026-11-30");
    expect(days.at(-1)).toBe("2027-01-03");
    expect(calendarDays("2027-02")).toHaveLength(28); // 1 Feb 2027 is a Monday
  });
});

describe("Leads app: lists", () => {
  const all = [
    lead("later", { follow_up_date: "2027-01-02" }),
    lead("today-cold", { follow_up_date: TODAY, follow_up_time: "12:00", temperature: "cold" }),
    lead("today-hot", { follow_up_date: TODAY, follow_up_time: "12:00", temperature: "hot" }),
    lead("today-notime", { follow_up_date: TODAY }),
    lead("late-1", { follow_up_date: "2026-12-27" }),
    lead("late-5", { follow_up_date: "2026-12-23", status: "hold" }),
    lead("won", { status: "confirmed", follow_up_date: "2026-12-20", closed_at: "2026-12-27T10:00:00Z" }),
    lead("lost", { status: "cancelled", closed_at: "2026-12-28T10:00:00Z" }),
  ];

  it("Today: late first (oldest first), then today by time with Hot first; closed leads never", () => {
    const t = todayLists(all, TODAY);
    expect(ids(t.late)).toEqual(["late-5", "late-1"]);
    expect(ids(t.today)).toEqual(["today-hot", "today-cold", "today-notime"]);
  });

  it("Leads: what needs a call first, closed ones last with the newest first", () => {
    expect(ids(sortLeadsForList(all))).toEqual(["late-5", "late-1", "today-cold", "today-hot", "today-notime", "later", "lost", "won"]);
  });

  it("filters", () => {
    const f = (name: Parameters<typeof matchesFilter>[1]) => ids(all.filter((l) => matchesFilter(l, name, TODAY)));
    expect(f("hot")).toEqual(["today-hot"]);
    expect(f("late")).toEqual(["late-1", "late-5"]);
    expect(f("hold")).toEqual(["late-5"]);
    expect(f("all")).toHaveLength(8);
    expect(stageIndex(lead("x", { status: "confirmed", stage: "new" }))).toBe(3);
    expect(stageIndex(lead("x", { stage: "quotation" }))).toBe(2);
  });

  it("search by words in any order, or by a part of the mobile number", () => {
    const some = [lead("a", { name: "Meena Patil", city: "Pune", mobile: "9876543210" }), lead("b", { name: "Pune Traders", requirement: "Jeans 36" })];
    expect(ids(searchLeads(some, "pune meena"))).toEqual(["a"]);
    expect(ids(searchLeads(some, "98765 43"))).toEqual(["a"]);
    expect(ids(searchLeads(some, "jeans 36"))).toEqual(["b"]);
    expect(ids(searchLeads(some, "  "))).toEqual(["a", "b"]);
  });

  it("finds the same mobile however it was typed, an open lead first", () => {
    const some = [lead("old", { mobile: "+91 98765 43210", status: "cancelled" }), lead("open", { mobile: "9876543210" })];
    expect(leadWithMobile(some, "098765 43210")?.id).toBe("open");
    expect(leadWithMobile(some, "9876543210", "open")?.id).toBe("old");
    expect(leadWithMobile(some, "98765")).toBeNull();
  });
});

describe("Leads app: WhatsApp messages", () => {
  const fill = { name: "Meena", items: "Kids frocks, 40 pcs.", staff: "Aisha", shop: "Demo Shop", quotation: "QT/26-27/42", amount: 71000, validTill: "2027-01-04" };

  it("no word in brackets is ever sent, in every language, with or without details", () => {
    for (const { id: kind } of MESSAGE_KINDS)
      for (const { id: lang } of MESSAGE_LANGS)
        for (const f of [fill, { name: "", shop: "" }, { name: "A", shop: "B", quotation: "Q1" }]) {
          const t = leadMessage(kind, lang, f);
          expect(t).not.toMatch(/[[\]]|undefined|null| {2}/);
          expect(t.length).toBeGreaterThan(20);
        }
  });

  it("reads right with and without the item and staff", () => {
    expect(leadMessage("hello", "en", fill)).toBe("Hello Meena, thank you for your enquiry about kids frocks, 40 pcs. This is Aisha from Demo Shop. When is a good time to talk?");
    expect(leadMessage("hello", "en", { name: "Meena", shop: "Demo Shop" })).toBe("Hello Meena, thank you for your enquiry. This is Demo Shop. When is a good time to talk?");
    expect(leadMessage("quote", "en", fill)).toContain("our quotation QT/26-27/42 for ₹71,000. It is valid till 4 Jan 2027.");
  });

  it("the shop's own text is used; an unchanged or empty one is not saved", () => {
    const own = cleanMessageTexts({ hello: { en: "  Hi [name] from [shop]  ", hi: "", mr: DEFAULT_MESSAGES.hello.mr }, junk: { en: "x" } });
    expect(own).toEqual({ hello: { en: "Hi [name] from [shop]" } });
    expect(leadMessage("hello", "en", fill, own)).toBe("Hi Meena from Demo Shop");
  });

  it("opens on the message that fits the lead", () => {
    expect(leadStageForMessage(lead("a"), false)).toBe("hello");
    expect(leadStageForMessage(lead("a", { stage: "talking" }), false)).toBe("follow");
    expect(leadStageForMessage(lead("a", { status: "confirmed" }), false)).toBe("thanks");
    expect(leadStageForMessage(lead("a"), true)).toBe("quote");
  });
});

describe("Leads app: quotation", () => {
  const line = (rate: number, qty: number, gst: number): QuoteLine => ({
    productId: "p", variantId: "v", name: "KURTA", size: "M", color: "MAROON", barcode: "", hsn: "", rate, mrp: rate, gst, qty, stock: 3,
  });

  it("GST included: the total is the rates less discount; GST on top is added", () => {
    expect(quoteTotals([line(1000, 2, 5), line(1000, 1, 5)], 10, "inclusive")).toMatchObject({ gross: 3000, discount: 300, gst: 0, gstInside: 128.57, net: 2700, pcs: 3 });
    expect(quoteTotals([line(999.5, 1, 5)], 0, "exclusive")).toMatchObject({ gst: 49.98, net: 1049, roundOff: -0.48 });
    expect(quoteTotals([], 10, "inclusive")).toMatchObject({ net: 0, pcs: 0 });
  });

  it("staff can pick a discount only up to their limit", () => {
    expect(discountChoices(null)).toEqual([0, 5, 10, 15]);
    expect(discountChoices(10)).toEqual([0, 5, 10]);
    expect(discountChoices(8)).toEqual([0, 5, 8]);
    expect(discountChoices(0)).toEqual([0]);
  });

  it("numbers and lines for small screens", () => {
    expect([shortQuoteNumber("QT/26-27/42"), shortQuoteNumber("ABC-9")]).toEqual(["QT/42", "ABC-9"]);
    expect(quoteFileName("QT/26-27/42")).toBe("Quotation_QT-26-27-42.pdf");
    expect(quoteItemSub({ size: "None", color: "RED", stock: 0 })).toBe("RED · 0 in stock");
  });
});

describe("Leads app: reports", () => {
  it("money by the closing month, funnel and staff by the month the lead came", () => {
    const r = leadsReport(
      [
        lead("a", { stage: "talking", assigned_employee_id: "e1", follow_up_date: "2026-12-20" }),
        lead("b", { status: "confirmed", stage: "quotation", expected_value: 5000, closed_at: "2026-12-10T10:00:00Z", assigned_employee_id: "e1", source: "website" }),
        lead("c", { status: "cancelled", status_reason: "Price too high", closed_at: "2026-12-11T10:00:00Z" }),
        lead("old", { lead_date: "2026-11-02", status: "confirmed", expected_value: 700, closed_at: "2026-12-12T10:00:00Z" }),
        lead("last", { lead_date: "2026-11-02", status: "confirmed", expected_value: 9, closed_at: "2026-11-12T10:00:00Z" }),
      ],
      "2026-12",
      TODAY,
      () => "Aisha",
    );
    expect(r).toMatchObject({ wonValue: 5700, won: 2, closed: 3, wonPercent: 67, lost: [{ reason: "Price too high", count: 1 }] });
    expect(r.funnel.map((f) => f.count)).toEqual([3, 2, 1, 1]);
    expect(r.sources[0]).toMatchObject({ all: 1, won: 1 });
    expect(r.staff.find((s) => s.id === "e1")).toEqual({ id: "e1", name: "Aisha", leads: 2, late: 1, won: 1 });
    expect(leadsReport([], "2026-12", TODAY, () => "")).toMatchObject({ wonPercent: 0, closed: 0 });
  });
});

describe("Leads app: a lead given to me", () => {
  const me = { userId: "u1", employeeId: "e1" };
  const mine = lead("a", { assigned_employee_id: "e1", created_by: "owner" });

  it("first look never rings; then only a new one that somebody else gave", () => {
    expect(newlyGivenLeads(null, [mine], me)).toEqual({ fresh: [], next: ["a"] });
    const later = [mine, lead("b", { assigned_employee_id: "e1", created_by: "owner" }), lead("own", { assigned_employee_id: "e1", created_by: "u1" }), lead("x", { assigned_employee_id: "e2" })];
    const r = newlyGivenLeads(["a"], later, me);
    expect(ids(r.fresh)).toEqual(["b"]);
    expect(newlyGivenLeads(r.next, later, me).fresh).toEqual([]);
  });
});

describe("Leads app: link, install and SQL", () => {
  it("is its own violet app that opens the shop's leads", () => {
    const m = buildLeadsManifest("demo", "Demo Shop", "https://app.inventoryshop.in");
    expect(m).toMatchObject({ short_name: "Leads", start_url: expect.stringContaining("/demo/leads-app"), theme_color: "#24103A" });
    expect(JSON.stringify(m.icons)).toContain("/icon-leads-512.png");
    expect(leadsAppLink("demo", "https://app.inventoryshop.in")).toBe("https://app.inventoryshop.in/demo/leads-app");
    expect(leadsAppInviteText("Aisha", "Demo Shop", "https://x/demo/leads-app")).toContain("https://x/demo/leads-app");
    expect(isLeadsNativeApp("com.ezzyerp.app.leads", "")).toBe(true);
    expect(isLeadsNativeApp("com.ezzyerp.app.dispatch", "")).toBe(false);
  });

  it("knows the database errors that mean SQL 233 is not run", () => {
    expect(isMissingLeadsAppSql({ code: "42703", message: "column leads.temperature does not exist" })).toBe(true);
    expect(isMissingLeadsAppSql({ code: "PGRST202", message: "Could not find the function public.leads_app_save_quotation" })).toBe(true);
    expect(isMissingLeadsAppSql({ code: "PGRST204", message: "Could not find the 'leads_app_access' column of 'employees' in the schema cache" })).toBe(true);
    expect(isMissingLeadsAppSql({ code: "42703", message: "column sales.foo does not exist" })).toBe(false);
    expect(isMissingLeadsAppSql(null)).toBe(false);
  });
});
