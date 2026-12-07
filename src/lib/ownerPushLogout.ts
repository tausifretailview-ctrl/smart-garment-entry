/**
 * Owner alerts and logging out (code review B18, Dec 2026).
 *
 * A phone that turned owner alerts on kept getting them after the owner logged out, and when a
 * staff member then logged in on that phone the app saved the phone again under the staff login.
 * Now:
 *   - logging out pauses this phone's alert rows of that login (status inactive, reason
 *     "signed_out"); the phone remembers who turned alerts on;
 *   - the same person logging in again switches those rows back on (src/lib/ownerPush.ts);
 *   - anyone else logging in on the phone does not get them, and the phone is not saved for them.
 *
 * No Capacitor plugin here: AuthContext imports this on every surface.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export const OWNER_PUSH_TOKEN_KEY = "ezzy_owner_push_token";
/** The login that turned alerts on on this phone. */
export const OWNER_PUSH_USER_KEY = "ezzy_owner_push_user";
export const OWNER_PUSH_SIGNED_OUT_REASON = "signed_out";

const LOGOUT_TIMEOUT_MS = 5_000;

type Db = Pick<SupabaseClient, "from">;
const defaultDb = () => supabase as unknown as Db;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** This phone's alert token and the login that turned alerts on (null: none / older app). */
export function readOwnerPushPhone(): { token: string | null; userId: string | null } {
  return { token: read(OWNER_PUSH_TOKEN_KEY), userId: read(OWNER_PUSH_USER_KEY) };
}

export function rememberOwnerPushPhone(token: string | null, userId: string | null): void {
  try {
    if (token) localStorage.setItem(OWNER_PUSH_TOKEN_KEY, token);
    else localStorage.removeItem(OWNER_PUSH_TOKEN_KEY);
    if (token && userId) localStorage.setItem(OWNER_PUSH_USER_KEY, userId);
    else localStorage.removeItem(OWNER_PUSH_USER_KEY);
  } catch {
    /* storage blocked: the server rows still exist */
  }
}

/**
 * May this login keep the phone's alerts fresh? The login that turned them on: yes. Another login
 * on the same phone: no. A phone set up by an older app (no login kept) asks the server whether
 * this login has a row for the phone's token.
 */
export async function ownerPushBelongsTo(userId: string, db: Db = defaultDb()): Promise<boolean> {
  const { token, userId: owner } = readOwnerPushPhone();
  if (!token) return false;
  if (owner) return owner === userId;
  try {
    const { data, error } = await db
      .from("owner_push_devices")
      .select("id")
      .eq("fcm_token", token)
      .eq("user_id", userId)
      .limit(1);
    if (error || !Array.isArray(data) || data.length === 0) return false;
    rememberOwnerPushPhone(token, userId);
    return true;
  } catch {
    return false;
  }
}

/** Logging out: pause this phone's alerts for this login. Never blocks or fails the logout. */
export async function pauseOwnerAlertsOnLogout(userId: string | null | undefined, db: Db = defaultDb()): Promise<void> {
  const { token, userId: owner } = readOwnerPushPhone();
  if (!token || !userId || (owner && owner !== userId)) return;
  try {
    await Promise.race([
      db
        .from("owner_push_devices")
        .update({ status: "inactive", inactive_reason: OWNER_PUSH_SIGNED_OUT_REASON })
        .eq("fcm_token", token)
        .eq("user_id", userId)
        .eq("status", "active"),
      new Promise((resolve) => setTimeout(resolve, LOGOUT_TIMEOUT_MS)),
    ]);
  } catch {
    /* offline: the rows stay on; the next logout tries again */
  }
}

/** The same login is back: switch on the rows its logout paused (every shop, not only this one). False: not done (retried at the next app start). */
export async function resumeOwnerAlertsAfterLogin(userId: string, db: Db = defaultDb()): Promise<boolean> {
  const { token } = readOwnerPushPhone();
  if (!token) return false;
  try {
    const { error } = await db
      .from("owner_push_devices")
      .update({ status: "active", inactive_reason: null, last_seen_at: new Date().toISOString() })
      .eq("fcm_token", token)
      .eq("user_id", userId)
      .eq("inactive_reason", OWNER_PUSH_SIGNED_OUT_REASON);
    return !error;
  } catch {
    /* next app start retries */
  }
  return false;
}
