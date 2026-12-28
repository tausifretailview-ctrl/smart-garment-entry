import { useState } from "react";
import { Loader2 } from "lucide-react";
import type { Lead } from "@/lib/data/leads";
import { closeLead, makeOrderFromQuotation, updateLead } from "@/lib/data/leadsApp";
import { CANCEL_REASONS, dayAfter, HOLD_REASONS, rupees, shortQuoteNumber, showWhen } from "@/lib/leadsApp";
import { createOrGetCustomer, findCustomerByNormalizedPhone } from "@/utils/customerUtils";
import { mobileNumberError } from "@/utils/mobileNumberValidation";
import { Chip, LaSheet, NextFollowUp, Toggle } from "./bits";
import { useLeadsApp } from "./LeadsAppContext";
import { useLeadQuotations } from "./LeadScreen";

type Result = "confirmed" | "hold" | "cancelled";
const RESULTS: { id: Result; label: string; color: string }[] = [
  { id: "confirmed", label: "Confirmed", color: "#0F7A44" },
  { id: "hold", label: "Hold", color: "#8A4B00" },
  { id: "cancelled", label: "Cancelled", color: "#B3261A" },
];

export function CloseLeadSheet({ lead, start }: { lead: Lead; start?: Result }) {
  const app = useLeadsApp();
  const { orgId, today, staff, closeSheet, openSheet, patchLead, refresh, say } = app;
  const quotations = useLeadQuotations(lead.id);
  const quote = quotations.data?.find((q) => q.status !== "cancelled") ?? null;
  const [result, setResult] = useState<Result>(start ?? "confirmed");
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [order, setOrder] = useState(true);
  const [customer, setCustomer] = useState(!lead.customer_id);
  const [date, setDate] = useState(dayAfter(today, 15));
  const [time, setTime] = useState("11:00");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const why = typed.trim() || reason;
    if (result !== "confirmed" && !why) return say(result === "hold" ? "Tap why it is on hold" : "Tap why it is cancelled");
    if (result === "hold" && new Date(`${date}T${time}:00`).getTime() <= Date.now()) return say("Pick a later follow-up time");
    const makeOrder = result === "confirmed" && order && !!quote;
    const value = result === "confirmed" && quote ? quote.net_amount : null;
    setSaving(true);
    try {
      await closeLead(orgId, lead, {
        status: result,
        reason: result === "confirmed" ? "" : why,
        nextDate: result === "hold" ? date : null,
        nextTime: result === "hold" ? time : null,
        value,
        byName: staff?.employeeName ?? null,
        note: result === "confirmed" ? rupees(value ?? lead.expected_value ?? 0) : why,
      });
      patchLead(lead.id, {
        status: result,
        status_reason: result === "confirmed" ? null : why,
        follow_up_date: result === "hold" ? date : null,
        follow_up_time: result === "hold" ? time : null,
        closed_at: result === "hold" ? null : new Date().toISOString(),
        ...(value ? { expected_value: value } : {}),
      });
      if (result === "confirmed" && customer) {
        refresh();
        openSheet({ kind: "customer", leadId: lead.id, orderFrom: makeOrder ? quote!.id : undefined });
        return;
      }
      let text = result === "confirmed" ? "Deal confirmed" : result === "hold" ? `On hold. Phone rings ${showWhen(date, time, today)}` : "Lead cancelled with the reason";
      if (makeOrder) {
        try {
          const o = await makeOrderFromQuotation(orgId, quote!.id, lead.customer_id);
          text = `Deal confirmed. Sale Order ${o.number} ${o.existed ? "was already made" : "made"}.`;
        } catch (e) {
          text = `Deal confirmed, but the Sale Order was not made: ${e instanceof Error ? e.message : "try again from the office"}`;
        }
      }
      refresh();
      closeSheet();
      say(text);
    } catch (e) {
      say(e instanceof Error ? e.message : "Not saved. Check the internet and try again.");
    } finally {
      setSaving(false);
    }
  };

  const reasons = result === "hold" ? HOLD_REASONS : CANCEL_REASONS;
  return (
    <LaSheet
      title="Close this lead"
      onClose={closeSheet}
      testId="lead-close"
      footer={
        <button type="button" className="la-cta la-grow" disabled={saving || (quotations.isFetching && !quote)} onClick={() => void save()}>
          {saving && <Loader2 size={20} className="la-spin" />}
          Save
        </button>
      }
    >
      <div className="la-muted" style={{ marginBottom: 14, fontSize: 15.5 }}>
        {[lead.name, lead.expected_value ? rupees(lead.expected_value) : ""].filter(Boolean).join(", ")}
      </div>
      <div className="la-grid-3" role="group" aria-label="Result">
        {RESULTS.map((r) => (
          <Chip
            key={r.id}
            on={result === r.id}
            color={r.color}
            onClick={() => {
              setResult(r.id);
              setReason("");
            }}
          >
            {r.label}
          </Chip>
        ))}
      </div>
      {result === "confirmed" ? (
        <div style={{ marginTop: 14, padding: "2px 16px", borderRadius: 18, background: "#F5F3F8" }}>
          <div className="la-set">
            <div style={{ flex: 1 }}>
              <div className="la-set-title">Make Sale Order</div>
              <div className="la-set-sub">
                {quote ? `From quotation ${shortQuoteNumber(quote.quotation_number)}, ${rupees(quote.net_amount)}` : "Make a quotation first, then the order comes from it"}
              </div>
            </div>
            <Toggle on={order && !!quote} disabled={!quote} onChange={setOrder} label="Make Sale Order" />
          </div>
          <div className="la-set">
            <div style={{ flex: 1 }}>
              <div className="la-set-title">Add to Customer Master</div>
              <div className="la-set-sub">{lead.customer_id ? "Already added" : "You check the details before saving"}</div>
            </div>
            <Toggle on={customer} disabled={!!lead.customer_id} onChange={setCustomer} label="Add to Customer Master" />
          </div>
        </div>
      ) : (
        <>
          <div className="la-label">{result === "hold" ? "Why on hold?" : "Why cancelled?"}</div>
          <div className="la-grid-2" role="group">
            {reasons.map((r) => (
              <Chip
                key={r}
                on={!typed.trim() && reason === r}
                onClick={() => {
                  setReason(r);
                  setTyped("");
                }}
              >
                {r}
              </Chip>
            ))}
          </div>
          <input type="text" className="la-field no-uppercase" style={{ marginTop: 8 }} aria-label="Other reason" placeholder="Other reason" value={typed} onChange={(e) => setTyped(e.target.value)} />
          {result === "hold" && (
            <>
              <div className="la-label">Call again on</div>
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
        </>
      )}
    </LaSheet>
  );
}

/** The lead's details, checked by the staff, become a customer; then the Sale Order is made. */
export function CustomerSheet({ lead, orderFrom }: { lead: Lead; orderFrom?: string }) {
  const { orgId, closeSheet, patchLead, refresh, say } = useLeadsApp();
  const [name, setName] = useState(lead.name);
  const [mobile, setMobile] = useState(lead.mobile ?? "");
  const [address, setAddress] = useState([lead.address, lead.city].filter(Boolean).join(", "));
  const [email, setEmail] = useState(lead.email ?? "");
  const [gstin, setGstin] = useState("");
  const [saving, setSaving] = useState(false);

  const finish = async (customerId: string | null, saved: string) => {
    let text = saved;
    if (orderFrom) {
      try {
        const o = await makeOrderFromQuotation(orgId, orderFrom, customerId);
        text = `${saved} Sale Order ${o.number} ${o.existed ? "was already made" : "made"}.`;
      } catch (e) {
        text = `${saved} The Sale Order was not made: ${e instanceof Error ? e.message : "try again"}`;
      }
    }
    refresh();
    closeSheet();
    say(text);
  };

  const save = async () => {
    if (!name.trim()) return say("Write the customer's name");
    const bad = mobileNumberError(mobile);
    if (bad) return say(bad);
    if (gstin.trim() && gstin.trim().length !== 15) return say("GSTIN has 15 letters and numbers");
    setSaving(true);
    try {
      // The number may already be a customer from an older bill: that customer is linked.
      const old = mobile.trim() ? await findCustomerByNormalizedPhone(mobile, orgId) : null;
      const customer =
        old ??
        (
          await createOrGetCustomer({
            organization_id: orgId,
            customer_name: name,
            phone: mobile,
            email: email.trim() || undefined,
            address: address.trim() || undefined,
            gst_number: gstin.trim().toUpperCase() || undefined,
          })
        ).customer;
      await updateLead(orgId, lead.id, { customer_id: customer.id });
      patchLead(lead.id, { customer_id: customer.id });
      await finish(customer.id, old ? `Already a customer: ${old.customer_name}.` : "Customer saved.");
    } catch (e) {
      say(e instanceof Error ? e.message : "Customer not saved. Check the internet and try again.");
    } finally {
      setSaving(false);
    }
  };
  const skip = async () => {
    if (saving) return;
    setSaving(true);
    await finish(null, "Deal confirmed.");
    setSaving(false);
  };

  return (
    <LaSheet
      title="Add to Customer Master"
      onClose={() => void skip()}
      testId="lead-customer"
      footer={
        <>
          <button type="button" className="la-cta-2" disabled={saving} onClick={() => void skip()}>
            Not now
          </button>
          <button type="button" className="la-cta la-grow" disabled={saving} onClick={() => void save()}>
            {saving && <Loader2 size={20} className="la-spin" />}
            Save customer
          </button>
        </>
      }
    >
      <div className="la-muted" style={{ fontSize: 15.5 }}>
        Deal confirmed. Check these details before saving.
      </div>
      <label className="la-label" htmlFor="cust-name">
        Name
      </label>
      <input id="cust-name" type="text" className="la-field no-uppercase" value={name} onChange={(e) => setName(e.target.value)} />
      <label className="la-label" htmlFor="cust-mobile">
        Mobile
      </label>
      <input id="cust-mobile" type="tel" inputMode="tel" className="la-field no-uppercase" value={mobile} onChange={(e) => setMobile(e.target.value)} />
      <label className="la-label" htmlFor="cust-address">
        Address
      </label>
      <textarea id="cust-address" rows={2} className="la-field no-uppercase" value={address} onChange={(e) => setAddress(e.target.value)} />
      <div className="la-grid-2" style={{ gap: "0 10px" }}>
        <div>
          <label className="la-label" htmlFor="cust-gst">
            GSTIN
          </label>
          <input id="cust-gst" type="text" autoCapitalize="characters" maxLength={15} className="la-field no-uppercase" placeholder="If they have" value={gstin} onChange={(e) => setGstin(e.target.value)} />
        </div>
        <div>
          <label className="la-label" htmlFor="cust-email">
            Email
          </label>
          <input id="cust-email" type="email" className="la-field no-uppercase" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
      </div>
    </LaSheet>
  );
}
