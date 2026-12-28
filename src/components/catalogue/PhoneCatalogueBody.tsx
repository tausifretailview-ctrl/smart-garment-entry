import { thumbImgProps } from "@/lib/photoThumbs";
import { useState, type CSSProperties } from "react";
import { Check, Download, Eye, Loader2, MessageCircle, X, ZoomIn } from "lucide-react";
import { FieldSheet } from "@/components/fieldSales/FieldSheet";
import { ProductPhotoViewer } from "@/components/ProductPhotoViewer";
import { ProductThumb } from "@/components/ProductThumb";
import { CatalogueMultiSelect } from "@/components/catalogue/CatalogueMultiSelect";
import { CataloguePreviewDialog } from "@/components/catalogue/CataloguePreviewDialog";
import { CatalogueProductSearch } from "@/components/catalogue/CatalogueProductSearch";
import { isNativeApp } from "@/lib/nativeFiles";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useProductFieldSettings } from "@/hooks/useSettings";
import {
  cataloguePriceLine,
  catalogueStockStatus,
  CATALOGUE_LAYOUTS,
  CATALOGUE_SORTS,
  type CatalogueLayout,
  type CatalogueSort,
  type CatalogueStockFilter,
  type CataloguePriceMode,
} from "@/lib/productCatalogue";
import { CATALOGUE_MAX_IN_PDF, CATALOGUE_MAX_PRODUCTS, useProductCatalogue } from "@/hooks/useProductCatalogue";

const STOCK_CHIPS: Array<{ key: CatalogueStockFilter; label: string }> = [
  { key: "in", label: "In stock" },
  { key: "low", label: "Low stock" },
  { key: "out", label: "Out of stock" },
  { key: "all", label: "All" },
];
const STOCK_BADGE = {
  in: "bg-emerald-100 text-emerald-800",
  low: "bg-amber-100 text-amber-800",
  out: "bg-red-100 text-red-700",
} as const;
/** The "All" chip of the department row (no department is spelled like this). */
const ALL_DEPARTMENTS = "\u0000all";
/** GENTS → Gents on the chip (the filter still uses the stored name). */
function departmentChipLabel(name: string): string {
  return name.toLowerCase().replace(/(^|[\s/-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}
const PDF_LAYOUTS: CatalogueLayout[] = ["3x3", "2x2"];

const PRICE_MODES: Array<{ key: CataloguePriceMode; label: string }> = [
  { key: "sale", label: "Sale price" },
  { key: "mrp", label: "MRP" },
  { key: "both", label: "Sale price + MRP" },
  { key: "none", label: "No price" },
];

/**
 * The phone catalogue body (Dec 2026), shared by Field Sales → Catalogue and the owner / staff
 * phone app (Menu → Product Catalogue): filters, photo cards to tick, the PDF / WhatsApp bar and
 * the Options sheet. Same PDF as Reports → Product Catalogue. The screen draws its own header.
 */
export function PhoneCatalogueBody({
  optionsOpen,
  onOptionsOpenChange,
  sendBarStyle,
  noSalePrice = false,
  customerPhone,
  onShared,
}: {
  optionsOpen: boolean;
  onOptionsOpenChange: (open: boolean) => void;
  /** Where the PDF / WhatsApp bar sticks: bottom and padding for the phone's nav or gesture bar. */
  sendBarStyle: CSSProperties;
  /** Field Sales: the sale price is never offered or printed, only MRP or no price. */
  noSalePrice?: boolean;
  /** Leads app: the customer's number, already filled in. */
  customerPhone?: string;
  onShared?: (products: number) => void;
}) {
  const c = useProductCatalogue({ noSalePrice, customerPhone, onShared });
  const priceModes = noSalePrice ? PRICE_MODES.filter((m) => m.key === "mrp" || m.key === "none") : PRICE_MODES;
  const [photo, setPhoto] = useState<{ url: string; name: string } | null>(null);
  const [previewFiles, setPreviewFiles] = useState<File[] | null>(null);

  // Department (Gents / Ladies / Kids …) is the product's Style field; a shop that renamed that
  // field in Settings → Product sees its own name here.
  const styleField = useProductFieldSettings().style;
  const departmentLabel = styleField?.label && styleField.label !== "Style" ? styleField.label : "Department";
  const departmentNames = styleField?.enabled === false ? [] : c.options?.departments ?? [];

  const multiTrigger = "h-11 rounded-xl border-slate-300 text-sm font-medium text-slate-800";
  const openPreview = async () => {
    const files = await c.preview();
    if (files) setPreviewFiles(files);
  };

  return (
    <>
      {/* Filters */}
      <div className="space-y-2 border-b border-slate-200 bg-white px-3 py-2.5">
        <CatalogueProductSearch
          search={c.search}
          onSearch={c.setSearch}
          options={c.pickOptions}
          loading={c.pickOptionsLoading}
          picked={c.picked}
          onToggle={c.togglePick}
          inputId="fs-catalogue-search"
          inputTestId="fs-catalogue-search"
          inputClassName="no-uppercase h-11 rounded-xl border-slate-300 pl-8 pr-9 text-[15px]"
          placeholder="Search product, brand, style"
        />
        <div className="grid grid-cols-2 gap-2">
          <CatalogueMultiSelect
            values={c.brands}
            onChange={c.setBrands}
            options={c.options?.brands ?? []}
            allLabel="All brands"
            noun="brands"
            testId="fs-catalogue-brand"
            triggerClassName={multiTrigger}
          />
          <CatalogueMultiSelect
            values={c.categories}
            onChange={c.setCategories}
            options={c.options?.categories ?? []}
            allLabel="All categories"
            noun="categories"
            testId="fs-catalogue-category"
            triggerClassName={multiTrigger}
          />
          <CatalogueMultiSelect
            values={c.sizeGroups}
            onChange={c.setSizeGroups}
            options={c.sizeGroupNames}
            allLabel="All size groups"
            noun="size groups"
            testId="fs-catalogue-size-group"
            triggerClassName={multiTrigger}
          />
          <select
            value={c.sort}
            onChange={(e) => c.setSort(e.target.value as CatalogueSort)}
            aria-label="Sort"
            className="h-11 min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800"
            data-testid="fs-catalogue-sort"
          >
            {CATALOGUE_SORTS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        {c.picked.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" data-testid="fs-catalogue-picked">
            <span className="text-[13px] font-semibold text-slate-700">Ticked ({c.picked.length})</span>
            {c.picked.map((name) => (
              <span key={name} className="inline-flex max-w-full items-center gap-1 rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-800 ring-1 ring-orange-200">
                <span className="truncate">{name}</span>
                <button type="button" aria-label={`Remove ${name}`} onClick={() => c.togglePick(name)} className="rounded-full">
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={c.clearPicked}
              className="rounded-full px-2.5 py-1 text-xs font-semibold text-slate-500 active:bg-slate-100"
              data-testid="fs-catalogue-picked-clear"
            >
              Clear ticks
            </button>
          </div>
        )}
        {departmentNames.length > 0 && (
          <div className="-mx-3 flex items-center gap-1.5 overflow-x-auto px-3 pb-0.5" role="group" aria-label={departmentLabel} data-testid="fs-catalogue-department">
            <span className="shrink-0 text-[13px] font-semibold text-slate-600">{departmentLabel}</span>
            {[ALL_DEPARTMENTS, ...departmentNames].map((d) => {
              const all = d === ALL_DEPARTMENTS;
              const on = all ? c.departments.length === 0 : c.departments.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    c.setDepartments(all ? [] : on ? c.departments.filter((x) => x !== d) : [...c.departments, d])
                  }
                  className={cn(
                    "h-9 shrink-0 rounded-full border px-3 text-[13px] font-semibold",
                    on ? "border-indigo-700 bg-indigo-700 text-white" : "border-slate-300 bg-white text-slate-700",
                  )}
                  data-testid={all ? "fs-catalogue-department-all" : "fs-catalogue-department-chip"}
                >
                  {all ? "All" : departmentChipLabel(d)}
                </button>
              );
            })}
          </div>
        )}
        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5" role="group" aria-label="Stock filter">
          {STOCK_CHIPS.map((f) => {
            const on = c.stockFilter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={on}
                onClick={() => c.setStockFilter(f.key)}
                className={cn(
                  "h-9 shrink-0 rounded-full border px-3 text-[13px] font-semibold",
                  on ? "border-orange-700 bg-orange-700 text-white" : "border-slate-300 bg-white text-slate-700",
                )}
                data-testid={`fs-catalogue-stock-${f.key}`}
              >
                {f.label}
                {c.stockCounts ? <span className="ml-1 tabular-nums opacity-80">{c.stockCounts[f.key]}</span> : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selection row */}
      <div className="flex items-center gap-2 px-3 pt-2.5 text-sm">
        <span className="font-semibold text-slate-800" data-testid="fs-catalogue-count">
          {c.isFetching && !c.data ? "Loading…" : `${c.selected.length} of ${c.items.length} selected`}
        </span>
        {c.items.length > 0 && (
          <span className="ml-auto flex gap-1">
            <button type="button" onClick={c.selectAll} className="rounded-full px-2.5 py-1 text-xs font-semibold text-orange-600 active:bg-orange-50">
              Select all
            </button>
            <button type="button" onClick={c.clearAll} className="rounded-full px-2.5 py-1 text-xs font-semibold text-slate-500 active:bg-slate-100">
              Clear
            </button>
          </span>
        )}
      </div>
      {c.partCount > 1 ? (
        <p className="px-3 pt-1 text-xs text-sky-700" data-testid="fs-catalogue-parts">
          Sent as {c.partCount} PDFs (up to {CATALOGUE_MAX_IN_PDF} products each).
        </p>
      ) : null}
      {c.data?.capped ? (
        <p className="px-3 pt-1 text-xs text-amber-700">
          Showing the first {CATALOGUE_MAX_PRODUCTS} products — pick a brand or category to see the rest.
        </p>
      ) : null}

      {/* Products */}
      <div className="flex-1 px-3 pb-3 pt-2">
        {c.items.length === 0 && !c.isFetching ? (
          <p className="px-4 py-12 text-center text-sm text-slate-500" data-testid="fs-catalogue-empty">
            No products match.{" "}
            {c.onlyWithPhoto ? "Turn off “Only with photo” in Options." : c.stockFilter !== "all" ? "Try the “All” button." : ""}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2.5" data-testid="fs-catalogue-grid">
            {c.items.map((item) => {
              const on = !c.deselected.has(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => c.toggle(item.id)}
                  aria-pressed={on}
                  className={cn(
                    "relative overflow-hidden rounded-2xl border bg-white p-2 text-left shadow-sm outline-none transition focus:outline-none focus-visible:outline-none",
                    on ? "border-orange-500 ring-2 ring-orange-500" : "border-slate-200 opacity-50 ring-0 grayscale",
                  )}
                  data-testid="fs-catalogue-card"
                >
                  <span
                    className={cn(
                      "absolute left-3 top-3 z-10 flex h-6 w-6 items-center justify-center rounded-full border-2 shadow-sm",
                      on ? "border-orange-700 bg-orange-700 text-white" : "border-white bg-white/90 text-transparent",
                    )}
                    aria-hidden
                  >
                    <Check className="h-4 w-4" strokeWidth={3} />
                  </span>
                  <span
                    className={cn(
                      "absolute right-3 top-3 z-10 rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums shadow-sm",
                      STOCK_BADGE[catalogueStockStatus(item.stock)],
                    )}
                  >
                    {item.stock > 0 ? `Stock ${item.stock}` : "Out"}
                  </span>
                  <span className="relative flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-slate-100">
                    {item.imageUrl ? (
                      <>
                        <img {...thumbImgProps(item.imageUrl)} alt={item.name} loading="lazy" className="h-full w-full object-contain" />
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPhoto({ url: item.imageUrl!, name: item.name });
                          }}
                          className="absolute bottom-1.5 right-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white active:bg-black/60"
                          aria-label={`View photo of ${item.name}`}
                          data-testid="fs-catalogue-zoom"
                        >
                          <ZoomIn className="h-4 w-4" />
                        </span>
                      </>
                    ) : (
                      <ProductThumb url={null} size={48} />
                    )}
                  </span>
                  <span className="mt-1.5 block truncate text-[13px] font-bold leading-tight text-slate-900">{item.name}</span>
                  <span className="block truncate text-[11px] leading-tight text-slate-500">
                    {[item.brand, item.colors.slice(0, 2).join("/")].filter(Boolean).join(" · ")}
                  </span>
                  {c.showSizes && item.sizes.length > 0 && (
                    <span className="block truncate text-[11px] leading-tight text-slate-600">
                      {c.showStock ? item.sizeStock.map((s) => `${s.size}(${s.qty})`).join(" ") : item.sizes.join(", ")}
                    </span>
                  )}
                  <span className="mt-0.5 block truncate text-[13px] font-bold text-orange-700">
                    {cataloguePriceLine(item, c.priceMode, { noSale: noSalePrice })}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Send bar */}
      <div
        className="sticky z-20 flex gap-2 border-t border-slate-200 bg-white px-3 pt-2.5 shadow-[0_-4px_12px_rgba(15,23,42,0.06)]"
        style={sendBarStyle}
      >
        <button
          type="button"
          onClick={() => void c.download()}
          disabled={!!c.busy || c.selected.length === 0}
          className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white text-[15px] font-semibold text-slate-800 active:bg-slate-50 disabled:opacity-50"
          data-testid="fs-catalogue-download"
        >
          {c.busy === "download" ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />}
          PDF
        </button>
        {!isNativeApp() && (
          <button
            type="button"
            onClick={() => void openPreview()}
            disabled={!!c.busy || c.selected.length === 0}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-800 active:bg-slate-50 disabled:opacity-50"
            aria-label="Preview PDF"
            data-testid="fs-catalogue-preview-open"
          >
            {c.busy === "preview" ? <Loader2 className="h-5 w-5 animate-spin" /> : <Eye className="h-5 w-5" />}
          </button>
        )}
        <button
          type="button"
          onClick={() => void c.share()}
          disabled={!!c.busy || c.selected.length === 0}
          className="flex h-12 flex-[1.6] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-green-600 text-[15px] font-bold max-[380px]:text-[13.5px] text-white shadow-md shadow-green-600/25 active:bg-green-700 disabled:opacity-50"
          data-testid="fs-catalogue-share"
        >
          {c.busy === "share" ? <Loader2 className="h-5 w-5 animate-spin" /> : <MessageCircle className="h-5 w-5" />}
          Send on WhatsApp
        </button>
      </div>

      <FieldSheet open={optionsOpen} onOpenChange={onOptionsOpenChange} title="Catalogue options" testId="fs-catalogue-options-sheet">
        <div className="space-y-4 px-4 pb-4">
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-slate-700">Price on catalogue</p>
            <div className="grid grid-cols-2 gap-1.5">
              {priceModes.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  aria-pressed={c.priceMode === m.key}
                  onClick={() => c.setPriceMode(m.key)}
                  className={cn(
                    "h-10 rounded-xl border text-sm font-semibold",
                    c.priceMode === m.key ? "border-orange-500 bg-orange-50 text-orange-700" : "border-slate-300 text-slate-700",
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-slate-700">Photos on each PDF page</p>
            <div className="grid grid-cols-2 gap-1.5">
              {PDF_LAYOUTS.map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={c.layout === l}
                  onClick={() => c.setLayout(l)}
                  className={cn(
                    "h-10 rounded-xl border text-sm font-semibold",
                    c.layout === l ? "border-orange-500 bg-orange-50 text-orange-700" : "border-slate-300 text-slate-700",
                  )}
                  data-testid={`fs-catalogue-layout-${l}`}
                >
                  {CATALOGUE_LAYOUTS[l].label}
                </button>
              ))}
            </div>
          </div>
          {(
            [
              ["Only with photo", c.onlyWithPhoto, c.setOnlyWithPhoto, "fs-catalogue-with-photo"],
              ["Show sizes", c.showSizes, c.setShowSizes, "fs-catalogue-sizes"],
              ["Size-wise stock qty in PDF", c.showStock, c.setShowStock, "fs-catalogue-size-stock"],
            ] as Array<[string, boolean, (v: boolean) => void, string]>
          ).map(([label, value, set, id]) => (
            <label key={id} className="flex items-center justify-between gap-3 text-[15px] font-medium text-slate-800">
              {label}
              <Switch id={id} checked={value} onCheckedChange={set} />
            </label>
          ))}
          <div className="space-y-1.5">
            <label htmlFor="fs-catalogue-title" className="text-sm font-semibold text-slate-700">Title on the PDF</label>
            <input
              id="fs-catalogue-title"
              value={c.title}
              onChange={(e) => c.setTitle(e.target.value)}
              className="no-uppercase h-11 w-full rounded-xl border border-slate-300 px-3 text-[15px]"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="fs-catalogue-phone" className="text-sm font-semibold text-slate-700">Customer WhatsApp no. (optional)</label>
            <input
              id="fs-catalogue-phone"
              value={c.phone}
              onChange={(e) => c.setPhone(e.target.value)}
              inputMode="tel"
              placeholder="Used when the phone cannot attach the PDF directly"
              className="h-11 w-full rounded-xl border border-slate-300 px-3 text-[15px]"
            />
          </div>
          <button
            type="button"
            onClick={() => onOptionsOpenChange(false)}
            className="h-12 w-full rounded-xl bg-orange-700 text-[15px] font-bold text-white active:bg-orange-800"
          >
            Done
          </button>
        </div>
      </FieldSheet>

      <ProductPhotoViewer url={photo?.url} name={photo?.name} onClose={() => setPhoto(null)} />
      <CataloguePreviewDialog
        files={previewFiles}
        onClose={() => setPreviewFiles(null)}
        onDownload={() => void c.download()}
        onSend={() => void c.share()}
        busy={c.busy}
      />
    </>
  );
}
