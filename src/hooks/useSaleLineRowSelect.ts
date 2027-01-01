import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * The selected (pink) line of the Sale Bill's Simple and Size wise views. A click or typing in a
 * row selects it; Up / Down arrow keys move it (Tausif, 1 Jan 2027).
 *
 * From the empty scan box, or after clicking a row, only the colour moves and the cursor stays
 * where it is, so the next scan still lands in the box. From a qty / rate / Disc % box the
 * cursor goes to the same box of the next line (a number box would otherwise change its value).
 */
export function useSaleLineRowSelect(keys: readonly string[]): {
  tableRef: RefObject<HTMLTableElement>;
  rowProps: (key: string) => {
    "data-row-key": string;
    "data-row-selected": "true" | undefined;
    onPointerDown: () => void;
    onFocusCapture: () => void;
  };
} {
  const tableRef = useRef<HTMLTableElement>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const latest = useRef({ keys, selectedKey });
  latest.current = { keys, selectedKey };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      const table = tableRef.current;
      // Hidden window tabs stay mounted: only the bill on screen answers.
      if (!table || table.getClientRects().length === 0) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      const from = e.target as HTMLElement | null;

      if (from instanceof HTMLInputElement && table.contains(from)) {
        const field = from.getAttribute("data-row-field");
        if (!field) return;
        e.preventDefault();
        const isQty = field.startsWith("qty");
        const lines = Array.from(table.querySelectorAll<HTMLElement>(isQty ? "[data-row-line]" : "[data-row-key]"));
        for (let i = lines.findIndex((l) => l.contains(from)) + step; i >= 0 && i < lines.length; i += step) {
          const boxes = Array.from(lines[i].querySelectorAll<HTMLInputElement>("input[data-row-field]"));
          const next =
            boxes.find((b) => b.getAttribute("data-row-field") === field) ??
            (isQty ? boxes.find((b) => b.getAttribute("data-row-field")?.startsWith("qty")) : undefined);
          if (!next) continue;
          next.focus();
          next.select();
          return;
        }
        return;
      }

      const emptyScanBox = from instanceof HTMLInputElement && from.hasAttribute("data-sale-scan-box") && !from.value;
      if (from !== document.body && !emptyScanBox) return;
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      const { keys: list, selectedKey: current } = latest.current;
      if (list.length === 0) return;
      e.preventDefault();
      const at = current === null ? -1 : list.indexOf(current);
      const to = at === -1 ? (step === 1 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, at + step));
      // Fast key repeat: the next press must not wait for the redraw.
      latest.current.selectedKey = list[to];
      setSelectedKey(list[to]);
      Array.from(table.querySelectorAll<HTMLElement>("[data-row-key]"))[to]?.scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return {
    tableRef,
    rowProps: (key) => ({
      "data-row-key": key,
      "data-row-selected": selectedKey === key ? "true" : undefined,
      onPointerDown: () => setSelectedKey(key),
      onFocusCapture: () => setSelectedKey(key),
    }),
  };
}
