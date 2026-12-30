import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCheck, Clock3, FileText, Link2, MessageCircle, RotateCw, Store } from "lucide-react";
import { WaIcon } from "@/components/leadsapp/bits";
import { rupees } from "@/lib/leadsApp";
import { fetchMessage, markSentAgain, savedBill, type MessageAbout, type MessageRow } from "@/lib/data/waApp";
import { chatNumber, clock, dayText, dayWord, messageTypeWord, showPhone, statusWord, whenWord, whyNotSent } from "@/lib/waApp";
import { chatPath } from "@/lib/waInbox";
import { overlaysClosed } from "@/lib/overlayBack";
import { sendWaitingBill } from "@/lib/whatsappWaitingBills";
import { useWaApp } from "./WaAppContext";
import { chatAddress } from "@/lib/waAppScope";
import { Loading, Ticks, WaSheet, WaText } from "./bits";

function Step({ icon, label, at, on, today }: { icon: React.ReactNode; label: string; at: string | null; on: boolean; today: string }) {
  return (
    <div className={`wa-step${on ? " wa-step-on" : ""}`}>
      <span style={{ display: "flex", justifyContent: "center" }}>{icon}</span>
      <b>{label}</b>
      <span style={{ display: "block", fontSize: 13.5, lineHeight: 1.25 }}>
        {!on ? "Not yet" : at ? clock(at) : "Yes"}
        {on && at && dayText(new Date(at)) !== today && <span style={{ display: "block" }}>{dayWord(dayText(new Date(at)), today)}</span>}
      </span>
    </div>
  );
}

/** One message as the customer got it, how far it went, and why it did not go. */
export function MessageSheet({ row, about, onClose }: { row: MessageRow; about?: MessageAbout; onClose: () => void }) {
  const { scope, orgId, access, today, go, say, sendAgain, shopNumber, shopLink } = useWaApp();
  const queryClient = useQueryClient();
  const [sending, setSending] = useState(false);
  const detail = useQuery({ queryKey: ["wa-app", "message", row.id], queryFn: () => fetchMessage(row.id), staleTime: 15_000 });
  const m = detail.data;
  const phone = showPhone(row.phone_number);
  const failed = row.shown === "failed";
  const reason = failed ? whyNotSent(m?.error_message ?? row.error_message, m?.provider_response ?? row.answer, row.provider) : null;
  const kind = messageTypeWord(row.template_type, row.reference_type);
  const retryFile = (m?.provider_response?.retry as { filename?: string } | undefined)?.filename;
  const file = /pdf|document/.test(row.template_type) || retryFile ? retryFile || (about?.number ? `${kind} ${about.number}` : "PDF") : null;
  const text = (m?.message ?? "").trim();
  const read = row.shown === "read" || !!(m?.read_at ?? row.read_at);
  const delivered = read || row.shown === "delivered" || !!(m?.delivered_at ?? row.delivered_at);
  const loggedOut = shopNumber.kind === "own" && shopLink.loggedOut;
  // Only what the database itself has as failed can be sent again (the computer's rule).
  const canSend = access.manage && failed && row.status === "failed";
  // With all shops on the screen, sending again and linking are done in the shop itself.
  const shop = scope.all ? scope.choices.find((s) => s.id === row.organization_id) : undefined;
  const hasInbox = scope.inbox.some((s) => s.id === row.organization_id);
  const openShop = !!shop && failed && !scope.every;

  const done = () => {
    for (const key of [["wa-app", "messages"], ["wa-app", "latest"], ["wa-app", "days"], ["whatsapp-waiting-bills", orgId]]) void queryClient.invalidateQueries({ queryKey: key });
    setSending(false);
    onClose();
  };
  const again = async () => {
    setSending(true);
    const saved = savedBill(row, m);
    if (!saved) {
      sendAgain(row.id, { onSuccess: done, onError: () => setSending(false) });
      return;
    }
    try {
      await sendWaitingBill(orgId, saved);
      await markSentAgain(row.id);
      say("Sent again");
      done();
    } catch (e) {
      say(e instanceof Error ? e.message : "Not sent");
      setSending(false);
    }
  };

  return (
    <WaSheet
      title={about?.name || phone || "Message"}
      onClose={onClose}
      testId="wa-message-sheet"
      footer={
        <>
          {hasInbox ? (
            <button type="button" className="la-cta-2" style={canSend || openShop ? undefined : { flex: 1 }} onClick={() => (onClose(), void overlaysClosed().then(() => go(chatAddress(scope, chatPath(chatNumber(row.phone_number)), row.organization_id))))}>
              <MessageCircle size={20} />
              Open chat
            </button>
          ) : (
            <a className="la-cta-2" style={canSend || openShop ? undefined : { flex: 1 }} href={`https://wa.me/${chatNumber(row.phone_number)}`} target="_blank" rel="noreferrer">
              <WaIcon size={20} />
              Open chat
            </a>
          )}
          {openShop && (
            <button type="button" className="la-cta la-grow" onClick={() => (onClose(), void overlaysClosed().then(() => scope.choose(shop.id, "messages?show=failed")))}>
              <Store size={20} />
              <span className="la-one">Open {shop.name}</span>
            </button>
          )}
          {canSend &&
            (loggedOut ? (
              <button type="button" className="la-cta la-grow" onClick={() => (onClose(), void overlaysClosed().then(() => go("link")))}>
                <Link2 size={20} />
                Link again
              </button>
            ) : (
              <button type="button" className="la-cta la-grow" disabled={sending || detail.isPending} onClick={() => void again()}>
                <RotateCw size={19} className={sending ? "la-spin" : undefined} />
                {sending ? "Sending" : "Send again"}
              </button>
            ))}
        </>
      }
    >
      <div className="la-muted" style={{ marginTop: -4, fontSize: 15.5 }}>
        {[about?.name ? phone : null, [kind, about?.number].filter(Boolean).join(" "), about?.amount ? rupees(about.amount) : null].filter(Boolean).join(" · ")}
      </div>
      {shop && (
        <div className="wa-shop-line" style={{ fontSize: 15 }}>
          <Store size={16} aria-hidden="true" />
          <span className="la-one">{shop.name}</span>
        </div>
      )}

      {failed && reason ? (
        <div className="wa-tone-bad" style={{ display: "flex", gap: 12, marginTop: 14, padding: 14, borderRadius: 18, background: "#FDEAE7" }} data-testid="wa-why">
          <Ticks status="failed" size={22} />
          <span>
            <span style={{ display: "block", fontSize: 16.5, fontWeight: 700, color: "#8F1D13" }}>{reason.label}</span>
            <span style={{ display: "block", marginTop: 2, fontSize: 15, color: "#5C2620" }}>{reason.hint}</span>
          </span>
        </div>
      ) : (
        <div className="wa-steps" style={{ marginTop: 14 }}>
          <Step icon={row.shown === "pending" ? <Clock3 size={21} /> : <Check size={21} />} label={row.shown === "pending" ? "Waiting" : "Sent"} at={row.shown === "pending" ? null : (m?.sent_at ?? row.created_at)} on={row.shown !== "pending"} today={today} />
          <Step icon={<CheckCheck size={21} />} label="Delivered" at={m?.delivered_at ?? row.delivered_at ?? (read ? (m?.read_at ?? row.read_at) : null)} on={delivered} today={today} />
          <Step icon={<CheckCheck size={21} color={read ? "#1C9BD1" : undefined} />} label="Read" at={m?.read_at ?? row.read_at} on={read} today={today} />
        </div>
      )}

      <div className="wa-chatbg" style={{ margin: "14px -18px -16px", padding: "14px 18px 18px" }}>
        {detail.isPending ? (
          <Loading />
        ) : (
          <div className="wa-bubble" data-testid="wa-bubble">
            {file && (
              <span className="wa-file">
                <FileText size={20} />
                <span className="la-one" style={{ flex: 1 }}>
                  {file}
                </span>
              </span>
            )}
            {text ? <WaText text={text} /> : detail.isError ? <span className="la-muted">Could not load the text. Check the internet.</span> : !file ? <span className="la-muted">No text was saved.</span> : null}
            <span className="wa-bubble-foot">
              {whenWord(row.created_at, today)}
              <Ticks status={row.shown} size={16} />
              <span className="sr-only">{statusWord(row.shown)}</span>
            </span>
          </div>
        )}
      </div>
    </WaSheet>
  );
}
