/**
 * Ella'Noor storefront home — editorial rebuild.
 *
 * Drop-in replacement for the existing src/storefront/EllaStorefrontHome.tsx:
 * same file path, same two exports (EllaStorefrontHome, EllaStorefrontSkeleton)
 * and the exact same props, so EllaStorefront.tsx and StorefrontApp.tsx need
 * no changes. All stock / variant / cart logic still comes from the existing
 * helpers — this file only owns layout, copy and chrome.
 *
 * Stock counts deliberately do NOT appear on cards (studio decision); the
 * product sheet remains the only place a quantity is shown. Cards carry one
 * neutral "Made to order" flag when the ERP reports zero on hand.
 */

import { thumbImgProps } from "@/lib/photoThumbs";
import { useEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import { StorefrontPolicyLinks } from "./StorefrontPolicyPage";
import type { PublicStorefrontMenu } from "@/lib/websiteTypes";
import type { PublicStorefrontSection } from "@/lib/websiteSections";
import { whatsappShareUrl } from "@/lib/storefrontShare";
import {
  applyEllaFilters,
  ELLA_DEFAULT_FILTERS,
  type EllaFilterState,
  type EllaSortKey,
  type EllaStorefrontProduct,
} from "./ellaProduct";
import { resolveEllaHeaderNav, resolveEllaCtaTarget, isEllaHomeNav, type EllaHeaderNavItem } from "./ellaNav";
import { ellaCopy, storefrontLocationLine } from "./storefrontTheme";
import { InstagramStrokeIcon, WhatsAppStrokeIcon } from "./storefrontSocialIcons";
import "./ella-home.css";

type Props = {
  shopName: string;
  orgSlug: string;
  whatsapp?: string | null;
  logoUrl?: string | null;
  address?: string | null;
  instagramUrl?: string | null;
  facebookUrl?: string | null;
  products: EllaStorefrontProduct[];
  sections?: PublicStorefrontSection[];
  menus?: PublicStorefrontMenu[];
  cartCount: number;
  onOpenProduct: (product: EllaStorefrontProduct) => void;
  onOpenGeneralEnquire: () => void;
  onOpenCart: () => void;
  /** "My orders": the shopper's orders from this phone/computer. */
  onOpenOrders?: () => void;
  /** Name of the shopper remembered on this device, if any. */
  shopperName?: string | null;
  onNavigate: () => void;
};

const PROMISES: { title: string; body: string; Icon: () => JSX.Element }[] = [
  { title: "Live studio inventory", body: "In stock at our atelier.", Icon: PromiseStockIcon },
  { title: "Ready in 48 hours", body: "Dispatch in 2 working days.", Icon: PromiseTruckIcon },
  { title: "Made for you", body: "Cut to size in 3–4 weeks.", Icon: PromiseRulerIcon },
  { title: "Easy shopping", body: "UPI · 7-day exchange*.", Icon: PromiseShieldIcon },
];

const IMG = "/ella-noor/";

const HERO_COPY = [
  {
    kicker: "Bridal couture 2026",
    title: "Heirloom ivory,",
    titleEm: "hand-worked in gold.",
    body: "Zardozi and pearl work, finished by hand in our atelier.",
    cta: "Explore bridal",
    target: "bridal",
    photo: `${IMG}ella-bridal-ivory.jpg`,
  },
  {
    kicker: "The festive edit",
    title: "Blush tulle,",
    titleEm: "and candlelight.",
    body: "Occasion wear in soft florals and antique gold.",
    cta: "Explore formals",
    target: "formals",
    photo: `${IMG}ella-bridal-blush.jpg`,
  },
  {
    kicker: "In studio now",
    title: "Silk and sequin,",
    titleEm: "ready this week.",
    body: "Hand-finished pieces in stock. Dispatch in 48 hours.",
    cta: "Shop ready to wear",
    target: "ready",
    photo: `${IMG}ella-festive-blue.jpg`,
  },
  {
    kicker: "Made for you",
    title: "Your measurements,",
    titleEm: "our craftsmanship.",
    body: "Cut to your fit. A 30% advance reserves your slot.",
    cta: "Start your order",
    target: "made-to-order",
    photo: `${IMG}ella-bridal-midnight.jpg`,
  },
  {
    kicker: "Occasion wear",
    title: "A twirl of",
    titleEm: "rose and gold.",
    body: "Flared silhouettes for mehendi, sangeet and every night after.",
    cta: "Explore formals",
    target: "formals",
    photo: `${IMG}ella-bridal-mauve.jpg`,
  },
];

const SLIDE_MS = 6000;

const CATEGORY_TILES = [
  { id: "ready", label: "Ready to wear", photo: `${IMG}ella-festive-mint.jpg` },
  { id: "formals", label: "Formals", photo: `${IMG}ella-festive-noir.jpg` },
  { id: "bridal", label: "Bridal", photo: `${IMG}ella-bridal-teal.jpg` },
  { id: "made-to-order", label: "Made to order", photo: `${IMG}ella-bridal-gold.jpg` },
];

/** Editorial rail under the categories: every campaign photo, each one a way into the shop. */
const LOOKBOOK = [
  { photo: `${IMG}ella-bridal-gold.jpg`, title: "Antique gold", note: "Bridal", target: "bridal" },
  { photo: `${IMG}ella-festive-noir.jpg`, title: "Noir florals", note: "Festive", target: "formals" },
  { photo: `${IMG}ella-bridal-teal.jpg`, title: "Sea-glass jaal", note: "Bridal", target: "bridal" },
  { photo: `${IMG}ella-lawn-print.jpg`, title: "Garden print", note: "Ready to wear", target: "ready" },
  { photo: `${IMG}ella-bridal-midnight.jpg`, title: "Midnight zardozi", note: "Made to order", target: "made-to-order" },
  { photo: `${IMG}ella-festive-mint.jpg`, title: "Mint silk", note: "Ready to wear", target: "ready" },
  { photo: `${IMG}ella-bridal-blush.jpg`, title: "Blush tulle", note: "Festive", target: "formals" },
  { photo: `${IMG}ella-bridal-mauve.jpg`, title: "Rose twirl", note: "Festive", target: "formals" },
  { photo: `${IMG}ella-festive-blue.jpg`, title: "Dusk blue", note: "Ready to wear", target: "ready" },
  { photo: `${IMG}ella-bridal-ivory.jpg`, title: "Heirloom ivory", note: "Bridal", target: "bridal" },
];

const MARQUEE = [
  "Hand-worked zardozi",
  "Made to your measurements",
  "Free shipping across India",
  "Pay securely by UPI",
  "Studio visits by appointment",
  "Seven-day exchange",
];

const STEPS = [
  ["01", "Choose your style", "Select the silhouette you love and reserve your production slot."],
  ["02", "Share your measurements", "Send them on WhatsApp or save them to your profile. We’ll confirm them within two days."],
  ["03", "We create your piece", "Your garment is stitched, hand-finished and quality checked by our atelier."],
  ["04", "Final payment & delivery", "Pay the balance when your piece is ready. We dispatch it with tracking in week four."],
];

function SearchIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="M16.5 16.5 21 21" />
    </svg>
  );
}

function BagIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M6 8h12l-1 12H7L6 8Z" />
      <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
    </svg>
  );
}

function OrdersIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </svg>
  );
}

function HangerIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M12 8.5a2.2 2.2 0 1 1 2.2-2.2" />
      <path d="M12 8.5v2L3.8 16.1a1.2 1.2 0 0 0 .7 2.2h15a1.2 1.2 0 0 0 .7-2.2L12 10.5" />
    </svg>
  );
}

function WhatsAppGlyph() {
  return (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.04 2c-5.46 0-9.9 4.44-9.9 9.9 0 1.75.46 3.45 1.32 4.95L2 22l5.3-1.38a9.9 9.9 0 0 0 4.74 1.2h.01c5.46 0 9.9-4.44 9.9-9.9S17.5 2 12.04 2Zm5.8 14.1c-.25.7-1.43 1.33-1.98 1.38-.53.05-1.02.24-3.45-.72-2.9-1.14-4.74-4.1-4.88-4.29-.14-.19-1.16-1.54-1.16-2.94s.73-2.09.99-2.37c.26-.29.57-.36.76-.36l.54.01c.17 0 .41-.07.64.49.24.57.8 1.97.87 2.11.07.14.12.31.02.5-.1.19-.14.31-.29.48-.14.17-.3.37-.43.5-.14.14-.29.29-.12.57.17.29.74 1.22 1.59 1.98 1.09.97 2.01 1.27 2.3 1.41.29.14.45.12.62-.07.17-.19.72-.84.91-1.13.19-.29.38-.24.64-.14.26.09 1.66.78 1.94.93.29.14.48.21.55.33.07.12.07.69-.18 1.39Z" />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20c1.4-3.6 4.2-5.4 7.5-5.4s6.1 1.8 7.5 5.4" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M5 12h13" />
      <path d="m12.5 6 6 6-6 6" />
    </svg>
  );
}

function PromiseStockIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M12 8.5a2.2 2.2 0 1 1 2.2-2.2" />
      <path d="M12 8.5v2L3.8 16.1a1.2 1.2 0 0 0 .7 2.2h15a1.2 1.2 0 0 0 .7-2.2L12 10.5" />
    </svg>
  );
}

function PromiseTruckIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M2.5 6.5h11v10h-11z" />
      <path d="M13.5 10.5h4l3 3.5v2.5h-7" />
      <circle cx="6.5" cy="17.8" r="1.7" />
      <circle cx="17" cy="17.8" r="1.7" />
    </svg>
  );
}

function PromiseRulerIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="m4 20 7.5-7.5" />
      <path d="m6.5 15 1.8 1.8M9.5 12l1.8 1.8M12.5 9l1.8 1.8M9 5l11 11-4 4L5 9l4-4Z" />
    </svg>
  );
}

function PromiseShieldIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M12 3 5 5.8v5.4c0 4.3 2.9 7.4 7 9 4.1-1.6 7-4.7 7-9V5.8L12 3Z" />
      <path d="m9.3 11.8 2 2 3.6-3.8" />
    </svg>
  );
}

function ProductCard({
  product,
  onOpen,
  reveal = true,
}: {
  product: EllaStorefrontProduct;
  onOpen: (p: EllaStorefrontProduct) => void;
  /** Scroll-reveal; off in the search overlay, which the reveal observer does not watch. */
  reveal?: boolean;
}) {
  const image = product.images[0];
  const alt = product.images[1];
  return (
    <button type="button" className="en-card" data-reveal={reveal ? "" : undefined} onClick={() => onOpen(product)}>
      <span className={`en-card-media${alt ? " en-card-media-alt" : ""}`}>
        {image ? (
          <img {...thumbImgProps(image)} alt={product.name} loading="lazy" decoding="async" />
        ) : (
          <span className="en-empty">Photo coming soon</span>
        )}
        {alt ? <img className="en-card-alt" {...thumbImgProps(alt)} alt="" loading="lazy" decoding="async" aria-hidden="true" /> : null}
        {product.madeToOrder ? <span className="en-flag">Made to order</span> : null}
        <span className="en-card-quick" aria-hidden="true">
          View piece
        </span>
      </span>
      <span className="en-card-code">{product.code}</span>
      <span className="en-card-name">{product.name}</span>
      <span className="en-card-price">{product.priceLabel}</span>
    </button>
  );
}

/**
 * Fade-and-rise on scroll for anything marked data-reveal. Elements that are
 * already on screen (or every element, when motion is reduced or the browser
 * lacks IntersectionObserver) are shown at once, so nothing can stay hidden.
 */
function useEllaReveal(rootRef: React.RefObject<HTMLElement>, deps: unknown[]) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]:not([data-in])"));
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce || typeof IntersectionObserver === "undefined") {
      nodes.forEach((n) => n.setAttribute("data-in", ""));
      return;
    }
    root.classList.add("en-motion");
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.setAttribute("data-in", "");
          io.unobserve(entry.target);
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    nodes.forEach((n, i) => {
      n.style.setProperty("--en-delay", `${(i % 4) * 70}ms`);
      io.observe(n);
    });
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export function EllaStorefrontHome({
  shopName,
  orgSlug,
  whatsapp,
  logoUrl,
  address,
  instagramUrl,
  products,
  sections = [],
  menus = [],
  cartCount,
  onOpenProduct,
  onOpenGeneralEnquire,
  onOpenCart,
  onOpenOrders,
  shopperName,
  onNavigate,
}: Props) {
  const nav = useMemo(() => resolveEllaHeaderNav(menus, sections), [menus, sections]);
  const [active, setActive] = useState<EllaHeaderNavItem>(() => nav[0]);
  const [filters, setFilters] = useState<EllaFilterState>(ELLA_DEFAULT_FILTERS);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [slide, setSlide] = useState(0);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const homeRef = useRef<HTMLDivElement | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const heldRef = useRef(false);
  const touchXRef = useRef(0);

  useEffect(() => {
    setActive((current) => nav.find((n) => n.id === current?.id) || nav[0]);
  }, [nav]);

  useEffect(() => {
    document.body.style.overflow = menuOpen || searchOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen, searchOpen]);

  const onHome = isEllaHomeNav(active);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const visible = useMemo(() => {
    const base: EllaFilterState = {
      ...filters,
      chip: onHome ? "all" : active.chip,
      sort: filters.sort === "featured" ? active.sort : filters.sort,
      inStockOnly: filters.inStockOnly || active.availability === "in-stock",
    };
    const list = applyEllaFilters(products, base);
    return active.availability === "made-to-order" ? list.filter((p) => p.madeToOrder) : list;
  }, [products, filters, active, onHome]);

  useEllaReveal(homeRef, [onHome, active.id, visible]);

  const searchResults = useMemo(() => {
    const q = query.trim();
    if (!q) return [];
    return applyEllaFilters(products, { ...ELLA_DEFAULT_FILTERS, search: q });
  }, [products, query]);

  useEffect(() => {
    if (!isEllaHomeNav(active) || menuOpen || searchOpen) return;
    const id = window.setInterval(() => {
      if (!heldRef.current) setSlide((n) => (n + 1) % HERO_COPY.length);
    }, SLIDE_MS);
    return () => window.clearInterval(id);
  }, [active, menuOpen, searchOpen]);

  const onTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    heldRef.current = true;
    touchXRef.current = e.touches[0].clientX;
  };

  const onTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    heldRef.current = false;
    const dx = e.changedTouches[0].clientX - touchXRef.current;
    if (Math.abs(dx) < 40) return;
    setSlide((n) => (n + (dx < 0 ? 1 : HERO_COPY.length - 1)) % HERO_COPY.length);
  };

  const location = storefrontLocationLine(address);
  const waHref = whatsapp ? whatsappShareUrl(`Hi ${shopName}, I'd like to ask about a piece.`, whatsapp) : null;

  const select = (item: EllaHeaderNavItem) => {
    setActive(item);
    setMenuOpen(false);
    setSearchOpen(false);
    onNavigate();
    if (!isEllaHomeNav(item)) {
      window.requestAnimationFrame(() => {
        const top = gridRef.current?.getBoundingClientRect().top ?? 0;
        window.scrollTo({ top: Math.max(0, window.scrollY + top - 90), behavior: "smooth" });
      });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const byId = (id: string) => resolveEllaCtaTarget(nav, id);

  const heroSlides = HERO_COPY.map((copy) => ({
    ...copy,
    go: () => (copy.target === "made-to-order" ? onOpenGeneralEnquire() : select(byId(copy.target))),
  }));

  return (
    <div className="en-home" ref={homeRef}>
      <div className="en-announce">
        <i />
        <span>Live studio inventory · dispatch in 48 hours</span>
      </div>

      <header className={`en-header${scrolled ? " en-header-scrolled" : ""}`}>
        <div className="en-header-row">
          <button type="button" className="en-icon en-burger" aria-label="Menu" onClick={() => setMenuOpen(true)}>
            <span />
            <span />
            <span />
          </button>

          <button type="button" className="en-brand" onClick={() => select(nav[0])}>
            {logoUrl ? (
              <img className="en-brand-logo" src={logoUrl} alt={shopName} />
            ) : (
              <>
                <b>{shopName.toUpperCase()}</b>
                <span>Chikankari atelier</span>
              </>
            )}
          </button>

          <div className="en-spacer" />

          <nav className="en-nav">
            {nav.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={item.id === active.id && !onHome}
                onClick={() => select(item)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <button type="button" className="en-icon" aria-label="Search" onClick={() => setSearchOpen(true)}>
            <SearchIcon />
          </button>
          <button type="button" className="en-icon" aria-label="Enquire" onClick={onOpenGeneralEnquire}>
            <UserIcon />
          </button>
          {onOpenOrders ? (
            <button
              type="button"
              className="en-icon en-icon-orders"
              aria-label={shopperName ? `My orders (${shopperName})` : "My orders"}
              title={shopperName ? `Hi ${shopperName.split(" ")[0]} · My orders` : "My orders"}
              onClick={onOpenOrders}
            >
              <OrdersIcon />
            </button>
          ) : null}
          <button type="button" className="en-icon" aria-label="Bag" onClick={onOpenCart}>
            <BagIcon />
            {cartCount > 0 ? <span className="en-badge">{cartCount}</span> : null}
          </button>
        </div>

        <div className="en-searchbar">
          <button type="button" className="en-searchbar-btn" onClick={() => setSearchOpen(true)}>
            <SearchIcon />
            <span>Search style code, fabric or occasion</span>
          </button>
        </div>
      </header>

      {menuOpen ? (
        <div className="en-overlay" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="en-overlay-head">
            <span className="en-eyebrow">Menu</span>
            <div className="en-spacer" />
            <button type="button" className="en-icon en-close" aria-label="Close" onClick={() => setMenuOpen(false)}>
              ×
            </button>
          </div>
          <div className="en-overlay-body">
            {nav.map((item) => (
              <button key={item.id} type="button" className="en-menu-link" onClick={() => select(item)}>
                {item.label}
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                  <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />
                </svg>
              </button>
            ))}
            <div className="en-menu-foot">
              <span className="en-eyebrow">The studio</span>
              <button type="button" className="en-btn" onClick={onOpenGeneralEnquire}>
                Start your order
              </button>
              {waHref ? (
                <a className="en-menu-contact" href={waHref}>
                  <WhatsAppGlyph />
                  WhatsApp the studio
                </a>
              ) : null}
              {address ? <span className="en-menu-address">{address}</span> : null}
            </div>
          </div>
        </div>
      ) : null}

      {searchOpen ? (
        <div className="en-overlay" role="dialog" aria-modal="true" aria-label="Search">
          <div className="en-overlay-head">
            <SearchIcon />
            <input
              className="en-search-input"
              value={query}
              autoFocus
              placeholder="Search style code, fabric or occasion"
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="button" className="en-linkbtn" onClick={() => setSearchOpen(false)}>
              Close
            </button>
          </div>
          <div className="en-overlay-body">
            {query.trim() ? (
              <p className="en-eyebrow" style={{ marginTop: 0 }}>
                {searchResults.length} {searchResults.length === 1 ? "piece" : "pieces"} found
              </p>
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                {["Chikankari", "Cotton", "Festive", "Bridal", "Ready"].map((term) => (
                  <button key={term} type="button" className="en-chiplink" onClick={() => setQuery(term)}>
                    {term}
                  </button>
                ))}
              </div>
            )}
            <div className="en-grid" style={{ marginTop: 24 }}>
              {searchResults.map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  reveal={false}
                  onOpen={(product) => {
                    setSearchOpen(false);
                    onOpenProduct(product);
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {onHome ? (
        <>
          <section
            className="en-slider"
            onMouseEnter={() => {
              heldRef.current = true;
            }}
            onMouseLeave={() => {
              heldRef.current = false;
            }}
          >
            <div
              className="en-slider-track"
              style={{ transform: `translate3d(${-100 * slide}%, 0, 0)` }}
              onTouchStart={onTouchStart}
              onTouchEnd={onTouchEnd}
            >
              {heroSlides.map((s, i) => (
                <div
                  className={`en-slide${i === slide ? " is-active" : ""}`}
                  key={s.kicker}
                  aria-hidden={i !== slide}
                >
                  {s.photo ? (
                    <>
                      <img className="en-slide-bg" src={s.photo} alt="" aria-hidden="true" loading={i === 0 ? "eager" : "lazy"} />
                      <img
                        className="en-slide-photo"
                        src={s.photo}
                        alt={`${s.title} ${s.titleEm}`}
                        loading={i === 0 ? "eager" : "lazy"}
                      />
                    </>
                  ) : null}
                  <span className="en-slide-scrim" />
                  <div className="en-slide-copy">
                    <span className="en-slide-kicker">{s.kicker}</span>
                    <h1>
                      {s.title}
                      <br />
                      <em>{s.titleEm}</em>
                    </h1>
                    <p>{s.body}</p>
                    <button type="button" className="en-btn en-btn-hero" onClick={s.go} tabIndex={i === slide ? 0 : -1}>
                      {s.cta}
                      <ArrowIcon />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="en-dots">
              {heroSlides.map((s, i) => (
                <button
                  key={s.kicker}
                  type="button"
                  className="en-dot"
                  aria-label={`Slide ${i + 1}`}
                  aria-current={i === slide}
                  onClick={() => setSlide(i)}
                >
                  {i === slide ? <span className="en-dot-fill" style={{ animationDuration: `${SLIDE_MS}ms` }} /> : null}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="en-slider-arrow en-slider-prev"
              aria-label="Previous slide"
              onClick={() => setSlide((n) => (n - 1 + heroSlides.length) % heroSlides.length)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M19 12H6" />
                <path d="m11.5 6-6 6 6 6" />
              </svg>
            </button>
            <button
              type="button"
              className="en-slider-arrow en-slider-next"
              aria-label="Next slide"
              onClick={() => setSlide((n) => (n + 1) % heroSlides.length)}
            >
              <ArrowIcon />
            </button>
          </section>

          <div className="en-marquee" aria-hidden="true">
            <div className="en-marquee-track">
              {[0, 1].map((copy) => (
                <span className="en-marquee-group" key={copy}>
                  {MARQUEE.map((item) => (
                    <span key={item}>
                      {item}
                      <i>✦</i>
                    </span>
                  ))}
                </span>
              ))}
            </div>
          </div>

          <section className="en-wrap">
            <div className="en-promises">
              {PROMISES.map(({ title, body, Icon }) => (
                <div className="en-promise" key={title} data-reveal="">
                  <span className="en-promise-icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <b>{title}</b>
                  <p>{body}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="en-wrap en-section">
            <div className="en-section-head" data-reveal="">
              <div>
                <span className="en-eyebrow">The collections</span>
                <h2>Shop by category</h2>
              </div>
            </div>
            <div className="en-tiles">
              {CATEGORY_TILES.map((tile) => {
                const photo = tile.photo;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    className="en-tile"
                    data-reveal=""
                    onClick={() => (tile.id === "made-to-order" ? onOpenGeneralEnquire() : select(byId(tile.id)))}
                  >
                    {photo ? <img src={photo} alt="" loading="lazy" /> : <span className="en-empty">Photo</span>}
                    <span className="en-tile-scrim" />
                    <span className="en-tile-label">
                      <b>{tile.label}</b>
                      <ArrowIcon />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="en-section en-lookbook">
            <div className="en-wrap en-section-head" data-reveal="">
              <div>
                <span className="en-eyebrow">Lookbook</span>
                <h2>The festive &amp; bridal edit</h2>
              </div>
              <span className="en-lookbook-hint">Swipe to explore</span>
            </div>
            <div className="en-lookbook-rail">
              {LOOKBOOK.map((look) => (
                <button
                  key={look.photo}
                  type="button"
                  className="en-look"
                  onClick={() => (look.target === "made-to-order" ? onOpenGeneralEnquire() : select(byId(look.target)))}
                >
                  <span className="en-look-media">
                    <img src={look.photo} alt={look.title} loading="lazy" decoding="async" />
                  </span>
                  <span className="en-look-note">{look.note}</span>
                  <span className="en-look-title">{look.title}</span>
                </button>
              ))}
            </div>
          </section>
        </>
      ) : null}

      <section className="en-wrap en-section" ref={gridRef}>
        <div className="en-section-head" data-reveal="">
          <div>
            {onHome ? <span className="en-eyebrow">Fresh from the atelier</span> : null}
            <h2>{onHome ? "New in" : active.title}</h2>
          </div>
          {onHome ? (
            <button type="button" className="en-linkbtn" onClick={() => select(byId("new-in"))}>
              View all pieces
            </button>
          ) : null}
        </div>
        {!onHome && active.lead ? <p className="en-lead">{active.lead}</p> : null}

        {!onHome ? (
          <>
            <div className="en-chips">
              {(["featured", "newest", "price-asc", "price-desc"] as EllaSortKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  className="en-chip"
                  aria-pressed={filters.sort === key}
                  onClick={() => setFilters((f) => ({ ...f, sort: key }))}
                >
                  {key === "featured" ? "Featured" : key === "newest" ? "Newest" : key === "price-asc" ? "Price ↑" : "Price ↓"}
                </button>
              ))}
            </div>
            <div className="en-filters">
              <span className="en-eyebrow">
                {visible.length} {visible.length === 1 ? "piece" : "pieces"}
              </span>
              <label className="en-check">
                <input
                  type="checkbox"
                  checked={filters.inStockOnly}
                  onChange={(e) => setFilters((f) => ({ ...f, inStockOnly: e.target.checked }))}
                />
                In stock only
              </label>
            </div>
          </>
        ) : null}

        <div className="en-grid">
          {(onHome ? visible.slice(0, 6) : visible).map((p) => (
            <ProductCard key={p.id} product={p} onOpen={onOpenProduct} />
          ))}
        </div>
        {visible.length === 0 ? (
          <p className="en-lead" style={{ marginTop: 40 }}>
            Nothing matches that filter right now. Ask the studio on WhatsApp and we’ll find you something.
          </p>
        ) : null}
      </section>

      {onHome ? (
        <>
          <section className="en-wrap en-section">
            <div className="en-cols">
              <div className="en-col" data-reveal="">
                <div className="en-figure">
                  <img src={`${IMG}ella-festive-blue.jpg`} alt="Ready to wear" loading="lazy" decoding="async" />
                </div>
                <h3>Ready to wear</h3>
                <p>Made beautifully. Ready to go.</p>
                <button type="button" className="en-btn-text" onClick={() => select(byId("ready"))}>
                  Shop ready to wear
                </button>
              </div>
              <div className="en-col" data-reveal="">
                <div className="en-figure">
                  <img src={`${IMG}ella-lawn-print.jpg`} alt="Formals" loading="lazy" decoding="async" />
                </div>
                <h3>Formals</h3>
                <p>Statement silhouettes for special occasions.</p>
                <button type="button" className="en-btn-text" onClick={() => select(byId("formals"))}>
                  Explore formals
                </button>
              </div>
              <div className="en-col" data-reveal="">
                <div className="en-figure">
                  <img src={`${IMG}ella-bridal-mauve.jpg`} alt="Made to order" loading="lazy" decoding="async" />
                </div>
                <h3>Made to order</h3>
                <p>Your measurements. Our craftsmanship.</p>
                <button type="button" className="en-btn-text" onClick={onOpenGeneralEnquire}>
                  Start your order
                </button>
              </div>
            </div>
          </section>

          <section className="en-section">
            <div className="en-banner" data-reveal="">
              <img src={`${IMG}ella-bridal-teal.jpg`} alt="" aria-hidden="true" loading="lazy" decoding="async" className="en-banner-bg" />
              <img src={`${IMG}ella-bridal-teal.jpg`} alt="Bridal couture" loading="lazy" decoding="async" className="en-banner-photo" />
              <div className="en-banner-copy">
                <span className="en-eyebrow">Bridal appointments</span>
                <h2>
                  Your wedding look,
                  <br />
                  <em>made by hand.</em>
                </h2>
                <p>Book a private studio visit. We sketch, measure and fit with you, from the first swatch to the final trial.</p>
                <button type="button" className="en-btn en-btn-hero" onClick={onOpenGeneralEnquire}>
                  Book a studio visit
                  <ArrowIcon />
                </button>
              </div>
            </div>
          </section>

          <section className="en-wrap en-section">
            <div className="en-split" data-reveal="">
              <div className="en-hero-copy" style={{ padding: 0, gap: 14 }}>
                <span className="en-eyebrow">Made for you</span>
                <h2 style={{ margin: 0, fontSize: "clamp(28px, 4vw, 46px)", fontWeight: 600, lineHeight: 1.08 }}>
                  Your perfect fit, from our atelier
                </h2>
                <p className="en-lead">
                  Choose your style, share your measurements, and let our atelier make it especially for you. A 30%
                  advance reserves your piece; we keep you updated from cutting to dispatch.
                </p>
                <button type="button" className="en-btn" style={{ alignSelf: "flex-start", marginTop: 8 }} onClick={onOpenGeneralEnquire}>
                  Start a made-to-order enquiry
                </button>
              </div>
              <div className="en-steps">
                {STEPS.map(([num, title, body]) => (
                  <div key={num} style={{ display: "contents" }}>
                    <span className="en-num">{num}</span>
                    <div>
                      <b>{title}</b>
                      <p>{body}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </>
      ) : null}

      <footer className="en-footer">
        <div className="en-wrap en-footer-grid">
          <div className="en-footer-col">
            <b className="en-footer-brand">{shopName}</b>
            <span className="en-footer-note">{ellaCopy.studioNote}</span>
          </div>
          <div className="en-footer-col">
            <b>Shop</b>
            {nav.filter((n) => !isEllaHomeNav(n)).map((item) => (
              <button key={item.id} type="button" onClick={() => select(item)}>
                {item.label}
              </button>
            ))}
          </div>
          <div className="en-footer-col">
            <b>Help</b>
            <span>Seven-day exchange</span>
            <span>Free shipping in India</span>
            <span>Pay by UPI</span>
          </div>
          <div className="en-footer-col">
            <b>Studio</b>
            {waHref ? (
              <a className="en-footer-social" href={waHref} target="_blank" rel="noreferrer">
                <WhatsAppStrokeIcon className="en-footer-social-icon" />
                <span>WhatsApp</span>
              </a>
            ) : null}
            {instagramUrl ? (
              <a className="en-footer-social" href={instagramUrl} target="_blank" rel="noreferrer" aria-label="Instagram">
                <InstagramStrokeIcon className="en-footer-social-icon" />
                <span>Instagram</span>
              </a>
            ) : null}
            {location ? <span>{location}</span> : null}
            <span>{ellaCopy.hours}</span>
          </div>
        </div>
        <StorefrontPolicyLinks orgSlug={orgSlug} className="en-wrap sp-store-links" />
        <div className="en-wrap en-colophon">
          © {new Date().getFullYear()} {shopName} · {ellaCopy.erpNote}
        </div>
      </footer>

      <nav className="en-tabs">
        <button type="button" className="en-tab" aria-current={!onHome} onClick={() => select(byId("new-in"))}>
          <span className="en-tab-ico">
            <HangerIcon />
          </span>
          <span>Shop</span>
        </button>
        <button type="button" className="en-tab" aria-current={searchOpen} onClick={() => setSearchOpen(true)}>
          <span className="en-tab-ico">
            <SearchIcon />
          </span>
          <span>Search</span>
        </button>
        <button type="button" className="en-tab" onClick={onOpenCart}>
          <span className="en-tab-ico">
            <BagIcon />
            {cartCount > 0 ? <span className="en-badge">{cartCount}</span> : null}
          </span>
          <span>Bag</span>
        </button>
        {onOpenOrders ? (
          <button type="button" className="en-tab" onClick={onOpenOrders}>
            <span className="en-tab-ico">
              <OrdersIcon />
            </span>
            <span>Orders</span>
          </button>
        ) : null}
        {waHref ? (
          <a className="en-tab en-tab-wa" href={waHref} target="_blank" rel="noreferrer">
            <span className="en-tab-ico">
              <WhatsAppGlyph />
            </span>
            <span>WhatsApp</span>
          </a>
        ) : (
          <button type="button" className="en-tab" onClick={onOpenGeneralEnquire}>
            <span className="en-tab-ico">
              <UserIcon />
            </span>
            <span>Enquire</span>
          </button>
        )}
      </nav>
    </div>
  );
}

export function EllaStorefrontSkeleton() {
  return (
    <div className="en-home">
      <div className="en-skel">
        <div className="en-skel-box head" />
        <div className="en-skel-row">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i}>
              <div className="en-skel-box tall" />
              <div className="en-skel-box line" style={{ width: "70%" }} />
              <div className="en-skel-box line" style={{ width: "40%" }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
