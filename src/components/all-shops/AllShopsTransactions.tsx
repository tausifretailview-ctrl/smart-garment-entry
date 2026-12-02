import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ArrowRight, ExternalLink, Loader2, RefreshCw, Search, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GROUP_PERIODS, groupPeriodRange, type GroupPeriod, type GroupShop } from "@/lib/data/groupShops";
import {
  GROUP_TXN_DIRECTION,
  GROUP_TXN_LABEL,
  GROUP_TXN_TYPES,
  fetchGroupTxnLines,
  fetchGroupTxnPage,
  fillVoucherParties,
  mergeGroupTxnPages,
  summarizeGroupTxns,
  txnModeLabel,
  txnShopPath,
  txnStatusLabel,
  type GroupTxn,
  type GroupTxnCursor,
  type GroupTxnDb,
  type GroupTxnFilter,
  type GroupTxnType,
} from "@/lib/data/groupTransactions";
import { cn } from "@/lib/utils";

export const GROUP_TXN_QUERY_HEAD = "all-shops-transactions";

const db = supabase as unknown as GroupTxnDb;
const inr = (v: number) => `₹${(Math.round(v * 100) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export type GroupListPeriod = GroupPeriod | "custom";
type Period = GroupListPeriod;
/** The period picked in the list, with its dates (the owner phone's shop cards follow it). */
export type GroupListPeriodPick = { period: GroupListPeriod; from: string; to: string };

const TYPE_TONE: Record<GroupTxnType, string> = {
  sale: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  sale_return: "bg-rose-50 text-rose-700 ring-rose-200",
  purchase: "bg-orange-50 text-orange-700 ring-orange-200",
  receipt: "bg-teal-50 text-teal-700 ring-teal-200",
  payment: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  expense: "bg-amber-50 text-amber-800 ring-amber-200",
  transfer: "bg-sky-50 text-sky-700 ring-sky-200",
};

function timeOf(row: GroupTxn): string {
  const d = new Date(row.at);
  if (Number.isNaN(d.getTime())) return row.date;
  return d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });
}

/**
 * All shops' transactions in one list (Patel R Choice, Dec 2026). Used by All Shops on Windows
 * and by the owner's phone app. Read only: "Open in this shop" switches to the shop.
 */
export function AllShopsTransactions({
  shops,
  phone = false,
  initialPeriod = "today",
  initialShops,
  initialTypes,
  initialCustom,
  onPeriodChange,
  onRefresh,
  hideDc = false,
}: {
  shops: ReadonlyArray<GroupShop>;
  /** Phone layout: cards instead of a table. */
  phone?: boolean;
  initialPeriod?: GroupListPeriod;
  /** Dates of "Dates" (custom) when the list opens on it. */
  initialCustom?: { from: string; to: string };
  /** Told whenever the period or its dates change. */
  onPeriodChange?: (pick: GroupListPeriodPick) => void;
  /** Refresh also reloads the caller's figures. */
  onRefresh?: () => void;
  initialShops?: ReadonlyArray<string>;
  initialTypes?: ReadonlyArray<GroupTxnType>;
  hideDc?: boolean;
}) {
  const navigate = useNavigate();
  const [period, setPeriod] = useState<Period>(initialPeriod);
  const today = groupPeriodRange("today", new Date()).from;
  const [customFrom, setCustomFrom] = useState(initialCustom?.from ?? today);
  const [customTo, setCustomTo] = useState(initialCustom?.to ?? today);
  const [pickedShops, setPickedShops] = useState<string[] | null>(initialShops ? [...initialShops] : null);
  // null = every type; otherwise the types picked (tapping a type picks it, like the shop chips).
  const [pickedTypes, setPickedTypes] = useState<GroupTxnType[] | null>(initialTypes?.length ? [...initialTypes] : null);
  const types = pickedTypes ?? GROUP_TXN_TYPES.map((t) => t.id);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<GroupTxn | null>(null);

  // Search runs a moment after typing stops.
  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchText.trim()), 400);
    return () => window.clearTimeout(t);
  }, [searchText]);
  useEffect(() => {
    if (initialShops) setPickedShops([...initialShops]);
  }, [initialShops]);
  useEffect(() => {
    if (initialTypes?.length) setPickedTypes([...initialTypes]);
  }, [initialTypes]);
  useEffect(() => {
    setPeriod(initialPeriod);
  }, [initialPeriod]);

  const range = useMemo(() => {
    if (period !== "custom") return groupPeriodRange(period, new Date());
    return customFrom <= customTo ? { from: customFrom, to: customTo } : { from: customTo, to: customFrom };
  }, [period, customFrom, customTo]);

  const onPeriodChangeRef = useRef(onPeriodChange);
  onPeriodChangeRef.current = onPeriodChange;
  useEffect(() => {
    onPeriodChangeRef.current?.({ period, from: range.from, to: range.to });
  }, [period, range.from, range.to]);

  const allIds = shops.map((s) => s.id);
  const shopIdsShown = (pickedShops ?? allIds).filter((id) => allIds.includes(id));
  const filter: GroupTxnFilter = {
    shops: shopIdsShown,
    types,
    from: range.from,
    to: range.to,
    search,
    hideDc,
  };

  const query = useInfiniteQuery({
    queryKey: [GROUP_TXN_QUERY_HEAD, shopIdsShown.join(","), types.join(","), range.from, range.to, search, hideDc],
    enabled: shopIdsShown.length > 0 && types.length > 0,
    staleTime: 60_000,
    initialPageParam: {} as GroupTxnCursor,
    queryFn: async ({ pageParam }) => {
      const page = await fetchGroupTxnPage(db, filter, pageParam);
      return { ...page, rows: await fillVoucherParties(db, page.rows) };
    },
    getNextPageParam: (last) =>
      types.some((t) => last.cursor[t] && !last.cursor[t]!.done) ? last.cursor : undefined,
  });

  const merged = useMemo(
    () => mergeGroupTxnPages(query.data?.pages ?? [], { types, search, shops: shopIdsShown }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shopIdsShown is derived from pickedShops / shops
    [query.data, types.join(","), search, shopIdsShown.join(",")],
  );
  const totals = summarizeGroupTxns(merged.rows);
  const shopName = (id: string | null | undefined) => shops.find((s) => s.id === id)?.name ?? "Other shop";

  const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  const chip = (on: boolean) =>
    cn(
      "rounded-full border px-3 py-1 text-sm font-semibold transition-colors",
      on ? "border-sky-600 bg-sky-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
    );

  return (
    <div className="flex min-h-0 flex-col gap-3" data-testid="all-shops-transactions">
      {/* Filters */}
      <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Period">
          {[...GROUP_PERIODS, { id: "custom" as const, label: "Dates" }].map((p) => (
            <button key={p.id} type="button" role="tab" aria-selected={period === p.id} className={chip(period === p.id)} onClick={() => setPeriod(p.id)}>
              {p.label}
            </button>
          ))}
          {period === "custom" ? (
            <span className="flex items-center gap-1.5">
              <Input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value || today)} className="h-8 w-[9.5rem]" aria-label="From date" />
              <span className="text-slate-400">to</span>
              <Input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value || today)} className="h-8 w-[9.5rem]" aria-label="To date" />
            </span>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            className="ml-auto gap-1.5"
            onClick={() => {
              void query.refetch();
              onRefresh?.();
            }}
            disabled={query.isFetching}
            aria-label="Refresh"
          >
            <RefreshCw className={cn("h-4 w-4", query.isFetching && "animate-spin")} />
            {phone ? null : "Refresh"}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2" data-testid="txn-shop-filter">
          <button type="button" className={chip(pickedShops === null)} onClick={() => setPickedShops(null)}>
            All shops
          </button>
          {shops.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={pickedShops?.includes(s.id) ?? false}
              className={chip(pickedShops?.includes(s.id) ?? false)}
              onClick={() => {
                const next = toggle(pickedShops ?? [], s.id);
                setPickedShops(next.length ? next : null);
              }}
            >
              {s.name}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2" data-testid="txn-type-filter">
          <button type="button" className={chip(pickedTypes === null)} onClick={() => setPickedTypes(null)}>
            All types
          </button>
          {GROUP_TXN_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={pickedTypes?.includes(t.id) ?? false}
              className={chip(pickedTypes?.includes(t.id) ?? false)}
              onClick={() => {
                const next = toggle(pickedTypes ?? [], t.id);
                setPickedTypes(next.length ? next : null);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search bill no., customer, supplier, mobile or amount"
            className="h-9 pl-8 pr-8"
            aria-label="Search transactions"
          />
          {searchText ? (
            <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" onClick={() => setSearchText("")} aria-label="Clear search">
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Totals of the rows shown */}
      <div className="flex flex-wrap gap-2" data-testid="txn-totals">
        {GROUP_TXN_TYPES.filter((t) => types.includes(t.id) && totals[t.id].count > 0).map((t) => (
          <span key={t.id} className={cn("rounded-lg px-2.5 py-1 text-sm ring-1", TYPE_TONE[t.id])} data-testid={`txn-total-${t.id}`}>
            <b>{t.label}</b> {inr(totals[t.id].amount)} · {totals[t.id].count}
          </span>
        ))}
        {merged.hasMore ? <span className="self-center text-xs text-slate-500">Totals of the rows shown. Load more for the rest.</span> : null}
      </div>

      {/* List */}
      {query.isLoading ? (
        <div className="flex items-center gap-2 p-4 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading all shops…
        </div>
      ) : query.isError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          Could not read the shops' transactions. {(query.error as Error)?.message}
          <Button size="sm" variant="outline" className="ml-2" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      ) : merged.rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500" data-testid="txn-empty">
          No transactions in these shops for {range.from === range.to ? range.from : `${range.from} to ${range.to}`}.
        </div>
      ) : phone ? (
        <div className="space-y-2" data-testid="txn-list">
          {merged.rows.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setOpen(r)}
              className={cn("w-full rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm active:bg-slate-50", r.cancelled && "opacity-60")}
              data-testid="txn-row"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-bold ring-1", TYPE_TONE[r.type])}>{GROUP_TXN_LABEL[r.type]}</span>
                    <span className="truncate text-xs font-bold text-slate-700" data-testid="txn-shop">
                      {shopName(r.organizationId)}
                      {r.type === "transfer" ? ` → ${shopName(r.toOrganizationId)}` : ""}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-[15px] font-semibold text-slate-900">{r.party || "—"}</div>
                  <div className="truncate text-xs text-slate-500">
                    {r.number} · {timeOf(r)}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className={cn("text-base font-bold tabular-nums", r.cancelled ? "line-through text-slate-400" : GROUP_TXN_DIRECTION[r.type] === "out" ? "text-rose-700" : "text-slate-900")}>
                    {inr(r.amount)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {[txnModeLabel(r.mode), txnStatusLabel(r)].filter(Boolean).join(" · ")}
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="overflow-auto rounded-xl border border-slate-200 bg-white" data-testid="txn-list">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Time</th>
                <th className="px-3 py-2">Shop</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Number</th>
                <th className="px-3 py-2">Customer / supplier</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2">Mode</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {merged.rows.map((r) => (
                <tr
                  key={r.key}
                  className={cn("cursor-pointer border-t border-slate-100 hover:bg-sky-50/60", r.cancelled && "opacity-60")}
                  onClick={() => setOpen(r)}
                  data-testid="txn-row"
                >
                  <td className="whitespace-nowrap px-3 py-2 text-slate-600">{timeOf(r)}</td>
                  <td className="px-3 py-2 font-semibold text-slate-800" data-testid="txn-shop">
                    {shopName(r.organizationId)}
                    {r.type === "transfer" ? <span className="font-normal text-slate-500"> → {shopName(r.toOrganizationId)}</span> : null}
                  </td>
                  <td className="px-3 py-2">
                    <span className={cn("rounded px-1.5 py-0.5 text-xs font-bold ring-1", TYPE_TONE[r.type])}>{GROUP_TXN_LABEL[r.type]}</span>
                  </td>
                  <td className="px-3 py-2 font-medium text-slate-800">{r.number}</td>
                  <td className="max-w-[16rem] truncate px-3 py-2 text-slate-700">{r.party || "—"}</td>
                  <td className={cn("px-3 py-2 text-right font-bold tabular-nums", r.cancelled ? "line-through text-slate-400" : GROUP_TXN_DIRECTION[r.type] === "out" ? "text-rose-700" : "text-slate-900")}>
                    {inr(r.amount)}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{txnModeLabel(r.mode)}</td>
                  <td className="px-3 py-2 text-slate-600">{txnStatusLabel(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {merged.hasMore ? (
        <Button variant="outline" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage} className="self-center" data-testid="txn-load-more">
          {query.isFetchingNextPage ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
          Load more
        </Button>
      ) : null}

      <GroupTxnDetailDialog
        row={open}
        shopName={shopName}
        onClose={() => setOpen(null)}
        onOpenInShop={(r) => {
          const slug = shops.find((s) => s.id === r.organizationId)?.slug;
          setOpen(null);
          if (slug) navigate(`/${slug}${txnShopPath(r)}`);
        }}
      />
    </div>
  );
}

/** One transaction, read only, without switching shop. */
function GroupTxnDetailDialog({
  row,
  shopName,
  onClose,
  onOpenInShop,
}: {
  row: GroupTxn | null;
  shopName: (id: string | null | undefined) => string;
  onClose: () => void;
  onOpenInShop: (row: GroupTxn) => void;
}) {
  const lines = useQuery({
    queryKey: [GROUP_TXN_QUERY_HEAD, "lines", row?.type, row?.id],
    enabled: !!row,
    staleTime: 60_000,
    queryFn: () => fetchGroupTxnLines(db, row!),
  });
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto" data-testid="txn-detail">
        {row ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center gap-2">
                <span className={cn("rounded px-1.5 py-0.5 text-xs font-bold ring-1", TYPE_TONE[row.type])}>{GROUP_TXN_LABEL[row.type]}</span>
                {row.number}
              </DialogTitle>
              <DialogDescription>
                {shopName(row.organizationId)}
                {row.type === "transfer" ? ` → ${shopName(row.toOrganizationId)}` : ""} · {timeOf(row)}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">{row.type === "purchase" ? "Supplier" : row.type === "transfer" ? "Quantity" : "Party"}</span>
                <span className="text-right font-semibold">{row.party || "—"}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Amount</span>
                <span className="text-lg font-bold tabular-nums">{inr(row.amount)}</span>
              </div>
              {txnModeLabel(row.mode) || txnStatusLabel(row) ? (
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Payment</span>
                  <span>{[txnModeLabel(row.mode), txnStatusLabel(row)].filter(Boolean).join(" · ")}</span>
                </div>
              ) : null}
            </div>
            {lines.isLoading ? (
              <div className="flex items-center gap-2 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading items…
              </div>
            ) : (lines.data ?? []).length > 0 ? (
              <div className="rounded-lg border border-slate-200" data-testid="txn-detail-lines">
                {(lines.data ?? []).map((l, i) => (
                  <div key={i} className="flex items-start justify-between gap-3 border-t border-slate-100 px-3 py-2 text-sm first:border-t-0">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800">{l.name}</div>
                      <div className="text-xs text-slate-500">
                        {l.size ? `${l.size} · ` : ""}
                        {l.qty.toLocaleString("en-IN")} × {inr(l.rate)}
                      </div>
                    </div>
                    <div className="shrink-0 font-semibold tabular-nums">{inr(l.amount)}</div>
                  </div>
                ))}
              </div>
            ) : null}
            <Button className="w-full gap-1.5" onClick={() => onOpenInShop(row)} data-testid="txn-open-in-shop">
              <ExternalLink className="h-4 w-4" /> Open in {shopName(row.organizationId)}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
