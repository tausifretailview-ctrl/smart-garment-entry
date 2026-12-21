import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  buildMatrixLayout,
  cellKey,
  type MatrixRow,
  type MatrixVariant,
} from "@/components/purchase/PurchaseColourSizeMatrixDialog";

/**
 * Sale Bill "Wholesale search" qty window (Tausif, 21 Dec 2026: "size box compact with bigger
 * font, easy to add product like we done in purchase"). The Purchase colour × size window
 * (PurchaseColourSizeMatrixDialog) for selling: sizes down, colours across, stock beside each
 * box, and each size group with its own sale rate (heading row above its sizes). Only sizes the
 * article has can be sold, so a colour + size with no size line has no box.
 */

export type SaleMatrixVariant = MatrixVariant & { stock_qty?: number };
export type SaleMatrixItem = { variant: SaleMatrixVariant; qty: number };

const num = (s: string | undefined) => {
  const n = Number(String(s ?? "").trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** The size line of a box (colour + size + size group), when the article has one. */
export function saleMatrixCell(
  variants: readonly SaleMatrixVariant[],
  row: Pick<MatrixRow, "size" | "groupId">,
  color: string,
): SaleMatrixVariant | undefined {
  return variants.find(
    (v) => (v.color || "") === color && v.size === row.size && (v.size_group_id || null) === row.groupId,
  );
}

/** Rate of a size group: the highest-stock line's sale price, as the search row shows it. */
export function saleMatrixGroupRate(variants: readonly SaleMatrixVariant[], groupId: string | null): number {
  const list = variants.filter((v) => (v.size_group_id || null) === groupId);
  if (!list.length) return 0;
  const best = list.reduce((a, b) => ((Number(b.stock_qty) || 0) > (Number(a.stock_qty) || 0) ? b : a), list[0]);
  return Number(best.sale_price) || 0;
}

/** Items for the bill: each filled box's size line, at its group's typed rate when one was typed. */
export function buildSaleMatrixItems(args: {
  variants: readonly SaleMatrixVariant[];
  rows: readonly MatrixRow[];
  colors: readonly string[];
  qty: Record<string, string>;
  groupRates: Record<string, string>;
}): SaleMatrixItem[] {
  const items: SaleMatrixItem[] = [];
  for (const color of args.colors) {
    for (const row of args.rows) {
      const q = num(args.qty[cellKey(row.key, color)]);
      if (q <= 0) continue;
      const v = saleMatrixCell(args.variants, row, color);
      if (!v) continue;
      const rate = num(args.groupRates[row.groupId || ""]);
      items.push({ variant: rate > 0 ? { ...v, sale_price: rate } : v, qty: q });
    }
  }
  return items;
}

type Props = {
  open: boolean;
  onClose: () => void;
  product: { product_name?: string; gst_per?: number; sale_gst_percent?: number; hsn_code?: string } | null;
  variants: SaleMatrixVariant[];
  onConfirm: (items: SaleMatrixItem[]) => void;
  sizeGroupNames?: Record<string, string>;
  /** Red stock when a box asks for more than there is (Sale Bill still checks stock on add). */
  validateStock?: boolean;
  isLoading?: boolean;
};

export function SaleColourSizeMatrixDialog({
  open,
  onClose,
  product,
  variants,
  onConfirm,
  sizeGroupNames,
  validateStock = true,
  isLoading = false,
}: Props) {
  const { toast } = useToast();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [groupRates, setGroupRates] = useState<Record<string, string>>({});
  const tableRef = useRef<HTMLTableElement>(null);

  const { rows, colors } = useMemo(() => buildMatrixLayout(variants), [variants]);
  const groupIds = useMemo(() => [...new Set(rows.map((r) => r.groupId))], [rows]);
  const groupLabel = (g: string | null) => (g && sizeGroupNames?.[g]) || "";
  const rateOf = (g: string | null) => num(groupRates[g || ""]) || saleMatrixGroupRate(variants, g);

  useEffect(() => {
    if (!open) return;
    setQty({});
    setGroupRates({});
  }, [open, product?.product_name, variants]);

  useEffect(() => {
    if (!open || isLoading) return;
    const t = setTimeout(() => {
      const active = document.activeElement as HTMLElement | null;
      if (active?.getAttribute("data-matrix-qty") === "1") return;
      tableRef.current?.querySelector<HTMLInputElement>('input[data-matrix-qty="1"]')?.focus();
    }, 120);
    return () => clearTimeout(t);
  }, [open, isLoading, variants]);

  const colorTotal = (c: string) => rows.reduce((s, r) => s + num(qty[cellKey(r.key, c)]), 0);
  const rowTotal = (r: MatrixRow) => colors.reduce((s, c) => s + num(qty[cellKey(r.key, c)]), 0);
  const totalQty = colors.reduce((s, c) => s + colorTotal(c), 0);
  const amount = rows.reduce((s, r) => s + rowTotal(r) * rateOf(r.groupId), 0);

  const confirm = () => {
    const items = buildSaleMatrixItems({ variants, rows, colors, qty, groupRates });
    if (items.length === 0) {
      toast({ title: "No qty", description: "Type a qty in at least one box.", variant: "destructive" });
      return;
    }
    onConfirm(items);
    onClose();
  };

  /** Enter / arrows: down the colour, then the top of the next colour; skips sizes with no box. */
  const moveFrom = (el: HTMLElement, dir: "down" | "up" | "left" | "right") => {
    const inputs = Array.from(tableRef.current?.querySelectorAll<HTMLInputElement>('input[data-matrix-qty="1"]') ?? []);
    const r = Number(el.dataset.r);
    const c = Number(el.dataset.c);
    const at = (rr: number, cc: number) => inputs.find((i) => Number(i.dataset.r) === rr && Number(i.dataset.c) === cc);
    let next: HTMLInputElement | undefined;
    if (dir === "down" || dir === "up") {
      const order = colors.flatMap((_, cc) => rows.map((__, rr) => [rr, cc] as const)).filter(([rr, cc]) => at(rr, cc));
      const i = order.findIndex(([rr, cc]) => rr === r && cc === c);
      const pick = order[dir === "down" ? i + 1 : i - 1];
      next = pick ? at(pick[0], pick[1]) : undefined;
    } else {
      const step = dir === "left" ? -1 : 1;
      for (let cc = c + step; cc >= 0 && cc < colors.length && !next; cc += step) next = at(r, cc);
    }
    if (next) {
      next.focus();
      next.select();
    }
  };

  const gst = product?.sale_gst_percent ?? product?.gst_per ?? 0;
  const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const oneGroup = groupIds.length <= 1;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="max-h-[92vh] w-max min-w-[min(96vw,560px)] max-w-[min(96vw,1200px)] gap-0 overflow-hidden p-0"
        data-testid="sale-matrix-dialog"
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && (e.key === "Enter" || e.key === "a")) {
            e.preventDefault();
            confirm();
          }
        }}
      >
        <DialogHeader className="bg-slate-800 px-4 py-2 pr-10 text-white">
          <DialogTitle className="flex flex-wrap items-center gap-2 text-[18px] text-white">
            {product?.product_name || "…"}
            <span className="rounded-full bg-white/15 px-2 py-0.5 text-[12px] font-semibold">GST {gst}%</span>
            {product?.hsn_code ? (
              <span className="rounded-full bg-white/15 px-2 py-0.5 text-[12px] font-semibold">HSN {product.hsn_code}</span>
            ) : null}
          </DialogTitle>
        </DialogHeader>

        {isLoading ? (
          <div className="space-y-3 p-5" aria-busy="true">
            <Skeleton className="h-8 w-80" />
            <Skeleton className="h-48 w-full" />
          </div>
        ) : (
          <>
            <div className="max-h-[66vh] overflow-auto">
              <table ref={tableRef} className="w-full border-separate border-spacing-0" data-testid="sale-matrix-table">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th className="w-16 bg-slate-700 px-2 py-2 text-center text-[14px] font-bold text-white">SIZE</th>
                    {colors.map((c) => (
                      <th
                        key={c || "-"}
                        className="min-w-[120px] border-l border-slate-600 bg-slate-800 px-2 py-2 text-center text-[14px] font-bold text-white"
                        data-testid="sale-matrix-color"
                      >
                        {c || "QTY"}
                      </th>
                    ))}
                    <th className="w-20 border-l border-slate-600 bg-slate-700 px-2 py-1.5 text-center text-[12px] font-bold leading-tight text-white">
                      SIZE TOTAL
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, ri) => {
                    const groupStart = ri === 0 || rows[ri - 1].groupId !== r.groupId;
                    const g = r.groupId || "";
                    return [
                      groupStart ? (
                        <tr key={`g:${g}`} className="bg-violet-50" data-testid="sale-matrix-group">
                          <td colSpan={colors.length + 2} className="border-b px-2 py-1">
                            <div className="flex items-center gap-2 text-[14px] font-bold text-violet-800">
                              {groupLabel(r.groupId) ? <span>Size group {groupLabel(r.groupId)}</span> : oneGroup ? null : <span>Other sizes</span>}
                              <label className="flex items-center gap-1 text-[13px] text-slate-600">
                                Rate ₹
                                <input
                                  type="number"
                                  min={0}
                                  tabIndex={-1}
                                  className="h-8 w-24 rounded-md border border-violet-300 bg-white px-2 text-[15px] font-bold text-slate-900"
                                  value={groupRates[g] ?? ""}
                                  placeholder={saleMatrixGroupRate(variants, r.groupId).toFixed(2)}
                                  onChange={(e) => setGroupRates((p) => ({ ...p, [g]: e.target.value }))}
                                  data-testid="sale-matrix-rate"
                                />
                              </label>
                            </div>
                          </td>
                        </tr>
                      ) : null,
                      <tr key={r.key} className="hover:bg-blue-50/40">
                        <td className="border-b bg-slate-100 px-2 py-1 text-center text-[17px] font-extrabold text-slate-800">{r.size}</td>
                        {colors.map((c, ci) => {
                          const k = cellKey(r.key, c);
                          const cell = saleMatrixCell(variants, r, c);
                          if (!cell) return <td key={k} className="border-b border-l bg-slate-50 text-center text-slate-300">—</td>;
                          const val = qty[k] ?? "";
                          const stock = Number(cell.stock_qty) || 0;
                          const over = validateStock && num(val) > stock;
                          return (
                            <td key={k} className="border-b border-l px-2 py-1 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  inputMode="numeric"
                                  data-matrix-qty="1"
                                  data-r={ri}
                                  data-c={ci}
                                  aria-label={`${c || "—"} size ${r.size} qty`}
                                  className={cn(
                                    "block h-10 w-16 shrink-0 rounded-md border-[1.5px] text-center text-[18px] font-extrabold outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-200",
                                    over
                                      ? "border-red-500 bg-red-50 text-red-700"
                                      : num(val) > 0
                                        ? "border-emerald-400 bg-emerald-50 text-emerald-800"
                                        : "border-slate-300 bg-white",
                                  )}
                                  placeholder="0"
                                  value={val}
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) => setQty((p) => ({ ...p, [k]: e.target.value }))}
                                  onKeyDown={(e) => {
                                    if (e.ctrlKey || e.metaKey) return;
                                    const map: Record<string, "down" | "up" | "left" | "right"> = {
                                      Enter: "down",
                                      ArrowDown: "down",
                                      ArrowUp: "up",
                                      ArrowLeft: "left",
                                      ArrowRight: "right",
                                    };
                                    const dir = map[e.key];
                                    if (dir) {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      moveFrom(e.currentTarget, dir);
                                    }
                                  }}
                                />
                                <span
                                  className={cn("w-12 whitespace-nowrap text-left text-[13px] font-bold leading-none", stock > 0 ? "text-green-600" : "text-red-600")}
                                  title="Stock now"
                                  data-testid="sale-matrix-stock"
                                >
                                  Stk {stock.toLocaleString("en-IN")}
                                </span>
                              </div>
                            </td>
                          );
                        })}
                        <td className="border-b border-l text-center text-[15px] font-extrabold">{rowTotal(r) || ""}</td>
                      </tr>,
                    ];
                  })}
                  <tr className="sticky bottom-0 bg-blue-50 text-[15px] font-extrabold text-blue-700">
                    <td className="bg-blue-50 px-2 py-1.5 text-center">TOTAL</td>
                    {colors.map((c) => (
                      <td key={c || "-"} className="border-l text-center">
                        {colorTotal(c)}
                      </td>
                    ))}
                    <td className="border-l text-center" data-testid="sale-matrix-total">
                      {totalQty}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="flex w-0 min-w-full flex-wrap items-center justify-between gap-2 border-t bg-slate-50 px-4 py-2">
              <div className="text-[13px] leading-tight text-slate-600">
                Amount: <b className="text-[17px] text-slate-900">{money(amount)}</b>
                <div className="text-[11px] text-slate-500">Stk = stock now · Enter = next box · Ctrl+Enter = add</div>
              </div>
              <div className="flex items-center gap-2">
                <span className="whitespace-nowrap rounded-full bg-blue-600 px-3 py-1 text-[15px] font-extrabold text-white">
                  Total Qty {totalQty}
                </span>
                <Button size="sm" variant="outline" onClick={onClose}>
                  <X className="mr-1 h-4 w-4" /> Cancel (Esc)
                </Button>
                <Button size="sm" onClick={confirm} data-testid="sale-matrix-confirm">
                  <Plus className="mr-1 h-4 w-4" /> Add to bill (Ctrl+Enter)
                </Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
