import { LocalNotifications } from "@capacitor/local-notifications";
import { addDays, format } from "date-fns";
import { isLeadActive, type Lead } from "@/lib/data/leads";
import { phoneRemindersSupported, reminderNotificationId } from "@/lib/fieldTaskReminders";
import { rupees, showTime } from "@/lib/leadsApp";

/**
 * Leads app: the phone rings for follow-ups, also when the app is closed (Android app).
 *  - at the follow-up time of each lead, with Call / WhatsApp / After 1 hour on the notification
 *  - 10 AM: how many follow-ups today
 *  - 6 PM: the ones still late
 * The alarms are put on the phone's own list again whenever the leads change, so a lead that was
 * done, moved or given to someone else no longer rings.
 */

export type LeadReminderPrefs = {
  /** Ring at the follow-up time. */
  ring: boolean;
  /** Every day at 10 AM. */
  morning: boolean;
  /** Late ones at 6 PM. */
  late: boolean;
  /** When the owner gives a lead. */
  given: boolean;
};
export const DEFAULT_REMINDER_PREFS: LeadReminderPrefs = { ring: true, morning: true, late: true, given: true };
export const MORNING_HOUR = 10;
export const LATE_HOUR = 18;
/** Follow-up alarms on the phone at a time (the next ones go on as these ring). */
export const MAX_LEAD_ALARMS = 30;
const DAILY_DAYS = 7;

const prefsKey = (userId: string) => `leads-app:reminders:${userId}`;
export function loadReminderPrefs(userId: string): LeadReminderPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(prefsKey(userId)) ?? "{}") as Partial<LeadReminderPrefs>;
    return {
      ring: v.ring !== false,
      morning: v.morning !== false,
      late: v.late !== false,
      given: v.given !== false,
    };
  } catch {
    return { ...DEFAULT_REMINDER_PREFS };
  }
}
export function saveReminderPrefs(userId: string, prefs: LeadReminderPrefs): void {
  try {
    localStorage.setItem(prefsKey(userId), JSON.stringify(prefs));
  } catch {
    /* storage blocked: the choice lasts until the app closes */
  }
}

/**
 * Leads this phone rings for: the ones given to this staff member. The owner's phone rings for
 * leads not given to anybody; a lead given to staff rings on the staff member's phone.
 */
export function leadsToRing(leads: readonly Lead[], me: { userId: string; employeeId: string | null; isOwner: boolean }): Lead[] {
  return leads.filter(
    (l) =>
      isLeadActive(l.status) &&
      (l.assigned_employee_id ? l.assigned_employee_id === me.employeeId : me.isOwner || l.created_by === me.userId),
  );
}

export function leadDueAt(l: Pick<Lead, "follow_up_date" | "follow_up_time">): Date | null {
  const t = String(l.follow_up_time ?? "").slice(0, 5);
  if (!l.follow_up_date || !/^\d{2}:\d{2}$/.test(t)) return null;
  const d = new Date(`${l.follow_up_date}T${t}:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}
export const leadRingKey = (l: Pick<Lead, "id" | "follow_up_date" | "follow_up_time">) =>
  `lead:${l.id}@${l.follow_up_date}T${String(l.follow_up_time ?? "").slice(0, 5)}`;

export const leadRingTitle = (l: Pick<Lead, "name">) => `Follow up: ${l.name}`;
export const leadRingBody = (l: Pick<Lead, "requirement" | "expected_value" | "city">) =>
  [l.requirement?.trim(), l.expected_value ? rupees(l.expected_value) : null].filter(Boolean).join(", ") || l.city?.trim() || "Tap to open the lead";

export type LeadAlarm = {
  id: number;
  key: string;
  title: string;
  body: string;
  at: Date;
  kind: "lead" | "morning" | "late";
  leadId?: string;
};

const names = (list: readonly Lead[]) => {
  const first = list.slice(0, 3).map((l) => l.name).join(", ");
  return list.length > 3 ? `${first} and ${list.length - 3} more` : first;
};

/** Everything the phone should ring for from now on. `leads` = leadsToRing(). */
export function leadAlarms(leads: readonly Lead[], prefs: LeadReminderPrefs, now: Date): LeadAlarm[] {
  const out: LeadAlarm[] = [];
  const alarm = (key: string, a: Omit<LeadAlarm, "id" | "key">) => out.push({ id: reminderNotificationId(key), key, ...a });
  const dated = leads
    .filter((l) => !!l.follow_up_date)
    .sort((a, b) => a.follow_up_date!.localeCompare(b.follow_up_date!) || (a.follow_up_time ?? "99").localeCompare(b.follow_up_time ?? "99"));

  if (prefs.ring) {
    for (const l of dated) {
      const at = leadDueAt(l);
      if (!at || at.getTime() <= now.getTime()) continue;
      alarm(leadRingKey(l), { kind: "lead", leadId: l.id, title: leadRingTitle(l), body: leadRingBody(l), at });
      if (out.length >= MAX_LEAD_ALARMS) break;
    }
  }
  // The next days are worked out from today's leads: right also when the app is not opened till then.
  for (let i = 0; i < DAILY_DAYS; i += 1) {
    const day = addDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), i);
    const date = format(day, "yyyy-MM-dd");
    const morning = new Date(day.getFullYear(), day.getMonth(), day.getDate(), MORNING_HOUR);
    if (prefs.morning && morning > now) {
      const due = dated.filter((l) => l.follow_up_date! <= date);
      const late = due.filter((l) => l.follow_up_date! < date);
      if (due.length > 0) {
        const first = due[0];
        alarm(`leads-morning:${date}`, {
          kind: "morning",
          at: morning,
          title: `${due.length} ${due.length === 1 ? "follow-up" : "follow-ups"} today`,
          body: [
            late.length ? `${late.length} ${late.length === 1 ? "is" : "are"} late.` : "",
            `First: ${first.name}${first.expected_value ? `, ${rupees(first.expected_value)}` : ""}.`,
          ]
            .filter(Boolean)
            .join(" "),
        });
      }
    }
    const evening = new Date(day.getFullYear(), day.getMonth(), day.getDate(), LATE_HOUR);
    if (prefs.late && evening > now) {
      const late = dated.filter((l) => l.follow_up_date! < date || (l.follow_up_date === date && (l.follow_up_time ?? "00:00") < `${LATE_HOUR - 1}:00`));
      if (late.length > 0) {
        alarm(`leads-late:${date}`, {
          kind: "late",
          at: evening,
          title: `${late.length} ${late.length === 1 ? "follow-up is" : "follow-ups are"} late`,
          body: names(late),
        });
      }
    }
  }
  return out;
}

/** Follow-ups whose time came in the last `windowMs` and were not shown on this phone yet. */
export function leadsDueNow(leads: readonly Lead[], now: Date, shown: ReadonlySet<string>, windowMs = 10 * 60_000): Lead[] {
  const t = now.getTime();
  return leads.filter((l) => {
    const due = leadDueAt(l)?.getTime();
    return due !== undefined && due <= t && due > t - windowMs && !shown.has(leadRingKey(l));
  });
}

export const ringLine = (l: Lead) => [showTime(l.follow_up_time), leadRingBody(l)].filter(Boolean).join(" · ");

// ── The phone's alarm list (Android app) ───────────────────────────────────────────────────

const IDS_KEY = "leads-app:scheduled";
const CHANNEL_ID = "lead_follow_ups";
const ACTION_TYPE = "lead-follow-up";

function savedIds(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(IDS_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  } catch {
    return [];
  }
}
function saveIds(ids: readonly number[]): void {
  try {
    localStorage.setItem(IDS_KEY, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
}

let prepared = false;
async function prepare(): Promise<void> {
  if (prepared) return;
  prepared = true;
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: "Follow-up reminders",
      description: "Rings at the follow-up time of a lead",
      importance: 5,
      visibility: 1,
      vibration: true,
    });
  } catch {
    /* older Android: no channels */
  }
  try {
    await LocalNotifications.registerActionTypes({
      types: [
        {
          id: ACTION_TYPE,
          actions: [
            { id: "call", title: "Call" },
            { id: "whatsapp", title: "WhatsApp" },
            { id: "later", title: "After 1 hour" },
          ],
        },
      ],
    });
  } catch {
    /* the notification still opens the lead */
  }
}

export type LeadSync = "unsupported" | "no-permission" | "scheduled";

let running: Promise<unknown> = Promise.resolve();
/** Puts `alarms` on the phone and takes the old ones off. One at a time, in the order asked. */
export function syncLeadAlarms(alarms: readonly LeadAlarm[], paths: { home: string; lead: (id: string) => string }): Promise<LeadSync> {
  const job = running.then(async (): Promise<LeadSync> => {
    if (!phoneRemindersSupported()) return "unsupported";
    if ((await LocalNotifications.checkPermissions()).display !== "granted") return "no-permission";
    await prepare();
    const old = savedIds();
    if (old.length > 0) await LocalNotifications.cancel({ notifications: old.map((id) => ({ id })) });
    if (alarms.length > 0) {
      await LocalNotifications.schedule({
        notifications: alarms.map((a) => ({
          id: a.id,
          title: a.title,
          body: a.body,
          channelId: CHANNEL_ID,
          schedule: { at: a.at, allowWhileIdle: true },
          ...(a.kind === "lead" ? { actionTypeId: ACTION_TYPE } : {}),
          extra: { kind: "ezzy-lead", leadId: a.leadId ?? null, path: a.leadId ? paths.lead(a.leadId) : paths.home },
        })),
      });
    }
    saveIds(alarms.map((a) => a.id));
    return "scheduled";
  });
  running = job.catch(() => undefined);
  return job;
}

/** Log out, or another shop: nothing of this shop rings any more. */
export async function clearLeadAlarms(): Promise<void> {
  try {
    if (!phoneRemindersSupported()) return;
    const old = savedIds();
    if (old.length > 0) await LocalNotifications.cancel({ notifications: old.map((id) => ({ id })) });
    saveIds([]);
  } catch {
    /* the alarms are replaced at the next opening */
  }
}

export type LeadTap = { action: "open" | "call" | "whatsapp" | "later"; leadId: string | null; path: string };
/** A tap on a follow-up notification or on one of its buttons. */
export function onLeadReminderTap(handle: (tap: LeadTap) => void): () => void {
  if (!phoneRemindersSupported()) return () => {};
  let remove: (() => void) | undefined;
  let cancelled = false;
  void LocalNotifications.addListener("localNotificationActionPerformed", (ev) => {
    const extra = (ev.notification?.extra ?? {}) as { kind?: string; leadId?: string | null; path?: string };
    if (extra.kind !== "ezzy-lead") return;
    const action = ev.actionId === "call" || ev.actionId === "whatsapp" || ev.actionId === "later" ? ev.actionId : "open";
    handle({ action, leadId: extra.leadId ?? null, path: extra.path ?? "" });
  }).then((l) => {
    if (cancelled) void l.remove();
    else remove = () => void l.remove();
  });
  return () => {
    cancelled = true;
    remove?.();
  };
}

/** Android 12+: without "Alarms & reminders" the phone may ring some minutes late. */
export async function exactAlarmAllowed(): Promise<boolean> {
  try {
    if (!phoneRemindersSupported()) return true;
    return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === "granted";
  } catch {
    return true;
  }
}
export async function askExactAlarm(): Promise<boolean> {
  try {
    return (await LocalNotifications.changeExactNotificationSetting()).exact_alarm === "granted";
  } catch {
    return false;
  }
}

// ── A phone notification now (a new lead, or the web app in the background) ─────────────────

export async function notifyNow(id: string, title: string, body: string, path: string, leadId: string | null): Promise<void> {
  try {
    if (phoneRemindersSupported()) {
      if ((await LocalNotifications.checkPermissions()).display !== "granted") return;
      await prepare();
      await LocalNotifications.schedule({
        notifications: [
          {
            id: reminderNotificationId(id),
            title,
            body,
            channelId: CHANNEL_ID,
            schedule: { at: new Date(Date.now() + 500), allowWhileIdle: true },
            extra: { kind: "ezzy-lead", leadId, path },
          },
        ],
      });
      return;
    }
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const options = { body, tag: id, data: { source: "ezzy-lead", url: `${window.location.origin}${path}` } };
    const reg = await navigator.serviceWorker?.getRegistration?.();
    if (reg?.showNotification) await reg.showNotification(title, options);
    else new Notification(title, options);
  } catch {
    /* the card inside the app still shows */
  }
}
