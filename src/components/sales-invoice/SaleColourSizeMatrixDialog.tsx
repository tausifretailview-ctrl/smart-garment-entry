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
import { partIndexOfSize, splitRowsByParts, type SizeGroupPart } from "@/lib/sizeGroupParts";

/**
 * Sale Bill "Wholesale search" qty window (Tausif, 21 Dec 2026: "size box compact with bigger
 * font, easy to add product like we done in purchase"). The Purchase colour × size window
 * (PurchaseColourSizeMatrixDialog) for selling, laid out across (Tausif: "window as horizontal
 * format"): one block per size group with its sale rate, sizes across the top, one row per colour,
 * stock under each box. Only sizes the
 * article has can be sold, so a colour + size with no size line has no box, except a size of the
 * size group never imported (missingSize): a grey 0-stock box that takes no qty.
 */

export type SaleMatrixVariant = MatrixVariant & { stock_qty?: number; missingSize?: boolean; isCustomSize?: boolean };
export type SaleMatrixItem = { variant: SaleMatrixVariant; qty: number };

const num = (s: string | undefined) => {
  const n = Number(String(s ?? "").trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const mrpOf = (v: Pick<SaleMatrixVariant, "mrp">) => Math.round((Number(v.mrp) || 0) * 100) / 100;

/**
 * The size line of a box (colour + size + size group), when the article has one. With an MRP
 * (a row of a size group that has several MRPs), only a line at that MRP.
 */
export function saleMatrixCell(
  variants: readonly SaleMatrixVariant[],
  row: Pick<MatrixRow, "size" | "groupId">,
  color: string,
  mrp?: number | null,
): SaleMatrixVariant | undefined {
  return variants.find(
    (v) =>
      (v.color || "") === color &&
      v.size === row.size &&
      (v.size_group_id || null) === row.groupId &&
      (mrp == null || mrpOf(v) === mrp),
  );
}

/** One row of a size group block: a colour, or a colour at one MRP. */
export type SaleMatrixLine = { key: string; color: string; mrp: number | null };

/**
 * Rows of a size group block. One per colour; when the group has more than one MRP, one per
 * colour + MRP (Tausif, 31 Dec 2026: "MRP wise different row to enter qty, konse rate / MRP ka
 * stock de rahe he phir samjega"), grouped by MRP, lowest first, with that MRP's colours under it
 * like Stock Report → Article sizes (Tausif, 31 Dec 2026: "MRP wise colour show ... similar in
 * report").
 */
export function saleMatrixLines(
  variants: readonly SaleMatrixVariant[],
  groupId: string | null,
  colors: readonly string[],
  /** false: never split by MRP, one row per colour (Settings → Sale, Sale Order only). */
  splitByMrp = true,
): SaleMatrixLine[] {
  const inGroup = variants.filter((v) => (v.size_group_id || null) === groupId);
  const split = splitByMrp && saleMatrixGroupMrps(variants, groupId).length > 1;
  const lines: SaleMatrixLine[] = [];
  if (!split) {
    for (const c of colors) {
      if (inGroup.some((v) => (v.color || "") === c)) lines.push({ key: c, color: c, mrp: null });
    }
    return lines;
  }
  for (const m of [...new Set(inGroup.map(mrpOf))].sort((a, b) => a - b)) {
    for (const c of colors) {
      if (inGroup.some((v) => (v.color || "") === c && mrpOf(v) === m)) lines.push({ key: `${c}§${m}`, color: c, mrp: m });
    }
  }
  return lines;
}

/** Key of an MRP block's typed rate in the rates map (beside the size group's own key). */
export const saleMatrixMrpRateKey = (groupId: string | null, mrp: number) => `${groupId || ""}|m:${mrp}`;

/** Sale rate of an MRP block of a size group: its highest-stock size line's sale price. */
export function saleMatrixMrpRate(variants: readonly SaleMatrixVariant[], groupId: string | null, mrp: number): number {
  const list = variants.filter((v) => (v.size_group_id || null) === groupId && !v.missingSize && mrpOf(v) === mrp);
  if (!list.length) return 0;
  const best = list.reduce((a, b) => ((Number(b.stock_qty) || 0) > (Number(a.stock_qty) || 0) ? b : a), list[0]);
  return Number(best.sale_price) || 0;
}

/** Sale rate of a row: its highest-stock line's sale price. */
export function saleMatrixLineRate(
  variants: readonly SaleMatrixVariant[],
  groupId: string | null,
  line: SaleMatrixLine,
): number {
  const list = variants.filter(
    (v) =>
      (v.size_group_id || null) === groupId &&
      (v.color || "") === line.color &&
      !v.missingSize &&
      (line.mrp == null || mrpOf(v) === line.mrp),
  );
  if (!list.length) return 0;
  const best = list.reduce((a, b) => ((Number(b.stock_qty) || 0) > (Number(a.stock_qty) || 0) ? b : a), list[0]);
  return Number(best.sale_price) || 0;
}

/**
 * Sale Order: a colour + size with no size line yet gets a 0-stock "New" box (made on add),
 * priced like another line of that size group.
 */
export function saleMatrixNewCell(
  variants: readonly SaleMatrixVariant[],
  row: Pick<MatrixRow, "size" | "groupId">,
  color: string,
  mrp?: number | null,
): SaleMatrixVariant {
  const like =
    (mrp != null
      ? variants.find((v) => (v.color || "") === color && (v.size_group_id || null) === row.groupId && mrpOf(v) === mrp)
      : undefined) ||
    variants.find((v) => (v.color || "") === color && (v.size_group_id || null) === row.groupId) ||
    variants.find((v) => (v.size_group_id || null) === row.groupId) ||
    variants[0];
  return {
    id: `custom-${row.size}-${color}-${row.groupId || ""}${mrp != null ? `-m${mrp}` : ""}`,
    size: row.size,
    color,
    size_group_id: row.groupId,
    stock_qty: 0,
    sale_price: like?.sale_price ?? 0,
    mrp: like?.mrp ?? 0,
    pur_price: like?.pur_price,
    product_id: like?.product_id,
    isCustomSize: true,
  } as SaleMatrixVariant;
}

/**
 * Rate of a size group: the highest-stock line's sale price, as the search row shows it. With
 * `sizes` (a part of a split size group), only lines of those sizes.
 */
export function saleMatrixGroupRate(
  variants: readonly SaleMatrixVariant[],
  groupId: string | null,
  sizes?: readonly string[],
): number {
  const only = sizes ? new Set(sizes.map((s) => s.trim().toLowerCase())) : null;
  const list = variants.filter(
    (v) => (v.size_group_id || null) === groupId && (!only || only.has(String(v.size || "").trim().toLowerCase())),
  );
  if (!list.length) return 0;
  const best = list.reduce((a, b) => ((Number(b.stock_qty) || 0) > (Number(a.stock_qty) || 0) ? b : a), list[0]);
  return Number(best.sale_price) || 0;
}

/** The MRPs of a size group's lines (Tausif, 26 Dec 2026: "after select product open window also
 * show mrp"), lowest first, 0 left out. */
export function saleMatrixGroupMrps(variants: readonly SaleMatrixVariant[], groupId: string | null): number[] {
  const set = new Set<number>();
  for (const v of variants) {
    if ((v.size_group_id || null) !== groupId) continue;
    const m = Math.round((Number(v.mrp) || 0) * 100) / 100;
    if (m > 0) set.add(m);
  }
  return [...set].sort((a, b) => a - b);
}

/** The one block of the window when MRP wise rows are off (all size groups in one table). */
const MERGED_BLOCK = "__all__";

/**
 * Key of a block's typed rate: the size group, or the part of a split size group the size is in
 * (Settings → Product → Size Groups → Split; "Other sizes" = after the last part).
 */
export function saleMatrixBlockKey(
  groupId: string | null,
  size: string,
  sizeGroupParts?: Record<string, SizeGroupPart[]>,
): string {
  const parts = groupId ? sizeGroupParts?.[groupId] : undefined;
  if (!parts || parts.length < 2) return groupId || "";
  const i = partIndexOfSize(parts, size);
  return `${groupId}|p:${i >= 0 ? i : parts.length}`;
}

const fmtMrp = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

/** Items for the bill: each filled box's size line, at its group's typed rate when one was typed. */
export function buildSaleMatrixItems(args: {
  variants: readonly SaleMatrixVariant[];
  rows: readonly MatrixRow[];
  colors: readonly string[];
  qty: Record<string, string>;
  groupRates: Record<string, string>;
  /** Sale Order: boxes with no size line become new 0-stock sizes. */
  fillMissing?: boolean;
  /** false: one row per colour even when the group has several MRPs. */
  splitByMrp?: boolean;
  /** Split size groups: each part has its own rate box. */
  sizeGroupParts?: Record<string, SizeGroupPart[]>;
}): SaleMatrixItem[] {
  const items: SaleMatrixItem[] = [];
  const groupIds = [...new Set(args.rows.map((r) => r.groupId))];
  const lines = new Map(groupIds.map((g) => [g, saleMatrixLines(args.variants, g, args.colors, args.splitByMrp ?? true)]));
  for (const color of args.colors) {
    for (const row of args.rows) {
      for (const line of lines.get(row.groupId) ?? []) {
        if (line.color !== color) continue;
        const q = num(args.qty[cellKey(row.key, line.key)]);
        if (q <= 0) continue;
        const v =
          saleMatrixCell(args.variants, row, color, line.mrp) ??
          (args.fillMissing ? saleMatrixNewCell(args.variants, row, color, line.mrp) : undefined);
        if (!v || v.missingSize) continue;
        // A size group with several MRPs has a rate box per MRP block; otherwise one per group.
        const rate = num(
          args.groupRates[
            line.mrp != null
              ? saleMatrixMrpRateKey(row.groupId, line.mrp)
              : saleMatrixBlockKey(row.groupId, row.size, args.sizeGroupParts)
          ],
        );
        items.push({ variant: rate > 0 ? { ...v, sale_price: rate } : v, qty: q });
      }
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
  /** Sale Order: qty of each box (by id) pending on other open orders, shown as "R N" beside Stk. */
  reservedByVariant?: Record<string, { qty: number; tooltip: string }>;
  /** Footer button text (Sale Order: "Add to order"). */
  confirmLabel?: string;
  /**
   * Sale Order: "+ Size" / "+ Colour" in the window. A new size or colour gets 0-stock boxes
   * (id "custom-…", isCustomSize) that the page creates as size lines on add.
   */
  allowAddSizeColour?: boolean;
  /**
   * Block per MRP when a size group has several MRPs (default). Sale Order can turn it off in
   * Settings → Sale: one row per colour and one rate per size group, as before 31 Dec 2026.
   */
  splitByMrp?: boolean;
  /**
   * Size groups split into parts (Settings → Product → Size Groups → Split; Tausif, 1 Jan 2027,
   * KS FOOTWEAR): each part is its own block with its own rate box, instead of one long row.
   */
  sizeGroupParts?: Record<string, SizeGroupPart[]>;
};

/** One table of the window: a size group, a part of one, or (MRP wise rows off) many groups. */
type MatrixBlock = { id: string; gid: string | null; merged: boolean; rows: MatrixRow[]; partLabel: string | null };

/** 0-stock boxes for a size typed in the window: one per colour, in the given size group. */
export function newSizeBoxes(
  size: string,
  colors: readonly string[],
  groupId: string | null,
  like?: SaleMatrixVariant,
): SaleMatrixVariant[] {
  const s = size.trim().toUpperCase();
  if (!s) return [];
  return (colors.length ? colors : [""]).map((c) => ({
    id: `custom-${s}-${c}-${groupId || ""}`,
    size: s,
    color: c,
    size_group_id: groupId,
    stock_qty: 0,
    sale_price: like?.sale_price ?? 0,
    mrp: like?.mrp ?? 0,
    pur_price: like?.pur_price,
    product_id: like?.product_id,
    isCustomSize: true,
  }) as SaleMatrixVariant);
}

/** 0-stock boxes for a colour typed in the window: every size of the article. */
export function newColourBoxes(colour: string, variants: readonly SaleMatrixVariant[]): SaleMatrixVariant[] {
  const c = colour.trim().toUpperCase();
  if (!c) return [];
  const seen = new Set<string>();
  const out: SaleMatrixVariant[] = [];
  for (const v of variants) {
    const k = `${v.size_group_id || ""}|${v.size}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({
      id: `custom-${v.size}-${c}-${v.size_group_id || ""}`,
      size: v.size,
      color: c,
      size_group_id: v.size_group_id || null,
      stock_qty: 0,
      sale_price: v.sale_price,
      mrp: v.mrp,
      pur_price: v.pur_price,
      isCustomSize: true,
    } as SaleMatrixVariant);
  }
  return out;
}

export function SaleColourSizeMatrixDialog({
  open,
  onClose,
  product,
  variants: baseVariants,
  onConfirm,
  sizeGroupNames,
  validateStock = true,
  isLoading = false,
  reservedByVariant,
  confirmLabel = "Add to bill",
  allowAddSizeColour = false,
  splitByMrp = true,
  sizeGroupParts,
}: Props) {
  const { toast } = useToast();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [groupRates, setGroupRates] = useState<Record<string, string>>({});
  const tableRef = useRef<HTMLDivElement>(null);
  const [extra, setExtra] = useState<SaleMatrixVariant[]>([]);
  const [adding, setAdding] = useState<null | "size" | "colour">(null);
  const [addText, setAddText] = useState("");
  const variants = useMemo(() => (extra.length ? [...baseVariants, ...extra] : baseVariants), [baseVariants, extra]);

  const { rows, colors } = useMemo(() => buildMatrixLayout(variants), [variants]);
  const groupIds = useMemo(() => [...new Set(rows.map((r) => r.groupId))], [rows]);
  const groupLabel = (g: string | null) => (g && sizeGroupNames?.[g]) || "";

  // Tables of the window. A split size group gives one table per part (in its place); with MRP
  // wise rows off, the groups that are not split stay together in one table, as before.
  const blocks = useMemo((): MatrixBlock[] => {
    const out: MatrixBlock[] = [];
    let rest: MatrixBlock | null = null;
    for (const gid of groupIds) {
      const groupRows = rows.filter((r) => r.groupId === gid);
      const parts = gid ? sizeGroupParts?.[gid] : undefined;
      if (parts && parts.length >= 2) {
        for (const b of splitRowsByParts(groupRows, parts)) {
          out.push({ id: `${gid}|p:${b.part}`, gid, merged: !splitByMrp, rows: b.rows, partLabel: b.label });
        }
      } else if (!splitByMrp) {
        if (!rest) {
          rest = { id: MERGED_BLOCK, gid: null, merged: true, rows: [], partLabel: null };
          out.push(rest);
        }
        rest.rows.push(...groupRows);
      } else {
        out.push({ id: gid || "", gid, merged: false, rows: groupRows, partLabel: null });
      }
    }
    return out;
  }, [groupIds, rows, sizeGroupParts, splitByMrp]);

  useEffect(() => {
    if (!open) return;
    setQty({});
    setGroupRates({});
    setExtra([]);
    setAdding(null);
    setAddText("");
  }, [open, product?.product_name, baseVariants]);

  const addTyped = () => {
    const text = addText.trim();
    if (!text) return;
    if (adding === "size") {
      const lastGroup = groupIds.length === 1 ? groupIds[0] : null;
      const dup = variants.some((v) => v.size.toUpperCase() === text.toUpperCase() && (v.size_group_id || null) === lastGroup);
      if (dup) {
        toast({ title: "Size already there", description: `${text.toUpperCase()} is already in the window.` });
      } else {
        const like = variants.find((v) => (v.size_group_id || null) === lastGroup) || variants[0];
        setExtra((p) => [...p, ...newSizeBoxes(text, colors, lastGroup, like)]);
      }
    } else if (adding === "colour") {
      if (colors.some((c) => c.toUpperCase() === text.toUpperCase())) {
        toast({ title: "Colour already there", description: `${text.toUpperCase()} is already in the window.` });
      } else {
        setExtra((p) => [...p, ...newColourBoxes(text, variants)]);
      }
    }
    setAdding(null);
    setAddText("");
  };

  useEffect(() => {
    if (!open || isLoading) return;
    const t = setTimeout(() => {
      const active = document.activeElement as HTMLElement | null;
      if (active?.getAttribute("data-matrix-qty") === "1") return;
      tableRef.current?.querySelector<HTMLInputElement>('input[data-matrix-qty="1"]')?.focus();
    }, 120);
    return () => clearTimeout(t);
  }, [open, isLoading, variants]);

  // Qty and amount of what "Add" would add: each box at its own row's rate, or the typed group rate.
  const pendingItems = useMemo(
    () =>
      buildSaleMatrixItems({ variants, rows, colors, qty, groupRates, fillMissing: allowAddSizeColour, splitByMrp, sizeGroupParts }),
    [variants, rows, colors, qty, groupRates, allowAddSizeColour, splitByMrp, sizeGroupParts],
  );
  const totalQty = pendingItems.reduce((s, i) => s + i.qty, 0);
  const amount = pendingItems.reduce((s, i) => s + i.qty * (Number(i.variant.sale_price) || 0), 0);

  const confirm = () => {
    const items = buildSaleMatrixItems({
      variants,
      rows,
      colors,
      qty,
      groupRates,
      fillMissing: allowAddSizeColour,
      splitByMrp,
      sizeGroupParts,
    });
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
      const { g, s: size } = el.dataset;
      const column = inputs.filter((i) => i.dataset.g === g && i.dataset.s === size);
      next = column[column.indexOf(el as HTMLInputElement) + (dir === "down" ? 1 : -1)];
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
        className={cn(
          "max-h-[92vh] w-max min-w-[min(96vw,560px)] max-w-[min(98vw,1400px)] gap-0 overflow-hidden p-0",
          // Close × on the dark header: white and clear (Tausif, 29 Dec 2026: "window close sign not show").
          "[&>button:last-child]:right-2 [&>button:last-child]:top-2 [&>button:last-child]:rounded-md [&>button:last-child]:p-1 [&>button:last-child]:!bg-white/15 [&>button:last-child]:!text-white [&>button:last-child]:opacity-100 [&>button:last-child:hover]:!bg-red-500 [&>button:last-child>svg]:h-5 [&>button:last-child>svg]:w-5",
        )}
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
            <div ref={tableRef} className="max-h-[66vh] space-y-3 overflow-auto p-3" data-testid="sale-matrix-table">
              {blocks.map((block) => {
                // MRP wise rows off (Sale Order setting): every size group and product in one table,
                // one row per colour, no rate box (Tausif, 1 Jan 2027: "remove sale price & merge product").
                const { merged, gid, partLabel } = block;
                const g = block.id;
                const groupRows = block.rows;
                const groupLines = (
                  merged
                    ? colors.map((c): SaleMatrixLine => ({ key: c, color: c, mrp: null }))
                    : saleMatrixLines(variants, gid, colors, splitByMrp)
                ).filter((l) => groupRows.some((r) => saleMatrixCell(variants, r, l.color, l.mrp)));
                if (partLabel && !groupLines.length) return null;
                const groupMrps = merged ? [] : saleMatrixGroupMrps(variants, gid);
                const mrpRows = splitByMrp && groupMrps.length > 1;
                const lineTotal = (key: string) => groupRows.reduce((s, r) => s + num(qty[cellKey(r.key, key)]), 0);
                return (
                  <div key={`g:${g}`} className="overflow-hidden rounded-lg border border-slate-300" data-testid="sale-matrix-group">
                    <div className="flex flex-wrap items-center gap-3 bg-violet-50 px-3 py-1.5 text-[15px] font-bold text-violet-800">
                      {partLabel ? (
                        <span data-testid="sale-matrix-part">
                          {groupLabel(gid) ? `${groupLabel(gid)} · ` : ""}
                          {partLabel}
                        </span>
                      ) : merged ? (
                        <span>Sizes</span>
                      ) : groupLabel(gid) ? (
                        <span>Size group {groupLabel(gid)}</span>
                      ) : oneGroup ? (
                        <span>Sizes</span>
                      ) : (
                        <span>Other sizes</span>
                      )}
                      {mrpRows || merged ? null : (
                      <label className="flex items-center gap-1 text-[13px] text-slate-600">
                        Rate ₹
                        <input
                          type="number"
                          min={0}
                          tabIndex={-1}
                          className="h-8 w-24 rounded-md border border-violet-300 bg-white px-2 text-[15px] font-bold text-slate-900"
                          value={groupRates[g] ?? ""}
                          placeholder={saleMatrixGroupRate(
                            variants,
                            gid,
                            partLabel ? groupRows.map((r) => r.size) : undefined,
                          ).toFixed(2)}
                          onChange={(e) => setGroupRates((p) => ({ ...p, [g]: e.target.value }))}
                          data-testid="sale-matrix-rate"
                        />
                      </label>
                      )}
                      {/* MRP wise rows off (Sale Order setting): no MRP in the window at all (Tausif, 1 Jan 2027). */}
                      {splitByMrp && groupMrps.length ? (
                        <span
                          className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[14px] font-bold text-amber-800"
                          data-testid="sale-matrix-mrp"
                        >
                          MRP ₹{groupMrps.map(fmtMrp).join(", ")}
                        </span>
                      ) : null}
                    </div>
                    <table className="w-full border-separate border-spacing-0">
                      <thead>
                        <tr>
                          {mrpRows ? (
                            <th className="min-w-[130px] bg-slate-700 px-2 py-1.5 text-left text-[13px] font-bold text-white">MRP / RATE</th>
                          ) : null}
                          <th className="min-w-[110px] bg-slate-700 px-2 py-1.5 text-left text-[13px] font-bold text-white">
                            {mrpRows ? "COLOUR" : "COLOUR / SIZE"}
                          </th>
                          {groupRows.map((r) => (
                            <th
                              key={r.key}
                              className={cn(
                                "border-l border-slate-600 bg-slate-800 px-1 py-1.5 text-center font-extrabold text-white",
                                // One table of every size (MRP wise rows off): narrower so ~17 sizes fit a 1366 screen.
                                merged ? "min-w-[60px] text-[15px]" : "min-w-[84px] text-[17px]",
                              )}
                            >
                              {r.size}
                            </th>
                          ))}
                          <th className="w-16 border-l border-slate-600 bg-slate-700 px-2 py-1.5 text-center text-[12px] font-bold text-white">TOTAL</th>
                        </tr>
                      </thead>
                      <tbody>
                        {groupLines.map(({ key: lineKey, color: c, mrp: lineMrp }, li) => {
                          const blockStart = mrpRows && lineMrp != null && groupLines[li - 1]?.mrp !== lineMrp;
                          const block = blockStart ? groupLines.filter((l) => l.mrp === lineMrp) : [];
                          const rateKey = lineMrp != null ? saleMatrixMrpRateKey(gid, lineMrp) : g;
                          return (
                          <tr
                            key={lineKey || "-"}
                            className={cn("hover:bg-blue-50/40", blockStart && li > 0 && "[&>td]:border-t-[3px] [&>td]:border-t-amber-400")}
                            data-testid="sale-matrix-line"
                          >
                            {blockStart ? (
                              // One block per MRP with its colours under it, like Stock Report → Article sizes.
                              <td
                                rowSpan={block.length}
                                className="border-b bg-amber-50 px-2 py-1 align-middle"
                                data-testid="sale-matrix-block"
                              >
                                <div className="whitespace-nowrap text-[17px] font-black text-amber-800" data-testid="sale-matrix-block-mrp">
                                  MRP ₹{lineMrp ? fmtMrp(lineMrp) : "—"}
                                </div>
                                <label className="mt-1 block text-[12px] font-semibold text-slate-500">
                                  Rate ₹
                                  <input
                                    type="number"
                                    min={0}
                                    tabIndex={-1}
                                    className="mt-0.5 block h-8 w-28 rounded-md border border-amber-300 bg-white px-2 text-[15px] font-bold text-slate-900"
                                    value={groupRates[rateKey] ?? ""}
                                    placeholder={saleMatrixMrpRate(variants, gid, lineMrp as number).toFixed(2)}
                                    onChange={(e) => setGroupRates((p) => ({ ...p, [rateKey]: e.target.value }))}
                                    data-testid="sale-matrix-mrp-rate"
                                  />
                                </label>
                                <div className="mt-1 whitespace-nowrap text-[12px] font-semibold text-stone-500">
                                  {block.length} colour{block.length === 1 ? "" : "s"} ·{" "}
                                  {variants
                                    .filter((v) => (v.size_group_id || null) === gid && !v.missingSize && mrpOf(v) === lineMrp)
                                    .reduce((s, v) => s + Math.max(0, Number(v.stock_qty) || 0), 0)
                                    .toLocaleString("en-IN")}{" "}
                                  pcs
                                </div>
                              </td>
                            ) : null}
                            <td className="border-b bg-slate-100 px-2 py-1 text-[15px] font-extrabold text-slate-800" data-testid="sale-matrix-color">
                              {c || "QTY"}
                            </td>
                            {groupRows.map((r) => {
                              const k = cellKey(r.key, lineKey);
                              const cell =
                                saleMatrixCell(variants, r, c, lineMrp) ??
                                (allowAddSizeColour ? saleMatrixNewCell(variants, r, c, lineMrp) : undefined);
                              if (!cell) return <td key={k} className="border-b border-l bg-slate-50 text-center text-slate-300">—</td>;
                              if (cell.missingSize) {
                                return (
                                  <td
                                    key={k}
                                    className="border-b border-l bg-slate-50 px-1 py-1 text-center"
                                    title="No stock: this size is not made yet"
                                    data-testid="sale-matrix-missing-size"
                                  >
                                    <div className="mx-auto flex h-10 w-14 items-center justify-center rounded-md border-[1.5px] border-dashed border-slate-300 text-[16px] font-bold text-slate-400">
                                      0
                                    </div>
                                    <div className="mt-0.5 text-[12px] font-bold leading-none text-red-600">Stk 0</div>
                                  </td>
                                );
                              }
                              const val = qty[k] ?? "";
                              const stock = Number(cell.stock_qty) || 0;
                              const over = validateStock && num(val) > stock;
                              return (
                                <td key={k} className="border-b border-l px-1 py-1 text-center">
                                  <input
                                    type="number"
                                    min={0}
                                    inputMode="numeric"
                                    data-matrix-qty="1"
                                    data-testid={cell.isCustomSize ? "sale-matrix-new-qty" : undefined}
                                    data-g={g}
                                    data-c={lineKey}
                                    data-s={r.size}
                                    aria-label={`${c || "—"}${lineMrp != null ? ` MRP ${lineMrp}` : ""} size ${r.size} qty`}
                                    className={cn(
                                      "mx-auto block h-10 rounded-md border-[1.5px] text-center text-[18px] font-extrabold outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-200",
                                      merged ? "w-12" : "w-14",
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
                                  {/* Stk and Res on one line, bigger (Tausif, 29 Dec 2026: "increase font size
                                      res & stock, possible to update 1 row"). */}
                                  <div className="mt-1 flex items-center justify-center gap-1 whitespace-nowrap text-[14px] font-extrabold leading-none">
                                    {cell.isCustomSize ? (
                                      <span className="text-indigo-600" title="New: made with 0 stock on add">New</span>
                                    ) : (
                                      <span
                                        className={stock > 0 ? "text-green-700" : "text-red-600"}
                                        title="Stock now"
                                        data-testid="sale-matrix-stock"
                                      >
                                        Stk {stock.toLocaleString("en-IN")}
                                      </span>
                                    )}
                                    {reservedByVariant?.[cell.id]?.qty ? (
                                      <span
                                        className="cursor-help rounded bg-amber-100 px-1 py-0.5 text-amber-900"
                                        title={reservedByVariant[cell.id].tooltip}
                                        data-testid="sale-matrix-reserved"
                                      >
                                        R {reservedByVariant[cell.id].qty.toLocaleString("en-IN")}
                                      </span>
                                    ) : null}
                                  </div>
                                </td>
                              );
                            })}
                            <td className="border-b border-l text-center text-[16px] font-extrabold">{lineTotal(lineKey) || ""}</td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })}
            </div>

            <div className="flex w-0 min-w-full flex-wrap items-center justify-between gap-2 border-t bg-slate-50 px-4 py-2">
              <div className="text-[13px] leading-tight text-slate-600">
                Amount: <b className="text-[17px] text-slate-900">{money(amount)}</b>
                <div className="text-[11px] text-slate-500">Stk = stock now · Enter = next box · Ctrl+Enter = add</div>
              </div>
              {allowAddSizeColour ? (
                <div className="flex items-center gap-1.5" data-testid="sale-matrix-add">
                  {adding ? (
                    <>
                      <input
                        autoFocus
                        className="h-8 w-28 rounded-md border border-indigo-300 bg-white px-2 text-[14px] font-bold uppercase"
                        placeholder={adding === "size" ? "New size" : "New colour"}
                        value={addText}
                        onChange={(e) => setAddText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            e.stopPropagation();
                            addTyped();
                          }
                        }}
                        data-testid="sale-matrix-add-input"
                      />
                      <Button size="sm" variant="outline" onClick={addTyped}>
                        OK
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" variant="outline" className="border-dashed border-indigo-300 text-indigo-700" onClick={() => setAdding("size")} data-testid="sale-matrix-add-size">
                        <Plus className="mr-1 h-4 w-4" /> Size
                      </Button>
                      <Button size="sm" variant="outline" className="border-dashed border-indigo-300 text-indigo-700" onClick={() => setAdding("colour")} data-testid="sale-matrix-add-colour">
                        <Plus className="mr-1 h-4 w-4" /> Colour
                      </Button>
                    </>
                  )}
                </div>
              ) : null}
              <div className="flex items-center gap-2">
                <span className="whitespace-nowrap rounded-full bg-blue-600 px-3 py-1 text-[15px] font-extrabold text-white">
                  Total Qty {totalQty}
                </span>
                <Button size="sm" variant="outline" onClick={onClose}>
                  <X className="mr-1 h-4 w-4" /> Cancel (Esc)
                </Button>
                <Button size="sm" onClick={confirm} data-testid="sale-matrix-confirm">
                  <Plus className="mr-1 h-4 w-4" /> {confirmLabel} (Ctrl+Enter)
                </Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
