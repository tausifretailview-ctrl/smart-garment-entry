/**
 * Shop logos (and other pictures) in bill PDFs are drawn by html2canvas, which downloads
 * each picture again on its own. On a weak shop or phone connection that download can
 * end early: the JPEG is only half there and the PDF shows the top of the logo with a
 * flat grey block over the rest (REHMANI NX COLLECTION WhatsApp bill, 27 Dec 2026).
 *
 * Before a capture we download every picture of the bill ourselves, check that the file
 * arrived whole (size, end-of-file marker, decodes), retry when it did not, and hand
 * html2canvas the checked copy as a data URL. A picture that stays broken is hidden, so
 * the bill never carries a grey box. Checked copies are kept for the session, so the
 * logo is downloaded once, not on every bill.
 */

const FETCH_TIMEOUT_MS = 6000;
const MAX_ATTEMPTS = 3;
const CACHE_LIMIT = 30;

export type InlineImageResult =
  | { status: "ok"; dataUrl: string }
  /** File came back, but cut short or not a picture every time. */
  | { status: "broken" }
  /** Could not be downloaded here (CORS, offline): leave it to html2canvas as before. */
  | { status: "unavailable" };

const verifiedCache = new Map<string, string>();

/** True when the bytes hold a whole JPEG / PNG / GIF / WebP file (other types: true). */
export function isCompleteImageBytes(bytes: Uint8Array): boolean {
  const n = bytes.length;
  if (n < 8) return false;
  // JPEG: FF D8 … FF D9. Some cameras add padding after the end marker.
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const from = Math.max(2, n - 64);
    for (let i = n - 2; i >= from; i--) {
      if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) return true;
    }
    return false;
  }
  // PNG: ends with the IEND chunk (+ 4 byte CRC).
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const from = Math.max(8, n - 32);
    for (let i = n - 8; i >= from; i--) {
      if (bytes[i] === 0x49 && bytes[i + 1] === 0x45 && bytes[i + 2] === 0x4e && bytes[i + 3] === 0x44) {
        return true;
      }
    }
    return false;
  }
  // GIF: ends with the 0x3B trailer.
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return bytes[n - 1] === 0x3b;
  }
  // WebP: RIFF size field = file length - 8.
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    const riffSize = bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24);
    return riffSize + 8 <= n;
  }
  return true;
}

function withCacheBuster(url: string, attempt: number): string {
  if (attempt < 2) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}pdfretry=${Date.now()}`;
}

function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

async function decodes(dataUrl: string): Promise<boolean> {
  if (typeof Image === "undefined") return true;
  const img = new Image();
  img.src = dataUrl;
  try {
    if (typeof img.decode === "function") await img.decode();
    else
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("decode failed"));
      });
    return img.naturalWidth > 0 && img.naturalHeight > 0;
  } catch {
    return false;
  }
}

/** Download one picture, retrying until it arrives whole. */
export async function fetchVerifiedImage(url: string): Promise<InlineImageResult> {
  const cached = verifiedCache.get(url);
  if (cached) return { status: "ok", dataUrl: cached };
  if (typeof fetch !== "function") return { status: "unavailable" };

  let gotResponse = false;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
    try {
      const res = await fetch(withCacheBuster(url, attempt), {
        mode: "cors",
        credentials: "omit",
        // A cut-short copy can sit in the browser cache: skip it after the first try.
        cache: attempt === 0 ? "default" : "reload",
        signal: controller?.signal,
      });
      if (!res.ok) {
        gotResponse = true;
        continue;
      }
      gotResponse = true;
      const bytes = new Uint8Array(await res.arrayBuffer());
      const declared = Number(res.headers.get("content-length") || 0);
      const encoded = Boolean(res.headers.get("content-encoding"));
      if (!encoded && declared > 0 && bytes.length < declared) continue;
      if (!isCompleteImageBytes(bytes)) continue;
      const mime = (res.headers.get("content-type") || "image/png").split(";")[0].trim();
      const dataUrl = bytesToDataUrl(bytes, mime.startsWith("image/") ? mime : "image/png");
      if (!(await decodes(dataUrl))) continue;
      if (verifiedCache.size >= CACHE_LIMIT) {
        const oldest = verifiedCache.keys().next().value;
        if (oldest !== undefined) verifiedCache.delete(oldest);
      }
      verifiedCache.set(url, dataUrl);
      return { status: "ok", dataUrl };
    } catch {
      // Network error / timeout / CORS — try again.
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return gotResponse ? { status: "broken" } : { status: "unavailable" };
}

function isRemoteSrc(src: string): boolean {
  return /^https?:\/\//i.test(src);
}

/** Collect the remote picture URLs inside an element (logo, QR from a URL, etc.). */
export function collectRemoteImageUrls(root: HTMLElement): string[] {
  const urls = new Set<string>();
  root.querySelectorAll("img").forEach((img) => {
    const src = img.currentSrc || img.getAttribute("src") || "";
    if (isRemoteSrc(src)) urls.add(src);
  });
  return Array.from(urls);
}

/** Download and check every remote picture of the bill before html2canvas runs. */
export async function prepareInlineImages(root: HTMLElement): Promise<Map<string, InlineImageResult>> {
  const urls = collectRemoteImageUrls(root);
  const results = await Promise.all(urls.map(async (u) => [u, await fetchVerifiedImage(u)] as const));
  return new Map(results);
}

/**
 * In the html2canvas clone: swap each checked picture for its data URL (and wait until it
 * is decoded, so layout stays the same), hide pictures that never arrived whole.
 */
export async function applyInlineImagesToClone(
  clonedRoot: HTMLElement,
  prepared: Map<string, InlineImageResult>,
): Promise<void> {
  if (prepared.size === 0) return;
  const waits: Promise<unknown>[] = [];
  clonedRoot.querySelectorAll("img").forEach((img) => {
    const src = img.currentSrc || img.getAttribute("src") || "";
    const result = prepared.get(src);
    if (!result) return;
    if (result.status === "ok") {
      img.removeAttribute("srcset");
      img.removeAttribute("crossorigin");
      img.setAttribute("src", result.dataUrl);
      if (typeof img.decode === "function") waits.push(img.decode().catch(() => undefined));
    } else if (result.status === "broken") {
      img.style.visibility = "hidden";
    }
  });
  await Promise.all(waits);
}

/** For tests. */
export function __clearVerifiedImageCacheForTests(): void {
  verifiedCache.clear();
}
