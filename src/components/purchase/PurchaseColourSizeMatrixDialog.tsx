import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { compareSizes } from "@/utils/sizeSort";
import { stockKey } from "@/utils/stockByColorSize";

export { buildStockByColorSize, stockKey } from "@/utils/stockByColorSize";

/**
 * Wholesale distributor qty window (Settings → Purchase "Wholesale: colour × size qty window").
 * Horizontal (Tausif, 21 Dec 2026): sizes across the top, one row per colour, one block per size
 * group, one qty box per colour + size, and the live stock of that colour + size beside each box. Gives the same items as SizeGridDialog to its onConfirm.
 */

export type MatrixVariant = {
  id: string;
  size: string;
  color?: string;
  pur_price?: number;
  sale_price?: number;
  mrp?: number;
  barcode?: string;
  product_id?: string;
  size_group_id?: string | null;
  isCustomSize?: boolean;
  [key: string]: unknown;
};

export type MatrixItem = { variant: MatrixVariant; qty: number };

type Props = {
  open: boolean;
  onClose: () => void;
  product: { product_name?: string; gst_per?: number; purchase_gst_percent?: number; hsn_code?: string } | null;
  variants: MatrixVariant[];
  onConfirm: (items: MatrixItem[]) => void;
  /** Live stock by stockKey(colour, size). */
  stockByKey?: Record<string, number>;
  sizeGroupNames?: Record<string, string>;
  groupName?: string;
  allowAddColor?: boolean;
  showMrp?: boolean;
  isLoading?: boolean;
};

export type MatrixRow = { key: string; size: string; groupId: string | null; isNew?: boolean };

export const rowKeyOf = (groupId: string | null | undefined, size: string) => `${groupId || ""}|${size}`;
export const cellKey = (rowKey: string, color: string) => `${rowKey}::${color}`;
const num = (s: string | undefined) => {
  const n = Number(String(s ?? "").trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Rows (sizes, per size group) and columns (colours) of the window. */
export function buildMatrixLayout(variants: MatrixVariant[]) {
  const rows = new Map<string, MatrixRow>();
  const colors: string[] = [];
  for (const v of variants) {
    const k = rowKeyOf(v.size_group_id, v.size);
    if (!rows.has(k)) rows.set(k, { key: k, size: v.size, groupId: v.size_group_id || null });
    const c = v.color || "";
    if (!colors.includes(c)) colors.push(c);
  }
  const groupOrder: (string | null)[] = [];
  for (const v of variants) {
    const g = v.size_group_id || null;
    if (!groupOrder.includes(g)) groupOrder.push(g);
  }
  const sortedRows = [...rows.values()].sort(
    (a, b) => groupOrder.indexOf(a.groupId) - groupOrder.indexOf(b.groupId) || compareSizes(a.size, b.size),
  );
  return { rows: sortedRows, colors };
}

/**
 * Items for onConfirm: an existing size line for a colour + size that has one, else a new size
 * (isCustomSize) on that colour, carrying the product of its size group. Typed prices at the
 * top go on every item.
 */
export function buildMatrixItems(args: {
  variants: MatrixVariant[];
  rows: MatrixRow[];
  colors: string[];
  qty: Record<string, string>;
  prices: { pur?: string; sale?: string; mrp?: string };
}): MatrixItem[] {
  const { variants, rows, colors, qty, prices } = args;
  const pur = num(prices.pur);
  const sale = num(prices.sale);
  const mrp = num(prices.mrp);
  const withPrices = (v: MatrixVariant): MatrixVariant => ({
    ...v,
    ...(pur > 0 ? { pur_price: pur } : {}),
    ...(sale > 0 ? { sale_price: sale } : {}),
    ...(mrp > 0 ? { mrp } : {}),
  });
  const first = variants[0];
  const items: MatrixItem[] = [];
  for (const color of colors) {
    for (const row of rows) {
      const q = num(qty[cellKey(row.key, color)]);
      if (q <= 0) continue;
      const existing = variants.find(
        (v) => (v.color || "") === color && v.size === row.size && (v.size_group_id || null) === row.groupId,
      );
      if (existing) {
        items.push({ variant: withPrices(existing), qty: q });
        continue;
      }
      const sameGroup = variants.find((v) => (v.size_group_id || null) === row.groupId) || first;
      const sameColor = variants.find((v) => (v.color || "") === color) || sameGroup;
      items.push({
        variant: withPrices({
          id: `custom-${color}-${row.key}-${Math.random().toString(36).slice(2, 8)}`,
          size: row.size,
          color: color || undefined,
          pur_price: Number(sameColor?.pur_price) || 0,
          sale_price: Number(sameColor?.sale_price) || 0,
          mrp: Number(sameColor?.mrp) || 0,
          product_id: sameGroup?.product_id,
          size_group_id: row.groupId,
          stock_qty: 0,
          barcode: undefined,
          isCustomSize: true,
        }),
        qty: q,
      });
    }
  }
  return items;
}

export function PurchaseColourSizeMatrixDialog({
  open,
  onClose,
  product,
  variants,
  onConfirm,
  stockByKey,
  sizeGroupNames,
  groupName,
  allowAddColor = true,
  showMrp = true,
  isLoading = false,
}: Props) {
  const { toast } = useToast();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [addedColors, setAddedColors] = useState<string[]>([]);
  const [addedRows, setAddedRows] = useState<MatrixRow[]>([]);
  const [pur, setPur] = useState("");
  const [sale, setSale] = useState("");
  const [mrp, setMrp] = useState("");
  const [newColor, setNewColor] = useState<string | null>(null);
  const [newSize, setNewSize] = useState<string | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  const layout = useMemo(() => buildMatrixLayout(variants), [variants]);
  const colors = useMemo(() => [...layout.colors, ...addedColors], [layout.colors, addedColors]);
  const rows = useMemo(() => [...layout.rows, ...addedRows], [layout.rows, addedRows]);
  const groupIds = useMemo(() => [...new Set(rows.map((r) => r.groupId))], [rows]);
  const showGroupLabel = groupIds.length > 1;

  useEffect(() => {
    if (!open) return;
    setQty({});
    setAddedColors([]);
    setAddedRows([]);
    setPur("");
    setSale("");
    setMrp("");
    setNewColor(null);
    setNewSize(null);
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

  const ref = variants[0];
  const startPur = Number(ref?.pur_price) || 0;
  const startSale = Number(ref?.sale_price) || 0;
  const startMrp = Number(ref?.mrp) || 0;
  const rateForTotal = num(pur) || startPur;

  const colorTotal = (c: string) => rows.reduce((s, r) => s + num(qty[cellKey(r.key, c)]), 0);
  const rowTotal = (r: MatrixRow) => colors.reduce((s, c) => s + num(qty[cellKey(r.key, c)]), 0);
  const totalQty = colors.reduce((s, c) => s + colorTotal(c), 0);
  const filledCells = Object.values(qty).filter((v) => num(v) > 0).length;

  const confirm = () => {
    const items = buildMatrixItems({ variants, rows, colors, qty, prices: { pur, sale, mrp } });
    if (items.length === 0) {
      toast({ title: "No qty", description: "Type a qty in at least one box.", variant: "destructive" });
      return;
    }
    onConfirm(items);
    onClose();
  };

  /**
   * Enter / → : next box along the colour's row, then the next colour, then the next size group.
   * ↑ / ↓ : same size in the colour above / below (same size group).
   */
  const moveFrom = (el: HTMLElement, dir: "down" | "up" | "left" | "right") => {
    const inputs = Array.from(tableRef.current?.querySelectorAll<HTMLInputElement>('input[data-matrix-qty="1"]') ?? []);
    let next: HTMLInputElement | undefined;
    if (dir === "left" || dir === "right") {
      const i = inputs.indexOf(el as HTMLInputElement);
      next = inputs[dir === "right" ? i + 1 : i - 1];
    } else {
      const { g, c, s: size } = el.dataset;
      const ci = colors.indexOf(c ?? "");
      const step = dir === "down" ? 1 : -1;
      for (let k = ci + step; k >= 0 && k < colors.length && !next; k += step) {
        next = inputs.find((i) => i.dataset.g === g && i.dataset.s === size && i.dataset.c === colors[k]);
      }
    }
    if (next) {
      next.focus();
      next.select();
    }
  };

  const addColor = (raw: string) => {
    const c = raw.trim().toUpperCase();
    if (!c) return setNewColor(null);
    if (colors.some((x) => x.toUpperCase() === c)) {
      toast({ title: "Colour exists", description: `${c} is already in the window.`, variant: "destructive" });
      return;
    }
    setAddedColors((p) => [...p, c]);
    setNewColor(null);
  };
  const addSize = (raw: string) => {
    const s = raw.trim().toUpperCase();
    if (!s) return setNewSize(null);
    const g = groupIds[groupIds.length - 1] ?? null;
    if (rows.some((r) => r.size.toUpperCase() === s && r.groupId === g)) {
      toast({ title: "Size exists", description: `Size ${s} is already in the window.`, variant: "destructive" });
      return;
    }
    setAddedRows((p) => [...p, { key: rowKeyOf(g, s), size: s, groupId: g, isNew: true }]);
    setNewSize(null);
  };

  const gst = product?.purchase_gst_percent ?? product?.gst_per ?? 0;
  const stockOf = (color: string, size: string) =>
    stockByKey ? stockByKey[stockKey(color, size)] ?? 0 : undefined;
  const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="max-h-[92vh] w-max min-w-[min(96vw,600px)] max-w-[min(96vw,1200px)] gap-0 overflow-hidden p-0"
        data-testid="purchase-matrix-dialog"
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && (e.key === "Enter" || e.key === "a")) {
            e.preventDefault();
            confirm();
          }
        }}
      >
        <DialogHeader className="bg-slate-800 px-4 py-2 pr-10 text-white">
          <DialogTitle className="flex flex-wrap items-center gap-2 text-[16px] text-white">
            {product?.product_name || "…"}
            {groupName ? (
              <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[12px] font-bold text-violet-700">
                Size group {groupName}
              </span>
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
            <div className="flex w-0 min-w-full flex-wrap items-end gap-2 border-b bg-slate-50 px-4 py-2">
              {showMrp && (
                <PriceBox label="MRP" value={mrp} placeholder={startMrp} onChange={setMrp} testId="matrix-mrp" />
              )}
              <PriceBox label="Pur. Rate" value={pur} placeholder={startPur} onChange={setPur} testId="matrix-pur" />
              <PriceBox label="Sale Rate" value={sale} placeholder={startSale} onChange={setSale} testId="matrix-sale" />
              <div className="text-[12px]">
                <div className="mb-0.5 font-semibold text-slate-600">GST</div>
                <div className="flex h-8 items-center rounded-md border bg-white px-2 text-[14px] font-bold">{gst}%</div>
              </div>
              <div className="text-[12px]">
                <div className="mb-0.5 font-semibold text-slate-600">HSN</div>
                <div className="flex h-8 items-center rounded-md border bg-white px-2 text-[14px] font-bold">{product?.hsn_code || "—"}</div>
              </div>
            </div>

            {/* Horizontal (Tausif, 21 Dec 2026): sizes across the top, one row per colour, one block
                per size group; stock beside each box. */}
            <div ref={tableRef} className="max-h-[62vh] space-y-3 overflow-auto p-3" data-testid="purchase-matrix-table">
              {groupIds.map((gid, gi) => {
                const g = gid || "";
                const groupRows = rows.filter((r) => r.groupId === gid);
                const lastGroup = gi === groupIds.length - 1;
                const colorGroupTotal = (c: string) => groupRows.reduce((s, r) => s + num(qty[cellKey(r.key, c)]), 0);
                const groupTotal = colors.reduce((s, c) => s + colorGroupTotal(c), 0);
                return (
                  <div key={`g:${g}`} className="overflow-hidden rounded-lg border border-slate-300" data-testid="purchase-matrix-group">
                    {showGroupLabel && (
                      <div className="bg-violet-50 px-3 py-1.5 text-[15px] font-bold text-violet-800">
                        {(gid && sizeGroupNames?.[gid]) ? `Size group ${sizeGroupNames[gid]}` : "Other sizes"}
                      </div>
                    )}
                    <table className="w-full border-separate border-spacing-0">
                      <thead>
                        <tr>
                          <th className="min-w-[110px] bg-slate-700 px-2 py-1.5 text-left text-[13px] font-bold text-white">COLOUR / SIZE</th>
                          {groupRows.map((r) => (
                            <th key={r.key} className="min-w-[100px] border-l border-slate-600 bg-slate-800 px-1 py-1 text-center text-white">
                              <div className="text-[17px] font-extrabold leading-tight">{r.size}</div>
                              {r.isNew && (
                                <button
                                  type="button"
                                  className="text-[10px] font-semibold text-red-300 hover:text-white"
                                  onClick={() => setAddedRows((p) => p.filter((x) => x.key !== r.key))}
                                >
                                  remove
                                </button>
                              )}
                            </th>
                          ))}
                          {lastGroup && (
                            <th className="w-20 border-l border-slate-600 bg-slate-600 px-1 py-1 text-center">
                              {newSize === null ? (
                                <button
                                  type="button"
                                  className="whitespace-nowrap text-[12px] font-bold text-blue-200 hover:text-white"
                                  onClick={() => setNewSize("")}
                                >
                                  + Size
                                </button>
                              ) : (
                                <Input
                                  autoFocus
                                  className="h-8 w-16 bg-white text-[13px] text-slate-900"
                                  placeholder="Size"
                                  value={newSize}
                                  onChange={(e) => setNewSize(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      addSize(newSize);
                                    } else if (e.key === "Escape") {
                                      e.stopPropagation();
                                      setNewSize(null);
                                    }
                                  }}
                                  onBlur={() => addSize(newSize)}
                                />
                              )}
                            </th>
                          )}
                          <th className="w-16 border-l border-slate-600 bg-slate-700 px-2 py-1.5 text-center text-[12px] font-bold text-white">TOTAL</th>
                        </tr>
                      </thead>
                      <tbody>
                        {colors.map((c) => (
                          <tr key={c || "-"} className="hover:bg-blue-50/40">
                            <td className="border-b bg-slate-100 px-2 py-1 text-[15px] font-extrabold text-slate-800" data-testid="purchase-matrix-color">
                              {c || "—"}
                              {addedColors.includes(c) && (
                                <span className="ml-1 rounded bg-amber-200 px-1 text-[10px] text-amber-900">NEW</span>
                              )}
                            </td>
                            {groupRows.map((r) => {
                              const k = cellKey(r.key, c);
                              const val = qty[k] ?? "";
                              const stock = stockOf(c, r.size);
                              return (
                                <td key={k} className="border-b border-l px-1.5 py-1 text-center">
                                  <div className="flex items-center justify-center gap-1">
                                    <input
                                      type="number"
                                      min={0}
                                      inputMode="numeric"
                                      data-matrix-qty="1"
                                      data-g={g}
                                      data-c={c}
                                      data-s={r.size}
                                      aria-label={`${c || "—"} size ${r.size} qty`}
                                      className={cn(
                                        "block h-9 w-14 shrink-0 rounded-md border-[1.5px] text-center text-[17px] font-extrabold outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-200",
                                        num(val) > 0 ? "border-emerald-400 bg-emerald-50 text-emerald-800" : "border-slate-300 bg-white",
                                      )}
                                      placeholder="0"
                                      value={val}
                                      onFocus={(e) => e.currentTarget.select()}
                                      onChange={(e) => setQty((p) => ({ ...p, [k]: e.target.value }))}
                                      onKeyDown={(e) => {
                                        if (e.ctrlKey || e.metaKey) return;
                                        const map: Record<string, "down" | "up" | "left" | "right"> = {
                                          Enter: "right",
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
                                    {stock !== undefined && (
                                      <span
                                        className={cn("whitespace-nowrap text-left text-[11px] font-bold leading-none", stock > 0 ? "text-green-600" : "text-red-600")}
                                        title="Stock now"
                                        data-testid="purchase-matrix-stock"
                                      >
                                        Stk {stock.toLocaleString("en-IN")}
                                      </span>
                                    )}
                                  </div>
                                </td>
                              );
                            })}
                            {lastGroup && <td className="border-b border-l" />}
                            <td className="border-b border-l text-center text-[15px] font-extrabold">{colorGroupTotal(c) || ""}</td>
                          </tr>
                        ))}
                        <tr className="bg-blue-50 text-[14px] font-extrabold text-blue-700">
                          <td className="px-2 py-1.5">SIZE TOTAL</td>
                          {groupRows.map((r) => (
                            <td key={r.key} className="border-l text-center">
                              {rowTotal(r) || ""}
                            </td>
                          ))}
                          {lastGroup && <td className="border-l" />}
                          <td className="border-l text-center">{groupTotal}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                );
              })}
              {allowAddColor && (
                <div>
                  {newColor === null ? (
                    <button
                      type="button"
                      className="rounded-md border border-dashed border-blue-400 px-3 py-1 text-[13px] font-bold text-blue-600 hover:bg-blue-50"
                      onClick={() => setNewColor("")}
                    >
                      + Add colour
                    </button>
                  ) : (
                    <Input
                      autoFocus
                      className="h-8 w-40 text-[13px]"
                      placeholder="Colour"
                      value={newColor}
                      onChange={(e) => setNewColor(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.stopPropagation();
                          addColor(newColor);
                        } else if (e.key === "Escape") {
                          e.stopPropagation();
                          setNewColor(null);
                        }
                      }}
                      onBlur={() => addColor(newColor)}
                    />
                  )}
                </div>
              )}
            </div>

            <div className="flex w-0 min-w-full flex-wrap items-center justify-between gap-2 border-t bg-slate-50 px-4 py-2">
              <div className="text-[13px] leading-tight text-slate-600">
                Amount: <b className="text-[16px] text-slate-900">{money(totalQty * rateForTotal)}</b>
                {" · "}
                {filledCells} boxes filled
                <div className="text-[11px] text-slate-500">
                  Stk = live stock · Enter = next box · Ctrl+Enter = add
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="whitespace-nowrap rounded-full bg-blue-600 px-3 py-1 text-[14px] font-extrabold text-white">
                  Total Qty <span data-testid="purchase-matrix-total">{totalQty}</span>
                </span>
                <Button size="sm" variant="outline" onClick={onClose}>
                  <X className="mr-1 h-4 w-4" /> Cancel (Esc)
                </Button>
                <Button size="sm" onClick={confirm} data-testid="purchase-matrix-confirm">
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

function PriceBox({
  label,
  value,
  placeholder,
  onChange,
  testId,
}: {
  label: string;
  value: string;
  placeholder: number;
  onChange: (v: string) => void;
  testId: string;
}) {
  return (
    <label className="text-[12px]">
      <div className="mb-0.5 font-semibold text-slate-600">{label}</div>
      <Input
        type="number"
        min={0}
        tabIndex={-1}
        className="h-8 w-24 bg-white px-2 text-[14px] font-bold"
        value={value}
        placeholder={placeholder ? placeholder.toFixed(2) : "0"}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
      />
    </label>
  );
}
