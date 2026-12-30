import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  ArrowLeft,
  BellRing,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  Globe,
  Link2,
  LogOut,
  MessageCircleReply,
  PlugZap,
  Power,
  Settings2,
  ShieldCheck,
  Smartphone,
  Store,
  Wallet,
} from "lucide-react";
import { scheduledStart, useBulkCampaigns } from "@/components/bulk-whatsapp/bulkWhatsAppApi";
import { formatLinkedNumber } from "@/lib/data/orgGroupWhatsApp";
import { fetchCredits, fetchDayStats, fetchMessageAbout, fetchMessages } from "@/lib/data/waApp";
import { isWaAppMode } from "@/lib/waAppMode";
import { dayColumns, initials, num, periodDays, shiftDay, sumStats } from "@/lib/waApp";
import { loadWaitingBills } from "@/lib/whatsappWaitingBills";
import { creditState } from "@/utils/whatsappCredits";
import { useWaApp } from "./WaAppContext";
import { Bubbles, Note } from "./bits";
import { runningLine } from "./bulkWords";
import { MessageColumns, Ring } from "./charts";
import { MessageLine } from "./MessageLine";
import { MessageSheet } from "./MessageSheet";
import { useLinkedShops } from "./ScopeSheet";
import { readShops, scopeKey } from "@/lib/waAppScope";
import { useInboxUnread } from "./useWaInbox";
import type { MessageRow } from "@/lib/data/waApp";

const POLL_MS = 60_000;

/** Day totals of the last 7 days, of this shop and the login's other shops in one read. */
export function useWeekStats() {
  const { scope, today, access } = useWaApp();
  const ids = useMemo(() => scope.may.logs.map((s) => s.id), [scope.may.logs]);
  const from = shiftDay(today, -6);
  return useQuery({
    queryKey: ["wa-app", "days", ids.join(","), from, today],
    queryFn: () => fetchDayStats(ids, from, today),
    enabled: access.logs,
    staleTime: 20_000,
    refetchInterval: POLL_MS,
    placeholderData: (prev, q) => (q?.queryKey[2] === ids.join(",") ? prev : undefined),
  });
}

export function useWaitingBills() {
  const { orgId, access, shopNumber } = useWaApp();
  return useQuery({
    queryKey: ["whatsapp-waiting-bills", orgId],
    queryFn: () => loadWaitingBills(orgId),
    enabled: access.manage && (shopNumber.kind === "own" || shopNumber.kind === "main"),
    staleTime: 60_000,
  });
}

// ── The shop's number: linked or not ───────────────────────────────────────────────────────

function LinkCard({ waiting }: { waiting: number }) {
  const { shopNumber, shopLink, settings, go, turnOnSending, turningOn } = useWaApp();
  if (shopNumber.kind === "loading") return null;
  if (shopNumber.kind === "main") {
    return (
      <Note
        icon={<Smartphone size={21} />}
        tone={shopNumber.connected ? undefined : "bad"}
        title={shopNumber.connected ? `Linked through ${shopNumber.name}` : `${shopNumber.name} is not linked`}
        sub={shopNumber.connected ? formatLinkedNumber(shopNumber.number) || "Common WhatsApp for all shops" : `Open ${shopNumber.name} in this app and link its number there`}
        onClick={() => go("link")}
        testId="wa-link-card"
      />
    );
  }
  if (shopNumber.kind === "wappconnect" || shopNumber.kind === "meta") {
    return (
      <Note
        icon={<Smartphone size={21} />}
        title={shopNumber.kind === "meta" ? "Sending with WhatsApp Business API" : "Sending with WappConnect"}
        sub={shopNumber.kind === "wappconnect" && shopNumber.number ? formatLinkedNumber(shopNumber.number) : "Set up on the computer"}
        onClick={() => go("link")}
        testId="wa-link-card"
      />
    );
  }
  if (shopLink.checking) return <Note icon={<Smartphone size={21} />} title="Checking your WhatsApp" sub="One moment" testId="wa-link-card" />;
  if (shopLink.unreachable) {
    return <Note icon={<PlugZap size={21} />} tone="warn" title="Could not check your WhatsApp" sub="The WhatsApp server did not answer. Tap to try again." onClick={shopLink.again} testId="wa-link-card" />;
  }
  if (shopLink.connected) {
    return (
      <>
        <Note
          icon={<Smartphone size={21} />}
          title={
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span className="wa-dot wa-dot-on" />
              WhatsApp is linked
            </span>
          }
          sub={shopLink.number ? `Bills go from ${formatLinkedNumber(shopLink.number)}` : "Bills go from your own number"}
          onClick={() => go("link")}
          testId="wa-link-card"
        />
        {settings && !settings.is_active && (
          <Note icon={<Power size={21} />} tone="warn" title="Sending is turned off" sub="The number is linked, but bills are not sent by themselves" testId="wa-sending-off">
            <button type="button" className="la-ghost" disabled={turningOn} onClick={turnOnSending}>
              Turn on
            </button>
          </Note>
        )}
      </>
    );
  }
  if (!shopLink.loggedOut) {
    return <Note icon={<Link2 size={21} />} title="Linking your WhatsApp" sub="Finish it on the phone that has the shop's WhatsApp" onClick={() => go("link")} testId="wa-link-card" />;
  }
  const before = settings?.builtin_connected_number || settings?.send_provider === "builtin";
  return (
    <section className="wa-out-card" style={{ margin: 0 }} data-testid="wa-link-card">
      <div style={{ display: "flex", gap: 12 }} className="wa-tone-bad">
        <span className="wa-note-icon">
          <LogOut size={21} />
        </span>
        <div style={{ flex: 1 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, lineHeight: 1.2 }}>{before ? "WhatsApp is logged out" : "Link the shop's WhatsApp"}</h2>
          <div className="la-muted" style={{ marginTop: 3, fontSize: 15.5 }}>
            {before
              ? waiting > 0
                ? `${num(waiting)} ${waiting === 1 ? "bill is" : "bills are"} waiting. Link again with a code, no QR needed.`
                : "Bills are not going to customers. Link again with a code, no QR needed."
              : "Bills and messages then go from your own number."}
          </div>
        </div>
      </div>
      <button type="button" className="la-cta" style={{ width: "100%", marginTop: 14 }} onClick={() => go("link")}>
        <Link2 size={20} />
        Link with a code
      </button>
    </section>
  );
}

// ── What needs the owner ───────────────────────────────────────────────────────────────────

function BalanceNote() {
  const { orgId } = useWaApp();
  const { data } = useQuery({ queryKey: ["whatsapp-message-credits", orgId], queryFn: () => fetchCredits(orgId), staleTime: 60_000 });
  if (!data) return null;
  const state = creditState(data);
  if (state === "active") return null;
  return (
    <Note
      icon={<Wallet size={21} />}
      tone={state === "low" ? "warn" : "bad"}
      title={state === "low" ? `${num(Number(data.balance))} messages left` : state === "expired" ? "Message validity is over" : "Message balance is over"}
      sub="Contact Ezzy ERP to recharge"
      testId="wa-balance"
    />
  );
}

/** Customers who wrote and nobody read it yet. */
function RepliesNote() {
  const { go } = useWaApp();
  const unread = useInboxUnread();
  if (unread === 0) return null;
  return (
    <Note
      icon={<MessageCircleReply size={21} />}
      title={unread === 1 ? "1 customer wrote to you" : `${num(unread)} customers wrote to you`}
      sub="Tap to read and answer"
      onClick={() => go("inbox")}
      testId="wa-replies-note"
    />
  );
}

function BulkNotes() {
  const { orgId, go, bulkLink, now } = useWaApp();
  const campaigns = useBulkCampaigns(orgId).data ?? [];
  const live = campaigns.filter((c) => c.status === "running" && !((scheduledStart(c)?.getTime() ?? 0) > Date.now()));
  return (
    <>
      {live.map((c) => {
        const done = c.sent_count + c.failed_count;
        return (
          <button key={c.id} type="button" className="wa-note" style={{ display: "block" }} onClick={() => go(`bulk/${c.id}`)} data-testid="wa-running-bulk">
            <span style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
              <span className="wa-note-title la-one">{c.name || "Bulk message"}</span>
              <span style={{ flexShrink: 0, fontSize: 15, fontWeight: 650 }}>
                {num(done)} of {num(c.total_count)}
              </span>
            </span>
            <span className="wa-progress" style={{ display: "block", margin: "9px 0 4px" }}>
              <span style={{ width: `${Math.min(100, (done / Math.max(1, c.total_count)) * 100)}%` }} />
            </span>
            <span className="wa-note-sub">{runningLine(c, live, now.getTime())}</span>
          </button>
        );
      })}
      {bulkLink.loggedOut && campaigns.length > 0 && (
        <Note icon={<Link2 size={21} />} tone="warn" title="Your bulk number is not linked" sub="Link it to send bulk messages" onClick={() => go("link?number=bulk")} testId="wa-bulk-unlinked" />
      )}
    </>
  );
}

// ── The login's shops ──────────────────────────────────────────────────────────────────────

/** Shops shown before "Show all", in the software owner's long list. */
const FIRST_SHOPS = 12;

export function MyShops({ days, today }: { days: Awaited<ReturnType<typeof fetchDayStats>>; today: string }) {
  const { scope, orgId } = useWaApp();
  const [showAll, setShowAll] = useState(false);
  const linked = useLinkedShops();
  const rows = useMemo(() => {
    const list = scope.may.logs.map((shop) => ({ shop, t: sumStats(days.filter((d) => d.organization_id === shop.id && d.stat_date === today)) }));
    // Every shop on Ezzy ERP: the busy ones first. The login's own shops keep their order.
    return scope.every ? list.sort((a, b) => b.t.all - a.t.all) : list;
  }, [scope, days, today]);
  if (rows.length < 2 || (scope.every && !scope.all)) return null;
  const off = (id: string) => linked[id] === false;
  // A shop that is logged out is always in the short list.
  const shown = !scope.every || showAll ? rows : rows.filter((r, i) => i < FIRST_SHOPS || off(r.shop.id));
  return (
    <>
      <h2 className="la-h2">{scope.every ? "Shops today" : "My shops today"}</h2>
      <div className="wa-list" data-testid="wa-my-shops">
        {shown.map(({ shop: s, t }) => (
          <button key={s.id} type="button" className="wa-msg" style={{ minHeight: 62 }} onClick={() => (scope.all || s.id !== orgId ? scope.choose(s.id) : undefined)}>
            <span className={`wa-dot${off(s.id) ? " wa-dot-off" : linked[s.id] ? " wa-dot-on" : ""}`} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="la-one" style={{ display: "block", fontSize: 16.5, fontWeight: 650 }}>
                {s.name}
                {!scope.all && s.id === orgId ? <span className="la-muted" style={{ fontWeight: 500 }}> (open)</span> : null}
              </span>
              {off(s.id) && <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: "#B3261A" }}>Logged out</span>}
              {t.failed > 0 && !off(s.id) && <span style={{ display: "block", fontSize: 14, color: "#B3261A" }}>{num(t.failed)} not sent</span>}
            </span>
            <span style={{ fontSize: 18, fontWeight: 700 }}>{num(t.out)}</span>
          </button>
        ))}
      </div>
      {shown.length < rows.length && (
        <div style={{ display: "flex", justifyContent: "center", paddingTop: 14 }}>
          <button type="button" className="la-ghost" onClick={() => setShowAll(true)}>
            Show all {num(rows.length)} shops
          </button>
        </div>
      )}
    </>
  );
}

// ── The latest messages ────────────────────────────────────────────────────────────────────

function LatestMessages() {
  const { scope, today, go } = useWaApp();
  const ids = readShops(scope, "logs");
  const shops = scopeKey(ids);
  const nameOf = (id: string) => (scope.all ? scope.choices.find((s) => s.id === id)?.name : undefined);
  const [open, setOpen] = useState<MessageRow | null>(null);
  const rows = useQuery({
    queryKey: ["wa-app", "latest", shops, today],
    queryFn: () =>
      fetchMessages(ids, { from: new Date(`${shiftDay(today, -6)}T00:00:00`).toISOString(), to: new Date(Date.now() + 60_000).toISOString(), status: "all", group: "all", search: "" }, null, 5),
    staleTime: 20_000,
    refetchInterval: POLL_MS,
  });
  const list = useMemo(() => rows.data ?? [], [rows.data]);
  const about = useQuery({
    queryKey: ["wa-app", "about", shops, list.map((r) => r.id).join(",")],
    queryFn: () => fetchMessageAbout(ids, list),
    enabled: list.length > 0,
    staleTime: 5 * 60_000,
  });
  if (list.length === 0) return null;
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "22px 16px 10px 20px" }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Latest messages</h2>
        <button type="button" className="la-plain" style={{ display: "inline-flex", alignItems: "center", gap: 2, minHeight: 30, fontSize: 15.5, fontWeight: 650, color: "var(--la-violet-ink)" }} onClick={() => go("messages")}>
          See all
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="wa-list" data-testid="wa-latest">
        {list.map((r) => (
          <MessageLine key={r.id} row={r} about={r.reference_id ? about.data?.[r.reference_id] : undefined} shop={nameOf(r.organization_id)} today={today} withDay onOpen={() => setOpen(r)} />
        ))}
      </div>
      {open && <MessageSheet row={open} about={open.reference_id ? about.data?.[open.reference_id] : undefined} onClose={() => setOpen(null)} />}
    </>
  );
}

// ── Home ───────────────────────────────────────────────────────────────────────────────────

/** Bulk messages of the last 7 days, for a login that has only bulk. */
function useBulkWeek(enabled: boolean) {
  const { orgId, today } = useWaApp();
  const q = useBulkCampaigns(orgId);
  return useMemo(() => {
    if (!enabled) return null;
    const from = new Date(`${shiftDay(today, -6)}T00:00:00`).toISOString();
    const list = (q.data ?? []).filter((c) => c.created_at >= from);
    const sum = (k: "sent_count" | "delivered_count" | "read_count" | "failed_count") => list.reduce((a, c) => a + (c[k] || 0), 0);
    return { all: 0, out: sum("sent_count"), delivered: sum("delivered_count"), read: sum("read_count"), failed: sum("failed_count"), waiting: 0 };
  }, [enabled, q.data, today]);
}

export function ShopHeader() {
  const { scope, shopLogo, now, go, setShopsOpen, back } = useWaApp();
  const title = scope.name;
  const [logoFailed, setLogoFailed] = useState(false);
  useEffect(() => setLogoFailed(false), [shopLogo]);
  // Opened from the owner app or the computer page: the way back is on the screen too.
  const fromOutside = !isWaAppMode() && ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0 && !window.matchMedia("(display-mode: standalone)").matches;
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 12 }}>
      {fromOutside && (
        <button type="button" className="la-hbtn" aria-label="Back" onClick={() => back("")}>
          <ArrowLeft size={22} />
        </button>
      )}
      <button type="button" className="la-plain" style={{ display: "flex", flex: 1, minWidth: 0, alignItems: "center", gap: 12 }} onClick={() => setShopsOpen(true)} aria-label={`${title}, change shop`}>
        <span className="la-logo">{scope.all ? scope.every ? <Globe size={24} /> : <Store size={24} /> : shopLogo && !logoFailed ? <img src={shopLogo} alt="" onError={() => setLogoFailed(true)} /> : initials(title) || "E"}</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span className="la-one" style={{ fontWeight: 700, fontSize: 18, lineHeight: 1.2 }}>
              {title}
            </span>
            <ChevronDown size={18} />
          </span>
          <span style={{ display: "block", fontSize: 14, color: "var(--wa-on-night)" }}>
            {scope.all ? `${num(scope.logs.length)} shops, ${format(now, "EEE d MMM")}` : format(now, "EEEE, d MMMM")}
          </span>
        </span>
      </button>
      <button type="button" className="la-hbtn" aria-label="Settings" onClick={() => go("settings")}>
        <Settings2 size={22} />
      </button>
    </div>
  );
}

export function HomeScreen() {
  const { scope, access, today, go, shopNumber, shopLink } = useWaApp();
  const week = useWeekStats();
  const bulkWeek = useBulkWeek(!access.logs);
  const waiting = useWaitingBills().data ?? [];
  // The "logged out" card already says how many bills wait.
  const cardSaysWaiting = shopNumber.kind === "own" && shopLink.loggedOut;
  const mine = useMemo(() => {
    const shown = new Set(scope.logs.map((s) => s.id));
    return (week.data ?? []).filter((d) => shown.has(d.organization_id));
  }, [week.data, scope.logs]);
  const now = bulkWeek ?? sumStats(mine.filter((d) => d.stat_date === today));
  const yesterday = sumStats(mine.filter((d) => d.stat_date === shiftDay(today, -1)));
  const { from } = periodDays(today, 7);
  const columns = useMemo(() => dayColumns(mine, from, today), [mine, from, today]);
  const weekTotal = useMemo(() => sumStats(mine), [mine]);
  const loading = access.logs && week.isPending;
  const show = (status: string) => (access.logs ? go(`messages?show=${status}&days=today`) : go("analysis"));

  return (
    <main className="la-scroll" style={{ paddingBottom: 96 }} data-testid="wa-home">
      <header className="la-top" style={{ paddingBottom: 74 }}>
        <Bubbles style={{ right: -150, top: -34 }} />
        <ShopHeader />
        <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 20 }}>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ margin: 0, fontWeight: 700 }}>
              <span style={{ display: "block", fontSize: now.out >= 100000 ? 50 : now.out >= 10000 ? 58 : 72, lineHeight: 0.9, letterSpacing: "-0.03em" }}>{loading ? "–" : num(now.out)}</span>
              <span style={{ display: "block", marginTop: 10, fontSize: 19, lineHeight: 1.15, fontWeight: 600 }}>{access.logs ? "messages sent today" : "bulk messages in 7 days"}</span>
            </h1>
            <div style={{ marginTop: 6, fontSize: 15, color: "var(--wa-on-night)" }}>
              {access.logs ? (loading ? "Loading" : `Yesterday ${num(yesterday.out)}${now.waiting ? `, ${num(now.waiting)} waiting to go` : ""}`) : "From your own number"}
            </div>
          </div>
          <Ring part={now.delivered} whole={now.out} label="delivered" />
        </div>
      </header>

      <div className="la-stats">
        <button type="button" className="la-stat" onClick={() => show("delivered")}>
          <b>{num(now.delivered)}</b>
          <span>Delivered</span>
        </button>
        <button type="button" className="la-stat" onClick={() => show("read")}>
          <b style={{ color: "#0F7FAF" }}>{num(now.read)}</b>
          <span>Read</span>
        </button>
        <button type="button" className="la-stat" onClick={() => show("failed")}>
          <b style={{ color: now.failed ? "var(--la-red)" : undefined }}>
            {now.failed > 0 && <CircleAlert size={19} />}
            {num(now.failed)}
          </b>
          <span>Not sent</span>
        </button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "14px 16px 0" }}>
        {access.manage && <LinkCard waiting={waiting.length} />}
        {(access.inbox || access.bulk) && <RepliesNote />}
        {waiting.length > 0 && !cardSaysWaiting && (
          <Note
            icon={<Clock3 size={21} />}
            tone="warn"
            title={`${num(waiting.length)} ${waiting.length === 1 ? "bill" : "bills"} waiting`}
            sub="Not sent while WhatsApp was logged out"
            onClick={() => go("waiting")}
            testId="wa-waiting-note"
          />
        )}
        {access.manage && <BalanceNote />}
        {access.bulk && <BulkNotes />}
      </div>

      {access.logs && week.isError && !week.data && (
        <div style={{ padding: "10px 16px 0" }}>
          <Note icon={<BellRing size={21} />} tone="warn" title="Could not load the numbers" sub="Check the internet and tap to try again" onClick={() => void week.refetch()} />
        </div>
      )}
      {access.logs && !week.isPending && weekTotal.all > 0 && (
        <section className="la-panel" data-testid="wa-week">
          <h2 style={{ marginBottom: 4 }}>Last 7 days</h2>
          <MessageColumns columns={columns} today={today} total={num(weekTotal.out)} />
        </section>
      )}
      {access.logs && !week.isPending && !week.isError && weekTotal.all === 0 && (
        <div className="la-empty">
          <div style={{ display: "flex", justifyContent: "center", color: "var(--la-violet)" }}>
            <ShieldCheck size={34} />
          </div>
          <div style={{ marginTop: 8, fontSize: 20, fontWeight: 700 }}>No messages in 7 days</div>
          <div className="la-muted" style={{ marginTop: 4 }}>
            Bills, quotations and reminders sent on WhatsApp show here by themselves.
          </div>
        </div>
      )}
      {access.logs && <MyShops days={week.data ?? []} today={today} />}
      {access.logs && <LatestMessages />}
    </main>
  );
}

