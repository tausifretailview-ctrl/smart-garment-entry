import { useState, type ReactNode } from "react";
import { Check, CheckCheck, ChevronRight, CircleAlert, Clock3, FileText, RotateCw, Video } from "lucide-react";
import { LaSheet } from "@/components/leadsapp/bits";
import { cn } from "@/lib/utils";
import { statusWord, textParts } from "@/lib/waApp";

/** Drawn parts of the WhatsApp phone app; the look is in waApp.css (and the Leads app's CSS). */

/** The app's own sign: a chat bubble with two ticks (not WhatsApp's logo). */
export function MessagesMark({ size = 112 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 112 112" role="img" aria-label="Ezzy Messages">
      <rect width="112" height="112" rx="32" fill="#25D366" />
      <path
        d="M33 25h46a12 12 0 0 1 12 12v29a12 12 0 0 1-12 12H51L36.4 90.6A2.6 2.6 0 0 1 32 88.7V78a12 12 0 0 1-11-12V37a12 12 0 0 1 12-12z"
        fill="#FFFFFF"
      />
      <path d="M34.5 52l9 9 17.5-19M52.5 59.5l1.7 1.5 17.5-19" fill="none" stroke="#075E54" strokeWidth="6.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Thin chat bubbles behind the dark tops. */
export function Bubbles({ size = 420, className, style }: { size?: number; className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 420 420"
      fill="none"
      stroke="#FFFFFF"
      strokeOpacity="0.12"
      aria-hidden="true"
      className={cn("la-rings", className)}
      style={style}
    >
      {[0, 1, 2, 3].map((i) => {
        const p = i * 34;
        const w = 372 - p * 2;
        const h = 268 - p * 1.5;
        const r = 58 - i * 9;
        const x = 24 + p;
        const y = 40 + p * 0.75;
        const tail = 54 - i * 8;
        return (
          <path
            key={i}
            d={`M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1-${r} ${r}h-${w - 2 * r - tail}l-${tail} ${tail * 0.86}v-${tail * 0.86}a${r} ${r} 0 0 1-${r}-${r}v-${h - 2 * r}a${r} ${r} 0 0 1 ${r}-${r}z`}
          />
        );
      })}
    </svg>
  );
}

/** One, two or two blue ticks, as in WhatsApp; a clock while it waits, a red mark when it did not go. */
export function Ticks({ status, size = 18 }: { status: string; size?: number }) {
  const label = statusWord(status);
  switch (status) {
    case "read":
      return <CheckCheck size={size} color="#1C9BD1" aria-label={label} />;
    case "delivered":
      return <CheckCheck size={size} color="#667781" aria-label={label} />;
    case "sent":
      return <Check size={size} color="#667781" aria-label={label} />;
    case "failed":
      return <CircleAlert size={size} color="#B3261A" aria-label={label} />;
    case "retried":
      return <RotateCw size={size - 2} color="#667781" aria-label={label} />;
    default:
      return <Clock3 size={size - 2} color="#667781" aria-label={label} />;
  }
}

/** Message text with WhatsApp's *bold*, _italic_ and ~strike~ drawn as such. */
export function WaText({ text }: { text: string }) {
  return (
    <>
      {textParts(text).map((p, i) =>
        p.mark === "b" ? <strong key={i}>{p.text}</strong> : p.mark === "i" ? <em key={i}>{p.text}</em> : p.mark === "s" ? <s key={i}>{p.text}</s> : <span key={i}>{p.text}</span>,
      )}
    </>
  );
}

/** The poster, video or PDF above a message's text. */
export function MediaPart({ url, type, name }: { url: string | null; type: string | null; name?: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!url) return null;
  if (type?.startsWith("image/") && !failed) {
    return <img src={url} alt="" onError={() => setFailed(true)} style={{ display: "block", width: "100%", maxHeight: 260, objectFit: "cover", borderRadius: 10, marginBottom: 6 }} />;
  }
  const video = type?.startsWith("video/");
  return (
    <span className="wa-file">
      {video ? <Video size={20} /> : <FileText size={20} />}
      <span className="la-one" style={{ flex: 1 }}>
        {name || (video ? "Video" : type?.includes("pdf") ? "PDF" : "Photo")}
      </span>
    </span>
  );
}

/** A tappable line that says what needs the owner. */
export function Note({
  icon,
  title,
  sub,
  tone,
  onClick,
  children,
  testId,
}: {
  icon: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  tone?: "bad" | "warn";
  onClick?: () => void;
  children?: ReactNode;
  testId?: string;
}) {
  const inside = (
    <>
      <span className="wa-note-icon">{icon}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="wa-note-title">{title}</span>
        {sub && <span className="wa-note-sub">{sub}</span>}
      </span>
      {children ?? (onClick ? <ChevronRight size={20} color="#667781" /> : null)}
    </>
  );
  const className = cn("wa-note", tone === "bad" && "wa-tone-bad", tone === "warn" && "wa-tone-warn");
  return onClick ? (
    <button type="button" className={className} onClick={onClick} data-testid={testId}>
      {inside}
    </button>
  ) : (
    <div className={className} data-testid={testId}>
      {inside}
    </div>
  );
}

/** Bottom sheet in this app's colours. */
export function WaSheet(props: Omit<React.ComponentProps<typeof LaSheet>, "className">) {
  return <LaSheet {...props} className="wa-app" />;
}

/** "Are you sure": one red (or green) button and Cancel. */
export function ConfirmSheet({
  title,
  text,
  action,
  danger,
  busy,
  onYes,
  onClose,
}: {
  title: string;
  text: ReactNode;
  action: string;
  danger?: boolean;
  busy?: boolean;
  onYes: () => void;
  onClose: () => void;
}) {
  return (
    <WaSheet
      title={title}
      onClose={onClose}
      testId="wa-confirm"
      footer={
        <>
          <button type="button" className="la-cta-2" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="la-cta la-grow" style={danger ? { background: "#B3261A" } : undefined} disabled={busy} onClick={onYes}>
            {busy && <RotateCw size={19} className="la-spin" />}
            {action}
          </button>
        </>
      }
    >
      <div className="la-muted" style={{ fontSize: 16.5, lineHeight: 1.45, paddingBottom: 6 }}>
        {text}
      </div>
    </WaSheet>
  );
}

/** Part of a whole as a thin bar with its name and number. */
export function ShareRow({ label, value, share, color = "#22A86B", onClick }: { label: string; value: ReactNode; share: number; color?: string; onClick?: () => void }) {
  const row = (
    <>
      <span className="la-one">{label}</span>
      <span className="la-track">
        <span style={{ width: `${share > 0 ? Math.max(2.5, Math.min(100, share)) : 0}%`, background: color }} />
      </span>
      <span>{value}</span>
    </>
  );
  return onClick ? (
    <button type="button" className="la-plain la-bar-row" style={{ width: "100%", minHeight: 30 }} onClick={onClick}>
      {row}
    </button>
  ) : (
    <div className="la-bar-row">{row}</div>
  );
}

export const Loading = ({ text = "Loading" }: { text?: string }) => (
  <div className="la-muted" role="status" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, padding: "34px 20px" }}>
    <RotateCw size={19} className="la-spin" />
    {text}
  </div>
);

export const Retry = ({ text, onRetry }: { text: string; onRetry: () => void }) => (
  <div className="la-empty">
    <div className="la-muted">{text}</div>
    <button type="button" className="la-ghost" style={{ marginTop: 14 }} onClick={onRetry}>
      Try again
    </button>
  </div>
);

