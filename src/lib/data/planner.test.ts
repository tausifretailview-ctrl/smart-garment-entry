import { describe, expect, it } from "vitest";
import {
  billBalance,
  chequeTotals,
  chequeViewOf,
  chequesInView,
  groupAutoByDate,
  isRedAuto,
  defaultTitle,
  entryStateLabel,
  filterEntries,
  groupByDate,
  isRedEntry,
  monthGrid,
  statusForCheque,
  summarize,
  validateEntry,
  type PlannerEntry,
  type PlannerEntryInput,
} from "./planner";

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

describe("Calendar - Planner", () => {
  it("lays December 2026 out Monday to Sunday like the printed calendar", () => {
    const weeks = monthGrid(2026, 11);
    expect(weeks).toHaveLength(5);
    // 1 December 2026 is a Tuesday: Monday 30 November leads the first week.
    expect(weeks[0][0]).toEqual({ iso: "2026-11-30", day: 30, inMonth: false });
    expect(weeks[0][1]).toEqual({ iso: "2026-12-01", day: 1, inMonth: true });
    expect(weeks[4][3]).toEqual({ iso: "2026-12-31", day: 31, inMonth: true });
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });

  it("pending entries are red from their day on; done and future ones are not", () => {
    const today = "2026-12-10";
    expect(isRedEntry(entry({ entry_date: "2026-12-10" }), today)).toBe(true);
    expect(isRedEntry(entry({ entry_date: "2026-12-03" }), today)).toBe(true);
    expect(isRedEntry(entry({ entry_date: "2026-12-11" }), today)).toBe(false);
    expect(isRedEntry(entry({ entry_date: "2026-12-03", status: "done" }), today)).toBe(false);
    expect(entryStateLabel(entry({ entry_date: "2026-12-03" }), today)).toBe("Overdue");
    expect(entryStateLabel(entry({ entry_date: "2026-12-10" }), today)).toBe("Due today");
    expect(entryStateLabel(entry({ entry_type: "cheque", cheque_status: "bounced" }), today)).toBe("Bounced");
  });

  it("a cheque is done when cleared; bounced stays pending to follow up", () => {
    expect(statusForCheque("cleared", "pending")).toBe("done");
    expect(statusForCheque("bounced", "done")).toBe("pending");
    expect(statusForCheque("deposited", "pending")).toBe("pending");
    expect(statusForCheque("cleared", "cancelled")).toBe("cancelled");
  });

  it("a day's list shows red ones first, high priority next, then by time; done last", () => {
    const today = "2026-12-05";
    const list = groupByDate(
      [
        entry({ id: "done", status: "done" }),
        entry({ id: "late", entry_time: "17:00" }),
        entry({ id: "early", entry_time: "09:30" }),
        entry({ id: "high", priority: "high", entry_time: "18:00" }),
      ],
      today,
    ).get("2026-12-05")!;
    expect(list.map((e) => e.id)).toEqual(["high", "early", "late", "done"]);
  });

  it("filters by type, tagged employee and status", () => {
    const all = [
      entry({ id: "a", entry_type: "collection", assigned_employee_ids: ["e1"] }),
      entry({ id: "b", entry_type: "cheque", status: "done" }),
      entry({ id: "c", assigned_employee_ids: ["e1", "e2"] }),
    ];
    expect(filterEntries(all, { employeeId: "e1" }).map((e) => e.id)).toEqual(["a", "c"]);
    expect(filterEntries(all, { type: "cheque" }).map((e) => e.id)).toEqual(["b"]);
    expect(filterEntries(all, { status: "pending" }).map((e) => e.id)).toEqual(["a", "c"]);
  });

  it("top cards: due today, overdue, collections to get, cheques to deposit", () => {
    const today = "2026-12-05";
    expect(
      summarize(
        [
          entry({ entry_type: "collection", amount: 25000 }),
          entry({ entry_type: "collection", amount: 5000, entry_date: "2026-12-01" }),
          entry({ entry_type: "collection", amount: 999, status: "done" }),
          entry({ entry_type: "cheque", cheque_status: "received", entry_date: "2026-12-20" }),
          entry({ entry_type: "cheque", cheque_status: "deposited" }),
        ],
        today,
      ),
    ).toEqual({ dueToday: 2, overdue: 1, collectionAmount: 30000, chequesToDeposit: 1 });
  });

  it("form checks and a title from the type and party", () => {
    const ok: PlannerEntryInput = {
      entry_date: "2026-12-05", entry_time: null, entry_type: "task", title: "Visit", notes: null, customer_id: null,
      supplier_id: null, party_name: null, amount: null, cheque_number: null, bank_name: null, cheque_status: null,
      priority: "normal", status: "pending", assigned_employee_ids: [], repeat_unit: null, repeat_every: 1, repeat_until: null,
    };
    expect(validateEntry(ok)).toBeNull();
    expect(validateEntry({ ...ok, title: "  " })).toBe("Write what is to be done");
    expect(validateEntry({ ...ok, amount: -1 })).toBe("Amount must be 0 or more");
    expect(validateEntry({ ...ok, repeat_unit: "month", repeat_every: 0 })).toBe("Repeat every 1 to 99");
    expect(validateEntry({ ...ok, repeat_unit: "month", repeat_until: "2026-12-04" })).toBe("Repeat until must be on or after the date");
    expect(validateEntry({ ...ok, repeat_unit: "month", repeat_until: "2027-03-31" })).toBeNull();
    expect(defaultTitle("collection", "Ramesh Traders")).toBe("Collect payment – Ramesh Traders");
    expect(defaultTitle("cheque", "Ramesh Traders")).toBe("Deposit cheque – Ramesh Traders");
    expect(defaultTitle("task", "Ramesh")).toBe("");
  });

  it("bills due: balance after payments and sale returns; red from the due date", () => {
    expect(billBalance({ net_amount: 1000, paid_amount: 300, sale_return_adjust: 200 })).toBe(500);
    expect(billBalance({ net_amount: 1000, paid_amount: 1200 })).toBe(0);
    expect(isRedAuto({ date: "2026-12-05" }, "2026-12-05")).toBe(true);
    expect(isRedAuto({ date: "2026-12-06" }, "2026-12-05")).toBe(false);
    const byDate = groupAutoByDate([
      { kind: "quote_follow_up", id: "q", date: "2026-12-05", number: "Q1", customer_id: null, customer_name: "A", amount: 9000 },
      { kind: "bill_due", id: "b1", date: "2026-12-05", number: "B1", customer_id: null, customer_name: "A", amount: 100 },
      { kind: "bill_due", id: "b2", date: "2026-12-05", number: "B2", customer_id: null, customer_name: "B", amount: 700 },
    ]);
    expect(byDate.get("2026-12-05")!.map((a) => a.id)).toEqual(["b2", "b1", "q"]);
  });

  it("cheque register: where each cheque is, totals, oldest first", () => {
    const cheques = [
      entry({ id: "r2", entry_type: "cheque", cheque_status: "received", entry_date: "2026-12-09", amount: 5000 }),
      entry({ id: "r1", entry_type: "cheque", cheque_status: "received", entry_date: "2026-12-02", amount: 2000 }),
      entry({ id: "d", entry_type: "cheque", cheque_status: "deposited", amount: 7000 }),
      entry({ id: "b", entry_type: "cheque", cheque_status: "bounced", amount: 3000 }),
      entry({ id: "c", entry_type: "cheque", cheque_status: "cleared", status: "done", amount: 1000 }),
      entry({ id: "x", entry_type: "cheque", cheque_status: "received", status: "cancelled", amount: 999 }),
    ];
    expect(chequeViewOf(cheques[0])).toBe("to_deposit");
    expect(chequeViewOf(entry({ entry_type: "cheque", cheque_status: null }))).toBe("to_deposit");
    expect(chequeViewOf(cheques[5])).toBeNull();
    expect(chequeTotals(cheques)).toEqual({
      to_deposit: { count: 2, amount: 7000 },
      deposited: { count: 1, amount: 7000 },
      bounced: { count: 1, amount: 3000 },
      cleared: { count: 1, amount: 1000 },
    });
    expect(chequesInView(cheques, "to_deposit").map((c) => c.id)).toEqual(["r1", "r2"]);
    expect(chequesInView(cheques, "all")).toHaveLength(5);
  });
});
