import { useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { Check, ChevronDown, ChevronRight, Globe, Search, Store } from "lucide-react";
import { Empty } from "@/components/leadsapp/bits";
import { fetchLinkedShops } from "@/lib/data/waApp";
import { fetchShopsLoggedOut, isSoftwareOwner } from "@/lib/data/waOwner";
import { fetchShopUnread } from "@/lib/data/waInbox";
import { overlaysClosed } from "@/lib/overlayBack";
import { initials, num, WA_OWNER_SLUG, waAppHomePath } from "@/lib/waApp";
import { useWaApp } from "./WaAppContext";
import { WaSheet } from "./bits";
import type { AppShop } from "@/lib/waAppScope";
import { shopUnreadKey } from "./useWaInbox";

/** Shops shown without a search field. */
const FEW = 8;

/** The shop's name on Inbox, Messages and Analysis: tap to see another shop, or all together. */
export function ScopePill() {
  const { scope, setShopsOpen } = useWaApp();
  if (scope.choices.length < 2) return null;
  return (
    <button type="button" className="wa-scope" aria-label={`${scope.name}, change shop`} onClick={() => setShopsOpen(true)} data-testid="wa-scope">
      <Store size={16} aria-hidden="true" />
      <span className="la-one">{scope.name}</span>
      <ChevronDown size={16} aria-hidden="true" />
    </button>
  );
}

/**
 * Is each shop's number linked: false = logged out, not there = not known. The owner and the
 * manager of a shop may see it, and the software owner of every shop.
 */
export function useLinkedShops(): Record<string, boolean | null> {
  const { scope } = useWaApp();
  const ids = scope.may.logs.map((s) => s.id);
  return (
    useQuery({
      queryKey: ["wa-app", "shop-links", scope.every ? "every" : ids.join(",")],
      queryFn: () => (scope.every ? fetchShopsLoggedOut() : fetchLinkedShops(ids)),
      enabled: ids.length > 1,
      staleTime: 60_000,
      retry: 1,
    }).data ?? {}
  );
}

function ShopCard({ shop, on, unread, off, onPick }: { shop: AppShop; on: boolean; unread: number; off: boolean; onPick: () => void }) {
  return (
    <button type="button" className="wa-pickcard" aria-pressed={on} onClick={onPick}>
      <span className="wa-ava" style={on ? { background: "var(--la-violet)", color: "#fff" } : undefined}>
        {initials(shop.name) || <Store size={21} />}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="la-one" style={{ display: "block", fontSize: 17, fontWeight: 650 }}>
          {shop.name}
        </span>
        {(off || unread > 0) && (
          <span className="la-one" style={{ display: "block", fontSize: 14.5, fontWeight: 600, color: off ? "#B3261A" : "var(--la-violet-ink)" }}>
            {off ? "WhatsApp is logged out" : unread === 1 ? "1 customer wrote" : `${num(unread)} customers wrote`}
          </span>
        )}
      </span>
      {unread > 0 && <span className="wa-count">{num(unread)}</span>}
      {on ? <Check size={21} color="#00705C" /> : <ChevronRight size={19} color="#667781" />}
    </button>
  );
}

/** All shops together, or one of them. The screen stays the same: Inbox opens the other shop's Inbox. */
export function ShopsSheet() {
  const { scope, orgId, userId, path, setShopsOpen } = useWaApp();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [search, setSearch] = useState("");
  const here = pathname.replace(/\/+$/, "");
  const sub = ["inbox", "messages", "analysis"].find((s) => here === path(s)) ?? "";

  const inbox = useMemo(() => (scope.every ? [] : scope.may.inbox), [scope]);
  const unread = useQueries({
    queries: inbox.map((s) => ({ queryKey: shopUnreadKey(s.id), queryFn: () => fetchShopUnread(s.id), staleTime: 10_000 })),
    combine: (all) => Object.fromEntries(all.map((q, i) => [inbox[i].id, q.data ?? 0])),
  });
  const linked = useLinkedShops();
  // The software owner who also has a shop goes to the view of every shop from here.
  const owner = useQuery({ queryKey: ["wa-app-owner", userId], queryFn: () => isSoftwareOwner(userId), enabled: !scope.every, staleTime: Infinity, retry: 1 }).data === true;

  const pick = (id: string | null) => {
    setShopsOpen(false);
    if (id === null ? !scope.all : scope.all || id !== orgId) void overlaysClosed().then(() => scope.choose(id, sub));
  };
  const word = search.trim().toLowerCase();
  const list = word ? scope.choices.filter((s) => s.name.toLowerCase().includes(word) || s.slug.includes(word)) : scope.choices;
  const total = Object.values(unread).reduce((a, n) => a + n, 0);
  return (
    <WaSheet title="Choose a shop" onClose={() => setShopsOpen(false)} testId="wa-shops">
      {scope.choices.length > FEW && (
        <label className="la-search" style={{ marginBottom: 12 }}>
          <Search size={20} />
          <input type="search" className="no-uppercase" aria-label="Search a shop" placeholder="Shop name" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingBottom: 12 }}>
        {scope.canAll && !word && (
          <button type="button" className="wa-pickcard" aria-pressed={scope.all} onClick={() => pick(null)} data-testid="wa-all-shops">
            <span className="wa-ava" style={scope.all ? { background: "var(--la-violet)", color: "#fff" } : undefined}>
              {scope.every ? <Globe size={22} /> : <Store size={22} />}
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 17, fontWeight: 700 }}>{scope.every ? "Every shop" : "All shops"}</span>
              <span className="la-muted" style={{ display: "block", fontSize: 14.5 }}>
                Messages and Inbox of {num(scope.every ? scope.choices.length : new Set([...scope.may.logs, ...scope.may.inbox].map((s) => s.id)).size)} shops together
              </span>
            </span>
            {total > 0 && <span className="wa-count">{num(total)}</span>}
            {scope.all ? <Check size={21} color="#00705C" /> : <ChevronRight size={19} color="#667781" />}
          </button>
        )}
        {list.map((s) => (
          <ShopCard key={s.id} shop={s} on={!scope.all && s.id === orgId} unread={unread[s.id] ?? 0} off={linked[s.id] === false} onPick={() => pick(s.id)} />
        ))}
        {list.length === 0 && <Empty text="No shop with this name." />}
        {scope.choices.length <= 1 && !scope.every && (
          <div className="la-muted" style={{ fontSize: 15 }}>
            This login has one shop. To see a second one here, add this login to it on the computer: Organization Management, Members, Add Existing User.
          </div>
        )}
        {owner && !scope.every && (
          <button
            type="button"
            className="wa-pickcard"
            onClick={() => {
              setShopsOpen(false);
              void overlaysClosed().then(() => navigate(waAppHomePath(WA_OWNER_SLUG), { replace: true }));
            }}
            data-testid="wa-every-shop"
          >
            <span className="wa-ava">
              <Globe size={22} />
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 17, fontWeight: 700 }}>Every shop on Ezzy ERP</span>
              <span className="la-muted" style={{ display: "block", fontSize: 14.5 }}>
                For the software owner, to read only
              </span>
            </span>
            <ChevronRight size={19} color="#667781" />
          </button>
        )}
      </div>
    </WaSheet>
  );
}
