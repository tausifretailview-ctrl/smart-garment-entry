import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { Ban, Check, CheckCheck, FileText, Megaphone, MoreVertical, RotateCw, Search, SendHorizontal, Tag } from "lucide-react";
import { BackBar, Chip, Empty, WaIcon } from "@/components/leadsapp/bits";
import {
  callBulkWhatsApp,
  fetchCampaignMessage,
  fetchInboxMessages,
  fetchPhoneCampaignSends,
  fetchPhoneOptOut,
  useBulkCampaigns,
  useInboxChats,
  type InboxChat,
} from "@/components/bulk-whatsapp/bulkWhatsAppApi";
import { overlaysClosed } from "@/lib/overlayBack";
import { chatNumber, clock, dayText, dayWord, initials, num, showPhone } from "@/lib/waApp";
import { buildChatTimeline, filterInboxChats, inboxTagList, type TimelineCampaign, type TimelineItem } from "@/utils/bulkWhatsAppInbox";
import { useWaApp } from "./WaAppContext";
import { ConfirmSheet, Loading, MediaPart, Retry, Ticks, WaSheet, WaText } from "./bits";

const MEDIA_WORD: Record<string, string> = { image: "Photo", video: "Video", audio: "Voice message", document: "File", sticker: "Sticker", location: "Location", contact: "Contact" };

/** Customers who answered a bulk message, the latest first. */
export function RepliesScreen({ tab }: { tab: boolean }) {
  const { orgId, today, back, go } = useWaApp();
  const query = useInboxChats(orgId, true);
  const chats = useMemo(() => query.data ?? [], [query.data]);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const tags = useMemo(() => inboxTagList(chats).filter((t) => chats.some((c) => c.tags.some((x) => x.toLowerCase() === t.toLowerCase()))), [chats]);
  const unread = chats.filter((c) => c.unread_count > 0).length;
  const shown = useMemo(() => filterInboxChats(chats, filter, search), [chats, filter, search]);
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-replies">
      {tab ? (
        <header style={{ flexShrink: 0, padding: "calc(env(safe-area-inset-top, 0px) + 16px) 16px 0" }}>
          <h1 className="la-h1">Replies</h1>
        </header>
      ) : (
        <BackBar title="Replies" sub="To your bulk messages" onBack={() => back("bulk")} />
      )}
      {chats.length > 0 && (
        <div style={{ flexShrink: 0, padding: "12px 16px 0" }}>
          <label className="la-search">
            <Search size={20} />
            <input type="search" className="no-uppercase" aria-label="Search replies" placeholder="Name, mobile or words" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <div className="la-side-scroll" style={{ margin: "10px -16px 0", padding: "0 16px 10px" }}>
            <Chip on={filter === "all"} onClick={() => setFilter("all")}>
              All
            </Chip>
            <Chip on={filter === "unread"} onClick={() => setFilter("unread")}>
              Not read {unread > 0 && num(unread)}
            </Chip>
            {tags.map((t) => (
              <Chip key={t} on={filter === t} onClick={() => setFilter(t)}>
                {t}
              </Chip>
            ))}
          </div>
        </div>
      )}
      <main className="la-scroll" style={{ paddingBottom: 24, paddingTop: chats.length ? 0 : 6 }}>
        {query.isPending ? (
          <Loading />
        ) : query.isError && !query.data ? (
          <Retry text="Could not load the replies. Check the internet." onRetry={() => void query.refetch()} />
        ) : chats.length === 0 ? (
          <Empty title="No replies yet" text="When customers answer your bulk messages, their chats show here." />
        ) : shown.length === 0 ? (
          <Empty text="No chat here. Change the search or the filter." />
        ) : (
          <div className="wa-list">
            {shown.map((c) => {
              const day = dayText(new Date(c.last_message_at));
              return (
                <button key={c.id} type="button" className="wa-msg" onClick={() => go(`bulk/replies/${c.id}`)} data-testid="wa-chat">
                  <span className="wa-ava">{initials(c.name) || c.phone.slice(-2)}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                      <span className="la-one" style={{ flex: 1, fontSize: 17, fontWeight: c.unread_count ? 750 : 650 }}>
                        {c.name || showPhone(c.phone)}
                      </span>
                      <span style={{ flexShrink: 0, fontSize: 13.5, fontWeight: c.unread_count ? 700 : 400, color: c.unread_count ? "var(--la-violet-ink)" : "var(--la-ink-3)" }}>{day === today ? clock(c.last_message_at) : dayWord(day, today)}</span>
                    </span>
                    <span style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 1 }}>
                      {c.last_direction === "out" && <CheckCheck size={16} color="#667781" />}
                      <span className="la-one la-muted" style={{ flex: 1, fontSize: 15 }}>
                        {c.last_message_preview ?? ""}
                      </span>
                      {c.unread_count > 0 && <span className="wa-count">{c.unread_count}</span>}
                    </span>
                    {c.tags.length > 0 && (
                      <span className="la-one" style={{ display: "block", marginTop: 3, fontSize: 13.5, fontWeight: 650, color: "var(--la-violet-ink)" }}>
                        {c.tags.join(", ")}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

function Bubble({ item }: { item: TimelineItem }) {
  const mine = item.kind === "campaign" || item.direction === "out";
  return (
    <div className={`wa-bubble${mine ? "" : " wa-bubble-in"}`} style={{ marginBottom: 6 }}>
      {item.kind === "campaign" && (
        <span style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 4, fontSize: 13, fontWeight: 700, color: "var(--la-violet-deep)" }}>
          <Megaphone size={14} />
          <span className="la-one">{item.campaignName}</span>
        </span>
      )}
      {item.kind === "campaign" && <MediaPart url={item.mediaUrl} type={item.mediaType} />}
      {item.kind === "message" && item.mediaType && (
        <span className="wa-file">
          <FileText size={19} />
          <span style={{ flex: 1 }}>{MEDIA_WORD[item.mediaType] ?? "File"}{item.direction === "in" ? ", open it in WhatsApp" : ""}</span>
        </span>
      )}
      {item.text && <WaText text={item.text} />}
      <span className="wa-bubble-foot">
        {clock(item.at)}
        {mine && <Ticks status={item.status} size={15} />}
      </span>
      {item.status === "failed" && <span style={{ display: "block", fontSize: 13.5, color: "#B3261A" }}>Not sent{item.error ? `: ${item.error}` : ""}</span>}
    </div>
  );
}

function Chat({ chat, tags }: { chat: InboxChat; tags: string[] }) {
  const { orgId, userId, today, back, say } = useWaApp();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [more, setMore] = useState(false);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newTag, setNewTag] = useState("");
  const list = useRef<HTMLElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const mine = chat.user_id === userId;
  const listKey = useMemo(() => ["bulk-whatsapp-inbox", orgId], [orgId]);

  const campaigns = useBulkCampaigns(orgId).data;
  const messages = useQuery({ queryKey: ["bulk-whatsapp-inbox-messages", chat.id], queryFn: () => fetchInboxMessages(chat.id), refetchInterval: 6000 });
  const campaignIds = useMemo(() => (campaigns ?? []).map((c) => c.id), [campaigns]);
  const sends = useQuery({
    queryKey: ["bulk-whatsapp-inbox-sends", chat.phone, campaignIds.length, campaignIds[0] ?? ""],
    queryFn: () => fetchPhoneCampaignSends(chat.phone, campaignIds),
    enabled: !!campaigns,
    staleTime: 30_000,
  });
  const optOutKey = ["bulk-whatsapp-optout", orgId, chat.phone];
  const optOut = useQuery({ queryKey: optOutKey, queryFn: () => fetchPhoneOptOut(orgId, chat.phone), staleTime: 15_000 }).data ?? null;
  const sentIds = useMemo(() => [...new Set((sends.data ?? []).map((s) => s.campaign_id))], [sends.data]);
  const bodies = useQueries({ queries: sentIds.map((id) => ({ queryKey: ["bulk-whatsapp-message", id], queryFn: () => fetchCampaignMessage(id), staleTime: Infinity })) });
  const timeline = (() => {
    const map = new Map<string, TimelineCampaign>();
    sentIds.forEach((id, i) => {
      const c = campaigns?.find((x) => x.id === id);
      const body = bodies[i]?.data;
      if (c) map.set(id, { name: c.name, created_at: c.created_at, message: body?.message ?? "", media_url: body?.media_url ?? null, media_type: body?.media_type ?? null });
    });
    return buildChatTimeline(messages.data ?? [], sends.data ?? [], map);
  })();

  // Opening the chat marks it read.
  useEffect(() => {
    if (chat.unread_count <= 0) return;
    void callBulkWhatsApp(orgId, "inbox-read", { chatId: chat.id })
      .then(() => queryClient.invalidateQueries({ queryKey: listKey }))
      .catch(() => undefined);
  }, [chat.id, chat.unread_count, orgId, queryClient, listKey]);
  // The newest message is in view.
  const loadedBodies = bodies.filter((b) => b.data).length;
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [timeline.length, loadedBodies]);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      await callBulkWhatsApp(orgId, "inbox-send", { chatId: chat.id, text });
      setDraft("");
    } catch (e) {
      const m = e instanceof Error ? e.message : "Not sent";
      say(/not connected/i.test(m) ? "Your number is not linked. Link it, then answer again." : m);
    } finally {
      setSending(false);
      void queryClient.invalidateQueries({ queryKey: ["bulk-whatsapp-inbox-messages", chat.id] });
      void queryClient.invalidateQueries({ queryKey: listKey });
    }
  };
  const setTags = async (next: string[]) => {
    const put = (t: string[]) => queryClient.setQueryData<InboxChat[] | null>(listKey, (old) => old?.map((c) => (c.id === chat.id ? { ...c, tags: t } : c)) ?? old);
    const before = chat.tags;
    put(next);
    try {
      await callBulkWhatsApp(orgId, "inbox-tags", { chatId: chat.id, tags: next });
    } catch (e) {
      put(before);
      say(e instanceof Error ? e.message : "Not saved");
    }
  };
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const toggle = (t: string) => void setTags(chat.tags.some((x) => same(x, t)) ? chat.tags.filter((x) => !same(x, t)) : [...chat.tags, t]);
  const block = async (unsubscribe: boolean) => {
    setBusy(true);
    try {
      await callBulkWhatsApp(orgId, "inbox-optout", { chatId: chat.id, unsubscribe });
      say(unsubscribe ? "No more bulk messages go to this number" : "This number gets bulk messages again");
    } catch (e) {
      say(e instanceof Error ? e.message : "Not saved");
    } finally {
      setBusy(false);
      setAsk(false);
      void queryClient.invalidateQueries({ queryKey: optOutKey });
    }
  };

  const name = chat.name || showPhone(chat.phone);
  let last = "";
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-chat-view">
      <BackBar title={name} sub={chat.name ? showPhone(chat.phone) : undefined} onBack={() => back("bulk/replies")}>
        <a className="la-backbtn" href={`https://wa.me/${chatNumber(chat.phone)}`} target="_blank" rel="noreferrer" aria-label="Open in WhatsApp">
          <WaIcon size={21} />
        </a>
        <button type="button" className="la-mini" style={{ width: 34 }} aria-label="More" onClick={() => setMore(true)}>
          <MoreVertical size={22} />
        </button>
      </BackBar>
      {optOut && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 16px", background: "#FDEAE7", color: "#8F1D13", fontSize: 14.5 }}>
          <Ban size={18} />
          <span style={{ flex: 1 }}>{optOut.source === "manual" ? "Blocked" : "Said STOP"}. Bulk messages do not go here.</span>
          <button type="button" className="la-plain" style={{ minHeight: 34, fontWeight: 700 }} disabled={busy} onClick={() => void block(false)}>
            Unblock
          </button>
        </div>
      )}
      <main ref={list} className="la-scroll wa-chatbg" style={{ padding: "8px 14px 12px" }}>
        {messages.isPending ? (
          <Loading />
        ) : (
          timeline.map((item) => {
            const day = dayText(new Date(item.at));
            const show = day !== last;
            last = day;
            return (
              <div key={item.key}>
                {show && <div className="wa-chat-day">{dayWord(day, today)}</div>}
                <Bubble item={item} />
              </div>
            );
          })
        )}
      </main>
      {mine ? (
        <form
          className="wa-reply"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <textarea ref={field} rows={1} className="no-uppercase" maxLength={4000} aria-label="Your answer" placeholder="Type an answer" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" className="wa-send" aria-label="Send" disabled={!draft.trim() || sending}>
            {sending ? <RotateCw size={21} className="la-spin" /> : <SendHorizontal size={22} />}
          </button>
        </form>
      ) : (
        <div className="wa-reply la-muted" style={{ fontSize: 15 }}>
          This customer answered another login’s number. Only that login can answer.
        </div>
      )}
      {more && (
        <WaSheet title={name} onClose={() => setMore(false)} testId="wa-chat-more">
          <span className="la-label" style={{ marginTop: 4 }}>
            <Tag size={16} style={{ display: "inline", verticalAlign: "text-bottom", marginRight: 6 }} />
            Mark this customer
          </span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {tags.map((t) => {
              const on = chat.tags.some((x) => same(x, t));
              return (
                <Chip key={t} on={on} onClick={() => toggle(t)}>
                  {on && <Check size={17} />}
                  {t}
                </Chip>
              );
            })}
          </div>
          <form
            style={{ display: "flex", gap: 8, marginTop: 12 }}
            onSubmit={(e) => {
              e.preventDefault();
              const t = newTag.trim().replace(/\s+/g, " ").slice(0, 24);
              setNewTag("");
              if (t && !chat.tags.some((x) => same(x, t))) void setTags([...chat.tags, t]);
            }}
          >
            <input className="la-field no-uppercase" style={{ height: 48 }} maxLength={24} aria-label="New mark" placeholder="Your own word" value={newTag} onChange={(e) => setNewTag(e.target.value)} />
            <button type="submit" className="la-cta-2" style={{ height: 48 }} disabled={!newTag.trim()}>
              Add
            </button>
          </form>
          {!optOut && (
            <button
              type="button"
              className="la-line-btn"
              style={{ marginTop: 14, borderTop: "1px solid var(--la-line)", color: "#B3261A" }}
              onClick={() => {
                setMore(false);
                void overlaysClosed().then(() => setAsk(true));
              }}
            >
              <Ban size={20} />
              Stop bulk messages to this number
            </button>
          )}
        </WaSheet>
      )}
      {ask && (
        <ConfirmSheet title="Stop bulk messages here?" text={`${name} gets no more bulk messages from this shop. Bills still go. You can undo this in the chat.`} action="Stop them" danger busy={busy} onClose={() => setAsk(false)} onYes={() => void block(true)} />
      )}
    </div>
  );
}

export function ChatScreen() {
  const { id = "" } = useParams<{ id: string }>();
  const { orgId, back } = useWaApp();
  const query = useInboxChats(orgId, true);
  const chats = useMemo(() => query.data ?? [], [query.data]);
  const tags = useMemo(() => inboxTagList(chats), [chats]);
  const chat = chats.find((c) => c.id === id);
  if (chat) return <Chat key={chat.id} chat={chat} tags={tags} />;
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
      <BackBar title="Reply" onBack={() => back("bulk/replies")} />
      {query.isPending ? <Loading /> : <Retry text="This chat was not found." onRetry={() => void query.refetch()} />}
    </div>
  );
}

