import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { showAutoClosingToast } from "@/lib/autoClosingToast";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { fetchEmployeeUpcoming, todayIso, type PlannerEntry } from "@/lib/data/planner";
import {
  LIVE_REMINDER_WINDOW_MS,
  MISSED_REMINDER_WINDOW_MS,
  loadShownReminders,
  markRemindersShown,
  msUntilNextReminder,
  onPhoneReminderTap,
  reminderBody,
  reminderKey,
  reminderTitle,
  remindersDueNow,
  syncPhoneReminders,
} from "@/lib/fieldTaskReminders";

/** Two weeks of reminders are booked on the phone. */
const REMINDER_DAYS = 14;
/** Look again now and then, also for work the shop tags to the salesman. */
const REFETCH_MS = 10 * 60 * 1000;
/** Never sleep longer than this between checks (timers drift while the phone sleeps). */
const MAX_WAIT_MS = 5 * 60 * 1000;

const fsTaskRemindersKey = (orgId: string | undefined, employeeId: string | null, today: string) =>
  ["fs-task-reminders", orgId, employeeId, today] as const;

/**
 * Field Sales: rings the salesman's task reminders at their time (src/lib/fieldTaskReminders.ts).
 * Mounted once in the Field Sales layout; draws nothing but toasts.
 */
export function FieldTaskReminders({ employeeId }: { employeeId: string | null }) {
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  const { getOrgPath } = useOrgNavigation();
  const navigate = useNavigate();
  const orgId = currentOrganization?.id;
  const userId = user?.id;
  const today = todayIso();
  const until = format(addDays(parseISO(today), REMINDER_DAYS), "yyyy-MM-dd");
  const tasksPath = getOrgPath("/salesman/tasks");
  const phoneBookedRef = useRef(false);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  const reminders = useQuery({
    queryKey: fsTaskRemindersKey(orgId, employeeId, today),
    enabled: !!orgId && !!employeeId,
    queryFn: () => fetchEmployeeUpcoming(orgId!, employeeId!, today, until),
    staleTime: 5 * 60 * 1000,
    refetchInterval: REFETCH_MS,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  const entries: PlannerEntry[] = useMemo(() => reminders.data ?? [], [reminders.data]);

  // Book the next reminders on the phone (Android app 1.4.0+); older apps and browsers skip it.
  useEffect(() => {
    if (!reminders.data) return;
    let live = true;
    void syncPhoneReminders(reminders.data, new Date(), tasksPath)
      .then((r) => {
        if (live) phoneBookedRef.current = r === "scheduled";
      })
      .catch(() => {
        if (live) phoneBookedRef.current = false;
      });
    return () => {
      live = false;
    };
  }, [reminders.data, tasksPath]);

  // Tapping the phone notification opens My tasks.
  useEffect(() => onPhoneReminderTap((path) => navigateRef.current(path)), []);

  // In the app: the alarm card when a reminder comes due.
  useEffect(() => {
    if (!orgId || !userId || entries.length === 0) return;
    let timer: number | undefined;

    const ring = () => {
      if (typeof document !== "undefined" && document.hidden && phoneBookedRef.current) return;
      const shown = loadShownReminders(orgId, userId);
      const windowMs = phoneBookedRef.current ? LIVE_REMINDER_WINDOW_MS : MISSED_REMINDER_WINDOW_MS;
      const due = remindersDueNow(entries, new Date(), shown, windowMs);
      if (due.length === 0) return;
      markRemindersShown(orgId, userId, due.map(reminderKey));
      try {
        navigator.vibrate?.([250, 120, 250]);
      } catch {
        /* no vibration */
      }
      for (const e of due.slice(0, 3)) {
        const title = reminderTitle(e);
        const body = reminderBody(e);
        showAutoClosingToast(
          title,
          {
            description: body || "Reminder from My tasks",
            position: "top-center",
            closeButton: true,
            action: { label: "Open", onClick: () => navigateRef.current(tasksPath) },
          },
          20_000,
        );
        // A browser tab in the background: a system notification, when allowed.
        if (!phoneBookedRef.current && typeof Notification !== "undefined" && Notification.permission === "granted" && document.hidden) {
          try {
            const n = new Notification(title, { body, tag: reminderKey(e) });
            n.onclick = () => {
              window.focus();
              navigateRef.current(tasksPath);
            };
          } catch {
            /* Android Chrome needs a service worker for this; the toast still shows */
          }
        }
      }
      if (due.length > 3) showAutoClosingToast(`+${due.length - 3} more reminders`, { position: "top-center" }, 8_000);
    };

    const schedule = () => {
      ring();
      const wait = msUntilNextReminder(entries, new Date());
      timer = window.setTimeout(schedule, Math.max(1000, Math.min(wait ?? MAX_WAIT_MS, MAX_WAIT_MS)));
    };
    schedule();

    const onVisible = () => {
      if (!document.hidden) ring();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      if (timer) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [entries, orgId, userId, tasksPath]);

  return null;
}
