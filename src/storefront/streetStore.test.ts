import { describe, expect, it } from "vitest";
import type { PublicStorefrontProduct } from "@/lib/websiteTypes";
import { toEllaStorefrontProduct } from "./ellaProduct";
import {
  buildStreetBannerSlides,
  buildStreetNav,
  buildStreetTiles,
  parseStreetWishlist,
  restoreStreetCart,
  streetCardFlag,
  streetFeatureBanner,
  streetHeroRatio,
  streetHeroWideRatio,
  STREET_PHONE_BANNER_MEDIA,
  streetNewArrivals,
  streetProductsFor,
  streetRelatedProducts,
  streetSizeFacets,
  toggleStreetWishlist,
} from "./streetStore";

function product(over: Partial<PublicStorefrontProduct> & { id: string }): PublicStorefrontProduct {
  return {
    product_id: over.id,
    name: `Style ${over.id}`,
    brand: null,
    category: null,
    display_order: 0,
    display_price: 999,
    photo_urls: [`/${over.id}.jpg`],
    stock_status: "in_stock",
    stock_left: null,
    variants: [
      { id: `${over.id}-m`, size: "M", color: null, display_price: 999, stock_status: "in_stock", stock_left: 4 },
      { id: `${over.id}-l`, size: "L", color: null, display_price: 999, stock_status: "out_of_stock", stock_left: 0 },
    ],
    ...over,
  };
}

const catalogue = [
  product({ id: "a", category: "Shirts", section_slug: "new-arrival", section_label: "New Arrival", display_order: 1 }),
  product({ id: "b", category: "Shirts", display_order: 2 }),
  product({ id: "c", category: "Jeans", display_order: 3, photo_urls: [] }),
  product({
    id: "d",
    category: "Jeans",
    display_order: 4,
    stock_status: "out_of_stock",
    variants: [{ id: "d-m", size: "M", color: null, display_price: 999, stock_status: "out_of_stock", stock_left: 0 }],
  }),
].map(toEllaStorefrontProduct);

describe("Street theme navigation", () => {
  it("uses Website menus, and a heading without its own filter shows all its children", () => {
    const nav = buildStreetNav(
      [
        { id: "home", label: "Home", category_filter: null, display_order: 0 },
        {
          id: "m1",
          label: "Clothing",
          category_filter: null,
          display_order: 1,
          children: [
            { id: "m1a", label: "Shirts", category_filter: "Shirts", display_order: 1 },
            { id: "m1b", label: "Jeans", category_filter: "jeans", display_order: 2 },
          ],
        },
      ],
      [],
      catalogue,
    );
    expect(nav.map((n) => n.label)).toEqual(["Clothing"]);
    expect(nav[0].chips).toEqual(["Shirts", "jeans"]);
    expect(streetProductsFor(catalogue, nav[0])).toHaveLength(4);
    // Category names match whatever case the menu was typed in.
    expect(streetProductsFor(catalogue, nav[0].children[1]).map((p) => p.productId)).toEqual(["c", "d"]);
  });

  it("a menu typed a little differently from its section still finds it (SEMI FORMAL → SEMI FORMALS)", () => {
    const sections = [
      { id: "s1", slug: "semi-formals", label: "SEMI FORMALS", display_order: 1 },
      { id: "s2", slug: "ella-noor", label: "ELLA NOOR", display_order: 2 },
      { id: "s3", slug: "new-arrival", label: "New Arrival", display_order: 0 },
    ];
    const nav = buildStreetNav(
      [
        { id: "m1", label: "SEMI FORMAL", category_filter: null, display_order: 1 },
        { id: "m2", label: "ELLANOOR", category_filter: null, display_order: 2 },
        { id: "m3", label: "NEW ARRIVALS", category_filter: null, display_order: 3 },
        { id: "m4", label: "BASICS", category_filter: null, display_order: 4 },
      ],
      sections,
      catalogue,
    );
    expect(nav.map((n) => n.chips[0])).toEqual(["semi-formals", "ella-noor", "new-arrival", "BASICS"]);
    const listed = [
      toEllaStorefrontProduct(product({ id: "x", section_slug: "semi-formals", section_label: "SEMI FORMALS" })),
      toEllaStorefrontProduct(product({ id: "y", section_slug: "ella-noor", section_label: "ELLA NOOR" })),
    ];
    expect(streetProductsFor(listed, nav[0]).map((p) => p.productId)).toEqual(["x"]);
    expect(streetProductsFor(listed, nav[1]).map((p) => p.productId)).toEqual(["y"]);
  });

  it("with no menus, builds a default menu from sections, then the ERP categories", () => {
    const bySection = buildStreetNav([], [{ id: "s1", slug: "new-arrival", label: "New Arrival", display_order: 0 }], catalogue);
    expect(bySection.map((n) => n.label)).toEqual(["New Arrival", "Jeans", "Shirts"]);
    expect(bySection[0].sort).toBe("newest");
    expect(streetProductsFor(catalogue, bySection[0]).map((p) => p.productId)).toEqual(["a"]);

    const byCategory = buildStreetNav(undefined, undefined, catalogue);
    expect(byCategory.map((n) => n.label).sort()).toEqual(["Jeans", "Shirts"]);
  });

  it("with no link chosen every product is shown", () => {
    expect(streetProductsFor(catalogue, null)).toHaveLength(4);
  });
});

describe("Street theme home page is built from the shop's own catalogue", () => {
  const nav = buildStreetNav(undefined, undefined, catalogue);

  it("makes one category tile per link with products, each with its own photo", () => {
    const tiles = buildStreetTiles(nav, catalogue);
    expect(tiles.map((t) => t.count)).toEqual([2, 2]);
    expect(tiles.every((t) => t.photo)).toBe(true);
    expect(new Set(tiles.map((t) => t.photo)).size).toBe(2);
  });

  it("shows sample banners made from the shop's products until it uploads its own", () => {
    const slides = buildStreetBannerSlides([], nav, catalogue);
    expect(slides.map((s) => s.id)).toEqual(["sample-new", "sample-category", "sample-all"]);
    expect(slides.every((s) => s.kind === "sample")).toBe(true);
    // New arrivals first, then the biggest category, then everything.
    expect(slides[0].photos).toEqual(["/a.jpg"]);
    expect(slides[1].target?.label).toBe("Shirts");
    expect(slides[1].photos).toEqual(["/b.jpg"]);
    expect(slides[2].target).toBeNull();
    expect(buildStreetBannerSlides([], nav, [])).toEqual([]);
  });

  it("uploaded banners replace the samples and open the section they point at", () => {
    const slides = buildStreetBannerSlides(
      [
        {
          id: "b1",
          image_url: "https://cdn.example/1.jpg",
          mobile_image_url: "https://cdn.example/1-phone.jpg",
          heading: "",
          subheading: "",
          target: "jeans",
        },
        { id: "b2", image_url: "https://cdn.example/2.jpg", heading: "Winter", subheading: "Layers", target: "" },
      ],
      nav,
      catalogue,
    );
    expect(slides.map((s) => s.kind)).toEqual(["image", "image"]);
    expect(slides[0].image).toBe("https://cdn.example/1.jpg");
    expect(slides[0].mobileImage).toBe("https://cdn.example/1-phone.jpg");
    expect(slides[1].mobileImage).toBeNull();
    expect(slides[0].target?.label).toBe("Jeans");
    expect(slides[1].title).toBe("Winter");
    expect(slides[1].target).toBeNull();
  });

  it("new arrivals come from the New Arrival section, else the latest listings", () => {
    expect(streetNewArrivals(catalogue).map((p) => p.productId)).toEqual(["a"]);
    const plain = catalogue.filter((p) => p.productId !== "a");
    expect(streetNewArrivals(plain, 2).map((p) => p.productId)).toEqual(["d", "c"]);
  });

  it("flags and size filters follow live stock", () => {
    expect(streetCardFlag(catalogue[0])).toBe("new");
    expect(streetCardFlag(catalogue[3])).toBe("sold-out");
    expect(streetSizeFacets(catalogue)).toEqual(["M"]);
  });

  it("suggests the same section or category first", () => {
    expect(streetRelatedProducts(catalogue, catalogue[2]).map((p) => p.productId)).toEqual(["d", "a", "b"]);
  });
});

describe("Street theme wishlist and saved bag", () => {
  it("reads only a clean list of product ids", () => {
    expect(parseStreetWishlist('["a","a",3,"b"]')).toEqual(["a", "b"]);
    expect(parseStreetWishlist("not json")).toEqual([]);
    expect(parseStreetWishlist('{"a":1}')).toEqual([]);
    expect(toggleStreetWishlist(["a"], "b")).toEqual(["b", "a"]);
    expect(toggleStreetWishlist(["a", "b"], "a")).toEqual(["b"]);
  });

  it("re-checks a saved bag against live stock", () => {
    const saved = JSON.stringify([
      { productId: "a", size: "M", qty: 9 },
      { productId: "a", size: "L", qty: 1 },
      { productId: "gone", size: "M", qty: 1 },
    ]);
    const cart = restoreStreetCart(saved, catalogue);
    // M is capped at the 4 in stock; L is sold out; the unlisted product is dropped.
    expect(cart).toHaveLength(1);
    expect(cart[0]).toMatchObject({ key: "a::M", qty: 4, maxQty: 4, variantId: "a-m" });
    expect(restoreStreetCart("oops", catalogue)).toEqual([]);
  });
});

describe("Street / Zari home page banners", () => {
  it("keeps the banner photo's own shape, within limits", () => {
    expect(streetHeroRatio(1920, 700)).toBe(2.743);
    expect(streetHeroRatio(1080, 1350)).toBe(0.8);
    // a tall phone photo keeps its shape down to 1 : 2
    expect(streetHeroRatio(1080, 1620)).toBe(0.667);
    expect(streetHeroRatio(1080, 2400)).toBe(0.5);
    expect(streetHeroRatio(3000, 300)).toBe(4);
    expect(streetHeroRatio(0, 0)).toBeNull();
  });

  it("keeps a PC banner wide: at least 2 : 1 on a screen wider than tall", () => {
    expect(streetHeroWideRatio(1)).toBe(2);
    expect(streetHeroWideRatio(0.667)).toBe(2);
    expect(streetHeroWideRatio(2.4)).toBe(2.4);
  });

  it("shows the phone photo only on a phone-sized screen taller than wide", () => {
    // A PC window under 1024px (Windows display scaling) is wider than tall: the PC photo.
    expect(STREET_PHONE_BANNER_MEDIA).toBe("(max-width: 1023px) and (orientation: portrait)");
  });

  it("middle banner: the largest collection with photos, heading in title case", () => {
    const list = [
      product({ id: "s1", category: "SAREE" }),
      product({ id: "s2", category: "SAREE" }),
      product({ id: "s3", category: "SAREE" }),
      product({ id: "k1", category: "KURTA" }),
      product({ id: "n1", category: "KURTA", section_slug: "new-arrival", section_label: "New Arrival" }),
    ].map(toEllaStorefrontProduct);
    const nav = [
      { id: "new", label: "NEW ARRIVALS", chips: ["new-arrival"], sort: "featured" as const, children: [] },
      { id: "k", label: "KURTA SETS", chips: ["KURTA"], sort: "featured" as const, children: [] },
      { id: "s", label: "SAREES", chips: ["SAREE"], sort: "featured" as const, children: [] },
    ];
    const banner = streetFeatureBanner(nav, list);
    expect(banner?.item?.id).toBe("s");
    expect(banner?.title).toBe("Sarees");
    expect(banner?.photos).toEqual(["/s1.jpg", "/s2.jpg", "/s3.jpg"]);
    // The row just above the banner is Sarees, so the banner shows the next collection.
    expect(streetFeatureBanner(nav, list, "s")?.item?.id).toBe("k");
  });

  it("middle banner: none when no product has a photo; all products when no menu", () => {
    const bare = [product({ id: "x", photo_urls: [] })].map(toEllaStorefrontProduct);
    expect(streetFeatureBanner([], bare)).toBeNull();
    const one = [product({ id: "y" })].map(toEllaStorefrontProduct);
    expect(streetFeatureBanner([], one)).toEqual({ item: null, title: "The collection", photos: ["/y.jpg"] });
  });
});
