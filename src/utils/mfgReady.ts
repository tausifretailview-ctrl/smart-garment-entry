/**
 * Manufacturing: ready-made pieces of a lot or of a workshop receipt (Dec 2026).
 * The product ready details of the last step (ready, packed, dispatched, still to pack, in stock
 * now, prices) and the lines Barcode Printing takes to print their labels.
 */

const num = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** A finished size as Product Master has it now. */
export interface ReadyVariantInfo {
  id: string;
  barcode: string | null;
  size: string | null;
  color: string | null;
  mrp: number | null;
  sale_price: number | null;
  pur_price: number | null;
  stock_qty: number | null;
  products: {
    product_name: string | null;
    brand: string | null;
    category: string | null;
    style: string | null;
    color: string | null;
    hsn_code?: string | null;
    gst_per?: number | null;
  } | null;
}

export interface ReadyLine {
  variant_id: string;
  qty: number;
}

/** "Navy / M"; a product with one size and no colour shows a dash. */
export function readySizeLabel(v: { size?: string | null; color?: string | null } | null | undefined): string {
  return [v?.color, v?.size].map((x) => (x || "").trim()).filter(Boolean).join(" / ") || "—";
}

/**
 * Lines for Barcode Printing: one line per size with the pieces that are ready. Two lines of one
 * size are added up, and a size with no whole piece or no Product Master row is left out.
 */
export function readyBarcodeItems(ref: string, lines: readonly ReadyLine[], variants: readonly ReadyVariantInfo[]) {
  const byId = new Map(variants.map((v) => [v.id, v]));
  const qtyById = new Map<string, number>();
  for (const l of lines) {
    if (!l.variant_id) continue;
    qtyById.set(l.variant_id, (qtyById.get(l.variant_id) || 0) + num(l.qty));
  }
  return [...qtyById].flatMap(([variantId, raw]) => {
    const v = byId.get(variantId);
    const qty = Math.floor(raw + 0.0005);
    if (!v || qty <= 0) return [];
    return [
      {
        sku_id: v.id,
        product_name: v.products?.product_name ?? "",
        brand: v.products?.brand ?? "",
        category: v.products?.category ?? "",
        color: v.color || v.products?.color || "",
        style: v.products?.style ?? "",
        size: v.size ?? "",
        sale_price: num(v.sale_price),
        mrp: num(v.mrp),
        pur_price: num(v.pur_price),
        barcode: v.barcode ?? "",
        qty,
        bill_number: ref,
        supplier_code: "",
      },
    ];
  });
}

export interface ReadyLotSize {
  variant_id: string;
  planned_qty: number;
  cut_qty: number;
  finished_qty: number;
  variant: { size: string | null; color: string | null; barcode: string | null } | null;
}

export interface ReadyPacking {
  status: "packed" | "dispatched";
  items: readonly { variant_id: string; qty: number }[];
}

export interface ReadyDetailRow {
  variantId: string;
  label: string;
  barcode: string;
  planned: number;
  cut: number;
  /** Pieces of this lot put into stock. */
  ready: number;
  /** Packed in cartons, dispatched ones included. */
  packed: number;
  dispatched: number;
  /** Ready pieces not in a carton yet. */
  toPack: number;
  /** Stock of this size in the shop now (all lots, after sale bills); null until loaded. */
  stockNow: number | null;
  mrp: number | null;
  salePrice: number | null;
  cost: number | null;
}

/** One row per size of the lot, in the lot's own size order. */
export function readyDetailRows(
  sizes: readonly ReadyLotSize[],
  packings: readonly ReadyPacking[],
  variants: readonly ReadyVariantInfo[],
): ReadyDetailRow[] {
  const byId = new Map(variants.map((v) => [v.id, v]));
  const packed = new Map<string, number>();
  const dispatched = new Map<string, number>();
  for (const p of packings) {
    for (const i of p.items) {
      packed.set(i.variant_id, (packed.get(i.variant_id) || 0) + num(i.qty));
      if (p.status === "dispatched") dispatched.set(i.variant_id, (dispatched.get(i.variant_id) || 0) + num(i.qty));
    }
  }
  return sizes.map((s) => {
    const v = byId.get(s.variant_id);
    const ready = num(s.finished_qty);
    const inCartons = round3(packed.get(s.variant_id) || 0);
    return {
      variantId: s.variant_id,
      label: readySizeLabel(v ?? s.variant),
      barcode: v?.barcode ?? s.variant?.barcode ?? "",
      planned: num(s.planned_qty),
      cut: num(s.cut_qty),
      ready,
      packed: inCartons,
      dispatched: round3(dispatched.get(s.variant_id) || 0),
      toPack: Math.max(round3(ready - inCartons), 0),
      stockNow: v ? num(v.stock_qty) : null,
      mrp: v ? v.mrp : null,
      salePrice: v ? v.sale_price : null,
      cost: v ? v.pur_price : null,
    };
  });
}

export function readyDetailTotals(rows: readonly ReadyDetailRow[]) {
  const sum = (k: "planned" | "cut" | "ready" | "packed" | "dispatched" | "toPack") => round3(rows.reduce((s, r) => s + r[k], 0));
  return {
    planned: sum("planned"),
    cut: sum("cut"),
    ready: sum("ready"),
    packed: sum("packed"),
    dispatched: sum("dispatched"),
    toPack: sum("toPack"),
    /** Ready pieces at their sale rate; a size with no rate counts as 0. */
    saleValue: Math.round(rows.reduce((s, r) => s + r.ready * num(r.salePrice), 0) * 100) / 100,
  };
}

export interface ReadyToPackLot {
  lotId: string;
  lotNo: string;
  productName: string;
  imageUrl: string | null;
  ready: number;
  packed: number;
  toPack: number;
  /** "Navy / M × 12, Navy / L × 8": the pieces of each size still to pack. */
  sizes: string;
}

/**
 * Warehouse view: lots with ready pieces that are not in a carton yet, newest lot first as given.
 * A cancelled lot has no ready pieces, so it never shows.
 */
export function readyToPackLots(
  lots: readonly {
    id: string;
    lot_no: string;
    status: string;
    product: { product_name: string; image_url?: string | null } | null;
    sizes: readonly ReadyLotSize[];
  }[],
  packings: readonly { lot_id: string; items: readonly { variant_id: string; qty: number }[] }[],
): ReadyToPackLot[] {
  const packedByLot = new Map<string, Map<string, number>>();
  for (const p of packings) {
    const m = packedByLot.get(p.lot_id) ?? new Map<string, number>();
    for (const i of p.items) m.set(i.variant_id, (m.get(i.variant_id) || 0) + num(i.qty));
    packedByLot.set(p.lot_id, m);
  }
  return lots.flatMap((l) => {
    if (l.status === "cancelled") return [];
    const packed = packedByLot.get(l.id);
    let ready = 0;
    let inCartons = 0;
    const left: string[] = [];
    for (const s of l.sizes) {
      const r = num(s.finished_qty);
      const p = Math.min(num(packed?.get(s.variant_id)), r);
      ready += r;
      inCartons += p;
      const rest = round3(r - p);
      if (rest > 0) left.push(`${readySizeLabel(s.variant)} × ${rest.toLocaleString("en-IN", { maximumFractionDigits: 3 })}`);
    }
    const toPack = round3(ready - inCartons);
    if (toPack <= 0) return [];
    return [
      {
        lotId: l.id,
        lotNo: l.lot_no,
        productName: l.product?.product_name || "",
        imageUrl: l.product?.image_url || null,
        ready: round3(ready),
        packed: round3(inCartons),
        toPack,
        sizes: left.join(", "),
      },
    ];
  });
}
