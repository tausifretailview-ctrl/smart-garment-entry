import type { ReactNode, SVGProps } from "react";
import { ArrowLeft, Flame, Snowflake, SunMedium, X } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { dayAfter, FOLLOW_DAYS, FOLLOW_TIMES, showTime, showWhen, type LeadDue } from "@/lib/leadsApp";
import type { LeadTemperature } from "@/lib/data/leads";

/** Small drawn parts of the Leads app; the look is in leadsApp.css. */

export function WaIcon({ size = 22, ...rest }: { size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...rest}>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.435 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}

/** The app's icon: a target with the hit in apricot. */
export function LeadsMark({ size = 112 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 112 112" role="img" aria-label="Leads app">
      <rect width="112" height="112" rx="32" fill="#6B2FD6" />
      <circle cx="56" cy="56" r="33" fill="none" stroke="#FFFFFF" strokeWidth="7" />
      <circle cx="56" cy="56" r="12" fill="#FFB95E" />
      <path d="M66 46 L88 24" stroke="#FFB95E" strokeWidth="8" strokeLinecap="round" />
    </svg>
  );
}

/** Thin target rings behind the dark tops. */
export function Rings({ size = 420, className, style }: { size?: number; className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 420 420"
      fill="none"
      stroke="#FFFFFF"
      strokeOpacity="0.11"
      aria-hidden="true"
      className={cn("la-rings", className)}
      style={style}
    >
      {[78, 112, 150, 192].map((r) => (
        <circle key={r} cx="210" cy="210" r={r} />
      ))}
    </svg>
  );
}

// ── Hot / Warm / Cold ──────────────────────────────────────────────────────────────────────

const TEMP = {
  hot: { label: "Hot", bg: "#FDEAE7", fg: "#B3261A", Icon: Flame },
  warm: { label: "Warm", bg: "#FFF0D9", fg: "#8A4B00", Icon: SunMedium },
  cold: { label: "Cold", bg: "#E6F0FC", fg: "#1C579F", Icon: Snowflake },
} as const;
const NO_TEMP = { bg: "#ECE7F2", fg: "#5E5570" };
export const tempColors = (t: LeadTemperature | null) => (t ? TEMP[t] : NO_TEMP);

export function TempIcon({ temp, size = 15 }: { temp: LeadTemperature | null; size?: number }) {
  if (!temp) return null;
  const { Icon, fg, label } = TEMP[temp];
  return <Icon size={size} color={fg} aria-label={label} />;
}

export function TempBadge({ temp }: { temp: LeadTemperature | null }) {
  if (!temp) return null;
  const { Icon, bg, fg, label } = TEMP[temp];
  return (
    <span className="la-temp" style={{ background: bg, color: fg }}>
      <Icon size={15} />
      {label}
    </span>
  );
}

export function TempPicker({ value, onPick }: { value: LeadTemperature | null; onPick: (t: LeadTemperature) => void }) {
  return (
    <div className="la-grid-3" role="group" aria-label="How ready to buy?">
      {(Object.keys(TEMP) as LeadTemperature[]).map((t) => {
        const { Icon, bg, fg, label } = TEMP[t];
        const on = value === t;
        return (
          <button
            key={t}
            type="button"
            className="la-chip"
            aria-pressed={on}
            onClick={() => onPick(t)}
            style={{ height: 50, fontSize: 16, background: on ? bg : "#fff", color: on ? fg : "var(--la-ink-3)", borderColor: on ? fg : "var(--la-field)" }}
          >
            <Icon size={18} />
            {label}
          </button>
        );
      })}
    </div>
  );
}

// ── Small controls ─────────────────────────────────────────────────────────────────────────

export function Chip({ on, onClick, children, color }: { on: boolean; onClick: () => void; children: ReactNode; color?: string }) {
  return (
    <button
      type="button"
      className="la-chip"
      aria-pressed={on}
      onClick={onClick}
      style={color ? ({ "--la-on": color } as React.CSSProperties) : undefined}
    >
      {children}
    </button>
  );
}

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="la-switch" onClick={() => onChange(!on)} />;
}

export const DUE_COLOR: Record<LeadDue["tone"], string> = {
  late: "#B3261A",
  today: "#5A22BF",
  later: "#5E5570",
  won: "#0B6B3A",
  lost: "#5E5570",
  none: "#5E5570",
};

export function BackBar({ title, sub, onBack, children }: { title: string; sub?: string; onBack: () => void; children?: ReactNode }) {
  return (
    <header className="la-bar">
      <button type="button" className="la-backbtn" aria-label="Back" onClick={onBack}>
        <ArrowLeft size={22} />
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1 className="la-one">{title}</h1>
        {sub && (
          <div className="la-one la-muted" style={{ fontSize: 14.5 }}>
            {sub}
          </div>
        )}
      </div>
      {children}
    </header>
  );
}

/** A sheet from the bottom. Back (phone key or gesture) closes it. */
export function LaSheet({
  title,
  sub,
  onClose,
  footer,
  children,
  testId,
  className,
}: {
  title: string;
  /** Said to screen readers with the title. */
  sub?: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
  testId?: string;
  /** Colours of another app built on these parts (WhatsApp phone app: "wa-app"). */
  className?: string;
}) {
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="bottom"
        className={cn("leads-app la-sheet [&>button]:hidden", className)}
        data-testid={testId}
        // No field takes the focus by itself: the keyboard would cover half the sheet.
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="la-sheet-head">
          <SheetTitle asChild>
            <h2>{title}</h2>
          </SheetTitle>
          <SheetDescription className="sr-only">{sub || title}</SheetDescription>
          <span
            role="button"
            tabIndex={0}
            className="la-mini"
            aria-label="Close"
            onClick={onClose}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onClose()}
          >
            <X size={23} />
          </span>
        </div>
        <div className="la-sheet-body">{children}</div>
        {footer && <div className="la-foot">{footer}</div>}
      </SheetContent>
    </Sheet>
  );
}

// ── Next follow-up ─────────────────────────────────────────────────────────────────────────

/** Day and time buttons, with "Other" for any other date or time. */
export function NextFollowUp({
  today,
  date,
  time,
  onChange,
}: {
  today: string;
  date: string;
  time: string;
  onChange: (date: string, time: string) => void;
}) {
  const dayOn = FOLLOW_DAYS.some((d) => dayAfter(today, d.days) === date);
  const timeOn = FOLLOW_TIMES.some((t) => t === time);
  return (
    <div>
      <div className="la-grid-4" role="group" aria-label="Day">
        {FOLLOW_DAYS.map((d) => (
          <Chip key={d.days} on={dayAfter(today, d.days) === date} onClick={() => onChange(dayAfter(today, d.days), time)}>
            {d.label}
          </Chip>
        ))}
      </div>
      <div className="la-grid-4" role="group" aria-label="Time" style={{ marginTop: 8 }}>
        {FOLLOW_TIMES.map((t) => (
          <Chip key={t} on={t === time} onClick={() => onChange(date, t)}>
            {showTime(t)}
          </Chip>
        ))}
      </div>
      <div className="la-grid-2" style={{ marginTop: 8 }}>
        <input
          type="date"
          aria-label="Other date"
          className="la-field no-uppercase"
          style={{ height: 46, fontSize: 16, borderColor: dayOn ? undefined : "var(--la-violet)" }}
          min={today}
          value={date}
          onChange={(e) => e.target.value && onChange(e.target.value, time)}
        />
        <input
          type="time"
          aria-label="Other time"
          className="la-field no-uppercase"
          style={{ height: 46, fontSize: 16, borderColor: timeOn ? undefined : "var(--la-violet)" }}
          value={time}
          onChange={(e) => e.target.value && onChange(date, e.target.value)}
        />
      </div>
      <div className="la-muted" style={{ marginTop: 7, fontSize: 14.5 }}>
        Phone rings {showWhen(date, time, today)}
      </div>
    </div>
  );
}

export function Empty({ title, text, children }: { title?: string; text: string; children?: ReactNode }) {
  return (
    <div className="la-empty">
      {title && <div style={{ fontSize: 21, fontWeight: 700 }}>{title}</div>}
      <div className="la-muted" style={{ marginTop: title ? 6 : 0 }}>
        {text}
      </div>
      {children}
    </div>
  );
}
