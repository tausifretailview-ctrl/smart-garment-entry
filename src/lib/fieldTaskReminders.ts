import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { format, parseISO } from "date-fns";
import type { PlannerEntry } from "@/lib/data/planner";

/**
 * Field Sales → My tasks → a reminder with a time (Dec 2026): the salesman is reminded at that
 * time.
 *  - App open (phone app or browser): an alarm card at the time (toast + vibration), and a
 *    browser notification when the tab is in the background and notifications are allowed.
 *  - Android app 1.4.0 or later: a phone notification is scheduled (Local Notifications plugin),
 *    so it rings even when the app is closed. Tapping it opens My tasks.
 * Only pending work tagged to the salesman, dated today to two weeks ahead, with a time.
 *
 * The plugin is imported statically: a Capacitor plugin is a Proxy that answers `then`, so it is
 * never returned from an async function or awaited itself.
 */

export const FIELD_TASK_CHANNEL_ID = "field_tasks";
/** Most phones keep up to 500 alarms per app; stay well below. */
export const MAX_SCHEDULED_REMINDERS = 40;
/** A reminder whose time passed while the app was closed still shows when it opens, for this long. */
export const MISSED_REMINDER_WINDOW_MS = 2 * 60 * 60 * 1000;
/** With phone notifications on, only reminders that come due while the app is open show in it. */
export const LIVE_REMINDER_WINDOW_MS = 90 * 1000;

type ReminderEntry = Pick<
  PlannerEntry,
  "id" | "entry_date" | "entry_time" | "title" | "party_name" | "amount" | "status" | "entry_type"
> & { projected?: boolean };

/** When the reminder rings (the phone's local time), or null when it has no time. */
export function reminderDueAt(e: Pick<ReminderEntry, "entry_date" | "entry_time">): Date | null {
  const t = String(e.entry_time ?? "").slice(0, 5);
  if (!e.entry_date || !/^\d{2}:\d{2}$/.test(t)) return null;
  const d = new Date(`${e.entry_date}T${t}:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Changes when the date or time is changed, so a moved reminder rings again. */
export function reminderKey(e: Pick<ReminderEntry, "id" | "entry_date" | "entry_time">): string {
  return `${e.id}@${e.entry_date}T${String(e.entry_time ?? "").slice(0, 5)}`;
}

/** A stable positive 31-bit id for the phone's alarm (Android needs an int). */
export function reminderNotificationId(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 1) || 1;
}

const isLive = (e: ReminderEntry) => e.status === "pending" && !e.projected;

/** Reminders still to ring, soonest first. */
export function upcomingReminders<T extends ReminderEntry>(entries: readonly T[], now: Date, limit = MAX_SCHEDULED_REMINDERS): T[] {
  return entries
    .filter((e) => isLive(e) && (reminderDueAt(e)?.getTime() ?? 0) > now.getTime())
    .sort((a, b) => reminderDueAt(a)!.getTime() - reminderDueAt(b)!.getTime())
    .slice(0, limit);
}

/** Reminders that came due within `windowMs` and have not been shown. */
export function remindersDueNow<T extends ReminderEntry>(
  entries: readonly T[],
  now: Date,
  shown: ReadonlySet<string>,
  windowMs = MISSED_REMINDER_WINDOW_MS,
): T[] {
  const t = now.getTime();
  return entries.filter((e) => {
    if (!isLive(e)) return false;
    const due = reminderDueAt(e)?.getTime();
    return due !== undefined && due <= t && due > t - windowMs && !shown.has(reminderKey(e));
  });
}

/** Milliseconds until the next reminder rings (null when none is left). */
export function msUntilNextReminder(entries: readonly ReminderEntry[], now: Date): number | null {
  const next = upcomingReminders(entries, now, 1)[0];
  return next ? reminderDueAt(next)!.getTime() - now.getTime() : null;
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** "RAJ FOOTWEAR · ₹5,000 · 4:30 PM" */
export function reminderBody(e: ReminderEntry): string {
  const due = reminderDueAt(e);
  return [
    e.party_name?.trim() || null,
    e.amount != null && Number(e.amount) > 0 ? rupees(Number(e.amount)) : null,
    due ? format(due, "h:mm a") : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function reminderTitle(e: Pick<ReminderEntry, "title" | "entry_type">): string {
  const what = String(e.title ?? "").trim() || (e.entry_type === "collection" ? "Collect payment" : "Task");
  return `⏰ ${what}`;
}

// ── Shown reminders (per shop and login, this device) ─────────────────────────

const shownKey = (orgId: string, userId: string) => `fs-task-reminders-shown:${orgId}:${userId}`;

export function loadShownReminders(orgId: string, userId: string): Set<string> {
  try {
    const raw = localStorage.getItem(shownKey(orgId, userId));
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.map(String) : []);
  } catch {
    return new Set();
  }
}

export function markRemindersShown(orgId: string, userId: string, keys: readonly string[]): void {
  if (keys.length === 0) return;
  try {
    const all = [...loadShownReminders(orgId, userId), ...keys];
    localStorage.setItem(shownKey(orgId, userId), JSON.stringify(Array.from(new Set(all)).slice(-200)));
  } catch {
    /* storage blocked: the reminder may show again, which is harmless */
  }
}

// ── Phone notifications (Android app 1.4.0+) ──────────────────────────────────

const SCHEDULED_IDS_KEY = "fs-task-reminders-scheduled";

export function phoneRemindersSupported(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("LocalNotifications");
  } catch {
    return false;
  }
}

function loadScheduledIds(): number[] {
  try {
    const list = JSON.parse(localStorage.getItem(SCHEDULED_IDS_KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? list.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  } catch {
    return [];
  }
}

function saveScheduledIds(ids: readonly number[]) {
  try {
    localStorage.setItem(SCHEDULED_IDS_KEY, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
}

let channelReady = false;

/** Asks for notification permission (from a tap, e.g. saving a reminder with a time). */
export async function askReminderPermission(): Promise<boolean> {
  try {
    if (phoneRemindersSupported()) {
      const now = await LocalNotifications.checkPermissions();
      if (now.display === "granted") return true;
      if (now.display === "denied") return false;
      const res = await LocalNotifications.requestPermissions();
      return res.display === "granted";
    }
    if (typeof Notification !== "undefined" && !Capacitor.isNativePlatform()) {
      if (Notification.permission === "granted") return true;
      if (Notification.permission === "denied") return false;
      return (await Notification.requestPermission()) === "granted";
    }
  } catch {
    /* not available */
  }
  return false;
}

export type PhoneReminderSync = "unsupported" | "no-permission" | "scheduled";

/**
 * Puts the salesman's next reminders on the phone's alarm list (and takes off the ones that
 * were done, moved or removed). Asks for permission only when there is something to ring.
 */
export async function syncPhoneReminders(
  entries: readonly ReminderEntry[],
  now: Date,
  tasksPath: string,
): Promise<PhoneReminderSync> {
  if (!phoneRemindersSupported()) return "unsupported";
  const due = upcomingReminders(entries, now);
  let perm = (await LocalNotifications.checkPermissions()).display;
  if (perm !== "granted" && perm !== "denied" && due.length > 0) {
    perm = (await LocalNotifications.requestPermissions()).display;
  }
  if (perm !== "granted") return "no-permission";

  if (!channelReady) {
    try {
      await LocalNotifications.createChannel({
        id: FIELD_TASK_CHANNEL_ID,
        name: "My tasks reminders",
        description: "Reminders for your tasks at the time you set",
        importance: 5,
        visibility: 1,
        vibration: true,
      });
    } catch {
      /* older Android: no channels */
    }
    channelReady = true;
  }

  const old = loadScheduledIds();
  if (old.length > 0) {
    await LocalNotifications.cancel({ notifications: old.map((id) => ({ id })) });
  }
  const notifications = due.map((e) => {
    const key = reminderKey(e);
    return {
      id: reminderNotificationId(key),
      title: reminderTitle(e),
      body: reminderBody(e) || "Reminder from My tasks",
      channelId: FIELD_TASK_CHANNEL_ID,
      schedule: { at: reminderDueAt(e)!, allowWhileIdle: true },
      extra: { kind: "fs-task", path: tasksPath, key },
    };
  });
  if (notifications.length > 0) await LocalNotifications.schedule({ notifications });
  saveScheduledIds(notifications.map((n) => n.id));
  return "scheduled";
}

/** Tapping a reminder notification opens My tasks. */
export function onPhoneReminderTap(open: (path: string) => void): () => void {
  if (!phoneRemindersSupported()) return () => {};
  let remove: (() => void) | undefined;
  let cancelled = false;
  void LocalNotifications.addListener("localNotificationActionPerformed", (ev) => {
    const extra = (ev.notification?.extra ?? {}) as { kind?: string; path?: string };
    if (extra.kind === "fs-task" && extra.path) open(extra.path);
  }).then((listener) => {
    if (cancelled) void listener.remove();
    else remove = () => void listener.remove();
  });
  return () => {
    cancelled = true;
    remove?.();
  };
}

/** "Today 4:30 PM" / "Tue 9 Dec, 10:00 AM" for the sheet's hint. */
export function reminderWhenLabel(date: string, time: string, today: string): string {
  if (!time) return "";
  const t = format(parseISO(`2000-01-01T${time}`), "h:mm a");
  return date === today ? `Today ${t}` : `${format(parseISO(date), "EEE d MMM")}, ${t}`;
}
