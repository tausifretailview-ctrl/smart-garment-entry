import { thumbImgProps } from "@/lib/photoThumbs";
import { useState } from "react";
import { BookImage, Download, Eye, Loader2, MessageCircle, Share2, X } from "lucide-react";
import { BackToDashboard } from "@/components/BackToDashboard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ProductThumb } from "@/components/ProductThumb";
import { CatalogueMultiSelect } from "@/components/catalogue/CatalogueMultiSelect";
import { CataloguePreviewDialog } from "@/components/catalogue/CataloguePreviewDialog";
import { CatalogueProductSearch } from "@/components/catalogue/CatalogueProductSearch";
import { isNativeApp } from "@/lib/nativeFiles";
import {
  cataloguePriceLine,
  catalogueStockStatus,
  CATALOGUE_LAYOUTS,
  CATALOGUE_LOW_STOCK,
  type CatalogueLayout,
  type CatalogueStockFilter,
  type CataloguePriceMode,
  type CatalogueSort,
  CATALOGUE_SORTS,
} from "@/lib/productCatalogue";
import { CATALOGUE_MAX_IN_PDF, CATALOGUE_MAX_PRODUCTS as MAX_PRODUCTS, useProductCatalogue } from "@/hooks/useProductCatalogue";

const PDF_LAYOUTS: CatalogueLayout[] = ["3x3", "2x2"];

const STOCK_FILTERS: Array<{ key: CatalogueStockFilter; label: string; hint: string }> = [
  { key: "in", label: "In stock", hint: "Quantity more than 0" },
  { key: "low", label: "Low stock", hint: `${CATALOGUE_LOW_STOCK} pieces or fewer` },
  { key: "out", label: "Out of stock", hint: "Quantity 0" },
  { key: "all", label: "All", hint: "Every product" },
];

const STOCK_BADGE = {
  in: "bg-emerald-100 text-emerald-800",
  low: "bg-amber-100 text-amber-800",
  out: "bg-red-100 text-red-700",
} as const;

/**
 * Product Catalogue — pick products (brand / category / search, stock filter, with photo) and send
 * the customer an A4 PDF with photo, sizes in stock and price: WhatsApp / share / download.
 * Data and sending live in useProductCatalogue (also used by the Field Sales app).
 */
export default function ProductCatalogue() {
  const {
    search, setSearch, brands, setBrands, categories, setCategories, sizeGroups, setSizeGroups, sizeGroupNames, picked, togglePick, clearPicked,
    pickOptions, pickOptionsLoading, stockFilter, setStockFilter,
    onlyWithPhoto, setOnlyWithPhoto, showSizes, setShowSizes, showStock, setShowStock,
    sort, setSort, priceMode, setPriceMode, title, setTitle, layout, setLayout, phone, setPhone, deselected, toggle, selectAll, clearAll,
    busy, options, data, isFetching, items, selected, partCount, stockCounts, download, share, preview,
  } = useProductCatalogue();
  const [previewFiles, setPreviewFiles] = useState<File[] | null>(null);

  /** Preview the PDF in a window; the Android app's WebView cannot show a PDF, so it saves it. */
  const openPreview = async () => {
    if (isNativeApp()) {
      await download();
      return;
    }
    const files = await preview();
    if (files) setPreviewFiles(files);
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <BackToDashboard />
        <h1 className="flex items-center gap-2 text-xl font-bold text-teal-800">
          <BookImage className="h-5 w-5" />
          Product Catalogue
        </h1>
        <span className="text-sm text-muted-foreground">Send customers a PDF with photos, sizes and prices</span>
      </div>

      <Card className="grid grid-cols-1 gap-3 p-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="space-y-1">
          <Label htmlFor="catalogue-search">Search</Label>
          <CatalogueProductSearch
            search={search}
            onSearch={setSearch}
            options={pickOptions}
            loading={pickOptionsLoading}
            picked={picked}
            onToggle={togglePick}
          />
        </div>
        <div className="space-y-1">
          <Label>Brand</Label>
          <CatalogueMultiSelect
            values={brands}
            onChange={setBrands}
            options={options?.brands ?? []}
            allLabel="All brands"
            noun="brands"
            testId="catalogue-brand"
          />
        </div>
        <div className="space-y-1">
          <Label>Category</Label>
          <CatalogueMultiSelect
            values={categories}
            onChange={setCategories}
            options={options?.categories ?? []}
            allLabel="All categories"
            noun="categories"
            testId="catalogue-category"
          />
        </div>
        <div className="space-y-1">
          <Label>Size group</Label>
          <CatalogueMultiSelect
            values={sizeGroups}
            onChange={setSizeGroups}
            options={sizeGroupNames}
            allLabel="All size groups"
            noun="size groups"
            testId="catalogue-size-group"
          />
        </div>
        <div className="space-y-1">
          <Label>Sort</Label>
          <Select value={sort} onValueChange={(v) => setSort(v as CatalogueSort)}>
            <SelectTrigger data-testid="catalogue-sort"><SelectValue /></SelectTrigger>
            <SelectContent>
              {CATALOGUE_SORTS.map((o) => (
                <SelectItem key={o.key} value={o.key}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Price on catalogue</Label>
          <Select value={priceMode} onValueChange={(v) => setPriceMode(v as CataloguePriceMode)}>
            <SelectTrigger data-testid="catalogue-price"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="sale">Sale price</SelectItem>
              <SelectItem value="mrp">MRP</SelectItem>
              <SelectItem value="both">Sale price + MRP</SelectItem>
              <SelectItem value="none">No price</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-2 md:col-span-2 lg:col-span-3 xl:col-span-6">
          <span className="text-sm font-medium">Stock</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Stock filter">
            {STOCK_FILTERS.map((f) => {
              const on = stockFilter === f.key;
              return (
                <Button
                  key={f.key}
                  type="button"
                  size="sm"
                  variant={on ? "default" : "outline"}
                  aria-pressed={on}
                  title={f.hint}
                  onClick={() => setStockFilter(f.key)}
                  className={on ? "bg-teal-700 text-white hover:bg-teal-800" : ""}
                  data-testid={`catalogue-stock-${f.key}`}
                >
                  {f.label}
                  {stockCounts ? <span className="ml-1.5 tabular-nums opacity-80">{stockCounts[f.key]}</span> : null}
                </Button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 md:col-span-2 lg:col-span-3 xl:col-span-6">
          {[
            ["Only with photo", onlyWithPhoto, setOnlyWithPhoto, "catalogue-with-photo"],
            ["Show sizes", showSizes, setShowSizes, "catalogue-sizes"],
            ["Size-wise qty (and stock in PDF)", showStock, setShowStock, "catalogue-stock"],
          ].map(([label, value, set, id]) => (
            <label key={id as string} className="flex items-center gap-2 text-sm">
              <Switch id={id as string} checked={value as boolean} onCheckedChange={set as (v: boolean) => void} />
              {label as string}
            </label>
          ))}
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">PDF</span>
            <div className="flex gap-1" role="group" aria-label="Photos per page">
              {PDF_LAYOUTS.map((l) => {
                const on = layout === l;
                return (
                  <Button
                    key={l}
                    type="button"
                    size="sm"
                    variant={on ? "default" : "outline"}
                    aria-pressed={on}
                    title={l === "2x2" ? "2 × 2: four big photos on each A4 page" : "3 × 3: nine photos on each A4 page"}
                    onClick={() => setLayout(l)}
                    className={on ? "h-8 bg-teal-700 text-white hover:bg-teal-800" : "h-8"}
                    data-testid={`catalogue-layout-${l}`}
                  >
                    {CATALOGUE_LAYOUTS[l].label}
                  </Button>
                );
              })}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="catalogue-title" className="text-sm">Title</Label>
            <Input id="catalogue-title" value={title} onChange={(e) => setTitle(e.target.value)} className="h-8 w-48" />
          </div>
        </div>
        {picked.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 md:col-span-2 lg:col-span-3 xl:col-span-6" data-testid="catalogue-picked">
            <span className="text-sm font-medium">Ticked products ({picked.length})</span>
            {picked.map((name) => (
              <span key={name} className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800 ring-1 ring-teal-200">
                {name}
                <button type="button" aria-label={`Remove ${name}`} onClick={() => togglePick(name)} className="rounded-full hover:bg-teal-100">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <Button variant="ghost" size="sm" className="h-7" onClick={clearPicked} data-testid="catalogue-picked-clear">
              Clear ticks
            </Button>
            <span className="text-xs text-muted-foreground">Only these are shown; search, brand, category and size group apply again when cleared.</span>
          </div>
        )}
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold" data-testid="catalogue-count">
          {isFetching && !data ? "Loading…" : `${selected.length} of ${items.length} products selected`}
        </span>
        {partCount > 1 ? (
          <span className="text-xs text-sky-700" data-testid="catalogue-parts">
            Made as {partCount} PDFs (up to {CATALOGUE_MAX_IN_PDF} products each).
          </span>
        ) : null}
        {data?.capped ? (
          <span className="text-xs text-amber-700" data-testid="catalogue-capped">
            Showing the first {MAX_PRODUCTS} products — narrow by brand, category or search to see the rest.
          </span>
        ) : null}
        {items.length > 0 && (
          <>
            <Button variant="ghost" size="sm" onClick={selectAll}>Select all</Button>
            <Button variant="ghost" size="sm" onClick={clearAll}>Clear</Button>
          </>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Customer WhatsApp no. (optional)"
            className="h-9 w-56"
            inputMode="tel"
          />
          <Button variant="outline" onClick={() => void openPreview()} disabled={!!busy || selected.length === 0} data-testid="catalogue-preview-open">
            {busy === "preview" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Eye className="mr-1.5 h-4 w-4" />}
            Preview
          </Button>
          <Button variant="outline" onClick={() => void download()} disabled={!!busy || selected.length === 0} data-testid="catalogue-download">
            {busy === "download" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
            Download PDF
          </Button>
          <Button
            onClick={() => void share()}
            disabled={!!busy || selected.length === 0}
            className="bg-green-600 text-white hover:bg-green-700"
            data-testid="catalogue-share"
          >
            {busy === "share" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : typeof navigator !== "undefined" && "share" in navigator ? <Share2 className="mr-1.5 h-4 w-4" /> : <MessageCircle className="mr-1.5 h-4 w-4" />}
            Send to customer
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {items.length === 0 && !isFetching ? (
          <p className="py-10 text-center text-sm text-muted-foreground" data-testid="catalogue-empty">
            No products match.{" "}
            {onlyWithPhoto
              ? "Turn off “Only with photo” or add photos in Product Dashboard."
              : stockFilter !== "all"
                ? "Try the “All” stock button."
                : ""}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6" data-testid="catalogue-grid">
            {items.map((item) => {
              const on = !deselected.has(item.id);
              const price = cataloguePriceLine(item, priceMode);
              return (
                <Card
                  key={item.id}
                  className={`relative cursor-pointer overflow-hidden p-2 transition ${on ? "ring-2 ring-teal-600" : "opacity-60"}`}
                  onClick={() => toggle(item.id)}
                  data-testid="catalogue-card"
                >
                  <Checkbox checked={on} className="absolute left-3 top-3 z-10 bg-white" aria-label={`Include ${item.name}`} />
                  {/* Stock in hand, on the photo corner: always on screen, in the PDF only when switched on. */}
                  <span
                    className={`absolute right-3 top-3 z-10 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums shadow-sm ${STOCK_BADGE[catalogueStockStatus(item.stock)]}`}
                    data-testid="catalogue-card-stock"
                  >
                    {item.stock > 0 ? `Stock ${item.stock}` : "Out of stock"}
                  </span>
                  <div className="flex aspect-square items-center justify-center overflow-hidden rounded-md bg-muted">
                    {item.imageUrl ? (
                      <img {...thumbImgProps(item.imageUrl)} alt={item.name} loading="lazy" className="h-full w-full object-contain" />
                    ) : (
                      <ProductThumb url={null} size={56} />
                    )}
                  </div>
                  <p className="mt-2 truncate text-sm font-bold">{item.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[item.brand, item.category, item.colors.slice(0, 3).join("/")].filter(Boolean).join(" · ")}
                  </p>
                  {showSizes && item.sizes.length > 0 && (
                    <p className="truncate text-xs" title={item.sizeStock.map((s) => `${s.size}: ${s.qty}`).join(", ")}>
                      Sizes:{" "}
                      {showStock ? item.sizeStock.map((s) => `${s.size} (${s.qty})`).join(", ") : item.sizes.join(", ")}
                    </p>
                  )}
                  <p className="mt-0.5 truncate text-sm font-bold text-teal-800">{price}</p>
                </Card>
              );
            })}
          </div>
        )}
      </div>
      <CataloguePreviewDialog
        files={previewFiles}
        onClose={() => setPreviewFiles(null)}
        onDownload={() => void download()}
        onSend={() => void share()}
        busy={busy}
      />
    </div>
  );
}
