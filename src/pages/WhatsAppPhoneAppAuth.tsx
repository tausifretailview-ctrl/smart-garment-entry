import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { LegalLinks } from "@/components/LegalLinks";
import { useShopAppLogin } from "@/hooks/useShopAppLogin";
import { useWaAppManifest } from "@/hooks/useWaAppManifest";
import { isSoftwareOwner } from "@/lib/data/waOwner";
import { initials, WA_APP_NAME, WA_OWNER_SLUG, waAppHomePath } from "@/lib/waApp";
import { isWaOwnerView, leaveWaAppMode, rememberWaOwnerView } from "@/lib/waAppMode";
import { writeWaAppBootBrand } from "@/lib/waAppBootBrand";
import { Bubbles, MessagesMark } from "@/components/waapp/bits";
import { WaAppBootSplash } from "@/components/waapp/WaAppBootSplash";
import { WaInstallCard } from "@/components/waapp/WaInstallCard";
import "@/components/leadsapp/leadsApp.css";
import "@/components/waapp/waApp.css";

/**
 * Any login of the shop; what it may see inside follows User Rights (src/lib/waApp.ts waAppAccess).
 * The software owner's login needs no shop: it opens the view of every shop.
 */
async function belongsToShop(shopId: string, userId: string): Promise<string | null> {
  const { data, error } = await supabase.from("organization_members").select("role").eq("user_id", userId).eq("organization_id", shopId).maybeSingle();
  if (!error && data) {
    rememberWaOwnerView(false);
    return null;
  }
  if (!error && (await isSoftwareOwner(userId).catch(() => false))) {
    rememberWaOwnerView(true);
    return null;
  }
  return "This login does not belong to this shop.";
}
const homeAfterLogin = (slug: string) => waAppHomePath(isWaOwnerView() ? WA_OWNER_SLUG : slug);

/** Login of the WhatsApp phone app (/{shop}/whatsapp-app-login): same login as Ezzy ERP. */
export default function WhatsAppPhoneAppAuth() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const navigate = useNavigate();
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const { shop, shopLoading, shopLoadFailed, tryShopAgain, loading, error, signIn } = useShopAppLogin({ slug: orgSlug, mayUse: belongsToShop, home: homeAfterLogin });

  // "Install" on this page adds the shop's green app.
  useWaAppManifest(shop?.slug, shop?.name);
  useEffect(() => {
    document.title = shop?.name ? `${WA_APP_NAME} · ${shop.name}` : WA_APP_NAME;
  }, [shop?.name]);
  // The next opening of the app shows this shop's logo while it loads.
  useEffect(() => {
    if (shop) writeWaAppBootBrand({ slug: shop.slug, name: shop.name, logo: shop.logoUrl ?? null });
  }, [shop]);

  if (shopLoading) return <WaAppBootSplash message={`Opening ${WA_APP_NAME}`} />;

  return (
    <div className="leads-app wa-app la-back" data-testid="wa-app-login">
      <main className="la-phone la-scroll" style={{ background: "var(--la-night)", color: "#fff", overflowY: "auto" }}>
        <Bubbles size={720} style={{ left: "50%", top: -150, marginLeft: -340 }} />
        <div style={{ position: "relative", flex: 1, minHeight: 220, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "calc(env(safe-area-inset-top, 0px) + 24px) 20px 24px", textAlign: "center" }}>
          <MessagesMark size={92} />
          <h1 style={{ margin: "16px 0 0", fontSize: 34, lineHeight: 1.05, fontWeight: 750 }}>{WA_APP_NAME}</h1>
          <div style={{ marginTop: 6, fontSize: 16.5, color: "var(--wa-on-night)" }}>Your shop’s WhatsApp, by EzzyERP</div>
        </div>
        <div style={{ position: "relative", flexShrink: 0, padding: "22px 20px calc(env(safe-area-inset-bottom, 0px) + 20px)", borderRadius: "30px 30px 0 0", background: "#fff", color: "var(--la-ink)" }}>
          {!shop ? (
            <div style={{ padding: "10px 0 20px", textAlign: "center" }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>{shopLoadFailed ? "No connection" : "Shop not found"}</h2>
              <p className="la-muted" style={{ margin: "6px 0 0" }}>
                {shopLoadFailed ? "Could not reach the shop. Check the internet and try again." : "This link is not correct. Open the app link from Settings, WhatsApp on the computer."}
              </p>
              {shopLoadFailed && (
                <button type="button" className="la-cta" style={{ width: "100%", marginTop: 18 }} onClick={tryShopAgain}>
                  Try again
                </button>
              )}
            </div>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div className="la-logo" style={{ border: "1px solid var(--la-line)" }}>
                  {shop.logoUrl ? <img src={shop.logoUrl} alt="" /> : initials(shop.name)}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h2 className="la-one" style={{ margin: 0, fontSize: 19, fontWeight: 700, lineHeight: 1.2 }}>
                    {shop.name}
                  </h2>
                  <div className="la-muted" style={{ fontSize: 14.5 }}>
                    Same login as Ezzy ERP
                  </div>
                </div>
              </div>
              {error && (
                <div role="alert" style={{ marginTop: 14, padding: "11px 14px", borderRadius: 14, background: "#FDEAE7", color: "#8E1D13", fontSize: 15.5, fontWeight: 600 }}>
                  {error}
                </div>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void signIn(loginId, password);
                }}
              >
                <label className="la-label" htmlFor="wa_login_id">
                  Email or mobile number
                </label>
                <input id="wa_login_id" type="text" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} className="la-field no-uppercase" value={loginId} onChange={(e) => setLoginId(e.target.value)} disabled={loading} required />
                <label className="la-label" htmlFor="wa_password">
                  Password
                </label>
                <div style={{ position: "relative" }}>
                  <input id="wa_password" type={showPassword ? "text" : "password"} autoComplete="current-password" className="la-field no-uppercase" style={{ paddingRight: 54 }} value={password} onChange={(e) => setPassword(e.target.value)} disabled={loading} required />
                  <button type="button" className="la-mini" style={{ position: "absolute", right: 4, top: 4 }} onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"}>
                    {showPassword ? <EyeOff size={21} /> : <Eye size={21} />}
                  </button>
                </div>
                <button type="submit" className="la-cta" style={{ width: "100%", marginTop: 18 }} disabled={loading}>
                  {loading && <Loader2 size={20} className="la-spin" />}
                  {loading ? "Logging in" : "Log in"}
                </button>
              </form>
              <div style={{ marginTop: 16 }}>
                <WaInstallCard />
              </div>
              <p className="la-muted" style={{ margin: "14px 0 0", textAlign: "center", fontSize: 14 }}>
                Forgot the password?{" "}
                <button
                  type="button"
                  className="la-plain"
                  style={{ fontWeight: 650, color: "var(--la-violet-ink)", textDecoration: "underline" }}
                  onClick={() => {
                    leaveWaAppMode();
                    navigate(`/${shop.slug}`);
                  }}
                >
                  Open the shop login
                </button>
              </p>
              <LegalLinks />
            </>
          )}
        </div>
      </main>
    </div>
  );
}
