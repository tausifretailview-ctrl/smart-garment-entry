import { isJwtExpiredError } from "@/lib/jwtRetry";
import { extractErrorInfo } from "@/lib/errorLogger";

/**
 * Reading stock before a save must not stop the counter for a passing hiccup (ELLA NOOR, 23 Dec
 * 2026: "Failed to check stock availability" on Cash F1 with 26 lines). A failed read is tried
 * again: after refreshing the login when the token ran out, else once more after a short wait.
 * Long carts are read in parts so the request link never gets too long.
 */

export const STOCK_READ_CHUNK = 80;

type ReadResult<Row> = { data: Row[] | null; error: unknown };

export type StockReadDeps = {
  refreshSession: () => PromiseLike<{ error?: unknown }>;
  wait?: (ms: number) => Promise<void>;
};

const defaultWait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One read, tried again once (login refreshed first when the token expired). */
export async function readWithOneRetry<Row>(
  read: () => PromiseLike<ReadResult<Row>>,
  deps: StockReadDeps,
): Promise<ReadResult<Row>> {
  const attempt = async (): Promise<ReadResult<Row>> => {
    try {
      return await read();
    } catch (error) {
      return { data: null, error };
    }
  };
  const first = await attempt();
  if (!first.error) return first;
  if (isJwtExpiredError(first.error)) {
    try {
      const refreshed = await deps.refreshSession();
      if (refreshed?.error) return first;
    } catch {
      return first;
    }
  } else {
    await (deps.wait ?? defaultWait)(600);
  }
  return attempt();
}

/** Reads the rows for these ids in parts of STOCK_READ_CHUNK; stops at the first part that fails. */
export async function readVariantsInChunks<Row>(
  ids: string[],
  readPart: (part: string[]) => PromiseLike<ReadResult<Row>>,
  deps: StockReadDeps,
): Promise<ReadResult<Row>> {
  const rows: Row[] = [];
  for (let i = 0; i < ids.length; i += STOCK_READ_CHUNK) {
    const part = ids.slice(i, i + STOCK_READ_CHUNK);
    const result = await readWithOneRetry(() => readPart(part), deps);
    if (result.error) return { data: null, error: result.error };
    rows.push(...(result.data || []));
  }
  return { data: rows, error: null };
}

/** Short reason for the error box, so a repeat can be traced ("Failed to check stock: …"). */
export function stockCheckFailMessage(error: unknown): string {
  const info = extractErrorInfo(error);
  // A failed read with no text (e.g. a bare 401/5xx) comes back as {"message":""}: no reason to show.
  const reason = (info.message || "").trim().startsWith("{") ? "" : (info.message || "").trim();
  if (isJwtExpiredError(error)) return "Failed to check stock availability: login expired. Please log in again.";
  if (!reason) return "Failed to check stock availability. Please try again.";
  return `Failed to check stock availability (${reason.slice(0, 160)}${info.code ? `, ${info.code}` : ""}). Please try again.`;
}
