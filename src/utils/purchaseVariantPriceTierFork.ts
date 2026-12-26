import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import { supabase } from "@/integrations/supabase/client";
import { isNoBarcodeVariant } from "@/lib/noBarcodeMode";
import { insertProductsPreferringPurchaseFlag } from "@/utils/productCreatedInPurchaseColumn";
import { insertGeneratedProductVariant, isBarcodeCollisionError } from "@/utils/barcodeCollisionGuard";
import { classifyBarcodeSource } from "@/utils/barcodeChecksum";
import { effectiveBarcodePriceTier, barcodePriceTierKey } from "@/utils/barcodeValidation";
import {
  importPriceTierKey,
  makePurchaseImportProductKey,
} from "@/utils/purchaseImportBarcodeTier";
import {
  pickLiveVariantForExistingLineBarcode,
  shouldAttachPurchaseLineToExistingBarcode,
  type PurchaseLineBarcodeHit,
} from "@/utils/purchaseLineBarcodeMatch";

export const PURCHASE_PRICE_TIER_TOLERANCE = 0.009;

const IN_QUERY_CHUNK = 100;

export type PriceTierLike = {
  mrp?: number | null;
  salePrice?: number | null;
};

export function purchasePriceTierValue(tier: PriceTierLike): number {
  return effectiveBarcodePriceTier({
    mrp: tier.mrp,
    salePrice: tier.salePrice,
  });
}

function mrpIsUnset(mrp?: number | null): boolean {
  return mrp == null || !Number.isFinite(Number(mrp)) || Number(mrp) <= 0;
}

function salePricesMatch(
  existingSale?: number | null,
  incomingSale?: number | null,
): boolean {
  const existingCents = Math.round((Number(existingSale) || 0) * 100);
  const incomingCents = Math.round((Number(incomingSale) || 0) * 100);
  return existingCents === incomingCents;
}

export function purchasePriceTiersMatch(
  existing: PriceTierLike,
  incoming: PriceTierLike,
  _tolerance = PURCHASE_PRICE_TIER_TOLERANCE,
): boolean {
  const existingTier = purchasePriceTierValue(existing);
  const incomingTier = purchasePriceTierValue(incoming);
  if (incomingTier <= 0 || existingTier <= 0) return true;
  // Filling or omitting MRP on an otherwise identical sale price is master-data
  // completion, not a new commercial tier. Chirag JEANS 450006800: Add New
  // Product saved MRP empty / sale 1199, the bill line then sent MRP 1199
  // (sale-price fallback) and forked a sibling that copied the generated barcode.
  if (mrpIsUnset(existing.mrp) || mrpIsUnset(incoming.mrp)) {
    return salePricesMatch(existing.salePrice, incoming.salePrice);
  }
  // Compound key — mrp alone is not a safe tier match. A stale, unmaintained
  // MRP that never changes between purchase batches would otherwise mask a
  // genuine sale_price change (the org-697c451a JOCKEY BRA case: mrp stuck at
  // 200 across batches while sale_price moved 400 -> 500, silently overwrote
  // the master row instead of forking a sibling SKU for the new price).
  return (
    barcodePriceTierKey({ mrp: existing.mrp, salePrice: existing.salePrice }) ===
    barcodePriceTierKey({ mrp: incoming.mrp, salePrice: incoming.salePrice })
  );
}

/**
 * Manufacturer EANs (Jockey etc.) must keep the same barcode across price-tier
 * forks so POS scan still finds every MRP/sale sibling. App-generated barcodes
 * are unique per SKU — copying them is what produced Chirag's dual 450006800 rows.
 */
export function shouldReuseBarcodeOnPriceTierFork(args: {
  barcode_source?: string | null;
  barcode?: string | null;
}): boolean {
  const source = (args.barcode_source || "").trim().toLowerCase();
  if (source === "external") return true;
  if (source === "generated") return false;
  return classifyBarcodeSource(args.barcode).source === "external";
}

/**
 * Search / add an existing product: keep the barcode only for manufacturer /
 * universal codes (Jockey EAN, UPC, brand serial). Generated org-series codes
 * always allocate a fresh SKU so the old master's sale price is left intact.
 */
export function shouldReuseExistingBarcodeOnPurchaseSelect(args: {
  barcode_source?: string | null;
  barcode?: string | null;
}): boolean {
  return shouldReuseBarcodeOnPriceTierFork(args);
}

function canUpdateGeneratedSkuPriceInPlace(args: {
  callerVariantId?: string;
  sourceVariant: VariantPriceRow;
  skuIdsWithPostedHistory: Set<string>;
}): boolean {
  const { callerVariantId, sourceVariant, skuIdsWithPostedHistory } = args;
  if (!callerVariantId || callerVariantId !== sourceVariant.id) return false;
  if (
    shouldReuseBarcodeOnPriceTierFork({
      barcode_source: sourceVariant.barcode_source,
      barcode: sourceVariant.barcode,
    })
  ) {
    return false;
  }
  return !skuIdsWithPostedHistory.has(sourceVariant.id);
}

const VARIANT_PRICE_SELECT =
  "id, product_id, size, color, barcode, barcode_source, pur_price, sale_price, mrp, created_at";

type VariantPriceRow = {
  id: string;
  product_id: string;
  size: string;
  color: string | null;
  barcode: string | null;
  barcode_source?: string | null;
  pur_price: number | null;
  sale_price: number | null;
  mrp: number | null;
  created_at?: string | null;
};

type ProductRow = {
  id: string;
  product_name: string;
  brand: string | null;
  category: string | null;
  color: string | null;
  style: string | null;
  hsn_code: string | null;
  gst_per: number | null;
  purchase_gst_percent: number | null;
  sale_gst_percent: number | null;
  uom: string | null;
  requires_imei: boolean | null;
  default_pur_price: number | null;
  default_sale_price: number | null;
};

export type ResolveVariantForIncomingPriceTierParams = {
  organizationId: string;
  variantId?: string;
  /**
   * The line's product. Read together with the variants, so the source products need no
   * second round trip (only a barcode hit on another product is read afterwards).
   */
  productId?: string;
  barcode?: string;
  size?: string;
  incomingPurPrice: number;
  incomingSalePrice: number;
  incomingMrp?: number;
  purchaseDate?: string | null;
  /**
   * Wholesale, no barcode (src/lib/noBarcodeMode.ts): the line's own row takes the new rate;
   * never a new row for a new price tier.
   */
  keepSameRow?: boolean;
  /**
   * Settings → Purchase → Same barcode series: the shop's own barcode is kept like a
   * manufacturer code — a new sale price / MRP gets a sibling row with the SAME barcode (old
   * stock keeps its price), never a new barcode.
   */
  sameBarcodeSeries?: boolean;
};

export type ResolveVariantForIncomingPriceTierResult = {
  variantId: string;
  productId: string;
  /** True when a new product+variant row was created for this price tier. */
  forked: boolean;
  /** Barcode on the resolved (or newly forked) SKU — write this onto the bill line after a fork. */
  barcode?: string | null;
};

type TierResolutionContext = {
  organizationId: string;
  variantById: Map<string, VariantPriceRow>;
  variantsByBarcode: Map<string, VariantPriceRow[]>;
  productById: Map<string, ProductRow>;
  productsByName: Map<string, ProductRow[]>;
  productsByNameLoaded: boolean;
};

type ForkRequest = {
  cacheKey: string;
  callerVariantId?: string;
  sourceVariant: VariantPriceRow;
  sourceProduct: ProductRow;
  incomingPurPrice: number;
  incomingSalePrice: number;
  incomingMrp?: number;
  purchaseDate?: string | null;
  sameBarcodeSeries?: boolean;
};

function parsePurchaseDate(purchaseDate?: string | null): string {
  if (purchaseDate && String(purchaseDate).trim()) {
    const trimmed = String(purchaseDate).trim();
    return new Date(
      /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T12:00:00` : trimmed,
    ).toISOString();
  }
  return new Date().toISOString();
}

function forkCacheKey(sourceVariantId: string, incomingMrp?: number, incomingSalePrice?: number): string {
  return `${sourceVariantId}::${importPriceTierKey(incomingMrp, incomingSalePrice)}`;
}

async function fetchInIdChunks<T>(
  ids: string[],
  fetchChunk: (chunk: string[]) => Promise<T[]>,
): Promise<T[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return [];
  const out: T[] = [];
  for (let i = 0; i < unique.length; i += IN_QUERY_CHUNK) {
    out.push(...(await fetchChunk(unique.slice(i, i + IN_QUERY_CHUNK))));
  }
  return out;
}

async function fetchVariantsByIds(
  organizationId: string,
  variantIds: string[],
): Promise<VariantPriceRow[]> {
  return fetchInIdChunks(variantIds, async (chunk) => {
    const { data, error } = await supabase
      .from("product_variants")
      .select(VARIANT_PRICE_SELECT)
      .eq("organization_id", organizationId)
      .in("id", chunk)
      .is("deleted_at", null);
    if (error) throw error;
    return (data as VariantPriceRow[]) ?? [];
  });
}

async function fetchVariantsByBarcodes(
  organizationId: string,
  barcodes: string[],
): Promise<VariantPriceRow[]> {
  return fetchInIdChunks(barcodes, async (chunk) => {
    const { data, error } = await supabase
      .from("product_variants")
      .select(VARIANT_PRICE_SELECT)
      .eq("organization_id", organizationId)
      .in("barcode", chunk)
      .is("deleted_at", null);
    if (error) throw error;
    return (data as VariantPriceRow[]) ?? [];
  });
}

async function fetchProductsByIds(
  organizationId: string,
  productIds: string[],
): Promise<ProductRow[]> {
  return fetchInIdChunks(productIds, async (chunk) => {
    const { data, error } = await supabase
      .from("products")
      .select(
        "id, product_name, brand, category, color, style, hsn_code, gst_per, purchase_gst_percent, sale_gst_percent, uom, requires_imei, default_pur_price, default_sale_price",
      )
      .eq("organization_id", organizationId)
      .in("id", chunk)
      .is("deleted_at", null);
    if (error) throw error;
    return (data as ProductRow[]) ?? [];
  });
}

/**
 * SKUs that already appeared on a posted purchase or sale. A freshly allocated
 * generated barcode (stock 0, never billed) is absent — sale/pur edits update
 * that SKU in place. Historical generated SKUs (Chirag 450006800) still fork.
 */
async function fetchSkuIdsWithPostedHistory(
  organizationId: string,
  skuIds: string[],
): Promise<Set<string>> {
  const unique = [...new Set(skuIds.filter(Boolean))];
  if (unique.length === 0) return new Set();

  try {
    const [purchaseRows, saleRows] = await Promise.all([
      // Every line: a cut list would call a billed size "never billed" and edit it in place.
      fetchInIdChunks(unique, (chunk) =>
        fetchAllRows<{ sku_id: string | null }>(() =>
          supabase
            .from("purchase_items")
            .select("sku_id, purchase_bills!inner(organization_id)")
            .eq("purchase_bills.organization_id", organizationId)
            .in("sku_id", chunk)
            .is("deleted_at", null)
            .order("id"),
        ),
      ),
      fetchInIdChunks(unique, (chunk) =>
        fetchAllRows<{ variant_id: string | null }>(() =>
          supabase
            .from("sale_items")
            .select("variant_id")
            .eq("organization_id", organizationId)
            .in("variant_id", chunk)
            .is("deleted_at", null)
            .order("id"),
        ),
      ),
    ]);

    const found = new Set<string>();
    for (const row of purchaseRows) {
      if (row.sku_id) found.add(row.sku_id);
    }
    for (const row of saleRows) {
      if (row.variant_id) found.add(row.variant_id);
    }
    return found;
  } catch {
    // Fail closed: assume history so we do not overwrite an unknown SKU.
    return new Set(unique);
  }
}

/** Uses (organization_id, product_name) index — filter tier in memory. */
async function fetchProductsByNames(
  organizationId: string,
  productNames: string[],
): Promise<ProductRow[]> {
  return fetchInIdChunks(productNames, async (chunk) => {
    const { data, error } = await supabase
      .from("products")
      .select(
        "id, product_name, brand, category, color, style, default_sale_price",
      )
      .eq("organization_id", organizationId)
      .in("product_name", chunk)
      .is("deleted_at", null);
    if (error) throw error;
    return (data as ProductRow[]) ?? [];
  });
}

function indexVariantsByBarcode(rows: VariantPriceRow[]): Map<string, VariantPriceRow[]> {
  const map = new Map<string, VariantPriceRow[]>();
  for (const row of rows) {
    const bc = (row.barcode || "").trim();
    if (!bc) continue;
    const list = map.get(bc) ?? [];
    list.push(row);
    map.set(bc, list);
  }
  return map;
}

function indexProductsByName(rows: ProductRow[]): Map<string, ProductRow[]> {
  const map = new Map<string, ProductRow[]>();
  for (const row of rows) {
    const name = row.product_name?.trim() || "";
    if (!name) continue;
    const list = map.get(name) ?? [];
    list.push(row);
    map.set(name, list);
  }
  return map;
}

async function buildTierResolutionContext(
  organizationId: string,
  params: ResolveVariantForIncomingPriceTierParams[],
  liveBarcodes?: Map<string, string>,
): Promise<TierResolutionContext> {
  const variantIds: string[] = [];
  const barcodes: string[] = [];
  const hintedProductIds = new Set<string>();

  for (const p of params) {
    if (p.variantId) variantIds.push(p.variantId);
    const bc = (p.barcode || "").trim();
    if (bc) barcodes.push(bc);
    if (p.productId) hintedProductIds.add(p.productId);
  }

  const [variantsByIdRows, variantsByBarcodeRows, hintedProducts] = await Promise.all([
    fetchVariantsByIds(organizationId, variantIds),
    fetchVariantsByBarcodes(organizationId, barcodes),
    fetchProductsByIds(organizationId, [...hintedProductIds]),
  ]);
  if (liveBarcodes) {
    for (const row of [...variantsByIdRows, ...variantsByBarcodeRows]) {
      liveBarcodes.set(row.id, (row.barcode || "").trim());
    }
  }

  const variantById = new Map<string, VariantPriceRow>();
  for (const row of variantsByIdRows) variantById.set(row.id, row);
  for (const row of variantsByBarcodeRows) {
    if (!variantById.has(row.id)) variantById.set(row.id, row);
  }

  const variantsByBarcode = indexVariantsByBarcode([
    ...variantsByIdRows,
    ...variantsByBarcodeRows,
  ]);

  const productIds = new Set([...variantById.values()].map((v) => v.product_id));
  const missingProductIds = [...productIds].filter((id) => !hintedProductIds.has(id));
  const otherProducts =
    missingProductIds.length > 0 ? await fetchProductsByIds(organizationId, missingProductIds) : [];
  // Only the variants' own products, as before (a line's product the variant left is not one).
  const productById = new Map(
    [...hintedProducts, ...otherProducts].filter((p) => productIds.has(p.id)).map((p) => [p.id, p]),
  );

  return {
    organizationId,
    variantById,
    variantsByBarcode,
    productById,
    productsByName: new Map(),
    productsByNameLoaded: false,
  };
}

async function ensureProductsByNameLoaded(ctx: TierResolutionContext): Promise<void> {
  if (ctx.productsByNameLoaded) return;
  const productNames = [
    ...new Set([...ctx.productById.values()].map((p) => p.product_name).filter(Boolean)),
  ];
  const tierProductRows = await fetchProductsByNames(ctx.organizationId, productNames);
  ctx.productsByName = indexProductsByName(tierProductRows);
  ctx.productsByNameLoaded = true;
}

function findProductIdForTierInContext(
  ctx: TierResolutionContext,
  sourceProduct: ProductRow,
  incomingSalePrice: number,
  incomingMrp?: number,
): string | null {
  const tierKey = makePurchaseImportProductKey(
    {
      product_name: sourceProduct.product_name,
      brand: sourceProduct.brand,
      category: sourceProduct.category,
      color: sourceProduct.color,
      style: sourceProduct.style,
      sale_price: incomingSalePrice,
      mrp: incomingMrp,
    },
    (value) => Number(value) || 0,
  );

  for (const row of ctx.productsByName.get(sourceProduct.product_name) ?? []) {
    const key = makePurchaseImportProductKey(
      {
        product_name: row.product_name,
        brand: row.brand,
        category: row.category,
        color: row.color,
        style: row.style,
        sale_price: row.default_sale_price,
        mrp: null,
      },
      (value) => Number(value) || 0,
    );
    if (key === tierKey) return row.id;
  }
  return null;
}

function asBarcodeHits(rows: VariantPriceRow[]): PurchaseLineBarcodeHit[] {
  return rows;
}

function resolveWithoutFork(
  params: ResolveVariantForIncomingPriceTierParams,
  ctx: TierResolutionContext,
): ResolveVariantForIncomingPriceTierResult | ForkRequest | null {
  const {
    variantId,
    barcode,
    size,
    incomingPurPrice,
    incomingSalePrice,
    incomingMrp,
    purchaseDate,
  } = params;

  if (incomingPurPrice <= 0 || incomingSalePrice <= 0) return null;

  const incomingTier = { mrp: incomingMrp, salePrice: incomingSalePrice };
  const lineBarcode = (barcode || "").trim();

  let sourceVariant: VariantPriceRow | null = null;
  if (variantId) {
    sourceVariant = ctx.variantById.get(variantId) ?? null;
  }

  // Line barcode X already live in the org: attach to that item. Do not use a
  // sku_id whose barcode differs (draft/edit used to fork a generated SKU).
  if (lineBarcode) {
    const hits = ctx.variantsByBarcode.get(lineBarcode) ?? [];
    if (hits.length > 0) {
      const skuHoldsLineBarcode =
        !!sourceVariant && (sourceVariant.barcode || "").trim() === lineBarcode;
      if (!skuHoldsLineBarcode) {
        const tierMatchIds = new Set(
          hits
            .filter((row) =>
              purchasePriceTiersMatch(
                { mrp: row.mrp, salePrice: row.sale_price },
                incomingTier,
              ),
            )
            .map((row) => row.id),
        );
        const picked = pickLiveVariantForExistingLineBarcode(asBarcodeHits(hits), {
          lineSize: size,
          tierMatchIds,
        });
        if (picked) {
          sourceVariant = hits.find((row) => row.id === picked.id) ?? sourceVariant;
        }
      }

      const attachFrom = sourceVariant && (sourceVariant.barcode || "").trim() === lineBarcode
        ? sourceVariant
        : hits[0];
      if (
        attachFrom &&
        shouldAttachPurchaseLineToExistingBarcode({
          lineBarcode,
          liveHits: asBarcodeHits(hits),
          reuseBarcodeOnFork:
            params.sameBarcodeSeries === true ||
            shouldReuseBarcodeOnPriceTierFork({
              barcode_source: attachFrom.barcode_source,
              barcode: lineBarcode,
            }),
        })
      ) {
        return {
          variantId: attachFrom.id,
          productId: attachFrom.product_id,
          forked: false,
          barcode: attachFrom.barcode,
        };
      }
    }
  }

  const lookupBarcode = lineBarcode || (sourceVariant?.barcode || "").trim();
  if (!sourceVariant && lookupBarcode) {
    const siblings = ctx.variantsByBarcode.get(lookupBarcode) ?? [];
    sourceVariant = siblings[0] ?? null;
  }
  if (!sourceVariant) return null;

  // No-barcode (wholesale) row: one stock row per colour; a new rate updates it in place.
  if (params.keepSameRow || isNoBarcodeVariant(sourceVariant)) {
    return {
      variantId: sourceVariant.id,
      productId: sourceVariant.product_id,
      forked: false,
      barcode: sourceVariant.barcode,
    };
  }

  if (
    purchasePriceTiersMatch(
      { mrp: sourceVariant.mrp, salePrice: sourceVariant.sale_price },
      incomingTier,
    )
  ) {
    return {
      variantId: sourceVariant.id,
      productId: sourceVariant.product_id,
      forked: false,
      barcode: sourceVariant.barcode,
    };
  }

  if (lookupBarcode) {
    const siblings = ctx.variantsByBarcode.get(lookupBarcode) ?? [];
    const tierSibling = siblings.find((row) =>
      purchasePriceTiersMatch({ mrp: row.mrp, salePrice: row.sale_price }, incomingTier),
    );
    if (tierSibling) {
      return {
        variantId: tierSibling.id,
        productId: tierSibling.product_id,
        forked: tierSibling.id !== sourceVariant.id,
        barcode: tierSibling.barcode,
      };
    }
  }

  const sourceProduct = ctx.productById.get(sourceVariant.product_id);
  if (!sourceProduct) return null;

  return {
    cacheKey: forkCacheKey(sourceVariant.id, incomingMrp, incomingSalePrice),
    callerVariantId: variantId,
    sourceVariant,
    sourceProduct,
    incomingPurPrice,
    incomingSalePrice,
    incomingMrp,
    purchaseDate,
    sameBarcodeSeries: params.sameBarcodeSeries,
  };
}

/** Same key as product_variants_active_product_color_size_barcode_idx. */
function occupiesVariantKey(
  row: Pick<VariantPriceRow, "product_id" | "size" | "color" | "barcode">,
  productId: string,
  sourceVariant: VariantPriceRow,
  barcode: string,
): boolean {
  return (
    row.product_id === productId &&
    (row.size || "") === (sourceVariant.size || "") &&
    (row.color || "") === (sourceVariant.color || "") &&
    (row.barcode || "") === barcode
  );
}

function findLiveVariantInContext(
  ctx: TierResolutionContext,
  productId: string,
  sourceVariant: VariantPriceRow,
  barcode: string,
): VariantPriceRow | null {
  const candidates = [sourceVariant, ...(ctx.variantsByBarcode.get(barcode) ?? [])];
  return candidates.find((row) => occupiesVariantKey(row, productId, sourceVariant, barcode)) ?? null;
}

async function fetchLiveVariantForKey(
  organizationId: string,
  productId: string,
  sourceVariant: VariantPriceRow,
  barcode: string,
): Promise<VariantPriceRow | null> {
  const { data, error } = await supabase
    .from("product_variants")
    .select(VARIANT_PRICE_SELECT)
    .eq("organization_id", organizationId)
    .eq("product_id", productId)
    .eq("barcode", barcode)
    .is("deleted_at", null);
  if (error) throw error;
  return (
    ((data as VariantPriceRow[]) ?? []).find((row) =>
      occupiesVariantKey(row, productId, sourceVariant, barcode),
    ) ?? null
  );
}

function resolvedToExistingVariant(
  row: VariantPriceRow,
  sourceVariant: VariantPriceRow,
): ResolveVariantForIncomingPriceTierResult {
  return {
    variantId: row.id,
    productId: row.product_id,
    forked: row.id !== sourceVariant.id,
    barcode: row.barcode,
  };
}

async function forkProductAndVariantForTier(args: {
  organizationId: string;
  sourceVariant: VariantPriceRow;
  sourceProduct: ProductRow;
  incomingPurPrice: number;
  incomingSalePrice: number;
  incomingMrp?: number;
  purchaseDate?: string | null;
  sameBarcodeSeries?: boolean;
  ctx: TierResolutionContext;
}): Promise<ResolveVariantForIncomingPriceTierResult> {
  const {
    organizationId,
    sourceVariant,
    sourceProduct,
    incomingPurPrice,
    incomingSalePrice,
    incomingMrp,
    purchaseDate,
    ctx,
  } = args;

  let productId = findProductIdForTierInContext(
    ctx,
    sourceProduct,
    incomingSalePrice,
    incomingMrp,
  );

  if (!productId) {
    const { data: createdProduct, error: productError } = await insertProductsPreferringPurchaseFlag(
      [{
        organization_id: organizationId,
        product_name: sourceProduct.product_name,
        brand: sourceProduct.brand,
        category: sourceProduct.category,
        color: sourceProduct.color,
        style: sourceProduct.style,
        hsn_code: sourceProduct.hsn_code,
        gst_per: sourceProduct.gst_per,
        purchase_gst_percent: sourceProduct.purchase_gst_percent,
        sale_gst_percent: sourceProduct.sale_gst_percent,
        uom: sourceProduct.uom,
        requires_imei: sourceProduct.requires_imei,
        default_pur_price: incomingPurPrice,
        default_sale_price: incomingSalePrice,
        status: "active",
        created_in_purchase: true,
      }],
      { select: "id", single: true },
    );
    if (productError) throw productError;
    productId = createdProduct.id;

    const tierRow: ProductRow = {
      id: productId,
      product_name: sourceProduct.product_name,
      brand: sourceProduct.brand,
      category: sourceProduct.category,
      color: sourceProduct.color,
      style: sourceProduct.style,
      hsn_code: sourceProduct.hsn_code,
      gst_per: sourceProduct.gst_per,
      purchase_gst_percent: sourceProduct.purchase_gst_percent,
      sale_gst_percent: sourceProduct.sale_gst_percent,
      uom: sourceProduct.uom,
      requires_imei: sourceProduct.requires_imei,
      default_pur_price: incomingPurPrice,
      default_sale_price: incomingSalePrice,
    };
    ctx.productById.set(productId, tierRow);
    const nameList = ctx.productsByName.get(sourceProduct.product_name) ?? [];
    nameList.push(tierRow);
    ctx.productsByName.set(sourceProduct.product_name, nameList);
  }

  const sourceBarcode = (sourceVariant.barcode || "").trim();
  const reuseBarcode =
    args.sameBarcodeSeries === true ||
    shouldReuseBarcodeOnPriceTierFork({
      barcode_source: sourceVariant.barcode_source,
      barcode: sourceBarcode,
    });
  const lastPurchaseDate = parsePurchaseDate(purchaseDate);
  const mrpVal = Number(incomingMrp) || 0;

  const variantInsert: Record<string, unknown> = {
    organization_id: organizationId,
    product_id: productId,
    size: sourceVariant.size || "",
    color: sourceVariant.color,
    pur_price: incomingPurPrice,
    sale_price: incomingSalePrice,
    stock_qty: 0,
    active: true,
    last_purchase_pur_price: incomingPurPrice,
    last_purchase_sale_price: incomingSalePrice,
    last_purchase_date: lastPurchaseDate,
  };
  if (mrpVal > 0) {
    variantInsert.mrp = mrpVal;
    variantInsert.last_purchase_mrp = mrpVal;
  }

  let createdRow: VariantPriceRow;
  if (reuseBarcode && sourceBarcode) {
    // Unique index: one live row per (product, color, size, barcode). When the tier
    // product is the source product itself (its default sale price matches the bill
    // but this SKU's price does not, e.g. a Mobile ERP IMEI unit), that row already
    // exists — stock it instead of inserting a duplicate (23505).
    const occupied = findLiveVariantInContext(ctx, productId, sourceVariant, sourceBarcode);
    if (occupied) {
      return resolvedToExistingVariant(occupied, sourceVariant);
    }
    variantInsert.barcode = sourceBarcode;
    variantInsert.barcode_source = "external";
    const { data: createdVariant, error: variantError } = await supabase
      .from("product_variants")
      .insert(variantInsert as never)
      .select(VARIANT_PRICE_SELECT)
      .single();
    if (variantError) {
      if (isBarcodeCollisionError(variantError)) {
        const live = await fetchLiveVariantForKey(
          organizationId,
          productId,
          sourceVariant,
          sourceBarcode,
        );
        if (live) return resolvedToExistingVariant(live, sourceVariant);
      }
      throw variantError;
    }
    createdRow = createdVariant as VariantPriceRow;
  } else {
    const { data: createdVariant } = await insertGeneratedProductVariant<VariantPriceRow>(
      {
        ...variantInsert,
        organization_id: organizationId,
        barcode: "",
        barcode_source: "generated",
      },
      VARIANT_PRICE_SELECT,
    );
    createdRow = createdVariant;
  }

  ctx.variantById.set(createdRow.id, createdRow);
  const createdBarcode = (createdRow.barcode || "").trim();
  if (createdBarcode) {
    const siblings = ctx.variantsByBarcode.get(createdBarcode) ?? [];
    siblings.push(createdRow);
    ctx.variantsByBarcode.set(createdBarcode, siblings);
  }

  return {
    variantId: createdRow.id,
    productId,
    forked: true,
    barcode: createdRow.barcode,
  };
}

async function executeForkRequests(
  organizationId: string,
  requests: ForkRequest[],
  ctx: TierResolutionContext,
): Promise<Map<string, ResolveVariantForIncomingPriceTierResult>> {
  const results = new Map<string, ResolveVariantForIncomingPriceTierResult>();
  if (requests.length === 0) return results;

  await ensureProductsByNameLoaded(ctx);

  const pending = new Map<string, Promise<ResolveVariantForIncomingPriceTierResult>>();

  await Promise.all(
    requests.map(async (req) => {
      if (results.has(req.cacheKey)) return;

      let promise = pending.get(req.cacheKey);
      if (!promise) {
        promise = forkProductAndVariantForTier({
          organizationId,
          sourceVariant: req.sourceVariant,
          sourceProduct: req.sourceProduct,
          incomingPurPrice: req.incomingPurPrice,
          incomingSalePrice: req.incomingSalePrice,
          incomingMrp: req.incomingMrp,
          purchaseDate: req.purchaseDate,
          sameBarcodeSeries: req.sameBarcodeSeries,
          ctx,
        });
        pending.set(req.cacheKey, promise);
      }

      const result = await promise;
      results.set(req.cacheKey, result);
    }),
  );

  return results;
}

/**
 * Batch tier resolution — constant small number of reads, parallel deduped forks.
 */
export async function resolveVariantsForIncomingPriceTiers(
  params: ResolveVariantForIncomingPriceTierParams[],
  opts: {
    /** Filled with id → barcode of every live variant read here (not the rows forked here). */
    liveBarcodes?: Map<string, string>;
  } = {},
): Promise<Array<ResolveVariantForIncomingPriceTierResult | null>> {
  if (params.length === 0) return [];

  const organizationId = params[0]?.organizationId;
  if (!organizationId || params.some((p) => p.organizationId !== organizationId)) {
    throw new Error("resolveVariantsForIncomingPriceTiers requires a single organizationId");
  }

  const eligible = params.map((p) =>
    p.organizationId && (p.incomingPurPrice > 0 && p.incomingSalePrice > 0) ? p : null,
  );

  const toResolve = eligible.filter(Boolean) as ResolveVariantForIncomingPriceTierParams[];
  if (toResolve.length === 0) {
    return params.map(() => null);
  }

  const ctx = await buildTierResolutionContext(organizationId, toResolve, opts.liveBarcodes);

  const forkRequests: ForkRequest[] = [];
  const forkRequestKeys = new Set<string>();
  const prelim: Array<ResolveVariantForIncomingPriceTierResult | ForkRequest | null> = [];

  for (const p of toResolve) {
    const outcome = resolveWithoutFork(p, ctx);
    if (!outcome) {
      prelim.push(null);
    } else if ("cacheKey" in outcome) {
      prelim.push(outcome);
      if (!forkRequestKeys.has(outcome.cacheKey)) {
        forkRequestKeys.add(outcome.cacheKey);
        forkRequests.push(outcome);
      }
    } else {
      prelim.push(outcome);
    }
  }

  const inPlaceCandidates = forkRequests.filter((req) =>
    canUpdateGeneratedSkuPriceInPlace({
      callerVariantId: req.callerVariantId,
      sourceVariant: req.sourceVariant,
      skuIdsWithPostedHistory: new Set(),
    }),
  );
  const skuIdsWithPostedHistory =
    inPlaceCandidates.length > 0
      ? await fetchSkuIdsWithPostedHistory(
          organizationId,
          inPlaceCandidates.map((req) => req.sourceVariant.id),
        )
      : new Set<string>();

  // One unused SKU can take ONE new price in place (a typo fixed before anything was sold). When
  // other lines of this save use the same SKU at another price (Patel R Choice PUR/26-27/11:
  // ST KURTIS 35560 bought at four sale prices on one bill), updating it in place made every line
  // land on one row with the last price: the SKU keeps its own price and each other price forks
  // (Same barcode series keeps the barcode, so POS asks which price).
  const inPlaceAllowed = inPlaceSourceClaims(prelim);

  const stillFork: ForkRequest[] = [];
  const inPlaceByCacheKey = new Map<string, ResolveVariantForIncomingPriceTierResult>();
  for (const req of forkRequests) {
    if (
      inPlaceAllowed.has(req.cacheKey) &&
      canUpdateGeneratedSkuPriceInPlace({
        callerVariantId: req.callerVariantId,
        sourceVariant: req.sourceVariant,
        skuIdsWithPostedHistory,
      })
    ) {
      inPlaceByCacheKey.set(req.cacheKey, {
        variantId: req.sourceVariant.id,
        productId: req.sourceVariant.product_id,
        forked: false,
        barcode: req.sourceVariant.barcode,
      });
    } else {
      stillFork.push(req);
    }
  }

  const forkResults =
    stillFork.length > 0
      ? await executeForkRequests(organizationId, stillFork, ctx)
      : new Map<string, ResolveVariantForIncomingPriceTierResult>();

  const resolvedEligible: Array<ResolveVariantForIncomingPriceTierResult | null> = prelim.map(
    (outcome) => {
      if (!outcome) return null;
      if ("cacheKey" in outcome) {
        return (
          inPlaceByCacheKey.get(outcome.cacheKey) ??
          forkResults.get(outcome.cacheKey) ??
          null
        );
      }
      return outcome;
    },
  );

  let eligibleIdx = 0;
  return params.map((p) => {
    if (!p.organizationId || p.incomingPurPrice <= 0 || p.incomingSalePrice <= 0) return null;
    return resolvedEligible[eligibleIdx++] ?? null;
  });
}

/**
 * Which fork requests may update their SKU in place instead of forking: per SKU, only when no
 * line of the save stays at the SKU's own price, and then only the first new price.
 */
function inPlaceSourceClaims(
  prelim: Array<ResolveVariantForIncomingPriceTierResult | Pick<ForkRequest, "cacheKey" | "sourceVariant"> | null>,
): Set<string> {
  const keptOwnPrice = new Set<string>();
  for (const outcome of prelim) {
    if (outcome && !("cacheKey" in outcome)) keptOwnPrice.add(outcome.variantId);
  }
  const claimed = new Map<string, string>();
  for (const outcome of prelim) {
    if (!outcome || !("cacheKey" in outcome)) continue;
    const sourceId = outcome.sourceVariant.id;
    if (keptOwnPrice.has(sourceId) || claimed.has(sourceId)) continue;
    claimed.set(sourceId, outcome.cacheKey);
  }
  return new Set(claimed.values());
}

/**
 * Resolve which variant should receive a purchase-line price sync.
 * When the incoming sale/MRP tier differs from the matched variant, keep the old
 * SKU unchanged and return (or create) a sibling variant for the new tier.
 */
export async function resolveVariantForIncomingPriceTier(
  params: ResolveVariantForIncomingPriceTierParams,
): Promise<ResolveVariantForIncomingPriceTierResult | null> {
  if (!params.organizationId) return null;
  const [result] = await resolveVariantsForIncomingPriceTiers([params]);
  return result ?? null;
}

export { importPriceTierKey };
