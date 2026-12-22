import type { ReactNode } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { BusinessAnalysisSqlMissingError } from "@/lib/data/businessAnalysisData";
import { pctChange } from "@/components/business-insights/executiveSummaryUtils";

/** Shared pieces of the Overview and Customers tabs. */

export function AnalysisTile({
  label,
  value,
  children,
  testId,
}: {
  label: string;
  value: string;
  children?: ReactNode;
  testId?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5" data-testid={testId}>
      <p className="truncate text-xs font-bold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-0.5 truncate text-2xl font-extrabold tabular-nums text-slate-900">{value}</p>
      <p className="mt-0.5 truncate text-sm text-slate-500">{children}</p>
    </div>
  );
}

/** "▲ 14.2% vs ₹16.13 L". `points` compares percentages by their difference. */
export function ChangeNote({
  current,
  compare,
  format,
  points = false,
  goodWhenDown = false,
}: {
  current: number;
  compare: number;
  format: (v: number) => string;
  points?: boolean;
  goodWhenDown?: boolean;
}) {
  const change = points ? current - compare : pctChange(current, compare);
  if (change === null) return <span>none in the compared period</span>;
  const flat = Math.abs(change) < 0.05;
  const good = goodWhenDown ? change < 0 : change > 0;
  return (
    <>
      <span className={cn("font-semibold", flat ? "text-slate-600" : good ? "text-emerald-600" : "text-red-600")}>
        {flat ? "same" : `${change > 0 ? "▲" : "▼"} ${Math.abs(change).toFixed(1)}${points ? " pts" : "%"}`}
      </span>{" "}
      vs {format(compare)}
    </>
  );
}

export function AnalysisCard({
  title,
  note,
  children,
  className,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col rounded-lg border border-slate-200 bg-white px-3.5 py-2.5", className)}>
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="text-base font-bold text-slate-900">{title}</h3>
        {note ? <div className="text-[13px] text-slate-500">{note}</div> : null}
      </div>
      {children}
    </section>
  );
}

export type BarRow = {
  key: string;
  label: string;
  value: number;
  valueText: string;
  right?: ReactNode;
  muted?: boolean;
};

/** Horizontal bars, biggest one highlighted. */
export function BarList({ rows, labelWidth = "6.5rem", empty }: { rows: BarRow[]; labelWidth?: string; empty: string }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  const top = rows.find((r) => !r.muted)?.key;
  if (rows.length === 0 || max <= 0) {
    return <p className="flex flex-1 items-center justify-center py-8 text-sm text-slate-500">{empty}</p>;
  }
  return (
    <ul className="flex flex-1 flex-col justify-around gap-1.5">
      {rows.map((r) => (
        <li key={r.key} className="flex items-center gap-2 text-sm">
          <span
            className={cn("shrink-0 truncate text-right", r.muted ? "text-slate-400" : "text-slate-700")}
            style={{ width: labelWidth }}
            title={r.label}
          >
            {r.label}
          </span>
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className={cn("h-6 shrink-0 rounded-sm", r.muted ? "bg-slate-200" : r.key === top ? "bg-teal-600" : "bg-teal-300")}
              // Leaves room for the amount beside the longest bar.
              style={{ width: `calc((100% - 5.5rem) * ${Math.max(0, r.value) / max})`, minWidth: 2 }}
            />
            <span className="whitespace-nowrap font-semibold tabular-nums text-slate-900">{r.valueText}</span>
          </span>
          {r.right !== undefined ? <span className="w-12 shrink-0 text-right">{r.right}</span> : null}
        </li>
      ))}
    </ul>
  );
}

export function AnalysisLoading({ text }: { text: string }) {
  return (
    <div className="flex flex-1 items-center justify-center py-16 text-slate-500">
      <Loader2 className="mr-2 h-5 w-5 animate-spin" />
      {text}
    </div>
  );
}

export function AnalysisError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const missingSql = error instanceof BusinessAnalysisSqlMissingError;
  return (
    <div
      className={cn(
        "rounded-lg border p-6 text-center",
        missingSql ? "border-amber-300 bg-amber-50" : "border-destructive/30 bg-destructive/5",
      )}
    >
      <AlertTriangle className={cn("mx-auto mb-2 h-8 w-8", missingSql ? "text-amber-600" : "text-destructive")} />
      <p className="font-medium text-slate-900">
        {missingSql ? "One database step is left" : "Could not load the analysis"}
      </p>
      <p className="mt-1 text-sm text-slate-600">{(error as { message?: string } | null)?.message || "Please try again."}</p>
      <Button type="button" variant="outline" size="sm" className="mt-3" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
