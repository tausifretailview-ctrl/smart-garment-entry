import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AlertCircle, ArrowRight, Eye, EyeOff, Truck, Loader2, Lock, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { LegalLinks } from "@/components/LegalLinks";
import { validateAuth } from "@/lib/validations";
import { fieldSalesLoginIdToEmail, otherShopMobileLogins } from "@/lib/fieldSalesLogin";
import { storeOrgSlug } from "@/lib/orgSlug";
import { useDispatchManifest } from "@/hooks/useDispatchManifest";
import { leaveDispatchAppMode } from "@/lib/dispatchAppMode";
import { DispatchInstallCard } from "@/components/dispatch/DispatchInstallCard";
import { DispatchBootSplash } from "@/components/dispatch/DispatchBootSplash";
import { writeDispatchBootBrand } from "@/lib/dispatchBootBrand";

type LoginRpcFn = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

interface ShopInfo {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string;
}

/** The SQL 201 column is not in the generated types: only this one read is typed by hand. */
interface AccessQuery extends PromiseLike<{ data: { id: string } | null }> {
  select(columns: string): AccessQuery;
  eq(column: string, value: unknown): AccessQuery;
  is(column: string, value: null): AccessQuery;
  limit(n: number): AccessQuery;
  maybeSingle(): AccessQuery;
}
type AccessClient = { from(table: string): AccessQuery };

const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 60_000;
const NO_ACCESS = "This login has no Dispatch app access. Ask the owner to turn it on for you in Employee Master.";

/** Owner / manager, or a staff login with "Dispatch App Access" on in Employee Master. */
async function mayUseDispatchApp(orgId: string, userId: string): Promise<"yes" | "no" | "not_member"> {
  const { data: member, error } = await supabase
    .from("organization_members")
    .select("role")
    .eq("user_id", userId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error || !member) return "not_member";
  if (member.role === "admin" || member.role === "manager") return "yes";
  // SQL 201 column; not in the generated types yet. Without SQL 201 the read fails = no access.
  const { data: employee } = await (supabase as unknown as AccessClient)
    .from("employees")
    .select("id")
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .eq("dispatch_app_access", true)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();
  return employee ? "yes" : "no";
}

/**
 * Login of the Dispatch app (/{shop}/dispatch-app-login): staff sign in with the mobile number
 * login made in Employee Master (or an email login) and land on the orders to pack and dispatch.
 */
export default function DispatchAppAuth() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [shopLoading, setShopLoading] = useState(true);
  const [shopLoadFailed, setShopLoadFailed] = useState(false);
  const [shopTry, setShopTry] = useState(0);
  const [shop, setShop] = useState<ShopInfo | null>(null);
  const [error, setError] = useState("");
  const [attempts, setAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState<number>(0);
  // While this page signs in, the "already signed in" check below must not run in parallel.
  const [signingIn, setSigningIn] = useState(false);

  // "Install" on this page adds the shop's green Dispatch app.
  useDispatchManifest(shop?.slug, shop?.name);

  useEffect(() => {
    document.title = shop?.name ? `Dispatch · ${shop.name}` : "Dispatch login";
  }, [shop?.name]);

  // The next opening of the app shows this shop's logo while it loads.
  useEffect(() => {
    if (shop) writeDispatchBootBrand({ slug: shop.slug, name: shop.name, logo: shop.logoUrl ?? null });
  }, [shop]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setShopLoadFailed(false);
      if (!orgSlug) {
        setShopLoading(false);
        return;
      }
      try {
        // The public shop lookup (same as the shop login): works before sign-in.
        const { data, error: e } = await supabase.rpc("get_org_public_info" as never, { p_slug: orgSlug } as never);
        if (e) throw e;
        const info = data as
          | { id?: string; name?: string; slug?: string; business_name?: string; bill_barcode_settings?: { logo_url?: string; login_display_name?: string } }
          | null;
        if (cancelled) return;
        if (info?.id && info.slug) {
          setShop({
            id: info.id,
            slug: info.slug,
            name: info.bill_barcode_settings?.login_display_name || info.business_name || info.name || info.slug,
            logoUrl: info.bill_barcode_settings?.logo_url,
          });
        } else {
          setShop(null);
        }
      } catch {
        if (!cancelled) setShopLoadFailed(true);
      } finally {
        if (!cancelled) setShopLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [orgSlug, shopTry]);

  // Already signed in (app reopened): go straight in.
  useEffect(() => {
    if (!user || !shop || signingIn) return;
    let cancelled = false;
    void mayUseDispatchApp(shop.id, user.id).then((ok) => {
      if (cancelled || ok !== "yes") return;
      storeOrgSlug(shop.slug);
      navigate(`/${shop.slug}/dispatch-app`, { replace: true });
    });
    return () => {
      cancelled = true;
    };
  }, [user, shop, signingIn, navigate]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop) return;
    if (lockoutUntil > Date.now()) {
      toast.error(`Too many failed attempts. Please wait ${Math.ceil((lockoutUntil - Date.now()) / 1000)} seconds.`);
      return;
    }
    // A mobile number (login made in Employee Master) becomes this shop's mobile login.
    const email = fieldSalesLoginIdToEmail(loginId, shop.slug);
    if (!email.includes("@")) {
      toast.error("Enter your mobile number or email.");
      return;
    }
    const validation = validateAuth(email, password);
    if (!validation.success) {
      toast.error(validation.error);
      return;
    }

    setLoading(true);
    setSigningIn(true);
    setError("");
    try {
      await supabase.auth.signOut({ scope: "local" });
      localStorage.removeItem("auth_refresh_lock");
      let { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email, password });
      // Same staff in two shops: the mobile login may be the other shop's, linked here in
      // Employee Master with "Use same login" (SQL 226).
      if (authError && /invalid login credentials/i.test(authError.message)) {
        const others = await otherShopMobileLogins(
          (fn, args) => (supabase as unknown as { rpc: LoginRpcFn }).rpc(fn, args),
          shop.id,
          loginId,
          email,
        );
        for (const other of others) {
          const retry = await supabase.auth.signInWithPassword({ email: other, password });
          if (!retry.error) {
            authData = retry.data;
            authError = null;
            break;
          }
        }
      }
      if (authError || !authData.user) {
        const n = attempts + 1;
        if (n >= MAX_LOGIN_ATTEMPTS) {
          setAttempts(0);
          setLockoutUntil(Date.now() + LOCKOUT_MS);
          setError("Too many failed attempts. Please wait 1 minute before trying again.");
        } else {
          setAttempts(n);
          setError(
            authError?.message.includes("Invalid login credentials") || !authError
              ? `Wrong mobile number / email or password (${MAX_LOGIN_ATTEMPTS - n} attempts remaining)`
              : `${authError.message} (${MAX_LOGIN_ATTEMPTS - n} attempts remaining)`,
          );
        }
        return;
      }
      setAttempts(0);
      const ok = await mayUseDispatchApp(shop.id, authData.user.id);
      if (ok !== "yes") {
        setError(ok === "not_member" ? "This login does not belong to this shop." : NO_ACCESS);
        await supabase.auth.signOut({ scope: "local" });
        return;
      }
      storeOrgSlug(shop.slug);
      navigate(`/${shop.slug}/dispatch-app`, { replace: true });
    } catch {
      setError("Could not sign in. Check the internet and try again.");
    } finally {
      setLoading(false);
      setSigningIn(false);
    }
  };

  const band = (
    <div className="shrink-0 px-5 pb-10 text-white" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 18px)" }}>
      <div className="mx-auto flex max-w-[440px] items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20">
          <Truck className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h1 className="text-xl font-bold leading-tight">Dispatch</h1>
          <p className="text-xs leading-tight text-emerald-100">Pack, dispatch and deliver orders</p>
        </div>
      </div>
    </div>
  );
  const page = "flex h-dvh flex-col overflow-y-auto bg-gradient-to-br from-emerald-900 via-emerald-800 to-emerald-600";
  const sheet = "-mt-5 flex flex-1 flex-col rounded-t-[28px] bg-white px-5 pt-6";

  if (shopLoading) return <DispatchBootSplash message="Opening Dispatch…" />;

  if (!shop) {
    return (
      <div className={page}>
        {band}
        <div className={`${sheet} items-center pt-10 text-center`}>
          <AlertCircle className="h-12 w-12 text-emerald-600" />
          <h2 className="mt-3 text-xl font-bold text-slate-900">{shopLoadFailed ? "No connection" : "Shop not found"}</h2>
          <p className="mt-1 max-w-xs text-sm text-slate-600">
            {shopLoadFailed ? "Could not reach the shop. Check the internet and try again." : "This link is not correct. Ask the owner for the Dispatch app link."}
          </p>
          {shopLoadFailed && (
            <button
              type="button"
              onClick={() => { setShopLoading(true); setShopTry((n) => n + 1); }}
              className="mt-5 inline-flex h-12 items-center rounded-full bg-emerald-700 px-6 text-base font-bold text-white active:bg-emerald-800"
            >
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  const inputClass =
    "no-uppercase h-12 w-full rounded-xl border border-slate-300 bg-white pl-11 pr-3 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 disabled:opacity-60";

  return (
    <div className={page} data-testid="dispatch-app-login">
      {band}
      <div className={sheet} style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 24px)" }}>
        <div className="mx-auto w-full max-w-[440px] space-y-5">
          <div className="text-center">
            <div className="mx-auto flex h-[84px] w-[84px] items-center justify-center rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm">
              {shop.logoUrl ? (
                <img src={shop.logoUrl} alt={shop.name} className="max-h-full max-w-full object-contain" />
              ) : (
                <Truck className="h-9 w-9 text-emerald-600" />
              )}
            </div>
            <h2 className="mt-3 text-lg font-bold uppercase tracking-wide text-slate-900">{shop.name}</h2>
            <p className="text-sm text-slate-500">Sign in with your staff login</p>
          </div>

          {error && (
            <Alert variant="destructive" className="rounded-xl">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <form onSubmit={handleSignIn} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="dispatch_login_id" className="block text-sm font-semibold text-slate-700">
                Mobile number or email
              </label>
              <div className="relative">
                <Smartphone className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input
                  id="dispatch_login_id"
                  type="text"
                  inputMode="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="Mobile number or email"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  disabled={loading}
                  required
                  className={inputClass}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="dispatch_password" className="block text-sm font-semibold text-slate-700">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input
                  id="dispatch_password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                  required
                  className={`${inputClass} pr-12`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-slate-500 active:bg-slate-100"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-700 text-base font-bold text-white shadow-md shadow-emerald-500/30 active:scale-[0.99] disabled:opacity-60"
            >
              {loading ? (<><Loader2 className="h-5 w-5 animate-spin" /> Signing in...</>) : (<>Sign In <ArrowRight className="h-5 w-5" /></>)}
            </button>
          </form>

          <DispatchInstallCard />

          <LegalLinks />

          <div className="space-y-1 pb-2 text-center text-xs text-slate-500">
            <p>No login? Ask the owner to turn on Dispatch App Access for you in Employee Master.</p>
            <p>
              Owner or office staff?{" "}
              <button
                type="button"
                className="font-semibold text-slate-800 underline underline-offset-2"
                onClick={() => { leaveDispatchAppMode(); navigate(`/${shop.slug}`); }}
              >
                Open the shop login
              </button>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
