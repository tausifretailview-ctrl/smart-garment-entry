/**
 * Pure helpers for the "Street" store theme. Everything on the page is built
 * from the shop's own catalogue (menus, sections, products): no fixed photos
 * or wording, so any shop can pick the theme.
 */
import type { PublicStorefrontMenu } from "@/lib/websiteTypes";
import { isNewArrivalSlug, type PublicStorefrontSection } from "@/lib/websiteSections";
import { ellaCartLineKey, type EllaCartLine } from "./ellaCart";
import type { EllaSortKey, EllaStorefrontProduct } from "./ellaProduct";
import { ellaSizeSortKey } from "./ellaVariants";

export type StreetNavItem = {
  id: string;
  label: string;
  /** Section slugs / category names this link shows. Empty = every product. */
  chips: string[];
  sort: EllaSortKey;
  children: StreetNavItem[];
};

function key(value: string | null | undefined): string {
  return String(value || "").trim().toLowerCase();
}

export function streetMatchesChip(product: EllaStorefrontProduct, chip: string): boolean {
  const k = key(chip);
  if (!k || k === "all") return true;
  return key(product.sectionSlug) === k || key(product.sectionLabel) === k || key(product.sourceCategory) === k;
}

export function streetProductsFor(
  products: EllaStorefrontProduct[],
  item: Pick<StreetNavItem, "chips"> | null,
): EllaStorefrontProduct[] {
  if (!item || item.chips.length === 0) return products;
  return products.filter((p) => item.chips.some((chip) => streetMatchesChip(p, chip)));
}

function isHomeLabel(label: string): boolean {
  return /^(home|shop|all)$/i.test(label.trim());
}

function menuChip(menu: PublicStorefrontMenu, sections: PublicStorefrontSection[]): string {
  const filter = String(menu.category_filter || "").trim();
  if (filter) return filter;
  const label = key(menu.label);
  const section = sections.find((s) => key(s.label) === label || key(s.slug) === label);
  return section?.slug || menu.label.trim();
}

function menuToNav(menu: PublicStorefrontMenu, sections: PublicStorefrontSection[]): StreetNavItem {
  const children = (menu.children || [])
    .filter((child) => child.label.trim())
    .map((child) => menuToNav(child, sections));
  const hasOwnFilter = Boolean(String(menu.category_filter || "").trim());
  // A heading with children and no filter of its own shows everything under it.
  const chips =
    children.length > 0 && !hasOwnFilter
      ? [...new Set(children.flatMap((c) => c.chips))]
      : [menuChip(menu, sections)];
  return {
    id: menu.id,
    label: menu.label.trim(),
    chips,
    sort: /\bnew\b/i.test(menu.label) ? "newest" : "featured",
    children,
  };
}

/**
 * Header links: Website → Menus when the shop made any. Otherwise a default menu:
 * its sections first, then the ERP categories of the published products.
 */
export function buildStreetNav(
  menus: PublicStorefrontMenu[] | undefined,
  sections: PublicStorefrontSection[] | undefined,
  products: EllaStorefrontProduct[],
): StreetNavItem[] {
  const sectionList = sections || [];
  const roots = (menus || []).filter((m) => m.label.trim() && !isHomeLabel(m.label));
  if (roots.length > 0) return roots.map((m) => menuToNav(m, sectionList));

  const fromSections: StreetNavItem[] = [...sectionList]
    .sort((a, b) => a.display_order - b.display_order)
    .map((s) => ({
      id: `section:${s.slug}`,
      label: s.label,
      chips: [s.slug],
      sort: isNewArrivalSlug(s.slug) ? ("newest" as const) : ("featured" as const),
      children: [],
    }));
  const taken = new Set(fromSections.map((item) => key(item.label)));

  const counts = new Map<string, { label: string; count: number }>();
  for (const p of products) {
    const label = (p.sourceCategory || "").trim();
    if (!label) continue;
    const entry = counts.get(key(label)) || { label, count: 0 };
    entry.count += 1;
    counts.set(key(label), entry);
  }
  const fromCategories: StreetNavItem[] = [...counts.values()]
    .filter((c) => !taken.has(key(c.label)))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .map((c) => ({ id: `category:${key(c.label)}`, label: c.label, chips: [c.label], sort: "featured" as const, children: [] }));
  return [...fromSections, ...fromCategories].slice(0, 8);
}

export type StreetTile = { item: StreetNavItem; photo: string | null; count: number };

/** "Shop by category" tiles: one per header link that has products, with one of its photos. */
export function buildStreetTiles(nav: StreetNavItem[], products: EllaStorefrontProduct[], max = 6): StreetTile[] {
  const used = new Set<string>();
  const tiles: StreetTile[] = [];
  const flat = nav.flatMap((item) => (item.children.length > 0 ? item.children : [item]));
  for (const item of flat) {
    const list = streetProductsFor(products, item);
    if (list.length === 0) continue;
    const withPhoto = list.find((p) => p.images[0] && !used.has(p.images[0])) || list.find((p) => p.images[0]);
    const photo = withPhoto?.images[0] || null;
    if (photo) used.add(photo);
    tiles.push({ item, photo, count: list.length });
    if (tiles.length >= max) break;
  }
  return tiles;
}

export function isStreetNewProduct(product: EllaStorefrontProduct): boolean {
  return isNewArrivalSlug(product.sectionSlug);
}

export type StreetBannerSlide = {
  id: string;
  /** "image": a banner the shop uploaded. "sample": drawn from its products until it adds one. */
  kind: "image" | "sample";
  tone: "ink" | "sand" | "navy";
  /** Uploaded banner, or the photo a sample banner uses as its phone background. */
  image: string | null;
  /** Tall photo the shop uploaded for phones; null = phones show `image`. */
  mobileImage: string | null;
  /** Product photos a sample banner arranges beside its wording on wide screens. */
  photos: string[];
  kicker: string;
  title: string;
  sub: string;
  cta: string;
  /** Collection the banner opens; null opens all products. */
  target: StreetNavItem | null;
};

function flattenNav(nav: StreetNavItem[]): StreetNavItem[] {
  return nav.flatMap((item) => [item, ...flattenNav(item.children)]);
}

function takePhotos(list: EllaStorefrontProduct[], used: Set<string>, max: number): string[] {
  const fresh = list.map((p) => p.images[0]).filter((src): src is string => Boolean(src) && !used.has(src));
  const picked = (fresh.length > 0 ? fresh : list.map((p) => p.images[0]).filter(Boolean)).slice(0, max);
  picked.forEach((src) => used.add(src));
  return picked;
}

/**
 * Home-page banners. The shop's uploaded banners when it has any; otherwise three
 * sample banners built from its own products, so a new store never opens on an empty hero.
 */
/** The menu link a banner / video target points to (by section slug or category), or a plain filter. */
export function streetTargetFor(target: string, nav: StreetNavItem[], idForFallback: string): StreetNavItem | null {
  if (!target) return null;
  const link = flattenNav(nav).find((item) => item.chips.some((chip) => key(chip) === key(target)));
  return link || { id: idForFallback, label: target, chips: [target], sort: "featured", children: [] };
}

export function buildStreetBannerSlides(
  banners: Array<{
    id: string;
    image_url: string;
    mobile_image_url?: string;
    heading: string;
    subheading: string;
    target: string;
  }>,
  nav: StreetNavItem[],
  products: EllaStorefrontProduct[],
): StreetBannerSlide[] {
  const links = flattenNav(nav);

  if (banners.length > 0) {
    return banners.map((banner) => {
      const target = streetTargetFor(banner.target, nav, `banner:${banner.id}`);
      return {
        id: banner.id,
        kind: "image",
        tone: "ink",
        image: banner.image_url,
        mobileImage: banner.mobile_image_url || null,
        photos: [],
        kicker: "",
        title: banner.heading,
        sub: banner.subheading,
        cta: "Shop now",
        target,
      };
    });
  }

  if (products.length === 0) return [];
  const used = new Set<string>();
  const slides: StreetBannerSlide[] = [];

  const fresh = streetNewArrivals(products, 12);
  const freshLink = links.find((item) => item.chips.length > 0 && item.chips.every((chip) => isNewArrivalSlug(chip)));
  const freshPhotos = takePhotos(fresh, used, 3);
  slides.push({
    id: "sample-new",
    kind: "sample",
    tone: "ink",
    image: freshPhotos[0] || null,
    mobileImage: null,
    photos: freshPhotos,
    kicker: "New season",
    title: "Just dropped",
    sub: "Fresh styles added to the store",
    cta: "Shop new arrivals",
    target: freshLink || { id: "sample-new", label: "New arrivals", chips: [], sort: "newest", children: [] },
  });

  const category = links
    .filter((item) => item !== freshLink && item.children.length === 0)
    .map((item) => ({ item, list: streetProductsFor(products, item) }))
    .filter((entry) => entry.list.length > 0)
    // The category with the most photographed products makes the best banner.
    .map((entry) => ({ ...entry, photos: entry.list.filter((p) => p.images.length > 0).length }))
    .sort((a, b) => b.photos - a.photos || b.list.length - a.list.length)[0];
  if (category) {
    const photos = takePhotos(category.list, used, 3);
    slides.push({
      id: "sample-category",
      kind: "sample",
      tone: "sand",
      image: photos[0] || null,
      mobileImage: null,
      photos,
      kicker: "The edit",
      title: category.item.label,
      sub: "Everyday essentials, in your size",
      cta: `Shop ${category.item.label}`,
      target: category.item,
    });
  }

  const inStock = products.filter((p) => p.available > 0);
  const allPhotos = takePhotos(inStock.length > 0 ? inStock : products, used, 3);
  slides.push({
    id: "sample-all",
    kind: "sample",
    tone: "navy",
    image: allPhotos[0] || null,
    mobileImage: null,
    photos: allPhotos,
    kicker: "In stock now",
    title: "Pick your size",
    sub: "Live stock from the store, size by size",
    cta: "Shop all products",
    target: null,
  });

  return slides;
}

/** New arrivals rail: the New Arrival section when used, else the latest listings. */
export function streetNewArrivals(products: EllaStorefrontProduct[], max = 12): EllaStorefrontProduct[] {
  const fresh = products.filter(isStreetNewProduct);
  if (fresh.length > 0) return fresh.slice(0, max);
  return [...products].sort((a, b) => b.displayOrder - a.displayOrder).slice(0, max);
}

export function streetSizeFacets(products: EllaStorefrontProduct[]): string[] {
  const labels = new Set<string>();
  for (const p of products) for (const s of p.sizes) if (s.inStock) labels.add(s.label);
  return [...labels].sort((a, b) => ellaSizeSortKey(a) - ellaSizeSortKey(b) || a.localeCompare(b));
}

export type StreetCardFlag = "sold-out" | "few-left" | "new" | null;

export function streetCardFlag(product: EllaStorefrontProduct): StreetCardFlag {
  if (product.available <= 0) return "sold-out";
  if (product.stock.state === "low") return "few-left";
  return isStreetNewProduct(product) ? "new" : null;
}

export function streetRelatedProducts(
  products: EllaStorefrontProduct[],
  product: EllaStorefrontProduct,
  max = 8,
): EllaStorefrontProduct[] {
  const others = products.filter((p) => p.productId !== product.productId);
  const sameSection = others.filter((p) => product.sectionSlug && p.sectionSlug === product.sectionSlug);
  const sameCategory = others.filter(
    (p) => product.sourceCategory && key(p.sourceCategory) === key(product.sourceCategory) && !sameSection.includes(p),
  );
  const rest = others.filter((p) => !sameSection.includes(p) && !sameCategory.includes(p));
  return [...sameSection, ...sameCategory, ...rest].slice(0, max);
}

/* --- wishlist (kept on the shopper's device) ------------------------------ */

export function streetWishlistKey(slug: string): string {
  return `ezzy:store-wishlist:${key(slug)}`;
}

export function parseStreetWishlist(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id): id is string => typeof id === "string" && id.length > 0))].slice(0, 200);
  } catch {
    return [];
  }
}

export function toggleStreetWishlist(list: string[], productId: string): string[] {
  return list.includes(productId) ? list.filter((id) => id !== productId) : [productId, ...list];
}

/* --- bag kept across a page reload ---------------------------------------- */

export function streetCartKey(slug: string): string {
  return `ezzy:store-bag:${key(slug)}`;
}

/**
 * Re-check a saved bag against the live catalogue: drop lines whose product or
 * size is gone or sold out, and cap each quantity at the stock the ERP reports now.
 */
export function restoreStreetCart(raw: string | null | undefined, products: EllaStorefrontProduct[]): EllaCartLine[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const lines: EllaCartLine[] = [];
  for (const entry of parsed as Array<Partial<EllaCartLine>>) {
    if (!entry || typeof entry.productId !== "string") continue;
    const product = products.find((p) => p.productId === entry.productId);
    if (!product) continue;
    const size = product.sizes.find((s) => s.label === entry.size) || (entry.size ? null : product.defaultSize);
    if (!size || !size.inStock) continue;
    const maxQty = size.availableKnown ? size.available : null;
    const wanted = Math.max(1, Math.floor(Number(entry.qty) || 1));
    lines.push({
      key: ellaCartLineKey(product.productId, entry.size ?? null),
      productId: product.productId,
      variantId: size.variantId,
      code: product.code,
      name: product.name,
      size: entry.size ?? null,
      price: size.price ?? product.price,
      priceLabel: product.priceLabel,
      qty: maxQty != null ? Math.min(maxQty, wanted) : wanted,
      maxQty,
      madeToOrder: false,
      image: product.images[0],
    });
  }
  return lines;
}

/**
 * Screens that show a banner's tall phone photo: below the computer layout (1024px) and taller
 * than wide. A PC window narrower than 1024px (a laptop with Windows display scaling at 125–150%,
 * or a smaller window) is still wider than tall, so it shows the wide PC photo, not the phone one.
 */
export const STREET_PHONE_BANNER_MEDIA = "(max-width: 1023px) and (orientation: portrait)";

/** On a screen wider than tall (a PC), the banner is never narrower than 2 : 1. */
export const STREET_PC_BANNER_MIN_RATIO = 2;

/** The banner's shape on a screen wider than tall: the photo's own, but at least 2 : 1. */
export function streetHeroWideRatio(ratio: number): number {
  return Math.max(STREET_PC_BANNER_MIN_RATIO, ratio);
}

/**
 * Width ÷ height the banner keeps, from its first photo as shown (the tall phone photo on a
 * phone when the shop added one). A phone then shows the whole banner instead of cutting its
 * sides. Kept between 0.5 (a tall phone photo) and 4 (a thin strip); null when the photo has
 * no size yet. CSS keeps it no taller than the screen under the header.
 */
export function streetHeroRatio(width: number, height: number): number | null {
  if (!(width > 0) || !(height > 0)) return null;
  return Math.round(Math.min(4, Math.max(0.5, width / height)) * 1000) / 1000;
}

export type StreetFeatureBanner = {
  /** Collection the banner opens; null = all products. */
  item: StreetNavItem | null;
  title: string;
  photos: string[];
};

/** "SAREES" → "Sarees": a menu typed in capitals reads better as a banner heading. */
function headingCase(label: string): string {
  const clean = label.replace(/\s+/g, " ").trim();
  if (clean !== clean.toUpperCase()) return clean;
  return clean
    .toLowerCase()
    .split(" ")
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(" ");
}

/**
 * The banner in the middle of the home page: the shop's largest collection (not the New
 * Arrival link, and not `skipId` when another has photos), with up to three of its own product
 * photos. Null when no product has a photo.
 */
export function streetFeatureBanner(
  nav: StreetNavItem[],
  products: EllaStorefrontProduct[],
  /** A collection to pass over when another has photos (the row just above the banner). */
  skipId?: string,
): StreetFeatureBanner | null {
  const withPhoto = (list: EllaStorefrontProduct[]) => list.filter((p) => Boolean(p.images[0]));
  const ranked = nav
    .filter((item) => item.chips.length > 0 && !item.chips.every((chip) => isNewArrivalSlug(chip)))
    .map((item) => ({ item, list: withPhoto(streetProductsFor(products, item)) }))
    .filter((entry) => entry.list.length > 0)
    .sort((a, b) => b.list.length - a.list.length);
  const best = ranked.find((entry) => entry.item.id !== skipId) ?? ranked[0];
  const list = best?.list ?? withPhoto(products);
  if (list.length === 0) return null;
  const photos = takePhotos(list.length >= 3 ? list : withPhoto(products), new Set<string>(), 3);
  return { item: best?.item ?? null, title: best ? headingCase(best.item.label) : "The collection", photos };
}
