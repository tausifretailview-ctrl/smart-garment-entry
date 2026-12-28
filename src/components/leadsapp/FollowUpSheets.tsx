import { useState } from "react";
import { ArrowRight, Clock, Loader2, PhoneMissed, ReceiptIndianRupee, Store, ThumbsDown, ThumbsUp } from "lucide-react";
import type { Lead } from "@/lib/data/leads";
import { saveLeadCall, updateLead } from "@/lib/data/leadsApp";
import { dayAfter, LEAD_OUTCOMES, outcomeLabel, rupees, showWhen, type LeadOutcome } from "@/lib/leadsApp";
import { LaSheet, NextFollowUp, TempPicker } from "./bits";
import { useLeadsApp } from "./LeadsAppContext";

const ICONS: Record<LeadOutcome, typeof Clock> = {
  interested: ThumbsUp,
  later: Clock,
  no_answer: PhoneMissed,
  wants_quotation: ReceiptIndianRupee,
  will_visit: Store,
  not_interested: ThumbsDown,
};

const isPast = (date: string, time: string) => new Date(`${date}T${time}:00`).getTime() <= Date.now();
const PAST = "That time is already over. Pick a later one.";

/** After a call or visit: tap what happened, tap the next date; "Save, next lead" opens the next one. */
export function FollowUpSheet({ lead }: { lead: Lead }) {
  const { orgId, today, staff, closeSheet, openSheet, goAfterSheet, nextDue, patchLead, refresh, say } = useLeadsApp();
  const [outcome, setOutcome] = useState<LeadOutcome | null>(null);
  const [note, setNote] = useState("");
  const [temp, setTemp] = useState(lead.temperature);
  const [date, setDate] = useState(dayAfter(today, 1));
  const [time, setTime] = useState(lead.follow_up_time ?? "11:00");
  const [saving, setSaving] = useState<"" | "save" | "next">("");
  const next = nextDue(lead.id);

  const pick = (o: LeadOutcome) => {
    if (o === "not_interested") {
      // Closing asks for the reason, so the report can say why leads are lost.
      openSheet({ kind: "close", leadId: lead.id, result: "cancelled" });
      return;
    }
    setOutcome(o);
  };

  const save = async (andNext: boolean) => {
    if (!outcome) return say("Tap what happened first");
    if (isPast(date, time)) return say(PAST);
    setSaving(andNext ? "next" : "save");
    try {
      await saveLeadCall(orgId, lead, {
        outcome,
        outcomeText: outcomeLabel(outcome)!,
        note,
        nextDate: date,
        nextTime: time,
        temperature: temp,
        byName: staff?.employeeName || null,
      });
      patchLead(lead.id, {
        status: "open",
        status_reason: null,
        follow_up_date: date,
        follow_up_time: time,
        temperature: temp,
        stage: lead.stage === "new" ? "talking" : lead.stage,
      });
      refresh();
      if (outcome === "wants_quotation" && !andNext) goAfterSheet(`lead/${lead.id}/quotation`);
      else if (andNext && next) goAfterSheet(`lead/${next.id}`, { replace: true });
      else if (andNext) goAfterSheet("", { replace: true });
      else closeSheet();
      say(andNext && !next ? "All follow-ups of today are done" : `Saved. Phone rings ${showWhen(date, time, today)}`);
    } catch (e) {
      say(e instanceof Error ? e.message : "Not saved. Check the internet and try again.");
    } finally {
      setSaving("");
    }
  };

  return (
    <LaSheet
      title="How did it go?"
      onClose={closeSheet}
      testId="lead-follow-up"
      footer={
        <>
          <button type="button" className={next ? "la-cta-2" : "la-cta la-grow"} disabled={!!saving} onClick={() => void save(false)}>
            {saving === "save" && <Loader2 size={19} className="la-spin" />}
            Save
          </button>
          {next && (
            <button type="button" className="la-cta la-grow" disabled={!!saving} onClick={() => void save(true)}>
              {saving === "next" ? <Loader2 size={19} className="la-spin" /> : null}
              Save, next lead
              <ArrowRight size={19} />
            </button>
          )}
        </>
      }
    >
      <div className="la-muted" style={{ fontSize: 15.5 }}>
        {[lead.name, lead.expected_value ? rupees(lead.expected_value) : ""].filter(Boolean).join(", ")}
      </div>
      <div className="la-grid-3" style={{ marginTop: 14 }} role="group" aria-label="What happened">
        {LEAD_OUTCOMES.map((o) => {
          const Icon = ICONS[o.id];
          return (
            <button key={o.id} type="button" className="la-outcome" aria-pressed={outcome === o.id} onClick={() => pick(o.id)}>
              <Icon size={22} />
              {o.label}
            </button>
          );
        })}
      </div>
      <label className="la-label" htmlFor="lead-note">
        Note
      </label>
      <textarea id="lead-note" rows={2} className="la-field no-uppercase" placeholder="What did they say?" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="la-label">How ready to buy?</div>
      <TempPicker value={temp} onPick={setTemp} />
      <div className="la-label">Next follow-up</div>
      <NextFollowUp
        today={today}
        date={date}
        time={time}
        onChange={(d, t) => {
          setDate(d);
          setTime(t);
        }}
      />
    </LaSheet>
  );
}

/** Only the next date and time. */
export function DateSheet({ lead }: { lead: Lead }) {
  const { orgId, today, closeSheet, patchLead, refresh, say } = useLeadsApp();
  const [date, setDate] = useState(lead.follow_up_date && lead.follow_up_date >= today ? lead.follow_up_date : dayAfter(today, 1));
  const [time, setTime] = useState(lead.follow_up_time ?? "11:00");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (isPast(date, time)) return say(PAST);
    setSaving(true);
    try {
      await updateLead(orgId, lead.id, { follow_up_date: date, follow_up_time: time });
      patchLead(lead.id, { follow_up_date: date, follow_up_time: time });
      refresh();
      closeSheet();
      say(`Phone rings ${showWhen(date, time, today)}`);
    } catch (e) {
      say(e instanceof Error ? e.message : "Not saved");
    } finally {
      setSaving(false);
    }
  };
  return (
    <LaSheet
      title="Next follow-up"
      sub={lead.name}
      onClose={closeSheet}
      footer={
        <button type="button" className="la-cta la-grow" disabled={saving} onClick={() => void save()}>
          {saving && <Loader2 size={20} className="la-spin" />}
          Save
        </button>
      }
    >
      <div className="la-muted" style={{ marginBottom: 14, fontSize: 15.5 }}>
        {lead.name}
      </div>
      <NextFollowUp
        today={today}
        date={date}
        time={time}
        onChange={(d, t) => {
          setDate(d);
          setTime(t);
        }}
      />
    </LaSheet>
  );
}
