import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createWaVersionResolver, isWaVersion, type WaVersion } from "../../wa-gateway/src/waVersion";

/**
 * 1 Dec 2026: every shop's WhatsApp dropped in the same minute (05:48 IST) and no QR could be made.
 * WhatsApp had stopped accepting the WhatsApp Web version the server presented ([2,3000,1043857760],
 * the constant in Baileys 7.0.0-rc14, also what fetchLatestBaileysVersion returned) and answered
 * every connect with 405. The server now asks WhatsApp Web itself for the current revision.
 */
const STALE: WaVersion = [2, 3000, 1043857760];
const LIVE: WaVersion = [2, 3000, 1056616254];
const NEWER: WaVersion = [2, 3000, 1056643362];
const ok = (version: unknown) => async () => ({ version, isLatest: true });
const failed = async () => ({ version: STALE, isLatest: false }); // what Baileys returns when the lookup fails

function make(over: Partial<Parameters<typeof createWaVersionResolver>[0]> = {}) {
  let t = 1_000_000;
  const logs: string[] = [];
  const saved: WaVersion[] = [];
  const live = vi.fn(over.live ?? ok(LIVE));
  const published = vi.fn(over.published ?? ok(STALE));
  const r = createWaVersionResolver({
    bundled: STALE,
    now: () => t,
    log: (m) => logs.push(m),
    save: (v) => saved.push(v),
    ...over,
    live,
    published,
  });
  return { r, live, published, logs, saved, tick: (ms: number) => (t += ms) };
}

describe("WhatsApp Web version the server presents", () => {
  it("uses WhatsApp's own current revision, not the constant in Baileys", async () => {
    const m = make();
    expect(await m.r.get()).toEqual({ version: LIVE, source: "live" });
    expect(m.published).not.toHaveBeenCalled();
    expect(m.saved).toEqual([LIVE]);
    expect(m.logs).toEqual(["WhatsApp Web version 2.3000.1056616254 (live)"]);
  });

  it("many numbers reconnecting at once look it up once, and it is kept for 6 hours", async () => {
    const m = make();
    await Promise.all(Array.from({ length: 40 }, () => m.r.get()));
    await m.r.get();
    expect(m.live).toHaveBeenCalledTimes(1);
    m.tick(5 * 60 * 60 * 1000);
    await m.r.get();
    expect(m.live).toHaveBeenCalledTimes(1);
    m.tick(61 * 60 * 1000);
    await m.r.get();
    expect(m.live).toHaveBeenCalledTimes(2);
    // Said once in the log, not on every connect.
    expect(m.logs).toHaveLength(1);
  });

  it("WhatsApp's site cannot be reached: the last revision this server saw (from disk after a restart)", async () => {
    const m = make({ live: failed, load: () => LIVE });
    expect(await m.r.get()).toEqual({ version: LIVE, source: "last-live" });
    expect(m.published).not.toHaveBeenCalled();

    // Reached once, then not: the value in memory is used.
    let up = true;
    const n = make({ live: async () => (up ? { version: LIVE, isLatest: true } : { version: STALE, isLatest: false }) });
    await n.r.get();
    up = false;
    n.tick(7 * 60 * 60 * 1000);
    expect(await n.r.get()).toEqual({ version: LIVE, source: "last-live" });
  });

  it("no live revision at all: the version in Baileys' source, then the built-in one", async () => {
    const m = make({ live: failed, published: ok([2, 3000, 1050000000]) });
    expect(await m.r.get()).toEqual({ version: [2, 3000, 1050000000], source: "published" });
    const b = make({ live: failed, published: failed });
    expect(await b.r.get()).toEqual({ version: STALE, source: "bundled" });
    const thrown = make({ live: async () => { throw new Error("fetch failed"); }, published: async () => { throw new Error("fetch failed"); } });
    expect(await thrown.r.get()).toEqual({ version: STALE, source: "bundled" });
  });

  it("a live lookup that hangs is given up after 10 seconds, so connects are not held", async () => {
    vi.useFakeTimers();
    try {
      const r = createWaVersionResolver({ live: () => new Promise(() => undefined), published: ok(STALE), bundled: STALE });
      const got = r.get();
      await vi.advanceTimersByTimeAsync(10_001);
      expect(await got).toEqual({ version: STALE, source: "published" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("a wrongly shaped answer is not used", async () => {
    expect(isWaVersion([2, 3000, 1056616254])).toBe(true);
    for (const bad of [[2, 3000], [2, 3000, "1056616254"], "2.3000.1", null, [2, 3000, 1.5], [2, 3000, -1]]) expect(isWaVersion(bad)).toBe(false);
    const m = make({ live: ok([2, 3000]), published: ok("2.3000.1") });
    expect(await m.r.get()).toEqual({ version: STALE, source: "bundled" });
  });
});

describe("WhatsApp refuses a version (405)", () => {
  it("the 1 Dec 2026 case with the site unreachable at first: the stale version is refused, the live one is taken as soon as it can be looked up", async () => {
    let up = false;
    const m = make({ live: async () => (up ? { version: LIVE, isLatest: true } : { version: STALE, isLatest: false }) });
    expect((await m.r.get()).version).toEqual(STALE);
    m.r.rejected(STALE);
    // Within the minute: nothing better is known, and WhatsApp's site is not asked again yet.
    expect((await m.r.get()).source).toBe("bundled");
    expect(m.live).toHaveBeenCalledTimes(1);
    up = true;
    m.tick(61_000);
    expect(await m.r.get()).toEqual({ version: LIVE, source: "live" });
    expect(m.logs).toContain("WhatsApp refused version 2.3000.1043857760 (405): looking up the current one");
  });

  it("a later cutoff heals by itself: the remembered live revision is refused, a newer one is looked up", async () => {
    let current = LIVE;
    const m = make({ live: async () => ({ version: current, isLatest: true }) });
    expect((await m.r.get()).version).toEqual(LIVE);
    current = NEWER;
    m.r.rejected(LIVE);
    m.tick(61_000);
    expect(await m.r.get()).toEqual({ version: NEWER, source: "live" });
    expect(m.saved).toEqual([LIVE, NEWER]);
    // A refused version is never handed out again while anything else is known.
    m.r.rejected(STALE);
    expect((await m.r.get()).version).toEqual(NEWER);
  });

  it("WhatsApp's site still serves the refused revision: it is asked again once a minute, not on every reconnect", async () => {
    const m = make({ live: ok(LIVE), published: ok(STALE) });
    await m.r.get();
    m.r.rejected(LIVE);
    for (let i = 0; i < 30; i++) await m.r.get();
    expect(m.live).toHaveBeenCalledTimes(1);
    // The next best known version meanwhile.
    expect(await m.r.get()).toEqual({ version: STALE, source: "published" });
    m.tick(61_000);
    await m.r.get();
    expect(m.live).toHaveBeenCalledTimes(2);
  });

  it("two refused versions are both remembered (no flip-flop between them)", async () => {
    const m = make({ live: ok(LIVE), published: ok([2, 3000, 1050000000]) });
    await m.r.get();
    m.r.rejected(LIVE);
    expect((await m.r.get()).version).toEqual([2, 3000, 1050000000]);
    m.r.rejected([2, 3000, 1050000000]);
    // Neither LIVE nor the published one again: only the built-in is left.
    expect(await m.r.get()).toEqual({ version: STALE, source: "bundled" });
  });
});

describe("the WhatsApp server uses it (source guards)", () => {
  const sessions = readFileSync("wa-gateway/src/sessions.ts", "utf8");

  it("every connect takes its version from the resolver, never straight from Baileys", () => {
    expect(sessions).toContain("const { version } = await waVersion.get();");
    expect(sessions).not.toContain("const { version } = await fetchLatestBaileysVersion();");
    expect(sessions).toContain("live: () => fetchLatestWaWebVersion({ signal: AbortSignal.timeout(10_000) }),");
  });

  it("a 405 close reports the version as refused, for linked numbers and for a new QR alike", () => {
    const close = sessions.slice(sessions.indexOf('} else if (connection === "close") {'), sessions.indexOf("if (code === DisconnectReason.loggedOut) {"));
    expect(close).toContain("if (code === WA_VERSION_REFUSED) {");
    expect(close).toContain("waVersion.rejected(version);");
    expect(sessions).toContain("const WA_VERSION_REFUSED = 405;");
  });

  it("a refused version never logs a number out or wipes its saved link", () => {
    // 405 is not the logged-out code: a linked number goes on to the reconnect branch with its keys kept.
    const loggedOut = sessions.slice(sessions.indexOf("if (code === DisconnectReason.loggedOut) {"), sessions.indexOf("} else if (s.stopped) {"));
    expect(loggedOut).toContain("fs.rmSync(this.dir(orgId)");
    expect(loggedOut).not.toContain("WA_VERSION_REFUSED");
  });

  it("Connect tries once more with the looked-up version instead of showing no QR, and says why if it still fails", () => {
    const start = sessions.slice(sessions.indexOf("  async start(orgId: string, phone?: string) {"), sessions.indexOf("    if (digits && s.status === \"qr\" && s.sock) {"));
    expect(start).toContain("if (s.versionRefused && noQrYet() && !s.sock && !s.starting) {");
    expect(start).toContain("WhatsApp refused the server's WhatsApp Web version.");
  });
});
