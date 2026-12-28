// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Lead } from "@/lib/data/leads";

const phone = vi.hoisted(() => ({ native: true, display: "granted", scheduled: [] as { id: number; title: string; schedule: { at: Date }; actionTypeId?: string; extra: Record<string, unknown> }[], cancelled: [] as number[], tap: null as null | ((e: unknown) => void) }));
vi.mock("@/lib/fieldTaskReminders", async (load) => ({ ...(await load<object>()), phoneRemindersSupported: () => phone.native }));
vi.mock("@capacitor/local-notifications", () => ({
  LocalNotifications: {
    checkPermissions: async () => ({ display: phone.display }),
    createChannel: async () => undefined,
    registerActionTypes: async () => undefined,
    cancel: async (o: { notifications: { id: number }[] }) => void phone.cancelled.push(...o.notifications.map((n) => n.id)),
    schedule: async (o: { notifications: typeof phone.scheduled }) => void phone.scheduled.push(...o.notifications),
    addListener: async (_: string, fn: (e: unknown) => void) => {
      phone.tap = fn;
      return { remove: async () => undefined };
    },
  },
}));

import { clearLeadAlarms, DEFAULT_REMINDER_PREFS, leadAlarms, leadRingKey, leadsDueNow, leadsToRing, loadReminderPrefs, MAX_LEAD_ALARMS, onLeadReminderTap, saveReminderPrefs, syncLeadAlarms } from "./leadReminders";

const lead = (id: string, extra: Partial<Lead> = {}): Lead => ({
  id, organization_id: "o", lead_date: "2026-12-20", name: `Lead ${id}`, mobile: null, email: null, address: null, city: null,
  source: "whatsapp", requirement: "Kurtis", expected_value: 5000, status: "open", status_reason: null, follow_up_date: "2026-12-28",
  follow_up_time: "16:30", assigned_employee_id: "e1", customer_id: null, closed_at: null, created_at: "2026-12-20T10:00:00Z",
  created_by: null, temperature: "warm", stage: "new", ...extra,
});
const at = (h: number, m = 0, day = 28) => new Date(2026, 11, day, h, m);
const paths = { home: "/demo/leads-app", lead: (id: string) => `/demo/leads-app/lead/${id}` };

beforeEach(() => {
  localStorage.clear();
  Object.assign(phone, { native: true, display: "granted", scheduled: [], cancelled: [], tap: null });
});

describe("Leads reminders: whose phone rings", () => {
  it("the staff member's own leads; the owner's phone for leads given to nobody", () => {
    const all = [lead("mine"), lead("other", { assigned_employee_id: "e2" }), lead("nobody", { assigned_employee_id: null }), lead("done", { status: "confirmed" })];
    expect(leadsToRing(all, { userId: "u1", employeeId: "e1", isOwner: false }).map((l) => l.id)).toEqual(["mine"]);
    expect(leadsToRing(all, { userId: "boss", employeeId: null, isOwner: true }).map((l) => l.id)).toEqual(["nobody"]);
  });
});

describe("Leads reminders: when", () => {
  it("at the follow-up time, 10 AM with the day's list, 6 PM with the late ones", () => {
    const alarms = leadAlarms([lead("a"), lead("late", { follow_up_date: "2026-12-26", follow_up_time: "11:00" })], DEFAULT_REMINDER_PREFS, at(9));
    const lead1 = alarms.filter((a) => a.kind === "lead");
    expect(lead1).toMatchObject([{ leadId: "a", title: "Follow up: Lead a", body: "Kurtis, ₹5,000", at: at(16, 30) }]); // 26 Dec is over
    expect(alarms.find((a) => a.kind === "morning")).toMatchObject({ at: at(10), title: "2 follow-ups today", body: "1 is late. First: Lead late, ₹5,000." });
    expect(alarms.find((a) => a.kind === "late")).toMatchObject({ at: at(18), title: "2 follow-ups are late" });
    expect(new Set(alarms.map((a) => a.id)).size).toBe(alarms.length);
  });

  it("switches turn each one off; nothing rings without leads", () => {
    const off = { ring: false, morning: false, late: false, given: false };
    expect(leadAlarms([lead("a")], off, at(9))).toEqual([]);
    expect(leadAlarms([lead("a")], { ...off, ring: true }, at(9)).map((a) => a.kind)).toEqual(["lead"]);
    expect(leadAlarms([], DEFAULT_REMINDER_PREFS, at(9))).toEqual([]);
    saveReminderPrefs("u1", { ...DEFAULT_REMINDER_PREFS, morning: false });
    expect(loadReminderPrefs("u1")).toEqual({ ring: true, morning: false, late: true, given: true });
    expect(loadReminderPrefs("u2")).toEqual(DEFAULT_REMINDER_PREFS);
  });

  it("keeps the phone's alarm list small: the next ones only", () => {
    const many = Array.from({ length: 80 }, (_, i) => lead(`n${i}`, { follow_up_date: "2027-01-05" }));
    expect(leadAlarms(many, { ring: true, morning: false, late: false, given: false }, at(9))).toHaveLength(MAX_LEAD_ALARMS);
  });

  it("with the app open: rings once when the time comes, not for an old one", () => {
    const l = lead("a");
    expect(leadsDueNow([l], at(16, 29), new Set())).toEqual([]);
    expect(leadsDueNow([l], at(16, 31), new Set())).toEqual([l]);
    expect(leadsDueNow([l], at(16, 31), new Set([leadRingKey(l)]))).toEqual([]);
    expect(leadsDueNow([l], at(17, 0), new Set())).toEqual([]);
  });
});

describe("Leads reminders: the phone's alarms", () => {
  const alarms = (list: Lead[]) => leadAlarms(list, { ring: true, morning: false, late: false, given: false }, at(9));

  it("puts them on with the buttons, and takes a done lead off", async () => {
    expect(await syncLeadAlarms(alarms([lead("a"), lead("b", { follow_up_time: "17:00" })]), paths)).toBe("scheduled");
    expect(phone.scheduled).toHaveLength(2);
    expect(phone.scheduled[0]).toMatchObject({ actionTypeId: "lead-follow-up", extra: { kind: "ezzy-lead", leadId: "a", path: "/demo/leads-app/lead/a" } });
    const first = phone.scheduled.map((n) => n.id);
    phone.scheduled = [];
    await syncLeadAlarms(alarms([lead("b", { follow_up_time: "17:00" })]), paths);
    expect(phone.cancelled).toEqual(first);
    expect(phone.scheduled.map((n) => n.extra.leadId)).toEqual(["b"]);
    phone.cancelled = [];
    await clearLeadAlarms(); // log out
    expect(phone.cancelled).toHaveLength(1);
  });

  it("says when the phone does not allow it", async () => {
    phone.display = "denied";
    expect(await syncLeadAlarms(alarms([lead("a")]), paths)).toBe("no-permission");
    phone.native = false;
    expect(await syncLeadAlarms(alarms([lead("a")]), paths)).toBe("unsupported");
    expect(phone.scheduled).toEqual([]);
  });

  it("a tap opens the lead or does what the button says; other notifications are left alone", async () => {
    const taps: unknown[] = [];
    onLeadReminderTap((t) => taps.push(t));
    const extra = { kind: "ezzy-lead", leadId: "a", path: "/p" };
    phone.tap!({ actionId: "tap", notification: { extra } });
    phone.tap!({ actionId: "whatsapp", notification: { extra } });
    phone.tap!({ actionId: "tap", notification: { extra: { kind: "field-task" } } });
    expect(taps).toEqual([{ action: "open", leadId: "a", path: "/p" }, { action: "whatsapp", leadId: "a", path: "/p" }]);
  });
});
