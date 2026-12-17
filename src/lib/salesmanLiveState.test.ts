import { describe, expect, it } from "vitest";
import { heartbeatPoint, salesmanLiveState, type LocationPoint } from "./salesmanTracking";

const T0 = Date.parse("2026-12-17T12:00:00Z");
const min = 60_000;
const at = (ms: number) => new Date(ms).toISOString();
const reading = (ms: number) => ({ lat: 18.58, lng: 73.92, accuracy: 12, at: at(ms), source: "background" as const, readAtMs: ms });

describe("heartbeatPoint (standing still in a shop)", () => {
  it("sends the last reading again with the time now after 2 minutes", () => {
    const kept: LocationPoint = { ...reading(T0), readAtMs: undefined } as unknown as LocationPoint;
    const p = heartbeatPoint(reading(T0), kept, T0 + 2 * min);
    expect(p).toMatchObject({ lat: 18.58, lng: 73.92, at: at(T0 + 2 * min) });
    expect(p).not.toHaveProperty("readAtMs");
  });
  it("waits when a point was kept less than 2 minutes ago", () => {
    expect(heartbeatPoint(reading(T0), reading(T0), T0 + min)).toBeNull();
  });
  it("does not repeat a reading older than 30 minutes, or none", () => {
    expect(heartbeatPoint(reading(T0), reading(T0), T0 + 31 * min)).toBeNull();
    expect(heartbeatPoint(null, null, T0)).toBeNull();
  });
});

describe("salesmanLiveState (owner page)", () => {
  const base = { nowMs: T0, inHours: true, phoneSeenAt: null, phoneStatus: null, phoneStatusAt: null, timeLabel: (iso: string) => iso.slice(11, 16) };
  it("live with a point in the last 6 minutes", () => {
    expect(salesmanLiveState({ ...base, lastPointAt: at(T0 - 3 * min) }).kind).toBe("live");
  });
  it("no signal since the last point or word from the phone", () => {
    const s = salesmanLiveState({ ...base, lastPointAt: at(T0 - 60 * min), phoneSeenAt: at(T0 - 40 * min) });
    expect(s).toMatchObject({ kind: "silent", text: "No signal since 11:20" });
  });
  it("explains a refused permission or GPS off reported by the phone", () => {
    expect(salesmanLiveState({ ...base, lastPointAt: null, phoneStatus: "denied", phoneStatusAt: at(T0 - min) })).toMatchObject({
      kind: "problem",
      text: "Location not allowed on his phone",
    });
    expect(salesmanLiveState({ ...base, lastPointAt: null, phoneStatus: "gps-off", phoneStatusAt: at(T0 - min) }).kind).toBe("problem");
    expect(salesmanLiveState({ ...base, lastPointAt: null, phoneStatus: "needs-consent", phoneStatusAt: at(T0 - min) }).text).toMatch(/Allow/);
  });
  it("app open but no fix yet counts as open, not closed", () => {
    expect(salesmanLiveState({ ...base, lastPointAt: null, phoneSeenAt: at(T0 - min), phoneStatus: "starting", phoneStatusAt: at(T0 - min) }).text).toMatch(/finding/);
  });
  it("outside work hours: idle, no alarm", () => {
    expect(salesmanLiveState({ ...base, inHours: false, lastPointAt: at(T0 - 600 * min) }).kind).toBe("idle");
    expect(salesmanLiveState({ ...base, lastPointAt: null }).kind).toBe("silent");
  });
});
