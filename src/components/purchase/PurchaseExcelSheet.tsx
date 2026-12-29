import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Columns3, FileSpreadsheet, Sparkles, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { UOM_OPTIONS } from "@/constants/uom";
import { cn } from "@/lib/utils";
import { fetchProductAttributeLists, type AttributeListsDb } from "@/lib/data/productAttributeLists";
import { productPurchaseDiscountPercent } from "@/utils/purchaseProductDiscount";
import { searchPurchaseProducts, searchPurchaseVariants, type PurchaseVariantRow } from "@/lib/data/purchaseVariantLookups";
import { purchaseLineMargin } from "@/utils/purchaseLinesTable";
import { BILL_COL_DRAG_CLASS, useBillColumnOrder } from "@/hooks/useBillColumnOrder";
import { BillColumnOrderReset } from "@/components/BillColumnOrderReset";
import {
  SHEET_COLUMNS_STORAGE_KEY,
  SHEET_HSN_ADDED_KEY,
  SHEET_OPTIONAL_COLUMNS,
  defaultSheetColumns,
  readSheetColumns,
  sheetColumnsWithHsnOnce,
  sheetDefaultSuggestion,
  sheetGroupSuggestions,
  sheetSuggestionOptionsLabel,
  type SheetSuggestionGroup,
  sheetLineCellProblems,
  sheetLineFromVariant,
  sheetSaleDiscShown,
  sheetSaleFromMrp,
  type SheetColumnKey,
  type SheetLine,
} from "@/lib/purchaseSheet";
import { caretAtEdge, keepCellInView } from "@/lib/purchaseSheetKeys";

/**
 * Excel-style purchase entry (Settings → Purchase): the bill's items typed like a spreadsheet.
 * Product Name is wide and pinned on the left; Enter / Tab go to the next cell and on to the next
 * row; a new row appears by itself. Typing a name suggests the shop's items (pick one = that
 * item); a name typed freely is a new item, made in Product Master when the bill is saved
 * (src/lib/purchaseSheet.ts). The lines are the bill's own lines, so totals, drafts and Save
 * work as on the normal screen.
 */

type TextKey = "category" | "brand" | "style" | "hsn_code" | "uom" | "color" | "size" | "barcode";
type NumKey = "qty" | "pur_price" | "sale_price" | "mrp" | "sale_disc_per" | "gst_per" | "discount_percent";

type Col =
  | { key: "product_name"; kind: "name"; label: string }
  | { key: TextKey; kind: "text"; label: string; list?: string; width: string }
  | { key: NumKey; kind: "num"; label: string; width: string; accent?: string }
  | { key: "line_total"; kind: "amount"; label: string }
  | { key: "margin_amt" | "margin_pct"; kind: "margin"; label: string };

const TEXT_COLS: Array<Extract<Col, { kind: "text" }>> = [
  { key: "category", kind: "text", label: "Category", list: "category", width: "w-36" },
  { key: "brand", kind: "text", label: "Brand", list: "brand", width: "w-36" },
  { key: "style", kind: "text", label: "Style", list: "style", width: "w-32" },
  { key: "hsn_code", kind: "text", label: "HSN", list: "hsn", width: "w-28" },
  { key: "uom", kind: "text", label: "Unit", list: "uom", width: "w-24" },
  { key: "color", kind: "text", label: "Colour", list: "color", width: "w-28" },
  { key: "size", kind: "text", label: "Size", width: "w-20" },
  { key: "barcode", kind: "text", label: "Barcode", width: "w-36" },
];

/** Sheet columns after Product name, in the app's own order (drag & drop reorders them). */
type SheetMovableKey = TextKey | NumKey | "line_total" | "margin_amt" | "margin_pct";
const SHEET_MOVABLE_KEYS: readonly SheetMovableKey[] = [
  "category",
  "brand",
  "style",
  "uom",
  "color",
  "size",
  "barcode",
  "qty",
  "pur_price",
  "mrp",
  "sale_disc_per",
  "sale_price",
  "hsn_code",
  "gst_per",
  "discount_percent",
  "line_total",
  "margin_amt",
  "margin_pct",
];

const money = (n: number) =>
  (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const newTempId = () => `sheet_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

function readStoredColumns(showMrp: boolean, showHsn: boolean): SheetColumnKey[] {
  const fallback = defaultSheetColumns(showMrp, showHsn);
  try {
    const raw = window.localStorage.getItem(SHEET_COLUMNS_STORAGE_KEY);
    if (!raw) return fallback;
    const saved = readSheetColumns(raw, fallback);
    const added = window.localStorage.getItem(SHEET_HSN_ADDED_KEY) === "1";
    const next = sheetColumnsWithHsnOnce(saved, added, showHsn);
    if (!added && showHsn) {
      window.localStorage.setItem(SHEET_HSN_ADDED_KEY, "1");
      if (next !== saved) window.localStorage.setItem(SHEET_COLUMNS_STORAGE_KEY, JSON.stringify(next));
    }
    return next;
  } catch {
    return fallback;
  }
}

/** The list under the name cell: each name once; `sizesOf` = picking a size of that name. */
type Suggest = {
  tempId: string;
  items: SheetSuggestionGroup<PurchaseVariantRow>[];
  highlight: number;
  rect: { left: number; top: number; width: number };
  sizesOf?: string;
};

export type PurchaseExcelSheetProps<T extends SheetLine> = {
  organizationId: string;
  lines: T[];
  onLinesChange: (next: T[]) => void;
  /** A new line with the shop's defaults (GST, unit) and these fields. */
  makeLine: (fields: Partial<SheetLine>, tempId: string) => T;
  /** Works out line_total (UOM-aware, discount), as the normal screen does. */
  recalc: (line: T) => T;
  showMrp: boolean;
  /** HSN in the default columns (off when the shop turned the HSN field off). Default on. */
  showHsn?: boolean;
  /** Settings → Purchase "Margin columns" (and the user's column right): MARGIN ₹ / % after Amount. */
  showMargin?: boolean;
  disabled?: boolean;
  /** Why a row could not be saved, by temp_id. */
  rowErrors?: Record<string, string>;
  /**
   * Where the sheet's title and Columns button go: the screen's toolbar row (with Sheet / Normal
   * and Total Qty), so the sheet gets the height. Unset: a bar above the sheet.
   */
  toolbarTarget?: HTMLElement | null;
  /** Settings → Purchase "Drag to reorder bill columns": headings after Product name can be dragged. */
  columnDragOn?: boolean;
  /** Login, for the saved column order (per user, this computer). */
  userId?: string;
  /**
   * DISC % for a picked item. Purchase Bill passes one that also uses the supplier's brand-wise
   * discount (SQL 235). Unset: the product's own Purchase Discount only.
   */
  discountPercentFor?: (product: PurchaseVariantRow["products"], purPrice: number) => number;
};

export function PurchaseExcelSheet<T extends SheetLine>({
  organizationId,
  lines,
  onLinesChange,
  makeLine,
  recalc,
  showMrp,
  showHsn = true,
  showMargin = false,
  disabled,
  rowErrors,
  toolbarTarget,
  columnDragOn = false,
  userId,
  discountPercentFor = productPurchaseDiscountPercent,
}: PurchaseExcelSheetProps<T>) {
  const [optional, setOptional] = useState<SheetColumnKey[]>(() => readStoredColumns(showMrp, showHsn));
  const [ghostId, setGhostId] = useState(newTempId);
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  /** Sale Disc % typed on a row (by temp_id), as typed; sheet only, never saved. */
  const [saleDisc, setSaleDisc] = useState<Record<string, string>>({});
  const tableRef = useRef<HTMLDivElement>(null);
  const searchSeq = useRef(0);
  const searchTimer = useRef<number | null>(null);
  const linesRef = useRef(lines);
  linesRef.current = lines;

  // The mouse wheel over the cell with the cursor scrolls the sheet; it never changes the figure
  // (a number box's own wheel step did that silently).
  useEffect(() => {
    const box = tableRef.current;
    if (!box) return;
    const onWheel = (e: WheelEvent) => {
      const t = e.target as HTMLInputElement | null;
      if (t && t.tagName === "INPUT" && t.type === "number" && t === document.activeElement) {
        e.preventDefault();
        box.scrollBy({ top: e.deltaY, left: e.deltaX });
      }
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
  }, []);

  const { data: lists } = useQuery({
    queryKey: ["product-attribute-lists", organizationId],
    queryFn: () => fetchProductAttributeLists(supabase as unknown as AttributeListsDb, organizationId),
    staleTime: 60_000,
  });

  const toggleColumn = (key: SheetColumnKey, on: boolean) => {
    setOptional((prev) => {
      const next = on ? SHEET_OPTIONAL_COLUMNS.map((c) => c.key).filter((k) => k === key || prev.includes(k)) : prev.filter((k) => k !== key);
      try {
        window.localStorage.setItem(SHEET_COLUMNS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* the choice lasts this visit only */
      }
      return next;
    });
  };

  // Settings → Purchase "Drag to reorder bill columns": this user's order after Product name.
  const sheetCols = useBillColumnOrder<SheetMovableKey>("purchase-sheet", SHEET_MOVABLE_KEYS, organizationId, userId, columnDragOn);

  const columns = useMemo<Col[]>(() => {
    const on = new Set(optional);
    const byKey: Partial<Record<SheetMovableKey, Col>> = {};
    for (const c of TEXT_COLS) {
      // HSN is needed for a new item, so it always shows when the shop uses HSN.
      if (c.key === "hsn_code" ? showHsn || on.has(c.key) : on.has(c.key)) byKey[c.key] = c;
    }
    byKey.qty = { key: "qty", kind: "num", label: "Qty", width: "w-20", accent: "after:bg-orange-400" };
    byKey.pur_price = { key: "pur_price", kind: "num", label: "Pur rate", width: "w-28", accent: "after:bg-amber-400" };
    // MRP → Sale Disc % → Sale rate, as on Add Product.
    if (on.has("mrp")) {
      byKey.mrp = { key: "mrp", kind: "num", label: "MRP", width: "w-24", accent: "after:bg-sky-400" };
      byKey.sale_disc_per = { key: "sale_disc_per", kind: "num", label: "Sale disc %", width: "w-24" };
    }
    byKey.sale_price = { key: "sale_price", kind: "num", label: "Sale rate", width: "w-28", accent: "after:bg-emerald-400" };
    if (on.has("gst_per")) byKey.gst_per = { key: "gst_per", kind: "num", label: "GST %", width: "w-20" };
    if (on.has("discount_percent")) byKey.discount_percent = { key: "discount_percent", kind: "num", label: "Disc %", width: "w-20" };
    byKey.line_total = { key: "line_total", kind: "amount", label: "Amount" };
    // Worked out, as on the normal screen: sale rate − (pur rate − Disc %), per piece; % on sale rate.
    if (showMargin) {
      byKey.margin_amt = { key: "margin_amt", kind: "margin", label: "Margin ₹" };
      byKey.margin_pct = { key: "margin_pct", kind: "margin", label: "Margin %" };
    }
    // Default order (SHEET_MOVABLE_KEYS): name → text columns → Qty → rates → HSN beside GST % →
    // Disc % → Amount → Margin, so name → Qty → rates stays quick. A user may drag another order.
    return [
      { key: "product_name", kind: "name", label: "Product name" },
      ...sheetCols.order.map((k) => byKey[k]).filter((c): c is Col => !!c),
    ];
  }, [optional, showHsn, showMargin, sheetCols.order]);
  /** Cells the cursor visits (Amount is worked out). */
  const editableCount = columns.filter((c) => c.kind !== "amount" && c.kind !== "margin").length;

  /**
   * Move the cursor. A cell already on screen gets it at once, so a fast typist's next key lands
   * in it, not in the cell just left; a row still being drawn (just added) gets it next frame.
   */
  const focusCell = useCallback((row: number, col: number) => {
    const tryFocus = () => {
      const el = tableRef.current?.querySelector<HTMLInputElement>(`[data-sheet-row="${row}"][data-sheet-col="${col}"]`);
      if (!el || el.disabled) return false;
      el.focus({ preventScroll: true });
      el.select?.();
      keepCellInView(tableRef.current, el);
      return true;
    };
    if (!tryFocus()) window.requestAnimationFrame(() => void tryFocus());
  }, []);

  const updateLine = useCallback(
    (tempId: string, patch: Partial<SheetLine>) => {
      const next = linesRef.current.map((l) => (l.temp_id === tempId ? recalc({ ...l, ...patch } as T) : l));
      onLinesChange(next);
    },
    [onLinesChange, recalc],
  );

  const setRowSaleDisc = useCallback((tempId: string, text: string | null) => {
    setSaleDisc((prev) => {
      if (text == null) {
        if (!(tempId in prev)) return prev;
        const next = { ...prev };
        delete next[tempId];
        return next;
      }
      return { ...prev, [tempId]: text };
    });
  }, []);

  /** A number cell typed: MRP and Sale Disc % set the Sale rate (as on Add Product); Sale rate typed keeps its own figure. */
  const onNumChange = (line: T, key: NumKey, text: string) => {
    const n = text === "" ? 0 : Number(text);
    const v = Number.isFinite(n) && n >= 0 ? n : 0;
    if (key === "sale_disc_per") {
      setRowSaleDisc(line.temp_id, text);
      const sale = sheetSaleFromMrp(line.mrp, text);
      if (sale != null) updateLine(line.temp_id, { sale_price: sale });
      return;
    }
    if (key === "mrp") {
      const sale = sheetSaleFromMrp(v, sheetSaleDiscShown(line, saleDisc[line.temp_id]));
      updateLine(line.temp_id, sale != null ? { mrp: v, sale_price: sale } : { mrp: v });
      return;
    }
    if (key === "sale_price") setRowSaleDisc(line.temp_id, null);
    updateLine(line.temp_id, { [key]: v });
  };

  const runSearch = useCallback(
    (tempId: string, text: string, input: HTMLInputElement) => {
      if (searchTimer.current) window.clearTimeout(searchTimer.current);
      const q = text.trim();
      if (q.length < 2) {
        setSuggest(null);
        return;
      }
      const seq = ++searchSeq.current;
      searchTimer.current = window.setTimeout(async () => {
        try {
          const products = await searchPurchaseProducts(organizationId, q);
          const ids = products.slice(0, 40).map((p) => p.id);
          const items = ids.length
            ? await searchPurchaseVariants(organizationId, { query: q, productIds: ids, exactNameMatch: true, limit: 30 })
            : [];
          if (seq !== searchSeq.current) return;
          // The cursor has left the name cell (Tab / Enter to Qty): no list for it now.
          if (items.length === 0 || document.activeElement !== input) {
            setSuggest(null);
            return;
          }
          const r = input.getBoundingClientRect();
          const groups = sheetGroupSuggestions<PurchaseVariantRow>(items);
          setSuggest({
            tempId,
            items: groups,
            highlight: sheetDefaultSuggestion(q, groups.map((g) => String(g.item.products?.product_name ?? ""))),
            rect: { left: r.left, top: r.bottom + 2, width: Math.max(r.width, 420) },
          });
        } catch {
          if (seq === searchSeq.current) setSuggest(null);
        }
      }, 250);
    },
    [organizationId],
  );

  /** Typing a name: the ghost row becomes a line; a picked item's line becomes a new item. */
  const onNameChange = (tempId: string, text: string, input: HTMLInputElement) => {
    const existing = linesRef.current.find((l) => l.temp_id === tempId);
    if (!existing) {
      if (!text.trim()) return;
      onLinesChange([...linesRef.current, recalc(makeLine({ product_name: text, sheet_new: true }, tempId))]);
      setGhostId(newTempId());
    } else if (existing.sku_id) {
      // Another name on a row that was an existing item: it is a new item now.
      updateLine(tempId, { product_name: text, product_id: "", sku_id: "", barcode: "", sheet_new: true });
    } else {
      updateLine(tempId, { product_name: text });
    }
    runSearch(tempId, text, input);
  };

  /** A name picked: one size = that item; several = the list now shows its sizes to pick. */
  const pickGroup = (group: SheetSuggestionGroup<PurchaseVariantRow>, row: number) => {
    if (!suggest) return;
    if (group.options.length > 1 && !suggest.sizesOf) {
      setSuggest({
        ...suggest,
        items: group.options.map((o) => ({ item: o, options: [o] })),
        highlight: 0,
        sizesOf: String(group.item.products?.product_name ?? ""),
      });
      return;
    }
    pick(suggest.tempId, group.item, row);
  };

  const pick = (tempId: string, item: PurchaseVariantRow, row: number) => {
    // Product Master "Purchase Discount" fills Disc %, as on the normal screen.
    const fields = {
      ...sheetLineFromVariant(item),
      discount_percent: discountPercentFor(item.products, Number(item.pur_price) || 0),
    };
    setRowSaleDisc(tempId, null); // the item's own MRP and Sale rate show its Sale Disc %
    const existing = linesRef.current.find((l) => l.temp_id === tempId);
    if (existing) updateLine(tempId, fields);
    else {
      onLinesChange([...linesRef.current, recalc(makeLine(fields, tempId))]);
      setGhostId(newTempId());
    }
    setSuggest(null);
    // The cursor index counts only the cells it visits (Amount / Margin are skipped), so Qty's
    // place is counted among those: a dragged-in Amount before Qty must not shift it.
    const qtyCol = columns.filter((c) => c.kind !== "amount" && c.kind !== "margin").findIndex((c) => c.key === "qty");
    focusCell(row, qtyCol);
  };

  const removeLine = (tempId: string, row: number) => {
    onLinesChange(linesRef.current.filter((l) => l.temp_id !== tempId));
    setSuggest(null);
    focusCell(Math.max(0, row - 1), 0);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, row: number, col: number, tempId: string, isGhost: boolean) => {
    const open = suggest && suggest.tempId === tempId && col === 0;
    if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const n = suggest.items.length;
      setSuggest({ ...suggest, highlight: e.key === "ArrowDown" ? (suggest.highlight + 1) % n : (suggest.highlight - 1 + n) % n });
      return;
    }
    if (open && e.key === "Escape") {
      e.preventDefault();
      setSuggest(null);
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && (e.ctrlKey || e.metaKey) && !isGhost) {
      e.preventDefault();
      removeLine(tempId, row);
      return;
    }
    if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) {
      if (open && suggest.highlight >= 0 && e.key === "Enter") {
        e.preventDefault();
        pickGroup(suggest.items[suggest.highlight], row);
        return;
      }
      if (isGhost) {
        if (e.key === "Enter") e.preventDefault();
        return;
      }
      e.preventDefault();
      setSuggest(null);
      if (col + 1 < editableCount) focusCell(row, col + 1);
      else focusCell(row + 1, 0);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setSuggest(null);
      focusCell(e.key === "ArrowDown" ? row + 1 : Math.max(0, row - 1), col);
      return;
    }
    // Left / Right: to the next cell once the caret is at the edge of the text (a cell just
    // entered has all its text selected, so the arrow moves at once, as in Excel).
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const toLeft = e.key === "ArrowLeft";
      if (!caretAtEdge(e.currentTarget, toLeft ? "start" : "end")) return;
      if (toLeft ? col === 0 : col + 1 >= editableCount) return;
      e.preventDefault();
      setSuggest(null);
      focusCell(row, toLeft ? col - 1 : col + 1);
    }
  };

  // Close suggestions when the sheet scrolls (they are placed on screen, not in the table).
  useEffect(() => {
    const el = tableRef.current;
    if (!el) return;
    const close = () => setSuggest(null);
    el.addEventListener("scroll", close, { passive: true });
    return () => el.removeEventListener("scroll", close);
  }, []);

  const rows: Array<{ line: T | null; tempId: string }> = [
    ...lines.map((l) => ({ line: l, tempId: l.temp_id })),
    { line: null, tempId: ghostId },
  ];
  const newCount = lines.filter((l) => l.sheet_new && !l.sku_id).length;
  const totalQty = lines.reduce((s, l) => s + (Number(l.qty) || 0), 0);
  const totalAmount = lines.reduce((s, l) => s + (Number(l.line_total) || 0), 0);

  const datalists: Record<string, string[]> = {
    category: lists?.category ?? [],
    brand: lists?.brand ?? [],
    style: lists?.style ?? [],
    color: lists?.color ?? [],
    hsn: lists?.hsn ?? [],
    uom: UOM_OPTIONS.map((o) => o.value),
  };

  // Excel-like: 36px rows, 15px text (`pes-cell`, sized in index.css), visible grid lines
  // (slate-300), dark header with white text. The box fills its cell, so the cursor and the
  // typed figure sit under the column's heading.
  const cellInput =
    "pes-cell block h-9 w-full min-w-0 bg-transparent px-2 font-semibold text-slate-950 outline-none placeholder:font-normal placeholder:text-slate-400 hover:bg-slate-100/70 focus:bg-yellow-100 focus:font-bold focus:ring-[3px] focus:ring-inset focus:ring-blue-700 focus:hover:bg-yellow-100 disabled:cursor-not-allowed";
  // A cell that blocks Save (missing on a row Save stopped at, or MRP below Pur rate).
  const badCell = "bg-rose-100 ring-2 ring-inset ring-rose-500 focus:ring-rose-600";

  const columnsButton = (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 bg-white" data-testid="purchase-sheet-columns">
          <Columns3 className="h-4 w-4" /> Columns
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-2">
        <p className="px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Show columns</p>
        <div className="grid grid-cols-2 gap-1">
          {SHEET_OPTIONAL_COLUMNS.map((c) => {
            const locked = c.key === "hsn_code" && showHsn;
            return (
            <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-slate-50" title={locked ? "Needed for new items" : undefined}>
              <Checkbox
                checked={locked || optional.includes(c.key)}
                disabled={locked}
                onCheckedChange={(v) => toggleColumn(c.key, v === true)}
                aria-label={c.label}
              />
              {c.label}
            </label>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
  const sheetTitle = (
    <div className="flex min-w-0 items-center gap-2">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-emerald-600 text-white shadow-sm">
        <FileSpreadsheet className="h-4 w-4" />
      </span>
      <div className="min-w-0 leading-tight">
        <p className="text-[13px] font-semibold text-slate-800">Item sheet</p>
        <p className="truncate text-[11px] text-slate-500">Enter / Tab: next cell · ↑ ↓: rows · Ctrl+Del: remove row · a new name is made in Product Master on save</p>
      </div>
    </div>
  );

  return (
    <div className="purchase-excel-sheet flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" data-testid="purchase-excel-sheet">
      {Object.entries(datalists).map(([id, values]) => (
        <datalist key={id} id={`pes-list-${id}`}>
          {values.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      ))}

      {/* Sheet bar: in the screen's toolbar row when it gives a place, else above the sheet. */}
      {toolbarTarget ? (
        createPortal(
          <div className="flex min-w-0 flex-1 items-center gap-3" data-testid="purchase-sheet-bar">
            {sheetTitle}
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {sheetCols.enabled ? <BillColumnOrderReset isCustom={sheetCols.isCustom} onReset={sheetCols.reset} testId="purchase-sheet-col-order-reset" /> : null}
              {columnsButton}
            </div>
          </div>,
          toolbarTarget,
        )
      ) : (
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-gradient-to-r from-slate-50 via-white to-emerald-50/40 px-3 py-2" data-testid="purchase-sheet-bar">
          {sheetTitle}
          <div className="ml-auto flex items-center gap-2">
            {sheetCols.enabled ? <BillColumnOrderReset isCustom={sheetCols.isCustom} onReset={sheetCols.reset} testId="purchase-sheet-col-order-reset" /> : null}
            {columnsButton}
          </div>
        </div>
      )}

      {/* Sheet */}
      <div ref={tableRef} className="relative min-h-0 flex-1 overflow-auto">
        <table className="w-max min-w-full border-separate border-spacing-0 text-left">
          <thead className="sticky top-0 z-20">
            <tr className="bg-slate-900 text-[11px] font-semibold uppercase tracking-wide text-white">
              <th className="sticky left-0 z-30 w-10 border-r border-slate-700 bg-slate-900 px-2 py-2 text-center text-white">#</th>
              {columns.map((c) => (
                <th
                  key={c.key}
                  {...(c.kind === "name" ? {} : sheetCols.dragProps(c.key))}
                  className={cn(
                    c.kind !== "name" && sheetCols.enabled && BILL_COL_DRAG_CLASS,
                    // The app's table style greys every header cell; the sheet's header is white on dark.
                    "relative whitespace-nowrap border-r border-slate-700 px-2 py-2 text-white",
                    (c.kind === "text" || c.kind === "num") && c.width,
                    c.kind === "name" && "sticky left-10 z-30 min-w-[320px] bg-slate-900 shadow-[4px_0_6px_-4px_rgba(0,0,0,0.5)]",
                    (c.kind === "num" || c.kind === "amount" || c.kind === "margin") && "text-right",
                    c.kind === "margin" && "min-w-[96px] text-violet-300",
                    c.kind === "num" && c.accent && `after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full ${c.accent}`,
                    c.kind === "amount" && "min-w-[120px] text-emerald-300",
                  )}
                >
                  {c.label}
                  {(c.kind === "name" || c.key === "qty" || c.key === "pur_price" || (c.key === "hsn_code" && showHsn)) && (
                    <span className="ml-0.5 text-rose-400" title={c.kind === "name" || c.key === "qty" ? "Needed" : "Needed for a new item"}>*</span>
                  )}
                </th>
              ))}
              <th className="w-10 bg-slate-900" aria-label="Remove" />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ line, tempId }, row) => {
              const isGhost = line === null;
              const linked = !!line?.sku_id;
              const error = rowErrors?.[tempId];
              const cellProblems = line ? sheetLineCellProblems(line, { requireHsn: showHsn }) : {};
              // Missing cells go red once Save has stopped at this row; a wrong MRP at once.
              const badKey = (k: string) =>
                (k === "mrp" && !!cellProblems.mrp) || (!!error && !!cellProblems[k as keyof typeof cellProblems]);
              const zebra = row % 2 === 1 ? "bg-slate-50" : "bg-white";
              // The row with the cursor is tinted, so the cursor is easy to find.
              const rowTint = "group-focus-within:bg-blue-50";
              let colIndex = -1;
              return (
                <tr key={tempId} className={cn("group", zebra, "focus-within:bg-blue-50")} data-testid={isGhost ? "purchase-sheet-ghost" : "purchase-sheet-row"} title={error}>
                  <td
                    className={cn(
                      "sticky left-0 z-10 border-b border-r border-slate-300 px-2 py-0 text-center text-[11px] tabular-nums text-slate-500",
                      zebra,
                      rowTint,
                      "group-focus-within:font-bold group-focus-within:text-blue-700",
                      error && "border-l-4 border-l-rose-500 text-rose-600",
                    )}
                  >
                    {isGhost ? <Sparkles className="mx-auto h-3.5 w-3.5 text-slate-300" /> : row + 1}
                  </td>
                  {columns.map((c) => {
                    if (c.kind === "margin") {
                      const m = line ? purchaseLineMargin(line) : null;
                      const shownMargin = !m || !(Number(line?.sale_price) > 0) ? "" : c.key === "margin_amt" ? money(m.amount) : `${m.percent.toFixed(2)}%`;
                      return (
                        <td
                          key={c.key}
                          className={cn(
                            "border-b border-r border-slate-300 pes-cell px-2 py-0 text-right font-semibold tabular-nums",
                            m && m.amount < 0 ? "text-rose-600" : "text-violet-700",
                          )}
                          data-testid={`purchase-sheet-${c.key}`}
                        >
                          {shownMargin}
                        </td>
                      );
                    }
                    if (c.kind === "amount") {
                      return (
                        <td key={c.key} className="border-b border-r border-slate-300 pes-cell px-2 py-0 text-right font-semibold tabular-nums text-slate-900" data-testid="purchase-sheet-amount">
                          {isGhost ? "" : money(line.line_total)}
                        </td>
                      );
                    }
                    colIndex += 1;
                    const col = colIndex;
                    if (c.kind === "name") {
                      const open = suggest && suggest.tempId === tempId;
                      return (
                        <td key={c.key} className={cn("sticky left-10 z-10 border-b border-r border-slate-300 p-0 shadow-[4px_0_6px_-5px_rgba(15,23,42,0.25)]", zebra, rowTint)}>
                          <div className="flex items-center">
                            <input
                              data-sheet-row={row}
                              data-sheet-col={col}
                              data-testid="purchase-sheet-name"
                              value={line?.product_name ?? ""}
                              disabled={disabled}
                              autoComplete="off"
                              placeholder={isGhost ? "Type a product name…" : ""}
                              aria-label={`Row ${row + 1} product name`}
                              aria-expanded={!!open}
                              className={cn(cellInput, "min-w-[300px] font-bold uppercase", badKey("product_name") && badCell)}
                              onChange={(e) => onNameChange(tempId, e.target.value, e.currentTarget)}
                              onKeyDown={(e) => onKeyDown(e, row, col, tempId, isGhost)}
                              onBlur={() => window.setTimeout(() => setSuggest((s) => (s?.tempId === tempId ? null : s)), 180)}
                            />
                            {!isGhost && !linked && (
                              <span className="mr-2 shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-emerald-700" title="Made in Product Master when the bill is saved">
                                NEW
                              </span>
                            )}
                          </div>
                        </td>
                      );
                    }
                    if (c.kind === "text") {
                      const value = line ? String(line[c.key] ?? "") : "";
                      return (
                        <td key={c.key} className={cn("border-b border-r border-slate-300 p-0", c.width)}>
                          <input
                            data-sheet-row={row}
                            data-sheet-col={col}
                            data-testid={`purchase-sheet-${c.key}`}
                            value={value}
                            list={c.list ? `pes-list-${c.list}` : undefined}
                            // An existing item's details come from Product Master.
                            disabled={disabled || isGhost || linked}
                            aria-label={`Row ${row + 1} ${c.label}`}
                            className={cn(cellInput, linked && "text-slate-600", badKey(c.key) && badCell)}
                            title={badKey(c.key) ? cellProblems[c.key as keyof typeof cellProblems] : undefined}
                            onChange={(e) => line && updateLine(tempId, { [c.key]: e.target.value })}
                            onKeyDown={(e) => onKeyDown(e, row, col, tempId, isGhost)}
                          />
                        </td>
                      );
                    }
                    const isSaleDisc = c.key === "sale_disc_per";
                    const value = !line || isSaleDisc ? 0 : Number(line[c.key as Exclude<NumKey, "sale_disc_per">] ?? 0);
                    const shown = isGhost
                      ? ""
                      : isSaleDisc
                        ? sheetSaleDiscShown(line, saleDisc[tempId])
                        : value === 0
                          ? ""
                          : value;
                    return (
                      <td key={c.key} className={cn("border-b border-r border-slate-300 p-0", c.width)}>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min={0}
                          data-sheet-row={row}
                          data-sheet-col={col}
                          data-testid={`purchase-sheet-${c.key}`}
                          max={isSaleDisc ? 100 : undefined}
                          value={shown}
                          disabled={disabled || isGhost}
                          aria-label={`Row ${row + 1} ${c.label}`}
                          className={cn(cellInput, "text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none", badKey(c.key) && badCell)}
                          title={badKey(c.key) ? cellProblems[c.key as keyof typeof cellProblems] : undefined}
                          onChange={(e) => line && onNumChange(line, c.key, e.target.value)}
                          onKeyDown={(e) => onKeyDown(e, row, col, tempId, isGhost)}
                        />
                      </td>
                    );
                  })}
                  <td className="border-b border-slate-300 px-1 py-0 text-center">
                    {!isGhost && (
                      <button
                        type="button"
                        tabIndex={-1}
                        disabled={disabled}
                        onClick={() => removeLine(tempId, row)}
                        title="Remove this row"
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-rose-200 bg-rose-50 text-rose-600 transition hover:border-rose-500 hover:bg-rose-600 hover:text-white disabled:opacity-40"
                        aria-label={`Remove row ${row + 1}`}
                        data-testid="purchase-sheet-remove"
                      >
                        <X className="h-4 w-4" strokeWidth={2.5} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Sheet totals */}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2 text-[12px]" data-testid="purchase-sheet-summary">
        <span className="rounded-full bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-slate-200">{lines.length} items</span>
        {newCount > 0 && (
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700 ring-1 ring-emerald-200">
            {newCount} new: made in Product Master when you save
          </span>
        )}
        <span className="ml-auto rounded-full bg-white px-2.5 py-1 font-semibold tabular-nums text-slate-800 ring-1 ring-slate-200">Qty {totalQty}</span>
        <span className="rounded-full bg-slate-900 px-3 py-1 font-semibold tabular-nums text-white">₹ {money(totalAmount)}</span>
      </div>

      {/* Suggestions: placed on screen so the sheet's scroll box does not cut them off. */}
      {suggest && (
        <div
          role="listbox"
          data-testid="purchase-sheet-suggestions"
          className="fixed z-[80] max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl ring-1 ring-black/5"
          style={{ left: suggest.rect.left, top: suggest.rect.top, width: suggest.rect.width }}
        >
          <p className="px-3 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {suggest.sizesOf ? `${suggest.sizesOf} · pick the size · Enter picks` : "Items in the shop · Enter picks"}
          </p>
          {suggest.items.map((group, i: number) => {
            const item: PurchaseVariantRow = group.item;
            const p = item.products ?? {};
            const many = sheetSuggestionOptionsLabel(group.options);
            const details = (
              many
                ? [p.brand, many]
                : [p.brand, item.size && item.size !== "None" ? `Size ${item.size}` : "", item.color || p.color, item.barcode]
            )
              .filter(Boolean)
              .join(" · ");
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={i === suggest.highlight}
                onMouseDown={(e) => {
                  e.preventDefault();
                  const row = rows.findIndex((r) => r.tempId === suggest.tempId);
                  pickGroup(group, row);
                }}
                className={cn(
                  "flex w-full items-center gap-3 px-3 py-1.5 text-left",
                  i === suggest.highlight ? "bg-sky-50" : "hover:bg-slate-50",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-slate-800">
                    {suggest.sizesOf ? (item.size && item.size !== "None" ? `Size ${item.size}` : item.color || p.color || p.product_name) : p.product_name}
                    {many && <span className="ml-1 text-slate-400">›</span>}
                  </span>
                  {details && <span className="block truncate text-[11px] text-slate-500">{details}</span>}
                </span>
                <span className="shrink-0 text-right text-[11px] tabular-nums text-slate-500">
                  <span className="block text-amber-700">₹{money(item.pur_price)}</span>
                  <span className="block text-emerald-700">₹{money(item.sale_price)}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
