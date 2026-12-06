import type { ReactNode } from "react";
import { ArrowLeftRight, ChevronRight, ClipboardCheck } from "lucide-react";
import { sumShopStats, transfersWaitingText, type GroupShop, type ShopStats, type TransferPipeline } from "@/lib/data/groupShops";
import { DAY_CLOSE_TONE_CLASS, dayCloseShortLabel, type ShopDayClose } from "@/lib/data/allShopsDayClose";
import type { GroupTxnType } from "@/lib/data/groupTransactions";
import { cn } from "@/lib/utils";

const inr = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const qty = (v: number) => Math.round(v).toLocaleString("en-IN");
const bills = (n: number) => `${qty(n)} ${Math.round(n) === 1 ? "bill" : "bills"}`;

function Tile({
  label,
  value,
  sub,
  tone,
  wide,
  onClick,
  testId,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: string;
  wide?: boolean;
  onClick?: () => void;
  testId?: string;
}) {
  const body = (
    <>
      <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      <span className={cn("block text-base font-extrabold tabular-nums text-slate-900", tone)}>{value}</span>
      {sub ? <span className="block text-[11px] text-slate-500">{sub}</span> : null}
    </>
  );
  const cls = cn("bg-white p-2.5 text-left", wide && "col-span-2");
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, "flex items-center gap-2 active:bg-slate-50")} data-testid={testId}>
      <span className="min-w-0 flex-1">{body}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
    </button>
  ) : (
    <div className={cls} data-testid={testId}>
      {body}
    </div>
  );
}

/**
 * Owner phone app → All Shops: the figures the desktop screen has and the phone did not
 * (Dec 2026) — purchases, customer dues, stock, day close and transfers waiting — for the
 * shop whose card is picked, or the total of all the shops. "Open shop" switches to the shop.
 */
export function OwnerAllShopsDetail({
  shops,
  picked,
  stats,
  loading,
  dayClose,
  dayCloseLoading,
  pipeline,
  periodLabel,
  oneDay,
  currentShopId,
  onOpenTransactions,
  onOpenShop,
}: {
  shops: readonly GroupShop[];
  /** The shop whose card is picked; none: the total of all the shops. */
  picked: GroupShop | undefined;
  stats: Record<string, ShopStats | null> | undefined;
  loading: boolean;
  dayClose: Record<string, ShopDayClose | null> | undefined;
  dayCloseLoading: boolean;
  pipeline: Record<string, TransferPipeline> | undefined;
  periodLabel: string;
  /** The period is one day: "Not closed" is then a clear answer. */
  oneDay: boolean;
  currentShopId: string | undefined;
  onOpenTransactions: (types: GroupTxnType[]) => void;
  onOpenShop: (shop: GroupShop) => void;
}) {
  const notRead = loading ? [] : shops.filter((s) => !stats?.[s.id]);
  const r = picked ? stats?.[picked.id] : sumShopStats(shops.map((s) => stats?.[s.id]));
  const num = (v: number | undefined, fmt: (n: number) => string) => (loading ? "…" : r ? fmt(v ?? 0) : "—");
  const close = picked ? dayClose?.[picked.id] : undefined;
  const closeLabel = dayCloseShortLabel(close, oneDay);
  const closedCount = shops.filter((s) => dayClose?.[s.id]?.closed).length;
  const waiting = picked
    ? transfersWaitingText(pipeline?.[picked.id])
    : (() => {
        // A transfer between two of the shops is "to accept" in one and "in transit" in the other: count it once.
        const count = shops.reduce((n, s) => n + (pipeline?.[s.id]?.toAccept.count ?? 0), 0);
        const pcs = shops.reduce((n, s) => n + (pipeline?.[s.id]?.toAccept.qty ?? 0), 0);
        return count > 0 ? `${count} waiting to be accepted · ${qty(pcs)} pcs` : "";
      })();

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" data-testid="owner-all-shops-detail">
      <header className="flex min-h-11 items-center justify-between gap-2 border-b border-slate-100 px-3 py-1.5">
        <span className="min-w-0">
          <span className="block truncate text-sm font-bold text-slate-900" data-testid="owner-all-shops-detail-title">
            {picked ? picked.name : `Total · ${shops.length} shops`}
          </span>
          <span className="block text-[11px] text-slate-500">
            {picked ? "Tap the card again for all shops" : "Tap a shop's card for that shop only"}
          </span>
        </span>
        {picked ? (
          picked.id === currentShopId ? (
            <span className="shrink-0 rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-bold text-teal-700">THIS SHOP</span>
          ) : (
            <button
              type="button"
              onClick={() => onOpenShop(picked)}
              className="inline-flex h-9 shrink-0 items-center gap-0.5 rounded-lg bg-sky-700 px-3 text-xs font-bold text-white active:bg-sky-800"
              data-testid="owner-all-shops-open"
            >
              Open shop
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>
          )
        ) : null}
      </header>

      {picked && !loading && !r ? (
        <p className="px-3 py-3 text-sm text-red-600" data-testid="owner-all-shops-unread">
          Could not read this shop. Pull down to try again.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-px bg-slate-100">
          <Tile
            wide
            label={`Sales · ${periodLabel}`}
            value={num(r?.total_sales, inr)}
            tone="text-emerald-700"
            sub={r ? `${bills(r.invoice_count)}${r.sale_return_total > 0 ? ` · returns ${inr(r.sale_return_total)}` : ""}` : undefined}
            onClick={() => onOpenTransactions(["sale", "sale_return"])}
            testId="owner-all-shops-sales"
          />
          <Tile
            label={`Purchases · ${periodLabel}`}
            value={num(r?.total_purchase, inr)}
            sub={r ? bills(r.purchase_count) : undefined}
            onClick={() => onOpenTransactions(["purchase"])}
            testId="owner-all-shops-purchases"
          />
          <Tile label={`Cash collected · ${periodLabel}`} value={num(r?.cash_collection, inr)} testId="owner-all-shops-cash" />
          <Tile
            label="Customer dues (now)"
            value={num(r?.total_receivables, inr)}
            tone={r && r.total_receivables > 0 ? "text-amber-800" : undefined}
            testId="owner-all-shops-dues"
          />
          <Tile
            label="Stock value (now)"
            value={num(r?.total_stock_value, inr)}
            sub={r ? `${qty(r.total_stock_qty)} pcs` : undefined}
            testId="owner-all-shops-stock"
          />
        </div>
      )}
      {!picked && notRead.length > 0 ? (
        <p className="border-t border-slate-100 px-3 py-1.5 text-xs font-semibold text-amber-700" data-testid="owner-all-shops-unread">
          Total is without {notRead.map((s) => s.name).join(", ")}: could not read. Pull down to try again.
        </p>
      ) : null}

      <div className="flex items-start gap-2 border-t border-slate-100 px-3 py-2 text-xs" data-testid="owner-all-shops-day-close">
        <ClipboardCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Day close</span>
          {dayCloseLoading ? (
            <span className="text-slate-400">…</span>
          ) : picked ? (
            <>
              <span className={cn("block font-bold", DAY_CLOSE_TONE_CLASS[closeLabel.tone])}>{closeLabel.text}</span>
              {close ? (
                <>
                  <span className="block text-slate-600">
                    Cash {inr(close.counted)}
                    {close.difference <= -1 ? <span className="font-semibold text-red-600"> · short {inr(-close.difference)}</span> : null}
                    {close.difference >= 1 ? <span className="font-semibold text-amber-700"> · excess {inr(close.difference)}</span> : null}
                  </span>
                  {close.closed ? (
                    <span className="block text-slate-500">
                      Owner {inr(close.toOwner)} · Bank {inr(close.toBank)} · Kept {inr(close.keptInDrawer)}
                    </span>
                  ) : null}
                  {close.closedBy ? <span className="block truncate text-slate-400">{close.closedBy}</span> : null}
                </>
              ) : null}
            </>
          ) : (
            <span className={cn("block font-bold", closedCount === shops.length ? "text-emerald-700" : "text-slate-800")}>
              {closedCount} of {shops.length} shops closed
            </span>
          )}
        </span>
      </div>

      <div className="flex items-start gap-2 border-t border-slate-100 px-3 py-2 text-xs" data-testid="owner-all-shops-transfers">
        <ArrowLeftRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Stock transfers waiting</span>
          <span className={cn("block font-bold", waiting ? "text-orange-700" : "text-slate-400")}>{waiting || "None"}</span>
        </span>
      </div>
    </section>
  );
}
