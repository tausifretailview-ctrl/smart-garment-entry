import { Building2, Store } from "lucide-react";
import type { MessageAbout, MessageRow } from "@/lib/data/waApp";
import { clock, dayText, dayWord, initials, messageTypeWord, showPhone, whyNotSent } from "@/lib/waApp";
import { rupees } from "@/lib/leadsApp";
import { Ticks } from "./bits";

/** One message in a list: whom, what, when, and WhatsApp's ticks. */
export function MessageLine({
  row,
  about,
  today,
  withDay,
  shop,
  onOpen,
}: {
  row: MessageRow;
  about?: MessageAbout;
  today: string;
  /** Lists that are not grouped by day say the day too. */
  withDay?: boolean;
  /** Named on the line when messages of several shops are in the list. */
  shop?: string;
  onOpen: () => void;
}) {
  const phone = showPhone(row.phone_number);
  const name = about?.name ?? null;
  const day = dayText(new Date(row.created_at));
  const failed = row.shown === "failed";
  const what = [messageTypeWord(row.template_type, row.reference_type), about?.number].filter(Boolean).join(" ");
  const letters = initials(name);
  return (
    <button type="button" className="wa-msg" onClick={onOpen} data-testid="wa-message">
      <span className="wa-ava" style={failed ? { background: "#FDEAE7", color: "#B3261A" } : undefined}>
        {letters || (row.template_type === "owner_day_close" ? <Building2 size={20} /> : phone.replace(/\D/g, "").slice(-2))}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span className="la-one" style={{ flex: 1, fontSize: 17, fontWeight: 650, lineHeight: 1.25 }}>
            {name || phone || "Unknown number"}
          </span>
          <span className="la-muted" style={{ flexShrink: 0, fontSize: 13.5 }}>
            {withDay && day !== today ? dayWord(day, today) : clock(row.created_at)}
          </span>
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 2 }}>
          <Ticks status={row.shown} size={17} />
          <span className="la-one" style={{ flex: 1, fontSize: 15, color: failed ? "#B3261A" : "var(--la-ink-3)" }}>
            {failed ? whyNotSent(row.error_message, row.answer, row.provider).label : what}
          </span>
          {about?.amount ? <span style={{ flexShrink: 0, fontSize: 15, fontWeight: 650 }}>{rupees(about.amount)}</span> : null}
        </span>
        {shop && (
          <span className="wa-shop-line">
            <Store size={14} aria-hidden="true" />
            <span className="la-one">{shop}</span>
          </span>
        )}
      </span>
    </button>
  );
}
