/**
 * Street theme header on a computer:
 *  - the menu shows as many links as really fit beside the logo (measured, so a long menu
 *    never runs under the logo); the rest go under "More";
 *  - the header is tall at the top of the page, so the logo is large, and tightens once the
 *    shopper scrolls.
 * Phones have no menu row: nothing is measured there and the caller keeps its own count.
 */
import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { streetNavFit } from "./streetNavFit";

/** Kept free at the end of the menu row so the last link never touches the icons. */
const SAFETY_PX = 12;

/**
 * `ghostRef` is a hidden copy of the menu holding, in order: Home, every menu link, More,
 * All products. `columnRef` is the space the menu may use. Returns how many menu links fit,
 * or null when the menu is not shown (a phone) or cannot be measured yet.
 */
export function useStreetNavFit(
  columnRef: RefObject<HTMLElement | null>,
  ghostRef: RefObject<HTMLElement | null>,
  /** Changes when the menu's wording changes. */
  menuKey: string,
  active: boolean,
): number | null {
  const [fit, setFit] = useState<number | null>(null);

  useLayoutEffect(() => {
    const column = columnRef.current;
    const ghost = ghostRef.current;
    if (!active || !column || !ghost) {
      setFit(null);
      return;
    }
    const measure = () => {
      const widths = Array.from(ghost.children, (child) => (child as HTMLElement).offsetWidth);
      const room = column.clientWidth - SAFETY_PX;
      if (widths.length < 3 || widths[0] <= 0 || room <= 0) {
        setFit(null);
        return;
      }
      const gap = Number.parseFloat(window.getComputedStyle(ghost).columnGap) || 0;
      setFit(
        streetNavFit({
          room,
          home: widths[0],
          items: widths.slice(1, -2),
          more: widths[widths.length - 2],
          all: widths[widths.length - 1],
          gap,
        }),
      );
    };
    measure();
    // The logo loading, the window resizing and the web font arriving all change the room.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(column);
    observer?.observe(ghost);
    let live = true;
    void document.fonts?.ready.then(() => {
      if (live) measure();
    });
    return () => {
      live = false;
      observer?.disconnect();
    };
  }, [columnRef, ghostRef, menuKey, active]);

  return fit;
}

/** Scrolled past this → tight header; back above the lower mark → tall header again. */
const TIGHT_AFTER = 140;
const TALL_BEFORE = 40;

/**
 * Marks the store root `data-st-scrolled` once the shopper has scrolled, without React state
 * (scrolling never redraws the store). The two marks are far apart, so the header changing
 * height cannot flip it back and forth.
 */
export function useStreetScrolled(rootRef: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!active || !root) return;
    let frame = 0;
    const apply = () => {
      frame = 0;
      const y = window.scrollY;
      if (y > TIGHT_AFTER) root.setAttribute("data-st-scrolled", "");
      else if (y < TALL_BEFORE) root.removeAttribute("data-st-scrolled");
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      root.removeAttribute("data-st-scrolled");
    };
  }, [rootRef, active]);
}
