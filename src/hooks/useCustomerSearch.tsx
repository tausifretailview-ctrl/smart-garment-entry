import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { useMemo, useCallback, useState, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { reusePickerSnapshots } from "@/utils/customerSnapshotReuse";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { STALE_LIVE } from "@/lib/queryStaleTimes";
import { fetchAllCustomers } from "@/utils/fetchAllRows";
import {
  fetchCustomerFinancialSnapshotMap,
  type CustomerFinancialSnapshot,
} from "@/utils/customerFinancialSnapshot";

interface Customer {
  id: string;
  customer_name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  gst_number: string | null;
  opening_balance: number | null;
  discount_percent: number | null;
  organization_id: string | null;
}

interface UseCustomerSearchOptions {
  enabled?: boolean;
}

// F4 (Phase C, batch 1): narrow SELECT list — was SELECT * (22 cols) firing
// ~14.5k times/day. These are the only columns any consumer of useCustomerSearch
// reads (matches Customer interface + fields used by POS/SalesInvoice for
// portal & points display).
const CUSTOMER_SEARCH_COLUMNS =
  "id, customer_name, phone, email, address, gst_number, opening_balance, discount_percent, transport_details, points_balance, portal_enabled, portal_price_type, organization_id, created_at";

/** First page size for POS/Sales customer picker (range 0..PAGE; +1 row detects hasMore). */
const CUSTOMER_SEARCH_PAGE_SIZE = 200;

/** Terms whose characters can change how PostgREST parses the .or() filter. */
const hasOrFilterSpecialChars = (term: string) => /[\\,()"]/.test(term);

/**
 * Reliable customer search hook with server-side search
 * Handles 2000+ customers efficiently by searching on the server
 */
export const useCustomerSearch = (searchTerm: string = "", options: UseCustomerSearchOptions = {}) => {
  const { currentOrganization } = useOrganization();
  
  // Debounce search term to avoid too many API calls
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState(searchTerm);
  
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 300); // 300ms debounce
    
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Normalize phone numbers for search
  const normalizePhone = useCallback((phone: string) => {
    return phone.replace(/\D/g, '');
  }, []);

  // Sanitize search term for PostgREST filter syntax
  const sanitizeForPostgREST = useCallback((term: string) => {
    // Escape characters that are special in PostgREST .or() filter syntax
    // Commas separate filters, parentheses group them, backslashes escape
    return term.replace(/[\\,()]/g, '\\$&');
  }, []);

  // Server-side search query - fetches matching customers from database
  const {
    data: customers = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["customers-search", currentOrganization?.id, debouncedSearchTerm],
    queryFn: async () => {
      if (!currentOrganization?.id) return [];
      
      const term = debouncedSearchTerm.trim();
      const normalizedPhone = normalizePhone(term);
      
      let query = supabase
        .from("customers")
        .select(CUSTOMER_SEARCH_COLUMNS)
        .eq("organization_id", currentOrganization.id)
        .is("deleted_at", null);
      
      // If search term exists, filter on server side
      if (term) {
        const safeTerm = sanitizeForPostgREST(term);
        
        // Build OR filter for name, phone, and email
        const filters: string[] = [];
        
        // Name search (case insensitive)
        filters.push(`customer_name.ilike.${pgFilterValue(`%${safeTerm}%`)}`);
        
        // Phone search - search both raw and normalized
        filters.push(`phone.ilike.${pgFilterValue(`%${safeTerm}%`)}`);
        if (normalizedPhone && normalizedPhone !== term) {
          filters.push(`phone.ilike.${pgFilterValue(`%${normalizedPhone}%`)}`);
        }
        
        // Email search
        filters.push(`email.ilike.${pgFilterValue(`%${safeTerm}%`)}`);
        
        query = query.or(filters.join(','));
      }
      
      // Range page (200) + 1 sentinel row for hasMore — never dump the full org list.
      const { data, error: queryError } = await query
        .order("customer_name")
        .order("id") // Secondary sort for deterministic pagination
        .range(0, CUSTOMER_SEARCH_PAGE_SIZE);
      
      if (queryError) {
        console.error("Customer fetch error:", queryError);
        
        // Fallback: if .or() filter broke, retry with simple name-only search
        if (term) {
          console.warn("Retrying with simple name search fallback");
          const { data: fallbackData, error: fallbackError } = await supabase
            .from("customers")
            .select(CUSTOMER_SEARCH_COLUMNS)
            .eq("organization_id", currentOrganization.id)
            .is("deleted_at", null)
            .ilike("customer_name", `%${term}%`)
            .order("customer_name")
            .order("id")
            .range(0, CUSTOMER_SEARCH_PAGE_SIZE);
          
          if (fallbackError) throw fallbackError;
          return (fallbackData || []) as Customer[];
        }
        throw queryError;
      }
      
      // .or() already holds the same name ilike, so a name-only retry finds more only
      // when the term has characters the .or() string treats specially. Skipping it
      // otherwise saves one request on every no-match search.
      if (term && (!data || data.length === 0) && hasOrFilterSpecialChars(term)) {
        const { data: fallbackData, error: fallbackError } = await supabase
          .from("customers")
          .select(CUSTOMER_SEARCH_COLUMNS)
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .ilike("customer_name", `%${term}%`)
          .order("customer_name")
          .order("id")
          .range(0, CUSTOMER_SEARCH_PAGE_SIZE);
        
        if (!fallbackError && fallbackData && fallbackData.length > 0) {
          return fallbackData as Customer[];
        }
      }
      
      return (data || []) as Customer[];
    },
    enabled: !!currentOrganization?.id && options.enabled !== false,
    staleTime: STALE_LIVE,
    gcTime: 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 3,
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 10000),
  });

  // Detect hasMore from the extra row, then trim to display page size
  const hasMore = customers.length > CUSTOMER_SEARCH_PAGE_SIZE;
  
  const filteredCustomers = useMemo(() => {
    return hasMore ? customers.slice(0, CUSTOMER_SEARCH_PAGE_SIZE) : customers;
  }, [customers, hasMore]);

  return {
    customers,
    filteredCustomers,
    searchTerm,
    isLoading,
    isError,
    error,
    refetch,
    totalCount: customers.length,
    hasMore,
  };
};

type UseCustomerBalancesOptions = {
  enabled?: boolean;
  /** When set, snapshot RPC runs only for visible/search customers (not the full org). */
  customerIds?: string[];
};

const VISIBLE_BALANCE_CUSTOMER_LIMIT = 20;

function stableIdKey(ids: string[]): string {
  return [...new Set(ids.filter(Boolean))].sort().join(",");
}

/**
 * Hook to get customer balances and advance amounts for dropdown display.
 * Pass `customerIds` from search results to avoid loading every customer on picker open.
 */
export const useCustomerBalances = (options?: UseCustomerBalancesOptions) => {
  const { currentOrganization } = useOrganization();
  const queryEnabled = options?.enabled ?? true;
  const scopedIds = options?.customerIds;
  const visibleIds = useMemo(() => {
    if (!scopedIds || scopedIds.length === 0) return undefined;
    return [...new Set(scopedIds.filter(Boolean))].slice(0, VISIBLE_BALANCE_CUSTOMER_LIMIT);
  }, [scopedIds]);
  const scopedKey = useMemo(
    () => (visibleIds && visibleIds.length > 0 ? stableIdKey(visibleIds) : "all"),
    [visibleIds],
  );
  const visibleIdsRef = useRef(visibleIds);
  visibleIdsRef.current = visibleIds;
  const queryClient = useQueryClient();

  const {
    data: snapshotByCustomerId = {},
    isLoading: balancesLoading,
    isFetching: balancesFetching,
  } = useQuery({
    queryKey: ["customer-balances-search", currentOrganization?.id, scopedKey],
    queryFn: async () => {
      if (!currentOrganization?.id) return {} as Record<string, CustomerFinancialSnapshot>;

      const ids =
        visibleIdsRef.current && visibleIdsRef.current.length > 0
          ? [...visibleIdsRef.current]
          : (await fetchAllCustomers(currentOrganization.id))
              .map((c: { id: string }) => c.id)
              .filter(Boolean);

      if (ids.length === 0) return {};

      // Balances an earlier search fetched this minute (and no bill or payment invalidated since).
      const scoped = visibleIdsRef.current && visibleIdsRef.current.length > 0;
      const { reused, missing } = scoped
        ? reusePickerSnapshots(
            ids,
            queryClient
              .getQueryCache()
              .findAll({ queryKey: ["customer-balances-search", currentOrganization.id] })
              .map((q) => ({
                data: q.state.data as Record<string, CustomerFinancialSnapshot> | undefined,
                updatedAt: q.state.dataUpdatedAt,
                invalidated: q.state.isInvalidated,
              })),
            Date.now(),
          )
        : { reused: {} as Record<string, CustomerFinancialSnapshot>, missing: ids };

      const snapshotMap = missing.length
        ? await fetchCustomerFinancialSnapshotMap(currentOrganization.id, missing)
        : new Map<string, CustomerFinancialSnapshot>();
      const merged: Record<string, CustomerFinancialSnapshot> = {};
      for (const id of ids) {
        merged[id] = reused[id] ?? snapshotMap.get(id) ?? {
          outstandingDr: 0,
          advanceAvailable: 0,
          cnAvailableTotal: 0,
          cnPendingCount: 0,
          grossOutstandingDr: 0,
          netPosition: 0,
        };
      }
      return merged;
    },
    // A caller that scopes by ids but has none yet (search still loading, or no
    // matches) needs no balances. Without this the key fell back to "all": every
    // customer was paged in and balanced 10 at a time on each sale screen open.
    enabled:
      !!currentOrganization?.id &&
      queryEnabled &&
      (scopedIds === undefined || (visibleIds?.length ?? 0) > 0),
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  // Shop rule (Nov 2026): balance = bills still unpaid; unused advance is shown separately
  // (getCustomerAdvance), never subtracted from it.
  const getCustomerBalance = useCallback(
    (customer: Customer) => snapshotByCustomerId[customer.id]?.grossOutstandingDr ?? 0,
    [snapshotByCustomerId],
  );

  const getCustomerAdvance = useCallback(
    (customerId: string) => snapshotByCustomerId[customerId]?.advanceAvailable ?? 0,
    [snapshotByCustomerId],
  );

  const getCustomerCreditNote = useCallback(
    (customerId: string) => snapshotByCustomerId[customerId]?.cnAvailableTotal ?? 0,
    [snapshotByCustomerId],
  );

  const getCustomerSnapshot = useCallback(
    (customerId: string) => snapshotByCustomerId[customerId],
    [snapshotByCustomerId],
  );

  return {
    customerBalances: snapshotByCustomerId,
    balancesLoading,
    balancesFetching,
    getCustomerBalance,
    getCustomerAdvance,
    getCustomerCreditNote,
    getCustomerSnapshot,
  };
};
