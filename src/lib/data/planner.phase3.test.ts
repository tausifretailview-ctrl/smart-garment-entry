import { describe, expect, it } from "vitest";
import {
  autoReminderText,
  customerReminderText,
  duePhrase,
  isMissingRepeatColumns,
  isRedEntry,
  morningDigest,
  nextRepeatDate,
  projectRepeats,
  repeatLabel,
  staffDayText,
  staffWorkLists,
  summarize,
  whatsAppPhone,
  type PlannerEntry,
} from "./planner";
import { greeting, isMorningAlertDue, loadMorningAlert, markMorningAlertSeen, setMorningAlertOff } from "@/lib/plannerMorningAlert";

const entry = (over: Partial<PlannerEntry>): PlannerEntry => ({
  id: "e",
  organization_id: "o",
  entry_date: "2026-12-05",
  entry_time: null,
  entry_type: "task",
  title: "Call",
  notes: null,
  customer_id: null,
  supplier_id: null,
  party_name: null,
  amount: null,
  cheque_number: null,
  bank_name: null,
  cheque_status: null,
  priority: "normal",
  status: "pending",
  assigned_employee_ids: [],
  done_at: null,
  created_at: "2026-11-28T10:00:00Z",
  repeat_unit: null,
  repeat_every: 1,
  repeat_until: null,
  repeat_anchor: null,
  series_id: null,
  ...over,
});

describe("Planner phase 3: repeating entries", () => {
  it("the 31st of every month is the month's last day in short months and the 31st again after", () => {
    expect(nextRepeatDate("2027-01-31", "2027-01-31", "month", 1, null, null)).toBe("2027-02-28");
    expect(nextRepeatDate("2027-01-31", "2027-02-28", "month", 1, null, null)).toBe("2027-03-31");
    expect(nextRepeatDate("2027-01-31", "2027-03-31", "month", 1, null, null)).toBe("2027-04-30");
    expect(nextRepeatDate("2026-12-05", "2026-12-05", "month", 3, null, null)).toBe("2027-03-05");
  });

  it("days, weeks and years; every N; stops after the until date", () => {
    expect(nextRepeatDate("2026-12-01", "2026-12-01", "day", 1, null, null)).toBe("2026-12-02");
    expect(nextRepeatDate("2026-12-01", "2026-12-01", "week", 2, null, null)).toBe("2026-12-15");
    expect(nextRepeatDate("2028-02-29", "2028-02-29", "year", 1, null, null)).toBe("2029-02-28");
    expect(nextRepeatDate("2028-02-29", "2029-02-28", "year", 1, null, null)).toBe("2030-02-28");
    expect(nextRepeatDate("2026-12-01", "2026-12-08", "week", 1, "2026-12-14", null)).toBeNull();
    expect(nextRepeatDate("2026-12-01", "2026-12-07", "week", 1, "2026-12-08", null)).toBe("2026-12-08");
  });

  it("a missed daily task starts again from today; a date before the next one is ignored", () => {
    // Monday task, every week, last done for 2 Nov; today 26 Nov → next Monday on or after today.
    expect(nextRepeatDate("2026-11-02", "2026-11-02", "week", 1, null, "2026-11-26")).toBe("2026-11-30");
    expect(nextRepeatDate("2026-11-01", "2026-11-03", "day", 1, null, "2026-11-28")).toBe("2026-11-28");
    expect(nextRepeatDate("2026-11-01", "2026-11-03", "day", 1, null, "2026-11-02")).toBe("2026-11-04");
  });

  it("labels a repeat", () => {
    expect(repeatLabel({ repeat_unit: "month", repeat_every: 1, repeat_until: null })).toBe("Every month");
    expect(repeatLabel({ repeat_unit: "week", repeat_every: 2, repeat_until: "2027-03-31" })).toBe("Every 2 weeks until 31 Mar 2027");
    expect(repeatLabel({ repeat_unit: null, repeat_every: 1, repeat_until: null })).toBe("");
  });

  it("shows a repeat's later dates faded from today on, skipping dates that are real entries", () => {
    const today = "2026-12-03";
    const head = entry({ id: "h", entry_type: "collection", entry_date: "2026-12-01", repeat_unit: "week", repeat_anchor: "2026-12-01", series_id: "h", amount: 500 });
    const real = entry({ id: "r", entry_date: "2026-12-15", series_id: "h", repeat_unit: "week" });
    const out = projectRepeats([head], [head, real], "2026-11-30", "2027-01-03", today);
    expect(out.map((e) => e.entry_date)).toEqual(["2026-12-08", "2026-12-22", "2026-12-29"]);
    expect(out.every((e) => e.projected && e.id.startsWith("h@"))).toBe(true);
    // Never red, never counted in the top cards.
    expect(out.some((e) => isRedEntry(e, "2026-12-30"))).toBe(false);
    expect(summarize(out, today)).toEqual({ dueToday: 0, overdue: 0, collectionAmount: 0, chequesToDeposit: 0 });
  });

  it("a missed repeating task's later dates start from today; done or plain entries show none", () => {
    const today = "2026-12-10";
    const task = entry({ id: "t", entry_date: "2026-12-01", repeat_unit: "day", repeat_anchor: "2026-12-01", series_id: "t" });
    expect(projectRepeats([task], [task], "2026-11-30", "2026-12-12", today).map((e) => e.entry_date)).toEqual([
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
    ]);
    expect(projectRepeats([{ ...task, status: "done" }, entry({ id: "plain" })], [], "2026-11-30", "2026-12-12", today)).toEqual([]);
    // A cheque's later dates are new cheques: no number, received.
    const cheque = entry({ id: "c", entry_type: "cheque", entry_date: "2026-12-12", cheque_number: "001", cheque_status: "deposited", repeat_unit: "month" });
    const [next] = projectRepeats([cheque], [cheque], "2026-11-30", "2027-01-31", today);
    expect(next).toMatchObject({ entry_date: "2027-01-12", cheque_number: null, cheque_status: "received" });
  });

  it("knows the database is without SQL 81 from a missing-column error", () => {
    expect(isMissingRepeatColumns({ code: "42703", message: "column planner_entries.repeat_unit does not exist" })).toBe(true);
    expect(isMissingRepeatColumns({ code: "PGRST204", message: "Could not find the 'repeat_every' column of 'planner_entries' in the schema cache" })).toBe(true);
    expect(isMissingRepeatColumns({ code: "42P01", message: 'relation "public.planner_entries" does not exist' })).toBe(false);
    expect(isMissingRepeatColumns(null)).toBe(false);
  });
});

describe("Planner phase 3: morning alert and staff lists", () => {
  const today = "2026-12-10";

  it("today's work: overdue first (oldest first), then today's by priority and time; later and done left out", () => {
    const d = morningDigest(
      [
        entry({ id: "a", entry_date: today, entry_time: "15:00" }),
        entry({ id: "b", entry_date: today, priority: "high" }),
        entry({ id: "c", entry_date: "2026-12-08", entry_type: "collection", amount: 5000 }),
        entry({ id: "d", entry_date: "2026-12-02", entry_type: "cheque", cheque_status: "received" }),
        entry({ id: "e", entry_date: "2026-12-11" }),
        entry({ id: "f", entry_date: today, status: "done" }),
        entry({ id: "g", entry_date: today, entry_type: "collection", amount: 1500 }),
      ],
      today,
    );
    expect(d.overdue.map((e) => e.id)).toEqual(["d", "c"]);
    expect(d.dueToday.map((e) => e.id)).toEqual(["b", "a", "g"]);
    expect(d.collectionAmount).toBe(6500);
    expect(d.chequesToDeposit).toBe(1);
  });

  it("each staff member's list: that day's work and anything overdue, tagged to them", () => {
    const emps = [
      { id: "e1", employee_name: "JAVED", designation: null, phone: "9822012345" },
      { id: "e2", employee_name: "RAJU", designation: null, phone: null },
      { id: "e3", employee_name: "NOBODY", designation: null },
    ];
    const pending = [
      entry({ id: "1", entry_date: "2026-12-12", assigned_employee_ids: ["e1"] }),
      entry({ id: "2", entry_date: "2026-12-08", assigned_employee_ids: ["e1", "e2"] }),
      entry({ id: "3", entry_date: "2026-12-11", assigned_employee_ids: ["e1"] }),
      entry({ id: "4", entry_date: "2026-12-12", assigned_employee_ids: [] }),
    ];
    const lists = staffWorkLists(pending, emps, "2026-12-12", today);
    expect(lists.map((l) => [l.employee.employee_name, l.entries.map((e) => e.id)])).toEqual([
      ["JAVED", ["2", "1"]],
      ["RAJU", ["2"]],
    ]);
  });

  it("the staff message lists the work with party, amount, time and overdue dates", () => {
    const text = staffDayText(
      "JAVED",
      [
        entry({ title: "Collect payment – Gupta Footwear", party_name: "Gupta Footwear", amount: 18500, entry_date: "2026-12-08", entry_type: "collection" }),
        entry({ title: "Visit Mehta", party_name: "Mehta Traders", entry_time: "11:30", entry_date: today, priority: "high" }),
      ],
      "KS FOOTWEAR",
      today,
      today,
    );
    expect(text).toBe(
      "Hello JAVED,\n\nYour work for today (KS FOOTWEAR):\n" +
        "1. Collect payment – Gupta Footwear · ₹18,500 · overdue since 8 Dec 2026\n" +
        "2. Visit Mehta · Mehta Traders · 11:30 AM · HIGH PRIORITY\n\n" +
        "Please mark each one done in the app once it is finished.",
    );
  });

  it("shows once a day from 5 am unless turned off", () => {
    const at = (h: number) => new Date(2026, 11, 10, h, 0);
    expect(isMorningAlertDue({ off: false, lastDay: "2026-12-09" }, today, at(9))).toBe(true);
    expect(isMorningAlertDue({ off: false, lastDay: null }, today, at(4))).toBe(false);
    expect(isMorningAlertDue({ off: false, lastDay: today }, today, at(9))).toBe(false);
    expect(isMorningAlertDue({ off: true, lastDay: null }, today, at(9))).toBe(false);
    expect([greeting(at(9)), greeting(at(13)), greeting(at(19))]).toEqual(["Good morning", "Good afternoon", "Good evening"]);
  });

  it("is off until the user turns it on; the old saved 'off: false' counts as off", () => {
    const store = new Map<string, string>();
    const g = globalThis as unknown as { localStorage?: unknown; window?: unknown };
    const prev = { localStorage: g.localStorage, window: g.window };
    g.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    g.window = g.window ?? { dispatchEvent: () => true };
    try {
      expect(loadMorningAlert("o", "u").off).toBe(true);
      store.set("ezzy-planner-morning:o:u", JSON.stringify({ off: false, lastDay: "2026-12-01" }));
      expect(loadMorningAlert("o", "u")).toEqual({ off: true, lastDay: "2026-12-01" });
      setMorningAlertOff("o", "u", false);
      expect(JSON.parse(store.get("ezzy-planner-morning:o:u")!)).toEqual({ on: true, lastDay: "2026-12-01" });
      markMorningAlertSeen("o", "u", today);
      expect(loadMorningAlert("o", "u")).toEqual({ off: false, lastDay: today });
      setMorningAlertOff("o", "u", true);
      expect(loadMorningAlert("o", "u").off).toBe(true);
    } finally {
      g.localStorage = prev.localStorage;
      g.window = prev.window;
    }
  });
});

describe("Planner phase 3: WhatsApp reminders", () => {
  const today = "2026-12-10";

  it("India mobile numbers get 91; bad numbers are refused", () => {
    expect(whatsAppPhone("98220 12345")).toBe("919822012345");
    expect(whatsAppPhone("09822012345")).toBe("919822012345");
    expect(whatsAppPhone("+91 98220 12345")).toBe("919822012345");
    expect(whatsAppPhone("12345")).toBeNull();
    expect(whatsAppPhone(null)).toBeNull();
  });

  it("due today / since / on", () => {
    expect(duePhrase(today, today)).toBe("due today");
    expect(duePhrase("2026-12-02", today)).toBe("due since 2 Dec 2026");
    expect(duePhrase("2026-12-15", today)).toBe("due on 15 Dec 2026");
  });

  it("collection and cheque messages to the customer; nothing for a task or a cleared cheque", () => {
    const coll = entry({ entry_type: "collection", party_name: "Gupta Footwear", amount: 18500, entry_date: "2026-12-08" });
    expect(customerReminderText(coll, "KS FOOTWEAR", today)).toBe(
      "Hello Gupta Footwear,\n\nThis is a gentle reminder from KS FOOTWEAR: a payment of ₹18,500 is due since 8 Dec 2026.\nPlease arrange the payment at the earliest.\n\nThank you.",
    );
    const bounced = entry({ entry_type: "cheque", party_name: "Ramesh", amount: 25000, cheque_number: "004512", bank_name: "HDFC", cheque_status: "bounced", entry_date: "2026-12-01" });
    expect(customerReminderText(bounced, "KS FOOTWEAR", today)).toBe(
      "Hello Ramesh,\n\nYour cheque no. 004512 (HDFC) for ₹25,000 dated 1 Dec 2026 has been returned unpaid by the bank.\nPlease arrange the payment at the earliest.\n\nThank you,\nKS FOOTWEAR",
    );
    const toDeposit = { ...bounced, cheque_status: "received" as const, entry_date: "2026-12-12" };
    expect(customerReminderText(toDeposit, "KS FOOTWEAR", today)).toContain("We will deposit your cheque no. 004512 (HDFC) for ₹25,000 on 12 Dec 2026.");
    expect(customerReminderText(entry({}), "KS", today)).toBeNull();
    expect(customerReminderText({ ...bounced, status: "done", cheque_status: "cleared" }, "KS", today)).toBeNull();
    expect(customerReminderText({ ...coll, status: "done" }, "KS", today)).toBeNull();
  });

  it("unpaid bill and quotation follow-up messages", () => {
    const bill = { kind: "bill_due" as const, id: "s", date: today, number: "INV/26-27/1", customer_id: "c", customer_name: "RAVI KUMAR", amount: 999 };
    expect(autoReminderText(bill, "KS FOOTWEAR", today)).toBe(
      "Hello RAVI KUMAR,\n\nThis is a gentle reminder from KS FOOTWEAR: ₹999 is pending on bill INV/26-27/1, due today.\nPlease arrange the payment at the earliest.\n\nThank you.",
    );
    const quote = { ...bill, kind: "quote_follow_up" as const, number: "QT/1", amount: 45000 };
    expect(autoReminderText(quote, "KS FOOTWEAR", today)).toContain("following up on our quotation QT/1 for ₹45,000");
  });
});
