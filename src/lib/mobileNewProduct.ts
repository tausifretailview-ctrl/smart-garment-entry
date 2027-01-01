/**
 * Phone purchase entry: add a new product (or buy an article again) with colours × sizes.
 *
 * Stock In plan, Phase 1 (1 Jan 2027): staff add new products and the purchase bill on the
 * phone, then print the barcodes on the computer (Purchase Bills → Print Barcodes). The phone
 * saves the product master and its sizes first (0 stock, like desktop Purchase → Add New
 * Product), then puts the sizes with a qty on the bill; the bill save adds the stock.
 *
 * Rules kept from the desktop Add New Product (src/components/ProductEntryDialog.tsx):
 * - The typed name snaps to an existing product's spelling (findProductNameMatch).
 * - Same name + brand + style already in the shop → that product is used, never a second one.
 * - A size / colour the product already has keeps its barcode; only new ones get a barcode.
 * - New barcodes come from the shop's series in one request; Common barcode series shops give
 *   the product name's group barcode first (SQL 176). Scanned barcodes are saved "external".
 * - No-barcode shops (wholesale) save rows with barcode_source "none".
 */
import { supabase } from "@/integrations/supabase/client";
import { cleanProductName } from "@/utils/productNameMerge";
import { canonicalizeProductBrand } from "@/utils/productBrandUtils";
import {
  filterSameProductIdentity,
  findProductNameMatch,
  findSameNameProductsInOrg,
  pickPreferredSameNameProduct,
} from "@/utils/productNameDedupe";
import { generateNextBarcodes } from "@/lib/data/barcodeSeries";
import {
  fetchGroupBarcodeForProductName,
  fillBlankBarcodesWithGroupBarcode,
  type OrgGroupBarcodesDb,
} from "@/lib/data/orgGroupBarcodes";
import { ensureFreshGeneratedBarcodes } from "@/utils/barcodeCollisionGuard";
import { findBarcodeConflictsInOrg } from "@/utils/barcodeValidation";
import { insertProductsPreferringPurchaseFlag } from "@/utils/productCreatedInPurchaseColumn";
import { NO_BARCODE_SOURCE, type BarcodeMode } from "@/lib/noBarcodeMode";

/** Size of a product without a size group (same as desktop). */
export const NO_SIZE = "None";

export type ExistingVariant = {
  id: string;
  color: string | null;
  size: string | null;
  barcode: string | null;
  stock_qty: number | null;
  pur_price?: number | string | null;
  sale_price?: number | string | null;
  mrp?: number | string | null;
};

/** One colour + size box of the qty grid. */
export type GridCell = {
  color: string;
  size: string;
  qty: number;
  /** Barcode typed / scanned for a new size (scan mode, or a company barcode). */
  barcode: string;
  /** Size the product already has (buy again). */
  variantId: string | null;
  existingBarcode: string;
  stock: number;
};

export const cellKey = (color: string, size: string) => `${norm(color)}\u0000${norm(size)}`;

function norm(v: string | null | undefined): string {
  return String(v ?? "").trim().toUpperCase();
}

/** Sizes in the order of the picked size groups, each once. */
export function sizesOfGroups(groups: Array<{ sizes: unknown }>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const g of groups) {
    const list = Array.isArray(g.sizes)
      ? g.sizes
      : typeof g.sizes === "string"
        ? g.sizes.split(",")
        : [];
    for (const raw of list) {
      const s = String(raw ?? "").trim();
      if (!s || seen.has(norm(s))) continue;
      seen.add(norm(s));
      out.push(s);
    }
  }
  return out;
}

/**
 * The grid for the picked colours × sizes. Qty and typed barcodes already in `prev` are kept
 * when a colour or size is added or removed; sizes the product already has are marked with
 * their barcode and stock.
 */
export function buildGridCells(
  colors: string[],
  sizes: string[],
  existing: ExistingVariant[],
  prev: GridCell[] = [],
): GridCell[] {
  const colorList = colors.length ? colors : [""];
  const sizeList = sizes.length ? sizes : [NO_SIZE];
  const prevByKey = new Map(prev.map((c) => [cellKey(c.color, c.size), c]));
  const existingByKey = new Map<string, ExistingVariant>();
  for (const v of existing) {
    const key = cellKey(v.color || "", v.size || NO_SIZE);
    // Several price lots of one size: keep the one with most stock (its barcode is on the goods).
    const had = existingByKey.get(key);
    if (!had || (Number(v.stock_qty) || 0) > (Number(had.stock_qty) || 0)) existingByKey.set(key, v);
  }
  const cells: GridCell[] = [];
  for (const color of colorList) {
    for (const size of sizeList) {
      const key = cellKey(color, size);
      const old = prevByKey.get(key);
      const ex = existingByKey.get(key);
      cells.push({
        color,
        size,
        qty: old?.qty ?? 0,
        barcode: old?.barcode ?? "",
        variantId: ex?.id ?? null,
        existingBarcode: (ex?.barcode || "").trim(),
        stock: Number(ex?.stock_qty) || 0,
      });
    }
  }
  return cells;
}

/** Copy one colour's qty to every other colour (wholesale sets: same size ratio per colour). */
export function copyColourQtyToAll(cells: GridCell[], fromColor: string): GridCell[] {
  const bySize = new Map<string, number>();
  for (const c of cells) if (norm(c.color) === norm(fromColor)) bySize.set(norm(c.size), c.qty);
  return cells.map((c) => (bySize.has(norm(c.size)) ? { ...c, qty: bySize.get(norm(c.size)) ?? c.qty } : c));
}

export type NewProductForm = {
  productName: string;
  brand: string;
  category: string;
  style: string;
  hsnCode: string;
  gstPercent: number;
  purPrice: number;
  salePrice: number;
  mrp: number | null;
  uom: string;
  sizeGroupId: string | null;
};

/** What is wrong with the form, or null. */
export function validateNewProduct(form: NewProductForm, cells: GridCell[], barcodeMode: BarcodeMode): string | null {
  if (!cleanProductName(form.productName)) return "Enter the product name";
  if (!(form.purPrice >= 0)) return "Enter the purchase rate";
  if (!(form.salePrice > 0)) return "Enter the sale price";
  if (form.mrp != null && form.mrp > 0 && form.mrp < form.salePrice) return "MRP is less than the sale price";
  const withQty = cells.filter((c) => c.qty > 0);
  if (withQty.length === 0) return "Type a qty for at least one size";
  if (barcodeMode === "scan") {
    const missing = withQty.find((c) => !c.variantId && !c.barcode.trim());
    if (missing) return `Scan the barcode for ${describeCell(missing)}`;
  }
  const typed = withQty.map((c) => c.barcode.trim()).filter(Boolean);
  if (new Set(typed).size !== typed.length) return "The same barcode is typed on two sizes";
  return null;
}

export function describeCell(c: Pick<GridCell, "color" | "size">): string {
  const parts = [c.color, c.size && c.size !== NO_SIZE ? `size ${c.size}` : ""].filter(Boolean);
  return parts.join(" ") || "this item";
}

/** A size saved on the product, ready to go on the bill. */
export type SavedSize = {
  productId: string;
  productName: string;
  variantId: string;
  color: string;
  size: string;
  barcode: string;
  qty: number;
};

type SaveArgs = {
  organizationId: string;
  form: NewProductForm;
  cells: GridCell[];
  barcodeMode: BarcodeMode;
  /** Product picked from "buy again"; otherwise found by name or created. */
  productId: string | null;
};

/**
 * Save the product (or reuse the same-name one) and every new size with a qty.
 * Returns the sizes to put on the bill; nothing goes on the bill if this throws.
 */
export async function saveMobileNewProduct({
  organizationId,
  form,
  cells,
  barcodeMode,
  productId: pickedId,
}: SaveArgs): Promise<SavedSize[]> {
  let productName = cleanProductName(form.productName);
  const brand = canonicalizeProductBrand(form.brand) || null;
  const withQty = cells.filter((c) => c.qty > 0);

  let productId = pickedId;
  if (!productId) {
    const nameMatch = await findProductNameMatch(organizationId, productName);
    if (nameMatch?.product_name) productName = nameMatch.product_name;
    const sameName = await findSameNameProductsInOrg(organizationId, productName, form.category || null);
    const sameItem = filterSameProductIdentity(sameName, { brand, style: form.style || null });
    productId = pickPreferredSameNameProduct(sameItem);
  }

  // Sizes the product has now (the picked article may have changed since the grid was drawn).
  const existing: ExistingVariant[] = productId ? await fetchProductVariants(organizationId, productId) : [];
  const existingByKey = new Map<string, ExistingVariant>();
  for (const v of existing) {
    const key = cellKey(v.color || "", v.size || NO_SIZE);
    const had = existingByKey.get(key);
    if (!had || (Number(v.stock_qty) || 0) > (Number(had.stock_qty) || 0)) existingByKey.set(key, v);
  }

  const reuse: SavedSize[] = [];
  const toCreate: Array<{ cell: GridCell; barcode: string; source: string }> = [];
  for (const cell of withQty) {
    const ex = existingByKey.get(cellKey(cell.color, cell.size));
    const typed = cell.barcode.trim();
    // A size the product has is bought again on its own barcode, unless a different company
    // barcode was scanned for it.
    if (ex && (!typed || typed === (ex.barcode || "").trim())) {
      reuse.push({
        productId: productId as string,
        productName,
        variantId: ex.id,
        color: cell.color,
        size: cell.size,
        barcode: (ex.barcode || "").trim(),
        qty: cell.qty,
      });
      continue;
    }
    toCreate.push({
      cell,
      barcode: typed,
      source: typed ? "external" : barcodeMode === "none" ? NO_BARCODE_SOURCE : "generated",
    });
  }

  if (toCreate.length > 0) {
    // Scanned barcodes must not belong to another product at the same price.
    const scanned = toCreate.filter((r) => r.source === "external").map((r) => r.barcode);
    if (scanned.length > 0) {
      const conflicts = await findBarcodeConflictsInOrg(scanned, organizationId, {
        incomingByBarcode: Object.fromEntries(
          scanned.map((b) => [b, { salePrice: form.salePrice, mrp: form.mrp }]),
        ),
      });
      if (conflicts.length > 0) {
        const c = conflicts[0];
        throw new Error(`Barcode ${c.barcode} is already on ${c.productName || "another product"}`);
      }
    }

    if (barcodeMode !== "none") {
      // Common barcode series (SQL 176): a name the group already has gives every new size that
      // barcode (same as desktop; POS asks which price on scan). Off / no group → null.
      const blank = toCreate.filter((r) => r.source === "generated");
      if (blank.length > 0) {
        try {
          const groupCode = await fetchGroupBarcodeForProductName(
            supabase as unknown as OrgGroupBarcodesDb,
            organizationId,
            productName,
          );
          fillBlankBarcodesWithGroupBarcode(blank, groupCode, (row, code) => {
            row.barcode = code;
            row.source = "group";
            return row;
          });
        } catch {
          // Lookup failed: the next numbers of the series, as before.
        }
      }
      const needNumbers = toCreate.filter((r) => r.source === "generated" && !r.barcode);
      if (needNumbers.length > 0) {
        const codes = await generateNextBarcodes(organizationId, needNumbers.length);
        const fresh = await ensureFreshGeneratedBarcodes(organizationId, codes);
        needNumbers.forEach((r, i) => {
          r.barcode = fresh[i] || "";
        });
        if (needNumbers.some((r) => !r.barcode)) throw new Error("Could not make barcodes. Please try again.");
      }
    }

    if (!productId) {
      const firstColor = withQty.find((c) => c.color)?.color || null;
      const { data, error } = await insertProductsPreferringPurchaseFlag(
        [
          {
            product_type: "goods",
            product_name: productName,
            category: form.category || null,
            brand,
            style: form.style || null,
            color: firstColor,
            hsn_code: form.hsnCode || null,
            gst_per: form.gstPercent,
            purchase_gst_percent: form.gstPercent,
            sale_gst_percent: form.gstPercent,
            uom: form.uom || "NOS",
            default_pur_price: form.purPrice,
            default_sale_price: form.salePrice,
            status: "active",
            organization_id: organizationId,
            created_in_purchase: true,
            size_group_id: form.sizeGroupId,
          },
        ],
        { select: "id, product_name", single: true },
      );
      if (error) throw error;
      const row = data as { id: string; product_name: string } | null;
      if (!row?.id) throw new Error("The product was not saved");
      productId = row.id;
    }

    const { data: inserted, error: varErr } = await supabase
      .from("product_variants")
      .insert(
        toCreate.map((r) => ({
          product_id: productId as string,
          organization_id: organizationId,
          color: r.cell.color || null,
          size: r.cell.size || NO_SIZE,
          pur_price: form.purPrice,
          sale_price: form.salePrice,
          mrp: form.mrp,
          barcode: r.barcode,
          barcode_source: r.source === "group" ? "generated" : r.source,
          active: true,
          opening_qty: 0,
          stock_qty: 0,
        })),
      )
      .select("id, color, size, barcode");
    if (varErr) throw varErr;
    const rows = (inserted || []) as Array<{ id: string; color: string | null; size: string | null; barcode: string | null }>;
    for (const r of toCreate) {
      const match = rows.find(
        (v) => cellKey(v.color || "", v.size || NO_SIZE) === cellKey(r.cell.color, r.cell.size) && (v.barcode || "") === r.barcode,
      );
      if (!match) throw new Error(`${describeCell(r.cell)} was not saved`);
      reuse.push({
        productId: productId as string,
        productName,
        variantId: match.id,
        color: r.cell.color,
        size: r.cell.size,
        barcode: r.barcode,
        qty: r.cell.qty,
      });
    }
  }

  // Bill order = grid order (colour, then size), not "old sizes first".
  const order = new Map(withQty.map((c, i) => [cellKey(c.color, c.size), i]));
  return reuse.sort((a, b) => (order.get(cellKey(a.color, a.size)) ?? 0) - (order.get(cellKey(b.color, b.size)) ?? 0));
}

export async function fetchProductVariants(organizationId: string, productId: string): Promise<ExistingVariant[]> {
  const { data, error } = await supabase
    .from("product_variants")
    .select("id, color, size, barcode, stock_qty, pur_price, sale_price, mrp")
    .eq("organization_id", organizationId)
    .eq("product_id", productId)
    .eq("active", true)
    .is("deleted_at", null)
    .order("id")
    .limit(1000);
  if (error) throw error;
  return (data || []) as ExistingVariant[];
}
