import { useMemo, useState, type ReactNode } from "react";
import { format, parseISO } from "date-fns";
import {
  BellRing,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  LogOut,
  MessageSquareText,
  Phone,
  ReceiptIndianRupee,
  RotateCcw,
  SlidersHorizontal,
  Store,
  UserPlus,
} from "lucide-react";
import { PhoneCatalogueBody } from "@/components/catalogue/PhoneCatalogueBody";
import { isLeadActive, type Lead } from "@/lib/data/leads";
import { noteWhatsApp, saveLeadMessages } from "@/lib/data/leadsApp";
import {
  calendarDays,
  DEFAULT_MESSAGES,
  leadInitials,
  leadMessage,
  leadsReport,
  MESSAGE_KINDS,
  MESSAGE_LANGS,
  MESSAGE_WORDS,
  monthName,
  nextMonth,
  rupees,
  shortRupees,
  showDay,
  showTime,
  todayLists,
  type MessageKind,
  type MessageLang,
} from "@/lib/leadsApp";
import { askExactAlarm, type LeadReminderPrefs } from "@/lib/leadReminders";
import { shopDisplayName } from "@/lib/shopShortName";
import type { useLeadsAppShops } from "@/hooks/useLeadsAppShops";
import { mobileDigits } from "@/utils/mobileNumberValidation";
import { BackBar, Chip, Empty, LaSheet, Toggle } from "./bits";
import { useLeadsApp } from "./LeadsAppContext";
import { LeadsInstallCard } from "./LeadsInstallCard";
import { LeadRow } from "./LeadsScreen";
import { PersonPick } from "./TodayScreen";
import type { LeadAlerts } from "./useLeadAlerts";

// ── Calendar ───────────────────────────────────────────────────────────────────────────────

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function CalendarScreen() {
  const { shown, today, go, call } = useLeadsApp();
  const [picked, setPicked] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const byDay = useMemo(() => {
    const m = new Map<string, Lead[]>();
    for (const l of shown) if (isLeadActive(l.status) && l.follow_up_date) m.set(l.follow_up_date, [...(m.get(l.follow_up_date) ?? []), l]);
    for (const list of m.values()) list.sort((a, b) => (a.follow_up_time ?? "99").localeCompare(b.follow_up_time ?? "99") || a.name.localeCompare(b.name));
    return m;
  }, [shown]);
  const rows = byDay.get(picked) ?? [];
  const move = (by: number) => {
    const m = nextMonth(month, by);
    setMonth(m);
    setPicked(m === today.slice(0, 7) ? today : `${m}-01`);
  };
  return (
    <main className="la-scroll" style={{ padding: "calc(env(safe-area-inset-top, 0px) + 18px) 16px 24px" }} data-testid="leads-calendar">
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <h1 className="la-h1" style={{ flex: 1 }}>
          Calendar
        </h1>
        <PersonPick />
      </div>
      <section style={{ marginTop: 14, padding: "14px 10px 10px", background: "#fff", border: "1px solid var(--la-line)", borderRadius: 22 }}>
        <div style={{ display: "flex", alignItems: "center", padding: "0 4px 6px" }}>
          <button type="button" className="la-mini" aria-label="Last month" onClick={() => move(-1)}>
            <ChevronLeft size={20} />
          </button>
          <div style={{ flex: 1, textAlign: "center", fontSize: 18, fontWeight: 700 }}>{monthName(month)}</div>
          <button type="button" className="la-mini" aria-label="Next month" onClick={() => move(1)}>
            <ChevronRight size={20} />
          </button>
        </div>
        <div className="la-week" style={{ fontSize: 13.5, color: "var(--la-ink-3)" }}>
          {WEEK.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="la-week" style={{ gap: 2, marginTop: 4 }}>
          {calendarDays(month).map((d) => {
            const count = byDay.get(d)?.length ?? 0;
            const on = d === picked;
            return (
              <button
                key={d}
                type="button"
                className="la-day"
                aria-pressed={on}
                aria-label={`${format(parseISO(d), "d MMMM")}${count ? `, ${count} ${count === 1 ? "follow-up" : "follow-ups"}` : ""}`}
                onClick={() => setPicked(d)}
                style={{
                  background: on ? "#6B2FD6" : "transparent",
                  color: on ? "#fff" : d.slice(0, 7) === month ? "#1C1326" : "#857C95",
                  fontWeight: d === today ? 800 : 500,
                }}
              >
                <span style={{ lineHeight: 1.1 }}>{Number(d.slice(8))}</span>
                <span style={{ height: 13, fontSize: 12, lineHeight: "13px", fontWeight: 700, color: on ? "#FFB95E" : d < today ? "#B3261A" : "#5A22BF" }}>{count || ""}</span>
              </button>
            );
          })}
        </div>
      </section>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", padding: "20px 4px 10px" }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>
          {picked === today ? "Today" : format(parseISO(picked), "EEEE")}, {format(parseISO(picked), "d MMM")}
        </h2>
        <span className="la-muted" style={{ fontSize: 15 }}>
          {rows.length} {rows.length === 1 ? "follow-up" : "follow-ups"}
        </span>
      </div>
      {rows.length === 0 && <Empty text="Nothing to follow up on this day." />}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {rows.map((l) => (
          <article key={l.id} className="la-row">
            <button type="button" className="la-plain la-row-tap" style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12, padding: "12px 4px 12px 14px" }} onClick={() => go(`lead/${l.id}`)}>
              <span style={{ width: 66, flexShrink: 0, fontSize: 15, fontWeight: 700, color: picked < today ? "#B3261A" : "#5A22BF" }}>{showTime(l.follow_up_time) || "Any time"}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="la-one" style={{ display: "block", fontSize: 17, fontWeight: 650 }}>
                  {l.name}
                </span>
                <span className="la-one la-muted" style={{ display: "block", fontSize: 14.5 }}>
                  {l.requirement || (l.expected_value ? rupees(l.expected_value) : l.city) || "No details"}
                </span>
              </span>
            </button>
            <button type="button" className="la-icon-tap" aria-label={`Call ${l.name}`} style={{ color: "var(--la-violet-ink)", marginRight: 4 }} onClick={() => call(l)}>
              <Phone size={21} />
            </button>
          </article>
        ))}
      </div>
    </main>
  );
}

// ── Reports ────────────────────────────────────────────────────────────────────────────────

function BarRow({ label, value, children }: { label: string; value: ReactNode; children: ReactNode }) {
  return (
    <div className="la-bar-row">
      <span style={{ overflowWrap: "anywhere", lineHeight: 1.2 }}>{label}</span>
      <span className="la-track">{children}</span>
      <span>{value}</span>
    </div>
  );
}

export function ReportsScreen() {
  const { leads, shown, today, seesAll, staffName } = useLeadsApp();
  const [month, setMonth] = useState(today.slice(0, 7));
  const first = useMemo(() => leads.reduce((m, l) => (l.lead_date < m ? l.lead_date : m), today).slice(0, 7), [leads, today]);
  const months = useMemo(() => {
    const out: string[] = [];
    for (let m = today.slice(0, 7); m >= first && out.length < 24; m = nextMonth(m, -1)) out.push(m);
    return out;
  }, [first, today]);
  const r = useMemo(() => leadsReport(shown, month, today, staffName), [shown, month, today, staffName]);
  const top = Math.max(1, ...r.sources.map((s) => s.all));
  const width = (n: number, of: number) => `${n > 0 ? Math.max(3, (n / of) * 100) : 0}%`;
  const all = r.funnel[0].count;
  return (
    <main className="la-scroll" style={{ padding: "calc(env(safe-area-inset-top, 0px) + 18px) 0 24px" }} data-testid="leads-reports">
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 16px" }}>
        <h1 className="la-h1" style={{ flex: 1 }}>
          Reports
        </h1>
        <PersonPick />
        <label className="la-pick" style={{ maxWidth: 140 }}>
          <span className="la-one">{format(parseISO(`${month}-01`), month.slice(0, 4) === today.slice(0, 4) ? "MMM" : "MMM yyyy")}</span>
          <ChevronDown size={16} />
          <select aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthName(m)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <section style={{ margin: "14px 16px 0", padding: 18, background: "#24103A", color: "#fff", borderRadius: 24, display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, color: "#CFC3E0" }}>Confirmed{month === today.slice(0, 7) ? " this month" : ""}</div>
          <div style={{ fontSize: r.wonValue >= 1e6 ? 34 : 42, lineHeight: 1.05, fontWeight: 750 }}>{r.wonValue >= 1e7 ? shortRupees(r.wonValue) : rupees(r.wonValue)}</div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div style={{ fontSize: 26, lineHeight: 1.1, fontWeight: 700, color: "#FFB95E" }}>{r.wonPercent}%</div>
          <div style={{ fontSize: 14, color: "#CFC3E0" }}>
            {r.won} of {r.closed} closed leads
          </div>
        </div>
      </section>
      {all === 0 ? (
        <div style={{ padding: "14px 16px 0" }}>
          <Empty text="No lead came in this month." />
        </div>
      ) : (
        <>
          <section className="la-panel">
            <h2>From lead to deal</h2>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {r.funnel.map((f, i) => (
                <BarRow key={f.label} label={f.label} value={f.count}>
                  <span style={{ width: width(f.count, all), background: i === 3 ? "#0F7A44" : "#6B2FD6" }} />
                </BarRow>
              ))}
            </div>
          </section>
          <section className="la-panel">
            <h2>Where good leads come from</h2>
            <div className="la-muted" style={{ display: "flex", gap: 16, margin: "-6px 0 12px", fontSize: 14 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 12, height: 12, borderRadius: 4, background: "#D6C6F5" }} />
                All leads
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 12, height: 12, borderRadius: 4, background: "#5A22BF" }} />
                Confirmed
              </span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {r.sources.map((s) => (
                <BarRow key={s.label} label={s.label} value={`${s.won} of ${s.all}`}>
                  <span style={{ width: width(s.all, top), background: "#D6C6F5" }} />
                  {s.won > 0 && <span style={{ width: width(s.won, top), background: "#5A22BF" }} />}
                </BarRow>
              ))}
            </div>
          </section>
        </>
      )}
      {seesAll && r.staff.length > 0 && (
        <section className="la-panel" style={{ paddingBottom: 6 }}>
          <h2>Staff</h2>
          <table className="la-table">
            <thead>
              <tr>
                <th scope="col" style={{ width: "34%" }}>
                  Name
                </th>
                <th scope="col">Leads</th>
                <th scope="col">Late now</th>
                <th scope="col">Confirmed</th>
              </tr>
            </thead>
            <tbody>
              {r.staff.map((p) => (
                <tr key={p.id ?? "none"}>
                  <th scope="row" style={{ fontWeight: 650, overflowWrap: "anywhere" }}>
                    {p.name}
                  </th>
                  <td>{p.leads}</td>
                  <td style={{ fontWeight: 650, color: p.late ? "#B3261A" : undefined }}>{p.late}</td>
                  <td style={{ fontWeight: 650 }}>{p.won}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {r.lost.length > 0 && (
        <section className="la-panel">
          <h2 style={{ marginBottom: 8 }}>Why leads were cancelled</h2>
          {r.lost.map((x) => (
            <div key={x.reason} className="la-sum" style={{ fontSize: 16 }}>
              <span>{x.reason}</span>
              <span style={{ fontWeight: 650 }}>{x.count}</span>
            </div>
          ))}
        </section>
      )}
    </main>
  );
}

// ── Reminders and settings ─────────────────────────────────────────────────────────────────

const SWITCHES: { id: keyof LeadReminderPrefs; title: string; sub: string }[] = [
  { id: "ring", title: "Ring at follow-up time", sub: "Also when the app is closed" },
  { id: "morning", title: "Morning list", sub: "Every day at 10 AM" },
  { id: "late", title: "Late follow-ups", sub: "Ring again at 6 PM" },
  { id: "given", title: "New lead given to me", sub: "When the owner gives a lead" },
];

/** Asks for the phone's permission to ring; nothing when it is already given. */
export function AllowAlerts({ alerts }: { alerts: LeadAlerts }) {
  const { say } = useLeadsApp();
  if (alerts.allowed === "granted" && alerts.exact) return null;
  const denied = alerts.allowed === "denied";
  const card = (title: string, text: string, button: string | null, onTap?: () => void) => (
    <section className="la-panel" style={{ display: "flex", alignItems: "center", gap: 12, background: "#FFF0D9", borderColor: "transparent" }}>
      <BellRing size={24} color="#8A4B00" />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 17 }}>{title}</div>
        <div style={{ fontSize: 14.5, color: "#4A4159" }}>{text}</div>
      </div>
      {button && (
        <button type="button" className="la-ghost" style={{ background: "#fff" }} onClick={onTap}>
          {button}
        </button>
      )}
    </section>
  );
  if (alerts.allowed === "unsupported") return card("Alerts show only while the app is open", "Use the Leads Android app so the phone rings when it is closed.", null);
  if (denied) return card("Phone alerts are off", "Turn on notifications for this app in the phone's settings.", null);
  if (alerts.allowed === "prompt") {
    return card("Let the phone ring", "For follow-ups at their time.", "Allow", () => {
      void alerts.allow().then((p) => say(p === "granted" ? "Phone alerts are on" : "Alerts are still off"));
    });
  }
  return card("Ring exactly on time", "Allow alarms, or the phone may ring some minutes late.", "Allow", () => void askExactAlarm().then(alerts.recheck));
}

export function SettingsScreen({ alerts, onLogout }: { alerts: LeadAlerts; onLogout: () => void }) {
  const { back, go, isOwner, openSheet, staff } = useLeadsApp();
  return (
    <>
      <BackBar title="Reminders and settings" sub={staff?.employeeName || undefined} onBack={() => back("")} />
      <main className="la-scroll" style={{ padding: "4px 0 24px" }} data-testid="leads-settings">
        <AllowAlerts alerts={alerts} />
        <section className="la-panel" style={{ padding: "4px 16px" }}>
          {SWITCHES.map((s) => (
            <div key={s.id} className="la-set">
              <div style={{ flex: 1 }}>
                <div className="la-set-title">{s.title}</div>
                <div className="la-set-sub">{s.sub}</div>
              </div>
              <Toggle on={alerts.prefs[s.id]} onChange={(on) => alerts.setPrefs({ ...alerts.prefs, [s.id]: on })} label={s.title} />
            </div>
          ))}
        </section>
        {isOwner && (
          <div className="la-muted" style={{ padding: "8px 20px 0", fontSize: 14.5 }}>
            Your phone rings for leads not given to staff. A lead given to staff rings on their phone.
          </div>
        )}
        <section className="la-panel" style={{ padding: "0 16px" }}>
          <button type="button" className="la-line-btn" onClick={() => go("messages")}>
            <MessageSquareText size={21} />
            <span style={{ flex: 1 }}>Ready WhatsApp messages</span>
            <ChevronRight size={19} />
          </button>
          <button type="button" className="la-line-btn" onClick={() => go("quotations")}>
            <ReceiptIndianRupee size={21} />
            <span style={{ flex: 1 }}>All quotations</span>
            <ChevronRight size={19} />
          </button>
          <button type="button" className="la-line-btn" onClick={() => openSheet({ kind: "shops" })}>
            <Store size={21} />
            <span style={{ flex: 1 }}>Change shop</span>
            <ChevronRight size={19} />
          </button>
          <button type="button" className="la-line-btn" style={{ color: "#B3261A" }} onClick={onLogout}>
            <LogOut size={21} />
            <span style={{ flex: 1 }}>Log out</span>
          </button>
        </section>
        <div style={{ margin: "14px 16px 0" }}>
          <LeadsInstallCard />
        </div>
      </main>
    </>
  );
}

/** The shop's ready messages. The owner changes them for everyone; staff can read them. */
export function MessagesScreen() {
  const { orgId, messages, isOwner, shopName, staff, back, say, refresh } = useLeadsApp();
  const [kind, setKind] = useState<MessageKind>("hello");
  const [lang, setLang] = useState<MessageLang>("en");
  const [changed, setChanged] = useState<typeof messages>({});
  const [saving, setSaving] = useState(false);
  const saved = messages[kind]?.[lang] ?? DEFAULT_MESSAGES[kind][lang];
  const text = changed[kind]?.[lang] ?? saved;
  const isReady = text === DEFAULT_MESSAGES[kind][lang];
  const dirty = Object.keys(changed).length > 0;
  const write = (t: string) => setChanged((c) => ({ ...c, [kind]: { ...c[kind], [lang]: t } }));
  const save = async () => {
    setSaving(true);
    try {
      const all = { ...messages };
      for (const k of Object.keys(changed) as MessageKind[]) all[k] = { ...all[k], ...changed[k] };
      await saveLeadMessages(orgId, all);
      setChanged({});
      refresh();
      say("Messages saved for all staff");
    } catch (e) {
      say(e instanceof Error ? e.message : "Not saved");
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <BackBar title="Ready messages" sub={isOwner ? "Used by all staff" : "The owner can change these"} onBack={() => back("settings")} />
      <main className="la-scroll" style={{ padding: "14px 16px 24px" }}>
        <div className="la-side-scroll" style={{ margin: "0 -16px", padding: "0 16px" }}>
          {MESSAGE_KINDS.map((k) => (
            <Chip key={k.id} on={kind === k.id} onClick={() => setKind(k.id)}>
              {k.label}
            </Chip>
          ))}
        </div>
        <div className="la-grid-3" style={{ marginTop: 12 }}>
          {MESSAGE_LANGS.map((l) => (
            <Chip key={l.id} on={lang === l.id} onClick={() => setLang(l.id)}>
              {l.label}
            </Chip>
          ))}
        </div>
        <textarea aria-label="Message" rows={6} readOnly={!isOwner} className="la-field no-uppercase" style={{ height: "auto", marginTop: 14 }} value={text} onChange={(e) => write(e.target.value)} />
        {isOwner && (
          <>
            <div className="la-label">Tap to add a word that fills itself</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {MESSAGE_WORDS.map((w) => (
                <Chip key={w} on={false} onClick={() => write(`${text.trimEnd()} ${w}`)}>
                  {w.slice(1, -1)}
                </Chip>
              ))}
            </div>
          </>
        )}
        <div className="la-label">The customer gets</div>
        <div style={{ padding: 14, borderRadius: 20, background: "#E9E2D8" }}>
          <div style={{ borderRadius: "4px 16px 16px 16px", background: "#fff", padding: "10px 12px", whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
            {leadMessage(
              kind,
              lang,
              { name: "Meena Patil", items: "Kids frocks, 40 pcs", staff: staff?.employeeName || "Aisha", shop: shopName, quotation: "QT/26-27/42", amount: 45600, validTill: "2027-01-04" },
              { [kind]: { [lang]: text } },
            )}
          </div>
        </div>
        {isOwner && !isReady && (
          <button type="button" className="la-ghost" style={{ marginTop: 14 }} onClick={() => write(DEFAULT_MESSAGES[kind][lang])}>
            <RotateCcw size={18} />
            Use the first text again
          </button>
        )}
      </main>
      {isOwner && (
        <div className="la-foot la-foot-up">
          <button type="button" className="la-cta la-grow" disabled={!dirty || saving} onClick={() => void save()}>
            {saving && <Loader2 size={20} className="la-spin" />}
            Save messages
          </button>
        </div>
      )}
    </>
  );
}

/** The bell: new leads given to me, and what is late. */
export function AlertsScreen({ alerts }: { alerts: LeadAlerts }) {
  const { leads, shown, today, back } = useLeadsApp();
  const fresh = alerts.fresh.map((id) => leads.find((l) => l.id === id)).filter((l): l is Lead => !!l);
  const late = todayLists(shown, today).late;
  return (
    <>
      <BackBar title="Alerts" onBack={() => back("")} />
      <main className="la-scroll" style={{ paddingBottom: 24 }}>
        <AllowAlerts alerts={alerts} />
        {fresh.length > 0 && (
          <>
            <h2 className="la-h2">New leads given to you</h2>
            <div className="la-rows" style={{ paddingBottom: 0 }}>
              {fresh.map((l) => (
                <LeadRow key={l.id} lead={l} />
              ))}
            </div>
          </>
        )}
        {late.length > 0 && (
          <>
            <h2 className="la-h2" style={{ color: "var(--la-red)" }}>
              Late follow-ups
            </h2>
            <div className="la-rows" style={{ paddingBottom: 0 }}>
              {late.map((l) => (
                <LeadRow key={l.id} lead={l} />
              ))}
            </div>
          </>
        )}
        {fresh.length === 0 && late.length === 0 && (
          <div style={{ padding: 16 }}>
            <Empty title="Nothing new" text="New leads given to you and late follow-ups show here." />
          </div>
        )}
      </main>
    </>
  );
}

/** The card that comes on top at the follow-up time, or when a lead is given. */
export function RingCard({ alerts }: { alerts: LeadAlerts }) {
  const { go, call, openSheet } = useLeadsApp();
  const c = alerts.card;
  if (!c) return null;
  const close = alerts.closeCard;
  const act = (label: string, color: string, onTap: () => void) => (
    <button type="button" className="la-cb" style={{ color }} onClick={() => (close(), onTap())}>
      {label}
    </button>
  );
  return (
    <div className="la-ring-banner" role="alert" data-testid="lead-ring">
      <button
        type="button"
        className="la-plain"
        style={{ display: "flex", width: "100%", alignItems: "center", gap: 12, padding: "14px 16px 12px" }}
        onClick={() => {
          close();
          go(c.kind === "given" && c.more > 0 ? "alerts" : `lead/${c.lead.id}`);
        }}
      >
        <span style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 14, background: "#6B2FD6", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
          {c.kind === "given" ? <UserPlus size={22} /> : <BellRing size={22} />}
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="la-one" style={{ display: "block", fontSize: 18, fontWeight: 700 }}>
            {c.title}
          </span>
          <span className="la-two" style={{ fontSize: 15, color: "#4A4159" }}>
            {c.body}
            {c.more > 0 ? ` and ${c.more} more` : ""}
          </span>
        </span>
      </button>
      <div className="la-card-3">
        {act("Call", "#4A1C9E", () => call(c.lead))}
        {act("WhatsApp", "#0B6B3A", () => openSheet({ kind: "wa", leadId: c.lead.id }))}
        {c.kind === "due" ? act("After 1 hour", "#3B3149", () => void alerts.later(c.lead)) : act("Close", "#3B3149", () => undefined)}
      </div>
    </div>
  );
}

// ── Catalogue for the lead ─────────────────────────────────────────────────────────────────

export function CatalogueScreen({ lead }: { lead: Lead }) {
  const { orgId, staff, back, refresh } = useLeadsApp();
  const [optionsOpen, setOptionsOpen] = useState(false);
  return (
    <>
      <BackBar title="Catalogue" sub={`Photos and prices for ${lead.name}`} onBack={() => back(`lead/${lead.id}`)}>
        <button type="button" className="la-ghost" onClick={() => setOptionsOpen(true)}>
          <SlidersHorizontal size={18} />
          Options
        </button>
      </BackBar>
      <main className="la-scroll" data-testid="lead-catalogue">
        <PhoneCatalogueBody
          optionsOpen={optionsOpen}
          onOptionsOpenChange={setOptionsOpen}
          customerPhone={mobileDigits(lead.mobile)}
          onShared={(count) => {
            void noteWhatsApp(orgId, lead.id, `Catalogue sent, ${count} ${count === 1 ? "product" : "products"}`, staff?.employeeName ?? null)
              .then(refresh)
              .catch(() => undefined);
          }}
          sendBarStyle={{ bottom: 0, paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 12px)" }}
        />
      </main>
    </>
  );
}

// ── Change shop ────────────────────────────────────────────────────────────────────────────

export function ShopsSheet({ shops }: { shops: ReturnType<typeof useLeadsAppShops> }) {
  const { orgId, shopName, closeSheet } = useLeadsApp();
  const list = shops.shops.length > 0 ? shops.shops : [{ id: orgId, slug: "", name: shopName }];
  return (
    <LaSheet title="Change shop" onClose={closeSheet} testId="leads-shops">
      <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingBottom: 12 }}>
        {[...list]
          .sort((a, b) => Number(b.id === orgId) - Number(a.id === orgId))
          .map((s) => {
            const name = s.id === orgId ? shopName : shopDisplayName(s, s.slug);
            const here = s.id === orgId;
            return (
              <button
                key={s.id}
                type="button"
                className="la-plain"
                aria-current={here ? "true" : undefined}
                onClick={() => {
                  closeSheet();
                  // After the sheet took its step off the Back list.
                  if (!here) setTimeout(() => shops.openShop(s.id), 90);
                }}
                style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 64, padding: "8px 14px", borderRadius: 18, border: `1.5px solid ${here ? "#6B2FD6" : "#DAD3E4"}`, background: here ? "#F0E9FD" : "#fff" }}
              >
                <span className="la-ava" style={{ background: here ? "#6B2FD6" : "#ECE7F2", color: here ? "#fff" : "#5E5570" }}>
                  {leadInitials(name)}
                </span>
                <span style={{ flex: 1, fontSize: 17, fontWeight: 650 }}>{name}</span>
                {here ? <Check size={21} color="#5A22BF" /> : <ChevronRight size={19} />}
              </button>
            );
          })}
        {shops.otherShops.map((s) => (
          <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 60, padding: "8px 14px", borderRadius: 18, background: "#F5F3F8", color: "#5E5570" }}>
            <Lock size={19} />
            <span style={{ flex: 1 }}>
              <span style={{ display: "block", fontSize: 16.5, fontWeight: 600 }}>{shopDisplayName(s, s.slug)}</span>
              <span style={{ display: "block", fontSize: 14 }}>Leads app is not on for you here</span>
            </span>
          </div>
        ))}
        {shops.shops.length <= 1 && shops.otherShops.length === 0 && (
          <div className="la-muted" style={{ fontSize: 15 }}>
            This login has one shop. The owner can give the Leads app in another shop from Employee Master.
          </div>
        )}
      </div>
    </LaSheet>
  );
}
