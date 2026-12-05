import { describe, expect, it, vi } from "vitest";

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => false, isPluginAvailable: () => false },
}));
vi.mock("@capacitor/local-notifications", () => ({ LocalNotifications: {} }));

import {
  MISSED_REMINDER_WINDOW_MS,
  msUntilNextReminder,
  reminderBody,
  reminderDueAt,
  reminderKey,
  reminderNotificationId,
  reminderTitle,
  reminderWhenLabel,
  remindersDueNow,
  syncPhoneReminders,
  upcomingReminders,
} from "./fieldTaskReminders";

const task = (id: string, date: string, time: string | null, extra: Record<string, unknown> = {}) => ({
  id,
  entry_date: date,
  entry_time: time,
  title: `Visit ${id}`,
  party_name: "RAJ FOOTWEAR",
  amount: null as number | null,
  status: "pending" as const,
  entry_type: "task" as const,
  ...extra,
});

const at = (s: string) => new Date(s);

describe("Field Sales task reminders", () => {
  it("rings at the reminder's date and time (phone's local time); no time, no ring", () => {
    expect(reminderDueAt(task("a", "2026-12-05", "16:30"))?.getTime()).toBe(at("2026-12-05T16:30:00").getTime());
    expect(reminderDueAt(task("a", "2026-12-05", "16:30:00"))?.getTime()).toBe(at("2026-12-05T16:30:00").getTime());
    expect(reminderDueAt(task("a", "2026-12-05", null))).toBeNull();
  });

  it("books only pending, timed reminders still to come, soonest first", () => {
    const now = at("2026-12-05T12:00:00");
    const list = [
      task("late", "2026-12-05", "10:00"),
      task("eve", "2026-12-05", "18:00"),
      task("tomorrow", "2026-12-06", "09:00"),
      task("noon-soon", "2026-12-05", "12:30"),
      task("untimed", "2026-12-05", null),
      task("done", "2026-12-05", "15:00", { status: "done" }),
      task("projected", "2026-12-07", "15:00", { projected: true }),
    ];
    expect(upcomingReminders(list, now).map((e) => e.id)).toEqual(["noon-soon", "eve", "tomorrow"]);
    expect(msUntilNextReminder(list, now)).toBe(30 * 60 * 1000);
    expect(msUntilNextReminder([task("late", "2026-12-05", "10:00")], now)).toBeNull();
  });

  it("shows a reminder that came due once; a missed one only within two hours", () => {
    const now = at("2026-12-05T12:00:00");
    const list = [task("now", "2026-12-05", "12:00"), task("old", "2026-12-05", "09:00"), task("soon", "2026-12-05", "12:05")];
    expect(remindersDueNow(list, now, new Set()).map((e) => e.id)).toEqual(["now"]);
    expect(remindersDueNow(list, now, new Set([reminderKey(list[0])]))).toEqual([]);
    expect(remindersDueNow(list, at("2026-12-05T10:59:00"), new Set(), MISSED_REMINDER_WINDOW_MS).map((e) => e.id)).toEqual(["old"]);
  });

  it("a reminder moved to another time rings again", () => {
    const before = task("a", "2026-12-05", "10:00");
    const after = task("a", "2026-12-05", "11:00");
    expect(reminderKey(before)).not.toBe(reminderKey(after));
    expect(reminderNotificationId(reminderKey(before))).not.toBe(reminderNotificationId(reminderKey(after)));
    const id = reminderNotificationId(reminderKey(before));
    expect(Number.isInteger(id) && id > 0 && id <= 0x7fffffff).toBe(true);
  });

  it("the notification text", () => {
    const e = task("a", "2026-12-05", "16:30", { title: "Collect payment – RAJ FOOTWEAR", amount: 5000, entry_type: "collection" });
    expect(reminderTitle(e)).toBe("⏰ Collect payment – RAJ FOOTWEAR");
    expect(reminderBody(e)).toBe("RAJ FOOTWEAR · ₹5,000 · 4:30 PM");
    expect(reminderWhenLabel("2026-12-05", "16:30", "2026-12-05")).toBe("Today 4:30 PM");
    expect(reminderWhenLabel("2026-12-08", "09:00", "2026-12-05")).toBe("Tue 8 Dec, 9:00 AM");
  });

  it("a browser or an older app books nothing on the phone", async () => {
    await expect(syncPhoneReminders([task("a", "2099-01-01", "10:00")], new Date(), "/acme/salesman/tasks")).resolves.toBe("unsupported");
  });
});
