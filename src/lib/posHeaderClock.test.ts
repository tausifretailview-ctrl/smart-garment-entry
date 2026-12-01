import { describe, expect, it } from "vitest";
import { posHeaderClockParts } from "./posHeaderClock";

describe("POS top bar date and time", () => {
  it("shows the weekday, the date with the month in letters, and 12-hour time with AM / PM", () => {
    expect(posHeaderClockParts(new Date(2026, 11, 1, 10, 40, 33))).toEqual({ weekday: "Tue", date: "01 Dec 2026", time: "10:40:33 AM" });
    // Evening: PM, not a bare 10:40 that reads as the morning.
    expect(posHeaderClockParts(new Date(2026, 11, 1, 22, 40, 5)).time).toBe("10:40:05 PM");
  });

  it("midnight and noon read as 12, and the date moves on at midnight", () => {
    expect(posHeaderClockParts(new Date(2026, 11, 1, 23, 59, 59))).toEqual({ weekday: "Tue", date: "01 Dec 2026", time: "11:59:59 PM" });
    expect(posHeaderClockParts(new Date(2026, 11, 2, 0, 0, 0))).toEqual({ weekday: "Wed", date: "02 Dec 2026", time: "12:00:00 AM" });
    expect(posHeaderClockParts(new Date(2026, 11, 2, 12, 0, 0)).time).toBe("12:00:00 PM");
  });

  it("year end", () => {
    expect(posHeaderClockParts(new Date(2027, 0, 1, 0, 0, 1))).toEqual({ weekday: "Fri", date: "01 Jan 2027", time: "12:00:01 AM" });
  });
});
