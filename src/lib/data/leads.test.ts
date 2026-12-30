import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: Array<{ table: string; op: string; body?: unknown }> = [];
vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string, op: string, body?: unknown) => {
    calls.push({ table, op, body });
    const q: Record<string, unknown> = {};
    for (const m of ["eq", "is", "order", "gte", "lte", "select", "limit", "range"]) q[m] = () => q;
    q.single = () => Promise.resolve({ data: { id: "new-id" }, error: null });
    q.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
    return q;
  };
  return {
    supabase: {
      from: (table: string) => ({
        select: () => chain(table, "select"),
        insert: (body: unknown) => chain(table, "insert", body),
        update: (body: unknown) => chain(table, "update", body),
      }),
    },
  };
});

import {
  addLeadFollowUp,
  filterLeads,
  isLeadDue,
  isMissingLeadsTable,
  leadWhatsAppText,
  saveLead,
  summarizeLeads,
  type Lead,
  type LeadInput,
} from "./leads";

const lead = (id: string, extra: Partial<Lead> = {}): Lead => ({
  id, organization_id: "o", lead_date: "2026-11-20", name: `Lead ${id}`, mobile: null, email: null, address: null, city: null,
  source: "walk_in", requirement: null, expected_value: null, status: "open", status_reason: null, follow_up_date: null,
  follow_up_time: null, assigned_employee_id: null, customer_id: null, closed_at: null, created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:00:00Z", created_by: null, temperature: null, stage: "new", ...extra,
});
const TODAY = "2026-11-30";

describe("leads list order", () => {
  it("puts the latest new or followed-up lead on top", () => {
    const list = [
      lead("old-new", { lead_date: "2026-11-01", created_at: "2026-11-01T09:00:00Z", updated_at: "2026-11-01T09:00:00Z" }),
      lead("followed", { lead_date: "2026-10-01", created_at: "2026-10-01T09:00:00Z", updated_at: "2026-11-29T15:00:00Z" }),
      lead("fresh", { lead_date: "2026-11-28", created_at: "2026-11-28T09:00:00Z", updated_at: "2026-11-28T09:00:00Z" }),
    ];
    expect(filterLeads(list, { view: "all", search: "", employeeId: null, today: TODAY }).map((l) => l.id)).toEqual(["followed", "fresh", "old-new"]);
  });
});

describe("Leads", () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it("summary: open, hold, follow-ups today / overdue, confirmed this month, conversion", () => {
    const s = summarizeLeads(
      [
        lead("a", { follow_up_date: TODAY }),
        lead("b", { status: "hold", follow_up_date: "2026-11-28" }),
        lead("c", { follow_up_date: "2026-12-05" }),
        lead("d", { status: "confirmed", closed_at: "2026-11-15T10:00:00Z", follow_up_date: "2026-11-01" }),
        lead("e", { status: "confirmed", closed_at: "2026-10-15T10:00:00Z" }),
        lead("f", { status: "cancelled", closed_at: "2026-11-02T10:00:00Z" }),
      ],
      TODAY,
    );
    expect(s).toEqual({ open: 2, hold: 1, dueToday: 1, overdue: 1, confirmedThisMonth: 1, conversionPct: 67 });
    expect(summarizeLeads([lead("x")], TODAY).conversionPct).toBeNull();
  });

  it("views: follow-up due (today or earlier, open / hold), by status, search by name / mobile, staff", () => {
    const list = [
      lead("a", { name: "Ravi Kumar", mobile: "98765 43210", follow_up_date: TODAY, assigned_employee_id: "e1" }),
      lead("b", { name: "Sita", status: "hold", follow_up_date: "2026-11-25" }),
      lead("c", { name: "Gita", status: "confirmed", follow_up_date: "2026-11-01" }),
      lead("d", { name: "Mohan", follow_up_date: "2026-12-10", city: "Pune" }),
    ];
    expect(filterLeads(list, { view: "due", search: "", employeeId: null, today: TODAY }).map((l) => l.id)).toEqual(["b", "a"]);
    expect(filterLeads(list, { view: "open", search: "", employeeId: null, today: TODAY }).map((l) => l.id).sort()).toEqual(["a", "d"]);
    expect(filterLeads(list, { view: "all", search: "43210", employeeId: null, today: TODAY }).map((l) => l.id)).toEqual(["a"]);
    expect(filterLeads(list, { view: "all", search: "pune", employeeId: null, today: TODAY }).map((l) => l.id)).toEqual(["d"]);
    expect(filterLeads(list, { view: "all", search: "", employeeId: "e1", today: TODAY }).map((l) => l.id)).toEqual(["a"]);
    expect(isLeadDue(lead("x", { status: "confirmed", follow_up_date: "2026-11-01" }), TODAY)).toBe(false);
  });

  it("save: name needed, reason needed for hold / cancel, a closed lead keeps no follow-up date", async () => {
    const base: LeadInput = {
      lead_date: TODAY, name: "Ravi", mobile: " 9876543210 ", email: "", address: "", city: "", source: "phone", requirement: "",
      expected_value: 0, status: "open", status_reason: "", follow_up_date: "2026-12-02", follow_up_time: "11:30",
      assigned_employee_id: null, customer_id: "c1",
    };
    await expect(saveLead("o", { ...base, name: " " })).rejects.toThrow("Enter the customer's name");
    await expect(saveLead("o", { ...base, status: "hold" })).rejects.toThrow("Write why the lead is on hold");
    expect(await saveLead("o", base)).toBe("new-id");
    expect(calls.at(-1)).toMatchObject({
      table: "leads",
      op: "insert",
      body: { organization_id: "o", name: "Ravi", mobile: "9876543210", email: null, expected_value: null, follow_up_date: "2026-12-02", follow_up_time: "11:30", customer_id: null },
    });
    await saveLead("o", { ...base, status: "confirmed" }, "L1");
    expect(calls.at(-1)).toMatchObject({ table: "leads", op: "update", body: { status: "confirmed", follow_up_date: null, follow_up_time: null, customer_id: "c1" } });
  });

  it("follow-up: note into history, lead takes the new status and next date", async () => {
    await expect(addLeadFollowUp("o", { id: "L1", status: "open" }, { note: " ", status: "open", nextDate: null, byName: null })).rejects.toThrow("Write what was discussed");
    await expect(addLeadFollowUp("o", { id: "L1", status: "open" }, { note: "x", status: "cancelled", nextDate: null, byName: null })).rejects.toThrow("Write why the lead is cancelled");
    await addLeadFollowUp("o", { id: "L1", status: "open" }, { note: "Called, visit Sunday", status: "open", nextDate: "2026-12-06", byName: "Ravi S" });
    expect(calls.slice(-2)).toMatchObject([
      { table: "lead_followups", op: "insert", body: { lead_id: "L1", note: "Called, visit Sunday", status: "open", next_follow_up_date: "2026-12-06", created_by_name: "Ravi S" } },
      { table: "leads", op: "update", body: { status: "open", follow_up_date: "2026-12-06" } },
    ]);
    await addLeadFollowUp("o", { id: "L1", status: "open" }, { note: "Bought", status: "confirmed", nextDate: "2026-12-06", byName: null });
    expect(calls.at(-1)).toMatchObject({ table: "leads", op: "update", body: { status: "confirmed", follow_up_date: null, follow_up_time: null, status_reason: null } });
  });

  it("before SQL 83, WhatsApp text, and the calendar shows lead follow-ups", () => {
    expect(isMissingLeadsTable({ code: "42P01" })).toBe(true);
    expect(isMissingLeadsTable({ message: "Could not find the table 'public.leads' in the schema cache" })).toBe(true);
    expect(isMissingLeadsTable({ message: "permission denied" })).toBe(false);
    expect(leadWhatsAppText({ name: "Ravi", requirement: "wedding sherwani" }, "Ella Noor")).toContain("enquiry about wedding sherwani");
    const planner = readFileSync(join(process.cwd(), "src/pages/Planner.tsx"), "utf8");
    expect(planner).toContain("fetchLeadFollowUpsForPlanner");
    expect(planner).toContain('<SelectItem value="lead_follow_up">Lead follow-ups</SelectItem>');
  });
});
