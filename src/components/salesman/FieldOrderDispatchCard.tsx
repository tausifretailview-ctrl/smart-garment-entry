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

const STEPS = [
  ["packed", "Packed"],
  ["dispatched", "Dispatched"],
  ["delivered", "Delivered"],
] as const;
const RANK = { waiting: 0, packed: 1, dispatched: 2, delivered: 3 } as const;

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
  order: (FieldDispatchOrder & { id?: string; invoiced_sale_id?: string | null }) | null;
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

  if (!info || !hasFieldDispatchInfo(info)) return null;
  const rank = RANK[info.step];
  const rows: Array<[string, string]> = [
    ["Cartons", info.cartons != null ? String(info.cartons) : ""],
    ["Bundles", info.bundles != null ? String(info.bundles) : ""],
    ["Transport", info.transport ?? ""],
    ["Vehicle no", info.vehicleNo ?? ""],
    ["L.R. no", [info.lrNo ?? "", info.lrDate ? `dt ${day(info.lrDate)}` : ""].filter(Boolean).join(" ")],
    ["Bill no", info.billNo ?? ""],
    ["Sent with", info.dispatchedBy ?? ""],
  ].filter(([, v]) => v) as Array<[string, string]>;
  const stamp: Record<(typeof STEPS)[number][0], string> = {
    packed: when(info.packedAt),
    dispatched: when(info.dispatchedAt),
    delivered: when(info.deliveredAt),
  };

  return (
    <div className="mb-2 rounded-xl border border-blue-100 bg-white p-3 shadow-sm" data-testid="fs-order-dispatch">
      <div className="mb-2 text-[13px] font-bold text-blue-800">📦 Dispatch</div>
      <div className="mb-2 grid grid-cols-3 gap-1 text-center text-[11px]">
        {STEPS.map(([key, label], i) => {
          const done = rank >= i + 1;
          return (
            <div
              key={key}
              className={cn("rounded-lg px-1 py-1.5", done ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-400")}
              data-testid={`fs-dispatch-step-${key}`}
            >
              <div className="font-semibold">{done ? "✓ " : ""}{label}</div>
              {done && stamp[key] ? <div className="text-[10px] opacity-90">{stamp[key]}</div> : null}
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
