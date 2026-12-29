import type { ReactNode } from "react";
import { format } from "date-fns";
import { CheckCheck, ExternalLink, FileText, Phone, Users } from "lucide-react";

export function StepTitle({ step, title, hint, action }: { step: number; title: string; hint: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 text-xs font-bold text-white shadow-sm">
          {step}
        </span>
        <div>
          <div className="text-base font-semibold leading-tight text-slate-900">{title}</div>
          <div className="text-[11px] text-slate-500">{hint}</div>
        </div>
      </div>
      {action}
    </div>
  );
}

/** WhatsApp-style chat preview of the first customer's message. */
export function MessagePreview({
  text,
  mediaName,
  mediaPreview,
  buttons = [],
  hint = "How the first customer sees it",
  emptyText = "Write a message or attach a poster to see the preview",
}: {
  text: string;
  mediaName: string | null;
  mediaPreview: string | null;
  /** Real buttons under the message (official WhatsApp API only). */
  buttons?: { type: string; text: string }[];
  hint?: string;
  emptyText?: string;
}) {
  const empty = !text.trim() && !mediaName;
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center gap-2 bg-[#075e54] px-3 py-2 text-white">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20">
          <Users className="h-4 w-4" />
        </span>
        <div className="leading-tight">
          <div className="text-sm font-semibold">Preview</div>
          <div className="text-[10px] text-white/75">{hint}</div>
        </div>
      </div>
      <div className="min-h-[220px] overflow-auto bg-[#efeae2] p-3 lg:max-h-[calc(100dvh-22rem)]">
        {empty ? (
          <p className="pt-16 text-center text-xs text-slate-500">{emptyText}</p>
        ) : (
          <div className="ml-auto max-w-[92%] rounded-lg rounded-tr-none bg-[#d9fdd3] p-1.5 text-sm shadow-sm">
            {mediaPreview ? (
              <img src={mediaPreview} alt="" className="mb-1 w-full rounded object-cover" />
            ) : mediaName ? (
              <div className="mb-1 flex items-center gap-2 rounded bg-white/70 p-2 text-xs text-slate-700">
                <FileText className="h-5 w-5 shrink-0 text-slate-500" />
                <span className="truncate">{mediaName}</span>
              </div>
            ) : null}
            <div className="whitespace-pre-wrap break-words px-1 text-slate-800">{renderWhatsAppText(text)}</div>
            <div className="mt-0.5 flex items-center justify-end gap-1 px-1 text-[10px] text-slate-500">
              {format(new Date(), "hh:mm a")} <CheckCheck className="h-3 w-3 text-sky-500" />
            </div>
            {buttons.map((b, i) => (
              <div key={i} className="mt-1 flex items-center justify-center gap-1.5 border-t border-emerald-900/10 pt-1.5 text-xs font-semibold text-sky-700">
                {b.type === "PHONE_NUMBER" ? <Phone className="h-3.5 w-3.5" /> : b.type === "URL" ? <ExternalLink className="h-3.5 w-3.5" /> : null}
                {b.text}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** *bold*, _italic_ and links shown roughly as WhatsApp shows them. */
function renderWhatsAppText(text: string): ReactNode[] {
  return text.split(/(\*[^*\n]+\*|_[^_\n]+_|https?:\/\/\S+)/g).map((part, i) => {
    if (/^\*[^*\n]+\*$/.test(part)) return <b key={i}>{part.slice(1, -1)}</b>;
    if (/^_[^_\n]+_$/.test(part)) return <i key={i}>{part.slice(1, -1)}</i>;
    if (/^https?:\/\//.test(part)) return <span key={i} className="break-all text-sky-700 underline">{part}</span>;
    return part;
  });
}
