import { useEffect, useState } from "react";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  fetchFieldDispatchInfo,
  hasFieldDispatchInfo,
  type FieldDispatchInfo,
  type FieldDispatchOrder,
} from "@/lib/data/fieldOrderDispatch";
import { fieldInvoicePending, fieldOrderStage, type FieldOrderStageRow } from "@/lib/fieldOrderStatusAlerts";

/**
 * 29 Dec 2026 (Tausif): the salesman follows four steps once the shop accepts the order:
 * Accepted → Pending in dispatch → Packing done → Dispatched (Dispatch is the last step; an old
 * Delivered reads Dispatched), with "Invoice pending" until the Sale Bill is made.
 * 30 Dec 2026: the last step reads "Completed" (packing can be skipped).
 */
const STEPS = [
  ["accepted", "Accepted"],
  ["waiting", "Pending in dispatch"],
  ["packed", "Packing done"],
  ["dispatched", "Completed"],
] as const;
const RANK = { waiting: 2, packed: 3, dispatched: 4, delivered: 4 } as const;

const when = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : format(d, "dd MMM, h:mm a");
};
const day = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : format(d, "dd MMM yyyy");
};

/** Field Sales order screen: packing / dispatch / delivery details from Sales → Dispatch. */
export function FieldOrderDispatchCard({
  order,
}: {
  order: (FieldDispatchOrder & FieldOrderStageRow & { id?: string; invoiced_sale_id?: string | null }) | null;
}) {
  const [info, setInfo] = useState<FieldDispatchInfo | null>(null);

  useEffect(() => {
    let live = true;
    if (!order) {
      setInfo(null);
      return;
    }
    void fetchFieldDispatchInfo(supabase, order).then((i) => {
      if (live) setInfo(i);
    });
    return () => {
      live = false;
    };
  }, [order]);

  if (!info || !order) return null;
  const stage = fieldOrderStage(order);
  const accepted = stage === "confirmed" || stage === "packed" || stage === "dispatching";
  if (!accepted && !hasFieldDispatchInfo(info)) return null;
  const rank = RANK[info.step];
  const invoicePending = !info.billNo && fieldInvoicePending(order);
  const rows: Array<[string, string]> = [
    ["Cartons", info.cartons != null ? String(info.cartons) : ""],
    ["Bundles", info.bundles != null ? String(info.bundles) : ""],
    ["Transport", info.transport ?? ""],
    ["Vehicle no", info.vehicleNo ?? ""],
    ["L.R. no", [info.lrNo ?? "", info.lrDate ? `dt ${day(info.lrDate)}` : ""].filter(Boolean).join(" ")],
    ["Sent with", info.dispatchedBy ?? ""],
  ].filter(([, v]) => v) as Array<[string, string]>;
  const stamp: Record<(typeof STEPS)[number][0], string> = {
    accepted: "",
    waiting: "",
    packed: when(info.packedAt),
    dispatched: when(info.dispatchedAt),
  };

  return (
    <div className="mb-2 rounded-xl border border-blue-100 bg-white p-3 shadow-sm" data-testid="fs-order-dispatch">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[13px] font-bold text-blue-800">📦 Dispatch</span>
        {invoicePending ? (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800" data-testid="fs-dispatch-invoice-pending">
            Invoice pending
          </span>
        ) : info.billNo ? (
          <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-bold text-green-800">Bill {info.billNo}</span>
        ) : null}
      </div>
      <div className="mb-2 grid grid-cols-4 gap-1 text-center text-[11px]">
        {STEPS.map(([key, label], i) => {
          // Lit up to the order's step; the last step reached (Dispatched included) is ticked.
          const lit = rank >= i + 1;
          const tick = rank > i + 1 || (lit && key !== "waiting");
          return (
            <div
              key={key}
              className={cn(
                "rounded-lg px-1 py-1.5",
                lit ? (rank === i + 1 && key === "waiting" ? "bg-amber-500 text-white" : "bg-blue-600 text-white") : "bg-slate-100 text-slate-400",
              )}
              data-testid={`fs-dispatch-step-${key}`}
            >
              <div className="font-semibold leading-tight">{tick ? "✓ " : ""}{label}</div>
              {lit && stamp[key] ? <div className="text-[10px] opacity-90">{stamp[key]}</div> : null}
            </div>
          );
        })}
      </div>
      {rows.length > 0 && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
          {rows.map(([k, v]) => (
            <div key={k} className="flex min-w-0 justify-between gap-2 border-b border-slate-100 py-0.5">
              <span className="shrink-0 text-slate-500">{k}</span>
              <span className="truncate font-semibold text-slate-800">{v}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
