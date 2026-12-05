/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from "vitest";

const perm = { display: "prompt" as string };
const schedule = vi.fn(async (_o: unknown) => ({}));
const cancel = vi.fn(async (_o: unknown) => {});
const requestPermissions = vi.fn(async () => ({ display: "granted" }));

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true, isPluginAvailable: (n: string) => n === "LocalNotifications" },
}));
vi.mock("@capacitor/local-notifications", () => ({
  LocalNotifications: {
    checkPermissions: async () => ({ display: perm.display }),
    requestPermissions: () => requestPermissions(),
    createChannel: async () => {},
    schedule: (o: unknown) => schedule(o),
    cancel: (o: unknown) => cancel(o),
  },
}));

import { FIELD_TASK_CHANNEL_ID, syncPhoneReminders } from "./fieldTaskReminders";

const task = (id: string, date: string, time: string | null) => ({
  id,
  entry_date: date,
  entry_time: time,
  title: `Visit ${id}`,
  party_name: null,
  amount: null,
  status: "pending" as const,
  entry_type: "task" as const,
});

beforeEach(() => {
  localStorage.clear();
  perm.display = "prompt";
  schedule.mockClear();
  cancel.mockClear();
  requestPermissions.mockClear();
});

describe("phone notifications for task reminders (Android app 1.4.0+)", () => {
  it("asks once, then books the coming reminders with My tasks to open on tap", async () => {
    const now = new Date("2026-12-05T12:00:00");
    const res = await syncPhoneReminders(
      [task("a", "2026-12-05", "16:30"), task("past", "2026-12-05", "09:00"), task("b", "2026-12-06", null)],
      now,
      "/acme/salesman/tasks",
    );
    expect(res).toBe("scheduled");
    expect(requestPermissions).toHaveBeenCalledTimes(1);
    const { notifications } = schedule.mock.calls[0][0] as { notifications: Array<Record<string, unknown>> };
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      title: "⏰ Visit a",
      channelId: FIELD_TASK_CHANNEL_ID,
      extra: { kind: "fs-task", path: "/acme/salesman/tasks" },
    });
    expect((notifications[0].schedule as { at: Date }).at.getTime()).toBe(new Date("2026-12-05T16:30:00").getTime());

    // Next sync (the reminder was done): the old alarm is taken off, nothing new is booked.
    perm.display = "granted";
    await syncPhoneReminders([], now, "/acme/salesman/tasks");
    expect(cancel).toHaveBeenCalledWith({ notifications: [{ id: notifications[0].id }] });
    expect(schedule).toHaveBeenCalledTimes(1);
  });

  it("notifications turned off: nothing is booked", async () => {
    perm.display = "denied";
    await expect(syncPhoneReminders([task("a", "2099-12-05", "16:30")], new Date(), "/x")).resolves.toBe("no-permission");
    expect(schedule).not.toHaveBeenCalled();
    expect(requestPermissions).not.toHaveBeenCalled();
  });
});
