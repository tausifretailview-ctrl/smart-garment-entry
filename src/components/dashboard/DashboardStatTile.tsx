import type { ComponentType } from "react";
import { cn } from "@/lib/utils";

/**
 * Flat white summary tile (same look as the Sale Order / Purchase dashboards): coloured icon chip,
 * small label, big value. A tile with `onClick` is a button that filters the list; `active` marks
 * the filter in use.
 */
export type DashboardStatTone =
  | "blue"
  | "sky"
  | "cyan"
  | "teal"
  | "emerald"
  | "green"
  | "amber"
  | "orange"
  | "red"
  | "rose"
  | "pink"
  | "violet"
  | "purple"
  | "indigo"
  | "slate";

const TONES: Record<DashboardStatTone, { chip: string; active: string }> = {
  blue: { chip: "bg-blue-100 text-blue-700", active: "border-blue-600 bg-blue-50 ring-1 ring-blue-600" },
  sky: { chip: "bg-sky-100 text-sky-700", active: "border-sky-600 bg-sky-50 ring-1 ring-sky-600" },
  cyan: { chip: "bg-cyan-100 text-cyan-700", active: "border-cyan-600 bg-cyan-50 ring-1 ring-cyan-600" },
  teal: { chip: "bg-teal-100 text-teal-700", active: "border-teal-600 bg-teal-50 ring-1 ring-teal-600" },
  emerald: { chip: "bg-emerald-100 text-emerald-700", active: "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600" },
  green: { chip: "bg-green-100 text-green-700", active: "border-green-600 bg-green-50 ring-1 ring-green-600" },
  amber: { chip: "bg-amber-100 text-amber-700", active: "border-amber-500 bg-amber-50 ring-1 ring-amber-500" },
  orange: { chip: "bg-orange-100 text-orange-700", active: "border-orange-500 bg-orange-50 ring-1 ring-orange-500" },
  red: { chip: "bg-red-100 text-red-700", active: "border-red-600 bg-red-50 ring-1 ring-red-600" },
  rose: { chip: "bg-rose-100 text-rose-700", active: "border-rose-600 bg-rose-50 ring-1 ring-rose-600" },
  pink: { chip: "bg-pink-100 text-pink-700", active: "border-pink-600 bg-pink-50 ring-1 ring-pink-600" },
  violet: { chip: "bg-violet-100 text-violet-700", active: "border-violet-600 bg-violet-50 ring-1 ring-violet-600" },
  purple: { chip: "bg-purple-100 text-purple-700", active: "border-purple-600 bg-purple-50 ring-1 ring-purple-600" },
  indigo: { chip: "bg-indigo-100 text-indigo-700", active: "border-indigo-600 bg-indigo-50 ring-1 ring-indigo-600" },
  slate: { chip: "bg-slate-200 text-slate-700", active: "border-slate-600 bg-slate-100 ring-1 ring-slate-600" },
};

export type DashboardStatTileProps = {
  label: string;
  value: string | number;
  /** Shown on hover (the old second line, e.g. "All return records"). */
  hint?: string;
  /** Small third line kept on screen (e.g. "Revenue ₹12,400"); leave out for the compact tile. */
  sub?: string;
  icon?: ComponentType<{ className?: string }>;
  tone?: DashboardStatTone;
  active?: boolean;
  onClick?: () => void;
  className?: string;
  "data-testid"?: string;
  valueTestId?: string;
};

export function DashboardStatTile({
  label,
  value,
  hint,
  sub,
  icon: Icon,
  tone = "blue",
  active,
  onClick,
  className,
  "data-testid": testId,
  valueTestId,
}: DashboardStatTileProps) {
  const t = TONES[tone] ?? TONES.blue;
  const body = (
    <>
      {Icon ? (
        <span className={cn("flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-md", t.chip)}>
          <Icon className="h-[18px] w-[18px]" />
        </span>
      ) : null}
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[13px] font-semibold leading-4 text-slate-600">{label}</span>
        <span data-testid={valueTestId} className="block truncate text-[22px] font-bold leading-7 text-slate-900 tabular-nums">
          {value}
        </span>
        {sub ? <span className="block truncate text-[12px] leading-4 text-slate-500">{sub}</span> : null}
      </span>
    </>
  );
  const base =
    "flex min-w-0 items-center gap-[9px] rounded-lg border bg-white px-[9px] py-[6px] shadow-[0_1px_2px_rgba(15,23,42,0.06)]";
  if (onClick) {
    return (
      <button
        type="button"
        title={hint ?? sub}
        data-testid={testId}
        aria-pressed={!!active}
        onClick={onClick}
        className={cn(base, "cursor-pointer transition-colors hover:border-slate-400", active ? t.active : "border-slate-200", className)}
      >
        {body}
      </button>
    );
  }
  return (
    <div title={hint ?? sub} data-testid={testId} className={cn(base, "border-slate-200", className)}>
      {body}
    </div>
  );
}

/** Grid that holds the tiles: 6px gaps, `cols` tiles per row on wide screens. */
export function dashboardStatGridClass(cols: number): string {
  const lg: Record<number, string> = {
    3: "lg:grid-cols-3",
    4: "lg:grid-cols-4",
    5: "lg:grid-cols-5",
    6: "lg:grid-cols-6",
    7: "lg:grid-cols-7",
    8: "lg:grid-cols-8",
    9: "lg:grid-cols-9",
  };
  return cn("grid w-full shrink-0 grid-cols-2 gap-[6px] sm:grid-cols-3", lg[cols] ?? "lg:grid-cols-6");
}
