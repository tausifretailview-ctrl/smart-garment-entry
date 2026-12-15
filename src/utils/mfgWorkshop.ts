/**
 * Manufacturing workshops (SQL 184 / 185): outside units that take fabric and give ready-made
 * pieces. Pure sums and checks for Workshop Master and the Fabric to Workshop page.
 *
 * Fabric still with a workshop = issued − used in ready pieces − returned − wasted.
 */

export type WorkshopEntryType = "issue" | "used" | "return" | "wastage" | "ready";

export const WORKSHOP_ENTRY_LABEL: Record<WorkshopEntryType, string> = {
  issue: "Fabric issued",
  used: "Fabric used in ready pieces",
  return: "Fabric returned to shop",
  wastage: "Fabric wasted at workshop",
  ready: "Ready pieces received",
};

/** One row of `get_mfg_workshop_stock`: `variant_id` null = the workshop's totals. */
export interface WorkshopStockRow {
  workshop_id: string;
  variant_id: string | null;
  product_id: string | null;
  product_name: string | null;
  color: string | null;
  size: string | null;
  barcode: string | null;
  issued: number;
  used: number;
  returned: number;
  wasted: number;
  balance: number;
  balance_value: number;
  ready: number;
  ready_value: number;
  job_amount: number;
  last_date: string | null;
}

export interface WorkshopFabricLine {
  variantId: string;
  productId: string | null;
  label: string;
  barcode: string | null;
  issued: number;
  used: number;
  returned: number;
  wasted: number;
  balance: number;
  value: number;
  /** Average rate per metre of the fabric still with the workshop. */
  rate: number;
}

export interface WorkshopSummary {
  workshopId: string;
  issued: number;
  used: number;
  returned: number;
  wasted: number;
  balance: number;
  balanceValue: number;
  ready: number;
  readyValue: number;
  jobAmount: number;
  lastDate: string | null;
  fabrics: WorkshopFabricLine[];
}

const n = (v: unknown) => Number(v) || 0;
const round2 = (v: number) => Math.round(v * 100) / 100;

const emptySummary = (workshopId: string): WorkshopSummary => ({
  workshopId, issued: 0, used: 0, returned: 0, wasted: 0, balance: 0, balanceValue: 0,
  ready: 0, readyValue: 0, jobAmount: 0, lastDate: null, fabrics: [],
});

/** A numeric size on an MTR fabric is the roll length (roll-wise purchase entry). */
export const isRollSize = (size: string | null | undefined) => /^[0-9]+(\.[0-9]+)?$/.test((size || "").trim());

/** "Rayon · Navy · 40 m roll" — the same fabric name everywhere on these screens. */
export function workshopFabricLabel(row: { product_name?: string | null; color?: string | null; size?: string | null }): string {
  const parts = [row.product_name || "Fabric"];
  if (row.color) parts.push(row.color);
  if (isRollSize(row.size)) parts.push(`${Number(row.size)} m roll`);
  return parts.join(" · ");
}

/** Totals and remaining fabric per workshop from the rows of `get_mfg_workshop_stock`. */
export function summariseWorkshopStock(rows: readonly WorkshopStockRow[]): Map<string, WorkshopSummary> {
  const out = new Map<string, WorkshopSummary>();
  const of = (id: string) => {
    let s = out.get(id);
    if (!s) {
      s = emptySummary(id);
      out.set(id, s);
    }
    return s;
  };
  for (const r of rows) {
    const s = of(r.workshop_id);
    if (r.variant_id == null) {
      s.issued = n(r.issued);
      s.used = n(r.used);
      s.returned = n(r.returned);
      s.wasted = n(r.wasted);
      s.balance = n(r.balance);
      s.balanceValue = n(r.balance_value);
      s.ready = n(r.ready);
      s.readyValue = n(r.ready_value);
      s.jobAmount = n(r.job_amount);
      s.lastDate = r.last_date || null;
      continue;
    }
    const balance = n(r.balance);
    if (balance <= 0.0005) continue;
    s.fabrics.push({
      variantId: r.variant_id,
      productId: r.product_id || null,
      label: workshopFabricLabel(r),
      barcode: r.barcode || null,
      issued: n(r.issued),
      used: n(r.used),
      returned: n(r.returned),
      wasted: n(r.wasted),
      balance,
      value: n(r.balance_value),
      rate: balance > 0 ? round2(n(r.balance_value) / balance) : 0,
    });
  }
  return out;
}

export interface WorkshopGrandTotals {
  balance: number;
  balanceValue: number;
  issued: number;
  ready: number;
  jobAmount: number;
  workshopsHolding: number;
}

export function workshopGrandTotals(summaries: Iterable<WorkshopSummary>): WorkshopGrandTotals {
  const t: WorkshopGrandTotals = { balance: 0, balanceValue: 0, issued: 0, ready: 0, jobAmount: 0, workshopsHolding: 0 };
  for (const s of summaries) {
    t.balance += s.balance;
    t.balanceValue += s.balanceValue;
    t.issued += s.issued;
    t.ready += s.ready;
    t.jobAmount += s.jobAmount;
    if (s.balance > 0.0005) t.workshopsHolding += 1;
  }
  t.balance = round2(t.balance);
  t.balanceValue = round2(t.balanceValue);
  t.jobAmount = round2(t.jobAmount);
  return t;
}

/** Cost of one ready piece = fabric used per piece + job rate (what the database saves). */
export function workshopCostPerPiece(fabric: readonly { meters: number; rate: number }[], pieces: number, jobRate: number): number {
  const pcs = n(pieces);
  if (pcs <= 0) return 0;
  const value = fabric.reduce((s, f) => s + Math.max(n(f.meters), 0) * Math.max(n(f.rate), 0), 0);
  return round2(value / pcs + Math.max(n(jobRate), 0));
}

/** Metres the design card says these pieces should take, never more than the workshop holds. */
export function suggestFabricUsed(perPiece: number, pieces: number, balance: number): number {
  const want = round2(Math.max(n(perPiece), 0) * Math.max(n(pieces), 0));
  return Math.min(want, round2(Math.max(n(balance), 0)));
}

export interface WorkshopInput {
  name: string;
  contact_person: string | null;
  phone: string | null;
  address: string | null;
  gstin: string | null;
  notes: string | null;
  active: boolean;
}

export const EMPTY_WORKSHOP: WorkshopInput = {
  name: "", contact_person: null, phone: null, address: null, gstin: null, notes: null, active: true,
};

const text = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s === "" ? null : s;
};

/** Trims the form and says what is wrong in the user's words. */
export function cleanWorkshopInput(input: Partial<WorkshopInput>): { ok: true; value: WorkshopInput } | { ok: false; error: string } {
  const name = String(input.name ?? "").trim().replace(/\s+/g, " ");
  if (!name) return { ok: false, error: "Enter the workshop name" };
  if (name.length > 80) return { ok: false, error: "Workshop name can be at most 80 letters" };
  const phone = text(input.phone);
  if (phone) {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) return { ok: false, error: "Phone number looks wrong" };
  }
  const gstin = text(input.gstin)?.toUpperCase() ?? null;
  if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) return { ok: false, error: "GSTIN must be 15 letters and numbers" };
  return {
    ok: true,
    value: {
      name,
      contact_person: text(input.contact_person),
      phone,
      address: text(input.address),
      gstin,
      notes: text(input.notes),
      active: input.active !== false,
    },
  };
}

/** Lines typed in a dialog → the list the database functions take (empty and zero lines dropped). */
export function cleanQtyLines<K extends string>(
  lines: readonly { variantId: string; value: string | number }[],
  key: K,
): Array<{ variant_id: string } & Record<K, number>> {
  const byVariant = new Map<string, number>();
  for (const l of lines) {
    const v = Number(l.value);
    if (!l.variantId || !Number.isFinite(v) || v <= 0) continue;
    byVariant.set(l.variantId, round2((byVariant.get(l.variantId) || 0) + v));
  }
  return [...byVariant].map(([variant_id, v]) => ({ variant_id, [key]: v }) as { variant_id: string } & Record<K, number>);
}
