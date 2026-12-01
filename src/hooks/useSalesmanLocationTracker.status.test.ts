import { describe, expect, it, vi } from "vitest";

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => false, isPluginAvailable: () => false },
  CapacitorHttp: { post: vi.fn() },
  registerPlugin: () => ({}),
}));

import { trackerShouldRetry, trackerStatusFromError } from "./useSalesmanLocationTracker";

describe("Field Sales location status (Jindal Trading, Dec 2026)", () => {
  it("permission allowed but the phone's Location switch off is not 'blocked'", () => {
    expect(trackerStatusFromError({ code: "NOT_AUTHORIZED", message: "Location services disabled." })).toBe("gps-off");
    expect(trackerStatusFromError({ code: "NOT_AUTHORIZED", message: "Permission denied." })).toBe("denied");
    expect(trackerStatusFromError({ code: "NOT_AUTHORIZED", message: "User denied location permission" })).toBe("denied");
    expect(trackerStatusFromError({ code: "OTHER", message: "timeout" })).toBeNull();
    expect(trackerStatusFromError(null)).toBeNull();
  });

  it("refused or switched off: tried again when the app comes back", () => {
    expect([trackerShouldRetry("denied"), trackerShouldRetry("gps-off"), trackerShouldRetry("on"), trackerShouldRetry("starting")]).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});
