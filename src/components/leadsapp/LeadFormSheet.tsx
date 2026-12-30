import { useEffect, useMemo, useState } from "react";
import { Check, ContactRound, Loader2, Plus, TriangleAlert } from "lucide-react";
import { LEAD_SOURCES, isLeadActive, removeLead, saveLead, type Lead, type LeadInput, type LeadSource, type LeadTemperature } from "@/lib/data/leads";
import { fetchMobileTaken } from "@/lib/data/leadsApp";
import { dayAfter, leadWithMobile } from "@/lib/leadsApp";
import { canPickContact, pickContact } from "@/lib/pickContact";
import { mobileDigits, mobileNumberError } from "@/utils/mobileNumberValidation";
import { Chip, LaSheet, NextFollowUp, TempPicker, Toggle, WaIcon } from "./bits";
import { useLeadsApp } from "./LeadsAppContext";

/** Adds a lead (+), or changes one. Mobile first: a number that is already a lead shows at once. */
export function LeadFormSheet({ lead }: { lead?: Lead }) {
  const app = useLeadsApp();
  const { orgId, today, userId, staff, isOwner, seesAll, staffList, leads, closeSheet, goAfterSheet, openSheet, say, putLead, patchLead, refresh } = app;
  const [mobile, setMobile] = useState(lead?.mobile ?? "");
  const [name, setName] = useState(lead?.name ?? "");
  const [need, setNeed] = useState(lead?.requirement ?? "");
  const [temp, setTemp] = useState<LeadTemperature | null>(lead ? lead.temperature : "warm");
  const [source, setSource] = useState<LeadSource | null>(lead ? lead.source : "walk_in");
  const [date, setDate] = useState(lead?.follow_up_date && lead.follow_up_date > today ? lead.follow_up_date : dayAfter(today, 1));
  const [time, setTime] = useState(lead?.follow_up_time ?? "11:00");
  const [value, setValue] = useState(lead?.expected_value ? String(lead.expected_value) : "");
  const [city, setCity] = useState(lead?.city ?? "");
  const [email, setEmail] = useState(lead?.email ?? "");
  const [address, setAddress] = useState(lead?.address ?? "");
  const [givenTo, setGivenTo] = useState(lead ? lead.assigned_employee_id ?? "" : isOwner ? "" : staff?.employeeId ?? "");
  const [more, setMore] = useState(!!lead);
  const [hello, setHello] = useState(false);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);

  const digits = mobileDigits(mobile);
  const badMobile = mobileNumberError(mobile);
  const old = useMemo(() => leadWithMobile(leads, mobile, lead?.id), [leads, mobile, lead?.id]);
  const [taken, setTaken] = useState<{ staff: string | null } | null>(null);
  useEffect(() => {
    setTaken(null);
    // Staff who see only their own leads: another staff member may have this customer already.
    if (seesAll || lead || old || digits.length !== 10) return;
    let gone = false;
    void fetchMobileTaken(orgId, digits).then((t) => !gone && setTaken(t));
    return () => {
      gone = true;
    };
  }, [seesAll, lead, old, digits, orgId]);

  const fromContacts = async () => {
    try {
      const c = await pickContact();
      if (!c) return;
      if (c.mobile) setMobile(c.mobile);
      if (c.name) setName(c.name);
    } catch {
      say("Could not open the contacts");
    }
  };

  const save = async () => {
    if (!digits && !name.trim()) return say("Write the mobile number and name");
    if (badMobile) return say(badMobile);
    if (!name.trim()) return say("Write the customer's name");
    const active = !lead || isLeadActive(lead.status);
    const input: LeadInput = {
      lead_date: lead?.lead_date ?? today,
      name: name.trim(),
      mobile: digits.length === 10 ? digits : mobile.trim(),
      email,
      address,
      city,
      source,
      requirement: need,
      expected_value: Number(value.replace(/[^\d.]/g, "")) || null,
      status: lead?.status ?? "open",
      status_reason: lead?.status_reason ?? null,
      follow_up_date: active ? date : null,
      follow_up_time: active ? time : null,
      assigned_employee_id: givenTo || null,
      customer_id: lead?.customer_id ?? null,
      temperature: temp,
      stage: lead?.stage ?? "new",
    };
    setSaving(true);
    try {
      const id = await saveLead(orgId, input, lead?.id);
      const row = { ...input, mobile: input.mobile || null, email: email.trim() || null, address: address.trim() || null, city: city.trim() || null, requirement: need.trim() || null, temperature: temp, stage: input.stage! };
      if (lead) {
        patchLead(id, row);
        closeSheet();
        say("Saved");
      } else {
        const now = new Date().toISOString();
        putLead({ ...row, id, organization_id: orgId, closed_at: null, created_at: now, updated_at: now, created_by: userId });
        goAfterSheet(`lead/${id}`);
        say("Lead saved. Phone rings on the follow-up time.");
        if (hello && digits) setTimeout(() => openSheet({ kind: "wa", leadId: id, message: "hello" }), 220);
      }
      refresh();
    } catch (e) {
      say(e instanceof Error ? e.message : "Not saved. Check the internet and try again.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!lead) return;
    setSaving(true);
    try {
      await removeLead(orgId, lead.id);
      goAfterSheet("leads", { replace: true });
      say(`${lead.name} deleted`);
      refresh();
    } catch (e) {
      say(e instanceof Error ? e.message : "Not deleted");
    } finally {
      setSaving(false);
    }
  };

  return (
    <LaSheet
      title={lead ? "Edit lead" : "New lead"}
      onClose={closeSheet}
      testId="lead-form"
      footer={
        <button type="button" className="la-cta la-grow" disabled={saving} onClick={() => void save()}>
          {saving && <Loader2 size={20} className="la-spin" />}
          {lead ? "Save changes" : "Save lead"}
        </button>
      }
    >
      {canPickContact() && !lead && (
        <button type="button" className="la-ghost" style={{ width: "100%" }} onClick={() => void fromContacts()}>
          <ContactRound size={19} />
          From contacts
        </button>
      )}
      <label className="la-label" htmlFor="lead-mobile">
        Mobile
      </label>
      <input
        id="lead-mobile"
        type="tel"
        inputMode="tel"
        autoComplete="off"
        className="la-field no-uppercase"
        placeholder="10 digits"
        value={mobile}
        onChange={(e) => setMobile(e.target.value)}
      />
      {old ? (
        <button type="button" className="la-plain la-hint" style={{ color: "var(--la-red)" }} onClick={() => goAfterSheet(`lead/${old.id}`)}>
          <TriangleAlert size={16} />
          <span>
            Already a lead: {old.name}. <u>Open it</u>
          </span>
        </button>
      ) : taken ? (
        <div className="la-hint" style={{ color: "var(--la-red)" }}>
          <TriangleAlert size={16} />
          <span>{taken.staff ? `${taken.staff} already has this customer as a lead` : "This number is already a lead in the shop"}</span>
        </div>
      ) : digits.length === 10 && !lead ? (
        <div className="la-hint" style={{ color: "var(--la-green-ink)" }}>
          <Check size={16} />
          <span>New number, not saved before</span>
        </div>
      ) : null}
      <label className="la-label" htmlFor="lead-name">
        Name
      </label>
      <input id="lead-name" type="text" autoComplete="off" autoCapitalize="words" className="la-field no-uppercase" placeholder="Customer or shop name" value={name} onChange={(e) => setName(e.target.value)} />
      <label className="la-label" htmlFor="lead-need">
        What do they want?
      </label>
      <input id="lead-need" type="text" autoComplete="off" className="la-field no-uppercase" placeholder="Item, size, quantity" value={need} onChange={(e) => setNeed(e.target.value)} />
      <div className="la-label">How ready to buy?</div>
      <TempPicker value={temp} onPick={setTemp} />
      <div className="la-label">Came from</div>
      <div className="la-side-scroll" style={{ margin: "0 -18px", padding: "0 18px" }} role="group" aria-label="Came from">
        {LEAD_SOURCES.map((s) => (
          <Chip key={s.id} on={source === s.id} onClick={() => setSource(s.id)}>
            {s.id === "social" ? "Instagram" : s.label}
          </Chip>
        ))}
      </div>
      {seesAll && staffList.length > 0 && (
        <>
          <label className="la-label" htmlFor="lead-staff">
            Give to
          </label>
          <select id="lead-staff" className="la-field" value={givenTo} onChange={(e) => setGivenTo(e.target.value)}>
            <option value="">Nobody yet</option>
            {staffList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.employee_name}
              </option>
            ))}
          </select>
        </>
      )}
      {(!lead || isLeadActive(lead.status)) && (
        <>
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
        </>
      )}
      {!more ? (
        <button type="button" className="la-plain" style={{ display: "flex", alignItems: "center", gap: 6, height: 46, marginTop: 6, color: "var(--la-violet-ink)", fontWeight: 650 }} onClick={() => setMore(true)}>
          <Plus size={18} />
          Value, city, email, address
        </button>
      ) : (
        <>
          <label className="la-label" htmlFor="lead-value">
            Expected value (₹)
          </label>
          <input id="lead-value" type="text" inputMode="numeric" className="la-field no-uppercase" placeholder="0" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ""))} />
          <div className="la-grid-2" style={{ gap: "0 10px" }}>
            <div>
              <label className="la-label" htmlFor="lead-city">
                City
              </label>
              <input id="lead-city" type="text" className="la-field no-uppercase" value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
            <div>
              <label className="la-label" htmlFor="lead-email">
                Email
              </label>
              <input id="lead-email" type="email" className="la-field no-uppercase" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </div>
          <label className="la-label" htmlFor="lead-address">
            Address
          </label>
          <textarea id="lead-address" rows={2} className="la-field no-uppercase" value={address} onChange={(e) => setAddress(e.target.value)} />
        </>
      )}
      {!lead && (
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12, padding: "8px 14px", borderRadius: 16, background: "#F5F3F8" }}>
          <WaIcon size={22} style={{ color: "#0F7A44" }} />
          <span style={{ flex: 1, fontSize: 16, fontWeight: 600 }}>Send hello on WhatsApp</span>
          <Toggle on={hello} onChange={setHello} label="Send hello on WhatsApp" />
        </div>
      )}
      {lead && isOwner && (
        <div style={{ marginTop: 18, textAlign: "center" }}>
          {asking ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ flex: 1, textAlign: "left", fontWeight: 600 }}>Delete this lead and its history?</span>
              <button type="button" className="la-ghost" onClick={() => setAsking(false)}>
                No
              </button>
              <button type="button" className="la-ghost" style={{ background: "#FDEAE7", color: "#B3261A" }} disabled={saving} onClick={() => void remove()}>
                Delete
              </button>
            </div>
          ) : (
            <button type="button" className="la-plain" style={{ height: 44, color: "var(--la-red)", fontWeight: 650 }} onClick={() => setAsking(true)}>
              Delete this lead
            </button>
          )}
        </div>
      )}
    </LaSheet>
  );
}
