/**
 * Supplier of a phone purchase bill: a drop-down of the shop's suppliers under the box. Typing
 * filters it by name or mobile; the last used suppliers of this phone come first. A name the
 * shop does not have can be added (saved with the bill).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Loader2, Plus, Truck, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { STALE_LIVE } from "@/lib/queryStaleTimes";
import { fetchPurchaseSuppliers, norm, type PhoneBill, type SupplierRow } from "@/lib/phonePurchase";
import type { PurchaseAccent } from "./purchaseAccent";

const SHOWN = 60;
const recentKey = (orgId: string) => `ezzy_phone_purchase_suppliers_v1:${orgId}`;

function readRecent(orgId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(recentKey(orgId)) || "[]");
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

export function rememberSupplier(orgId: string, supplierId: string | null): void {
  if (!supplierId) return;
  try {
    const next = [supplierId, ...readRecent(orgId).filter((x) => x !== supplierId)].slice(0, 5);
    localStorage.setItem(recentKey(orgId), JSON.stringify(next));
  } catch {
    /* not important */
  }
}

/** Suppliers for the typed text: last used first, then A to Z. */
export function filterSuppliers(all: SupplierRow[], typed: string, recent: string[]): SupplierRow[] {
  const want = norm(typed);
  const digits = typed.replace(/\D/g, "");
  const hit = want
    ? all.filter(
        (s) => norm(s.supplier_name).includes(want) || (digits.length >= 3 && (s.phone || "").replace(/\D/g, "").includes(digits)),
      )
    : all;
  const rank = new Map(recent.map((id, i) => [id, i]));
  return [...hit].sort((a, b) => {
    const starts = want
      ? Number(norm(b.supplier_name).startsWith(want)) - Number(norm(a.supplier_name).startsWith(want))
      : 0;
    return starts || (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99) || a.supplier_name.localeCompare(b.supplier_name);
  });
}

export function PurchaseSupplierField({
  organizationId,
  accent,
  bill,
  onChange,
  disabled,
}: {
  organizationId: string;
  accent: PurchaseAccent;
  bill: PhoneBill;
  onChange: (patch: Partial<PhoneBill>) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const { data: suppliers, isLoading, error, refetch } = useQuery({
    queryKey: ["phone-purchase-suppliers", organizationId],
    queryFn: () => fetchPurchaseSuppliers(organizationId),
    enabled: !!organizationId,
    staleTime: STALE_LIVE,
  });
  const recent = useMemo(() => (open ? readRecent(organizationId) : []), [open, organizationId]);
  const matches = useMemo(() => filterSuppliers(suppliers ?? [], term, recent), [suppliers, term, recent]);
  const typed = term.trim().replace(/\s+/g, " ");
  const exact = matches.some((s) => norm(s.supplier_name) === norm(typed));
  const picked = bill.supplierId || bill.supplierName;

  // A tap outside closes the list.
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const openList = () => {
    if (disabled) return;
    setTerm("");
    setOpen(true);
    window.setTimeout(() => inputRef.current?.focus(), 30);
  };
  const pick = (s: SupplierRow) => {
    onChange({ supplierId: s.id, supplierName: s.supplier_name, supplierPhone: "", supplierGst: "" });
    setOpen(false);
  };

  return (
    <div ref={boxRef} className="relative" data-testid="pp-supplier">
      {open ? (
        <div className="relative">
          <input
            ref={inputRef}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Type supplier name or mobile"
            autoComplete="off"
            data-testid="pp-supplier-search"
            className={cn(accent.input, "h-[52px] pr-11")}
          />
          <button
            type="button"
            aria-label="Close supplier list"
            onClick={() => setOpen(false)}
            className="absolute right-1 top-1 flex h-11 w-10 items-center justify-center text-slate-500"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={openList}
          disabled={disabled}
          data-testid="pp-supplier-open"
          className="flex h-[52px] w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 text-left active:bg-slate-50"
        >
          <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", accent.soft)}>
            <Truck className="h-[18px] w-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            {picked ? (
              <span className="block truncate text-[16px] font-bold text-slate-900">{bill.supplierName}</span>
            ) : (
              <span className="block text-[15px] font-medium text-slate-500">Pick supplier</span>
            )}
            {picked && !bill.supplierId ? (
              <span className="block text-[11.5px] font-semibold leading-tight text-emerald-700">New supplier</span>
            ) : null}
          </span>
          <ChevronDown className="h-5 w-5 shrink-0 text-slate-500" />
        </button>
      )}

      {open ? (
        <div
          className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-[46vh] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white shadow-xl"
          data-testid="pp-supplier-list"
        >
          {isLoading ? (
            <p className="flex items-center gap-2 px-4 py-4 text-[14px] text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading suppliers…
            </p>
          ) : error && !suppliers ? (
            <button type="button" onClick={() => void refetch()} className="block w-full px-4 py-4 text-left text-[14px] text-red-600">
              Suppliers did not load. Tap to try again.
            </button>
          ) : null}
          {matches.slice(0, SHOWN).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => pick(s)}
              className="flex min-h-[52px] w-full items-center gap-3 border-b border-slate-100 px-3.5 py-2 text-left last:border-0 active:bg-slate-50"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-slate-900">{s.supplier_name}</span>
                {s.phone || recent.includes(s.id) ? (
                  <span className="block truncate text-[12px] text-slate-500">
                    {[recent.includes(s.id) ? "Last used" : "", s.phone || ""].filter(Boolean).join(" · ")}
                  </span>
                ) : null}
              </span>
              {bill.supplierId === s.id ? <Check className={cn("h-5 w-5 shrink-0", accent.text)} /> : null}
            </button>
          ))}
          {matches.length > SHOWN ? (
            <p className="px-4 py-2.5 text-[12.5px] text-slate-500">Type the name to see the other {matches.length - SHOWN}.</p>
          ) : null}
          {!isLoading && matches.length === 0 && !typed ? (
            <p className="px-4 py-3 text-[13.5px] text-slate-500">No supplier saved yet. Type a name to add one.</p>
          ) : null}
          {typed.length >= 2 && !exact ? (
            <button
              type="button"
              data-testid="pp-supplier-new"
              onClick={() => {
                onChange({ supplierId: null, supplierName: typed.toUpperCase(), supplierPhone: "", supplierGst: "" });
                setOpen(false);
              }}
              className={cn("sticky bottom-0 flex min-h-[52px] w-full items-center gap-2.5 border-t border-slate-200 bg-white px-3.5 text-left text-[14.5px] font-bold", accent.text)}
            >
              <Plus className="h-5 w-5 shrink-0" />
              <span className="min-w-0 truncate">Add new supplier “{typed.toUpperCase()}”</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {!open && picked && !bill.supplierId ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <input
            inputMode="tel"
            value={bill.supplierPhone}
            disabled={disabled}
            onChange={(e) => onChange({ supplierPhone: e.target.value })}
            placeholder="Mobile (optional)"
            aria-label="Supplier mobile"
            className={cn(accent.input, "h-11")}
          />
          <input
            value={bill.supplierGst}
            disabled={disabled}
            onChange={(e) => onChange({ supplierGst: e.target.value.toUpperCase() })}
            placeholder="GST no (optional)"
            aria-label="Supplier GST no"
            className={cn(accent.input, "h-11")}
          />
        </div>
      ) : null}
    </div>
  );
}
