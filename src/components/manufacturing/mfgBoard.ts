import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import { istCalendarYmd } from "@/lib/localDayBounds";
import { computeLotBoard, type MfgBoardCard, type MfgLotBoard } from "@/utils/manufacturing";
import { db, packingPieces, useMfgLots, useMfgPackings, type MfgLot } from "./mfgData";

// ─────────────── All lots at every process (admin board and the Production app) ───────────────

export const boardCardsKey = (orgId?: string) => ["mfg-board-cards", orgId];

interface BoardCardRow extends MfgBoardCard {
  id: string;
  lot_id: string;
}

export interface MfgBoardRow {
  lot: MfgLot;
  board: MfgLotBoard;
  planned: number;
  cut: number;
}

/**
 * Every lot of the shop (latest 300) with where it stands at each process. Job cards are read
 * only for lots in work (a finished lot's stages are done, an open lot has none yet).
 */
export function useMfgBoard(orgId?: string) {
  const lotsQ = useMfgLots(orgId);
  const packQ = useMfgPackings(orgId);
  const cardsQ = useQuery({
    queryKey: boardCardsKey(orgId),
    enabled: !!orgId,
    queryFn: async (): Promise<BoardCardRow[]> => {
      const rows = await fetchAllRows<BoardCardRow>(() =>
        db
          .from("mfg_job_cards")
          .select(
            "id, lot_id, stage_id, sent_qty, rate, status, closed_short_qty, due_date, " +
              "receipts:mfg_job_receipts(good_qty, rejected_qty, wasted_qty), lot:mfg_lots!inner(status)",
          )
          .eq("organization_id", orgId)
          .eq("lot.status", "cut")
          .order("id", { ascending: true }),
      );
      return rows.map((c) => ({ ...c, receipts: c.receipts || [] }));
    },
  });

  const rows = useMemo<MfgBoardRow[]>(() => {
    const today = istCalendarYmd();
    const cardsByLot = new Map<string, BoardCardRow[]>();
    for (const c of cardsQ.data || []) {
      const list = cardsByLot.get(c.lot_id);
      if (list) list.push(c);
      else cardsByLot.set(c.lot_id, [c]);
    }
    const packed = new Map<string, { packed: number; dispatched: number }>();
    for (const p of packQ.data?.packings || []) {
      const t = packed.get(p.lot_id) || { packed: 0, dispatched: 0 };
      const qty = packingPieces(p);
      t.packed += qty;
      if (p.status === "dispatched") t.dispatched += qty;
      packed.set(p.lot_id, t);
    }
    return (lotsQ.data || []).map((lot) => {
      const planned = lot.sizes.reduce((s, z) => s + (Number(z.planned_qty) || 0), 0);
      const cut = lot.sizes.reduce((s, z) => s + (Number(z.cut_qty) || 0), 0);
      const finished = lot.sizes.reduce((s, z) => s + (Number(z.finished_qty) || 0), 0);
      const pk = packed.get(lot.id);
      const board = computeLotBoard({
        status: lot.status,
        stageIds: lot.stage_ids,
        plannedTotal: planned,
        cutTotal: cut,
        finishedTotal: finished,
        packedTotal: pk?.packed || 0,
        dispatchedTotal: pk?.dispatched || 0,
        cards: cardsByLot.get(lot.id) || [],
        today,
      });
      return { lot, board, planned, cut };
    });
  }, [lotsQ.data, cardsQ.data, packQ.data]);

  return {
    rows,
    isLoading: lotsQ.isLoading || cardsQ.isLoading,
    error: lotsQ.error || cardsQ.error,
    refetch: () => {
      void lotsQ.refetch();
      void cardsQ.refetch();
      void packQ.refetch();
    },
    isFetching: lotsQ.isFetching || cardsQ.isFetching || packQ.isFetching,
  };
}
