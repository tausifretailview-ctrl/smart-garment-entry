import { useEffect, useMemo, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Loader2, MapPin, Play, Route, Settings2, Smartphone } from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/hooks/useSettings";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { istCalendarYmd } from "@/lib/localDayBounds";
import { cachedAreaName, coordsLabel, lookupAreaName } from "@/lib/reverseGeocode";
import { SalesmanLiveMap, type MapRoute, type MapSalesman } from "@/components/salesman/SalesmanLiveMap";
import { WorkspacePage } from "@/components/workspace/WorkspacePage";
import { SalesmanPhoneLine, type SalesmanDeviceRow } from "@/components/salesman/SalesmanPhoneLine";
import {
  formatHhmm,
  googleMapsPointUrl,
  googleMapsRouteUrl,
  groupStopsIntoAreas,
  groupTrailIntoStops,
  isBrowserDevice,
  resolveTrackingWindow,
  salesmanLiveState,
  isWithinWindow,
  routeColor,
  routeSummary,
  shiftYmd,
  stopDurationLabel,
  type TrailPoint,
  type TrailStop,
} from "@/lib/salesmanTracking";

type LiveRow = {
  user_id: string;
  employee_name: string;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  recorded_at: string | null;
  source: string | null;
  points_today: number;
};

type DeviceRpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;

/** A salesman counts as "live" when his last point is this recent. */
/** The phone sends a point at least every 2 minutes while sharing (heartbeat), so 6 min without one is not live. */
const LIVE_WITHIN_MS = 6 * 60_000;
/** Routes drawn together on the map (salesmen with points today). */
const MAX_OVERVIEW_ROUTES = 25;

const minutesLabel = (mins: number) => {
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
};

const istToday = () => istCalendarYmd();
const istTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
/** "6:08 pm" today, "12 Dec 3:30 pm" on another day. */
const dayTimeLabel = (iso: string) => {
  const day = (d: string) => new Date(d).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
  if (day(iso) === day(new Date().toISOString())) return istTime(iso);
  return `${new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} ${istTime(iso)}`;
};

function AreaName({ lat, lng }: { lat: number; lng: number }) {
  const [name, setName] = useState<string | null>(() => cachedAreaName(lat, lng));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    const hit = cachedAreaName(lat, lng);
    if (hit) {
      setName(hit);
      return;
    }
    setName(null);
    setFailed(false);
    void lookupAreaName(lat, lng).then((n) => {
      if (!alive) return;
      if (n) setName(n);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [lat, lng]);
  if (name) return <span>{name}</span>;
  if (failed) return <span className="tabular-nums">{coordsLabel(lat, lng)}</span>;
  return <span className="text-muted-foreground">Finding area…</span>;
}

/**
 * Area name of each place of the day, filled in as the answers come (lookups run one at a time;
 * cached ones are known at once). undefined: still asking; null: no answer (coordinates shown).
 */
function useStopAreaNames(stops: readonly TrailStop[]): (string | null | undefined)[] {
  const keys = stops.map((s) => `${s.lat},${s.lng}`).join("|");
  const [names, setNames] = useState<Record<string, string | null>>({});
  useEffect(() => {
    let alive = true;
    const known: Record<string, string | null> = {};
    for (const s of stops) {
      const hit = cachedAreaName(s.lat, s.lng);
      if (hit) known[`${s.lat},${s.lng}`] = hit;
    }
    setNames(known);
    for (const s of stops) {
      const key = `${s.lat},${s.lng}`;
      if (known[key]) continue;
      void lookupAreaName(s.lat, s.lng).then((n) => {
        if (alive) setNames((prev) => (prev[key] === n ? prev : { ...prev, [key]: n }));
      });
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `keys` stands for the stops
  }, [keys]);
  return stops.map((s) => names[`${s.lat},${s.lng}`]);
}

async function fetchTrail(organizationId: string, userId: string, day: string): Promise<TrailPoint[]> {
  const { data, error } = await (supabase as any).rpc("get_salesman_location_trail", {
    p_organization_id: organizationId,
    p_user_id: userId,
    p_day: day,
  });
  if (error) throw error;
  return (data ?? []) as TrailPoint[];
}

function DayTrail({
  userId,
  day,
  setDay,
  points,
  isLoading,
}: {
  userId: string;
  day: string;
  setDay: (d: string) => void;
  points: TrailPoint[];
  isLoading: boolean;
}) {
  const minDay = shiftYmd(istToday(), -6);
  const stops = useMemo(() => groupTrailIntoStops(points), [points]);
  const routeUrl = googleMapsRouteUrl(stops);
  // Areas (default): places in the same area are one row and each change of area is named.
  const [view, setView] = useState<"areas" | "places">("areas");
  const stopNames = useStopAreaNames(stops);
  const areas = useMemo(() => groupStopsIntoAreas(stops, stopNames), [stops, stopNames]);
  const changes = areas.filter((a) => a.cameFrom).length;

  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3" data-testid="salesman-trail">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs font-semibold text-slate-600" htmlFor={`trail-day-${userId}`}>Day</label>
        <Input
          id={`trail-day-${userId}`}
          type="date"
          value={day}
          min={minDay}
          max={istToday()}
          onChange={(e) => e.target.value && setDay(e.target.value)}
          className="h-8 w-40 bg-white"
        />
        {routeUrl && (
          <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
            <a href={routeUrl} target="_blank" rel="noreferrer">
              <Route className="h-3.5 w-3.5" /> Route in Google Maps
            </a>
          </Button>
        )}
      </div>
      {isLoading ? (
        <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
      ) : stops.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No location on this day.</p>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <div className="flex rounded-md border border-slate-200 bg-white p-0.5" role="tablist" aria-label="Day view">
              {(["areas", "places"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  aria-selected={view === v}
                  onClick={() => setView(v)}
                  className={cn(
                    "rounded px-2.5 py-1 font-semibold",
                    view === v ? "bg-slate-700 text-white" : "text-slate-600 hover:bg-slate-100",
                  )}
                >
                  {v === "areas" ? "Areas" : "All places"}
                </button>
              ))}
            </div>
            <span className="text-slate-500" data-testid="salesman-area-summary">
              {areas.length} {areas.length === 1 ? "area" : "areas"} · {changes} area {changes === 1 ? "change" : "changes"} · {stops.length} {stops.length === 1 ? "place" : "places"}
            </span>
          </div>
          {view === "areas" ? (
            <ol className="mt-2 overflow-hidden rounded-md border border-slate-200 bg-white" data-testid="salesman-areas">
              {areas.map((a, i) => (
                <li
                  key={`${a.from}-${i}`}
                  className="flex items-start gap-2 border-b border-slate-100 px-2.5 py-2 text-sm last:border-b-0 even:bg-slate-50/80 hover:bg-sky-50/70"
                  data-testid="salesman-area-row"
                >
                  <span className="w-36 shrink-0 whitespace-nowrap tabular-nums text-slate-600">
                    {istTime(a.from)}{a.to !== a.from ? `–${istTime(a.to)}` : ""}
                    {stopDurationLabel(a.from, a.to) ? (
                      <span className="block text-[11px] text-slate-500" data-testid="salesman-stop-duration">
                        {stopDurationLabel(a.from, a.to)}
                      </span>
                    ) : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    {a.cameFrom ? (
                      <span className="mb-0.5 block text-xs font-semibold text-amber-700" data-testid="salesman-area-change">
                        Area change · from {a.cameFrom}
                      </span>
                    ) : null}
                    <span className="font-medium">
                      {a.name ?? (stopNames[stops.findIndex((s) => s.from === a.from)] === null ? (
                        <span className="tabular-nums">{coordsLabel(a.lat, a.lng)}</span>
                      ) : (
                        <span className="text-muted-foreground">Finding area…</span>
                      ))}
                    </span>
                    {a.places > 1 ? <span className="ml-1.5 text-xs text-slate-500">· {a.places} places</span> : null}
                  </span>
                  <a href={googleMapsPointUrl(a.lat, a.lng)} target="_blank" rel="noreferrer" className="shrink-0 text-primary" aria-label="Open in Google Maps">
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </li>
              ))}
            </ol>
          ) : (
            <ol className="mt-2 overflow-hidden rounded-md border border-slate-200 bg-white">
              {stops.map((s, i) => (
                <li key={`${s.from}-${i}`} className="flex items-start gap-2 border-b border-slate-100 px-2.5 py-2 text-sm last:border-b-0 even:bg-slate-50/80 hover:bg-sky-50/70">
                  <span className="w-36 shrink-0 whitespace-nowrap tabular-nums text-slate-600">
                    {istTime(s.from)}{s.to !== s.from ? `–${istTime(s.to)}` : ""}
                    {stopDurationLabel(s.from, s.to) ? (
                      <span className="block text-[11px] text-slate-500" data-testid="salesman-stop-duration">
                        {stopDurationLabel(s.from, s.to)}
                      </span>
                    ) : null}
                  </span>
                  <span className="min-w-0 flex-1 font-medium"><AreaName lat={s.lat} lng={s.lng} /></span>
                  <a href={googleMapsPointUrl(s.lat, s.lng)} target="_blank" rel="noreferrer" className="shrink-0 text-primary" aria-label="Open in Google Maps">
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Field Sales > Salesman Location (admins and managers): where each salesman is now, as an area
 * name with a Google Maps link, and a day's places for the last 7 days. Points are sent by the
 * Field Sales app during the work hours set in Settings > Sale.
 */
export default function SalesmanLocations() {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id ?? "";
  const { data: settingsData } = useSettings();
  const { orgNavigate } = useOrgNavigation();
  const saleSettings = (settingsData as { sale_settings?: Record<string, unknown> } | null)?.sale_settings;
  const window = resolveTrackingWindow(saleSettings);
  const hours = (saleSettings?.salesman_tracking ?? {}) as { start?: string; end?: string };
  const [openTrail, setOpenTrail] = useState<string | null>(null);
  const [trailDay, setTrailDay] = useState(istToday());

  const { data: rows = [], isLoading, error, dataUpdatedAt } = useQuery({
    queryKey: ["salesman-live-locations", orgId],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_salesman_live_locations", { p_organization_id: orgId });
      if (error) throw error;
      return (data ?? []) as LiveRow[];
    },
    enabled: !!orgId,
    staleTime: 15_000,
    // Like a delivery app: positions move on the map every 30 seconds.
    refetchInterval: 30_000,
  });

  // Each salesman's phone (SQL 116; before that SQL is run the page shows no phone lines).
  const queryClient = useQueryClient();
  const rpc = (supabase as unknown as { rpc: DeviceRpc }).rpc.bind(supabase);
  const { data: devices } = useQuery({
    queryKey: ["salesman-devices", orgId],
    queryFn: async () => {
      const { data, error } = await rpc("get_salesman_devices", { p_organization_id: orgId });
      if (error) {
        if (error.code === "PGRST202" || /get_salesman_devices|could not find the function/i.test(String(error.message))) return null;
        throw error;
      }
      return (data ?? []) as SalesmanDeviceRow[];
    },
    enabled: !!orgId,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: 1,
  });
  const deviceByUser = useMemo(() => new Map((devices ?? []).map((d) => [d.user_id, d])), [devices]);
  const resetPhone = async (userId: string) => {
    const { error } = await rpc("reset_salesman_device", { p_organization_id: orgId, p_user_id: userId });
    if (error) throw error;
    await queryClient.invalidateQueries({ queryKey: ["salesman-devices", orgId] });
  };

  const trailIsToday = trailDay === istToday();
  // The server keeps only points inside the work hours (record_salesman_locations).
  const { data: trail = [], isLoading: trailLoading } = useQuery({
    queryKey: ["salesman-location-trail", orgId, openTrail, trailDay],
    queryFn: () => fetchTrail(orgId, openTrail as string, trailDay),
    enabled: !!orgId && !!openTrail,
    staleTime: 30_000,
    // Today's route follows the salesman; an old day does not change.
    refetchInterval: trailIsToday ? 60_000 : false,
  });

  // Everyone's route for today, drawn on the map in his own colour (same cache as the picked one).
  const today = istToday();
  const routeUserIds = useMemo(
    () => rows.filter((r) => r.points_today > 0).slice(0, MAX_OVERVIEW_ROUTES).map((r) => r.user_id),
    [rows],
  );
  const todayTrails = useQueries({
    queries: routeUserIds.map((userId) => ({
      queryKey: ["salesman-location-trail", orgId, userId, today],
      queryFn: () => fetchTrail(orgId, userId, today),
      enabled: !!orgId,
      staleTime: 30_000,
      refetchInterval: 60_000,
    })),
  });
  const todayTrailsKey = todayTrails.map((q) => q.dataUpdatedAt).join(",");
  const todayByUser = useMemo(() => {
    const m = new Map<string, TrailPoint[]>();
    routeUserIds.forEach((id, i) => {
      const pts = todayTrails[i]?.data;
      if (pts) m.set(id, pts);
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- todayTrailsKey stands for the query results
  }, [routeUserIds, todayTrailsKey]);
  const colorByUser = useMemo(() => new Map(rows.map((r, i) => [r.user_id, routeColor(i)])), [rows]);
  const overviewRoutes = useMemo<MapRoute[]>(
    () =>
      rows
        .filter((r) => (todayByUser.get(r.user_id)?.length ?? 0) > 0)
        .map((r) => ({
          user_id: r.user_id,
          employee_name: r.employee_name,
          color: colorByUser.get(r.user_id) ?? routeColor(0),
          points: todayByUser.get(r.user_id) ?? [],
        })),
    [rows, todayByUser, colorByUser],
  );
  const [playToken, setPlayToken] = useState(0);
  const [playing, setPlaying] = useState(false);
  const mapSalesmen = useMemo<MapSalesman[]>(
    () =>
      rows
        .filter((r) => r.lat !== null && r.lng !== null && !!r.recorded_at)
        .map((r) => ({
          user_id: r.user_id,
          employee_name: r.employee_name,
          lat: r.lat as number,
          lng: r.lng as number,
          recorded_at: r.recorded_at as string,
          live: Date.now() - Date.parse(r.recorded_at as string) <= LIVE_WITHIN_MS,
          color: colorByUser.get(r.user_id),
        })),
    [rows, colorByUser],
  );
  const pickSalesman = (userId: string) => {
    setOpenTrail(userId);
    setTrailDay(istToday());
    setPlaying(false);
  };

  const missingSql = !!error && /get_salesman_live_locations|could not find the function/i.test(String((error as Error).message));

  return (
    <WorkspacePage
      testId="salesman-locations-page"
      icon={MapPin}
      title="Salesman Location"
      subtitle={
        window
          ? `Shared by the Field Sales app between ${formatHhmm(hours.start || "10:00")} and ${formatHhmm(hours.end || "20:00")}. Kept 7 days.`
          : "Tracking is off. Turn it on in Settings > Sale > Salesman live location."
      }
      bodyClassName="gap-3"
      actions={
        <Button variant="outline" size="sm" className="h-9 gap-1.5 text-sm" onClick={() => orgNavigate("/settings")}>
          <Settings2 className="h-4 w-4" /> Settings
        </Button>
      }
    >

      {missingSql ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          The location SQL has not been run on this database yet (20270523120000_salesman_live_location).
        </div>
      ) : error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{(error as Error).message}</div>
      ) : isLoading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No Field Sales users yet. Give an employee "Field Sales access" in Employee Master.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-2 lg:self-start">
          <SalesmanLiveMap
            className="h-[60vh] min-h-[320px] max-h-[720px] w-full overflow-hidden rounded-lg border border-slate-200 shadow-sm"
            salesmen={mapSalesmen}
            selectedUserId={openTrail}
            trail={openTrail ? trail : []}
            trailIsToday={trailIsToday}
            viewKey={`${openTrail ?? "all"}|${trailDay}`}
            onSelect={pickSalesman}
            routes={overviewRoutes}
            selectedColor={(openTrail && colorByUser.get(openTrail)) || undefined}
            playToken={playing ? playToken : 0}
            onPlayEnd={() => setPlaying(false)}
          />
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {openTrail && trail.length > 1 && (
              <Button
                size="sm"
                variant={playing ? "secondary" : "outline"}
                className="h-8 gap-1.5"
                onClick={() => {
                  setPlayToken((t) => t + 1);
                  setPlaying(true);
                }}
                data-testid="salesman-play-route"
              >
                <Play className="h-3.5 w-3.5" /> {playing ? "Playing…" : "Play route"}
              </Button>
            )}
            {openTrail && (
              <Button size="sm" variant="ghost" className="h-8" onClick={() => setOpenTrail(null)}>
                Show everyone
              </Button>
            )}
            <p className="min-w-0 flex-1 text-[11px] text-muted-foreground" data-testid="salesman-map-legend">
              {openTrail
                ? `The line: his route in work hours${trailIsToday ? " so far (follows him every minute)" : ""}. Dashed: no location (app closed or no signal). Orange dots: places he stopped (hover for the time). Green: start.`
                : "Each salesman's route today in work hours, in his colour. Dashed: no location (app closed or no signal). Tap a name for his day."}
            </p>
          </div>
        </div>
        <ul className="space-y-2">
          {rows.map((r) => {
            const has = r.lat !== null && r.lng !== null && !!r.recorded_at;
            const live = has && Date.now() - Date.parse(r.recorded_at as string) <= LIVE_WITHIN_MS;
            const dev = deviceByUser.get(r.user_id) ?? null;
            const state = salesmanLiveState({
              nowMs: Date.now(),
              inHours: isWithinWindow(window, new Date()),
              lastPointAt: has ? (r.recorded_at as string) : null,
              phoneSeenAt: dev?.last_seen_at ?? null,
              phoneStatus: dev?.tracking_status ?? null,
              phoneStatusAt: dev?.tracking_status_at ?? null,
              timeLabel: dayTimeLabel,
            });
            return (
              <li
                key={r.user_id}
                className={cn(
                  "rounded-lg border border-l-[3px] border-slate-200 bg-white p-3 shadow-sm transition-colors hover:bg-sky-50/40",
                  live ? "border-l-emerald-500" : has ? "border-l-amber-400" : "border-l-slate-300",
                  openTrail === r.user_id && "ring-1 ring-teal-500/40",
                )}
                data-testid="salesman-location-row"
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", live ? "bg-emerald-500" : has ? "bg-amber-400" : "bg-slate-300")} />
                  <span
                    className="h-1 w-5 shrink-0 rounded-full"
                    style={{ background: colorByUser.get(r.user_id) }}
                    title="His route colour on the map"
                    aria-hidden
                  />
                  <span className="text-[15px] font-bold text-slate-900">{r.employee_name}</span>
                  <span className={cn("text-xs font-medium", live ? "text-emerald-700" : "text-muted-foreground")}>
                    {!has
                      ? "No location yet"
                      : live
                        ? "Live"
                        : `Last seen ${formatDistanceToNowStrict(new Date(r.recorded_at as string))} ago`}
                  </span>
                  {has && (
                    <span className="text-xs text-muted-foreground">
                      at {istTime(r.recorded_at as string)}
                      {r.accuracy_m ? ` · ±${Math.round(r.accuracy_m)} m` : ""}
                      {r.source === "foreground" ? " · app open" : ""}
                    </span>
                  )}
                </div>
                {(state.kind === "problem" || state.kind === "silent") && (
                  <p className="mt-1 rounded bg-red-50 px-2 py-1 text-xs text-red-800" data-testid="salesman-live-hint">
                    <span className="font-semibold">{state.text}.</span>
                    {state.hint ? ` ${state.hint}` : ""}
                  </p>
                )}
                {has && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 text-[15px] font-medium" data-testid="salesman-area">
                      <AreaName lat={r.lat as number} lng={r.lng as number} />
                    </span>
                    <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
                      <a href={googleMapsPointUrl(r.lat as number, r.lng as number)} target="_blank" rel="noreferrer">
                        <ExternalLink className="h-3.5 w-3.5" /> Open in Google Maps
                      </a>
                    </Button>
                  </div>
                )}
                {(() => {
                  const pts = todayByUser.get(r.user_id);
                  if (!pts || pts.length === 0) return null;
                  const sum = routeSummary(pts);
                  return (
                    <p className="mt-1 text-xs text-slate-600" data-testid="salesman-route-summary">
                      Today: <span className="font-semibold tabular-nums">≈ {sum.km.toLocaleString("en-IN")} km</span>
                      {sum.from && sum.to ? ` · ${istTime(sum.from)} – ${istTime(sum.to)}` : ""}
                      {sum.gapMinutes > 0 ? (
                        <span className="text-amber-700"> · no location for {minutesLabel(sum.gapMinutes)}</span>
                      ) : null}
                    </p>
                  );
                })()}
                {isBrowserDevice(deviceByUser.get(r.user_id)?.device_label) && (
                  <p
                    className="mt-1 flex items-start gap-1.5 rounded-md bg-sky-50 px-2 py-1 text-[11px] text-sky-900"
                    data-testid="salesman-browser-hint"
                  >
                    <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    Uses the browser: location is sent only while the Field Sales page is open. For the full route with the
                    screen off, install the EzzyERP Field Sales Android app.
                  </p>
                )}
                {devices && (
                  <SalesmanPhoneLine
                    employeeName={r.employee_name}
                    device={deviceByUser.get(r.user_id) ?? null}
                    onReset={() => resetPhone(r.user_id)}
                  />
                )}
                <button
                  type="button"
                  className="mt-1.5 text-xs font-semibold text-primary hover:underline"
                  onClick={() => (openTrail === r.user_id ? setOpenTrail(null) : pickSalesman(r.user_id))}
                >
                  {openTrail === r.user_id ? "Hide day's places" : `Day's places${r.points_today ? ` (${r.points_today} points today)` : ""}`}
                </button>
                {openTrail === r.user_id && (
                  <DayTrail userId={r.user_id} day={trailDay} setDay={setTrailDay} points={trail} isLoading={trailLoading} />
                )}
              </li>
            );
          })}
        </ul>
        </div>
      )}
      {dataUpdatedAt > 0 && !error && (
        <p className="text-[11px] text-muted-foreground">Updated {istTime(new Date(dataUpdatedAt).toISOString())}; refreshes every 30 seconds.</p>
      )}
    </WorkspacePage>
  );
}
