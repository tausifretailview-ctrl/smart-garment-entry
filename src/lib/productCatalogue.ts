/**
 * Product Catalogue: products with photo, sizes in stock and price, as an A4 PDF to send a customer
 * (WhatsApp / share / download). Pure helpers + the PDF writer; the page is ProductCatalogue.tsx.
 */
import { format } from "date-fns";
import { sizeMatrixKey, sortSizes } from "@/utils/sizeSort";
import { fitImageInBox, isUsableImageUrl, loadImagesForPdf, type PdfImage } from "@/lib/productImages";

export type CatalogueProduct = {
  id: string;
  product_name: string;
  brand?: string | null;
  category?: string | null;
  style?: string | null;
  color?: string | null;
  image_url?: string | null;
  default_sale_price?: number | null;
};

export type CatalogueVariant = {
  product_id: string;
  size?: string | null;
  color?: string | null;
  stock_qty?: number | null;
  sale_price?: number | null;
  mrp?: number | null;
};

export type CatalogueItem = {
  /** The article's first product. */
  id: string;
  /** Every product of the article (the same name, brand and colour at other prices). */
  productIds: string[];
  name: string;
  brand: string;
  category: string;
  style: string;
  imageUrl: string | null;
  /** Sizes with stock (every size when the stock filter is All or Out of stock), garment order. */
  sizes: string[];
  /** Quantity in hand per size, same order as `sizes`. */
  sizeStock: Array<{ size: string; qty: number }>;
  colors: string[];
  stock: number;
  salePrice: { min: number; max: number } | null;
  mrp: { min: number; max: number } | null;
};

export type CataloguePriceMode = "sale" | "mrp" | "both" | "none";

/** Stock filter buttons: in stock (default), low stock, out of stock, or everything. */
export type CatalogueStockFilter = "in" | "low" | "out" | "all";
/** A product with this many pieces or fewer (but some) counts as low stock. */
export const CATALOGUE_LOW_STOCK = 5;

export function catalogueStockStatus(stock: number): Exclude<CatalogueStockFilter, "all"> {
  if (stock <= 0) return "out";
  return stock <= CATALOGUE_LOW_STOCK ? "low" : "in";
}

/** Does a product with `stock` pieces pass the filter? "In stock" includes low stock. */
export function passesCatalogueStockFilter(stock: number, filter: CatalogueStockFilter): boolean {
  if (filter === "all") return true;
  if (filter === "out") return stock <= 0;
  if (filter === "low") return catalogueStockStatus(stock) === "low";
  return stock > 0;
}

const range = (values: number[]) => {
  const v = values.filter((n) => Number.isFinite(n) && n > 0);
  return v.length ? { min: Math.min(...v), max: Math.max(...v) } : null;
};

export type CatalogueBuildOptions = {
  /** Stock filter; `onlyInStock` is the older on/off form (true = "in", false = "all"). */
  stock?: CatalogueStockFilter;
  onlyInStock?: boolean;
  onlyWithPhoto: boolean;
  images?: ReadonlyMap<string, string>;
};

/**
 * One card per article: the same product saved again at another MRP / price (a new purchase
 * lot) is one card with all its sizes, not a card per price (Jindal Trading, Dec 2026: "959"
 * RED CHIEF TAN showed three times, sizes 7 / 6-11 / 5,11). Same name, brand and colour.
 */
export function catalogueArticleKey(p: Pick<CatalogueProduct, "product_name" | "brand" | "color">): string {
  const norm = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim().toUpperCase();
  return [norm(p.product_name), norm(p.brand), norm(p.color)].join("|");
}

export function buildCatalogueItems(
  products: CatalogueProduct[],
  variants: CatalogueVariant[],
  opts: CatalogueBuildOptions,
): CatalogueItem[] {
  const filter: CatalogueStockFilter = opts.stock ?? (opts.onlyInStock ? "in" : "all");
  const byProduct = new Map<string, CatalogueVariant[]>();
  for (const v of variants) {
    const list = byProduct.get(v.product_id) ?? [];
    list.push(v);
    byProduct.set(v.product_id, list);
  }
  // Articles in the order their first product comes.
  const groups = new Map<string, CatalogueProduct[]>();
  for (const p of products) {
    const key = catalogueArticleKey(p);
    const list = groups.get(key) ?? [];
    list.push(p);
    groups.set(key, list);
  }
  const photoOf = (p: CatalogueProduct) => (isUsableImageUrl(p.image_url) ? p.image_url : opts.images?.get(p.id)) || null;
  const items: CatalogueItem[] = [];
  for (const group of groups.values()) {
    const first = group[0];
    // The article's photo: the first of its products that has one.
    const imageUrl = group.map(photoOf).find(Boolean) ?? null;
    if (opts.onlyWithPhoto && !imageUrl) continue;
    const all = group.flatMap((p) => byProduct.get(p.id) ?? []);
    const inStock = all.filter((v) => (Number(v.stock_qty) || 0) > 0);
    const stock = inStock.reduce((sum, v) => sum + (Number(v.stock_qty) || 0), 0);
    if (!passesCatalogueStockFilter(stock, filter)) continue;
    // In stock / low stock: only the sizes the shop can sell. All / out of stock: every size.
    const shown = filter === "in" || filter === "low" ? inStock : all;
    const qtyBySize = new Map<string, number>();
    for (const v of shown) {
      const size = sizeMatrixKey(v.size);
      if (!size || size === "—") continue;
      qtyBySize.set(size, (qtyBySize.get(size) ?? 0) + Math.max(0, Number(v.stock_qty) || 0));
    }
    const sizes = sortSizes([...qtyBySize.keys()]);
    const colors = [...new Set(shown.map((v) => (v.color || "").trim()).filter(Boolean))];
    if (colors.length === 0 && first.color?.trim()) colors.push(first.color.trim());
    const pick = (f: (p: CatalogueProduct) => string | null | undefined) => (group.map(f).find((v) => (v || "").trim()) || "").trim();
    items.push({
      id: first.id,
      productIds: group.map((p) => p.id),
      name: first.product_name,
      brand: pick((p) => p.brand),
      category: pick((p) => p.category),
      style: pick((p) => p.style),
      imageUrl,
      sizes,
      sizeStock: sizes.map((size) => ({ size, qty: qtyBySize.get(size) ?? 0 })),
      colors,
      stock,
      salePrice: range(shown.map((v) => Number(v.sale_price))) ?? range(group.map((p) => Number(p.default_sale_price))),
      mrp: range(shown.map((v) => Number(v.mrp))),
    });
  }
  return items;
}

/** How many of the loaded products fall under each stock filter button. */
export function catalogueStockCounts(
  products: CatalogueProduct[],
  variants: CatalogueVariant[],
  opts: Pick<CatalogueBuildOptions, "onlyWithPhoto" | "images">,
): Record<CatalogueStockFilter, number> {
  const counts: Record<CatalogueStockFilter, number> = { in: 0, low: 0, out: 0, all: 0 };
  for (const item of buildCatalogueItems(products, variants, { ...opts, stock: "all" })) {
    counts.all += 1;
    if (item.stock > 0) counts.in += 1;
    if (catalogueStockStatus(item.stock) === "low") counts.low += 1;
    if (item.stock <= 0) counts.out += 1;
  }
  return counts;
}

const rupees = (r: { min: number; max: number } | null) =>
  !r ? "" : r.min === r.max ? `Rs.${Math.round(r.min).toLocaleString("en-IN")}` : `Rs.${Math.round(r.min).toLocaleString("en-IN")} - ${Math.round(r.max).toLocaleString("en-IN")}`;

/**
 * The price line printed on a card for the chosen mode ("" = none). With `noSale` (Field Sales
 * catalogue, Dec 2026: "no sale price require") the sale price is never shown, not even when an
 * article has no MRP: only "MRP Rs.…" or nothing.
 */
export function cataloguePriceLine(item: CatalogueItem, mode: CataloguePriceMode, opts?: { noSale?: boolean }): string {
  if (mode === "none") return "";
  const sale = rupees(item.salePrice);
  const mrp = rupees(item.mrp);
  if (opts?.noSale) return mrp ? `MRP ${mrp}` : "";
  if (mode === "sale") return sale;
  if (mode === "mrp") return mrp ? `MRP ${mrp}` : sale;
  if (sale && mrp && sale !== mrp) return `${sale}  (MRP ${mrp})`;
  return sale || (mrp ? `MRP ${mrp}` : "");
}

export type CatalogueShop = {
  name: string;
  phone?: string;
  address?: string;
  logoUrl?: string | null;
};

/** 3 × 3 cards per A4 page. */
/**
 * Split a big selection into catalogue parts of at most `max` articles, evenly
 * (814 at 240 → 204, 204, 203, 203), so a phone makes one modest PDF at a time.
 */
export function splitCatalogueParts<T>(items: T[], max: number): T[][] {
  if (items.length === 0) return [];
  const parts = Math.ceil(items.length / Math.max(1, max));
  const out: T[][] = [];
  let from = 0;
  for (let i = 0; i < parts; i++) {
    const size = Math.ceil((items.length - from) / (parts - i));
    out.push(items.slice(from, from + size));
    from += size;
  }
  return out;
}

/** Brand names shown in a catalogue file name before it falls back to the shop name. */
export const CATALOGUE_FILE_MAX_BRANDS = 3;

/**
 * The catalogue PDF's file name: the brand, a dash and the date, e.g. "JTC - 09-12-2026.pdf".
 * Brands are the ones ticked, else the brands of the products in the PDF. Up to
 * CATALOGUE_FILE_MAX_BRANDS are named ("JTC, Lux - …"); more ticked → "JTC, Lux, Aura +2 - …";
 * more than that and none ticked, or no brand at all → "<Shop> Catalogue - …".
 * Several PDFs add "(Part 1 of 3)". Characters Windows / Android refuse in a name are dropped.
 */
export function catalogueFileName(opts: {
  tickedBrands: string[];
  itemBrands: string[];
  shopName: string;
  date?: Date;
  part?: { index: number; count: number };
}): string {
  const unique = (list: string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of list) {
      const b = String(raw ?? "").trim();
      if (b && !seen.has(b.toLowerCase())) {
        seen.add(b.toLowerCase());
        out.push(b);
      }
    }
    return out;
  };
  const ticked = unique(opts.tickedBrands);
  const fromItems = unique(opts.itemBrands);
  const shopLabel = `${String(opts.shopName ?? "").trim() || "Product"} Catalogue`;
  let label: string;
  if (ticked.length > 0) {
    label =
      ticked.length > CATALOGUE_FILE_MAX_BRANDS
        ? `${ticked.slice(0, CATALOGUE_FILE_MAX_BRANDS).join(", ")} +${ticked.length - CATALOGUE_FILE_MAX_BRANDS}`
        : ticked.join(", ");
  } else if (fromItems.length > 0 && fromItems.length <= CATALOGUE_FILE_MAX_BRANDS) {
    label = fromItems.join(", ");
  } else {
    label = shopLabel;
  }
  const clean = (s: string) =>
    s
      .split("")
      .map((ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? " " : ch))
      .join("")
      .replace(/\s+/g, " ")
      .trim();
  label = clean(label).slice(0, 80).trim() || "Catalogue";
  const part = opts.part && opts.part.count > 1 ? ` (Part ${opts.part.index + 1} of ${opts.part.count})` : "";
  return `${label} - ${format(opts.date ?? new Date(), "dd-MM-yyyy")}${part}.pdf`;
}

/**
 * Department choices (Gents / Ladies / Kids …) from the products' Style field: one choice per
 * name whatever its case or spaces ("GENTS", "Gents ", "gents" are one GENTS), with the stored
 * spellings it stands for, so a filter on it finds every product.
 */
export function catalogueDepartmentValues(styles: ReadonlyArray<string | null | undefined>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const raw of styles) {
    if (raw == null) continue;
    const name = raw.trim().replace(/\s+/g, " ").toUpperCase();
    if (!name) continue;
    const list = (out[name] ??= []);
    if (!list.includes(raw)) list.push(raw);
  }
  return out;
}

/**
 * The search list under the catalogue's search box: one line per product name (the same article
 * saved at several prices is one line), with its brand / category and whether any row has a photo.
 */
export function catalogueSearchOptions(
  rows: ReadonlyArray<{ product_name?: string | null; brand?: string | null; category?: string | null; image_url?: string | null }>,
  max: number,
): Array<{ name: string; brand: string; category: string; hasPhoto: boolean }> {
  const byName = new Map<string, { name: string; brand: string; category: string; hasPhoto: boolean }>();
  for (const r of rows) {
    const name = (r.product_name || "").trim();
    if (!name) continue;
    const cur = byName.get(name);
    const photo = !!(r.image_url || "").trim();
    if (cur) {
      cur.hasPhoto ||= photo;
      if (!cur.brand) cur.brand = (r.brand || "").trim();
      if (!cur.category) cur.category = (r.category || "").trim();
    } else {
      if (byName.size >= max) continue;
      byName.set(name, { name, brand: (r.brand || "").trim(), category: (r.category || "").trim(), hasPhoto: photo });
    }
  }
  return [...byName.values()];
}

/** Order of the cards and of the PDF: name A→Z (default) / Z→A, or price low→high / high→low. */
export type CatalogueSort = "name-asc" | "name-desc" | "price-asc" | "price-desc";

export const CATALOGUE_SORTS: Array<{ key: CatalogueSort; label: string }> = [
  { key: "name-asc", label: "Name A → Z" },
  { key: "name-desc", label: "Name Z → A" },
  { key: "price-asc", label: "Price low → high" },
  { key: "price-desc", label: "Price high → low" },
];

const byName = (a: CatalogueItem, b: CatalogueItem) =>
  a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" });

/**
 * The price an article sorts by: its lowest sale price, else its lowest MRP (with `byMrp`, the
 * MRP first, for a catalogue that shows MRP); none sorts last.
 */
function sortPrice(i: CatalogueItem, byMrp = false): number | null {
  const p = byMrp ? i.mrp?.min || i.salePrice?.min : i.salePrice?.min || i.mrp?.min;
  return p && p > 0 ? p : null;
}

/** A sorted copy (ties by name A→Z). Articles without a price go last either way. */
export function sortCatalogueItems(items: CatalogueItem[], sort: CatalogueSort, byMrp = false): CatalogueItem[] {
  const out = [...items];
  if (sort === "name-asc") return out.sort(byName);
  if (sort === "name-desc") return out.sort((a, b) => byName(b, a));
  const dir = sort === "price-asc" ? 1 : -1;
  return out.sort((a, b) => {
    const pa = sortPrice(a, byMrp);
    const pb = sortPrice(b, byMrp);
    if (pa == null || pb == null) return pa == null && pb == null ? byName(a, b) : pa == null ? 1 : -1;
    return pa === pb ? byName(a, b) : (pa - pb) * dir;
  });
}

export const CATALOGUE_COLS = 3;
export const CATALOGUE_ROWS = 3;

/** Photos per A4 page: 9 (3 × 3, the default) or 4 big photos (2 × 2). */
export type CatalogueLayout = "3x3" | "2x2";

/** Grid, text size (scale) and photo resolution of each layout. */
export const CATALOGUE_LAYOUTS: Record<CatalogueLayout, { cols: number; rows: number; scale: number; photoPx: number; label: string }> = {
  "3x3": { cols: CATALOGUE_COLS, rows: CATALOGUE_ROWS, scale: 1, photoPx: 520, label: "9 per page" },
  "2x2": { cols: 2, rows: 2, scale: 1.35, photoPx: 820, label: "4 big photos" },
};

export function catalogueLayoutGrid(layout: CatalogueLayout | undefined) {
  return CATALOGUE_LAYOUTS[layout === "2x2" ? "2x2" : "3x3"];
}

/** Writes the catalogue and returns it as a Blob (the page downloads or shares it). */
export async function buildProductCataloguePdf(
  items: CatalogueItem[],
  opts: {
    shop: CatalogueShop;
    title?: string;
    priceMode: CataloguePriceMode;
    /** Never print the sale price (Field Sales catalogue). */
    noSale?: boolean;
    showStock?: boolean;
    showSizes?: boolean;
    layout?: CatalogueLayout;
  },
): Promise<Blob> {
  const { default: jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const m = 10;
  const headerH = 20;
  const footerH = 8;
  const gap = 4;
  const grid = catalogueLayoutGrid(opts.layout);
  const k = grid.scale;
  const cardW = (W - m * 2 - gap * (grid.cols - 1)) / grid.cols;
  const cardH = (H - m * 2 - headerH - footerH - gap * (grid.rows - 1)) / grid.rows;
  const photoH = cardH - 22 * k;

  const images = await loadImagesForPdf(items.map((i) => i.imageUrl || ""), grid.photoPx);
  const logo: PdfImage | undefined = opts.shop.logoUrl
    ? (await loadImagesForPdf([opts.shop.logoUrl], 240)).get(opts.shop.logoUrl)
    : undefined;
  const perPage = grid.cols * grid.rows;
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const title = opts.title?.trim() || "Product Catalogue";

  const header = () => {
    let x = m;
    if (logo) {
      const box = fitImageInBox(logo, m, m, 16, 16);
      doc.addImage(logo.dataUrl, "JPEG", box.x, box.y, box.w, box.h);
      x = m + 19;
    }
    doc.setTextColor(17, 24, 39);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.text(opts.shop.name || "", x, m + 6);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(75, 85, 99);
    const sub = [opts.shop.address, opts.shop.phone ? `Ph: ${opts.shop.phone}` : ""].filter(Boolean).join("   ·   ");
    if (sub) doc.text((doc.splitTextToSize(sub, W - x - m - 50) as string[]).slice(0, 2), x, m + 11);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(15, 61, 62);
    doc.text(title, W - m, m + 6, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(107, 114, 128);
    doc.text(format(new Date(), "dd MMM yyyy"), W - m, m + 11, { align: "right" });
    doc.setDrawColor(15, 61, 62);
    doc.setLineWidth(0.6);
    doc.line(m, m + headerH - 3, W - m, m + headerH - 3);
    doc.setLineWidth(0.2);
  };

  for (let page = 0; page < pages; page++) {
    if (page > 0) doc.addPage();
    header();
    const slice = items.slice(page * perPage, page * perPage + perPage);
    slice.forEach((item, i) => {
      const col = i % grid.cols;
      const row = Math.floor(i / grid.cols);
      const x = m + col * (cardW + gap);
      const y = m + headerH + row * (cardH + gap);
      doc.setDrawColor(209, 213, 219);
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(x, y, cardW, cardH, 2, 2, "FD");
      const img = item.imageUrl ? images.get(item.imageUrl) : undefined;
      if (img) {
        const box = fitImageInBox(img, x + 1.5, y + 1.5, cardW - 3, photoH - 1.5);
        doc.addImage(img.dataUrl, "JPEG", box.x, box.y, box.w, box.h);
      } else {
        doc.setFillColor(243, 244, 246);
        doc.rect(x + 1.5, y + 1.5, cardW - 3, photoH - 1.5, "F");
        doc.setFontSize(8 * k);
        doc.setTextColor(156, 163, 175);
        doc.text("No photo", x + cardW / 2, y + photoH / 2, { align: "center" });
      }
      let ty = y + photoH + 4.5 * k;
      doc.setTextColor(17, 24, 39);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5 * k);
      doc.text((doc.splitTextToSize(item.name, cardW - 4) as string[])[0], x + 2, ty);
      ty += 4.2 * k;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5 * k);
      doc.setTextColor(75, 85, 99);
      const meta = [item.brand, item.category, item.colors.slice(0, 3).join("/")].filter(Boolean).join(" · ");
      if (meta) doc.text((doc.splitTextToSize(meta, cardW - 4) as string[])[0], x + 2, ty);
      ty += 4 * k;
      if (opts.showSizes !== false && item.sizes.length) {
        doc.setTextColor(31, 41, 55);
        doc.text((doc.splitTextToSize(`Sizes: ${item.sizes.join(", ")}`, cardW - 4) as string[])[0], x + 2, ty);
      }
      ty += 4.6 * k;
      const price = cataloguePriceLine(item, opts.priceMode, { noSale: opts.noSale });
      if (price) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5 * k);
        doc.setTextColor(15, 61, 62);
        doc.text(price, x + 2, ty);
      }
      if (opts.showStock) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5 * k);
        doc.setTextColor(107, 114, 128);
        doc.text(`Stock ${item.stock}`, x + cardW - 2, ty, { align: "right" });
      }
    });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(107, 114, 128);
    doc.text(`${opts.shop.name || ""}${opts.shop.phone ? `  ·  ${opts.shop.phone}` : ""}`, m, H - m + 2);
    doc.text(`Page ${page + 1} of ${pages}`, W - m, H - m + 2, { align: "right" });
  }
  return doc.output("blob");
}
