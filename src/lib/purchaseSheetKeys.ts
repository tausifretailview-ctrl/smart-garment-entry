/** Purchase item sheet: arrow-key moves between cells and keeping the cursor cell in view. */

/** True when the caret (or the whole selection) reaches that edge of the cell's text. */
export function caretAtEdge(input: HTMLInputElement, edge: "start" | "end"): boolean {
  let start: number | null = null;
  let end: number | null = null;
  try {
    start = input.selectionStart;
    end = input.selectionEnd;
  } catch {
    /* number inputs have no caret position */
  }
  // Number cells give no caret position: the arrow always moves to the next cell.
  if (start == null || end == null) return true;
  return edge === "start" ? start === 0 : end === input.value.length;
}

/**
 * Scroll the sheet so a cell the cursor moved to is fully seen: not under the sticky header row
 * or the sticky # / Product Name columns, and not below or right of the sheet's edge.
 */
export function keepCellInView(scroller: HTMLElement | null, el: HTMLElement): void {
  if (!scroller) return;
  const cell = (el.closest("td") as HTMLElement | null) ?? el;
  const box = scroller.getBoundingClientRect();
  const r = cell.getBoundingClientRect();
  const headH = scroller.querySelector("thead")?.getBoundingClientRect().height ?? 0;
  const isSticky = cell.classList.contains("sticky");
  let stickyW = 0;
  if (!isSticky) {
    const row = cell.closest("tr");
    row?.querySelectorAll<HTMLElement>("td.sticky").forEach((td) => {
      stickyW = Math.max(stickyW, td.getBoundingClientRect().right - box.left);
    });
  }
  const top = box.top + headH;
  if (r.top < top) scroller.scrollTop -= top - r.top;
  else if (r.bottom > box.bottom) scroller.scrollTop += r.bottom - box.bottom + 2;
  if (isSticky) return;
  const left = box.left + stickyW;
  if (r.left < left) scroller.scrollLeft -= left - r.left;
  else if (r.right > box.right) scroller.scrollLeft += r.right - box.right + 2;
}
