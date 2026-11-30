import { createContext, useContext, useEffect, useState, useCallback, useRef, ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./AuthContext";
import { isAuthRateLimitError, PROACTIVE_REFRESH_WITHIN_SEC } from "@/lib/authRefreshGuard";

interface Organization {
  id: string;
  name: string;
  slug: string;
  subscription_tier: "free" | "basic" | "professional" | "enterprise";
  enabled_features: string[];
  settings: Record<string, any>;
  organization_type: "business" | "school" | "whatsapp";
  organization_number: number;
  is_suspended?: boolean;
  suspension_reason?: string | null;
  /** Membership role attached from `organization_members` — avoids a second query in switchOrganization. */
  member_role?: "admin" | "manager" | "user";
}

interface OrganizationContextType {
  currentOrganization: Organization | null;
  organizations: Organization[];
  organizationRole: "admin" | "manager" | "user" | null;
  loading: boolean;
  fetchError: boolean;
  hasResolvedOrganizations: boolean;
  switchOrganization: (orgId: string) => void;
  refetchOrganizations: () => void;
  hasFeature: (featureName: string) => boolean;
  canAccessFeature: (featureName: string, requiredTier?: string) => boolean;
}

// Cold start in desktop WebView / slow networks can easily exceed 6s.
// Bump to 20s and fall back to cached orgs on timeout instead of blanking the app.
const ORG_FETCH_TIMEOUT = 20000;
const SESSION_REFRESH_IF_EXPIRES_WITHIN_SEC = PROACTIVE_REFRESH_WITHIN_SEC;
const ORG_CACHE_KEY_PREFIX = "cachedOrgs_";

const OrganizationContext = createContext<OrganizationContextType>({
  currentOrganization: null,
  organizations: [],
  organizationRole: null,
  loading: true,
  fetchError: false,
  hasResolvedOrganizations: false,
  switchOrganization: () => {},
  refetchOrganizations: () => {},
  hasFeature: () => false,
  canAccessFeature: () => false,
});

export const useOrganization = () => useContext(OrganizationContext);

const cacheOrgs = (userId: string, orgs: { id: string; slug: string; name: string }[]) => {
  try {
    localStorage.setItem(`${ORG_CACHE_KEY_PREFIX}${userId}`, JSON.stringify(orgs));
  } catch { /* quota exceeded */ }
};

const getCachedOrgs = (userId: string): { id: string; slug: string; name: string }[] | null => {
  try {
    const raw = localStorage.getItem(`${ORG_CACHE_KEY_PREFIX}${userId}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export const OrganizationProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [currentOrganization, setCurrentOrganization] = useState<Organization | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [organizationRole, setOrganizationRole] = useState<"admin" | "manager" | "user" | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [hasResolvedOrganizations, setHasResolvedOrganizations] = useState(false);
  // Prevent duplicate concurrent fetches (StrictMode double-invoke, rapid remounts).
  const fetchingRef = useRef(false);
  /** The signed-in login's shops were read once: later reads refresh them without a loading screen. */
  const resolvedOnceRef = useRef(false);

  useEffect(() => {
    if (!user) {
      resolvedOnceRef.current = false;
      setCurrentOrganization(null);
      setOrganizations([]);
      setOrganizationRole(null);
      setLoading(false);
      setHasResolvedOrganizations(false);
      return;
    }
    fetchOrganizations();
  }, [user?.id]);

  // Helper: run the membership query
  const queryMemberships = async (userId: string) => {
    return supabase
      .from("organization_members")
      .select(`
        id, organization_id, user_id, role,
        organizations (id, name, slug, subscription_tier, enabled_features, settings, organization_type, organization_number, is_suspended, suspension_reason)
      `)
      .eq("user_id", userId);
  };

  // Helper: ensure the session JWT is fresh before querying
  const ensureFreshSession = async (): Promise<boolean> => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return false;
      const expiresAt = session.expires_at ?? 0;
      const nowSec = Math.floor(Date.now() / 1000);
      if (expiresAt - nowSec < SESSION_REFRESH_IF_EXPIRES_WITHIN_SEC) {
        console.log("Session token near-expiry, refreshing…");
        const { error } = await supabase.auth.refreshSession();
        if (error) {
          if (isAuthRateLimitError(error)) {
            console.warn("Session refresh rate-limited, keeping the current login");
            return true;
          }
          console.warn("Session refresh failed:", error.message);
          return false;
        }
      }
      return true;
    } catch {
      return false;
    }
  };

  const fetchOrganizations = useCallback(async () => {
    if (!user) return;
    if (fetchingRef.current) return;
    fetchingRef.current = true;

    // A refresh after the shops are known (Settings → Optional menus saved, Retry) runs in the
    // background: switching `loading` on again unmounted the whole app (OrgLayout's "Loading
    // organization…" screen) and Settings came back on the Company tab with its edits lost.
    const background = resolvedOnceRef.current;
    if (!background) {
      setLoading(true);
      setHasResolvedOrganizations(false);
    }
    setFetchError(false);

    // Optimistic seed: if we already cached this user's orgs from a prior session,
    // pre-populate `currentOrganization` from the URL slug so OrgLayout can render
    // the app shell immediately instead of waiting for the network round-trip
    // (previously triggered the 4s "Sync timeout reached, forcing render" warning).
    if (!currentOrganization) {
      const cached = getCachedOrgs(user.id);
      if (cached && cached.length > 0) {
        const cachedAsOrgs = cached.map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          subscription_tier: "free" as const,
          enabled_features: [],
          settings: {},
          organization_type: "business" as const,
          organization_number: 0,
        }));
        const selectedOrgSlug = localStorage.getItem("selectedOrgSlug");
        const preferred =
          cachedAsOrgs.find((o) => o.slug === selectedOrgSlug) ?? cachedAsOrgs[0];
        if (preferred) {
          setOrganizations(cachedAsOrgs);
          setCurrentOrganization(preferred);
          setOrganizationRole("user");
          // Keep loading=true so downstream can still await the authoritative fetch,
          // but OrgLayout's `isOrgSynced` unblocks the shell right away.
        }
      }
    }

    let didTimeout = false;
    const timeoutId = setTimeout(() => {
      // A background refresh keeps the shops already showing (the fallback below would replace
      // them with the cut-down cached list).
      if (background) return;
      didTimeout = true;
      console.warn("Organization fetch timed out after", ORG_FETCH_TIMEOUT, "ms — online=", navigator.onLine);
      // Try to fall back to cached orgs so the user can keep working instead of
      // seeing a Connection Problem screen on slow startup.
      const cached = getCachedOrgs(user.id);
      if (cached && cached.length > 0) {
        const cachedAsOrgs = cached.map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          subscription_tier: "free" as const,
          enabled_features: [],
          settings: {},
          organization_type: "business" as const,
          organization_number: 0,
        }));
        setOrganizations(cachedAsOrgs);
        const selectedOrgSlug = localStorage.getItem("selectedOrgSlug");
        const selected = cachedAsOrgs.find((o) => o.slug === selectedOrgSlug) ?? cachedAsOrgs[0];
        if (selected) {
          setCurrentOrganization(selected);
          setOrganizationRole("user");
        }
        setHasResolvedOrganizations(true);
        setLoading(false);
        return;
      }
      setFetchError(true);
      setLoading(false);
    }, ORG_FETCH_TIMEOUT);

    try {
      // Step 1: Ensure session JWT is fresh BEFORE querying
      const sessionOk = await ensureFreshSession();
      if (!sessionOk) {
        clearTimeout(timeoutId);
        if (didTimeout) return;
        console.warn("Session invalid/expired, cannot fetch orgs");
        setFetchError(true);
        setLoading(false);
        return;
      }

      // Step 2: Query memberships
      const { data: memberships, error: membershipError } = await queryMemberships(user.id);
      clearTimeout(timeoutId);
      // A slow answer that lands after the cached fallback still wins below: the
      // fallback seeds role "user" with no settings / features, and discarding the
      // real rows left the shop on that cut-down shell until the next reload.
      if (membershipError) throw membershipError;

      let orgs = memberships
        ?.map((m: any) => m.organizations)
        .filter(Boolean) as Organization[];

      // Attach membership role to each org so switchOrganization can resolve
      // synchronously from local state (no extra network round-trip).
      if (orgs && memberships) {
        const roleByOrg = new Map<string, "admin" | "manager" | "user">();
        memberships.forEach((m: any) => {
          if (m.organization_id && m.role) roleByOrg.set(m.organization_id, m.role);
        });
        orgs = orgs.map((o) => ({ ...o, member_role: roleByOrg.get(o.id) }));
      }

      // Step 3: Suspicious empty check — if cache says user HAD orgs, retry once with forced refresh
      if ((!orgs || orgs.length === 0) && getCachedOrgs(user.id)?.length) {
        console.warn("Empty org result but cache exists — forcing session refresh and retrying…");
        const { error: refreshErr } = await supabase.auth.refreshSession();
        if (refreshErr) {
          if (isAuthRateLimitError(refreshErr)) {
            console.warn("Refresh rate-limited, keeping the current login");
            setFetchError(true);
            setLoading(false);
            return;
          }
          console.warn("Refresh failed, signing out this browser only:", refreshErr.message);
          await supabase.auth.signOut({ scope: "local" });
          setFetchError(true);
          setLoading(false);
          return;
        }
        const { data: retryMemberships, error: retryErr } = await queryMemberships(user.id);
        if (retryErr) throw retryErr;
        orgs = retryMemberships
          ?.map((m: any) => m.organizations)
          .filter(Boolean) as Organization[];
      }

      setOrganizations(orgs || []);
      // A slow first answer (no cached shops on a new login) may land after the 20s timeout
      // already flagged an error: the real list wins, so clear it.
      setFetchError(false);

      if (orgs && orgs.length > 0) {
        cacheOrgs(user.id, orgs.map(o => ({ id: o.id, slug: o.slug, name: o.name })));
      }

      // Select the right organization
      const selectedOrgSlug = localStorage.getItem("selectedOrgSlug");
      let selectedOrg = orgs?.[0];
      let selectedMembership = memberships?.[0];

      if (selectedOrgSlug) {
        const foundOrg = orgs?.find((o) => o.slug === selectedOrgSlug);
        const foundMembership = memberships?.find((m: any) => m.organizations?.slug === selectedOrgSlug);
        if (foundOrg && foundMembership) {
          selectedOrg = foundOrg;
          selectedMembership = foundMembership;
          sessionStorage.removeItem("selectedOrgSlug");
        }
      } else {
        const storedOrgId = localStorage.getItem(`currentOrgId_${user.id}`);
        if (storedOrgId) {
          const foundOrg = orgs?.find((o) => o.id === storedOrgId);
          const foundMembership = memberships?.find((m: any) => m.organization_id === storedOrgId);
          if (foundOrg && foundMembership) {
            selectedOrg = foundOrg;
            selectedMembership = foundMembership;
          }
        }
      }

      if (selectedOrg && selectedMembership) {
        setCurrentOrganization(selectedOrg);
        setOrganizationRole(selectedMembership.role as any);
        localStorage.setItem(`currentOrgId_${user.id}`, selectedOrg.id);
      }

      setHasResolvedOrganizations(true);
      resolvedOnceRef.current = true;
    } catch (error) {
      clearTimeout(timeoutId);
      if (didTimeout) return;
      console.error("Error fetching organizations:", error);
      // A failed background refresh keeps the working app; only a first load shows the error.
      if (!background) setFetchError(true);
    } finally {
      setLoading(false);
      fetchingRef.current = false;
    }
  }, [user]);

  useEffect(() => {
    if (!currentOrganization?.id || !user?.id) return;
    let cancelled = false;
    (async () => {
      try {
        const { seedDefaultAccounts } = await import("@/utils/accounting/seedDefaultAccounts");
        await seedDefaultAccounts(currentOrganization.id, supabase);
      } catch (e) {
        if (!cancelled && import.meta.env.DEV) {
          console.warn("Default chart of accounts seed:", e);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentOrganization?.id, user?.id]);

  const switchOrganization = useCallback((orgId: string) => {
    if (!user) return;
    const org = organizations.find((o) => o.id === orgId);
    if (!org) return;
    // Switching companies must not leave any cached data from the previous
    // one reachable — a stale cart, stock figure, or balance from the wrong
    // company showing up after switching is a serious trust problem, not a
    // cosmetic one. Full clear, not selective invalidation, since we can't
    // enumerate every query key that might be missing an org-id scope.
    // Guarded on actually changing org so re-selecting the current one
    // (e.g. re-clicking it in the picker) doesn't wipe live, in-progress work.
    if (currentOrganization?.id !== orgId) {
      queryClient.clear();
    }
    setCurrentOrganization(org);
    if (org.member_role) {
      setOrganizationRole(org.member_role);
    }
    localStorage.setItem(`currentOrgId_${user.id}`, orgId);
    // Best-effort role refresh if role wasn't attached (legacy cache path).
    if (!org.member_role) {
      supabase
        .from("organization_members")
        .select("role")
        .eq("organization_id", orgId)
        .eq("user_id", user.id)
        .maybeSingle()
        .then(({ data }) => {
          if (data?.role) setOrganizationRole(data.role as any);
        });
    }
  }, [user, organizations, currentOrganization, queryClient]);

  const hasFeature = (featureName: string): boolean => {
    if (!currentOrganization) return false;
    return currentOrganization.enabled_features.includes(featureName);
  };

  const tierHierarchy = { free: 0, basic: 1, professional: 2, enterprise: 3 };

  const canAccessFeature = (featureName: string, requiredTier?: string): boolean => {
    if (!currentOrganization) return false;
    if (hasFeature(featureName)) return true;
    if (requiredTier) {
      const currentTierLevel = tierHierarchy[currentOrganization.subscription_tier];
      const requiredTierLevel = tierHierarchy[requiredTier as keyof typeof tierHierarchy];
      return currentTierLevel >= requiredTierLevel;
    }
    return false;
  };

  return (
    <OrganizationContext.Provider
      value={{
        currentOrganization,
        organizations,
        organizationRole,
        loading,
        fetchError,
        hasResolvedOrganizations,
        switchOrganization,
        refetchOrganizations: fetchOrganizations,
        hasFeature,
        canAccessFeature,
      }}
    >
      {children}
    </OrganizationContext.Provider>
  );
};
