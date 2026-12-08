import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { ArrowRight, BellOff, CalendarDays, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useWindowTabs } from "@/contexts/WindowTabsContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { cn } from "@/lib/utils";
import { isViewportFixedEntryPath } from "@/lib/entryPageLayout";
import { normalizeActivityPath, queueActivityNavigation } from "@/lib/activityCenterNavigation";
import {
  countBillsOverdue,
  fetchBillsDue,
  fetchMyEmployeeIds,
  fetchPendingUpTo,
  morningDigest,
  plannerTypeInfo,
  todayIso,
  type MorningDigest,
} from "@/lib/data/planner";
import {
  greeting,
  isMorningAlertDue,
  loadMorningAlert,
  markMorningAlertSeen,
  setMorningAlertOff,
} from "@/lib/plannerMorningAlert";

/** Wait after the app opens so the check never competes with the first screen. */
const FIRST_CHECK_DELAY_MS = 12_000;
/** The app is often left open overnight: look again now and then for the new day. */
const CHECK_INTERVAL_MS = 30 * 60 * 1000;
const LIST_ROWS = 5;

type Alert = MorningDigest & { total: number; billsDueToday: number; billsOverdue: number; today: string };

const money = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/**
 * Calendar - Planner morning alert (phase 3): the first time the app is in use each day (from
 * 5 am), a card with today's and overdue work — the user's own (everyone's for owners and
 * managers, who also see unpaid bills due). Not on POS / bill entry or on the planner itself
 * (opening the planner counts as seen). Off unless turned on in the planner ("Morning alert");
 * "Don't show every morning" turns it off again on this device.
 * `variant="field"` is the Field Sales app's copy: the salesman's own work (`employeeId`), opening
 * My tasks.
 */
export function PlannerMorningAlert({
  variant = "app",
  employeeId: fieldEmployeeId = null,
}: {
  variant?: "app" | "field";
  /** Field Sales: the salesman's Employee Master row. */
  employeeId?: string | null;
}) {
  const { user } = useAuth();
  const { currentOrganization, organizationRole } = useOrganization();
  const { isAdmin, hasMenuAccess, loading: permLoading } = useUserPermissions();
  const location = useLocation();
  const { openWindow } = useWindowTabs();
  const { orgNavigate, getOrgPath } = useOrgNavigation();
  const [alert, setAlert] = useState<Alert | null>(null);

  const orgId = currentOrganization?.id;
  const userId = user?.id;
  const isField = variant === "field";
  const isBoss = !isField && (organizationRole === "admin" || organizationRole === "manager");
  const allowed = isField ? !!fieldEmployeeId : !permLoading && (isAdmin || hasMenuAccess("planner"));

  const path = location.pathname;
  const plannerPath = isField ? getOrgPath("/salesman/tasks") : getOrgPath("/planner");
  const onPlanner = path === plannerPath || path.startsWith(`${plannerPath}/`);
  const blocked =
    onPlanner ||
    isViewportFixedEntryPath(path) ||
    (isField
      ? path.startsWith(getOrgPath("/salesman/order/")) || path.startsWith(getOrgPath("/salesman/catalogue"))
      : path.startsWith(getOrgPath("/salesman")));
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;

  // Opening the planner (or My tasks) is seeing today's work: no alert after that today.
  useEffect(() => {
    if (onPlanner && orgId && userId) {
      markMorningAlertSeen(orgId, userId, todayIso());
      setAlert(null);
    }
  }, [onPlanner, orgId, userId]);

  useEffect(() => {
    if (!orgId || !userId || !allowed) return;
    let cancelled = false;
    let running = false;

    const check = async () => {
      if (running || cancelled || blockedRef.current) return;
      if (typeof document !== "undefined" && document.hidden) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      const today = todayIso();
      if (!isMorningAlertDue(loadMorningAlert(orgId, userId), today)) return;
      running = true;
      try {
        // Staff: their own work (everyone's when the login has no Employee Master row).
        const employeeId = isField ? fieldEmployeeId : isBoss ? null : (await fetchMyEmployeeIds(orgId, userId))[0] ?? null;
        const due = await fetchPendingUpTo(orgId, today, employeeId, 200);
        if (cancelled || due === null) return;
        let billsDueToday = 0;
        let billsOverdue = 0;
        if (!isField && !employeeId) {
          [billsDueToday, billsOverdue] = await Promise.all([
            fetchBillsDue(orgId, today, today).then((b) => b.length),
            countBillsOverdue(orgId, today),
          ]);
        }
        if (cancelled) return;
        const digest = morningDigest(due.entries, today);
        if (due.total + billsDueToday + billsOverdue === 0) {
          // Nothing for today: don't look again until tomorrow.
          markMorningAlertSeen(orgId, userId, today);
          return;
        }
        setAlert({ ...digest, total: due.total, billsDueToday, billsOverdue, today });
      } catch {
        /* try again on the next check */
      } finally {
        running = false;
      }
    };

    const first = window.setTimeout(() => void check(), FIRST_CHECK_DELAY_MS);
    const interval = window.setInterval(() => void check(), CHECK_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [orgId, userId, allowed, isField, isBoss, fieldEmployeeId]);

  const visible = alert && !blocked ? alert : null;

  // Counted as seen once it is on screen.
  useEffect(() => {
    if (visible && orgId && userId) markMorningAlertSeen(orgId, userId, visible.today);
  }, [visible, orgId, userId]);

  const close = useCallback(() => setAlert(null), []);

  const open = useCallback(() => {
    setAlert(null);
    if (isField) {
      orgNavigate("/salesman/tasks");
      return;
    }
    const navState = { activityNavTs: Date.now() };
    if (orgId) queueActivityNavigation(orgId, "/planner", navState);
    const tabPath = normalizeActivityPath("/planner");
    if (tabPath) openWindow(tabPath);
    orgNavigate("/planner", { state: navState });
  }, [isField, orgId, openWindow, orgNavigate]);

  const turnOff = useCallback(() => {
    if (orgId && userId) setMorningAlertOff(orgId, userId, true);
    setAlert(null);
  }, [orgId, userId]);

  if (!visible) return null;
  const rows = [...visible.overdue, ...visible.dueToday].slice(0, LIST_ROWS);
  const more = visible.total - rows.length;
  const stats = [
    { label: "Overdue", value: String(visible.overdue.length), red: visible.overdue.length > 0 },
    { label: "Today", value: String(visible.dueToday.length), red: false },
    ...(visible.collectionAmount > 0 ? [{ label: "To collect", value: money(visible.collectionAmount), red: false }] : []),
    ...(visible.chequesToDeposit > 0 ? [{ label: "Cheques", value: String(visible.chequesToDeposit), red: false }] : []),
    ...(visible.billsOverdue + visible.billsDueToday > 0
      ? [{ label: "Bills due", value: String(visible.billsOverdue + visible.billsDueToday), red: visible.billsOverdue > 0 }]
      : []),
  ];

  return (
    <div
      role="dialog"
      aria-label="Today's plan"
      data-testid="planner-morning-alert"
      className={cn(
        "fixed z-[81] inset-x-2 top-[calc(env(safe-area-inset-top)+0.5rem)]",
        isField ? "" : "sm:inset-x-auto sm:top-auto sm:right-6 sm:bottom-12 sm:w-[380px]",
        "overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-2xl ring-1 ring-black/5",
        "animate-in fade-in slide-in-from-bottom-3 duration-300",
      )}
    >
      <div className="relative bg-gradient-to-r from-rose-500 to-amber-500 px-3.5 py-3 text-white">
        <div className="flex items-start gap-2.5 pr-8">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20">
            <CalendarDays className="h-[18px] w-[18px]" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-white/85">
              {greeting()} · {format(parseISO(visible.today), "EEE d MMM")}
            </p>
            <p className="text-[14px] font-bold leading-snug">
              {isField || !isBoss ? "Your work for today" : "Today's plan"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Close today's plan"
          className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 text-white/90 hover:bg-white/30"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-2.5 px-3.5 pb-3 pt-2.5">
        <div className="flex flex-wrap gap-1.5" data-testid="planner-morning-stats">
          {stats.map((s) => (
            <span
              key={s.label}
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                s.red ? "bg-red-600 text-white" : "bg-slate-100 text-slate-700",
              )}
            >
              {s.label} {s.value}
            </span>
          ))}
        </div>
        {rows.length > 0 ? (
          <ul className="space-y-1">
            {rows.map((e) => {
              const late = e.entry_date < visible.today;
              return (
                <li key={e.id} className="flex items-center gap-2 text-[12px]" data-testid="planner-morning-row">
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", late ? "bg-red-600" : plannerTypeInfo(e.entry_type).dot)} />
                  <span className={cn("min-w-0 flex-1 truncate font-medium", late && "text-red-700")}>{e.title}</span>
                  {e.amount != null && e.amount > 0 ? (
                    <span className="shrink-0 tabular-nums text-muted-foreground">{money(e.amount)}</span>
                  ) : null}
                  {late ? (
                    <span className="shrink-0 text-[10px] font-bold uppercase text-red-600">{format(parseISO(e.entry_date), "d MMM")}</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        {more > 0 ? <p className="text-[11px] font-semibold text-muted-foreground">+{more} more</p> : null}
        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={open}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-gradient-to-r from-rose-500 to-amber-500 px-3.5 text-[12px] font-bold text-white shadow-sm"
          >
            {isField ? "See my tasks" : "Open planner"}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={turnOff}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <BellOff className="h-3.5 w-3.5" />
            Don&apos;t show every morning
          </button>
        </div>
      </div>
    </div>
  );
}
