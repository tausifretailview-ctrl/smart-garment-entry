import { useEffect, useMemo, useState, type ReactNode } from "react";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CheckCircle2, Clock, FileText, Loader2, Plus, RefreshCw, Send, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { BulkContact } from "@/utils/bulkWhatsAppContacts";
import { campaignParams, fillTemplate, messagingLimit, type OfficialTemplate } from "../../../../supabase/functions/_shared/officialWhatsApp";
import { MessagePreview, StepTitle } from "../BulkWhatsAppParts";
import { SCHEDULE_MAX_DAYS, ScheduledCampaigns, localInput, scheduleTimeOk } from "../BulkWhatsAppScheduled";
import { uploadBulkMedia } from "../bulkSend";
import { ManagerLink, OfficialAccountCard } from "./OfficialAccountCard";
import { OfficialTemplateDialog } from "./OfficialTemplateDialog";
import {
  callOfficial,
  META_PRICING_URL,
  OFFER_PRICE_INR,
  officialStatusKey,
  officialTemplatesKey,
  useOfficialTemplates,
  type OfficialStatus,
} from "./officialApi";
import { PosterPicker } from "./PosterPicker";
import { usePosterUrl, type Poster } from "./usePosterUrl";

type OpenStatus = Extract<OfficialStatus, { available: true }>;

const STATUS: Record<string, { label: string; tone: string; icon: typeof Clock }> = {
  APPROVED: { label: "Approved", tone: "bg-emerald-50 text-emerald-700", icon: CheckCircle2 },
  PENDING: { label: "Meta is checking", tone: "bg-sky-50 text-sky-700", icon: Clock },
  IN_APPEAL: { label: "Meta is checking", tone: "bg-sky-50 text-sky-700", icon: Clock },
  REJECTED: { label: "Not approved", tone: "bg-red-50 text-red-700", icon: XCircle },
  PAUSED: { label: "Paused by Meta", tone: "bg-amber-50 text-amber-800", icon: XCircle },
  DISABLED: { label: "Stopped by Meta", tone: "bg-red-50 text-red-700", icon: XCircle },
};
const statusOf = (t: OfficialTemplate) => STATUS[t.status] ?? { label: t.status.toLowerCase().replace(/_/g, " "), tone: "bg-slate-100 text-slate-600", icon: Clock };
const title = (t: OfficialTemplate) => t.name.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: n < 100 ? 2 : 0 })}`;

/**
 * Sending through the shop's official WhatsApp API: connect, pick an approved offer, fill its words, send.
 * The number list (step 2) is the same one the linked number uses and comes from the workspace.
 */
export function OfficialSend({
  organizationId,
  status,
  contacts,
  numbersStep,
  previewTopClass,
  onSent,
  onOpenReports,
}: {
  organizationId: string;
  status: OpenStatus;
  contacts: BulkContact[];
  numbersStep: ReactNode;
  previewTopClass: string;
  onSent: () => void;
  onOpenReports?: () => void;
}) {
  const queryClient = useQueryClient();
  const connected = Boolean(status.account?.connected);
  const templates = useOfficialTemplates(organizationId, connected);
  const list = useMemo(() => templates.data?.templates ?? [], [templates.data]);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [poster, setPoster] = useState<Poster>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [later, setLater] = useState(false);
  const [sendAt, setSendAt] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);

  const picked = list.find((t) => t.id === pickedId && t.status === "APPROVED" && !t.unsupported) ?? null;
  const needsPoster = Boolean(picked && picked.headerType !== "NONE" && picked.headerType !== "TEXT");
  const words = picked ? campaignParams(picked) : [];
  const lastPosters = templates.data?.media;
  useEffect(() => {
    setValues({});
    setPoster((picked && lastPosters?.[picked.name]) || null);
    // Only when another offer is picked: a refresh of the list must not wipe what is typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked?.id]);

  const posterUrl = usePosterUrl(poster);
  const preview = picked ? fillTemplate(picked, values, contacts[0]?.name ?? "Ravi") : "";
  const when = later && sendAt ? new Date(sendAt) : null;
  const whenOk = !later || scheduleTimeOk(when);
  const count = contacts.length;
  const limit = messagingLimit(status.account?.messagingLimit);
  const roomToday = limit === null ? Infinity : Math.max(0, limit - status.usedToday);
  const cost = count * OFFER_PRICE_INR;

  const blocked = !connected
    ? "Connect the official WhatsApp API above first"
    : !picked
      ? "Pick an approved offer"
      : words.some((w) => !values[w]?.trim())
        ? `Fill in ${words.filter((w) => !values[w]?.trim()).map((w) => `{${w}}`).join(", ")}`
        : needsPoster && !poster
          ? "Attach the poster"
          : !count
            ? "Add numbers to send"
            : !whenOk
              ? `Pick a time later than now, up to ${SCHEDULE_MAX_DAYS} days ahead`
              : null;

  const refreshTemplates = () => queryClient.invalidateQueries({ queryKey: officialTemplatesKey(organizationId) });

  const remove = async (t: OfficialTemplate) => {
    if (!window.confirm(`Delete "${title(t)}" from your WhatsApp account?\n\nMeta keeps the name blocked for 30 days.`)) return;
    setDeleting(t.id);
    try {
      await callOfficial(organizationId, "template-delete", { id: t.id, name: t.name });
      await refreshTemplates();
      toast.success("Offer deleted");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete it");
    } finally {
      setDeleting(null);
    }
  };

  const send = async () => {
    if (!picked) return;
    setSending(true);
    try {
      let media = null;
      if (needsPoster && poster) {
        media = poster instanceof File ? { url: await uploadBulkMedia(organizationId, poster), type: poster.type, name: poster.name } : poster;
        // A second try after an error sends the same file, so the "already sending" guard recognises it.
        setPoster(media);
      }
      const res = await callOfficial<{ total: number; unsubscribed: number; alreadySent: number }>(organizationId, "create", {
        name: name.trim() || title(picked),
        templateName: picked.name,
        language: picked.language,
        values,
        media,
        recipients: contacts,
        startAt: when ? when.toISOString() : null,
      });
      const left = [
        res.unsubscribed ? `${res.unsubscribed} unsubscribed left out.` : "",
        res.alreadySent ? `${res.alreadySent} already getting this offer left out.` : "",
      ].filter(Boolean);
      toast.success(
        [
          when ? `Scheduled for ${format(when, "dd MMM, hh:mm a")} to ${res.total} numbers.` : `Sending to ${res.total} numbers.`,
          ...left,
          "You can close this page; it keeps sending.",
        ].join(" "),
        { action: onOpenReports ? { label: "See report", onClick: onOpenReports } : undefined },
      );
      setName("");
      setLater(false);
      onSent();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["bulk-whatsapp-campaigns", organizationId] }),
        queryClient.invalidateQueries({ queryKey: officialStatusKey(organizationId) }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not start sending");
    } finally {
      setSending(false);
      setConfirmOpen(false);
    }
  };

  return (
    <>
      <OfficialAccountCard organizationId={organizationId} status={status} />
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid min-w-0 items-start gap-3 2xl:grid-cols-2">
          <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <StepTitle
              step={1}
              title="Offer"
              hint="Text approved by Meta, with your words and poster"
              action={
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="h-7 w-7"
                    title="Check approvals again"
                    disabled={!connected || templates.isFetching}
                    onClick={() => void refreshTemplates()}
                  >
                    <RefreshCw className={cn("h-3.5 w-3.5", templates.isFetching && "animate-spin")} />
                  </Button>
                  <Button type="button" size="sm" className="h-7 bg-emerald-600 text-xs text-white hover:bg-emerald-700" disabled={!connected} onClick={() => setNewOpen(true)}>
                    <Plus className="mr-1 h-3.5 w-3.5" /> New offer
                  </Button>
                </div>
              }
            />
            {!connected ? (
              <p className="rounded-lg bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">
                Your offers show here once the official WhatsApp API is connected above.
              </p>
            ) : templates.isLoading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
              </div>
            ) : templates.error ? (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{templates.error.message}</p>
            ) : !list.length ? (
              <button
                type="button"
                onClick={() => setNewOpen(true)}
                className="w-full rounded-lg border-2 border-dashed border-slate-200 px-3 py-6 text-center text-sm text-slate-500 transition hover:border-emerald-300 hover:bg-emerald-50/50"
              >
                <span className="block font-semibold text-slate-700">Write your first offer</span>
                Start from a ready text. Meta approves it once, then you send it as often as you like.
              </button>
            ) : (
              <div className="max-h-80 space-y-2 overflow-y-auto pr-0.5" role="radiogroup" aria-label="Offers">
                {list.map((t) => {
                  const s = statusOf(t);
                  const usable = t.status === "APPROVED" && !t.unsupported;
                  const thumb = lastPosters?.[t.name];
                  const active = picked?.id === t.id;
                  return (
                    <div
                      key={t.id}
                      className={cn("flex items-start gap-2.5 rounded-lg border p-2.5", active ? "border-emerald-500 bg-emerald-50/60 ring-2 ring-emerald-500/20" : "border-slate-200 bg-white")}
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={!usable}
                        onClick={() => setPickedId(t.id)}
                        className="flex min-w-0 flex-1 items-start gap-2.5 text-left disabled:cursor-default"
                      >
                        {thumb?.type.startsWith("image/") ? (
                          <img src={thumb.url} alt="" className="h-12 w-12 shrink-0 rounded-md bg-slate-100 object-cover" />
                        ) : (
                          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-400">
                            <FileText className="h-5 w-5" />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-slate-800">{title(t)}</span>
                            <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium", s.tone)}>
                              <s.icon className="h-3 w-3" /> {s.label}
                            </span>
                          </span>
                          <span className="line-clamp-2 text-xs text-slate-500">{t.body}</span>
                          {(t.reason || t.unsupported) && <span className="mt-0.5 block text-[11px] text-red-700">{t.reason ?? t.unsupported}</span>}
                        </span>
                      </button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 shrink-0 text-slate-400 hover:text-destructive"
                        title="Delete this offer"
                        disabled={deleting === t.id}
                        onClick={() => void remove(t)}
                      >
                        {deleting === t.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
            {picked && (
              <div className="space-y-3 border-t border-slate-100 pt-3">
                {words.length > 0 && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {words.map((w) => (
                      <div key={w} className="space-y-1">
                        <Label htmlFor={`word-${w}`} className="text-xs font-medium text-slate-600">{`{${w}}`}</Label>
                        <Input
                          id={`word-${w}`}
                          value={values[w] ?? ""}
                          maxLength={200}
                          placeholder={/^\d+$/.test(w) ? "Text, or {name} for the customer's name" : "Text for this offer"}
                          className="no-uppercase"
                          onChange={(e) => setValues({ ...values, [w]: e.target.value })}
                        />
                      </div>
                    ))}
                  </div>
                )}
                {needsPoster && (
                  <div className="space-y-1">
                    <Label className="text-xs font-medium text-slate-600">Poster for this offer</Label>
                    <PosterPicker headerType={picked.headerType} value={poster} onChange={setPoster} />
                  </div>
                )}
                <div className="space-y-1">
                  <Label htmlFor="official-campaign" className="text-xs font-medium text-slate-600">Campaign name (for the report)</Label>
                  <Input id="official-campaign" value={name} maxLength={120} placeholder={title(picked)} className="no-uppercase" onChange={(e) => setName(e.target.value)} />
                </div>
              </div>
            )}
          </section>
          {numbersStep}
        </div>

        <aside className={cn("space-y-3 lg:sticky", previewTopClass)}>
          <MessagePreview
            text={preview}
            mediaName={needsPoster ? (poster?.name ?? null) : null}
            mediaPreview={needsPoster && poster?.type.startsWith("image/") ? posterUrl : null}
            buttons={picked?.buttons}
            emptyText="Pick an approved offer to see the preview"
          />
          <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-white p-3 shadow-sm">
            <div className="text-sm text-slate-700">
              {count ? (
                <>
                  <b className="tabular-nums">{count.toLocaleString("en-IN")}</b> numbers · about <b className="tabular-nums">{rupees(cost)}</b>
                </>
              ) : (
                <span className="text-slate-500">Add numbers to send</span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
              {[false, true].map((mode) => (
                <button
                  key={String(mode)}
                  type="button"
                  aria-pressed={later === mode}
                  onClick={() => {
                    setLater(mode);
                    if (mode && !sendAt) setSendAt(localInput(new Date(Date.now() + 60 * 60 * 1000)));
                  }}
                  className={cn("flex items-center justify-center gap-1 rounded-md px-1 py-1.5 transition", later === mode ? "bg-white text-emerald-700 shadow-sm" : "text-slate-500 hover:text-slate-800")}
                >
                  {mode ? <CalendarClock className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}
                  {mode ? "Schedule" : "Send now"}
                </button>
              ))}
            </div>
            {later && (
              <Input
                type="datetime-local"
                aria-label="Send at"
                value={sendAt}
                min={localInput(new Date(Date.now() + 5 * 60 * 1000))}
                max={localInput(new Date(Date.now() + SCHEDULE_MAX_DAYS * 24 * 60 * 60 * 1000))}
                onChange={(e) => setSendAt(e.target.value)}
                className="h-9 text-sm"
              />
            )}
            {connected && limit !== null && count > roomToday && (
              <p className="rounded-md bg-sky-50 px-2 py-1.5 text-[11px] text-sky-800">
                Meta allows {limit.toLocaleString("en-IN")} customers a day on your number.{" "}
                {roomToday ? `${roomToday.toLocaleString("en-IN")} go now, the rest go by themselves over the next days.` : "Today's are used, so these go by themselves from tomorrow."} The
                limit grows with good sending.
              </p>
            )}
            <Button
              type="button"
              className="h-10 w-full bg-gradient-to-r from-emerald-600 to-teal-600 px-5 text-white shadow-sm hover:from-emerald-700 hover:to-teal-700"
              disabled={blocked !== null || sending}
              onClick={() => setConfirmOpen(true)}
            >
              {sending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : later ? <CalendarClock className="mr-1.5 h-4 w-4" /> : <Send className="mr-1.5 h-4 w-4" />}
              {later ? "Schedule for" : "Send to"} {count.toLocaleString("en-IN")} numbers
            </Button>
            {blocked && <p className="text-center text-[11px] text-amber-700">{blocked}</p>}
          </div>
          <ScheduledCampaigns organizationId={organizationId} />
          <div className="space-y-1 rounded-xl border border-slate-200 bg-white p-3 text-[11px] leading-relaxed text-slate-500">
            <p>
              Meta charges about {rupees(OFFER_PRICE_INR)} per delivered offer in India with GST, straight to your payment method. Ezzy ERP does not add anything.{" "}
              <a href={META_PRICING_URL} target="_blank" rel="noreferrer" className="font-medium text-emerald-700 hover:underline">
                Meta's price list
              </a>
            </p>
            <p>Replies come to the Inbox here. You can type an answer for 24 hours after the customer writes.</p>
            <ManagerLink label="Bills and payment at Meta" />
          </div>
        </aside>
      </div>

      <OfficialTemplateDialog organizationId={organizationId} open={newOpen} onOpenChange={setNewOpen} onCreated={() => void refreshTemplates()} />

      <AlertDialog open={confirmOpen} onOpenChange={(o) => !sending && setConfirmOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {when ? `Schedule for ${count.toLocaleString("en-IN")} numbers?` : `Send to ${count.toLocaleString("en-IN")} numbers?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {when ? `Starts ${format(when, "dd MMM yyyy, hh:mm a")}. ` : ""}Meta will charge your payment method about {rupees(cost)} when all are delivered. It keeps sending even if you close
              this page. You can pause or stop it from the report.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={sending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={sending}
              onClick={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              {sending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              {when ? "Schedule" : "Start sending"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
