/**
 * One product of a phone purchase bill: its rates and a size-wise qty grid with the stock of
 * every size. Opens for a product picked from the search (or a scanned barcode), for a new
 * product, and again to change a product already on the bill. Nothing is saved here: the bill's
 * Save makes new products, sizes and barcodes (src/lib/phonePurchase.ts, SQL 246).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Barcode, Camera, ChevronDown, Copy, Minus, Plus, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { CameraBarcodeScannerDialog } from "@/components/CameraBarcodeScannerDialog";
import { FIELD_SALES_SAFE_TOP } from "@/hooks/useFieldSalesShell";
import { cn } from "@/lib/utils";
import { useSizeGroups } from "@/lib/data/sizeGroups";
import { fetchProductAttributeLists, type AttributeListsDb } from "@/lib/data/productAttributeLists";
import { STALE_LIVE, STALE_SETTINGS } from "@/lib/queryStaleTimes";
import type { ProductFieldKey } from "@/hooks/useSettings";
import {
  articleLines,
  articleQty,
  barcodeNote,
  buildGridCells,
  cellKey,
  compareSizes,
  copyColourQtyToAll,
  describeCell,
  fetchArticleVariants,
  isCompanyCoded,
  newSizeNeedsScan,
  norm,
  NO_SIZE,
  searchPurchaseArticles,
  sizesOfGroups,
  validateArticle,
  type ArticleForm,
  type ArticleRow,
  type BillArticle,
  type GridCell,
  type PhonePurchaseSettings,
  type PurchaseVariant,
} from "@/lib/phonePurchase";
import { cleanMoney, inr, type PurchaseAccent } from "./purchaseAccent";

const GST_CHOICES = [0, 3, 5, 12, 18, 28, 40];
const QUICK_QTY = [1, 2, 3, 5, 10];

export type FieldConfig = Partial<Record<ProductFieldKey, { label?: string; enabled?: boolean }>>;

export type ArticleSheetInput = {
  article: BillArticle;
  /** A scanned size: its box gets 1 more piece. */
  focus?: { color: string; size: string } | null;
  /** Already on the bill: the button says Update. */
  editing: boolean;
};

export function PurchaseArticleSheet({
  input,
  organizationId,
  settings,
  fields,
  accent,
  onClose,
  onDone,
  onPickArticle,
}: {
  input: ArticleSheetInput | null;
  organizationId: string;
  settings: PhonePurchaseSettings;
  fields: FieldConfig;
  accent: PurchaseAccent;
  onClose: () => void;
  onDone: (article: BillArticle) => void;
  /** New product whose name the shop already has: open that article instead. */
  onPickArticle: (row: ArticleRow) => void;
}) {
  return (
    <Dialog open={!!input} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="left-0 top-0 flex h-[100dvh] max-h-[100dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-slate-100 p-0 data-[state=open]:slide-in-from-left-0 data-[state=open]:slide-in-from-top-0 sm:left-1/2 sm:max-w-[560px] sm:-translate-x-1/2 [&>button.absolute]:hidden"
        onOpenAutoFocus={(e) => e.preventDefault()}
        data-testid="pp-article-sheet"
      >
        {input ? (
          <SheetBody
            key={input.article.key}
            input={input}
            organizationId={organizationId}
            settings={settings}
            fields={fields}
            accent={accent}
            onClose={onClose}
            onDone={onDone}
            onPickArticle={onPickArticle}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function SheetBody({
  input,
  organizationId,
  settings,
  fields,
  accent,
  onClose,
  onDone,
  onPickArticle,
}: {
  input: ArticleSheetInput;
  organizationId: string;
  settings: PhonePurchaseSettings;
  fields: FieldConfig;
  accent: PurchaseAccent;
  onClose: () => void;
  onDone: (article: BillArticle) => void;
  onPickArticle: (row: ArticleRow) => void;
}) {
  const start = input.article;
  const isNew = !start.product;
  const [form, setForm] = useState<ArticleForm>(start.form);
  const [groupIds, setGroupIds] = useState<string[]>(start.groupIds);
  const [colors, setColors] = useState<string[]>(start.colors);
  const [extraSizes, setExtraSizes] = useState<string[]>(start.extraSizes);
  const [cells, setCells] = useState<GridCell[]>(start.cells);
  const [sizeRates, setSizeRates] = useState(start.sizeRates);
  const [companyBarcode, setCompanyBarcode] = useState(start.companyBarcode);
  const [activeColor, setActiveColor] = useState<string | null>(null);
  const [colorInput, setColorInput] = useState("");
  const [sizeInput, setSizeInput] = useState("");
  const [moreOpen, setMoreOpen] = useState(isNew);
  const [gstOpen, setGstOpen] = useState(isNew && !start.form.gst);
  const [scanFor, setScanFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nameFocused, setNameFocused] = useState(false);
  const [debouncedName, setDebouncedName] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  const focusDone = useRef(false);

  const set = (patch: Partial<ArticleForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setError(null);
  };
  const label = (k: ProductFieldKey, d: string) => fields[k]?.label?.trim() || d;
  const shown = (k: ProductFieldKey) => fields[k]?.enabled !== false;
  const showMrp = settings.showMrp || Number(start.form.mrp) > 0;

  const { data: sizeGroups = [] } = useSizeGroups(organizationId);
  const { data: lists } = useQuery({
    queryKey: ["phone-purchase-lists", organizationId],
    queryFn: () => fetchProductAttributeLists(supabase as unknown as AttributeListsDb, organizationId),
    enabled: !!organizationId,
    staleTime: STALE_SETTINGS,
  });

  // The article's sizes with today's stock (every price lot of it).
  const variantsQuery = useQuery({
    queryKey: ["phone-purchase-article", organizationId, start.product?.id],
    queryFn: () => fetchArticleVariants(organizationId, start.product!),
    enabled: !isNew,
    staleTime: 0,
  });
  const existing: PurchaseVariant[] = useMemo(() => variantsQuery.data ?? [], [variantsQuery.data]);
  const loadingSizes = !isNew && variantsQuery.isLoading;
  const companyCoded = useMemo(() => isCompanyCoded(existing), [existing]);

  useEffect(() => {
    if (!isNew) return;
    const t = window.setTimeout(() => setDebouncedName(form.productName.trim()), 250);
    return () => window.clearTimeout(t);
  }, [form.productName, isNew]);
  useEffect(() => {
    if (!isNew || form.productName) return;
    const t = window.setTimeout(() => nameRef.current?.focus(), 250);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: nameHits = [] } = useQuery({
    queryKey: ["phone-purchase-search", organizationId, debouncedName],
    queryFn: () => searchPurchaseArticles(organizationId, debouncedName),
    enabled: isNew && nameFocused && debouncedName.length >= 2,
    staleTime: STALE_LIVE,
  });

  // Colours of an old article: those of the tapped line first, then the rest.
  useEffect(() => {
    if (isNew || existing.length === 0) return;
    setColors((prev) => {
      const next = [...prev];
      for (const v of existing) {
        const c = (v.color || "").trim();
        if (c && !next.some((x) => norm(x) === norm(c))) next.push(c);
      }
      return next.length === prev.length ? prev : next;
    });
  }, [existing, isNew]);

  const hasNoColour = useMemo(() => existing.some((v) => !(v.color || "").trim()), [existing]);
  const colourList = useMemo(() => (colors.length === 0 ? [""] : hasNoColour ? ["", ...colors] : colors), [colors, hasNoColour]);

  const sizes = useMemo(() => {
    const own: string[] = [];
    const add = (raw: string | null | undefined) => {
      const v = String(raw ?? "").trim();
      if (v && norm(v) !== norm(NO_SIZE) && !own.some((x) => norm(x) === norm(v))) own.push(v);
    };
    for (const v of existing) add(v.size);
    // The article's size group: its other sizes can be bought too (shown as New).
    const groupOfProduct = sizeGroups.find((g) => g.id === start.product?.size_group_id);
    const productGroupSizes = groupOfProduct ? sizesOfGroups([groupOfProduct]) : [];
    if (productGroupSizes.some((x) => own.some((y) => norm(x) === norm(y)))) productGroupSizes.forEach(add);
    own.sort(compareSizes);
    const picked = groupIds.map((id) => sizeGroups.find((g) => g.id === id)).filter((g): g is NonNullable<typeof g> => !!g);
    sizesOfGroups(picked).forEach(add);
    extraSizes.forEach(add);
    return own;
  }, [existing, sizeGroups, start.product?.size_group_id, groupIds, extraSizes]);

  // The grid follows the colours and sizes; typed qty stays.
  useEffect(() => {
    if (loadingSizes) return;
    setCells((prev) => {
      const next = buildGridCells(colourList, sizes, existing, start.rates, prev);
      const f = input.focus;
      if (f && !focusDone.current) {
        const i = next.findIndex((c) => cellKey(c.color, c.size) === cellKey(f.color, f.size));
        if (i >= 0) {
          focusDone.current = true;
          next[i] = { ...next[i], qty: next[i].qty + 1 };
        }
      }
      return next;
    });
  }, [colourList, sizes, existing, start.rates, loadingSizes, input.focus]);

  const draft: BillArticle = { ...start, form, groupIds, colors, extraSizes, sizeRates, companyBarcode, cells };
  const lines = articleLines(draft);
  const qty = articleQty(draft);
  const amount = lines.reduce((s, l) => s + l.lineTotal, 0);
  const askBarcode = newSizeNeedsScan(settings, draft, companyCoded);
  const totalStock = existing.reduce((s, v) => s + (Number(v.stock_qty) || 0), 0);
  const manyColours = colourList.length > 3;
  const shownColours = manyColours ? [colourList.find((c) => c === activeColor) ?? colourList[0]] : colourList;

  const patchCell = (key: string, patch: Partial<GridCell>) => {
    setError(null);
    setCells((prev) => prev.map((c) => (cellKey(c.color, c.size) === key ? { ...c, ...patch } : c)));
  };
  const fillAll = (n: number) => {
    setError(null);
    const keys = new Set(shownColours.map(norm));
    setCells((prev) => prev.map((c) => (keys.has(norm(c.color)) ? { ...c, qty: n } : c)));
  };
  const addColor = (raw: string) => {
    const c = raw.trim().toUpperCase();
    if (!c) return;
    setColors((prev) => (prev.some((x) => norm(x) === c) ? prev : [...prev, c]));
    setActiveColor(c);
    setColorInput("");
  };
  const addSize = (raw: string) => {
    const parts = raw.split(",").map((x) => x.trim().toUpperCase()).filter(Boolean);
    if (parts.length === 0) return;
    setExtraSizes((prev) => [...prev, ...parts.filter((p) => !prev.some((x) => norm(x) === p))]);
    setSizeInput("");
  };

  const done = () => {
    const problem = validateArticle(draft, settings, companyCoded);
    if (problem) {
      setError(problem);
      return;
    }
    onDone({ ...draft, form: { ...form, productName: form.productName.trim().replace(/\s+/g, " ") } });
  };

  const subtitle = [form.brand, form.category, form.style].filter((x) => x.trim()).join(" · ");

  return (
    <>
      <div
        className={cn("flex shrink-0 items-center gap-1 px-1.5 pb-3 text-white", accent.header)}
        style={{ paddingTop: `calc(${FIELD_SALES_SAFE_TOP} + 0.6rem)` }}
      >
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:bg-white/20"
        >
          <X className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <DialogTitle className="truncate text-[18px] font-bold leading-tight">
            {isNew ? form.productName.trim() || "New product" : form.productName}
          </DialogTitle>
          <DialogDescription className="truncate text-[12.5px] leading-tight text-white/85">
            {isNew ? "Saved with the bill" : subtitle || "Type the qty of each size"}
          </DialogDescription>
        </div>
        {!isNew && !loadingSizes ? (
          <div className="mr-2 shrink-0 rounded-xl bg-white/15 px-2.5 py-1 text-right">
            <p className="text-[10.5px] font-semibold uppercase leading-tight tracking-wide text-white/80">Stock</p>
            <p className="text-[16px] font-bold leading-tight tabular-nums">{totalStock}</p>
          </div>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 pb-6 pt-3">
        {isNew ? (
          <section className="rounded-2xl bg-white p-3 shadow-sm">
            <FieldLabel>Product name</FieldLabel>
            <div className="relative">
              <input
                ref={nameRef}
                value={form.productName}
                onChange={(e) => set({ productName: e.target.value.toUpperCase() })}
                onFocus={() => setNameFocused(true)}
                onBlur={() => window.setTimeout(() => setNameFocused(false), 200)}
                placeholder="e.g. JOGGER 1201"
                autoComplete="off"
                aria-label="Product name"
                data-testid="pp-new-name"
                className={cn(accent.input, "h-12")}
              />
              {nameFocused && nameHits.length > 0 ? (
                <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                  <p className="px-3 pb-1 pt-2 text-[11.5px] font-semibold text-slate-500">Already in the shop: tap to buy again</p>
                  {nameHits.slice(0, 6).map((row) => (
                    <button
                      key={row.key}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => onPickArticle(row)}
                      className="block w-full border-t border-slate-100 px-3 py-2.5 text-left active:bg-slate-50"
                    >
                      <span className="block truncate text-[14.5px] font-bold text-slate-900">{row.product.product_name}</span>
                      <span className="block truncate text-[12px] text-slate-500">
                        {[row.product.brand, `Rate ${inr(row.rates.pur, 0)}`, `Stock ${row.stock}`].filter(Boolean).join(" · ")}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2.5">
              {shown("brand") ? (
                <TextField accent={accent} label={label("brand", "Brand")} value={form.brand} onChange={(v) => set({ brand: v })} list={lists?.brand} id="pp-brand" />
              ) : null}
              {shown("category") ? (
                <TextField accent={accent} label={label("category", "Category")} value={form.category} onChange={(v) => set({ category: v })} list={lists?.category} id="pp-category" />
              ) : null}
              {shown("style") ? (
                <TextField accent={accent} label={label("style", "Style")} value={form.style} onChange={(v) => set({ style: v })} list={lists?.style} id="pp-style" />
              ) : null}
              {shown("hsn_code") ? (
                <TextField accent={accent} label={label("hsn_code", "HSN")} value={form.hsnCode} onChange={(v) => set({ hsnCode: v.trim() })} list={lists?.hsn} id="pp-hsn" numeric />
              ) : null}
            </div>
          </section>
        ) : null}

        {/* rates */}
        <section className="rounded-2xl bg-white p-3 shadow-sm">
          <div className="grid grid-cols-2 gap-2.5">
            <MoneyField accent={accent} label="Purchase rate" value={form.pur} onChange={(v) => set({ pur: v })} testId="pp-rate-pur" />
            <MoneyField accent={accent} label="Sale price" value={form.sale} onChange={(v) => set({ sale: v })} testId="pp-rate-sale" />
            {showMrp ? <MoneyField accent={accent} label="MRP" value={form.mrp} onChange={(v) => set({ mrp: v })} testId="pp-rate-mrp" /> : null}
            <MoneyField accent={accent} label="Discount %" value={form.disc} onChange={(v) => set({ disc: v })} sign="%" testId="pp-rate-disc" />
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setGstOpen((o) => !o)}
              className="flex h-9 items-center gap-1 rounded-full border border-slate-200 bg-white pl-3 pr-2 text-[13.5px] font-semibold text-slate-800"
              aria-expanded={gstOpen}
            >
              GST {form.gst}% <ChevronDown className={cn("h-4 w-4 text-slate-500 transition-transform", gstOpen && "rotate-180")} />
            </button>
            <label className="flex h-9 items-center gap-2 rounded-full border border-slate-200 bg-white px-3 text-[13.5px] font-semibold text-slate-800">
              <input type="checkbox" checked={sizeRates} onChange={(e) => setSizeRates(e.target.checked)} className={cn("h-4 w-4", accent.check)} />
              Rate for each size
            </label>
          </div>
          {gstOpen ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {GST_CHOICES.map((g) => (
                <Chip key={g} on={form.gst === g} accent={accent} onClick={() => set({ gst: g })}>
                  {g}%
                </Chip>
              ))}
            </div>
          ) : null}
        </section>

        {/* sizes and colours */}
        {isNew || moreOpen ? (
          <section className="rounded-2xl bg-white p-3 shadow-sm">
            <FieldLabel>Size group</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {sizeGroups.length === 0 ? <p className="text-[13px] text-slate-500">No size groups saved. Type sizes below.</p> : null}
              {sizeGroups.map((g) => {
                const on = groupIds.includes(g.id);
                return (
                  <Chip key={g.id} on={on} accent={accent} onClick={() => setGroupIds((p) => (on ? p.filter((x) => x !== g.id) : [...p, g.id]))}>
                    {g.group_name}
                  </Chip>
                );
              })}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <AddField
                accent={accent}
                label="Add size"
                placeholder="e.g. 42"
                value={sizeInput}
                onChange={setSizeInput}
                onAdd={() => addSize(sizeInput)}
              />
              {shown("color") ? (
                <AddField
                  accent={accent}
                  label={`Add ${label("color", "Colour").toLowerCase()}`}
                  placeholder="e.g. BLACK"
                  value={colorInput}
                  onChange={setColorInput}
                  onAdd={() => addColor(colorInput)}
                  list={lists?.color}
                  id="pp-colours"
                />
              ) : null}
            </div>
            {colors.length > 0 && isNew ? (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {colors.map((c) => (
                  <span key={c} className={cn("flex h-9 items-center gap-1 rounded-full pl-3 pr-1 text-[13px] font-bold", accent.soft)}>
                    {c}
                    <button
                      type="button"
                      aria-label={`Remove ${c}`}
                      onClick={() => setColors((prev) => prev.filter((x) => x !== c))}
                      className="flex h-7 w-7 items-center justify-center rounded-full active:bg-black/10"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
            {settings.barcodeMode === "auto" ? (
              <label className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2.5">
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-semibold text-slate-900">Goods have a company barcode</span>
                  <span className="block text-[12px] text-slate-500">Scan each new size instead of making our own barcode</span>
                </span>
                <input
                  type="checkbox"
                  className={cn("h-5 w-5 shrink-0", accent.check)}
                  checked={companyBarcode}
                  onChange={(e) => setCompanyBarcode(e.target.checked)}
                />
              </label>
            ) : null}
          </section>
        ) : null}

        {/* qty */}
        {loadingSizes ? (
          <div className="grid grid-cols-3 gap-2" aria-label="Loading sizes">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-[92px] animate-pulse rounded-2xl bg-slate-200" />
            ))}
          </div>
        ) : variantsQuery.error && existing.length === 0 ? (
          <button
            type="button"
            onClick={() => void variantsQuery.refetch()}
            className="w-full rounded-2xl bg-white px-4 py-5 text-[14px] font-semibold text-red-600 shadow-sm"
          >
            The sizes did not load. Tap to try again.
          </button>
        ) : (
          <section>
            <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
              <h3 className="text-[15px] font-bold text-slate-900">Qty of each size</h3>
              {!isNew && !moreOpen ? (
                <button type="button" onClick={() => setMoreOpen(true)} className={cn("flex h-9 items-center gap-1 text-[13.5px] font-bold", accent.text)}>
                  <Plus className="h-4 w-4" /> Size / colour
                </button>
              ) : null}
            </div>

            {manyColours ? (
              <div className="-mx-3 mb-2 flex gap-1.5 overflow-x-auto px-3 pb-1">
                {colourList.map((c) => {
                  const q = cells.filter((x) => norm(x.color) === norm(c)).reduce((s, x) => s + x.qty, 0);
                  return (
                    <Chip key={c || "-"} on={c === shownColours[0]} accent={accent} onClick={() => setActiveColor(c)}>
                      {c || "No colour"}
                      {q > 0 ? ` · ${q}` : ""}
                    </Chip>
                  );
                })}
              </div>
            ) : null}

            {sizes.length > 1 ? (
              <div className="mb-2 flex items-center gap-1 overflow-x-auto">
                <span className="mr-0.5 shrink-0 text-[12.5px] font-medium text-slate-600">Every size</span>
                {QUICK_QTY.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => fillAll(n)}
                    className="h-9 min-w-[38px] shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-[14px] font-bold text-slate-800 active:bg-slate-100"
                  >
                    {n}
                  </button>
                ))}
                {qty > 0 ? (
                  <button type="button" onClick={() => fillAll(0)} className="ml-auto h-9 shrink-0 px-1 text-[13px] font-semibold text-slate-600">
                    Clear
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-3">
              {shownColours.map((color) => {
                const rows = cells.filter((c) => norm(c.color) === norm(color));
                const colourQty = rows.reduce((s, c) => s + c.qty, 0);
                const wide = sizeRates || (askBarcode && rows.some((c) => !c.variantId)) || companyBarcode;
                return (
                  <div key={color || "-"}>
                    {colourList.length > 1 || color ? (
                      <div className="mb-1.5 flex items-center justify-between gap-2 px-0.5">
                        <p className="truncate text-[14px] font-bold text-slate-900">
                          {color || "No colour"} <span className="font-semibold text-slate-500">· {colourQty} pcs</span>
                        </p>
                        {colourQty > 0 && colourList.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => setCells((prev) => copyColourQtyToAll(prev, color))}
                            className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 text-[12.5px] font-semibold text-slate-700 active:bg-slate-100"
                          >
                            <Copy className="h-3.5 w-3.5" /> Same in all colours
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    <div className={cn("grid gap-2", wide ? "grid-cols-1" : rows.length === 1 ? "grid-cols-1" : "grid-cols-2 min-[400px]:grid-cols-3")}>
                      {rows.map((c) => (
                        <SizeTile
                          key={cellKey(c.color, c.size)}
                          cell={c}
                          form={form}
                          accent={accent}
                          sizeRates={sizeRates}
                          showMrp={showMrp}
                          barcodeRow={settings.barcodeMode !== "none" && (c.variantId ? companyBarcode : askBarcode)}
                          onPatch={(patch) => patchCell(cellKey(c.color, c.size), patch)}
                          onScan={() => setScanFor(cellKey(c.color, c.size))}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="mt-3 flex items-start gap-2 px-0.5 text-[12.5px] leading-snug text-slate-600">
              <Barcode className="mt-px h-4 w-4 shrink-0 text-slate-500" />
              {barcodeNote(settings, isNew, companyCoded)}
            </p>
          </section>
        )}
      </div>

      <div
        className="shrink-0 border-t border-slate-200 bg-white px-3 pt-2.5 shadow-[0_-6px_16px_rgba(15,23,42,0.06)]"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 0.7rem)" }}
      >
        {error ? (
          <p role="alert" className="mb-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-[13px] font-semibold text-red-700">
            {error}
          </p>
        ) : null}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-slate-600" data-testid="pp-article-qty">
              {qty} pcs
            </p>
            <p className="truncate text-[20px] font-extrabold leading-tight tabular-nums text-slate-900">{inr(amount)}</p>
          </div>
          <button
            type="button"
            onClick={done}
            disabled={loadingSizes || qty === 0}
            data-testid="pp-article-done"
            className={cn("h-[52px] min-w-[10rem] shrink-0 rounded-2xl px-5 text-[16px] font-bold disabled:bg-slate-200 disabled:text-slate-500", accent.solid)}
          >
            {input.editing ? "Update bill" : "Add to bill"}
          </button>
        </div>
      </div>

      <CameraBarcodeScannerDialog
        open={scanFor != null}
        onOpenChange={(o) => {
          if (!o) setScanFor(null);
        }}
        onBarcodeScanned={(code) => {
          if (scanFor) patchCell(scanFor, { barcode: code.trim() });
          setScanFor(null);
        }}
        showSuccessToast={false}
      />
    </>
  );
}

function SizeTile({
  cell,
  form,
  accent,
  sizeRates,
  showMrp,
  barcodeRow,
  onPatch,
  onScan,
}: {
  cell: GridCell;
  form: ArticleForm;
  accent: PurchaseAccent;
  sizeRates: boolean;
  showMrp: boolean;
  barcodeRow: boolean;
  onPatch: (patch: Partial<GridCell>) => void;
  onScan: () => void;
}) {
  const noSize = norm(cell.size) === norm(NO_SIZE);
  const name = describeCell(cell);
  const decimals = /^(MTR|KG|GM|LTR|FT|YARD|YRD)$/i.test(form.uom.trim());
  return (
    <div
      className={cn("rounded-2xl border bg-white p-2 shadow-sm transition-colors", cell.qty > 0 ? accent.tileOn : "border-slate-200")}
      data-testid={`pp-size-${cell.color || "-"}-${cell.size}`}
    >
      <div className="flex items-baseline justify-between gap-1.5 px-0.5">
        <span className="truncate text-[17px] font-extrabold leading-tight text-slate-900">{noSize ? "Qty" : cell.size}</span>
        {cell.variantId ? (
          <span className={cn("shrink-0 text-[12px] font-semibold tabular-nums", cell.stock > 0 ? "text-slate-600" : "text-red-600")}>
            Stock {cell.stock}
          </span>
        ) : (
          <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 text-[11px] font-bold text-emerald-700">New</span>
        )}
      </div>
      <div className="mt-1.5 flex items-center gap-1">
        <button
          type="button"
          aria-label={`Less ${name}`}
          disabled={cell.qty <= 0}
          onClick={() => onPatch({ qty: Math.max(0, cell.qty - 1) })}
          className="flex h-10 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700 active:bg-slate-200 disabled:text-slate-400"
        >
          <Minus className="h-4 w-4" />
        </button>
        <QtyInput value={cell.qty} decimals={decimals} label={`Qty ${name}`} onChange={(n) => onPatch({ qty: n })} accent={accent} />
        <button
          type="button"
          aria-label={`More ${name}`}
          onClick={() => onPatch({ qty: cell.qty + 1 })}
          className={cn("flex h-10 w-9 shrink-0 items-center justify-center rounded-lg", accent.solid)}
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      {sizeRates ? (
        <div className={cn("mt-2 grid gap-1.5", showMrp ? "grid-cols-3" : "grid-cols-2")}>
          <SmallMoney accent={accent} label="Rate" value={cell.pur ?? ""} placeholder={form.pur || "0"} onChange={(v) => onPatch({ pur: v })} name={name} />
          <SmallMoney accent={accent} label="Sale" value={cell.sale ?? ""} placeholder={form.sale || "0"} onChange={(v) => onPatch({ sale: v })} name={name} />
          {showMrp ? (
            <SmallMoney accent={accent} label="MRP" value={cell.mrp ?? ""} placeholder={form.mrp || "0"} onChange={(v) => onPatch({ mrp: v })} name={name} />
          ) : null}
        </div>
      ) : null}
      {barcodeRow ? (
        <div className="mt-2 flex gap-1.5">
          <input
            value={cell.barcode}
            placeholder={cell.variantId ? `Keeps ${cell.existingBarcode || "its barcode"}` : "Scan barcode"}
            onChange={(e) => onPatch({ barcode: e.target.value.trim() })}
            autoComplete="off"
            aria-label={`Barcode ${name}`}
            className={cn(accent.input, "h-10 min-w-0 flex-1 rounded-lg px-2.5 text-[15px]")}
          />
          <button
            type="button"
            aria-label={`Scan ${name} with camera`}
            onClick={onScan}
            className="flex h-10 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 active:bg-slate-100"
          >
            <Camera className="h-5 w-5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function QtyInput({
  value,
  decimals,
  label,
  onChange,
  accent,
}: {
  value: number;
  decimals: boolean;
  label: string;
  onChange: (n: number) => void;
  accent: PurchaseAccent;
}) {
  // Kept as text while typing, so "2." can become 2.5 for cloth in metres.
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => {
    setText((t) => ((Number(t) || 0) === value ? t : value ? String(value) : ""));
  }, [value]);
  return (
    <input
      inputMode={decimals ? "decimal" : "numeric"}
      value={text}
      placeholder="0"
      aria-label={label}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const t = decimals ? cleanMoney(e.target.value) : e.target.value.replace(/\D/g, "").slice(0, 5);
        setText(t);
        onChange(Number(t) || 0);
      }}
      className={cn(accent.input, "h-10 min-w-0 flex-1 rounded-lg px-1 text-center text-[18px] font-extrabold tabular-nums")}
    />
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <span className="mb-1 block text-[12.5px] font-semibold text-slate-600">{children}</span>;
}

function Chip({ on, accent, onClick, children }: { on: boolean; accent: PurchaseAccent; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn("h-9 shrink-0 rounded-full border px-3 text-[13.5px] font-bold", on ? accent.chipOn : "border-slate-200 bg-white text-slate-700")}
    >
      {children}
    </button>
  );
}

function MoneyField({
  accent,
  label,
  value,
  onChange,
  sign = "₹",
  testId,
}: {
  accent: PurchaseAccent;
  label: string;
  value: string;
  onChange: (v: string) => void;
  sign?: "₹" | "%";
  testId?: string;
}) {
  return (
    <label className="block min-w-0">
      <FieldLabel>{label}</FieldLabel>
      <span className="relative block">
        <span className={cn("pointer-events-none absolute top-1/2 -translate-y-1/2 text-[15px] font-semibold text-slate-500", sign === "₹" ? "left-3" : "right-3")}>
          {sign}
        </span>
        <input
          inputMode="decimal"
          value={value}
          placeholder="0"
          data-testid={testId}
          onFocus={(e) => e.target.select()}
          onChange={(e) => onChange(cleanMoney(e.target.value))}
          className={cn(accent.input, "h-12 text-[18px] font-bold tabular-nums", sign === "₹" ? "pl-7" : "pr-8")}
        />
      </span>
    </label>
  );
}

function SmallMoney({
  accent,
  label,
  value,
  placeholder,
  onChange,
  name,
}: {
  accent: PurchaseAccent;
  label: string;
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
  name: string;
}) {
  return (
    <label className="block min-w-0">
      <span className="block text-[11.5px] font-semibold text-slate-500">{label}</span>
      <input
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        aria-label={`${label} ${name}`}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(cleanMoney(e.target.value))}
        className={cn(accent.input, "h-10 rounded-lg px-2 tabular-nums")}
      />
    </label>
  );
}

function TextField({
  accent,
  label,
  value,
  onChange,
  list,
  id,
  numeric,
}: {
  accent: PurchaseAccent;
  label: string;
  value: string;
  onChange: (v: string) => void;
  list?: string[];
  id: string;
  numeric?: boolean;
}) {
  return (
    <label className="block min-w-0">
      <FieldLabel>{label}</FieldLabel>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        inputMode={numeric ? "numeric" : undefined}
        list={`${id}-list`}
        autoComplete="off"
        data-testid={id}
        className={cn(accent.input, "h-11")}
      />
      <datalist id={`${id}-list`}>
        {(list || []).slice(0, 300).map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
    </label>
  );
}

function AddField({
  accent,
  label,
  placeholder,
  value,
  onChange,
  onAdd,
  list,
  id,
}: {
  accent: PurchaseAccent;
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  onAdd: () => void;
  list?: string[];
  id?: string;
}) {
  return (
    <label className="block min-w-0">
      <FieldLabel>{label}</FieldLabel>
      <span className="relative block">
        <input
          value={value}
          placeholder={placeholder}
          list={id ? `${id}-list` : undefined}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onAdd();
            }
          }}
          onBlur={() => value.trim() && onAdd()}
          enterKeyHint="done"
          autoComplete="off"
          aria-label={label}
          className={cn(accent.input, "h-11 pr-11")}
        />
        <button
          type="button"
          aria-label={label}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            onAdd();
          }}
          className={cn("absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-lg", accent.soft)}
        >
          <Plus className="h-5 w-5" />
        </button>
      </span>
      {id ? (
        <datalist id={`${id}-list`}>
          {(list || []).slice(0, 300).map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      ) : null}
    </label>
  );
}
