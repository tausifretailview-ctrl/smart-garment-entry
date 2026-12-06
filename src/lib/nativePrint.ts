/**
 * Android app: make every "Print" button give a PDF (Dec 2026, Play Store release).
 *
 * The app is a WebView. It has no print window, so the three ways the web app prints did
 * nothing there:
 *  - react-to-print (bills, receipts, vouchers: about 40 screens) calls `print()` on a hidden frame;
 *  - reports call `window.print()` on the page itself;
 *  - some screens open a pop-up window, write the report into it and print that.
 *
 * Fixed in one place: in the app each of these lays the same print view out as it would be on
 * paper (the `@media print` styles are applied, the paper size is read from `@page`), turns it
 * into a PDF and opens Android's share sheet, where the user picks a printer app, WhatsApp or
 * Files. Browsers and the Windows app are not touched.
 *
 * New code should still prefer `deliverPdfBlob` (src/utils/mobileDocumentDelivery.ts) with a
 * real PDF; this is the safety net for print buttons.
 */
import { Capacitor } from "@capacitor/core";

export type PrintPaper = {
  format: "a4" | "a5" | "thermal";
  thermalPaper: "58mm" | "80mm";
  /** Width the print view is laid out at (CSS px at 96 dpi). */
  widthPx: number;
  /** Space around the content, as CSS padding (the PDF has no printer margins of its own). */
  margin: string;
};

export type PrintDeliver = (blob: Blob, fileName: string) => Promise<unknown> | unknown;
export type PrintToPdf = (doc: Document, frame: HTMLIFrameElement, pageStyle?: string) => Promise<Blob>;
export type NativePrintDeps = { deliver?: PrintDeliver; toPdf?: PrintToPdf };

const PX_PER_MM = 96 / 25.4;
const A4_PX = 794;
const A4_LANDSCAPE_PX = 1123;
const A5_PX = 559;

/** Receipt roots (same list as src/utils/thermalPrintPageSize.ts). */
const RECEIPT_ROOTS = [
  ".thermal-print-80mm",
  ".thermal-receipt-container",
  ".modern-thermal-receipt",
  ".kids-thermal-receipt-80mm",
  ".kids-camp-thermal-receipt-80mm",
  ".vastrakala-thermal-receipt-80mm",
  ".tvs-thermal-receipt-80mm",
  ".payment-receipt-thermal",
  ".sale-return-thermal",
].join(", ");

function lengthToMm(value: number, unit: string): number {
  switch (unit) {
    case "cm":
      return value * 10;
    case "in":
      return value * 25.4;
    case "px":
      return value / PX_PER_MM;
    default:
      return value;
  }
}

/**
 * The paper a print view is meant for, from its `@page` rule (the last one wins, as in CSS).
 * No size given: a thermal receipt is an 80 mm roll, anything else is A4.
 */
export function paperFromPageCss(cssText: string, hasReceiptRoot = false): PrintPaper {
  let size = "";
  let margin = "";
  const pageRule = /@page[^{]*\{([^}]*)\}/gi;
  for (let m = pageRule.exec(cssText); m; m = pageRule.exec(cssText)) {
    const s = /(?:^|;)\s*size\s*:\s*([^;]+)/i.exec(m[1]);
    if (s) size = s[1].replace(/!important/i, "").trim().toLowerCase();
    const mg = /(?:^|;)\s*margin\s*:\s*([^;]+)/i.exec(m[1]);
    if (mg) margin = mg[1].replace(/!important/i, "").trim();
  }
  const safeMargin = /^[\d.\s]*((\d|\.)+(mm|cm|in|px|pt)?\s*){1,4}$/i.test(margin) ? margin : "";
  const paper = (format: PrintPaper["format"], widthPx: number, thermalPaper: PrintPaper["thermalPaper"] = "80mm"): PrintPaper => ({
    format,
    thermalPaper,
    widthPx,
    margin: safeMargin || (format === "thermal" ? "0" : "10mm"),
  });

  const landscape = /\blandscape\b/.test(size);
  if (/\ba5\b/.test(size)) return paper("a5", A5_PX);
  if (/\b(a4|a3|letter|legal)\b/.test(size)) return paper("a4", landscape ? A4_LANDSCAPE_PX : A4_PX);
  const len = /([\d.]+)\s*(mm|cm|in|px)/.exec(size);
  if (len) {
    const widthMm = lengthToMm(parseFloat(len[1]), len[2]);
    if (widthMm > 0 && widthMm <= 62) return paper("thermal", Math.round(58 * PX_PER_MM), "58mm");
    if (widthMm <= 115) return paper("thermal", Math.round(80 * PX_PER_MM));
    if (widthMm <= 160) return paper("a5", A5_PX);
    return paper("a4", widthMm >= 250 ? A4_LANDSCAPE_PX : A4_PX);
  }
  if (landscape) return paper("a4", A4_LANDSCAPE_PX);
  return hasReceiptRoot ? paper("thermal", Math.round(80 * PX_PER_MM)) : paper("a4", A4_PX);
}

/**
 * What a `@media` condition becomes on paper: "all" (always applies), null (never applies),
 * or the rest of the condition (`print and (max-width: 80mm)` keeps its width test).
 */
export function mediaForPrint(mediaText: string): string | null {
  const kept: string[] = [];
  for (const raw of mediaText.split(",")) {
    const q = raw.trim().toLowerCase();
    if (!q) continue;
    const typed = /^(not\s+|only\s+)?(print|screen|all)\b\s*(?:and\s+(.*))?$/.exec(q);
    if (!typed) {
      kept.push(q);
      continue;
    }
    const [, prefix = "", type, rest] = typed;
    const negated = prefix.trim() === "not";
    const applies = type === "all" ? !negated : (type === "print") !== negated;
    if (!applies) continue;
    // `not screen and (…)` negates the whole query; on paper only the type part is known.
    if (!rest || negated) return "all";
    kept.push(rest);
  }
  return kept.length ? kept.join(", ") : null;
}

type RuleLike = {
  cssText: string;
  cssRules?: ArrayLike<RuleLike>;
  media?: { mediaText: string };
  styleSheet?: { cssRules?: ArrayLike<RuleLike> } | null;
  selectorText?: string;
};

const GROUP_RULE = /^@(supports|layer|container|scope|starting-style)\b/i;

/** The rules as CSS text, as they apply on paper (print rules unwrapped, screen rules dropped). */
export function rulesForPrint(rules: ArrayLike<RuleLike> | null | undefined): string {
  if (!rules) return "";
  let css = "";
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    if (!rule) continue;
    let inner: ArrayLike<RuleLike> | null | undefined;
    if (rule.styleSheet !== undefined) {
      // @import: take the imported rules in, under the import's own media condition.
      try {
        inner = rule.styleSheet?.cssRules;
      } catch {
        inner = null;
      }
      if (!inner) {
        css += `${rule.cssText}\n`;
        continue;
      }
    } else if (rule.media && rule.cssRules && rule.selectorText === undefined) {
      inner = rule.cssRules;
    }
    if (inner) {
      const media = rule.media?.mediaText ? mediaForPrint(rule.media.mediaText) : "all";
      if (media === null) continue;
      const body = rulesForPrint(inner);
      css += media === "all" ? body : `@media ${media}{${body}}\n`;
      continue;
    }
    if (rule.cssRules && rule.selectorText === undefined && GROUP_RULE.test(rule.cssText)) {
      const head = rule.cssText.slice(0, rule.cssText.indexOf("{"));
      css += `${head}{${rulesForPrint(rule.cssRules)}}\n`;
      continue;
    }
    css += `${rule.cssText}\n`;
  }
  return css;
}

/**
 * Make a document look as it prints: every style sheet is replaced by its print version.
 * A sheet that cannot be read (another site's fonts) is left as it is.
 */
export function emulatePrintMedia(doc: Document): void {
  const nodes = Array.from(doc.querySelectorAll<HTMLStyleElement | HTMLLinkElement>('style, link[rel~="stylesheet"]'));
  for (const node of nodes) {
    if (node.hasAttribute("data-print-view")) continue;
    let rules: ArrayLike<RuleLike> | null = null;
    try {
      rules = (node.sheet?.cssRules as unknown as ArrayLike<RuleLike>) ?? null;
    } catch {
      rules = null;
    }
    if (!rules) continue;
    const nodeMedia = node.getAttribute("media");
    const media = nodeMedia ? mediaForPrint(nodeMedia) : "all";
    const style = doc.createElement("style");
    style.setAttribute("data-print-view", "true");
    const css = media === null ? "" : rulesForPrint(rules);
    style.textContent = media === null || media === "all" ? css : `@media ${media}{${css}}`;
    node.replaceWith(style);
  }
  doc.documentElement.classList.remove("dark");
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Pictures and fonts of the print view, but never longer than `timeoutMs`. */
async function waitForAssets(doc: Document, timeoutMs = 3000): Promise<void> {
  const images = Array.from(doc.images).filter((img) => !img.complete);
  const loaded = Promise.all([
    ...images.map((img) => new Promise<void>((resolve) => {
      img.addEventListener("load", () => resolve(), { once: true });
      img.addEventListener("error", () => resolve(), { once: true });
    })),
    doc.fonts?.ready?.then(() => undefined).catch(() => undefined),
  ]);
  await Promise.race([loaded, sleep(timeoutMs)]);
}

function printViewCss(paper: PrintPaper): string {
  return [
    "html, body { background: #fff !important; height: auto !important; min-height: 0 !important; overflow: visible !important; }",
    `body { margin: 0 !important; padding: ${paper.margin} !important; box-sizing: border-box !important; width: ${paper.widthPx}px !important; }`,
  ].join("\n");
}

/** Lay the frame's document out for its paper and turn it into a PDF. */
export const printDocumentToPdf: PrintToPdf = async (doc, frame, pageStyle) => {
  emulatePrintMedia(doc);
  const cssText = `${Array.from(doc.querySelectorAll("style")).map((s) => s.textContent ?? "").join("\n")}\n${pageStyle ?? ""}`;
  const paper = paperFromPageCss(cssText, !!doc.querySelector(RECEIPT_ROOTS));

  frame.setAttribute("width", `${paper.widthPx}px`);
  frame.style.width = `${paper.widthPx}px`;
  // Short on purpose: a pop-up written without a doctype stretches its body to the frame's
  // height, which added an empty page after a short report.
  frame.setAttribute("height", "40px");
  frame.style.height = "40px";
  const style = doc.createElement("style");
  style.setAttribute("data-print-view", "true");
  style.textContent = printViewCss(paper);
  doc.head.appendChild(style);

  await waitForAssets(doc);
  await sleep(60);
  const { captureElementToPdfBlob, HTML2CANVAS_BASELINE_FIX_CSS } = await import("@/utils/invoiceElementToPdf");
  // html2canvas measures text baselines in the APP's page with a 1x1 <img>; Tailwind makes
  // images blocks there, which drew every line of text a few px low (onto the row lines).
  const appDoc = frame.ownerDocument;
  const baselineFix = appDoc.createElement("style");
  baselineFix.textContent = HTML2CANVAS_BASELINE_FIX_CSS;
  appDoc.head.appendChild(baselineFix);
  try {
    return await captureElementToPdfBlob(doc.body, {
      pageFormat: paper.format,
      thermalPaper: paper.thermalPaper,
      mobileOptimized: true,
    });
  } finally {
    baselineFix.remove();
  }
};

const shareWithPlugin: PrintDeliver = async (blob, fileName) => {
  const { deliverPdfBlob } = await import("@/utils/mobileDocumentDelivery");
  await deliverPdfBlob(blob, fileName);
};

export function printFileName(title: string | undefined | null): string {
  const base = Array.from(String(title ?? ""))
    .map((ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? " " : ch))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${base || "Print"}.pdf`;
}

let active: Required<NativePrintDeps> | null = null;

/** True in the Android app (after `installNativePrint`): print buttons make a PDF. */
export function isNativePrintActive(): boolean {
  return active !== null;
}

/** One print view → PDF → share sheet, with a "making the PDF" note while it works. */
async function printFrame(frame: HTMLIFrameElement, pageStyle: string | undefined, title: string | undefined): Promise<void> {
  const deps = active;
  const doc = frame.contentDocument;
  if (!deps || !doc) return;
  const { toast } = await import("sonner");
  const note = toast.loading("Making the PDF…");
  try {
    const blob = await deps.toPdf(doc, frame, pageStyle);
    toast.dismiss(note);
    await deps.deliver(blob, printFileName(title || doc.title));
  } catch (err) {
    toast.dismiss(note);
    if ((err as Error)?.name === "AbortError") return;
    toast.error("Could not make the PDF", { description: "Please try again." });
  }
}

/** react-to-print's print step in the app (see useGuardedReactToPrint). */
export function printIframeNative(frame: HTMLIFrameElement, pageStyle?: string, title?: string): Promise<void> {
  return printFrame(frame, pageStyle, title);
}

function hiddenFrame(doc: Document): HTMLIFrameElement {
  const frame = doc.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.setAttribute("data-native-print", "true");
  frame.style.cssText = `position:absolute;left:-10000px;top:-10000px;width:${A4_PX}px;height:40px;border:0;visibility:hidden;`;
  doc.body.appendChild(frame);
  return frame;
}

/** A copy of the page, without scripts, for `window.print()` on the page itself. */
function copyPageInto(win: Window, frame: HTMLIFrameElement): void {
  const src = win.document;
  const head = Array.from(src.querySelectorAll<HTMLElement>('style, link[rel~="stylesheet"]'))
    .map((node) => {
      if (node.tagName === "STYLE" && !node.textContent) {
        // Rules added from code (no text in the tag): write them out.
        try {
          const rules = (node as HTMLStyleElement).sheet?.cssRules;
          if (rules) return `<style>${Array.from(rules).map((r) => r.cssText).join("\n")}</style>`;
        } catch {
          /* leave the tag as it is */
        }
      }
      return node.outerHTML;
    })
    .join("\n");

  const body = src.body.cloneNode(true) as HTMLElement;
  const liveFields = src.body.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select");
  body.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select").forEach((field, i) => {
    const live = liveFields[i];
    if (!live) return;
    if (field.tagName === "TEXTAREA") field.textContent = live.value;
    else if (field.tagName === "SELECT") {
      Array.from((field as HTMLSelectElement).options).forEach((o, j) => {
        if (j === (live as HTMLSelectElement).selectedIndex) o.setAttribute("selected", "");
        else o.removeAttribute("selected");
      });
    } else if ((live as HTMLInputElement).type === "checkbox" || (live as HTMLInputElement).type === "radio") {
      if ((live as HTMLInputElement).checked) field.setAttribute("checked", "");
      else field.removeAttribute("checked");
    } else field.setAttribute("value", live.value);
  });
  const liveCanvases = src.body.querySelectorAll("canvas");
  body.querySelectorAll("canvas").forEach((canvas, i) => {
    try {
      const img = src.createElement("img");
      img.src = liveCanvases[i].toDataURL("image/png");
      img.style.cssText = canvas.style.cssText;
      img.width = liveCanvases[i].clientWidth;
      img.height = liveCanvases[i].clientHeight;
      canvas.replaceWith(img);
    } catch {
      /* a canvas that cannot be read stays empty */
    }
  });
  // The app's own bars and messages are not part of the printed page.
  body.querySelectorAll("script, noscript, iframe, nav, [data-sonner-toaster]").forEach((el) => el.remove());

  const idoc = frame.contentDocument!;
  idoc.open();
  idoc.write(
    `<!DOCTYPE html><html class="${src.documentElement.className}"><head><meta charset="utf-8"><title></title>${head}</head>` +
      `<body class="${src.body.className}">${body.innerHTML}</body></html>`,
  );
  idoc.close();
  idoc.title = src.title;
}

async function waitForSheets(doc: Document, timeoutMs = 4000): Promise<void> {
  const links = Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]')).filter((l) => !l.sheet);
  if (!links.length) return;
  await Promise.race([
    Promise.all(links.map((l) => new Promise<void>((resolve) => {
      l.addEventListener("load", () => resolve(), { once: true });
      l.addEventListener("error", () => resolve(), { once: true });
    }))),
    sleep(timeoutMs),
  ]);
}

/**
 * In the Android app: `window.print()`, a blank pop-up that is written into and printed, and a
 * pop-up opened on a blob:/data: file all end as a file the user can open or send.
 * Returns a function that puts everything back (tests).
 */
export function installNativePrint(win: Window & typeof globalThis, deps: NativePrintDeps = {}): () => void {
  const previous = active;
  active = { deliver: deps.deliver ?? shareWithPlugin, toPdf: deps.toPdf ?? printDocumentToPdf };
  const originalPrint = win.print;
  const originalOpen = win.open;
  let pagePrintBusy = false;

  win.print = () => {
    if (pagePrintBusy) return;
    pagePrintBusy = true;
    const frame = hiddenFrame(win.document);
    void (async () => {
      try {
        copyPageInto(win, frame);
        await waitForSheets(frame.contentDocument!);
        await printFrame(frame, undefined, win.document.title);
      } finally {
        frame.remove();
        pagePrintBusy = false;
      }
    })();
  };

  const openPrintWindow = (): Window => {
    const frame = hiddenFrame(win.document);
    let closed = false;
    let printing: Promise<void> | null = null;
    const remove = () => {
      closed = true;
      frame.remove();
    };
    const overrides: Record<string, unknown> = {
      print: () => {
        if (closed || printing) return;
        printing = (async () => {
          await waitForSheets(frame.contentDocument!);
          await printFrame(frame, undefined, frame.contentDocument?.title);
          try {
            frame.contentWindow?.dispatchEvent(new Event("afterprint"));
          } catch {
            /* the frame is already gone */
          }
        })().finally(() => {
          printing = null;
        });
      },
      // Pages close the pop-up right after print(): wait for the PDF first.
      close: () => {
        if (printing) void printing.finally(remove);
        else remove();
      },
      focus: () => undefined,
      blur: () => undefined,
    };
    return new Proxy({} as Window, {
      get(_t, prop: string) {
        if (prop === "closed") return closed;
        if (prop in overrides) return overrides[prop];
        const target = frame.contentWindow as unknown as Record<string, unknown> | null;
        if (!target) return undefined;
        const value = target[prop];
        return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
      set(_t, prop: string, value) {
        const target = frame.contentWindow as unknown as Record<string, unknown> | null;
        if (target) target[prop] = value;
        return true;
      },
    });
  };

  win.open = ((url?: string | URL, target?: string, features?: string) => {
    const href = url == null ? "" : String(url).trim();
    if (href === "" || href.toLowerCase() === "about:blank") return openPrintWindow();
    if (/^(blob:|data:)/i.test(href)) {
      // A made file shown in a new window (ledger PDF): hand it to the app instead.
      const deliver = active?.deliver ?? shareWithPlugin;
      void win
        .fetch(href)
        .then((r) => r.blob())
        .then(async (blob) => {
          if (blob.type === "application/pdf") return deliver(blob, printFileName(win.document.title));
          const { deliverFileBlob } = await import("@/utils/mobileDocumentDelivery");
          return deliverFileBlob(blob, "download", blob.type || "application/octet-stream");
        })
        .catch(() => undefined);
      // Nothing more to do with this window: hand back one that is already closed.
      const done = openPrintWindow();
      done.close();
      return done;
    }
    return originalOpen.call(win, url as string, target, features);
  }) as typeof win.open;

  return () => {
    win.print = originalPrint;
    win.open = originalOpen;
    active = previous;
  };
}

function isNativeAppNow(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

if (typeof window !== "undefined" && isNativeAppNow()) {
  installNativePrint(window);
}
