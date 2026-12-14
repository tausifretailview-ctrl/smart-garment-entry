import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import {
  computeFabricYield,
  needsShortReason,
  recentPerPiece,
  type FabricYield,
  type YieldRoll,
} from "@/utils/mfgFabricYield";
import { db, isMtr, useMfgDesigns, useMfgLots, useMfgProducts, type MfgDesign, type MfgLot, type MfgProduct } from "./mfgData";

// ─────────── Fabric forecast and yield: reasons (SQL 180) and rolls of the lots already cut ───────────

export const lotYieldsKey = (orgId?: string) => ["mfg-lot-yields", orgId];
export const yieldRollsKey = (orgId?: string) => ["mfg-yield-rolls", orgId];

export const SQL180_HINT = "Run SQL 180 (manufacturing fabric forecast) in the database to save the reason for short pieces.";

/** One row per lot (SQL 180): the design card rate the lot is judged by and the reason for short pieces. */
export interface MfgLotYieldRow {
  lot_id: string;
  std_per_piece: number;
  short_reason: string | null;
  short_note: string | null;
  reason_by_name: string | null;
  reason_at: string | null;
}

/** True when the error says SQL 180 (mfg_lot_yields) is not run yet. */
export function isMissingYieldTable(e: unknown): boolean {
  const err = e as { code?: string; message?: string } | null;
  if (!err) return false;
  if (err.code === "42P01" || err.code === "PGRST205") return true;
  return /mfg_lot_yields/i.test(err.message || "") && /does not exist|could not find|schema cache/i.test(err.message || "");
}

/** Fabric metres one piece needs on the design card (wastage allowance included). */
export function designFabricPerPiece(design: MfgDesign | undefined, productById: Map<string, MfgProduct>): number {
  if (!design) return 0;
  const n = (v: unknown) => Math.max(Number(v) || 0, 0);
  return design.materials
    .filter((m) => isMtr(productById.get(m.material_product_id)))
    .reduce((s, m) => s + n(m.qty_per_piece) * (1 + n(m.wastage_percent) / 100), 0);
}

/** Reasons and standards of the shop's lots. `ready: false` = SQL 180 is not run yet. */
export function useMfgLotYields(orgId?: string) {
  const q = useQuery({
    queryKey: lotYieldsKey(orgId),
    enabled: !!orgId,
    queryFn: async (): Promise<{ ready: boolean; rows: MfgLotYieldRow[] }> => {
      try {
        const rows = await fetchAllRows<MfgLotYieldRow>(() =>
          db
            .from("mfg_lot_yields")
            .select("lot_id, std_per_piece, short_reason, short_note, reason_by_name, reason_at")
            .eq("organization_id", orgId)
            .order("lot_id", { ascending: true }),
        );
        return { ready: true, rows };
      } catch (e) {
        if (isMissingYieldTable(e)) return { ready: false, rows: [] };
        throw e;
      }
    },
  });
  const byLot = useMemo(() => new Map((q.data?.rows || []).map((r) => [r.lot_id, r])), [q.data]);
  return { byLot, ready: q.data?.ready ?? true, isLoading: q.isLoading, isFetching: q.isFetching, error: q.error, refetch: q.refetch };
}

export interface SaveLotYieldInput {
  lot_id: string;
  organization_id: string;
  std_per_piece: number;
  short_reason: string | null;
  short_note: string | null;
  reason_by_name: string | null;
}

/** Saves the lot's standard and reason. "not_ready" = SQL 180 is not run (nothing saved, not an error). */
export async function saveLotYield(row: SaveLotYieldInput): Promise<"saved" | "not_ready"> {
  const { error } = await db.from("mfg_lot_yields").upsert(
    { ...row, std_per_piece: Math.round(Math.max(Number(row.std_per_piece) || 0, 0) * 1000) / 1000 },
    { onConflict: "lot_id" },
  );
  if (!error) return "saved";
  if (isMissingYieldTable(error)) return "not_ready";
  throw error;
}

interface YieldRollRow extends YieldRoll {
  id: string;
  lot_id: string;
  variant: { color: string | null; product: { product_name: string } | null } | null;
}

/** Fabric rolls of every lot whose cutting is saved (for the report and the "likely" forecast). */
export function useMfgYieldRolls(orgId?: string) {
  return useQuery({
    queryKey: yieldRollsKey(orgId),
    enabled: !!orgId,
    queryFn: async (): Promise<YieldRollRow[]> =>
      fetchAllRows<YieldRollRow>(() =>
        db
          .from("mfg_lot_rolls")
          .select(
            "id, lot_id, issued_meters, leftover_meters, leftover_action, pur_price, " +
              "variant:product_variants(color, product:products(product_name)), lot:mfg_lots!inner(status)",
          )
          .eq("organization_id", orgId)
          .is("cancelled_at", null)
          .in("lot.status", ["cut", "finished"])
          .order("id", { ascending: true }),
      ),
  });
}

export interface FabricYieldLot {
  lot: MfgLot;
  y: FabricYield;
  /** Fabric names of the rolls, e.g. "Rayon navy" or "Rayon navy +1". */
  fabric: string;
  cutter: string;
  reason: string | null;
  note: string | null;
  reasonBy: string | null;
  reasonAt: string | null;
  /** Short above the allowed % and nobody said why. */
  reasonMissing: boolean;
}

function fabricLabel(rolls: YieldRollRow[]): string {
  const names: string[] = [];
  for (const r of rolls) {
    const name = [r.variant?.product?.product_name, r.variant?.color].filter(Boolean).join(" ");
    if (name && !names.includes(name)) names.push(name);
  }
  if (names.length === 0) return "";
  return names.length === 1 ? names[0] : `${names[0]} +${names.length - 1}`;
}

/**
 * Every lot whose cutting is saved (latest 300 lots), newest cut first, with expected pieces
 * against pieces cut. The standard is the one saved with the lot, else today's design card.
 */
export function useFabricYieldLots(orgId: string | undefined, allowedPct: number) {
  const lotsQ = useMfgLots(orgId);
  const rollsQ = useMfgYieldRolls(orgId);
  const yields = useMfgLotYields(orgId);
  const { data: designs = [], isLoading: designsLoading } = useMfgDesigns(orgId);
  const { data: products = [], isLoading: productsLoading } = useMfgProducts(orgId);

  const rows = useMemo<FabricYieldLot[]>(() => {
    const productById = new Map(products.map((p) => [p.id, p]));
    const designById = new Map(designs.map((d) => [d.id, d]));
    const rollsByLot = new Map<string, YieldRollRow[]>();
    for (const r of rollsQ.data || []) {
      const list = rollsByLot.get(r.lot_id);
      if (list) list.push(r);
      else rollsByLot.set(r.lot_id, [r]);
    }
    return (lotsQ.data || [])
      .filter((lot) => lot.status === "cut" || lot.status === "finished")
      .map((lot) => {
        const saved = yields.byLot.get(lot.id);
        const std = Number(saved?.std_per_piece) > 0
          ? Number(saved?.std_per_piece)
          : designFabricPerPiece(lot.design_id ? designById.get(lot.design_id) : undefined, productById);
        const rolls = rollsByLot.get(lot.id) || [];
        const cut = lot.sizes.reduce((s, z) => s + (Number(z.cut_qty) || 0), 0);
        const y = computeFabricYield(rolls, std, cut);
        const reason = saved?.short_reason || null;
        return {
          lot,
          y,
          fabric: fabricLabel(rolls),
          cutter: lot.cutting_worker_name || "",
          reason,
          note: saved?.short_note || null,
          reasonBy: saved?.reason_by_name || null,
          reasonAt: saved?.reason_at || null,
          reasonMissing: !reason && needsShortReason(y, allowedPct),
        };
      })
      .sort((a, b) => (b.lot.cut_at || b.lot.created_at).localeCompare(a.lot.cut_at || a.lot.created_at));
  }, [lotsQ.data, rollsQ.data, yields.byLot, designs, products, allowedPct]);

  return {
    rows,
    ready: yields.ready,
    isLoading: lotsQ.isLoading || rollsQ.isLoading || yields.isLoading || designsLoading || productsLoading,
    isFetching: lotsQ.isFetching || rollsQ.isFetching || yields.isFetching,
    error: lotsQ.error || rollsQ.error || yields.error,
    refetch: () => {
      void lotsQ.refetch();
      void rollsQ.refetch();
      void yields.refetch();
    },
  };
}

/**
 * Metres per piece the latest lots of the same design (else the same product) really took,
 * leaving out one lot (the one on screen). 0 lots when there is no history.
 */
export function likelyPerPiece(rows: FabricYieldLot[], lot: Pick<MfgLot, "id" | "design_id" | "finished_product_id">) {
  const same = rows.filter(
    (r) =>
      r.lot.id !== lot.id &&
      (lot.design_id ? r.lot.design_id === lot.design_id : !r.lot.design_id && r.lot.finished_product_id === lot.finished_product_id),
  );
  return recentPerPiece(same.map((r) => ({ used: r.y.used, cut: r.y.cut })));
}
