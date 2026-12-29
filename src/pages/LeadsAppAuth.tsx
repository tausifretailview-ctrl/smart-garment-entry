import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { LegalLinks } from "@/components/LegalLinks";
import { leadInitials, leadsAppHomePath } from "@/lib/leadsApp";
import { useShopAppLogin } from "@/hooks/useShopAppLogin";
import { useLeadsManifest } from "@/hooks/useLeadsManifest";
import { leaveLeadsAppMode } from "@/lib/leadsAppMode";
import { writeLeadsBootBrand } from "@/lib/leadsBootBrand";
import { LeadsBootSplash } from "@/components/leadsapp/LeadsBootSplash";
import { LeadsInstallCard } from "@/components/leadsapp/LeadsInstallCard";
import { LeadsMark, Rings } from "@/components/leadsapp/bits";
import "@/components/leadsapp/leadsApp.css";

/** The SQL 233 column is not in the generated types: only this one read is typed by hand. */
interface AccessQuery extends PromiseLike<{ data: { id: string } | null }> {
  select(columns: string): AccessQuery;
  eq(column: string, value: unknown): AccessQuery;
  is(column: string, value: null): AccessQuery;
  limit(n: number): AccessQuery;
  maybeSingle(): AccessQuery;
}
type AccessClient = { from(table: string): AccessQuery };

const NO_ACCESS = "This login has no Leads app access. Ask the owner to turn it on for you in Employee Master.";

/** Owner / manager, or a staff login with "Leads App Access" on in Employee Master. */
async function mayUseLeadsApp(orgId: string, userId: string): Promise<string | null> {
  const { data: member, error } = await supabase
    .from("organization_members")
    .select("role")
    .eq("user_id", userId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error || !member) return "This login does not belong to this shop.";
  if (member.role === "admin" || member.role === "manager") return null;
  // SQL 233 column; not in the generated types yet. Without SQL 233 the read fails = no access.
  const { data: employee } = await (supabase as unknown as AccessClient)
    .from("employees")
    .select("id")
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .eq("leads_app_access", true)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();
  return employee ? null : NO_ACCESS;
}

/**
 * Login of the Leads app (/{shop}/leads-app-login): staff sign in with the mobile number login
 * made in Employee Master (or an email login) and land on today's follow-ups.
 */
export default function LeadsAppAuth() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const navigate = useNavigate();
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const { shop, shopLoading, shopLoadFailed, tryShopAgain, loading, error, signIn } = useShopAppLogin({
    slug: orgSlug,
    mayUse: mayUseLeadsApp,
    home: leadsAppHomePath,
  });

  // "Install" on this page adds the shop's violet Leads app.
  useLeadsManifest(shop?.slug, shop?.name);

  useEffect(() => {
    document.title = shop?.name ? `Leads · ${shop.name}` : "Leads login";
  }, [shop?.name]);

  // The next opening of the app shows this shop's logo while it loads.
  useEffect(() => {
    if (shop) writeLeadsBootBrand({ slug: shop.slug, name: shop.name, logo: shop.logoUrl ?? null });
  }, [shop]);

  const top = (
    <div style={{ position: "relative", flex: 1, minHeight: 200, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "calc(env(safe-area-inset-top, 0px) + 24px) 20px 24px" }}>
      <LeadsMark size={96} />
      <h1 style={{ margin: "14px 0 0", fontSize: 38, lineHeight: 1, fontWeight: 750 }}>Leads</h1>
      <div style={{ marginTop: 6, fontSize: 16.5, color: "#CFC3E0" }}>by EzzyERP</div>
    </div>
  );
  const page = (children: React.ReactNode) => (
    <div className="leads-app la-back" data-testid="leads-app-login">
      <main className="la-phone la-scroll" style={{ background: "#24103A", color: "#fff", overflowY: "auto" }}>
        <Rings size={760} style={{ left: "50%", top: -210, marginLeft: -380 }} />
        {top}
        <div
          style={{
            position: "relative",
            flexShrink: 0,
            padding: "22px 20px calc(env(safe-area-inset-bottom, 0px) + 20px)",
            borderRadius: "30px 30px 0 0",
            background: "#fff",
            color: "var(--la-ink)",
          }}
        >
          {children}
        </div>
      </main>
    </div>
  );

  if (shopLoading) return <LeadsBootSplash message="Opening Leads…" />;

  if (!shop) {
    return page(
      <div style={{ padding: "10px 0 20px", textAlign: "center" }}>
        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>{shopLoadFailed ? "No connection" : "Shop not found"}</h2>
        <p className="la-muted" style={{ margin: "6px 0 0" }}>
          {shopLoadFailed ? "Could not reach the shop. Check the internet and try again." : "This link is not correct. Ask the owner for the Leads app link."}
        </p>
        {shopLoadFailed && (
          <button
            type="button"
            className="la-cta"
            style={{ width: "100%", marginTop: 18 }}
            onClick={tryShopAgain}
          >
            Try again
          </button>
        )}
      </div>,
    );
  }

  return page(
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div className="la-logo" style={{ border: "1px solid var(--la-line)" }}>
          {shop.logoUrl ? <img src={shop.logoUrl} alt="" /> : leadInitials(shop.name)}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 className="la-one" style={{ margin: 0, fontSize: 19, fontWeight: 700, lineHeight: 1.2 }}>
            {shop.name}
          </h2>
          <div className="la-muted" style={{ fontSize: 14.5 }}>
            Staff login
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
        <label className="la-label" htmlFor="leads_login_id">
          Mobile number or email
        </label>
        <input
          id="leads_login_id"
          type="text"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          className="la-field no-uppercase"
          placeholder="10 digit mobile"
          value={loginId}
          onChange={(e) => setLoginId(e.target.value)}
          disabled={loading}
          required
        />
        <label className="la-label" htmlFor="leads_password">
          Password
        </label>
        <div style={{ position: "relative" }}>
          <input
            id="leads_password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            className="la-field no-uppercase"
            style={{ paddingRight: 54 }}
            placeholder="Given by the owner"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading}
            required
          />
          <button
            type="button"
            className="la-mini"
            style={{ position: "absolute", right: 4, top: 4 }}
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? <EyeOff size={21} /> : <Eye size={21} />}
          </button>
        </div>
        <button type="submit" className="la-cta" style={{ width: "100%", marginTop: 18 }} disabled={loading}>
          {loading && <Loader2 size={20} className="la-spin" />}
          {loading ? "Logging in" : "Log in"}
        </button>
      </form>

      <div style={{ marginTop: 16 }}>
        <LeadsInstallCard />
      </div>
      <p className="la-muted" style={{ margin: "14px 0 0", textAlign: "center", fontSize: 14 }}>
        No login? Ask the owner to turn on Leads App Access for you in Employee Master.{" "}
        <button
          type="button"
          className="la-plain"
          style={{ fontWeight: 650, color: "var(--la-violet-ink)", textDecoration: "underline" }}
          onClick={() => {
            leaveLeadsAppMode();
            navigate(`/${shop.slug}`);
          }}
        >
          Open the shop login
        </button>
      </p>
      <LegalLinks />
    </>,
  );
}
