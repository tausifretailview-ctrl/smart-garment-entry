/**
 * Field Sales live location: the rules for when a salesman's position is recorded and which
 * points are sent. Pure, so they are tested on their own (salesmanTracking.test.ts).
 *
 * Setting: settings.sale_settings.salesman_tracking = { enabled, start: "10:00", end: "20:00" }
 * (India time). The server applies the same window again (record_salesman_locations), so
 * nothing outside work hours is stored even if a phone sends it.
 */
export type SalesmanTrackingSetting = { enabled?: boolean; start?: string; end?: string };

export type TrackingWindow = { startMin: number; endMin: number };

export const DEFAULT_TRACKING_START = "10:00";
export const DEFAULT_TRACKING_END = "20:00";

function toMinutes(hhmm: string | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** The shop's work-hours window, or null when tracking is off or the hours are not valid. */
export function resolveTrackingWindow(saleSettings: unknown): TrackingWindow | null {
  const t = (saleSettings as { salesman_tracking?: SalesmanTrackingSetting } | null | undefined)?.salesman_tracking;
  if (!t || t.enabled !== true) return null;
  const startMin = toMinutes(t.start ?? DEFAULT_TRACKING_START);
  const endMin = toMinutes(t.end ?? DEFAULT_TRACKING_END);
  if (startMin === null || endMin === null || endMin <= startMin) return null;
  return { startMin, endMin };
}

/** Minutes after midnight, India time. */
export function istMinutes(at: Date): number {
  const ist = new Date(at.getTime() + 330 * 60_000);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

export function isWithinWindow(window: TrackingWindow | null, at: Date): boolean {
  if (!window) return false;
  const m = istMinutes(at);
  return m >= window.startMin && m < window.endMin;
}

export type LocationPoint = {
  lat: number;
  lng: number;
  accuracy: number | null;
  /** ISO time the phone took the reading. */
  at: string;
  source: "background" | "foreground";
};

/** Metres between two points (haversine). */
export function distanceMetres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** At most one point per this many ms unless the salesman moved further than MOVE_METRES. */
export const KEEP_EVERY_MS = 2 * 60_000;
export const MOVE_METRES = 150;
/** Readings vaguer than this are dropped (a phone without a GPS fix reports km-wide circles). */
export const MAX_ACCURACY_METRES = 1_000;

/** Whether a new reading is worth sending, given the last one kept. */
export function shouldKeepPoint(lastKept: LocationPoint | null, next: LocationPoint): boolean {
  if (!Number.isFinite(next.lat) || !Number.isFinite(next.lng)) return false;
  if (next.accuracy !== null && next.accuracy > MAX_ACCURACY_METRES) return false;
  if (!lastKept) return true;
  const elapsed = Date.parse(next.at) - Date.parse(lastKept.at);
  if (!(elapsed > 0)) return false;
  if (elapsed >= KEEP_EVERY_MS) return true;
  return distanceMetres(lastKept, next) >= MOVE_METRES;
}

/** Unsent points kept while offline; oldest dropped first. */
export const MAX_QUEUED_POINTS = 300;

export function enqueuePoint(queue: readonly LocationPoint[], point: LocationPoint): LocationPoint[] {
  const next = [...queue, point];
  return next.length > MAX_QUEUED_POINTS ? next.slice(next.length - MAX_QUEUED_POINTS) : next;
}

/** "10:00" → "10:00 AM", for notices. */
export function formatHhmm(hhmm: string): string {
  const m = toMinutes(hhmm);
  if (m === null) return hhmm;
  const h = Math.floor(m / 60);
  const min = m % 60;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(min).padStart(2, "0")} ${suffix}`;
}

export type TrailPoint = { lat: number; lng: number; recorded_at: string };
export type TrailStop = { lat: number; lng: number; from: string; to: string; points: number };

/** Points within this distance of a stop's first point belong to that stop. */
export const STOP_RADIUS_METRES = 250;

/**
 * A day's points as places, in order: consecutive points within STOP_RADIUS_METRES of the
 * first one form one place, with the time the salesman was there.
 */
export function groupTrailIntoStops(points: readonly TrailPoint[]): TrailStop[] {
  const stops: TrailStop[] = [];
  for (const p of points) {
    const last = stops[stops.length - 1];
    if (last && distanceMetres(last, p) <= STOP_RADIUS_METRES) {
      last.to = p.recorded_at;
      last.points += 1;
    } else {
      stops.push({ lat: p.lat, lng: p.lng, from: p.recorded_at, to: p.recorded_at, points: 1 });
    }
  }
  return stops;
}

/** How long the salesman stayed at a place: "35 min", "1 h 20 min"; "" under a minute. */
export function stopDurationLabel(fromIso: string, toIso: string): string {
  const mins = Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60_000);
  if (!Number.isFinite(mins) || mins < 1) return "";
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Google Maps link for one point. */
export const googleMapsPointUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;

/** Google Maps route through the day's places (it takes at most 9 stops in between). */
export function googleMapsRouteUrl(stops: readonly { lat: number; lng: number }[]): string | null {
  if (stops.length < 2) return null;
  const fmt = (s: { lat: number; lng: number }) => `${s.lat.toFixed(6)},${s.lng.toFixed(6)}`;
  const middle = stops.slice(1, -1);
  const step = Math.max(1, Math.ceil(middle.length / 9));
  const waypoints = middle.filter((_, i) => i % step === 0).slice(0, 9);
  const params = new URLSearchParams({
    api: "1",
    origin: fmt(stops[0]),
    destination: fmt(stops[stops.length - 1]),
    travelmode: "driving",
  });
  if (waypoints.length) params.set("waypoints", waypoints.map(fmt).join("|"));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/** "2026-11-24" moved by whole days ("2026-11-18" for -6). Calendar arithmetic only. */
export function shiftYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export type TrailArea = {
  /** Area name ("Dadar West, Mumbai"); null while not known (the coordinates are shown). */
  name: string | null;
  lat: number;
  lng: number;
  from: string;
  to: string;
  /** Places (stops) in the area. */
  places: number;
  /** The area before this one, when the salesman moved from a known area to another. */
  cameFrom: string | null;
};

/**
 * Field Sales, Dec 2026 (Jindal Trading): the day as areas instead of every 250 m stop. Places
 * one after another in the same area (same name) are one row with the time he was in it, and a
 * change of area is named ("Dadar West → Parel"). A place whose name is not known yet stays a
 * row of its own. `names[i]` is the area of `stops[i]`.
 */
export function groupStopsIntoAreas(stops: readonly TrailStop[], names: readonly (string | null | undefined)[]): TrailArea[] {
  const areas: TrailArea[] = [];
  stops.forEach((s, i) => {
    const name = names[i] || null;
    const last = areas[areas.length - 1];
    if (last && name && last.name === name) {
      last.to = s.to;
      last.places += 1;
      return;
    }
    const previous = last?.name ?? null;
    areas.push({
      name,
      lat: s.lat,
      lng: s.lng,
      from: s.from,
      to: s.to,
      places: 1,
      cameFrom: previous && name && previous !== name ? previous : null,
    });
  });
  return areas;
}

/**
 * Route lines (Dec 2026, "like Zomato"): the map shows each salesman's route for the work hours.
 * Points further apart in time than this are not joined by a solid line: the app was closed or
 * had no signal (a browser sends only while it is open), so that stretch is drawn dashed.
 */
export const ROUTE_GAP_MS = 15 * 60_000;

export type RouteSegments<T extends TrailPoint = TrailPoint> = {
  /** Stretches with a point at least every ROUTE_GAP_MS: drawn as a solid line. */
  solid: T[][];
  /** Gaps between two stretches (app closed / no signal): drawn dashed. */
  gaps: Array<[T, T]>;
};

export function splitRouteSegments<T extends TrailPoint>(points: readonly T[], gapMs = ROUTE_GAP_MS): RouteSegments<T> {
  const solid: T[][] = [];
  const gaps: Array<[T, T]> = [];
  let run: T[] = [];
  for (const p of points) {
    const prev = run[run.length - 1];
    if (prev && Date.parse(p.recorded_at) - Date.parse(prev.recorded_at) > gapMs) {
      solid.push(run);
      gaps.push([prev, p]);
      run = [];
    }
    run.push(p);
  }
  if (run.length) solid.push(run);
  return { solid, gaps };
}

export type RouteSummary = {
  /** Kilometres along the line (straight between points, so roads are a little longer). */
  km: number;
  from: string | null;
  to: string | null;
  points: number;
  /** Stretches with no location (app closed / no signal) and their minutes. */
  gaps: number;
  gapMinutes: number;
};

export function routeSummary(points: readonly TrailPoint[], gapMs = ROUTE_GAP_MS): RouteSummary {
  let metres = 0;
  for (let i = 1; i < points.length; i++) {
    const d = distanceMetres(points[i - 1], points[i]);
    // A jump inside the GPS error is standing still, not travel.
    if (d >= 30) metres += d;
  }
  const { gaps } = splitRouteSegments(points, gapMs);
  const gapMinutes = gaps.reduce((sum, [a, b]) => sum + Math.round((Date.parse(b.recorded_at) - Date.parse(a.recorded_at)) / 60_000), 0);
  return {
    km: Math.round(metres / 100) / 10,
    from: points[0]?.recorded_at ?? null,
    to: points[points.length - 1]?.recorded_at ?? null,
    points: points.length,
    gaps: gaps.length,
    gapMinutes,
  };
}

/** One colour per salesman on the map (and his card), in list order. */
export const ROUTE_COLORS = ["#2563eb", "#db2777", "#16a34a", "#9333ea", "#ea580c", "#0891b2", "#ca8a04", "#dc2626"] as const;
export const routeColor = (index: number) => ROUTE_COLORS[((index % ROUTE_COLORS.length) + ROUTE_COLORS.length) % ROUTE_COLORS.length];

/** The phone sends from a browser (location only while the page is open), not the Android app. */
export const isBrowserDevice = (label: string | null | undefined) => /\bbrowser\b/i.test(String(label ?? ""));

/**
 * "Play route": where the dot is at frame time `t` — the index of the point it has left and how
 * far (0–1) it is towards the next. The first frame's time can be a little before the replay's
 * start; it is held at the first point (index −1 stopped the replay with the dot stuck on the map).
 */
export function replayPosition(t: number, start: number, perPointMs: number, points: number): { index: number; k: number; done: boolean } {
  const last = Math.max(0, points - 1);
  const pos = perPointMs > 0 ? Math.min(last, Math.max(0, (t - start) / perPointMs)) : last;
  const index = Math.min(Math.floor(pos), Math.max(0, last - 1));
  return { index, k: last === 0 ? 0 : pos - index, done: pos >= last };
}

/**
 * Dec 2026 (DEEJAY & SONS, "like Zomato on a bike"): the phone only gets a new reading when the
 * salesman moves (distance filter), so a salesman sitting 40 minutes in a shop looked "Last seen
 * 40 min ago" and his stop had no time. While the location service is running, the last reading
 * is sent again every HEARTBEAT_EVERY_MS with the time now: he is still there. A reading older
 * than HEARTBEAT_MAX_READING_AGE_MS is not repeated (the service may have stopped).
 */
export const HEARTBEAT_EVERY_MS = KEEP_EVERY_MS;
export const HEARTBEAT_MAX_READING_AGE_MS = 30 * 60_000;

export function heartbeatPoint(
  lastReading: (LocationPoint & { readAtMs: number }) | null,
  lastKept: LocationPoint | null,
  nowMs: number,
): LocationPoint | null {
  if (!lastReading) return null;
  if (nowMs - lastReading.readAtMs > HEARTBEAT_MAX_READING_AGE_MS) return null;
  if (lastKept && nowMs - Date.parse(lastKept.at) < HEARTBEAT_EVERY_MS) return null;
  const { readAtMs: _readAt, ...point } = lastReading;
  return { ...point, at: new Date(nowMs).toISOString() };
}

/** What the phone says about location sharing (SQL 188, salesman_devices.tracking_status). */
export type PhoneTrackingStatus =
  | "on"
  | "starting"
  | "outside-hours"
  | "needs-consent"
  | "declined"
  | "denied"
  | "gps-off"
  | "unavailable";

export const PHONE_TRACKING_STATUSES: readonly PhoneTrackingStatus[] = [
  "on",
  "starting",
  "outside-hours",
  "needs-consent",
  "declined",
  "denied",
  "gps-off",
  "unavailable",
];

/** No point and no word from the phone for this long in work hours: the app is closed or the phone is off. */
export const PHONE_SILENT_AFTER_MS = 6 * 60_000;

export type SalesmanLiveState = {
  kind: "live" | "problem" | "silent" | "idle";
  /** Short words for the owner ("Live", "App closed since 6:08 pm"). */
  text: string;
  /** One line on what to do, for a problem. */
  hint?: string;
};

/**
 * Salesman Locations: one line per salesman on whether his phone is sharing now, and if not, why
 * (from what the phone last said), so "No location yet" / "Last seen 1 hour ago" is explained.
 */
export function salesmanLiveState(opts: {
  nowMs: number;
  inHours: boolean;
  lastPointAt: string | null;
  /** Last time the phone sent anything (points or its status). */
  phoneSeenAt: string | null;
  phoneStatus: string | null;
  phoneStatusAt: string | null;
  timeLabel: (iso: string) => string;
}): SalesmanLiveState {
  const { nowMs, inHours, lastPointAt, phoneSeenAt, phoneStatus, phoneStatusAt, timeLabel } = opts;
  const pointAge = lastPointAt ? nowMs - Date.parse(lastPointAt) : Infinity;
  if (pointAge <= PHONE_SILENT_AFTER_MS) return { kind: "live", text: "Live" };

  // What the phone said recently (today, within the last 12 hours) explains a missing location.
  const statusFresh = !!phoneStatus && !!phoneStatusAt && nowMs - Date.parse(phoneStatusAt) <= 12 * 3_600_000;
  if (statusFresh) {
    switch (phoneStatus) {
      case "denied":
        return {
          kind: "problem",
          text: "Location not allowed on his phone",
          hint: "On his phone: Field Sales app → Permissions → Location → Allow all the time / While using, and turn on Precise.",
        };
      case "gps-off":
        return { kind: "problem", text: "Location (GPS) is switched off on his phone", hint: "Ask him to turn on Location in the phone's quick settings." };
      case "needs-consent":
        return { kind: "problem", text: "Has not pressed Allow on the location notice", hint: "Ask him to open the Field Sales app and press Allow." };
      case "declined":
        return { kind: "problem", text: "Pressed \"Not today\" on the location notice", hint: "It asks again tomorrow, or he can close and open the app." };
      case "unavailable":
        return { kind: "problem", text: "This phone cannot share location" };
      default:
        break;
    }
  }

  if (!inHours) {
    return lastPointAt ? { kind: "idle", text: `Last seen at ${timeLabel(lastPointAt)}` } : { kind: "idle", text: "No location yet" };
  }
  const seen = [lastPointAt, phoneSeenAt].filter(Boolean).map((s) => Date.parse(s as string));
  const lastWord = seen.length ? Math.max(...seen) : null;
  if (lastWord === null) {
    return { kind: "silent", text: "No location yet today", hint: "He has not opened the Field Sales app in work hours." };
  }
  if (nowMs - lastWord <= PHONE_SILENT_AFTER_MS) {
    return { kind: "live", text: phoneStatus === "starting" ? "App open, finding his location…" : "App open, waiting for location" };
  }
  return {
    kind: "silent",
    text: `No signal since ${timeLabel(new Date(lastWord).toISOString())}`,
    hint: "App closed (swiped away), phone off, no internet or battery saver. Ask him to open the Field Sales app.",
  };
}
