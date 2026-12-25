/**
 * Arrow keys in every list and report table (Dec 2026, shops asked for keyboard work like their
 * old software). Click a cell (or press ↓ with nothing selected) and a highlighted cell moves
 * with the keys, like Excel:
 *
 *   ↑ ↓ ← →           next cell up / down / left / right (the page scrolls to keep it in view)
 *   Home / End        first / last cell of the row;  Ctrl+Home / Ctrl+End  first / last row
 *   Page Up / Down    a screen of rows
 *   Enter             opens the row (what a double-click, else a click, on the row does)
 *   Space             ticks the row's check box, if it has one
 *   Ctrl+C            copies the cell's text
 *   Shift+F10 / Menu  the row's right-click menu
 *   Esc               clears the highlight
 *
 * One listener for the whole app, installed once (GlobalShortcuts). It moves only a DOM
 * attribute and the focus: no React state, so no page redraws on a key (POS / dashboards stay
 * fast). Tables opt in by `data-keynav="cells"` (the shared Table and ERPTable do it by default);
 * `data-keynav="off"` turns it off. Entry grids (a table with input boxes) are left alone: they
 * have their own keys. Nothing happens while typing in a box or while a menu / list is open.
 */

export const KEYNAV_ATTR = "data-keynav";
export const KEYNAV_ACTIVE_ATTR = "data-keynav-active";

type Cell = HTMLTableCellElement;

let activeCell: Cell | null = null;

/** The table a cell belongs to, when arrow keys may move in it. */
export function keyNavTable(el: Element | null): HTMLTableElement | null {
  const cell = el?.closest?.("td, th");
  if (!cell) return null;
  const table = cell.closest("table");
  if (!table || table.getAttribute(KEYNAV_ATTR) !== "cells") return null;
  if (cell.closest("thead, tfoot")) return null;
  if (!cell.closest("tbody")) return null;
  // Entry grids (Sale Bill, Purchase, transfers…) have input boxes and their own keys.
  if (table.tBodies[0]?.querySelector("input:not([type=checkbox]), textarea, select, [contenteditable=true]")) return null;
  return table;
}

function bodyRows(table: HTMLTableElement): HTMLTableRowElement[] {
  const rows: HTMLTableRowElement[] = [];
  for (const body of Array.from(table.tBodies)) {
    for (const row of Array.from(body.rows)) {
      if (row.cells.length > 0 && row.offsetParent !== null) rows.push(row);
    }
  }
  // jsdom (tests) has no layout: offsetParent is always null there.
  if (rows.length === 0) for (const body of Array.from(table.tBodies)) rows.push(...Array.from(body.rows).filter((r) => r.cells.length > 0));
  return rows;
}

/** The visual column a cell starts at (cells with colspan count as wide). */
function columnOf(cell: Cell): number {
  let col = 0;
  for (const c of Array.from((cell.parentElement as HTMLTableRowElement).cells)) {
    if (c === cell) return col;
    col += c.colSpan || 1;
  }
  return col;
}

/** The cell of a row that covers a visual column (the last one when the row is shorter). */
function cellAtColumn(row: HTMLTableRowElement, col: number): Cell | null {
  let at = 0;
  const cells = Array.from(row.cells);
  for (const c of cells) {
    const span = c.colSpan || 1;
    if (col < at + span) return c;
    at += span;
  }
  return cells[cells.length - 1] ?? null;
}

function setActive(cell: Cell | null, opts: { focus?: boolean } = {}) {
  if (activeCell && activeCell !== cell) {
    activeCell.removeAttribute(KEYNAV_ACTIVE_ATTR);
    if (activeCell.getAttribute("tabindex") === "-1") activeCell.removeAttribute("tabindex");
  }
  activeCell = cell;
  if (!cell) return;
  cell.setAttribute(KEYNAV_ACTIVE_ATTR, "");
  if (!cell.hasAttribute("tabindex")) cell.setAttribute("tabindex", "-1");
  if (opts.focus !== false) {
    try {
      cell.focus({ preventScroll: true });
    } catch {
      /* old browsers */
    }
    cell.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }
}

export function getActiveKeyNavCell(): Cell | null {
  if (activeCell && !activeCell.isConnected) setActive(null);
  return activeCell;
}

export function clearKeyNav() {
  setActive(null);
}

/** Highlight a cell (a mouse click in a table, or a test). */
export function activateKeyNavCell(cell: Cell | null, opts: { focus?: boolean } = {}) {
  if (cell && !keyNavTable(cell)) return;
  setActive(cell, opts);
}

/** The nearest scrolling box around a table (for rows a long list draws only when scrolled to). */
function scrollParent(el: Element): HTMLElement | null {
  let p = el.parentElement;
  while (p) {
    const s = getComputedStyle(p);
    if (/(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight) return p;
    p = p.parentElement;
  }
  return null;
}

/** Move the highlight; returns false when there is nowhere to go. */
export function moveKeyNav(direction: "up" | "down" | "left" | "right" | "home" | "end" | "first" | "last" | "pageup" | "pagedown"): boolean {
  const cell = getActiveKeyNavCell();
  const table = cell ? keyNavTable(cell) : null;
  if (!cell || !table) return false;
  const row = cell.parentElement as HTMLTableRowElement;
  const cells = Array.from(row.cells);
  const i = cells.indexOf(cell);
  if (direction === "left" || direction === "right" || direction === "home" || direction === "end") {
    const next =
      direction === "left" ? cells[i - 1] : direction === "right" ? cells[i + 1] : direction === "home" ? cells[0] : cells[cells.length - 1];
    if (!next || next === cell) return false;
    setActive(next);
    return true;
  }
  const rows = bodyRows(table);
  const r = rows.indexOf(row);
  if (r < 0) return false;
  const pageSize = Math.max(1, Math.floor((scrollParent(table)?.clientHeight ?? window.innerHeight) / Math.max(row.offsetHeight || 0, 24)) - 1);
  const target =
    direction === "up" ? r - 1
    : direction === "down" ? r + 1
    : direction === "first" ? 0
    : direction === "last" ? rows.length - 1
    : direction === "pageup" ? Math.max(0, r - pageSize)
    : Math.min(rows.length - 1, r + pageSize);
  const nextRow = rows[target];
  if (!nextRow || nextRow === row) {
    // A long list draws more rows as it scrolls: scroll a row and try again once drawn.
    if (direction === "down" || direction === "pagedown") {
      const box = scrollParent(table);
      if (box && box.scrollTop + box.clientHeight < box.scrollHeight - 1) {
        box.scrollTop += row.offsetHeight || 32;
        requestAnimationFrame(() => requestAnimationFrame(() => moveKeyNav(direction)));
      }
    }
    return false;
  }
  const next = cellAtColumn(nextRow, columnOf(cell));
  if (!next) return false;
  setActive(next);
  return true;
}

type ReactHandlers = { onClick?: unknown; onDoubleClick?: unknown };

/** React's props on a DOM node (to tell a row that opens on double-click from one on click). */
function reactHandlers(el: Element): ReactHandlers {
  for (const key of Object.keys(el)) {
    if (key.startsWith("__reactProps$")) return ((el as unknown as Record<string, ReactHandlers>)[key] ?? {}) as ReactHandlers;
  }
  return {};
}

function fireMouse(el: Element, type: "click" | "dblclick" | "contextmenu") {
  const r = el.getBoundingClientRect();
  el.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: r.left + Math.min(r.width / 2, 12),
      clientY: r.top + r.height / 2,
      button: type === "contextmenu" ? 2 : 0,
      detail: type === "dblclick" ? 2 : 1,
    }),
  );
}

/** Enter: what the row (or the cell) does on double-click, else on click. */
export function openKeyNavRow(): boolean {
  const cell = getActiveKeyNavCell();
  if (!cell) return false;
  const row = cell.parentElement as HTMLTableRowElement;
  for (const el of [cell, row] as Element[]) {
    if (typeof reactHandlers(el).onDoubleClick === "function") {
      fireMouse(el, "dblclick");
      return true;
    }
  }
  for (const el of [cell, row] as Element[]) {
    if (typeof reactHandlers(el).onClick === "function") {
      fireMouse(el, "click");
      return true;
    }
  }
  // A cell with a single link or button (e.g. the bill number) opens that.
  const controls = cell.querySelectorAll<HTMLElement>("a[href], button:not([disabled])");
  if (controls.length === 1) {
    controls[0].click();
    return true;
  }
  return false;
}

/** Text a cell shows, as copied by Ctrl+C. */
export function keyNavCellText(cell: Cell): string {
  return (cell.innerText ?? cell.textContent ?? "").replace(/\s+/g, " ").trim();
}

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "INPUT") return !["checkbox", "radio", "button", "submit"].includes((el as HTMLInputElement).type);
  return tag === "TEXTAREA" || tag === "SELECT" || !!el.closest("[role=combobox], [role=listbox], [role=menu], [role=menubar], [cmdk-root]");
}

/** A menu, list or date picker is open: its own keys come first. */
function popupOpen(): boolean {
  return !!document.querySelector(
    '[data-radix-popper-content-wrapper], [data-state="open"][role="menu"], [data-state="open"][role="listbox"]',
  );
}

/** With nothing highlighted, ↓ starts at the first row of the table on show. */
function firstVisibleTable(): HTMLTableElement | null {
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]'));
  const scope: ParentNode = dialogs[dialogs.length - 1] ?? document;
  const hasLayout = document.documentElement.clientHeight > 0; // jsdom (tests) has none
  for (const table of Array.from(scope.querySelectorAll<HTMLTableElement>(`table[${KEYNAV_ATTR}="cells"]`))) {
    if (hasLayout) {
      // On show: not in a hidden window tab, and on screen.
      if (table.getClientRects().length === 0) continue;
      const rect = table.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= window.innerHeight) continue;
    }
    const first = bodyRows(table)[0]?.cells[0];
    if (first && keyNavTable(first)) return table;
  }
  return null;
}

export function handleKeyNavKeydown(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing || e.altKey) return;
  if (isTypingTarget(e.target)) return;
  if (popupOpen()) return;
  const cell = getActiveKeyNavCell();
  // The highlight lives in the window on show; a pop-up over it, or another tab, takes over.
  if (cell) {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]'));
    const top = dialogs[dialogs.length - 1];
    if (top && !top.contains(cell)) return;
    // A hidden window tab (CachedTabPane): its table is not on show. (jsdom has no layout.)
    const hasLayout = document.documentElement.clientHeight > 0;
    if (hasLayout && cell.getClientRects().length === 0) return;
  }
  const ctrl = e.ctrlKey || e.metaKey;

  if (!cell) {
    if (e.key !== "ArrowDown" || ctrl || e.shiftKey) return;
    if (document.activeElement && document.activeElement !== document.body && !document.activeElement.closest("table")) return;
    const table = firstVisibleTable();
    const first = table ? bodyRows(table)[0]?.cells[0] : null;
    if (!first) return;
    e.preventDefault();
    setActive(first);
    return;
  }

  // Enter / Space on a focused button or link in the table press that control, as always.
  const onControl = e.target instanceof HTMLElement && e.target !== cell && !!e.target.closest("a, button, [role=checkbox]");
  if (onControl && (e.key === "Enter" || e.key === " ")) return;

  const go = (dir: Parameters<typeof moveKeyNav>[0]) => {
    e.preventDefault();
    moveKeyNav(dir);
  };
  switch (e.key) {
    case "ArrowUp":
      if (!ctrl) return go("up");
      return go("first");
    case "ArrowDown":
      if (!ctrl) return go("down");
      return go("last");
    case "ArrowLeft":
      return go(ctrl ? "home" : "left");
    case "ArrowRight":
      return go(ctrl ? "end" : "right");
    case "Home":
      return go(ctrl ? "first" : "home");
    case "End":
      return go(ctrl ? "last" : "end");
    case "PageUp":
      return go("pageup");
    case "PageDown":
      return go("pagedown");
    case "Enter":
      if (ctrl || e.shiftKey) return;
      if (openKeyNavRow()) e.preventDefault();
      return;
    case " ": {
      const box = (cell.parentElement as HTMLElement).querySelector<HTMLElement>('[role="checkbox"], input[type="checkbox"]');
      if (!box) return;
      e.preventDefault();
      box.click();
      return;
    }
    case "Escape":
      // Esc also goes Back on some screens: only clear here, the screen's own Esc still runs.
      setActive(null);
      return;
    case "ContextMenu":
      e.preventDefault();
      fireMouse(cell, "contextmenu");
      return;
    case "F10":
      if (!e.shiftKey) return;
      e.preventDefault();
      fireMouse(cell, "contextmenu");
      return;
    case "c":
    case "C": {
      if (!ctrl || e.shiftKey) return;
      // A text selection is copied as usual.
      if ((window.getSelection()?.toString() ?? "") !== "") return;
      e.preventDefault();
      void copyKeyNavCell(cell);
      return;
    }
    default:
      return;
  }
}

let onCopied: ((text: string) => void) | null = null;

async function copyKeyNavCell(cell: Cell) {
  const text = keyNavCellText(cell);
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Older Windows app / no clipboard permission: a hidden box and the old copy command.
    const box = document.createElement("textarea");
    box.value = text;
    box.style.position = "fixed";
    box.style.opacity = "0";
    document.body.appendChild(box);
    box.select();
    try {
      document.execCommand("copy");
    } finally {
      box.remove();
      cell.focus({ preventScroll: true });
    }
  }
  onCopied?.(text);
}

function handlePointerDown(e: PointerEvent) {
  // Phones / tablets: a tap is not a keyboard start, no highlight.
  if (e.pointerType && e.pointerType !== "mouse") return;
  const target = e.target as Element | null;
  const cell = target?.closest?.("td, th") as Cell | null;
  if (!cell || !keyNavTable(cell)) {
    // A click outside the table (a box, a button elsewhere) ends the highlight.
    if (activeCell && !(target && activeCell.closest("table")?.contains(target))) setActive(null);
    return;
  }
  // A click on an icon button or link in the cell (print, edit, delete, check box…) is not a
  // keyboard start: no blue box round the cell (Sales dashboard Actions, Dec 2026). The control
  // keeps its own focus.
  const control = target?.closest?.("a, button, input, [role=checkbox]");
  if (control && cell.contains(control)) {
    setActive(null);
    return;
  }
  // Focus without scrolling: the click already shows the cell.
  setActive(cell);
}

let installed = false;

/** Turn the keys on for the whole app (idempotent). Returns the undo. */
export function installTableKeyNav(opts: { onCopied?: (text: string) => void } = {}): () => void {
  onCopied = opts.onCopied ?? null;
  if (installed || typeof document === "undefined") return () => {};
  installed = true;
  document.addEventListener("keydown", handleKeyNavKeydown);
  document.addEventListener("pointerdown", handlePointerDown, true);
  return () => {
    installed = false;
    document.removeEventListener("keydown", handleKeyNavKeydown);
    document.removeEventListener("pointerdown", handlePointerDown, true);
    setActive(null);
  };
}
