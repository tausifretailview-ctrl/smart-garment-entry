import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { CalendarClock, ChevronRight, Copy, Link2, MessageCircleReply, Pause, Play, Plus, RotateCw, Search, Square, X } from "lucide-react";
import { BackBar, Empty } from "@/components/leadsapp/bits";
import {
  callBulkWhatsApp,
  CAMPAIGN_LIST_LIMIT,
  fetchCampaignMessage,
  fetchRecipients,
  useBulkCampaigns,
  useInboxChats,
  type BulkCampaign,
} from "@/components/bulk-whatsapp/bulkWhatsAppApi";
import { localInput, SCHEDULE_MAX_DAYS, scheduleTimeOk } from "@/components/bulk-whatsapp/BulkWhatsAppScheduled";
import { formatLinkedNumber } from "@/lib/data/orgGroupWhatsApp";
import { overlaysClosed } from "@/lib/overlayBack";
import { initials, num, percent, showPhone, whenWord } from "@/lib/waApp";
import { stripBulkExtras } from "@/utils/bulkWhatsAppContacts";
import { describeBulkFailure, groupBulkFailures, isRetryableBulkFailure } from "@/utils/bulkWhatsAppFailure";
import { useWaApp } from "./WaAppContext";
import { ConfirmSheet, Loading, MediaPart, Note, Retry, Ticks, WaSheet, WaText } from "./bits";
import { campaignWhen, isLive, recipientIn, StateBadge, waitsUntil, type RecipientFilter } from "./bulkParts";
import { campaignNote, isHeldBack } from "./bulkWords";

// ── All bulk sends ─────────────────────────────────────────────────────────────────────────

function CampaignCard({ c }: { c: BulkCampaign }) {
  const { today, userId, go } = useWaApp();
  const live = isLive(c) && !waitsUntil(c);
  const done = c.sent_count + c.failed_count;
  return (
    <button type="button" className="la-card la-card-tap la-plain" style={{ padding: "14px 16px" }} onClick={() => go(`bulk/${c.id}`)} data-testid="wa-campaign">
      <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span className="la-one" style={{ flex: 1, fontSize: 17.5, fontWeight: 700 }}>
          {c.name || "Bulk message"}
        </span>
        <StateBadge c={c} />
      </span>
      <span className="la-muted" style={{ display: "block", marginTop: 2, fontSize: 14.5 }}>
        {campaignWhen(c, today)}, {num(c.total_count)} {c.total_count === 1 ? "number" : "numbers"}{c.user_id !== userId ? ", by another login" : ""}
      </span>
      {live && (
        <span className="wa-progress" style={{ display: "block", marginTop: 10 }}>
          <span style={{ width: `${Math.min(100, (done / Math.max(1, c.total_count)) * 100)}%` }} />
        </span>
      )}
      {live && campaignNote(c) && <span style={{ display: "block", marginTop: 8, fontSize: 14.5, lineHeight: 1.35, color: isHeldBack(c) ? "#8A5200" : "var(--la-ink-3)" }}>{campaignNote(c)}</span>}
      {done > 0 && (
        <span style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6, marginTop: 11 }}>
          {(
            [
              ["Sent", c.sent_count],
              ["Delivered", c.delivered_count],
              ["Read", c.read_count],
              ["Not sent", c.failed_count],
            ] as const
          ).map(([label, n]) => (
            <span key={label}>
              <b style={{ display: "block", fontSize: 18, fontWeight: 700, lineHeight: 1.15, color: label === "Not sent" && n ? "#B3261A" : undefined }}>{num(n)}</b>
              <span className="la-muted" style={{ fontSize: 13.5 }}>
                {label}
              </span>
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

export function BulkScreen() {
  const { orgId, go, bulkLink, userId } = useWaApp();
  const query = useBulkCampaigns(orgId);
  const chats = useInboxChats(orgId, false).data ?? [];
  const unread = chats.filter((c) => c.unread_count > 0 && c.user_id === userId).length;
  const list = query.data ?? [];
  const waiting = list.filter((c) => waitsUntil(c)).sort((a, b) => waitsUntil(a)!.getTime() - waitsUntil(b)!.getTime());
  const rest = list.filter((c) => !waitsUntil(c));
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-bulk">
      <header style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 10, padding: "calc(env(safe-area-inset-top, 0px) + 16px) 16px 0" }}>
        <h1 className="la-h1" style={{ flex: 1 }}>
          Bulk messages
        </h1>
        <button type="button" className="la-ghost" onClick={() => go("inbox?show=bulk")}>
          <MessageCircleReply size={19} />
          Replies
          {unread > 0 && <span className="wa-count">{num(unread)}</span>}
        </button>
      </header>
      <main className="la-scroll" style={{ paddingTop: 14, paddingBottom: 96 }}>
        <div style={{ padding: "0 16px 14px" }}>
          {bulkLink.connected ? (
            <Note icon={<Link2 size={21} />} title={<span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span className="wa-dot wa-dot-on" />Your number is linked</span>} sub={bulkLink.number ? formatLinkedNumber(bulkLink.number) : undefined} onClick={() => go("link?number=bulk")} />
          ) : bulkLink.loggedOut || bulkLink.status === "qr" ? (
            <Note icon={<Link2 size={21} />} tone="bad" title="Link your WhatsApp to send" sub="With a code, no QR needed" onClick={() => go("link?number=bulk")} testId="wa-bulk-link" />
          ) : bulkLink.unreachable ? (
            <Note icon={<RotateCw size={21} />} tone="warn" title="Could not check your number" sub="Tap to try again" onClick={bulkLink.again} />
          ) : null}
        </div>
        {query.isPending ? (
          <Loading />
        ) : query.isError && !query.data ? (
          <Retry text="Could not load the bulk messages. Check the internet." onRetry={() => void query.refetch()} />
        ) : list.length === 0 ? (
          <Empty title="No bulk messages yet" text="Send an offer to many customers at once, from your own number.">
            <button type="button" className="la-cta" style={{ width: "100%", marginTop: 16 }} onClick={() => go("bulk/new")}>
              <Plus size={20} />
              New bulk message
            </button>
          </Empty>
        ) : (
          <>
            {waiting.length > 0 && (
              <>
                <h2 className="la-h2" style={{ paddingTop: 4 }}>
                  Will start later
                </h2>
                <div className="la-stack">
                  {waiting.map((c) => (
                    <CampaignCard key={c.id} c={c} />
                  ))}
                </div>
                {rest.length > 0 && <h2 className="la-h2">{rest.some(isLive) ? "Sending and sent" : "Sent"}</h2>}
              </>
            )}
            <div className="la-stack">
              {rest.map((c) => (
                <CampaignCard key={c.id} c={c} />
              ))}
            </div>
            {list.length >= CAMPAIGN_LIST_LIMIT && (
              <div className="la-muted" style={{ padding: "14px 20px 0", fontSize: 14.5, textAlign: "center" }}>
                The latest {CAMPAIGN_LIST_LIMIT} are shown.
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

// ── One bulk send ──────────────────────────────────────────────────────────────────────────

const FILTERS: ReadonlyArray<{ id: RecipientFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "delivered", label: "Delivered" },
  { id: "read", label: "Read" },
  { id: "failed", label: "Not sent" },
  { id: "waiting", label: "Waiting" },
];
const ROWS = 60;

function ScheduleSheet({ c, onClose }: { c: BulkCampaign; onClose: () => void }) {
  const { orgId, say, now } = useWaApp();
  const queryClient = useQueryClient();
  const [at, setAt] = useState(() => localInput(waitsUntil(c) ?? now));
  const [busy, setBusy] = useState(false);
  const time = at ? new Date(at) : null;
  const ok = scheduleTimeOk(time);
  const save = async () => {
    setBusy(true);
    try {
      await callBulkWhatsApp(orgId, "reschedule", { campaignId: c.id, startAt: time!.toISOString(), name: c.name });
      await queryClient.invalidateQueries({ queryKey: ["bulk-whatsapp-campaigns", orgId] });
      say("Time changed");
      onClose();
    } catch (e) {
      say(e instanceof Error ? e.message : "Not saved");
      setBusy(false);
    }
  };
  return (
    <WaSheet
      title="Change the time"
      onClose={onClose}
      footer={
        <button type="button" className="la-cta la-grow" disabled={!ok || busy} onClick={() => void save()}>
          Save
        </button>
      }
    >
      <label className="la-label" htmlFor="wa-reschedule">
        Start on
      </label>
      <input
        id="wa-reschedule"
        type="datetime-local"
        className="la-field"
        value={at}
        min={localInput(new Date(now.getTime() + 5 * 60_000))}
        max={localInput(new Date(now.getTime() + SCHEDULE_MAX_DAYS * 86_400_000))}
        onChange={(e) => setAt(e.target.value)}
      />
      {!ok && (
        <div role="alert" style={{ marginTop: 8, color: "#B3261A", fontSize: 15 }}>
          Pick a time later than now, up to {SCHEDULE_MAX_DAYS} days ahead.
        </div>
      )}
    </WaSheet>
  );
}

function CampaignView({ c }: { c: BulkCampaign }) {
  const { orgId, today, userId, isAdmin, go, back, say, setDraft } = useWaApp();
  const queryClient = useQueryClient();
  const live = isLive(c);
  const later = waitsUntil(c);
  const [filter, setFilter] = useState<RecipientFilter>("all");
  const [reason, setReason] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [max, setMax] = useState(ROWS);
  const [ask, setAsk] = useState<"stop" | "resend" | "time" | null>(null);
  const [busy, setBusy] = useState(false);

  const people = useQuery({
    queryKey: ["bulk-whatsapp-recipients", c.id],
    queryFn: () => fetchRecipients(c.id),
    // The whole list of numbers: often while it is being sent, else only for late ticks.
    refetchInterval: live && !later ? 15_000 : false,
    staleTime: 30_000,
  });
  const msg = useQuery({ queryKey: ["bulk-whatsapp-message", c.id], queryFn: () => fetchCampaignMessage(c.id), staleTime: Infinity });
  const all = useMemo(() => people.data ?? [], [people.data]);
  const reasons = useMemo(() => groupBulkFailures(all), [all]);
  const retryable = useMemo(() => all.filter((r) => r.status === "failed" && isRetryableBulkFailure(r.error)).length, [all]);
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    const digits = s.replace(/\D/g, "");
    return all.filter(
      (r) =>
        recipientIn(r, filter) &&
        (!reason || describeBulkFailure(r.error)?.label === reason) &&
        (!s || (r.name ?? "").toLowerCase().includes(s) || (digits.length >= 3 && r.phone.includes(digits))),
    );
  }, [all, filter, reason, search]);

  const done = c.sent_count + c.failed_count;
  const waiting = Math.max(0, c.total_count - done);
  const counts: Record<RecipientFilter, number> = { all: c.total_count, delivered: c.delivered_count, read: c.read_count, failed: c.failed_count, waiting };
  const pick = (f: RecipientFilter) => {
    setFilter(f);
    setReason(null);
    setMax(ROWS);
  };

  const control = async (action: "pause" | "resume" | "stop" | "resend-failed", done: string) => {
    setBusy(true);
    try {
      const res = await callBulkWhatsApp<{ campaignId?: string }>(orgId, action, { campaignId: c.id });
      await queryClient.invalidateQueries({ queryKey: ["bulk-whatsapp-campaigns", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["bulk-whatsapp-recipients", c.id] });
      setAsk(null);
      say(done);
      if (action === "resend-failed" && res.campaignId) void overlaysClosed().then(() => go(`bulk/${res.campaignId}`, { replace: true }));
    } catch (e) {
      setAsk(null);
      say(e instanceof Error ? e.message : "Not done");
    } finally {
      setBusy(false);
    }
  };

  const again = () => {
    const m = msg.data;
    if (!m) return;
    setDraft((d) => ({
      ...d,
      name: c.name,
      message: stripBulkExtras(m.message ?? ""),
      media: null,
      savedMedia: m.media_url && m.media_type ? { url: m.media_url, type: m.media_type, name: m.media_name || "Poster" } : null,
    }));
    say("Message copied. Choose who gets it.");
    go("bulk/new");
  };
  const canControl = c.user_id === userId || isAdmin;

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-campaign-view">
      <BackBar title={c.name || "Bulk message"} sub={campaignWhen(c, today)} onBack={() => back("bulk")}>
        <StateBadge c={c} />
      </BackBar>
      <main className="la-scroll" style={{ paddingBottom: 26 }}>
        <section className="wa-hero">
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <span style={{ fontSize: 44, fontWeight: 700, lineHeight: 1 }}>{num(c.sent_count)}</span>
            <span style={{ fontSize: 17, fontWeight: 600 }}>of {num(c.total_count)} sent</span>
          </div>
          <div className="wa-progress" style={{ marginTop: 12, background: "rgba(255,255,255,0.2)" }}>
            <span style={{ width: `${Math.min(100, (done / Math.max(1, c.total_count)) * 100)}%`, background: "#25D366" }} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 14 }}>
            {[
              { label: "Delivered", n: c.delivered_count, share: percent(c.delivered_count, c.sent_count) },
              { label: "Read", n: c.read_count, share: percent(c.read_count, c.sent_count) },
              { label: "Not sent", n: c.failed_count, share: null },
            ].map((s) => (
              <div key={s.label}>
                <b style={{ fontSize: 21, fontWeight: 700 }}>{num(s.n)}</b>
                {s.share !== null && c.sent_count > 0 && <span style={{ marginLeft: 5, fontSize: 14, color: "var(--wa-on-night)" }}>{s.share}%</span>}
                <span style={{ display: "block", fontSize: 14, color: "var(--wa-on-night)" }}>{s.label}</span>
              </div>
            ))}
          </div>
        </section>
        {campaignNote(c) && (
          <div style={{ padding: "12px 16px 0" }}>
            <Note icon={<CalendarClock size={21} />} tone={c.status === "failed" ? "bad" : "warn"} title={campaignNote(c)} />
          </div>
        )}
        {live && canControl && (
          <div className="la-grid-2" style={{ padding: "12px 16px 0" }}>
            {later ? (
              <button type="button" className="la-cta-2" disabled={busy} onClick={() => setAsk("time")}>
                <CalendarClock size={19} />
                Change time
              </button>
            ) : c.status === "running" ? (
              <button type="button" className="la-cta-2" disabled={busy} onClick={() => void control("pause", "Paused")}>
                <Pause size={19} />
                Pause
              </button>
            ) : (
              <button type="button" className="la-cta" disabled={busy} onClick={() => void control("resume", "Sending again")}>
                <Play size={19} />
                Go on
              </button>
            )}
            <button type="button" className="la-cta-2" style={{ color: "#B3261A", borderColor: "#EBC4BF" }} disabled={busy} onClick={() => setAsk("stop")}>
              {later ? <X size={20} /> : <Square size={17} />}
              {later ? "Cancel it" : "Stop"}
            </button>
          </div>
        )}

        {msg.data && (msg.data.message || msg.data.media_url) && (
          <section className="la-panel" style={{ padding: 0, overflow: "hidden" }}>
            <div className="wa-chatbg" style={{ padding: "14px 14px 16px" }}>
              <div className="wa-bubble">
                <MediaPart url={msg.data.media_url} type={msg.data.media_type} name={msg.data.media_name} />
                <WaText text={msg.data.message} />
              </div>
            </div>
            <button type="button" className="la-cb" style={{ width: "100%", borderTop: "1px solid var(--la-line)", color: "var(--la-violet-ink)" }} onClick={again}>
              <Copy size={18} />
              Use this message again
            </button>
          </section>
        )}

        {reasons.length > 0 && (
          <section className="la-panel" style={{ paddingBottom: 8 }} data-testid="wa-campaign-reasons">
            <h2 style={{ marginBottom: 2 }}>Why {num(c.failed_count)} did not go</h2>
            {reasons.map(({ reason: r, count }) => (
              <button
                key={r.label}
                type="button"
                className="la-line-btn"
                aria-pressed={reason === r.label}
                onClick={() => {
                  setFilter("failed");
                  setReason(reason === r.label ? null : r.label);
                  setMax(ROWS);
                }}
              >
                <span style={{ flex: 1, padding: "9px 0" }}>
                  <span style={{ display: "block", fontSize: 16.5 }}>{r.label}</span>
                  <span className="la-muted" style={{ display: "block", fontSize: 14.5, fontWeight: 400, lineHeight: 1.35 }}>
                    {r.hint}
                  </span>
                </span>
                <b style={{ fontSize: 17 }}>{num(count)}</b>
                <ChevronRight size={19} color="#667781" style={{ transform: reason === r.label ? "rotate(90deg)" : undefined }} />
              </button>
            ))}
            {!live && retryable > 0 && canControl && (
              <button type="button" className="la-cta" style={{ width: "100%", margin: "8px 0" }} onClick={() => setAsk("resend")}>
                <RotateCw size={19} />
                Send again to {num(retryable)}
              </button>
            )}
          </section>
        )}

        <h2 className="la-h2">Numbers</h2>
        <div className="la-side-scroll" style={{ padding: "0 16px 10px" }}>
          {FILTERS.filter((f) => f.id === "all" || counts[f.id] > 0).map((f) => (
            <button key={f.id} type="button" className="la-chip" aria-pressed={filter === f.id} onClick={() => pick(f.id)}>
              {f.label}
              <span style={{ opacity: 0.8, fontWeight: 500 }}>{num(counts[f.id])}</span>
            </button>
          ))}
        </div>
        {all.length > 12 && (
          <div style={{ padding: "0 16px 12px" }}>
            <label className="la-search">
              <Search size={20} />
              <input type="search" className="no-uppercase" aria-label="Search numbers" placeholder="Name or mobile" value={search} onChange={(e) => (setSearch(e.target.value), setMax(ROWS))} />
            </label>
          </div>
        )}
        {reason && (
          <div style={{ padding: "0 16px 12px" }}>
            <button type="button" className="la-ghost" onClick={() => setReason(null)}>
              {reason}
              <X size={17} />
            </button>
          </div>
        )}
        {people.isPending ? (
          <Loading />
        ) : people.isError && !all.length ? (
          <Retry text="Could not load the numbers." onRetry={() => void people.refetch()} />
        ) : rows.length === 0 ? (
          <Empty text="No number here." />
        ) : (
          <div className="wa-list">
            {rows.slice(0, max).map((r) => {
              const bad = r.status === "failed" || r.status === "skipped";
              const at = r.read_at ?? r.delivered_at ?? r.sent_at;
              return (
                <div key={r.id} className="wa-msg" style={{ minHeight: 64 }}>
                  <span className="wa-ava" style={bad ? { background: "#FDEAE7", color: "#B3261A" } : undefined}>
                    {initials(r.name) || r.phone.slice(-2)}
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="la-one" style={{ display: "block", fontSize: 16.5, fontWeight: 650 }}>
                      {r.name || showPhone(r.phone)}
                    </span>
                    <span className="la-one" style={{ display: "block", fontSize: 14.5, color: r.status === "failed" ? "#B3261A" : "var(--la-ink-3)" }}>
                      {r.status === "failed" ? (describeBulkFailure(r.error)?.label ?? "Send failed") : r.status === "skipped" ? "Stopped before this number" : r.name ? showPhone(r.phone) : at ? whenWord(at, today) : "Waiting"}
                    </span>
                  </span>
                  {r.status !== "skipped" && <Ticks status={r.status} />}
                </div>
              );
            })}
          </div>
        )}
        {rows.length > max && (
          <div style={{ display: "flex", justifyContent: "center", paddingTop: 14 }}>
            <button type="button" className="la-ghost" onClick={() => setMax(max + ROWS * 2)}>
              Show more ({num(rows.length - max)})
            </button>
          </div>
        )}
      </main>
      {ask === "stop" && (
        <ConfirmSheet
          title={later ? "Cancel this message?" : "Stop sending?"}
          text={later ? "No number will get it." : `${num(waiting)} ${waiting === 1 ? "number has" : "numbers have"} not got it yet. They will be left out.`}
          action={later ? "Cancel the message" : "Stop"}
          danger
          busy={busy}
          onClose={() => setAsk(null)}
          onYes={() => void control("stop", later ? "Cancelled" : "Stopped")}
        />
      )}
      {ask === "resend" && (
        <ConfirmSheet
          title={`Send again to ${num(retryable)}?`}
          text="They get the same message as a new bulk send. Numbers without WhatsApp and customers who said STOP are left out."
          action="Send again"
          busy={busy}
          onClose={() => setAsk(null)}
          onYes={() => void control("resend-failed", `Sending again to ${num(retryable)}`)}
        />
      )}
      {ask === "time" && <ScheduleSheet c={c} onClose={() => setAsk(null)} />}
    </div>
  );
}

export function CampaignScreen() {
  const { id = "" } = useParams<{ id: string }>();
  const { orgId, back } = useWaApp();
  const query = useBulkCampaigns(orgId);
  const c = query.data?.find((x) => x.id === id);
  if (c) return <CampaignView key={c.id} c={c} />;
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
      <BackBar title="Bulk message" onBack={() => back("bulk")} />
      {query.isPending || query.isFetching ? <Loading /> : <Retry text="This bulk message was not found." onRetry={() => void query.refetch()} />}
    </div>
  );
}
