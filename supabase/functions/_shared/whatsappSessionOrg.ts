/**
 * Which WhatsApp login a shop sends from (Dec 2026, SQL 106).
 *
 * A shop group with "Common WhatsApp" on links only its MAIN shop; the other shops send through
 * that one login. On the wa-gateway a login is a session named by the shop id, so a path such as
 * `/sessions/<shop id>/send-text` is turned into `/sessions/<main shop id>/send-text`.
 *
 * This is done once, where every gateway request is made, so no sender (bills, reminders,
 * automatic messages, the bot, group invites) can forget it.
 *
 * Pure: the database lookup is passed in, so this file has no Deno or network code.
 */

/** The shop whose login `organizationId` sends from; null when unknown (the shop's own login is used). */
export type SessionOrgLookup = (organizationId: string) => Promise<string | null>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_PATH_RE = /^\/sessions\/([^/?#]+)(.*)$/;

/** The session id in a gateway path ("/sessions/<id>/send-text" → "<id>"), else null. */
export function sessionIdOfPath(path: string): string | null {
  const m = SESSION_PATH_RE.exec(path);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

export function isShopSessionId(id: string): boolean {
  return UUID_RE.test(id);
}

export interface SessionOrgResolver {
  /** The shop whose login this shop sends from (itself unless its group has Common WhatsApp on). */
  resolve(organizationId: string): Promise<string>;
  /** The same gateway path, pointed at the login the shop sends from. */
  rewritePath(path: string): Promise<string>;
  clear(): void;
}

/**
 * Answers are kept for `ttlMs` (a minute): a bill makes several gateway requests, and the switch
 * changes rarely. A failed lookup (SQL 106 not run yet, database busy) means "own login" and is
 * kept for a shorter time, so the switch is noticed soon after the SQL is run.
 */
export function createSessionOrgResolver(
  lookup: SessionOrgLookup,
  opts: { ttlMs?: number; failTtlMs?: number; now?: () => number } = {},
): SessionOrgResolver {
  const ttlMs = opts.ttlMs ?? 60_000;
  const failTtlMs = opts.failTtlMs ?? 15_000;
  const now = opts.now ?? (() => Date.now());
  const cache = new Map<string, { to: string; until: number }>();
  const inFlight = new Map<string, Promise<string>>();

  const resolve = async (organizationId: string): Promise<string> => {
    if (!isShopSessionId(organizationId)) return organizationId;
    const key = organizationId.toLowerCase();
    const hit = cache.get(key);
    if (hit && hit.until > now()) return hit.to;
    const running = inFlight.get(key);
    if (running) return running;
    const job = (async () => {
      let found: string | null = null;
      try {
        found = await lookup(organizationId);
      } catch {
        found = null;
      }
      const known = !!found && isShopSessionId(found);
      const to = known ? (found as string) : organizationId;
      cache.set(key, { to, until: now() + (known ? ttlMs : failTtlMs) });
      return to;
    })();
    inFlight.set(key, job);
    try {
      return await job;
    } finally {
      inFlight.delete(key);
    }
  };

  const rewritePath = async (path: string): Promise<string> => {
    const m = SESSION_PATH_RE.exec(path);
    if (!m) return path;
    const id = sessionIdOfPath(path);
    if (!id || !isShopSessionId(id)) return path;
    const to = await resolve(id);
    return to === id ? path : `/sessions/${encodeURIComponent(to)}${m[2]}`;
  };

  return { resolve, rewritePath, clear: () => cache.clear() };
}
