/**
 * A large purchase bill is saved in parts (SQL 108, migration 20270724120000).
 *
 * Dec 2026: an Excel import of 5,036 lines (opening stock, 30,440 pieces) failed with
 * "canceling statement due to statement timeout (57014)": the whole bill went to the database in
 * one statement. Now the first lines create the bill with the existing function
 * (save_purchase_bill_with_items_atomic) and the rest are added a few hundred at a time
 * (append_purchase_bill_items_atomic), so every statement is short.
 *
 * - Each part is all-or-nothing in the database.
 * - A part that fails with a time-out or a lost connection is sent again, smaller. Sending a part
 *   twice is safe: the database skips line numbers the bill already has.
 * - When a part still cannot be saved, the bill stays partly saved and the next Save adds the rest
 *   (PurchasePartlySavedError carries what is needed to continue).
 */
type DbError = { code?: string; message?: string; details?: string; hint?: string } | null;
type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError }>;
export type PurchasePartsDb = { rpc: Rpc };

/** Bills with more lines than this are saved in parts; up to it, in one step as before. */
export const PURCHASE_PARTS_MIN_LINES = 300;
export const PURCHASE_PART_START = 250;
export const PURCHASE_PART_MIN = 25;
export const PURCHASE_PART_MAX = 500;
/** Tries for one part before giving up (the bill then stays partly saved). */
export const PURCHASE_PART_TRIES = 4;

export type PurchaseBillRow = Record<string, unknown> & { id: string; software_bill_no?: string | null; total_items?: number | null };

export type PurchasePartsProgress = { saved: number; total: number; softwareBillNo: string };

/** The bill exists with `savedLines` of `totalLines`; the next Save continues from there. */
export class PurchasePartlySavedError extends Error {
  readonly billId: string;
  readonly softwareBillNo: string;
  readonly savedLines: number;
  readonly totalLines: number;
  readonly cause: unknown;
  constructor(info: { billId: string; softwareBillNo: string; savedLines: number; totalLines: number; cause: unknown }) {
    super(
      `${info.softwareBillNo || "The bill"} is partly saved: ${info.savedLines.toLocaleString("en-IN")} of ${info.totalLines.toLocaleString("en-IN")} lines are in. ` +
        `Do not change the lines. Click Save again to add the rest (nothing is added twice).`,
    );
    this.name = "PurchasePartlySavedError";
    this.billId = info.billId;
    this.softwareBillNo = info.softwareBillNo;
    this.savedLines = info.savedLines;
    this.totalLines = info.totalLines;
    this.cause = info.cause;
  }
}

/** SQL 108 is not run yet (the function is missing). */
export function isMissingAppendRpc(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  return /append_purchase_bill_items_atomic/i.test(String(err.message || err.hint || "")) &&
    /schema cache|does not exist|not find/i.test(String(err.message || err.hint || ""));
}

/**
 * Worth sending again: the database ran out of time or was busy, or the connection dropped. A rule
 * the data breaks (a bad line, a barcode mismatch, no permission) is not: it would fail again.
 */
export function isRetryablePartError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { code?: string; message?: string; status?: number; name?: string };
  const code = String(e.code ?? "");
  if (["57014", "40001", "40P01", "55P03", "53300", "08006", "08003", "PGRST003"].includes(code)) return true;
  const status = Number(e.status);
  if (status === 408 || status === 429 || (status >= 500 && status < 600)) return true;
  const msg = String(e.message ?? "");
  return /statement timeout|timed out|timeout|failed to fetch|networkerror|network request failed|load failed|fetch failed|connection (reset|closed|terminated)|gateway/i.test(msg);
}

/**
 * Next part size from how long the last one took: a slow part is halved, a quick one grows, so a
 * busy database gets small statements and a free one finishes sooner.
 */
export function nextPartSize(current: number, elapsedMs: number): number {
  let next = current;
  if (elapsedMs > 4000) next = Math.floor(current / 2);
  else if (elapsedMs < 1500) next = Math.ceil(current * 1.5);
  return Math.min(PURCHASE_PART_MAX, Math.max(PURCHASE_PART_MIN, next));
}

/** Asked with no items the function changes nothing: true when it is installed. */
export async function canSavePurchaseInParts(db: PurchasePartsDb, organizationId: string): Promise<boolean> {
  try {
    const { data, error } = await db.rpc("append_purchase_bill_items_atomic", {
      p_organization_id: organizationId,
      p_bill_id: null,
      p_items: [],
      p_first_line_number: 1,
    });
    return !error && (data as { ok?: unknown } | null)?.ok === true;
  } catch {
    return false;
  }
}

export type SavePurchaseInPartsInput<Item> = {
  organizationId: string;
  bill: Record<string, unknown>;
  items: Item[];
  /** A bill left partly saved by an earlier Save: the rest is added to it, no new bill is made. */
  resume?: { billId: string } | null;
  /** The bill row by id (null when it is gone, cancelled or deleted). */
  loadBill: (billId: string) => Promise<PurchaseBillRow | null>;
  /**
   * After the first part ended with a time-out or a lost connection: was the bill made all the same?
   * (Same supplier, invoice number, date and amount, created just now.) Null when there is none.
   */
  findCreatedBill?: () => Promise<PurchaseBillRow | null>;
  onProgress?: (p: PurchasePartsProgress) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const savedLinesOf = (bill: PurchaseBillRow) => Math.max(0, Math.floor(Number(bill.total_items) || 0));

/**
 * Saves the bill in parts and returns its row. Throws PurchasePartlySavedError when the bill
 * exists but not all its lines could be added; any other error means nothing was saved.
 */
export async function savePurchaseBillInParts<Item>(db: PurchasePartsDb, input: SavePurchaseInPartsInput<Item>): Promise<PurchaseBillRow> {
  const sleep = input.sleep ?? wait;
  const now = input.now ?? (() => Date.now());
  const total = input.items.length;
  let size = PURCHASE_PART_START;
  let bill: PurchaseBillRow | null = null;
  let saved = 0;

  if (input.resume?.billId) {
    bill = await input.loadBill(input.resume.billId);
    if (!bill) throw new Error("The partly saved bill was not found (deleted or cancelled). Save again to make a new bill.");
    saved = Math.min(total, savedLinesOf(bill));
  } else {
    // Part 1 makes the bill (number, totals) with the first lines.
    let firstError: unknown = null;
    for (let attempt = 1; attempt <= PURCHASE_PART_TRIES && !bill; attempt += 1) {
      const part = input.items.slice(0, Math.min(size, total));
      const started = now();
      const { data, error } = await callRpc(db, "save_purchase_bill_with_items_atomic", {
        p_organization_id: input.organizationId,
        p_bill: input.bill,
        p_items: part,
      });
      if (!error && data && typeof (data as PurchaseBillRow).id === "string") {
        bill = data as PurchaseBillRow;
        saved = part.length;
        size = nextPartSize(size, now() - started);
        break;
      }
      firstError = error ?? new Error("Purchase bill save did not return a bill id");
      if (!isRetryablePartError(firstError)) throw firstError;
      // Time-out or lost connection: the database may have saved it all the same. Never make a second bill.
      const made = input.findCreatedBill ? await input.findCreatedBill().catch(() => null) : null;
      if (made) {
        bill = made;
        saved = Math.min(total, savedLinesOf(made));
        break;
      }
      size = Math.max(PURCHASE_PART_MIN, Math.floor(size / 2));
      if (attempt < PURCHASE_PART_TRIES) await sleep(1000 * attempt);
    }
    if (!bill) throw firstError;
  }

  const softwareBillNo = String(bill.software_bill_no ?? "");
  input.onProgress?.({ saved, total, softwareBillNo });

  while (saved < total) {
    const part = input.items.slice(saved, saved + size);
    let done = false;
    let lastError: unknown = null;
    let partSize = part.length;
    for (let attempt = 1; attempt <= PURCHASE_PART_TRIES && !done; attempt += 1) {
      const sending = input.items.slice(saved, saved + partSize);
      const started = now();
      const { error } = await callRpc(db, "append_purchase_bill_items_atomic", {
        p_organization_id: input.organizationId,
        p_bill_id: bill.id,
        p_items: sending,
        p_first_line_number: saved + 1,
      });
      if (!error) {
        saved += sending.length;
        size = nextPartSize(sending.length, now() - started);
        done = true;
        break;
      }
      lastError = error;
      if (!isRetryablePartError(error)) break;
      // Send it again, smaller. Lines the database did save the first time are skipped there.
      partSize = Math.max(PURCHASE_PART_MIN, Math.floor(partSize / 2));
      size = partSize;
      if (attempt < PURCHASE_PART_TRIES) await sleep(1000 * attempt);
    }
    if (!done) {
      throw new PurchasePartlySavedError({ billId: bill.id, softwareBillNo, savedLines: saved, totalLines: total, cause: lastError });
    }
    input.onProgress?.({ saved, total, softwareBillNo });
  }

  // The row as it is now (line and piece counts of the whole bill).
  return (await input.loadBill(bill.id).catch(() => null)) ?? bill;
}

/** A thrown network error is treated like an error answer, so it is retried the same way. */
async function callRpc(db: PurchasePartsDb, fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: DbError | Error }> {
  try {
    const res = await db.rpc(fn, args);
    return { data: res.data, error: res.error };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e : new Error(String(e)) };
  }
}

// ── What a partly saved bill leaves on this computer, so the next Save can finish it ──────────────

export type PartlySavedPurchase = {
  billId: string;
  softwareBillNo: string;
  /** buildPurchaseSaveFingerprint of the bill as it was sent. */
  fingerprint: string;
  /** Supplier + supplier invoice number + bill date: the same bill even when its lines were changed. */
  identity: string;
  savedLines: number;
  totalLines: number;
  at: number;
};

const marker = (organizationId: string, userId: string) => `ezzy-purchase-partly-saved:${organizationId}:${userId}`;

export function purchaseBillIdentity(input: { supplierId?: string | null; supplierName?: string | null; supplierInvoiceNo?: string | null; billDate: string }): string {
  return [String(input.supplierId || "").trim(), String(input.supplierName || "").trim().toUpperCase(), String(input.supplierInvoiceNo || "").trim().toUpperCase(), input.billDate].join("|");
}

export function readPartlySavedPurchase(organizationId: string, userId: string): PartlySavedPurchase | null {
  try {
    const raw = localStorage.getItem(marker(organizationId, userId));
    const p = raw ? (JSON.parse(raw) as Partial<PartlySavedPurchase>) : null;
    if (!p || typeof p.billId !== "string" || typeof p.fingerprint !== "string" || typeof p.identity !== "string") return null;
    return {
      billId: p.billId,
      softwareBillNo: String(p.softwareBillNo ?? ""),
      fingerprint: p.fingerprint,
      identity: p.identity,
      savedLines: Number(p.savedLines) || 0,
      totalLines: Number(p.totalLines) || 0,
      at: Number(p.at) || 0,
    };
  } catch {
    return null;
  }
}

export function writePartlySavedPurchase(organizationId: string, userId: string, value: PartlySavedPurchase | null): void {
  try {
    if (value) localStorage.setItem(marker(organizationId, userId), JSON.stringify(value));
    else localStorage.removeItem(marker(organizationId, userId));
  } catch {
    /* private mode / quota: the page keeps it in memory for this visit */
  }
}

export type PartlySavedDecision =
  /** No partly saved bill, or it is another bill: save normally. */
  | { kind: "new" }
  /** The same bill with the same lines: add the rest. */
  | { kind: "resume"; billId: string }
  /** The same bill, but its lines were changed since: adding the rest by line number would be wrong. */
  | { kind: "changed"; softwareBillNo: string; savedLines: number; totalLines: number };

export function decidePartlySaved(prior: PartlySavedPurchase | null, current: { fingerprint: string; identity: string }): PartlySavedDecision {
  if (!prior) return { kind: "new" };
  if (prior.fingerprint === current.fingerprint) return { kind: "resume", billId: prior.billId };
  if (prior.identity === current.identity) {
    return { kind: "changed", softwareBillNo: prior.softwareBillNo, savedLines: prior.savedLines, totalLines: prior.totalLines };
  }
  return { kind: "new" };
}
