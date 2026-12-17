import { useEffect, useRef, useState } from "react";
import type { SizeGroupDef } from "@/utils/stockSearchGrouping";
import { scoreProductSearchMatch } from "@/utils/productSearch";
import {
  enrichSaleOrderSearchGroups,
  groupVariantsByProductFamily,
  searchSaleOrderVariants,
  splitSaleOrderSearchGroupsBySizeGroup,
  buildSaleOrderProductGroupKey,
  type SaleOrderProductSearchGroup,
  type SaleOrderVariantSearchResult,
} from "@/utils/saleOrderProductSearch";

/**
 * Wait this long after the last keystroke before searching. Each search is several
 * database calls; 150 ms fired one on nearly every key while typing a name.
 * Same delay as the Sale Bill search. Barcode scans use their own input.
 */
export const PRODUCT_SEARCH_DEBOUNCE_MS = 300;

export function useEntryBillProductSearch(
  orgId: string | undefined,
  entryMode: "grid" | "inline",
  options?: {
    /** Sale Order (computer): one result per size group (Settings → size group search options). */
    splitBySizeGroup?: boolean;
    sizeGroups?: ReadonlyArray<SizeGroupDef>;
  },
) {
  const splitBySizeGroup = options?.splitBySizeGroup === true;
  const sizeGroupsRef = useRef<ReadonlyArray<SizeGroupDef>>([]);
  sizeGroupsRef.current = options?.sizeGroups ?? [];
  const [searchInput, setSearchInput] = useState("");
  const [barcodeInput, setBarcodeInput] = useState("");
  const [openProductSearch, setOpenProductSearch] = useState(false);
  const [popoverSearchResults, setPopoverSearchResults] = useState<SaleOrderVariantSearchResult[]>([]);
  const [productSearchGroups, setProductSearchGroups] = useState<SaleOrderProductSearchGroup[]>([]);
  const [isProductSearching, setIsProductSearching] = useState(false);
  const [displayLimit, setDisplayLimit] = useState(100);

  useEffect(() => {
    setDisplayLimit(100);
  }, [searchInput]);

  useEffect(() => {
    if (!searchInput || searchInput.length < 1 || !orgId) {
      setPopoverSearchResults([]);
      setProductSearchGroups([]);
      setIsProductSearching(false);
      return;
    }

    setIsProductSearching(true);
    const query = searchInput;
    // A slower earlier search must not overwrite the results of the text typed since.
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const results = await searchSaleOrderVariants(orgId, query);
        if (stale) return;
        setPopoverSearchResults(results);
        const grouped = groupVariantsByProductFamily(results, query);
        let enriched = await enrichSaleOrderSearchGroups(orgId, grouped, query);
        if (stale) return;
        if (splitBySizeGroup && sizeGroupsRef.current.length > 0) {
          enriched = await splitSaleOrderSearchGroupsBySizeGroup(orgId, enriched, sizeGroupsRef.current);
          if (stale) return;
        }
        setProductSearchGroups(
          [...enriched].sort((a, b) => {
            const scoreA = scoreProductSearchMatch(
              { product_name: a.productName, brand: a.brand, style: a.style, category: a.category },
              query,
            );
            const scoreB = scoreProductSearchMatch(
              { product_name: b.productName, brand: b.brand, style: b.style, category: b.category },
              query,
            );
            return scoreB - scoreA;
          }),
        );
      } catch (error) {
        if (stale) return;
        console.error("Product search error:", error);
        setPopoverSearchResults([]);
        setProductSearchGroups([]);
      } finally {
        if (!stale) setIsProductSearching(false);
      }
    }, PRODUCT_SEARCH_DEBOUNCE_MS);

    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [searchInput, orgId, splitBySizeGroup]);

  const displaySearchCount =
    entryMode === "grid" ? productSearchGroups.length : popoverSearchResults.length;

  const resolveSearchSelection = (
    result: SaleOrderVariantSearchResult,
    query: string,
    handlers: {
      onOpenSizeGrid: (productIds: string[], salePrice?: number, sizeGroupId?: string | null) => void;
      onAddVariant: (result: SaleOrderVariantSearchResult, options?: { skipSizeGrid?: boolean }) => void;
    },
  ) => {
    const trimmedQuery = query.trim();
    const isBarcodeMatch =
      Boolean(result.barcode) &&
      trimmedQuery.length > 0 &&
      result.barcode.toLowerCase() === trimmedQuery.toLowerCase();

    if (entryMode === "grid" && !isBarcodeMatch) {
      const sameKey = (g: SaleOrderProductSearchGroup) =>
        buildSaleOrderProductGroupKey(g.representative, trimmedQuery) ===
        buildSaleOrderProductGroupKey(result, trimmedQuery);
      const group =
        // Split by size group: the result of this row's own size group first.
        productSearchGroups.find((g) => sameKey(g) && g.variants.some((v) => v.id === result.id)) ??
        productSearchGroups.find(sameKey) ??
        productSearchGroups.find((g) => g.productIds.includes(result.product_id));
      if (group) {
        handlers.onOpenSizeGrid(group.productIds, group.representative.sale_price, group.sizeGroupId);
      } else {
        handlers.onOpenSizeGrid([result.product_id], result.sale_price);
      }
      return;
    }

    handlers.onAddVariant(result, { skipSizeGrid: isBarcodeMatch });
  };

  return {
    searchInput,
    setSearchInput,
    barcodeInput,
    setBarcodeInput,
    openProductSearch,
    setOpenProductSearch,
    popoverSearchResults,
    productSearchGroups,
    isProductSearching,
    displayLimit,
    setDisplayLimit,
    displaySearchCount,
    resolveSearchSelection,
  };
}
