import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { validateAuth } from "@/lib/validations";
import { fieldSalesLoginIdToEmail, otherShopMobileLogins } from "@/lib/fieldSalesLogin";
import { storeOrgSlug } from "@/lib/orgSlug";

type LoginRpcFn = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

export interface LoginShop {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string;
}

const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 60_000;

/** May this login use the app in this shop: null = yes, else what to say. */
export type MayUseApp = (shopId: string, userId: string) => Promise<string | null>;

/**
 * Login of a shop's phone app (Leads, WhatsApp): finds the shop from the address, signs in with
 * the mobile number login made in Employee Master or an email login, checks the access and opens
 * `home`. A login already signed in goes straight in. The page draws its own look around it.
 */
export function useShopAppLogin({ slug, mayUse, home }: { slug: string | undefined; mayUse: MayUseApp; home: (slug: string) => string }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [shop, setShop] = useState<LoginShop | null>(null);
  const [shopLoading, setShopLoading] = useState(true);
  const [shopLoadFailed, setShopLoadFailed] = useState(false);
  const [shopTry, setShopTry] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [attempts, setAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState(0);
  // While this page signs in, the "already signed in" check below must not run in parallel.
  const [signingIn, setSigningIn] = useState(false);
  const page = useRef({ mayUse, home });
  page.current = { mayUse, home };

  const enter = useCallback(
    (shopSlug: string) => {
      storeOrgSlug(shopSlug);
      navigate(page.current.home(shopSlug), { replace: true });
    },
    [navigate],
  );

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setShopLoadFailed(false);
      if (!slug) {
        setShopLoading(false);
        return;
      }
      try {
        // The public shop lookup (same as the shop login): works before sign-in.
        const { data, error: e } = await supabase.rpc("get_org_public_info" as never, { p_slug: slug } as never);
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
  }, [slug, shopTry]);

  // Already signed in (app reopened): go straight in.
  useEffect(() => {
    if (!user || !shop || signingIn) return;
    let cancelled = false;
    void page.current.mayUse(shop.id, user.id).then((refused) => {
      if (!cancelled && refused === null) enter(shop.slug);
    });
    return () => {
      cancelled = true;
    };
  }, [user, shop, signingIn, enter]);

  const signIn = async (loginId: string, password: string) => {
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
      // Employee Master with "Use same login" (SQL 226, SQL 233).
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
      const refused = await page.current.mayUse(shop.id, authData.user.id);
      if (refused !== null) {
        setError(refused);
        await supabase.auth.signOut({ scope: "local" });
        return;
      }
      enter(shop.slug);
    } catch {
      setError("Could not sign in. Check the internet and try again.");
    } finally {
      setLoading(false);
      setSigningIn(false);
    }
  };

  return {
    shop,
    shopLoading,
    shopLoadFailed,
    tryShopAgain: () => {
      setShopLoading(true);
      setShopTry((n) => n + 1);
    },
    loading,
    error,
    signIn,
  };
}
