import { format } from "date-fns";

/**
 * POS top bar: today's date and the time, in bold before "New Sale" (Dec 2026). Cashiers
 * were unsure which date the counter was on; the only clock was a small time in the footer,
 * with no date.
 * Shown in the computer's own time, like the footer clock.
 */
export type PosHeaderClockParts = {
  /** "Tue" */
  weekday: string;
  /** "01 Dec 2026" */
  date: string;
  /** "10:40:33 PM": 12-hour with AM / PM, so 22:40 is not read as 10 in the morning. */
  time: string;
};

export function posHeaderClockParts(now: Date): PosHeaderClockParts {
  return {
    weekday: format(now, "EEE"),
    date: format(now, "dd MMM yyyy"),
    time: format(now, "hh:mm:ss a"),
  };
}
