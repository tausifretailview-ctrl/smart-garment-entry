import type { Page, Route } from "@playwright/test";

/**
 * Fake Supabase for the browser tests. The app is started with VITE_SUPABASE_URL set to this
 * address (playwright.config.ts), and `install()` answers every request to it from in-memory
 * tables. Any request to another host (live Supabase included) is aborted and recorded in
 * `blocked`, so a test can prove it never left the machine.
 */
export const E2E_SUPABASE_URL = "https://e2e-mock.supabase.invalid";
/** supabase-js keeps the session under sb-<first label of the host>-auth-token. */
const AUTH_STORAGE_KEY = "sb-e2e-mock-auth-token";

export const E2E_USER_ID = "11111111-1111-4111-8111-111111111111";
export const E2E_ORG_ID = "22222222-2222-4222-8222-222222222222";
export const E2E_ORG_SLUG = "demo";

type Row = Record<string, unknown>;
/** Return the RPC result, or a Promise of it to make the reply slow (e.g. a busy database). */
export type RpcHandler = (args: Record<string, unknown>) => unknown;
export type RecordedCall = { kind: "rpc" | "insert" | "update" | "upsert" | "delete" | "function"; name: string; body: unknown };

function fakeJwt(sub: string): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 86_400;
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, role: "authenticated", aud: "authenticated", exp })}.e2e`;
}

export const e2eUser = {
  id: E2E_USER_ID,
  aud: "authenticated",
  role: "authenticated",
  email: "cashier@e2e.test",
  app_metadata: { provider: "email" },
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};

export const e2eOrganization: Row = {
  id: E2E_ORG_ID,
  name: "E2E Demo Shop",
  slug: E2E_ORG_SLUG,
  subscription_tier: "enterprise",
  enabled_features: [],
  organization_type: "retail",
  organization_number: 1,
  is_suspended: false,
  suspension_reason: null,
  settings: {},
};

/** Tables every signed-in screen reads. Tests add their own rows with `table()` / `addRows()`. */
function baseTables(): Record<string, Row[]> {
  // A fresh copy per test: a test that renames its shop must not rename it for the next test
  // in the same worker (shop-identity.spec.ts renamed the shared row in place).
  const org = { ...e2eOrganization };
  return {
    organization_members: [
      { id: "m1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, role: "admin", organizations: org },
    ],
    organizations: [org],
    user_roles: [{ user_id: E2E_USER_ID, role: "admin", organization_id: E2E_ORG_ID }],
    settings: [
      {
        organization_id: E2E_ORG_ID,
        sale_settings: {},
        purchase_settings: {},
        bill_barcode_settings: {},
        // No GL posting: the ledger has its own unit tests and would need a full chart of accounts here.
        accounting_engine_enabled: false,
      },
    ],
  };
}

export class MockBackend {
  readonly tables: Record<string, Row[]> = baseTables();
  readonly rpcHandlers: Record<string, RpcHandler> = {
    // Public shop lookup used by the login pages (before sign-in). Tests may replace it.
    get_org_public_info: (args) =>
      String(args.p_slug ?? "").toLowerCase() === E2E_ORG_SLUG
        ? { id: E2E_ORG_ID, name: e2eOrganization.name, slug: E2E_ORG_SLUG, settings: {}, business_name: e2eOrganization.name, bill_barcode_settings: {} }
        : null,
  };
  /** Every write and RPC the app sent, in order. */
  readonly calls: RecordedCall[] = [];
  /** Every table read the app sent, in order (`query` is the URL's search part). */
  readonly reads: Array<{ table: string; query: string }> = [];
  /** Requests to any host other than the app and the fake Supabase (all aborted). */
  readonly blocked: string[] = [];

  /** Tables whose inserted rows are kept, so later reads, updates and deletes see them. */
  private readonly keptTables = new Set<string>();

  /**
   * Keep what the app inserts into `table` (off by default: most tests only check what was
   * sent). Updates and deletes filtered by `col=eq.value` then apply to the kept rows too.
   */
  keepInserts(...tables: string[]): this {
    for (const table of tables) this.keptTables.add(table);
    return this;
  }

  /** Writes to these tables answer only after the given milliseconds (a slow connection). */
  private readonly writeDelays = new Map<string, number>();

  /** Make inserts / updates / deletes on `table` answer `ms` later (they are recorded at once). */
  delayWrites(table: string, ms: number): this {
    this.writeDelays.set(table, ms);
    return this;
  }

  /** Reads of these tables answer only after the given milliseconds (a slow connection). */
  private readonly readDelays = new Map<string, number>();

  /** Make reads of `table` answer `ms` later (they are recorded at once). */
  delayReads(table: string, ms: number): this {
    this.readDelays.set(table, ms);
    return this;
  }

  /** Tables whose reads honour `col=in.(a,b)` (off by default: older tests rely on it being ignored). */
  private readonly inFilterTables = new Set<string>();
  private readonly countTables = new Set<string>();

  /**
   * Let `{ count: "exact" }` reads of these tables see the total, as on the real gateway (it
   * exposes Content-Range). Off by default: other specs were written against a count of 0.
   */
  exposeCounts(...tables: string[]): this {
    for (const table of tables) this.countTables.add(table);
    return this;
  }

  /** Make reads of `tables` keep only rows whose column is in the `in.(…)` list sent. */
  honourInFilters(...tables: string[]): this {
    for (const table of tables) this.inFilterTables.add(table);
    return this;
  }

  /** Tables whose reads honour `col=ilike.value` (case-insensitive; `%` / `*` match anything). */
  private readonly ilikeFilterTables = new Set<string>();

  /** Make reads of `tables` keep only rows whose column matches the `ilike.` pattern sent. */
  honourIlikeFilters(...tables: string[]): this {
    for (const table of tables) this.ilikeFilterTables.add(table);
    return this;
  }

  /** Tables whose reads honour `col=gte.value` and `col=lte.value` (dates and times as text). */
  private readonly rangeFilterTables = new Set<string>();

  /** Make reads of `tables` keep only rows inside the `gte.` / `lte.` bounds sent. */
  honourRangeFilters(...tables: string[]): this {
    for (const table of tables) this.rangeFilterTables.add(table);
    return this;
  }

  addRows(table: string, rows: Row[]): this {
    (this.tables[table] ??= []).push(...rows);
    return this;
  }

  onRpc(name: string, handler: RpcHandler): this {
    this.rpcHandlers[name] = handler;
    return this;
  }

  /** Reads of `table` sent so far. */
  readsOf(table: string): Array<{ table: string; query: string }> {
    return this.reads.filter((r) => r.table === table);
  }

  rpcCalls(name: string): Record<string, unknown>[] {
    return this.calls.filter((c) => c.kind === "rpc" && c.name === name).map((c) => c.body as Record<string, unknown>);
  }

  /** Answers every request of `page`, and signs the e2e cashier in before the app boots. */
  async install(page: Page, baseURL: string): Promise<void> {
    const appOrigin = new URL(baseURL).origin;
    await page.route("**/*", (route) => this.handle(route, appOrigin));
    // page.route only sees HTTP. Supabase realtime (and anything else) opens WebSockets,
    // which would otherwise go straight to the network: close them here, and record any
    // that are not for the fake Supabase.
    await page.routeWebSocket(/.*/, (ws) => {
      const host = new URL(ws.url()).host;
      if (host !== new URL(E2E_SUPABASE_URL).host && !ws.url().startsWith(appOrigin.replace(/^http/, "ws"))) {
        this.blocked.push(host);
      }
      if (ws.url().startsWith(appOrigin.replace(/^http/, "ws"))) {
        ws.connectToServer(); // Vite's hot-reload socket on the app's own origin
        return;
      }
      void ws.close();
    });
    await page.addInitScript(
      ({ key, session, orgKey, orgId }) => {
        localStorage.setItem(key, JSON.stringify(session));
        localStorage.setItem(orgKey, orgId);
      },
      {
        key: AUTH_STORAGE_KEY,
        session: {
          access_token: fakeJwt(E2E_USER_ID),
          refresh_token: "e2e-refresh",
          token_type: "bearer",
          expires_in: 86_400,
          expires_at: Math.floor(Date.now() / 1000) + 86_400,
          user: e2eUser,
        },
        orgKey: `currentOrgId_${E2E_USER_ID}`,
        orgId: E2E_ORG_ID,
      },
    );
  }

  private async handle(route: Route, appOrigin: string): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === appOrigin || url.protocol === "data:" || url.protocol === "blob:") return route.continue();
    if (url.origin !== E2E_SUPABASE_URL) {
      this.blocked.push(url.host);
      return route.abort();
    }
    const path = url.pathname;
    if (path.startsWith("/auth/v1/user")) return route.fulfill({ json: e2eUser });
    if (path.startsWith("/auth/v1/")) {
      return route.fulfill({
        json: { access_token: fakeJwt(E2E_USER_ID), token_type: "bearer", expires_in: 86_400, refresh_token: "e2e-refresh", user: e2eUser },
      });
    }
    if (path.startsWith("/realtime/")) return route.abort();
    if (path.startsWith("/functions/v1/")) {
      this.calls.push({ kind: "function", name: path.slice("/functions/v1/".length), body: parseBody(request.postData()) });
      return route.fulfill({ json: {} });
    }
    if (path.startsWith("/rest/v1/rpc/")) {
      const name = path.slice("/rest/v1/rpc/".length);
      const body = (parseBody(request.postData()) ?? {}) as Record<string, unknown>;
      this.calls.push({ kind: "rpc", name, body });
      const handler = this.rpcHandlers[name];
      const result = handler ? await handler(body) : null;
      return route.fulfill({ json: result ?? null });
    }
    if (path.startsWith("/rest/v1/")) {
      const table = path.slice("/rest/v1/".length);
      const method = request.method();
      if (method === "GET" || method === "HEAD") {
        this.reads.push({ table, query: decodeURIComponent(url.search) });
        // Like the live row rules: a visitor (no login, or just signed out) sees no memberships.
        if (table === "organization_members" && !(request.headers()["authorization"] || "").endsWith(".e2e")) {
          return route.fulfill({ json: [] });
        }
        const readDelay = this.readDelays.get(table);
        if (readDelay) await new Promise((r) => setTimeout(r, readDelay));
        return this.select(route, table, url);
      }
      const kind = method === "DELETE" ? "delete" : method === "PATCH" ? "update" : (request.headers()["prefer"] || "").includes("merge-duplicates") ? "upsert" : "insert";
      const body = parseBody(request.postData());
      this.calls.push({ kind, name: table, body });
      const delay = this.writeDelays.get(table);
      if (delay) await new Promise((r) => setTimeout(r, delay));
      // Like the database: an inserted row comes back with an id.
      const rows = (Array.isArray(body) ? body : body ? [body] : []).map((row, i) =>
        kind === "insert" && row && typeof row === "object" && !("id" in row)
          ? { id: `${table}-${this.calls.length}-${i + 1}`, ...(row as Row) }
          : row,
      );
      if (this.keptTables.has(table)) this.applyWrite(table, kind, rows as Row[], url);
      const single = (request.headers()["accept"] || "").includes("vnd.pgrst.object");
      return route.fulfill({ json: single ? (rows[0] ?? {}) : rows });
    }
    return route.abort();
  }

  /** keepInserts tables only: make the write visible to later reads. */
  private applyWrite(table: string, kind: RecordedCall["kind"], rows: Row[], url: URL): void {
    const stored = (this.tables[table] ??= []);
    if (kind === "insert") {
      stored.push(...rows.filter((r) => r && typeof r === "object"));
      return;
    }
    if (kind === "upsert") {
      // `on_conflict=col[,col]`: a row with the same key is updated, otherwise the row is added.
      const keys = (url.searchParams.get("on_conflict") || "id").split(",").map((k) => k.trim()).filter(Boolean);
      for (const row of rows.filter((r) => r && typeof r === "object")) {
        const existing = stored.find((r) => keys.every((k) => String(r[k]) === String(row[k])));
        if (existing) Object.assign(existing, row);
        else stored.push(row);
      }
      return;
    }
    // `col=eq.value`, `col=in.(a,b)` and `col=is.null` narrow a write, as in the database (an
    // update by `.in("id", ids)` must not reach every row of the shop).
    const filters = [...url.searchParams].flatMap(([col, raw]): Array<readonly [string, (v: unknown) => boolean]> => {
      const eq = /^eq\.(.*)$/.exec(raw);
      if (eq) return [[col, (v) => String(v) === eq[1]]];
      const inList = /^in\.\((.*)\)$/.exec(raw);
      if (inList) {
        const values = new Set(inList[1].split(",").map((v) => v.trim().replace(/^"(.*)"$/, "$1")));
        return [[col, (v) => values.has(String(v))]];
      }
      if (raw === "is.null") return [[col, (v) => v === null || v === undefined]];
      return [];
    });
    // Never touch every row on a write not narrowed by an `eq` or `in` filter.
    if (![...url.searchParams.values()].some((raw) => /^(eq|in)\./.test(raw))) return;
    const matches = (r: Row) => filters.every(([col, test]) => test(r[col]));
    if (kind === "update") {
      for (const r of stored) if (matches(r)) Object.assign(r, rows[0] ?? {});
    } else if (kind === "delete") {
      this.tables[table] = stored.filter((r) => !matches(r));
    }
  }

  /** Very small PostgREST: `col=eq.value`, `col=neq.value`, `col=gt.n`, `col=is.null` and `col=not.is.null` filters; everything else ignored. */
  private select(route: Route, table: string, url: URL): Promise<void> {
    let rows = this.tables[table] ?? [];
    for (const [col, raw] of url.searchParams) {
      if (["select", "order", "limit", "offset", "or", "and"].includes(col)) continue;
      // `col=neq.value` (a read that leaves one record out, e.g. the bill being edited).
      const not = /^neq\.(.*)$/.exec(raw);
      if (not) {
        rows = rows.filter((r) => !(col in r) || String(r[col]) !== not[1]);
        continue;
      }
      // `col=is.null` / `col=not.is.null` (deleted rows left out, or only deleted rows).
      if (raw === "is.null") {
        rows = rows.filter((r) => r[col] === null || r[col] === undefined);
        continue;
      }
      if (raw === "not.is.null") {
        rows = rows.filter((r) => r[col] !== null && r[col] !== undefined);
        continue;
      }
      // `col=in.(a,b)`, only for tables that asked for it (honourInFilters).
      const inList = /^in\.\((.*)\)$/.exec(raw);
      if (inList && this.inFilterTables.has(table)) {
        const values = new Set(inList[1].split(",").map((v) => v.trim().replace(/^"(.*)"$/, "$1")));
        rows = rows.filter((r) => !(col in r) || values.has(String(r[col])));
        continue;
      }
      const notInList = /^not\.in\.\((.*)\)$/.exec(raw);
      if (notInList && this.inFilterTables.has(table)) {
        const values = new Set(notInList[1].split(",").map((v) => v.trim().replace(/^"(.*)"$/, "$1")));
        rows = rows.filter((r) => !(col in r) || !values.has(String(r[col])));
        continue;
      }
      // `col=ilike.pattern`, only for tables that asked for it (honourIlikeFilters).
      const ilike = /^ilike\.(.*)$/.exec(raw);
      if (ilike && this.ilikeFilterTables.has(table)) {
        const escaped = ilike[1].replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[%*]/g, ".*");
        const re = new RegExp(`^${escaped}$`, "i");
        rows = rows.filter((r) => !(col in r) || re.test(String(r[col] ?? "")));
        continue;
      }
      // `col=gte.x` / `col=lte.x`, only for tables that asked for it (honourRangeFilters).
      const range = /^(gte|lte)\.(.*)$/.exec(raw);
      if (range && this.rangeFilterTables.has(table)) {
        rows = rows.filter((r) => !(col in r) || (range[1] === "gte" ? String(r[col]) >= range[2] : String(r[col]) <= range[2]));
        continue;
      }
      // `col=gt.n` (e.g. only variants with stock).
      const gt = /^gt\.(-?[\d.]+)$/.exec(raw);
      if (gt) {
        rows = rows.filter((r) => !(col in r) || Number(r[col]) > Number(gt[1]));
        continue;
      }
      const m = /^eq\.(.*)$/.exec(raw);
      if (!m) continue;
      rows = rows.filter((r) => !(col in r) || String(r[col]) === m[1]);
    }
    const single = (route.request().headers()["accept"] || "").includes("vnd.pgrst.object");
    if (single) {
      return rows.length
        ? route.fulfill({ json: rows[0] })
        : route.fulfill({ status: 406, json: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" } });
    }
    // Like the real server: offset/limit (supabase .range()) and at most 1,000 rows per read.
    const total = rows.length;
    const offset = Number(url.searchParams.get("offset") ?? 0) || 0;
    const limit = Number(url.searchParams.get("limit") ?? SERVER_MAX_ROWS) || SERVER_MAX_ROWS;
    rows = rows.slice(offset, offset + Math.min(limit, SERVER_MAX_ROWS));
    const last = offset + Math.max(0, rows.length - 1);
    return route.fulfill({
      json: rows,
      headers: {
        "content-range": `${offset}-${last}/${total}`,
        ...(this.countTables.has(table) ? { "access-control-expose-headers": "Content-Range" } : {}),
      },
    });
  }
}

/** PostgREST max-rows on the live project: a read returns at most this many rows, silently. */
const SERVER_MAX_ROWS = 1000;

function parseBody(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}
