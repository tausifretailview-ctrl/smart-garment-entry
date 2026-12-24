import type { KeyboardEvent } from "react";

const FIELD_SELECTOR = [
  'input:not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]):not(:disabled)',
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  '[role="combobox"]:not(:disabled)',
  'button[type="submit"]:not(:disabled)',
].join(", ");

const TYPING_INPUT_SKIP = new Set(["checkbox", "radio", "submit", "button", "reset", "file", "image"]);

function isVisible(el: HTMLElement) {
  return el.offsetParent !== null && el.tabIndex !== -1 && !el.closest('[aria-hidden="true"]');
}

/**
 * Form onKeyDown: Enter moves the cursor to the next field (like Tab) instead of
 * saving the form. On the last field it lands on the Save button, so one more
 * Enter saves. In a multi-line box, Shift+Enter still makes a new line.
 * Ctrl/Cmd+Enter keeps the browser's normal behaviour (quick save).
 */
export function handleEnterToNextField(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "Enter" || e.defaultPrevented) return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;

  const target = e.target as HTMLElement;
  const container = e.currentTarget;
  // Popovers/dropdowns render outside the form in the page; leave their Enter alone.
  if (!container.contains(target)) return;

  const tag = target.tagName;
  if (tag === "TEXTAREA") {
    if (e.shiftKey) return;
  } else if (tag === "INPUT") {
    if (TYPING_INPUT_SKIP.has((target as HTMLInputElement).type)) return;
  } else if (tag !== "SELECT") {
    return;
  }

  e.preventDefault();
  const fields = Array.from(container.querySelectorAll<HTMLElement>(FIELD_SELECTOR))
    .filter((el) => el === target || isVisible(el))
    // Keep page order (some engines group results per selector).
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const next = fields[fields.indexOf(target) + 1];
  if (next) {
    next.focus();
    if (next instanceof HTMLInputElement && typeof next.select === "function" && next.type !== "date" && next.type !== "number") {
      try { next.select(); } catch { /* some input types cannot select */ }
    }
  }
}
