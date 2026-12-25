import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { getStorefrontCustomDomainSlug, parseStorefrontPath, storefrontHomePath, storefrontProductPath } from "@/lib/storefrontPath";
import { hideAppBootSplash } from "@/lib/appBootSplash";
import { storeBrandKey, writeStoreBootBrand } from "@/lib/storefrontBootBrand";
import type { PublicStorefrontPayload, PublicStorefrontProduct } from "@/lib/websiteTypes";
import { applyStorefrontThemeVars, isEllaNoorSlug } from "./storefrontTheme";
import { loadPublicStorefront } from "./storefrontClient";
import { buildPublicStorefrontMenuTree } from "@/lib/websiteMenuTree";
import { StorefrontHome } from "./StorefrontHome";
import { StorefrontProduct } from "./StorefrontProduct";
import { EllaStorefront } from "./EllaStorefront";
import { EllaStorefrontSkeleton } from "./EllaStorefrontHome";
import { StreetStorefront, StreetStorefrontSkeleton } from "./StreetStorefront";
import { StorefrontPoliciesShownContext, StorefrontPolicyPage } from "./StorefrontPolicyPage";
import { DEFAULT_STOREFRONT_POLICIES, storefrontPoliciesShown } from "@/lib/storefrontPolicies";
import { storefrontPolicyPath } from "@/lib/storefrontPath";
import { ensureEllaFonts, ensureStoreFonts, ensureStreetFonts, ensureZariFonts } from "./ellaFonts";
import {
  isStorefrontThemeId,
  resolveStorefrontTheme,
  type StorefrontThemeId,
} from "@/lib/storefrontThemes";
import { razorpayTestRequested } from "./razorpayCheckout";
import "./ella-storefront.css";

const THEME_HINT_PREFIX = "ezzy:store-theme:";
/** Shortest gap between catalogue reloads when the shopper comes back to the tab. */
const STOCK_REFRESH_MIN_MS = 60_000;

/** Theme this browser saw last time, so the loading screen already matches the store. */
function readThemeHint(slug: string | null | undefined): StorefrontThemeId | null {
  if (!slug) return null;
  try {
    const stored = window.localStorage.getItem(THEME_HINT_PREFIX + slug.toLowerCase());
    return isStorefrontThemeId(stored) ? stored : null;
  } catch {
    return null;
  }
}

function writeThemeHint(slug: string, theme: StorefrontThemeId): void {
  try {
    window.localStorage.setItem(THEME_HINT_PREFIX + slug.toLowerCase(), theme);
  } catch {
    /* storage blocked — the next visit just starts on the default loading screen */
  }
}

export function StorefrontApp() {
  // ?paytest=1 (shop's Razorpay test keys) is read once on arrival: opening a product changes the address.
  useState(() => {
    try {
      razorpayTestRequested(window.location.search, window.sessionStorage);
    } catch {
      /* storage blocked */
    }
    return null;
  });
  const path = window.location.pathname;
  const parsed = useMemo(() => parseStorefrontPath(path), [path]);
  const [payload, setPayload] = useState<PublicStorefrontPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Website → Theme decides the look. Until the store answers, use the last theme this
  // browser saw; a shop that never chose keeps its default (atelier for ella-noor only).
  const savedTheme = isStorefrontThemeId(payload?.theme) ? payload.theme : null;
  const theme: StorefrontThemeId = payload
    ? resolveStorefrontTheme(savedTheme, parsed?.orgSlug)
    : isEllaNoorSlug(parsed?.orgSlug)
      ? "ella-noor"
      : readThemeHint(parsed?.orgSlug) ?? "classic";
  const ella = theme === "ella-noor";
  const zari = theme === "zari";
  // Zari is the Street store drawn in another style, so it takes every Street code path.
  const street = theme === "street" || zari;
  // Read through a ref: the theme is only known after the first load, and it must not restart it.
  const liveStockRef = useRef(false);
  liveStockRef.current = ella || street;

  useEffect(() => {
    if (payload?.published && parsed?.orgSlug) writeThemeHint(parsed.orgSlug, theme);
  }, [payload?.published, parsed?.orgSlug, theme]);

  useEffect(() => {
    if (!ella && !street) {
      ensureStoreFonts();
      return;
    }
    if (zari) ensureZariFonts();
    else if (street) ensureStreetFonts();
    else ensureEllaFonts();
    document.documentElement.classList.add("ella-root");
    document.body.classList.add("ella-root");
    // Street / Zari: lets the header stay at the top while the page scrolls (street-storefront.css).
    document.body.classList.toggle("street-root", street);
    return () => {
      document.documentElement.classList.remove("ella-root");
      document.body.classList.remove("ella-root", "street-root");
    };
  }, [ella, street, zari]);

  useEffect(() => {
    if (!parsed?.orgSlug) {
      setLoading(false);
      setError("Store not found");
      return;
    }
    let cancelled = false;
    let lastLoadAt = Date.now();
    const load = () => {
      loadPublicStorefront(parsed.orgSlug)
        .then((data) => {
          if (!cancelled) setPayload(data);
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : "Could not load this store");
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    };
    setLoading(true);
    setError(null);
    load();
    const onFocus = () => {
      if (!liveStockRef.current) return;
      if (document.visibilityState === "hidden") return;
      // At most once a minute: the catalogue is the heaviest read on the shared database, and
      // focus + visibilitychange both fire on every return (e.g. back from the UPI app).
      // Checkout re-checks stock, so a minute-old size list is safe.
      if (Date.now() - lastLoadAt < STOCK_REFRESH_MIN_MS) return;
      lastLoadAt = Date.now();
      loadPublicStorefront(parsed.orgSlug)
        .then((data) => {
          if (!cancelled) setPayload(data);
        })
        .catch(() => {
          /* keep last good catalogue on a background refresh failure */
        });
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [parsed?.orgSlug]);

  const canonicalSlug = payload?.shop?.slug || parsed?.orgSlug || "";
  const shopName = payload?.shop?.display_name || payload?.shop?.name || canonicalSlug || "Store";
  const accent = payload?.shop?.theme_accent_color || "#E2A33B";

  useEffect(() => {
    if (!parsed || !payload?.published || !payload.shop?.slug) return;
    if (payload.shop.slug === parsed.orgSlug) return;
    const next = parsed.policy
      ? storefrontPolicyPath(payload.shop.slug, parsed.policy)
      : parsed.productId
      ? storefrontProductPath(payload.shop.slug, parsed.productId)
      : storefrontHomePath(payload.shop.slug);
    window.history.replaceState(null, "", next);
  }, [parsed, payload]);

  useEffect(() => {
    // While loading, keep the shop name index.html set from the last visit.
    // A policy page sets its own title.
    if (payload?.published && parsed?.policy && storefrontPoliciesShown(payload.policies, canonicalSlug)) {
      /* StorefrontPolicyPage */
    } else if (payload?.published) document.title = `${shopName} — Store`;
    else if (!loading) document.title = "Store";
    applyStorefrontThemeVars(accent);
  }, [shopName, accent, payload?.published, payload?.policies, canonicalSlug, loading, parsed?.policy]);

  // Logo + name for the loading screen on the next visit (index.html), and hide that screen
  // now that the store is ready.
  const brandName = payload?.published ? shopName : null;
  const brandLogo = payload?.published ? payload.shop?.logo_url || null : null;
  useEffect(() => {
    if (!brandName || !parsed) return;
    const customDomain = Boolean(getStorefrontCustomDomainSlug());
    const brand = { name: brandName, logo: brandLogo };
    writeStoreBootBrand(
      storeBrandKey({ customDomain, hostname: window.location.hostname, slug: parsed.orgSlug }),
      brand,
    );
    if (!customDomain && canonicalSlug && canonicalSlug !== parsed.orgSlug) {
      writeStoreBootBrand(storeBrandKey({ customDomain: false, hostname: "", slug: canonicalSlug }), brand);
    }
  }, [brandName, brandLogo, parsed, canonicalSlug]);

  useEffect(() => {
    if (!loading) hideAppBootSplash();
  }, [loading]);

  // Browser tab icon: the shop's own logo instead of the app icon (e.g. on ellanoor.in).
  const shopLogo = payload?.published ? payload.shop?.logo_url || null : null;
  useEffect(() => {
    if (!shopLogo) return;
    setShopTabIcon(shopLogo);
  }, [shopLogo]);

  if (!parsed) {
    return (
      <Unavailable
        ella={false}
        title="Store not found"
        body="This link does not point to a shop catalogue."
      />
    );
  }

  if (loading) {
    if (street) return <StreetStorefrontSkeleton look={zari ? "zari" : "street"} />;
    return ella ? <EllaStorefrontSkeleton /> : <div className="storefront-loading">Loading catalogue…</div>;
  }

  if (error || !payload?.published) {
    return (
      <Unavailable
        ella={ella}
        title="Catalogue unavailable"
        body="This shop's catalogue is not available right now."
      />
    );
  }

  const policiesShown = storefrontPoliciesShown(payload.policies, canonicalSlug);
  const withPolicyLinks = (node: ReactElement) => (
    <StorefrontPoliciesShownContext.Provider value={policiesShown}>{node}</StorefrontPoliciesShownContext.Provider>
  );

  if (parsed.policy && policiesShown) {
    return (
      <StorefrontPolicyPage
        policy={parsed.policy}
        policies={payload.policies ?? DEFAULT_STOREFRONT_POLICIES}
        shop={payload.shop!}
        orgSlug={canonicalSlug}
        businessName={payload.business_name}
      />
    );
  }

  const products = payload.products || [];
  const menuTree = buildPublicStorefrontMenuTree(payload.menus || []);
  const selected: PublicStorefrontProduct | undefined = parsed.productId
    ? products.find((p) => p.product_id === parsed.productId || p.id === parsed.productId)
    : undefined;

  if (street) {
    return withPolicyLinks(
      <StreetStorefront
        look={zari ? "zari" : "street"}
        banners={payload.banners || []}
        videos={payload.videos || []}
        showcase={payload.showcase !== false}
        reviews={payload.reviews}
        sizeHelper={payload.sizeHelper}
        trialRoom={payload.trialRoom?.enabled === true}
        signals={payload.signals}
        requests={payload.requests}
        strips={payload.strips}
        currency={payload.currency}
        shop={payload.shop!}
        orgSlug={canonicalSlug}
        products={products}
        sections={payload.sections || []}
        menus={menuTree}
        initialProductId={parsed.productId}
      />
    );
  }

  if (ella) {
    return withPolicyLinks(
      <EllaStorefront
        trialRoom={payload.trialRoom?.enabled === true}
        shop={payload.shop!}
        orgSlug={canonicalSlug}
        products={products}
        sections={payload.sections || []}
        menus={menuTree}
        initialProductId={parsed.productId}
      />
    );
  }

  if (parsed.productId && !selected) {
    return (
      <Unavailable
        ella={false}
        title="Product not found"
        body="This item is no longer listed."
        actionHref={storefrontHomePath(canonicalSlug)}
        actionLabel="Back to store"
      />
    );
  }

  if (selected) {
    return withPolicyLinks(
      <StorefrontProduct
        trialRoom={payload.trialRoom?.enabled === true}
        shop={payload.shop!}
        orgSlug={canonicalSlug}
        product={selected}
      />
    );
  }

  return withPolicyLinks(
    <StorefrontHome
      shop={payload.shop!}
      orgSlug={canonicalSlug}
      products={products}
      menus={menuTree}
    />
  );
}

function Unavailable({
  title,
  body,
  actionLabel,
  actionHref,
  ella,
}: {
  title: string;
  body: string;
  actionLabel?: string;
  actionHref?: string;
  ella: boolean;
}) {
  if (ella) {
    return (
      <div className="ella-store ella-unavailable">
        <div className="ella-unavailable-inner">
          <div className="ella-display" style={{ fontSize: 22 }}>
            {title}
          </div>
          <p className="ella-collection-lead">{body}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="storefront-page flex min-h-screen items-center justify-center px-6">
      <div className="max-w-md text-center">
        <div className="text-lg font-semibold text-[color:var(--store-charcoal)]">{title}</div>
        <p className="mt-2 text-sm text-[color:var(--store-muted)]">{body}</p>
        {actionLabel && actionHref ? (
          <a href={actionHref} className="storefront-btn-primary mt-5 inline-block px-6">
            {actionLabel}
          </a>
        ) : null}
      </div>
    </div>
  );
}

/** Points every favicon / home-screen icon link at the shop logo. */
function setShopTabIcon(url: string) {
  const head = document.head;
  head.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"]').forEach((el) => el.remove());
  const icon = document.createElement("link");
  icon.rel = "icon";
  icon.href = url;
  head.appendChild(icon);
  head.querySelectorAll<HTMLLinkElement>('link[rel="apple-touch-icon"]').forEach((el) => {
    el.href = url;
  });
}
