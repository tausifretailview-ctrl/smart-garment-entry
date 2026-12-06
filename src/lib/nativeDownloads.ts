/**
 * Android app: make every "Download" button save a file (Dec 2026, Play Store release).
 *
 * The app is a WebView. It ignores the two ways a web page saves a file:
 *  - a link with `download` and a blob:/data: address (CSV / JSON / backup exports), and
 *  - `window.saveAs`, which jsPDF `doc.save()` and SheetJS `XLSX.writeFile()` fall back to an
 *    ignored link for.
 * So the Excel / PDF / CSV buttons on about a hundred report screens did nothing in the app.
 *
 * Fixed in one place: in the app, both ways hand the file to `saveFileNative`
 * (Documents/EzzyERP, with an "Open / Send" toast). Browsers and the Windows app are not
 * touched. Import this FIRST in erpBootstrap: jsPDF reads `window.saveAs` once, when its
 * chunk loads.
 */
import { Capacitor } from "@capacitor/core";

export type NativeSaveFn = (blob: Blob, fileName: string) => Promise<unknown> | unknown;
type FetchFn = (url: string) => Promise<{ blob: () => Promise<Blob> }>;

const FILE_LINK = /^(blob:|data:)/i;

/** A link that asks to be saved as a file: `<a download href="blob:…">`. */
export function isFileDownloadLink(
  a: { hasAttribute: (n: string) => boolean; getAttribute: (n: string) => string | null } | null | undefined,
): boolean {
  return !!a && a.hasAttribute("download") && FILE_LINK.test(String(a.getAttribute("href") ?? "").trim());
}

/**
 * Route `window.saveAs`, `<a download>.click()` and taps on `<a download>` to `save`.
 * Returns a function that puts everything back (tests).
 */
export function installNativeDownloads(
  win: Window & typeof globalThis,
  save: NativeSaveFn,
  fetchFile: FetchFn = (url) => win.fetch(url),
): () => void {
  const w = win as Window & typeof globalThis & { saveAs?: unknown };
  const prevSaveAs = w.saveAs;
  w.saveAs = (data: unknown, name?: string) => {
    if (data instanceof win.Blob || data instanceof Blob) void save(data as Blob, name || "download");
  };

  const saveLink = (a: HTMLAnchorElement) => {
    const name = a.getAttribute("download") || "download";
    // Read the file now: the page usually revokes a blob: address right after the click.
    void fetchFile(String(a.getAttribute("href") ?? a.href).trim())
      .then((r) => r.blob())
      .then((blob) => save(blob, name))
      .catch(() => undefined);
  };

  const proto = win.HTMLAnchorElement.prototype;
  const originalClick = proto.click;
  proto.click = function click(this: HTMLAnchorElement) {
    if (isFileDownloadLink(this)) saveLink(this);
    else originalClick.call(this);
  };

  const onClick = (e: Event) => {
    const target = e.target as Element | null;
    const a = target?.closest?.("a[download]") as HTMLAnchorElement | null;
    if (!isFileDownloadLink(a)) return;
    e.preventDefault();
    saveLink(a!);
  };
  win.document.addEventListener("click", onClick, true);

  return () => {
    w.saveAs = prevSaveAs;
    proto.click = originalClick;
    win.document.removeEventListener("click", onClick, true);
  };
}

/** Save through the app's file plugin; a failure is told to the user, a cancel is not. */
const saveWithPlugin: NativeSaveFn = async (blob, fileName) => {
  try {
    const { saveFileNative } = await import("@/lib/nativeFiles");
    await saveFileNative(blob, fileName);
  } catch (err) {
    if ((err as Error)?.name === "AbortError") return;
    const { toast } = await import("sonner");
    toast.error("Could not save the file", { description: fileName });
  }
};

function isNativeAppNow(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

if (typeof window !== "undefined" && isNativeAppNow()) {
  installNativeDownloads(window, saveWithPlugin);
}
