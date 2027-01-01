import { useQuery, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { STALE_SETTINGS } from "@/lib/queryStaleTimes";
import type { Tables } from "@/integrations/supabase/types";

/**
 * Size groups (Plan Phase 4, D6): one cached list per shop for every screen. Product entry,
 * purchase search, sales invoice, size stock, the invoice print and Settings all read this
 * list; every create / rename / delete refreshes it, so a new group shows up everywhere.
 */
export type SizeGroupRow = Tables<"size_groups">;

export const sizeGroupsQueryKey = (orgId: string | undefined) => ["size-groups", orgId] as const;

/** All the shop's size groups, A→Z by name. Throws on a failed read. */
export async function fetchSizeGroupRows(orgId: string | undefined): Promise<SizeGroupRow[]> {
  if (!orgId) return [];
  const { data, error } = await supabase
    .from("size_groups")
    .select("*")
    .eq("organization_id", orgId)
    .order("group_name");
  if (error) throw error;
  return data || [];
}

export function useSizeGroups(orgId?: string) {
  const { currentOrganization } = useOrganization();
  const id = orgId ?? currentOrganization?.id;
  return useQuery({
    queryKey: sizeGroupsQueryKey(id),
    queryFn: () => fetchSizeGroupRows(id),
    staleTime: STALE_SETTINGS,
    refetchOnWindowFocus: false,
    enabled: !!id,
  });
}

/** The list for code outside render: from the cache when fresh, else read once and cached. */
export function getSizeGroups(queryClient: QueryClient, orgId: string): Promise<SizeGroupRow[]> {
  return queryClient.fetchQuery({
    queryKey: sizeGroupsQueryKey(orgId),
    queryFn: () => fetchSizeGroupRows(orgId),
    staleTime: STALE_SETTINGS,
  });
}

/** Add a size group (name + sizes in order) and return the saved row. Refresh the cache after. */
export async function insertSizeGroup(orgId: string, groupName: string, sizes: string[]): Promise<SizeGroupRow> {
  const { data, error } = await supabase
    .from("size_groups")
    .insert({ organization_id: orgId, group_name: groupName, sizes })
    .select()
    .single();
  if (error) throw error;
  return data;
}

/**
 * Rename a group or change its sizes (Settings edit, Merge size groups) or its parts (Split, SQL 246). Resolves to the
 * `{ error }` result so callers can wrap it in `withJwtRetry`. Refresh the cache after.
 */
export function updateSizeGroup(
  orgId: string,
  groupId: string,
  patch: { group_name?: string; sizes?: string[]; parts?: { name: string; sizes: string[] }[] | null },
) {
  return supabase.from("size_groups").update(patch).eq("organization_id", orgId).eq("id", groupId);
}

/** Call after creating, renaming or deleting a size group. */
export function refreshSizeGroupsCache(queryClient: QueryClient, orgId: string | undefined) {
  if (!orgId) return Promise.resolve();
  return queryClient.invalidateQueries({ queryKey: sizeGroupsQueryKey(orgId) });
}

/** A list read this recently is trusted when an id is missing from it. */
export const MISSING_ID_REREAD_AFTER_MS = 30_000;

/**
 * The groups with these ids, by id. Served from the cached list; if any id is not in it
 * (made in another tab or by another user since) and the list is older than 30 s, it is
 * re-read once.
 */
export async function getSizeGroupsByIds(
  queryClient: QueryClient,
  orgId: string,
  ids: readonly string[],
): Promise<Map<string, SizeGroupRow>> {
  const wanted = [...new Set(ids.filter(Boolean))];
  const byId = (rows: SizeGroupRow[]) => new Map(rows.map((g) => [g.id, g]));
  if (wanted.length === 0) return new Map();
  let map = byId(await getSizeGroups(queryClient, orgId));
  // Re-read only if the list is not fresh: a product that points at a deleted group would
  // otherwise re-read the whole list on every product search.
  const listAge = Date.now() - (queryClient.getQueryState(sizeGroupsQueryKey(orgId))?.dataUpdatedAt ?? 0);
  if (wanted.some((id) => !map.has(id)) && listAge > MISSING_ID_REREAD_AFTER_MS) {
    await refreshSizeGroupsCache(queryClient, orgId);
    map = byId(await getSizeGroups(queryClient, orgId));
  }
  return new Map(wanted.filter((id) => map.has(id)).map((id) => [id, map.get(id)!]));
}


/** getSizeGroups in the `{ data, error }` shape of a Supabase read, for older call sites. */
export function readSizeGroups(
  queryClient: QueryClient,
  orgId: string,
): Promise<{ data: SizeGroupRow[] | null; error: { message: string } | null }> {
  return getSizeGroups(queryClient, orgId).then(
    (data) => ({ data, error: null }),
    (error: unknown) => ({
      data: null,
      error: error instanceof Error ? error : { ...(error as object), message: String((error as { message?: unknown })?.message ?? error) },
    }),
  );
}
