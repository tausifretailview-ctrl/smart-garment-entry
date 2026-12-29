import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Plus, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  BODY_MAX,
  BUTTON_TEXT_MAX,
  fillTemplate,
  placeholdersOf,
  SHORT_MAX,
  TEMPLATE_LANGUAGES,
  templateProblems,
  type HeaderType,
  type OfficialMedia,
  type OfficialTemplateDraft,
} from "../../../../supabase/functions/_shared/officialWhatsApp";
import { MessagePreview } from "../BulkWhatsAppParts";
import { STOP_LINE, uploadBulkMedia } from "../bulkSend";
import { callOfficial } from "./officialApi";
import { PosterPicker } from "./PosterPicker";
import { usePosterUrl } from "./usePosterUrl";

const HEADERS: { id: HeaderType; label: string }[] = [
  { id: "IMAGE", label: "Photo" },
  { id: "VIDEO", label: "Video" },
  { id: "DOCUMENT", label: "PDF" },
  { id: "TEXT", label: "Heading" },
  { id: "NONE", label: "Only text" },
];

/** Ready offers, so a shop starts from a text Meta normally approves. */
const STARTERS: { label: string; name: string; body: string; examples: Record<string, string> }[] = [
  {
    label: "Festival sale",
    name: "Festival sale",
    body: "Hi {name}, our {festival} sale is on! Get {offer} on the whole shop till {last_day}. Come with your family.",
    examples: { festival: "Diwali", offer: "flat 20% off", last_day: "Sunday" },
  },
  {
    label: "New stock",
    name: "New stock",
    body: "Hi {name}, new stock has come to our shop: {items}. Visit us this week and see it first.",
    examples: { items: "party wear sarees and kids suits" },
  },
  {
    label: "We miss you",
    name: "We miss you",
    body: "Hi {name}, it has been a while since your last visit. Here is {offer} on your next bill, valid till {last_day}. See you soon!",
    examples: { offer: "10% off", last_day: "31 January" },
  },
];

const EMPTY = { name: "", language: "en", headerType: "IMAGE" as HeaderType, headerText: "", body: "", siteText: "", siteLink: "", callText: "", callPhone: "" };

/** Writes an offer once and sends it to Meta for approval; after that it is sent as often as wanted. */
export function OfficialTemplateDialog({
  organizationId,
  open,
  onOpenChange,
  onCreated,
}: {
  organizationId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (templateName: string) => void;
}) {
  const [d, setD] = useState(EMPTY);
  const [examples, setExamples] = useState<Record<string, string>>({ name: "Asha" });
  const [stopLine, setStopLine] = useState(true);
  const [poster, setPoster] = useState<File | OfficialMedia | null>(null);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const set = (patch: Partial<typeof EMPTY>) => setD((cur) => ({ ...cur, ...patch }));
  useEffect(() => {
    if (!open) return;
    setD(EMPTY);
    setExamples({ name: "Asha" });
    setPoster(null);
    setTried(false);
  }, [open]);

  const words = useMemo(() => placeholdersOf(d.body), [d.body]);
  const draft: OfficialTemplateDraft = {
    name: d.name,
    language: d.language,
    headerType: d.headerType,
    headerText: d.headerText,
    body: d.body,
    examples,
    footer: stopLine ? STOP_LINE : "",
    buttons: [
      ...(d.siteText.trim() || d.siteLink.trim() ? [{ type: "URL" as const, text: d.siteText, value: d.siteLink }] : []),
      ...(d.callText.trim() || d.callPhone.trim() ? [{ type: "PHONE_NUMBER" as const, text: d.callText, value: d.callPhone }] : []),
    ],
  };
  const needsPoster = d.headerType === "IMAGE" || d.headerType === "VIDEO" || d.headerType === "DOCUMENT";
  const problems = [...templateProblems(draft), ...(needsPoster && !poster ? ["Attach a sample poster. Meta checks it with the text"] : [])];

  const insert = (word: string) => {
    const at = bodyRef.current?.selectionStart ?? d.body.length;
    set({ body: `${d.body.slice(0, at)}{${word}}${d.body.slice(at)}` });
  };

  const submit = async () => {
    setTried(true);
    if (problems.length) return;
    setSaving(true);
    try {
      let media: OfficialMedia | null = null;
      if (needsPoster && poster) {
        media = poster instanceof File ? { url: await uploadBulkMedia(organizationId, poster), type: poster.type, name: poster.name } : poster;
        setPoster(media);
      }
      const res = await callOfficial<{ name: string; status: string }>(organizationId, "template-create", { draft, media });
      toast.success(
        res.status === "APPROVED" ? "Approved by Meta. You can send it now." : "Sent to Meta for approval. This often takes a few minutes, at most a day.",
      );
      onCreated(res.name);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send it to Meta");
    } finally {
      setSaving(false);
    }
  };

  const previewUrl = usePosterUrl(poster);

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="flex max-h-[94dvh] max-w-4xl flex-col gap-3">
        <DialogHeader>
          <DialogTitle>New offer for approval</DialogTitle>
          <DialogDescription>
            Meta approves the text once. After that you change only the words in {"{ }"} and the poster, and send it as often as you like.
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 items-start gap-4 overflow-y-auto pr-1 md:grid-cols-[minmax(0,1fr)_300px]">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="flex items-center gap-1 text-xs font-medium text-slate-600">
                <Sparkles className="h-3.5 w-3.5 text-amber-500" /> Start from
              </span>
              {STARTERS.map((s) => (
                <Button
                  key={s.label}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => {
                    set({ name: s.name, body: s.body });
                    setExamples((cur) => ({ ...cur, ...s.examples }));
                  }}
                >
                  {s.label}
                </Button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
              <div className="space-y-1">
                <Label htmlFor="offer-name" className="text-xs font-medium text-slate-600">Offer name (only you see it)</Label>
                <Input id="offer-name" value={d.name} maxLength={60} placeholder="Diwali sale" className="no-uppercase" onChange={(e) => set({ name: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="offer-language" className="text-xs font-medium text-slate-600">Language</Label>
                <select
                  id="offer-language"
                  value={d.language}
                  onChange={(e) => set({ language: e.target.value })}
                  className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                >
                  {TEMPLATE_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>{l.label}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-slate-600">On top of the message</Label>
              <div className="grid grid-cols-5 gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
                {HEADERS.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    aria-pressed={d.headerType === h.id}
                    onClick={() => {
                      if (h.id !== d.headerType) setPoster(null);
                      set({ headerType: h.id });
                    }}
                    className={cn("rounded-md px-1 py-1.5 transition", d.headerType === h.id ? "bg-white text-emerald-700 shadow-sm" : "text-slate-500 hover:text-slate-800")}
                  >
                    {h.label}
                  </button>
                ))}
              </div>
              {needsPoster && <PosterPicker headerType={d.headerType} value={poster} onChange={setPoster} emptyLabel="Attach a sample" />}
              {d.headerType === "TEXT" && (
                <Input value={d.headerText} maxLength={SHORT_MAX} placeholder="Diwali sale starts today" className="no-uppercase" onChange={(e) => set({ headerText: e.target.value })} />
              )}
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <Label htmlFor="offer-body" className="text-xs font-medium text-slate-600">Message</Label>
                <div className="flex items-center gap-1">
                  <span className="text-[11px] tabular-nums text-slate-400">{d.body.length}/{BODY_MAX}</span>
                  {["name", "offer", "last_day"].map((w) => (
                    <Button key={w} type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => insert(w)}>
                      <Plus className="mr-0.5 h-3 w-3" /> {`{${w}}`}
                    </Button>
                  ))}
                </div>
              </div>
              <Textarea
                id="offer-body"
                ref={bodyRef}
                value={d.body}
                rows={5}
                maxLength={BODY_MAX}
                className="no-uppercase text-sm leading-relaxed"
                placeholder="Hi {name}, get {offer} on everything till {last_day}. See you at the shop!"
                onChange={(e) => set({ body: e.target.value })}
              />
              <p className="text-[11px] text-slate-500">
                {"{name}"} becomes each customer's name. Any other word in {"{ }"}, like {"{offer}"}, you fill in when you send.
              </p>
            </div>
            {words.length > 0 && (
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-600">Samples for Meta's check</Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {words.map((w) => (
                    <div key={w} className="flex items-center gap-2">
                      <span className="w-24 shrink-0 truncate text-xs font-medium text-slate-600">{`{${w}}`}</span>
                      <Input
                        aria-label={`Sample for {${w}}`}
                        value={examples[w] ?? ""}
                        maxLength={100}
                        className="no-uppercase h-8 text-xs"
                        onChange={(e) => setExamples({ ...examples, [w]: e.target.value })}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-slate-600">Buttons under the message (optional)</Label>
              <div className="grid gap-2 sm:grid-cols-[130px_minmax(0,1fr)]">
                <Input value={d.siteText} maxLength={BUTTON_TEXT_MAX} placeholder="Shop online" aria-label="Website button text" className="no-uppercase h-8 text-xs" onChange={(e) => set({ siteText: e.target.value })} />
                <Input value={d.siteLink} placeholder="https://yourshop.com" aria-label="Website button link" className="no-uppercase h-8 text-xs" onChange={(e) => set({ siteLink: e.target.value })} />
                <Input value={d.callText} maxLength={BUTTON_TEXT_MAX} placeholder="Call us" aria-label="Call button text" className="no-uppercase h-8 text-xs" onChange={(e) => set({ callText: e.target.value })} />
                <Input value={d.callPhone} inputMode="tel" placeholder="9876543210" aria-label="Call button number" className="h-8 text-xs" onChange={(e) => set({ callPhone: e.target.value })} />
              </div>
            </div>
            <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-slate-50 px-2.5 py-2 text-xs text-slate-600">
              <input type="checkbox" checked={stopLine} onChange={(e) => setStopLine(e.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-600" />
              <span>
                Add <b>"{STOP_LINE}"</b> at the end. Fewer customers block you, so your quality at Meta stays good.
              </span>
            </label>
          </div>
          <MessagePreview
            text={fillTemplate({ headerText: d.headerType === "TEXT" ? d.headerText : null, body: d.body, footer: stopLine && d.body ? STOP_LINE : null }, examples, examples.name)}
            mediaName={needsPoster && poster ? poster.name : null}
            mediaPreview={poster && poster.type.startsWith("image/") ? previewUrl : null}
            buttons={draft.buttons.filter((b) => b.text.trim())}
            hint="With your samples"
          />
        </div>
        {tried && problems.length > 0 && (
          <ul className="list-disc rounded-lg bg-red-50 py-2 pl-7 pr-3 text-xs text-red-700">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={saving} onClick={() => void submit()}>
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}
            Send to Meta for approval
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
