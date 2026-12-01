/**
 * Which WhatsApp Web version this server presents when it connects.
 *
 * 1 Dec 2026, 00:18 UTC: every linked number dropped ("Stream Errored" 503) and none came back; a
 * new QR could not be made either. WhatsApp had stopped accepting the version the server presented
 * and answered every connect with 405. The server took that version from Baileys
 * (fetchLatestBaileysVersion reads a constant in the library's source, months old by then), not
 * from WhatsApp.
 *
 * Now, in this order:
 *   1. the revision WhatsApp Web itself serves today (web.whatsapp.com/sw.js), kept for 6 hours and
 *      written to disk;
 *   2. the last such revision this server saw (memory, else disk), when the site cannot be reached;
 *   3. the version in Baileys' source;
 *   4. the version built into the installed Baileys.
 * A version WhatsApp has just refused (405) is skipped and the live revision is looked up again,
 * at most once a minute, so a later cutoff heals by itself without a new deploy.
 *
 * Pure: the lookups, the clock and the disk are passed in (no Baileys or network code here).
 */
export type WaVersion = [number, number, number];
export type WaVersionSource = "live" | "last-live" | "published" | "bundled";
export type WaVersionLookup = () => Promise<{ version: unknown; isLatest: boolean }>;

export function isWaVersion(v: unknown): v is WaVersion {
  return Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 0);
}

export const sameWaVersion = (a: WaVersion | null | undefined, b: WaVersion | null | undefined) =>
  !!a && !!b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

export interface WaVersionResolver {
  get(): Promise<{ version: WaVersion; source: WaVersionSource }>;
  /** WhatsApp refused a connect that presented this version (405). */
  rejected(version: WaVersion): void;
}

export function createWaVersionResolver(opts: {
  /** The revision web.whatsapp.com serves now. */
  live: WaVersionLookup;
  /** The version in Baileys' source on GitHub. */
  published: WaVersionLookup;
  /** The version built into the installed Baileys. */
  bundled: WaVersion;
  /** The last live revision written to disk (survives a restart while the site cannot be reached). */
  load?: () => unknown;
  save?: (version: WaVersion) => void;
  now?: () => number;
  /** How long a live revision is used before it is looked up again. */
  ttlMs?: number;
  /** A live lookup that takes longer than this counts as failed. */
  liveTimeoutMs?: number;
  /** After a refusal, the live revision is looked up again at most this often. */
  minRecheckMs?: number;
  log?: (message: string) => void;
}): WaVersionResolver {
  const now = opts.now ?? (() => Date.now());
  const ttlMs = opts.ttlMs ?? 6 * 60 * 60 * 1000;
  const liveTimeoutMs = opts.liveTimeoutMs ?? 10_000;
  const minRecheckMs = opts.minRecheckMs ?? 60_000;
  const log = opts.log ?? (() => undefined);

  let lastLive: WaVersion | null = null;
  let lastLiveAt = 0;
  let lastLookupAt = 0;
  /** Versions WhatsApp refused, newest last (a version it stopped accepting is not accepted again). */
  const refused: string[] = [];
  let loadedFromDisk = false;
  let inFlight: Promise<{ version: WaVersion; source: WaVersionSource }> | null = null;
  let lastLogged = "";

  const say = (version: WaVersion, source: WaVersionSource) => {
    const line = `WhatsApp Web version ${version.join(".")} (${source})`;
    if (line !== lastLogged) {
      lastLogged = line;
      log(line);
    }
    return { version, source };
  };

  const usable = (v: WaVersion | null): v is WaVersion => !!v && !refused.includes(v.join("."));

  const lookUpLive = async (): Promise<WaVersion | null> => {
    lastLookupAt = now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        opts.live(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("live version lookup timed out")), liveTimeoutMs);
        }),
      ]);
      return result.isLatest && isWaVersion(result.version) ? result.version : null;
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const resolve = async (): Promise<{ version: WaVersion; source: WaVersionSource }> => {
    if (!loadedFromDisk) {
      loadedFromDisk = true;
      try {
        const saved = opts.load?.();
        if (isWaVersion(saved) && !lastLive) lastLive = saved; // age unknown: looked up again below
      } catch {
        /* no saved value */
      }
    }
    const fresh = lastLiveAt > 0 && now() - lastLiveAt < ttlMs;
    if (fresh && usable(lastLive)) return say(lastLive, "live");

    // Not more often than once a minute, however many numbers are reconnecting.
    if (lastLookupAt === 0 || now() - lastLookupAt >= minRecheckMs) {
      const live = await lookUpLive();
      if (live) {
        const changed = !sameWaVersion(live, lastLive);
        lastLive = live;
        lastLiveAt = now();
        if (changed) {
          try {
            opts.save?.(live);
          } catch {
            /* the value is still used from memory */
          }
        }
        if (usable(live)) return say(live, "live");
      }
    }
    if (usable(lastLive)) return say(lastLive, "last-live");

    try {
      const published = await opts.published();
      if (published.isLatest && isWaVersion(published.version) && usable(published.version)) {
        return say(published.version, "published");
      }
    } catch {
      /* fall through */
    }
    return say(opts.bundled, "bundled");
  };

  return {
    get() {
      inFlight ??= resolve().finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
    rejected(version) {
      if (!isWaVersion(version)) return;
      const key = version.join(".");
      if (!refused.includes(key)) {
        log(`WhatsApp refused version ${key} (405): looking up the current one`);
        refused.push(key);
        if (refused.length > 20) refused.shift();
      }
      // The remembered live value is the refused one: it must be looked up again, not reused for 6 hours.
      if (sameWaVersion(lastLive, version)) lastLiveAt = 0;
    },
  };
}
