/**
 * Calendar - Planner morning alert (phase 3, Nov 2026): once a day, the first time the app is in
 * use from 5 am, a card with today's and overdue work. Off unless the user turns it on (Calendar -
 * Planner → "Morning alert"): shops found it disturbing (Dec 2026). The switch and the "shown
 * today" mark are saved on this device per shop + login. It is stored as `on: true`, so the old
 * `off: false` that every device saved before is read as off.
 */

/** Not before this hour, so a late-night billing session does not get the next day's plan at 00:30. */
export const MORNING_FROM_HOUR = 5;

export type MorningAlertState = { off: boolean; lastDay: string | null };

const EVENT = "ezzy-planner-morning-alert";

const key = (orgId: string, userId: string) => `ezzy-planner-morning:${orgId}:${userId}`;

export function loadMorningAlert(orgId: string, userId: string): MorningAlertState {
  try {
    const raw = localStorage.getItem(key(orgId, userId));
    const parsed = raw ? (JSON.parse(raw) as { on?: unknown; lastDay?: unknown }) : null;
    return {
      off: parsed?.on !== true,
      lastDay: typeof parsed?.lastDay === "string" ? parsed.lastDay : null,
    };
  } catch {
    return { off: true, lastDay: null };
  }
}

function save(orgId: string, userId: string, state: MorningAlertState): void {
  try {
    localStorage.setItem(key(orgId, userId), JSON.stringify({ on: !state.off, lastDay: state.lastDay }));
  } catch {
    /* private mode / quota: the alert may show again this session */
  }
  try {
    window.dispatchEvent(new CustomEvent(EVENT));
  } catch {
    /* non-browser */
  }
}

/** Mark today as seen (shown, or the planner itself was opened). */
export function markMorningAlertSeen(orgId: string, userId: string, today: string): void {
  const state = loadMorningAlert(orgId, userId);
  if (state.lastDay === today) return;
  save(orgId, userId, { ...state, lastDay: today });
}

export function setMorningAlertOff(orgId: string, userId: string, off: boolean): void {
  save(orgId, userId, { ...loadMorningAlert(orgId, userId), off });
}

export function onMorningAlertChange(handler: () => void): () => void {
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}

/** Due when switched on, not yet seen today and it is 5 am or later. */
export function isMorningAlertDue(state: MorningAlertState, today: string, now: Date = new Date()): boolean {
  return !state.off && state.lastDay !== today && now.getHours() >= MORNING_FROM_HOUR;
}

/** "Good morning" before noon, "Good afternoon" until 5 pm, then "Good evening". */
export function greeting(now: Date = new Date()): string {
  const h = now.getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
