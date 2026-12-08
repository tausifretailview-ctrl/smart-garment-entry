import { supabase } from "@/integrations/supabase/client";
import { fetchInIdBatches, ID_BATCH_SIZE } from "@/lib/data/fetchInIdBatches";
import { compareSizes } from "@/utils/sizeSort";
import { insertSizeGroup, updateSizeGroup } from "@/lib/data/sizeGroups";

export interface SizeGroupLite {
  id: string;
  group_name: string;
  sizes: string[];
}

export function normalizeSizeGroupName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

/** Another group in the same org with the same name (case/space-insensitive), if any. */
export function findDuplicateSizeGroup<T extends { id: string; group_name: string }>(
  groups: T[],
  name: string,
  excludeId?: string | null,
): T | undefined {
  const key = normalizeSizeGroupName(name).toLowerCase();
  if (!key) return undefined;
  return groups.find(
    (g) => g.id !== excludeId && normalizeSizeGroupName(g.group_name).toLowerCase() === key,
  );
}

/** Sizes in `from` that the `to` group does not have (case-insensitive). */
export function sizesMissingFromTarget(from: string[], to: string[]): string[] {
  const target = new Set(to.map((s) => s.trim().toLowerCase()));
  return from.filter((s) => !target.has(s.trim().toLowerCase()));
}

/** Turn Postgres constraint errors into a message a shop user can act on. */
export function friendlySizeGroupError(error: unknown, fallback: string): string {
  const e = error as { code?: string; message?: string } | null;
  const msg = e?.message || "";
  if (e?.code === "23505" || /size_groups_org_group_name_unique|duplicate key/i.test(msg)) {
    return "A size group with this name already exists. Please use a different name.";
  }
  if (e?.code === "23503" || /violates foreign key constraint/i.test(msg)) {
    return "This size group is still used by products. Move those products to another size group first.";
  }
  return msg || fallback;
}

/** Products (including deleted ones, which the database still links) that use this group. */
export async function countProductsUsingSizeGroup(
  organizationId: string,
  sizeGroupId: string,
): Promise<number> {
  const { count, error } = await supabase
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("size_group_id", sizeGroupId);
  if (error) throw error;
  return count ?? 0;
}

export async function moveProductsToSizeGroup(
  organizationId: string,
  fromSizeGroupId: string,
  toSizeGroupId: string,
): Promise<void> {
  const { error } = await supabase
    .from("products")
    .update({ size_group_id: toSizeGroupId })
    .eq("organization_id", organizationId)
    .eq("size_group_id", fromSizeGroupId);
  if (error) throw error;
}

export async function deleteSizeGroup(sizeGroupId: string): Promise<void> {
  const { error } = await supabase.from("size_groups").delete().eq("id", sizeGroupId);
  if (error) throw error;
}

/**
 * Product Master → selected products → "Change size group" (Dec 2026). A footwear shop saves an
 * article once per price lot (KD-7 sizes 5–11 at ₹190, sizes 11–13, 1 at ₹220); naming each lot's
 * size group (Kids / Boys / Gents) labels its section in the Field Sales size sheet and orders its
 * sizes. `sizeGroupId` null takes the group off. Returns how many products changed.
 */
export async function setProductsSizeGroup(
  organizationId: string,
  productIds: string[],
  sizeGroupId: string | null,
): Promise<number> {
  const ids = [...new Set(productIds.filter(Boolean))];
  let updated = 0;
  for (let i = 0; i < ids.length; i += ID_BATCH_SIZE) {
    const batch = ids.slice(i, i + ID_BATCH_SIZE);
    const { data, error } = await supabase
      .from("products")
      .update({ size_group_id: sizeGroupId })
      .eq("organization_id", organizationId)
      .in("id", batch)
      .is("deleted_at", null)
      .select("id");
    if (error) throw error;
    updated += data?.length ?? 0;
  }
  return updated;
}

/** Each product's sizes (active sizes / barcodes), by product id. */
export async function fetchProductSizes(
  organizationId: string,
  productIds: string[],
): Promise<Map<string, string[]>> {
  const rows = await fetchInIdBatches<{ product_id: string; size: string | null }>(productIds, (batch) =>
    supabase
      .from("product_variants")
      .select("product_id, size")
      .eq("organization_id", organizationId)
      .in("product_id", batch)
      .eq("active", true)
      .is("deleted_at", null)
      .order("id") as never,
  );
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const size = String(r.size ?? "").trim();
    if (!size) continue;
    const list = out.get(r.product_id) || [];
    if (!list.some((s) => s.toLowerCase() === size.toLowerCase())) list.push(size);
    out.set(r.product_id, list);
  }
  return out;
}

/** Every size of the products once, in size order: the sizes of a new group made from them. */
export function sizesForNewGroup(sizesByProduct: ReadonlyMap<string, readonly string[]>): string[] {
  const seen = new Map<string, string>();
  for (const list of sizesByProduct.values()) {
    for (const s of list) if (!seen.has(s.toLowerCase())) seen.set(s.toLowerCase(), s);
  }
  return [...seen.values()].sort(compareSizes);
}

/** Products with sizes the group does not have: product id → those sizes. */
export function sizesOutsideGroup(
  sizesByProduct: ReadonlyMap<string, readonly string[]>,
  groupSizes: readonly string[],
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [id, list] of sizesByProduct) {
    const missing = sizesMissingFromTarget([...list], [...groupSizes]);
    if (missing.length) out.set(id, missing);
  }
  return out;
}

/** A new size group (name + sizes in order). Returns its id. */
export async function createSizeGroup(
  organizationId: string,
  name: string,
  sizes: string[],
): Promise<string> {
  return (await insertSizeGroup(organizationId, normalizeSizeGroupName(name), sizes)).id;
}

/** Same sizes, ignoring order, case and spaces ("11S, 12S" and "12s,11S"). */
export function sameSizeSet(a: readonly string[], b: readonly string[]): boolean {
  const norm = (list: readonly string[]) =>
    [...new Set(list.map((s) => s.trim().toLowerCase()).filter(Boolean))].sort().join("|");
  return norm(a) === norm(b);
}

/**
 * Sizes of the kept group after a merge: its own sizes in their order, then each size only the
 * merged groups have, in the order they come (case-insensitive, once each).
 */
export function mergedSizeGroupSizes(keep: readonly string[], others: readonly (readonly string[])[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of [keep, ...others].flat()) {
    const size = String(s ?? "").trim();
    const key = size.toLowerCase();
    if (!size || seen.has(key)) continue;
    seen.add(key);
    out.push(size);
  }
  return out;
}

/** "Free Size" is made again by Settings when missing, so it is never merged away. */
export function isFreeSizeGroup(group: Pick<SizeGroupLite, "group_name">): boolean {
  return normalizeSizeGroupName(group.group_name).toLowerCase() === "free size";
}

/**
 * Settings → Product → "Merge size groups" (Dec 2026, KS Footwear: "11S-1S" and "11S,TO 1S" made
 * twice by mistake). The kept group takes the sizes (`sizes`, when given), every product of the
 * merged groups moves to it, then the merged groups are deleted. Each step can be run again, so a
 * failure part-way is finished by merging again.
 */
export async function mergeSizeGroups(
  organizationId: string,
  keepId: string,
  mergeIds: readonly string[],
  sizes: string[] | null,
): Promise<void> {
  const ids = [...new Set(mergeIds.filter((id) => id && id !== keepId))];
  if (sizes) {
    const { error } = await updateSizeGroup(organizationId, keepId, { sizes });
    if (error) throw error;
  }
  for (const id of ids) {
    await moveProductsToSizeGroup(organizationId, id, keepId);
    await deleteSizeGroup(id);
  }
}
