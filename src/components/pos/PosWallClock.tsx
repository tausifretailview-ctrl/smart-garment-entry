import { useEffect, useState } from "react";
import { format } from "date-fns";

/**
 * POS footer clock. It keeps its own one-second timer so only this small text
 * redraws each second. The timer used to live in POSSales, which redrew the
 * whole 10,000-line POS screen (cart, totals, hidden print copy) every second.
 *
 * `part="date"` shows today's date ("Tue, 01 Dec 2026") instead of the time: the footer
 * shows it above the time, so the date is on screen even when the top bar has no room for it.
 */
export function PosWallClock({ part = "time" }: { part?: "time" | "date" }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <>{format(now, part === "date" ? "EEE, dd MMM yyyy" : "HH:mm:ss")}</>;
}
