import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { ArrowDownRight, ArrowUpRight, ChevronRight } from "lucide-react";
import { Empty } from "@/components/leadsapp/bits";
import { CAMPAIGN_LIST_LIMIT, useBulkCampaigns, type BulkCampaign } from "@/components/bulk-whatsapp/bulkWhatsAppApi";
import { countByGroup, FAILED_SAMPLE, fetchDayStats, fetchFailed } from "@/lib/data/waApp";
import { changeText, countReasons, dayColumns, dayText, num, percent, periodDays, sumStats, whyNotSent, type DayStat, type Period, type Totals } from "@/lib/waApp";
import { useWaApp } from "./WaAppContext";
import { ScopePill } from "./ScopeSheet";
import { readShops, scopeKey } from "@/lib/waAppScope";
import { Bubbles, Loading, Retry, ShareRow } from "./bits";
import { MessageColumns } from "./charts";
import { campaignWhen } from "./bulkParts";

const PERIODS: ReadonlyArray<{ id: Period; label: string }> = [
  { id: 7, label: "7 days" },
  { id: 30, label: "30 days" },
  { id: 90, label: "90 days" },
];

function Hero({ value, word, change, totals }: { value: number; word: string; change: ReturnType<typeof changeText>; totals: Totals }) {
  const Arrow = change?.up ? ArrowUpRight : ArrowDownRight;
  return (
    <section className="wa-hero" style={{ position: "relative", overflow: "hidden" }} data-testid="wa-hero">
      <Bubbles size={330} style={{ right: -120, top: -60 }} />
      <div style={{ position: "relative" }}>
        <div style={{ fontSize: value >= 100000 ? 46 : 56, fontWeight: 700, lineHeight: 0.95, letterSpacing: "-0.02em" }}>{num(value)}</div>
        <div style={{ marginTop: 6, fontSize: 17.5, fontWeight: 600 }}>{word}</div>
        {change && (
          <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 4, fontSize: 15, color: "var(--wa-on-night)" }}>
            <Arrow size={18} />
            {change.text}
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 18, borderTop: "1px solid rgba(255,255,255,0.18)", paddingTop: 13 }}>
          {[
            { label: "Delivered", n: `${percent(totals.delivered, totals.out)}%` },
            { label: "Read", n: `${percent(totals.read, totals.out)}%` },
            { label: "Not sent", n: num(totals.failed) },
          ].map((s) => (
            <div key={s.label}>
              <b style={{ display: "block", fontSize: 21, fontWeight: 700, lineHeight: 1.15 }}>{s.n}</b>
              <span style={{ fontSize: 14, color: "var(--wa-on-night)" }}>{s.label}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Sent, then how many reached the phone, then how many were read. */
function HowFar({ t }: { t: Totals }) {
  const rows = [
    { label: "Went out", n: t.out },
    { label: "Delivered", n: t.delivered },
    { label: "Read", n: t.read },
  ];
  return (
    <section className="la-panel" data-testid="wa-how-far">
      <h2>How far they got</h2>
      <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
        {rows.map((r) => (
          <ShareRow key={r.label} label={r.label} value={num(r.n)} share={(r.n / Math.max(1, t.out)) * 100} />
        ))}
      </div>
      <div className="la-muted" style={{ marginTop: 12, fontSize: 14 }}>
        Read counts only customers whose WhatsApp shows blue ticks.
      </div>
    </section>
  );
}

function ShopsTable({ rows, every }: { every: boolean; rows: { id: string; name: string; t: Totals }[] }) {
  return (
    <section className="la-panel" data-testid="wa-shops-table">
      <h2 style={{ marginBottom: 10 }}>{every ? "Every shop" : "My shops"}</h2>
      <table className="la-table">
        <thead>
          <tr>
            <th scope="col">Shop</th>
            <th scope="col">Went out</th>
            <th scope="col">Read</th>
            <th scope="col">Not sent</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row">{r.name}</th>
              <td>{num(r.t.out)}</td>
              <td>{percent(r.t.read, r.t.out)}%</td>
              <td style={{ color: r.t.failed ? "#B3261A" : undefined }}>{num(r.t.failed)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const ofShops = (rows: DayStat[] | undefined, ids: ReadonlySet<string>, from: string, to: string) => (rows ?? []).filter((d) => ids.has(d.organization_id) && d.stat_date >= from && d.stat_date <= to);

function BillsAnalysis({ days }: { days: Period }) {
  const { scope, today, go } = useWaApp();
  const p = periodDays(today, days);
  const all = scope.may.logs;
  const shopIds = useMemo(() => all.map((s) => s.id), [all]);
  const ids = readShops(scope, "logs");
  const key = scopeKey(ids);
  const stats = useQuery({
    queryKey: ["wa-app", "analysis", shopIds.join(","), p.prevFrom, p.to],
    queryFn: () => fetchDayStats(shopIds, p.prevFrom, p.to),
    staleTime: 60_000,
  });
  const from = new Date(`${p.from}T00:00:00`).toISOString();
  const to = new Date(`${p.to}T23:59:59.999`).toISOString();
  const shown = useMemo(() => new Set(scope.logs.map((s) => s.id)), [scope.logs]);
  const mine = useMemo(() => ofShops(stats.data, shown, p.from, p.to), [stats.data, shown, p.from, p.to]);
  const now = useMemo(() => sumStats(mine), [mine]);
  const before = useMemo(() => sumStats(ofShops(stats.data, shown, p.prevFrom, p.prevTo)), [stats.data, shown, p.prevFrom, p.prevTo]);
  const columns = useMemo(() => dayColumns(mine, p.from, p.to, days === 90 ? 7 : 1), [mine, p.from, p.to, days]);
  const kinds = useQuery({
    queryKey: ["wa-app", "kinds", key, from, to],
    queryFn: () => countByGroup(ids ?? [], from, to),
    // Counted in the logs: too much to count for every shop on Ezzy ERP.
    enabled: now.out > 0 && ids !== null,
    staleTime: 5 * 60_000,
  });
  const failed = useQuery({
    queryKey: ["wa-app", "failed", key, from, to],
    queryFn: () => fetchFailed(ids, from, to),
    enabled: now.failed > 0,
    staleTime: 60_000,
  });
  const reasons = useMemo(() => countReasons((failed.data ?? []).map((r) => whyNotSent(r.error_message, r.answer, r.provider))), [failed.data]);

  if (stats.isPending) return <Loading />;
  if (stats.isError && !stats.data) return <Retry text="Could not load the numbers. Check the internet." onRetry={() => void stats.refetch()} />;
  const shops =
    all.length > 1 && !(scope.every && !scope.all)
      ? all.map((s) => ({ id: s.id, name: s.name, t: sumStats(ofShops(stats.data, new Set([s.id]), p.from, p.to)) })).sort((a, b) => b.t.out - a.t.out).filter((s) => !scope.every || s.t.all > 0)
      : [];
  if (now.all === 0) {
    return (
      <>
        <Empty title="No messages in these days" text="Pick a longer time, or send a bill on WhatsApp to see it here." />
        {shops.some((s) => s.t.all > 0) && <ShopsTable rows={shops} every={scope.every} />}
      </>
    );
  }
  const most = Math.max(1, ...(kinds.data ?? []).map((k) => k.count));
  const topReason = Math.max(1, ...reasons.map((r) => r.count));
  return (
    <>
      <Hero value={now.out} word={now.out === 1 ? "message sent" : "messages sent"} change={changeText(now.out, before.out, days)} totals={now} />
      <section className="la-panel">
        <h2 style={{ marginBottom: 4 }}>{days === 90 ? "By week" : "By day"}</h2>
        <MessageColumns key={days} columns={columns} today={today} />
      </section>
      <HowFar t={now} />
      {kinds.data && kinds.data.some((k) => k.count > 0) && (
        <section className="la-panel" data-testid="wa-kinds">
          <h2>What was sent</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {kinds.data
              .filter((k) => k.count > 0)
              .sort((a, b) => b.count - a.count)
              .map((k) => (
                <ShareRow key={k.id} label={k.label} value={num(k.count)} share={(k.count / most) * 100} onClick={() => go(`messages?kind=${k.id}&days=${days}`)} />
              ))}
          </div>
        </section>
      )}
      {reasons.length > 0 && (
        <section className="la-panel" style={{ paddingBottom: 6 }} data-testid="wa-reasons">
          <h2>Why {num(now.failed)} did not go</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {reasons.map((r) => (
              <div key={r.label}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 16, fontWeight: 650 }}>
                  <span>{r.label}</span>
                  <span>{num(r.count)}</span>
                </div>
                <div className="la-track" style={{ height: 8, margin: "5px 0 4px" }}>
                  <span style={{ width: `${Math.max(2.5, (r.count / topReason) * 100)}%`, background: "#C2281B" }} />
                </div>
                <div className="la-muted" style={{ fontSize: 14.5, lineHeight: 1.35 }}>
                  {r.hint}
                </div>
              </div>
            ))}
          </div>
          {(failed.data?.length ?? 0) >= FAILED_SAMPLE && (
            <div className="la-muted" style={{ marginTop: 12, fontSize: 14 }}>
              Reasons of the latest {num(FAILED_SAMPLE)}.
            </div>
          )}
          <button type="button" className="la-line-btn" style={{ marginTop: 6, borderTop: "1px solid var(--la-line)", color: "var(--la-violet-ink)" }} onClick={() => go(`messages?show=failed&days=${days}`)}>
            <span style={{ flex: 1 }}>See these messages</span>
            <ChevronRight size={20} />
          </button>
        </section>
      )}
      {shops.length > 1 && <ShopsTable rows={shops} every={scope.every} />}
    </>
  );
}

const sumCampaigns = (list: BulkCampaign[]): Totals => ({
  all: list.reduce((a, c) => a + c.total_count, 0),
  out: list.reduce((a, c) => a + c.sent_count, 0),
  delivered: list.reduce((a, c) => a + c.delivered_count, 0),
  read: list.reduce((a, c) => a + c.read_count, 0),
  failed: list.reduce((a, c) => a + c.failed_count, 0),
  waiting: 0,
});

function BulkAnalysis({ days }: { days: Period }) {
  const { orgId, today, go } = useWaApp();
  const p = periodDays(today, days);
  const query = useBulkCampaigns(orgId);
  const all = useMemo(() => query.data ?? [], [query.data]);
  const inDays = (from: string, to: string) => all.filter((c) => { const d = dayText(new Date(c.created_at)); return d >= from && d <= to; });
  if (query.isPending) return <Loading />;
  if (query.isError && !query.data) return <Retry text="Could not load the bulk messages." onRetry={() => void query.refetch()} />;
  const list = inDays(p.from, p.to);
  const now = sumCampaigns(list);
  // The list holds the latest 100 sends: no comparison with days it does not reach.
  const reaches = all.length < CAMPAIGN_LIST_LIMIT || dayText(new Date(all[all.length - 1].created_at)) <= p.prevFrom;
  const before = sumCampaigns(inDays(p.prevFrom, p.prevTo));
  if (list.length === 0) return <Empty title="No bulk messages in these days" text="Pick a longer time, or send a new bulk message." />;
  return (
    <>
      <Hero value={now.out} word={`messages in ${num(list.length)} bulk ${list.length === 1 ? "send" : "sends"}`} change={reaches ? changeText(now.out, before.out, days) : null} totals={now} />
      <HowFar t={now} />
      <section className="la-panel" style={{ paddingBottom: 6 }} data-testid="wa-bulk-read">
        <h2 style={{ marginBottom: 4 }}>Read by customers</h2>
        <div className="la-muted" style={{ fontSize: 14.5 }}>
          Of the messages that went out. The best offers come first.
        </div>
        {[...list]
          .filter((c) => c.sent_count > 0)
          .sort((a, b) => b.read_count / b.sent_count - a.read_count / a.sent_count)
          .slice(0, 12)
          .map((c) => {
            const share = percent(c.read_count, c.sent_count);
            return (
              <button key={c.id} type="button" className="la-plain" style={{ display: "block", width: "100%", padding: "11px 0 12px", borderTop: "1px solid var(--la-line)", marginTop: 4 }} onClick={() => go(`bulk/${c.id}`)}>
                <span style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                  <span className="la-one" style={{ flex: 1, fontSize: 16.5, fontWeight: 650 }}>
                    {c.name || "Bulk message"}
                  </span>
                  <span style={{ fontSize: 16.5, fontWeight: 700 }}>{share}%</span>
                </span>
                <span className="la-track" style={{ display: "block", height: 8, margin: "6px 0 4px" }}>
                  <span style={{ width: `${Math.max(1.5, share)}%`, background: "#22A86B" }} />
                </span>
                <span className="la-muted" style={{ fontSize: 14.5 }}>
                  {campaignWhen(c, today)}, {num(c.sent_count)} sent
                </span>
              </button>
            );
          })}
      </section>
    </>
  );
}

/** How the messages did: 7, 30 or 90 days, bills or bulk. */
export function AnalysisScreen() {
  const { scope, access } = useWaApp();
  const [params, setParams] = useSearchParams();
  // Every shop on Ezzy ERP: 90 days (and the 90 before) are too many rows for a phone.
  const periods = scope.every && scope.all ? PERIODS.filter((x) => x.id !== 90) : PERIODS;
  const days: Period = periods.find((x) => String(x.id) === params.get("days"))?.id ?? 30;
  const both = access.logs && access.bulk;
  const bulk = !access.logs || (both && params.get("of") === "bulk");
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-analysis">
      <header style={{ flexShrink: 0, padding: "calc(env(safe-area-inset-top, 0px) + 16px) 16px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 40 }}>
          <h1 className="la-h1">Analysis</h1>
          <ScopePill />
        </div>
        {both && (
          <div className="la-seg wa-seg-text" style={{ marginTop: 12 }} role="group" aria-label="Which messages">
            <button type="button" aria-pressed={!bulk} onClick={() => set("of", "")}>
              Bills and reminders
            </button>
            <button type="button" aria-pressed={bulk} onClick={() => set("of", "bulk")}>
              Bulk messages
            </button>
          </div>
        )}
        <div className="la-grid-3" style={{ marginTop: 10, gridTemplateColumns: `repeat(${periods.length}, minmax(0, 1fr))` }} role="group" aria-label="Days">
          {periods.map((x) => (
            <button key={x.id} type="button" className="la-chip" aria-pressed={days === x.id} onClick={() => set("days", x.id === 30 ? "" : String(x.id))}>
              {x.label}
            </button>
          ))}
        </div>
      </header>
      <main className="la-scroll" style={{ paddingBottom: 26 }}>
        {bulk ? <BulkAnalysis days={days} /> : <BillsAnalysis days={days} />}
      </main>
    </div>
  );
}
