import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor, CapacitorHttp, registerPlugin } from "@capacitor/core";
import type { BackgroundGeolocationPlugin } from "@capacitor-community/background-geolocation";
import { supabase } from "@/integrations/supabase/client";
import { istCalendarYmd } from "@/lib/localDayBounds";
import { LocalNotifications } from "@capacitor/local-notifications";
import { setLocationSharingActive } from "@/lib/locationSharingActive";
import {
  enqueuePoint,
  heartbeatPoint,
  HEARTBEAT_EVERY_MS,
  isWithinWindow,
  shouldKeepPoint,
  type LocationPoint,
  type TrackingWindow,
} from "@/lib/salesmanTracking";

/**
 * Field Sales live location on the salesman's phone. Runs only when the shop turned it on,
 * inside its work hours, and after the salesman accepted the notice once. On the Android app it
 * keeps running with the screen off (a "sharing location" notification is shown, as Android
 * requires); in a browser it can only run while the app is open.
 */
const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>("BackgroundGeolocation");

const SEND_EVERY_MS = 60_000;
const SEND_AT_POINTS = 10;

/**
 * off: tracking is not switched on for this salesman. needs-consent: asked once as soon as the
 * shop switches it on (any time of day). outside-hours: accepted, waits for the work hours.
 * starting: accepted, inside work hours, waiting for the first position.
 */
export type TrackerStatus =
  | "off"
  | "needs-consent"
  | "declined"
  | "outside-hours"
  | "starting"
  | "on"
  | "denied"
  /** Permission given, but the phone's Location (GPS) switch is off. */
  | "gps-off"
  | "unavailable";

/**
 * The location plugin answers NOT_AUTHORIZED both when the permission is refused and when the
 * phone's Location switch is off ("Location services disabled."). Jindal Trading (Dec 2026): the
 * app said "Location blocked" while the permission was allowed.
 */
export function trackerStatusFromError(error: { code?: string; message?: string } | null | undefined): "denied" | "gps-off" | null {
  if (!error) return null;
  if (/disabled|services? (are |is )?off|location is off/i.test(String(error.message ?? ""))) return "gps-off";
  if (error.code === "NOT_AUTHORIZED") return "denied";
  return null;
}

/** Statuses that are tried again when the app comes back to the front (and every 20 s while in front). */
export function trackerShouldRetry(status: TrackerStatus): boolean {
  return status === "denied" || status === "gps-off";
}

const consentKey = (orgId: string, userId: string) => `ezzy_salesman_location_consent:${orgId}:${userId}`;
const queueKey = (orgId: string, userId: string) => `ezzy_salesman_location_queue:${orgId}:${userId}`;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full / blocked: points stay in memory */
  }
}

/** "accepted" | "declined:<IST date>" | null. A decline is asked again the next day. */
export function readConsent(orgId: string, userId: string): "accepted" | "declined-today" | null {
  try {
    const v = localStorage.getItem(consentKey(orgId, userId));
    if (v === "accepted") return "accepted";
    const today = istCalendarYmd();
    if (v === `declined:${today}`) return "declined-today";
    return null;
  } catch {
    return null;
  }
}

/** Calls a database function; on the Android app through the native HTTP client. */
async function callRpc(name: string, args: Record<string, unknown>): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    // Android throttles requests made by the web view after ~5 min in the background; the
    // native HTTP client keeps working there.
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("Not signed in");
    const res = await CapacitorHttp.post({
      url: `${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/${name}`,
      headers: {
        "Content-Type": "application/json",
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${token}`,
      },
      data: args,
    });
    if (res.status >= 300) throw Object.assign(new Error(`${name} failed (${res.status})`), { status: res.status });
    return;
  }
  const { error } = await (supabase as any).rpc(name, args);
  if (error) throw error;
}

async function sendPoints(organizationId: string, points: LocationPoint[], deviceId: string | null): Promise<void> {
  if (points.length === 0) return;
  const payload = points.map((p) => ({ lat: p.lat, lng: p.lng, accuracy: p.accuracy, at: p.at, source: p.source }));
  await callRpc("record_salesman_locations", {
    p_organization_id: organizationId,
    p_points: payload,
    ...(deviceId ? { p_device_id: deviceId } : {}),
  });
}

/**
 * SQL 188: the phone tells the shop whether it is sharing (or why not: notice not accepted,
 * permission refused, GPS off), so the owner's page can say why a salesman has no location.
 * Before SQL 188 the function is missing: not tried again until the app opens again.
 */
let statusReportMissing = false;
async function reportStatus(organizationId: string, deviceId: string, status: TrackerStatus): Promise<void> {
  if (statusReportMissing || status === "off") return;
  try {
    await callRpc("report_salesman_tracking_status", { p_organization_id: organizationId, p_device_id: deviceId, p_status: status });
  } catch (e) {
    const err = e as { status?: number; code?: string; message?: string };
    if (err.status === 404 || err.code === "PGRST202" || /report_salesman_tracking_status|could not find the function/i.test(String(err.message ?? ""))) {
      statusReportMissing = true;
    }
  }
}

/**
 * A phone notification each work day at the start of work hours ("Start your day"): tapping it
 * opens the app, which starts sharing. The location service only runs after the app is opened
 * (and stops when it is swiped away), so a salesman who never opened the app had no route.
 */
const MORNING_REMINDER_ID = 880_001;
const MORNING_CHANNEL_ID = "fs-location-start";
async function syncMorningReminder(trackingWindow: TrackingWindow | null, consentAccepted: boolean): Promise<void> {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable("LocalNotifications")) return;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: MORNING_REMINDER_ID }] });
    if (!trackingWindow || !consentAccepted) return;
    let perm = (await LocalNotifications.checkPermissions()).display;
    if (perm === "prompt" || perm === "prompt-with-rationale") perm = (await LocalNotifications.requestPermissions()).display;
    if (perm !== "granted") return;
    try {
      await LocalNotifications.createChannel({
        id: MORNING_CHANNEL_ID,
        name: "Start of work hours",
        description: "Reminder to open Field Sales at the start of work hours",
        importance: 4,
        visibility: 1,
        vibration: true,
      });
    } catch {
      /* older Android: no channels */
    }
    await LocalNotifications.schedule({
      notifications: [
        {
          id: MORNING_REMINDER_ID,
          title: "Start your day in Field Sales",
          body: "Tap to open the app so the shop sees your route today. Keep it running; do not swipe it away.",
          channelId: MORNING_CHANNEL_ID,
          schedule: {
            on: { hour: Math.floor(trackingWindow.startMin / 60), minute: trackingWindow.startMin % 60 },
            allowWhileIdle: true,
          },
          extra: { kind: "fs-location-start" },
        },
      ],
    });
  } catch {
    /* notifications not available: the app still shares when opened */
  }
}

export function useSalesmanLocationTracker(opts: {
  organizationId: string | null | undefined;
  userId: string | null | undefined;
  /** A field sales user of this shop. */
  isSalesman: boolean;
  window: TrackingWindow | null;
  /**
   * This phone's id once the server knows it as the salesman's phone (SQL 116); the server keeps
   * no points from another phone. Null before SQL 116: points are sent as before.
   */
  deviceId?: string | null;
}) {
  const { organizationId, userId, isSalesman, window: trackingWindow } = opts;
  const deviceIdRef = useRef<string | null>(opts.deviceId ?? null);
  deviceIdRef.current = opts.deviceId ?? null;
  const [inHours, setInHours] = useState(() => isWithinWindow(trackingWindow, new Date()));
  const [consent, setConsent] = useState<ReturnType<typeof readConsent>>(null);
  const [status, setStatus] = useState<TrackerStatus>("off");
  // Allowed in Settings, or Location switched on, after a refusal: start again (it stayed
  // "blocked" until the app was closed and opened).
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!trackerShouldRetry(status)) return;
    const retry = () => {
      if (document.visibilityState === "visible") setAttempt((n) => n + 1);
    };
    document.addEventListener("visibilitychange", retry);
    const id = window.setInterval(retry, 20_000);
    return () => {
      document.removeEventListener("visibilitychange", retry);
      window.clearInterval(id);
    };
  }, [status]);

  useEffect(() => {
    setConsent(organizationId && userId ? readConsent(organizationId, userId) : null);
  }, [organizationId, userId]);

  // Re-check the work hours every minute (start / stop on time).
  useEffect(() => {
    setInHours(isWithinWindow(trackingWindow, new Date()));
    if (!trackingWindow) return;
    const id = window.setInterval(() => setInHours(isWithinWindow(trackingWindow, new Date())), 60_000);
    return () => window.clearInterval(id);
  }, [trackingWindow]);

  // The shop switched tracking on for this salesman: the notice is asked at once (any time of
  // day); positions are only taken inside the work hours.
  const enabled = !!organizationId && !!userId && isSalesman && !!trackingWindow;
  const wanted = enabled && inHours;

  const accept = useCallback(() => {
    if (!organizationId || !userId) return;
    try {
      localStorage.setItem(consentKey(organizationId, userId), "accepted");
    } catch {
      /* ignore */
    }
    setConsent("accepted");
  }, [organizationId, userId]);

  const decline = useCallback(() => {
    if (!organizationId || !userId) return;
    const today = istCalendarYmd();
    try {
      localStorage.setItem(consentKey(organizationId, userId), `declined:${today}`);
    } catch {
      /* ignore */
    }
    setConsent("declined-today");
  }, [organizationId, userId]);

  const lastKeptRef = useRef<LocationPoint | null>(null);
  /** The latest reading from the phone (kept or not), for the "still here" heartbeat. */
  const lastReadingRef = useRef<(LocationPoint & { readAtMs: number }) | null>(null);
  const queueRef = useRef<LocationPoint[]>([]);
  const sendingRef = useRef(false);

  useEffect(() => {
    if (!enabled) {
      setStatus("off");
      return;
    }
    if (consent === "declined-today") {
      setStatus("declined");
      return;
    }
    if (consent !== "accepted") {
      setStatus("needs-consent");
      return;
    }
    if (!wanted) {
      setStatus("outside-hours");
      return;
    }
    // The notice closes at once; "on" follows with the first position.
    setStatus("starting");
    const orgId = organizationId as string;
    const qKey = queueKey(orgId, userId as string);
    queueRef.current = readJson<LocationPoint[]>(qKey, []);
    let stopped = false;

    const flush = async () => {
      if (sendingRef.current || queueRef.current.length === 0) return;
      sendingRef.current = true;
      const batch = queueRef.current.slice(0, 200);
      try {
        await sendPoints(orgId, batch, deviceIdRef.current);
        queueRef.current = queueRef.current.slice(batch.length);
        writeJson(qKey, queueRef.current);
      } catch {
        /* offline or signed out: kept for the next try */
      } finally {
        sendingRef.current = false;
      }
    };

    const onReading = (lat: number, lng: number, accuracy: number | null, time: number | null, source: LocationPoint["source"]) => {
      if (stopped) return;
      const point: LocationPoint = { lat, lng, accuracy, at: new Date(time ?? Date.now()).toISOString(), source };
      lastReadingRef.current = { ...point, readAtMs: Date.now() };
      if (!shouldKeepPoint(lastKeptRef.current, point)) return;
      lastKeptRef.current = point;
      queueRef.current = enqueuePoint(queueRef.current, point);
      writeJson(qKey, queueRef.current);
      if (queueRef.current.length >= SEND_AT_POINTS) void flush();
    };

    let removeWatcher: (() => void) | null = null;
    const startBrowserWatch = () => {
      if (!("geolocation" in navigator)) {
        setStatus("unavailable");
        return;
      }
      const id = navigator.geolocation.watchPosition(
        (pos) => {
          setStatus("on");
          onReading(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy ?? null, pos.timestamp, "foreground");
        },
        (err) => setStatus(err.code === err.PERMISSION_DENIED ? "denied" : "on"),
        { enableHighAccuracy: true, maximumAge: 60_000, timeout: 60_000 },
      );
      removeWatcher = () => navigator.geolocation.clearWatch(id);
    };

    if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("BackgroundGeolocation")) {
      BackgroundGeolocation.addWatcher(
        {
          backgroundTitle: "Field Sales: sharing location",
          backgroundMessage: "Your shop sees your area during work hours. Stops after work hours.",
          // Ask once; a retry only checks again (the phone does not ask a second time anyway).
          requestPermissions: attempt === 0,
          stale: false,
          distanceFilter: 50,
        },
        (location, error) => {
          if (error) {
            setStatus(trackerStatusFromError(error) ?? "on");
            return;
          }
          if (!location) return;
          setStatus("on");
          onReading(location.latitude, location.longitude, location.accuracy ?? null, location.time ?? null, "background");
        },
      )
        .then((watcherId) => {
          if (stopped) {
            void BackgroundGeolocation.removeWatcher({ id: watcherId });
            return;
          }
          removeWatcher = () => void BackgroundGeolocation.removeWatcher({ id: watcherId });
        })
        .catch(() => startBrowserWatch());
    } else {
      // Browser, or an older Android app built before the plugin was added: while open only.
      startBrowserWatch();
    }

    const sendTimer = window.setInterval(() => void flush(), SEND_EVERY_MS);
    // Standing still (in a shop): no new reading comes; the last one is sent again so the owner
    // sees him live at that place and how long he stayed.
    const heartbeatTimer = window.setInterval(() => {
      if (stopped) return;
      const point = heartbeatPoint(lastReadingRef.current, lastKeptRef.current, Date.now());
      if (!point) return;
      lastKeptRef.current = point;
      queueRef.current = enqueuePoint(queueRef.current, point);
      writeJson(qKey, queueRef.current);
      void flush();
    }, HEARTBEAT_EVERY_MS / 2);
    return () => {
      stopped = true;
      lastReadingRef.current = null;
      window.clearInterval(sendTimer);
      window.clearInterval(heartbeatTimer);
      removeWatcher?.();
      void flush();
    };
  }, [enabled, wanted, consent, organizationId, userId, attempt]);

  // The phone tells the shop its sharing status: when it changes, and every 2 minutes while in
  // work hours (so the owner can tell "app closed" from "standing still").
  const statusRef = useRef(status);
  statusRef.current = status;
  useEffect(() => {
    const deviceId = deviceIdRef.current;
    if (!organizationId || !deviceId || status === "off") return;
    void reportStatus(organizationId, deviceId, status);
    if (!wanted) return;
    const id = window.setInterval(() => {
      const d = deviceIdRef.current;
      if (d) void reportStatus(organizationId, d, statusRef.current);
    }, 2 * 60_000);
    return () => window.clearInterval(id);
  }, [organizationId, status, wanted, opts.deviceId]);

  // Back key on Home keeps the app in the background while sharing (closing it stops sharing).
  useEffect(() => {
    setLocationSharingActive(wanted && (status === "on" || status === "starting"));
    return () => setLocationSharingActive(false);
  }, [wanted, status]);

  // Daily "Start your day" phone notification at the start of work hours.
  useEffect(() => {
    if (!enabled) {
      void syncMorningReminder(null, false);
      return;
    }
    void syncMorningReminder(trackingWindow, consent === "accepted");
  }, [enabled, trackingWindow?.startMin, consent]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The app's page in the phone's Settings (to allow location). */
  const openSettings = useCallback(() => {
    if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("BackgroundGeolocation")) {
      void BackgroundGeolocation.openSettings().catch(() => undefined);
    }
  }, []);

  return { status, wanted, accept, decline, openSettings };
}
