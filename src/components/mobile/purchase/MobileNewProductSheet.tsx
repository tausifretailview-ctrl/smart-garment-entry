/**
 * Phone purchase entry → "New product" (Stock In plan, Phase 1, 1 Jan 2027).
 *
 * One scrolling page: name (with "buy again" for an article the shop already has), brand /
 * category / style / HSN, GST, rates, size groups, colours, then a colour × size qty grid.
 * "Add to bill" saves the product and its new sizes (0 stock) and hands the sizes with a qty
 * back to the bill; the bill save adds the stock. Barcodes: the shop's series (auto mode),
 * scanned per size (scan mode, or "Company barcode" for branded goods), none (wholesale).
 * Logic lives in src/lib/mobileNewProduct.ts.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Camera, Check, ChevronDown, Copy, Loader2, Minus, Plus, Search, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { CameraBarcodeScannerDialog } from "@/components/CameraBarcodeScannerDialog";
import { cn } from "@/lib/utils";
import { useSizeGroups } from "@/lib/data/sizeGroups";
import { fetchProductAttributeLists, type AttributeListsDb } from "@/lib/data/productAttributeLists";
import { STALE_SETTINGS, STALE_LIVE } from "@/lib/queryStaleTimes";
import type { BarcodeMode } from "@/lib/noBarcodeMode";
import type { ProductFieldKey } from "@/hooks/useSettings";
import {
  buildGridCells,
  cellKey,
  copyColourQtyToAll,
  describeCell,
  fetchProductVariants,
  NO_SIZE,
  saveMobileNewProduct,
  sizesOfGroups,
  validateNewProduct,
  type ExistingVariant,
  type GridCell,
  type NewProductForm,
  type SavedSize,
} from "@/lib/mobileNewProduct";

const GST_CHOICES = [0, 5, 12, 18, 28];

type FieldConfig = Partial<Record<ProductFieldKey, { label?: string; enabled?: boolean }>>;

type PickedProduct = {
  id: string;
  product_name: string;
  brand: string | null;
  category: string | null;
  style: string | null;
  hsn_code: string | null;
  gst_per: number | null;
  purchase_gst_percent: number | null;
  default_pur_price: number | string | null;
  default_sale_price: number | string | null;
  uom: string | null;
  size_group_id: string | null;
};

export type NewProductAdded = { sizes: SavedSize[]; form: NewProductForm };

export function MobileNewProductSheet({
  open,
  onOpenChange,
  organizationId,
  barcodeMode,
  defaultGst,
  fields,
  initialName = "",
  initialBarcode = "",
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  barcodeMode: BarcodeMode;
  defaultGst: number;
  fields: FieldConfig;
  initialName?: string;
  /** A supplier barcode scanned that the shop does not have: it goes on the first size. */
  initialBarcode?: string;
  onAdded: (added: NewProductAdded) => void;
}) {
  const [productName, setProductName] = useState("");
  const [picked, setPicked] = useState<PickedProduct | null>(null);
  const [existing, setExisting] = useState<ExistingVariant[]>([]);
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
  const [style, setStyle] = useState("");
  const [hsnCode, setHsnCode] = useState("");
  const [gst, setGst] = useState(defaultGst);
  const [purPrice, setPurPrice] = useState("");
  const [salePrice, setSalePrice] = useState("");
  const [mrp, setMrp] = useState("");
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [colors, setColors] = useState<string[]>([]);
  const [colorInput, setColorInput] = useState("");
  const [cells, setCells] = useState<GridCell[]>([]);
  const [companyBarcode, setCompanyBarcode] = useState(false);
  const [scanFor, setScanFor] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameFocused, setNameFocused] = useState(false);
  const [debouncedName, setDebouncedName] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);

  const scanMode = barcodeMode === "scan";
  const askBarcode = barcodeMode !== "none" && (scanMode || companyBarcode);
  const label = (k: ProductFieldKey, d: string) => fields[k]?.label?.trim() || d;
  const shown = (k: ProductFieldKey) => fields[k]?.enabled !== false;

  // Fresh form every time the sheet opens.
  useEffect(() => {
    if (!open) return;
    setProductName(initialName);
    setPicked(null);
    setExisting([]);
    setBrand("");
    setCategory("");
    setStyle("");
    setHsnCode("");
    setGst(defaultGst);
    setPurPrice("");
    setSalePrice("");
    setMrp("");
    setGroupIds([]);
    setColors([]);
    setColorInput("");
    setCells([]);
    setCompanyBarcode(!!initialBarcode.trim() && barcodeMode !== "none");
    setError(null);
    window.setTimeout(() => nameRef.current?.focus(), 250);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedName(productName.trim()), 250);
    return () => window.clearTimeout(t);
  }, [productName]);

  const { data: sizeGroups = [] } = useSizeGroups(organizationId);

  const { data: lists } = useQuery({
    queryKey: ["mobile-new-product-lists", organizationId],
    queryFn: () => fetchProductAttributeLists(supabase as unknown as AttributeListsDb, organizationId),
    enabled: open && !!organizationId,
    staleTime: STALE_SETTINGS,
  });

  // "Buy again": the shop's articles whose name has the typed text.
  const { data: nameHits = [], isFetching: nameLoading } = useQuery({
    queryKey: ["mobile-new-product-names", organizationId, debouncedName],
    queryFn: async (): Promise<PickedProduct[]> => {
      const term = debouncedName.replace(/[%_,]/g, "").trim();
      if (term.length < 2) return [];
      const { data, error: err } = await supabase
        .from("products")
        .select(
          "id, product_name, brand, category, style, hsn_code, gst_per, purchase_gst_percent, default_pur_price, default_sale_price, uom, size_group_id",
        )
        .eq("organization_id", organizationId)
        .eq("status", "active")
        .is("deleted_at", null)
        .neq("product_type", "service")
        .ilike("product_name", `%${term}%`)
        .order("product_name")
        .limit(8);
      if (err) throw err;
      return (data || []) as PickedProduct[];
    },
    enabled: open && nameFocused && !picked && debouncedName.length >= 2,
    staleTime: STALE_LIVE,
  });

  const sizes = useMemo(() => {
    const chosen = groupIds
      .map((id) => sizeGroups.find((g) => g.id === id))
      .filter((g): g is NonNullable<typeof g> => !!g);
    const fromGroups = sizesOfGroups(chosen);
    // Buy again without a size group: the sizes the article already has.
    if (fromGroups.length === 0 && picked) {
      const own: string[] = [];
      for (const v of existing) {
        const s = (v.size || NO_SIZE).trim();
        if (s && !own.some((x) => x.toUpperCase() === s.toUpperCase())) own.push(s);
      }
      return own.length === 1 && own[0].toUpperCase() === NO_SIZE.toUpperCase() ? [] : own;
    }
    return fromGroups;
  }, [groupIds, sizeGroups, picked, existing]);

  // Grid follows the picked colours and sizes, keeping typed qty.
  useEffect(() => {
    setCells((prev) => {
      const next = buildGridCells(colors, sizes, existing, prev);
      if (initialBarcode.trim() && prev.length === 0 && next.length > 0 && !next[0].variantId) {
        next[0] = { ...next[0], barcode: initialBarcode.trim(), qty: next[0].qty || 1 };
      }
      return next;
    });
  }, [colors, sizes, existing, initialBarcode]);

  const pickProduct = async (p: PickedProduct) => {
    setPicked(p);
    setProductName(p.product_name);
    setBrand(p.brand || "");
    setCategory(p.category || "");
    setStyle(p.style || "");
    setHsnCode(p.hsn_code || "");
    setGst(Number(p.purchase_gst_percent ?? p.gst_per ?? defaultGst) || 0);
    setNameFocused(false);
    try {
      const vars = await fetchProductVariants(organizationId, p.id);
      setExisting(vars);
      const best = [...vars].sort((a, b) => (Number(b.stock_qty) || 0) - (Number(a.stock_qty) || 0))[0];
      setPurPrice(String(Number(best?.pur_price) || Number(p.default_pur_price) || ""));
      setSalePrice(String(Number(best?.sale_price) || Number(p.default_sale_price) || ""));
      setMrp(Number(best?.mrp) ? String(Number(best?.mrp)) : "");
      const cols: string[] = [];
      for (const v of vars) {
        const c = (v.color || "").trim();
        if (c && !cols.some((x) => x.toUpperCase() === c.toUpperCase())) cols.push(c);
      }
      setColors(cols);
      setGroupIds(p.size_group_id && sizeGroups.some((g) => g.id === p.size_group_id) ? [p.size_group_id] : []);
    } catch (e) {
      toast.error("Could not load the sizes", { description: e instanceof Error ? e.message : String(e) });
    }
  };

  const clearPicked = () => {
    setPicked(null);
    setExisting([]);
    setColors([]);
    setGroupIds([]);
  };

  const addColor = (raw: string) => {
    const c = raw.trim().toUpperCase();
    if (!c) return;
    setColors((prev) => (prev.some((x) => x.toUpperCase() === c) ? prev : [...prev, c]));
    setColorInput("");
  };

  const setQty = (key: string, qty: number) =>
    setCells((prev) => prev.map((c) => (cellKey(c.color, c.size) === key ? { ...c, qty: Math.max(0, qty) } : c)));
  const setBarcode = (key: string, barcode: string) =>
    setCells((prev) => prev.map((c) => (cellKey(c.color, c.size) === key ? { ...c, barcode } : c)));

  const form: NewProductForm = {
    productName,
    brand,
    category,
    style,
    hsnCode,
    gstPercent: gst,
    purPrice: Number(purPrice) || 0,
    salePrice: Number(salePrice) || 0,
    mrp: Number(mrp) > 0 ? Number(mrp) : null,
    uom: picked?.uom || "NOS",
    sizeGroupId: picked ? picked.size_group_id : groupIds[0] ?? null,
  };
  const totalQty = cells.reduce((s, c) => s + (c.qty || 0), 0);
  const totalAmount = totalQty * form.purPrice;

  const submit = async () => {
    const invalid = validateNewProduct(form, cells, barcodeMode);
    if (invalid) {
      setError(invalid);
      toast.error(invalid, { position: "top-center" });
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await saveMobileNewProduct({
        organizationId,
        form,
        cells,
        barcodeMode,
        productId: picked?.id ?? null,
      });
      onAdded({ sizes: saved, form });
      onOpenChange(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
      setError(msg);
      toast.error("Product not saved", { description: msg, position: "top-center" });
    } finally {
      setSaving(false);
    }
  };

  const colourBlocks = colors.length ? colors : [""];
  const inputCls =
    "h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-[16px] font-medium outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent
        className="left-0 top-0 flex h-[100dvh] max-h-[100dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-slate-50 p-0 data-[state=open]:slide-in-from-left-0 data-[state=open]:slide-in-from-top-0 [&>button.absolute]:hidden"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {/* header */}
        <div
          className="flex shrink-0 items-center gap-2 bg-gradient-to-r from-blue-700 to-blue-600 px-3 pb-3 text-white"
          style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 0.75rem)" }}
        >
          <button
            type="button"
            aria-label="Close"
            disabled={saving}
            onClick={() => onOpenChange(false)}
            className="flex h-10 w-10 items-center justify-center rounded-full active:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <DialogTitle className="text-[17px] font-bold leading-tight">
              {picked ? "Buy again" : "New product"}
            </DialogTitle>
            <DialogDescription className="text-[12px] text-white/80">
              Save it, then print barcodes on the computer
            </DialogDescription>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-6 pt-3">
          {/* product */}
          <section className="rounded-2xl bg-white p-3 shadow-sm">
            <label className="block text-[12px] font-semibold text-slate-500">Product name</label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={nameRef}
                value={productName}
                disabled={saving}
                onChange={(e) => {
                  setProductName(e.target.value);
                  if (picked) clearPicked();
                }}
                onFocus={() => setNameFocused(true)}
                onBlur={() => window.setTimeout(() => setNameFocused(false), 200)}
                placeholder="Type name (old article shows below)"
                autoComplete="off"
                className={cn(inputCls, "pl-9 uppercase placeholder:normal-case")}
              />
            </div>
            {picked ? (
              <p className="mt-1.5 flex items-center gap-1 text-[12.5px] font-semibold text-emerald-700">
                <Check className="h-4 w-4" /> Old article: its sizes keep their barcodes
              </p>
            ) : null}
            {nameFocused && !picked && debouncedName.length >= 2 && (nameHits.length > 0 || nameLoading) ? (
              <div className="mt-1.5 overflow-hidden rounded-xl border border-slate-200">
                {nameLoading && nameHits.length === 0 ? (
                  <p className="flex items-center gap-2 px-3 py-2.5 text-[13px] text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" /> Searching…
                  </p>
                ) : null}
                {nameHits.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => void pickProduct(p)}
                    className="block w-full border-b border-slate-100 px-3 py-2.5 text-left last:border-0 active:bg-blue-50"
                  >
                    <span className="block truncate text-[14px] font-semibold">{p.product_name}</span>
                    <span className="block truncate text-[12px] text-slate-500">
                      Buy again{[p.brand, p.category].filter(Boolean).length ? ` · ${[p.brand, p.category].filter(Boolean).join(" · ")}` : ""}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            <div className="mt-3 grid grid-cols-2 gap-2">
              {shown("brand") ? (
                <TextField label={label("brand", "Brand")} value={brand} onChange={setBrand} list={lists?.brand} id="np-brand" disabled={saving} />
              ) : null}
              {shown("category") ? (
                <TextField label={label("category", "Category")} value={category} onChange={setCategory} list={lists?.category} id="np-cat" disabled={saving} />
              ) : null}
              {shown("style") ? (
                <TextField label={label("style", "Style")} value={style} onChange={setStyle} list={lists?.style} id="np-style" disabled={saving} />
              ) : null}
              {shown("hsn_code") ? (
                <TextField label={label("hsn_code", "HSN")} value={hsnCode} onChange={setHsnCode} list={lists?.hsn} id="np-hsn" numeric disabled={saving} />
              ) : null}
            </div>

            <p className="mt-3 text-[12px] font-semibold text-slate-500">GST %</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {GST_CHOICES.map((g) => (
                <button
                  key={g}
                  type="button"
                  disabled={saving}
                  onClick={() => setGst(g)}
                  className={cn(
                    "h-9 min-w-[3.25rem] rounded-full border px-3 text-[14px] font-semibold",
                    gst === g ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700",
                  )}
                >
                  {g}%
                </button>
              ))}
            </div>
          </section>

          {/* rates */}
          <section className="mt-3 grid grid-cols-3 gap-2 rounded-2xl bg-white p-3 shadow-sm">
            <MoneyField label="Purchase rate" value={purPrice} onChange={setPurPrice} disabled={saving} />
            <MoneyField label="Sale price" value={salePrice} onChange={setSalePrice} disabled={saving} />
            <MoneyField label="MRP" value={mrp} onChange={setMrp} disabled={saving} placeholder="—" />
          </section>

          {/* sizes + colours */}
          <section className="mt-3 rounded-2xl bg-white p-3 shadow-sm">
            <p className="text-[12px] font-semibold text-slate-500">Size groups (pick one or more)</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {sizeGroups.length === 0 ? <p className="text-[13px] text-slate-500">No size groups in Settings</p> : null}
              {sizeGroups.map((g) => {
                const on = groupIds.includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    disabled={saving}
                    onClick={() => setGroupIds((prev) => (on ? prev.filter((x) => x !== g.id) : [...prev, g.id]))}
                    className={cn(
                      "h-9 rounded-full border px-3 text-[13.5px] font-semibold",
                      on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700",
                    )}
                  >
                    {g.group_name}
                  </button>
                );
              })}
            </div>
            {sizes.length > 0 ? (
              <p className="mt-1.5 text-[12px] text-slate-500">Sizes: {sizes.join(", ")}</p>
            ) : (
              <p className="mt-1.5 text-[12px] text-slate-500">No size group: one qty box per colour</p>
            )}

            <p className="mt-3 text-[12px] font-semibold text-slate-500">{label("color", "Colour")}s</p>
            <div className="mt-1 flex gap-2">
              <input
                value={colorInput}
                disabled={saving}
                list="np-colors"
                onChange={(e) => setColorInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addColor(colorInput);
                  }
                }}
                placeholder="Type colour, tap Add"
                autoComplete="off"
                className={cn(inputCls, "uppercase placeholder:normal-case")}
              />
              <datalist id="np-colors">
                {(lists?.color || []).slice(0, 300).map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
              <button
                type="button"
                disabled={saving || !colorInput.trim()}
                onClick={() => addColor(colorInput)}
                className="h-11 shrink-0 rounded-xl bg-blue-600 px-4 text-[14px] font-semibold text-white disabled:bg-slate-200 disabled:text-slate-500"
              >
                Add
              </button>
            </div>
            {colors.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {colors.map((c) => (
                  <span key={c} className="flex h-8 items-center gap-1 rounded-full bg-blue-50 pl-3 pr-1 text-[13px] font-semibold text-blue-800">
                    {c}
                    <button
                      type="button"
                      aria-label={`Remove ${c}`}
                      disabled={saving}
                      onClick={() => setColors((prev) => prev.filter((x) => x !== c))}
                      className="flex h-6 w-6 items-center justify-center rounded-full active:bg-blue-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            {barcodeMode === "auto" ? (
              <label className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2.5">
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-semibold">Company barcode on the goods</span>
                  <span className="block text-[12px] text-slate-500">Scan each new size instead of our own barcode</span>
                </span>
                <input
                  type="checkbox"
                  className="h-5 w-5 shrink-0 accent-blue-600"
                  checked={companyBarcode}
                  disabled={saving}
                  onChange={(e) => setCompanyBarcode(e.target.checked)}
                />
              </label>
            ) : null}
          </section>

          {/* qty grid */}
          <section className="mt-3">
            <p className="px-1 text-[12px] font-semibold text-slate-500">Qty</p>
            {colourBlocks.map((color) => {
              const rows = cells.filter((c) => c.color === color);
              const colourQty = rows.reduce((s, c) => s + c.qty, 0);
              return (
                <div key={color || "-"} className="mt-2 rounded-2xl bg-white p-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[14.5px] font-bold">
                      {color || "No colour"} <span className="text-[12.5px] font-semibold text-slate-500">· {colourQty} pcs</span>
                    </p>
                    {colors.length > 1 && colourQty > 0 ? (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setCells((prev) => copyColourQtyToAll(prev, color))}
                        className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-slate-200 px-2.5 text-[12.5px] font-semibold text-slate-700 active:bg-slate-100"
                      >
                        <Copy className="h-3.5 w-3.5" /> Same qty all colours
                      </button>
                    ) : null}
                  </div>
                  <div className={cn("mt-2 grid gap-2", askBarcode ? "grid-cols-1" : "grid-cols-2")}>
                    {rows.map((c) => {
                      const key = cellKey(c.color, c.size);
                      return (
                        <div key={key} className={cn("rounded-xl border p-2", c.qty > 0 ? "border-blue-300 bg-blue-50/40" : "border-slate-200")}>
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-[15px] font-bold">{c.size === NO_SIZE ? "Qty" : c.size}</span>
                            <span className={cn("truncate text-[11.5px] font-medium", c.variantId ? "text-slate-500" : "text-emerald-700")}>
                              {c.variantId ? `Stock ${c.stock}` : "New"}
                            </span>
                          </div>
                          {c.variantId && c.existingBarcode ? (
                            <p className="truncate text-[11px] text-slate-500">{c.existingBarcode}</p>
                          ) : null}
                          <div className="mt-1.5 flex items-center justify-between gap-1">
                            <button
                              type="button"
                              aria-label="Less"
                              disabled={saving || c.qty <= 0}
                              onClick={() => setQty(key, c.qty - 1)}
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 active:bg-slate-200 disabled:opacity-40"
                            >
                              <Minus className="h-4 w-4" />
                            </button>
                            <input
                              inputMode="numeric"
                              value={c.qty ? String(c.qty) : ""}
                              placeholder="0"
                              disabled={saving}
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => setQty(key, Math.floor(Number(e.target.value.replace(/\D/g, "")) || 0))}
                              aria-label={`Qty ${describeCell(c)}`}
                              className="h-9 w-full min-w-0 rounded-lg border border-slate-200 bg-white text-center text-[16px] font-bold tabular-nums outline-none focus:border-blue-500"
                            />
                            <button
                              type="button"
                              aria-label="More"
                              disabled={saving}
                              onClick={() => setQty(key, c.qty + 1)}
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white active:bg-blue-700"
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                          </div>
                          {askBarcode && (!c.variantId || companyBarcode) ? (
                            <div className="mt-2 flex gap-2">
                              <input
                                value={c.barcode}
                                disabled={saving}
                                placeholder={c.variantId ? "Keep old barcode" : scanMode ? "Scan barcode" : "Scan company barcode"}
                                onChange={(e) => setBarcode(key, e.target.value.trim())}
                                autoComplete="off"
                                className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[15px] font-medium outline-none focus:border-blue-500 placeholder:normal-case"
                              />
                              <button
                                type="button"
                                aria-label="Scan with camera"
                                disabled={saving}
                                onClick={() => setScanFor(key)}
                                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white active:bg-slate-100"
                              >
                                <Camera className="h-5 w-5" />
                              </button>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>
        </div>

        {/* footer */}
        <div
          className="shrink-0 border-t border-slate-200 bg-white px-3 pt-2.5"
          style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 0.75rem)" }}
        >
          {error ? <p className="mb-2 text-[12.5px] font-semibold text-red-600">{error}</p> : null}
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-slate-500">{totalQty} pcs</p>
              <p className="text-[20px] font-extrabold tabular-nums">
                ₹{totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
            </div>
            <button
              type="button"
              disabled={saving || totalQty === 0}
              onClick={() => void submit()}
              className="flex h-[52px] min-w-[9.5rem] items-center justify-center gap-2 rounded-2xl bg-blue-600 px-5 text-[15px] font-semibold text-white active:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500"
            >
              {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <ChevronDown className="h-5 w-5 rotate-[-90deg]" />}
              Add to bill
            </button>
          </div>
        </div>

        <CameraBarcodeScannerDialog
          open={scanFor != null}
          onOpenChange={(o) => {
            if (!o) setScanFor(null);
          }}
          onBarcodeScanned={(code) => {
            if (scanFor) setBarcode(scanFor, code.trim());
            setScanFor(null);
          }}
          showSuccessToast={false}
        />
      </DialogContent>
    </Dialog>
  );
}

function TextField({
  label,
  value,
  onChange,
  list,
  id,
  numeric,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  list?: string[];
  id: string;
  numeric?: boolean;
  disabled?: boolean;
}) {
  return (
    <label className="block min-w-0">
      <span className="block text-[12px] font-semibold text-slate-500">{label}</span>
      <input
        value={value}
        disabled={disabled}
        list={list && list.length ? `${id}-list` : undefined}
        inputMode={numeric ? "numeric" : undefined}
        onChange={(e) => onChange(numeric ? e.target.value : e.target.value.toUpperCase())}
        autoComplete="off"
        className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-[16px] font-medium outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      />
      {list && list.length ? (
        <datalist id={`${id}-list`}>
          {list.slice(0, 300).map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      ) : null}
    </label>
  );
}

function MoneyField({
  label,
  value,
  onChange,
  disabled,
  placeholder = "0",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="block min-w-0">
      <span className="block truncate text-[12px] font-semibold text-slate-500">{label}</span>
      <input
        inputMode="decimal"
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
        className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-[16px] font-bold tabular-nums outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      />
    </label>
  );
}
