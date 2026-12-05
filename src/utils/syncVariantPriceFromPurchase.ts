import { supabase } from "@/integrations/supabase/client";
import {
  resolveVariantForIncomingPriceTier,
  resolveVariantsForIncomingPriceTiers,
} from "@/utils/purchaseVariantPriceTierFork";

interface SyncVariantPriceParams {
  barcode: string;
  purPrice: number;
  salePrice: number;
  organizationId: string;
  /** Preferred key — barcode is not org-unique in DB (composite index is product+color+size+barcode). */
  variantId?: string;
  /** Optional MRP — when set, also syncs master + last_purchase MRP. */
  mrp?: number;
  /**
   * Purchase bill date (yyyy-MM-dd or ISO). Used for last_purchase_date so POS
   * "Last Purchase Price" matches this bill, not only master sale_price.
   */
  purchaseDate?: string | null;
  /** Wholesale, no barcode: the new rate goes on this row; no new row (src/lib/noBarcodeMode.ts). */
  keepSameRow?: boolean;
  /** Same barcode series: a new price tier keeps this barcode (sibling row, same barcode). */
  sameBarcodeSeries?: boolean;
}

export type SyncVariantPriceResult = {
  /** Variant that received (or already had) the prices — may differ from input variantId after fork. */
  variantId: string;
  productId: string;
  forked: boolean;
  barcode?: string | null;
} | null;

function parsePurchaseDate(purchaseDate?: string | null): string {
  if (purchaseDate && String(purchaseDate).trim()) {
    const trimmed = String(purchaseDate).trim();
    return new Date(
      /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T12:00:00` : trimmed,
    ).toISOString();
  }
  return new Date().toISOString();
}

/**
 * Sync purchase-line prices onto product_variants.
 * Updates both master prices AND last_purchase_* so POS/Sale do not show
 * Master ₹X vs Last Purchase ₹Y after a purchase-bill edit.
 *
 * When the incoming sale/MRP tier differs from the matched variant (universal
 * branded EAN at ₹729 vs ₹749), does NOT overwrite — forks a sibling SKU.
 */
export async function syncVariantPriceFromPurchase(
  params: SyncVariantPriceParams,
): Promise<SyncVariantPriceResult> {
  const {
    barcode,
    purPrice,
    salePrice,
    organizationId,
    variantId,
    mrp,
    purchaseDate,
    keepSameRow,
    sameBarcodeSeries,
  } = params;

  if (!organizationId) return null;
  if (!variantId && !barcode) return null;
  if (purPrice <= 0 || salePrice <= 0) return null;

  const resolved = await resolveVariantForIncomingPriceTier({
    organizationId,
    variantId,
    barcode,
    incomingPurPrice: purPrice,
    incomingSalePrice: salePrice,
    incomingMrp: mrp,
    purchaseDate,
    keepSameRow,
    sameBarcodeSeries,
  });
  if (!resolved) return null;

  const lastPurchaseDate = parsePurchaseDate(purchaseDate);
  const updates: Record<string, number | string> = {
    pur_price: purPrice,
    sale_price: salePrice,
    last_purchase_pur_price: purPrice,
    last_purchase_sale_price: salePrice,
    last_purchase_date: lastPurchaseDate,
  };

  const mrpVal = Number(mrp);
  if (Number.isFinite(mrpVal) && mrpVal > 0) {
    updates.mrp = mrpVal;
    updates.last_purchase_mrp = mrpVal;
  }

  const { error } = await supabase
    .from("product_variants")
    .update(updates as never)
    .eq("organization_id", organizationId)
    .eq("id", resolved.variantId)
    .is("deleted_at", null);

  if (error) {
    console.warn(
      "[syncVariantPrice] Failed to sync price for barcode:",
      barcode || variantId,
      error.message,
    );
    return null;
  }

  return {
    variantId: resolved.variantId,
    productId: resolved.productId,
    forked: resolved.forked,
    barcode: resolved.barcode,
  };
}

export type SyncLastPurchaseBillItem = {
  sku_id?: string | null;
  product_id?: string | null;
  barcode?: string | null;
  pur_price: number;
  sale_price: number;
  mrp?: number | null;
  /** purchase_items.id — when set, repoint sku_id after tier fork. */
  purchaseItemId?: string | null;
  /** Skip master sync / tier fork — bill line keeps typed price on linked sku. */
  linkExistingSku?: boolean;
};

type ResolvedTier = NonNullable<SyncVariantPriceResult>;

/** Ids per `.in("id", …)` update: well under the gateway's ~200-UUID URL limit. */
export const LAST_PURCHASE_UPDATE_ID_CHUNK = 100;
/** Requests in flight at once (same as before this change). */
export const LAST_PURCHASE_UPDATE_PARALLEL = 20;

async function runInWaves(jobs: Array<() => Promise<void>>, parallel: number): Promise<void> {
  for (let i = 0; i < jobs.length; i += parallel) {
    await Promise.all(jobs.slice(i, i + parallel).map((job) => job()));
  }
}

export type LastPurchaseUpdateGroup = {
  updates: Record<string, number | string>;
  /** One entry per variant; `lines` = every bill line that resolved to it (for the repoint). */
  entries: Array<{ resolved: ResolvedTier; item: SyncLastPurchaseBillItem; lines: SyncLastPurchaseBillItem[] }>;
};

function lastPurchaseUpdatesFor(
  item: SyncLastPurchaseBillItem,
  lastPurchaseDate: string,
): Record<string, number | string> {
  const purPrice = Number(item.pur_price) || 0;
  const salePrice = Number(item.sale_price) || 0;
  const updates: Record<string, number | string> = {
    pur_price: purPrice,
    sale_price: salePrice,
    last_purchase_pur_price: purPrice,
    last_purchase_sale_price: salePrice,
    last_purchase_date: lastPurchaseDate,
  };
  const mrpVal = item.mrp != null ? Number(item.mrp) : NaN;
  if (Number.isFinite(mrpVal) && mrpVal > 0) {
    updates.mrp = mrpVal;
    updates.last_purchase_mrp = mrpVal;
  }
  return updates;
}

/**
 * Groups resolved bill lines by the exact price update they write, one entry per variant.
 * When two lines resolve to the same variant, the later line's prices are written (and both
 * lines are kept for the purchase_items repoint).
 */
export function groupLastPurchaseUpdates(
  items: SyncLastPurchaseBillItem[],
  resolvedTiers: Array<ResolvedTier | null>,
  lastPurchaseDate: string,
): LastPurchaseUpdateGroup[] {
  const byVariant = new Map<string, { resolved: ResolvedTier; item: SyncLastPurchaseBillItem; lines: SyncLastPurchaseBillItem[] }>();
  items.forEach((item, index) => {
    const resolved = resolvedTiers[index];
    if (!resolved) return;
    const prev = byVariant.get(resolved.variantId);
    const lines = prev ? [...prev.lines, item] : [item];
    byVariant.delete(resolved.variantId);
    byVariant.set(resolved.variantId, { resolved, item, lines });
  });
  const groups = new Map<string, LastPurchaseUpdateGroup>();
  for (const entry of byVariant.values()) {
    const updates = lastPurchaseUpdatesFor(entry.item, lastPurchaseDate);
    const key = JSON.stringify(updates);
    const group = groups.get(key) ?? { updates, entries: [] };
    group.entries.push(entry);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/**
 * After a purchase bill save/edit, force last_purchase_* (and master) to match
 * the bill lines for the given SKUs — covers the case where live master sync
 * already matched sale_price so the Price Update dialog was skipped.
 */
export async function syncLastPurchaseFromBillLines(opts: {
  organizationId: string;
  purchaseDate?: string | null;
  items: SyncLastPurchaseBillItem[];
  /**
   * Wholesale (no barcode) / Same barcode series: a new price updates the line's own row; no
   * sibling row with a new barcode is made.
   */
  keepSameRow?: boolean;
  /** Same barcode series: a new price tier keeps the line's barcode (sibling row, same barcode). */
  sameBarcodeSeries?: boolean;
  /**
   * New bill: the price tiers were resolved just before the save (`resolvePurchaseLineItemsForPriceTiers`)
   * and the lines carry the variants the bill was saved on. These are the variants that resolve
   * ended on; they are updated directly, without resolving again (2 round trips). A line whose
   * variant is not in the set is skipped, as that resolve skipped it.
   */
  resolvedSkuIds?: ReadonlySet<string>;
}): Promise<number> {
  const { organizationId, purchaseDate, items, keepSameRow, sameBarcodeSeries, resolvedSkuIds } = opts;
  if (!organizationId || items.length === 0) return 0;

  const unique: SyncLastPurchaseBillItem[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (item.linkExistingSku) continue;
    const key = item.purchaseItemId || item.sku_id || item.barcode || "";
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const purPrice = Number(item.pur_price) || 0;
    const salePrice = Number(item.sale_price) || 0;
    if (purPrice <= 0 || salePrice <= 0) continue;
    unique.push(item);
  }

  const resolveParams = unique.map((item) => ({
    organizationId,
    variantId: item.sku_id || undefined,
    productId: item.product_id || undefined,
    barcode: item.barcode || undefined,
    incomingPurPrice: Number(item.pur_price) || 0,
    incomingSalePrice: Number(item.sale_price) || 0,
    incomingMrp: item.mrp != null ? Number(item.mrp) : undefined,
    purchaseDate,
    keepSameRow,
    sameBarcodeSeries,
  }));

  const resolvedTiers: Array<ResolvedTier | null> = resolvedSkuIds
    ? unique.map((item) =>
        item.sku_id && resolvedSkuIds.has(item.sku_id)
          ? { variantId: item.sku_id, productId: item.product_id || "", forked: false }
          : null,
      )
    : await resolveVariantsForIncomingPriceTiers(resolveParams);
  const lastPurchaseDate = parsePurchaseDate(purchaseDate);

  // Lines from one size grid usually carry the same prices: one update per distinct price set
  // (ids in chunks) instead of one request per line. Two lines on one variant: the later line wins.
  const groups = groupLastPurchaseUpdates(unique, resolvedTiers, lastPurchaseDate);
  const repoints: Array<{ item: SyncLastPurchaseBillItem; resolved: ResolvedTier }> = [];
  const jobs: Array<() => Promise<void>> = [];
  for (const group of groups) {
    for (let i = 0; i < group.entries.length; i += LAST_PURCHASE_UPDATE_ID_CHUNK) {
      const chunk = group.entries.slice(i, i + LAST_PURCHASE_UPDATE_ID_CHUNK);
      jobs.push(async () => {
        const chunkVariantIds = chunk.map((e) => e.resolved.variantId);
        const { error } = await supabase
          .from("product_variants")
          .update(group.updates as never)
          .eq("organization_id", organizationId)
          .in("id", chunkVariantIds)
          .is("deleted_at", null);
        if (error) {
          console.warn(
            "[syncVariantPrice] Failed to sync price for barcodes:",
            chunk.map((e) => e.item.barcode || e.item.sku_id).join(", "),
            error.message,
          );
          return;
        }
        for (const e of chunk) repoints.push(...e.lines.map((item) => ({ item, resolved: e.resolved })));
      });
    }
  }
  await runInWaves(jobs, LAST_PURCHASE_UPDATE_PARALLEL);

  const repointJobs = repoints
    .filter(({ item, resolved }) => resolved.forked && item.purchaseItemId && resolved.variantId !== item.sku_id)
    .map(({ item, resolved }) => async () => {
      const itemUpdates: Record<string, string> = { sku_id: resolved.variantId };
      if (item.product_id && resolved.productId !== item.product_id) {
        itemUpdates.product_id = resolved.productId;
      }
      const { error: repointErr } = await supabase
        .from("purchase_items")
        .update(itemUpdates as never)
        .eq("id", item.purchaseItemId as string);
      if (repointErr) {
        console.warn(
          "[syncVariantPrice] Failed to repoint purchase_items after tier fork:",
          item.purchaseItemId,
          repointErr.message,
        );
      }
    });
  await runInWaves(repointJobs, LAST_PURCHASE_UPDATE_PARALLEL);
  return unique.length;
}

/**
 * Resolve line sku_id/product_id before purchase_items insert when bill lines
 * carry a different sale/MRP tier than the matched variant.
 */
export async function resolvePurchaseLineItemsForPriceTiers<T extends {
  sku_id: string;
  product_id: string;
  barcode?: string;
  size?: string;
  pur_price: number;
  sale_price: number;
  mrp?: number;
  linkExistingSku?: boolean;
}>(
  organizationId: string,
  items: T[],
  purchaseDate?: string | null,
  opts: {
    keepSameRow?: boolean;
    sameBarcodeSeries?: boolean;
    /** Filled with id → barcode of the live variants read here, so the save need not read them again. */
    liveBarcodes?: Map<string, string>;
    /** Filled with the variant each resolved line ends on (lines the resolve skipped are absent). */
    resolvedSkuIds?: Set<string>;
  } = {},
): Promise<T[]> {
  const tierParams: Array<{
    index: number;
    params: Parameters<typeof resolveVariantsForIncomingPriceTiers>[0][number];
  }> = [];

  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    if (item.linkExistingSku) continue;
    if (item.sale_price <= 0 || item.pur_price <= 0) continue;
    const lineBarcode = (item.barcode || "").trim();
    if (!item.sku_id && !lineBarcode) continue;
    tierParams.push({
      index,
      params: {
        organizationId,
        variantId: item.sku_id || undefined,
        productId: item.product_id || undefined,
        barcode: item.barcode,
        size: item.size,
        incomingPurPrice: item.pur_price,
        incomingSalePrice: item.sale_price,
        incomingMrp: item.mrp,
        purchaseDate,
        keepSameRow: opts.keepSameRow,
        sameBarcodeSeries: opts.sameBarcodeSeries,
      },
    });
  }

  if (tierParams.length === 0) return items;

  const tierResults = await resolveVariantsForIncomingPriceTiers(
    tierParams.map((row) => row.params),
    { liveBarcodes: opts.liveBarcodes },
  );

  const resolved = [...items];
  tierParams.forEach((row, resultIndex) => {
    const forked = tierResults[resultIndex];
    if (forked) opts.resolvedSkuIds?.add(forked.variantId);
    if (!forked || forked.variantId === items[row.index].sku_id) return;
    const nextBarcode = (forked.barcode || "").trim();
    resolved[row.index] = {
      ...items[row.index],
      sku_id: forked.variantId,
      product_id: forked.productId,
      ...(nextBarcode ? { barcode: nextBarcode } : {}),
    };
  });

  return resolved;
}
