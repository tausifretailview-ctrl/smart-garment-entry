import { createContext, useContext, useEffect } from "react";
import { storefrontHomePath, storefrontPolicyPath } from "@/lib/storefrontPath";
import type { PublicStorefrontShop } from "@/lib/websiteTypes";
import {
  POLICY_IDS,
  POLICY_LINK_LABELS,
  POLICY_TITLES,
  policyBlocks,
  type PolicyId,
  type StorefrontPolicies,
} from "@/lib/storefrontPolicies";
import "./storefront-policy.css";

/**
 * One policy page of the public store (ellanoor.in/policy/refund …). Same page for every theme:
 * plain, readable, and with its own link, because payment gateways check these links.
 */
export function StorefrontPolicyPage({
  policy,
  policies,
  shop,
  orgSlug,
  businessName,
}: {
  policy: PolicyId;
  policies: StorefrontPolicies;
  shop: PublicStorefrontShop;
  orgSlug: string;
  businessName?: string | null;
}) {
  const shopName = shop.display_name || shop.name;
  const title = POLICY_TITLES[policy];
  const blocks = policyBlocks(policy, policies, {
    shopName,
    businessName,
    address: shop.address,
    whatsapp: shop.whatsapp_number,
    websiteUrl: typeof window !== "undefined" ? window.location.origin : null,
  });

  useEffect(() => {
    document.title = `${title} — ${shopName}`;
    window.scrollTo(0, 0);
  }, [title, shopName]);

  return (
    <div className="sp-page">
      <header className="sp-head">
        <a className="sp-brand" href={storefrontHomePath(orgSlug)}>
          {shop.logo_url ? <img className="sp-logo" src={shop.logo_url} alt="" /> : null}
          <span>{shopName}</span>
        </a>
        <a className="sp-back" href={storefrontHomePath(orgSlug)}>
          ← Back to shop
        </a>
      </header>

      <main className="sp-main">
        <h1 className="sp-title">{title}</h1>
        {blocks.map((b, i) =>
          b.kind === "heading" ? (
            <h2 key={i} className="sp-h2">
              {b.text}
            </h2>
          ) : b.kind === "para" ? (
            <p key={i} className="sp-p">
              {b.text}
            </p>
          ) : (
            <ul key={i} className="sp-ul">
              {b.items.map((item, j) => (
                <li key={j}>{item}</li>
              ))}
            </ul>
          ),
        )}
      </main>

      <footer className="sp-foot">
        <nav className="sp-foot-links" aria-label="Policies">
          {POLICY_IDS.map((id) => (
            <a key={id} href={storefrontPolicyPath(orgSlug, id)} aria-current={id === policy ? "page" : undefined}>
              {POLICY_LINK_LABELS[id]}
            </a>
          ))}
        </nav>
        <div className="sp-foot-copy">
          © {new Date().getFullYear()} {shopName}
        </div>
      </footer>
    </div>
  );
}

/** Whether this store shows its policy pages (set once in StorefrontApp). */
export const StorefrontPoliciesShownContext = createContext(false);

/** Policy links for a store footer (real links, so each page opens on its own address). */
export function StorefrontPolicyLinks({
  orgSlug,
  className,
  linkClassName,
}: {
  orgSlug: string;
  className?: string;
  linkClassName?: string;
}) {
  const shown = useContext(StorefrontPoliciesShownContext);
  if (!shown) return null;
  return (
    <div className={className}>
      {POLICY_IDS.map((id) => (
        <a key={id} className={linkClassName} href={storefrontPolicyPath(orgSlug, id)}>
          {POLICY_LINK_LABELS[id]}
        </a>
      ))}
    </div>
  );
}
