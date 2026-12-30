import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, useLocation, useParams } from "react-router-dom";
import { ChevronDown, Eye, FileText, Link2, Megaphone, MessageCircleReply, Phone, RotateCw, Search, Settings2, Store, UserRound } from "lucide-react";
import { BackBar, Chip, Empty, WaIcon } from "@/components/leadsapp/bits";
import { CHAT_PAGE, fetchShopChat, findPeople, INBOX_REPLIES, peopleItems, sendShopMessage, type Person, type ShopChat } from "@/lib/data/waInbox";
import { chatNumber, clock, dayText, dayWord, initials, num, showPhone } from "@/lib/waApp";
import { bulkInboxItems, chatLines, chatPath, filterInbox, itemTitle, metaWindowOpen, tenDigits, typedNumber, waitsForLink, whyAnswerFailed, type ChatLine, type InboxItem, type OutMessage } from "@/lib/waInbox";
import { isCustomerReplyMessage, markConversationAsRead } from "@/utils/whatsappInboxUnread";
import { ChatBox } from "./ChatBox";
import { fetchOwnerChat } from "@/lib/data/waOwner";
import { useWaApp } from "./WaAppContext";
import { ScopePill } from "./ScopeSheet";
import { chatAddress } from "@/lib/waAppScope";
import { useChatShop } from "./useChatShop";
import { useShopLink } from "./useShopLink";
import type { AppShop } from "@/lib/waAppScope";
import { INBOX_KEY, shopChatKey, shopUnreadKey, useBulkInbox, useShopInbox } from "./useWaInbox";
import { Loading, Note, Retry, Ticks, WaText } from "./bits";

/**
 * The Inbox: what customers wrote to the shop's number (bills, reminders) and to this login's bulk
 * number, in one list as in WhatsApp; a chat with the shop's messages and an answer box; and a new
 * message to any customer or number. Bulk chats open in BulkChatScreen.
 */

/** The text of a search once typing stops. */
function useSettled(text: string, ms = 300): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const t = setTimeout(() => setSettled(text), ms);
    return () => clearTimeout(t);
  }, [text, ms]);
  return settled;
}

function Avatar({ item }: { item: Pick<InboxItem, "name" | "phone"> & { source?: string } }) {
  return (
    <span className="wa-ava" style={{ position: "relative" }}>
      {initials(item.name) || <UserRound size={22} aria-hidden="true" />}
      {item.source === "bulk" && (
        <span className="wa-ava-mark">
          <Megaphone size={12} aria-label="Bulk number" />
        </span>
      )}
    </span>
  );
}

/** `shop`: named on the line when chats of several shops are in the list. */
function ChatRow({ item, shop, today, onOpen }: { item: InboxItem; shop?: string; today: string; onOpen: () => void }) {
  const day = item.at ? dayText(new Date(item.at)) : "";
  return (
    <button type="button" className="wa-msg" onClick={onOpen} data-testid={item.silent ? "wa-person" : "wa-chat"}>
      <Avatar item={item} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span className="la-one" style={{ flex: 1, fontSize: 17, fontWeight: item.unread ? 750 : 650 }}>
            {itemTitle(item)}
          </span>
          {day && (
            <span style={{ flexShrink: 0, fontSize: 13.5, fontWeight: item.unread ? 700 : 400, color: item.unread ? "var(--la-violet-ink)" : "var(--la-ink-3)" }}>
              {day === today ? clock(item.at) : dayWord(day, today)}
            </span>
          )}
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 1 }}>
          {item.mine && <Ticks status={item.mine} size={16} />}
          <span className="la-one la-muted" style={{ flex: 1, fontSize: 15, ...(item.unread ? { color: "var(--la-ink)", fontWeight: 600 } : {}) }}>
            {item.silent ? showPhone(item.phone) : item.preview}
          </span>
          {item.unread > 0 && <span className="wa-count">{num(item.unread)}</span>}
        </span>
        {shop && (
          <span className="wa-shop-line">
            <Store size={14} aria-hidden="true" />
            <span className="la-one">{shop}</span>
          </span>
        )}
        {item.tags.length > 0 && (
          <span className="la-one" style={{ display: "block", marginTop: 3, fontSize: 13.5, fontWeight: 650, color: "var(--la-violet-ink)" }}>
            {item.tags.join(", ")}
          </span>
        )}
      </span>
    </button>
  );
}

/** `only`: this login has nothing but the Inbox, so its Settings (log out) are opened from here. */
export function InboxScreen({ only = false }: { only?: boolean }) {
  const { orgId, scope, today, go } = useWaApp();
  const { search: query } = useLocation();
  const [limit, setLimit] = useState(INBOX_REPLIES);
  const shop = useShopInbox(limit);
  const bulk = useBulkInbox(true);
  const hasShop = scope.inbox.length > 0;
  const hasBulk = scope.bulk.length > 0;
  const nameOf = useMemo(() => new Map(scope.all ? scope.choices.map((s) => [s.id, s.name]) : []), [scope]);
  // In the address, so Back from a chat shows the same chats again.
  const show = new URLSearchParams(query).get("show") || "all";
  const setShow = (next: string) => go(next === "all" ? "inbox" : `inbox?show=${encodeURIComponent(next)}`, { replace: true });
  const [search, setSearch] = useState("");
  const typed = useSettled(search.trim());

  const items = useMemo(() => [...(shop.data?.items ?? []), ...bulk.chats.flatMap((c) => bulkInboxItems([c.chat], c.shop))], [shop.data, bulk.chats]);
  const shown = useMemo(() => filterInbox(items, show, search), [items, show, search]);
  const tags = useMemo(() => [...new Map(items.flatMap((i) => i.tags).map((t) => [t.toLowerCase(), t])).values()], [items]);
  const unread = items.filter((i) => i.unread > 0).length;
  // Customers who have not written yet: a search finds them too, to write to them first (one shop on the screen).
  const canWrite = hasShop && !scope.all && !scope.every;
  const people = useQuery({
    queryKey: ["wa-app", "people", orgId, typed],
    queryFn: () => findPeople(orgId, typed, 15),
    enabled: canWrite && typed.length >= 2,
    staleTime: 60_000,
  });
  const others = useMemo(() => {
    if (!canWrite || typed.length < 2) return [];
    const have = new Set(shown.filter((i) => i.source === "shop").map((i) => tenDigits(i.phone)));
    return peopleItems(people.data ?? [], orgId).filter((p) => !have.has(tenDigits(p.phone)));
  }, [people.data, shown, typed, canWrite, orgId]);

  const loading = (hasShop && shop.isPending) || (hasBulk && bulk.pending);
  const failed = (hasShop && shop.isError && !shop.data) || (hasBulk && bulk.failed);
  // Not in the database yet, or not for this login: say it, "check the internet" would not help.
  const why = shop.error instanceof Error && /SQL 240|software owner/.test(shop.error.message) ? shop.error.message : null;
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-inbox">
      <header style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 10, padding: "calc(env(safe-area-inset-top, 0px) + 16px) 16px 0" }}>
        <h1 className="la-h1" style={{ flex: scope.choices.length > 1 ? undefined : 1 }}>
          Inbox
        </h1>
        <ScopePill />
        {only && (
          <button type="button" className="la-mini" style={{ width: 44, height: 44 }} aria-label="Settings" onClick={() => go("settings")}>
            <Settings2 size={22} />
          </button>
        )}
      </header>
      <div style={{ flexShrink: 0, padding: "12px 16px 0" }}>
        <label className="la-search">
          <Search size={20} />
          <input type="search" className="no-uppercase" aria-label="Search the inbox" placeholder={hasShop ? "Customer, mobile or words" : "Name, mobile or words"} value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <div className="la-side-scroll" style={{ margin: "10px -16px 0", padding: "0 16px 10px" }}>
          <Chip on={show === "all"} onClick={() => setShow("all")}>
            All
          </Chip>
          <Chip on={show === "unread"} onClick={() => setShow("unread")}>
            Not read {unread > 0 && num(unread)}
          </Chip>
          {hasShop && hasBulk && (
            <>
              <Chip on={show === "shop"} onClick={() => setShow("shop")}>
                Shop number
              </Chip>
              <Chip on={show === "bulk"} onClick={() => setShow("bulk")}>
                <Megaphone size={16} />
                Bulk number
              </Chip>
            </>
          )}
          {tags.map((t) => (
            <Chip key={t} on={show === t} onClick={() => setShow(t)}>
              {t}
            </Chip>
          ))}
        </div>
      </div>
      <main className="la-scroll" style={{ paddingBottom: 96 }}>
        {failed && (
          <div style={{ padding: "0 16px 12px" }}>
            <Note icon={<RotateCw size={21} />} tone="warn" title="Could not load all replies" sub={why ?? "Check the internet and tap to try again"} onClick={() => (void shop.refetch(), bulk.again())} />
          </div>
        )}
        {shown.length > 0 && (
          <div className="wa-list">
            {shown.map((i) => (
              <ChatRow key={i.key} item={i} shop={nameOf.get(i.shop)} today={today} onOpen={() => go(chatAddress(scope, i.to, i.shop))} />
            ))}
          </div>
        )}
        {shown.length === 0 && loading && <Loading />}
        {shown.length === 0 && !loading && !failed && (typed.length < 2 || (others.length === 0 && !people.isFetching)) && (
          <InboxEmpty all={items.length === 0 && !search.trim()} show={show} />
        )}
        {others.length > 0 && show === "all" && (
          <>
            <h2 className="la-h2">Write to</h2>
            <div className="wa-list">
              {others.map((i) => (
                <ChatRow key={i.key} item={i} today={today} onOpen={() => go(i.to)} />
              ))}
            </div>
          </>
        )}
        {shop.data?.more && show !== "bulk" && !search.trim() && (
          <div style={{ display: "flex", justifyContent: "center", paddingTop: 14 }}>
            <button type="button" className="la-ghost" disabled={shop.isFetching} onClick={() => setLimit((n) => n + INBOX_REPLIES)}>
              {shop.isFetching && <RotateCw size={18} className="la-spin" />}
              Show older chats
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

function InboxEmpty({ all, show }: { all: boolean; show: string }) {
  const { scope, go } = useWaApp();
  const hasShop = scope.inbox.length > 0;
  if (!all) return <Empty text={show === "unread" ? (scope.every ? "Nothing new. The shops have read every reply." : "Nothing new. You have read every reply.") : "No chat here. Change the search or the filter."} />;
  return (
    <Empty title="No replies yet" text={scope.every ? "When a customer answers a shop’s bill, reminder or message, the chat shows here." : hasShop ? "When a customer answers your bill, reminder or message, the chat shows here." : "When customers answer your bulk messages, their chats show here."}>
      {hasShop && !scope.every && (
        <button type="button" className="la-cta" style={{ width: "100%", marginTop: 16 }} onClick={() => go("inbox/new")}>
          <MessageCircleReply size={20} />
          Message a customer
        </button>
      )}
    </Empty>
  );
}

// ── A new message ──────────────────────────────────────────────────────────────────────────

/** Any customer of the shop, or a typed mobile number. */
export function NewChatScreen() {
  const { scope, orgId: opened, back, go } = useWaApp();
  // With all shops on the screen, the shop to write from is picked here.
  const [from, setFrom] = useState(() => (scope.inbox.find((s) => s.id === opened) ?? scope.inbox[0])?.id ?? "");
  const shop = scope.inbox.find((s) => s.id === from) ?? scope.inbox[0];
  const orgId = shop?.id ?? "";
  const [search, setSearch] = useState("");
  const typed = useSettled(search.trim());
  const number = typedNumber(search);
  const people = useQuery({ queryKey: ["wa-app", "people", orgId, typed, "new"], queryFn: () => findPeople(orgId, typed), enabled: !!orgId, staleTime: 60_000, placeholderData: (old, q) => (q?.queryKey[2] === orgId ? old : undefined) });
  const list = (people.data ?? []).filter((p) => !number || p.phone !== number);
  // The chat takes this page's place: one Back leads to the Inbox.
  const open = (p: Pick<Person, "phone">) => go(chatAddress(scope, chatPath(p.phone), orgId), { replace: true });
  const known = number ? (people.data ?? []).find((p) => p.phone === number) : undefined;
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-new-chat">
      <BackBar title="New message" sub="From the shop’s number" onBack={() => back("inbox")} />
      <div style={{ flexShrink: 0, padding: "12px 16px 10px" }}>
        {scope.all && (
          <label className="la-pick" style={{ display: "flex", maxWidth: "none", marginBottom: 10 }}>
            <Store size={17} />
            <span className="la-one" style={{ flex: 1 }}>
              From {shop?.name}
            </span>
            <ChevronDown size={16} />
            <select aria-label="Write from" value={orgId} onChange={(e) => setFrom(e.target.value)}>
              {scope.inbox.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="la-search">
          <Search size={20} />
          <input type="search" className="no-uppercase" aria-label="Customer or mobile number" placeholder="Customer name or mobile number" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
      </div>
      <main className="la-scroll" style={{ paddingBottom: 24 }}>
        {number && (
          <div className="wa-list" style={{ marginBottom: 12 }}>
            <button type="button" className="wa-msg" onClick={() => open({ phone: number })} data-testid="wa-typed-number">
              <span className="wa-ava" style={{ background: "var(--la-violet)", color: "#fff" }}>
                <WaIcon size={22} />
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="la-one" style={{ display: "block", fontSize: 17, fontWeight: 700 }}>
                  Write to {known?.name ?? showPhone(number)}
                </span>
                {known?.name && <span className="la-muted" style={{ display: "block", fontSize: 14.5 }}>{showPhone(number)}</span>}
              </span>
            </button>
          </div>
        )}
        {people.isPending ? (
          <Loading text="Loading your customers" />
        ) : people.isError ? (
          <Retry text="Could not load the customers. Check the internet." onRetry={() => void people.refetch()} />
        ) : list.length === 0 ? (
          !number && <Empty text={typed ? "No customer with this name. Type the full mobile number to write to a new one." : "Type a mobile number to write to."} />
        ) : (
          <>
            {!typed && <div className="wa-day" style={{ paddingTop: 6 }}>Newest customers</div>}
            <div className="wa-list">
              {list.map((p) => (
                <button key={p.key} type="button" className="wa-msg" style={{ minHeight: 62 }} onClick={() => open(p)} data-testid="wa-person">
                  <Avatar item={p} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="la-one" style={{ display: "block", fontSize: 16.5, fontWeight: 650 }}>
                      {p.name || showPhone(p.phone)}
                    </span>
                    {p.name && <span className="la-one la-muted" style={{ display: "block", fontSize: 14.5 }}>{showPhone(p.phone)}</span>}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

// ── One chat ───────────────────────────────────────────────────────────────────────────────

function Bubble({ line, onAgain }: { line: ChatLine; onAgain: (o: OutMessage) => void }) {
  const out = line.out;
  return (
    <div className={`wa-bubble wa-bubble-fit${line.mine ? "" : " wa-bubble-in"}`} style={{ marginBottom: 6 }} data-testid={line.mine ? "wa-out" : "wa-in"}>
      {line.file && (
        <span className="wa-file" style={line.text ? undefined : { marginBottom: 0 }}>
          <FileText size={19} />
          <span style={{ flex: 1 }}>{line.mine ? line.file : `${line.file}, open it in WhatsApp`}</span>
        </span>
      )}
      {line.text && <WaText text={line.text} />}
      <span className="wa-bubble-foot">
        {clock(line.at)}
        {line.mine && <Ticks status={line.status} size={15} />}
      </span>
      {line.status === "failed" && (
        <span role={out ? "alert" : undefined} style={{ display: "block", marginTop: 2, fontSize: 14, lineHeight: 1.35, color: "#8F1D13" }}>
          {line.error || "Not sent"}
        </span>
      )}
      {out?.state === "failed" && !out.waits && (
        <button type="button" className="la-plain" style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, fontSize: 15, fontWeight: 700, color: "var(--la-violet-ink)" }} onClick={() => onAgain(out)}>
          <RotateCw size={16} />
          Send again
        </button>
      )}
    </div>
  );
}

function Chat({ chat, shop, onOlder, loadingOlder }: { chat: ShopChat; shop: AppShop; onOlder: () => void; loadingOlder: boolean }) {
  const { scope, access, today, now, back, go } = useWaApp();
  const orgId = shop.id;
  const link = useShopLink(shop.id);
  const queryClient = useQueryClient();
  const [out, setOut] = useState<OutMessage[]>([]);
  const list = useRef<HTMLElement>(null);
  const lines = useMemo(() => chatLines(chat.messages, out), [chat.messages, out]);

  // Seen on the screen: read, here and in the computer's Inbox.
  const marked = useRef("");
  useEffect(() => {
    if (scope.every) return; // the software owner looked, the shop did not
    const unread = chat.messages.filter((m) => !m.read_at && isCustomerReplyMessage(m.direction, m.message_type));
    const key = unread.map((m) => m.id).join(",");
    if (!key || key === marked.current || document.visibilityState !== "visible") return;
    marked.current = key;
    void Promise.all([...new Set(unread.map((m) => m.conversation_id))].map((id) => markConversationAsRead(orgId, id)))
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: INBOX_KEY });
        void queryClient.invalidateQueries({ queryKey: shopUnreadKey(orgId) });
      })
      .catch(() => undefined);
    // `now` moves when the app comes back to the screen.
  }, [chat.messages, orgId, queryClient, now, scope.every]);

  // The newest message is in view; older ones loaded on top do not move the screen down.
  const lastKey = lines[lines.length - 1]?.key;
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [lastKey]);

  const post = async (m: OutMessage) => {
    try {
      const wamid = await sendShopMessage(orgId, chat.phone, m.text, chat.name);
      setOut((all) => all.map((o) => (o.key === m.key ? { ...o, state: "sent", wamid } : o)));
      await queryClient.invalidateQueries({ queryKey: shopChatKey(orgId) });
      // The server's own line has it now (also when WhatsApp gave no id).
      setOut((all) => all.filter((o) => o.key !== m.key));
      void queryClient.invalidateQueries({ queryKey: INBOX_KEY });
      void queryClient.invalidateQueries({ queryKey: ["wa-app", "latest"] });
      void queryClient.invalidateQueries({ queryKey: ["wa-app", "messages"] });
    } catch (e) {
      const error = e instanceof Error ? e.message : "Not sent";
      setOut((all) => all.map((o) => (o.key === m.key ? { ...o, state: "failed", error: whyAnswerFailed(error), waits: waitsForLink(error) } : o)));
    }
  };
  const send = async (text: string) => {
    const at = new Date().toISOString();
    const m: OutMessage = { key: `out-${at}-${out.length}`, text, at, state: "sending" };
    setOut((all) => [...all, m]);
    void post(m);
    return true; // the bubble shows how it goes; the field is free for the next one
  };
  const again = (o: OutMessage) => {
    setOut((all) => all.map((x) => (x.key === o.key ? { ...x, state: "sending", error: undefined } : x)));
    void post(o);
  };

  const title = chat.name || showPhone(chat.phone);
  const closed = link.meta && !metaWindowOpen(chat.messages, now.getTime());
  const chatLink = `https://wa.me/${chatNumber(chat.phone)}`;
  let last = "";
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-shop-chat">
      <BackBar title={title} sub={[chat.name ? showPhone(chat.phone) : null, scope.all ? shop.name : null].filter(Boolean).join(" · ") || undefined} onBack={() => back("inbox")}>
        {/* The software owner only reads: the shop calls and writes. */}
        {!scope.every && (
          <>
            <a className="la-backbtn" href={`tel:+${chatNumber(chat.phone)}`} aria-label="Call">
              <Phone size={20} />
            </a>
            <a className="la-backbtn" href={chatLink} target="_blank" rel="noreferrer" aria-label="Open in WhatsApp">
              <WaIcon size={21} />
            </a>
          </>
        )}
      </BackBar>
      <main ref={list} className="la-scroll wa-chatbg" style={{ padding: "8px 14px 12px" }}>
        {chat.more && (
          <div style={{ display: "flex", justifyContent: "center", padding: "4px 0 6px" }}>
            <button type="button" className="la-ghost" disabled={loadingOlder} onClick={onOlder}>
              {loadingOlder && <RotateCw size={18} className="la-spin" />}
              Show older messages
            </button>
          </div>
        )}
        {lines.length === 0 && (
          <div className="wa-chat-day" style={{ width: "auto", maxWidth: 300, padding: "10px 14px", marginTop: 24, fontSize: 14.5, textAlign: "center" }}>{scope.every ? "No messages with this number yet." : "No messages with this number yet. Write the first one below."}</div>
        )}
        {lines.map((line) => {
          const day = dayText(new Date(line.at));
          const showDay = day !== last;
          last = day;
          return (
            <div key={line.key}>
              {showDay && <div className="wa-chat-day">{dayWord(day, today)}</div>}
              <Bubble line={line} onAgain={again} />
            </div>
          );
        })}
      </main>
      {scope.every ? (
        <div className="wa-reply la-muted" style={{ alignItems: "center", gap: 10, fontSize: 15, lineHeight: 1.3 }} data-testid="wa-chat-read-only">
          <Eye size={20} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1 }}>You see this chat as the software owner. {shop.name} answers it.</span>
        </div>
      ) : link.loggedOut ? (
        <div className="wa-reply" style={{ alignItems: "center" }} data-testid="wa-chat-unlinked">
          <span style={{ flex: 1, fontSize: 15, lineHeight: 1.3 }}>{scope.all ? `WhatsApp of ${shop.name} is not linked` : "WhatsApp is not linked"}, so nothing can be sent.</span>
          {(access.manage || scope.all) && (
            <button type="button" className="la-cta" style={{ height: 46, flexShrink: 0, padding: "0 18px" }} onClick={() => (scope.all ? scope.choose(shop.id, "link") : go("link"))}>
              <Link2 size={19} />
              Link
            </button>
          )}
        </div>
      ) : closed ? (
        <div className="wa-reply" style={{ alignItems: "center" }} data-testid="wa-chat-closed">
          <span style={{ flex: 1, fontSize: 15, lineHeight: 1.3 }}>WhatsApp allows a free message only within 24 hours of the customer’s last one.</span>
          <a className="la-cta" style={{ height: 46, flexShrink: 0, padding: "0 18px" }} href={chatLink} target="_blank" rel="noreferrer">
            <WaIcon size={19} />
            Open
          </a>
        </div>
      ) : (
        <ChatBox onSend={send} label="Your message" placeholder="Type a message" />
      )}
    </div>
  );
}

/** One customer on the shop's number, by mobile: opens also when nothing was written yet. */
export function ShopChatScreen() {
  const { phone = "" } = useParams<{ phone: string }>();
  const digits = phone.replace(/\D/g, "");
  const { path } = useWaApp();
  const shop = useChatShop("inbox");
  if (!shop) return <Navigate to={path("inbox")} replace />;
  // `key`: another customer or shop starts empty, never with the last one's messages or typed text.
  return <ShopChatOf key={`${shop.id} ${digits}`} shop={shop} digits={digits} />;
}

function ShopChatOf({ shop, digits }: { shop: AppShop; digits: string }) {
  const { scope, back } = useWaApp();
  const orgId = shop.id;
  const [limit, setLimit] = useState(CHAT_PAGE);
  const usable = digits.length >= 8;
  const chat = useQuery({
    queryKey: [...shopChatKey(orgId), digits, limit],
    queryFn: () => (scope.every ? fetchOwnerChat(orgId, digits, limit) : fetchShopChat(orgId, digits, limit)),
    enabled: usable,
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
    placeholderData: (old) => old,
  });
  if (chat.data) return <Chat chat={chat.data} shop={shop} onOlder={() => setLimit((n) => n + CHAT_PAGE * 2)} loadingOlder={chat.isPlaceholderData} />;
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
      <BackBar title={showPhone(digits) || "Chat"} onBack={() => back("inbox")} />
      {chat.isPending && usable ? <Loading /> : <Retry text="Could not load this chat. Check the internet." onRetry={() => void chat.refetch()} />}
    </div>
  );
}
