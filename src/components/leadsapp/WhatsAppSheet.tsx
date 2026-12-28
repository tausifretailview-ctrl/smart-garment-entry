import { useMemo, useState } from "react";
import { FileText, Images, Loader2, RefreshCw } from "lucide-react";
import type { Lead } from "@/lib/data/leads";
import { markQuotationSent, noteWhatsApp } from "@/lib/data/leadsApp";
import {
  leadMessage,
  leadStageForMessage,
  MESSAGE_KINDS,
  MESSAGE_LANGS,
  quoteFileName,
  rupees,
  showMobile,
  type MessageKind,
  type MessageLang,
} from "@/lib/leadsApp";
import { useWhatsAppAPI } from "@/hooks/useWhatsAppAPI";
import { whatsappShareUrl } from "@/lib/storefrontShare";
import { mobileDigits } from "@/utils/mobileNumberValidation";
import { Chip, LaSheet, Toggle, WaIcon } from "./bits";
import { useLeadsApp } from "./LeadsAppContext";
import { useLeadQuotations } from "./LeadScreen";
import { shareQuotationPdf, useQuotationPdf } from "./useQuotationPdf";

const LANG_KEY = "leads-app:message-language";
function readLang(): MessageLang {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return MESSAGE_LANGS.some((l) => l.id === v) ? (v as MessageLang) : "en";
  } catch {
    return "en";
  }
}

/** Opens the customer's chat with the message typed. Phones open the WhatsApp app itself. */
function openWhatsApp(text: string, mobile: string | null) {
  const url = whatsappShareUrl(text, mobile);
  if (!window.open(url, "_blank", "noopener,noreferrer")) window.location.href = url;
}

/** A ready message to a lead, with the quotation's PDF, from the staff's or the shop's WhatsApp. */
export function WhatsAppSheet({ lead, message, quotationId }: { lead: Lead; message?: MessageKind; quotationId?: string }) {
  const { orgId, staff, isOwner, shopName, messages, shopWhatsApp, closeSheet, goAfterSheet, say, refresh, patchLead, staffName, back } = useLeadsApp();
  const { sendMessageAsync } = useWhatsAppAPI();
  const quotations = useLeadQuotations(lead.id);
  const quote = quotations.data?.find((q) => (quotationId ? q.id === quotationId : q.status !== "cancelled")) ?? null;
  const [kind, setKind] = useState<MessageKind>(message ?? leadStageForMessage(lead, !!quotationId));
  const [lang, setLang] = useState<MessageLang>(readLang);
  const [typed, setTyped] = useState<string | null>(null);
  const [withPdf, setWithPdf] = useState(kind === "quote");
  const [via, setVia] = useState<"mine" | "shop">("mine");
  const [sending, setSending] = useState(false);
  const attach = withPdf && !!quote;
  const pdfFor = useQuotationPdf(attach ? quote!.id : null);
  const hasMobile = !!mobileDigits(lead.mobile);

  const ready = useMemo(
    () =>
      leadMessage(
        kind,
        lang,
        {
          name: lead.name,
          items: lead.requirement,
          staff: staff?.employeeName || (isOwner && lead.assigned_employee_id ? staffName(lead.assigned_employee_id) : ""),
          shop: shopName,
          quotation: quote?.quotation_number,
          amount: quote?.net_amount ?? null,
          validTill: quote?.valid_until ?? null,
        },
        messages,
      ),
    [kind, lang, lead, staff, isOwner, staffName, shopName, quote, messages],
  );
  const text = typed ?? ready;

  const pickKind = (k: MessageKind) => {
    setKind(k);
    setTyped(null);
    setWithPdf(k === "quote");
  };
  const pickLang = (l: MessageLang) => {
    setLang(l);
    setTyped(null);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      /* the choice lasts until the app closes */
    }
  };

  const remember = async (how: string) => {
    if (attach) {
      await markQuotationSent(orgId, quote!.id, `${rupees(quote!.net_amount)} ${how}`);
      if (lead.status === "open" || lead.status === "hold") patchLead(lead.id, { stage: "quotation" });
    } else {
      const label = MESSAGE_KINDS.find((k) => k.id === kind)!.label;
      await noteWhatsApp(orgId, lead.id, typed == null ? `${label} message` : text.slice(0, 300), staff?.employeeName ?? null);
    }
    refresh();
  };

  const send = async () => {
    if (!text.trim() && !attach) return say("Write the message");
    if (!hasMobile) return say(`Add ${lead.name}'s mobile number first`);
    if (attach && !pdfFor.pdf) return say(pdfFor.failed ? "The PDF was not made. Tap Try again." : "Making the PDF, one moment");
    setSending(true);
    let done = "";
    try {
      if (via === "shop") {
        await sendMessageAsync({
          phone: lead.mobile!,
          message: text,
          templateType: attach ? "quotation" : "lead_message",
          referenceId: attach ? quote!.id : lead.id,
          referenceType: attach ? "quotation" : "lead",
          manualResend: true,
          ...(attach
            ? { pdfBlob: pdfFor.pdf!.base64, documentFilename: pdfFor.pdf!.name, documentCaption: `Quotation ${quote!.quotation_number}` }
            : {}),
        });
        done = "Sent from the shop's WhatsApp";
      } else if (attach) {
        const how = await shareQuotationPdf(pdfFor.pdf!, text);
        if (how === "cancelled") return;
        if (how === "saved") openWhatsApp(text, lead.mobile);
        done = how === "saved" ? "PDF saved. Attach it in the WhatsApp chat." : "Quotation sent";
      } else {
        openWhatsApp(text, lead.mobile);
        done = "WhatsApp opens with the message ready";
      }
    } catch (e) {
      say(e instanceof Error && e.message ? e.message : "Not sent. Check the internet and try again.");
      return;
    } finally {
      setSending(false);
    }
    const onQuotation = /\/quotation\/?$/.test(window.location.pathname);
    closeSheet();
    // The quotation is on its way: back to the lead, after the sheet took its step off the Back list.
    if (attach && onQuotation) setTimeout(() => back(`lead/${lead.id}`), 90);
    say(done);
    // The message is already with the customer: a history line that fails must not ask to send again.
    await remember(via === "shop" ? "on shop WhatsApp" : "on WhatsApp").catch(() => say("Sent, but not written in the history"));
  };

  return (
    <LaSheet
      title="WhatsApp message"
      onClose={closeSheet}
      testId="lead-whatsapp"
      footer={
        <button type="button" className="la-cta-wa la-grow" disabled={sending || (attach && !pdfFor.pdf && !pdfFor.failed)} onClick={() => void send()}>
          {sending || (attach && !pdfFor.pdf && !pdfFor.failed) ? <Loader2 size={20} className="la-spin" /> : <WaIcon size={20} />}
          {attach && !pdfFor.pdf && !pdfFor.failed ? "Making the PDF" : via === "shop" ? "Send now" : attach ? "Send PDF" : "Open WhatsApp"}
        </button>
      }
    >
      {pdfFor.paper}
      <div className="la-muted la-one" style={{ fontSize: 15.5 }}>
        To {lead.name}, {hasMobile ? showMobile(lead.mobile) : "no mobile number"}
      </div>
      <div className="la-side-scroll" style={{ margin: "14px -18px 0", padding: "0 18px" }} role="group" aria-label="Message">
        {MESSAGE_KINDS.map((k) => (
          <Chip key={k.id} on={kind === k.id} onClick={() => pickKind(k.id)}>
            {k.label}
          </Chip>
        ))}
      </div>
      <div style={{ marginTop: 12, padding: "14px 14px 12px", borderRadius: 20, background: "#E9E2D8" }}>
        <div style={{ borderRadius: "4px 16px 16px 16px", background: "#fff", padding: "10px 12px" }}>
          {attach && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, padding: "9px 10px", borderRadius: 10, background: "#F5F3F8" }}>
              <FileText size={24} color="#B3261A" />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="la-one" style={{ display: "block", fontSize: 15, fontWeight: 650 }}>
                  {quoteFileName(quote!.quotation_number)}
                </span>
                <span className="la-muted" style={{ display: "block", fontSize: 13.5 }}>
                  {rupees(quote!.net_amount)}
                </span>
              </span>
              {pdfFor.failed && (
                <button type="button" className="la-ghost" onClick={pdfFor.retry}>
                  <RefreshCw size={17} />
                  Try again
                </button>
              )}
            </div>
          )}
          <textarea
            aria-label="Message text"
            className="no-uppercase"
            rows={5}
            value={text}
            onChange={(e) => setTyped(e.target.value)}
            style={{ display: "block", width: "100%", border: 0, padding: 0, resize: "none", background: "transparent", fontSize: 16.5, lineHeight: 1.4, outlineOffset: 6 }}
          />
        </div>
      </div>
      <div className="la-grid-3" style={{ marginTop: 12 }} role="group" aria-label="Language">
        {MESSAGE_LANGS.map((l) => (
          <Chip key={l.id} on={lang === l.id} onClick={() => pickLang(l.id)}>
            {l.label}
          </Chip>
        ))}
      </div>
      <div className="la-set" style={{ marginTop: 4 }}>
        <span style={{ flex: 1, fontSize: 16, fontWeight: 600 }}>
          Send quotation PDF
          {!quote && !quotations.isLoading && (
            <span className="la-set-sub" style={{ display: "block", fontWeight: 400 }}>
              No quotation yet.{" "}
              <button type="button" className="la-plain" style={{ color: "var(--la-violet-ink)", fontWeight: 650 }} onClick={() => goAfterSheet(`lead/${lead.id}/quotation`)}>
                Make one
              </button>
            </span>
          )}
        </span>
        <Toggle on={attach} disabled={!quote} onChange={setWithPdf} label="Send quotation PDF" />
      </div>
      <button type="button" className="la-ghost" style={{ width: "100%", marginTop: 4 }} onClick={() => goAfterSheet(`lead/${lead.id}/catalogue`)}>
        <Images size={19} />
        Send catalogue with photos
      </button>
      {shopWhatsApp && (
        <>
          <div className="la-label">Send from</div>
          <div className="la-grid-2" role="group" aria-label="Send from">
            {(
              [
                ["mine", "My WhatsApp", attach ? "Pick WhatsApp, then the customer" : "Opens the chat, you press send"],
                ["shop", "Shop WhatsApp", "Sends by itself"],
              ] as const
            ).map(([id, label, sub]) => (
              <button
                key={id}
                type="button"
                className="la-plain"
                aria-pressed={via === id}
                onClick={() => setVia(id)}
                style={{ padding: "10px 12px", borderRadius: 16, border: `1.5px solid ${via === id ? "#0F7A44" : "#DAD3E4"}`, background: via === id ? "#E2F5EA" : "#fff" }}
              >
                <span style={{ display: "block", fontSize: 16, fontWeight: 650 }}>{label}</span>
                <span style={{ display: "block", fontSize: 13.5, lineHeight: 1.25, color: "#4A4159" }}>{sub}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </LaSheet>
  );
}
