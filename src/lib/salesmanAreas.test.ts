import { describe, expect, it } from "vitest";
import { groupStopsIntoAreas, type TrailStop } from "./salesmanTracking";

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 2, h - 5, m - 30)).toISOString(); // IST h:m
const stop = (lat: number, from: string, to: string): TrailStop => ({ lat, lng: 72.85, from, to, points: 2 });

describe("Salesman Location: the day as areas (area changes named)", () => {
  const stops = [
    stop(19.01, at(10), at(10, 40)),
    stop(19.012, at(10, 50), at(11, 30)),
    stop(19.06, at(12), at(13)),
    stop(19.061, at(13, 10), at(13, 20)),
    stop(19.02, at(14), at(15)),
  ];

  it("places in the same area are one row; each change of area says where from", () => {
    const areas = groupStopsIntoAreas(stops, ["Dadar West, Mumbai", "Dadar West, Mumbai", "Bandra West, Mumbai", "Bandra West, Mumbai", "Dadar West, Mumbai"]);
    expect(areas.map((a) => [a.name, a.places, a.cameFrom])).toEqual([
      ["Dadar West, Mumbai", 2, null],
      ["Bandra West, Mumbai", 2, "Dadar West, Mumbai"],
      ["Dadar West, Mumbai", 1, "Bandra West, Mumbai"],
    ]);
    expect(areas[0].from).toBe(at(10));
    expect(areas[0].to).toBe(at(11, 30));
    expect(areas[1].lat).toBe(19.06);
  });

  it("a place whose area is not known yet stays its own row", () => {
    const areas = groupStopsIntoAreas(stops.slice(0, 3), ["Dadar West, Mumbai", null, "Dadar West, Mumbai"]);
    expect(areas.map((a) => [a.name, a.places, a.cameFrom])).toEqual([
      ["Dadar West, Mumbai", 1, null],
      [null, 1, null],
      ["Dadar West, Mumbai", 1, null],
    ]);
  });

  it("no places: no rows", () => {
    expect(groupStopsIntoAreas([], [])).toEqual([]);
  });
});
