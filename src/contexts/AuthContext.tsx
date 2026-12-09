import { createContext, useContext, useEffect, useState, ReactNode, useCallback, useRef } from "react";
import { User, Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { storeOrgSlug } from "@/lib/orgSlug";
import { hideAppBootSplash } from "@/lib/appBootSplash";
import { isElectronShell } from "@/lib/electronShell";
import { flushScreenTimeOnLogout } from "@/hooks/useScreenTimeTracking";
import { pauseOwnerAlertsOnLogout } from "@/lib/ownerPushLogout";
import { toast } from "sonner";
import { QueryClientContext } from "@tanstack/react-query";
import { clearSignedOutData } from "@/lib/signOutCacheClear";
import { clearAuthRefreshLatest, isAuthRateLimitError, PROACTIVE_REFRESH_WITHIN_SEC } from "@/lib/authRefreshGuard";

// Global constants for cross-tab refresh coordination
const REFRESH_LOCK_KEY = 'auth_refresh_lock';
const REFRESH_COOLDOWN = 5000; // 5 seconds cooldown between refreshes
// Supabase already auto-refreshes inside 90s of expiry. A 15-minute buffer made
// every open tab rotate the token and trip HTTP 429, which clears the login.
const SESSION_EXPIRY_BUFFER = PROACTIVE_REFRESH_WITHIN_SEC;
const PERIODIC_CHECK_INTERVAL = 4 * 60 * 1000; // Check every 4 minutes
// Initial session fetch can be slow on cold start (desktop WebView, slow mobile networks,
// Chrome restoring local storage). Use a longer timeout, and only when the user is also
// offline do we show the Connection Problem screen immediately.
// Electron WebView cold start: resolve auth sooner so the HTML splash can dismiss.
const SESSION_TIMEOUT = isElectronShell() ? 12_000 : 25_000;
const MAX_REFRESH_RETRIES = 3;
const RETRY_DELAY = 2000; // 2 seconds between retries

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  connectionTimedOut: boolean;
  retryConnection: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  connectionTimedOut: false,
  retryConnection: () => {},
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthContext);

// Check if session needs refresh (within buffer OR already expired)
const isSessionNeedsRefresh = (session: Session | null): boolean => {
  if (!session?.expires_at) return false;
  const expiryTime = session.expires_at;
  const currentTime = Math.floor(Date.now() / 1000);
  return (expiryTime - currentTime) < SESSION_EXPIRY_BUFFER;
};

// Check if another tab/instance is currently refreshing
const isRefreshLocked = (): boolean => {
  const lockValue = localStorage.getItem(REFRESH_LOCK_KEY);
  if (!lockValue) return false;
  const lockTime = parseInt(lockValue, 10);
  return (Date.now() - lockTime) < REFRESH_COOLDOWN;
};

// Set the refresh lock
const setRefreshLock = () => {
  localStorage.setItem(REFRESH_LOCK_KEY, Date.now().toString());
};

// Clear the refresh lock
const clearRefreshLock = () => {
  localStorage.removeItem(REFRESH_LOCK_KEY);
};

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Network-aware signOut: skip if offline and schedule retry when back online
const safeSignOut = async (setSession: (s: Session | null) => void, setUser: (u: User | null) => void) => {
  if (!navigator.onLine) {
    console.warn("Offline — skipping auto sign-out, will retry when online");
    const handler = async () => {
      window.removeEventListener('online', handler);
      console.log("Back online — performing deferred sign-out");
      await supabase.auth.signOut({ scope: 'local' });
      setSession(null);
      setUser(null);
    };
    window.addEventListener('online', handler);
    return;
  }
  await supabase.auth.signOut({ scope: 'local' });
  setSession(null);
  setUser(null);
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [connectionTimedOut, setConnectionTimedOut] = useState(false);
  // Use ref to track current session for visibility handler without triggering re-runs
  const sessionRef = useRef<Session | null>(null);
  
  // Keep sessionRef in sync with session state
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  // Controlled token refresh with global lock
  const safelyRefreshSession = useCallback(async () => {
    // Check if another instance is refreshing
    if (isRefreshLocked()) {
      console.log("Token refresh locked by another tab/instance");
      return;
    }

    // Set lock before refreshing
    setRefreshLock();

    try {
      const { data, error } = await supabase.auth.refreshSession();
      if (error) {
        // If it's a 429 error, don't clear the user state
        if (error.message?.includes('429') || error.status === 429) {
          console.log("Rate limited on token refresh, keeping existing session");
          return;
        }
        
        // Chrome-specific: refresh_token_not_found means the token was revoked
        const errorMsg = (error.message || '').toLowerCase();
        if (errorMsg.includes('refresh_token_not_found') || errorMsg.includes('refresh token not found')) {
          console.warn("Refresh token revoked — checking if a valid session still exists in storage...");
          // Before signing out, check if storage still has a valid session
          const { data: checkData } = await supabase.auth.getSession();
          if (checkData?.session) {
            console.log("Valid session still exists in storage, keeping it.");
            return;
          }
          // Retry up to MAX_REFRESH_RETRIES times before giving up
          for (let attempt = 1; attempt <= MAX_REFRESH_RETRIES; attempt++) {
            console.log(`Retry attempt ${attempt}/${MAX_REFRESH_RETRIES}...`);
            await delay(RETRY_DELAY);
            const { data: retryData, error: retryError } = await supabase.auth.refreshSession();
            if (!retryError && retryData?.session) {
              console.log(`Retry ${attempt} succeeded`);
              if (retryData.session.user?.id !== sessionRef.current?.user?.id) {
                setSession(retryData.session);
                setUser(retryData.session.user);
              } else {
                sessionRef.current = retryData.session;
              }
              return;
            }
          }
          console.warn("All retries failed. Signing out.");
          localStorage.removeItem(REFRESH_LOCK_KEY);
          await safeSignOut(setSession, setUser);
          return;
        }
        
        console.error("Token refresh error:", error);
      } else if (data.session) {
        // Update state when user or token changes; edge functions need the latest rotated access token.
        if (data.session.user?.id !== sessionRef.current?.user?.id || data.session.access_token !== sessionRef.current?.access_token) {
          setSession(data.session);
          setUser(data.session.user);
        } else {
          // Silently update the ref without triggering re-renders
          sessionRef.current = data.session;
        }
      }
    } catch (err) {
      console.error("Unexpected error during token refresh:", err);
    } finally {
      // Clear lock after cooldown
      setTimeout(clearRefreshLock, REFRESH_COOLDOWN);
    }
  }, []);

  // Clear stale refresh locks on page load
  useEffect(() => {
    const lockValue = localStorage.getItem(REFRESH_LOCK_KEY);
    if (lockValue) {
      const lockTime = parseInt(lockValue, 10);
      // If lock is older than 30 seconds, it's definitely stale - clear it
      if (Date.now() - lockTime > 30000) {
        console.log("Clearing stale auth refresh lock");
        localStorage.removeItem(REFRESH_LOCK_KEY);
      }
    }
  }, []);

  // DEV-ONLY: Warn if Supabase auth is not using PKCE flow
  // This is informational only — no behaviour change in production
  useEffect(() => {
    if (import.meta.env.DEV) {
      supabase.auth.getSession().then(({ data }) => {
        if (data?.session) {
          // PKCE sessions have a code_verifier in the URL during sign-in
          // If session exists and app is working, PKCE is configured correctly
          // by Lovable Cloud's auto-generated client.ts
          console.info('[Auth] Session active. PKCE is managed by Lovable Cloud client config.');
        }
      });
    }
  }, []);

  useEffect(() => {
    // Rate limit protection for token refresh
    let isRefreshing = false;
    let lastRefreshTime = 0;
    
    // Set up auth state listener
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, currentSession) => {
        // The refresh already happened inside supabase-js. Always keep React's
        // session on that rotated token. Dropping TOKEN_REFRESHED left later
        // API calls on the previous access token (401) and invited another refresh.
        if (event === 'TOKEN_REFRESHED') {
          const now = Date.now();
          const duplicate =
            isRefreshLocked() || isRefreshing || now - lastRefreshTime < REFRESH_COOLDOWN;
          if (duplicate) {
            console.log("Skipping duplicate token refresh");
          } else {
            isRefreshing = true;
            lastRefreshTime = now;
            setTimeout(() => { isRefreshing = false; }, REFRESH_COOLDOWN);
          }
        }
        
        // If token refresh resulted in null session but we had one before,
        // this might be a 429 error - don't immediately clear the user
        if (event === 'TOKEN_REFRESHED' && !currentSession && session) {
          console.log("Token refresh returned null session, keeping existing session");
          return;
        }
        
        // Handle SIGNED_OUT triggered by refresh_token_not_found in Chrome
        // Preserve org slug so user lands on the correct org login page
        if (event === 'SIGNED_OUT') {
          clearAuthRefreshLatest();
          const orgSlug = localStorage.getItem("selectedOrgSlug");
          if (orgSlug) {
            storeOrgSlug(orgSlug); // persist to all layers including cookie
          }
        }
        
        // Only skip state updates when neither user nor access token changed.
        // Keeping state in sync prevents edge functions from receiving revoked tokens.
        const newUserId = currentSession?.user?.id ?? null;
        const currentUserId = sessionRef.current?.user?.id ?? null;
        const tokenChanged = currentSession?.access_token !== sessionRef.current?.access_token;
        if (newUserId !== currentUserId || tokenChanged || event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
          setSession(currentSession);
          setUser(currentSession?.user ?? null);
          setLoading(false);
        } else {
          // Silently update ref for token refreshes without triggering re-renders
          sessionRef.current = currentSession;
          setLoading(false);
        }
      }
    );

    // Check for existing session with timeout for slow networks
    const sessionPromise = supabase.auth.getSession().then(async ({ data: { session: existingSession }, error }) => {
      // If there's an error getting session, try to refresh instead of signing out
      if (error) {
        console.warn("Error getting session, attempting refresh:", error);
        localStorage.removeItem(REFRESH_LOCK_KEY);
        // Retry refresh up to MAX_REFRESH_RETRIES times
        for (let attempt = 1; attempt <= MAX_REFRESH_RETRIES; attempt++) {
          try {
            const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession();
            if (refreshData.session) {
              setSession(refreshData.session);
              setUser(refreshData.session.user);
              setLoading(false);
              return;
            }
            if (isAuthRateLimitError(refreshError)) {
              console.warn("Token refresh rate-limited, keeping the current login");
              setLoading(false);
              return;
            }
          } catch (refreshErr) {
            console.error(`Refresh attempt ${attempt} failed:`, refreshErr);
          }
          if (attempt < MAX_REFRESH_RETRIES) await delay(RETRY_DELAY);
        }
        await safeSignOut(setSession, setUser);
        setLoading(false);
        return;
      }
      
      // If session exists but is expired, try refresh before giving up
      if (existingSession && existingSession.expires_at) {
        const expiryTime = existingSession.expires_at;
        const currentTime = Math.floor(Date.now() / 1000);
        if (currentTime > expiryTime) {
          console.warn("Session expired, attempting refresh...");
          localStorage.removeItem(REFRESH_LOCK_KEY);
          for (let attempt = 1; attempt <= MAX_REFRESH_RETRIES; attempt++) {
            try {
              const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession();
              if (refreshData.session) {
                setSession(refreshData.session);
                setUser(refreshData.session.user);
                setLoading(false);
                return;
              }
              if (isAuthRateLimitError(refreshError)) {
                console.warn("Token refresh rate-limited, keeping the current login");
                setSession(existingSession);
                setUser(existingSession.user);
                setLoading(false);
                return;
              }
            } catch (refreshErr) {
              console.error(`Refresh attempt ${attempt} for expired session failed:`, refreshErr);
            }
            if (attempt < MAX_REFRESH_RETRIES) await delay(RETRY_DELAY);
          }
          await safeSignOut(setSession, setUser);
          setLoading(false);
          return;
        }
      }
      
      setSession(existingSession);
      setUser(existingSession?.user ?? null);
      setLoading(false);
    });

    // Timeout: if getSession takes too long (slow Jio networks), show retry UI
    const timeoutId = setTimeout(() => {
      // Only escalate to the Connection Problem screen if the browser reports offline
      // OR we still have nothing to show. Otherwise just stop the splash and let the
      // app render — auth listener will catch up when the session resolves.
      console.warn("[Auth] Initial session fetch slow (>", SESSION_TIMEOUT, "ms). online=", navigator.onLine);
      if (!navigator.onLine) {
        setConnectionTimedOut(true);
      }
      setLoading(false);
    }, SESSION_TIMEOUT);

    sessionPromise.finally(() => clearTimeout(timeoutId));

    // Robust visibility change handler for Windows 11 Home tab suspension
    // Always revalidate session on tab resume — don't rely only on expiry buffer
    let periodicCheckId: ReturnType<typeof setInterval> | null = null;

    const startPeriodicCheck = () => {
      if (periodicCheckId) return;
      periodicCheckId = setInterval(() => {
        if (sessionRef.current && isSessionNeedsRefresh(sessionRef.current)) {
          console.log("Periodic check: session needs refresh");
          safelyRefreshSession();
        }
      }, PERIODIC_CHECK_INTERVAL);
    };

    const stopPeriodicCheck = () => {
      if (periodicCheckId) {
        clearInterval(periodicCheckId);
        periodicCheckId = null;
      }
    };

    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'visible') {
        // Tab resumed — always revalidate, OS may have suspended for hours
        if (!sessionRef.current) {
          startPeriodicCheck();
          return;
        }

        try {
          const { data: { session: currentSession }, error } = await supabase.auth.getSession();

          const applyResumedSession = (resumed: Session) => {
            // Only trigger React re-render when the USER identity changes. Silent
            // access_token rotations on tab resume must NOT cascade through every
            // consumer of useAuth — that was forcing inventory dashboards to re-run
            // effects/queries and flash a skeleton on every tab return.
            // The Supabase JS client manages the active token internally, so we just
            // refresh sessionRef for any code that reads it directly.
            if (resumed.user?.id !== sessionRef.current?.user?.id) {
              setSession(resumed);
              setUser(resumed.user);
            } else {
              sessionRef.current = resumed;
            }
          };

          const tryRefreshWithRetries = async (): Promise<Session | null> => {
            for (let attempt = 1; attempt <= MAX_REFRESH_RETRIES; attempt++) {
              const { data: refreshData, error: refreshError } =
                await supabase.auth.refreshSession();
              if (!refreshError && refreshData.session) {
                return refreshData.session;
              }
              if (isAuthRateLimitError(refreshError)) {
                return sessionRef.current;
              }
              if (attempt < MAX_REFRESH_RETRIES) await delay(RETRY_DELAY);
            }
            const { data: stored } = await supabase.auth.getSession();
            return stored.session ?? sessionRef.current;
          };

          if (error || !currentSession) {
            console.warn("Session lost after tab resume, attempting refresh...");
            const resumed = await tryRefreshWithRetries();
            if (resumed) {
              console.log("Session restored after tab resume");
              applyResumedSession(resumed);
            } else {
              // Windows tray wake / slow network — one more read before forcing relogin.
              await delay(1500);
              const { data: { session: retrySession } } = await supabase.auth.getSession();
              if (retrySession?.user) {
                console.log("Session found on delayed resume check");
                applyResumedSession(retrySession);
              } else if (!navigator.onLine && sessionRef.current?.user) {
                console.warn("Offline after tab resume — keeping stored session");
              } else {
                console.warn("No valid session after tab resume — signing out");
                toast.error("Session expired, please login again");
                await safeSignOut(setSession, setUser);
              }
            }
          } else if (isSessionNeedsRefresh(currentSession)) {
            console.log("Session near expiry after tab resume, refreshing...");
            const resumed = await tryRefreshWithRetries();
            if (resumed) {
              applyResumedSession(resumed);
            } else {
              // Keep existing session — another tab may have refreshed; avoid false sign-out.
              console.warn("Proactive refresh failed — keeping stored session");
              applyResumedSession(currentSession);
            }
          }
          // else: session valid and fresh — do nothing
        } catch (err) {
          console.error("Error revalidating session on tab resume:", err);
        }

        startPeriodicCheck();
      } else {
        // Tab hidden — stop periodic checks to save resources
        stopPeriodicCheck();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Start periodic check if tab is currently visible
    if (document.visibilityState === 'visible') {
      startPeriodicCheck();
    }

    return () => {
      subscription.unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopPeriodicCheck();
    };
  }, [safelyRefreshSession]); // Remove session from deps - use ref instead

  const retryConnection = useCallback(() => {
    setConnectionTimedOut(false);
    setLoading(true);
    // Clear any stale refresh lock so retry isn't a no-op
    localStorage.removeItem(REFRESH_LOCK_KEY);
    (async () => {
      try {
        const { data: { session: s } } = await supabase.auth.getSession();
        if (s) {
          setSession(s);
          setUser(s.user);
          setLoading(false);
          return;
        }
        // No session — try a refresh with retries
        for (let attempt = 1; attempt <= MAX_REFRESH_RETRIES; attempt++) {
          try {
            const { data, error } = await supabase.auth.refreshSession();
            if (!error && data.session) {
              setSession(data.session);
              setUser(data.session.user);
              setLoading(false);
              return;
            }
          } catch (e) {
            console.warn(`[Auth] retry refresh ${attempt} failed`, e);
          }
          if (attempt < MAX_REFRESH_RETRIES) await delay(RETRY_DELAY);
        }
        setSession(null);
        setUser(null);
        setLoading(false);
      } catch (err) {
        console.error("[Auth] retryConnection error:", err);
        setConnectionTimedOut(true);
        setLoading(false);
      }
    })();
  }, []);

  // Hide HTML splash once auth bootstrap finishes (logged-in or login screen).
  useEffect(() => {
    if (!loading) {
      requestAnimationFrame(() => hideAppBootSplash());
    }
  }, [loading]);

  // Optional: a screen rendered without the query provider (tests) still logs out.
  const queryClient = useContext(QueryClientContext);
  const signOut = async () => {
    // Store org slug before signing out for PWA recovery
    const orgSlug = localStorage.getItem("selectedOrgSlug");
    if (orgSlug) {
      storeOrgSlug(orgSlug); // persist to all layers including cookie
    }

    // Save the last screen as "logged out" while the session can still write.
    await flushScreenTimeOnLogout().catch(() => {});
    // This phone stops getting owner alerts for this login (they come back when it logs in again).
    await pauseOwnerAlertsOnLogout(user?.id).catch(() => {});

    // Use local scope so signing out in one Chrome tab/device does NOT
    // revoke refresh tokens for other open tabs/devices (which would
    // cause them to auto-logout while the user is still working).
    await supabase.auth.signOut({ scope: 'local' });
    // Also dropped on the SIGNED_OUT event; done here too so a shared shop PC never keeps
    // the previous staff member's saved tokens, even if that event is missed.
    clearAuthRefreshLatest();
    setUser(null);
    setSession(null);
    await clearSignedOutData(queryClient);
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, connectionTimedOut, retryConnection, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};
