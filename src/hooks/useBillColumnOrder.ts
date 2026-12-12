import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  BILL_COLUMN_ORDER_EVENT,
  applyBillColumnOrder,
  billColumnOrderKey,
  isDefaultBillColumnOrder,
  moveBillColumn,
  readBillColumnOrder,
  writeBillColumnOrder,
  type BillColumnScreen,
} from "@/lib/billColumnOrder";

/** Props a draggable column heading gets (spread on the <th>). Empty when dragging is off. */
export type BillColumnDragProps = {
  draggable?: boolean;
  onDragStart?: (e: DragEvent<HTMLElement>) => void;
  onDragOver?: (e: DragEvent<HTMLElement>) => void;
  onDragLeave?: (e: DragEvent<HTMLElement>) => void;
  onDrop?: (e: DragEvent<HTMLElement>) => void;
  onDragEnd?: (e: DragEvent<HTMLElement>) => void;
  title?: string;
  "data-col-drag"?: string;
  "data-col-drop"?: "before" | "after";
};

const NO_DRAG: BillColumnDragProps = {};
const DRAG_MIME = "application/x-ezzy-bill-col";

/**
 * This user's column order for one bill screen (see billColumnOrder.ts), and the drag handlers
 * for its headings. When `enabled` is false the app's own order is used and nothing drags.
 */
export function useBillColumnOrder<K extends string>(
  screen: BillColumnScreen,
  defaults: readonly K[],
  orgId: string | undefined,
  userId: string | undefined,
  enabled: boolean,
) {
  const [saved, setSaved] = useState<string[] | null>(() => readBillColumnOrder(screen, orgId, userId));
  useEffect(() => {
    setSaved(readBillColumnOrder(screen, orgId, userId));
    if (!orgId || !userId) return;
    const key = billColumnOrderKey(screen, orgId, userId);
    const reread = () => setSaved(readBillColumnOrder(screen, orgId, userId));
    const onEvent = (e: Event) => {
      if ((e as CustomEvent<{ key?: string }>).detail?.key === key) reread();
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) reread();
    };
    window.addEventListener(BILL_COLUMN_ORDER_EVENT, onEvent);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(BILL_COLUMN_ORDER_EVENT, onEvent);
      window.removeEventListener("storage", onStorage);
    };
  }, [screen, orgId, userId]);

  const defaultsKey = defaults.join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const order = useMemo<K[]>(() => (enabled ? applyBillColumnOrder(defaults, saved) : defaults.slice()), [enabled, saved, defaultsKey]);
  const isCustom = enabled && !isDefaultBillColumnOrder(defaults, order);

  const save = useCallback(
    (next: string[] | null) => {
      setSaved(next);
      writeBillColumnOrder(screen, orgId, userId, next);
    },
    [screen, orgId, userId],
  );
  const reset = useCallback(() => save(null), [save]);

  const dragKeyRef = useRef<K | null>(null);
  const [drop, setDrop] = useState<{ key: K; side: "before" | "after" } | null>(null);
  const orderRef = useRef(order);
  orderRef.current = order;

  const dragProps = useCallback(
    (key: K): BillColumnDragProps => {
      if (!enabled) return NO_DRAG;
      return {
        draggable: true,
        title: "Drag to move this column",
        "data-col-drag": key,
        "data-col-drop": drop && drop.key === key ? drop.side : undefined,
        onDragStart: (e) => {
          dragKeyRef.current = key;
          try {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData(DRAG_MIME, key);
            e.dataTransfer.setData("text/plain", key);
          } catch {
            /* some browsers refuse custom types */
          }
        },
        onDragOver: (e) => {
          const from = dragKeyRef.current;
          if (!from) return; // not one of this table's headings
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          const o = orderRef.current;
          const side = o.indexOf(from) < o.indexOf(key) ? "after" : "before";
          if (from === key) {
            if (drop) setDrop(null);
          } else if (!drop || drop.key !== key || drop.side !== side) {
            setDrop({ key, side });
          }
        },
        onDragLeave: () => {
          setDrop((d) => (d && d.key === key ? null : d));
        },
        onDrop: (e) => {
          const from = dragKeyRef.current;
          dragKeyRef.current = null;
          setDrop(null);
          if (!from) return;
          e.preventDefault();
          if (from !== key) save(moveBillColumn(orderRef.current, from, key));
        },
        onDragEnd: () => {
          dragKeyRef.current = null;
          setDrop(null);
        },
      };
    },
    [enabled, drop, save],
  );

  return { order, isCustom, reset, dragProps, enabled } as const;
}

/**
 * Classes for a draggable heading: grab cursor and a blue bar on the side the column will land.
 * Use with the `data-col-drop` attribute from dragProps.
 */
export const BILL_COL_DRAG_CLASS =
  "data-[col-drag]:cursor-grab data-[col-drag]:select-none data-[col-drop=before]:shadow-[inset_3px_0_0_0_#60a5fa] data-[col-drop=after]:shadow-[inset_-3px_0_0_0_#60a5fa]";
