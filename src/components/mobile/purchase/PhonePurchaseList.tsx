/**
 * Field Sales → Purchase: the purchase bills this login added on the phone, newest first, and one
 * bill with the barcode each size got. Read through phone_purchase_bills / phone_purchase_bill
 * (SQL 247): a salesman sees only his own bills, never the shop's purchase list.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ArrowLeft, ChevronRight, Loader2, PackagePlus, Plus, RefreshCw } from "lucide-react";
import { useSettings } from "@/hooks/useSettings";
import { STALE_LIVE } from "@/lib/queryStaleTimes";
import { cn } from "@/lib/utils";
import {
  billHasWork,
  fetchMyPurchase,
  fetchMyPurchases,
  phoneBillTotals,
  phoneDraftKey,
  readPhoneDraft,
  readPhonePurchaseSettings,
  type MyPurchaseRow,
} from "@/lib/phonePurchase";
import { PrintOnComputerNote, SavedLines } from "./PhonePurchaseEntry";
import { inr, PURCHASE_ACCENTS, type PurchaseAccent, type PurchaseAccentName } from "./purchaseAccent";

const billDay = (v: string) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : format(d, "dd MMM yyyy");
};

function PageHeader({ accent, safeTop, title, hint, onBack, children }: {
  accent: PurchaseAccent;
  safeTop: string;
  title: string;
  hint?: string;
  onBack: () => void;
  children?: React.ReactNode;
}) {
  return (
    <header className={cn("sticky top-0 z-20 shrink-0 text-white shadow-sm", accent.header)} style={{ paddingTop: safeTop }}>
      <div className="flex h-14 items-center gap-1 px-1.5">
        <button type="button" onClick={onBack} aria-label="Back" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:bg-white/20">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[18px] font-bold leading-tight">{title}</h1>
          {hint ? <p className="truncate text-[12.5px] leading-tight text-white/90">{hint}</p> : null}
        </div>
        {children}
      </div>
    </header>
  );
}

export function PhonePurchaseList({
  organizationId,
  userId,
  accent: accentName,
  safeTop,
  onBack,
  onNew,
  onOpen,
}: {
  organizationId: string;
  userId: string;
  accent: PurchaseAccentName;
  safeTop: string;
  onBack: () => void;
  onNew: () => void;
  onOpen: (billId: string) => void;
}) {
  const accent = PURCHASE_ACCENTS[accentName];
  const { data: orgSettings } = useSettings();
  const [draft] = useState(() => readPhoneDraft(localStorage, phoneDraftKey(organizationId, userId)));
  const waiting = draft && billHasWork(draft.bill) ? draft.bill : null;
  const waitingQty = waiting ? phoneBillTotals(waiting, readPhonePurchaseSettings(orgSettings as never)).qty : 0;

  const list = useQuery({
    queryKey: ["phone-purchase-mine", organizationId, userId],
    queryFn: () => fetchMyPurchases(organizationId),
    staleTime: STALE_LIVE,
  });
  const rows = list.data ?? [];

  return (
    <div className="flex min-h-full flex-col bg-slate-100 text-slate-900" data-testid="pp-list">
      <PageHeader accent={accent} safeTop={safeTop} title="Purchase" hint="Bills you added on this login" onBack={onBack}>
        <button
          type="button"
          aria-label="Refresh"
          onClick={() => void list.refetch()}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:bg-white/20"
        >
          <RefreshCw className={cn("h-5 w-5", list.isFetching && "animate-spin")} />
        </button>
      </PageHeader>
      <div className="space-y-3 p-3 pb-8">
        {waiting ? (
          <button
            type="button"
            onClick={onNew}
            data-testid="pp-continue"
            className="flex w-full items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-left active:bg-amber-100"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold text-amber-950">Continue unsaved bill</span>
              <span className="block truncate text-[13px] text-amber-900">
                {[waiting.supplierName || "No supplier yet", `${waitingQty} pcs`].join(" · ")}
              </span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-amber-800" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onNew}
            data-testid="pp-new"
            className={cn("flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-[17px] font-bold shadow-sm", accent.solid)}
          >
            <Plus className="h-5 w-5" /> New purchase bill
          </button>
        )}

        {list.isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-[72px] animate-pulse rounded-2xl bg-slate-200" />
            ))}
          </div>
        ) : list.error && rows.length === 0 ? (
          <button type="button" onClick={() => void list.refetch()} className="w-full rounded-2xl bg-white p-4 text-left text-[14px] font-semibold text-red-600 shadow-sm">
            Your bills did not load. Tap to try again.
          </button>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl bg-white px-6 py-10 text-center shadow-sm">
            <PackagePlus className="h-10 w-10 text-slate-400" strokeWidth={1.6} />
            <p className="mt-2 text-[15px] font-semibold text-slate-800">No purchase bills yet</p>
            <p className="mt-0.5 text-[13px] text-slate-600">Bills you save here show in this list and on the computer.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm">
            {rows.map((r) => (
              <BillRow key={r.id} row={r} onClick={() => onOpen(r.id)} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function BillRow({ row, onClick }: { row: MyPurchaseRow; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} data-testid="pp-bill-row" className="flex w-full items-center gap-3 px-3.5 py-3 text-left active:bg-slate-50">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15.5px] font-bold text-slate-900">{row.supplier_name}</span>
          <span className="block truncate text-[12.5px] text-slate-600">
            {[row.software_bill_no, billDay(row.bill_date)].filter(Boolean).join(" · ")}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className={cn("block text-[15.5px] font-bold tabular-nums", row.is_cancelled && "text-slate-500 line-through")}>{inr(Number(row.net_amount), 0)}</span>
          <span className={cn("block text-[12.5px]", row.is_cancelled ? "font-semibold text-red-600" : "text-slate-600")}>
            {row.is_cancelled ? "Cancelled" : `${Number(row.total_qty) || 0} pcs`}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
      </button>
    </li>
  );
}

export function PhonePurchaseBillView({
  organizationId,
  billId,
  accent: accentName,
  safeTop,
  onBack,
}: {
  organizationId: string;
  billId: string;
  accent: PurchaseAccentName;
  safeTop: string;
  onBack: () => void;
}) {
  const accent = PURCHASE_ACCENTS[accentName];
  const query = useQuery({
    queryKey: ["phone-purchase-mine", organizationId, "bill", billId],
    queryFn: () => fetchMyPurchase(organizationId, billId),
    staleTime: STALE_LIVE,
  });
  const bill = query.data;
  return (
    <div className="flex min-h-full flex-col bg-slate-100 text-slate-900" data-testid="pp-bill">
      <PageHeader accent={accent} safeTop={safeTop} title={bill?.software_bill_no || "Purchase bill"} hint={bill?.supplier_name} onBack={onBack} />
      <div className="space-y-3 p-3 pb-8">
        {bill ? (
          <>
            <div className="grid grid-cols-3 gap-2 rounded-2xl bg-white p-3.5 text-center shadow-sm">
              <Fact label="Pieces" value={String(Number(bill.total_qty) || 0)} />
              <Fact label="Amount" value={inr(Number(bill.net_amount), 0)} />
              <Fact label="Date" value={billDay(bill.bill_date)} />
            </div>
            {bill.supplier_invoice_no ? (
              <p className="px-1 text-[13.5px] text-slate-700">
                Supplier bill no. <b>{bill.supplier_invoice_no}</b>
              </p>
            ) : null}
            <SavedLines items={bill.items} />
            {bill.items.some((i) => i.barcode) ? <PrintOnComputerNote billNo={bill.software_bill_no} /> : null}
          </>
        ) : query.error ? (
          <button type="button" onClick={() => void query.refetch()} className="w-full rounded-2xl bg-white p-4 text-left text-[14px] font-semibold text-red-600 shadow-sm">
            This bill did not load. Tap to try again.
          </button>
        ) : (
          <Loader2 className="mx-auto mt-10 h-7 w-7 animate-spin text-slate-500" />
        )}
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[12.5px] text-slate-600">{label}</p>
      <p className="truncate text-[15.5px] font-bold tabular-nums">{value}</p>
    </div>
  );
}
