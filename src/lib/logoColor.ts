/**
 * The shop's colour, read from its logo. Pure (no DOM): it takes the logo's
 * pixels (RGBA bytes, as a canvas gives them) and returns the strongest colour
 * in them, or null for a black / white / grey logo.
 *
 * Used by the public store (Street and Zari themes) when the shop has not
 * picked an accent colour, and by Website → Store profile to show that colour.
 */

const HUE_BUCKETS = 18; // 20° each
/** Below this a pixel is grey, white or black, not a colour. */
const MIN_CHROMA = 0.2;
/** Coloured pixels must be at least this share of the logo, or a stray dot would win. */
const MIN_COLOURED_SHARE = 0.015;

function hueOf(r: number, g: number, b: number, max: number, min: number): number {
  const d = max - min;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function hex2(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
}

export function pickLogoColor(pixels: ArrayLike<number> | null | undefined): string | null {
  if (!pixels || pixels.length < 4) return null;
  const weight = new Float64Array(HUE_BUCKETS);
  const red = new Float64Array(HUE_BUCKETS);
  const green = new Float64Array(HUE_BUCKETS);
  const blue = new Float64Array(HUE_BUCKETS);
  let solid = 0;
  let coloured = 0;

  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue; // see-through background
    solid += 1;
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const chroma = (max - min) / 255;
    if (chroma < MIN_CHROMA) continue;
    coloured += 1;
    const bucket = Math.min(HUE_BUCKETS - 1, Math.floor(hueOf(r, g, b, max, min) / (360 / HUE_BUCKETS)));
    // Squared, so the vivid ink of the logo outweighs a large pale wash of the same hue.
    const w = chroma * chroma;
    weight[bucket] += w;
    red[bucket] += r * w;
    green[bucket] += g * w;
    blue[bucket] += b * w;
  }

  if (solid === 0 || coloured / solid < MIN_COLOURED_SHARE) return null;
  let best = 0;
  for (let i = 1; i < HUE_BUCKETS; i += 1) if (weight[i] > weight[best]) best = i;
  if (weight[best] <= 0) return null;
  return `#${hex2(red[best] / weight[best])}${hex2(green[best] / weight[best])}${hex2(blue[best] / weight[best])}`;
}

/** Side of the small square the logo is drawn into before its pixels are read. */
export const LOGO_COLOR_SAMPLE_PX = 64;

/**
 * Read a logo's colour in the browser. Any failure (no logo, a host that does
 * not allow reading the picture, a broken file) gives null.
 */
export async function readLogoColor(url: string | null | undefined): Promise<string | null> {
  const src = (url || "").trim();
  if (!src || typeof document === "undefined") return null;
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    // A copy the page's own <img> has not cached without the cross-origin header.
    img.src = src.startsWith("data:") || src.startsWith("blob:") ? src : `${src}${src.includes("?") ? "&" : "?"}tint=1`;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("logo did not load"));
    });
    const canvas = document.createElement("canvas");
    canvas.width = LOGO_COLOR_SAMPLE_PX;
    canvas.height = LOGO_COLOR_SAMPLE_PX;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, LOGO_COLOR_SAMPLE_PX, LOGO_COLOR_SAMPLE_PX);
    return pickLogoColor(ctx.getImageData(0, 0, LOGO_COLOR_SAMPLE_PX, LOGO_COLOR_SAMPLE_PX).data);
  } catch {
    return null;
  }
}
