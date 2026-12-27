/**
 * "Zari" store theme: the parts of the page only this theme has.
 *
 * The theme is the Street storefront (same catalogue, bag, checkout, product
 * page) drawn in a boutique style. StreetStorefront renders these pieces when
 * its `look` is "zari"; the styling is in zari-storefront.css and the scroll
 * effects in useZariMotion.ts.
 */
import type { ReactNode } from "react";
import { StorefrontPolicyLinks } from "./StorefrontPolicyPage";
import type { StreetNavItem } from "./streetStore";
import { InstagramBrandIcon, WhatsAppCrispIcon } from "./storefrontSocialIcons";
import { zariWordmark, type ZariTrustIcon, type ZariTrustItem } from "./zariTheme";

/* --- icons ---------------------------------------------------------------- */

function ZIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="st-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const TRUST_ICONS: Record<ZariTrustIcon, ReactNode> = {
  live: (
    <>
      <path d="M20 12a8 8 0 1 1-2.6-5.9" />
      <path d="M20 4v4.5h-4.5" />
      <path d="m9 12 2.2 2.2L15.5 10" />
    </>
  ),
  upi: (
    <>
      <path d="M12 3.5 5 6v5.5c0 4.2 2.9 7.6 7 9 4.1-1.4 7-4.8 7-9V6l-7-2.5Z" />
      <path d="m9 12 2.2 2.2L15.5 10" />
    </>
  ),
  chat: (
    <>
      <path d="M20 11.5a8 8 0 0 1-11.7 7.1L4 20l1.4-4.1A8 8 0 1 1 20 11.5Z" />
      <path d="M9 10.5h6M9 13.5h3.5" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.8 12 21 12 21Z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </>
  ),
  spark: (
    <>
      <path d="M12 3.500c.6 4.4 2.1 5.9 6.5 6.5-4.4.6-5.9 2.1-6.5 6.5-.6-4.4-2.1-5.9-6.5-6.5 4.4-.6 5.9-2.1 6.5-6.500Z" />
      <path d="M18.5 15.500c.25 1.8.9 2.450 2.7 2.7-1.8.25-2.450.9-2.7 2.7-.25-1.8-.9-2.450-2.7-2.7 1.8-.25 2.450-.9 2.7-2.700Z" />
    </>
  ),
};

function FacebookIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M13.5 21v-7.500h2.600l.4-3.100h-3V8.500c0-.9.3-1.5 1.6-1.500h1.600V4.200c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.300H8v3.100h2.500V21h3Z" />
    </svg>
  );
}

/** Gold divider with a small lotus bud; the lines draw themselves when it comes on screen. */
export function ZariOrnament({ className = "" }: { className?: string }) {
  return (
    <svg
      className={`zr-ornament${className ? ` ${className}` : ""}`}
      viewBox="0 0 240 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path className="zr-ornament-line" d="M88 12H2" pathLength={1} />
      <path className="zr-ornament-line" d="M152 12h86" pathLength={1} />
      <path className="zr-ornament-bud" d="M120 3c4.6 3.6 6.5 6.6 6.5 9s-1.9 5.4-6.5 9c-4.6-3.6-6.5-6.6-6.5-9s1.9-5.4 6.5-9Z" />
      <path className="zr-ornament-bud" d="M113 12c-3.2-2.6-6.4-3.3-10-2.2 2 3.3 5.2 4.7 10 2.200ZM127 12c3.2-2.6 6.4-3.3 10-2.2-2 3.3-5.2 4.7-10 2.200Z" />
      <circle cx="95" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="145" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

/* --- header --------------------------------------------------------------- */

export function ZariHeader({
  shopName,
  logoUrl,
  tagline,
  nav,
  navRoom,
  homeOn,
  cartCount,
  wishCount,
  onHome,
  onCollection,
  onMenu,
  onSearch,
  onWishlist,
  onBag,
  onOrders,
  shopperName = null,
  onContact,
  currency = null,
}: {
  shopName: string;
  logoUrl: string | null | undefined;
  /** Small line under the script name (the shop's town); not shown beside a logo image. */
  tagline: string | null;
  nav: StreetNavItem[];
  /** How many menu links fit before the rest go under "More". */
  navRoom: number;
  homeOn: boolean;
  cartCount: number;
  wishCount: number;
  onHome: () => void;
  onCollection: (item: StreetNavItem | null, title?: string) => void;
  onMenu: () => void;
  onSearch: () => void;
  onWishlist: () => void;
  onBag: () => void;
  /** "My orders": the shopper's orders from this phone/computer. */
  onOrders?: () => void;
  shopperName?: string | null;
  onContact: () => void;
  /** Currency picker (flag and code), shown before the wishlist and bag. */
  currency?: ReactNode;
}) {
  const shown = nav.length > navRoom ? nav.slice(0, navRoom - 1) : nav;
  const more = nav.slice(shown.length);
  return (
    <header className="st-header zr-header">
      <div className="st-header-row zr-header-row">
        <div className="st-header-left">
          <button type="button" className="st-iconbtn st-menu-btn" aria-label="Menu" onClick={onMenu}>
            <ZIcon>
              <path d="M4 7h16M4 12h16M4 17h10" />
            </ZIcon>
          </button>
          <button type="button" className="zr-search-pill" aria-label="Search" onClick={onSearch}>
            <ZIcon>
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4.5 4.5" />
            </ZIcon>
            <span>Search styles</span>
          </button>
        </div>
        <button type="button" className="st-brand zr-brand" onClick={onHome} aria-label={`${shopName} home`}>
          {logoUrl ? (
            <img className="st-brand-logo" src={logoUrl} alt={shopName} />
          ) : (
            <>
              <span className="zr-wordmark">{zariWordmark(shopName)}</span>
              {tagline ? <span className="zr-tagline">{tagline}</span> : null}
            </>
          )}
        </button>
        <div className="st-header-right">
          {currency}
          <button type="button" className="st-iconbtn st-hide-phone" aria-label="Wishlist" onClick={onWishlist}>
            <ZIcon>
              <path d="M12 20.500s-7.5-4.6-7.5-10.200A4.3 4.3 0 0 1 12 7.600a4.3 4.3 0 0 1 7.5 2.700c0 5.6-7.5 10.2-7.5 10.200Z" />
            </ZIcon>
            {wishCount > 0 ? <span className="st-count">{wishCount}</span> : null}
          </button>
          {onOrders ? (
            <button
              type="button"
              className="st-iconbtn st-hide-phone"
              aria-label={shopperName ? `My orders (${shopperName})` : "My orders"}
              title={shopperName ? `Hi ${shopperName.split(" ")[0]} · My orders` : "My orders"}
              onClick={onOrders}
            >
              <ZIcon>
                <path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2v-17Z" />
                <path d="M9 8.5h6M9 12h6M9 15.5h3" />
              </ZIcon>
            </button>
          ) : null}
          <button type="button" className="st-iconbtn" aria-label="Bag" onClick={onBag}>
            <ZIcon>
              <path d="M5.5 8h13l-1 12h-11l-1-12Z" />
              <path d="M9 8V6.500a3 3 0 0 1 6 0V8" />
            </ZIcon>
            {cartCount > 0 ? <span className="st-count">{cartCount}</span> : null}
          </button>
        </div>
      </div>
      <nav className="st-nav zr-nav" aria-label="Shop">
        <div className="st-nav-item">
          <button type="button" className={`st-nav-link${homeOn ? " st-on" : ""}`} onClick={onHome}>
            Home
          </button>
        </div>
        {shown.map((item) => (
          <div className="st-nav-item" key={item.id}>
            <button type="button" className="st-nav-link" onClick={() => onCollection(item)}>
              {item.label}
              {item.children.length > 0 ? <span className="zr-nav-caret" aria-hidden="true" /> : null}
            </button>
            {item.children.length > 0 ? (
              <div className="st-nav-drop">
                {item.children.map((child) => (
                  <button key={child.id} type="button" className="st-nav-sub" onClick={() => onCollection(child)}>
                    {child.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ))}
        {more.length > 0 ? (
          <div className="st-nav-item">
            <button type="button" className="st-nav-link" aria-haspopup="true">
              More
              <span className="zr-nav-caret" aria-hidden="true" />
            </button>
            <div className="st-nav-drop">
              {more.map((item) => (
                <button key={item.id} type="button" className="st-nav-sub" onClick={() => onCollection(item)}>
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="st-nav-item">
          <button type="button" className="st-nav-link" onClick={() => onCollection(null, "All products")}>
            All collections
          </button>
        </div>
        <div className="st-nav-item">
          <button type="button" className="st-nav-link" onClick={onContact}>
            Contact us
          </button>
        </div>
      </nav>
      {/* thin line that fills as the page is scrolled (width comes from --zr-progress) */}
      <span className="zr-progress" aria-hidden="true" />
    </header>
  );
}

/* --- home page sections --------------------------------------------------- */

export function ZariTrustStrip({ items }: { items: ZariTrustItem[] }) {
  if (items.length === 0) return null;
  return (
    <section className="zr-trust" aria-label="Why shop with us">
      <ul className="zr-trust-list" data-count={items.length}>
        {items.map((item) => (
          <li className="zr-trust-item" key={item.icon}>
            <span className="zr-trust-icon">
              <ZIcon>{TRUST_ICONS[item.icon]}</ZIcon>
            </span>
            <span className="zr-trust-copy">
              <strong>{item.title}</strong>
              <small>{item.sub}</small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Large outlined words running slowly across the page (decoration; the menu has the real links). */
export function ZariBand({ words }: { words: string[] }) {
  if (words.length === 0) return null;
  // Enough words in one group to be wider than any screen, so the loop has no gap.
  const group: string[] = [];
  while (group.length < 8) group.push(...words);
  return (
    <div className="zr-band" aria-hidden="true">
      <div className="zr-band-track">
        {[0, 1].map((copy) => (
          <span className="zr-band-group" key={copy}>
            {group.map((word, i) => (
              <span className="zr-band-word" key={`${word}-${i}`}>
                {word}
              </span>
            ))}
          </span>
        ))}
      </div>
    </div>
  );
}

export function ZariSocialBand({
  shopName,
  instagramUrl,
  facebookUrl,
  whatsappHref,
}: {
  shopName: string;
  instagramUrl: string | null | undefined;
  facebookUrl: string | null | undefined;
  whatsappHref: string | null;
}) {
  if (!instagramUrl && !facebookUrl && !whatsappHref) return null;
  return (
    <section className="zr-social" aria-label={`Follow ${shopName}`}>
      <div className="zr-social-frame">
        <span className="zr-eyebrow zr-eyebrow-light">Stay close</span>
        <h2 className="zr-social-title">New looks land on our feed first</h2>
        <p className="zr-social-sub">Follow {shopName} for fresh arrivals, styling ideas and offers.</p>
        <div className="zr-social-actions">
          {instagramUrl ? (
            <a className="st-btn st-btn-light" href={instagramUrl} target="_blank" rel="noreferrer">
              <InstagramBrandIcon className="zr-social-icon" /> Instagram
            </a>
          ) : null}
          {facebookUrl ? (
            <a className="st-btn st-btn-light" href={facebookUrl} target="_blank" rel="noreferrer">
              <FacebookIcon className="zr-social-icon" /> Facebook
            </a>
          ) : null}
          {whatsappHref ? (
            <a className="st-btn st-btn-light" href={whatsappHref} target="_blank" rel="noreferrer">
              <WhatsAppCrispIcon className="zr-social-icon" /> WhatsApp
            </a>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** Shop address card beside the enquiry form (the form itself is passed in). */
export function ZariVisit({
  shopName,
  address,
  mapsUrl,
  children,
}: {
  shopName: string;
  address: string;
  mapsUrl: string | null;
  children: ReactNode;
}) {
  return (
    <section className="st-section zr-visit" aria-label="Visit the store">
      <div className="st-section-head">
        <span className="zr-eyebrow">We would love to see you</span>
        <h2 className="st-h2">Visit the store</h2>
      </div>
      <div className="zr-visit-grid">
        <div className="zr-visit-card">
          <span className="zr-visit-arch" aria-hidden="true" />
          <span className="zr-eyebrow zr-eyebrow-light">Find us at</span>
          <span className="zr-visit-name">{zariWordmark(shopName)}</span>
          <ZariOrnament />
          <p className="zr-visit-address">{address}</p>
          {mapsUrl ? (
            <a className="st-btn st-btn-light" href={mapsUrl} target="_blank" rel="noreferrer">
              Get directions
            </a>
          ) : null}
        </div>
        <div className="zr-visit-form">
          <h3 className="zr-visit-q">A question, or need help choosing?</h3>
          <p className="zr-visit-note">Leave your name and number. The shop will call or message you back.</p>
          {children}
        </div>
      </div>
    </section>
  );
}

/* --- footer --------------------------------------------------------------- */

export function ZariFooter({
  shopName,
  logoUrl,
  address,
  nav,
  whatsappHref,
  instagramUrl,
  facebookUrl,
  onHome,
  onCollection,
  onWishlist,
  onContact,
  orgSlug,
}: {
  /** For the policy page links (privacy, terms, refund, shipping, contact). */
  orgSlug: string;
  shopName: string;
  /** The store logo (Website → Store profile, else the bill logo), shown above the name. */
  logoUrl?: string | null;
  address: string | null | undefined;
  nav: StreetNavItem[];
  whatsappHref: string | null;
  instagramUrl: string | null | undefined;
  facebookUrl: string | null | undefined;
  onHome: () => void;
  onCollection: (item: StreetNavItem | null, title?: string) => void;
  onWishlist: () => void;
  onContact: () => void;
}) {
  const categories = nav.slice(0, 6);
  return (
    <footer className="st-footer zr-footer">
      <div className="st-footer-grid zr-footer-grid">
        <div className="zr-footer-col zr-footer-about">
          {logoUrl ? <img className="zr-footer-logo" src={logoUrl} alt="" loading="lazy" decoding="async" /> : null}
          <div className="zr-wordmark zr-footer-name">{zariWordmark(shopName)}</div>
          <p>Styles picked with care. Sizes and stock are shown live from our shop, so what you see is what we have.</p>
          <div className="zr-footer-social">
            {instagramUrl ? (
              <a href={instagramUrl} target="_blank" rel="noreferrer" aria-label="Instagram">
                <InstagramBrandIcon className="zr-social-icon" />
              </a>
            ) : null}
            {facebookUrl ? (
              <a href={facebookUrl} target="_blank" rel="noreferrer" aria-label="Facebook">
                <FacebookIcon className="zr-social-icon" />
              </a>
            ) : null}
            {whatsappHref ? (
              <a href={whatsappHref} target="_blank" rel="noreferrer" aria-label="WhatsApp">
                <WhatsAppCrispIcon className="zr-social-icon" />
              </a>
            ) : null}
          </div>
        </div>
        <div className="zr-footer-col">
          <div className="st-footer-head">Quick links</div>
          <button type="button" className="st-footer-link" onClick={onHome}>
            Home
          </button>
          <button type="button" className="st-footer-link" onClick={() => onCollection(null, "All products")}>
            All products
          </button>
          <button type="button" className="st-footer-link" onClick={onWishlist}>
            Wishlist
          </button>
          <button type="button" className="st-footer-link" onClick={onContact}>
            Contact us
          </button>
        </div>
        {categories.length > 0 ? (
          <div className="zr-footer-col">
            <div className="st-footer-head">Categories</div>
            {categories.map((item) => (
              <button key={item.id} type="button" className="st-footer-link" onClick={() => onCollection(item)}>
                {item.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="zr-footer-col">
          <div className="st-footer-head">Contact</div>
          {address ? <p className="zr-footer-address">{address}</p> : null}
          {whatsappHref ? (
            <a className="st-footer-link" href={whatsappHref} target="_blank" rel="noreferrer">
              WhatsApp
            </a>
          ) : null}
          {instagramUrl ? (
            <a className="st-footer-link" href={instagramUrl} target="_blank" rel="noreferrer">
              Instagram
            </a>
          ) : null}
          {facebookUrl ? (
            <a className="st-footer-link" href={facebookUrl} target="_blank" rel="noreferrer">
              Facebook
            </a>
          ) : null}
        </div>
      </div>
      <StorefrontPolicyLinks orgSlug={orgSlug} className="sp-store-links zr-policy-links" />
      <div className="st-footer-base">
        © {new Date().getFullYear()} {shopName}
      </div>
    </footer>
  );
}

/* --- floating buttons (bottom right) -------------------------------------- */

export function ZariFloat({
  whatsappHref,
  instagramUrl,
  quietOnPhone = false,
}: {
  whatsappHref: string | null;
  instagramUrl: string | null | undefined;
  /** Product page: on a phone the buttons would sit over "Buy now", so they hide there. */
  quietOnPhone?: boolean;
}) {
  return (
    <div className={`zr-float${quietOnPhone ? " zr-float-quiet" : ""}`}>
      {/* shown once the page is scrolled well down (data-zr-deep on the store root) */}
      <button
        type="button"
        className="zr-float-btn zr-float-top"
        aria-label="Back to top"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      >
        <ZIcon>
          <path d="M12 19V5m-6 6 6-6 6 6" />
        </ZIcon>
      </button>
      {whatsappHref ? (
        <a className="zr-float-btn zr-float-wa" href={whatsappHref} target="_blank" rel="noreferrer" aria-label="Chat on WhatsApp">
          <WhatsAppCrispIcon className="zr-float-icon" />
        </a>
      ) : null}
      {instagramUrl ? (
        <a className="zr-float-btn zr-float-ig" href={instagramUrl} target="_blank" rel="noreferrer" aria-label="Instagram">
          <InstagramBrandIcon className="zr-float-icon" />
        </a>
      ) : null}
    </div>
  );
}
