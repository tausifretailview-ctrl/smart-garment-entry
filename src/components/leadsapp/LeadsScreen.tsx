import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowRight, Columns3, List, Phone, Search } from "lucide-react";
import { leadStageLabel, type Lead } from "@/lib/data/leads";
import { moveLeadStage } from "@/lib/data/leadsApp";
import {
  LEAD_FILTERS,
  leadDue,
  leadInitials,
  localMonth,
  matchesFilter,
  rupees,
  searchLeads,
  shortRupees,
  sortLeadsForList,
  STAGE_BY_INDEX,
  stageIndex,
  type LeadFilter,
} from "@/lib/leadsApp";
import { Chip, DUE_COLOR, Empty, tempColors, TempBadge, TempIcon, WaIcon } from "./bits";
import { useLeadsApp } from "./LeadsAppContext";
import { PersonPick } from "./TodayScreen";

/** Rows drawn at once; "Show more" adds as many again. */
const PAGE = 60;

export function LeadRow({ lead }: { lead: Lead }) {
  const { today, go, call, openSheet, seesAll, person, staffName } = useLeadsApp();
  const due = leadDue(lead, today);
  const c = tempColors(lead.temperature);
  return (
    <article className="la-row" data-testid="leads-row">
      <button type="button" className="la-plain la-row-tap" style={{ flex: 1, minWidth: 0, display: "flex", gap: 11, padding: "13px 2px 13px 11px" }} onClick={() => go(`lead/${lead.id}`)}>
        <span className="la-ava" style={{ background: c.bg, color: c.fg }}>
          {leadInitials(lead.name)}
        </span>
        <span style={{ flex: 1, minWidth: 0, display: "block" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span className="la-one" style={{ fontSize: 17, fontWeight: 650 }}>
              {lead.name}
            </span>
            <TempIcon temp={lead.temperature} />
          </span>
          <span className="la-one la-muted" style={{ display: "block", marginTop: 2, fontSize: 14.5 }}>
            {lead.requirement || lead.city || "No details"}
          </span>
          <span style={{ display: "flex", flexWrap: "wrap", columnGap: 10, marginTop: 5, fontSize: 14, fontWeight: 650 }}>
            <span style={{ color: DUE_COLOR[due.tone] }}>{lead.status === "hold" ? `Hold, ${due.text}` : due.text}</span>
            {lead.expected_value ? <span>{rupees(lead.expected_value)}</span> : null}
            {seesAll && !person && lead.assigned_employee_id ? <span className="la-muted">{staffName(lead.assigned_employee_id)}</span> : null}
          </span>
        </span>
      </button>
      <button type="button" className="la-icon-tap" aria-label={`WhatsApp ${lead.name}`} style={{ color: "var(--la-green)" }} onClick={() => openSheet({ kind: "wa", leadId: lead.id })}>
        <WaIcon size={22} />
      </button>
      <button type="button" className="la-icon-tap" aria-label={`Call ${lead.name}`} style={{ color: "var(--la-violet-ink)", marginRight: 2 }} onClick={() => call(lead)}>
        <Phone size={21} />
      </button>
    </article>
  );
}

const COLUMNS = [
  { title: "New", bar: "#B9A9D6" },
  { title: "Talking", bar: "#8E63E0" },
  { title: "Quotation sent", bar: "#6B2FD6" },
  { title: "Confirmed", bar: "#0F7A44" },
] as const;

function BoardCard({ lead, column }: { lead: Lead; column: number }) {
  const { orgId, today, go, openSheet, patchLead, refresh, say } = useLeadsApp();
  const [saving, setSaving] = useState(false);
  const due = leadDue(lead, today);
  const move = async () => {
    // The deal itself is closed with its reason, order and customer (the Close window).
    if (column === 2) {
      openSheet({ kind: "close", leadId: lead.id, result: "confirmed" });
      return;
    }
    const stage = STAGE_BY_INDEX[column + 1];
    setSaving(true);
    try {
      patchLead(lead.id, { stage });
      await moveLeadStage(orgId, lead, stage);
      say(`${lead.name} moved to ${leadStageLabel(stage)}`);
    } catch (e) {
      say(e instanceof Error ? e.message : "Not saved");
    } finally {
      setSaving(false);
      refresh();
    }
  };
  return (
    <article className="la-boardcard">
      <button type="button" className="la-plain la-card-tap" style={{ padding: "12px 14px 10px" }} onClick={() => go(`lead/${lead.id}`)}>
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span className="la-one" style={{ flex: 1, fontSize: 16.5, fontWeight: 650 }}>
            {lead.name}
          </span>
          <TempBadge temp={lead.temperature} />
        </span>
        {lead.requirement && (
          <span className="la-muted la-two" style={{ marginTop: 3, fontSize: 14.5, lineHeight: 1.3 }}>
            {lead.requirement}
          </span>
        )}
        <span style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 8, fontSize: 14.5, fontWeight: 650 }}>
          <span>{lead.expected_value ? rupees(lead.expected_value) : ""}</span>
          <span style={{ color: DUE_COLOR[due.tone] }}>{due.text}</span>
        </span>
      </button>
      {column < 3 && (
        <button type="button" className="la-plain la-move" disabled={saving} onClick={() => void move()}>
          Move to {COLUMNS[column + 1].title}
          <ArrowRight size={17} />
        </button>
      )}
    </article>
  );
}

/** All leads: a list with filters, or the board by stage. */
export function LeadsScreen() {
  const { shown, today, loading } = useLeadsApp();
  const [params, setParams] = useSearchParams();
  const board = params.get("view") === "board";
  const wanted = params.get("show") as LeadFilter | null;
  const filter: LeadFilter = LEAD_FILTERS.some((f) => f.id === wanted) ? wanted! : "all";
  const [query, setQuery] = useState("");
  const [max, setMax] = useState(PAGE);
  // The filter is part of the address, so Back from a lead comes to the same list.
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setMax(PAGE);
  };

  const found = useMemo(() => searchLeads(shown, query), [shown, query]);
  const rows = useMemo(() => sortLeadsForList(found.filter((l) => matchesFilter(l, filter, today))), [found, filter, today]);
  const month = today.slice(0, 7);
  const columns = useMemo(
    () =>
      COLUMNS.map((c, i) => {
        const cards = sortLeadsForList(
          shown.filter((l) => stageIndex(l) === i && (l.status === "open" || (l.status === "confirmed" && localMonth(l.closed_at) === month))),
        );
        return { ...c, cards, sum: cards.reduce((a, l) => a + (l.expected_value ?? 0), 0) };
      }),
    [shown, month],
  );

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="leads-list">
      <header style={{ flexShrink: 0, padding: "calc(env(safe-area-inset-top, 0px) + 18px) 16px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h1 className="la-h1" style={{ flex: 1 }}>
            Leads <span style={{ color: "var(--la-ink-3)", fontWeight: 500 }}>{shown.length}</span>
          </h1>
          <PersonPick />
          <div className="la-seg">
            <button type="button" aria-label="List" aria-pressed={!board} onClick={() => set("view", "")}>
              <List size={20} />
            </button>
            <button type="button" aria-label="Board" aria-pressed={board} onClick={() => set("view", "board")}>
              <Columns3 size={20} />
            </button>
          </div>
        </div>
      </header>
      {board ? (
        <main className="la-board">
          {columns.map((k, i) => (
            <section key={k.title} className="la-column">
              <div style={{ height: 5, flexShrink: 0, background: k.bar }} />
              <div style={{ display: "flex", alignItems: "baseline", gap: 8, padding: "12px 14px 8px" }}>
                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{k.title}</h2>
                <span className="la-muted" style={{ fontSize: 15 }}>
                  {k.cards.length}
                </span>
                <span style={{ marginLeft: "auto", fontWeight: 650, fontSize: 15 }}>{shortRupees(k.sum)}</span>
              </div>
              <div className="la-column-list">
                {k.cards.slice(0, max).map((l) => (
                  <BoardCard key={l.id} lead={l} column={i} />
                ))}
                {k.cards.length > max && (
                  <button type="button" className="la-ghost" onClick={() => setMax(max + PAGE)}>
                    Show more
                  </button>
                )}
                {i === 3 && (
                  <div className="la-muted" style={{ padding: "0 4px", fontSize: 14 }}>
                    Confirmed this month
                  </div>
                )}
              </div>
            </section>
          ))}
        </main>
      ) : (
        <>
          <div style={{ flexShrink: 0, padding: "14px 16px 0" }}>
            <label className="la-search">
              <Search size={20} />
              <input
                type="search"
                className="no-uppercase"
                aria-label="Search leads"
                placeholder="Name, mobile, city or item"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setMax(PAGE);
                }}
              />
            </label>
          </div>
          <div className="la-side-scroll" style={{ flexShrink: 0, padding: "12px 16px" }}>
            {LEAD_FILTERS.map((f) => (
              <Chip key={f.id} on={filter === f.id} onClick={() => set("show", f.id === "all" ? "" : f.id)}>
                {f.label}
                <span style={{ opacity: 0.8, fontWeight: 500 }}>{found.filter((l) => matchesFilter(l, f.id, today)).length}</span>
              </Chip>
            ))}
          </div>
          <main className="la-scroll la-rows">
            {rows.length === 0 && !loading && <Empty text={shown.length === 0 ? "No leads yet. Tap + to add one." : "No lead here. Change the search or the filter."} />}
            {rows.slice(0, max).map((l) => (
              <LeadRow key={l.id} lead={l} />
            ))}
            {rows.length > max && (
              <button type="button" className="la-ghost" style={{ height: 50 }} onClick={() => setMax(max + PAGE)}>
                Show more ({rows.length - max} left)
              </button>
            )}
          </main>
        </>
      )}
    </div>
  );
}
