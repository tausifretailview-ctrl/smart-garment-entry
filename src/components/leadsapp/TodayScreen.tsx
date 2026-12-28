import { useEffect, useState } from "react";
import { format } from "date-fns";
import { Bell, Check, ChevronDown, Clock, Flame, Phone, PhoneForwarded, Settings2, UserRound } from "lucide-react";
import { leadDue, leadInitials, localMonth, rupees, shortRupees, todayLists } from "@/lib/leadsApp";
import type { Lead } from "@/lib/data/leads";
import { DUE_COLOR, Empty, Rings, TempBadge, WaIcon } from "./bits";
import { useLeadsApp } from "./LeadsAppContext";

/** "Everyone" or one staff member, for the owner and staff who see all leads. */
export function PersonPick({ dark }: { dark?: boolean }) {
  const { seesAll, person, setPerson, staffList, leads } = useLeadsApp();
  if (!seesAll) return null;
  const used = new Set(leads.map((l) => l.assigned_employee_id));
  const list = staffList.filter((s) => used.has(s.id) || s.id === person);
  if (list.length === 0) return null;
  const name = person ? staffList.find((s) => s.id === person)?.employee_name ?? "Staff" : "Everyone";
  return (
    <label className={`la-pick${dark ? " la-pick-dark" : ""}`}>
      <UserRound size={17} />
      <span className="la-one">{name}</span>
      <ChevronDown size={16} />
      <select aria-label="Whose leads" value={person} onChange={(e) => setPerson(e.target.value)}>
        <option value="">Everyone</option>
        {list.map((s) => (
          <option key={s.id} value={s.id}>
            {s.employee_name}
          </option>
        ))}
      </select>
    </label>
  );
}

function DueCard({ lead }: { lead: Lead }) {
  const { today, go, call, openSheet, seesAll, person, staffName } = useLeadsApp();
  const due = leadDue(lead, today);
  return (
    <article className="la-card" data-testid="leads-due-card">
      <button type="button" className="la-plain la-card-tap" style={{ padding: "14px 16px 12px" }} onClick={() => go(`lead/${lead.id}`)}>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="la-one" style={{ flex: 1, fontSize: 19, lineHeight: 1.2, fontWeight: 700 }}>
            {lead.name}
          </span>
          <TempBadge temp={lead.temperature} />
        </span>
        {lead.requirement && (
          <span className="la-muted la-two" style={{ marginTop: 3, fontSize: 15.5, lineHeight: 1.32 }}>
            {lead.requirement}
          </span>
        )}
        <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 8, fontSize: 15.5 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, color: DUE_COLOR[due.tone] }}>
            <Clock size={16} />
            {due.text}
          </span>
          {lead.expected_value ? <span style={{ fontWeight: 700, fontSize: 17 }}>{rupees(lead.expected_value)}</span> : null}
        </span>
        {seesAll && !person && (
          <span className="la-muted la-one" style={{ display: "block", marginTop: 4, fontSize: 14.5 }}>
            {staffName(lead.assigned_employee_id)}
          </span>
        )}
      </button>
      <div className="la-card-3">
        <button type="button" className="la-cb" style={{ color: "var(--la-violet-deep)" }} onClick={() => call(lead)}>
          <Phone size={19} />
          Call
        </button>
        <button type="button" className="la-cb" style={{ color: "var(--la-green-ink)" }} onClick={() => openSheet({ kind: "wa", leadId: lead.id })}>
          <WaIcon size={19} />
          WhatsApp
        </button>
        <button type="button" className="la-cb" style={{ color: "#3B3149" }} onClick={() => openSheet({ kind: "follow", leadId: lead.id })}>
          <Check size={19} />
          Done
        </button>
      </div>
    </article>
  );
}

const RING = 2 * Math.PI * 44;

export function TodayScreen({ alerts }: { alerts: number }) {
  const app = useLeadsApp();
  const { shown, today, now, doneToday, go, openSheet, shopName, shopLogo, loading } = app;
  const [logoFailed, setLogoFailed] = useState(false);
  useEffect(() => setLogoFailed(false), [shopLogo]);
  const { late, today: dueToday } = todayLists(shown, today);
  const left = late.length + dueToday.length;
  const total = left + doneToday;
  const open = shown.filter((l) => l.status === "open");
  const month = today.slice(0, 7);
  const wonThisMonth = shown.filter((l) => l.status === "confirmed" && localMonth(l.closed_at) === month).length;

  return (
    <main className="la-scroll" style={{ paddingBottom: 24 }} data-testid="leads-today">
      <header className="la-top" style={{ paddingBottom: 74 }}>
        <Rings style={{ right: -134, top: -54 }} />
        <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 12 }}>
          <button type="button" className="la-plain" style={{ display: "flex", flex: 1, minWidth: 0, alignItems: "center", gap: 12 }} onClick={() => openSheet({ kind: "shops" })}>
            <span className="la-logo">
              {shopLogo && !logoFailed ? <img src={shopLogo} alt="" onError={() => setLogoFailed(true)} /> : leadInitials(shopName)}
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="la-one" style={{ display: "block", fontWeight: 700, fontSize: 18, lineHeight: 1.2 }}>
                {shopName}
              </span>
              <span style={{ display: "block", fontSize: 14, color: "#CFC3E0" }}>{format(now, "EEEE, d MMMM")}</span>
            </span>
          </button>
          <button type="button" className="la-hbtn" aria-label={alerts ? `Alerts, ${alerts} new` : "Alerts"} onClick={() => go("alerts")}>
            <Bell size={22} />
            {alerts > 0 && <span className="la-dot-count">{alerts}</span>}
          </button>
          <button type="button" className="la-hbtn" aria-label="Settings" onClick={() => go("settings")}>
            <Settings2 size={22} />
          </button>
        </div>
        <div style={{ position: "relative", display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginTop: 20 }}>
          <div>
            <h1 style={{ margin: 0, display: "flex", alignItems: "center", gap: 12, fontWeight: 700 }}>
              <span style={{ fontSize: 76, lineHeight: 0.86, letterSpacing: "-0.03em" }}>{left}</span>
              <span style={{ fontSize: 20, lineHeight: 1.15, maxWidth: 110, fontWeight: 600 }}>{left === 1 ? "follow-up left" : "follow-ups left"}</span>
            </h1>
            <div style={{ marginTop: 10, fontSize: 15, color: "#CFC3E0" }}>
              {late.length} late, {dueToday.length} for today
            </div>
            {left > 0 && (
              <button type="button" className="la-start" onClick={() => go(`lead/${(late[0] ?? dueToday[0]).id}`)}>
                <PhoneForwarded size={20} />
                Start calling
              </button>
            )}
          </div>
          <div style={{ position: "relative", width: 112, height: 112, margin: "0 -2px 6px 0" }}>
            <svg width="112" height="112" viewBox="0 0 112 112" fill="none" role="img" aria-label="Follow-ups done today" style={{ display: "block", transform: "rotate(-90deg)" }}>
              <circle cx="56" cy="56" r="44" stroke="#FFFFFF" strokeOpacity="0.16" strokeWidth="10" />
              {doneToday > 0 && (
                <circle cx="56" cy="56" r="44" stroke="#FFB95E" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(RING * doneToday) / total} ${RING}`} />
              )}
            </svg>
            <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
              <span style={{ fontSize: 26, fontWeight: 700, lineHeight: 1 }}>
                {doneToday}/{total}
              </span>
              <span style={{ fontSize: 13, color: "#CFC3E0" }}>done</span>
            </div>
          </div>
        </div>
      </header>

      <div className="la-stats">
        <button type="button" className="la-stat" onClick={() => go("leads?show=hot")}>
          <b style={{ color: "var(--la-red)" }}>
            <Flame size={20} />
            {open.filter((l) => l.temperature === "hot").length}
          </b>
          <span>Hot leads</span>
        </button>
        <button type="button" className="la-stat" onClick={() => go("leads?view=board")}>
          <b>{shortRupees(open.reduce((a, l) => a + (l.expected_value ?? 0), 0))}</b>
          <span>Open value</span>
        </button>
        <button type="button" className="la-stat" onClick={() => go("leads?show=confirmed")}>
          <b style={{ color: "var(--la-green-ink)" }}>{wonThisMonth}</b>
          <span>Confirmed</span>
        </button>
      </div>

      <div style={{ display: "flex", padding: "14px 16px 0" }}>
        <PersonPick />
      </div>

      {left === 0 && !loading && (
        <Empty
          title={app.leads.length === 0 ? "No leads yet" : doneToday > 0 ? "Today’s follow-ups are done" : "Nothing to follow up today"}
          text={app.leads.length === 0 ? "Tap + to add the first customer who asked for something." : "Tomorrow’s list comes at 10 AM."}
        />
      )}
      {late.length > 0 && (
        <>
          <h2 className="la-h2" style={{ color: "var(--la-red)" }}>
            Late
          </h2>
          <div className="la-stack">
            {late.map((l) => (
              <DueCard key={l.id} lead={l} />
            ))}
          </div>
        </>
      )}
      {dueToday.length > 0 && (
        <>
          <h2 className="la-h2">Today</h2>
          <div className="la-stack">
            {dueToday.map((l) => (
              <DueCard key={l.id} lead={l} />
            ))}
          </div>
        </>
      )}
    </main>
  );
}
