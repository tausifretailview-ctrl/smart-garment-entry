import { useEffect, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/utils";
import "./payment-voucher.css";
import type { PaymentMethodOption } from "@/components/mobile/MobilePaymentMethodPickerSheet";

/**
 * Shared look for Payments → Customer Payment (teal) and Supplier Payment (indigo):
 * bills grid on the left, a voucher card on the right that stays in view.
 */
export type PayTone = "teal" | "indigo";

export const PAY_TONE = {
  teal: {
    header: "bg-gradient-to-br from-teal-700 to-teal-500",
    ring: "border-teal-600 ring-4 ring-teal-600/15 focus-visible:ring-teal-600/25",
    btnOn: "bg-teal-700 border-teal-700 text-white shadow-sm",
    rowSel: "!bg-teal-50 dark:!bg-teal-950/40 shadow-[inset_3px_0_0_theme(colors.teal.600)]",
    check: "border-teal-600 bg-teal-600",
    payInput: "border-teal-600",
    text: "text-teal-700 dark:text-teal-400",
    chip: "bg-teal-50 border-teal-300 text-teal-800 hover:!bg-teal-100 hover:!border-teal-400 hover:!text-teal-900 hover:[&_svg]:!text-teal-900",
    save: "bg-gradient-to-br from-teal-700 to-teal-500 hover:from-teal-800 hover:to-teal-600 shadow-[0_6px_14px_rgba(15,118,110,0.35)]",
  },
  indigo: {
    header: "bg-gradient-to-br from-indigo-700 to-indigo-500",
    ring: "border-indigo-600 ring-4 ring-indigo-600/15 focus-visible:ring-indigo-600/25",
    btnOn: "bg-indigo-700 border-indigo-700 text-white shadow-sm",
    rowSel: "!bg-indigo-50 dark:!bg-indigo-950/40 shadow-[inset_3px_0_0_theme(colors.indigo.600)]",
    check: "border-indigo-600 bg-indigo-600",
    payInput: "border-indigo-600",
    text: "text-indigo-700 dark:text-indigo-400",
    chip: "bg-indigo-50 border-indigo-300 text-indigo-800 hover:!bg-indigo-100 hover:!border-indigo-400 hover:!text-indigo-900 hover:[&_svg]:!text-indigo-900",
    save: "bg-gradient-to-br from-indigo-700 to-indigo-500 hover:from-indigo-800 hover:to-indigo-600 shadow-[0_6px_14px_rgba(67,56,202,0.35)]",
  },
} as const;

/** Small caps field label used across the voucher card. */
export const payLabelClass = "text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400";

/** Bills grid header row (dark). */
export const payGridHeadRowClass =
  "bg-slate-800 hover:bg-slate-800 border-none [&_th]:h-9 [&_th]:px-2.5 [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wider [&_th]:text-white [&_th]:whitespace-nowrap";

/** Bills grid body cells: grid lines, compact rows. */
export const payGridTableClass =
  "pay-grid [&_td]:px-2.5 [&_td]:py-1.5 [&_td]:border-r [&_td]:border-slate-100 dark:[&_td]:border-slate-800 [&_td:last-child]:border-r-0";

export const payMoneyClass = "tabular-nums";

export function formatPayMoney(n: number): string {
  return Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatPayRupee(n: number): string {
  return `₹${Math.round(Number(n || 0)).toLocaleString("en-IN")}`;
}

/** "paid 5,000" under the bill amount; shown (by CSS) only where the Paid column has no room. */
export function PayPaidSub({ amount }: { amount: number }) {
  if (!(amount > 0)) return null;
  return <div className="pay-sub pay-paid-sub text-slate-500 dark:text-slate-400">paid {formatPayMoney(amount).replace(/\.00$/, "")}</div>;
}

/** Days-pending chip: red 45d+, amber 31–45d, blue 8–30d, grey 0–7d. */
export function PayAgeChip({ days, label }: { days: number | null; label?: string }) {
  if (label) {
    return (
      <span className="pay-age inline-block min-w-[2.6rem] rounded-full bg-emerald-100 px-2 py-0.5 text-center font-extrabold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
        {label}
      </span>
    );
  }
  if (days === null) return <span className="text-muted-foreground">—</span>;
  const tone =
    days > 45
      ? "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300"
      : days > 30
        ? "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
        : days > 7
          ? "bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300"
          : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300";
  return (
    <span className={cn("pay-age inline-block min-w-[2.6rem] rounded-full px-2 py-0.5 text-center font-extrabold tabular-nums", tone)}>
      {days}d
    </span>
  );
}

export function PayAgeLegend() {
  return (
    <div className="pay-legend ml-auto items-center gap-2.5 text-[11px] text-slate-500">
      <span className="flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-sm bg-red-300" />45d+</span>
      <span className="flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-sm bg-amber-300" />31–45d</span>
      <span className="flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-sm bg-sky-300" />8–30d</span>
    </div>
  );
}

/** Tick box of a clickable row. The click bubbles to the row, which does the toggle. */
export function PayRowCheck({ on, tone, green, label }: { on: boolean; tone: PayTone; green?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      className={cn(
        "inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border-[1.5px] border-slate-400 align-middle text-[12px] font-black text-white",
        on && (green ? "border-emerald-600 bg-emerald-600" : PAY_TONE[tone].check),
      )}
    >
      {on ? "✓" : null}
    </button>
  );
}

/** Ctrl+S saves the voucher on screen (not while a window is open over it). */
export function usePaySaveShortcut(formRef: RefObject<HTMLFormElement>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "s") return;
      const form = formRef.current;
      if (!form || form.offsetParent === null) return;
      e.preventDefault();
      if (e.repeat || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      form.querySelector<HTMLButtonElement>('button[type="submit"]:not(:disabled)')?.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [formRef]);
}

/** One-tap payment mode buttons (Cash, UPI, Card, Cheque, …). */
export function PaymentMethodButtons({
  methods,
  value,
  onChange,
  tone,
  label,
}: {
  methods: PaymentMethodOption[];
  value: string;
  onChange: (value: string) => void;
  tone: PayTone;
  label?: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <div className={payLabelClass}>{label ?? "Payment mode"}</div>
      <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Payment mode">
        {methods.map((m) => {
          const Icon = m.icon;
          const on = m.value === value;
          return (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(m.value)}
              title={m.label}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1 text-[11px] font-bold leading-tight transition-colors",
                on
                  ? PAY_TONE[tone].btnOn
                  : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300",
              )}
            >
              {Icon ? <Icon className="h-4 w-4" /> : null}
              <span className="truncate max-w-full">{shortMethodLabel(m)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function shortMethodLabel(m: PaymentMethodOption): string {
  if (m.value === "bank_transfer") return "Bank";
  if (m.label.startsWith("Mix")) return "Mix";
  return m.label;
}

/** Right-hand voucher card: coloured header, fields that scroll, totals + Save always in view. */
export function PayVoucherCard({
  tone,
  title,
  number,
  footer,
  save,
  children,
}: {
  tone: PayTone;
  title: string;
  number?: string | null;
  footer: ReactNode;
  save: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside
      className={cn(
        "pay-card overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950",
      )}
    >
      <div className={cn("flex shrink-0 items-center justify-between gap-2 px-4 py-2 text-white", PAY_TONE[tone].header)}>
        <span className="whitespace-nowrap text-sm font-extrabold">{title}</span>
        {number ? (
          <span className="whitespace-nowrap rounded-md bg-white/20 px-1.5 py-0.5 font-mono text-xs font-bold" data-testid="pay-voucher-number">
            {number}
          </span>
        ) : null}
      </div>
      <div className="pay-card-body flex flex-col gap-2.5 p-3 [&>*]:shrink-0">{children}</div>
      <div className="shrink-0 space-y-2 border-t border-slate-100 p-3 dark:border-slate-800">
        {footer}
        <div className="pay-card-save">{save}</div>
      </div>
    </aside>
  );
}

/** Save button kept in view when the page is one column (phone, or the side menu open on a small screen). */
export function PaySaveBar({ children }: { children: ReactNode }) {
  return (
    <div className="pay-save-bar rounded-t-xl border border-slate-200 bg-white p-2 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] dark:border-slate-800 dark:bg-slate-950">
      {children}
    </div>
  );
}

export type PaySummaryLine = { label: string; value: string; tone?: "green" | "amber" | "muted" };

/** Dark totals box above the Save button. */
export function PaySummaryBox({
  lines,
  totalLabel,
  totalValue,
  footLabel,
  footValue,
}: {
  lines: PaySummaryLine[];
  totalLabel: string;
  totalValue: string;
  footLabel?: string;
  footValue?: string;
}) {
  return (
    <div className="rounded-xl bg-slate-900 px-3 py-2 tabular-nums text-slate-200" data-testid="pay-summary">
      {lines.map((l) => (
        <div
          key={l.label}
          className={cn(
            "flex justify-between py-0.5 text-[12.5px]",
            l.tone === "green" && "text-emerald-300",
            l.tone === "amber" && "text-amber-300",
            l.tone === "muted" && "text-slate-400",
          )}
        >
          <span>{l.label}</span>
          <span>{l.value}</span>
        </div>
      ))}
      <div className="mt-1 flex justify-between border-t border-slate-700 pt-1 text-base font-black text-white">
        <span>{totalLabel}</span>
        <span className="text-teal-300">{totalValue}</span>
      </div>
      {footLabel ? (
        <div className="flex justify-between text-[11.5px] text-slate-400">
          <span>{footLabel}</span>
          <span>{footValue}</span>
        </div>
      ) : null}
    </div>
  );
}

/** Party KPI box (Bills due / Credit notes / Net balance). */
export function PayKpi({
  label,
  value,
  tone,
  title,
  onClick,
  sub,
  testId,
}: {
  label: string;
  value: string;
  tone?: "red" | "green" | "indigo";
  title?: string;
  onClick?: () => void;
  /** Small line under the amount. */
  sub?: string;
  testId?: string;
}) {
  const boxClass = cn(
    "min-w-[5.5rem] rounded-lg border px-2.5 py-1",
    tone === "red"
      ? "border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30"
      : tone === "green"
        ? "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30"
        : tone === "indigo"
          ? "border-indigo-300 bg-indigo-50 dark:border-indigo-800 dark:bg-indigo-950/30"
          : "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900",
  );
  const body = (
    <>
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
        {label}
        {onClick && <span className="ml-1 text-emerald-700 underline dark:text-emerald-400">view</span>}
      </div>
      <div
        className={cn(
          "text-[15px] font-extrabold tabular-nums",
          tone === "red" && "text-red-600",
          tone === "green" && "text-emerald-700",
          tone === "indigo" && "text-indigo-800 dark:text-indigo-300",
        )}
      >
        {value}
      </div>
      {sub && <div className="text-[11px] font-semibold leading-tight text-slate-500 dark:text-slate-400">{sub}</div>}
    </>
  );
  if (onClick) {
    return (
      <button type="button" title={title} onClick={onClick} data-testid={testId} className={cn(boxClass, "text-left hover:border-emerald-500")}>
        {body}
      </button>
    );
  }
  return (
    <div title={title} className={boxClass} data-testid={testId}>
      {body}
    </div>
  );
}

/**
 * Spread an amount over bills oldest first: each bill gets up to its pending, the last one
 * may be part paid. Bills must be given oldest first.
 */
export function allocateOldestFirst<T extends { id: string; pending: number }>(
  bills: T[],
  total: number,
): Record<string, number> {
  const out: Record<string, number> = {};
  let left = Math.round(total);
  for (const b of bills) {
    if (left <= 0) break;
    const pending = Math.round(b.pending);
    if (pending <= 0) continue;
    const take = Math.min(pending, left);
    out[b.id] = take;
    left -= take;
  }
  return out;
}
