/** True when a modal/popover should block global shortcuts (not POS line-item focus). */
export function isGlobalShortcutBlocked(): boolean {
  return !!document.querySelector(
    '[role="dialog"], [role="alertdialog"], ' +
      '[data-radix-popper-content-wrapper], ' +
      '[data-state="open"][role="menu"], ' +
      '[data-state="open"][role="listbox"]',
  );
}

/**
 * POS F1–F11: is a dialog or pop-up really open? One that is closing (data-state="closed" while it
 * fades out) does not count, so F1 right after picking a customer from the list saves the bill.
 * Before, the list's pop-up wrapper stayed in the page for its closing animation and the key was
 * dropped (Dec 2026; the POS redraw loop had been hiding it by finishing the animation sooner).
 */
export function isPosFKeyBlocked(root: ParentNode = document): boolean {
  if (root.querySelector('[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"])')) {
    return true;
  }
  for (const wrapper of root.querySelectorAll("[data-radix-popper-content-wrapper]")) {
    if (wrapper.firstElementChild?.getAttribute("data-state") !== "closed") return true;
  }
  return false;
}

/** True when focus is in a field that should receive keystrokes (barcode / typing). */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest("[contenteditable='true']"));
}

export function isPosSalesRoute(pathname: string): boolean {
  return /\/pos-sales(\/|$)/.test(pathname);
}
