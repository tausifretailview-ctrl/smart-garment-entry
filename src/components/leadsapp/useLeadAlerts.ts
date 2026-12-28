import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import type { Lead } from "@/lib/data/leads";
import { updateLead } from "@/lib/data/leadsApp";
import { phoneRemindersSupported } from "@/lib/fieldTaskReminders";
import { afterOneHour, newlyGivenLeads, showWhen } from "@/lib/leadsApp";
import {
  exactAlarmAllowed,
  leadAlarms,
  leadRingKey,
  leadRingTitle,
  leadsDueNow,
  leadsToRing,
  loadReminderPrefs,
  notifyNow,
  onLeadReminderTap,
  ringLine,
  saveReminderPrefs,
  syncLeadAlarms,
  type LeadReminderPrefs,
} from "@/lib/leadReminders";
import { useLeadsApp } from "./LeadsAppContext";

export type AlertPermission = "granted" | "prompt" | "denied" | "unsupported";

async function permission(ask: boolean): Promise<AlertPermission> {
  try {
    if (phoneRemindersSupported()) {
      const p = (ask ? await LocalNotifications.requestPermissions() : await LocalNotifications.checkPermissions()).display;
      return p === "granted" ? "granted" : p === "denied" ? "denied" : "prompt";
    }
    if (Capacitor.isNativePlatform() || typeof Notification === "undefined") return "unsupported";
    const p = ask ? await Notification.requestPermission() : Notification.permission;
    return p === "granted" ? "granted" : p === "denied" ? "denied" : "prompt";
  } catch {
    return "unsupported";
  }
}

/** Two short tones and a vibration. Browsers allow sound only after the first tap on the page. */
function ring(): void {
  try {
    navigator.vibrate?.([220, 110, 220]);
  } catch {
    /* no vibration */
  }
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    for (const [freq, at] of [
      [784, 0],
      [1047, 0.26],
      [1319, 0.52],
    ]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      osc.connect(gain);
      gain.connect(ctx.destination);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.22);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.25);
    }
    setTimeout(() => void ctx.close().catch(() => {}), 1300);
  } catch {
    /* no sound */
  }
}

function readList(key: string): string[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return null;
  }
}
function writeList(key: string, list: readonly string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* storage blocked */
  }
}

export type LeadCard = { kind: "due" | "given"; lead: Lead; title: string; body: string; more: number };
const CARD_MS = 45_000;

/**
 * Rings for follow-ups at their time and for a lead just given to this staff member: a card on
 * the screen while the app is open, the phone's own alarms when it is closed (Android app).
 */
export function useLeadAlerts() {
  const app = useLeadsApp();
  const { orgId, userId, staff, isOwner, leads, loading, failed, now, today, path, go, openSheet, call, say, patchLead, refresh } = app;
  const [prefs, setPrefsState] = useState<LeadReminderPrefs>(() => loadReminderPrefs(userId));
  const [allowed, setAllowed] = useState<AlertPermission>("unsupported");
  const [exact, setExact] = useState(true);
  const [card, setCard] = useState<LeadCard | null>(null);
  const seenKey = `leads-app:given-seen:${orgId}:${userId}`;
  const newKey = `leads-app:given-new:${orgId}:${userId}`;
  const shownKey = `leads-app:rung:${orgId}:${userId}`;
  const [fresh, setFresh] = useState<string[]>(() => readList(newKey) ?? []);

  const check = useCallback(() => {
    void permission(false).then(setAllowed);
    void exactAlarmAllowed().then(setExact);
  }, []);
  // Also after coming back from the phone's settings.
  useEffect(() => {
    check();
    const seen = () => !document.hidden && check();
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [check]);
  const allow = useCallback(async () => {
    const p = await permission(true);
    setAllowed(p);
    return p;
  }, []);

  const setPrefs = useCallback(
    (next: LeadReminderPrefs) => {
      setPrefsState(next);
      saveReminderPrefs(userId, next);
    },
    [userId],
  );

  const show = useCallback((c: LeadCard) => {
    setCard(c);
    ring();
  }, []);
  useEffect(() => {
    if (!card) return;
    const t = setTimeout(() => setCard(null), CARD_MS);
    return () => clearTimeout(t);
  }, [card]);

  const mine = useMemo(
    () => (loading || failed ? null : leadsToRing(leads, { userId, employeeId: staff?.employeeId ?? null, isOwner })),
    [loading, failed, leads, userId, staff?.employeeId, isOwner],
  );

  // ── The phone's alarms: again when a date, a name or a switch changes ─────────────────
  const minute = Math.floor(now.getTime() / 600_000);
  const plan = useMemo(() => (mine ? leadAlarms(mine, prefs, new Date()) : null), [mine, prefs, minute]); // eslint-disable-line react-hooks/exhaustive-deps -- `minute`: every ten minutes the next ones go on
  const planKey = plan ? plan.map((a) => `${a.key}|${a.title}|${a.body}`).join("\n") : null;
  useEffect(() => {
    if (!plan || planKey === null || allowed !== "granted") return;
    const t = setTimeout(
      () => void syncLeadAlarms(plan, { home: path(""), lead: (id) => path(`lead/${id}`) }).catch((e) => console.warn("Lead alarms not set", e)),
      1200,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- planKey stands for plan
  }, [planKey, allowed, path]);

  // ── A follow-up's time came while the app is open ─────────────────────────────────────
  useEffect(() => {
    if (!mine || !prefs.ring) return;
    const shown = readList(shownKey) ?? [];
    const due = leadsDueNow(mine, now, new Set(shown));
    if (due.length === 0) return;
    writeList(shownKey, [...shown, ...due.map(leadRingKey)].slice(-300));
    show({ kind: "due", lead: due[0], title: leadRingTitle(due[0]), body: ringLine(due[0]), more: due.length - 1 });
    // The Android app has the phone's own alarm for it.
    if (document.hidden && !phoneRemindersSupported()) {
      void notifyNow(leadRingKey(due[0]), leadRingTitle(due[0]), ringLine(due[0]), path(`lead/${due[0].id}`), due[0].id);
    }
  }, [mine, prefs.ring, now, shownKey, show, path]);

  // ── New leads given to me ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (loading || failed) return;
    const { fresh: added, next } = newlyGivenLeads(readList(seenKey), leads, { userId, employeeId: staff?.employeeId ?? null });
    writeList(seenKey, next);
    const open = new Set(leads.filter((l) => l.assigned_employee_id === staff?.employeeId).map((l) => l.id));
    setFresh((old) => {
      const marks = [...new Set([...added.map((l) => l.id), ...old])].filter((id) => open.has(id));
      if (marks.length === old.length && marks.every((id, i) => id === old[i])) return old;
      writeList(newKey, marks);
      return marks;
    });
    if (added.length === 0 || !prefs.given) return;
    const l = added[0];
    const title = added.length === 1 ? "New lead given to you" : `${added.length} new leads given to you`;
    const body = [l.name, l.requirement].filter(Boolean).join(", ");
    show({ kind: "given", lead: l, title, body, more: added.length - 1 });
    if (document.hidden) void notifyNow(`given:${l.id}`, title, body, path(added.length === 1 ? `lead/${l.id}` : "alerts"), l.id);
  }, [leads, loading, failed, userId, staff?.employeeId, prefs.given, seenKey, newKey, show, path]);

  const opened = useCallback(
    (leadId: string) =>
      setFresh((old) => {
        if (!old.includes(leadId)) return old;
        const next = old.filter((id) => id !== leadId);
        writeList(newKey, next);
        return next;
      }),
    [newKey],
  );

  const later = useCallback(
    async (lead: Lead) => {
      const t = afterOneHour(new Date());
      try {
        await updateLead(orgId, lead.id, { follow_up_date: t.date, follow_up_time: t.time });
        patchLead(lead.id, { follow_up_date: t.date, follow_up_time: t.time });
        refresh();
        say(`Rings again ${showWhen(t.date, t.time, today)}`);
      } catch (e) {
        say(e instanceof Error ? e.message : "Not saved. Check the internet and try again.");
      }
    },
    [orgId, patchLead, refresh, say, today],
  );

  // ── Taps on the phone's notification ──────────────────────────────────────────────────
  const latest = useRef({ leads, go, call, openSheet, later });
  latest.current = { leads, go, call, openSheet, later };
  const [waiting, setWaiting] = useState<Parameters<Parameters<typeof onLeadReminderTap>[0]>[0] | null>(null);
  useEffect(() => onLeadReminderTap(setWaiting), []);
  useEffect(() => {
    // The tap may be what opened the app: wait for the leads.
    if (!waiting || loading) return;
    setWaiting(null);
    const a = latest.current;
    if (!waiting.leadId) return a.go("");
    const lead = a.leads.find((l) => l.id === waiting.leadId);
    a.go(`lead/${waiting.leadId}`);
    if (!lead) return;
    if (waiting.action === "later") void a.later(lead);
    else if (waiting.action !== "open") {
      setTimeout(() => (waiting.action === "call" ? a.call(lead) : a.openSheet({ kind: "wa", leadId: lead.id })), 250);
    }
  }, [waiting, loading]);

  return { prefs, setPrefs, allowed, allow, exact, recheck: check, card, closeCard: () => setCard(null), fresh, opened, later };
}
export type LeadAlerts = ReturnType<typeof useLeadAlerts>;
