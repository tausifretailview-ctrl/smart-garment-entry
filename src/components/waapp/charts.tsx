import { useState } from "react";
import { format, parseISO } from "date-fns";
import { dayWord, num, percent, type Column } from "@/lib/waApp";

const OUT = "#22A86B";
const FAILED = "#C2281B";
const HEIGHT = 148;

const columnName = (c: Column, today: string) =>
  c.from === c.to ? dayWord(c.from, today) : `${format(parseISO(c.from), "d MMM")} to ${format(parseISO(c.to), "d MMM")}`;

/**
 * Messages per day (or week) as thin columns. A tap picks a column and says its numbers in the
 * line above (`total`, or a hint, until then); "Show numbers" gives them all as a table.
 */
export function MessageColumns({ columns, today, total }: { columns: Column[]; today: string; total?: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const top = Math.max(1, ...columns.map((c) => c.out + c.failed));
  const chosen = columns.find((c) => c.key === picked) ?? null;
  const anyFailed = columns.some((c) => c.failed > 0);
  const best = columns.reduce((a, c) => (c.out > a.out ? c : a), columns[0]);
  const px = (n: number) => (n > 0 ? Math.max(3, Math.round((n / top) * (HEIGHT - 22))) : 0);
  // Names under the columns: every one for a week, else about five of them.
  const step = columns.length <= 8 ? 1 : Math.ceil(columns.length / 5);
  const named = (i: number) => (columns.length - 1 - i) % step === 0;
  return (
    <div>
      <div style={{ minHeight: total ? 44 : 30, display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 10, marginBottom: 10 }} aria-live="polite">
        <div>
          {(chosen || total) && <span style={{ marginRight: 8, fontSize: 25, fontWeight: 750, lineHeight: 1.1 }}>{chosen ? num(chosen.out) : total}</span>}
          <span className="la-muted" style={{ fontSize: 15 }}>
            {chosen ? columnName(chosen, today) : total ? "went out" : "Tap a column for its numbers"}
          </span>
        </div>
        {chosen && (
          <span style={{ fontSize: 14.5, fontWeight: 650, color: chosen.failed ? "#B3261A" : "var(--la-ink-3)" }}>{chosen.failed ? `${num(chosen.failed)} not sent` : "All sent"}</span>
        )}
      </div>
      <div className="wa-cols" data-picked={chosen ? "" : undefined} role="group" aria-label="Messages by day">
        {columns.map((c) => (
          <button
            key={c.key}
            type="button"
            className="wa-col"
            aria-pressed={picked === c.key}
            aria-label={`${columnName(c, today)}: ${num(c.out)} went out, ${num(c.failed)} not sent`}
            onClick={() => setPicked((p) => (p === c.key ? null : c.key))}
          >
            {!chosen && best && c.key === best.key && c.out > 0 && <span style={{ fontSize: 13, fontWeight: 700, lineHeight: "18px", whiteSpace: "nowrap" }}>{num(c.out)}</span>}
            {c.failed > 0 && <i className="wa-bad" style={{ height: px(c.failed), borderRadius: "4px 4px 0 0" }} />}
            {c.out > 0 && <i style={{ height: px(c.out), background: OUT }} />}
          </button>
        ))}
      </div>
      {columns.length <= 8 ? (
        <div className="wa-axis" aria-hidden="true">
          {columns.map((c) => (
            <span key={c.key}>{c.to === today && c.from === c.to ? "Today" : format(parseISO(c.from), "EEE")}</span>
          ))}
        </div>
      ) : (
        <div className="wa-axis wa-axis-days" aria-hidden="true">
          {columns.map(
            (c, i) =>
              named(i) && (
                // Under its column; the last one ends with the chart instead of running out of the card.
                <span key={c.key} style={i === columns.length - 1 ? { right: 0 } : { left: `${((i + 0.5) / columns.length) * 100}%`, transform: "translateX(-50%)" }}>
                  {i === columns.length - 1 && c.to === today && c.from === c.to ? "Today" : format(parseISO(c.from), "d MMM")}
                </span>
              ),
          )}
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 8, minHeight: 30 }}>
        <div className="wa-legend">
          {anyFailed && (
            <>
              <span>
                <i style={{ background: OUT }} />
                Went out
              </span>
              <span>
                <i style={{ background: FAILED }} />
                Not sent
              </span>
            </>
          )}
        </div>
        <button type="button" className="la-plain" style={{ minHeight: 30, fontSize: 14.5, fontWeight: 650, color: "var(--la-violet-ink)" }} aria-expanded={table} onClick={() => setTable((v) => !v)}>
          {table ? "Hide numbers" : "Show numbers"}
        </button>
      </div>
      {table && (
        <table className="la-table" style={{ marginTop: 6 }}>
          <thead>
            <tr>
              <th scope="col">{columns[0] && columns[0].from !== columns[0].to ? "Week" : "Day"}</th>
              <th scope="col">Went out</th>
              <th scope="col">Not sent</th>
            </tr>
          </thead>
          <tbody>
            {[...columns].reverse().map((c) => (
              <tr key={c.key}>
                <th scope="row">{columnName(c, today)}</th>
                <td>{num(c.out)}</td>
                <td style={{ color: c.failed ? "#B3261A" : undefined }}>{num(c.failed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const R = 44;
const ROUND = 2 * Math.PI * R;

/** Share of a whole as a ring, for the dark tops. */
export function Ring({ part, whole, label }: { part: number; whole: number; label: string }) {
  const p = percent(part, whole);
  return (
    <div style={{ position: "relative", width: 112, height: 112, flexShrink: 0 }}>
      <svg width="112" height="112" viewBox="0 0 112 112" fill="none" role="img" aria-label={whole > 0 ? `${p}% ${label}` : `No messages ${label} yet`} style={{ display: "block", transform: "rotate(-90deg)" }}>
        <circle cx="56" cy="56" r={R} stroke="#FFFFFF" strokeOpacity="0.17" strokeWidth="10" />
        {p > 0 && <circle cx="56" cy="56" r={R} stroke="#25D366" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(ROUND * Math.min(p, 99.9)) / 100} ${ROUND}`} />}
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <span style={{ fontSize: 27, fontWeight: 700, lineHeight: 1 }}>{whole > 0 ? `${p}%` : "–"}</span>
        <span style={{ marginTop: 2, fontSize: 13, color: "var(--wa-on-night)" }}>{label}</span>
      </div>
    </div>
  );
}
