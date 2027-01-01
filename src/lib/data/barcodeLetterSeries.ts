/**
 * Barcode series with a letter in front (SQL 244, migration 20280126120000).
 *
 * JINDAL TRADING (Jan 2027): the old software's barcodes are J + number (J25724). With a letter set
 * in Settings -> Barcode, generate_next_barcode gives the shop's new items the letter + the next
 * number above every number already used with that letter (deleted items and extra barcodes too),
 * or from a higher start number. No letter = the shop's number series, as before.
 */
type DbError = { code?: string; message?: string } | null;
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError }>;
export type BarcodeLetterSeriesDb = { rpc: Rpc };

export type BarcodeLetterSeries = {
  /** Letter saved for the shop (null = off). */
  saved_prefix: string | null;
  /** Letter the numbers below are for (typed one, else the saved one). */
  prefix: string | null;
  /** Highest code used with the letter, e.g. "J25743" (null when none). */
  highest_used: string | null;
  highest_number: number;
  /** Live items carrying letter + number. */
  used_count: number;
  next_number: number | null;
  /** What the next new item gets, e.g. "J25744". */
  next_barcode: string | null;
  /** Shop uses its group's Common barcode series (that wins). */
  in_common_group: boolean;
  can_change: boolean;
};

export class BarcodeLetterSeriesSqlMissing extends Error {
  constructor() {
    super("Run SQL 244 (barcode letter series) in Supabase first.");
  }
}

export function isMissingBarcodeLetterSql(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  const msg = String(err.message || "");
  return /barcode_letter_series/i.test(msg) && /schema cache|does not exist|not find/i.test(msg);
}

/** Letter as the database saves it: trimmed, upper case. "" = off. */
export function cleanBarcodeLetter(raw: string): string {
  return String(raw ?? "").trim().toUpperCase();
}

/** 1 to 4 letters/digits, starting with a letter (empty = off, also valid). */
export function isValidBarcodeLetter(raw: string): boolean {
  const v = cleanBarcodeLetter(raw);
  return v === "" || /^[A-Z][A-Z0-9]{0,3}$/.test(v);
}

/** Start number typed in Settings: a whole number 1 or more, else null (= after the highest used). */
export function parseLetterStart(raw: string): number | null {
  const t = String(raw ?? "").replace(/[\s,]/g, "");
  if (!/^\d{1,15}$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export function toBarcodeLetterSeries(raw: unknown): BarcodeLetterSeries | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  return {
    saved_prefix: str(r.saved_prefix),
    prefix: str(r.prefix),
    highest_used: str(r.highest_used),
    highest_number: num(r.highest_number) ?? 0,
    used_count: num(r.used_count) ?? 0,
    next_number: num(r.next_number),
    next_barcode: str(r.next_barcode),
    in_common_group: r.in_common_group === true,
    can_change: r.can_change === true,
  };
}

export async function fetchBarcodeLetterSeries(
  db: BarcodeLetterSeriesDb,
  organizationId: string,
  prefix?: string | null,
): Promise<BarcodeLetterSeries | null> {
  const { data, error } = await db.rpc("get_barcode_letter_series", {
    p_organization_id: organizationId,
    p_prefix: prefix ? cleanBarcodeLetter(prefix) : null,
  });
  if (error) {
    if (isMissingBarcodeLetterSql(error)) throw new BarcodeLetterSeriesSqlMissing();
    throw new Error(error.message || "Could not read the barcode series");
  }
  return toBarcodeLetterSeries(data);
}

export async function saveBarcodeLetterSeries(
  db: BarcodeLetterSeriesDb,
  organizationId: string,
  prefix: string,
  start: number | null,
): Promise<BarcodeLetterSeries | null> {
  const { data, error } = await db.rpc("set_barcode_letter_series", {
    p_organization_id: organizationId,
    p_prefix: cleanBarcodeLetter(prefix),
    p_start: start,
  });
  if (error) {
    if (isMissingBarcodeLetterSql(error)) throw new BarcodeLetterSeriesSqlMissing();
    throw new Error(error.message || "Could not save the barcode series");
  }
  return toBarcodeLetterSeries(data);
}
