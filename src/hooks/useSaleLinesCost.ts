import { useMemo, useRef } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchSaleLinesCost, type SaleLineCostInfo } from "@/lib/saleLineLandingCost";

const EMPTY: Readonly<Record<string, SaleLineCostInfo>> = Object.freeze({});

/**
 * Purchase cost with GST of every barcode on the Sale Bill, for the Margin column. Read only while
 * that column is on (organizationId null = off or not allowed). Costs already read are kept, so
 * scanning another line reads only the new barcode, not the whole bill again.
 */
export function useSaleLinesCost(
  organizationId: string | null,
  variantIds: readonly string[],
): { costs: Readonly<Record<string, SaleLineCostInfo>>; loading: boolean } {
  const known = useRef<{ org: string | null; map: Map<string, SaleLineCostInfo> }>({ org: null, map: new Map() });
  if (known.current.org !== organizationId) known.current = { org: organizationId, map: new Map() };

  const ids = useMemo(() => [...new Set(variantIds.filter(Boolean))].sort(), [variantIds]);
  const key = ids.join(",");

  const { data, isFetching } = useQuery({
    queryKey: ["sale-lines-cost", organizationId, key],
    enabled: !!organizationId && ids.length > 0,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const org = organizationId as string;
      const cache = known.current.map;
      const missing = ids.filter((id) => !cache.has(id));
      if (missing.length) {
        const got = await fetchSaleLinesCost(org, missing);
        for (const id of missing) cache.set(id, got[id] ?? { source: "none" });
      }
      const out: Record<string, SaleLineCostInfo> = {};
      for (const id of ids) {
        const c = cache.get(id);
        if (c) out[id] = c;
      }
      return out;
    },
  });

  return { costs: organizationId && data ? data : EMPTY, loading: !!organizationId && isFetching };
}
