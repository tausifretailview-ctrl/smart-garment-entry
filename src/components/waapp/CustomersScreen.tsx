import { useMemo, useState } from "react";
import { Cake, Check, ChevronDown, Clock3, Search } from "lucide-react";
import { BackBar, Chip, Empty } from "@/components/leadsapp/bits";
import { MAX_CONTACTS } from "@/components/bulk-whatsapp/bulkSend";
import { useCustomerPick, WIN_BACK_DAY_OPTIONS, type SentFilter } from "@/components/bulk-whatsapp/useCustomerPick";
import { shortRupees } from "@/lib/leadsApp";
import { dayText, dayWord, initials, num, showPhone } from "@/lib/waApp";
import { mergeContacts } from "@/utils/bulkWhatsAppContacts";
import { useWaApp } from "./WaAppContext";
import { Loading, Retry } from "./bits";

const ROWS = 80;

/** Customers of the shop for a bulk message: who has not got one yet, who has not come for long. */
export function CustomersScreen() {
  const { orgId, today, back, say, draft, setDraft } = useWaApp();
  const [search, setSearch] = useState("");
  const [sentFilter, setSentFilter] = useState<SentFilter>("new");
  const [specialToday, setSpecialToday] = useState(false);
  const [quietDays, setQuietDays] = useState<number | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [max, setMax] = useState(ROWS);
  const { q, visits, history, sentMap, all, sentCount, specialTodayPhones, visitByPhone, filtered } = useCustomerPick({ organizationId: orgId, open: true, search, sentFilter, specialToday, quietDays });
  const already = useMemo(() => new Set(draft.contacts.map((c) => c.phone)), [draft.contacts]);
  const free = useMemo(() => filtered.filter((c) => !already.has(c.phone)), [filtered, already]);
  const allPicked = free.length > 0 && free.every((c) => picked.has(c.phone));
  const checking = quietDays !== null && visits.isLoading;

  const toggle = (phone: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(phone)) next.add(phone);
      return next;
    });
  const add = () => {
    const chosen = all.filter((c) => picked.has(c.phone)).map(({ phone, name }) => ({ phone, name }));
    const merged = mergeContacts(draft.contacts, chosen).contacts;
    setDraft((d) => ({ ...d, contacts: mergeContacts(d.contacts, chosen).contacts.slice(0, MAX_CONTACTS) }));
    say(merged.length > MAX_CONTACTS ? `Only ${num(MAX_CONTACTS)} numbers go in one bulk message` : `${num(chosen.length)} added`);
    back("bulk/new");
  };

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-customers">
      <BackBar title="My customers" sub={q.isPending ? undefined : `${num(all.length)} with a mobile number`} onBack={() => back("bulk/new")} />
      <div style={{ flexShrink: 0, padding: "12px 16px 0" }}>
        <div className="la-seg wa-seg-text" role="group" aria-label="Got a bulk message before">
          {(
            [
              ["new", "Not sent yet", all.length - sentCount],
              ["sent", "Got one", sentCount],
              ["all", "All", all.length],
            ] as const
          ).map(([id, label, n]) => (
            <button key={id} type="button" style={{ padding: "0 6px" }} aria-pressed={sentFilter === id} onClick={() => (setSentFilter(id), setMax(ROWS))}>
              {label}
              {(sentMap || id === "all") && !q.isPending && <span style={{ fontWeight: 500, opacity: 0.8 }}>{num(n)}</span>}
            </button>
          ))}
        </div>
        <label className="la-search" style={{ marginTop: 10 }}>
          <Search size={20} />
          <input type="search" className="no-uppercase" aria-label="Search customers" placeholder="Name or mobile" value={search} onChange={(e) => (setSearch(e.target.value), setMax(ROWS))} />
        </label>
        <div className="la-side-scroll" style={{ margin: "10px -16px 0", padding: "0 16px 10px" }}>
          <label className="la-pick" style={{ maxWidth: 230, flexShrink: 0 }}>
            <Clock3 size={17} />
            <span className="la-one">{quietDays ? `Not come in ${quietDays} days` : "Any last visit"}</span>
            <ChevronDown size={16} />
            <select
              aria-label="Last visit"
              value={quietDays ?? ""}
              onChange={(e) => {
                const d = Number(e.target.value) || null;
                setQuietDays(d);
                if (d) setSentFilter("all");
                setMax(ROWS);
              }}
            >
              <option value="">Any last visit</option>
              {WIN_BACK_DAY_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  Not come in {d} days
                </option>
              ))}
            </select>
          </label>
          {specialTodayPhones.size > 0 && (
            <Chip on={specialToday} onClick={() => (setSpecialToday((v) => !v), !specialToday && setSentFilter("all"))}>
              <Cake size={17} />
              Birthday today {num(specialTodayPhones.size)}
            </Chip>
          )}
        </div>
      </div>
      <main className="la-scroll" style={{ paddingBottom: 16 }}>
        {q.isPending ? (
          <Loading text="Loading your customers" />
        ) : q.isError ? (
          <Retry text="Could not load the customers. Check the internet." onRetry={() => void q.refetch()} />
        ) : checking ? (
          <Loading text="Checking the last bills" />
        ) : quietDays !== null && visits.isError ? (
          <Retry text="Could not load the last bills." onRetry={() => void visits.refetch()} />
        ) : filtered.length === 0 ? (
          <Empty text={sentFilter === "new" && sentMap && !search.trim() && all.length > 0 ? "Every customer has already got a bulk message. Tap All to send again." : "No customer here. Change the search or the filter."} />
        ) : (
          <>
            <button type="button" className="la-plain" style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", minHeight: 48, padding: "0 30px" }} aria-pressed={allPicked} disabled={free.length === 0} onClick={() => setPicked((prev) => { const next = new Set(prev); free.forEach((c) => (allPicked ? next.delete(c.phone) : next.add(c.phone))); return next; })}>
              <span className="wa-tick">{allPicked && <Check size={17} strokeWidth={3} />}</span>
              <span style={{ fontSize: 16.5, fontWeight: 650 }}>
                {allPicked ? "Untick" : "Tick"} all {num(free.length)}
              </span>
              {history.isLoading && <span className="la-muted" style={{ marginLeft: "auto", fontSize: 14 }}>Checking who got one</span>}
            </button>
            <div className="wa-list">
              {filtered.slice(0, max).map((c) => {
                const inList = already.has(c.phone);
                const on = inList || picked.has(c.phone);
                const last = sentMap?.get(c.phone);
                const visit = quietDays !== null ? visitByPhone.get(c.phone) : undefined;
                const sub = inList
                  ? "Already in your list"
                  : visit
                    ? `Last bill ${visit.daysQuiet} days ago, ${shortRupees(visit.revenue)} in all`
                    : last
                      ? last.queued
                        ? `Getting now: ${last.campaignName}`
                        : `Got ${last.campaignName}, ${dayWord(dayText(new Date(last.at)), today)}`
                      : showPhone(c.phone);
                return (
                  <button key={c.phone} type="button" role="checkbox" className="wa-msg" style={{ minHeight: 62 }} aria-checked={on} disabled={inList} onClick={() => toggle(c.phone)}>
                    <span className="wa-tick">{on && <Check size={17} strokeWidth={3} />}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span className="la-one" style={{ display: "block", fontSize: 16.5, fontWeight: 650 }}>
                        {c.name || showPhone(c.phone)}
                      </span>
                      <span className="la-one la-muted" style={{ display: "block", fontSize: 14.5 }}>
                        {sub}
                      </span>
                    </span>
                    <span className="wa-ava" style={{ width: 38, height: 38, fontSize: 14.5 }}>
                      {initials(c.name) || c.phone.slice(-2)}
                    </span>
                  </button>
                );
              })}
            </div>
            {filtered.length > max && (
              <div style={{ display: "flex", justifyContent: "center", paddingTop: 14 }}>
                <button type="button" className="la-ghost" onClick={() => setMax(max + ROWS * 3)}>
                  Show more ({num(filtered.length - max)})
                </button>
              </div>
            )}
          </>
        )}
      </main>
      <div className="la-foot la-foot-up">
        <button type="button" className="la-cta la-grow" disabled={picked.size === 0} onClick={add}>
          {picked.size === 0 ? "Tick customers to add" : `Add ${num(picked.size)} ${picked.size === 1 ? "customer" : "customers"}`}
        </button>
      </div>
    </div>
  );
}
