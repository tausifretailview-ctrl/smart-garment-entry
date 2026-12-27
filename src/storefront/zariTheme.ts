/**
 * "Zari" store theme: colours and small wording helpers. No DOM here, so it is
 * tested on its own (zariTheme.test.ts).
 *
 * The theme takes its colour from the shop's accent colour (Website → Store
 * profile), else from the shop's logo. A shop with neither gets the theme's
 * own deep rose. The Street theme uses the same colours (streetBrandPalette).
 */

/** Deep rose used until the shop picks its own accent colour. */
export const ZARI_DEFAULT_ACCENT = "#b3124f";
const ZARI_INK = "#2b1a20";

/**
 * Colours a shop holds without having chosen them: the starting value of the
 * colour box in Website → Shop profile, and the store's fallback gold.
 */
const UNCHOSEN_ACCENTS = new Set(["#2563eb", "#e2a33b"]);

function parseHex(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(rgb: [number, number, number]): string {
  return `#${rgb.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0")).join("")}`;
}

/** The accent colour the shop picked in Website → Store profile, or null when it never picked one. */
export function chosenAccent(shopAccent: string | null | undefined): string | null {
  const raw = (shopAccent || "").trim().toLowerCase();
  return parseHex(raw) && !UNCHOSEN_ACCENTS.has(raw) ? raw : null;
}

/**
 * The store's own colour: the accent the shop picked, else the colour read from its logo
 * (src/lib/logoColor.ts), else null (the theme keeps its own colours).
 */
export function storeBrandColor(
  shopAccent: string | null | undefined,
  logoColor?: string | null,
): string | null {
  const logo = (logoColor || "").trim().toLowerCase();
  return chosenAccent(shopAccent) ?? (parseHex(logo) ? logo : null);
}

/**
 * The accent colour Website → Store profile stores. "From the logo" stores no colour, but
 * leaves an untouched starting colour as it is (the Classic theme still shows it). A colour
 * picked by hand that happens to be one of the "not chosen" values is nudged by one step, so
 * it counts as picked.
 */
export function storeAccentToSave(
  fromLogo: boolean,
  accent: string | null | undefined,
  stored: string | null | undefined,
): string | null {
  if (fromLogo) return chosenAccent(stored) ? null : stored ?? null;
  const picked = (accent || "").trim();
  if (!parseHex(picked)) return stored ?? null;
  if (!UNCHOSEN_ACCENTS.has(picked.toLowerCase())) return picked;
  const rgb = parseHex(picked)!;
  return toHex([rgb[0], rgb[1], rgb[2] + 1]);
}

/** The shop's accent colour when it chose one, else its logo's colour, else the theme's rose. */
export function zariAccent(shopAccent: string | null | undefined, logoColor?: string | null): string {
  return storeBrandColor(shopAccent, logoColor) ?? ZARI_DEFAULT_ACCENT;
}

/** Mix a colour towards black (amount 0–1). */
export function zariShade(hex: string, amount: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const keep = 1 - Math.max(0, Math.min(1, amount));
  return toHex([rgb[0] * keep, rgb[1] * keep, rgb[2] * keep]);
}

function luminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** White on a dark accent, dark ink on a light one (a yellow or pale accent stays readable). */
export function zariOnAccent(accent: string): string {
  return contrast(accent, "#ffffff") >= contrast(accent, ZARI_INK) ? "#ffffff" : ZARI_INK;
}

/** Blend two colours; `share` (0–1) is how much of the first one is in the result. */
export function zariMix(first: string, second: string, share: number): string {
  const a = parseHex(first);
  const b = parseHex(second);
  if (!a || !b) return first;
  const w = Math.max(0, Math.min(1, share));
  return toHex([a[0] * w + b[0] * (1 - w), a[1] * w + b[1] * (1 - w), a[2] * w + b[2] * (1 - w)]);
}

export type ZariPalette = {
  accent: string;
  /** Darker accent for text on white (script lines, prices, links). */
  deep: string;
  /** Text colour on top of the accent (notice bar, buttons). */
  onAccent: string;
  /** Very light wash of the accent: photo panels, footer, soft bands. */
  tint: string;
  /** Near-black with a little of the accent: dark bands with white text. */
  night: string;
};

export function zariPalette(shopAccent: string | null | undefined, logoColor?: string | null): ZariPalette {
  const accent = zariAccent(shopAccent, logoColor);
  // Text on white needs 4.5:1; darken a light accent until it gets there.
  let deep = zariShade(accent, 0.18);
  for (let step = 0; step < 8 && contrast(deep, "#ffffff") < 4.5; step += 1) deep = zariShade(deep, 0.15);
  return {
    accent,
    deep,
    onAccent: zariOnAccent(accent),
    tint: zariMix(accent, "#fff8f3", 0.06),
    night: zariMix(deep, "#1a0d12", 0.34),
  };
}

/**
 * Street theme colours taken from the shop (accent colour, else logo colour). Null when the shop
 * has neither: Street then stays black and white, as it always was.
 */
export function streetBrandPalette(
  shopAccent: string | null | undefined,
  logoColor?: string | null,
): ZariPalette | null {
  return storeBrandColor(shopAccent, logoColor) ? zariPalette(shopAccent, logoColor) : null;
}

/** Company words that stay in capitals in a title-cased name ("Studio LLP", not "Studio Llp"). */
const COMPANY_WORDS = new Set(["LLP", "PVT", "LTD", "OPC", "INC", "LLC"]);

/**
 * Shop name for the script logo. Script capitals in a row cannot be read, so a
 * name typed in capitals is shown in title case; initials of one or two letters
 * ("KS", "RK") and company words ("LLP", "PVT", "LTD") stay as they are.
 */
export function zariWordmark(name: string | null | undefined): string {
  const clean = (name || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean !== clean.toUpperCase() || !/[A-Z]/.test(clean)) return clean;
  return clean
    .split(" ")
    .map((word) =>
      word.replace(/[^A-Z]/g, "").length <= 2 || COMPANY_WORDS.has(word.replace(/[^A-Z]/g, ""))
        ? word
        : word.charAt(0) + word.slice(1).toLowerCase(),
    )
    .join(" ");
}

/** Town line under the script shop name: the address's last parts without the PIN code. */
export function zariTagline(location: string | null | undefined): string | null {
  const clean = (location || "")
    .replace(/\b\d{6}\b/g, "")
    .split("·")
    .map((part) => part.replace(/[\s,.-]+$/g, "").trim())
    .filter(Boolean)
    .join(" · ");
  return clean || null;
}

export type ZariTrustIcon = "live" | "upi" | "chat" | "pin" | "spark";
export type ZariTrustItem = { icon: ZariTrustIcon; title: string; sub: string };

/**
 * The four promises under the banner. Each is something the store really does
 * (live stock, online payment, WhatsApp, a shop to visit) — nothing the shop has not set up.
 */
export function zariTrustItems(facts: { upi: boolean; whatsapp: boolean; location: string | null }): ZariTrustItem[] {
  const items: Array<ZariTrustItem | null> = [
    { icon: "live", title: "Live stock", sub: "Sizes shown as they are in the shop" },
    facts.upi ? { icon: "upi", title: "Secure online payment", sub: "Pay safely before we ship" } : null,
    facts.whatsapp ? { icon: "chat", title: "WhatsApp support", sub: "Ask us anything before you buy" } : null,
    facts.location ? { icon: "pin", title: "Visit our store", sub: facts.location } : null,
    { icon: "spark", title: "New styles often", sub: "Fresh pieces added regularly" },
  ];
  return items.filter((item): item is ZariTrustItem => item !== null).slice(0, 4);
}

/** Google Maps search link for the shop's address. */
export function zariMapsUrl(address: string | null | undefined): string | null {
  const clean = (address || "").replace(/\s+/g, " ").trim();
  return clean ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(clean)}` : null;
}

/** Words for the large running band: the shop's menu names, or its own name when it has few. */
export function zariBandWords(navLabels: string[], shopName: string): string[] {
  const seen = new Set<string>();
  const words = navLabels
    .map((label) => label.replace(/\s+/g, " ").trim())
    .filter((label) => {
      const key = label.toLowerCase();
      if (!label || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 8);
  if (words.length >= 3) return words;
  const name = shopName.trim();
  return name ? [name, "New arrivals", ...words, "Shop the collection"] : [];
}
