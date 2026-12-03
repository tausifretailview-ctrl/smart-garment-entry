/** URL/version normalization for edge functions (must match src/lib/whatsappApiUrl.ts). */

export function normalizeWhatsAppApiBaseUrl(url: string): string {
  let normalized = url.trim();
  if (!normalized) return "";

  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  try {
    const parsed = new URL(normalized);
    const protocol = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    const port =
      parsed.port &&
      !((protocol === "https:" && parsed.port === "443") || (protocol === "http:" && parsed.port === "80"))
        ? `:${parsed.port}`
        : "";
    let path = parsed.pathname.replace(/\/+$/, "");
    if (path && path !== "/") {
      path = path.toLowerCase();
    } else {
      path = "";
    }
    return `${protocol}//${host}${port}${path}`;
  } catch {
    return normalized.toLowerCase().replace(/\/+$/, "");
  }
}

export function normalizeWhatsAppApiVersion(raw: string | null | undefined): string {
  const v = (raw || "v21.0").trim().replace(/^\/+/, "");
  return v.toLowerCase();
}

/**
 * True when `url` is an https link to a public host. A file link sent by the caller is fetched
 * by this server (WappConnect / gateway sends), so it must not point at the server's own network:
 * no http, no login in the link, no localhost / *.local / *.internal names and no private,
 * loopback or link-local IP address.
 */
export function isPublicHttpsUrl(url: string | null | undefined): boolean {
  const raw = String(url ?? "").trim();
  if (!raw) return false;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host || (!host.includes(".") && !host.includes(":"))) return false; // single-label name
  if (host === "localhost" || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(host)) return false;

  // IPv6 literal: only global unicast (2000::/3) is public.
  if (host.includes(":")) return /^[23][0-9a-f]{3}:/.test(host);

  // IPv4 literal (also catches decimal / hex forms, which URL() rewrites to dotted form).
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
  }
  return true;
}
