/**
 * "Zari" store theme: scroll effects (see ZariParts.tsx for the page parts and
 * zari-storefront.css for what the marks below do).
 */
import { useEffect, useLayoutEffect, type RefObject } from "react";

/** Fade and rise in: headings and blocks that do not sit in a sideways scroller. */
const RISE =
  ".st-section-head, .st-promo, .st-feature-card, .zr-trust-item, .zr-social-frame, .zr-visit-card, .zr-visit-form, .zr-footer-col, .zr-more";
/**
 * Fade and grow in: cards, including those in sideways rows. A card that moved
 * down would stick out of its row and let the row scroll up and down.
 */
const GROW = ".st-card, .st-cat, .st-reel";

function prefersCalm(): boolean {
  try {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  } catch {
    return false;
  }
}

/**
 * Scroll effects for the Zari theme, written straight to the page (no React state,
 * so scrolling never redraws the store):
 *  - `--zr-progress` (0–1) on the root: how far down the page the shopper is;
 *  - `data-zr-scrolled` / `data-zr-deep` on the root: the header tightens, "back to top" shows;
 *  - blocks marked `data-zr-reveal` get `data-zr-in` the first time they come on screen.
 * With "reduce motion" switched on in the device, nothing is hidden or animated.
 */
export function useZariMotion(rootRef: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!active || !root) return;
    let frame = 0;
    const apply = () => {
      frame = 0;
      const y = window.scrollY;
      const room = document.documentElement.scrollHeight - window.innerHeight;
      root.style.setProperty("--zr-progress", room > 0 ? Math.min(1, Math.max(0, y / room)).toFixed(4) : "0");
      root.toggleAttribute("data-zr-scrolled", y > 60);
      root.toggleAttribute("data-zr-deep", y > 700);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      root.style.removeProperty("--zr-progress");
      root.removeAttribute("data-zr-scrolled");
      root.removeAttribute("data-zr-deep");
    };
  }, [rootRef, active]);

  // Layout effect + MutationObserver (a microtask): new blocks are marked before the browser
  // paints them, so nothing flashes fully visible and then fades in.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!active || !root || prefersCalm() || typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute("data-zr-in", "");
          seen.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -6% 0px" },
    );
    const mark = (selector: string, kind: "rise" | "grow") => {
      root.querySelectorAll<HTMLElement>(selector).forEach((el) => {
        if (el.hasAttribute("data-zr-reveal")) return;
        el.setAttribute("data-zr-reveal", kind);
        // Neighbours follow one another instead of all arriving at once.
        const place = el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0;
        el.style.setProperty("--zr-delay", `${(place % 6) * 70}ms`);
        seen.observe(el);
      });
    };
    const markAll = () => {
      mark(RISE, "rise");
      mark(GROW, "grow");
    };
    root.setAttribute("data-zr-motion", "");
    markAll();
    const added = new MutationObserver(markAll);
    added.observe(root, { childList: true, subtree: true });
    return () => {
      added.disconnect();
      seen.disconnect();
      root.removeAttribute("data-zr-motion");
      root.querySelectorAll<HTMLElement>("[data-zr-reveal]").forEach((el) => {
        el.removeAttribute("data-zr-reveal");
        el.removeAttribute("data-zr-in");
        el.style.removeProperty("--zr-delay");
      });
    };
  }, [rootRef, active]);
}
