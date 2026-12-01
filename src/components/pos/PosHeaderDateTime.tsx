import { useEffect, useState } from "react";
import { CalendarDays, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { posHeaderClockParts } from "@/lib/posHeaderClock";

const pill =
  "flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-white/15 px-2.5 text-base font-extrabold tabular-nums text-primary-foreground";

/**
 * Today's date and the time in the POS top bar, before "New Sale".
 *
 * It only uses the room the bar has left over (`flex-1 min-w-0`), so it can never push the
 * buttons onto a second row. When both do not fit, the date stays and the time (also in the
 * footer) is dropped; with no room for the date either, nothing is shown. The parts wrap inside
 * a box one row high, and the wrapped rows are cut off.
 *
 * It keeps its own one-second timer, so only this small text redraws each second (never the
 * POS screen), and it does not tick while the browser tab is in the background.
 */
export function PosHeaderDateTime({ className }: { className?: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      setNow(new Date());
    };
    const timer = window.setInterval(tick, 1000);
    // Back in front: show the right time at once, not a second later.
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const { weekday, date, time } = posHeaderClockParts(now);
  return (
    <div
      data-testid="pos-header-datetime"
      aria-label={`Today ${weekday}, ${date}`}
      title="Today's date and time on this computer"
      className={cn(
        // -ml-2 takes back the bar's own gap, so with no room this box adds nothing at all.
        "hidden md:flex -ml-2 h-9 min-w-0 flex-1 flex-wrap content-start justify-end gap-x-1.5 gap-y-4 overflow-hidden",
        className,
      )}
    >
      {/* A row always keeps its first item, even when it does not fit. This empty one takes
          that place, so a date that does not fit wraps away whole instead of showing a cut piece. */}
      <span className="h-9 w-0 shrink-0" aria-hidden />
      {/* Date first: it is kept when there is room for one only. */}
      <span className={pill}>
        <CalendarDays className="h-4 w-4 shrink-0 opacity-90" aria-hidden />
        <span data-testid="pos-header-date">
          {weekday}, {date}
        </span>
      </span>
      <span className={pill}>
        <Clock className="h-4 w-4 shrink-0 opacity-90" aria-hidden />
        <span data-testid="pos-header-time">{time}</span>
      </span>
    </div>
  );
}
