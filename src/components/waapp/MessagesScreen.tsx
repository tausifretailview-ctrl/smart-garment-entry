import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useQueries, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { CalendarDays, ChevronDown, ListFilter, RotateCw, Search, X } from "lucide-react";
import { Chip, Empty } from "@/components/leadsapp/bits";
import { fetchDayStats, fetchMessageAbout, fetchMessages, MESSAGE_PAGE, type MessageAbout, type MessageFilter, type MessageRow } from "@/lib/data/waApp";
import { dayText, dayWord, MESSAGE_GROUPS, num, searchFilter, shiftDay, sumStats, type MessageGroup } from "@/lib/waApp";
import { useWaApp } from "./WaAppContext";
import { Loading, Retry } from "./bits";
import { MessageLine } from "./MessageLine";
import { MessageSheet } from "./MessageSheet";
import { ScopePill } from "./ScopeSheet";
import { readShops, scopeKey } from "@/lib/waAppScope";

const STATUSES: ReadonlyArray<{ id: MessageFilter["status"]; label: string }> = [
  { id: "all", label: "All" },
  { id: "failed", label: "Not sent" },
  { id: "delivered", label: "Delivered" },
  { id: "read", label: "Read" },
  { id: "sent", label: "Not delivered yet" },
  { id: "pending", label: "Waiting" },
];

const RANGES = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7", label: "7 days" },
  { id: "30", label: "30 days" },
  { id: "90", label: "90 days" },
] as const;

/** First and last day of ?days=: a range's name or one date. */
export function rangeDays(value: string | null, today: string): { id: string; from: string; to: string } {
  if (value === "today") return { id: value, from: today, to: today };
  if (value === "yesterday") return { id: value, from: shiftDay(today, -1), to: shiftDay(today, -1) };
  if (value === "30" || value === "90") return { id: value, from: shiftDay(today, 1 - Number(value)), to: today };
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) return { id: "date", from: value, to: value };
  return { id: "7", from: shiftDay(today, -6), to: today };
}

/** Every message of the shop (or of all shops), the latest first: whom, what, and whether it was read. */
export function MessagesScreen() {
  const { scope, today } = useWaApp();
  const ids = readShops(scope, "logs");
  const shops = scopeKey(ids);
  const nameOf = useMemo(() => new Map(scope.all ? scope.choices.map((s) => [s.id, s.name]) : []), [scope]);
  const [params, setParams] = useSearchParams();
  const wanted = params.get("show") as MessageFilter["status"] | null;
  const status = STATUSES.some((s) => s.id === wanted) ? wanted! : "all";
  const wantedKind = params.get("kind") as MessageGroup | null;
  const kind: MessageGroup | "all" = MESSAGE_GROUPS.some((g) => g.id === wantedKind) ? wantedKind! : "all";
  const range = rangeDays(params.get("days"), today);
  // The filters are part of the address, so Back comes to the same list.
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchFilter(typed) ? typed.trim() : ""), 350);
    return () => clearTimeout(t);
  }, [typed]);

  const filter: MessageFilter = {
    from: new Date(`${range.from}T00:00:00`).toISOString(),
    to: new Date(`${range.to}T23:59:59.999`).toISOString(),
    status,
    group: kind,
    search,
  };
  const pages = useInfiniteQuery({
    queryKey: ["wa-app", "messages", shops, filter.from, filter.to, status, kind, search],
    queryFn: ({ pageParam }) => fetchMessages(ids, filter, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last, _all, before) => {
      const end = last.length === MESSAGE_PAGE ? last[last.length - 1].created_at : undefined;
      return end === before ? undefined : end;
    },
    staleTime: 15_000,
    // New messages and ticks by themselves, but not a long list again and again.
    refetchInterval: (q) => ((q.state.data?.pages.length ?? 1) <= 1 ? 30_000 : false),
  });
  const list = useMemo(() => pages.data?.pages ?? [], [pages.data]);
  const abouts = useQueries({
    queries: list.map((rows, i) => ({
      queryKey: ["wa-app", "about", shops, i, rows[0]?.id ?? "", rows.length],
      queryFn: () => fetchMessageAbout(ids, rows),
      enabled: rows.length > 0,
      staleTime: 5 * 60_000,
    })),
  });
  const about: Record<string, MessageAbout> = Object.assign({}, ...abouts.map((a) => a.data ?? {}));

  const days = useMemo(() => {
    const seen = new Set<string>();
    const out: { day: string; rows: MessageRow[] }[] = [];
    for (const r of list.flat()) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      const day = dayText(new Date(r.created_at));
      if (out[out.length - 1]?.day !== day) out.push({ day, rows: [] });
      out[out.length - 1].rows.push(r);
    }
    return out;
  }, [list]);

  // Counts on the chips come from the day totals: only for the whole list of the days.
  const stats = useQuery({
    queryKey: ["wa-app", "days", shops, range.from, range.to],
    queryFn: () => fetchDayStats(scope.logs.map((s) => s.id), range.from, range.to),
    staleTime: 20_000,
    refetchInterval: 60_000,
  });
  const counted = kind === "all" && !search && stats.data ? sumStats(stats.data) : null;
  const countOf = (id: MessageFilter["status"]) =>
    counted ? { all: counted.all, failed: counted.failed, delivered: counted.delivered, read: counted.read, sent: counted.out - counted.delivered, pending: counted.waiting }[id] : null;

  const [open, setOpen] = useState<MessageRow | null>(null);
  const [pickDate, setPickDate] = useState(range.id === "date");

  // The next page loads before the end is reached.
  const end = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = pages;
  useEffect(() => {
    const el = end.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;
    const seen = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && void fetchNextPage(), { rootMargin: "500px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, list.length]);

  const rangeWord = range.id === "date" ? dayWord(range.from, today) : RANGES.find((r) => r.id === range.id)!.label;
  const narrowed = status !== "all" || kind !== "all" || !!search;

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-messages">
      <header style={{ flexShrink: 0, padding: "calc(env(safe-area-inset-top, 0px) + 16px) 16px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <h1 className="la-h1" style={{ flex: scope.choices.length > 1 ? undefined : 1 }}>
            Messages
          </h1>
          <ScopePill />
          <button type="button" className="la-mini" aria-label="Load again" onClick={() => (void pages.refetch(), void stats.refetch())}>
            <RotateCw size={21} className={pages.isRefetching ? "la-spin" : undefined} />
          </button>
        </div>
        <label className="la-search" style={{ marginTop: 10 }}>
          <Search size={20} />
          <input type="search" className="no-uppercase" aria-label="Search messages" placeholder="Mobile, name or bill number" value={typed} onChange={(e) => setTyped(e.target.value)} />
          {typed && (
            <button type="button" className="la-mini" style={{ width: 40 }} aria-label="Clear search" onClick={() => setTyped("")}>
              <X size={19} />
            </button>
          )}
        </label>
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <label className="la-pick" style={{ flex: 1, maxWidth: "none" }}>
            <CalendarDays size={17} />
            <span className="la-one" style={{ flex: 1 }}>
              {rangeWord}
            </span>
            <ChevronDown size={16} />
            <select
              aria-label="Days"
              value={range.id}
              onChange={(e) => {
                const v = e.target.value;
                setPickDate(v === "date");
                set("days", v === "7" ? "" : v === "date" ? today : v);
              }}
            >
              {RANGES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
              <option value="date">Pick a date</option>
            </select>
          </label>
          <label className="la-pick" style={{ flex: 1, maxWidth: "none" }}>
            <ListFilter size={17} />
            <span className="la-one" style={{ flex: 1 }}>
              {MESSAGE_GROUPS.find((g) => g.id === kind)?.label ?? "All kinds"}
            </span>
            <ChevronDown size={16} />
            <select aria-label="Kind of message" value={kind} onChange={(e) => set("kind", e.target.value === "all" ? "" : e.target.value)}>
              <option value="all">All kinds</option>
              {MESSAGE_GROUPS.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {pickDate && (
          <input
            type="date"
            className="la-field"
            style={{ marginTop: 10 }}
            aria-label="Date"
            max={today}
            value={range.from}
            onChange={(e) => e.target.value && set("days", e.target.value)}
          />
        )}
      </header>
      <div className="la-side-scroll" style={{ flexShrink: 0, padding: "10px 16px 2px" }}>
        {STATUSES.filter((s) => s.id === "all" || s.id === status || s.id === "failed" || countOf(s.id) !== 0).map((s) => {
          const n = countOf(s.id);
          return (
            <Chip key={s.id} on={status === s.id} onClick={() => set("show", s.id === "all" ? "" : s.id)}>
              {s.label}
              {n !== null && <span style={{ opacity: 0.8, fontWeight: 500 }}>{num(n)}</span>}
            </Chip>
          );
        })}
      </div>

      <main className="la-scroll" style={{ paddingBottom: 96 }}>
        {pages.isPending ? (
          <Loading />
        ) : pages.isError && list.length === 0 ? (
          <Retry text="Could not load the messages. Check the internet." onRetry={() => void pages.refetch()} />
        ) : days.length === 0 ? (
          <Empty text={narrowed ? "No message here. Change the search or the filter." : `No messages ${range.id === "today" ? "today" : range.id === "yesterday" ? "yesterday" : "in these days"}.`} />
        ) : (
          days.map((d) => (
            <section key={d.day}>
              <h2 className="wa-day" style={{ margin: 0 }}>
                {dayWord(d.day, today)}
              </h2>
              <div className="wa-list">
                {d.rows.map((r) => (
                  <MessageLine key={r.id} row={r} about={r.reference_id ? about[r.reference_id] : undefined} shop={nameOf.get(r.organization_id)} today={today} onOpen={() => setOpen(r)} />
                ))}
              </div>
            </section>
          ))
        )}
        <div ref={end} />
        {isFetchingNextPage && <Loading text="Loading older messages" />}
        {hasNextPage && !isFetchingNextPage && (
          <div style={{ display: "flex", justifyContent: "center", paddingTop: 16 }}>
            <button type="button" className="la-ghost" onClick={() => void fetchNextPage()}>
              Show older
            </button>
          </div>
        )}
      </main>
      {open && <MessageSheet row={open} about={open.reference_id ? about[open.reference_id] : undefined} onClose={() => setOpen(null)} />}
    </div>
  );
}
