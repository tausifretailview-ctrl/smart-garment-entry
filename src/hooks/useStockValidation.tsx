import { useState, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useOrganization } from "@/contexts/OrganizationContext";
import { usePOSSettings } from "@/hooks/useSettings";
import { isNegativeStockSaleAllowed } from "@/utils/negativeStockSale";
import { isNetworkFailure } from "@/lib/offlinePos/offlinePosCore";
import { logError } from "@/lib/errorLogger";
import { readVariantsInChunks, readWithOneRetry, stockCheckFailMessage, type StockReadDeps } from "@/lib/stockCheckRead";
import {
  useWebsiteHeldOrders,
  websiteHeldStock,
  websiteHeldWarning,
  WEBSITE_HELD_STOCK_STALE_MS,
} from "@/lib/websiteHeldStock";
import {
  noteNetworkFailure,
  offlineAvailableStock,
  offlineCatalogUsable,
  shouldUseOfflineCatalog,
} from "@/lib/offlinePos/offlinePosStore";

interface StockCheckResult {
  isAvailable: boolean;
  availableStock: number;
  productName: string;
  size: string;
  /** Stock lookup itself failed (not a shortage). */
  checkFailed?: boolean;
}

/**
 * Stock of a variant that the caller read from the server a moment ago (a barcode scan's own
 * lookup returns it). Passing it to checkStock skips the second read of the same row.
 */
export type KnownVariantStock = {
  stockQty: number;
  productName: string;
  size: string;
  /** "service" and "combo" do not track stock. */
  productType: string | null | undefined;
};

/** The answer checkStock gives after reading the variant, worked out from a known row. */
export function stockCheckFromKnown(known: KnownVariantStock, requestedQty: number, freedQty = 0): StockCheckResult {
  const productName = known.productName || "Product";
  const productType = known.productType || "goods";
  if (productType === "service" || productType === "combo") {
    return { isAvailable: true, availableStock: 999999, productName, size: known.size };
  }
  const availableStock = (Number(known.stockQty) || 0) + freedQty;
  return { isAvailable: availableStock >= requestedQty, availableStock, productName, size: known.size };
}

const stockReadDeps: StockReadDeps = { refreshSession: () => supabase.auth.refreshSession() };

interface OldItem {
  variantId: string;
  quantity: number;
}

/** Offline billing: stock from this computer's saved item list minus offline bills. */
function offlineStockCheck(variantId: string, requestedQty: number, freedQty = 0): StockCheckResult {
  const { known, stock, row } = offlineAvailableStock(variantId);
  const productName = (row?.products?.product_name as string) || "Product";
  const size = String(row?.size || "");
  const productType = (row?.products?.product_type as string) || "goods";
  // Not in the saved list (e.g. already in the cart before the internet dropped):
  // the server checks stock again when the bill is sent.
  if (!known || productType === "service" || productType === "combo") {
    return { isAvailable: true, availableStock: Math.max(requestedQty, 0), productName, size };
  }
  const availableStock = stock + freedQty;
  return { isAvailable: availableStock >= requestedQty, availableStock, productName, size };
}

export type StockValidationOptions = {
  /**
   * The website order this screen is billing now (POS Make bill): its own held pieces are the
   * ones being sold, so they do not raise the "held for a website order" warning.
   */
  billingWebsiteOrderId?: () => string | null | undefined;
};

/**
 * Hook for real-time stock validation to prevent overselling
 * Checks available stock before allowing transactions
 */
export const useStockValidation = (options?: StockValidationOptions) => {
  const { toast } = useToast();
  const { currentOrganization } = useOrganization();
  const [checking, setChecking] = useState(false);
  const allowNegativeStock = isNegativeStockSaleAllowed(usePOSSettings());
  const optionsRef = useRef(options);
  optionsRef.current = options;

  // Pieces held for open website orders: stock still counts them until the bill, so a counter
  // sale only gets a warning (Tausif, 20 Dec 2026). Read from cache; refreshed when older than 30 s.
  const heldQuery = useWebsiteHeldOrders(currentOrganization?.id);
  const heldRef = useRef(heldQuery);
  heldRef.current = heldQuery;

  /**
   * Check if requested quantity is available in stock
   * @param variantId - Product variant ID
   * @param requestedQty - Quantity user wants to add/update
   * @param freedQty - Quantity that will be freed from old invoice (for edit mode)
   * @returns StockCheckResult with availability status
   */
  const checkStockStrict = useCallback(async (
    variantId: string,
    requestedQty: number,
    freedQty: number = 0,
    known?: KnownVariantStock | null,
  ): Promise<StockCheckResult> => {
    if (shouldUseOfflineCatalog(currentOrganization?.id)) {
      return offlineStockCheck(variantId, requestedQty, freedQty);
    }
    // Just read by the caller: no second trip to the server, and no "checking" state change
    // (that redraws the whole screen twice per scan).
    if (known) return stockCheckFromKnown(known, requestedQty, freedQty);
    setChecking(true);
    try {
      if (!currentOrganization?.id) {
        throw new Error("No organization selected");
      }

      const orgId = currentOrganization.id;
      const { data: rows, error } = await readWithOneRetry(
        () =>
          supabase
            .from("product_variants")
            .select(`
          stock_qty,
          size,
          products (
            product_name,
            product_type
          )
        `)
            .eq("organization_id", orgId)
            .eq("id", variantId)
            .limit(1),
        stockReadDeps,
      );

      if (error) throw error;
      const variant = rows?.[0];
      if (!variant) throw new Error("Item not found in this shop (it may have been deleted)");

      const productName = (variant.products as any)?.product_name || "Product";
      const productType = (variant.products as any)?.product_type || "goods";

      // Service and combo products don't track stock - always available
      if (productType === 'service' || productType === 'combo') {
        return {
          isAvailable: true,
          availableStock: 999999, // Unlimited for services
          productName,
          size: variant.size,
        };
      }

      // Available stock = current stock + stock that will be freed from old invoice
      const availableStock = (variant.stock_qty || 0) + freedQty;

      return {
        isAvailable: availableStock >= requestedQty,
        availableStock,
        productName,
        size: variant.size,
      };
    } catch (error) {
      if (isNetworkFailure(error) && offlineCatalogUsable(currentOrganization?.id)) {
        noteNetworkFailure();
        return offlineStockCheck(variantId, requestedQty, freedQty);
      }
      void logError(
        { operation: "stock_check_item", organizationId: currentOrganization?.id, additionalContext: { variantId, requestedQty } },
        error,
      );
      toast({
        title: "Error",
        description: stockCheckFailMessage(error),
        variant: "destructive",
      });
      return {
        isAvailable: false,
        availableStock: 0,
        productName: "Unknown",
        size: "",
        checkFailed: true,
      };
    } finally {
      setChecking(false);
    }
  }, [toast, currentOrganization?.id]);

  /**
   * Validate stock for multiple items in a cart/invoice
   * Returns array of items that exceed available stock
   * @param items - New items to validate
   * @param oldItems - Old items from existing invoice (for edit mode) - stock from these will be considered "freed"
   */
  const validateCartStockStrict = useCallback(async (
    items: Array<{ variantId: string; quantity: number; productName?: string; size?: string }>,
    oldItems?: Array<{ variantId: string; quantity: number }>
  ): Promise<Array<{ productName: string; size: string; requested: number; available: number }>> => {
    setChecking(true);
    const insufficientItems: Array<{ productName: string; size: string; requested: number; available: number }> = [];

  // STEP 1: Aggregate new items by variantId to handle same variant appearing multiple times
    // IMPORTANT: Skip items without variantId (custom sizes don't track stock)
    const aggregatedNewItems = new Map<string, { variantId: string; quantity: number; productName?: string; size?: string }>();
    for (const item of items) {
      // Skip items without variantId (custom sizes don't track stock)
      if (!item.variantId) continue;
      
      const existing = aggregatedNewItems.get(item.variantId);
      if (existing) {
        existing.quantity += item.quantity;
        // Keep the first product name and size
      } else {
        aggregatedNewItems.set(item.variantId, { ...item });
      }
    }

    // STEP 2: Create a map of freed quantities from old items
    // IMPORTANT: Skip items without variantId (custom sizes don't track stock)
    const freedQtyMap = new Map<string, number>();
    if (oldItems && oldItems.length > 0) {
      for (const oldItem of oldItems) {
        // Skip items without variantId
        if (!oldItem.variantId) continue;
        
        const currentFreed = freedQtyMap.get(oldItem.variantId) || 0;
        freedQtyMap.set(oldItem.variantId, currentFreed + oldItem.quantity);
      }
    }

    // Debug logging disabled in production to reduce overhead
    if (import.meta.env.DEV) {
      console.log('[Stock Validation] Starting validation:', {
        totalNewItems: items.length,
        aggregatedVariants: aggregatedNewItems.size,
        oldItemsCount: oldItems?.length || 0,
        freedVariants: freedQtyMap.size,
      });
    }

    const offlineValidate = () => {
      for (const [variantId, item] of aggregatedNewItems) {
        const freedQty = freedQtyMap.get(variantId) || 0;
        if (item.quantity - freedQty <= 0) continue;
        const check = offlineStockCheck(variantId, item.quantity, freedQty);
        if (!check.isAvailable) {
          insufficientItems.push({
            productName: check.productName || item.productName || "Product",
            size: check.size || item.size || "",
            requested: item.quantity,
            available: check.availableStock,
          });
        }
      }
      return insufficientItems;
    };
    if (shouldUseOfflineCatalog(currentOrganization?.id)) {
      setChecking(false);
      return offlineValidate();
    }

    try {
      if (!currentOrganization?.id) {
        throw new Error("No organization selected");
      }

      const variantIds = [...aggregatedNewItems.keys()];
      if (variantIds.length === 0) return insufficientItems;

      // Single round-trip for all variants (was N sequential queries — major save delay on large carts)
      // Read again once when it fails (expired login is refreshed first), in parts for long carts.
      const orgId = currentOrganization.id;
      const { data: variants, error } = await readVariantsInChunks(
        variantIds,
        (part) =>
          supabase
            .from("product_variants")
            .select(`
          id,
          stock_qty,
          size,
          products (
            product_name,
            product_type
          )
        `)
            .eq("organization_id", orgId)
            .in("id", part),
        stockReadDeps,
      );

      if (error) throw error;

      const variantById = new Map((variants || []).map((v) => [v.id, v]));

      for (const [variantId, item] of aggregatedNewItems) {
        const freedQty = freedQtyMap.get(variantId) || 0;
        const additionalQtyNeeded = item.quantity - freedQty;
        if (additionalQtyNeeded <= 0) continue;

        const variant = variantById.get(variantId);
        const productName =
          (variant?.products as { product_name?: string } | null)?.product_name ||
          item.productName ||
          "Product";
        const productType =
          (variant?.products as { product_type?: string } | null)?.product_type || "goods";
        const size = variant?.size || item.size || "";

        if (productType === "service" || productType === "combo") continue;

        const availableStock = (variant?.stock_qty || 0) + freedQty;
        if (availableStock < additionalQtyNeeded) {
          insufficientItems.push({
            productName,
            size,
            requested: item.quantity,
            available: availableStock,
          });
        }
      }
    } catch (error) {
      if (isNetworkFailure(error) && offlineCatalogUsable(currentOrganization?.id)) {
        noteNetworkFailure();
        insufficientItems.length = 0;
        return offlineValidate();
      }
      void logError(
        {
          operation: "stock_check_cart",
          organizationId: currentOrganization?.id,
          additionalContext: { lines: items.length, variants: aggregatedNewItems.size },
        },
        error,
      );
      toast({
        title: "Error",
        description: stockCheckFailMessage(error),
        variant: "destructive",
      });
    } finally {
      setChecking(false);
    }

    return insufficientItems;
  }, [toast, currentOrganization?.id]);

  /** Toast when this sale uses pieces held for a website order (warning only, never blocks). */
  const warnIfHeldForWebsite = useCallback((variantId: string, requestedQty: number, result: StockCheckResult) => {
    const held = heldRef.current;
    if (held.dataUpdatedAt && Date.now() - held.dataUpdatedAt > WEBSITE_HELD_STOCK_STALE_MS && !held.isFetching) {
      void held.refetch();
    }
    if (!held.data?.length || result.availableStock >= 999999) return;
    const excludeOrderId = optionsRef.current?.billingWebsiteOrderId?.() ?? null;
    const message = websiteHeldWarning({
      productName: result.productName,
      size: result.size,
      available: result.availableStock,
      requested: requestedQty,
      held: websiteHeldStock(held.data, excludeOrderId)[variantId],
    });
    if (!message) return;
    toast({ title: "Booked online (website order)", description: message, variant: "destructive" });
  }, [toast]);

  /**
   * Settings > Sale "Allow sale without stock": short items are billed with a
   * warning and stock goes negative instead of being blocked.
   */
  const checkStock = useCallback(async (
    variantId: string,
    requestedQty: number,
    freedQty: number = 0,
    known?: KnownVariantStock | null,
  ): Promise<StockCheckResult> => {
    const result = await checkStockStrict(variantId, requestedQty, freedQty, known);
    if (result.isAvailable && !result.checkFailed) warnIfHeldForWebsite(variantId, requestedQty, result);
    if (!allowNegativeStock || result.isAvailable || result.checkFailed) return result;
    toast({
      title: "Selling without stock",
      description: `${result.productName}${result.size ? ` (${result.size})` : ""}: stock ${result.availableStock}, billing ${requestedQty}. Stock will go negative.`,
    });
    return { ...result, isAvailable: true };
  }, [checkStockStrict, allowNegativeStock, toast, warnIfHeldForWebsite]);

  const validateCartStock = useCallback(async (
    items: Array<{ variantId: string; quantity: number; productName?: string; size?: string }>,
    oldItems?: Array<{ variantId: string; quantity: number }>
  ): Promise<Array<{ productName: string; size: string; requested: number; available: number }>> => {
    if (allowNegativeStock) return [];
    return validateCartStockStrict(items, oldItems);
  }, [validateCartStockStrict, allowNegativeStock]);

  /**
   * Show toast notification for stock validation errors
   */
  const showStockError = useCallback((
    productName: string,
    size: string,
    requested: number,
    available: number
  ) => {
    if (available === 0) {
      toast({
        title: "Out of Stock",
        description: `${productName} (${size}) is out of stock`,
        variant: "destructive",
      });
    } else {
      toast({
        title: "Insufficient Stock",
        description: `${productName} (${size}): Only ${available} units available (requested: ${requested})`,
        variant: "destructive",
      });
    }
  }, [toast]);

  /**
   * Show toast for multiple items with insufficient stock
   */
  const showMultipleStockErrors = useCallback((
    items: Array<{ productName: string; size: string; requested: number; available: number }>
  ) => {
    if (items.length === 0) return;

    const message = items
      .map(
        (item) =>
          `${item.productName} (${item.size}): ${item.available} available, ${item.requested} requested`
      )
      .join("\n");

    toast({
      title: `Insufficient Stock (${items.length} items)`,
      description: message,
      variant: "destructive",
    });
  }, [toast]);

  return {
    checkStock,
    /** Always blocks shortages (delivery challans: their DB trigger still enforces stock). */
    checkStockStrict,
    validateCartStock,
    allowNegativeStock,
    showStockError,
    showMultipleStockErrors,
    checking,
  };
};
