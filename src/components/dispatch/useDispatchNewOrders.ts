import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { phoneRemindersSupported } from "@/lib/fieldTaskReminders";
import type { DispatchOrderRow } from "@/lib/data/saleOrderDispatch";
import {
  diffNewDispatchRows,
  loadDispatchSeen,
  loadDispatchUnread,
  newDispatchAlertBody,
  newDispatchAlertTitle,
  saveDispatchSeen,
  saveDispatchUnread,
} from "@/lib/dispatchApp";

const CHANNEL_ID = "dispatch_orders";
/** One phone notification for the app (a newer one replaces it). */
const NOTIFICATION_ID = 778_201;
/** How long the on-screen alert stays when nobody taps it. */
const BANNER_MS = 30_000;

export type DispatchAlertPermission = "granted" | "prompt" | "denied" | "unsupported";

async function readPermission(): Promise<DispatchAlertPermission> {
  try {
    if (phoneRemindersSupported()) {
      const p = (await LocalNotifications.checkPermissions()).display;
      return p === "granted" ? "granted" : p === "denied" ? "denied" : "prompt";
    }
    if (Capacitor.isNativePlatform() || typeof Notification === "undefined") return "unsupported";
    return Notification.permission === "granted" ? "granted" : Notification.permission === "denied" ? "denied" : "prompt";
  } catch {
    return "unsupported";
  }
}

async function askPermission(): Promise<DispatchAlertPermission> {
  try {
    if (phoneRemindersSupported()) {
      const p = (await LocalNotifications.requestPermissions()).display;
      return p === "granted" ? "granted" : p === "denied" ? "denied" : "prompt";
    }
    if (typeof Notification === "undefined") return "unsupported";
    const p = await Notification.requestPermission();
    return p === "granted" ? "granted" : p === "denied" ? "denied" : "prompt";
  } catch {
    return "unsupported";
  }
}

/** Two short tones. Browsers allow sound only after the staff has touched the page once. */
function beep(): void {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const tone = (freq: number, at: number) => {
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
    };
    tone(880, 0);
    tone(1175, 0.28);
    setTimeout(() => void ctx.close().catch(() => {}), 900);
  } catch {
    /* no sound */
  }
}

let channelReady = false;

/** Phone notification while the app is in the background (Android app, or an installed web app). */
async function ringOutside(title: string, body: string, appUrl: string): Promise<void> {
  try {
    if (phoneRemindersSupported()) {
      if ((await LocalNotifications.checkPermissions()).display !== "granted") return;
      if (!channelReady) {
        try {
          await LocalNotifications.createChannel({
            id: CHANNEL_ID,
            name: "New dispatch orders",
            description: "When a new order is ready to pack and dispatch",
            importance: 4,
            visibility: 1,
            vibration: true,
          });
        } catch {
          /* older Android: no channels */
        }
        channelReady = true;
      }
      await LocalNotifications.schedule({
        notifications: [{
          id: NOTIFICATION_ID,
          title,
          body,
          channelId: CHANNEL_ID,
          schedule: { at: new Date(Date.now() + 500), allowWhileIdle: true },
          extra: { kind: "dispatch-new" },
        }],
      });
      return;
    }
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const options = { body, tag: "dispatch-new", data: { source: "ezzy-dispatch-order", url: appUrl } };
    const reg = await navigator.serviceWorker?.getRegistration?.();
    if (reg?.showNotification) await reg.showNotification(title, options);
    else new Notification(title, options);
  } catch {
    /* the in-app alert still shows */
  }
}

/**
 * Dispatch app: tells the staff when a new order is waiting to be packed. The phone remembers
 * the waiting rows it has seen (src/lib/dispatchApp.ts); a row it has not seen rings: a banner
 * on screen, a sound and vibration, and a phone notification when the app is in the background.
 * New rows stay marked NEW until opened.
 */
export function useDispatchNewOrders(args: {
  orgId?: string;
  userId?: string;
  /** Rows waiting to be packed (Pending); undefined while loading. */
  waiting?: readonly DispatchOrderRow[];
}) {
  const { orgId, userId, waiting } = args;
  const [unread, setUnread] = useState<string[]>([]);
  const [permission, setPermission] = useState<DispatchAlertPermission>("unsupported");
  /** The alert on screen now (the app draws it under its header). */
  const [banner, setBanner] = useState<{ title: string; body: string } | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
  }, []);

  useEffect(() => {
    if (orgId && userId) setUnread(loadDispatchUnread(orgId, userId));
  }, [orgId, userId]);

  useEffect(() => {
    void readPermission().then(setPermission);
  }, []);

  const store = useCallback(
    (ids: string[]) => {
      setUnread(ids);
      if (orgId && userId) saveDispatchUnread(orgId, userId, ids);
    },
    [orgId, userId],
  );

  useEffect(() => {
    if (!waiting || !orgId || !userId) return;
    const waitingIds = waiting.map((r) => r.id);
    const { fresh, next } = diffNewDispatchRows(loadDispatchSeen(orgId, userId), waitingIds);
    saveDispatchSeen(orgId, userId, next);
    // NEW marks only for rows still waiting.
    const still = new Set(waitingIds);
    const before = loadDispatchUnread(orgId, userId);
    const marks = [...new Set([...fresh, ...before])].filter((id) => still.has(id));
    if (marks.length !== before.length || marks.some((id, i) => id !== before[i])) store(marks);
    if (fresh.length === 0) return;

    const rows = waiting.filter((r) => fresh.includes(r.id));
    const title = newDispatchAlertTitle(rows);
    const body = newDispatchAlertBody(rows);
    try {
      navigator.vibrate?.([200, 100, 200]);
    } catch {
      /* no vibration */
    }
    beep();
    setBanner({ title, body });
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => setBanner(null), BANNER_MS);
    if (typeof document !== "undefined" && document.hidden) void ringOutside(title, body, window.location.href);
  }, [waiting, orgId, userId, store]);

  const markRead = useCallback(
    (id: string) => {
      if (!orgId || !userId) return;
      const now = loadDispatchUnread(orgId, userId);
      if (now.includes(id)) store(now.filter((x) => x !== id));
    },
    [orgId, userId, store],
  );

  const enableAlerts = useCallback(async () => {
    const p = await askPermission();
    setPermission(p);
    return p;
  }, []);

  const dismissBanner = useCallback(() => setBanner(null), []);

  return { unread, markRead, permission, enableAlerts, banner, dismissBanner };
}
