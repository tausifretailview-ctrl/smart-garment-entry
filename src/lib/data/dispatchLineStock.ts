import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { dispatchSizeGroupKey, type DispatchLine } from "@/lib/dispatchApp";
import { articleCodeKey } from "@/utils/sizeWiseStockLookup";
import { sizeMatrixKey } from "@/utils/sizeSort";

/**
 * Brand, size group and stock of an order's lines, for the Dispatch app's items check.
 *
 * Each MRP of an article is its own product, so the item on the order line holds only a part of
 * the stock (DEEJAY, 29 Dec 2026: HASLEY ADV L.GREY/D.TEAL size 9 showed 3, the MRP 1499 lot had
 * 29 more). The stock here is the article's, colour's and size's total over every MRP, the same
 * article match as the Sale Order pick list, kept within one size group.
 */

type Db = {
  from: (table: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

export type DispatchStockProduct = { id: string; product_name: string | null; brand: string | null; size_group_id: string | null };
export type DispatchStockVariant = { id: string; product_id: string; color: string | null; size: string | null; stock_qty: number | null };
export type DispatchSizeGroupRow = { id: string; group_name: string };

const PRODUCT_COLS = "id, product_name, brand, size_group_id";
const VARIANT_COLS = "id, product_id, color, size, stock_qty";
const upper = (v: unknown) => String(v ?? "").trim().toUpperCase();
const familyOf = (p: Pick<DispatchStockProduct, "product_name" | "brand">) => `${articleCodeKey(p.product_name)}|${upper(p.brand)}`;

/** Lines with brand, size group and all-MRP stock filled in from the rows read. Pure. */
export function mergeDispatchLineStock(
  lines: readonly DispatchLine[],
  products: readonly DispatchStockProduct[],
  variants: readonly DispatchStockVariant[],
  sizeGroups: readonly DispatchSizeGroupRow[],
): DispatchLine[] {
  const productById = new Map(products.map((p) => [p.id, p]));
  const variantById = new Map(variants.map((v) => [v.id, v]));
  const groupName = new Map(sizeGroups.map((g) => [g.id, String(g.group_name ?? "").trim()]));
  const nameOf = (p: DispatchStockProduct) => (p.size_group_id && groupName.get(p.size_group_id)) || "";

  // Size groups each article has a size in: an MRP lot saved without a size group belongs to the
  // article's group for that size, when there is only one.
  const groupsOfSize = new Map<string, Map<string, string>>();
  for (const v of variantById.values()) {
    const p = productById.get(v.product_id);
    const name = p ? nameOf(p) : "";
    if (!p || !name) continue;
    const k = `${familyOf(p)}|${sizeMatrixKey(v.size)}`;
    if (!groupsOfSize.has(k)) groupsOfSize.set(k, new Map());
    const names = groupsOfSize.get(k)!;
    if (!names.has(dispatchSizeGroupKey(name))) names.set(dispatchSizeGroupKey(name), name);
  }
  const sizeGroupOf = (p: DispatchStockProduct, size: string | null) => {
    const own = nameOf(p);
    if (own) return own;
    const names = groupsOfSize.get(`${familyOf(p)}|${sizeMatrixKey(size)}`);
    return names?.size === 1 ? [...names.values()][0] : "";
  };
  const stockKey = (p: DispatchStockProduct, color: string | null, size: string | null) =>
    `${familyOf(p)}|${dispatchSizeGroupKey(sizeGroupOf(p, size))}|${upper(color)}|${sizeMatrixKey(size)}`;

  const stock = new Map<string, number>();
  for (const v of variantById.values()) {
    const p = productById.get(v.product_id);
    if (!p) continue;
    const k = stockKey(p, v.color, v.size);
    stock.set(k, (stock.get(k) ?? 0) + (Number(v.stock_qty) || 0));
  }

  return lines.map((l) => {
    const v = l.variant_id ? variantById.get(l.variant_id) : undefined;
    const p = productById.get(v?.product_id ?? l.product_id ?? "");
    if (!p) return l;
    const size = v?.size ?? l.size;
    return {
      ...l,
      brand: String(p.brand ?? "").trim() || l.brand,
      sizeGroup: sizeGroupOf(p, size),
      stock: stock.get(stockKey(p, v?.color ?? l.color, size)) ?? l.stock,
    };
  });
}

/**
 * Reads what mergeDispatchLineStock needs. A failed read leaves out what it would have added
 * (stock, or the other MRPs), so the items check always opens.
 */
export async function addDispatchLineStock(
  db: Db,
  orgId: string,
  lines: readonly DispatchLine[],
  readSizeGroups: () => Promise<readonly DispatchSizeGroupRow[]>,
): Promise<DispatchLine[]> {
  const ids = (list: Array<string | null>) => [...new Set(list.filter((x): x is string => !!x))];
  const lost = (what: string) => (e: unknown) => {
    console.warn(`Dispatch app: could not read ${what}`, e);
    return [];
  };
  const [own, ownVariants, sizeGroups] = await Promise.all([
    fetchInIdBatches<DispatchStockProduct>(ids(lines.map((l) => l.product_id)), (batch) =>
      db.from("products").select(PRODUCT_COLS).in("id", batch).order("id"),
    ).catch(lost("products")),
    fetchInIdBatches<DispatchStockVariant>(ids(lines.map((l) => l.variant_id)), (batch) =>
      db.from("product_variants").select(VARIANT_COLS).in("id", batch).order("id"),
    ).catch(lost("item stock")),
    readSizeGroups().catch(lost("size groups")),
  ]);

  // The same articles' other products (one per MRP), then every size of them.
  const families = new Set(own.map(familyOf));
  const codes = [...new Set(own.map((p) => articleCodeKey(p.product_name)).filter(Boolean))];
  const siblings: DispatchStockProduct[] = [];
  const all: DispatchStockVariant[] = [];
  try {
    // Codes in batches, so a long order does not make one over-long request address.
    for (let i = 0; i < codes.length; i += 40) {
      const filter = codes.slice(i, i + 40).map((c) => `product_name.ilike.${pgFilterValue(`${c}%`)}`).join(",");
      const rows = await fetchAllRows<DispatchStockProduct>(() =>
        db.from("products").select(PRODUCT_COLS).eq("organization_id", orgId).is("deleted_at", null).or(filter).order("id"),
      );
      siblings.push(...rows.filter((p) => families.has(familyOf(p))));
    }
    all.push(
      ...(await fetchInIdBatches<DispatchStockVariant>(ids([...own, ...siblings].map((p) => p.id)), (batch) =>
        db
          .from("product_variants")
          .select(VARIANT_COLS)
          .eq("organization_id", orgId)
          .in("product_id", batch)
          .is("deleted_at", null)
          .eq("active", true)
          .order("id"),
      )),
    );
  } catch (e) {
    lost("the other MRPs' stock")(e);
  }
  return mergeDispatchLineStock(lines, [...own, ...siblings], [...ownVariants, ...all], sizeGroups);
}
