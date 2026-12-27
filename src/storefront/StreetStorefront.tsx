/**
 * "Street" store theme: a bold black-and-white fashion storefront.
 *
 * Everything shown comes from the shop's own catalogue (logo, menus, sections,
 * products, photos), so any shop can pick it in Website → Theme. Bag, checkout,
 * live size stock, reward points and offer codes reuse the same modules as the
 * Ella'Noor theme; only the page around them is new.
 */
import { thumbImgProps } from "@/lib/photoThumbs";
import { StorefrontPolicyLinks } from "./StorefrontPolicyPage";
import {
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type TouchEvent,
} from "react";
import { parseStorefrontPath, storefrontHomePath, storefrontProductPath, storefrontProductUrl } from "@/lib/storefrontPath";
import { whatsappShareUrl } from "@/lib/storefrontShare";
import { validateEnquiryInput } from "@/lib/storefrontEnquiry";
import type {
  PublicStorefrontMenu,
  PublicStorefrontPayload,
  PublicStorefrontProduct,
  PublicStorefrontShop,
} from "@/lib/websiteTypes";
import { isNewArrivalSlug, type PublicStorefrontSection } from "@/lib/websiteSections";
import { EllaCartSheet } from "./EllaCartSheet";
import { EllaOrdersSheet } from "./EllaOrdersSheet";
import { loadSavedShopper } from "./websiteShopper";
import { shouldReopenBag } from "./websiteCheckout";
import { addToEllaCart, ellaCartCount, ellaCartLineKey, type EllaCartLine } from "./ellaCart";
import { useLockBodyScroll } from "./ellaLockBody";
import {
  applyEllaFilters,
  ELLA_DEFAULT_FILTERS,
  ellaPriceCeiling,
  toEllaStorefrontProduct,
  type EllaSortKey,
  type EllaStorefrontProduct,
} from "./ellaProduct";
import { findSize, type EllaSizeOption } from "./ellaVariants";
import { ellaWhatsAppNumber } from "./ellaWhatsApp";
import { submitStorefrontEnquiry } from "./storefrontClient";
import { StreetRatingLine, StreetReviewsContext, StreetReviewsSection } from "./StreetReviews";
import { StreetSizeHelper, useStreetSizeProfile, useStreetSizeSuggestion } from "./StreetSizeHelper";
import { TryOnButton } from "./TrialRoom";
import { StreetSpinViewer } from "./StreetSpinViewer";
import { StreetSignalsContext } from "./StreetSignals";
import { StreetRequestPanel } from "./StreetRequestPanel";
import { StreetCurrencyPicker, StreetNoticeSlider, StreetRunningStrip } from "./StreetStrips";
import {
  CURRENCY_STORAGE_KEY,
  formatShopperPrice,
  isCurrencyCode,
  parseStorefrontCurrency,
  resolveStorefrontStrips,
  type CurrencyCode,
} from "@/lib/storefrontStrips";
import { NO_STOREFRONT_REQUESTS, type StorefrontRequestKind } from "@/lib/storefrontRequests";
import {
  EMPTY_STOREFRONT_SIGNALS,
  arrivedLabel,
  indexStorefrontSignals,
  storefrontSignalFlag,
} from "@/lib/storefrontSignals";
import { hasProductSpin } from "@/lib/productSpin";
import { storefrontLocationLine } from "./storefrontTheme";
import {
  buildStreetBannerSlides,
  streetFeatureBanner,
  streetHeroRatio,
  STREET_PHONE_BANNER_MEDIA,
  streetHeroWideRatio,
  streetTargetFor,
  buildStreetNav,
  buildStreetTiles,
  parseStreetWishlist,
  restoreStreetCart,
  streetCardFlag,
  streetCartKey,
  streetNewArrivals,
  streetProductsFor,
  streetRelatedProducts,
  streetSizeFacets,
  streetWishlistKey,
  toggleStreetWishlist,
  type StreetBannerSlide,
  type StreetNavItem,
} from "./streetStore";
import { StreetVideoRail } from "./StreetVideoRail";
import { StreetShowcase } from "./StreetShowcase";
import { STOREFRONT_SHOWCASE_MAX } from "@/lib/storefrontShowcase";
import { streetSampleCatalogue, streetSampleImage, streetSampleKind } from "./streetSamples";
import {
  ZariBand,
  ZariFloat,
  ZariFooter,
  ZariHeader,
  ZariOrnament,
  ZariSocialBand,
  ZariTrustStrip,
  ZariVisit,
} from "./ZariParts";
import { useZariMotion } from "./useZariMotion";
import { useLogoColor } from "./useLogoColor";
import { useStreetNavFit, useStreetScrolled } from "./useStreetHeader";
import {
  chosenAccent,
  streetBrandPalette,
  zariBandWords,
  zariMapsUrl,
  zariMix,
  zariPalette,
  zariTagline,
  zariTrustItems,
} from "./zariTheme";
import "./ella-storefront.css";
import "./street-storefront.css";
import "./zari-storefront.css";

/** "street" is the black-and-white look; "zari" draws the same store in the boutique style. */
export type StreetLook = "street" | "zari";

type View =
  | { kind: "home" }
  | { kind: "collection"; item: StreetNavItem | null; title: string }
  | { kind: "wishlist" }
  | { kind: "product"; product: EllaStorefrontProduct };

type ListFilters = { sizes: string[]; inStockOnly: boolean; maxPrice: number | null; sort: EllaSortKey };

const NO_FILTERS: ListFilters = { sizes: [], inStockOnly: false, maxPrice: null, sort: "featured" };
const SLIDE_MS = 5000;

const SORT_OPTIONS: Array<{ value: EllaSortKey; label: string }> = [
  { value: "featured", label: "Featured" },
  { value: "newest", label: "Newest" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
];

function readStorage(kind: "local" | "session", key: string): string | null {
  try {
    return (kind === "local" ? window.localStorage : window.sessionStorage).getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(kind: "local" | "session", key: string, value: string): void {
  try {
    (kind === "local" ? window.localStorage : window.sessionStorage).setItem(key, value);
  } catch {
    /* storage blocked — wishlist / bag just last for this visit */
  }
}

/* --- icons ---------------------------------------------------------------- */

function Icon({ children, filled = false }: { children: ReactNode; filled?: boolean }) {
  return (
    <svg
      className="st-icon"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const MenuIcon = () => (
  <Icon>
    <path d="M4 7h16M4 12h16M4 17h10" />
  </Icon>
);
const SearchIcon = () => (
  <Icon>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4.5 4.5" />
  </Icon>
);
const HeartIcon = ({ filled = false }: { filled?: boolean }) => (
  <Icon filled={filled}>
    <path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z" />
  </Icon>
);
const BagIcon = () => (
  <Icon>
    <path d="M5.5 8h13l-1 12h-11l-1-12Z" />
    <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
  </Icon>
);
const OrdersIcon = () => (
  <Icon>
    <path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2v-17Z" />
    <path d="M9 8.5h6M9 12h6M9 15.5h3" />
  </Icon>
);
const HomeIcon = () => (
  <Icon>
    <path d="M4 11 12 4l8 7v9h-5.5v-5.5h-5V20H4v-9Z" />
  </Icon>
);
const GridIcon = () => (
  <Icon>
    <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />
  </Icon>
);
const CloseIcon = () => (
  <Icon>
    <path d="m6 6 12 12M18 6 6 18" />
  </Icon>
);
const ArrowIcon = () => (
  <Icon>
    <path d="M5 12h14m-5-5 5 5-5 5" />
  </Icon>
);
const PlusIcon = () => (
  <Icon>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);

/** In stock (or stock not disclosed): live rows never push a product that cannot be bought. */
function isBuyable(product: EllaStorefrontProduct): boolean {
  return product.available > 0 || !product.availableKnown;
}

/* --- product card --------------------------------------------------------- */

/**
 * The price line: with the store-wide discount (Website → Theme) the old price is struck through
 * and the offer ("₹300 off") follows the new price.
 */
function StreetPrice({ product, className }: { product: EllaStorefrontProduct; className: string }) {
  if (!product.priceLabel) return <span className={className}>Price on request</span>;
  if (!product.originalPriceLabel) return <span className={className}>{product.priceLabel}</span>;
  return (
    <span className={`${className} st-price-deal`}>
      <span className="st-price-now">{product.priceLabel}</span>
      <s className="st-price-was" aria-label={`Was ${product.originalPriceLabel}`}>
        {product.originalPriceLabel}
      </s>
      {product.discountLabel ? <span className="st-price-off">{product.discountLabel}</span> : null}
    </span>
  );
}

function StreetCard({
  product,
  wished,
  onOpen,
  onWish,
  onQuickAdd,
  everyRank = false,
  arrivedText,
}: {
  product: EllaStorefrontProduct;
  wished: boolean;
  onOpen: (product: EllaStorefrontProduct) => void;
  onWish: (product: EllaStorefrontProduct) => void;
  onQuickAdd: (product: EllaStorefrontProduct) => void;
  /** Best-seller row: show the rank on every card, not only the top three. */
  everyRank?: boolean;
  /** Just-arrived row: "Arrived today" instead of the usual live flag. */
  arrivedText?: string | null;
}) {
  const flag = streetCardFlag(product);
  const signals = useContext(StreetSignalsContext);
  // Stock comes first: a sold-out or nearly gone product says that, not "Selling fast".
  const live =
    flag === "sold-out" || flag === "few-left"
      ? null
      : arrivedText
        ? ({ kind: "arrived", text: arrivedText } as const)
        : storefrontSignalFlag(product.productId, signals, everyRank);
  const [photo, alt] = product.images;
  const sizes = product.sizes.filter((s) => s.inStock && s.label !== "FS").map((s) => s.label);
  return (
    <article className="st-card">
      <div className="st-card-media">
        <button type="button" className="st-card-open" onClick={() => onOpen(product)} aria-label={product.name}>
          {photo ? (
            <img className="st-card-img" {...thumbImgProps(photo)} alt={product.name} loading="lazy" decoding="async" />
          ) : (
            <span className="st-card-empty">Photo coming soon</span>
          )}
          {alt ? <img className="st-card-img st-card-alt" {...thumbImgProps(alt)} alt="" loading="lazy" decoding="async" aria-hidden="true" /> : null}
        </button>
        {live ? <span className={`st-flag st-flag-${live.kind}`}>{live.text}</span> : null}
        {!live && flag === "new" ? <span className="st-flag st-flag-new">New</span> : null}
        {flag === "few-left" ? <span className="st-flag st-flag-few">Few left</span> : null}
        {flag === "sold-out" ? <span className="st-flag st-flag-out">Sold out</span> : null}
        <button
          type="button"
          className={`st-card-wish${wished ? " st-on" : ""}`}
          aria-pressed={wished}
          aria-label={wished ? "Remove from wishlist" : "Add to wishlist"}
          onClick={() => onWish(product)}
        >
          <HeartIcon filled={wished} />
        </button>
        {product.available > 0 ? (
          <button type="button" className="st-card-add" aria-label={`Quick add ${product.name}`} onClick={() => onQuickAdd(product)}>
            <PlusIcon />
          </button>
        ) : null}
      </div>
      <button type="button" className="st-card-body" onClick={() => onOpen(product)}>
        <span className="st-card-name">{product.name}</span>
        <StreetPrice product={product} className="st-card-price" />
        <StreetRatingLine productId={product.productId} />
        {sizes.length > 0 ? <span className="st-card-sizes">{sizes.slice(0, 7).join(" · ")}</span> : null}
      </button>
    </article>
  );
}

/* --- sheets --------------------------------------------------------------- */

function StreetSheet({
  title,
  eyebrow,
  onClose,
  children,
}: {
  title: string;
  eyebrow?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useLockBodyScroll(true);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <button type="button" className="ella-scrim" aria-label="Close" onClick={onClose} />
      <section className="ella-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="ella-sheet-scroll">
          <div className="ella-sheet-head">
            <div>
              {eyebrow ? <div className="ella-eyebrow">{eyebrow}</div> : null}
              <h2 className="ella-display ella-sheet-name">{title}</h2>
            </div>
            <button type="button" className="ella-close" onClick={onClose} aria-label="Close">
              ×
            </button>
          </div>
          {children}
        </div>
      </section>
    </>
  );
}

function StreetEnquiryForm({
  slug,
  product,
  shopName,
  shopWhatsApp,
}: {
  slug: string;
  product: EllaStorefrontProduct | null;
  shopName: string;
  shopWhatsApp: string | null;
}) {
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const waText = product
    ? `Hi ${shopName}, I would like to ask about ${product.name} (${product.code})${product.priceLabel ? ` — ${product.priceLabel}` : ""}.`
    : `Hi ${shopName}, I have a question about your store.`;
  const waHref = shopWhatsApp ? whatsappShareUrl(waText, shopWhatsApp) : null;

  if (done) {
    return (
      <div className="ella-success" role="status">
        <div className="ella-display ella-success-title">Thank you</div>
        <p>{shopName} has your message and will contact you on the number you gave.</p>
        {waHref ? (
          <a className="ella-btn ella-btn-outline" href={waHref} target="_blank" rel="noreferrer">
            Also message on WhatsApp
          </a>
        ) : null}
      </div>
    );
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const composed = [product ? `[${product.code}] ${product.name}` : "", message].filter(Boolean).join(" · ");
    const checked = validateEnquiryInput({
      customerName,
      customerPhone,
      message: composed,
      productId: product?.productId,
    });
    if (checked.ok === false) {
      setError(checked.error);
      return;
    }
    setSubmitting(true);
    try {
      const result = await submitStorefrontEnquiry({
        slug,
        customerName: checked.value.customerName,
        customerPhone: checked.value.customerPhone,
        message: checked.value.message,
        productId: checked.value.productId,
      });
      if (!result.ok) {
        setError(result.status === 429 ? "Too many messages. Please try again later." : result.error || "Could not send");
        return;
      }
      setDone(true);
    } catch {
      setError("Could not send your message. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="ella-form" onSubmit={onSubmit}>
      <label>
        <span>Name</span>
        <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} required autoComplete="name" />
      </label>
      <label>
        <span>Phone / WhatsApp</span>
        <input
          value={customerPhone}
          onChange={(e) => setCustomerPhone(e.target.value)}
          required
          inputMode="tel"
          autoComplete="tel"
        />
      </label>
      <label>
        <span>Message (optional)</span>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} />
      </label>
      {error ? <p className="ella-error">{error}</p> : null}
      <div className="ella-form-actions">
        <button type="submit" className="ella-btn" disabled={submitting}>
          {submitting ? "Sending" : "Send message"}
        </button>
        {waHref ? (
          <a className="ella-btn ella-btn-outline" href={waHref} target="_blank" rel="noreferrer">
            WhatsApp
          </a>
        ) : null}
      </div>
    </form>
  );
}

/* --- product page --------------------------------------------------------- */

function StreetProductPage({
  product,
  orgSlug,
  shopName,
  shopWhatsApp,
  cart,
  wished,
  related,
  wishlist,
  sizeHelper,
  trialRoom = false,
  look,
  requests,
  onBack,
  onAdd,
  onWish,
  onEnquire,
  onOpen,
  onQuickAdd,
}: {
  product: EllaStorefrontProduct;
  /** AI Trial Room switched on by the shop: "Try it on" above the buy buttons. */
  trialRoom?: boolean;
  /** "Find my size" settings; undefined or switched off hides the helper. */
  sizeHelper?: PublicStorefrontPayload["sizeHelper"];
  /** Which of "Reserve & try in store" / "Tell me when it's back" the store may offer. */
  requests: { reserve: boolean; restock: boolean };
  /** "Complete the look": products most often billed together with this one at the shop. */
  look: EllaStorefrontProduct[];
  orgSlug: string;
  shopName: string;
  shopWhatsApp: string | null;
  cart: EllaCartLine[];
  wished: boolean;
  related: EllaStorefrontProduct[];
  wishlist: string[];
  onBack: () => void;
  onAdd: (product: EllaStorefrontProduct, size: EllaSizeOption | null, qty: number, thenCheckout: boolean) => void;
  onWish: (product: EllaStorefrontProduct) => void;
  onEnquire: (product: EllaStorefrontProduct) => void;
  onOpen: (product: EllaStorefrontProduct) => void;
  onQuickAdd: (product: EllaStorefrontProduct) => void;
}) {
  // With more than one size on sale the shopper picks the size: nothing is picked for them,
  // so a tap on "Add to bag" can never put a size in the bag that they did not choose.
  const mustPickSize = product.sizes.filter((s) => s.inStock).length > 1;
  const startLabel = mustPickSize ? null : product.defaultSize?.label ?? null;
  const [sizeLabel, setSizeLabel] = useState<string | null>(startLabel);
  const [sizeNudge, setSizeNudge] = useState(false);
  const [qty, setQty] = useState(1);
  const [open, setOpen] = useState<"description" | "details" | "help" | null>("description");
  const [copied, setCopied] = useState(false);
  const [requestKind, setRequestKind] = useState<StorefrontRequestKind | null>(null);

  // "Find my size": a shopper who has given their details gets their size picked on every product.
  const [sizeProfile, saveSizeProfile] = useStreetSizeProfile();
  const { scale: sizeScale, suggestion: sizeSuggestion } = useStreetSizeSuggestion(product, sizeHelper, sizeProfile);
  const suggestedLabel = useRef<string | null>(null);
  suggestedLabel.current =
    sizeSuggestion && !sizeSuggestion.beyondRange && product.sizes.some((s) => s.label === sizeSuggestion.label && s.inStock)
      ? sizeSuggestion.label
      : null;

  useEffect(() => {
    setSizeLabel(suggestedLabel.current ?? startLabel);
    setSizeNudge(false);
    setQty(1);
    setOpen("description");
    setCopied(false);
    setRequestKind(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.productId, product.defaultSize]);

  const size = useMemo(
    () => findSize(product.sizes, sizeLabel) ?? (mustPickSize ? null : product.defaultSize),
    [product.sizes, product.defaultSize, sizeLabel, mustPickSize],
  );
  const needsSize = mustPickSize && !size;
  const canBuy = Boolean(size?.inStock);
  const maxQty = size && size.availableKnown ? Math.max(1, size.available) : 5;
  const inBag = cart.find((line) => line.key === ellaCartLineKey(product.productId, size?.label ?? null))?.qty ?? 0;
  const anyInStock = product.sizes.some((s) => s.inStock);
  const canReserve = requests.reserve && canBuy && Boolean(size?.variantId);
  const canRestock = requests.restock && !!size && !size.inStock && Boolean(size.variantId);
  const oneSize = product.sizes.length === 1 && product.sizes[0].label === "FS";

  useEffect(() => {
    setQty((current) => Math.min(Math.max(1, current), maxQty));
  }, [maxQty]);

  // Live notes from the shop's own bills and purchases (only while it can still be bought).
  const signals = useContext(StreetSignalsContext);
  const liveNotes: Array<{ kind: "best" | "fast" | "arrived"; text: string }> = [];
  if (anyInStock) {
    const rank = signals.rank.get(product.productId);
    if (rank) liveNotes.push({ kind: "best", text: `#${rank} best seller this week` });
    if (signals.fast.has(product.productId)) liveNotes.push({ kind: "fast", text: "Selling fast" });
    const arrived = signals.arrived.has(product.productId) ? arrivedLabel(signals.arrived.get(product.productId) ?? null) : null;
    if (arrived) liveNotes.push({ kind: "arrived", text: arrived });
  }

  // 360° view: shown first in the gallery when the shop uploaded enough photos around the product.
  const spin = hasProductSpin(product.spin);
  // A listing with a spin but no photo uses the first frame on its card; do not repeat it here.
  const photos = spin ? product.images.filter((src) => src !== product.spin[0]) : product.images;
  const galleryRef = useRef<HTMLDivElement | null>(null);

  const url = storefrontProductUrl(orgSlug, product.productId);
  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: product.name, text: `${product.name} — ${shopName}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      /* share sheet closed or clipboard blocked */
    }
  };
  const waHref = shopWhatsApp
    ? whatsappShareUrl(`Hi ${shopName}, I would like to ask about ${product.name} (${product.code}). ${url}`, shopWhatsApp)
    : null;

  const stockLine = !anyInStock
    ? "Sold out online right now"
    : needsSize
      ? sizeNudge
        ? "Please select a size first"
        : "In stock · select your size"
      : !canBuy
      ? "Sold out in this size"
      : size?.low
        ? `Only ${size.available} left${oneSize ? "" : ` in ${size.label}`}`
        : "In stock";

  const section = (id: "description" | "details" | "help", title: string, body: ReactNode) => (
    <div className="st-acc">
      <button type="button" className="st-acc-head" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>
        <span>{title}</span>
        <span aria-hidden="true">{open === id ? "–" : "+"}</span>
      </button>
      {open === id ? <div className="st-acc-body">{body}</div> : null}
    </div>
  );

  return (
    <div className="st-pdp-wrap">
      <button type="button" className="st-back" onClick={onBack}>
        ← Back
      </button>
      <div className="st-pdp">
        <div
          className={`st-gallery${photos.length + (spin ? 1 : 0) > 1 ? " st-gallery-multi" : ""}`}
          ref={galleryRef}
        >
          {spin ? (
            <StreetSpinViewer
              key={product.productId}
              frames={product.spin}
              name={product.name}
              onMorePhotos={
                photos.length > 0
                  ? () => {
                      const el = galleryRef.current;
                      el?.scrollBy({ left: el.clientWidth * 0.86, behavior: "smooth" });
                    }
                  : undefined
              }
            />
          ) : null}
          {photos.length > 0 ? (
            photos.slice(0, 6).map((src, i) => (
              <div className="st-gallery-item" key={src}>
                <img src={src} alt={i === 0 ? product.name : ""} loading={i === 0 && !spin ? "eager" : "lazy"} decoding="async" />
              </div>
            ))
          ) : spin ? null : (
            <div className="st-gallery-item st-gallery-empty">Photo coming soon</div>
          )}
        </div>

        <div className="st-pdp-info">
          {product.sectionLabel || product.sourceCategory ? (
            <span className="st-eyebrow">{product.sectionLabel || product.sourceCategory}</span>
          ) : null}
          <h1 className="st-pdp-name">{product.name}</h1>
          <StreetRatingLine
            productId={product.productId}
            detailed
            onClick={() => document.getElementById("st-reviews")?.scrollIntoView({ behavior: "smooth", block: "start" })}
          />
          <div className="st-pdp-price">
            <StreetPrice product={product} className="st-pdp-price-line" />
          </div>
          {liveNotes.length > 0 ? (
            <div className="st-pdp-live">
              {liveNotes.map((note) => (
                <span key={note.text} className={`st-pdp-live-chip st-flag-${note.kind}`}>
                  {note.text}
                </span>
              ))}
            </div>
          ) : null}

          {!oneSize ? (
            <>
              <div className="st-pdp-label">Select size</div>
              <div className="st-sizes" role="group" aria-label="Select size">
                {product.sizes.map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    className={`st-size${option.label === size?.label ? " st-on" : ""}${option.inStock ? "" : " st-out"}`}
                    aria-pressed={option.label === size?.label}
                    // A sold-out size can be picked only to ask to be told when it is back.
                    disabled={!option.inStock && !(requests.restock && option.variantId)}
                    onClick={() => {
                      setSizeLabel(option.label);
                      setSizeNudge(false);
                      setRequestKind(null);
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {sizeScale && sizeHelper ? (
                <StreetSizeHelper
                  key={product.productId}
                  sizes={product.sizes}
                  scale={sizeScale}
                  suggestion={sizeSuggestion}
                  config={sizeHelper}
                  profile={sizeProfile}
                  onSaveProfile={saveSizeProfile}
                  onPick={(label) => {
                    setSizeLabel(label);
                    setSizeNudge(false);
                  }}
                />
              ) : null}
            </>
          ) : null}
          <div
            className={`st-stock${(canBuy && !size?.low) || (needsSize && !sizeNudge) ? "" : " st-stock-warn"}`}
            role={needsSize && sizeNudge ? "alert" : undefined}
          >
            {stockLine}
          </div>

          {canBuy ? (
            <div className="st-qty" aria-label="Quantity">
              <button type="button" onClick={() => setQty((n) => Math.max(1, n - 1))} aria-label="Less" disabled={qty <= 1}>
                −
              </button>
              <span>{qty}</span>
              <button type="button" onClick={() => setQty((n) => Math.min(maxQty, n + 1))} aria-label="More" disabled={qty >= maxQty}>
                +
              </button>
            </div>
          ) : null}

          <TryOnButton
            enabled={trialRoom}
            slug={orgSlug}
            productId={product.productId}
            productName={product.name}
            productCategory={product.sourceCategory}
            productPhoto={product.images[0]}
            className="st-btn st-btn-wide st-tryon-btn"
          />

          <div className="st-pdp-actions">
            {needsSize ? (
              <>
                <button type="button" className="st-btn st-btn-solid" onClick={() => setSizeNudge(true)}>
                  Select size
                </button>
                <button type="button" className="st-btn" onClick={() => setSizeNudge(true)}>
                  Buy now
                </button>
              </>
            ) : canBuy ? (
              <>
                <button type="button" className="st-btn st-btn-solid" onClick={() => onAdd(product, size, qty, false)}>
                  {inBag > 0 ? `Add to bag · ${inBag} in bag` : "Add to bag"}
                </button>
                <button type="button" className="st-btn" onClick={() => onAdd(product, size, qty, true)}>
                  Buy now
                </button>
              </>
            ) : (
              <>
                {canRestock ? (
                  <button type="button" className="st-btn st-btn-solid st-btn-wide" onClick={() => setRequestKind("restock")}>
                    Tell me when it's back
                  </button>
                ) : null}
                <button
                  type="button"
                  className={`st-btn${canRestock ? "" : " st-btn-solid"}`}
                  onClick={() => onEnquire(product)}
                >
                  Ask the shop about this style
                </button>
              </>
            )}
            <button
              type="button"
              className={`st-btn st-btn-icon${wished ? " st-on" : ""}`}
              aria-pressed={wished}
              aria-label={wished ? "Remove from wishlist" : "Add to wishlist"}
              onClick={() => onWish(product)}
            >
              <HeartIcon filled={wished} />
            </button>
          </div>

          {requestKind && size?.variantId ? (
            <StreetRequestPanel
              key={`${requestKind}-${size.variantId}`}
              kind={requestKind}
              slug={orgSlug}
              productId={product.productId}
              variantId={size.variantId}
              sizeLabel={oneSize ? "this piece" : size.label}
              shopName={shopName}
              onClose={() => setRequestKind(null)}
            />
          ) : null}

          <div className="st-pdp-links">
            {canReserve ? (
              <button type="button" className="st-link" onClick={() => setRequestKind("reserve")}>
                Reserve &amp; try in store
              </button>
            ) : null}
            <button type="button" className="st-link" onClick={share}>
              {copied ? "Link copied" : "Share"}
            </button>
            {waHref ? (
              <a className="st-link" href={waHref} target="_blank" rel="noreferrer">
                Ask on WhatsApp
              </a>
            ) : null}
          </div>

          {product.description ? section("description", "Description", <p>{product.description}</p>) : null}
          {section(
            "details",
            "Product details",
            <dl className="st-spec">
              <dt>Style code</dt>
              <dd>{product.code}</dd>
              {product.sourceCategory ? (
                <>
                  <dt>Category</dt>
                  <dd>{product.sourceCategory}</dd>
                </>
              ) : null}
              {!oneSize ? (
                <>
                  <dt>Sizes in stock</dt>
                  <dd>{product.sizes.filter((s) => s.inStock).map((s) => s.label).join(", ") || "None right now"}</dd>
                </>
              ) : null}
            </dl>,
          )}
          {section(
            "help",
            "Need help?",
            <p>
              Stock shown here is live from the shop.{" "}
              <button type="button" className="st-link" onClick={() => onEnquire(product)}>
                Send {shopName} a message
              </button>{" "}
              about size, delivery or returns.
            </p>,
          )}
        </div>
      </div>

      {look.length > 0 ? (
        <section className="st-section st-look">
          <div className="st-section-head">
            <div>
              <h2 className="st-h2">Complete the look</h2>
              <p className="st-section-sub">Often bought together at the shop</p>
            </div>
          </div>
          <div className="st-rail">
            {look.map((p) => (
              <StreetCard
                key={p.productId}
                product={p}
                wished={wishlist.includes(p.productId)}
                onOpen={onOpen}
                onWish={onWish}
                onQuickAdd={onQuickAdd}
              />
            ))}
          </div>
        </section>
      ) : null}

      <StreetReviewsSection productId={product.productId} />

      {related.length > 0 ? (
        <section className="st-section">
          <div className="st-section-head">
            <h2 className="st-h2">You may also like</h2>
          </div>
          <div className="st-rail">
            {related.map((p) => (
              <StreetCard
                key={p.productId}
                product={p}
                wished={wishlist.includes(p.productId)}
                onOpen={onOpen}
                onWish={onWish}
                onQuickAdd={onQuickAdd}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

/* --- root ----------------------------------------------------------------- */

export function StreetStorefront({
  shop,
  orgSlug,
  products,
  sections = [],
  menus = [],
  initialProductId,
  banners = [],
  videos = [],
  showcase = true,
  reviews,
  sizeHelper,
  trialRoom = false,
  signals,
  requests,
  strips,
  currency,
  look = "street",
}: {
  /** Which look to draw the store in (Website → Theme). */
  look?: StreetLook;
  /** AI Trial Room (Website → Theme); off unless the shop switched it on. */
  trialRoom?: boolean;
  shop: PublicStorefrontShop;
  orgSlug: string;
  /** Banner images from Website → Theme; empty shows the sample banners. */
  banners?: PublicStorefrontPayload["banners"];
  /** Shop videos from Website → Theme ("Watch & shop" row); none hides the row. */
  videos?: PublicStorefrontPayload["videos"];
  /** Product slideshow on the home page (Website → Theme); false hides it. */
  showcase?: boolean;
  /** Notice strips saved in Website → Theme; a strip never set uses lines from the shop's details. */
  strips?: PublicStorefrontPayload["strips"];
  /** Currency picker (bottom left) and the shop's rates; undefined = on with the starting rates. */
  currency?: PublicStorefrontPayload["currency"];
  /** "Reserve & try in store" / "Tell me when it's back"; undefined offers neither. */
  requests?: PublicStorefrontPayload["requests"];
  /** Best sellers, selling fast, just arrived and bought together, from the shop's own bills. */
  signals?: PublicStorefrontPayload["signals"];
  /** "Find my size" on product pages (Website → Theme); undefined or switched off hides it. */
  sizeHelper?: PublicStorefrontPayload["sizeHelper"];
  /** Stars and shop-approved customer reviews by product id; none hides every rating. */
  reviews?: PublicStorefrontPayload["reviews"];
  products: PublicStorefrontProduct[];
  sections?: PublicStorefrontSection[];
  menus?: PublicStorefrontMenu[];
  initialProductId: string | null;
}) {
  // A store with nothing published shows a sample catalogue so the theme can be seen working.
  const sampleMode = products.length === 0;
  const zari = look === "zari";
  const rootRef = useRef<HTMLDivElement | null>(null);
  useZariMotion(rootRef, zari);
  useStreetScrolled(rootRef, !zari);
  // The store's colour: the accent picked in Website → Store profile, else the logo's own colour.
  const logoColor = useLogoColor(orgSlug, shop.logo_url, !chosenAccent(shop.theme_accent_color));
  const streetBrand = useMemo(
    () => (zari ? null : streetBrandPalette(shop.theme_accent_color, logoColor)),
    [zari, shop.theme_accent_color, logoColor],
  );
  // The stylesheets read these. Street with no accent and no coloured logo sets none (black and white).
  const rootStyle = useMemo(() => {
    if (zari) {
      const palette = zariPalette(shop.theme_accent_color, logoColor);
      return {
        "--zr-accent": palette.accent,
        "--zr-accent-deep": palette.deep,
        "--zr-on-accent": palette.onAccent,
        "--zr-blush": palette.tint,
        "--zr-night": palette.night,
      } as CSSProperties;
    }
    if (!streetBrand) return undefined;
    return {
      "--st-brand": streetBrand.deep,
      "--st-brand-night": streetBrand.night,
      "--st-brand-tint": streetBrand.tint,
      "--st-brand-line": zariMix(streetBrand.accent, "#ffffff", 0.3),
    } as CSSProperties;
  }, [zari, shop.theme_accent_color, logoColor, streetBrand]);
  // Shopper's currency (bottom-left picker). Rupees unless they chose another; remembered here.
  const currencyConfig = useMemo(() => currency ?? parseStorefrontCurrency(null), [currency]);
  const [shopperCurrency, setShopperCurrency] = useState<CurrencyCode>(() => {
    const saved = readStorage("local", CURRENCY_STORAGE_KEY);
    return isCurrencyCode(saved) ? saved : "INR";
  });
  const activeCurrency: CurrencyCode = currencyConfig.enabled ? shopperCurrency : "INR";
  const chooseCurrency = (code: CurrencyCode) => {
    setShopperCurrency(code);
    writeStorage("local", CURRENCY_STORAGE_KEY, code);
  };
  const reviewMap = useMemo(() => (sampleMode ? {} : reviews || {}), [reviews, sampleMode]);
  const items = useMemo(
    () =>
      (sampleMode ? streetSampleCatalogue() : products).map((raw) => {
        const converted = toEllaStorefrontProduct(raw);
        // Another currency changes only the label; the bag and checkout stay in rupees.
        const product =
          activeCurrency === "INR"
            ? converted
            : {
                ...converted,
                priceLabel: formatShopperPrice(converted.price, activeCurrency, currencyConfig),
                originalPriceLabel:
                  converted.originalPrice != null
                    ? formatShopperPrice(converted.originalPrice, activeCurrency, currencyConfig)
                    : "",
              };
        // No photo yet: the first 360° frame if there is one, else a drawn sample picture
        // (captioned as such) instead of an empty box.
        if (product.images.length === 0 && hasProductSpin(product.spin)) return { ...product, images: [product.spin[0]] };
        return product.images.length > 0
          ? product
          : {
              ...product,
              images: [streetSampleImage(streetSampleKind(product.name, product.sourceCategory), product.productId)],
            };
      }),
    [products, sampleMode, activeCurrency, currencyConfig],
  );
  const findById = useCallback(
    (id: string | null) => (id ? items.find((p) => p.productId === id || p.id === id) || null : null),
    [items],
  );
  const nav = useMemo(() => buildStreetNav(menus, sections, items), [menus, sections, items]);
  const tiles = useMemo(() => buildStreetTiles(nav, items, 12), [nav, items]);
  const slides = useMemo(() => buildStreetBannerSlides(banners || [], nav, items), [banners, nav, items]);
  // Slideshow: in-stock products that have a photo, newest first, a couple of dozen at most.
  const showcaseItems = useMemo(
    () =>
      showcase
        ? [...items]
            .filter((p) => p.images.length > 0 && (p.available > 0 || !p.availableKnown || p.madeToOrder))
            .sort((a, b) => b.displayOrder - a.displayOrder)
            .slice(0, STOREFRONT_SHOWCASE_MAX)
            .map((p) => ({
              id: p.productId,
              name: p.name,
              priceLabel: p.priceLabel,
              image: p.images[0],
              flag: streetCardFlag(p) === "new" ? "New" : null,
            }))
        : [],
    [items, showcase],
  );
  const reels = useMemo(
    () =>
      (videos || []).map((v) => {
        const target = streetTargetFor(v.target, nav, `video:${v.id}`);
        // "Shop the look": tagged products that are still published.
        const products = (v.product_ids || [])
          .map((id) => findById(id))
          .filter((p): p is NonNullable<typeof p> => !!p)
          .map((p) => ({ id: p.productId, name: p.name, priceLabel: p.priceLabel, image: p.images[0] ?? null }));
        return {
          id: v.id,
          video_url: v.video_url,
          caption: v.caption,
          shopLabel: target ? target.label : null,
          target,
          products,
        };
      }),
    [videos, nav, findById],
  );
  const newArrivals = useMemo(() => streetNewArrivals(items), [items]);
  // Live signals never apply to the sample catalogue.
  const liveSignals = sampleMode || !signals ? EMPTY_STOREFRONT_SIGNALS : signals;
  const signalIndex = useMemo(() => indexStorefrontSignals(liveSignals), [liveSignals]);
  // Best sellers this week: a row only when at least three are still in stock.
  const bestSellers = useMemo(() => {
    const list = liveSignals.bestSellers.map((id) => findById(id)).filter((p): p is EllaStorefrontProduct => !!p && isBuyable(p));
    return list.length >= 3 ? list : [];
  }, [liveSignals, findById]);
  // Just arrived: stock from purchase bills entered this week, newest first.
  const justArrived = useMemo(() => {
    const list = liveSignals.justArrived
      .map((a) => ({ product: findById(a.productId), at: a.at }))
      .filter((a): a is { product: EllaStorefrontProduct; at: string | null } => !!a.product && isBuyable(a.product));
    return list.length >= 2 ? list : [];
  }, [liveSignals, findById]);
  const lookFor = useCallback(
    (product: EllaStorefrontProduct) =>
      (liveSignals.boughtTogether[product.productId] || [])
        .map((id) => findById(id))
        .filter((p): p is EllaStorefrontProduct => !!p && p.productId !== product.productId && isBuyable(p)),
    [liveSignals, findById],
  );

  const [view, setView] = useState<View>(() => {
    const first = findById(initialProductId);
    return first ? { kind: "product", product: first } : { kind: "home" };
  });
  const listViewRef = useRef<View>({ kind: "home" });
  const [filters, setFilters] = useState<ListFilters>(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [slide, setSlide] = useState(0);
  // Width ÷ height of the first banner photo as shown (its tall phone photo on a phone): the
  // banner keeps that shape, so a phone shows the whole photo instead of cutting its sides
  // (streetHeroRatio). The photo loads again when the window crosses the phone width.
  const [heroRatio, setHeroRatio] = useState<number | null>(null);
  const [cart, setCart] = useState<EllaCartLine[]>([]);
  // Back from a UPI app (the page may have reloaded): show the order just placed.
  const [cartOpen, setCartOpen] = useState(() => shouldReopenBag(orgSlug));
  const [ordersOpen, setOrdersOpen] = useState(false);
  // Shopper who ordered from this phone/computer before ("My orders" shows their orders).
  const [shopperName, setShopperName] = useState(() => loadSavedShopper(orgSlug)?.customerName ?? null);
  const [quickAdd, setQuickAdd] = useState<EllaStorefrontProduct | null>(null);
  const [enquiry, setEnquiry] = useState<{ product: EllaStorefrontProduct | null } | null>(null);
  const [wishlist, setWishlist] = useState<string[]>(() => parseStreetWishlist(readStorage("local", streetWishlistKey(orgSlug))));
  const [toast, setToast] = useState<string | null>(null);
  const [pageWidth, setPageWidth] = useState(() => window.innerWidth);
  const navColumnRef = useRef<HTMLDivElement | null>(null);
  const navGhostRef = useRef<HTMLDivElement | null>(null);
  const cartRestoredRef = useRef(false);
  const touchXRef = useRef(0);

  const shopName = shop.display_name || shop.name;
  const shopWa = ellaWhatsAppNumber(shop.whatsapp_number) || null;
  const cartCount = ellaCartCount(cart);

  /* bag survives a reload and a new tab (in-app browsers often reopen the store after the shopper
     pays in a UPI app); re-checked against live stock once the catalogue is in */
  useEffect(() => {
    if (cartRestoredRef.current || items.length === 0) return;
    cartRestoredRef.current = true;
    const saved = restoreStreetCart(
      readStorage("local", streetCartKey(orgSlug)) ?? readStorage("session", streetCartKey(orgSlug)),
      items,
    );
    if (saved.length > 0) setCart(saved);
  }, [items, orgSlug]);

  useEffect(() => {
    if (!cartRestoredRef.current) return;
    writeStorage("local", streetCartKey(orgSlug), JSON.stringify(cart));
  }, [cart, orgSlug]);

  useEffect(() => {
    writeStorage("local", streetWishlistKey(orgSlug), JSON.stringify(wishlist));
  }, [wishlist, orgSlug]);

  /* a background catalogue refresh must not leave a stale product on the page */
  useEffect(() => {
    setView((current) => {
      if (current.kind !== "product") return current;
      const fresh = findById(current.product.productId);
      return fresh ? { kind: "product", product: fresh } : { kind: "home" };
    });
  }, [findById]);

  useEffect(() => {
    const onResize = () => setPageWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    const locked = menuOpen || searchOpen || filtersOpen;
    document.body.style.overflow = locked ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen, searchOpen, filtersOpen]);

  useEffect(() => {
    if (view.kind !== "home" || slides.length < 2 || menuOpen || searchOpen) return;
    const id = window.setInterval(() => setSlide((n) => (n + 1) % slides.length), SLIDE_MS);
    return () => window.clearInterval(id);
  }, [view.kind, slides.length, menuOpen, searchOpen]);

  const closeOverlays = () => {
    setMenuOpen(false);
    setSearchOpen(false);
    setFiltersOpen(false);
    setQuickAdd(null);
  };

  const goList = useCallback(
    (next: View) => {
      listViewRef.current = next;
      setView(next);
      setFilters(NO_FILTERS);
      setMenuOpen(false);
      setSearchOpen(false);
      setFiltersOpen(false);
      setQuickAdd(null);
      if (parseStorefrontPath(window.location.pathname)?.productId) {
        window.history.pushState({}, "", storefrontHomePath(orgSlug));
      }
      window.scrollTo({ top: 0 });
    },
    [orgSlug],
  );

  const goHome = () => goList({ kind: "home" });
  const goCollection = (item: StreetNavItem | null, title?: string) =>
    goList({ kind: "collection", item, title: title || item?.label || "All products" });

  const openProduct = (product: EllaStorefrontProduct) => {
    closeOverlays();
    setView({ kind: "product", product });
    window.history.pushState({ streetProduct: product.productId }, "", storefrontProductPath(orgSlug, product.productId));
    window.scrollTo({ top: 0 });
  };

  const backFromProduct = () => {
    setView(listViewRef.current);
    window.history.pushState({}, "", storefrontHomePath(orgSlug));
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    const onPop = () => {
      const parsed = parseStorefrontPath(window.location.pathname);
      const product = findById(parsed?.productId || null);
      setView(product ? { kind: "product", product } : listViewRef.current);
      setCartOpen(false);
      setEnquiry(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [findById]);

  const toggleWish = (product: EllaStorefrontProduct) => {
    setToast(wishlist.includes(product.productId) ? "Removed from wishlist" : "Saved to wishlist");
    setWishlist((list) => toggleStreetWishlist(list, product.productId));
  };

  const addToBag = (product: EllaStorefrontProduct, size: EllaSizeOption | null, qty: number, thenCheckout: boolean) => {
    if (sampleMode) {
      setQuickAdd(null);
      setToast("Sample product — not for sale");
      return;
    }
    if (!size?.inStock) return;
    setCart((current) => addToEllaCart(current, product, size, qty));
    setQuickAdd(null);
    if (thenCheckout) setCartOpen(true);
    else setToast(`Added to bag${size.label !== "FS" ? ` · ${size.label}` : ""}`);
  };

  const startQuickAdd = (product: EllaStorefrontProduct) => {
    const buyable = product.sizes.filter((s) => s.inStock);
    if (buyable.length === 1) addToBag(product, buyable[0], 1, false);
    else setQuickAdd(product);
  };

  const cardProps = { onOpen: openProduct, onWish: toggleWish, onQuickAdd: startQuickAdd };
  const card = (p: EllaStorefrontProduct) => (
    <StreetCard key={p.productId} product={p} wished={wishlist.includes(p.productId)} {...cardProps} />
  );

  /* collection ------------------------------------------------------------- */
  const collectionBase = useMemo(
    () => (view.kind === "collection" ? streetProductsFor(items, view.item) : []),
    [items, view],
  );
  const collectionSort: EllaSortKey =
    view.kind === "collection" && filters.sort === "featured" && view.item ? view.item.sort : filters.sort;
  const collection = useMemo(
    () =>
      applyEllaFilters(collectionBase, {
        ...ELLA_DEFAULT_FILTERS,
        sizes: filters.sizes,
        inStockOnly: filters.inStockOnly,
        maxPrice: filters.maxPrice,
        sort: collectionSort,
      }),
    [collectionBase, filters, collectionSort],
  );
  const sizeFacets = useMemo(() => streetSizeFacets(collectionBase), [collectionBase]);
  const priceCeiling = useMemo(() => ellaPriceCeiling(collectionBase), [collectionBase]);
  const activeFilterCount = filters.sizes.length + (filters.inStockOnly ? 1 : 0) + (filters.maxPrice != null ? 1 : 0);

  const searchResults = useMemo(() => {
    const q = query.trim();
    return q ? applyEllaFilters(items, { ...ELLA_DEFAULT_FILTERS, search: q }) : [];
  }, [items, query]);

  const wished = useMemo(
    () => wishlist.map((id) => items.find((p) => p.productId === id)).filter((p): p is EllaStorefrontProduct => Boolean(p)),
    [wishlist, items],
  );

  const location = storefrontLocationLine(shop.address);
  const stripLines = resolveStorefrontStrips(strips ?? { top: null, after_banner: null, footer: null }, {
    upi: Boolean(shop.upi_id),
    whatsapp: Boolean(shopWa),
    location,
  });

  const onHeroTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    touchXRef.current = e.touches[0].clientX;
  };
  const onHeroTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const dx = e.changedTouches[0].clientX - touchXRef.current;
    if (Math.abs(dx) < 40 || slides.length < 2) return;
    setSlide((n) => (n + (dx < 0 ? 1 : slides.length - 1)) % slides.length);
  };

  // The header keeps the logo centred, so only as many links as fit on the left are shown;
  // the rest sit under "More".
  // Zari has a menu row of its own under the logo, so more links fit.
  const navRoom = zari
    ? pageWidth >= 1500 ? 8 : pageWidth >= 1200 ? 6 : 5
    : pageWidth >= 1700 ? 5 : pageWidth >= 1200 ? 4 : 3;
  // Street on a computer measures the menu instead (the logo sits on the left, the menu in the
  // middle); the count above is only used until the first measure and on Zari.
  const navFit = useStreetNavFit(navColumnRef, navGhostRef, nav.map((item) => item.label).join("|"), !zari);
  const navShown =
    !zari && navFit != null ? nav.slice(0, navFit) : nav.length > navRoom ? nav.slice(0, navRoom - 1) : nav;
  const navMore = nav.slice(navShown.length);
  // Videos and the 3D product slideshow are made for a phone screen; a computer leaves them out.
  const phoneExtras = pageWidth < 1024;

  // When every listed product is a new arrival, one grid says it; a rail above would repeat it.
  const allAreNew = items.length > 0 && newArrivals.length >= items.length;
  // On wide screens the 2nd and 3rd sample banners also sit side by side further down.
  const promos = slides.filter((s) => s.kind === "sample").slice(1, 3);
  const openBanner = (s: StreetBannerSlide) =>
    goCollection(s.target, s.target?.label || "All products");

  // The New Arrival link already has its own rail above.
  const railsFor = nav
    .filter((item) => !item.chips.every((chip) => isNewArrivalSlug(chip)))
    .map((item) => ({ item, list: streetProductsFor(items, item) }))
    .filter((r) => r.list.length > 0)
    .slice(0, 3);
  // Banner in the middle of the page; not the collection in the row just above it.
  const featureSkip = railsFor[0]?.item.id;
  const feature = useMemo(() => streetFeatureBanner(nav, items, featureSkip), [nav, items, featureSkip]);
  const featureCount = feature ? streetProductsFor(items, feature.item).length : 0;

  // Zari only: a script line above each section heading.
  const eyebrow = (text: string) => (zari ? <span className="zr-eyebrow">{text}</span> : null);
  const waHello = shopWa ? whatsappShareUrl(`Hi ${shopName}`, shopWa) : null;

  const filterPanel = (
    <div className="st-filter-panel">
      <label className="st-check">
        <input
          type="checkbox"
          checked={filters.inStockOnly}
          onChange={(e) => setFilters((f) => ({ ...f, inStockOnly: e.target.checked }))}
        />
        <span>In stock only</span>
      </label>
      {sizeFacets.length > 1 ? (
        <div>
          <div className="st-pdp-label">Size</div>
          <div className="st-sizes">
            {sizeFacets.map((label) => {
              const on = filters.sizes.includes(label);
              return (
                <button
                  key={label}
                  type="button"
                  className={`st-size${on ? " st-on" : ""}`}
                  aria-pressed={on}
                  onClick={() =>
                    setFilters((f) => ({
                      ...f,
                      sizes: on ? f.sizes.filter((s) => s !== label) : [...f.sizes, label],
                    }))
                  }
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      {priceCeiling > 500 ? (
        <div>
          <div className="st-pdp-label">
            Price up to {filters.maxPrice != null ? `₹${filters.maxPrice.toLocaleString("en-IN")}` : "any"}
          </div>
          <input
            className="st-range"
            type="range"
            min={500}
            max={priceCeiling}
            step={100}
            value={filters.maxPrice ?? priceCeiling}
            aria-label="Maximum price"
            onChange={(e) => {
              const value = Number(e.target.value);
              setFilters((f) => ({ ...f, maxPrice: value >= priceCeiling ? null : value }));
            }}
          />
        </div>
      ) : null}
      {activeFilterCount > 0 ? (
        <button type="button" className="st-link" onClick={() => setFilters((f) => ({ ...NO_FILTERS, sort: f.sort }))}>
          Clear filters
        </button>
      ) : null}
    </div>
  );

  // The middle banner sits after the first collection row (or where that row would be).
  const featureBlock = feature && promos.length !== 2 ? (
    <section className="st-section st-feature" aria-label={`Shop ${feature.title}`}>
      <button
        type="button"
        className="st-feature-card"
        onClick={() => goCollection(feature.item, feature.item?.label || "All products")}
      >
        <span className="st-feature-copy">
          <span className={zari ? "zr-eyebrow zr-eyebrow-light" : "st-slide-kicker"}>Handpicked for you</span>
          <span className="st-feature-title">{feature.title}</span>
          {zari ? <ZariOrnament /> : null}
          <span className="st-feature-sub">
            {featureCount === 1 ? "1 style" : `${featureCount} styles`} in the shop now, with sizes shown live.
          </span>
          <span className="st-btn st-btn-light st-feature-cta">
            Shop the collection <ArrowIcon />
          </span>
        </span>
        <span className="st-feature-photos" data-count={feature.photos.length}>
          {feature.photos.map((src) => (
            <span className="st-feature-frame" key={src}>
              <img src={src} alt="" loading="lazy" decoding="async" />
            </span>
          ))}
        </span>
      </button>
    </section>
  ) : null;

  // Currency (flag and code) sits in the header, beside the bag.
  const currencyPicker = currencyConfig.enabled ? (
    <StreetCurrencyPicker value={activeCurrency} onChange={chooseCurrency} />
  ) : null;

  return (
    <StreetReviewsContext.Provider value={reviewMap}>
    <StreetSignalsContext.Provider value={signalIndex}>
    <div
      ref={rootRef}
      className={`ella-store street-store${zari ? " zari-store" : ""}`}
      style={rootStyle}
      data-st-brand={streetBrand ? "" : undefined}
    >
      <StreetNoticeSlider lines={stripLines.top} />

      {zari ? (
        <ZariHeader
          shopName={shopName}
          logoUrl={shop.logo_url}
          tagline={zariTagline(location)}
          nav={nav}
          navRoom={navRoom}
          homeOn={view.kind === "home"}
          cartCount={cartCount}
          wishCount={wished.length}
          onHome={goHome}
          onCollection={goCollection}
          onMenu={() => setMenuOpen(true)}
          onSearch={() => setSearchOpen(true)}
          onWishlist={() => goList({ kind: "wishlist" })}
          onBag={() => setCartOpen(true)}
          onOrders={() => setOrdersOpen(true)}
          shopperName={shopperName}
          onContact={() => setEnquiry({ product: null })}
          currency={currencyPicker}
        />
      ) : (
      <header className="st-header">
        <div className="st-header-row">
          <div className="st-header-left" ref={navColumnRef}>
            <button type="button" className="st-iconbtn st-menu-btn" aria-label="Menu" onClick={() => setMenuOpen(true)}>
              <MenuIcon />
            </button>
            {/* Hidden copy of the whole menu, only measured (useStreetNavFit). */}
            <div className="st-nav st-nav-ghost" aria-hidden="true" ref={navGhostRef}>
              <span className="st-nav-link">Home</span>
              {nav.map((item) => (
                <span className="st-nav-link" key={item.id}>
                  {item.label}
                </span>
              ))}
              <span className="st-nav-link">More</span>
              <span className="st-nav-link">All products</span>
            </div>
            <nav className="st-nav" aria-label="Shop">
              <div className="st-nav-item">
                <button type="button" className={`st-nav-link${view.kind === "home" ? " st-on" : ""}`} onClick={goHome}>
                  Home
                </button>
              </div>
              {navShown.map((item) => (
                <div className="st-nav-item" key={item.id}>
                  <button type="button" className="st-nav-link" onClick={() => goCollection(item)}>
                    {item.label}
                  </button>
                  {item.children.length > 0 ? (
                    <div className="st-nav-drop">
                      {item.children.map((child) => (
                        <button key={child.id} type="button" className="st-nav-sub" onClick={() => goCollection(child)}>
                          {child.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
              {navMore.length > 0 ? (
                <div className="st-nav-item">
                  <button type="button" className="st-nav-link" aria-haspopup="true">
                    More
                  </button>
                  <div className="st-nav-drop">
                    {navMore.map((item) => (
                      <button key={item.id} type="button" className="st-nav-sub" onClick={() => goCollection(item)}>
                        {item.label}
                      </button>
                    ))}
                    <button type="button" className="st-nav-sub" onClick={() => goCollection(null, "All products")}>
                      All products
                    </button>
                  </div>
                </div>
              ) : (
                <div className="st-nav-item">
                  <button type="button" className="st-nav-link" onClick={() => goCollection(null, "All products")}>
                    All products
                  </button>
                </div>
              )}
            </nav>
          </div>
          <button type="button" className="st-brand" onClick={goHome} aria-label={`${shopName} home`}>
            {shop.logo_url ? <img className="st-brand-logo" src={shop.logo_url} alt={shopName} /> : <span>{shopName}</span>}
          </button>
          <div className="st-header-right">
            {currencyPicker}
            <button type="button" className="st-iconbtn" aria-label="Search" onClick={() => setSearchOpen(true)}>
              <SearchIcon />
            </button>
            <button type="button" className="st-iconbtn st-hide-phone" aria-label="Wishlist" onClick={() => goList({ kind: "wishlist" })}>
              <HeartIcon />
              {wished.length > 0 ? <span className="st-count">{wished.length}</span> : null}
            </button>
            <button
              type="button"
              className="st-iconbtn st-hide-phone"
              aria-label={shopperName ? `My orders (${shopperName})` : "My orders"}
              title={shopperName ? `Hi ${shopperName.split(" ")[0]} · My orders` : "My orders"}
              onClick={() => setOrdersOpen(true)}
            >
              <OrdersIcon />
            </button>
            <button type="button" className="st-iconbtn" aria-label="Bag" onClick={() => setCartOpen(true)}>
              <BagIcon />
              {cartCount > 0 ? <span className="st-count">{cartCount}</span> : null}
            </button>
          </div>
        </div>
      </header>
      )}

      {sampleMode ? (
        <div className="st-sample-note" role="note">
          Sample catalogue · this store is being set up. Its own products will appear here soon.
        </div>
      ) : null}

      <main className="st-main">
        {view.kind === "home" ? (
          <>
            {slides.length > 0 ? (
              <div
                className={`st-hero${slides[0].kind === "image" ? " st-hero-images" : ""}${slides[0].mobileImage ? " st-hero-phone-photo" : ""}`}
                style={
                  slides[0].kind === "image" && heroRatio
                    ? ({
                        "--st-hero-ratio": String(heroRatio),
                        "--st-hero-ratio-wide": String(streetHeroWideRatio(heroRatio)),
                      } as CSSProperties)
                    : undefined
                }
                onTouchStart={onHeroTouchStart}
                onTouchEnd={onHeroTouchEnd}
              >
                {slides.map((s, i) => {
                  const on = i === slide % slides.length;
                  const worded = Boolean(s.title || s.sub);
                  return (
                    <div
                      className={`st-slide st-slide-${s.kind} st-tone-${s.tone}${s.image ? "" : " st-slide-noimg"}${on ? " st-on" : ""}`}
                      key={s.id}
                      aria-hidden={!on}
                    >
                      {s.image ? (
                        <picture>
                          {/* A tall phone photo, when the shop added one, makes a tall banner on phones. */}
                          {s.mobileImage ? <source media={STREET_PHONE_BANNER_MEDIA} srcSet={s.mobileImage} /> : null}
                          <img
                            className="st-slide-photo"
                            src={s.image}
                            alt=""
                            loading={i === 0 ? "eager" : "lazy"}
                            onLoad={
                              i === 0 && s.kind === "image"
                                ? (e) => setHeroRatio(streetHeroRatio(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight))
                                : undefined
                            }
                          />
                        </picture>
                      ) : null}
                      {worded ? <span className="st-slide-shade" /> : null}
                      <div className="st-slide-inner">
                        {worded ? (
                          <div className="st-slide-copy">
                            {s.kicker ? <span className="st-slide-kicker">{s.kicker}</span> : null}
                            {s.title ? <span className="st-slide-title">{s.title}</span> : null}
                            {zari && s.title ? <ZariOrnament /> : null}
                            {s.sub ? <span className="st-slide-sub">{s.sub}</span> : null}
                            <button type="button" className="st-btn st-btn-light" tabIndex={on ? 0 : -1} onClick={() => openBanner(s)}>
                              {s.cta} <ArrowIcon />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="st-slide-hit"
                            tabIndex={on ? 0 : -1}
                            aria-label={`Open ${s.target?.label || "all products"}`}
                            onClick={() => openBanner(s)}
                          />
                        )}
                        {s.kind === "sample" && s.photos.length > 0 ? (
                          <div className={`st-collage st-collage-${s.photos.length}`} aria-hidden="true">
                            {s.photos.map((src) => (
                              <span className="st-collage-frame" key={src}>
                                <img src={src} alt="" loading={i === 0 ? "eager" : "lazy"} decoding="async" />
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
                {slides.length > 1 ? (
                  <div className="st-dots">
                    {slides.map((s, i) => (
                      <button
                        key={s.id}
                        type="button"
                        className={`st-dot${i === slide % slides.length ? " st-on" : ""}`}
                        aria-label={`Show banner ${i + 1}`}
                        onClick={() => setSlide(i)}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {zari ? (
              <ZariTrustStrip
                items={zariTrustItems({ upi: Boolean(shop.upi_id), whatsapp: Boolean(shopWa), location: zariTagline(location) })}
              />
            ) : null}

            {/* Zari says the standing facts in the strip above; its running line is for the shop's own notices. */}
            {zari && strips?.after_banner == null ? null : (
              <StreetRunningStrip lines={stripLines.after_banner} label="Shop updates" />
            )}

            {phoneExtras ? (
            <StreetVideoRail
              title="Watch & shop"
              videos={reels}
              onShop={(video) => {
                const reel = reels.find((r) => r.id === video.id);
                goCollection(reel?.target ?? null, reel?.target?.label || "All products");
              }}
              onOpenProduct={(id) => {
                const product = findById(id);
                if (product) openProduct(product);
              }}
            />
            ) : null}

            {tiles.length > 1 ? (
              <section className="st-section st-cats" aria-label="Shop by category">
                <div className="st-section-head st-cats-head">
                  {eyebrow("Find your style")}
                  <h2 className="st-h2">Shop by category</h2>
                </div>
                <div className="st-cats-rail">
                  {tiles.map((tile) => (
                    <button key={tile.item.id} type="button" className="st-cat" onClick={() => goCollection(tile.item)}>
                      <span className="st-cat-photo">
                        {tile.photo ? <img src={tile.photo} alt="" loading="lazy" decoding="async" /> : null}
                      </span>
                      <span className="st-cat-name">{tile.item.label}</span>
                      <span className="st-cat-go">Shop now +</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {phoneExtras && showcaseItems.length >= 3 ? (
              <StreetShowcase
                title="Featured styles"
                items={showcaseItems}
                onOpen={(id) => {
                  const product = findById(id);
                  if (product) openProduct(product);
                }}
              />
            ) : null}


            {justArrived.length > 0 ? (
              <section className="st-section st-arrived">
                <div className="st-section-head">
                  {eyebrow("Fresh in the shop")}
                  <div>
                    <h2 className="st-h2">Just arrived</h2>
                    <p className="st-section-sub">New stock that reached the shop this week</p>
                  </div>
                </div>
                <div className="st-rail">
                  {justArrived.map(({ product: p, at }) => (
                    <StreetCard
                      key={p.productId}
                      product={p}
                      wished={wishlist.includes(p.productId)}
                      arrivedText={arrivedLabel(at) ?? "Just in"}
                      {...cardProps}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {bestSellers.length > 0 ? (
              <section className="st-section st-best">
                <div className="st-section-head">
                  {eyebrow("Loved by our customers")}
                  <div>
                    <h2 className="st-h2">Best sellers this week</h2>
                    <p className="st-section-sub">Ranked from the shop's own bills</p>
                  </div>
                </div>
                <div className="st-rail">
                  {bestSellers.map((p) => (
                    <StreetCard key={p.productId} product={p} wished={wishlist.includes(p.productId)} everyRank {...cardProps} />
                  ))}
                </div>
              </section>
            ) : null}

            {newArrivals.length > 0 && !allAreNew && justArrived.length === 0 ? (
              <section className="st-section">
                <div className="st-section-head">
                  {eyebrow("Just unpacked")}
                  <h2 className="st-h2">New arrivals</h2>
                  <button type="button" className="st-link" onClick={() => goCollection(null, "All products")}>
                    View all
                  </button>
                </div>
                <div className="st-rail">{newArrivals.map(card)}</div>
              </section>
            ) : null}

            {promos.length === 2 ? (
              <section className="st-section st-duo">
                {promos.map((s) => (
                  <button key={s.id} type="button" className={`st-promo st-tone-${s.tone}`} onClick={() => openBanner(s)}>
                    <span className="st-promo-copy">
                      <span className="st-slide-kicker">{s.kicker}</span>
                      <span className="st-promo-title">{s.title}</span>
                      <span className="st-link">{s.cta}</span>
                    </span>
                    {s.photos[0] ? (
                      <span className="st-collage-frame">
                        <img src={s.photos[0]} alt="" loading="lazy" decoding="async" />
                      </span>
                    ) : null}
                  </button>
                ))}
              </section>
            ) : null}

            {railsFor.length === 0 ? featureBlock : null}

            {railsFor.map(({ item, list }, index) => (
              <Fragment key={item.id}>
              <section className="st-section">
                <div className="st-section-head">
                  {eyebrow("From the collection")}
                  <h2 className="st-h2">{item.label}</h2>
                  <button type="button" className="st-link" onClick={() => goCollection(item)}>
                    View all
                  </button>
                </div>
                <div className="st-rail">{list.slice(0, 10).map(card)}</div>
              </section>
              {index === 0 ? featureBlock : null}
              </Fragment>
            ))}

            {zari ? <ZariBand words={zariBandWords(nav.map((item) => item.label), shopName)} /> : null}

            <section className="st-section">
              <div className="st-section-head">
                {eyebrow(allAreNew ? "Just unpacked" : "Everything in one place")}
                <h2 className="st-h2">{allAreNew ? "New arrivals" : "All products"}</h2>
                <button type="button" className="st-link" onClick={() => goCollection(null, "All products")}>
                  View all {items.length}
                </button>
              </div>
              {items.length > 0 ? (
                <div className="st-grid">{items.slice(0, 8).map(card)}</div>
              ) : (
                <p className="st-empty">Products will appear here once the shop publishes them.</p>
              )}
              {zari && items.length > 8 ? (
                <div className="zr-more">
                  <button type="button" className="st-btn st-btn-solid" onClick={() => goCollection(null, "All products")}>
                    View all {items.length} styles
                  </button>
                </div>
              ) : null}
            </section>

            {zari ? (
              <ZariSocialBand
                shopName={shopName}
                instagramUrl={shop.instagram_url}
                facebookUrl={shop.facebook_url}
                whatsappHref={waHello}
              />
            ) : null}

            {zari && shop.address ? (
              <ZariVisit shopName={shopName} address={shop.address} mapsUrl={zariMapsUrl(shop.address)}>
                <StreetEnquiryForm slug={orgSlug} product={null} shopName={shopName} shopWhatsApp={shopWa} />
              </ZariVisit>
            ) : null}
          </>
        ) : null}

        {view.kind === "collection" ? (
          <section className="st-section st-collection">
            <div className="st-crumbs">
              <button type="button" className="st-link" onClick={goHome}>
                Home
              </button>
              <span>/</span>
              <span>{view.title}</span>
            </div>
            <h1 className="st-h1">{view.title}</h1>
            <div className="st-toolbar">
              <span className="st-toolbar-count">
                {collection.length} {collection.length === 1 ? "style" : "styles"}
              </span>
              <button type="button" className="st-btn st-btn-sm st-filter-btn" onClick={() => setFiltersOpen(true)}>
                Filter{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ""}
              </button>
              <label className="st-sort">
                <span>Sort</span>
                <select value={filters.sort} onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value as EllaSortKey }))}>
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="st-collection-body">
              <aside className="st-filter-rail" aria-label="Filters">
                {filterPanel}
              </aside>
              {collection.length > 0 ? (
                <div className="st-grid">{collection.map(card)}</div>
              ) : (
                <p className="st-empty">Nothing matches these filters right now.</p>
              )}
            </div>
          </section>
        ) : null}

        {view.kind === "wishlist" ? (
          <section className="st-section st-collection">
            <h1 className="st-h1">Wishlist</h1>
            {wished.length > 0 ? (
              <div className="st-grid">{wished.map(card)}</div>
            ) : (
              <p className="st-empty">
                Tap the heart on any style to save it here.{" "}
                <button type="button" className="st-link" onClick={() => goCollection(null, "All products")}>
                  Browse all products
                </button>
              </p>
            )}
          </section>
        ) : null}

        {view.kind === "product" ? (
          <StreetProductPage
            product={view.product}
            orgSlug={orgSlug}
            shopName={shopName}
            shopWhatsApp={shopWa}
            cart={cart}
            wished={wishlist.includes(view.product.productId)}
            wishlist={wishlist}
            sizeHelper={sizeHelper}
            trialRoom={trialRoom && !sampleMode}
            look={lookFor(view.product)}
            requests={sampleMode || !requests ? NO_STOREFRONT_REQUESTS : requests}
            related={streetRelatedProducts(items, view.product)}
            onBack={backFromProduct}
            onAdd={addToBag}
            onWish={toggleWish}
            onEnquire={(product) => setEnquiry({ product: sampleMode ? null : product })}
            onOpen={openProduct}
            onQuickAdd={startQuickAdd}
          />
        ) : null}
      </main>

      <StreetRunningStrip lines={stripLines.footer} label="Payment and delivery" tone="soft" />

      {zari ? (
        <ZariFooter
          shopName={shopName}
          logoUrl={shop.logo_url}
          address={shop.address}
          nav={nav}
          whatsappHref={waHello}
          instagramUrl={shop.instagram_url}
          facebookUrl={shop.facebook_url}
          onHome={goHome}
          onCollection={goCollection}
          onWishlist={() => goList({ kind: "wishlist" })}
          onContact={() => setEnquiry({ product: null })}
          orgSlug={orgSlug}
        />
      ) : (
      <footer className="st-footer">
        <div className="st-footer-grid">
          <div>
            {shop.logo_url ? (
              <img className="st-footer-logo" src={shop.logo_url} alt="" loading="lazy" decoding="async" />
            ) : null}
            <div className="st-footer-brand">{shopName}</div>
            {shop.address ? (
              <>
                <p className="st-footer-address">{shop.address}</p>
                <a className="st-footer-map" href={zariMapsUrl(shop.address)} target="_blank" rel="noreferrer">
                  Get directions
                </a>
              </>
            ) : null}
          </div>
          <div>
            <div className="st-footer-head">Shop</div>
            <button type="button" className="st-footer-link" onClick={() => goCollection(null, "All products")}>
              All products
            </button>
            {nav.slice(0, 6).map((item) => (
              <button key={item.id} type="button" className="st-footer-link" onClick={() => goCollection(item)}>
                {item.label}
              </button>
            ))}
          </div>
          <div>
            <div className="st-footer-head">Help</div>
            <button type="button" className="st-footer-link" onClick={() => setEnquiry({ product: null })}>
              Contact us
            </button>
            {shopWa ? (
              <a className="st-footer-link" href={whatsappShareUrl(`Hi ${shopName}`, shopWa)} target="_blank" rel="noreferrer">
                WhatsApp
              </a>
            ) : null}
            {shop.instagram_url ? (
              <a className="st-footer-link" href={shop.instagram_url} target="_blank" rel="noreferrer">
                Instagram
              </a>
            ) : null}
            {shop.facebook_url ? (
              <a className="st-footer-link" href={shop.facebook_url} target="_blank" rel="noreferrer">
                Facebook
              </a>
            ) : null}
          </div>
        </div>
        <StorefrontPolicyLinks orgSlug={orgSlug} className="sp-store-links" />
        <div className="st-footer-base">
          © {new Date().getFullYear()} {shopName}
        </div>
      </footer>
      )}

      {zari ? <ZariFloat whatsappHref={waHello} instagramUrl={shop.instagram_url} quietOnPhone={view.kind === "product"} /> : null}

      <nav className="st-tabbar" aria-label="Store">
        <button type="button" className={view.kind === "home" ? "st-on" : ""} onClick={goHome}>
          <HomeIcon />
          <span>Home</span>
        </button>
        <button type="button" className={view.kind === "collection" ? "st-on" : ""} onClick={() => setMenuOpen(true)}>
          <GridIcon />
          <span>Shop</span>
        </button>
        <button type="button" onClick={() => setSearchOpen(true)}>
          <SearchIcon />
          <span>Search</span>
        </button>
        <button type="button" className={view.kind === "wishlist" ? "st-on" : ""} onClick={() => goList({ kind: "wishlist" })}>
          <HeartIcon />
          {wished.length > 0 ? <span className="st-count">{wished.length}</span> : null}
          <span>Wishlist</span>
        </button>
        <button type="button" onClick={() => setCartOpen(true)}>
          <BagIcon />
          {cartCount > 0 ? <span className="st-count">{cartCount}</span> : null}
          <span>Bag</span>
        </button>
      </nav>

      {menuOpen ? (
        <div className="st-overlay" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" className="st-overlay-scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />
          <div className="st-drawer">
            <div className="st-drawer-head">
              <span className="st-h2">Shop</span>
              <button type="button" className="st-iconbtn" aria-label="Close" onClick={() => setMenuOpen(false)}>
                <CloseIcon />
              </button>
            </div>
            <div className="st-drawer-body">
              <button type="button" className="st-drawer-link" onClick={goHome}>
                Home
              </button>
              <button type="button" className="st-drawer-link" onClick={() => goCollection(null, "All products")}>
                All products
              </button>
              {nav.map((item) =>
                item.children.length > 0 ? (
                  <div key={item.id}>
                    <button
                      type="button"
                      className="st-drawer-link"
                      aria-expanded={openGroup === item.id}
                      onClick={() => setOpenGroup(openGroup === item.id ? null : item.id)}
                    >
                      {item.label}
                      <span aria-hidden="true">{openGroup === item.id ? "–" : "+"}</span>
                    </button>
                    {openGroup === item.id ? (
                      <div className="st-drawer-sub">
                        <button type="button" onClick={() => goCollection(item)}>
                          All {item.label}
                        </button>
                        {item.children.map((child) => (
                          <button key={child.id} type="button" onClick={() => goCollection(child)}>
                            {child.label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <button key={item.id} type="button" className="st-drawer-link" onClick={() => goCollection(item)}>
                    {item.label}
                  </button>
                ),
              )}
              <button type="button" className="st-drawer-link" onClick={() => goList({ kind: "wishlist" })}>
                Wishlist{wished.length > 0 ? ` (${wished.length})` : ""}
              </button>
              <button
                type="button"
                className="st-drawer-link"
                onClick={() => {
                  setMenuOpen(false);
                  setOrdersOpen(true);
                }}
              >
                My orders{shopperName ? ` (${shopperName.split(" ")[0]})` : ""}
              </button>
              <button
                type="button"
                className="st-drawer-link"
                onClick={() => {
                  setMenuOpen(false);
                  setEnquiry({ product: null });
                }}
              >
                Contact us
              </button>
              {zari && shop.instagram_url ? (
                <a className="st-drawer-link" href={shop.instagram_url} target="_blank" rel="noreferrer">
                  Instagram
                </a>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {searchOpen ? (
        <div className="st-overlay st-search" role="dialog" aria-modal="true" aria-label="Search">
          <div className="st-search-head">
            <SearchIcon />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search styles, categories, codes"
              aria-label="Search the store"
            />
            <button type="button" className="st-iconbtn" aria-label="Close search" onClick={() => setSearchOpen(false)}>
              <CloseIcon />
            </button>
          </div>
          <div className="st-search-body">
            {query.trim() ? (
              searchResults.length > 0 ? (
                <div className="st-grid">{searchResults.slice(0, 24).map(card)}</div>
              ) : (
                <p className="st-empty">No styles match “{query.trim()}”.</p>
              )
            ) : (
              <div className="st-chips">
                {nav.slice(0, 10).map((item) => (
                  <button key={item.id} type="button" className="st-chip" onClick={() => goCollection(item)}>
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {filtersOpen ? (
        <div className="st-overlay" role="dialog" aria-modal="true" aria-label="Filters">
          <button type="button" className="st-overlay-scrim" aria-label="Close filters" onClick={() => setFiltersOpen(false)} />
          <div className="st-drawer st-drawer-right">
            <div className="st-drawer-head">
              <span className="st-h2">Filter</span>
              <button type="button" className="st-iconbtn" aria-label="Close" onClick={() => setFiltersOpen(false)}>
                <CloseIcon />
              </button>
            </div>
            <div className="st-drawer-body">{filterPanel}</div>
            <button type="button" className="st-btn st-btn-solid st-drawer-cta" onClick={() => setFiltersOpen(false)}>
              Show {collection.length} {collection.length === 1 ? "style" : "styles"}
            </button>
          </div>
        </div>
      ) : null}

      {quickAdd ? (
        <StreetSheet title={quickAdd.name} eyebrow={quickAdd.priceLabel || undefined} onClose={() => setQuickAdd(null)}>
          <div className="st-pdp-label">Select size to add</div>
          <div className="st-sizes">
            {quickAdd.sizes.map((option) => (
              <button
                key={option.label}
                type="button"
                className={`st-size${option.inStock ? "" : " st-out"}`}
                disabled={!option.inStock}
                onClick={() => addToBag(quickAdd, option, 1, false)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <button type="button" className="st-link st-quick-more" onClick={() => openProduct(quickAdd)}>
            View full details
          </button>
        </StreetSheet>
      ) : null}

      {enquiry ? (
        <StreetSheet
          title={enquiry.product ? enquiry.product.name : "Contact us"}
          eyebrow={enquiry.product ? "Ask the shop" : shopName}
          onClose={() => setEnquiry(null)}
        >
          <StreetEnquiryForm slug={orgSlug} product={enquiry.product} shopName={shopName} shopWhatsApp={shopWa} />
        </StreetSheet>
      ) : null}

      {cartOpen ? (
        <EllaCartSheet
          slug={orgSlug}
          shopName={shopName}
          shopWhatsApp={shopWa}
          upiId={shop.upi_id}
          upiBusinessName={shop.upi_business_name || shopName}
          cart={cart}
          onCartChange={setCart}
          onClose={() => setCartOpen(false)}
          onOrderPlaced={() => setShopperName(loadSavedShopper(orgSlug)?.customerName ?? null)}
        />
      ) : null}

      {ordersOpen ? (
        <EllaOrdersSheet
          slug={orgSlug}
          shopName={shopName}
          onForget={() => setShopperName(null)}
          onClose={() => setOrdersOpen(false)}
        />
      ) : null}

      {toast ? (
        <div className="st-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
    </StreetSignalsContext.Provider>
    </StreetReviewsContext.Provider>
  );
}

export function StreetStorefrontSkeleton({ look = "street" }: { look?: StreetLook }) {
  return (
    <div className={`ella-store street-store${look === "zari" ? " zari-store" : ""}`} aria-busy="true" aria-label="Loading store">
      <div className="st-announce" />
      <div className="st-header">
        <div className="st-header-row" />
      </div>
      <div className="st-skel st-skel-hero" />
      <div className="st-section">
        <div className="st-grid">
          {[0, 1, 2, 3].map((i) => (
            <div className="st-skel st-skel-card" key={i} />
          ))}
        </div>
      </div>
    </div>
  );
}
