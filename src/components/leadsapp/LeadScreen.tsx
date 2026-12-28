import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  ArrowLeft,
  BellRing,
  Check,
  ChevronRight,
  Images,
  Loader2,
  MessageSquarePlus,
  Pencil,
  Phone,
  PhoneMissed,
  ReceiptIndianRupee,
  UserPlus,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { isLeadActive, leadSourceLabel, leadStageLabel, type Lead } from "@/lib/data/leads";
import { fetchLeadHistory, fetchLeadQuotations, moveLeadStage, type LeadHistoryRow, type LeadQuotation } from "@/lib/data/leadsApp";
import { leadDue, outcomeLabel, rupees, shortQuoteNumber, showMobile, STAGE_BY_INDEX, STAGE_STEPS, stageIndex } from "@/lib/leadsApp";
import { DUE_COLOR, Empty, Rings, TempBadge, WaIcon } from "./bits";
import { useLeadsApp } from "./LeadsAppContext";

export const leadHistoryKey = (leadId: string) => ["leads-app", "history", leadId] as const;
export const leadQuotationsKey = (leadId: string) => ["leads-app", "quotations", leadId] as const;

export function useLeadQuotations(leadId: string | undefined) {
  const { orgId } = useLeadsApp();
  return useQuery({
    queryKey: leadQuotationsKey(leadId ?? ""),
    enabled: !!leadId,
    // The kept copy on the phone can be older than a quotation just saved: always ask again.
    staleTime: 0,
    queryFn: () => fetchLeadQuotations(orgId, leadId),
  });
}

const QUOTE_STATUS: Record<string, string> = {
  draft: "Not sent yet",
  sent: "Sent",
  confirmed: "Confirmed",
  hold: "Hold",
  cancelled: "Cancelled",
  expired: "Expired",
};
export const quoteStatusLabel = (s: string) => QUOTE_STATUS[s] ?? s;

type Look = { bg: string; fg: string; icon: ReactNode; what: string; text: string };
const CALL = { bg: "#F0E9FD", fg: "#5A22BF" };
const GREEN = { bg: "#E2F5EA", fg: "#0B6B3A" };
const RED = { bg: "#FDEAE7", fg: "#B3261A" };
const AMBER = { bg: "#FFF0D9", fg: "#8A4B00" };

/** One line of the history: what happened, and what was said. */
function lookOf(r: LeadHistoryRow): Look {
  switch (r.kind) {
    case "whatsapp":
      return { ...GREEN, icon: <WaIcon size={17} />, what: "WhatsApp", text: r.note };
    case "quotation":
      return { ...AMBER, icon: <ReceiptIndianRupee size={17} />, what: "Quotation sent", text: r.note };
    case "closed":
      if (r.outcome === "confirmed") return { ...GREEN, icon: <Check size={17} />, what: "Confirmed", text: r.note };
      return r.outcome === "hold"
        ? { ...AMBER, icon: <BellRing size={17} />, what: "On hold", text: r.note }
        : { ...RED, icon: <X size={17} />, what: "Cancelled", text: r.note };
    case "call": {
      const label = outcomeLabel(r.outcome) ?? "Called";
      const text = r.note === label ? "" : r.note.startsWith(`${label}: `) ? r.note.slice(label.length + 2) : r.note;
      const missed = r.outcome === "no_answer";
      return { ...(missed ? RED : CALL), icon: missed ? <PhoneMissed size={17} /> : <Phone size={17} />, what: label, text };
    }
    default:
      return { ...CALL, icon: <MessageSquarePlus size={17} />, what: "Follow-up", text: r.note };
  }
}

function HistoryLine({ look, when }: { look: Look; when: string }) {
  return (
    <div style={{ display: "flex", gap: 12 }}>
      <span style={{ width: 36, height: 36, borderRadius: 12, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: look.bg, color: look.fg }}>
        {look.icon}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <span style={{ fontWeight: 650 }}>{look.what}</span>
          <span className="la-muted" style={{ fontSize: 13.5, whiteSpace: "nowrap" }}>
            {when}
          </span>
        </div>
        {look.text && <div style={{ fontSize: 15, color: "var(--la-ink-2)", overflowWrap: "anywhere", whiteSpace: "pre-line" }}>{look.text}</div>}
      </div>
    </div>
  );
}

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : format(d, "d MMM, h:mm a");
};

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div className="la-muted" style={{ fontSize: 14 }}>
        {label}
      </div>
      <div style={{ fontSize: 17, fontWeight: 600, overflowWrap: "anywhere" }}>{value}</div>
    </div>
  );
}

export function QuotationLine({ q, onOpen, name }: { q: LeadQuotation; onOpen: () => void; name?: string }) {
  return (
    <button type="button" className="la-line-btn" style={{ padding: "8px 0" }} onClick={onOpen}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="la-one" style={{ display: "block" }}>
          {name ?? shortQuoteNumber(q.quotation_number)}
        </span>
        <span className="la-one la-muted" style={{ display: "block", fontSize: 14.5, fontWeight: 500 }}>
          {[name ? shortQuoteNumber(q.quotation_number) : null, format(new Date(q.quotation_date), "d MMM"), quoteStatusLabel(q.status)].filter(Boolean).join(", ")}
        </span>
      </span>
      <span style={{ fontWeight: 700 }}>{rupees(q.net_amount)}</span>
      <ChevronRight size={19} color="#5E5570" />
    </button>
  );
}

export function LeadScreen({ lead }: { lead: Lead | undefined }) {
  const app = useLeadsApp();
  const { orgId, today, userId, back, go, openSheet, call, say, patchLead, refresh, staffName, loading } = app;
  const history = useQuery({
    queryKey: leadHistoryKey(lead?.id ?? ""),
    enabled: !!lead,
    staleTime: 10_000,
    queryFn: () => fetchLeadHistory(lead!.id),
  });
  const quotations = useLeadQuotations(lead?.id);

  if (!lead) {
    return (
      <main className="la-scroll">
        <header className="la-top">
          <button type="button" className="la-hbtn" aria-label="Back" onClick={() => back("leads")}>
            <ArrowLeft size={22} />
          </button>
        </header>
        {loading ? <Empty text="Opening the lead" /> : <Empty title="Lead not found" text="It was given to another staff member, or deleted." />}
      </main>
    );
  }

  const active = isLeadActive(lead.status);
  const due = leadDue(lead, today);
  const step = stageIndex(lead);
  const draft = quotations.data?.find((q) => q.status === "draft");

  const pickStep = async (i: number) => {
    if (i === step && active) return;
    if (i === 3) {
      if (lead.status !== "confirmed") openSheet({ kind: "close", leadId: lead.id, result: "confirmed" });
      return;
    }
    const stage = STAGE_BY_INDEX[i];
    const before: Partial<Lead> = { stage: lead.stage, status: lead.status, status_reason: lead.status_reason };
    patchLead(lead.id, active ? { stage } : { stage, status: "open", status_reason: null });
    try {
      await moveLeadStage(orgId, lead, stage);
      say(active ? `Moved to ${leadStageLabel(stage)}` : "Lead is open again. Set the next follow-up.");
    } catch (e) {
      patchLead(lead.id, before);
      say(e instanceof Error ? e.message : "Not saved");
    }
    refresh();
  };

  return (
    <>
      <main className="la-scroll" style={{ paddingBottom: 20 }} data-testid="lead-screen">
        <header className="la-top" style={{ paddingLeft: 16, paddingRight: 16, paddingTop: "calc(env(safe-area-inset-top, 0px) + 14px)" }}>
          <Rings style={{ right: -170, top: -190 }} />
          <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <button type="button" className="la-hbtn" aria-label="Back" onClick={() => back("")}>
              <ArrowLeft size={22} />
            </button>
            <button type="button" className="la-hbtn" aria-label="Edit lead" onClick={() => openSheet({ kind: "form", leadId: lead.id })}>
              <Pencil size={20} />
            </button>
          </div>
          <div style={{ position: "relative", padding: "14px 4px 0" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <h1 style={{ margin: 0, fontSize: lead.name.length > 20 ? 23 : 29, lineHeight: 1.15, fontWeight: 700, overflowWrap: "anywhere" }}>{lead.name}</h1>
              <TempBadge temp={lead.temperature} />
            </div>
            {lead.requirement && <div style={{ marginTop: 5, fontSize: 16.5, lineHeight: 1.32, color: "#DDD3EA", overflowWrap: "anywhere" }}>{lead.requirement}</div>}
            {lead.expected_value ? <div style={{ marginTop: 6, fontSize: 24, fontWeight: 700 }}>{rupees(lead.expected_value)}</div> : null}
          </div>
          <div className="la-grid-4" style={{ position: "relative", marginTop: 16 }}>
            <button type="button" className="la-act" style={{ background: "#FFB95E", color: "#24103A" }} onClick={() => call(lead)}>
              <Phone size={22} />
              Call
            </button>
            <button type="button" className="la-act" style={{ background: "#0F7A44" }} onClick={() => openSheet({ kind: "wa", leadId: lead.id })}>
              <WaIcon size={22} />
              WhatsApp
            </button>
            <button type="button" className="la-act" onClick={() => go(`lead/${lead.id}/quotation`)}>
              <ReceiptIndianRupee size={22} />
              Quotation
            </button>
            <button type="button" className="la-act" onClick={() => go(`lead/${lead.id}/catalogue`)}>
              <Images size={22} />
              Catalogue
            </button>
          </div>
        </header>

        <div className="la-grid-4" style={{ gap: 6, padding: "16px 16px 0" }} role="group" aria-label="Where this lead stands">
          {STAGE_STEPS.map((t, i) => {
            const on = lead.status !== "cancelled" && i <= step;
            return (
              <button
                key={t}
                type="button"
                className="la-plain"
                aria-pressed={on}
                onClick={() => void pickStep(i)}
                style={{ minHeight: 44, textAlign: "center", fontSize: 14, color: on ? "#4A1C9E" : "#5E5570", fontWeight: on && i === step ? 700 : 500 }}
              >
                <span style={{ display: "block", height: 7, borderRadius: 4, marginBottom: 8, background: on ? (step === 3 ? "#0F7A44" : "#6B2FD6") : "#DAD3E4" }} />
                {t}
              </button>
            );
          })}
        </div>

        {active ? (
          <section className="la-panel" style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ width: 46, height: 46, borderRadius: 14, background: "#F0E9FD", color: "#5A22BF", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <BellRing size={22} />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="la-muted" style={{ fontSize: 14 }}>
                {lead.status === "hold" ? `On hold: ${lead.status_reason ?? ""}` : "Next follow-up"}
              </div>
              <div style={{ fontSize: 18, fontWeight: 700, color: DUE_COLOR[due.tone] }}>{due.text}</div>
            </div>
            <button type="button" className="la-ghost" onClick={() => openSheet({ kind: "date", leadId: lead.id })}>
              {lead.follow_up_date ? "Change" : "Set date"}
            </button>
          </section>
        ) : (
          <section className="la-panel" style={{ background: lead.status === "confirmed" ? "#E2F5EA" : "#FDEAE7", borderColor: "transparent" }}>
            <div style={{ fontSize: 18, fontWeight: 700, color: lead.status === "confirmed" ? "#0B6B3A" : "#B3261A" }}>
              {lead.status === "confirmed" ? "Deal confirmed" : "Cancelled"}
              {lead.closed_at ? `, ${format(new Date(lead.closed_at), "d MMM")}` : ""}
            </div>
            {lead.status_reason && <div style={{ fontSize: 15.5 }}>{lead.status_reason}</div>}
          </section>
        )}

        <section className="la-panel la-grid-2" style={{ gap: "14px 12px" }}>
          <Detail label="Mobile" value={showMobile(lead.mobile) || "Not added"} />
          <Detail label="City" value={lead.city || "Not added"} />
          <Detail label="Came from" value={lead.source ? leadSourceLabel(lead.source) : "Not written"} />
          <Detail label="Given to" value={staffName(lead.assigned_employee_id)} />
          {lead.email && <Detail label="Email" value={lead.email} />}
          {lead.address && <Detail label="Address" value={lead.address} />}
        </section>

        {(quotations.data?.length ?? 0) > 0 && (
          <section className="la-panel" style={{ paddingBottom: 6 }}>
            <h2 style={{ marginBottom: 4 }}>Quotations</h2>
            {quotations.data!.map((q) => (
              <QuotationLine
                key={q.id}
                q={q}
                onOpen={() => go(q.id === draft?.id ? `lead/${lead.id}/quotation` : `lead/${lead.id}/quotation/${q.id}`)}
              />
            ))}
          </section>
        )}

        <section className="la-panel">
          <h2>History</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {history.isLoading && <Loader2 size={20} className="la-spin" color="#5E5570" />}
            {history.isError && (
              <div className="la-muted">
                Could not load the history.{" "}
                <button type="button" className="la-plain" style={{ color: "#5A22BF", fontWeight: 650 }} onClick={() => void history.refetch()}>
                  Try again
                </button>
              </div>
            )}
            {(history.data ?? []).map((r) => (
              <HistoryLine key={r.id} look={lookOf(r)} when={when(r.created_at)} />
            ))}
            <HistoryLine
              look={{
                bg: "#ECE7F2",
                fg: "#5E5570",
                icon: <UserPlus size={17} />,
                what: "Lead added",
                text: [lead.source ? leadSourceLabel(lead.source) : null, lead.created_by === userId ? "by you" : null].filter(Boolean).join(", "),
              }}
              when={when(lead.created_at)}
            />
          </div>
        </section>
      </main>
      <div className="la-foot la-foot-up">
        <button type="button" className="la-cta la-grow" onClick={() => openSheet({ kind: "follow", leadId: lead.id })}>
          <MessageSquarePlus size={20} />
          Add follow-up
        </button>
        {active && (
          <button type="button" className="la-cta-2" onClick={() => openSheet({ kind: "close", leadId: lead.id })}>
            Close lead
          </button>
        )}
      </div>
    </>
  );
}
